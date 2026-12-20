import { WORKFLOW_PHASES } from "../types.js";
import type { NormalizedFeature, PlannedWorkflow, ProjectProfile, WorkflowDefinition } from "../types.js";
import { matchesCondition } from "./conditions.js";

/** Catalog workflow that generated custom-feature workflows attach to. */
export const CORE_DEVELOPMENT_ID = "core-development";

const CUSTOM_FEATURE_PREFIX = "custom-feature-";
const SLUG_MAX_LENGTH = 40;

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
 *    custom-feature workflows that also lose their core-development home there.
 * 4. Order the result topologically by `dependsOn`; ties are broken by phase (WORKFLOW_PHASES order)
 *    and then by catalog order, with generated workflows placed right after core-development (before
 *    the same-phase integrations such as cms-, commerce- or forms-and-integrations); without
 *    core-development they follow the catalog workflows.
 *
 * Dependencies on workflows that were not selected are dropped. Throws on a dependency cycle
 * (a catalog that passed validateCatalog never has one).
 */
export function planWorkflows(
  catalog: WorkflowDefinition[],
  profile: ProjectProfile,
  features: NormalizedFeature[],
): PlannedWorkflow[] {
  const selected = catalog.filter((def) => matchesCondition(def.appliesWhen, profile));
  const selectedIds = new Set(selected.map((def) => def.id));

  const planned = selected.map((def) => adaptWorkflow(def, profile, selectedIds));
  const core = planned.find((wf) => wf.id === CORE_DEVELOPMENT_ID);
  const usedIds = new Set(selectedIds);
  const generated: PlannedWorkflow[] = [];
  if (core) addStandardPages(core, features);
  else generated.push(...generateStandardPagesWorkflow(features, usedIds));
  generated.push(...generateCustomFeatureWorkflows(features, selectedIds, usedIds));

  // Sequence used for tie-breaking. With core-development selected, generated workflows go first:
  // they depend on core-development, so they still follow it, but now precede the same-phase
  // integrations (cms-/commerce-integration sort before core-development by file name, so a
  // position right after core in catalog order would not keep them behind). Without it they go last.
  const sequence = selectedIds.has(CORE_DEVELOPMENT_ID) ? [...generated, ...planned] : [...planned, ...generated];

  return topologicalOrder(sequence);
}

function adaptWorkflow(def: WorkflowDefinition, profile: ProjectProfile, selectedIds: Set<string>): PlannedWorkflow {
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
    validation: [...def.validation],
    dependsOn: def.dependsOn.filter((dep) => selectedIds.has(dep)),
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

/** The brief's standard pages, quoted, in brief order. */
function standardPages(features: NormalizedFeature[]): string[] {
  return features.filter((feature) => feature.standardPage).map((feature) => `"${feature.source}"`);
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
      validation: [...STANDARD_PAGES_VALIDATION],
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
  const dependsOn = selectedIds.has(CORE_DEVELOPMENT_ID) ? [CORE_DEVELOPMENT_ID] : [];
  const result: PlannedWorkflow[] = [];

  for (const feature of features) {
    if (!feature.custom) continue;
    const id = uniqueId(`${CUSTOM_FEATURE_PREFIX}${slugify(feature.source)}`, usedIds);
    usedIds.add(id);
    result.push({
      id,
      name: `Custom feature: ${feature.source}`,
      phase: "development",
      mode: "custom",
      notes: [CUSTOM_FEATURE_NOTE],
      steps: [...CUSTOM_FEATURE_STEPS],
      validation: [...CUSTOM_FEATURE_VALIDATION],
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
};

/**
 * ASCII kebab-case slug of at most 40 characters (e.g. "Konfigurator mebli 3D" ->
 * "konfigurator-mebli-3d"). Diacritics are stripped; falls back to "feature" when nothing remains.
 */
export function slugify(text: string): string {
  const ascii = text
    .toLowerCase()
    .replace(/[łđøæœßþ]/g, (ch) => TRANSLITERATIONS[ch] ?? ch)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  const slug = ascii
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, "");
  return slug === "" ? "feature" : slug;
}

/** Append -2, -3, ... until the id is not taken. */
function uniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/**
 * Stable Kahn topological sort. Among workflows whose dependencies are all placed, the one with
 * the earliest phase wins, then the earliest position in `sequence`.
 */
function topologicalOrder(sequence: PlannedWorkflow[]): PlannedWorkflow[] {
  const rank = new Map(sequence.map((wf, index) => [wf.id, index]));
  const remaining = new Set(sequence.map((wf) => wf.id));
  const ordered: PlannedWorkflow[] = [];

  const compare = (a: PlannedWorkflow, b: PlannedWorkflow): number =>
    WORKFLOW_PHASES.indexOf(a.phase) - WORKFLOW_PHASES.indexOf(b.phase) ||
    (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0);

  while (remaining.size > 0) {
    let next: PlannedWorkflow | undefined;
    for (const wf of sequence) {
      if (!remaining.has(wf.id)) continue;
      if (wf.dependsOn.some((dep) => dep !== wf.id && remaining.has(dep))) continue;
      if (next === undefined || compare(wf, next) < 0) next = wf;
    }
    if (next === undefined) {
      throw new Error(`Workflow dependency cycle among: ${[...remaining].join(", ")}`);
    }
    remaining.delete(next.id);
    ordered.push(next);
  }
  return ordered;
}
