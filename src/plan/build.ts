import { classifyProject } from "../analysis/classify.js";
import { collectCapabilities, normalizeFeatures } from "../analysis/features.js";
import { analyzeGaps, constraintCapabilities, PERSONAL_DATA_CAPABILITIES, sortGaps } from "../analysis/gaps.js";
import { resolveLocales } from "../analysis/locale.js";
import { buildProfile } from "../analysis/profile.js";
import { mustUseGap } from "../analysis/unplanned.js";
import { validateBrief, type ProjectBrief } from "../brief/schema.js";
import { detectDependencies, orderByPlannedWorkflows } from "../dependencies/detect.js";
import { documentsForWorkflows, loadDocumentsRegistry } from "../integrations/documents.js";
import { selectStack, stackToolchain, TYPESCRIPT_TOOLCHAIN } from "../stack/select.js";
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
import { digestBrief, ENGINE_VERSION, projectSlug } from "./identity.js";

export interface BuildPlanOptions {
  /**
   * Workflow catalog to plan from; defaults to the bundled workflows/catalog. A catalog without one of the
   * bundled workflow ids can give a plan that readPlan refuses: a dependency needed by the missing workflow.
   */
  catalog?: WorkflowDefinition[];
  /** Client-document registry; defaults to integrations/microsoft365/nexora-documents.json. */
  registry?: DocumentsRegistry;
  /**
   * Planning date (ISO YYYY-MM-DD) the deadline is checked against (deadline-feasibility gap). The
   * CLI passes today's date; without it the deadline is not checked, so the plan depends on its
   * inputs alone. The plan records it as `planningDate` (null without it). Throws when it is not a valid calendar date.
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
  const { locales } = resolveLocales(brief, capabilities, features);
  const profile = buildProfile(brief, classification, features, locales, constraintCapabilities(brief));
  const requirementGaps = analyzeGaps(brief, profile, classification, features, { today: options.today });
  const stack = selectStack(brief, profile);
  const workflows = adaptWorkflowsToStack(
    filterWorkflowDocuments(planWorkflows(options.catalog ?? loadCatalog(), profile, features), profile),
    stack,
  );
  const dependencies = orderByPlannedWorkflows(detectDependencies(brief, profile, stack, features, workflows), workflows);
  // Only now is it known which constraints.mustUse entries the plan took up.
  const unplanned = mustUseGap(brief, { gaps: requirementGaps, stack, dependencies, workflows });
  const gaps = unplanned ? sortGaps([...requirementGaps, unplanned]) : requirementGaps;
  const clientDocuments = filterByProfile(
    documentsForWorkflows(options.registry ?? loadDocumentsRegistry(), workflows),
    profile,
  );

  return {
    schemaVersion: 1,
    engineVersion: ENGINE_VERSION,
    planningDate: options.today ?? null,
    project: { name: brief.project.name, slug: projectSlug(brief), purpose: brief.project.purpose },
    brief,
    briefDigest: digestBrief(brief),
    classification,
    features,
    profile,
    gaps,
    assumptions: collectAssumptions(gaps, stack, brief.constraints?.preferredStack),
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

/** The catalog's scaffold phrase for TypeScript. */
const TYPESCRIPT_SCAFFOLD = "TypeScript strict mode";

/**
 * Word the catalog's TypeScript toolchain for the stack's languages: a framework override in
 * another language (mustUse Django, preferredStack "Nuxt with Laravel API") scaffolds and validates
 * the repository with that language's tooling instead of TypeScript strict mode, eslint + tsc and
 * vitest. A TypeScript-only stack keeps the catalog wording unchanged.
 */
function adaptWorkflowsToStack(workflows: PlannedWorkflow[], stack: StackRecommendation): PlannedWorkflow[] {
  const toolchain = stackToolchain(stack);
  const replace = (entry: string): string[] =>
    entry === TYPESCRIPT_TOOLCHAIN.lint ? toolchain.lint : entry === TYPESCRIPT_TOOLCHAIN.unit ? toolchain.unit : [entry];
  return workflows.map((workflow) => ({
    ...workflow,
    steps: workflow.steps.map((step) => step.replaceAll(TYPESCRIPT_SCAFFOLD, () => toolchain.scaffold)),
    validation: [...new Set(workflow.validation.flatMap(replace))],
  }));
}

/**
 * Gap assumptions as "<gap id>: <assumption>", plus a note when the stack was user-overridden and
 * one per stack choice fixed by the brief (constraints.mustUse, migration source platform). The
 * preferred stack is quoted as the brief gives it; a framework planned from it in other words (one of
 * its alternatives, or combined with a required one) is named next to it.
 */
function collectAssumptions(
  gaps: RequirementGap[],
  stack: StackRecommendation,
  preferred: string = stack.framework,
): string[] {
  const assumptions = gaps
    .filter((gap): gap is RequirementGap & { assumption: string } => gap.assumption !== undefined)
    .map((gap) => `${gap.id}: ${gap.assumption}`);
  // A framework required by constraints.mustUse already has its own constraint note, and a preferred stack
  // the client is asked about (preferred-stack-unclear) is no firm requirement.
  const asked = gaps.some((gap) => gap.id === "preferred-stack-unclear");
  if (stack.overridden && stack.frameworkSource !== "mustUse" && !asked) {
    const planned = preferred === stack.framework ? "" : `, planned as ${stack.framework}`;
    assumptions.push(
      `stack: the preferred stack from the brief (${preferred}${planned}) overrides the rule-based recommendation; ` +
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
