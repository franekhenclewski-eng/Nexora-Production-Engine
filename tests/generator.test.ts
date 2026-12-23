/**
 * Whole runs of the generator with a scaffold made for the tests (generator-scaffold.ts): a project that is made, and every
 * way in which none is. npm and Git run for real, without a network. Folders and processes: project-workspace.test.ts and
 * project-processes.test.ts.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EXIT_BLOCKED, EXIT_ERROR, EXIT_OK, main } from "../src/cli.js";
import type * as Generate from "../src/generator/generate.js";
import type { GenerateOptions, GenerationResult, ProjectPlan } from "../src/index.js";
import { buildPlan, digestPlan, generateProject, GenerationResultSchema, loadBriefFile, METADATA_FILE, ProjectMetadataSchema } from "../src/index.js";
import type { Behaviour } from "./generator-scaffold.js";
import { behaving, COMMON_FILES, testScaffold } from "./generator-scaffold.js";

/** What the command cannot be given: the scaffold and the Node.js version of the tests. */
const injected = vi.hoisted((): { options: GenerateOptions } => ({ options: {} }));
vi.mock("../src/generator/generate.js", async (original) => {
  const real = await original<typeof Generate>();
  return { ...real, generateProject: (input: string | ProjectPlan, options: GenerateOptions) => real.generateProject(input, { ...injected.options, ...options }) };
});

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
  injected.options = {};
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

let made = 0;
const optionsFor = (files: Record<string, string> = {}): GenerateOptions => ({
  projectsRoot: root,
  home: join(base, "home"),
  node: NODE,
  scaffolds: [testScaffold(join(shared, String(++made)), files)],
  source: { ...process.env, PLANTED_TOKEN: PLANTED },
});
/** A run whose result has the format it promises. */
async function generate(input: string | ProjectPlan, more: GenerateOptions = {}, behaviour: Behaviour = {}): Promise<GenerationResult> {
  const result = await generateProject(input, { ...optionsFor(behaving(behaviour)), ...more });
  expect(GenerationResultSchema.parse(result)).toEqual(result);
  return result;
}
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
  const git = (...args: string[]): string => execFileSync("git", ["-C", join(root, SLUG), ...args], { encoding: "utf8", env: { PATH: process.env["PATH"], GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).trim();

  it("is installed, checked and committed, and says what it was made from", async () => {
    const steps: string[] = [];
    const result = await generate(bakery, { onProgress: (step) => steps.push(step) }, { print: `SOME_TOKEN=${PLANTED}` });
    expect(result.problem).toBeNull();
    expect(result.warnings.filter((warning) => !/ is above the projects: /.test(warning))).toEqual([]);
    expect(result).toMatchObject({
      status: result.warnings.length > 0 ? "generated-with-warnings" : "generated",
      project: { slug: SLUG, name: "Piekarnia Pod Kłosem" },
      plan: { digest: digestPlan(bakery), planningDate: "2026-12-23" },
      stack: { frameworkId: "astro", frameworkVersion: "1.2.3", hosting: { status: "not-chosen" } },
      scaffold: { id: "astro", version: 7 },
      destination: { path: join(root, SLUG), created: true },
      secrets: { ignored: true, variables: ["CONTENT_KEY"] },
    });
    expect(Object.values(statusOf(result))).toEqual(Array(8).fill("passed"));
    expect(steps.map((step) => step.split(" ")[0])).toEqual(["Writing", "Installing", "Checking"]);
    expect(result.limitations.join("\n")).toMatch(/contact-form, gallery, maps/);

    // The project: exactly the listed files, committed, clean, with its own metadata.
    expect(git("log", "--format=%H %an")).toBe(`${result.commit} NEXORA Production Engine`);
    expect(git("ls-files").split("\n").sort()).toEqual([...result.files].sort());
    expect(git("status", "--porcelain")).toBe("");
    const metadata = ProjectMetadataSchema.parse(JSON.parse(readFileSync(join(root, SLUG, METADATA_FILE), "utf8")));
    expect(metadata).toMatchObject({ slug: SLUG, plan: { digest: digestPlan(bakery) }, generatedAt: result.startedAt, locales: ["pl"] });
    expect(existsSync(join(root, SLUG, "node_modules/test-framework/package.json"))).toBe(true);

    // The results of the run: a copy of the result, and the logs that it names.
    const results = join(root, ".nexora/results", SLUG);
    expect(result.results).toBe(results);
    expect(JSON.parse(readFileSync(join(results, "result.json"), "utf8"))).toEqual(result);
    expect(result.checks.filter(({ log }) => log !== null).map(({ log }) => log)).toEqual([join(results, "install.log"), join(results, "build.log")]);
    expect(readFileSync(join(results, "build.log"), "utf8")).toBe("SOME_TOKEN=[redacted]");
    // The secret stands where the harness itself wrote it, in the ignored folder, and nowhere else.
    expect(holding(root, PLANTED)).toEqual([join(root, SLUG, ".harness/build.log"), join(root, SLUG, "harness/behaviour.json")]);
    // The brief stays outside: its purpose, its notes, its features.
    for (const text of [bakery.project.purpose, ...bakery.brief.features]) expect(holding(root, text), text).toEqual([]);
    expect(readdirSync(join(base, "t"))).toEqual([]);

    // A second run leaves it alone.
    const again = await generate(bakery);
    expect(again).toMatchObject({ status: "failed", problem: { code: "project-exists" }, destination: { created: false } });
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
});

describe("a project that is not good is not made", RUNS, () => {
  it("a failed build", async () => {
    const result = await generate(bakery, {}, { print: `value ${PLANTED}`, fail: ["build"] });
    expect(result).toMatchObject({ status: "failed", commit: null, destination: { created: false }, problem: { code: "checks-failed" } });
    expect(statusOf(result)).toMatchObject({ install: "passed", test: "passed", build: "failed", links: "skipped", responsive: "skipped" });
    expect(result.checks.find(({ id }) => id === "build")?.details).toEqual(["build says no value [redacted]"]);
    expectNoProject();
    expect(JSON.parse(readFileSync(join(result.results ?? "", "result.json"), "utf8"))).toEqual(result);
    expect(JSON.stringify(result)).not.toContain(PLANTED);
    expect(holding(base, PLANTED)).toEqual([]);
  });

  it.each<[string, Behaviour, string, RegExp]>([
    ["a check that fails after a good build", { fail: ["lint"] }, "checks-failed", /Not every check passed: lint failed$/],
    ["a result that is no JSON", { result: `{ "status": "passed", ${PLANTED}` }, "harness-result-invalid", /no result that can be trusted$/],
    ["a result without its checks", { result: '{"schemaVersion":1,"status":"passed"}' }, "harness-result-invalid", /no result that can be trusted$/],
    ["a good result with another exit code", { exit: 3 }, "harness-result-invalid", /no result that can be trusted$/],
  ])("%s", async (_name, behaviour, code, message) => {
    const result = await generate(bakery, {}, behaviour);
    expect(result).toMatchObject({ status: "failed", commit: null, problem: { code, message: expect.stringMatching(message) as string } });
    // What an untrusted result says is not taken over.
    expect(Object.keys(statusOf(result))).toHaveLength(code === "checks-failed" ? 8 : 1);
    expect(JSON.stringify(result)).not.toContain(PLANTED);
    expectNoProject();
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

  it("a scaffold that does not ignore .env, before anything is installed", async () => {
    const result = await generate(bakery, optionsFor({ _gitignore: "node_modules/\n/.harness/\n" }));
    expect(result).toMatchObject({ status: "failed", problem: { code: "secrets-not-ignored" }, secrets: { ignored: false }, checks: [] });
    expectNoProject();
  });

  it("a defect in a template, before anything is written", async () => {
    const result = await refused(bakery, { scaffolds: optionsFor({ "README.md": "{{oops}}" }).scaffolds });
    expect(result).toMatchObject({ status: "failed", problem: { code: "unexpected", message: "The README of the Test scaffold has an unknown placeholder {{oops}}" } });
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
    expect(result).toMatchObject({ status: "blocked", problem: { code: "plan-blocked", details: plan.blockingQuestions } });
    expect(plan.blockingQuestions.length).toBeGreaterThan(0);
  });

  it("a stack that no scaffold builds, before the version of Node.js counts", async () => {
    for (const [stack, code] of [["WordPress", "framework-unsupported"], ["TYPO3", "framework-unrecognized"]] as const) {
      const plan = examplePlan("pl-bakery-website.yaml", (brief) => void (brief.constraints = { preferredStack: stack }));
      expect(await refused(plan, { node: "v22.23.5" })).toMatchObject({ status: "blocked", problem: { code } });
    }
    const hosted = examplePlan("member-portal.yaml", (brief) => void (brief.constraints = { hosting: "GitHub Pages", preferredStack: "Astro with a headless CMS" }));
    expect(await refused(hosted)).toMatchObject({ status: "blocked", problem: { code: "hosting-incompatible" }, stack: { hosting: { status: "incompatible" } } });
  });

  it("a Node.js that the scaffolds do not support", async () => {
    for (const node of ["v22.23.5", "v24.15.9", "v25.1.0", "v26.0.0"]) expect(await refused(bakery, { node }), node).toMatchObject({ status: "failed", problem: { code: "node-unsupported" } });
    expect(await refused(bakery, { node: "v24.16.0", dryRun: true, projectsRoot: root })).toMatchObject({ status: "would-generate" });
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
      expect(result).toMatchObject({ status: "failed", project: null, plan: null, problem: { code: "plan-invalid" } });
      expect(result.problem?.details.join("\n")).toMatch(detail);
    }
  });

  it("a plan file that cannot be read, or holds no plan", async () => {
    expect(await refused(join(base, "missing.json"))).toMatchObject({ status: "failed", problem: { code: "plan-unreadable" } });
    expect(await refused(fileURLToPath(new URL("../package.json", import.meta.url)))).toMatchObject({ status: "failed", problem: { code: "plan-invalid" } });
  });

  it("a place that is taken, and a projects folder that cannot be one", async () => {
    const place = join(root, SLUG);
    mkdirSync(place);
    writeFileSync(join(place, "work.txt"), "mine");
    expect(await generate(bakery)).toMatchObject({ status: "failed", problem: { code: "destination-foreign" }, destination: { path: place, created: false } });
    expect(filesIn(root)).toEqual([join(place, "work.txt")]);
    rmSync(place, { recursive: true });
    symlinkSync(join(base, "home"), place);
    expect(await generate(bakery)).toMatchObject({ status: "failed", problem: { code: "destination-is-a-link" } });
    expect(readdirSync(join(base, "home"))).toEqual([]);
    const repository = fileURLToPath(new URL("../out", import.meta.url));
    expect(await generate(bakery, { projectsRoot: repository })).toMatchObject({ status: "failed", problem: { code: "root-in-engine" }, destination: null });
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
        expect(result.files).toEqual(expect.arrayContaining(["package.json", "src/site.ts", METADATA_FILE]));
      }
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
    expect(stderr).toMatch(/^Writing 14 files \.\.\.\nInstalling the packages \.\.\.\nChecking the project: .* \.\.\.\n$/);
    expect(listeners()).toBe(before);
  });

  it("prints the report as Markdown, and the problem on stderr", async () => {
    injected.options = optionsFor(behaving({ result: null, print: PLANTED }));
    const { code, stdout, stderr } = await run(planFile(), "--projects-root", root);
    expect(code).toBe(EXIT_ERROR);
    expect(stdout).toMatch(/^# NEXORA project generation: Piekarnia Pod Kłosem\n\n> \*\*FAILED\*\* — no project was made\.\n/);
    expect(stderr).toContain(`No project was made: The project "${SLUG}" was not created: The checks left no result that can be trusted\n  - Cannot read harness result `);
    expect(stdout + stderr).not.toContain(PLANTED);
    expectNoProject();
  });

  it("refuses a plan with exit code 2 when it is blocked or its stack is, else with 1", async () => {
    const blocked = examplePlan("eshop-missing-payment.yaml");
    const question = await run(planFile(blocked), "--projects-root", root);
    expect(question.code).toBe(EXIT_BLOCKED);
    expect(question.stderr).toContain(`  - ${blocked.blockingQuestions[0]}\n`);
    // The engine's own list of scaffolds is still empty.
    expect((await run(planFile(), "--projects-root", root)).code).toBe(EXIT_BLOCKED);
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
