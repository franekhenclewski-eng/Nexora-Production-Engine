// Stage I Part I, P21 (finding 011): .github/dependabot.yml keeps npm and GitHub Actions dependencies up to date with
// weekly version updates and a small open-PR limit, and the PR lifecycle documents that Dependabot's PRs are left to
// the user (the merge gate merges only PRs opened by its own account) and that security updates are a user setting.
// Stage II Part I: the same for the packages of the generated projects, with one grouped PR for each framework.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import { z } from "zod";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const norm = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The ecosystems that must be covered, each at the repository root. */
const REQUIRED_ECOSYSTEMS = ["npm", "github-actions"] as const;
/** The most open version-update PRs one ecosystem may have at a time ("a small open-PR limit"). */
const MAX_OPEN_PRS = 10;
/** Dependabot's update types; an ignore entry that lists all of them covers every update. */
const SEMVER_TYPES = ["major", "minor", "patch"].map((level) => `version-update:semver-${level}`);

/**
 * Dependencies held back, with the update types that must be ignored: @types/node follows the minimum supported Node
 * version (finding 007), and CI would pass a newer major; TypeScript follows typescript-eslint's peer range (080).
 */
const HELD: Record<string, string[]> = { "@types/node": ["major"], typescript: ["minor", "major"] };

const Update = z
  .object({
    "package-ecosystem": z.string().min(1),
    directory: z.string().min(1).optional(),
    directories: z.array(z.string().min(1)).min(1).optional(),
    groups: z.record(z.string(), z.unknown()).optional(),
    schedule: z.object({ interval: z.string() }).passthrough(),
    "open-pull-requests-limit": z.number().int().optional(),
    ignore: z.array(z.object({ "dependency-name": z.string(), "update-types": z.array(z.string()).optional() }).passthrough()).optional(),
  })
  .passthrough();
const Config = z.object({ version: z.literal(2), updates: z.array(Update).min(1) }).passthrough();

/** The folders of an update entry. */
const foldersOf = (update: z.infer<typeof Update>): string[] => [...(update.directory === undefined ? [] : [update.directory]), ...(update.directories ?? [])];

/** The template folders that hold a lockfile, as Dependabot names folders. */
const TEMPLATE_FOLDERS = execFileSync("git", ["ls-files", "templates/**/package-lock.json"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean).map((path) => `/${dirname(path)}`);

/**
 * Every problem with a dependabot.yml text against the P21 requirements; empty when it meets them. `templates`: the
 * template folders with a lockfile, of which the second part is the framework.
 */
function dependabotProblems(text: string, templates: readonly string[] = []): string[] {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return doc.errors.map((e) => `YAML: ${e.message}`);
  if (doc.warnings.length > 0) return doc.warnings.map((w) => `YAML: ${w.message}`);
  const parsed = Config.safeParse(doc.toJS());
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const update of parsed.data.updates) {
    for (const folder of foldersOf(update)) {
      const key = `${update["package-ecosystem"]} ${folder}`;
      if (seen.has(key)) problems.push(`duplicate update entry: ${key}`);
      seen.add(key);
    }
  }
  const frameworks = new Set(templates.map((folder) => folder.split("/")[2]));
  const required = [
    ...REQUIRED_ECOSYSTEMS.map((ecosystem) => ({ ecosystem, name: ecosystem as string, folders: ["/"] })),
    ...[...frameworks].map((framework) => ({ ecosystem: "npm", name: `npm ${framework}`, folders: templates.filter((folder) => folder.split("/")[2] === framework) })),
  ];
  for (const { ecosystem: kind, name: ecosystem, folders } of required) {
    const update = parsed.data.updates.find((u) => u["package-ecosystem"] === kind && foldersOf(u).sort().join(" ") === [...folders].sort().join(" "));
    if (!update) {
      problems.push(`${ecosystem}: no update entry for directory ${folders.map((folder) => JSON.stringify(folder)).join(", ")}`);
      continue;
    }
    // One PR for a framework: its folders have one common version, that of their scaffold.
    if (folders[0] !== "/" && !(Object.keys(update.groups ?? {}).length === 1 && Object.values(update.groups ?? {}).every((group) => JSON.stringify(group) === '{"patterns":["*"]}'))) {
      problems.push(`${ecosystem}: not one group with every package`);
    }
    if (update.schedule.interval !== "weekly") problems.push(`${ecosystem}: schedule.interval is not weekly`);
    const limit = update["open-pull-requests-limit"];
    if (limit === undefined) problems.push(`${ecosystem}: no open-pull-requests-limit`);
    else if (limit < 1 || limit > MAX_OPEN_PRS) problems.push(`${ecosystem}: open-pull-requests-limit ${limit} not in 1..${MAX_OPEN_PRS}`);
    // Both can switch the version updates off while the entry still looks active. An allow list is not used here at
    // all; a wildcard ignore has to name the versions or the update types it covers, and not all of the latter.
    if ("allow" in update) problems.push(`${ecosystem}: allow is not used here, since it can limit the updated dependencies`);
    for (const entry of update.ignore ?? []) {
      const types = entry["update-types"];
      const everyUpdate = types === undefined ? !("versions" in entry) : SEMVER_TYPES.every((type) => types.includes(type));
      if (entry["dependency-name"].includes("*") && everyUpdate)
        problems.push(`${ecosystem}: ignore switches off every update of ${entry["dependency-name"]}`);
    }
    if (kind !== "npm") continue;
    for (const [name, levels] of Object.entries(HELD)) {
      for (const level of levels) {
        // An ignore entry with neither update-types nor versions covers every update, majors included.
        const held = (update.ignore ?? []).some(
          (i) =>
            i["dependency-name"] === name &&
            (i["update-types"]?.includes(`version-update:semver-${level}`) ?? !("versions" in i)),
        );
        if (!held) problems.push(`${ecosystem}: ${level} updates of ${name} are not ignored`);
      }
    }
  }
  return problems;
}

const VALID = `version: 2
updates:
  - package-ecosystem: npm
    directory: "/"
    schedule: { interval: weekly }
    open-pull-requests-limit: 5
    ignore:
      - dependency-name: "@types/node"
        update-types: ["version-update:semver-major"]
      - dependency-name: typescript
        update-types: ["version-update:semver-minor", "version-update:semver-major"]
  - package-ecosystem: github-actions
    directory: "/"
    schedule: { interval: weekly }
    open-pull-requests-limit: 3
`;

describe(".github/dependabot.yml (finding 011)", () => {
  it("parses as YAML and covers npm and github-actions at / weekly with a small open-PR limit", () => {
    expect(dependabotProblems(read(".github/dependabot.yml"))).toEqual([]);
  });

  it("covers every template folder that holds a lockfile, with one grouped PR for each framework", () => {
    expect(TEMPLATE_FOLDERS).toContain("/templates/astro/server");
    expect(dependabotProblems(read(".github/dependabot.yml"), TEMPLATE_FOLDERS)).toEqual([]);
  });

  it.each([
    ["without an entry", (text: string) => text.replaceAll("/templates/next-js/files", "/templates/next-js"), /^npm next-js: no update entry for directory "\/templates\/next-js\/files"$/],
    ["with one variant only", (text: string) => text.replace('      - "/templates/astro/server"\n', ""), /^npm astro: no update entry/],
    ["without its group", (text: string) => text.replace('    groups:\n      sveltekit:\n        patterns: ["*"]\n', ""), /^npm sveltekit: not one group with every package$/],
    ["with a group for some packages", (text: string) => text.replace('astro:\n        patterns: ["*"]', 'astro:\n        patterns: ["astro"]'), /^npm astro: not one group with every package$/],
    ["with a second entry for a folder", (text: string) => text.replace('"/templates/astro/server"\n', '"/templates/astro/server"\n      - "/templates/sveltekit/static"\n'), /^duplicate update entry: npm \/templates\/sveltekit\/static$/],
    ["without the packages held back", (text: string) => text.replace(/( {6}sveltekit:\n.*\n) {4}ignore:\n(?: {6}.*\n)+/, "$1"), /^npm sveltekit: major updates of @types\/node are not ignored$/],
  ])("the checker refuses a framework %s", (_name, edit, problem) => {
    const problems = dependabotProblems(edit(read(".github/dependabot.yml")), TEMPLATE_FOLDERS);
    expect(problems.some((p) => problem.test(p)), problems.join("\n")).toBe(true);
  });

  it("the checker accepts a valid fictional configuration", () => {
    expect(dependabotProblems(VALID)).toEqual([]);
  });

  it.each([
    ["npm missing", VALID.replace(/ {2}- package-ecosystem: npm[\s\S]*?(?= {2}- package-ecosystem: github-actions)/, ""), /npm: no update entry/],
    ["github-actions missing", VALID.replace(/ {2}- package-ecosystem: github-actions[\s\S]*$/, ""), /github-actions: no update entry/],
    ["npm in another directory", VALID.replace('npm\n    directory: "/"', 'npm\n    directory: "/web"'), /npm: no update entry/],
    ["monthly interval", VALID.replace("{ interval: weekly }\n    open-pull-requests-limit: 5", "{ interval: monthly }\n    open-pull-requests-limit: 5"), /npm: schedule.interval is not weekly/],
    ["no open-PR limit", VALID.replace("    open-pull-requests-limit: 3\n", ""), /github-actions: no open-pull-requests-limit/],
    ["limit 0 (version updates off)", VALID.replace("open-pull-requests-limit: 5", "open-pull-requests-limit: 0"), /npm: open-pull-requests-limit 0/],
    ["limit above the cap", VALID.replace("open-pull-requests-limit: 3", `open-pull-requests-limit: ${MAX_OPEN_PRS + 1}`), /github-actions: open-pull-requests-limit 11/],
    ["no ignore for @types/node majors", VALID.replace(/ {4}ignore:\n(?: {6}.*\n)+/, ""), /npm: major updates of @types\/node are not ignored/],
    ["no ignore for typescript", VALID.replace(/ {6}- dependency-name: typescript\n.*\n/, ""), /npm: major updates of typescript are not ignored/],
    ["only typescript majors ignored", VALID.replace('"version-update:semver-minor", ', ""), /npm: minor updates of typescript are not ignored/],
    ["only @types/node minors ignored", VALID.replace("semver-major", "semver-minor"), /npm: major updates of @types\/node are not ignored/],
    ["only some @types/node versions ignored", VALID.replace('update-types: ["version-update:semver-major"]', 'versions: ["23.x"]'), /npm: major updates of @types\/node are not ignored/],
    ["every dependency ignored", VALID.replace("    ignore:\n", '    ignore:\n      - dependency-name: "*"\n'), /npm: ignore switches off every update of \*/],
    ["every update type of every dependency ignored", VALID.replace("    ignore:\n", `    ignore:\n      - dependency-name: "*"\n        update-types: ${JSON.stringify(SEMVER_TYPES)}\n`), /npm: ignore switches off every update of \*/],
    ["every action of one owner ignored", `${VALID}    ignore:\n      - dependency-name: "actions/*"\n`, /github-actions: ignore switches off every update of actions\/\*/],
    ["an allow list", VALID.replace("    ignore:\n", "    allow:\n      - dependency-name: nothing\n    ignore:\n"), /npm: allow is not used here/],
    ["version 1", VALID.replace("version: 2", "version: 1"), /version:/],
    ["duplicate key", VALID.replace("version: 2", "version: 2\nversion: 2"), /YAML:/],
    ["not YAML", "updates: [", /YAML:/],
    ["duplicate entry", `${VALID}  - package-ecosystem: npm\n    directory: "/"\n    schedule: { interval: weekly }\n    open-pull-requests-limit: 1\n`, /duplicate update entry: npm \//],
  ])("the checker refuses a fictional configuration with %s", (_name, text, problem) => {
    const problems = dependabotProblems(text);
    expect(problems.some((p) => problem.test(p)), problems.join("\n")).toBe(true);
  });

  it("holds TypeScript exactly as far as typescript-eslint's peer range does (finding 080)", () => {
    const Locked = z.object({ version: z.string(), peerDependencies: z.object({ typescript: z.string() }).optional() });
    const packages = z.object({ packages: z.record(z.string(), z.unknown()) }).parse(JSON.parse(read("package-lock.json"))).packages;
    const [major, minor] = Locked.parse(packages["node_modules/typescript"]).version.split(".").map(Number);
    const range = Locked.parse(packages["node_modules/typescript-eslint"]).peerDependencies?.typescript;
    // Ignoring minors and majors leaves only patches of the locked minor. Another upper bound means typescript-eslint
    // supports a newer TypeScript: remove the ignore entry and upgrade (ADR-0004, PART-I.md row 080).
    expect(range).toMatch(new RegExp(`<${major}\\.${(minor ?? 0) + 1}\\.0$`));
  });

  it("an @types/node ignore without update-types covers majors too", () => {
    expect(dependabotProblems(VALID.replace(/ {8}update-types: \["version-update:semver-major"\]\n/, ""))).toEqual([]);
  });

  it("a wildcard ignore that names only some update types is accepted", () => {
    const majors = '    ignore:\n      - dependency-name: "*"\n        update-types: ["version-update:semver-major"]\n';
    expect(dependabotProblems(VALID.replace("    ignore:\n", majors))).toEqual([]);
    expect(dependabotProblems(`${VALID}${majors}`)).toEqual([]);
  });

  it("the limit boundaries 1 and the cap are accepted", () => {
    const text = VALID.replace("open-pull-requests-limit: 5", "open-pull-requests-limit: 1").replace("open-pull-requests-limit: 3", `open-pull-requests-limit: ${MAX_OPEN_PRS}`);
    expect(dependabotProblems(text)).toEqual([]);
  });
});

describe("PR lifecycle documents Dependabot (finding 011)", () => {
  const lifecycle = norm(read("docs/workflows/PR-LIFECYCLE.md"));

  it("links the configuration and leaves dependabot[bot] PRs to the user through the gate's author condition", () => {
    expect(lifecycle).toContain("(../../.github/dependabot.yml)");
    expect(lifecycle).toMatch(/opened by `dependabot\[bot\]`, so the gate refuses them \(exit 1\) and the user reviews and merges them/);
  });

  it("names the held-back dependencies and why", () => {
    expect(lifecycle).toMatch(/Major updates of `@types\/node` are ignored there/);
    expect(lifecycle).toMatch(/minor and major updates of `typescript`, because typescript-eslint's peer range excludes TypeScript 6\.1 and later/);
  });

  it("names Dependabot security updates a user setting (NEXORA-OP-1 §4)", () => {
    expect(lifecycle).toMatch(/Dependabot alerts and security updates is a repository setting only the user changes \(NEXORA-OP-1 §4\)/);
  });
});
