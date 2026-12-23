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
import { buildPlan, ProjectPlanSchema, readPlan } from "../src/index.js";
import { loadDocumentsRegistry } from "../src/integrations/documents.js";
import { PROJECT_TYPES } from "../src/types.js";
import type { ProjectPlan } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EXAMPLES_DIR = join(ROOT, "examples/briefs");
const GOLDEN_DIR = join(ROOT, "tests/golden");
const EXAMPLE_FILES = readdirSync(EXAMPLES_DIR).filter((file) => /\.(ya?ml|json)$/.test(file)).sort();

const options = { catalog: loadCatalog(), registry: loadDocumentsRegistry(), today: "2026-12-01" };

/** The plan as a reader of the CLI's JSON sees it. */
const asJson = (plan: ProjectPlan): unknown => JSON.parse(JSON.stringify(plan));

const golden = (name = "eshop-missing-payment"): Record<string, unknown> =>
  JSON.parse(readFileSync(join(GOLDEN_DIR, `${name}.plan.json`), "utf8")) as Record<string, unknown>;

/** The schema accepts the plan and declares every field of it (parsing drops undeclared ones). */
function expectOnContract(plan: unknown, label: string): void {
  const result = ProjectPlanSchema.safeParse(plan);
  expect(result.error?.issues ?? [], label).toEqual([]);
  expect(result.data, label).toStrictEqual(plan);
  expect(readPlan(plan), label).toStrictEqual({ ok: true, plan });
}

/** Exact type equality: unlike assignability, it sees an optional field that only one side has. */
export type Flat<T> = T extends readonly (infer Item)[] ? Flat<Item>[] : T extends object ? { [K in keyof T]: Flat<T[K]> } : T;
export type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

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

  // 200 briefs in parts, so that none comes near the time limit of a test on a busy machine.
  it.each([1, 51, 101, 151])("the plans of the 50 generated briefs from seed %i", (first) => {
    const seen = { readiness: new Set<string>(), modes: new Set<string>(), sources: new Set<string | undefined>() };
    let excluded = 0;
    for (let seed = first; seed < first + 50; seed += 1) {
      const brief = randomBrief(seed);
      const plan = buildPlan(brief, options);
      expectOnContract(asJson(plan), `seed ${seed}: ${JSON.stringify(brief)}`);
      seen.readiness.add(plan.readiness);
      seen.sources.add(plan.stack.frameworkSource);
      for (const workflow of plan.workflows) seen.modes.add(workflow.mode);
      excluded += plan.features.filter((feature) => feature.excluded).length;
    }
    // Each part reaches the optional and union parts of the contract.
    expect([...seen.readiness].sort()).toEqual(expect.arrayContaining(["blocked", "ready-with-assumptions"]));
    expect([...seen.modes].sort()).toEqual(["configure", "custom", "reuse"]);
    expect(seen.sources).toEqual(new Set([undefined, "preferredStack", "mustUse"]));
    expect(excluded).toBeGreaterThan(0);
  });
});

describe("ProjectPlanSchema refuses a plan that breaks the contract", () => {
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
    ["an empty project name", { project: { name: "", slug: "shop", purpose: "Shop" } }, "project.name"],
    ["a project slug that is no folder name", { project: { name: "Shop", slug: "../shop", purpose: "Shop" } }, "project.slug"],
    ["a planning date that does not exist", { planningDate: "2026-02-30" }, "planningDate"],
    ["a brief digest that is no SHA-256", { briefDigest: "abc" }, "briefDigest"],
  ])("with %s", (_label, change, path) => {
    expect(issuePaths({ ...golden(), ...change })).toEqual([path]);
  });

  it.each(["mode", "agents", "skills", "outputs"] as const)("without the field %s of a planned workflow", (field) => {
    const plan = golden() as unknown as ProjectPlan;
    const [first, ...others] = plan.workflows;
    const { [field]: _removed, ...incomplete } = first as ProjectPlan["workflows"][number];
    expect(issuePaths({ ...plan, workflows: [incomplete, ...others] })).toEqual([`workflows.0.${field}`]);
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

describe("readPlan refuses a plan whose parts disagree (NX-AUD-101)", () => {
  /** Removes the plan's custom-feature workflows together with every reference to them. */
  const withoutCustomWorkflows = (plan: ProjectPlan): void => {
    const custom = (id: string): boolean => id.startsWith("custom-feature-");
    plan.workflows = plan.workflows.filter((workflow) => !custom(workflow.id));
    for (const workflow of plan.workflows) workflow.dependsOn = workflow.dependsOn.filter((id) => !custom(id));
    plan.dependencies = plan.dependencies.filter((dependency) => !custom(dependency.neededBy));
  };
  /** An edit of a golden plan that keeps its structure, and the start of the problem it gives. */
  const edited: [string, string, (plan: ProjectPlan) => void, string][] = [
    ["a blocked plan declared ready", "eshop-missing-payment", (p) => (p.readiness = "ready-to-start"), 'readiness is "ready-to-start"'],
    ["a blocked plan without its question", "eshop-missing-payment", (p) => (p.blockingQuestions = []), "blockingQuestions are not"],
    ["a ready plan declared blocked", "pl-bakery-website", (p) => (p.readiness = "blocked"), 'readiness is "blocked"'],
    ["assumptions declared settled", "pl-bakery-website", (p) => (p.readiness = "ready-to-start"), 'readiness is "ready-to-start"'],
    ["a removed workflow", "member-portal", (p) => p.workflows.splice(1, 1), "workflow "],
    ["a reversed order", "member-portal", (p) => p.workflows.reverse(), "workflow "],
    ["a workflow that depends on itself", "member-portal", (p) => p.workflows[2]?.dependsOn.push(p.workflows[2].id), "workflow "],
    ["a workflow planned twice", "member-portal", (p) => p.workflows.push(...p.workflows.slice(-1)), "workflow "],
    ["an unknown neededBy", "member-portal", (p) => Object.assign(p.dependencies[0] ?? {}, { neededBy: "nothing" }), "dependency "],
    ["an unlisted client document", "member-portal", (p) => (p.clientDocuments = []), "workflow "],
    ["a repeated gap", "member-portal", (p) => p.gaps.push(...p.gaps.slice(0, 1)), "gap "],
    ["a capability only a feature has", "member-portal", (p) => (p.profile.capabilities = []), "a feature has the capability"],
    ["a custom feature the profile denies", "member-portal", (p) => (p.profile.hasCustomFeatures = false), "profile.hasCustomFeatures"],
    ["two project types", "member-portal", (p) => (p.profile.type = "portfolio"), "the classification says"],
    ["assumptions without a gap", "pl-bakery-website", (p) => (p.gaps = []), 'readiness is "ready-with-assumptions"'],
    ["a repeated dependency", "member-portal", (p) => p.dependencies.push(...p.dependencies.slice(0, 1)), 'dependency "repository-access" occurs more than once'],
    ["a repeated client document", "member-portal", (p) => p.clientDocuments.push(...p.clientDocuments.slice(0, 1)), 'client document "client-brief-questionnaire" occurs more than once'],
    ["a repeated capability", "member-portal", (p) => p.profile.capabilities.push(...p.profile.capabilities.slice(0, 1)), 'capability "user-accounts" occurs more than once'],
    ["another project's slug", "member-portal", (p) => (p.project.slug = "other-client"), "project.slug is not the slug the brief gives"],
    ["another project's name", "member-portal", (p) => (p.project.name = "Other"), "project.name is not"],
    ["another project's purpose", "member-portal", (p) => (p.project.purpose = "Other"), "project.purpose is not"],
    ["a feature in two classes", "member-portal", (p) => Object.assign(p.features[0] ?? {}, { excluded: true }), 'features.0 is in 2 classes'],
    ["a feature in no class", "member-portal", (p) => Object.assign(p.features[1] ?? {}, { custom: false }), 'features.1 is in 0 classes'],
    ["a custom feature without its workflow", "member-portal", withoutCustomWorkflows, "the plan has 1 custom feature(s), but 0"],
    ["an existing site only the profile has", "member-portal", (p) => (p.profile.hasExistingSite = !p.profile.hasExistingSite), "classification.hasExistingSite"],
    ["an edited brief", "member-portal", (p) => (p.brief.project.purpose = "Something else"), "briefDigest is not"],
  ];
  it.each(edited)("%s", (_, file, edit, problem) => {
    const plan = golden(file);
    expect(readPlan(plan).ok).toBe(true);
    edit(plan as unknown as ProjectPlan);
    expect(ProjectPlanSchema.safeParse(plan).success).toBe(true);
    const result = readPlan(plan);
    expect(result.ok ? [] : result.problems.filter((text) => text.startsWith(problem))).not.toEqual([]);
  });

  it.each([
    ["a slug set by the brief", { name: "Fictional Studio", slug: "other-folder" }, "other-folder"],
    ["a name no folder can have", { name: "Con" }, "con-project"],
    ["a name without a Latin letter", { name: "Студия" }, "project"],
  ])("but accepts the slug the engine gives for %s", (_, project, slug) => {
    const brief = randomBrief(1);
    const plan = buildPlan({ ...brief, project: { ...project, purpose: brief.project.purpose } }, options);
    expect(plan.project.slug).toBe(slug);
    expectOnContract(asJson(plan), slug);
  });

  it("names the field of a structural problem, and accepts fields of a newer engine", () => {
    const { stack: _stack, ...broken } = golden();
    const result = readPlan(broken);
    expect(result.ok ? [] : result.problems.join("\n")).toContain("at stack");
    expect(readPlan(null).ok).toBe(false);
    expect(readPlan({ ...golden(), pages: [] }).ok).toBe(true);
  });
});

describe("schemaVersion policy", () => {
  /** The value with an unknown field added to every object in it, at any level. */
  const withAdded = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(withAdded);
    if (value === null || typeof value !== "object") return value;
    const fields = Object.entries(value).map(([key, item]) => [key, withAdded(item)] as const);
    return { ...Object.fromEntries(fields), addedLater: { any: "value" } };
  };

  // The first plan has gaps with an assumption, the second a blocking one.
  it.each(["member-portal", "eshop-missing-payment"])(
    "a plan that only adds fields, at every level, still parses as version 1, without them: %s",
    (name) => {
      const plan: unknown = JSON.parse(readFileSync(join(GOLDEN_DIR, `${name}.plan.json`), "utf8"));
      expect(ProjectPlanSchema.parse(withAdded(plan))).toStrictEqual(plan);
    },
  );

  it("is documented with the plan contract in OVERVIEW", () => {
    const overview = readFileSync(join(ROOT, "docs/architecture/OVERVIEW.md"), "utf8");
    const section = /### Plan contract \(`ProjectPlan`\)\n([\s\S]*?)\n##/.exec(overview)?.[1] ?? "";
    expect(section).toContain("`ProjectPlanSchema`");
    expect(section).toContain("| A new field, at any level, that existing readers can ignore | Stays the same (additive) |");
    expect(section).toMatch(/^\| A field removed, .* \| Rises by 1 \|$/m);
  });

  it("CI's smoke step checks every example plan of the built CLI against the exported schema", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    // Whole lines of the loop over the briefs: a commented-out line, or one outside the loop, does not count.
    const body = (/^\s*for brief in .+; do$([\s\S]*?)^\s*done$/m.exec(ci)?.[1] ?? "").split("\n").map((line) => line.trim());
    expect(body).toContain('import { ProjectPlanSchema } from "./dist/index.js";');
    expect(body).toContain("deepStrictEqual(ProjectPlanSchema.parse(plan), plan);");
    // The dry run of the generator: the same exit code as the plan, and no folder.
    expect(body).toContain('node dist/cli.js generate /tmp/plan.json --dry-run --projects-root "$RUNNER_TEMP/projects" > /tmp/generation.md');
    expect(body.filter((line) => line.startsWith('if [ "$generated" -ne "$code" ]; then ') && line.endsWith("exit 1; fi"))).toHaveLength(1);
    expect(body.filter((line) => line.startsWith('if [ -e "$RUNNER_TEMP/projects" ]; then ') && line.endsWith("exit 1; fi"))).toHaveLength(1);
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
