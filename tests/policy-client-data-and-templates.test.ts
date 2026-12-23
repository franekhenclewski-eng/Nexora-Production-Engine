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

const BRIEF_REFUSED = "has the field names of a brief, and a client's brief must not be stored in the repository (ADR-0003)";
/** The least that counts as a plan the engine wrote: the digest of the brief. */
const PLAN = `{ "briefDigest": "${"0".repeat(64)}" }\n`;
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
      // JSON allows any white space before a colon, and an escape for any letter of a key.
      "line-break-before-colon.json": JSON.stringify(value, null, 2).replace(/^( *"\w+"):/gm, "$1\n:"),
      "in-a-note.md": `# Brief\n\n${JSON.stringify(value, null, 2).replace(/^( *"\w+"):/gm, "$1\r\n  :")}\n`,
      "escaped.json": JSON.stringify(value).replace(/"(\w)(\w*)":/g, (_, first: string, rest: string) => `"\\u00${first.charCodeAt(0).toString(16)}${rest}":`),
      "flow.yaml": stringify(value, { collectionStyle: "flow" }),
      "double-quoted.yaml": stringify(value, { defaultKeyType: "QUOTE_DOUBLE" }),
      "single-quoted.yaml": stringify(value, { defaultKeyType: "QUOTE_SINGLE" }),
      "windows.yaml": `\uFEFF${bakery.replaceAll("\n", "\r\n")}`,
      "utf16le.yaml": Buffer.from(`\uFEFF${bakery}`, "utf16le"),
      "utf16be.yaml": Buffer.from(`\uFEFF${bakery}`, "utf16le").swap16(),
      "list.yaml": stringify([value]),
      "docs/notes.md": `# Notes\n\n\`\`\`yaml\n${bakery}\`\`\`\n`,
      "mail.txt": bakery.replace(/^/gm, "> "),
      "brief.patch": bakery.replace(/^/gm, "+"),
      "commented.yaml": bakery.replace(/^/gm, "# "),
      "config.jsonc": JSON.stringify(value, null, 2).replace(/^/gm, "// "),
      "stars.md": bakery.replace(/^( *)(?:- )?/gm, "$1* "),
      "bold.md": bakery.replace(/^( *)(?:- )?(\w+:)/gm, "$1- **$2**"),
      "tabs.txt": bakery.replace(/^/gm, "\t"),
      "blank-before-colon.txt": bakery.replace(/^( *(?:- )?\w+):/gm, "$1 :"),
      "table.csv": bakery,
      "brief.py": `BRIEF = """\n${bakery}"""\n`,
      // Program code holds a brief only under tests/.
      "templates/astro/files/src/client.ts": `export const brief = ${JSON.stringify(value, null, 2)};\n`,
      "docs/klient.js": bakery,
      "src/brief/example.ts": `export const brief = ${JSON.stringify(value)};\n`,
      "tests.ts": bakery,
      "tests-old/client.ts": bakery,
      // git ignores out/ only at the root.
      "docs/out/brief.yaml": bakery,
      // The places for examples and fixtures take no other brief.
      "examples/briefs/new-client.yaml": bakery,
      "examples/briefs/clients/acme.yaml": bakery,
      "examples/README.md": bakery,
      "tests/fixtures/client.json": JSON.stringify(value),
      "tests/golden/acme.yaml": bakery,
      "templates/astro/brief.yaml": bakery,
    };
    // Golden plans and examples stand directly in their folders: neither of these makes examples/briefs/clients/acme.yaml one.
    const stderr = policy({ ...files, "tests/golden/acme.plan.json": PLAN, "tests/golden/clients/acme.plan.json": PLAN });
    for (const path of Object.keys(files)) expect(stderr, path).toContain(`${path}: ${BRIEF_REFUSED}`);
    expect(stderr).toContain("tests/golden/clients/acme.plan.json: a generated project plan holds the client's brief");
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

  it("whichever two of the seven other field names are missing", () => {
    const names = ["project", "name", "purpose", "goals", "audience", "primary", "features"];
    const without = (...missing: string[]): [string, string] => [
      `without-${missing.join("-")}.yaml`,
      ["primaryOutcome", ...names.filter((name) => !missing.includes(name))].map((name) => `${name}: x\n`).join(""),
    ];
    const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => without(a, b)));
    const triples = names.flatMap((a, i) => names.slice(i + 1).flatMap((b, j) => names.slice(i + j + 2).map((c) => without(a, b, c))));
    expect([pairs.length, triples.length]).toEqual([21, 35]);
    const stderr = policy(Object.fromEntries([...pairs, ...triples]));
    for (const [path] of pairs) expect(stderr, path).toContain(`${path}: ${BRIEF_REFUSED}`);
    for (const [path] of triples) expect(stderr, path).not.toContain(`${path}:`);
  });

  it("and a golden file that is no generated plan, which makes no example of a brief either", () => {
    const stderr = policy({
      "examples/briefs/acme.yaml": bakery,
      "tests/golden/acme.plan.json": JSON.stringify(parse(bakery)),
      "examples/briefs/binary.yaml": bakery,
      "tests/golden/binary.plan.json": `\0${PLAN}`,
    });
    for (const name of ["acme", "binary"]) {
      expect(stderr).toContain(`tests/golden/${name}.plan.json: is not a plan the engine wrote`);
      expect(stderr).toContain(`examples/briefs/${name}.yaml: ${BRIEF_REFUSED}`);
    }
  });

  it("and says where an example or a description of the format goes", () => {
    const stderr = policy({ "docs/brief.schema.json": JSON.stringify(parse(bakery)) });
    expect(stderr).toContain("A brief written as an example goes to examples/briefs/ together with its golden plan");
    expect(stderr).toContain("a description of the format is listed in BRIEF_FILES in scripts/check-policy.mjs");
  });

  it("but not an example with its golden plan, a fixture, the README's example, the tests' own briefs, the schemas or a file in out/", () => {
    const files = {
      "examples/briefs/acme.yaml": bakery,
      "tests/golden/acme.plan.json": PLAN,
      "README.md": `# Example\n\n\`\`\`yaml\n${bakery}\`\`\`\n`,
      "tests/fixtures/contradictory-brief.yaml": bakery,
      "tests/fixtures/planning-scenarios.yaml": bakery,
      "tests/plan.test.ts": `const brief = ${JSON.stringify(parse(bakery))};\n`,
      "tests/fixtures/briefs.mjs": `export const brief = ${JSON.stringify(parse(bakery))};\n`,
      "src/brief/schema.ts": readFileSync(join(ROOT, "src/brief/schema.ts")),
      "src/plan/schema.ts": readFileSync(join(ROOT, "src/plan/schema.ts")),
      "out/projects/acme/brief.yaml": bakery,
      "image.bin": `\0${bakery}`,
    };
    const stderr = policy(files);
    expect(stderr).not.toContain(BRIEF_REFUSED);
    expect(stderr).not.toContain("is not a plan the engine wrote");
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
    ["line breaks after a key", `"project"${"\n".repeat(400_000)}`],
    ["quoted keys without a colon", `"project"\n`.repeat(40_000)],
    ["list dashes", "- ".repeat(200_000)],
    ["quote signs", "> ".repeat(200_000)],
    ["every line prefix", "> * + # // - \t".repeat(30_000)],
    ["short lines of prefixes", "+ #\n".repeat(100_000)],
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
      "templates/null/package.json": "null",
      "templates/list/package.json": "[]",
      "templates/null/package-lock.json": "null",
      "templates/other/bad-package.json": "plain text",
      "docs/how-to-package.json": '{ "scripts": { "prepare": "x" } }',
      // The root's own manifest is judged by other rules.
      "package.json": '{ "scripts": { "prepare": "x" } }',
    });
    for (const name of install) expect(stderr).toContain(`templates/astro/package.json: "${name}" must not exist`);
    expect(stderr).toContain('templates/next-js/_package.json: "prepare" must not exist');
    expect(stderr).toMatch(/✖ templates\/sveltekit\/package\.json: \S/);
    for (const name of ["null", "list"]) expect(stderr).toContain(`templates/${name}/package.json: is not a JSON object`);
    expect(stderr).toContain('templates/null/package-lock.json has no "packages" map');
    expect(stderr).not.toMatch(/templates\/(?:ok|none|other)\/|how-to-package/);
    expect(stderr).not.toContain('✖ package.json: "prepare"');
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
