/**
 * The three scaffolds of the engine and the files that every example plan gets from them, without installing anything
 * (ADR-0005 to 0007). Whole projects, with their packages and all checks: example-projects.ts (npm run check:projects).
 *
 * scaffold-versions.json holds a digest of the templates of each scaffold. After a change of a template, raise `version` of
 * every scaffold that uses it in src/generator/scaffold.ts and run
 *
 *   UPDATE_SCAFFOLDS=1 npx vitest run tests/scaffolds.test.ts
 *
 * which is refused in CI, and for a scaffold whose version was not raised.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { projectMetadata } from "../src/generator/metadata.js";
import { findProgram } from "../src/generator/project/child.js";
import { projectPaths } from "../src/generator/project/workspace.js";
import { ciMinutes } from "../src/generator/limits.js";
import { BRAND_FILE, brandCss, faviconSvg, renderScaffold, templateFiles, TRIAL } from "../src/generator/render.js";
import type { RenderedFile } from "../src/generator/render.js";
import { PROJECT_NODE, SCAFFOLDS } from "../src/generator/scaffold.js";
import type { Scaffold } from "../src/generator/scaffold.js";
import { resolveStack } from "../src/generator/stack.js";
import { STRUCTURE_FILE, structureFile } from "../src/generator/structure.js";
import type { ProjectPlan } from "../src/index.js";
import { buildPlan, DESIGN_CHARACTERS, digestPlan, generateProject, loadBriefFile, validateBrief } from "../src/index.js";
import { inline } from "../src/report/markdown.js";
import { exampleBriefs, isChosen, VARIANTS } from "./example-briefs.js";
import { FOUND_IN, testScaffold } from "./generator-scaffold.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-scaffolds-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const EXAMPLES = join(ROOT, "examples/briefs");
const plans = readdirSync(EXAMPLES).map((file): [string, ProjectPlan] => {
  const loaded = loadBriefFile(join(EXAMPLES, file));
  if (!loaded.ok) throw new Error(loaded.pretty);
  return [file, buildPlan(loaded.brief, { today: "2026-12-23" })];
});
const ready = plans.filter(([, plan]) => plan.readiness !== "blocked");
const scaffoldOf = (plan: ProjectPlan): Scaffold => {
  const resolution = resolveStack(plan, SCAFFOLDS);
  if (!resolution.ok) throw new Error(resolution.message);
  return resolution.scaffold;
};
/** A plan for one variant of a scaffold. */
function planFor(scaffold: Scaffold, runtime: string, name = "Acme"): ProjectPlan {
  const features = [runtime === "server" ? "Member login" : "Contact form"];
  const valid = validateBrief({ project: { name, purpose: "Company site" }, goals: { primaryOutcome: "More calls" }, audience: { primary: "Local clients" }, features, constraints: { preferredStack: scaffold.name } });
  if (!valid.ok) throw new Error(valid.errors.join("\n"));
  const plan = buildPlan(valid.brief, { today: "2026-12-23" });
  expect(plan.stack).toMatchObject({ frameworkId: scaffold.id, runtime });
  return plan;
}
const variants = SCAFFOLDS.flatMap((scaffold) => scaffold.runtimes.map((runtime): [string, Scaffold, string] => [`${scaffold.id} ${runtime}`, scaffold, runtime]));

describe("the pre-push hook of a project", () => {
  it("lets main be created, and refuses to change or delete it", () => {
    const [none, some] = ["0".repeat(40), "1".repeat(40)];
    const push = (line: string) => spawnSync("sh", [join(ROOT, "templates/common/.githooks/pre-push")], { input: `${line}\n` }).status;
    expect([
      push(`refs/heads/main ${some} refs/heads/main ${none}`),
      push(`refs/heads/main ${some} refs/heads/main ${some}`),
      push(`(delete) ${none} refs/heads/main ${some}`),
      push(`HEAD^{/two fix} ${some} refs/heads/main ${some}`),
      push(`refs/heads/x ${some} refs/heads/x ${some}`),
    ]).toEqual([0, 1, 1, 1, 0]);
  });
});

describe("the version of a scaffold", () => {
  const FILE = fileURLToPath(new URL("scaffold-versions.json", import.meta.url));
  type Versions = Record<string, { version: number; digest: string }>;

  /** The files that no template holds: the look, of each kind and with colours of a client, and the pages of a small site and of a large one. */
  const written = [
    ...DESIGN_CHARACTERS.flatMap((character) => [null, "#ffd400", "#1f5a3c"].flatMap((primaryColor) => [brandCss, faviconSvg].map((write) => write({ character, primaryColor })))),
    ...plans.filter(([file]) => ["saas-landing-minimal.yaml", "en-outdoor-shop.yaml"].includes(file)).map(([, plan]) => structureFile(plan)),
  ];

  /** Path, executable bit and content of every template file of a scaffold, the common ones included, what the engine adds, and the folder of its favicon. */
  function digestOf(scaffold: Scaffold): string {
    const folders = new Set(scaffold.runtimes.flatMap((runtime) => scaffold.templates(runtime)));
    const entries = [...folders].flatMap((folder) =>
      templateFiles(folder).map((path) => {
        const file = join(folder, path);
        return JSON.stringify([relative(ROOT, file), (statSync(file).mode & 0o100) !== 0, createHash("sha256").update(readFileSync(file)).digest("hex")]);
      }),
    );
    return createHash("sha256").update([...entries.sort(), scaffold.publicFolder, ...written].join("\n")).digest("hex");
  }
  const current: Versions = Object.fromEntries(SCAFFOLDS.map((scaffold) => [scaffold.id, { version: scaffold.version, digest: digestOf(scaffold) }]));

  /** The scaffolds whose templates are not those of the version they state. */
  const changed = (known: Versions, now: Versions): string[] => Object.keys(now).filter((id) => known[id]?.version === now[id]?.version && known[id]?.digest !== now[id]?.digest);
  const RAISE = "the templates, or a file that the engine writes (brand.css, the favicon, src/structure/pages.ts), changed: raise the version of these scaffolds in src/generator/scaffold.ts, then run UPDATE_SCAFFOLDS=1 npx vitest run tests/scaffolds.test.ts";

  it("rises with every change of its templates", () => {
    const known = JSON.parse(readFileSync(FILE, "utf8")) as Versions;
    expect(changed(known, current), RAISE).toEqual([]);
    if (process.env["UPDATE_SCAFFOLDS"] === "1") {
      expect(process.env["CI"] ?? "", "UPDATE_SCAFFOLDS=1 is refused in CI").toMatch(/^(?:|false)$/);
      writeFileSync(FILE, `${JSON.stringify(current, null, 2)}\n`);
    } else {
      expect(current, "run UPDATE_SCAFFOLDS=1 npx vitest run tests/scaffolds.test.ts and commit scaffold-versions.json").toEqual(known);
    }
  });

  it("is asked for when the digest is another one, and not once it was raised", () => {
    const known = { a: { version: 1, digest: "x" }, b: { version: 1, digest: "x" } };
    expect(changed(known, { a: { version: 1, digest: "y" }, b: { version: 1, digest: "x" } })).toEqual(["a"]);
    expect(changed(known, { a: { version: 2, digest: "y" }, new: { version: 1, digest: "z" } })).toEqual([]);
  });
});

/** Text of the files, by path. */
const textOf = (files: readonly RenderedFile[]): Map<string, string> => new Map(files.map(({ path, content }) => [path, content.toString()]));

/** What must be true of the files of a project, whatever its plan. */
function checkFiles(plan: ProjectPlan, scaffold: Scaffold): RenderedFile[] {
  const { files, frameworkVersion, variables } = renderScaffold(scaffold, plan);
  const text = textOf(files);
  const read = (path: string): string => text.get(path) ?? `no ${path}`;

  // Every template file arrives, under its own name, at a path the workspace writes to; brand.css, the favicon and the pages come from the engine alone.
  const assertPath = projectPaths();
  for (const { path } of files) assertPath(path);
  const names = new Set(scaffold.templates(plan.stack.runtime).flatMap(templateFiles).map((path) => path.replace(/^_/, ".").replace(".eslint", "eslint")));
  const favicon = `${scaffold.publicFolder}/favicon.svg`;
  expect([...text.keys()].sort()).toEqual([...names, BRAND_FILE, favicon, STRUCTURE_FILE].sort());
  expect(read(BRAND_FILE)).toBe(brandCss(plan.design));
  expect(read(favicon)).toBe(faviconSvg(plan.design));
  expect([...text.keys()]).toEqual(expect.arrayContaining([
    ".claude/settings.json", ".env.example", ".gitattributes", ".githooks/pre-commit", ".githooks/pre-push", ".github/main-ruleset.json", ".github/workflows/ci.yml", ".gitignore",
    ".npmrc", ".nvmrc", "README.md", "eslint.config.js", "harness/project.ts", "harness/run.ts", "harness/site.ts", "package-lock.json", "package.json", "src/site.ts", "tsconfig.json",
  ]));
  expect(files.filter(({ executable }) => executable).map(({ path }) => path)).toEqual([".githooks/pre-commit", ".githooks/pre-push"]);
  // The variable that opens closed pages: only with such pages, and read by the module of the variables.
  const expectedVariables = plan.site.pages.some(({ access }) => access !== "public") ? [TRIAL.variable] : [];
  expect(variables).toEqual(expectedVariables);
  expect(read("src/env.ts").includes(TRIAL.variable)).toBe(expectedVariables.length > 0);

  // The project's own CI has the time that the engine gives the install and the checks.
  const { jobs } = parse(read(".github/workflows/ci.yml")) as { jobs: Record<string, { "timeout-minutes": number }> };
  expect(jobs["verify"]?.["timeout-minutes"]).toBe(ciMinutes(plan));

  // The packages: the lockfile was made from this package.json, and the versions are exact.
  const { slug, name } = plan.project;
  type Manifest = Record<"name" | "version", string> & { engines: { node: string }; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const manifest = JSON.parse(read("package.json")) as Manifest;
  const lock = JSON.parse(read("package-lock.json")) as { name: string; packages: Record<string, Manifest> };
  expect([manifest.name, lock.name, lock.packages[""]?.name]).toEqual([slug, slug, slug]);
  for (const key of ["version", "engines", "dependencies", "devDependencies"] as const) expect(lock.packages[""]?.[key], key).toEqual(manifest[key]);
  for (const [dependency, version] of Object.entries({ ...manifest.devDependencies, ...manifest.dependencies })) {
    expect(lock.packages[`node_modules/${dependency}`]?.version, dependency).toBe(version);
  }
  expect(manifest.engines.node).toBe(`^${PROJECT_NODE.major}.${PROJECT_NODE.minor}.0`);

  // The name, the languages and the pages, as a program that imports them gets them.
  const importOf = (path: string): unknown => {
    const exports = {};
    new Function("exports", ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(exports);
    return exports;
  };
  expect(importOf("src/site.ts")).toEqual({ name, locales: plan.profile.locales });
  // Everything of the plan's site but where it comes from.
  const withoutOrigin = JSON.parse(JSON.stringify(plan.site), (key, value: unknown) => (["sources", "capability"].includes(key) ? undefined : value)) as object;
  expect(importOf(STRUCTURE_FILE)).toEqual({ structure: { ...withoutOrigin, runtime: plan.stack.runtime, onePage: plan.profile.type === "landing-page", indexing: plan.profile.indexing } });
  expect(read("README.md").split("\n")[0]).toBe(`# ${inline(name)}`);
  expect(read("README.md")).toContain(`Project id: ${slug}\n`);
  for (const [path, content] of text) {
    expect(content, path).not.toMatch(/\{\{\w+\}\}/);
    expect(content.includes("example-site") || (content.includes("Example site") && name !== "Example site"), path).toBe(false);
  }

  // A robots.txt that forbids would hide the mark of a page that search engines may not list, and a sitemap would name such a page.
  expect(files.map(({ path }) => path).filter((path) => /robots|sitemap/i.test(path))).toEqual([]);

  const metadata = projectMetadata(plan, scaffold, { planDigest: digestPlan(plan), frameworkVersion, generatedAt: "2026-12-23T10:00:00.000Z" });
  expect(metadata).toMatchObject({ slug, name, framework: { id: plan.stack.frameworkId, version: frameworkVersion }, runtime: plan.stack.runtime, scaffold: { id: scaffold.id, version: scaffold.version } });
  expect(metadata.pages.map(({ id }) => id)).toEqual(plan.site.pages.map(({ id }) => id));
  return [...files, { path: "nexora.project.json", content: JSON.stringify(metadata), executable: false }];
}

/** Every text of a brief. */
function wordsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(wordsOf) : [];
}

/** What the project check of these files says, with the harness that stands in them. It needs no packages. */
function projectCheck(files: readonly RenderedFile[]): { status: number | null; output: string } {
  const folder = mkdtempSync(join(base, "project-"));
  for (const { path, content, executable } of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content, { mode: executable ? 0o755 : 0o644 });
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "CI" && !name.startsWith("GIT_")));
  for (const args of [["init", "-q"], ["config", "core.hooksPath", ".githooks"], ["add", "."]]) execFileSync("git", args, { cwd: folder, env });
  const { status, stdout, stderr } = spawnSync(process.execPath, ["harness/project.ts"], { cwd: folder, env, encoding: "utf8" });
  return { status, output: stdout + stderr };
}

describe("the files of a project", { timeout: 60_000 }, () => {
  it("covers ten example plans and every scaffold", () => {
    expect(ready).toHaveLength(10);
    expect(new Set(ready.map(([, plan]) => scaffoldOf(plan).id))).toEqual(new Set(SCAFFOLDS.map(({ id }) => id)));
  });

  it.each(ready)("%s: complete, consistent, without the brief, and the project check finds no secret", (_file, plan) => {
    const files = checkFiles(plan, scaffoldOf(plan));
    // A short text such as "Blog" or "Vercel", and the address for examples, can stand in a template, too.
    const words = wordsOf(plan.brief).filter((text) => text.length > 12 && !plan.project.name.includes(text) && text !== "https://example.com");
    expect(words.length).toBeGreaterThan(3);
    const found = (text: string, part: readonly RenderedFile[]) => part.some(({ content }) => content.toString().includes(text));
    // A title of the plan is meant for visitors, also where it has the words of a wish, and it stands in the data file alone.
    const data = files.filter(({ path }) => path === STRUCTURE_FILE);
    const titles = new Set([...plan.site.pages.flatMap(({ versions, blocks }) => [versions, ...blocks.map((block) => block.titles)]), ...plan.site.everywhere.map((block) => block.titles)].flat().map(({ title }) => title));
    expect(words.filter((text) => found(text, files.filter((file) => !data.includes(file))))).toEqual([]);
    expect(words.filter((text) => found(text, data) && !titles.has(text))).toEqual([]);
    expect(projectCheck(files)).toEqual({ status: 0, output: "Project check passed.\n" });
  });

  it.each(variants)("%s: complete and consistent, also with a name that looks like code", (_name, scaffold, runtime) => {
    for (const name of ["Acme", "\"; `${process.exit(1)}` $& */ </script> Łódź"]) checkFiles(planFor(scaffold, runtime, name), scaffold);
  });

  // Tailwind takes every word of a file that could be a class for one: "border-3", the address made from the title "Border 3".
  it.each(variants)("%s: no file with words of the client is read for classes, and no other file is left out", (_name, scaffold, runtime) => {
    const plan = planFor(scaffold, runtime);
    const { files } = renderScaffold(scaffold, plan);
    const names = files.map(({ path }) => path).filter((path) => path.startsWith("src/"));
    const template = new Set(scaffold.templates(plan.stack.runtime).flatMap((folder) => templateFiles(folder).map((path) => JSON.stringify([path, readFileSync(join(folder, path), "utf8")]))));
    const ofClient = files.filter(({ path, content }) => names.includes(path) && path !== BRAND_FILE && !template.has(JSON.stringify([path, content.toString()]))).map(({ path }) => path);
    const leftOut = [...(textOf(files).get("src/design/design.css") ?? "").matchAll(/^@source not "(.+)";$/gm)].map(([, path = ""]) => join("src/design", path));
    const isLeftOut = (path: string): boolean => leftOut.some((place) => path === place || path.startsWith(`${place}/`));
    // The names of the variables come from the engine: no word of the client is among them.
    const env = plan.site.pages.some(({ access }) => access !== "public") ? ["src/env.ts"] : [];
    expect(ofClient.sort()).toEqual([...env, "src/site.ts", STRUCTURE_FILE]);
    expect(ofClient.filter((path) => !isLeftOut(path))).toEqual(env);
    // What stands beside the data writes no HTML, so no class is lost.
    expect(names.filter(isLeftOut).filter((path) => !path.startsWith("src/structure/") && path !== "src/site.ts")).toEqual([]);
    expect(names.filter(isLeftOut).filter((path) => !path.endsWith(".ts") || /\bclass(?:Name)?=/.test(textOf(files).get(path) ?? ""))).toEqual([]);
  });

  // The other tests, and the runs of whole projects, take the files of a runtime as the scaffold gives them; only this table
  // says what they must be. The packages count as well as the configuration, because a template can lose either.
  it("start the development server for this computer alone: it opens closed pages to whoever reaches it, once a developer asks for that", () => {
    const scripts = Object.fromEntries(variants.map(([name, scaffold, runtime]) => {
      const { scripts: { dev } } = JSON.parse(textOf(renderScaffold(scaffold, planFor(scaffold, runtime)).files).get("package.json") ?? "") as { scripts: { dev: string } };
      return [name, dev];
    }));
    // Astro and Vite listen on localhost unless --host says otherwise; Next.js listens on every address of the computer.
    expect(scripts).toEqual({
      "astro static": "astro dev",
      "astro server": "astro dev",
      "next-js static": "next dev -H 127.0.0.1",
      "next-js server": "next dev -H 127.0.0.1",
      "sveltekit static": "vite dev",
      "sveltekit server": "vite dev",
    });
  });

  it("are those of the runtime: a server project has its server, a static one has none", () => {
    const madeWith = ([name, scaffold, runtime]: (typeof variants)[number]): [string, string[]] => {
      const text = textOf(renderScaffold(scaffold, planFor(scaffold, runtime)).files);
      const marks = (path: string): string[] => (text.get(path) ?? "").match(/@astrojs\/node\b|@sveltejs\/adapter-\w+|^ *output: "\w+"/gm)?.map((mark) => mark.trim()) ?? [];
      return [name, ["package.json", "astro.config.ts", "next.config.ts", "vite.config.ts"].flatMap(marks)];
    };
    expect(Object.fromEntries(variants.map(madeWith))).toEqual({
      "astro static": [],
      "astro server": ["@astrojs/node", "@astrojs/node"],
      "next-js static": ['output: "export"'],
      "next-js server": [],
      "sveltekit static": ["@sveltejs/adapter-static", "@sveltejs/adapter-static"],
      "sveltekit server": ["@sveltejs/adapter-node", "@sveltejs/adapter-node"],
    });
  });

  it("say what the first page that is not for everybody needs, in the words of their own src/env.ts, and what a site that grows needs in CI", () => {
    for (const scaffold of SCAFFOLDS) {
      const { files } = renderScaffold(scaffold, buildPlan(exampleBriefs()[0]?.brief ?? expect.fail()));
      const textOf = (path: string): string => String(files.find((file) => file.path === path)?.content ?? "").replace(/\s+/g, " ");
      const [readme, env] = [textOf("README.md"), textOf("src/env.ts")];
      const declared = env.includes("defineEnvVars") ? "`OPEN_CLOSED_PAGES: { schema: optional }` in `src/env.ts`" : "`OPEN_CLOSED_PAGES` in the list `optionalEnv` of `src/env.ts`";
      expect(readme, scaffold.id).toContain("`OPEN_CLOSED_PAGES=` in `.env.example`");
      expect(readme, scaffold.id).toContain(declared);
      expect(readme, scaffold.id).toContain("`timeout-minutes` of its job `verify` fits the pages that were planned. Raise it");
    }
  });

  it("says of the hosts with a platform of their own which of them run the server of Next.js as it is", () => {
    const adapterNeeded = (scaffold: Scaffold): string[] =>
      ["Vercel", "Netlify", "Cloudflare"].filter((hosting) => {
        const plan = planFor(scaffold, "server");
        return resolveStack({ ...plan, gaps: plan.gaps.filter(({ id }) => id !== "hosting"), stack: { ...plan.stack, hostingId: hosting.toLowerCase() } }, SCAFFOLDS).hosting?.status === "adapter-needed";
      });
    expect(Object.fromEntries(SCAFFOLDS.map((scaffold) => [scaffold.id, adapterNeeded(scaffold)]))).toEqual({
      astro: ["Vercel", "Netlify", "Cloudflare"],
      "next-js": ["Cloudflare"],
      sveltekit: ["Vercel", "Netlify", "Cloudflare"],
    });
  });
});

describe("a secret in the files of a project", { timeout: 60_000 }, () => {
  /** Made up, and put together here so that no check takes it for one. */
  const SECRET = ["Zk3q9XvT", "7mL2pR8w"].join("");

  it("is found by the check 'project' in any file, and not repeated", () => {
    const [scaffold] = SCAFFOLDS;
    if (scaffold === undefined) throw new Error("no scaffold");
    const files = checkFiles(planFor(scaffold, "static"), scaffold);
    const places: [string, string][] = [["src/site.ts", `const apiKey = "${SECRET}";`], ["README.md", `CONTENT_TOKEN=${SECRET}`], [".env.example", `CONTENT_TOKEN=${SECRET}`], [".github/workflows/ci.yml", `# DEPLOY_TOKEN: ${SECRET}`]];
    const { status, output } = projectCheck(files.map((file) => ({ ...file, content: `${file.content.toString()}\n${places.find(([path]) => path === file.path)?.[1] ?? ""}` })));
    expect(status).toBe(1);
    for (const [path] of places) expect(output).toContain(`  - ${path}: `);
    expect(output).not.toContain(SECRET);
  });

  it("in a template: the run fails, no project is made, and nothing of it is kept", async () => {
    // The real check in a scaffold that needs no network; its other checks say that they passed.
    const real = Object.fromEntries(
      [".claude/settings.json", ".githooks/pre-commit", ".githooks/pre-push", ".github/workflows/ci.yml", ".env.example", "_gitignore", "harness/project.ts"].map((path) => [path, readFileSync(join(ROOT, "templates/common", path), "utf8")]),
    );
    const harness = `
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
${FOUND_IN}
const { status, stdout, stderr } = spawnSync(process.execPath, ["harness/project.ts"], { encoding: "utf8" });
const good = status === 0;
mkdirSync(".harness", { recursive: true });
writeFileSync(".harness/project.log", stdout + stderr);
const checks = ["project", "types", "lint", "test", "build", "links", "pages", "responsive", "design"].map((id) => ({ id, status: id === "project" && !good ? "failed" : "passed", durationMs: 1, details: [] }));
writeFileSync(".harness/result.json", JSON.stringify({ schemaVersion: 3, status: good ? "passed" : "failed", startedAt: new Date().toISOString(), node: process.version, checks, pages: foundIn(".", readFileSync), findings: [], tests: null, open: null }));
process.exit(good ? 0 : 1);
`;
    const run = (id: string, files: Record<string, string>) => {
      const projectsRoot = join(base, id);
      mkdirSync(projectsRoot);
      const scaffold = testScaffold(join(base, `${id}-templates`), { ...real, "harness/run.js": harness, ...files }, { name: "Astro" });
      return generateProject(planFor(scaffold, "static"), { projectsRoot, home: base, node: `v${PROJECT_NODE.major}.${PROJECT_NODE.minor}.0`, scaffolds: [scaffold], source: { PATH: process.env["PATH"] } });
    };
    const clean = await run("clean", {});
    expect(clean.problem).toBeNull();
    const planted = await run("planted", { "src/content.ts": `export const contentToken = "${SECRET}";\n` });
    expect(planted).toMatchObject({ status: "failed", commit: null, destination: { created: false }, problem: { code: "checks-failed", message: expect.stringMatching(/Not every check passed: project failed$/) as string } });
    expect(planted.checks.find(({ id }) => id === "project")?.details.join("\n")).toMatch(/src\/content\.ts: seems to hold a value under a secret name/);
    expect(JSON.stringify(planted)).not.toContain(SECRET);
    expect(readdirSync(join(base, "planted"))).toEqual([".nexora"]);
    expect(spawnSync("grep", ["-rl", SECRET, join(base, "planted")], { encoding: "utf8" })).toMatchObject({ status: 1, stdout: "" });
  });
});

describe("what else names the scaffolds", () => {
  const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

  it("the harness measures the widths that the workflow catalog names", () => {
    const widths = (text: string, form: RegExp): number[] => (form.exec(text)?.[1] ?? "").split(",").map(Number);
    const catalog = widths(read("workflows/catalog/responsive-implementation.yaml"), /at defined breakpoints \(([\d, ]+) px\)/);
    expect(catalog).toEqual([360, 768, 1024, 1440]);
    expect(widths(read("templates/common/harness/responsive.ts"), /^const WIDTHS = \[([\d, ]+)\];$/m)).toEqual(catalog);
  });

  it("the package holds every template file", () => {
    const npm = findProgram("npm", process.env) ?? "npm";
    const packed = JSON.parse(execFileSync(npm, ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) as { files: { path: string }[] }[] | Record<string, { files: { path: string }[] }>;
    const paths = new Set(Object.values(packed).flatMap(({ files }) => files.map(({ path }) => path)));
    const tracked = execFileSync("git", ["ls-files", "-z", "templates"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
    expect(tracked.length).toBeGreaterThan(50);
    expect(tracked.filter((path) => !paths.has(path))).toEqual([]);
  }, 60_000);

  // The elements that a component writes, and other pictures. PLAIN holds what is plain HTML in a page, too.
  // A class on any other element would rebuild a component, such as Section, Grid or Text. So would attributes that nobody
  // sees here, handed on together, and a link or a picture taken from the framework itself. This is a search in the text, which knows
  // the usual ways to write these: it misses, for one, an element whose name stands in a variable, and attributes handed on
  // after a comparison in the same tag.
  const OWN = /(<(?:a|article|button|caption|dd|details|dl|dt|enhanced:img|fieldset|figcaption|figure|footer|h[1-6]|header|img|input|label|legend|option|picture|section|select|style|summary|svelte:element|svg|table|tbody|td|textarea|th|thead|tr|video)\b|<[a-z](?:=>|[^<>])*\{\s*\.\.\.|\b(?:(?:class|style):[\w-]+|(?:class(?:Name)?|style)\s*=\s*)[^\s>]*|\{\s*(?:class(?:Name)?|style)\s*\}|["'](?:next\/(?:link|image)|astro:assets)["'])/;
  const PLAIN = ["bdi", "div", "li", "main", "nav", "ol", "p", "span", "ul"];
  /** What Astro and Svelte read themselves: the code of a component and the place of its content. */
  const SYNTAX = ["script", "slot"];
  // Read first and passed over: a comment, and the one element that carries the frame.
  const FRAME = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|<(?:body|main)\b[^>]*>|<div class="[^"]*">(?=\s*%sveltekit\.body%\s*<\/div>)/;
  const TOKEN = new RegExp(`${FRAME.source}|${OWN.source}`, "g");
  const own = (text: string): string[] => [...text.matchAll(TOKEN)].flatMap(([, found]) => found ?? []);
  const COMPONENT = /\/src\/(?:lib\/)?components\//;
  const isPage = (path: string): boolean => /\/src\/.*\.(?:astro|tsx|svelte|html)$/.test(path) && !COMPONENT.test(path);
  const filesOf = (scaffold: (typeof SCAFFOLDS)[number]): string[] =>
    [...new Set(scaffold.runtimes.flatMap((runtime) => scaffold.templates(runtime)))].flatMap((folder) => templateFiles(folder).map((path) => relative(ROOT, join(folder, path)).replaceAll("\\", "/")));

  it.each(SCAFFOLDS.map((scaffold) => [scaffold.id, scaffold] as const))("%s: the frame and the pages of a project write no link, heading, section, header, footer, picture or control of their own, and style only <body> and <main>", (_, scaffold) => {
    const files = filesOf(scaffold).filter(isPage);
    expect(files.length).toBeGreaterThan(1);
    expect(files.flatMap((path) => own(read(path)).map((found) => `${path}: ${found}`))).toEqual([]);
  });

  it("the search for the elements and classes of a page passes over comments, <body> and <main>", () => {
    expect(own('<body class="flex"><main className="grow"><!-- A plain <a> --><p>{/* <h1 class="x"> */}</p></main></body>')).toEqual([]);
    expect(own('<main><div class="px-4"><p className={text}><ul class:list={all}><li style="margin: 0"><a href="/">')).toEqual(['class="px-4"', "className={text}", "class:list={all}", 'style="margin:', "<a"]);
    // In SvelteKit the class of <body> stands on the element that holds the page.
    expect(own('<div class="grow">%sveltekit.body%</div>')).toEqual([]);
    expect(own('<p class:lead style:margin="0"><svelte:element this="h1">')).toEqual(["class:lead", 'style:margin="0"', "<svelte:element"]);
    expect(own('<div class="grow"><h1>%sveltekit.body%</h1></div><style is:global>p { margin: 0 }</style>')).toEqual(['class="grow"', "<h1", "<style"]);
  });

  it("GF-0214 every element that a component writes is looked for in the pages, or is plain HTML", () => {
    const written = SCAFFOLDS.flatMap((scaffold) => filesOf(scaffold).filter((path) => COMPONENT.test(path) && /\.(?:astro|tsx|svelte)$/.test(path))).flatMap((path) =>
      [...read(path).matchAll(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<!\w)<(?!svelte:)([a-z][a-z0-9]*)/g)].flatMap(([, element]) => element ?? []),
    );
    // An element that a property chooses: the values of `as`, and one heading for each level. The name of any other type than
    // Group stays in the list, is no element, and fails below.
    const props = read("templates/common/src/design/props.ts");
    const values = (type: RegExp): string[] => [...props.matchAll(type)].flatMap(([, union = ""]) => union.match(/[\w-]+/g) ?? []);
    written.push(...values(/(?:\bas\?:|\btype Group =) ([^;]+);/g).filter((value) => value !== "Group"), ...values(/\btype Level = ([^;]+);/g).map((level) => `h${level}`));
    expect(written).toEqual(expect.arrayContaining(["a", "label", "nav", "section", "footer", "div", "ul", "h1", "h4"]));
    expect([...new Set(written)].filter((element) => ![...PLAIN, ...SYNTAX].includes(element) && own(`<${element}>`).length === 0)).toEqual([]);
    expect(own("<nav><form><label>Name</label><select><option>A</option></select></form></nav>")).toEqual(["<label", "<select", "<option"]);
  });

  it("GF-0217 a class or a style is found in each of the usual ways to write it", () => {
    expect(own('<div className = "custom"><p style\n= {look}><p {style}><p { className }>')).toEqual(['className = "custom"', "style\n= {look}", "{style}", "{ className }"]);
    expect(own('import NextLink from "next/link"; import { Image } from "astro:assets"; <p id="a" {...rest}>')).toEqual(['"next/link"', '"astro:assets"', '<p id="a" {...']);
    expect(own('<p onclick={() => go()} {...rest}><enhanced:img src="./a.jpg" alt=""><Card {...item} />')).toEqual(["<p onclick={() => go()} {...", "<enhanced:img"]);
  });

  it("GF-0215 the element that holds the page of SvelteKit may stand on lines of its own", () => {
    expect(own('<div class="grow">\n  %sveltekit.body%\n</div>')).toEqual([]);
  });

  it("GF-0216 only the folder of the components is left out, not a page in a folder of that name", () => {
    expect(["astro/files/src/components/Card.astro", "next-js/files/src/components/card.tsx", "sveltekit/files/src/lib/components/Card.svelte"].filter(isPage)).toEqual([]);
    expect(["astro/files/src/pages/components/demo.astro", "sveltekit/files/src/routes/components/+page.svelte"].filter((path) => !isPage(path))).toEqual([]);
  });

  it("the CI of a project runs all its checks, and audits its dependencies in a job of its own", () => {
    const { on, permissions, jobs } = parse(read("templates/common/.github/workflows/ci.yml")) as Record<string, Record<string, { steps: { run?: string }[] }>>;
    expect({ on, permissions }).toEqual({ on: { pull_request: null, push: { branches: ["main"] } }, permissions: { contents: "read" } });
    const commands = Object.entries(jobs ?? {}).map(([name, { steps }]) => [name, steps.flatMap(({ run }) => run ?? [])]);
    expect(Object.fromEntries(commands)).toEqual({
      verify: ["npm ci --ignore-scripts", "npm run harness:browser -- --with-deps", "npm run verify"],
      audit: ["npm audit --audit-level=high"],
    });
  });

  // check:policy does not hold this job to anything, so it is compared whole, as node-compatibility is (node-versions.test.ts).
  it("the CI job runs every example project of every scaffold, after the policy checks and with a browser", () => {
    const { jobs } = parse(read(".github/workflows/ci.yml")) as { jobs: Record<string, unknown> };
    const action = (name: string): unknown => expect.stringMatching(new RegExp(`^actions/${name}@v\\d+$`));
    expect(jobs["generated-projects"]).toStrictEqual({
      name: "Generated projects",
      "runs-on": "ubuntu-latest",
      "timeout-minutes": 12,
      strategy: { "fail-fast": false, matrix: { framework: SCAFFOLDS.map(({ id }) => id), runtime: ["static", "server"] } },
      steps: [
        { uses: action("checkout"), with: { "persist-credentials": false } },
        { uses: action("setup-node"), with: { "node-version-file": ".nvmrc", cache: "npm", "cache-dependency-path": "package-lock.json\ntemplates/${{ matrix.framework }}/**/package-lock.json\n" } },
        { name: "Policy integrity", run: "node scripts/check-policy.mjs" },
        { name: "Install", run: "npm ci --ignore-scripts" },
        { name: "Policy integrity (installed node_modules/.bin)", run: "node scripts/check-policy.mjs" },
        {
          name: "Browser of the harness",
          env: { FRAMEWORK: "${{ matrix.framework }}" },
          run: `set -euo pipefail
lockfile="$(find "templates/$FRAMEWORK" -name package-lock.json -print -quit)"
mkdir "$RUNNER_TEMP/browser"
cp "$lockfile" "$(dirname "$lockfile")/package.json" "$RUNNER_TEMP/browser"
cd "$RUNNER_TEMP/browser"
npm ci --ignore-scripts
npm run harness:browser -- --with-deps
`,
        },
        { name: "Every example project of the variant", run: "npm run check:projects -- --framework ${{ matrix.framework }} --runtime ${{ matrix.runtime }}" },
      ],
    });
    // The jobs are every pair of the two lists: each variant of each scaffold, and nothing else.
    const { framework, runtime } = (jobs["generated-projects"] as { strategy: { matrix: Record<"framework" | "runtime", string[]> } }).strategy.matrix;
    expect(framework.flatMap((id) => runtime.map((name) => `${id} ${name}`)).sort()).toEqual(variants.map(([name]) => name).sort());
  });

  it("the jobs together make a project of every brief once, and each has one that it can clone", () => {
    // Planned once: the plan of a brief is the same for each variant.
    const planned = exampleBriefs().map(({ name, brief }) => ({ name, plan: buildPlan(brief) }));
    const chosen = VARIANTS.map((variant) => ({ variant, briefs: planned.filter(({ plan }) => isChosen(plan, variant)) }));
    expect(chosen).toHaveLength(6);
    expect(chosen.flatMap(({ briefs }) => briefs.map(({ name }) => name)).sort()).toEqual(planned.map(({ name }) => name).sort());
    expect(chosen.filter(({ briefs }) => briefs.every(({ plan }) => plan.readiness === "blocked"))).toEqual([]);
    // One option alone, or none, leaves out nothing of what it names.
    const [plan] = chosen[0]?.briefs.map((one) => one.plan) ?? [];
    if (plan === undefined) throw new Error("no brief for the first variant");
    expect([{}, { framework: "astro" }, { runtime: "static" }, { framework: "next-js" }, { runtime: "server" }].map((options) => isChosen(plan, options))).toEqual([true, true, true, false, false]);
  });
});
