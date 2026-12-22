/**
 * The plan contract (Stage I Part I, NX-AUD-021): ProjectPlanSchema accepts every plan the engine
 * produces and declares every field of it, refuses a plan that breaks the contract, and describes
 * exactly the ProjectPlan type. The schemaVersion policy is in docs/architecture/OVERVIEW.md.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { loadBriefFile } from "../src/brief/load.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan, ProjectPlanSchema } from "../src/index.js";
import { loadDocumentsRegistry } from "../src/integrations/documents.js";
import { PROJECT_TYPES } from "../src/types.js";
import type { ProjectPlan } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EXAMPLES_DIR = join(ROOT, "examples/briefs");
const GOLDEN_DIR = join(ROOT, "tests/golden");
const EXAMPLE_FILES = readdirSync(EXAMPLES_DIR).filter((file) => /\.(ya?ml|json)$/.test(file)).sort();
const GOLDEN_FILES = readdirSync(GOLDEN_DIR).filter((file) => file.endsWith(".plan.json")).sort();

const options = { catalog: loadCatalog(), registry: loadDocumentsRegistry(), today: "2026-12-01" };

/** The plan as a reader of the CLI's JSON sees it. */
const asJson = (plan: ProjectPlan): unknown => JSON.parse(JSON.stringify(plan));

/** The schema accepts the plan and declares every field of it (parsing drops undeclared ones). */
function expectOnContract(plan: unknown, label: string): void {
  const result = ProjectPlanSchema.safeParse(plan);
  expect(result.error?.issues ?? [], label).toEqual([]);
  expect(result.data, label).toStrictEqual(plan);
}

/** Exact type equality: unlike assignability, it sees an optional field that only one side has. */
type Flat<T> = T extends readonly (infer Item)[] ? Flat<Item>[] : T extends object ? { [K in keyof T]: Flat<T[K]> } : T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("ProjectPlanSchema and the ProjectPlan type", () => {
  it("are equal (checked by npm run typecheck)", () => {
    const equal: Equal<Flat<z.output<typeof ProjectPlanSchema>>, Flat<ProjectPlan>> = true;
    // The check itself tells apart what assignability does not: a missing optional field.
    const optionalFieldSeen: Equal<Flat<{ a: string; b?: string }>, Flat<{ a: string }>> = false;
    expect([equal, optionalFieldSeen]).toEqual([true, false]);
  });
});

describe("ProjectPlanSchema accepts the engine's plans unchanged", () => {
  it.each(EXAMPLE_FILES)("%s", (file) => {
    const loaded = loadBriefFile(join(EXAMPLES_DIR, file));
    if (!loaded.ok) throw new Error(loaded.pretty);
    expectOnContract(asJson(buildPlan(loaded.brief, options)), file);
  });

  it.each(GOLDEN_FILES)("%s", (file) => {
    expectOnContract(JSON.parse(readFileSync(join(GOLDEN_DIR, file), "utf8")), file);
  });

  it("the plans of 200 generated briefs", () => {
    const seen = { readiness: new Set<string>(), modes: new Set<string>(), sources: new Set<string | undefined>() };
    let excluded = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const brief = randomBrief(seed);
      const plan = buildPlan(brief, options);
      expectOnContract(asJson(plan), `seed ${seed}: ${JSON.stringify(brief)}`);
      seen.readiness.add(plan.readiness);
      seen.sources.add(plan.stack.frameworkSource);
      for (const workflow of plan.workflows) seen.modes.add(workflow.mode);
      excluded += plan.features.filter((feature) => feature.excluded).length;
    }
    // The generated briefs reach the optional and union parts of the contract.
    expect([...seen.readiness].sort()).toEqual(expect.arrayContaining(["blocked", "ready-with-assumptions"]));
    expect([...seen.modes].sort()).toEqual(["configure", "custom", "reuse"]);
    expect(seen.sources).toEqual(new Set([undefined, "preferredStack", "mustUse"]));
    expect(excluded).toBeGreaterThan(0);
  });
});

describe("ProjectPlanSchema refuses a plan that breaks the contract", () => {
  const golden = (): Record<string, unknown> =>
    JSON.parse(readFileSync(join(GOLDEN_DIR, "eshop-missing-payment.plan.json"), "utf8")) as Record<string, unknown>;
  const issuePaths = (plan: unknown): string[] =>
    (ProjectPlanSchema.safeParse(plan).error?.issues ?? []).map((issue) => issue.path.join("."));

  it.each(Object.keys(golden()))("without the field %s", (field) => {
    const { [field]: _removed, ...rest } = golden();
    expect(issuePaths(rest)).toEqual([field]);
  });

  it.each([
    ["an unknown readiness", { readiness: "ready" }, "readiness"],
    ["another schema version", { schemaVersion: 2 }, "schemaVersion"],
    ["a schema version given as text", { schemaVersion: "1" }, "schemaVersion"],
    ["an empty project name", { project: { name: "", purpose: "Shop" } }, "project.name"],
  ])("with %s", (_label, change, path) => {
    expect(issuePaths({ ...golden(), ...change })).toEqual([path]);
  });

  it("without a field of a planned workflow", () => {
    const plan = golden() as unknown as ProjectPlan;
    const [first, ...others] = plan.workflows;
    const { mode: _mode, ...incomplete } = first as ProjectPlan["workflows"][number];
    expect(issuePaths({ ...plan, workflows: [incomplete, ...others] })).toEqual(["workflows.0.mode"]);
  });

  it("with an assumption on a blocking gap, or none on another gap", () => {
    const gap = { id: "some-gap", field: "constraints", question: "Which one?" };
    const withGap = (extra: object): unknown => ({ ...golden(), gaps: [{ ...gap, ...extra }] });
    expect(issuePaths(withGap({ severity: "blocking" }))).toEqual([]);
    expect(issuePaths(withGap({ severity: "blocking", assumption: "Stripe" }))).toEqual(["gaps.0.assumption"]);
    expect(issuePaths(withGap({ severity: "important", assumption: "Astro" }))).toEqual([]);
    expect(issuePaths(withGap({ severity: "important" }))).toEqual(["gaps.0.assumption"]);
  });
});

describe("schemaVersion policy", () => {
  it("a plan that only adds fields still parses as version 1, without the added fields", () => {
    const plan = JSON.parse(readFileSync(join(GOLDEN_DIR, "member-portal.plan.json"), "utf8")) as ProjectPlan;
    const newer = {
      ...plan,
      addedLater: { any: "value" },
      workflows: plan.workflows.map((workflow) => ({ ...workflow, addedLater: [] })),
      clientDocuments: plan.clientDocuments.map((document) => ({ ...document, addedLater: 1 })),
    };
    expect(ProjectPlanSchema.parse(newer)).toStrictEqual(plan);
  });

  it("is documented with the plan contract in OVERVIEW", () => {
    const overview = readFileSync(join(ROOT, "docs/architecture/OVERVIEW.md"), "utf8");
    const section = /### Plan contract \(`ProjectPlan`\)\n([\s\S]*?)\n##/.exec(overview)?.[1] ?? "";
    expect(section).toContain("`ProjectPlanSchema`");
    expect(section).toContain("| A new field, at any level, that existing readers can ignore | Stays the same (additive) |");
    expect(section).toMatch(/^\| A field removed, .* \| Rises by 1 \|$/m);
  });

  it("CI's smoke step checks every example plan of the built CLI against the exported schema", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toContain('import { ProjectPlanSchema } from "./dist/index.js";');
    expect(ci).toContain("deepStrictEqual(ProjectPlanSchema.parse(plan), plan);");
  });
});

/** A valid brief drawn from a fixed vocabulary by a seeded generator (mulberry32): the same seed, the same brief. */
function randomBrief(seed: number): ProjectBrief {
  let state = seed;
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const maybe = <T>(value: () => T, chance = 0.5): T | undefined => (random() < chance ? value() : undefined);
  const some = <T>(items: readonly T[], max: number): T[] => [
    ...new Set(Array.from({ length: 1 + Math.floor(random() * max) }, () => pick(items))),
  ];
  return {
    project: {
      name: pick(["Fictional Studio", "Żółta Łódź", "Test | <b>Name</b>"]),
      purpose: pick([
        "Landing page for a product launch",
        "Online shop with handmade goods",
        "Strona wizytówka dla piekarni",
        "Redesign of the current website",
        "Customer portal with accounts",
      ]),
      type: maybe(() => pick(PROJECT_TYPES)),
      locales: maybe(() => some(["en", "pl", "de", "ar"], 3)),
    },
    business: maybe(() => ({
      name: "Fictional",
      domain: maybe(() => "fictional.example"),
      existingWebsite: maybe(() => "https://old.fictional.example"),
    })),
    goals: { primaryOutcome: pick(["Collect leads", "Sell products", "Więcej klientów"]) },
    audience: { primary: "Everyone", regions: maybe(() => some(["Poland", "United States", "worldwide"], 2)) },
    features: some(
      [
        "Contact form",
        "Online shop with card payments",
        "No user accounts",
        "Bez kalkulatora",
        "Room booking",
        "Blog managed in a CMS",
        "User accounts",
        "Newsletter",
        "AI product configurator",
        "Kalkulator ceny",
        "Конфигуратор",
        "About us",
        "Pricing",
        "Donations with PayU",
        "Live chat",
        "Search",
      ],
      6,
    ),
    constraints: maybe(
      () => ({
        budgetTier: maybe(() => pick(["low", "medium", "high"] as const)),
        deadline: maybe(() => pick(["2026-12-10", "2027-06-01"])),
        hosting: maybe(() => pick(["Netlify", "Vercel", "shared hosting"])),
        preferredStack: maybe(() => pick(["SvelteKit", "Django", "Next.js, not WordPress"]), 0.3),
        mustUse: maybe(() => some(["WordPress", "Django", "Stripe", "Shopify", "Sanity"], 2), 0.4),
      }),
      0.8,
    ),
    assets: maybe(() => ({
      logo: maybe(() => true),
      content: maybe(() => pick(["ready", "partial", "none"] as const)),
    })),
  };
}
