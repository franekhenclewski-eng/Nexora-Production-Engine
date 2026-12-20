/**
 * NEXORA shared domain contract.
 *
 * Every engine module communicates only through these types. Changing a type here is an
 * architectural change: update docs/architecture/OVERVIEW.md accordingly.
 */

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

/** A feature from the brief after normalization. */
export interface NormalizedFeature {
  /** Original text from the brief. */
  source: string;
  /** Matched canonical capabilities (may be several, e.g. "online shop with card payments"). */
  capabilities: Capability[];
  /** True when no canonical capability matched — needs a bespoke (custom) workflow. */
  custom: boolean;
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

/** A missing or underspecified requirement. */
export interface RequirementGap {
  /** Stable identifier, kebab-case, e.g. "payment-provider". */
  id: string;
  /** Dot path into the brief the gap refers to, e.g. "constraints.deadline". */
  field: string;
  severity: GapSeverity;
  /** Question to put to the user if the assumption is not acceptable. */
  question: string;
  /**
   * The assumption NEXORA proceeds with. Absent only for `blocking` gaps that cannot be
   * reasonably assumed (NEXORA-OP-1 §4.5: never invent credentials/permissions/capabilities).
   */
  assumption?: string;
}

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
  /** True when constraints.preferredStack overrode the rule-based choice. */
  overridden: boolean;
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
  budgetTier: "low" | "medium" | "high";
  contentReadiness: "ready" | "partial" | "none";
}

/** Condition DSL used by workflow definitions. All present keys must hold (AND). */
export interface WorkflowCondition {
  projectTypes?: ProjectType[];
  anyCapability?: Capability[];
  allCapabilities?: Capability[];
  existingSite?: boolean;
  customFeatures?: boolean;
  multiLocale?: boolean;
  budgetTiers?: Array<"low" | "medium" | "high">;
  contentReadiness?: Array<"ready" | "partial" | "none">;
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
  validation: string[];
  dependsOn: string[];
  clientDocuments: string[];
  /** True for workflows generated for custom features (not from the catalog). */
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

export interface ProjectPlan {
  schemaVersion: 1;
  project: { name: string; purpose: string };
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
