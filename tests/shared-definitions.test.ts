/**
 * One definition of the shared value lists and one normalization pass (Stage I Part I, NX-AUD-027):
 * the brief, the plan and the workflow conditions take the same budget tiers and content readiness,
 * and buildPlan normalizes the brief's features once and hands them to every step. The catalog and
 * registry schemas are exactly their types.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type * as Features from "../src/analysis/features.js";
import { normalizeFeatures } from "../src/analysis/features.js";
import { loadBriefFile } from "../src/brief/load.js";
import { ProjectBriefSchema } from "../src/brief/schema.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import type { DocumentsRegistrySchema } from "../src/integrations/documents.js";
import { buildPlan } from "../src/plan/build.js";
import { ProjectPlanSchema } from "../src/plan/schema.js";
import { BUDGET_TIERS, CONTENT_READINESS } from "../src/types.js";
import type { DocumentsRegistry, WorkflowCondition, WorkflowDefinition } from "../src/types.js";
import { WorkflowConditionSchema } from "../src/workflows/schema.js";
import type { WorkflowDefinitionSchema } from "../src/workflows/schema.js";
import type { Equal, Flat } from "./plan-schema.test.js";

vi.mock("../src/analysis/features.js", async (importOriginal) => {
  const original = await importOriginal<typeof Features>();
  return { ...original, normalizeFeatures: vi.fn(original.normalizeFeatures) };
});

const brief = ProjectBriefSchema.shape;
const profile = ProjectPlanSchema.shape.profile.shape;
const condition = WorkflowConditionSchema.shape;

describe("shared value lists", () => {
  it("the brief, the plan's profile and the workflow conditions have the same budget tiers", () => {
    const budgetTier = brief.constraints.unwrap().shape.budgetTier.unwrap();
    expect(budgetTier.options).toEqual(BUDGET_TIERS);
    expect(profile.budgetTier.options).toEqual(BUDGET_TIERS);
    expect(condition.budgetTiers.unwrap().element.options).toEqual(BUDGET_TIERS);
  });

  it("the brief, the plan's profile and the workflow conditions have the same content readiness", () => {
    const assets = brief.assets.unwrap().shape;
    expect(assets.content.unwrap().options).toEqual(CONTENT_READINESS);
    expect(assets.images.unwrap().options).toEqual(CONTENT_READINESS);
    expect(profile.contentReadiness.options).toEqual(CONTENT_READINESS);
    expect(condition.contentReadiness.unwrap().element.options).toEqual(CONTENT_READINESS);
  });
});

describe("the catalog and registry schemas and their types", () => {
  it("are equal, optional fields included (checked by npm run typecheck)", () => {
    const conditions: Equal<Flat<z.output<typeof WorkflowConditionSchema>>, Flat<WorkflowCondition>> = true;
    const definitions: Equal<Flat<z.output<typeof WorkflowDefinitionSchema>>, Flat<WorkflowDefinition>> = true;
    const registry: Equal<Flat<z.output<typeof DocumentsRegistrySchema>>, Flat<DocumentsRegistry>> = true;
    expect([conditions, definitions, registry]).toEqual([true, true, true]);
  });
});

describe("the pipeline diagram of OVERVIEW section 1", () => {
  it("shows the steps after the profile in the order buildPlan calls them", () => {
    const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
    const diagram = /```text\n(brief file[\s\S]*?)```/.exec(read("docs/architecture/OVERVIEW.md"))?.[1] ?? "";
    const body = /export function buildPlan\([\s\S]*?\n}\n/.exec(read("src/plan/build.ts"))?.[0] ?? "";
    const steps = ["analyzeGaps", "selectStack", "hostingConflictGap", "planWorkflows", "detectDependencies", "planSite", "mustUseGap", "sitePageGaps", "documentsForWorkflows"];
    // The first call in the code; in the diagram the step at the head of its line, not a mention in a remark.
    const inOrder = (at: (step: string) => number): string[] => {
      for (const step of steps) expect(at(step), step).toBeGreaterThanOrEqual(0);
      return [...steps].sort((a, b) => at(a) - at(b));
    };
    expect(inOrder((step) => diagram.indexOf(`──► ${step}`))).toEqual(inOrder((step) => body.indexOf(`${step}(`)));
  });
});

describe("buildPlan normalizes the features once", () => {
  beforeEach(() => {
    vi.mocked(normalizeFeatures).mockClear();
  });

  /** Calls that read any of the brief's features; the purpose, the goal and the notes are read on their own (NX-AUD-082, 091). */
  const callsReading = (features: string[]): string[][][] =>
    vi
      .mocked(normalizeFeatures)
      .mock.calls.filter(([texts]) => texts.some((text) => features.includes(text)))
      .map(([texts]) => [texts]);

  /** Reaches every step that reads the features: named languages, provider and custom-feature gaps, conflicts, dependencies. */
  const everyReader: ProjectBrief = {
    project: { name: "Fictional Hotel", purpose: "Hotel website" },
    goals: { primaryOutcome: "More bookings" },
    audience: { primary: "Guests" },
    features: ["Room booking", "Payments via Stripe", "English and German versions", "No newsletter", "AI room configurator"],
    constraints: { mustUse: ["Google Calendar"] },
  };

  it("for a brief whose features every step reads", () => {
    const plan = buildPlan(everyReader);
    expect(plan.profile.locales).toEqual(["en", "de"]);
    expect(plan.gaps.map((gap) => gap.id)).toEqual(expect.arrayContaining(["booking-provider", "custom-features"]));
    expect(plan.dependencies.map((dependency) => dependency.id)).toEqual(
      expect.arrayContaining(["booking-provider", "payment-provider-account"]),
    );
    expect(callsReading(everyReader.features)).toEqual([[everyReader.features]]);
  });

  it("for an example brief", () => {
    const loaded = loadBriefFile(fileURLToPath(new URL("../examples/briefs/pl-restaurant-booking.yaml", import.meta.url)));
    if (!loaded.ok) throw new Error(loaded.pretty);
    buildPlan(loaded.brief);
    expect(callsReading(loaded.brief.features)).toEqual([[loaded.brief.features]]);
  });
});
