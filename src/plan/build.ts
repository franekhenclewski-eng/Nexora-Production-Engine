import { z } from "zod";
import { needsAccounts, readAccess } from "../analysis/access.js";
import { classifyProject } from "../analysis/classify.js";
import { designDirection } from "../analysis/design.js";
import { collectCapabilities, normalizeFeatures } from "../analysis/features.js";
import { analyzeGaps, constraintCapabilities, hostingConflictGap, sortGaps } from "../analysis/gaps.js";
import { isTranslator, resolveLocales, wordingLanguages } from "../analysis/locale.js";
import { subjectWording } from "../analysis/page-languages.js";
import { planSite, settleRefusals, sitePageGaps } from "../analysis/pages.js";
import { buildProfile } from "../analysis/profile.js";
import { mustUseGap } from "../analysis/unplanned.js";
import { validateBrief, type ProjectBrief } from "../brief/schema.js";
import { detectDependencies, externalSystems, orderByPlannedWorkflows } from "../dependencies/detect.js";
import { documentsForWorkflows, loadDocumentsRegistry } from "../integrations/documents.js";
import { mayCollectPersonalData, PERSONAL_DATA_CAPABILITIES } from "../knowledge/capabilities.js";
import { selectStack, stackToolchain, TYPESCRIPT_TOOLCHAIN } from "../stack/select.js";
import type {
  DocumentsRegistry,
  NormalizedFeature,
  PlannedWorkflow,
  ProjectPlan,
  ProjectProfile,
  Readiness,
  RequirementGap,
  StackRecommendation,
  WorkflowDefinition,
} from "../types.js";
import { loadCatalog, validateCatalog } from "../workflows/catalog.js";
import { planWorkflows } from "../workflows/planner.js";
import { WorkflowDefinitionSchema } from "../workflows/schema.js";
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
 * features → who may see them → capabilities → classification → locales → profile → gaps → stack →
 * adaptive workflow plan → external dependencies → pages of the site → client documents.
 *
 * Deterministic: the same brief, catalog, registry and planning date (`today`) always produce the
 * same plan.
 *
 * The brief is re-validated at runtime because buildPlan is public API: JavaScript callers can pass
 * unvalidated data (e.g. an unknown project type), which must fail loudly instead of producing a
 * plan with undefined fields; an injected catalog is checked for the same reason. Throws an Error that lists what is
 * wrong with the brief, the date or the catalog, and one for a bundled file that cannot be read, a dependency cycle or
 * a client document the registry lacks. What a valid brief leaves open is never thrown: it is in the plan's gaps.
 */
export function buildPlan(input: ProjectBrief, options: BuildPlanOptions = {}): ProjectPlan {
  const validated = validateBrief(input);
  if (!validated.ok) throw new Error(`Invalid project brief:\n${validated.pretty}`);
  if (options.today !== undefined && !isIsoDate(options.today)) {
    throw new Error(`Invalid planning date "${options.today}": expected an ISO date (YYYY-MM-DD).`);
  }
  const brief = validated.brief;
  const { access, features: read } = readAccess(brief, normalizeFeatures(brief.features, { translator: isTranslator(brief) }));
  const features = settleRefusals(read);
  // A function that keeps an account beside it has only the mark of a function, and the brief asks for the account all the same.
  const capabilities = [...new Set([...collectCapabilities(features), ...(access.accountsFor.length > 0 ? (["user-accounts"] as const) : [])])];
  const classification = classifyProject(brief, capabilities);
  const { locales } = resolveLocales(brief, capabilities, features);
  const required = [...constraintCapabilities(brief), ...(needsAccounts(access) ? (["user-accounts"] as const) : [])];
  const profile = buildProfile(brief, classification, features, locales, required, access);
  const requirementGaps = analyzeGaps(brief, profile, classification, features, { today: options.today, access });
  const stack = selectStack(brief, profile);
  const hostingConflict = hostingConflictGap(brief, profile, stack);
  if (hostingConflict) requirementGaps.push(hostingConflict);
  const workflows = adaptWorkflowsToStack(
    filterWorkflowDocuments(planWorkflows(options.catalog === undefined ? loadCatalog() : checkedCatalog(options.catalog), profile, features), profile, features),
    stack,
  );
  const dependencies = orderByPlannedWorkflows(detectDependencies(brief, profile, stack, features, workflows, access), workflows);
  const site = planSite({
    profile,
    features,
    wording: wordingLanguages(features.map(subjectWording), profile.locales),
    dependencies: new Set(dependencies.map((dependency) => dependency.id)),
    systems: externalSystems(dependencies),
    access,
  });
  // Only now is it known which constraints.mustUse entries the plan took up.
  const unplanned = mustUseGap(brief, { gaps: requirementGaps, stack, dependencies, workflows });
  // Last: these only offer or ask, so mustUseGap must not take their words for something planned.
  const gaps = sortGaps([...requirementGaps, ...(unplanned ? [unplanned] : []), ...sitePageGaps(site, profile, features, isTranslator(brief))]);
  const clientDocuments = documentsForWorkflows(options.registry ?? loadDocumentsRegistry(), workflows);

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
    design: designDirection(brief, profile.type),
    site,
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

/** An injected catalog, checked as the bundled one is when it is loaded. It may lack bundled workflows (see `catalog`). */
function checkedCatalog(catalog: WorkflowDefinition[]): WorkflowDefinition[] {
  const parsed = z.array(WorkflowDefinitionSchema).safeParse(catalog);
  const errors = parsed.success ? validateCatalog(parsed.data) : [z.prettifyError(parsed.error)];
  if (!parsed.success || errors.length > 0) throw new Error(`Invalid workflow catalog:\n${errors.join("\n")}`);
  // The parsed one has the default of every field the caller left out.
  return parsed.data;
}

/** By the same rule as the dependency that has the client sign the agreement (detectDependencies). */
function processesPersonalData(profile: ProjectProfile, features: readonly NormalizedFeature[]): boolean {
  return PERSONAL_DATA_CAPABILITIES.some((capability) => profile.capabilities.includes(capability)) || features.some(mayCollectPersonalData);
}

/**
 * Drop documents the project does not need from its workflows, and so from the plan, which lists what they name: the
 * intake workflow lists the DPA for every project, but a site that collects no personal data has nothing to put in it.
 */
function filterWorkflowDocuments(workflows: PlannedWorkflow[], profile: ProjectProfile, features: readonly NormalizedFeature[]): PlannedWorkflow[] {
  if (processesPersonalData(profile, features)) return workflows;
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
