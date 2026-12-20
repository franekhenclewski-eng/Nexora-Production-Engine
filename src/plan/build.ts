import { classifyProject } from "../analysis/classify.js";
import { collectCapabilities, normalizeFeatures } from "../analysis/features.js";
import { analyzeGaps, mustUseCapabilities, PERSONAL_DATA_CAPABILITIES } from "../analysis/gaps.js";
import { resolveLocales } from "../analysis/locale.js";
import { buildProfile } from "../analysis/profile.js";
import { validateBrief, type ProjectBrief } from "../brief/schema.js";
import { detectDependencies } from "../dependencies/detect.js";
import { documentsForWorkflows, loadDocumentsRegistry } from "../integrations/documents.js";
import { selectStack } from "../stack/select.js";
import type {
  ClientDocumentTemplate,
  DocumentsRegistry,
  PlannedWorkflow,
  ProjectPlan,
  ProjectProfile,
  Readiness,
  RequirementGap,
  StackRecommendation,
  WorkflowDefinition,
} from "../types.js";
import { loadCatalog } from "../workflows/catalog.js";
import { planWorkflows } from "../workflows/planner.js";

export interface BuildPlanOptions {
  /** Workflow catalog to plan from; defaults to the bundled workflows/catalog. */
  catalog?: WorkflowDefinition[];
  /** Client-document registry; defaults to integrations/microsoft365/nexora-documents.json. */
  registry?: DocumentsRegistry;
  /**
   * Planning date (ISO YYYY-MM-DD) the deadline is checked against (deadline-feasibility gap). The
   * CLI passes today's date; without it the deadline is not checked, so the plan depends on its
   * inputs alone. Throws when it is not a valid calendar date.
   */
  today?: string;
}

/** True for a valid calendar date in ISO YYYY-MM-DD form. */
function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/**
 * Turn a validated brief into a complete project plan (the NEXORA intake pipeline):
 * features → capabilities → classification → locales → profile → gaps → stack →
 * external dependencies → adaptive workflow plan → client documents.
 *
 * Deterministic: the same brief, catalog, registry and planning date (`today`) always produce the
 * same plan.
 *
 * The brief is re-validated at runtime because buildPlan is public API: JavaScript callers can pass
 * unvalidated data (e.g. an unknown project type), which must fail loudly instead of producing a
 * plan with undefined fields. Throws an Error listing the validation issues.
 */
export function buildPlan(input: ProjectBrief, options: BuildPlanOptions = {}): ProjectPlan {
  const validated = validateBrief(input);
  if (!validated.ok) throw new Error(`Invalid project brief:\n${validated.pretty}`);
  if (options.today !== undefined && !isIsoDate(options.today)) {
    throw new Error(`Invalid planning date "${options.today}": expected an ISO date (YYYY-MM-DD).`);
  }
  const brief = validated.brief;
  const features = normalizeFeatures(brief.features);
  const capabilities = collectCapabilities(features);
  const classification = classifyProject(brief, capabilities);
  const { locales } = resolveLocales(brief, capabilities);
  const profile = buildProfile(brief, classification, features, locales, mustUseCapabilities(brief));
  const gaps = analyzeGaps(brief, profile, classification, { today: options.today });
  const stack = selectStack(brief, profile);
  const dependencies = detectDependencies(brief, profile, stack);
  const workflows = filterWorkflowDocuments(planWorkflows(options.catalog ?? loadCatalog(), profile, features), profile);
  const clientDocuments = filterByProfile(
    documentsForWorkflows(options.registry ?? loadDocumentsRegistry(), workflows),
    profile,
  );

  return {
    schemaVersion: 1,
    project: { name: brief.project.name, purpose: brief.project.purpose },
    classification,
    features,
    profile,
    gaps,
    assumptions: collectAssumptions(gaps, stack),
    stack,
    dependencies,
    workflows,
    validationPlan: collectValidation(workflows),
    clientDocuments,
    readiness: determineReadiness(gaps),
    blockingQuestions: gaps.filter((gap) => gap.severity === "blocking").map((gap) => gap.question),
  };
}

/** Client documents that only apply when the project processes personal data. */
const PERSONAL_DATA_DOCUMENTS: readonly string[] = ["data-processing-agreement"];

/**
 * Drop documents the project does not need: the DPA is listed by the intake workflow for every
 * project, but a site without any personal-data capability has nothing to put in it.
 */
function filterByProfile(documents: ClientDocumentTemplate[], profile: ProjectProfile): ClientDocumentTemplate[] {
  return processesPersonalData(profile) ? documents : documents.filter((doc) => !PERSONAL_DATA_DOCUMENTS.includes(doc.id));
}

function processesPersonalData(profile: ProjectProfile): boolean {
  return PERSONAL_DATA_CAPABILITIES.some((capability) => profile.capabilities.includes(capability));
}

/**
 * Apply the same personal-data rule to each planned workflow's client documents, so a workflow
 * (e.g. project-intake) never lists the DPA that the plan's client-documents table leaves out.
 */
function filterWorkflowDocuments(workflows: PlannedWorkflow[], profile: ProjectProfile): PlannedWorkflow[] {
  if (processesPersonalData(profile)) return workflows;
  return workflows.map((workflow) => ({
    ...workflow,
    clientDocuments: workflow.clientDocuments.filter((id) => !PERSONAL_DATA_DOCUMENTS.includes(id)),
  }));
}

/**
 * Gap assumptions as "<gap id>: <assumption>", plus a note when the stack was user-overridden and
 * one per stack choice fixed by the brief (constraints.mustUse, migration source platform).
 */
function collectAssumptions(gaps: RequirementGap[], stack: StackRecommendation): string[] {
  const assumptions = gaps
    .filter((gap): gap is RequirementGap & { assumption: string } => gap.assumption !== undefined)
    .map((gap) => `${gap.id}: ${gap.assumption}`);
  if (stack.overridden) {
    assumptions.push(
      `stack: the preferred stack from the brief (${stack.framework}) overrides the rule-based recommendation; ` +
        "NEXORA assumes it is a firm client requirement.",
    );
  }
  assumptions.push(...stack.constraintNotes.map((note) => `stack: ${note}`));
  return assumptions;
}

/** Union of all planned workflows' validation checks, in workflow order, without duplicates. */
function collectValidation(workflows: PlannedWorkflow[]): string[] {
  return [...new Set(workflows.flatMap((workflow) => workflow.validation))];
}

/**
 * blocked: at least one blocking gap (a decision only the user can make) ·
 * ready-with-assumptions: work starts on documented assumptions · ready-to-start: no gaps at all.
 */
function determineReadiness(gaps: RequirementGap[]): Readiness {
  if (gaps.some((gap) => gap.severity === "blocking")) return "blocked";
  if (gaps.some((gap) => gap.assumption !== undefined)) return "ready-with-assumptions";
  return "ready-to-start";
}
