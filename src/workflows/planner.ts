import { siteLanguages } from "../analysis/features.js";
import { MAX_SLUG_LENGTH } from "../brief/schema.js";
import { WORKFLOW_PHASES } from "../types.js";
import type { NormalizedFeature, PlannedWorkflow, ProjectProfile, WorkflowDefinition } from "../types.js";
import { matchesCondition } from "./conditions.js";
import { lifecycleOrder } from "./lifecycle.js";

/** Catalog workflow that generated custom-feature workflows attach to. */
export const CORE_DEVELOPMENT_ID = "core-development";

/** Start of the id of every generated custom-feature workflow. */
export const CUSTOM_FEATURE_PREFIX = "custom-feature-";

/** Name of the workflow generated for a custom feature; unique, as normalizeFeatures drops duplicates. */
export const customFeatureName = (source: string): string => `Custom feature: ${source}`;

/**
 * Workflows a custom feature may extend, so it waits for those that are planned (NX-AUD-094): an order
 * integration or a course sold on the site cannot be tested before the shop or the payment exists.
 */
const CUSTOM_FEATURE_FOUNDATIONS = [CORE_DEVELOPMENT_ID, "commerce-integration", "payments-integration"];

const CUSTOM_FEATURE_STEPS = [
  "Clarify acceptance criteria and document assumptions",
  "Evaluate existing libraries/services before building",
  "Design and implement the feature with tests",
  "Add e2e coverage and update documentation",
];
const CUSTOM_FEATURE_VALIDATION = ["unit tests", "e2e test of the feature"];
const CUSTOM_FEATURE_NOTE =
  "No reusable catalog workflow matched this feature; NEXORA designs it specifically for the project.";

/** Generated workflow that builds the standard pages when the catalog selected no core-development. */
const STANDARD_PAGES_ID = "standard-pages";
const STANDARD_PAGES_STEPS = [
  "Build every listed page from the sitemap with real or placeholder content",
  "Wire navigation, routing and metadata for the pages",
  "Review the pages against the approved content and design system",
];
const STANDARD_PAGES_VALIDATION = ["every listed page is reachable from the navigation"];

/**
 * Execution inputs of the generated workflows, which have no catalog entry to take them from: the
 * implementer builds and the QA validator checks, as in the catalog's commerce-integration and
 * payments-integration. The names must exist in .claude/ (tests/workflows.test.ts).
 */
export const GENERATED_WORKFLOW_DEFAULTS = {
  agents: ["nexora-implementer", "nexora-qa-validator"],
  skills: ["nexora-pr-lifecycle"],
  outputs: {
    customFeature: [
      "Working feature that meets its acceptance criteria",
      "Unit and e2e tests of the feature",
      "Updated documentation with the feature's assumptions",
    ],
    standardPages: ["Implemented standard pages, reachable from the navigation"],
  },
} as const;

/**
 * Adapt the reusable catalog to one project.
 *
 * 1. Select catalog workflows whose `appliesWhen` matches the profile.
 * 2. Decide the adaptation mode per workflow: "custom" when any redesign rule matches, else
 *    "configure" when any configure rule matches, else "reuse". Notes list the matched rules
 *    (redesign notes first).
 * 3. Generate a bespoke "custom-feature-*" workflow for every custom feature (no capability and
 *    no standard page matched). Standard pages get no workflow of their own: they are listed in a
 *    configure note of core-development, which builds them. A catalog that does not select
 *    core-development for the profile (the bundled one always does: it has no `appliesWhen`) never
 *    drops them: one generated "standard-pages" workflow builds them instead, placed like the
 *    custom-feature workflows that also lose their core-development home there. Generated workflows
 *    get their agents, skills and outputs from GENERATED_WORKFLOW_DEFAULTS; a catalog workflow
 *    keeps the ones of its catalog entry.
 * 4. Make the later lifecycle wait for the generated workflows: their ids are added to the
 *    dependsOn of every planned catalog workflow in a phase after "development" that depends on no
 *    other such workflow (the entry points of the later phases; in the bundled catalog,
 *    responsive-implementation), so every later workflow waits for them, directly or transitively.
 * 5. Order the result with lifecycleOrder (topologically by `dependsOn`; ties are broken by phase,
 *    WORKFLOW_PHASES order, and then by catalog order), with generated workflows placed right after
 *    core-development (before the same-phase cms- and forms-and-integrations) or, for custom features,
 *    right after the commerce- or payments-integration they also depend on; without core-development
 *    they follow the catalog workflows.
 *
 * A dependency on a workflow that was not selected is replaced by that workflow's nearest selected
 * dependencies (through any chain of unselected ones), so the plan keeps every ordering the catalog
 * implies; a replacement that another dependency of the workflow already implies is left out.
 * Throws on a dependency cycle (a catalog that passed validateCatalog never has one).
 */
export function planWorkflows(
  catalog: WorkflowDefinition[],
  profile: ProjectProfile,
  features: NormalizedFeature[],
): PlannedWorkflow[] {
  const selected = catalog.filter((def) => matchesCondition(def.appliesWhen, profile));
  const selectedIds = new Set(selected.map((def) => def.id));

  const resolve = dependencyResolver(catalog, selectedIds);
  const planned = selected.map((def) => adaptWorkflow(def, profile, resolve(def)));
  const core = planned.find((wf) => wf.id === CORE_DEVELOPMENT_ID);
  const usedIds = new Set(selectedIds);
  const generated: PlannedWorkflow[] = [];
  if (core) addStandardPages(core, features);
  else generated.push(...generateStandardPagesWorkflow(features, usedIds));
  generated.push(...generateCustomFeatureWorkflows(features, selectedIds, usedIds));
  waitForGenerated(planned, generated);

  // Sequence used for tie-breaking. With core-development selected, generated workflows go first:
  // they depend on core-development, so they still follow it, but now precede the same-phase
  // integrations they do not depend on (cms-integration sorts before core-development by file name, so
  // a position right after core in catalog order would not keep it behind). Without it they go last.
  const sequence = selectedIds.has(CORE_DEVELOPMENT_ID) ? [...generated, ...planned] : [...planned, ...generated];

  return lifecycleOrder(sequence);
}

/**
 * The dependsOn of a selected workflow in the plan: its selected dependencies in catalog order,
 * each unselected one replaced in place by its nearest selected dependencies (recursively). A
 * replacement already listed, or reachable in the catalog from another entry of the list, is left
 * out: it adds no ordering. Dependencies on ids unknown to the catalog are dropped as before.
 */
function dependencyResolver(
  catalog: WorkflowDefinition[],
  selectedIds: ReadonlySet<string>,
): (def: WorkflowDefinition) => string[] {
  const byId = new Map(catalog.map((def) => [def.id, def]));

  const nearestSelected = (id: string, seen: Set<string>): string[] => {
    if (seen.has(id)) return [];
    seen.add(id);
    if (selectedIds.has(id)) return [id];
    return (byId.get(id)?.dependsOn ?? []).flatMap((dep) => nearestSelected(dep, seen));
  };

  const reachable = (from: string, target: string): boolean => {
    const stack = [...(byId.get(from)?.dependsOn ?? [])];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (id === target) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...(byId.get(id)?.dependsOn ?? []));
    }
    return false;
  };

  return (def) => {
    const result: string[] = [];
    const substitutes = new Set<string>();
    for (const dep of def.dependsOn) {
      if (selectedIds.has(dep)) {
        result.push(dep);
        continue;
      }
      for (const substitute of nearestSelected(dep, new Set([def.id]))) {
        if (def.dependsOn.includes(substitute) || substitutes.has(substitute)) continue;
        substitutes.add(substitute);
        result.push(substitute);
      }
    }
    // Leave out a replacement that another entry already implies (a declared dependency stays).
    return result.filter(
      (id) => !substitutes.has(id) || !result.some((other) => other !== id && reachable(other, id)),
    );
  };
}

/**
 * Add the generated workflows' ids to the dependsOn of every planned catalog workflow in a phase
 * after "development" that depends on no other such workflow outside the generated ones' own
 * dependencies, so the later phases wait for them. A workflow the generated ones already wait for
 * (core-development and what it depends on) is skipped, so an unvalidated catalog never gets a
 * cycle it does not have.
 */
function waitForGenerated(planned: PlannedWorkflow[], generated: PlannedWorkflow[]): void {
  if (generated.length === 0) return;
  const development = WORKFLOW_PHASES.indexOf("development");
  const later = new Set(
    planned.filter((wf) => WORKFLOW_PHASES.indexOf(wf.phase) > development).map((wf) => wf.id),
  );
  const byId = new Map(planned.map((wf) => [wf.id, wf]));
  const upstream = new Set<string>();
  const stack = generated.flatMap((gen) => gen.dependsOn);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (upstream.has(id)) continue;
    upstream.add(id);
    stack.push(...(byId.get(id)?.dependsOn ?? []));
  }
  for (const wf of planned) {
    // A later dependency passes the wait on only when it is not upstream: upstream workflows are
    // skipped here and never wait for the generated ones.
    if (!later.has(wf.id) || upstream.has(wf.id) || wf.dependsOn.some((dep) => later.has(dep) && !upstream.has(dep))) {
      continue;
    }
    for (const gen of generated) if (!wf.dependsOn.includes(gen.id)) wf.dependsOn.push(gen.id);
  }
}

function adaptWorkflow(def: WorkflowDefinition, profile: ProjectProfile, dependsOn: string[]): PlannedWorkflow {
  const redesign = def.adaptation.redesign.filter((rule) => matchesCondition(rule.when, profile));
  const configure = def.adaptation.configure.filter((rule) => matchesCondition(rule.when, profile));
  const mode = redesign.length > 0 ? "custom" : configure.length > 0 ? "configure" : "reuse";
  return {
    id: def.id,
    name: def.name,
    phase: def.phase,
    mode,
    // Rules with the same note (e.g. one per alternative condition) are reported once.
    notes: [...new Set([...redesign, ...configure].map((rule) => rule.note))],
    steps: [...def.steps],
    outputs: [...def.outputs],
    validation: [...def.validation],
    agents: [...def.agents],
    skills: [...def.skills],
    dependsOn,
    clientDocuments: [...def.clientDocuments],
    generated: false,
  };
}

/**
 * List the brief's standard pages (pricing, about us, FAQ, ...) on core-development, which builds
 * them from the sitemap: a project-specific configuration, so a reused workflow becomes "configure".
 */
function addStandardPages(core: PlannedWorkflow, features: NormalizedFeature[]): void {
  const pages = standardPages(features);
  if (pages.length === 0) return;
  core.notes.push(
    `Standard pages: ${pages.join(", ")} — ordinary content pages built here from the sitemap (no bespoke workflow).`,
  );
  if (core.mode === "reuse") core.mode = "configure";
}

/** The brief's standard pages, quoted, in brief order; a statement of the site's language ("English only") is no page. */
function standardPages(features: NormalizedFeature[]): string[] {
  return features
    .filter((feature) => feature.standardPage && siteLanguages([feature]).length === 0)
    .map((feature) => `"${feature.source}"`);
}

/**
 * Without core-development the standard pages still need a workflow that builds them: one generated
 * "standard-pages" workflow (none when the brief has no standard page). It reserves its id in usedIds.
 */
function generateStandardPagesWorkflow(features: NormalizedFeature[], usedIds: Set<string>): PlannedWorkflow[] {
  const pages = standardPages(features);
  if (pages.length === 0) return [];
  const id = uniqueId(STANDARD_PAGES_ID, usedIds);
  usedIds.add(id);
  return [
    {
      id,
      name: "Standard pages",
      phase: "development",
      mode: "configure",
      notes: [
        `Standard pages: ${pages.join(", ")} — ordinary content pages built from the sitemap; the catalog selected no ${CORE_DEVELOPMENT_ID} workflow for this project, so NEXORA plans them here.`,
      ],
      steps: [...STANDARD_PAGES_STEPS],
      outputs: [...GENERATED_WORKFLOW_DEFAULTS.outputs.standardPages],
      validation: [...STANDARD_PAGES_VALIDATION],
      agents: [...GENERATED_WORKFLOW_DEFAULTS.agents],
      skills: [...GENERATED_WORKFLOW_DEFAULTS.skills],
      dependsOn: [],
      clientDocuments: [],
      generated: true,
    },
  ];
}

function generateCustomFeatureWorkflows(
  features: NormalizedFeature[],
  selectedIds: Set<string>,
  usedIds: Set<string>,
): PlannedWorkflow[] {
  const dependsOn = CUSTOM_FEATURE_FOUNDATIONS.filter((id) => selectedIds.has(id));
  const result: PlannedWorkflow[] = [];

  for (const feature of features) {
    if (!feature.custom) continue;
    const id = uniqueId(`${CUSTOM_FEATURE_PREFIX}${slugify(feature.source)}`, usedIds);
    usedIds.add(id);
    result.push({
      id,
      name: customFeatureName(feature.source),
      phase: "development",
      mode: "custom",
      notes: [CUSTOM_FEATURE_NOTE],
      steps: [...CUSTOM_FEATURE_STEPS],
      outputs: [...GENERATED_WORKFLOW_DEFAULTS.outputs.customFeature],
      validation: [...CUSTOM_FEATURE_VALIDATION],
      agents: [...GENERATED_WORKFLOW_DEFAULTS.agents],
      skills: [...GENERATED_WORKFLOW_DEFAULTS.skills],
      dependsOn: [...dependsOn],
      clientDocuments: [],
      generated: true,
    });
  }
  return result;
}

/** Letters that Unicode NFKD does not decompose into an ASCII base letter. */
const TRANSLITERATIONS: Record<string, string> = {
  ł: "l",
  đ: "d",
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  þ: "th",
  ð: "d",
  ħ: "h",
  ı: "i",
};

/**
 * ASCII kebab-case slug of at most MAX_SLUG_LENGTH (40) characters (e.g. "Konfigurator mebli 3D" ->
 * "konfigurator-mebli-3d"). Diacritics are stripped; `fallback` is returned when nothing remains.
 * Lower-cased after NFKD, which can give capitals ("№" is "No"). The signs ™ and ℠, which NFKD would spell as
 * letters, are dropped like ® and ©.
 */
export function slugify(text: string, fallback = "feature"): string {
  const ascii = text
    .replace(/[\u2120\u2122]/g, " ")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[łđøæœßþðħı]/g, (ch) => TRANSLITERATIONS[ch] ?? ch)
    .replace(/[\u0300-\u036f]/g, "");
  // The first step leaves no two hyphens in a row, so at most one stands at each end.
  const slug = ascii
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-$/, "");
  return slug === "" ? fallback : slug;
}

/** Append -2, -3, ... until the id is not taken. */
export function uniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
