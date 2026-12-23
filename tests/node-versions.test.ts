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
const Step = z.object({ uses: z.string().optional(), run: z.string().optional(), with: z.record(z.string(), z.unknown()).optional(), env: z.record(z.string(), z.string()).optional() });
const Workflow = z.object({
  jobs: z.record(z.string(), z.object({ strategy: z.object({ matrix: z.object({ node: z.array(z.string()) }) }).optional(), steps: z.array(Step) })),
});

const nvmrc = read(".nvmrc").trim();
const engines = z.object({ engines: z.object({ node: z.string() }) }).parse(JSON.parse(read("package.json"))).engines.node;
const packages = Lockfile.parse(JSON.parse(read("package-lock.json"))).packages;
const jobs = Workflow.parse(parse(read(".github/workflows/ci.yml"))).jobs;
const lowest = parseRange(engines).map(({ min }) => min);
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

  it("Verify runs on .nvmrc's version and node-compatibility on every other supported one", () => {
    const setupInputs = (job: string) => jobs[job]?.steps.find((s) => s.uses?.startsWith("actions/setup-node@"))?.with;
    expect(setupInputs("verify")).toMatchObject({ "node-version-file": ".nvmrc" });
    expect(setupInputs("node-compatibility")).toMatchObject({ "node-version": "${{ matrix.node }}" });
    const majors = lowest.map(([major]) => String(major));
    expect(majors).toContain(nvmrc);
    expect(jobs["node-compatibility"]?.strategy?.matrix.node).toEqual(majors.filter((major) => major !== nvmrc));
  });

  it("node-compatibility checks the policy around the install, then runs the tests, the build and a Turkish locale", () => {
    const steps = jobs["node-compatibility"]?.steps ?? [];
    const runs = steps.flatMap((s) => (s.run === undefined ? [] : [s.run]));
    expect(runs.slice(0, 5)).toEqual(["node scripts/check-policy.mjs", "npm ci --ignore-scripts", "node scripts/check-policy.mjs", "npm test", "npm run build"]);
    expect(steps.find((s) => s.env?.LC_ALL === "tr_TR.UTF-8")?.run).toContain("npm test -- tests/golden-plans.test.ts");
  });

  it("@types/node has the lowest supported major", () => {
    expect(packages["node_modules/@types/node"]?.version?.split(".")[0]).toBe(String(lowest[0]?.[0]));
  });
});
