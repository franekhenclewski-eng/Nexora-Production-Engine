/** loadPlanFile: a plan file is untrusted input; every way it can be wrong is a refusal with a reason, never a throw. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildPlan, digestPlan, loadPlanFile, MAX_PLAN_FILE_BYTES, parseBrief, renderPlanMarkdown } from "../src/index.js";
import type { ProjectPlan } from "../src/index.js";

const text = readFileSync("tests/golden/member-portal.plan.json", "utf8");
const plan = JSON.parse(text) as ProjectPlan;
let dir = "";
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "nexora-plan-load-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const file = (content: string | Buffer): string => {
  const path = join(dir, "plan.json");
  writeFileSync(path, content);
  return path;
};
const problems = (path: string): string => {
  const result = loadPlanFile(path);
  return result.ok ? "accepted" : `${result.reason}: ${result.problems.join("\n")}`;
};

describe("loadPlanFile", () => {
  it.each<[string, string]>([
    ["as written", text],
    ["with a byte order mark", `\uFEFF${text}`],
    ["with CRLF line ends", text.replaceAll("\n", "\r\n")],
    // Harmless: the plan returned is the engine's own, whatever the first value was.
    ["with a repeated key whose last value is the true one", `{"readiness":"blocked","brief":{"notes":"other"},${text.slice(1)}`],
  ])("accepts a plan %s and returns the engine's own", (_, content) => {
    expect(loadPlanFile(file(content))).toStrictEqual({ ok: true, plan });
  });

  it.each<[string, string | Buffer, RegExp]>([
    ["empty", " \n", /^invalid: .* is empty$/],
    ["the Markdown report", renderPlanMarkdown(plan), /^invalid: .*--format json/],
    ["truncated", text.slice(0, 4000), /^invalid: .* is not valid JSON at line \d+, column \d+$/],
    ["JSON with a word without quotation marks", '{"a": Klient}', /^invalid: .* is not valid JSON near line 1, column 1$/],
    ["cut after a key", '{"a":', /^invalid: .* is not valid JSON: the text ends too early$/],
    ["npm's banner first", `\n> nexora nexora\n\n${text}`, /^invalid: .*write the plan with --out/],
    ["UTF-16", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]), /^load: .*UTF-16 LE/],
    ["UTF-16 BE", Buffer.from([0xfe, 0xff, 0x00, 0x7b]), /^load: .*UTF-16 BE/],
    ["UTF-32 LE", Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x7b, 0x00, 0x00, 0x00]), /^load: .*UTF-32 LE/],
    ["UTF-32 BE", Buffer.from([0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0x00, 0x7b]), /^load: .*UTF-32 BE/],
    ["UTF-16 without a mark", Buffer.from(text, "utf16le"), /^load: .*NUL bytes/],
    ["Latin-1", Buffer.from([0x7b, 0xe9, 0x7d]), /^load: .*not valid UTF-8/],
    ["another schemaVersion", text.replace('"schemaVersion": 1', '"schemaVersion": 2'), /schemaVersion/],
    ["another engine", text.replace(/"engineVersion": "[^"]+"/, '"engineVersion": "9.9.9"'), /engine 9\.9\.9/],
    ["one with a repeated key and another value last", text.trimEnd().replace(/}$/, ',"readiness":"blocked"}'), /^invalid: /],
    ["deeply nested", `{"a":${"[".repeat(1_000_000)}${"]".repeat(1_000_000)}}`, /^invalid: /],
  ])("refuses a file that is %s", (_, content, reason) => {
    expect(problems(file(content))).toMatch(reason);
  });

  it("does not quote the text of the plan in a syntax error", () => {
    expect(problems(file(`{"notes": "Klient-Prywatny" Klient-Prywatny}`))).not.toContain("Prywatny");
  });

  it("lists a limited number of problems", () => {
    const wrong = { ...plan, gaps: Array(100_000).fill(1) };
    const result = loadPlanFile(file(JSON.stringify(wrong)));
    expect(result.ok ? [] : result.problems).toHaveLength(21);
  });

  it("shortens a problem that names an endless id", () => {
    const [gap] = plan.gaps;
    const long = { ...gap, id: "x".repeat(100_000) };
    const result = loadPlanFile(file(JSON.stringify({ ...plan, gaps: [...plan.gaps, long, long] })));
    const lengths = result.ok ? [] : result.problems.map((problem) => problem.length);
    expect(Math.max(...lengths)).toBe(501);
  });

  it("refuses a folder, a missing file, a link to nothing, a pipe and a file over the limit; follows a link", () => {
    expect(problems(dir)).toMatch(/^load: .*not a regular file/);
    expect(problems(join(dir, "none.json"))).toMatch(/^load: .*ENOENT/);
    const link = join(dir, "link.json");
    symlinkSync(join(dir, "plan.json"), link);
    expect(problems(link)).toMatch(/^load: .*ENOENT/);
    file(text);
    expect(problems(link)).toBe("accepted");
    const pipe = join(dir, "pipe");
    execFileSync("mkfifo", [pipe]);
    expect(problems(pipe)).toMatch(/^load: .*not a regular file/);
    const large = file("");
    truncateSync(large, MAX_PLAN_FILE_BYTES + 1);
    expect(problems(large)).toMatch(/^load: .*too large/);
  });

  it("the plan of a brief with the longest text fits", () => {
    // 1 MiB of brief text whose characters JSON must escape, in the fields the plan repeats most.
    const feature = (i: number): string => `Bespoke widget ${i} ${'"ż" '.repeat(490)}`.slice(0, 2000).trim();
    const brief = JSON.stringify({
      project: { name: "Large", purpose: "Company website" },
      goals: { primaryOutcome: "Leads" },
      audience: { primary: "Everyone" },
      features: Array.from({ length: 200 }, (_, i) => feature(i)),
      constraints: { mustUse: Array.from({ length: 200 }, (_, i) => `Tool${i} ${"x\" ".repeat(150)}`.trim()) },
    });
    const parsed = parseBrief(brief, "json");
    if (!parsed.ok) throw new Error(parsed.pretty);
    const size = Buffer.byteLength(JSON.stringify(buildPlan(parsed.brief), null, 2));
    expect(size).toBeLessThan(MAX_PLAN_FILE_BYTES);
  }, 60_000);

  it("the plan of the most pages in the most languages is blocked, and too large only when each feature adds a form and a map", () => {
    const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const locales = Array.from({ length: 200 }, (_, i) => `en-${LETTERS[Math.floor(i / 26)] ?? ""}${LETTERS[i % 26] ?? ""}`);
    const written = (feature: string): { readiness: string; path: string } => {
      const large = buildPlan({
        project: { name: "Large", purpose: "Company website", type: "marketing-site", locales },
        goals: { primaryOutcome: "Leads" },
        audience: { primary: "Everyone" },
        features: Array.from({ length: 200 }, (_, i) => `${feature} ${i}`),
      });
      return { readiness: large.readiness, path: file(JSON.stringify(large, null, 2)) };
    };
    for (const feature of ["Bespoke widget for the visitors of our big old site, number", "Enquiry form for the visitors of our big old house no"]) {
      const fits = written(feature);
      expect([feature, fits.readiness, loadPlanFile(fits.path).ok]).toEqual([feature, "blocked", true]);
    }
    // A known limit, with ordinary languages: the plan is blocked already, and here it is refused as too large.
    const both = written("Enquiry form and map of the trails for the visitors no");
    expect(both.readiness).toBe("blocked");
    expect(problems(both.path)).toMatch(/^load: .*too large/);
  }, 60_000);
});

describe("digestPlan", () => {
  it("does not depend on the order of the keys, and changes with a value", () => {
    const reversed = Object.fromEntries(Object.entries(plan).reverse()) as unknown as ProjectPlan;
    expect(digestPlan(plan)).toMatch(/^[0-9a-f]{64}$/);
    expect(digestPlan(reversed)).toBe(digestPlan(plan));
    expect(digestPlan({ ...plan, readiness: "blocked" })).not.toBe(digestPlan(plan));
  });
});
