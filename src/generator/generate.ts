import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readTextFile } from "../input/text-file.js";
import { pageVersions } from "../knowledge/pages.js";
import { completenessOf, openIn, plannedCounts } from "../plan/completeness.js";
import type { FoundPages } from "../plan/completeness.js";
import { digestPlan, ENGINE_VERSION } from "../plan/identity.js";
import { loadPlanFile } from "../plan/load.js";
import { verifyPlan } from "../plan/verify.js";
import { firstOf, shorten } from "../report/markdown.js";
import type { ProjectPlan } from "../types.js";
import { designNotes } from "./design/characters.js";
import { limitationsOf } from "./limitations.js";
import { projectMetadata } from "./metadata.js";
import { BEGINNING_LEFT_OUT, howItEnded, knownSecrets, redact } from "./project/child.js";
import type { ChildResult, Env } from "./project/child.js";
import { commitProject, ignoredFiles, stageProject } from "./project/git.js";
import { assertFree, homeFolder, METADATA_FILE, openProjectsRoot, plainFile, ProjectError } from "./project/root.js";
import { createProject, findGit, projectPaths } from "./project/workspace.js";
import type { ProjectWorkspace } from "./project/workspace.js";
import { renderScaffold } from "./render.js";
import type { RenderedFile } from "./render.js";
import { completenessIn, HARNESS_CHECKS, MAX_DETAILS, readHarnessResult } from "./result.js";
import type { CheckResult, GenerationResult, HarnessResult, HostingCheck } from "./result.js";
import { PROJECT_NODE, SCAFFOLDS } from "./scaffold.js";
import type { Scaffold } from "./scaffold.js";
import { resolveStack } from "./stack.js";

const INSTALL_LIMIT_MS = 10 * 60_000;
/** The time that the checks of a project have: some of them open each page at each width, and the components in each language. */
export const harnessLimit = ({ site, profile: { locales } }: ProjectPlan): number => 10 * 60_000 + 1500 * pageVersions(site) + 10_000 * locales.length;
/** Largest result of the harness that is read: room for the largest site that a plan may have. */
const MAX_HARNESS_RESULT_BYTES = 16 * 1024 * 1024;
/** Longest detail in a result, which is printed: a line of a program can be as long as its whole output. */
const MAX_DETAIL_LENGTH = 500;
/** Where the harness of a project writes, relative to the project. */
const HARNESS_FOLDER = ".harness";

export interface GenerateOptions {
  /** The projects folder; `~/nexora-projects` without it. */
  projectsRoot?: string;
  /** Checks the plan, the stack and the destination and renders the files, but writes and runs nothing. */
  dryRun?: boolean;
  /** Stops the run, which then removes what it made. */
  signal?: AbortSignal;
  /** Told what a run that takes a while is doing. */
  onProgress?: (step: string) => void;
  /** The engine's own scaffolds, Node.js version, environment and home folder; tests give others. */
  scaffolds?: readonly Scaffold[];
  node?: string;
  source?: Env;
  home?: string;
}

/** Why a run ends without a project; `code` is stable, the message is for people. */
class GenerationProblem extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

/** The plan the engine makes itself of the brief in the input (verifyPlan), never the input. */
function planOf(input: string | ProjectPlan): ProjectPlan {
  const read = typeof input === "string" ? loadPlanFile(input) : verifyPlan(input);
  if (read.ok) return read.plan;
  if ("reason" in read && read.reason === "load") throw new GenerationProblem("plan-unreadable", "The plan cannot be read", read.problems);
  throw new GenerationProblem("plan-invalid", "This is not a valid plan of this engine", read.problems);
}

function assertNode(version: string): void {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number);
  if (major !== PROJECT_NODE.major || minor < PROJECT_NODE.minor) {
    throw new GenerationProblem("node-unsupported", `A project is generated with Node.js ${PROJECT_NODE.major}, from ${PROJECT_NODE.major}.${PROJECT_NODE.minor} on; this is ${version}`);
  }
}

function durationOf(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds % 60 === 0 ? `${seconds / 60} minutes` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/**
 * How a program ended, for a message; `limitMs` is the time it had. Node.js itself can hang when npm has done its work
 * (nodejs/node#64274, not corrected in 24.x up to 24.24.0), but a program that is too slow looks the same.
 */
const endingOf = (result: ChildResult, limitMs: number): string =>
  result.reason === "timeout" ? `ended after ${durationOf(limitMs)}: it was too slow, or npm hung after its work; a second run tells which` : howItEnded(result);

/** The end of the output of a program, which mostly says why it failed. */
const lastLines = (output: string): string[] => output.split("\n").filter((line) => line.trim() !== "").slice(-MAX_DETAILS);

/** The result that the harness wrote, or why there is none to trust. */
function harnessResult(workspace: ProjectWorkspace, exitCode: number | null): ReturnType<typeof readHarnessResult> {
  const name = `${HARNESS_FOLDER}/result.json`;
  const at = plainFile(workspace.path, name);
  if (at === undefined) return { ok: false, problems: [`${name} is missing, or a link stands in its place`] };
  const file = readTextFile(at, { what: "Harness result", maxBytes: MAX_HARNESS_RESULT_BYTES });
  return file.ok ? readHarnessResult(file.text, exitCode) : { ok: false, problems: [file.error.replace(at, name)] };
}

/**
 * Installs the packages from nothing and runs the project's own checks, which have to end within `limitMs`. `onResult` gets their
 * result as soon as there is one to trust, also when a check failed; the run goes on only when none did.
 */
async function check(workspace: ProjectWorkspace, checks: CheckResult[], limitMs: number, onProgress: (step: string) => void, onResult: (result: HarnessResult) => void): Promise<HarnessResult> {
  onProgress("Installing the packages");
  const install = await workspace.run("npm", ["ci", "--ignore-scripts", "--no-workspaces"], { timeoutMs: INSTALL_LIMIT_MS, network: true, log: "install" });
  checks.push({ id: "install", status: install.ok ? "passed" : "failed", durationMs: install.durationMs, details: install.ok ? [] : lastLines(install.output), log: null });
  if (!install.ok) throw new GenerationProblem("install-failed", `The packages could not be installed (${endingOf(install, INSTALL_LIMIT_MS)})`);

  onProgress("Checking the project: types, lint, tests, build, links, pages, widths, design");
  const verify = await workspace.run("npm", ["run", "verify"], { timeoutMs: limitMs, log: "verify" });
  const logs = new Map(HARNESS_CHECKS.map((id) => [id, workspace.keepLog(id, `${HARNESS_FOLDER}/${id}.log`)]));
  const how = endingOf(verify, limitMs);
  if (verify.reason !== "exit") throw new GenerationProblem("checks-not-finished", `The checks did not finish (${how})`, lastLines(verify.output));
  const harness = harnessResult(workspace, verify.exitCode);
  if (!harness.ok) throw new GenerationProblem("harness-result-invalid", `The checks left no result that can be trusted (${how})`, [...harness.problems, ...lastLines(verify.output)]);
  onResult(harness.result);
  for (const { id, status, durationMs, details } of harness.result.checks) {
    // The harness gives the end of the log. Taken from the redacted log it lacks a private key that begins above that end;
    // but a last line longer than what is kept of the log would lack its beginning, which says why.
    const end = status === "failed" ? lastLines(logs.get(id) ?? "") : [];
    checks.push({ id, status, durationMs, details: end.length > 0 && end[0] !== BEGINNING_LEFT_OUT ? end : details, log: null });
  }
  const failed = harness.result.checks.filter(({ status }) => status !== "passed");
  if (failed.length > 0) throw new GenerationProblem("checks-failed", `Not every check passed: ${failed.map(({ id, status }) => `${id} ${status}`).join(", ")}`);
  return harness.result;
}

/** The problem as the result states it. Of what a run threw only the code and the details are taken: its message is not redacted. */
function problemOf(error: unknown): NonNullable<GenerationResult["problem"]> {
  const message = error instanceof Error ? error.message : String(error);
  const own = error instanceof ProjectError && error.code === "BUILD_FAILED" ? error.thrown : error;
  if (own instanceof GenerationProblem) return { code: own.code, message, details: own.details };
  return { code: own instanceof ProjectError ? own.code.toLowerCase().replaceAll("_", "-") : "unexpected", message, details: own instanceof ProjectError ? [...own.details] : [] };
}

/**
 * Makes a project from a plan: a plan file or a plan, which verifyPlan checks in either case. Never throws and never replaces
 * anything: whatever goes wrong is in the result, and then no project is left.
 */
export async function generateProject(input: string | ProjectPlan, options: GenerateOptions = {}): Promise<GenerationResult> {
  const { projectsRoot, dryRun = false, signal, onProgress = () => undefined, scaffolds = SCAFFOLDS, node = process.version, source = process.env, home = homeFolder() } = options;
  const start = performance.now();
  const secrets = knownSecrets(source);
  const clean = (text: string): string => redact(text, secrets);
  const shortened = (details: string[]): string[] => details.map((detail) => shorten(detail, MAX_DETAIL_LENGTH));
  // Filled in step by step, so that a run that ends early says how far it came.
  const result: GenerationResult = {
    schemaVersion: 3,
    generationId: randomBytes(6).toString("hex"),
    status: "failed",
    dryRun,
    startedAt: new Date().toISOString(),
    durationMs: 0,
    engineVersion: ENGINE_VERSION,
    node,
    project: null,
    plan: null,
    stack: null,
    scaffold: null,
    design: null,
    destination: null,
    files: [],
    commit: null,
    secrets: null,
    planned: null,
    pages: null,
    capabilities: null,
    integrations: null,
    assets: null,
    content: null,
    locales: null,
    checks: [],
    tests: null,
    findings: [],
    results: null,
    problem: null,
    warnings: [],
    limitations: [],
  };

  const run = async (): Promise<GenerationResult["status"]> => {
    const plan = planOf(input);
    const { slug, name } = plan.project;
    const planDigest = digestPlan(plan);
    result.project = { slug, name };
    result.plan = { schemaVersion: plan.schemaVersion, digest: planDigest, planningDate: plan.planningDate };
    result.planned = plannedCounts(plan);

    const resolution = resolveStack(plan, scaffolds);
    const { frameworkId, runtime, cmsId, commerceId } = plan.stack;
    result.stack = { frameworkId, frameworkVersion: null, runtime, cmsId, commerceId, hosting: resolution.hosting };
    if (!resolution.ok) {
      result.problem = { code: resolution.code, message: resolution.message, details: resolution.questions };
      return "blocked";
    }
    const { scaffold, hosting } = resolution;
    result.scaffold = { id: scaffold.id, version: scaffold.version };
    result.design = { ...plan.design, notes: designNotes(plan.design) };
    assertNode(node);
    findGit(source);

    const root = openProjectsRoot(projectsRoot, { create: false, home });
    result.destination = { path: join(root.path, slug), created: false };
    assertFree(root.path, slug, planDigest);

    const rendered = renderScaffold(scaffold, plan);
    result.stack.frameworkVersion = rendered.frameworkVersion;
    const metadata = projectMetadata(plan, scaffold, { planDigest, frameworkVersion: rendered.frameworkVersion, generatedAt: result.startedAt });
    const files: RenderedFile[] = [...rendered.files, { path: METADATA_FILE, content: `${JSON.stringify(metadata, null, 2)}\n`, executable: false }];
    // The paths the workspace would refuse, so that a dry run refuses them, too.
    const assertPath = projectPaths();
    for (const { path } of files) assertPath(path);
    result.files = files.map(({ path }) => path);

    const deadline = plan.brief.constraints?.deadline;
    if (hosting.status === "unconfirmed") result.warnings.push(hosting.message);
    if (deadline !== undefined && deadline < result.startedAt.slice(0, 10)) result.warnings.push(`The deadline of the brief, ${deadline}, has passed`);
    const restricted = plan.site.pages.filter(({ access }) => access !== "public").map(({ id }) => id);
    if (restricted.length > 0) result.warnings.push(`These pages stand open to everybody, because their protection is not built yet: ${restricted.join(", ")}`);
    result.warnings.push(...root.warnings);
    result.limitations = limitationsOf(plan, hosting, null);
    if (dryRun) return "would-generate";

    const made = await createProject({
      slug,
      planDigest,
      projectsRoot,
      signal,
      source,
      home,
      build: async (workspace) => {
        onProgress(`Writing ${files.length} files`);
        for (const { path, content, executable } of files) workspace.write(path, content, { executable });
        const staged = await stageProject(workspace);
        // Asked of Git, before anything can go into a commit.
        const ignored = (await ignoredFiles(workspace, [".env"])).length > 0;
        result.secrets = { exampleFile: ".env.example", ignored, variables: rendered.variables };
        if (!ignored) throw new GenerationProblem("secrets-not-ignored", "The project's .gitignore does not cover .env, where the development secrets go");
        const { pages } = await check(workspace, result.checks, harnessLimit(plan), onProgress, ({ tests, findings }) => {
          result.tests = tests;
          result.findings = findings.map(({ kind, message }) => ({ kind, message: shorten(clean(message), MAX_DETAIL_LENGTH) }));
        });
        // The format wants them of a check that passed.
        if (pages !== null) compare(plan, pages, hosting);
        return commitProject(workspace, staged);
      },
    });
    result.destination = { path: made.path, created: true };
    result.commit = made.value;
    result.results = made.results ?? null;
    result.warnings = [...new Set([...result.warnings, ...made.warnings])];
    const completeness = completenessIn(result);
    return result.warnings.length > 0 || completeness === null || openIn(completeness).length > 0 ? "generated-with-warnings" : "generated";
  };

  /** Holds the built site to the plan itself: the check in the project read a file that stands there. */
  const compare = (plan: ProjectPlan, found: FoundPages, hosting: HostingCheck): void => {
    const { completeness, problems, unplanned } = completenessOf(plan, found);
    for (const { entries } of completeness.pages.versions) if (entries !== null) entries.looked = entries.looked.map(clean);
    Object.assign(result, completeness);
    result.limitations = limitationsOf(plan, hosting, completeness);
    if (unplanned.length > 0) result.warnings.push(shorten(`The site has pages or forms that are not in the plan: ${clean(unplanned.join(", "))}`, MAX_DETAIL_LENGTH));
    if (problems.length > 0) throw new GenerationProblem("pages-incomplete", "The site does not have everything that the plan asks for", firstOf(problems, MAX_DETAILS));
  };

  try {
    result.status = await run();
  } catch (error) {
    const { code, message, details } = problemOf(error);
    result.problem = { code, message: clean(message), details: shortened(details.map(clean)) };
    if (error instanceof ProjectError) result.results = error.results ?? null;
  }
  const { results } = result;
  result.checks = result.checks.map((check) => {
    const log = results === null ? null : join(results, `${check.id}.log`);
    // Redacted as one text: a private key covers several details.
    return { ...check, details: shortened(lastLines(clean(check.details.join("\n")))), log: log !== null && existsSync(log) ? log : null };
  });
  result.durationMs = Math.round(performance.now() - start);
  if (results !== null) {
    try {
      writeFileSync(join(results, "result.json"), `${JSON.stringify(result, null, 2)}\n`, { flag: "wx" });
    } catch {
      // A copy for later; the caller has the result itself.
    }
  }
  return result;
}
