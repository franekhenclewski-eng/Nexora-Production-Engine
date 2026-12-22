import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import documentsRegistry from "../integrations/microsoft365/nexora-documents.json" with { type: "json" };
import { WORKFLOW_PHASES } from "../src/types.js";
import type { NormalizedFeature, ProjectProfile, WorkflowDefinition } from "../src/types.js";
import { DEFAULT_CATALOG_DIR, loadCatalog, validateCatalog } from "../src/workflows/catalog.js";
import { matchesCondition } from "../src/workflows/conditions.js";
import { planWorkflows, slugify } from "../src/workflows/planner.js";
import { WorkflowConditionSchema, WorkflowDefinitionSchema } from "../src/workflows/schema.js";
import { frontMatterOf } from "./agent-tools.js";

const EXPECTED_IDS = [
  "project-intake",
  "site-audit",
  "architecture-and-stack",
  "design-system",
  "content-production",
  "core-development",
  "commerce-integration",
  "payments-integration",
  "cms-integration",
  "forms-and-integrations",
  "responsive-implementation",
  "seo-accessibility",
  "quality-assurance",
  "performance-optimization",
  "deployment-preparation",
  "maintenance-plan",
];

/**
 * The agents and Skills a catalog workflow may name: those that exist in `.claude/` (NX-AUD-034). A workflow that
 * names a removed or renamed agent or Skill fails, so the catalog cannot point at one that Stage III would not find.
 */
const CLAUDE_DIR = fileURLToPath(new URL("../.claude/", import.meta.url));

/** The `name:` of a Markdown file's YAML front matter, or undefined. */
function frontMatterName(file: string): string | undefined {
  const name = frontMatterOf(readFileSync(file, "utf8"))?.["name"];
  return typeof name === "string" ? name : undefined;
}

/** Agent names from `.claude/agents/<name>.md`, Skill names from `.claude/skills/<name>/SKILL.md`. */
function claudeNames(dir: string): { agents: string[]; skills: string[] } {
  const agents = readdirSync(join(dir, "agents"))
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.slice(0, -".md".length))
    .sort();
  const skills = readdirSync(join(dir, "skills"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, "skills", entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort();
  return { agents, skills };
}

/** The catalog workflows' references to agents or Skills that `known` does not hold, as "<workflow> -> <name>". */
function unknownReferences(workflows: WorkflowDefinition[], known: { agents: string[]; skills: string[] }): string[] {
  return workflows.flatMap((wf) => [
    ...wf.agents.filter((agent) => !known.agents.includes(agent)).map((agent) => `${wf.id} -> agent ${agent}`),
    ...wf.skills.filter((skill) => !known.skills.includes(skill)).map((skill) => `${wf.id} -> skill ${skill}`),
  ]);
}

const { agents: KNOWN_AGENTS, skills: KNOWN_SKILLS } = claudeNames(CLAUDE_DIR);

function profile(overrides: Partial<ProjectProfile> = {}): ProjectProfile {
  return {
    type: "marketing-site",
    capabilities: [],
    hasExistingSite: false,
    hasCustomFeatures: false,
    locales: ["en"],
    budgetTier: "medium",
    contentReadiness: "ready",
    ...overrides,
  };
}

function def(id: string, overrides: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return {
    id,
    name: id,
    phase: "development",
    description: `${id} workflow`,
    dependsOn: [],
    steps: ["do it"],
    outputs: [],
    validation: [],
    agents: [],
    skills: [],
    clientDocuments: [],
    adaptation: { configure: [], redesign: [] },
    ...overrides,
  };
}

function feature(source: string, custom = true, standardPage = false): NormalizedFeature {
  return { source, capabilities: [], standardPage, custom };
}

const tempDirs: string[] = [];
function tempCatalog(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "nexora-catalog-"));
  tempDirs.push(dir);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const catalog = loadCatalog();
const byId = new Map(catalog.map((wf) => [wf.id, wf]));

describe("workflow schema", () => {
  it("applies defaults for omitted arrays and adaptation", () => {
    const parsed = WorkflowDefinitionSchema.parse({
      id: "x",
      name: "X",
      phase: "intake",
      description: "d",
      steps: ["a"],
    });
    expect(parsed).toEqual({
      id: "x",
      name: "X",
      phase: "intake",
      description: "d",
      steps: ["a"],
      dependsOn: [],
      outputs: [],
      validation: [],
      agents: [],
      skills: [],
      clientDocuments: [],
      adaptation: { configure: [], redesign: [] },
    });
    const partial = WorkflowDefinitionSchema.parse({
      id: "x",
      name: "X",
      phase: "intake",
      description: "d",
      steps: ["a"],
      adaptation: { configure: [{ when: { multiLocale: true }, note: "n" }] },
    });
    expect(partial.adaptation.redesign).toEqual([]);
  });

  it("rejects unknown keys, unknown phases, enums and empty steps", () => {
    const base = { id: "x", name: "X", phase: "intake", description: "d", steps: ["a"] };
    expect(WorkflowDefinitionSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(WorkflowDefinitionSchema.safeParse({ ...base, phase: "launch" }).success).toBe(false);
    expect(WorkflowDefinitionSchema.safeParse({ ...base, steps: [] }).success).toBe(false);
    expect(WorkflowConditionSchema.safeParse({ projectTypes: ["shop"] }).success).toBe(false);
    expect(WorkflowConditionSchema.safeParse({ anyCapability: ["teleport"] }).success).toBe(false);
    expect(WorkflowConditionSchema.safeParse({ anyCapability: [] }).success).toBe(false);
    expect(WorkflowConditionSchema.safeParse({ unknownKey: true }).success).toBe(false);
    expect(WorkflowConditionSchema.safeParse({ budgetTiers: ["low"], multiLocale: true }).success).toBe(true);
  });
});

describe("bundled catalog", () => {
  it("resolves the default directory to <repo>/workflows/catalog", () => {
    expect(DEFAULT_CATALOG_DIR.replace(/\\/g, "/")).toMatch(/\/workflows\/catalog\/?$/);
    expect(readdirSync(DEFAULT_CATALOG_DIR).length).toBe(EXPECTED_IDS.length);
  });

  it("contains exactly the expected workflows and passes validateCatalog", () => {
    expect([...catalog.map((wf) => wf.id)].sort()).toEqual([...EXPECTED_IDS].sort());
    expect(validateCatalog(catalog)).toEqual([]);
  });

  it("loads in file-name order", () => {
    const ids = catalog.map((wf) => wf.id);
    expect(ids).toEqual([...ids].sort());
  });

  it("has concrete steps, outputs, validation and known agents/skills", () => {
    for (const wf of catalog) {
      expect(wf.steps.length, wf.id).toBeGreaterThanOrEqual(4);
      expect(wf.steps.length, wf.id).toBeLessThanOrEqual(8);
      expect(wf.outputs.length, wf.id).toBeGreaterThan(0);
      expect(wf.validation.length, wf.id).toBeGreaterThan(0);
      expect(wf.agents.length, wf.id).toBeGreaterThan(0);
    }
    expect(unknownReferences(catalog, { agents: KNOWN_AGENTS, skills: KNOWN_SKILLS })).toEqual([]);
  });

  it("derives the known agents and Skills from .claude/, each named as its file", () => {
    expect(KNOWN_AGENTS).toEqual([
      "nexora-architect",
      "nexora-implementer",
      "nexora-intake-analyst",
      "nexora-pr-steward",
      "nexora-qa-validator",
    ]);
    expect(KNOWN_SKILLS).toEqual(["nexora-client-documents", "nexora-intake", "nexora-pr-lifecycle"]);
    for (const agent of KNOWN_AGENTS) expect(frontMatterName(join(CLAUDE_DIR, "agents", `${agent}.md`)), agent).toBe(agent);
    for (const skill of KNOWN_SKILLS) expect(frontMatterName(join(CLAUDE_DIR, "skills", skill, "SKILL.md")), skill).toBe(skill);
  });

  it("every agent and every Skill in .claude/ is named by at least one catalog workflow", () => {
    expect(KNOWN_AGENTS.filter((agent) => !catalog.some((wf) => wf.agents.includes(agent)))).toEqual([]);
    expect(KNOWN_SKILLS.filter((skill) => !catalog.some((wf) => wf.skills.includes(skill)))).toEqual([]);
  });

  it("a workflow naming a removed agent or Skill fails (the architect deleted from a copy of .claude/)", () => {
    const dir = mkdtempSync(join(tmpdir(), "nexora-claude-"));
    try {
      mkdirSync(join(dir, "agents"));
      mkdirSync(join(dir, "skills"));
      for (const agent of KNOWN_AGENTS.filter((a) => a !== "nexora-architect")) writeFileSync(join(dir, "agents", `${agent}.md`), `---\nname: ${agent}\n---\n`);
      for (const skill of KNOWN_SKILLS.filter((s) => s !== "nexora-intake")) {
        mkdirSync(join(dir, "skills", skill));
        writeFileSync(join(dir, "skills", skill, "SKILL.md"), `---\nname: ${skill}\n---\n`);
      }
      // A Skill folder without SKILL.md is not a Skill.
      mkdirSync(join(dir, "skills", "nexora-intake"));
      const missing = unknownReferences(catalog, claudeNames(dir));
      expect(missing).toContain("architecture-and-stack -> agent nexora-architect");
      expect(missing).toContain("project-intake -> skill nexora-intake");
      expect(missing.every((ref) => /-> (agent nexora-architect|skill nexora-intake)$/.test(ref))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("references only client documents registered in the Microsoft 365 registry, at the right stage", () => {
    const templates = new Map(documentsRegistry.templates.map((t) => [t.id, t.stage]));
    const used = new Set<string>();
    for (const wf of catalog) {
      for (const doc of wf.clientDocuments) {
        expect(templates.has(doc), `${wf.id} -> ${doc}`).toBe(true);
        expect(templates.get(doc), `${wf.id} -> ${doc}`).toBe(wf.phase);
        used.add(doc);
      }
    }
    expect([...used].sort()).toEqual([...templates.keys()].sort());
    expect(byId.get("project-intake")?.clientDocuments).toEqual([
      "client-brief-questionnaire",
      "commercial-offer",
      "service-agreement",
      "data-processing-agreement",
    ]);
  });

  it("assigns the expected phases and applicability conditions", () => {
    expect(byId.get("site-audit")?.appliesWhen).toEqual({ existingSite: true });
    expect(byId.get("commerce-integration")?.appliesWhen).toEqual({ anyCapability: ["e-commerce"] });
    expect(byId.get("payments-integration")?.appliesWhen).toEqual({
      anyCapability: ["payments"],
      noneOfCapabilities: ["e-commerce"],
    });
    expect(byId.get("cms-integration")?.appliesWhen).toEqual({ anyCapability: ["cms", "blog"] });
    expect(byId.get("quality-assurance")?.phase).toBe("testing");
    expect(byId.get("maintenance-plan")?.phase).toBe("maintenance");
  });
});

describe("loadCatalog", () => {
  const valid = (id: string, extra = ""): string =>
    `id: ${id}\nname: ${id}\nphase: intake\ndescription: d\nsteps: [a]\n${extra}`;

  it("loads .yaml and .yml, ignores other files, sorts by file name", () => {
    const dir = tempCatalog({
      "b-flow.yml": valid("b-flow", "dependsOn: [a-flow]\n"),
      "a-flow.yaml": valid("a-flow"),
      "README.md": "# not a workflow",
    });
    expect(loadCatalog(dir).map((wf) => wf.id)).toEqual(["a-flow", "b-flow"]);
  });

  it("returns an empty catalog for an empty directory", () => {
    expect(loadCatalog(tempCatalog({}))).toEqual([]);
  });

  it("names the file on schema errors", () => {
    const dir = tempCatalog({ "broken.yaml": "id: broken\nname: B\nphase: nowhere\ndescription: d\nsteps: [a]\n" });
    expect(() => loadCatalog(dir)).toThrow(/broken\.yaml[\s\S]*phase/);
  });

  it("names the file on YAML syntax errors", () => {
    const dir = tempCatalog({ "bad.yaml": "id: [unclosed\n" });
    expect(() => loadCatalog(dir)).toThrow(/bad\.yaml/);
  });

  it("requires the id to equal the file stem", () => {
    const dir = tempCatalog({ "other-name.yaml": valid("real-id") });
    expect(() => loadCatalog(dir)).toThrow(/other-name\.yaml.*file name stem/);
  });

  it("throws on cross-workflow errors", () => {
    const dir = tempCatalog({ "a-flow.yaml": valid("a-flow", "dependsOn: [ghost]\n") });
    expect(() => loadCatalog(dir)).toThrow(/unknown workflow "ghost"/);
  });

  it("rejects a missing directory", () => {
    const dir = tempCatalog({});
    const missing = join(dir, "missing");
    expect(() => loadCatalog(missing)).toThrow();
    mkdirSync(missing);
    expect(loadCatalog(missing)).toEqual([]);
  });
});

describe("validateCatalog", () => {
  it("accepts an empty catalog and same-phase dependencies", () => {
    expect(validateCatalog([])).toEqual([]);
    expect(validateCatalog([def("a"), def("b", { dependsOn: ["a"] })])).toEqual([]);
  });

  it("detects duplicate ids", () => {
    expect(validateCatalog([def("a"), def("a")])).toEqual(['Duplicate workflow id "a"']);
  });

  it("detects non-kebab-case ids", () => {
    const errors = validateCatalog([def("Bad_Id"), def("trailing-"), def("ok-id-2")]);
    expect(errors).toEqual([
      'Workflow id "Bad_Id" must be kebab-case',
      'Workflow id "trailing-" must be kebab-case',
    ]);
  });

  it("detects unknown and self dependencies", () => {
    expect(validateCatalog([def("a", { dependsOn: ["ghost"] })])).toEqual([
      'Workflow "a" depends on unknown workflow "ghost"',
    ]);
    expect(validateCatalog([def("a", { dependsOn: ["a"] })])).toEqual(['Workflow "a" depends on itself']);
  });

  it("detects dependencies on a later phase", () => {
    const errors = validateCatalog([
      def("early", { phase: "intake", dependsOn: ["late"] }),
      def("late", { phase: "deployment" }),
    ]);
    expect(errors).toEqual(['Workflow "early" (phase intake) depends on "late" in later phase deployment']);
  });

  it("detects dependency cycles", () => {
    const errors = validateCatalog([
      def("a", { dependsOn: ["c"] }),
      def("b", { dependsOn: ["a"] }),
      def("c", { dependsOn: ["b"] }),
      def("d", { dependsOn: ["a"] }),
    ]);
    expect(errors).toEqual(["Dependency cycle: a -> c -> b -> a"]);
  });
});

describe("matchesCondition", () => {
  it("treats an undefined or empty condition as always matching", () => {
    expect(matchesCondition(undefined, profile())).toBe(true);
    expect(matchesCondition({}, profile())).toBe(true);
  });

  it("evaluates each key", () => {
    const p = profile({
      type: "e-commerce",
      capabilities: ["e-commerce", "payments"],
      hasExistingSite: true,
      hasCustomFeatures: true,
      locales: ["pl", "en"],
      budgetTier: "low",
      contentReadiness: "partial",
    });
    expect(matchesCondition({ projectTypes: ["e-commerce", "web-application"] }, p)).toBe(true);
    expect(matchesCondition({ projectTypes: ["portfolio"] }, p)).toBe(false);
    expect(matchesCondition({ anyCapability: ["blog", "payments"] }, p)).toBe(true);
    expect(matchesCondition({ anyCapability: ["blog"] }, p)).toBe(false);
    expect(matchesCondition({ allCapabilities: ["e-commerce", "payments"] }, p)).toBe(true);
    expect(matchesCondition({ allCapabilities: ["e-commerce", "blog"] }, p)).toBe(false);
    expect(matchesCondition({ existingSite: true }, p)).toBe(true);
    expect(matchesCondition({ existingSite: false }, p)).toBe(false);
    expect(matchesCondition({ customFeatures: true }, p)).toBe(true);
    expect(matchesCondition({ customFeatures: false }, p)).toBe(false);
    expect(matchesCondition({ budgetTiers: ["low", "medium"] }, p)).toBe(true);
    expect(matchesCondition({ budgetTiers: ["high"] }, p)).toBe(false);
    expect(matchesCondition({ contentReadiness: ["partial"] }, p)).toBe(true);
    expect(matchesCondition({ contentReadiness: ["none"] }, p)).toBe(false);
  });

  it("treats multiLocale as more than one locale", () => {
    expect(matchesCondition({ multiLocale: true }, profile({ locales: ["pl", "en"] }))).toBe(true);
    expect(matchesCondition({ multiLocale: true }, profile({ locales: ["pl"] }))).toBe(false);
    expect(matchesCondition({ multiLocale: false }, profile({ locales: ["pl"] }))).toBe(true);
    expect(matchesCondition({ multiLocale: false }, profile({ locales: [] }))).toBe(true);
  });

  it("requires all present keys to hold (AND)", () => {
    const cond = { existingSite: true, projectTypes: ["e-commerce" as const] };
    expect(matchesCondition(cond, profile({ hasExistingSite: true, type: "e-commerce" }))).toBe(true);
    expect(matchesCondition(cond, profile({ hasExistingSite: true }))).toBe(false);
    expect(matchesCondition(cond, profile({ type: "e-commerce" }))).toBe(false);
  });
});

describe("planWorkflows with the bundled catalog", () => {
  const ids = (p: ProjectProfile, features: NormalizedFeature[] = []): string[] =>
    planWorkflows(catalog, p, features).map((wf) => wf.id);

  it("plans a simple marketing site with every workflow reused as is", () => {
    const plan = planWorkflows(catalog, profile(), []);
    expect(plan.map((wf) => wf.id)).toEqual([
      "project-intake",
      "architecture-and-stack",
      "design-system",
      "content-production",
      "core-development",
      "responsive-implementation",
      "seo-accessibility",
      "quality-assurance",
      "performance-optimization",
      "deployment-preparation",
      "maintenance-plan",
    ]);
    for (const wf of plan) {
      expect(wf.mode, wf.id).toBe("reuse");
      expect(wf.notes, wf.id).toEqual([]);
      expect(wf.generated, wf.id).toBe(false);
    }
    expect(plan.find((wf) => wf.id === "architecture-and-stack")?.dependsOn).toEqual(["project-intake"]);
    expect(plan.find((wf) => wf.id === "responsive-implementation")?.dependsOn).toEqual(["core-development"]);
  });

  it("includes site-audit only when an existing site is present", () => {
    expect(ids(profile())).not.toContain("site-audit");
    const withSite = ids(profile({ hasExistingSite: true }));
    expect(withSite).toContain("site-audit");
    expect(withSite.indexOf("site-audit")).toBeLessThan(withSite.indexOf("architecture-and-stack"));
  });

  it("includes commerce-integration for e-commerce and payments-integration for payments without a shop", () => {
    expect(ids(profile({ type: "e-commerce" }))).not.toContain("commerce-integration");
    expect(ids(profile({ capabilities: ["e-commerce"] }))).toContain("commerce-integration");
    expect(ids(profile({ capabilities: ["payments"] }))).not.toContain("commerce-integration");
    expect(ids(profile({ capabilities: ["payments"] }))).toContain("payments-integration");
    expect(ids(profile({ capabilities: ["e-commerce", "payments"] }))).not.toContain("payments-integration");
    expect(ids(profile({ capabilities: ["blog"] }))).not.toContain("commerce-integration");
    expect(ids(profile({ capabilities: ["blog"] }))).not.toContain("payments-integration");
  });

  it("selects capability-driven development workflows", () => {
    const plan = ids(profile({ capabilities: ["blog", "contact-form"] }));
    expect(plan).toContain("cms-integration");
    expect(plan).toContain("forms-and-integrations");
  });

  it("configures workflows when configure rules match", () => {
    const plan = planWorkflows(catalog, profile({ budgetTier: "low", locales: ["pl", "en"] }), []);
    const get = (id: string) => plan.find((wf) => wf.id === id);
    expect(get("design-system")?.mode).toBe("configure");
    expect(get("design-system")?.notes[0]).toMatch(/lean token set/);
    expect(get("seo-accessibility")?.mode).toBe("configure");
    expect(get("seo-accessibility")?.notes[0]).toMatch(/hreflang/);
    expect(get("content-production")?.mode).toBe("configure");
    expect(get("content-production")?.notes[0]).toMatch(/translation/);
    expect(get("core-development")?.mode).toBe("reuse");
  });

  it("marks workflows custom when a redesign rule matches, listing redesign notes first", () => {
    const plan = planWorkflows(catalog, profile({ contentReadiness: "none", locales: ["pl", "en"] }), []);
    const content = plan.find((wf) => wf.id === "content-production");
    expect(content?.mode).toBe("custom");
    expect(content?.notes).toHaveLength(2);
    expect(content?.notes[0]).toMatch(/copywriting/);
    expect(content?.notes[1]).toMatch(/translation/);
  });

  it("redesigns the audit for e-commerce migrations and configures commerce for payments", () => {
    const plan = planWorkflows(
      catalog,
      profile({ type: "e-commerce", hasExistingSite: true, capabilities: ["e-commerce", "payments"] }),
      [],
    );
    const get = (id: string) => plan.find((wf) => wf.id === id);
    expect(get("site-audit")?.mode).toBe("custom");
    expect(get("site-audit")?.notes[0]).toMatch(/migration/);
    expect(get("commerce-integration")?.mode).toBe("configure");
    expect(get("performance-optimization")?.mode).toBe("configure");
    expect(get("responsive-implementation")?.dependsOn).toEqual(["core-development", "commerce-integration"]);
    const order = plan.map((wf) => wf.id);
    expect(order.indexOf("commerce-integration")).toBeLessThan(order.indexOf("responsive-implementation"));
  });

  it("generates custom-feature workflows right after core-development", () => {
    const features = [
      feature("Online shop", false),
      feature("3D furniture configurator"),
      feature("Kalkulator zdolności kredytowej — ŁÓDŹ"),
    ];
    const plan = planWorkflows(catalog, profile({ hasCustomFeatures: true, capabilities: ["contact-form"] }), features);
    const order = plan.map((wf) => wf.id);
    const core = order.indexOf("core-development");
    expect(order.slice(core, core + 4)).toEqual([
      "core-development",
      "custom-feature-3d-furniture-configurator",
      "custom-feature-kalkulator-zdolnosci-kredytowej-lodz",
      "forms-and-integrations",
    ]);
    const custom = plan.find((wf) => wf.id === "custom-feature-3d-furniture-configurator");
    expect(custom).toEqual({
      id: "custom-feature-3d-furniture-configurator",
      name: "Custom feature: 3D furniture configurator",
      phase: "development",
      mode: "custom",
      generated: true,
      dependsOn: ["core-development"],
      steps: [
        "Clarify acceptance criteria and document assumptions",
        "Evaluate existing libraries/services before building",
        "Design and implement the feature with tests",
        "Add e2e coverage and update documentation",
      ],
      validation: ["unit tests", "e2e test of the feature"],
      notes: ["No reusable catalog workflow matched this feature; NEXORA designs it specifically for the project."],
      clientDocuments: [],
    });
    expect(plan.find((wf) => wf.id === "core-development")?.mode).toBe("configure");
    expect(plan.filter((wf) => wf.generated)).toHaveLength(2);
  });

  it("keeps generated ids unique", () => {
    const plan = planWorkflows(catalog, profile(), [
      feature("Price calculator"),
      feature("price calculator!"),
      feature("Price   Calculator"),
      feature("???"),
      feature("!!!"),
    ]);
    expect(plan.filter((wf) => wf.generated).map((wf) => wf.id)).toEqual([
      "custom-feature-price-calculator",
      "custom-feature-price-calculator-2",
      "custom-feature-price-calculator-3",
      "custom-feature-feature",
      "custom-feature-feature-2",
    ]);
  });

  it("is deterministic and respects dependencies and phase order", () => {
    const p = profile({
      type: "e-commerce",
      hasExistingSite: true,
      capabilities: ["e-commerce", "blog", "newsletter"],
      hasCustomFeatures: true,
    });
    const features = [feature("Loyalty points")];
    const first = planWorkflows(catalog, p, features);
    expect(planWorkflows(catalog, p, features)).toEqual(first);
    const position = new Map(first.map((wf, i) => [wf.id, i]));
    for (const wf of first) {
      for (const dep of wf.dependsOn) expect(position.get(dep)!, `${dep} before ${wf.id}`).toBeLessThan(position.get(wf.id)!);
    }
    const phases = first.map((wf) => WORKFLOW_PHASES.indexOf(wf.phase));
    expect(phases).toEqual([...phases].sort((a, b) => a - b));
    // Every catalog workflow except payments-integration (a shop uses commerce-integration) + 1 generated.
    expect(first).toHaveLength(EXPECTED_IDS.length);
  });

  it("does not mutate the catalog", () => {
    const snapshot = structuredClone(catalog);
    planWorkflows(catalog, profile({ hasExistingSite: true, capabilities: ["payments"] }), [feature("X")]);
    expect(catalog).toEqual(snapshot);
  });
});

describe("planWorkflows ordering and edge cases", () => {
  it("orders by dependencies even against catalog order, tie-breaking by phase then catalog order", () => {
    const defs = [
      def("z-dev", { phase: "development", dependsOn: ["y-dev"] }),
      def("y-dev", { phase: "development" }),
      def("b-intake", { phase: "intake" }),
      def("a-intake", { phase: "intake" }),
      def("deploy", { phase: "deployment" }),
    ];
    expect(planWorkflows(defs, profile(), []).map((wf) => wf.id)).toEqual([
      "b-intake",
      "a-intake",
      "y-dev",
      "z-dev",
      "deploy",
    ]);
  });

  it("drops dependencies on unselected workflows", () => {
    const defs = [def("base", { appliesWhen: { existingSite: true } }), def("next", { dependsOn: ["base"] })];
    expect(planWorkflows(defs, profile(), [])).toMatchObject([{ id: "next", dependsOn: [] }]);
  });

  it("generates custom features without core-development dependency when it is not selected", () => {
    const plan = planWorkflows([def("intake", { phase: "intake" }), def("ship", { phase: "deployment" })], profile(), [
      feature("Widget"),
    ]);
    expect(plan.map((wf) => wf.id)).toEqual(["intake", "custom-feature-widget", "ship"]);
    expect(plan[1]?.dependsOn).toEqual([]);
  });

  it("avoids clashing with catalog ids", () => {
    const plan = planWorkflows([def("custom-feature-widget")], profile(), [feature("Widget")]);
    expect(plan.map((wf) => wf.id)).toEqual(["custom-feature-widget", "custom-feature-widget-2"]);
  });

  it("returns an empty plan for an empty catalog and no custom features", () => {
    expect(planWorkflows([], profile(), [feature("Contact form", false)])).toEqual([]);
  });

  it("throws on a dependency cycle in an unvalidated catalog", () => {
    expect(() => planWorkflows([def("a", { dependsOn: ["b"] }), def("b", { dependsOn: ["a"] })], profile(), [])).toThrow(
      /cycle/,
    );
  });
});

describe("slugify", () => {
  it("produces ASCII kebab-case of at most 40 characters", () => {
    expect(slugify("Konfigurator Mebli 3D")).toBe("konfigurator-mebli-3d");
    expect(slugify("Zażółć gęślą jaźń")).toBe("zazolc-gesla-jazn");
    expect(slugify("Straße & Café")).toBe("strasse-cafe");
    const long = slugify("A very long feature description that definitely exceeds forty characters");
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(slugify("  --  ")).toBe("feature");
  });
});

describe("dynamic condition and standard pages", () => {
  const catalog = loadCatalog();

  it("matches `dynamic` against the shared isDynamicProfile predicate", () => {
    expect(WorkflowConditionSchema.safeParse({ dynamic: true }).success).toBe(true);
    expect(matchesCondition({ dynamic: true }, profile({ type: "web-application" }))).toBe(true);
    expect(matchesCondition({ dynamic: true }, profile({ type: "modernization", capabilities: ["user-accounts"] }))).toBe(true);
    expect(matchesCondition({ dynamic: true }, profile({ capabilities: ["payments"] }))).toBe(true);
    expect(matchesCondition({ dynamic: true }, profile({ capabilities: ["contact-form"] }))).toBe(false);
    expect(matchesCondition({ dynamic: false }, profile())).toBe(true);
  });

  it("redesigns the audit and configures performance for a modernized shop (type modernization)", () => {
    const plan = planWorkflows(
      catalog,
      profile({ type: "modernization", hasExistingSite: true, capabilities: ["e-commerce", "payments", "user-accounts"] }),
      [],
    );
    expect(plan.find((wf) => wf.id === "site-audit")?.mode).toBe("custom");
    expect(plan.find((wf) => wf.id === "performance-optimization")?.mode).toBe("configure");
    const brochure = planWorkflows(catalog, profile({ type: "modernization", hasExistingSite: true }), []);
    expect(brochure.find((wf) => wf.id === "site-audit")?.mode).toBe("reuse");
  });

  it("lists standard pages on core-development without generating workflows for them", () => {
    const plan = planWorkflows(catalog, profile(), [feature("Cennik", false, true), feature("FAQ", false, true)]);
    expect(plan.some((wf) => wf.generated)).toBe(false);
    const core = plan.find((wf) => wf.id === "core-development");
    expect(core?.mode).toBe("configure");
    expect(core?.notes).toEqual([
      'Standard pages: "Cennik", "FAQ" — ordinary content pages built here from the sitemap (no bespoke workflow).',
    ]);
  });

  it("reports identical notes of several matched rules once", () => {
    const rule = { when: { budgetTiers: ["medium" as const] }, note: "Same note" };
    const plan = planWorkflows([def("x", { adaptation: { configure: [rule, { ...rule, when: {} }], redesign: [] } })], profile(), []);
    expect(plan[0]?.notes).toEqual(["Same note"]);
  });
});
