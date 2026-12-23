/**
 * Stage II Part I, P5 (findings 112, 119, 120): what check:policy finds in the whole tree before the first project is
 * generated. A client's brief saved here is refused, and the lockfile rules hold for every lockfile, a template's
 * included. The last block shows what this repository's own ESLint, TypeScript and Vitest do with out/ and templates/.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A folder with these files, by path. */
function tree(files: Record<string, string | Buffer>): string {
  const root = mkdtempSync(join(tmpdir(), "nexora-policy-tree-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
/** What check:policy says about these files; the folder is no whole repository, so it always reports other problems. */
function policy(files: Record<string, string | Buffer>): string {
  const result = spawnSync(process.execPath, [join(ROOT, "scripts/check-policy.mjs"), tree(files)], { encoding: "utf8", timeout: 20_000 });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Policy integrity check FAILED");
  return result.stderr;
}

const BRIEF_REFUSED = "a client's brief must not be stored in the repository (ADR-0003)";
const briefs = readdirSync(join(ROOT, "examples/briefs")).map((name) => ({ name, text: readFileSync(join(ROOT, "examples/briefs", name), "utf8") }));
const bakery = briefs.find(({ name }) => name === "pl-bakery-website.yaml")!.text;

describe("check:policy refuses a client's brief saved in the repository (112)", () => {
  it("in every form and under any name", () => {
    const value: unknown = parse(bakery);
    const files: Record<string, string | Buffer> = {
      "brief.yaml": bakery,
      "docs/klient": bakery,
      "notes.txt": JSON.stringify(value),
      "acme/brief.json": JSON.stringify(value, null, 2),
      "flow.yaml": stringify(value, { collectionStyle: "flow" }),
      "double-quoted.yaml": stringify(value, { defaultKeyType: "QUOTE_DOUBLE" }),
      "single-quoted.yaml": stringify(value, { defaultKeyType: "QUOTE_SINGLE" }),
      "windows.yaml": `\uFEFF${bakery.replaceAll("\n", "\r\n")}`,
      "utf16.yaml": Buffer.from(`\uFEFF${bakery}`, "utf16le"),
      "list.yaml": stringify([value]),
      "docs/notes.md": `# Notes\n\n\`\`\`yaml\n${bakery}\`\`\`\n`,
      "mail.txt": bakery.replace(/^/gm, "> "),
      // The places for examples and fixtures take no other brief.
      "examples/briefs/new-client.yaml": bakery,
      "examples/briefs/clients/acme.yaml": bakery,
      "examples/README.md": bakery,
      "tests/fixtures/client.json": JSON.stringify(value),
      "tests/golden/acme.yaml": bakery,
      "templates/astro/brief.yaml": bakery,
    };
    const stderr = policy({ ...files, "tests/golden/clients/acme.plan.json": "{}\n" });
    for (const path of Object.keys(files)) expect(stderr, path).toContain(`${path}: ${BRIEF_REFUSED}`);
  });

  it("whatever kind of project it describes", () => {
    expect(briefs.length).toBeGreaterThan(5);
    const stderr = policy(Object.fromEntries(briefs.map(({ name, text }) => [`inbox/${name}`, text])));
    for (const { name } of briefs) expect(stderr, name).toContain(`inbox/${name}: ${BRIEF_REFUSED}`);
  });

  it("also a draft that lacks two of the required fields; with three missing it is no longer recognized", () => {
    const two = { project: { name: "Acme" }, goals: { primaryOutcome: "More orders" }, audience: { primary: "Locals" } };
    const three = { project: {}, goals: two.goals, audience: two.audience };
    const stderr = policy({ "two.yaml": stringify(two), "three.yaml": stringify(three) });
    expect(stderr).toContain(`two.yaml: ${BRIEF_REFUSED}`);
    expect(stderr).not.toContain("three.yaml:");
  });

  it("but not an example with its golden plan, a fixture, the README's example, the tests' own briefs or a file in out/", () => {
    const files = {
      "examples/briefs/acme.yaml": bakery,
      "tests/golden/acme.plan.json": "{}\n",
      "README.md": `# Example\n\n\`\`\`yaml\n${bakery}\`\`\`\n`,
      "tests/fixtures/contradictory-brief.yaml": bakery,
      "tests/fixtures/planning-scenarios.yaml": bakery,
      "tests/plan.test.ts": `const brief = ${JSON.stringify(parse(bakery))};\n`,
      "out/projects/acme/brief.yaml": bakery,
      "image.bin": `\0${bakery}`,
    };
    expect(policy(files)).not.toContain(BRIEF_REFUSED);
  });

  it("and no text that only names the fields", () => {
    const files = {
      "docs/prose.md": "The brief needs project.name, goals.primaryOutcome, audience.primary and features[]; primaryOutcome: see below.\n",
      "docs/table.md": "| `goals.primaryOutcome` | text |\n| `audience.primary` | text |\n| project | name | purpose | features |\n",
      "docs/names.json": '["project", "name", "purpose", "goals", "primaryOutcome", "audience", "primary", "features"]\n',
      "docs/other.json": '{ "name": "x", "project": { "purpose": "y" }, "features": [], "goals": {}, "audience": { "primary": "z" } }\n',
    };
    expect(policy(files)).not.toContain(BRIEF_REFUSED);
  });

  it("names a generated plan as a plan, not as a brief too", () => {
    const plan = readFileSync(join(ROOT, "tests/golden/pl-bakery-website.plan.json"), "utf8");
    const stderr = policy({ "plan.json": plan });
    expect(stderr).toContain("plan.json: a generated project plan holds the client's brief");
    expect(stderr).not.toContain(BRIEF_REFUSED);
  });

  it.each([
    ["commas and spaces", ", ".repeat(200_000)],
    ["line breaks after a comma", `,${"\n".repeat(400_000)}`],
    ["list dashes", "- ".repeat(200_000)],
    ["quote signs", "> ".repeat(200_000)],
  ])("reads a long run of %s in linear time", (_label, run) => {
    // policy() stops after 20 s; the found key makes the search go on to the other names.
    expect(policy({ "long.txt": `primaryOutcome: x\n${run}` })).not.toContain(BRIEF_REFUSED);
  }, 30_000);
});

const INTEGRITY = "sha512-AAAA";
const REGISTRY = { version: "1.0.0", resolved: "https://registry.npmjs.org/dep/-/dep-1.0.0.tgz", integrity: INTEGRITY };
const lockfile = (packages: Record<string, unknown>): string => JSON.stringify({ name: "site", lockfileVersion: 3, requires: true, packages: { "": { name: "site" }, ...packages } });

describe("check:policy holds every lockfile to the rules of the root's (120)", () => {
  const PLACES = ["package-lock.json", "templates/astro/static/package-lock.json", "templates/astro/npm-shrinkwrap.json", "templates/next-js/_package-lock.json", "templates/sveltekit/Package-Lock.json"];
  it.each<[string, string, unknown, string]>([
    ["a bin in place of a tool", "node_modules/dep", { ...REGISTRY, bin: { sh: "cli.js" } }, 'declares a bin named "sh"'],
    ["a link", "node_modules/dep", { link: true, resolved: "../dep" }, 'is a link to "../dep"'],
    ["a local package folder", "packages/dep", { version: "1.0.0" }, "is a local package folder"],
    ["a git source", "node_modules/dep", { version: "1.0.0", resolved: "git+https://github.com/o/r.git#0123456" }, "not a registry tarball"],
    ["another host", "node_modules/dep", { ...REGISTRY, resolved: "https://example.com/dep-1.0.0.tgz" }, "not a registry tarball"],
    ["a tarball without an integrity", "node_modules/dep", { ...REGISTRY, integrity: undefined }, "has no valid integrity"],
  ])("refuses %s", (_label, key, entry, problem) => {
    const stderr = policy(Object.fromEntries(PLACES.map((path) => [path, lockfile({ [key]: entry })])));
    for (const path of PLACES) expect(stderr, path).toMatch(new RegExp(`✖ ${path.replaceAll(".", "\\.")}: ${JSON.stringify(key)} .*${problem.replaceAll(".", "\\.")}`));
  });

  it("refuses a nested lockfile it cannot read or whose packages it cannot see", () => {
    const stderr = policy({ "templates/a/package-lock.json": "{", "templates/b/package-lock.json": '{ "lockfileVersion": 1, "dependencies": {} }' });
    expect(stderr).toMatch(/✖ templates\/a\/package-lock\.json: \S/);
    expect(stderr).toContain('templates/b/package-lock.json has no "packages" map');
  });

  it("accepts registry tarballs and packages bundled in their parent's", () => {
    const stderr = policy({
      "templates/astro/package-lock.json": lockfile({
        "node_modules/dep": { ...REGISTRY, bin: { dep: "cli.js" }, hasInstallScript: true },
        "node_modules/dep/node_modules/inner": { version: "2.0.0", inBundle: true, optional: true },
      }),
    });
    expect(stderr).not.toContain("templates/astro/package-lock.json");
  });

  it("refuses a script of a nested package.json that npm runs by itself at an install, and one it cannot read", () => {
    const install = ["preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare", "predependencies", "dependencies", "postdependencies"];
    const stderr = policy({
      "templates/astro/package.json": JSON.stringify({ scripts: Object.fromEntries(install.map((name) => [name, "node setup.js"])) }),
      "templates/next-js/_package.json": '{ "scripts": { "prepare": "" } }',
      "templates/sveltekit/package.json": "{",
      "templates/ok/package.json": '{ "scripts": { "build": "astro build", "test": "vitest run", "setup": "node setup.js" }, "dependencies": { "dep": "1.0.0" } }',
      "templates/none/package.json": "{}",
    });
    for (const name of install) expect(stderr).toContain(`templates/astro/package.json: "${name}" must not exist`);
    expect(stderr).toContain('templates/next-js/_package.json: "prepare" must not exist');
    expect(stderr).toMatch(/✖ templates\/sveltekit\/package\.json: \S/);
    expect(stderr).not.toMatch(/templates\/(?:ok|none)\//);
  });
});

describe("this repository's own tools and the files of projects", () => {
  it("ESLint leaves out/ alone (119) and lints templates/", async () => {
    const eslint = new ESLint({ cwd: ROOT });
    expect(await eslint.isPathIgnored(join(ROOT, "out/projects/acme/site.js"))).toBe(true);
    for (const path of ["templates/common/harness/run.ts", "templates/next-js/src/page.tsx", "src/out/x.ts"]) expect(await eslint.isPathIgnored(join(ROOT, path)), path).toBe(false);
  });

  it("Vitest and TypeScript take no file of a template, a generated project or a subfolder named tests", () => {
    const root = tree({
      "vitest.config.ts": readFileSync(join(ROOT, "vitest.config.ts")),
      "tsconfig.json": readFileSync(join(ROOT, "tsconfig.json")),
      "tests/own.test.ts": "",
      "templates/astro/tests/env.test.ts": "",
      "templates/sveltekit/src/lib/env.test.ts": "",
      "templates/common/vitest.config.ts": "export default {};\n",
      "out/projects/acme/tests/env.test.ts": "",
    });
    symlinkSync(join(ROOT, "node_modules"), join(root, "node_modules"), "junction");
    const listed = spawnSync(process.execPath, [join(ROOT, "node_modules/vitest/vitest.mjs"), "list", "--filesOnly"], { cwd: root, encoding: "utf8", timeout: 60_000 });
    expect(listed.stdout.trim().split("\n"), listed.stderr).toEqual(["tests/own.test.ts"]);
    const config = ts.parseJsonConfigFileContent(ts.readConfigFile(join(root, "tsconfig.json"), (path) => ts.sys.readFile(path)).config, ts.sys, root);
    expect(config.fileNames.map((path) => path.slice(path.indexOf("nexora-policy-tree-")).split("/").slice(1).join("/")).sort()).toEqual(["tests/own.test.ts", "vitest.config.ts"]);
  }, 60_000);
});
