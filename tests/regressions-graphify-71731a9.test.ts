/**
 * Regression tests for the Graphify review of 71731a9 (ledger GF-0024, GF-0025): each finding
 * with a test that fails without the fix and the counter-cases that must not regress. GF-0024 also
 * covers a requirement that replaces an earlier required CMS or site builder, and GF-0025 the
 * markdown label of the generated standard-pages workflow.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import { inline, renderPlanMarkdown } from "../src/report/markdown.js";
import { selectStack } from "../src/stack/select.js";
import type { NormalizedFeature, ProjectProfile, WorkflowDefinition } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";
import { CORE_DEVELOPMENT_ID, planWorkflows } from "../src/workflows/planner.js";

function brief(features: string[], overrides: Partial<ProjectBrief> = {}): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features,
    ...overrides,
  };
}

function profile(overrides: Partial<ProjectProfile> = {}): ProjectProfile {
  return {
    type: "marketing-site",
    capabilities: [],
    hasExistingSite: false,
    hasCustomFeatures: false,
    locales: ["en"],
    budgetTier: "medium",
    contentReadiness: "ready",
    access: "public",
    indexing: "allowed",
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

function feature(source: string, kind: "standard" | "custom" | "capability"): NormalizedFeature {
  return { source, capabilities: [], standardPage: kind === "standard", custom: kind === "custom" };
}

const GIT_CMS = "Git-based CMS (Decap CMS / Keystatic) — free";

describe("GF-0024: a required hosted site builder records the CMS it replaces", () => {
  const blogSite = (mustUse: string[]): ProjectBrief => brief(["Blog", "Contact form"], { constraints: { mustUse } });

  it("mustUse Wix on a content site with a Git-based CMS keeps that CMS as a rule-based alternative", () => {
    const plan = buildPlan(blogSite(["Wix"]));
    expect(plan.stack.cms).toBe("Wix (hosted site builder required by constraints.mustUse)");
    expect(plan.stack.alternatives[0]).toBe(`${GIT_CMS} (rule-based recommendation)`);
  });

  it("the builder constraint note names the replaced rule-based CMS", () => {
    const plan = buildPlan(blogSite(["Webflow"]));
    const note = plan.stack.constraintNotes.find((entry) => entry.startsWith("Webflow"));
    expect(note).toContain(`the rule-based CMS (${GIT_CMS})`);
    expect(plan.assumptions).toContain(`stack: ${note ?? ""}`);
  });

  it("the replaced CMS is shown among the alternatives in the markdown report", () => {
    const markdown = renderPlanMarkdown(buildPlan(blogSite(["Squarespace"])));
    // Bullets carry inline()-escaped text (P9): the parentheses are backslash-escaped.
    expect(markdown).toContain(inline(`${GIT_CMS} (rule-based recommendation)`));
  });

  it("must not regress: a builder on a stack without a rule-based CMS adds no CMS alternative and no CMS clause", () => {
    // buildPlan always injects the cms capability for a required builder; selectStack alone can lack it.
    const stack = selectStack(brief(["Contact form"], { constraints: { mustUse: ["Wix"] } }), profile({ capabilities: ["contact-form"] }));
    expect(stack.cms).toBe("Wix (hosted site builder required by constraints.mustUse)");
    expect(stack.alternatives.some((entry) => entry.includes("rule-based recommendation"))).toBe(false);
    const note = stack.constraintNotes.find((entry) => entry.startsWith("Wix")) ?? "";
    expect(note).not.toContain("rule-based CMS");
    expect(note).toContain("replacing Astro and the hosting,");
  });

  it("must not regress: the cms branch still records the rule-based CMS it replaces", () => {
    const plan = buildPlan(blogSite(["WordPress"]));
    expect(plan.stack.cms).toMatch(/^WordPress \(required by constraints\.mustUse/);
    expect(plan.stack.alternatives[0]).toBe(`${GIT_CMS} (rule-based recommendation)`);
  });

  it("a required CMS replaced by a required builder is not mislabelled as the rule-based recommendation", () => {
    const plan = buildPlan(blogSite(["WordPress", "Wix"]));
    expect(plan.stack.cms).toBe("Wix (hosted site builder required by constraints.mustUse)");
    const ruleBased = plan.stack.alternatives.filter((entry) => entry.endsWith("(rule-based recommendation)"));
    expect(ruleBased).toEqual([`${GIT_CMS} (rule-based recommendation)`]);
  });
});

describe("GF-0024: a requirement that replaces an earlier required CMS or builder says so and keeps it", () => {
  const blog = (mustUse: string[]): ProjectBrief => brief(["Blog"], { constraints: { mustUse } });
  const noteOf = (notes: string[], name: string): string => notes.find((entry) => entry.startsWith(name)) ?? "";

  it("[WordPress, Wix] with [Blog]: the builder note names the replaced required WordPress", () => {
    const { stack } = buildPlan(blog(["WordPress", "Wix"]));
    expect(stack.cms).toBe("Wix (hosted site builder required by constraints.mustUse)");
    const note = noteOf(stack.constraintNotes, "Wix");
    expect(note).toContain("replacing Astro, the required WordPress and the hosting,");
    expect(note).not.toContain("rule-based CMS");
  });

  it("[WordPress, Wix] with [Blog]: the required WordPress is kept first among the alternatives, labelled as required", () => {
    const { stack } = buildPlan(blog(["WordPress", "Wix"]));
    expect(stack.alternatives.slice(0, 2)).toEqual([
      "WordPress (required by constraints.mustUse)",
      `${GIT_CMS} (rule-based recommendation)`,
    ]);
  });

  it("[Wix, Squarespace] with [Blog]: Squarespace's note names the replaced required Wix", () => {
    const { stack } = buildPlan(blog(["Wix", "Squarespace"]));
    expect(stack.cms).toBe("Squarespace (hosted site builder required by constraints.mustUse)");
    expect(noteOf(stack.constraintNotes, "Squarespace")).toContain("replacing Astro, the required Wix and the hosting,");
    expect(noteOf(stack.constraintNotes, "Wix")).toContain(`replacing Astro, the rule-based CMS (${GIT_CMS}) and the hosting,`);
  });

  it("[Wix, Squarespace] with [Blog]: the required Wix is kept among the alternatives, labelled as required", () => {
    const { stack } = buildPlan(blog(["Wix", "Squarespace"]));
    expect(stack.alternatives.slice(0, 2)).toEqual(["Wix (required by constraints.mustUse)", `${GIT_CMS} (rule-based recommendation)`]);
  });

  it("[WordPress, Drupal] with [Blog]: the second CMS names the replaced required WordPress, not a rule-based one", () => {
    const { stack } = buildPlan(blog(["WordPress", "Drupal"]));
    expect(stack.cms).toMatch(/^Drupal \(required by constraints\.mustUse/);
    const note = noteOf(stack.constraintNotes, "Drupal");
    expect(note).toContain("replaces the required WordPress;");
    expect(note).not.toContain("rule-based CMS");
    expect(stack.alternatives.slice(0, 2)).toEqual(["WordPress (required by constraints.mustUse)", `${GIT_CMS} (rule-based recommendation)`]);
  });

  it("[Decap, Wix] with [Blog]: a required CMS the rules already chose is named as required when a builder replaces it", () => {
    const { stack } = buildPlan(blog(["Decap", "Wix"]));
    expect(noteOf(stack.constraintNotes, "Wix")).toContain("replacing Astro, the required Decap CMS and the hosting,");
    expect(stack.alternatives[0]).toBe("Decap CMS (required by constraints.mustUse)");
    expect(stack.alternatives.some((entry) => entry.endsWith("(rule-based recommendation)"))).toBe(false);
  });

  it("the markdown report lists the replaced required platform among the alternatives", () => {
    // Bullets carry inline()-escaped text (P9): the parentheses are backslash-escaped.
    expect(renderPlanMarkdown(buildPlan(blog(["WordPress", "Wix"])))).toContain(inline("WordPress (required by constraints.mustUse)"));
  });

  it("every required CMS and builder stays visible: in the CMS layer or among the alternatives", () => {
    for (const mustUse of [["WordPress", "Wix"], ["Wix", "Squarespace"], ["WordPress", "Drupal", "Webflow"]]) {
      const { stack } = buildPlan(blog(mustUse));
      const visible = [stack.cms ?? "", ...stack.alternatives];
      expect({ mustUse, missing: mustUse.filter((name) => !visible.some((entry) => entry.startsWith(name))) }).toEqual({ mustUse, missing: [] });
    }
  });

  it("must not regress: a single required CMS still replaces the rule-based CMS with the original note", () => {
    const { stack } = buildPlan(blog(["WordPress"]));
    expect(noteOf(stack.constraintNotes, "WordPress")).toBe(
      `WordPress is required by constraints.mustUse and replaces the rule-based CMS (${GIT_CMS}); headless use or a theme is decided in the architecture workflow.`,
    );
    expect(stack.alternatives.some((entry) => entry.endsWith("(required by constraints.mustUse)"))).toBe(false);
  });

  it("[Decap, Keystatic, Wix] with [Blog]: both required CMSs the rules already chose stay visible, labelled as required", () => {
    const { stack } = buildPlan(blog(["Decap", "Keystatic", "Wix"]));
    expect(stack.cms).toBe("Wix (hosted site builder required by constraints.mustUse)");
    expect(stack.alternatives.slice(0, 2)).toEqual([
      "Decap CMS (required by constraints.mustUse)",
      "Keystatic (required by constraints.mustUse)",
    ]);
    expect(stack.alternatives.some((entry) => entry.endsWith("(rule-based recommendation)"))).toBe(false);
  });

  it("[Decap, Keystatic, Wix] with [Blog]: the builder note names every replaced required CMS", () => {
    const { stack } = buildPlan(blog(["Decap", "Keystatic", "Wix"]));
    expect(noteOf(stack.constraintNotes, "Wix")).toContain(
      "replacing Astro, the required Decap CMS, the required Keystatic and the hosting,",
    );
    expect(stack.constraintNotes.filter((entry) => entry.startsWith("Decap") || entry.startsWith("Keystatic"))).toEqual([]);
  });

  it("[Sanity, Payload, Storyblok] on a shop with a blog: a required CMS replacing both rule-chosen required CMSs names both and keeps both", () => {
    const { stack } = buildPlan(brief(["Blog", "Online shop"], { constraints: { mustUse: ["Sanity", "Payload", "Storyblok"] } }));
    expect(stack.cms).toMatch(/^Storyblok \(required by constraints\.mustUse/);
    expect(stack.constraintNotes.filter((entry) => !entry.startsWith("Storyblok"))).toEqual([]);
    expect(noteOf(stack.constraintNotes, "Storyblok")).toContain("replaces the required Sanity and the required Payload CMS;");
    expect(stack.alternatives.slice(0, 2)).toEqual([
      "Sanity (required by constraints.mustUse)",
      "Payload CMS (required by constraints.mustUse)",
    ]);
  });

  it("[Sanity, Payload] on a shop with a blog: the rule-based headless CMS names both (Payload by keyword), so neither replaces the other", () => {
    const { stack } = buildPlan(brief(["Blog", "Online shop"], { constraints: { mustUse: ["Sanity", "Payload"] } }));
    expect(stack.cms).toBe("Headless CMS for editorial content (Sanity free tier / Payload, open-source)");
    expect(stack.constraintNotes.filter((entry) => entry.includes("CMS") || entry.startsWith("Sanity"))).toEqual([]);
    expect(stack.alternatives.some((entry) => entry.includes("constraints.mustUse"))).toBe(false);
  });

  it("[WordPress, Drupal, Wix] with [Blog]: each replaced required CMS is kept once and named by the note that replaced it", () => {
    const { stack } = buildPlan(blog(["WordPress", "Drupal", "Wix"]));
    expect(stack.cms).toBe("Wix (hosted site builder required by constraints.mustUse)");
    expect(stack.alternatives.slice(0, 3)).toEqual([
      "Drupal (required by constraints.mustUse)",
      "WordPress (required by constraints.mustUse)",
      `${GIT_CMS} (rule-based recommendation)`,
    ]);
    expect(noteOf(stack.constraintNotes, "Drupal")).toContain("replaces the required WordPress;");
    expect(noteOf(stack.constraintNotes, "Wix")).toContain("replacing Astro, the required Drupal and the hosting,");
    for (const name of ["WordPress", "Drupal"]) {
      expect(stack.alternatives.filter((entry) => entry === `${name} (required by constraints.mustUse)`)).toHaveLength(1);
    }
  });

  it("every required CMS and builder stays visible for multi-requirement combinations", () => {
    const combos = [
      ["Decap", "Keystatic", "Wix"],
      ["Keystatic", "Decap", "Webflow"],
      ["Decap", "Keystatic", "WordPress"],
      ["Sanity", "Payload", "Webflow"],
      ["WordPress", "Drupal", "Wix"],
      ["Wix", "WordPress"],
      ["WordPress", "Drupal", "Joomla"],
      ["Webflow", "Wix", "Squarespace"],
      ["Decap", "WordPress"],
      ["Keystatic", "Webflow"],
    ];
    for (const mustUse of combos) {
      const { stack } = buildPlan(blog(mustUse));
      const visible = [stack.cms ?? "", ...stack.alternatives];
      expect({ mustUse, missing: mustUse.filter((name) => !visible.some((entry) => entry.startsWith(name))) }).toEqual({ mustUse, missing: [] });
    }
  });

  it("must not regress: [Decap] or [Decap, Keystatic] alone keep the rule-based Git CMS layer without a note", () => {
    for (const mustUse of [["Decap"], ["Decap", "Keystatic"]]) {
      const { stack } = buildPlan(blog(mustUse));
      expect(stack.cms).toBe(GIT_CMS);
      expect(stack.constraintNotes).toEqual([]);
      expect(stack.alternatives.some((entry) => entry.includes("constraints.mustUse"))).toBe(false);
    }
  });

  it("must not regress: the earlier GF-0024 combinations keep their exact notes and alternatives", () => {
    const rows: { mustUse: string[]; cms: string; alternatives: string[]; notes: Record<string, string> }[] = [
      {
        mustUse: ["Wix"],
        cms: "Wix (hosted site builder required by constraints.mustUse)",
        alternatives: [`${GIT_CMS} (rule-based recommendation)`],
        notes: { Wix: `replacing Astro, the rule-based CMS (${GIT_CMS}) and the hosting,` },
      },
      {
        mustUse: ["WordPress", "Wix"],
        cms: "Wix (hosted site builder required by constraints.mustUse)",
        alternatives: ["WordPress (required by constraints.mustUse)", `${GIT_CMS} (rule-based recommendation)`],
        notes: { Wix: "replacing Astro, the required WordPress and the hosting,", WordPress: `replaces the rule-based CMS (${GIT_CMS});` },
      },
      {
        mustUse: ["Wix", "Squarespace"],
        cms: "Squarespace (hosted site builder required by constraints.mustUse)",
        alternatives: ["Wix (required by constraints.mustUse)", `${GIT_CMS} (rule-based recommendation)`],
        notes: { Squarespace: "replacing Astro, the required Wix and the hosting,", Wix: `replacing Astro, the rule-based CMS (${GIT_CMS}) and the hosting,` },
      },
      {
        mustUse: ["WordPress", "Drupal"],
        cms: "Drupal (required by constraints.mustUse; headless or theme decided in the architecture workflow)",
        alternatives: ["WordPress (required by constraints.mustUse)", `${GIT_CMS} (rule-based recommendation)`],
        notes: { Drupal: "replaces the required WordPress;" },
      },
      {
        mustUse: ["Decap", "Wix"],
        cms: "Wix (hosted site builder required by constraints.mustUse)",
        alternatives: ["Decap CMS (required by constraints.mustUse)"],
        notes: { Wix: "replacing Astro, the required Decap CMS and the hosting," },
      },
    ];
    for (const row of rows) {
      const { stack } = buildPlan(blog(row.mustUse));
      expect({ mustUse: row.mustUse, cms: stack.cms }).toEqual({ mustUse: row.mustUse, cms: row.cms });
      expect({ mustUse: row.mustUse, alternatives: stack.alternatives.slice(0, row.alternatives.length) }).toEqual({
        mustUse: row.mustUse,
        alternatives: row.alternatives,
      });
      expect(stack.alternatives.filter((entry) => entry.includes("constraints.mustUse") || entry.includes("rule-based recommendation"))).toHaveLength(
        row.alternatives.length,
      );
      for (const [name, fragment] of Object.entries(row.notes)) {
        expect({ mustUse: row.mustUse, name, note: noteOf(stack.constraintNotes, name).includes(fragment) }).toEqual({ mustUse: row.mustUse, name, note: true });
      }
    }
  });

  it("must not regress: a required CMS on a stack without a CMS layer still notes 'the rule-based CMS (none)'", () => {
    const stack = selectStack(brief(["Contact form"], { constraints: { mustUse: ["WordPress"] } }), profile({ capabilities: ["contact-form"] }));
    expect(noteOf(stack.constraintNotes, "WordPress")).toContain("replaces the rule-based CMS (none);");
    expect(stack.alternatives.some((entry) => entry.startsWith("WordPress"))).toBe(false);
  });
});

describe("GF-0025: standard pages always reach the plan", () => {
  it("the bundled catalog selects core-development for every profile (it has no appliesWhen)", () => {
    const core = loadCatalog().find((wf) => wf.id === CORE_DEVELOPMENT_ID);
    expect(core).toBeDefined();
    expect(core?.appliesWhen).toBeUndefined();
  });

  it("standard pages get a generated standard-pages workflow when the catalog excludes core-development", () => {
    const catalog = [
      def("intake", { phase: "intake" }),
      def(CORE_DEVELOPMENT_ID, { appliesWhen: { existingSite: true } }),
      def("ship", { phase: "deployment" }),
    ];
    const plan = planWorkflows(catalog, profile(), [feature("Cennik", "standard"), feature("FAQ", "standard")]);
    expect(plan.map((wf) => wf.id)).toEqual(["intake", "standard-pages", "ship"]);
    const pages = plan[1];
    expect(pages).toMatchObject({ phase: "development", mode: "configure", dependsOn: [], generated: true });
    expect(pages?.notes[0]).toContain('"Cennik", "FAQ"');
  });

  it("standard pages are planned when the catalog has no core-development at all, before custom features", () => {
    const plan = planWorkflows([def("ship", { phase: "deployment" })], profile(), [
      feature("Widget", "custom"),
      feature("About us", "standard"),
    ]);
    expect(plan.map((wf) => wf.id)).toEqual(["standard-pages", "custom-feature-widget", "ship"]);
    expect(plan[0]?.notes[0]).toContain('"About us"');
  });

  it("the generated standard-pages workflow does not clash with a catalog id", () => {
    const plan = planWorkflows([def("standard-pages")], profile(), [feature("FAQ", "standard")]);
    expect(plan.map((wf) => wf.id)).toEqual(["standard-pages", "standard-pages-2"]);
    expect(plan[1]?.generated).toBe(true);
  });

  describe("markdown label of generated workflows (fixture catalog without core-development)", () => {
    const fixturePlan = (catalog: WorkflowDefinition[]) =>
      buildPlan(brief(["About us", "Pricing", "Konfigurator mebli 3D"]), { catalog });
    const metaOf = (markdown: string, id: string): string => {
      const lines = markdown.split("\n");
      const heading = lines.findIndex((line) => line.startsWith("### ") && line.includes(`(\`${id}\`)`));
      return heading < 0 ? "" : (lines[heading + 2] ?? "");
    };

    it("the generated standard-pages workflow is labelled as generated for the standard pages", () => {
      const plan = fixturePlan([def("ship", { phase: "deployment" })]);
      expect(plan.workflows.some((wf) => wf.id === "standard-pages" && wf.generated)).toBe(true);
      const meta = metaOf(renderPlanMarkdown(plan), "standard-pages");
      expect(meta).toContain("generated for the standard pages");
      expect(meta).not.toContain("custom feature");
    });

    it("a standard-pages workflow renamed around a catalog id is still labelled as the standard pages", () => {
      const plan = fixturePlan([def("standard-pages"), def("ship", { phase: "deployment" })]);
      const markdown = renderPlanMarkdown(plan);
      expect(metaOf(markdown, "standard-pages-2")).toContain("generated for the standard pages");
      expect(metaOf(markdown, "standard-pages")).not.toContain("generated");
    });

    it("must not regress: custom-feature workflows keep the custom-feature label", () => {
      const plan = fixturePlan([def("ship", { phase: "deployment" })]);
      const custom = plan.workflows.find((wf) => wf.id.startsWith("custom-feature-"));
      expect(custom?.generated).toBe(true);
      expect(metaOf(renderPlanMarkdown(plan), custom?.id ?? "")).toContain("generated for a custom feature");
    });

    it("must not regress: catalog workflows carry no generated label", () => {
      const markdown = renderPlanMarkdown(buildPlan(brief(["About us", "Contact form"])));
      expect(markdown).not.toContain("generated for");
    });
  });

  it("must not regress: with core-development selected, standard pages stay a note on it and generate no workflow", () => {
    const plan = planWorkflows(loadCatalog(), profile(), [feature("Cennik", "standard")]);
    expect(plan.some((wf) => wf.generated)).toBe(false);
    expect(plan.some((wf) => wf.id === "standard-pages")).toBe(false);
    expect(plan.find((wf) => wf.id === CORE_DEVELOPMENT_ID)?.notes).toEqual([
      'Standard pages: "Cennik" — ordinary content pages built here from the list of pages in the plan (no bespoke workflow).',
    ]);
  });

  it("must not regress: without standard pages no standard-pages workflow is generated", () => {
    const plan = planWorkflows([def("ship", { phase: "deployment" })], profile(), [feature("Contact form", "capability")]);
    expect(plan.map((wf) => wf.id)).toEqual(["ship"]);
  });

  it("must not regress: buildPlan with the bundled catalog lists standard pages on core-development", () => {
    const plan = buildPlan(brief(["Pricing", "About us", "Contact form"]));
    expect(plan.workflows.some((wf) => wf.id === "standard-pages")).toBe(false);
    const core = plan.workflows.find((wf) => wf.id === CORE_DEVELOPMENT_ID);
    expect(core?.notes.some((note) => note.startsWith("Standard pages:"))).toBe(true);
  });
});
