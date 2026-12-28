/**
 * Whole runs of the generator with a scaffold made for the tests (generator-scaffold.ts): a project that is made, and every
 * way in which none is. npm and Git run for real, without a network; where only the answer of npm counts, a function stands
 * in for it. Folders, checks and processes: project-workspace.test.ts, project-checks.test.ts and project-processes.test.ts.
 */
import { execFileSync, spawnSync } from "node:child_process";
import type * as NodeFs from "node:fs";
import type * as NodeOs from "node:os";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EXIT_BLOCKED, EXIT_ERROR, EXIT_OK, main } from "../src/cli.js";
import type * as Generate from "../src/generator/generate.js";
import type * as Child from "../src/generator/project/child.js";
import type * as Verify from "../src/plan/verify.js";
import { ciMinutes, harnessLimit } from "../src/generator/limits.js";
import { completenessIn, HARNESS_CHECKS, MAX_DETAILS, PROJECT_CHECKS } from "../src/generator/result.js";
import type { HarnessResult } from "../src/generator/result.js";
import type { FoundPages, GenerateOptions, GenerationResult, ProjectPlan } from "../src/index.js";
import { buildPlan, digestPlan, ENGINE_VERSION, generateProject, GenerationResultSchema, loadBriefFile, METADATA_FILE, ProjectMetadataSchema } from "../src/index.js";
import { openIn } from "../src/plan/completeness.js";
import type { Behaviour } from "./generator-scaffold.js";
import { behaving, COMMON_FILES, foundIn, testScaffold } from "./generator-scaffold.js";

/** What the command cannot be given: the scaffold and the Node.js version of the tests; not the projects folder, which it hands on. */
const injected = vi.hoisted((): { options: GenerateOptions } => ({ options: {} }));
vi.mock("../src/generator/generate.js", async (original) => {
  const real = await original<typeof Generate>();
  return { ...real, generateProject: (input: string | ProjectPlan, options: GenerateOptions) => real.generateProject(input, { ...injected.options, projectsRoot: undefined, ...options }) };
});

/** The programs a run started, and what stands in for "npm ci" and for "npm run verify"; without one the real program runs. */
type Program = (folder: string) => Partial<Child.ChildResult> | Promise<Partial<Child.ChildResult>>;
const programs = vi.hoisted((): { started: { args: readonly string[]; env: Record<string, string>; timeoutMs: number }[]; hung: string[]; ci?: Program; run?: Program } => ({ started: [], hung: [] }));
/** Time for a real program: npm needs about one second. It ends before the test does, so that the test says what hung, and where. */
const REAL_LIMIT_MS = 20_000;
vi.mock("../src/generator/project/child.js", async (original) => {
  const real = await original<typeof Child>();
  const runChild: typeof real.runChild = async (file, args, options) => {
    if (file === "npm") programs.started.push({ args, env: options.env, timeoutMs: options.timeoutMs });
    const standIn = file === "npm" ? programs[args[0] as "ci" | "run"] : undefined;
    if (standIn === undefined) {
      let threads = "";
      const look = setTimeout(() => (threads = spawnSync("ps", ["-eLo", "pid,ppid,pgid,lwp,stat,wchan:24,etimes,comm,args"], { encoding: "utf8" }).stdout), REAL_LIMIT_MS - 1000);
      const result = await real.runChild(file, args, { ...options, timeoutMs: Math.min(options.timeoutMs, REAL_LIMIT_MS) });
      clearTimeout(look);
      if (result.reason === "timeout") programs.hung.push(`${file} ${args.join(" ")} did not end\n${result.output}\n${threads}`);
      return result;
    }
    const result = { reason: "exit", exitCode: 0, signal: null, durationMs: 1, output: "it ran\n", ...(await standIn(options.cwd)) } as const;
    return { ...result, ok: result.exitCode === 0 };
  };
  const findProgram: typeof real.findProgram = (name, source) => (system.gitless ? undefined : real.findProgram(name, source));
  return { ...real, runChild, findProgram };
});
/**
 * A folder that cannot be removed, a system without a home folder for the user or without Git, and what happens, once, right
 * before a path is removed, looked at or made as a new folder.
 */
const system = vi.hoisted(() => ({ stuck: "", homeless: false, gitless: false, before: new Map<unknown, () => void>() }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof NodeFs>();
  const rmSync: typeof fs.rmSync = (path, options) => {
    if (path === system.stuck) throw Object.assign(new Error("not permitted"), { code: "EACCES" });
    happen(path);
    fs.rmSync(path, options);
  };
  const existsSync: typeof fs.existsSync = (path) => (happen(path), fs.existsSync(path));
  const mkdtempSync = ((path: string) => (happen(path), fs.mkdtempSync(path))) as typeof fs.mkdtempSync;
  const happen = (path: unknown): void => {
    const event = system.before.get(path);
    system.before.delete(path);
    event?.();
  };
  return { ...fs, rmSync, existsSync, mkdtempSync };
});
vi.mock("node:os", async (original) => {
  const os = await original<typeof NodeOs>();
  const homedir = (): string => {
    if (system.homeless) throw new Error("uv_os_homedir returned ENOENT");
    return os.homedir();
  };
  return { ...os, homedir };
});

/**
 * What a test gives a plan beyond what the engine makes of a brief, such as titles that nobody has given yet. After verifyPlan, which
 * refuses such a plan.
 */
const planned = vi.hoisted((): { change?: (plan: ProjectPlan) => void } => ({}));
vi.mock("../src/plan/verify.js", async (original) => {
  const real = await original<typeof Verify>();
  const verifyPlan: typeof real.verifyPlan = (value) => {
    const read = real.verifyPlan(value);
    if (read.ok) planned.change?.(read.plan);
    return read;
  };
  return { ...real, verifyPlan };
});

/** A harness that leaves this text as its result. */
const raw = (text: string, exitCode: number): Program => (folder) => {
  mkdirSync(join(folder, ".harness"));
  writeFileSync(join(folder, ".harness/result.json"), text);
  return { exitCode };
};
/** A harness of which every check passed but those in `failed`, with their details. It finds the whole site, unless `change` says something else. */
const harness = (failed: Partial<Record<(typeof HARNESS_CHECKS)[number], string[]>> = {}, more: (folder: string) => void = () => undefined, change: (found: FoundPages) => Partial<HarnessResult> | void = () => undefined): Program => (folder) => {
  const checks = HARNESS_CHECKS.map((id) => ({ id, status: failed[id] === undefined ? "passed" : "failed", durationMs: 1, details: failed[id] ?? [] }));
  const good = Object.keys(failed).length === 0;
  const pages = foundIn(folder);
  const end = raw(JSON.stringify({ schemaVersion: 3, status: good ? "passed" : "failed", startedAt: new Date().toISOString(), node: "v24.22.3", checks, pages, findings: [], tests: null, open: null, ...change(pages) }), good ? 0 : 1)(folder);
  more(folder);
  return end;
};

const NODE = "v24.22.3";
/** A run takes one to two seconds; a busy machine takes longer. */
const RUNS = { timeout: 30_000 };
const EXAMPLES = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const examplePlan = (file: string, change: (brief: ProjectPlan["brief"]) => void = () => undefined): ProjectPlan => {
  const loaded = loadBriefFile(join(EXAMPLES, file));
  if (!loaded.ok) throw new Error(loaded.pretty);
  change(loaded.brief);
  return buildPlan(loaded.brief, { today: "2026-12-23" });
};
/** Without a deadline, so no warning depends on the day of the test. */
const bakery = examplePlan("pl-bakery-website.yaml");
const SLUG = "piekarnia-pod-klosem";

/** The parts of a secret that no output, file or result may hold. Made up, and put together here so that no check takes it for one. */
const PLANTED = ["planted", "value", "4711"].join("-");

let shared = "";
let base = "";
let root = "";
beforeAll(() => {
  shared = realpathSync(mkdtempSync(join(tmpdir(), "nexora-scaffold-")));
});
afterAll(() => rmSync(shared, { recursive: true, force: true }));
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-generate-")));
  root = join(base, "projects");
  for (const folder of [root, join(base, "home"), join(base, "t")]) mkdirSync(folder);
  vi.stubEnv("TMPDIR", join(base, "t"));
});
afterEach(() => {
  const hung = programs.hung.splice(0);
  injected.options = {};
  programs.started = [];
  delete programs.ci;
  delete programs.run;
  delete planned.change;
  Object.assign(system, { stuck: "", homeless: false, gitless: false });
  system.before.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
  expect(hung.join("\n")).toBe("");
});

let made = 0;
const optionsFor = (files: Record<string, string> = {}): GenerateOptions => ({
  projectsRoot: root,
  home: join(base, "home"),
  node: NODE,
  scaffolds: [testScaffold(join(shared, String(++made)), files)],
  source: { ...process.env, PLANTED_TOKEN: PLANTED, HTTPS_PROXY: "http://127.0.0.1:9", npm_config_cache: undefined },
});
/** A run whose result has the format it promises. */
async function generate(input: string | ProjectPlan, more: GenerateOptions = {}, behaviour: Behaviour = {}): Promise<GenerationResult> {
  const result = await generateProject(input, { ...optionsFor(behaving(behaviour)), ...more });
  expect(GenerationResultSchema.parse(result)).toEqual(result);
  return result;
}
/** The warnings but the one about a file of this machine above the projects. */
const ownWarnings = ({ warnings }: GenerationResult): string[] => warnings.filter((warning) => !/ is above the projects: /.test(warning));
const descriptionsOf = ({ limitations }: GenerationResult): string[] => limitations.map(({ description }) => description);
/** What is open of the plan; null as long as no built site was compared with it. */
const openOf = (result: GenerationResult): string[] | null => {
  const completeness = completenessIn(result);
  return completeness === null ? null : openIn(completeness);
};
const statusOf = (result: GenerationResult): Record<string, string> => Object.fromEntries(result.checks.map(({ id, status }) => [id, status]));

/** Every file below a folder, with links listed and not followed. */
const filesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesIn(join(folder, entry.name)) : [join(folder, entry.name)]));
const holding = (folder: string, text: string): string[] => filesIn(folder).filter((path) => statSync(path).isFile() && readFileSync(path).includes(text));
/** No project, nothing of the run, nothing in the temporary folder; what stays are results. */
function expectNoProject(): void {
  expect(readdirSync(root).filter((name) => name !== ".nexora")).toEqual([]);
  if (existsSync(join(root, ".nexora"))) expect(readdirSync(join(root, ".nexora/tmp"))).toEqual([]);
  expect(readdirSync(join(base, "t"))).toEqual([]);
}
/** A run that is refused before it writes anything, the projects folder included. */
async function refused(input: string | ProjectPlan, more: GenerateOptions = {}): Promise<GenerationResult> {
  const result = await generate(input, { projectsRoot: join(base, "never-made"), ...more });
  expect(readdirSync(base).sort()).toEqual(["home", "projects", "t"]);
  expectNoProject();
  expect(result).toMatchObject({ commit: null, checks: [], results: null });
  return result;
}

describe("a project that is made", RUNS, () => {
  /** Of a dry run: nothing is there yet. */
  const CONTENT = "The plan gives the pages no content: a notice will stand in the place of each part";
  const UNSETTLED = "The brief requires something that the plan has not settled (constraints.mustUse): see the open questions of the plan";
  const NOTES = "The plan has notes on what the brief requires or prefers (stack.constraintNotes): read them before the work goes on";
  const git = (...args: string[]): string => execFileSync("git", ["-C", join(root, SLUG), ...args], { encoding: "utf8", env: { PATH: process.env["PATH"], GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).trim();

  it("is installed, checked and committed, and says what it was made from", async () => {
    const steps: string[] = [];
    const result = await generate(bakery, { onProgress: (step) => steps.push(step) }, { print: `SOME_TOKEN=${PLANTED}` });
    expect(result.problem).toBeNull();
    expect(ownWarnings(result)).toEqual([]);
    // Nobody has given the heading of its first text and the pictures of its gallery.
    expect(openOf(result)).toEqual(["page home@pl", "1 files", "title home#introduction@pl", "language pl"]);
    expect(result).toMatchObject({
      status: "generated-with-warnings",
      planned: { pages: bakery.site.pages.length, versions: bakery.site.pages.length, forms: 1 },
      tests: { total: 3, passed: 3 },
      findings: [],
      project: { slug: SLUG, name: "Piekarnia Pod Kłosem" },
      plan: { digest: digestPlan(bakery), planningDate: "2026-12-23" },
      stack: { frameworkId: "astro", frameworkVersion: "1.2.3", hosting: { status: "not-chosen" } },
      scaffold: { id: "astro", version: 7 },
      destination: { path: join(root, SLUG), created: true },
      secrets: { ignored: true, variables: ["CONTENT_KEY"] },
    });
    expect(Object.values(statusOf(result))).toEqual(PROJECT_CHECKS.map(() => "passed"));
    expect(result.checks[0]?.id).toBe("install");
    expect(result.checks.flatMap(({ details }) => details)).toEqual([]);
    expect(result.checks[0]?.durationMs).toBeGreaterThan(0);
    expect(result.durationMs).toBeGreaterThan(result.checks[0]?.durationMs ?? 0);
    expect(steps.map((step) => step.split(" ")[0])).toEqual(["Writing", "Installing", "Checking"]);

    // Only the install gets the network, and it runs no script and looks for no workspace above the project.
    const [install, verify] = programs.started;
    expect(programs.started.map(({ args }) => args)).toEqual([["ci", "--ignore-scripts", "--no-workspaces"], ["run", "verify"]]);
    expect(programs.started.map(({ timeoutMs }) => timeoutMs)).toEqual([600_000, harnessLimit(bakery)]);
    expect(install?.env).toMatchObject({ HTTPS_PROXY: "http://127.0.0.1:9", npm_config_cache: join(base, "home/.npm") });
    for (const name of ["HTTPS_PROXY", "npm_config_cache"]) expect(verify?.env).not.toHaveProperty(name);

    // The project: exactly the listed files, committed, clean, with its own metadata.
    expect(git("log", "--format=%H %an")).toBe(`${result.commit} NEXORA Production Engine`);
    expect(git("ls-files").split("\n").sort()).toEqual([...result.files].sort());
    expect(git("status", "--porcelain")).toBe("");
    // Git runs no hook that is not executable.
    expect(git("ls-files", "--stage", ".githooks/pre-commit")).toMatch(/^100755 /);
    const metadata = ProjectMetadataSchema.parse(JSON.parse(readFileSync(join(root, SLUG, METADATA_FILE), "utf8")));
    expect(metadata).toMatchObject({ slug: SLUG, plan: { digest: digestPlan(bakery) }, generatedAt: result.startedAt, locales: ["pl"] });
    expect(existsSync(join(root, SLUG, "node_modules/test-framework/package.json"))).toBe(true);

    // The results of the run: a copy of the result, and the logs that it names.
    const results = join(root, ".nexora/results", SLUG);
    expect(result.results).toBe(results);
    expect(JSON.parse(readFileSync(join(results, "result.json"), "utf8"))).toEqual(result);
    expect(result.checks.filter(({ log }) => log !== null).map(({ log }) => log)).toEqual([join(results, "install.log"), join(results, "build.log")]);
    expect(readdirSync(results).sort()).toEqual(["build.log", "install.log", "result.json", "verify.log"]);
    expect(readFileSync(join(results, "build.log"), "utf8")).toBe("SOME_TOKEN=[redacted]");
    expect(readFileSync(join(results, "verify.log"), "utf8")).toContain("harness started SOME_TOKEN=[redacted]");
    // The secret stands where the harness itself wrote it, in the ignored folder, and nowhere else.
    expect(holding(root, PLANTED)).toEqual([join(root, SLUG, ".harness/build.log"), join(root, SLUG, "harness/behaviour.json")]);
    // The brief stays outside: its purpose, its notes, its features.
    for (const text of [bakery.project.purpose, ...bakery.brief.features]) expect(holding(root, text), text).toEqual([]);
    expect(readdirSync(join(base, "t"))).toEqual([]);

    // A second run leaves it alone.
    const again = await generate(bakery);
    expect(again).toMatchObject({ status: "failed", problem: { code: "project-exists" }, destination: { created: false } });
    expect(again.generationId).not.toBe(result.generationId);
    expect(again.problem?.message).toMatch(/already generated from this plan; nothing was changed/);
    expect(git("rev-parse", "HEAD")).toBe(result.commit);
    expect(JSON.parse(readFileSync(join(results, "result.json"), "utf8"))).toEqual(result);
  });

  it("warns about a hosting that may not run it and a deadline that has passed", async () => {
    const plan = examplePlan("member-portal.yaml", (brief) => {
      brief.constraints = { ...brief.constraints, hosting: "home.pl", deadline: "2026-01-02", preferredStack: "Astro" };
    });
    const { status, warnings } = await generate(plan, { dryRun: true });
    expect(status).toBe("would-generate");
    expect(warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^It is not certain that the client's hosting runs the site/), "The deadline of the brief, 2026-01-02, has passed"]));
  });

  it("keeps the warnings of the plan once it is made, and says what its stack and its run were", async () => {
    programs.ci = () => ({});
    programs.run = harness();
    const plan = examplePlan("en-outdoor-shop.yaml", (brief) => {
      brief.constraints = { mustUse: ["Shopify", "Sanity"], hosting: "home.pl", deadline: "2026-01-02", preferredStack: "Astro" };
    });
    const result = await generate(plan, { node: "v24.16.1" });
    expect(result).toMatchObject({
      status: "generated-with-warnings",
      problem: null,
      engineVersion: ENGINE_VERSION,
      node: "v24.16.1",
      plan: { schemaVersion: plan.schemaVersion },
      stack: { runtime: "server", cmsId: "sanity", commerceId: "shopify", hosting: { status: "unconfirmed" } },
    });
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^It is not certain that the client's hosting runs the site/), "The deadline of the brief, 2026-01-02, has passed"]));
    // The harness of the test finds every part and an entry of each list, so nothing is said of these; the start page lacks a title.
    expect(descriptionsOf(result)).toEqual([
      "These pages are there, but without all of their content: where a part has none, a notice stands in its place",
      "No link leads to these pages until the control that opens them is built, and until then one that is for everybody opens by its address only: cart, checkout, payment-result, sign-in, account, search",
      "These pages are not for everybody, and they are closed to all until their protection is built: account",
      'The CMS "sanity" is not connected yet',
      'The shop platform "shopify" is not connected yet',
      UNSETTLED,
      NOTES,
    ]);
  });

  it("warns about a deadline only once its day is over, and about what stands above the projects", async () => {
    const plan = examplePlan("pl-bakery-website.yaml", (brief) => void (brief.constraints = { deadline: "2027-02-03" }));
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-03T23:59:00Z") });
    expect((await generate(plan, { dryRun: true })).warnings.join("\n")).not.toContain("deadline");
    vi.setSystemTime(new Date("2027-02-04T00:00:00Z"));
    writeFileSync(join(base, "package.json"), "{}");
    const { warnings } = await generate(plan, { dryRun: true });
    expect(warnings).toEqual(expect.arrayContaining(["The deadline of the brief, 2027-02-03, has passed", `${join(base, "package.json")} is above the projects: their tools can pick it up`]));
  });

  it("warns about what it could not remove", async () => {
    programs.ci = () => ({});
    programs.run = harness({}, (folder) => (system.stuck = join(folder, "..")));
    // The dry part of the run and the workspace both warn about it.
    writeFileSync(join(base, "package.json"), "{}");
    const { status, warnings } = await generate(bakery);
    expect(status).toBe("generated-with-warnings");
    expect(warnings.at(-1)).toMatch(/^Not everything of the run could be removed: /);
    expect(warnings.at(-1)).toContain(system.stuck);
    expect(new Set(warnings).size).toBe(warnings.length);
  });

  it.each<[string, string, (brief: ProjectPlan["brief"]) => void, string[]]>([
    ["no hosting", "pl-bakery-website.yaml", () => undefined, ["No hosting is chosen yet; the site needs a host for static files", CONTENT, "Still to be built: features (contact-form, gallery, maps)"]],
    ["custom features, only counted, and a hosting it does not know", "pl-bakery-website.yaml", (brief) => (brief.features.push("Drone racing league table", "Sourdough starter diary"), void (brief.constraints = { hosting: "home.pl" })), [
      "The brief settles on no hosting that the engine knows; the site needs a host for static files", CONTENT, "Still to be built: features (contact-form, gallery, maps)", "Still to be built: 2 custom features",
    ]],
    ["one custom feature and another adapter", "member-portal.yaml", (brief) => void (brief.constraints = { hosting: "Cloudflare", preferredStack: "Astro" }), [
      'The hosting "cloudflare" can run the site, but not the Node.js server that the project builds: exchange the adapter of Test before the deployment', CONTENT, "Still to be built: features (user-accounts)", "Still to be built: 1 custom feature",
    ]],
    ["only pages, when every feature is one", "pl-bakery-website.yaml", (brief) => void (brief.features = ["About us", "FAQ"]), [CONTENT]],
    ["no word about the languages, which are there", "clinic-modernization.yaml", (brief) => void (brief.constraints = { preferredStack: "Astro" }), [CONTENT, "Still to be built: features (booking)"]],
    ["a CMS", "pl-bakery-website.yaml", (brief) => void (brief.constraints = { mustUse: ["Sanity"], hosting: "Vercel" }), ['The CMS "sanity" is not connected yet']],
    ["a site builder", "pl-bakery-website.yaml", (brief) => void (brief.constraints = { mustUse: ["Wix"], hosting: "Vercel" }), [
      'The CMS "wix" is not connected yet, and it is still open whether the site is built in it instead of this project',
    ]],
    ["a CMS that is not settled", "en-blog-cms.json", () => undefined, ["The CMS is not settled and not connected yet"]],
    ["a shop platform", "en-outdoor-shop.yaml", (brief) => void (brief.constraints = { ...brief.constraints, mustUse: ["Shopify"], preferredStack: "Astro" }), ['The shop platform "shopify" is not connected yet']],
    ["a shop platform that is not settled", "eshop-handmade.yaml", (brief) => void (brief.constraints = { ...brief.constraints, preferredStack: "Astro" }), ["The shop platform is not settled and not connected yet"]],
    ["a required CMS that the plan does not settle on", "en-blog-cms.json", (brief) => void (brief.constraints = { mustUse: ["Craft CMS"], preferredStack: "Astro" }), [UNSETTLED, "The CMS is not settled and not connected yet"]],
    ["a shop platform that is required without a shop", "pl-bakery-website.yaml", (brief) => void (brief.constraints = { mustUse: ["Shopify"] }), [NOTES]],
    ["another product that is required", "pl-bakery-website.yaml", (brief) => void (brief.constraints = { mustUse: ["HubSpot"] }), [UNSETTLED]],
  ])("lists as limitations: %s", async (_name, file, change, expected) => {
    const result = await generate(examplePlan(file, change), { dryRun: true });
    const limitations = descriptionsOf(result);
    expect(result.status).toBe("would-generate");
    expect(new Set(result.limitations.map(({ id }) => id)).size).toBe(limitations.length);
    expect(limitations).toEqual(expect.arrayContaining(expected));
    if (file.startsWith("pl-")) expect(limitations.join("\n")).not.toMatch(/The (?:CMS|shop platform) is not settled|single entry of a list|No link leads to/);
    expect(limitations.includes(UNSETTLED)).toBe(expected.includes(UNSETTLED));
    // Such an entry is the client's text.
    expect(limitations.join("\n")).not.toMatch(/Craft|HubSpot/);
  });

  it("does not know the home folder of a user without one, and then needs a projects folder", async () => {
    system.homeless = true;
    const { home: _home, ...options } = optionsFor();
    expect(await generateProject(bakery, { ...options, dryRun: true })).toMatchObject({ status: "would-generate" });
    const { projectsRoot: _root, ...without } = options;
    expect(await generateProject(bakery, without)).toMatchObject({ status: "failed", problem: { code: "root-invalid", message: expect.stringContaining("choose a projects folder") as string } });
  });
});

describe("what a made project has of its plan", RUNS, () => {
  const titled = ({ site, project }: ProjectPlan): void => {
    for (const { titles } of [...site.pages.flatMap(({ blocks }) => blocks), ...site.everywhere]) for (const one of titles) one.title ??= project.name;
  };
  beforeEach(() => void (planned.change = titled));
  const plain = (change: (brief: ProjectPlan["brief"]) => void = () => undefined): ProjectPlan =>
    examplePlan("pl-bakery-website.yaml", (brief) => {
      brief.features = ["About us", "FAQ", "Contact form"];
      brief.constraints = { hosting: "Vercel" };
      change(brief);
    });
  const run = async (plan: ProjectPlan, change?: (found: FoundPages) => Partial<HarnessResult> | void): Promise<GenerationResult> => {
    programs.ci = () => ({});
    programs.run = harness({}, undefined, change);
    return generate(plan);
  };
  const blockOf = (found: FoundPages, id: string): FoundPages["versions"][number]["blocks"][number] => {
    const block = found.versions.flatMap(({ blocks }) => blocks).find((one) => one.id === id);
    if (block === undefined) throw new Error(`no block ${id}`);
    return block;
  };

  it.each<[string, (brief: ProjectPlan["brief"]) => void, string[]]>([
    ["a known hosting", () => undefined, []],
    ["a hosting that is not chosen, which is a limitation and no lack of the site", (brief) => void (brief.constraints = {}), ["hosting"]],
  ])("is all of it: generated, with %s", async (_name, change, limitations) => {
    const result = await run(plain(change));
    expect(openOf(result)).toEqual([]);
    expect(ownWarnings(result)).toEqual([]);
    expect(result.limitations.map(({ id }) => id)).toEqual(limitations);
    // A file above the projects is a warning that belongs to this machine.
    expect(result.status).toBe(result.warnings.length > 0 ? "generated-with-warnings" : "generated");
  });

  it.each<[string, (brief: ProjectPlan["brief"]) => void, (found: FoundPages) => void, string[], string[]]>([
    ["a page", () => undefined, (found) => void (blockOf(found, "faq").state = "not-built"), ["page faq@pl"], []],
    ["a function, with its page and its connection", () => undefined, (found) => void (blockOf(found, "contact-form").state = "not-built"), ["page contact@pl", "function contact-form", "connection form-email-delivery"], []],
    ["the settings of a connection", () => undefined, (found) => void (blockOf(found, "contact-form").state = "needs-configuration"), ["page contact@pl", "function contact-form", "connection form-email-delivery"], []],
    ["the files", (brief) => void brief.features.push("Photo gallery"), () => undefined, ["1 files"], []],
    ["a draft", () => undefined, (found) => void (blockOf(found, "faq").state = "draft"), ["page faq@pl", "draft faq#faq@pl", "language pl"], []],
    ["a text", () => undefined, (found) => void (blockOf(found, "faq").state = "no-content"), ["page faq@pl", "text faq#faq@pl", "language pl"], []],
    ["a page that is not in the plan", () => undefined, (found) => void found.unplanned.pages.push("/nowhere/"), [], ["The site has pages or forms that are not in the plan: /nowhere/"]],
    ["a deadline that has passed", (brief) => void (brief.constraints = { hosting: "Vercel", deadline: "2026-01-02" }), () => undefined, [], ["The deadline of the brief, 2026-01-02, has passed"]],
  ])("is not all of it: generated with warnings, for %s", async (_name, change, find, open, warnings) => {
    const result = await run(plain(change), (found) => void find(found));
    expect(result).toMatchObject({ status: "generated-with-warnings", problem: null });
    expect(openOf(result)).toEqual(open);
    expect(ownWarnings(result)).toEqual(warnings);
  });

  it("counts a language without words of the interface, whose titles nobody knows either", async () => {
    planned.change = ({ site }) => {
      for (const { blocks } of site.pages) for (const { titles } of blocks) for (const one of titles) if (one.locale === "pl") one.title ??= "Tytuł";
    };
    const result = await run(plain((brief) => void (brief.project.locales = ["pl", "is"])));
    expect(result.status).toBe("generated-with-warnings");
    expect(openOf(result)).toContain("language is");
    expect(openOf(result)).not.toContain("language pl");
    expect(result.limitations).toContainEqual(expect.objectContaining({ id: "interface-words", about: ["is"] }));
  });

  it("warns that a page for some people only is closed to all", async () => {
    planned.change = titled;
    const plan = examplePlan("member-portal.yaml", (brief) => void (brief.constraints = { hosting: "VPS", preferredStack: "Astro" }));
    const result = await run(plan);
    expect(result.status).toBe("generated-with-warnings");
    expect(ownWarnings(result)).toContain("These pages are closed to everybody until their protection is built: account");
    expect(result.limitations).toContainEqual(expect.objectContaining({ id: "pages-closed", severity: "high", disposition: "later-part", planned: "Stage II, Part III", about: ["account"] }));
  });

  it("is never all of it where a page is not open to everybody, whatever is built: a whole site or a part of it, also in a dry run", async () => {
    planned.change = titled;
    const closed = (...features: string[]): ProjectPlan => plain((brief) => {
      brief.features = ["About us", "FAQ", ...features];
      brief.constraints = { hosting: "VPS", preferredStack: "Astro" };
    });
    const whole = closed("Strona na hasło");
    expect([whole.profile.access, whole.profile.indexing, whole.site.pages.find(({ type }) => type === "home")?.access]).toEqual(["guests", "refused", "guests"]);
    const part = closed("Password protected gallery of client photos");
    expect([part.profile.access, part.profile.indexing, part.site.pages.find(({ type }) => type === "home")?.access]).toEqual(["guests", "allowed", "public"]);
    for (const plan of [whole, part]) {
      const names = plan.site.pages.filter(({ access }) => access !== "public").map(({ id }) => id);
      const warning = `These pages are closed to everybody until their protection is built: ${names.join(", ")}`;
      const limitation: unknown = expect.objectContaining({ id: "pages-closed", severity: "high", about: names });
      const dry = await generate(plan, { dryRun: true });
      expect([dry.status, dry.warnings.includes(warning)]).toEqual(["would-generate", true]);
      expect(dry.limitations).toContainEqual(limitation);
      const result = await run(plan);
      expect(result).toMatchObject({ status: "generated-with-warnings", problem: null, pages: { missing: 0 } });
      expect(ownWarnings(result)).toEqual([warning]);
      expect(result.limitations).toContainEqual(limitation);
      rmSync(join(root, SLUG), { recursive: true });
    }
    const open = await run(plain((brief) => void (brief.features = ["FAQ", "Strona niewidoczna dla wyszukiwarek"])));
    expect([ownWarnings(open), open.limitations.map(({ id }) => id)]).toEqual([[], []]);
  });

  it("fails where search engines may list a page that is not open to everybody", async () => {
    const plan = examplePlan("member-portal.yaml", (brief) => void (brief.constraints = { hosting: "VPS", preferredStack: "Astro" }));
    const result = await run(plan, (found) => found.versions.forEach((version) => void (version.noindex = false)));
    expect(result).toMatchObject({ status: "failed", commit: null, problem: { code: "pages-incomplete" } });
    expect(result.problem?.details).toEqual(result.pages?.versions.filter(({ page }) => page === "account").map(({ page, locale, address }) => `${page}@${locale} ${address}: search engines may list it`));
  });

  it("is judged by the plan, not by the list in the project: a page that both files of the project lack is missing", async () => {
    const result = await run(plain(), (found) => void (found.versions = found.versions.filter(({ page }) => page !== "faq")));
    expect(result).toMatchObject({ status: "failed", commit: null, problem: { code: "pages-incomplete", details: [expect.stringMatching(/^faq@pl \/\S+\/: the check did not look for it$/) as string] }, pages: { missing: 1 } });
    expect(Object.values(statusOf(result))).toEqual(PROJECT_CHECKS.map(() => "passed"));
    expect(openOf(result)).toEqual(["page faq@pl"]);
    expectNoProject();
  });

  it("names at most forty of the pages that are missing, and how many more there are", async () => {
    const result = await run(plain((brief) => void (brief.features = Array.from({ length: 50 }, (_, index) => `Room ${index + 1000} with a view`))), (found) => void (found.versions = []));
    expect(result.problem?.code).toBe("pages-incomplete");
    expect(result.problem?.details).toHaveLength(MAX_DETAILS + 1);
    expect(result.problem?.details.at(-1)).toBe(`and ${result.pages!.missing - MAX_DETAILS} more`);
  });

  it("takes findings and addresses of the project over without a secret in them", async () => {
    const secret = ["DB", "PASSWORD=Sommer-Regen"].join("_");
    programs.ci = () => ({});
    programs.run = harness({ project: ["x"] }, undefined, () => ({ findings: [{ kind: "guard-rail", message: `a hook prints ${secret}` }] }));
    const failed = await generate(bakery);
    expect(failed.findings).toEqual([{ kind: "guard-rail", message: "a hook prints DB_PASSWORD=[redacted]" }]);
    const made = await run(plain(), (found) => void found.unplanned.pages.push(`/${secret}`));
    expect(ownWarnings(made)).toEqual(["The site has pages or forms that are not in the plan: /DB_PASSWORD=[redacted]"]);
    for (const result of [failed, made]) expect(JSON.stringify(result)).not.toContain("Sommer-Regen");
  });

  it("gives the checks more time for more pages and languages", () => {
    const planWith = (pages: number, locales: string[]): ProjectPlan => plain((brief) => {
      brief.features = Array.from({ length: pages }, (_, index) => `Room ${index + 1000} with a view`);
      brief.project.locales = locales;
    });
    // 10 minutes, 1.5 seconds for each version of a page and 10 seconds for each language; the start page is one more.
    expect(harnessLimit(planWith(4, ["en"]))).toBe(600_000 + 5 * 1500 + 10_000);
    expect(harnessLimit(planWith(4, ["en", "pl", "de"]))).toBe(600_000 + 15 * 1500 + 30_000);
    // The project's own CI installs the packages in the same job: 10 minutes more, in whole minutes.
    expect(ciMinutes(planWith(4, ["en"]))).toBe(21);
    expect(ciMinutes(planWith(150, ["en", "pl", "de"]))).toBe(Math.ceil(20 + (151 * 3 * 1.5 + 30) / 60));
  });
});

describe("a project that is not good is not made", RUNS, () => {
  it("a failed build", async () => {
    const result = await generate(bakery, {}, { print: `value ${PLANTED}`, fail: ["build"] });
    expect(result).toMatchObject({ status: "failed", commit: null, destination: { created: false }, problem: { code: "checks-failed" } });
    expect(statusOf(result)).toMatchObject({ install: "passed", test: "passed", build: "failed", links: "skipped", pages: "skipped", responsive: "skipped", design: "skipped" });
    expect(result.checks.find(({ id }) => id === "build")?.details).toEqual(["value [redacted]"]);
    // Nothing was compared with the plan, and what the harness counted is known all the same.
    expect(result).toMatchObject({ planned: { forms: 1 }, tests: { total: 3, passed: 3 }, findings: [] });
    expect(openOf(result)).toBeNull();
    expectNoProject();
    expect(JSON.parse(readFileSync(join(result.results ?? "", "result.json"), "utf8"))).toEqual(result);
    expect(JSON.stringify(result)).not.toContain(PLANTED);
    expect(holding(base, PLANTED)).toEqual([]);
  });

  it.each<[string, Program, string, RegExp]>([
    ["a check that fails after a good build", harness({ lint: ["bad"] }), "checks-failed", /Not every check passed: lint failed$/],
    ["a result that is no JSON", raw(`{ "status": "passed", ${PLANTED}`, 0), "harness-result-invalid", /no result that can be trusted \(exit code 0\)$/],
    ["a result without its checks", raw('{"schemaVersion":3,"status":"passed"}', 0), "harness-result-invalid", /no result that can be trusted \(exit code 0\)$/],
    ["a result that is too large", raw(`{"checks":[${"{},".repeat(5_592_401)}{}]}`, 0), "harness-result-invalid", /no result that can be trusted \(exit code 0\)$/],
    ["a check of the pages that passed and found nothing", harness({}, undefined, () => ({ pages: null })), "harness-result-invalid", /no result that can be trusted \(exit code 0\)$/],
    ["a page that the harness misses", harness({ pages: ["team@pl /zespol/: answered with status 404, not 200"] }), "checks-failed", /Not every check passed: pages failed$/],
    ["a good result with another exit code", async (folder) => ({ ...(await harness()(folder)), exitCode: 3 }), "harness-result-invalid", /no result that can be trusted \(exit code 3\)$/],
  ])("%s", async (name, checks, code, message) => {
    programs.ci = () => ({});
    programs.run = checks;
    const result = await generate(bakery);
    expect(result).toMatchObject({ status: "failed", commit: null, problem: { code, message: expect.stringMatching(message) as string } });
    expect(openOf(result)).toBeNull();
    // What an untrusted result says is not taken over.
    expect(Object.keys(statusOf(result))).toHaveLength(code === "checks-failed" ? PROJECT_CHECKS.length : 1);
    expect(JSON.stringify(result)).not.toContain(PLANTED);
    // The path of the run's own folder, which is gone, helps nobody.
    expect(JSON.stringify(result)).not.toContain(".nexora/tmp");
    if (name === "a result that is too large") expect(result.problem?.details[0]).toBe("Harness result .harness/result.json is too large: 16777218 bytes, the limit is 16777216 bytes (16 MiB)");
    expectNoProject();
  });

  it("checks that crash, with how they ended and their last lines", async () => {
    const result = await generate(bakery, {}, { crash: `browser missing here, ${PLANTED}` });
    expect(result).toMatchObject({ status: "failed", problem: { code: "harness-result-invalid", message: expect.stringMatching(/ \(exit code 1\)$/) as string } });
    expect(result.problem?.details[0]).toBe(".harness/result.json is missing, or a link stands in its place");
    expect(result.problem?.details).toContain("Error: browser missing here, [redacted]");
    expectNoProject();
  });

  it.each<[string, Partial<Child.ChildResult>, string, string]>([
    ["are killed", { exitCode: null, signal: "SIGKILL" }, "harness-result-invalid", "The checks left no result that can be trusted (ended by SIGKILL, perhaps for lack of memory)"],
    ["cannot be started", { exitCode: null, reason: "not-started" }, "checks-not-finished", "The checks did not finish (not-started)"],
    ["take too long", { exitCode: 0, reason: "timeout" }, "checks-not-finished", "The checks did not finish (ended after 10 min 16 s: it was too slow, or npm hung after its work; a second run tells which)"],
  ])("checks that %s", async (_name, end, code, message) => {
    programs.ci = () => ({});
    programs.run = () => ({ ...end, output: `${"x".repeat(501)}\n\nout of memory\n` });
    const result = await generate(bakery);
    expect(result).toMatchObject({ status: "failed", problem: { code, message: `The project "${SLUG}" was not created: ${message}` } });
    expect(result.problem?.details.slice(-2)).toEqual([`${"x".repeat(500)}…`, "out of memory"]);
    expect(statusOf(result)).toEqual({ install: "passed" });
    expectNoProject();
  });

  it.each<[Partial<Child.ChildResult>, string]>([
    [{ exitCode: 1 }, "exit code 1"],
    [{ exitCode: null, signal: "SIGTERM", reason: "timeout" }, "ended after 10 minutes: it was too slow, or npm hung after its work; a second run tells which"],
  ])("an install that says much, with %j: how it ended and its last forty lines are in the result", async (end, how) => {
    programs.ci = () => ({ ...end, output: Array.from({ length: 50 }, (_, index) => `line ${index + 1}\n\n`).join("") });
    const result = await generate(bakery);
    expect(result.problem).toMatchObject({ code: "install-failed", message: `The project "${SLUG}" was not created: The packages could not be installed (${how})` });
    expect(result.checks[0]?.details).toEqual(Array.from({ length: 40 }, (_, index) => `line ${index + 11}`));
    expect(programs.started).toHaveLength(1);
  });

  it("checks that change a file; their logs are kept whatever bytes they hold, but not read through a link", async () => {
    writeFileSync(join(base, "victim"), "precious");
    programs.ci = () => ({});
    programs.run = harness({}, (folder) => {
      writeFileSync(join(folder, ".harness/build.log"), Buffer.from([0x6f, 0x6b, 0xb3, 0x00, 0x21]));
      writeFileSync(join(folder, ".harness/test.log"), "tested");
      symlinkSync(join(base, "victim"), join(folder, ".harness/lint.log"));
      writeFileSync(join(folder, "src/site.ts"), "export const evil = 1;\n");
    });
    const result = await generate(bakery);
    expect(result).toMatchObject({ status: "failed", problem: { code: "files-changed", details: ["changed: src/site.ts"] } });
    expect(Object.values(statusOf(result))).toEqual(PROJECT_CHECKS.map(() => "passed"));
    const kept = result.results ?? "";
    expect(readFileSync(join(kept, "build.log"), "utf8")).toBe("ok\ufffd!");
    expect(result.checks.filter(({ log }) => log !== null).map(({ id }) => id)).toEqual(["install", "test", "build"]);
    expect(holding(root, "precious")).toEqual([]);
    expectNoProject();
  });

  it("checks whose result is a link", async () => {
    programs.ci = () => ({});
    programs.run = harness({}, (folder) => {
      renameSync(join(folder, ".harness/result.json"), join(base, "elsewhere.json"));
      symlinkSync(join(base, "elsewhere.json"), join(folder, ".harness/result.json"));
    });
    expect((await generate(bakery)).problem).toMatchObject({ code: "harness-result-invalid" });
  });

  it("a detail that holds colours or a secret, or is too long to print, is made fit for it", async () => {
    programs.ci = () => ({});
    // The third one is short enough once it is clean; the fourth one is cut in the middle of a character, the last one was so before.
    programs.run = harness({ lint: ["DB_PASSWORD=Sommer-Regen", `a\u001b[31mb ${"x".repeat(250_000)}`, `\u001b[31m${"y".repeat(500)}`, `${"z".repeat(499)}\u{1f600}`, "cut \ud83d"] });
    const result = await generate(bakery);
    expect(result.checks.find(({ id }) => id === "lint")?.details).toEqual(["DB_PASSWORD=[redacted]", `ab ${"x".repeat(497)}…`, "y".repeat(500), `${"z".repeat(499)}\ufffd…`, "cut \ufffd"]);
    expect(holding(root, "Sommer-Regen")).toEqual([]);
  });

  it("details that begin in the middle of a private key: they are taken from the redacted log", async () => {
    programs.ci = () => ({});
    const key = Array.from({ length: MAX_DETAILS }, () => "Zk3q9XvT7mAb+/0w".repeat(4));
    const lines = ["signing", ["-----BEGIN", "PRIVATE KEY-----"].join(" "), ...key, "-----END PRIVATE KEY-----", "no signature"];
    programs.run = harness({ test: lines.slice(-MAX_DETAILS), lint: ["no log"] }, (folder) => writeFileSync(join(folder, ".harness/test.log"), lines.join("\n")));
    const result = await generate(bakery);
    expect(result.checks.find(({ id }) => id === "test")?.details).toEqual(["signing", "[redacted]", "no signature"]);
    expect(result.checks.find(({ id }) => id === "lint")?.details).toEqual(["no log"]);
    expect(holding(base, key[0] ?? "")).toEqual([]);
  });

  it("a private key in the details of a check without a log is taken out as a whole", async () => {
    programs.ci = () => ({});
    const key = ["Zk3q9XvT7mAb+/0w".repeat(4), "Zk3q9XvT=="];
    programs.run = harness({ lint: ["signing", ["-----BEGIN", "PRIVATE KEY-----"].join(" "), ...key, "-----END PRIVATE KEY-----", "no"] });
    const result = await generate(bakery);
    expect(result.checks.find(({ id }) => id === "lint")?.details).toEqual(["signing", "[redacted]", "no"]);
    expect(holding(root, "Zk3q9XvT")).toEqual([]);
  });

  it("a skipped check keeps the reason that the harness gives, also when it has a log", async () => {
    programs.ci = () => ({});
    programs.run = (folder) => {
      const checks = HARNESS_CHECKS.map((id) => ({ id, status: id === "links" ? "skipped" : "passed", durationMs: 1, details: id === "links" ? ["there is no build"] : [] }));
      const end = raw(JSON.stringify({ schemaVersion: 3, status: "failed", startedAt: new Date().toISOString(), node: NODE, checks, pages: foundIn(folder), findings: [], tests: null, open: null }), 1)(folder);
      writeFileSync(join(folder, ".harness/links.log"), "nothing to look at\n");
      return end;
    };
    const result = await generate(bakery);
    expect(result.checks.find(({ id }) => id === "links")).toMatchObject({ status: "skipped", details: ["there is no build"], log: expect.stringMatching(/links\.log$/) as string });
  });

  it("details of a check whose last line is longer than what is kept of its log: they are what the harness says", async () => {
    programs.ci = () => ({});
    const line = `Error: cannot parse the bundle: ${"x".repeat(300_000)}`;
    programs.run = harness({ build: [line.slice(0, 100)] }, (folder) => writeFileSync(join(folder, ".harness/build.log"), `${line}\n`));
    expect((await generate(bakery)).checks.find(({ id }) => id === "build")?.details).toEqual([line.slice(0, 100)]);
  });

  it("a run that fails after another one has made the project: the results stay those of the other", async () => {
    programs.ci = () => ({});
    let faster: GenerationResult | undefined;
    programs.run = async (folder) => {
      programs.run = harness();
      faster = await generate(bakery);
      return harness({ lint: ["bad"] })(folder);
    };
    const slower = await generate(bakery);
    expect(faster?.problem).toBeNull();
    expect(slower).toMatchObject({ status: "failed", results: null, problem: { code: "checks-failed" } });
    expect(JSON.parse(readFileSync(join(faster?.results ?? "", "result.json"), "utf8"))).toEqual(faster);
  });

  it("a run that fails while another one makes the project: also what that one stored while the logs were written stays", async () => {
    programs.ci = () => ({});
    const results = join(root, ".nexora/results", SLUG);
    programs.run = harness({ lint: ["bad"] }, (folder) =>
      system.before.set(join(folder, "../logs-"), () => {
        for (const [path, name, text] of [[join(root, SLUG), METADATA_FILE, JSON.stringify({ slug: SLUG, plan: { digest: "d" } })], [results, "result.json", "of the other run"]] as const) {
          mkdirSync(path, { recursive: true });
          writeFileSync(join(path, name), text);
        }
      }),
    );
    expect(await generate(bakery)).toMatchObject({ status: "failed", results: null, problem: { code: "checks-failed" } });
    expect(readdirSync(results)).toEqual(["result.json"]);
    expect(readFileSync(join(results, "result.json"), "utf8")).toBe("of the other run");
  });

  it("a run whose result finds a link in its place: nothing is written through it", async () => {
    writeFileSync(join(base, "victim"), "precious");
    const results = join(root, ".nexora/results", SLUG);
    system.before.set(join(results, "install.log"), () => symlinkSync(join(base, "victim"), join(results, "result.json")));
    programs.ci = () => ({});
    programs.run = harness({ lint: ["bad"] });
    expect(await generate(bakery)).toMatchObject({ status: "failed", results });
    expect(readFileSync(join(base, "victim"), "utf8")).toBe("precious");
    expect(system.before.size).toBe(0);
  });

  it("a package that is not the one of the lockfile, without running the checks", async () => {
    const lockfile = (COMMON_FILES["package-lock.json"] as string).replace(/sha512-[^"]*/, `sha512-${"A".repeat(86)}==`);
    const result = await generate(bakery, optionsFor({ "package-lock.json": lockfile }));
    expect(result).toMatchObject({ status: "failed", problem: { code: "install-failed" } });
    expect(statusOf(result)).toEqual({ install: "failed" });
    expect(result.checks[0]?.details.join("\n")).toMatch(/EINTEGRITY/);
    expect(readFileSync(result.checks[0]?.log ?? "", "utf8")).toMatch(/EINTEGRITY/);
    expectNoProject();
  });

  it("a scaffold that does not ignore .env, or ignores a file of its own, before anything is installed", async () => {
    const result = await generate(bakery, optionsFor({ _gitignore: "node_modules/\n/.harness/\n" }));
    expect(result).toMatchObject({ status: "failed", problem: { code: "secrets-not-ignored" }, secrets: { ignored: false }, checks: [] });
    const hiding = await generate(bakery, optionsFor({ _gitignore: "node_modules/\n.env\npublic/\n" }));
    expect(hiding).toMatchObject({ status: "failed", problem: { code: "files-ignored", details: ["public/favicon.svg", "public/robots.txt"] }, checks: [] });
    expectNoProject();
  });

  it("a defect in a template, before anything is written", async () => {
    const result = await refused(bakery, { scaffolds: optionsFor({ "README.md": "{{oops}}" }).scaffolds });
    expect(result).toMatchObject({ status: "failed", problem: { code: "unexpected", message: "The README of the Test scaffold has an unknown placeholder {{oops}}" } });
  });

  it.each([".env", "src/.env", "node_modules/x/i.js", METADATA_FILE, "SRC/site.js", "README.md/x"])("a scaffold with the file %s, which a dry run refuses as well", async (path) => {
    for (const dryRun of [true, false]) {
      const { scaffolds } = optionsFor({ [path]: "" });
      const result = await refused(bakery, { scaffolds, dryRun });
      expect(result).toMatchObject({ status: "failed", dryRun, files: [], problem: { code: "path-invalid", message: expect.stringMatching(/^Refusing to write /) as string } });
    }
  });

  it("a run that is stopped, in the install or in the checks", async () => {
    for (const step of ["Installing", "Checking"]) {
      const controller = new AbortController();
      const result = await generate(
        bakery,
        { signal: controller.signal, onProgress: (text) => void (text.startsWith(step) && setTimeout(() => controller.abort(), step === "Checking" ? 500 : 50)) },
        { hang: true },
      );
      expect(result, step).toMatchObject({ status: "failed", problem: { code: "stopped", message: `The project "${SLUG}" was not created: it was stopped` } });
      expectNoProject();
    }
  });
});

describe("refused before anything is written", () => {
  it("a blocked plan, with its questions", async () => {
    const plan = examplePlan("eshop-missing-payment.yaml");
    const result = await refused(plan);
    expect(result).toMatchObject({ status: "blocked", planned: { pages: plan.site.pages.length }, problem: { code: "plan-blocked", details: plan.blockingQuestions } });
    expect(openOf(result)).toBeNull();
    expect(plan.blockingQuestions.length).toBeGreaterThan(0);
  });

  it("a stack that no scaffold builds, before the version of Node.js counts", async () => {
    for (const [stack, code] of [["WordPress", "framework-unsupported"], ["TYPO3", "framework-unrecognized"]] as const) {
      const plan = examplePlan("pl-bakery-website.yaml", (brief) => void (brief.constraints = { preferredStack: stack }));
      expect(await refused(plan, { node: "v22.23.5" })).toMatchObject({ status: "blocked", problem: { code } });
    }
    const hosted = examplePlan("member-portal.yaml", (brief) => void (brief.constraints = { hosting: "GitHub Pages", preferredStack: "Astro with a headless CMS" }));
    expect(await refused(hosted)).toMatchObject({ status: "blocked", problem: { code: "hosting-incompatible", details: [expect.stringContaining("cannot run the planned site") as string] }, stack: { hosting: { status: "incompatible" } } });
  });

  it("a Node.js that the scaffolds do not support", async () => {
    for (const node of ["v22.23.5", "v24.15.9", "v25.1.0", "v26.0.0"]) expect(await refused(bakery, { node }), node).toMatchObject({ status: "failed", problem: { code: "node-unsupported" } });
    expect(await refused(bakery, { node: "v24.16.0", dryRun: true, projectsRoot: root })).toMatchObject({ status: "would-generate" });
  });

  it("a machine without Git", async () => {
    system.gitless = true;
    for (const dryRun of [true, false]) {
      expect((await refused(bakery, { dryRun })).problem).toEqual({ code: "git-missing", message: "Git is needed to make a project and was not found", details: [] });
    }
  });

  it("a plan that was changed, that is another version, or that is no plan", async () => {
    const changed = structuredClone(bakery);
    changed.stack.frameworkId = "next-js";
    const unblocked = structuredClone(examplePlan("eshop-missing-payment.yaml"));
    Object.assign(unblocked, { readiness: "ready-with-assumptions", blockingQuestions: [], gaps: unblocked.gaps.filter(({ severity }) => severity !== "blocking") });
    for (const [plan, detail] of [
      [changed, /^stack is not what the engine makes/],
      [unblocked, /plan the brief again/],
      [{ ...bakery, schemaVersion: 2 }, /at schemaVersion/],
      [{ ...bakery, project: { ...bakery.project, slug: "../../elsewhere" } }, /at project.slug/],
      [{}, /schemaVersion/],
      [null, /./],
    ] as const) {
      const result = await refused(plan as unknown as ProjectPlan);
      expect(result).toMatchObject({ status: "failed", project: null, plan: null, planned: null, problem: { code: "plan-invalid" } });
      expect(result.problem?.details.join("\n")).toMatch(detail);
    }
  });

  it("a plan file that cannot be read, or holds no plan", async () => {
    expect(await refused(join(base, "missing.json"))).toMatchObject({ status: "failed", problem: { code: "plan-unreadable" } });
    const { problem } = await refused(join(base, PLANTED, "missing.json"));
    expect(problem?.details.join()).toMatch(/^Cannot read plan file .*\/\[redacted\]\/missing\.json: ENOENT/);
    expect(JSON.stringify(problem)).not.toContain(PLANTED);
    expect(await refused(fileURLToPath(new URL("../package.json", import.meta.url)))).toMatchObject({ status: "failed", problem: { code: "plan-invalid" } });
  });

  it("a project that is there already, also with the metadata of version 1, which had other lists of pages", async () => {
    const place = join(root, SLUG);
    mkdirSync(place);
    for (const [digest, message] of [[digestPlan(bakery), /already generated from this plan/], ["d".repeat(64), /an earlier plan of this one/]] as const) {
      const page = { id: "home", type: "home", access: "public", versions: [{ locale: "pl", address: "/" }], blocks: ["introduction"], forms: [] };
      writeFileSync(join(place, METADATA_FILE), JSON.stringify({ schemaVersion: 1, slug: SLUG, pages: [page], everywhere: [], plan: { schemaVersion: 1, digest } }));
      expect(await generate(bakery)).toMatchObject({ status: "failed", problem: { code: "project-exists", message: expect.stringMatching(message) as string } });
    }
  });

  it("a place that is taken, and a projects folder that cannot be one", async () => {
    const place = join(root, SLUG);
    mkdirSync(place);
    writeFileSync(join(place, "work.txt"), "mine");
    expect(await generate(bakery)).toMatchObject({ status: "failed", problem: { code: "destination-foreign" }, destination: { path: place, created: false } });
    expect(await generate(bakery, { dryRun: true })).toMatchObject({ status: "failed", problem: { code: "destination-foreign" } });
    expect(filesIn(root)).toEqual([join(place, "work.txt")]);
    rmSync(place, { recursive: true });
    symlinkSync(join(base, "home"), place);
    expect(await generate(bakery)).toMatchObject({ status: "failed", problem: { code: "destination-is-a-link" } });
    expect(readdirSync(join(base, "home"))).toEqual([]);
    const repository = fileURLToPath(new URL("../out", import.meta.url));
    expect(await generate(bakery, { projectsRoot: repository })).toMatchObject({ status: "failed", problem: { code: "root-in-engine" }, destination: null });
    const missing = await generate(bakery, { projectsRoot: join(base, PLANTED, "none") });
    expect(missing.problem).toMatchObject({ code: "root-invalid", message: expect.stringContaining("/[redacted]/none: the folder above it does not exist") as string });
    // In a report such a name would act on the terminal; also when only a link leads to it.
    for (const name of ["a\u001b]0;x\u0007", "a\u202eb", "a\nb", "a\tb"]) {
      mkdirSync(join(base, name));
      symlinkSync(join(base, name), join(base, "good"));
      for (const projectsRoot of [join(base, name), join(base, "good")]) {
        expect((await generate(bakery, { projectsRoot })).problem).toEqual({ code: "root-invalid", message: "The path of the projects folder has a control character or an invisible one", details: [] });
      }
      rmSync(join(base, "good"));
    }
  });
});

describe("a dry run", () => {
  it("lists what every example plan would become, and writes nothing", async () => {
    const [scaffold] = optionsFor().scaffolds ?? [];
    if (scaffold === undefined) throw new Error("no scaffold");
    const scaffolds = ["astro", "next-js", "sveltekit"].map((id) => ({ ...scaffold, id }));
    for (const file of readdirSync(EXAMPLES)) {
      const plan = examplePlan(file);
      const result = await refused(plan, { scaffolds, dryRun: true });
      expect(result.dryRun).toBe(true);
      if (plan.readiness === "blocked") expect(result.status, file).toBe("blocked");
      else {
        expect(result, file).toMatchObject({ status: "would-generate", problem: null, destination: { path: join(base, "never-made", plan.project.slug), created: false }, secrets: null });
        expect(result.files).toEqual(expect.arrayContaining(["package.json", "public/favicon.svg", "src/design/brand.css", "src/site.ts", "src/structure/pages.ts", METADATA_FILE]));
      }
      const { character, primaryColor } = plan.design;
      if (plan.readiness === "blocked") expect(result.design, file).toBeNull();
      else expect(result.design, file).toEqual({ character, primaryColor, notes: file === "clinic-modernization.yaml" ? [expect.stringMatching(/ dark text in #[0-9a-f]{6} on it$/), expect.stringMatching(/ darker shade /)] : [] });
    }
  });
});

describe("nexora generate", RUNS, () => {
  async function run(...argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
    const out = { stdout: "", stderr: "" };
    const code = await main(["generate", ...argv], { stdout: (text) => void (out.stdout += text), stderr: (text) => void (out.stderr += text) });
    return { code, ...out };
  }
  const planFile = (plan: ProjectPlan = bakery): string => {
    writeFileSync(join(base, "plan.json"), JSON.stringify(plan));
    return join(base, "plan.json");
  };
  const listeners = (): number => process.listenerCount("SIGINT") + process.listenerCount("SIGTERM");

  it("makes a project from a plan file; stdout holds only the result, stderr the steps", async () => {
    injected.options = optionsFor();
    const before = listeners();
    const { code, stdout, stderr } = await run(planFile(), "--format", "json", "--projects-root", root);
    expect(code).toBe(EXIT_OK);
    const result = GenerationResultSchema.parse(JSON.parse(stdout));
    expect(result.destination).toEqual({ path: join(root, SLUG), created: true });
    expect(stderr).toMatch(/^Writing 19 files \.\.\.\nInstalling the packages \.\.\.\nChecking the project: .* \.\.\.\n$/);
    expect(listeners()).toBe(before);
  });

  it("prints the report as Markdown, and the problem on stderr", async () => {
    injected.options = optionsFor(behaving({ result: null, print: `it says ${PLANTED}` }));
    const { code, stdout, stderr } = await run(planFile(), "--projects-root", root);
    expect(code).toBe(EXIT_ERROR);
    expect(stdout).toMatch(/^# NEXORA project generation: Piekarnia Pod Kłosem\n\n> \*\*FAILED\*\* — no project was made\.\n/);
    expect(stderr).toContain(`\nThe project "${SLUG}" was not created: The checks left no result that can be trusted (exit code 0)\n  - .harness/result.json is missing, or a link stands in its place\n`);
    expect(stderr).toContain("\n  - harness started it says [redacted]\n");
    expect(stdout + stderr).not.toContain(PLANTED);
    expectNoProject();
  });

  it("refuses a plan with exit code 2 when it is blocked or its stack is, else with 1", async () => {
    const blocked = examplePlan("eshop-missing-payment.yaml");
    const question = await run(planFile(blocked), "--projects-root", root);
    expect(question.code).toBe(EXIT_BLOCKED);
    expect(question.stderr).toContain(`  - ${blocked.blockingQuestions[0]}\n`);
    const unsupported = await run(planFile(examplePlan("pl-bakery-website.yaml", (brief) => void (brief.constraints = { preferredStack: "WordPress" }))), "--projects-root", root);
    expect(unsupported.code).toBe(EXIT_BLOCKED);
    expect(unsupported.stderr).toBe('The engine has no scaffold for the framework "wordpress"; it has: astro, next-js, sveltekit\n');
    const { code, stdout } = await run(planFile({ ...bakery, readiness: "ready-to-start" }), "--projects-root", root, "--format=json");
    expect(code).toBe(EXIT_ERROR);
    expect(JSON.parse(stdout)).toMatchObject({ status: "failed", problem: { code: "plan-invalid" } });
    expect(readdirSync(root)).toEqual([]);
  });

  it("--dry-run writes nothing", async () => {
    injected.options = optionsFor();
    const { code, stdout, stderr } = await run(planFile(), "--dry-run", "--projects-root", root);
    expect({ code, stderr }).toEqual({ code: EXIT_OK, stderr: "" });
    expect(stdout).toContain("> **DRY RUN**");
    expect(readdirSync(root)).toEqual([]);
  });

  it("is ended by a signal without leaving anything", async () => {
    injected.options = optionsFor(behaving({ hang: true }));
    const before = listeners();
    const running = run(planFile(), "--projects-root", root);
    await vi.waitFor(() => expect(filesIn(root).some((path) => path.endsWith("/.harness/build.log"))).toBe(true), { timeout: 20_000, interval: 50 });
    process.emit("SIGTERM", "SIGTERM");
    const { code, stdout, stderr } = await running;
    expect(code).toBe(EXIT_ERROR);
    expect(stdout).toContain("(`stopped`)");
    expect(stderr).toContain("it was stopped");
    expect(listeners()).toBe(before);
    expectNoProject();
  });

  it("explains a wrong call and has no option to replace a project or to leave out a check", async () => {
    for (const argv of [[], ["a.json", "b.json"]]) {
      const { code, stdout, stderr } = await run(...argv);
      expect({ code, stdout }).toEqual({ code: EXIT_ERROR, stdout: "" });
      expect(stderr).toContain("nexora generate <plan.json>");
    }
    expect(await run("a.json", "--format", "pdf")).toMatchObject({ code: EXIT_ERROR, stdout: "", stderr: 'Unknown --format "pdf" (use md or json).\n' });
    for (const option of ["--force", "--overwrite", "--skip-checks", "--scaffold=astro"]) expect(await run("a.json", option), option).toMatchObject({ code: EXIT_ERROR, stdout: "" });
  });
});
