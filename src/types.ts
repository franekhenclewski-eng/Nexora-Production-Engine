/**
 * NEXORA shared domain contract: the cross-module types of the planning engine (the ProjectPlan
 * and its parts, features, profile, workflows, client documents).
 *
 * Not every type that crosses a module boundary is here: the brief type (ProjectBrief) is inferred
 * from its zod schema in src/brief/schema.ts; option types (BuildPlanOptions, AnalyzeGapsOptions)
 * and the results of shared helpers (BookingKind from bookingContext, KnownPlatform from
 * mustUsePlatforms) are declared in their own modules; the repository tooling in src/quality/ and
 * src/github/ defines its own. Changing a type here is an architectural change: update
 * docs/architecture/OVERVIEW.md accordingly.
 */

import type { ProjectBrief } from "./brief/schema.js";

/** Website archetypes NEXORA knows how to plan for. */
export const PROJECT_TYPES = [
  "landing-page",
  "marketing-site",
  "portfolio",
  "blog-content",
  "e-commerce",
  "web-application",
  "modernization",
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

/** Canonical capabilities that free-text feature descriptions are normalized into. */
export const CAPABILITIES = [
  "contact-form",
  "e-commerce",
  "payments",
  "blog",
  "cms",
  "booking",
  "newsletter",
  "multilingual",
  "user-accounts",
  "search",
  "analytics",
  "gallery",
  "maps",
  "live-chat",
  "file-downloads",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Budget tiers of a project; the brief, the profile, the plan and the workflow conditions share them. */
export const BUDGET_TIERS = ["low", "medium", "high"] as const;
export type BudgetTier = (typeof BUDGET_TIERS)[number];

/** How far the client's content (and images) is ready; shared like BUDGET_TIERS. */
export const CONTENT_READINESS = ["ready", "partial", "none"] as const;
export type ContentReadiness = (typeof CONTENT_READINESS)[number];

/** A feature from the brief after normalization. */
export interface NormalizedFeature {
  /** Original text from the brief. */
  source: string;
  /** Matched canonical capabilities (may be several, e.g. "online shop with card payments"). */
  capabilities: Capability[];
  /**
   * True when the feature is an ordinary content page (pricing, about us, team, FAQ, services,
   * testimonials, careers, legal pages, contact details, ...) built by core-development, or only
   * states the site's language ("English only"). Only set when no capability matched; `custom` is
   * then false.
   */
  standardPage: boolean;
  /**
   * True when neither a canonical capability nor a standard page matched and the feature is not
   * excluded — needs a bespoke (custom) workflow.
   */
  custom: boolean;
  /**
   * Present (and true) only when all of the feature's capability wording is negated ("No user
   * accounts", "Bez newslettera") and nothing else remains, or when every clause of a feature with
   * neither capabilities nor a standard page negates bespoke wording ("No AI configurator", "Bez
   * kalkulatora"): no capabilities, `standardPage` and `custom` false, so no workflow builds it.
   */
  excluded?: true;
}

export interface Classification {
  type: ProjectType;
  /** 0..1 — 1 when explicitly given in the brief. */
  confidence: number;
  /** Human-readable reasons, in evaluation order. */
  reasons: string[];
  /** True when the brief references an existing website (audit/modernization relevant). */
  hasExistingSite: boolean;
}

export type GapSeverity = "blocking" | "important" | "optional";

interface RequirementGapBase {
  /** Stable identifier, kebab-case, e.g. "payment-provider". */
  id: string;
  /** Dot path into the brief the gap refers to, e.g. "constraints.deadline". */
  field: string;
  /** Question to put to the user if the assumption is not acceptable. */
  question: string;
}

/**
 * A missing or underspecified requirement.
 *
 * Non-blocking gaps MUST carry the assumption NEXORA proceeds with. Blocking gaps carry none: they
 * cover what cannot be reasonably assumed (NEXORA-OP-1 §4.5: never invent credentials, permissions,
 * money or legal commitments). The union enforces this at compile time.
 */
export type RequirementGap =
  | (RequirementGapBase & { severity: "blocking"; assumption?: undefined })
  | (RequirementGapBase & { severity: Exclude<GapSeverity, "blocking">; assumption: string });

export interface StackRecommendation {
  framework: string;
  language: string;
  styling: string;
  cms: string | null;
  hosting: string;
  data: string | null;
  testing: string[];
  rationale: string[];
  alternatives: string[];
  /**
   * True when the brief overrode the rule-based framework: constraints.preferredStack, or a
   * framework required by constraints.mustUse.
   */
  overridden: boolean;
  /** Which brief field overrode the framework; present only when `overridden` is true. */
  frameworkSource?: "preferredStack" | "mustUse";
  /**
   * Choices fixed by the brief rather than by the rules: platforms required by constraints.mustUse
   * and current platforms of a migration that are not recommended again. Each note is also a
   * rationale line and a plan assumption.
   */
  constraintNotes: string[];
}

export type DependencyKind = "account" | "access" | "credential" | "decision" | "content";
export type CostClass = "free" | "freemium" | "paid" | "varies";

/** An external requirement (account, access, credential, decision, content) to secure early. */
export interface ExternalDependency {
  id: string;
  kind: DependencyKind;
  title: string;
  reason: string;
  cost: CostClass;
  /** True when only the user can provide/approve it (accounts, money, legal, credentials). */
  requiresUser: boolean;
  /** Workflow id that first needs it. */
  neededBy: string;
  /** Policy reference when user authorization is required, e.g. "NEXORA-OP-1 §4.1". */
  policyRef?: string;
}

/** Profile of a project the workflow conditions are evaluated against. */
export interface ProjectProfile {
  type: ProjectType;
  capabilities: Capability[];
  hasExistingSite: boolean;
  hasCustomFeatures: boolean;
  locales: string[];
  budgetTier: BudgetTier;
  contentReadiness: ContentReadiness;
}

/** Condition DSL used by workflow definitions. All present keys must hold (AND). */
export interface WorkflowCondition {
  projectTypes?: ProjectType[];
  anyCapability?: Capability[];
  allCapabilities?: Capability[];
  /** None of these capabilities may be present (e.g. payments without a shop). */
  noneOfCapabilities?: Capability[];
  existingSite?: boolean;
  customFeatures?: boolean;
  multiLocale?: boolean;
  budgetTiers?: BudgetTier[];
  contentReadiness?: ContentReadiness[];
  /**
   * Compares against "served by a server/serverless runtime" (see isDynamicProfile in
   * analysis/profile): e-commerce or web-application type, or the e-commerce, user-accounts or
   * payments capability. One predicate shared by stack selection, hosting gap and workflow rules.
   */
  dynamic?: boolean;
}

export const WORKFLOW_PHASES = [
  "intake",
  "audit",
  "architecture",
  "design-system",
  "content",
  "development",
  "responsive",
  "seo-accessibility",
  "testing",
  "performance",
  "deployment",
  "maintenance",
] as const;
export type WorkflowPhase = (typeof WORKFLOW_PHASES)[number];

export interface AdaptationRule {
  when: WorkflowCondition;
  note: string;
}

/** Reusable workflow definition loaded from workflows/catalog/*.yaml. */
export interface WorkflowDefinition {
  id: string;
  name: string;
  phase: WorkflowPhase;
  description: string;
  /** When omitted the workflow applies to every project. */
  appliesWhen?: WorkflowCondition;
  /** Workflow ids that must precede this one (only enforced when both are selected). */
  dependsOn: string[];
  steps: string[];
  outputs: string[];
  validation: string[];
  agents: string[];
  skills: string[];
  /** Client-document template ids (see integrations/microsoft365) used at this stage. */
  clientDocuments: string[];
  adaptation: {
    configure: AdaptationRule[];
    redesign: AdaptationRule[];
  };
}

/**
 * How a reusable workflow is applied to a concrete project:
 * reuse = as is · configure = reuse with project-specific configuration ·
 * custom = substantially redesigned/implemented for this project.
 */
export type AdaptationMode = "reuse" | "configure" | "custom";

export interface PlannedWorkflow {
  id: string;
  name: string;
  phase: WorkflowPhase;
  mode: AdaptationMode;
  /** Notes of the matched configure/redesign rules (or generated explanation). */
  notes: string[];
  steps: string[];
  /** What the workflow delivers. */
  outputs: string[];
  validation: string[];
  /**
   * Who executes the workflow: agent names (.claude/agents/) and Skill names (.claude/skills/), as in
   * the catalog; a generated workflow gets GENERATED_WORKFLOW_DEFAULTS (src/workflows/planner.ts).
   */
  agents: string[];
  skills: string[];
  dependsOn: string[];
  clientDocuments: string[];
  /**
   * True for workflows NEXORA generates instead of taking them from the catalog: one
   * "custom-feature-<slug>" workflow per custom feature, and a "standard-pages" workflow for the
   * standard pages when the catalog selected no core-development (src/workflows/planner.ts).
   */
  generated: boolean;
}

export type Readiness = "ready-to-start" | "ready-with-assumptions" | "blocked";

/** Client document template registered in the Microsoft 365 "Nexora documents" folder. */
export interface ClientDocumentTemplate {
  id: string;
  title: string;
  purpose: string;
  stage: WorkflowPhase;
  /** File name expected inside the folder (Word .docx/.dotx). */
  fileName: string;
  status: "pending-template" | "available";
}

export interface DocumentsRegistry {
  provider: "microsoft-365";
  folder: {
    name: string;
    driveType: "personal" | "business";
    driveId: string;
    itemId: string;
    uri: string;
    webUrl: string;
    pathFromDriveRoot: string;
    verifiedAt: string;
    contentsAtVerification: string;
  };
  connector: {
    name: string;
    surface: string;
    requiredScopes: string[];
  };
  templates: ClientDocumentTemplate[];
}

/**
 * The project plan: the output of buildPlan and the JSON of `nexora plan --format json`. Its runtime
 * schema is ProjectPlanSchema (src/plan/schema.ts); a change here changes the schema too (typecheck
 * fails otherwise).
 */
export interface ProjectPlan {
  /**
   * Version of the plan contract. It stays 1 while changes only add fields; the policy is in
   * docs/architecture/OVERVIEW.md ("Plan contract").
   */
  schemaVersion: 1;
  /** Version of the engine that made the plan (ENGINE_VERSION, src/plan/identity.ts). */
  engineVersion: string;
  /**
   * Planning date (ISO YYYY-MM-DD) the deadline was checked against; null when the caller gave none, in
   * which case the deadline was not checked.
   */
  planningDate: string | null;
  project: {
    name: string;
    /**
     * Stable kebab-case id: `project.slug` of the brief, or derived from the name. It names
     * out/projects/<slug>/ and the Microsoft 365 subfolder Clients/<slug>/.
     */
    slug: string;
    purpose: string;
  };
  /**
   * The validated brief the plan was made from, whole. It makes the plan of a real client client data
   * (ADR-0003): such a plan never enters the repository.
   */
  brief: ProjectBrief;
  /** SHA-256 of the brief's canonical JSON (digestBrief, src/plan/identity.ts): tells whether a brief changed since. */
  briefDigest: string;
  classification: Classification;
  features: NormalizedFeature[];
  profile: ProjectProfile;
  gaps: RequirementGap[];
  assumptions: string[];
  stack: StackRecommendation;
  dependencies: ExternalDependency[];
  workflows: PlannedWorkflow[];
  validationPlan: string[];
  clientDocuments: ClientDocumentTemplate[];
  readiness: Readiness;
  /** Questions the user must answer before work can start (blocking gaps only). */
  blockingQuestions: string[];
}
