// Stage II Part I, P2 (finding 007): the supported Node versions are stated in several places (.nvmrc, engines in
// package.json and in the lockfile, the CI jobs, @types/node), which must agree.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

type Version = [number, number, number];
/** One alternative of a range: from `min` on, up to the next major when `caret`. */
interface Alternative {
  min: Version;
  caret: boolean;
}

/** Reads the forms the lockfile's `engines.node` use (`>=1.2.3`, `^1.2`, `1`, joined by `||`); throws on any other. */
function parseRange(range: string): Alternative[] {
  return range.split("||").map((part) => {
    const match = /^(>=|\^|)\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(part.trim());
    if (!match || (match[1] === "" && match[3] !== undefined)) throw new Error(`unknown Node range: ${range}`);
    return { min: [Number(match[2]), Number(match[3] ?? 0), Number(match[4] ?? 0)], caret: match[1] !== ">=" };
  });
}

const atLeast = (a: Version, b: Version): boolean => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0;
const admits = (range: string, version: Version): boolean =>
  parseRange(range).some(({ min, caret }) => atLeast(version, min) && (!caret || version[0] === min[0]));

const Package = z.object({ version: z.string().optional(), engines: z.union([z.object({ node: z.string().optional() }), z.array(z.string())]).optional() });
const Lockfile = z.object({ packages: z.record(z.string(), Package) });
// Only the two jobs this file is about, with every key they have: other jobs may take any form.
const Verify = z.looseObject({ steps: z.array(z.looseObject({ uses: z.string().optional() })) });
const Workflow = z.object({ jobs: z.object({ verify: Verify, "node-compatibility": z.unknown() }) });

const nvmrc = read(".nvmrc").trim();
const engines = z.object({ engines: z.object({ node: z.string() }) }).parse(JSON.parse(read("package.json"))).engines.node;
const packages = Lockfile.parse(JSON.parse(read("package-lock.json"))).packages;
const jobs = Workflow.parse(parse(read(".github/workflows/ci.yml"))).jobs;
const lowest = parseRange(engines).map(({ min }) => min);
const majors = lowest.map(([major]) => String(major));
// The action's major version is Dependabot's to raise.
const CHECKOUT: unknown = expect.stringMatching(/^actions\/checkout@v\d+$/);
const SETUP_NODE: unknown = expect.stringMatching(/^actions\/setup-node@v\d+$/);
const nodeEngine = (entry: z.infer<typeof Package> | undefined): string | undefined =>
  entry?.engines !== undefined && !Array.isArray(entry.engines) ? entry.engines.node : undefined;

/** The locked packages whose `engines.node` refuses `version`. */
const refusing = (version: Version, locked = packages): string[] =>
  Object.entries(locked).flatMap(([key, entry]) => {
    const range = nodeEngine(entry);
    return key === "" || range === undefined || admits(range, version) ? [] : [`${key}: ${range}`];
  });

describe("supported Node versions (finding 007)", () => {
  it("reads the range forms the lockfile uses and refuses others", () => {
    expect(admits("^20.19.0 || >=22.12.0", [22, 11, 9])).toBe(false);
    expect(admits("^20.19.0 || >=22.12.0", [22, 12, 0])).toBe(true);
    expect(admits("^20.19 || ^22.13", [24, 0, 0])).toBe(false);
    expect(admits("20 || >=22", [21, 0, 0])).toBe(false);
    expect(admits(">= 4", [22, 0, 0])).toBe(true);
    for (const range of ["<25", "22.x", "22.1.0", "*", ">=20 <25"]) expect(() => parseRange(range), range).toThrow("unknown Node range");
  });

  it("package-lock.json states the engines of package.json", () => {
    expect(nodeEngine(packages[""])).toBe(engines);
  });

  it("every locked package supports the lowest version of each supported Node major", () => {
    for (const version of lowest) expect(refusing(version), version.join(".")).toEqual([]);
    const needsNewer = { "node_modules/a": { engines: { node: ">=22.18" } }, "node_modules/b": { engines: { node: ">=20" } }, "node_modules/c": {} };
    expect(refusing([22, 13, 0], needsNewer)).toEqual(["node_modules/a: >=22.18"]);
  });

  it("engines admits no major that CI does not test", () => {
    expect(parseRange(engines).filter(({ caret }) => !caret)).toEqual([]);
    for (const major of [23, 25, 27]) expect(admits(engines, [major, 99, 0]), String(major)).toBe(false);
  });

  // A `node-version` beside `node-version-file` would win over it, so the inputs are compared whole.
  it("Verify runs on .nvmrc's version, a supported one", () => {
    const setupNode = jobs.verify.steps.filter((s) => s.uses?.startsWith("actions/setup-node@"));
    expect(setupNode).toStrictEqual([{ uses: SETUP_NODE, with: { "node-version-file": ".nvmrc", cache: "npm" } }]);
    expect(majors).toContain(nvmrc);
  });

  // check:policy does not hold this job to anything, so it is compared whole: an `if`, a `continue-on-error`, a
  // matrix `exclude` or a changed command would leave a version untested while its check is green or skipped.
  it("node-compatibility runs the policy check, the tests, the build and a Turkish locale on every other supported version", () => {
    expect(jobs["node-compatibility"]).toStrictEqual({
      name: "Node compatibility",
      "runs-on": "ubuntu-latest",
      "timeout-minutes": 15,
      strategy: { "fail-fast": false, matrix: { node: majors.filter((major) => major !== nvmrc) } },
      steps: [
        { uses: CHECKOUT, with: { "persist-credentials": false } },
        { uses: SETUP_NODE, with: { "node-version": "${{ matrix.node }}", "check-latest": true, cache: "npm" } },
        { name: "Policy integrity", run: "node scripts/check-policy.mjs" },
        { name: "Install", run: "npm ci --ignore-scripts" },
        { name: "Policy integrity (installed node_modules/.bin)", run: "node scripts/check-policy.mjs" },
        { name: "Unit and integration tests", run: "npm test" },
        { name: "Build", run: "npm run build" },
        { name: "CLI smoke test", run: "node dist/cli.js workflows" },
        {
          name: "Golden plans in a Turkish locale",
          env: { LC_ALL: "tr_TR.UTF-8" },
          run: `node -e 'if (new Intl.NumberFormat().resolvedOptions().locale !== "tr-TR") throw new Error("the locale is not Turkish")'
npm test -- tests/golden-plans.test.ts
`,
        },
      ],
    });
  });

  it("@types/node has the lowest supported major", () => {
    expect(packages["node_modules/@types/node"]?.version?.split(".")[0]).toBe(String(lowest[0]?.[0]));
  });
});
