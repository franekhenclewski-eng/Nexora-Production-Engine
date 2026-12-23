/**
 * Representative planning scenarios (Stage I Part II, objective B): the briefs of
 * tests/fixtures/planning-scenarios.yaml run through the CLI, and each plan is compared with what the
 * scenario expects of it. The golden plans pin whole plans of a few briefs; these pin the decisions that
 * matter for many. A deliberate change of a rule updates the expectation in the same PR.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { main } from "../src/cli.js";
import { readPlan } from "../src/plan/read.js";
import { verifyPlan } from "../src/plan/verify.js";
import type { StackRecommendation } from "../src/types.js";

interface Scenario {
  id: string;
  kind: string;
  code: number;
  brief: unknown;
  expect: {
    error?: string[];
    hidden?: string[];
    type?: string;
    locales?: string[];
    capabilities?: string[];
    framework?: string;
    /** Ids and runtime of the stack. */
    stack?: Partial<StackRecommendation>;
    blocking?: string[];
    custom?: string[];
    gaps?: string[];
    dependencies?: string[];
    workflows?: string[];
    named?: string[];
    after?: Record<string, string>;
    pages?: number;
    excluded?: number;
  };
}

const TODAY = "2026-12-22";
const SCENARIOS = parse(
  readFileSync(fileURLToPath(new URL("./fixtures/planning-scenarios.yaml", import.meta.url)), "utf8"),
) as Scenario[];

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "nexora-scenarios-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function plan(scenario: Scenario): Promise<{ code: number; stdout: string; stderr: string }> {
  const path = join(dir, `${scenario.id}.json`);
  writeFileSync(path, JSON.stringify(scenario.brief), "utf8");
  const out = { stdout: "", stderr: "" };
  const code = await main(["plan", path, "--format", "json", "--today", TODAY], {
    stdout: (text) => {
      out.stdout += text;
    },
    stderr: (text) => {
      out.stderr += text;
    },
  });
  return { code, ...out };
}

describe("planning scenarios", () => {
  it("cover the kinds of brief the assignment names, in both languages", () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(36);
    expect(new Set(SCENARIOS.map((scenario) => scenario.id)).size).toBe(SCENARIOS.length);
    expect([...new Set(SCENARIOS.map((scenario) => scenario.kind))]).toEqual(
      expect.arrayContaining([
        "simple website",
        "several pages",
        "complex",
        "incomplete brief",
        "ambiguous requirements",
        "contradictory requirements",
        "missing technical requirements",
        "conflicting technology",
        "unusual constraints",
        "external integrations",
        "dependent capabilities",
        "modernization",
        "repeated requirements",
        "sensitive information",
        "large project in two languages",
        "hosting against the stack",
      ]),
    );
    // The split of the first 33 that docs/roadmap/stage-1/PART-II.md §4 states: 17 in English, 16 in Polish.
    const inLanguage = (tag: string): number => SCENARIOS.slice(0, 33).filter((scenario) => scenario.id.includes(tag)).length;
    expect([inLanguage("-en-"), inLanguage("-pl-")]).toEqual([17, 16]);
  });

  it.each(SCENARIOS)("$id ($kind)", async (scenario) => {
    const { expect: wanted } = scenario;
    const result = await plan(scenario);
    expect(result.code, result.stderr).toBe(scenario.code);
    if (scenario.code === 1) {
      expect(result.stdout).toBe("");
      for (const text of wanted.error ?? []) expect(result.stderr).toContain(text);
      for (const text of wanted.hidden ?? []) expect(result.stderr).not.toContain(text);
      return;
    }
    const read = readPlan(JSON.parse(result.stdout));
    if (!read.ok) throw new Error(read.problems.join("\n"));
    const value = read.plan;
    // A program that builds reads it with verifyPlan, which plans the brief again.
    expect(verifyPlan(JSON.parse(result.stdout))).toStrictEqual({ ok: true, plan: value });

    const gaps = value.gaps.map((gap) => gap.id);
    const order = value.workflows.map((workflow) => workflow.id);
    expect(value.classification.type).toBe(wanted.type);
    expect(value.profile.locales).toEqual(wanted.locales);
    expect([...value.profile.capabilities].sort()).toEqual([...(wanted.capabilities ?? [])].sort());
    expect(value.gaps.filter((gap) => gap.severity === "blocking").map((gap) => gap.id)).toEqual(wanted.blocking ?? []);
    expect(order.filter((id) => id.startsWith("custom-feature-"))).toEqual(wanted.custom ?? []);
    expect(gaps).toEqual(expect.arrayContaining(wanted.gaps ?? []));
    expect(order).toEqual(expect.arrayContaining(wanted.workflows ?? []));
    expect(value.dependencies.map((dependency) => dependency.id)).toEqual(expect.arrayContaining(wanted.dependencies ?? []));
    if (wanted.framework !== undefined) expect(value.stack.framework).toBe(wanted.framework);
    if (wanted.stack !== undefined) expect(value.stack).toMatchObject(wanted.stack);
    if (wanted.pages !== undefined) expect(value.features.filter((feature) => feature.standardPage)).toHaveLength(wanted.pages);
    if (wanted.excluded !== undefined) expect(value.features.filter((feature) => feature.excluded)).toHaveLength(wanted.excluded);
    for (const [id, needed] of Object.entries(wanted.after ?? {})) {
      expect(value.workflows.find((workflow) => workflow.id === id)?.dependsOn).toContain(needed);
    }
    // The features repeat the brief, so what they quote does not count as planned.
    const planned = JSON.stringify({ ...value, brief: null, features: null, project: null });
    for (const text of wanted.named ?? []) expect(planned).toContain(text);

    // The same brief gives the same bytes again.
    expect((await plan(scenario)).stdout).toBe(result.stdout);
  });
});
