/**
 * Golden example plans (Stage I Part I, NX-AUD-056): every brief in examples/briefs/ (YAML and
 * JSON) is planned through the CLI (`nexora plan <brief> --format json --today GOLDEN_TODAY`) and
 * the output must equal tests/golden/<brief stem>.plan.json byte for byte. A fixed planning date
 * keeps the deadline check, and so the whole plan, deterministic.
 *
 * The golden files are the safety net for rule refactors: a change that alters any example plan
 * fails here with a readable diff. When the change is intended, regenerate the golden files on
 * purpose and review their diff in the same PR:
 *
 *   UPDATE_GOLDEN=1 npx vitest run tests/golden-plans.test.ts
 *
 * Regeneration is explicit opt-in only: without UPDATE_GOLDEN=1 the test never writes a file, and
 * with it the test refuses to run in CI (CI set), so a CI run can never rewrite and pass silently.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadBriefFile } from "../src/brief/load.js";
import { EXIT_BLOCKED, EXIT_OK, main } from "../src/cli.js";
import type { CliIo } from "../src/cli.js";
import { PROJECT_TYPES } from "../src/types.js";
import type { ProjectPlan } from "../src/types.js";

const EXAMPLES_DIR = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const GOLDEN_DIR = fileURLToPath(new URL("./golden/", import.meta.url));
/** The fixed planning date of every golden plan (`--today`). */
const GOLDEN_TODAY = "2026-12-01";

const UPDATE = process.env.UPDATE_GOLDEN === "1";
if (UPDATE && process.env.CI !== undefined && process.env.CI !== "" && process.env.CI !== "false") {
  throw new Error("UPDATE_GOLDEN=1 is refused in CI: regenerate the golden plans locally and commit them.");
}

const EXAMPLE_FILES = readdirSync(EXAMPLES_DIR)
  .filter((file) => [".yaml", ".yml", ".json"].includes(extname(file)))
  .sort();
const stem = (file: string): string => basename(file, extname(file));
const goldenPath = (file: string): string => join(GOLDEN_DIR, `${stem(file)}.plan.json`);

async function planJson(file: string): Promise<{ code: number; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  const io: CliIo = {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  };
  const code = await main(["plan", join(EXAMPLES_DIR, file), "--format", "json", "--today", GOLDEN_TODAY], io);
  return { code, stdout, stderr };
}

describe("golden example plans", () => {
  it("has one golden plan per example brief and no stale golden files", () => {
    expect(new Set(EXAMPLE_FILES.map(stem)).size).toBe(EXAMPLE_FILES.length);
    if (UPDATE) return;
    const goldens = existsSync(GOLDEN_DIR) ? readdirSync(GOLDEN_DIR).filter((f) => f.endsWith(".plan.json")).sort() : [];
    expect(goldens).toEqual(EXAMPLE_FILES.map((file) => `${stem(file)}.plan.json`).sort());
  });

  it.each(EXAMPLE_FILES)("%s matches its golden plan", async (file) => {
    const result = await planJson(file);
    expect([EXIT_OK, EXIT_BLOCKED], result.stderr).toContain(result.code);
    const path = goldenPath(file);
    if (UPDATE) {
      mkdirSync(GOLDEN_DIR, { recursive: true });
      writeFileSync(path, result.stdout, "utf8");
      return;
    }
    if (!existsSync(path)) {
      throw new Error(`Missing golden plan ${path}: run UPDATE_GOLDEN=1 npx vitest run tests/golden-plans.test.ts`);
    }
    const expected = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
    // Structural comparison first: vitest prints a field-by-field diff of the plan objects.
    expect(JSON.parse(result.stdout) as ProjectPlan, `golden plan ${stem(file)}.plan.json`).toEqual(
      JSON.parse(expected) as ProjectPlan,
    );
    // Then the exact text (key order, formatting, trailing newline) the CLI writes; only a CRLF checkout is forgiven.
    expect(result.stdout).toBe(expected);
  });
});

describe("what the golden plans cover (NX-AUD-102)", () => {
  const plans = EXAMPLE_FILES.map((file) => JSON.parse(readFileSync(goldenPath(file), "utf8")) as ProjectPlan);

  it("every project type", () => {
    expect(new Set(plans.map((plan) => plan.classification.type))).toEqual(new Set(PROJECT_TYPES));
  });

  it.each<[string, (plan: ProjectPlan) => boolean]>([
    ["a framework the client chose", (plan) => plan.stack.overridden],
    ["a stack choice fixed by the brief", (plan) => plan.stack.constraintNotes.length > 0],
    ["a refused feature", (plan) => plan.features.some((feature) => feature.excluded)],
    ["a custom feature", (plan) => plan.profile.hasCustomFeatures],
    ["a blocked plan", (plan) => plan.readiness === "blocked"],
    ["an inferred shop", (plan) => plan.classification.type === "e-commerce" && plan.brief.project.type === undefined],
  ])("%s", (_, covered) => {
    expect(plans.some(covered)).toBe(true);
  });
});

describe("JSON example brief", () => {
  it("en-blog-cms.json loads as a valid brief", () => {
    const result = loadBriefFile(join(EXAMPLES_DIR, "en-blog-cms.json"));
    if (!result.ok) throw new Error(result.pretty);
    expect(result.brief.project.name).toBe("Northbound Notes");
    expect(result.brief.features).toHaveLength(4);
  });

  it("the examples include at least one JSON brief", () => {
    expect(EXAMPLE_FILES.some((file) => file.endsWith(".json"))).toBe(true);
  });
});
