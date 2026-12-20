import { classifyProject } from "../analysis/classify.js";
import { collectCapabilities, normalizeFeatures } from "../analysis/features.js";
import { analyzeGaps, PERSONAL_DATA_CAPABILITIES } from "../analysis/gaps.js";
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
}

/**
 * Turn a validated brief into a complete project plan (the NEXORA intake pipeline):
 * features → capabilities → classification → locales → profile → gaps → stack →
 * external dependencies → adaptive workflow plan → client documents.
 *
 * Deterministic: the same brief, catalog and registry always produce the same plan.
 *
 * The brief is re-validated at runtime because buildPlan is public API: JavaScript callers can pass
 * unvalidated data (e.g. an unknown project type), which must fail loudly instead of producing a
 * plan with undefined fields. Throws an Error listing the validation issues.
 */
export function buildPlan(input: ProjectBrief, options: BuildPlanOptions = {}): ProjectPlan {
  const validated = validateBrief(input);
  if (!validated.ok) throw new Error(`Invalid project brief:\n${validated.pretty}`);
  const brief = validated.brief;
  const features = normalizeFeatures(brief.features);
  const capabilities = collectCapabilities(features);
  const classification = classifyProject(brief, capabilities);
  const { locales } = resolveLocales(brief, capabilities);
  const profile = buildProfile(brief, classification, features, locales);
  const gaps = analyzeGaps(brief, profile, classification);
  const stack = selectStack(brief, profile);
  const dependencies = detectDependencies(brief, profile, stack);
  const workflows = planWorkflows(options.catalog ?? loadCatalog(), profile, features);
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
  const personalData = PERSONAL_DATA_CAPABILITIES.some((capability) => profile.capabilities.includes(capability));
  return personalData ? documents : documents.filter((doc) => !PERSONAL_DATA_DOCUMENTS.includes(doc.id));
}

/** Gap assumptions as "<gap id>: <assumption>", plus a note when the stack was user-overridden. */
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
