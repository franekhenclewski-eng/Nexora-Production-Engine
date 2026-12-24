import { z } from "zod";
import { ClientDocumentTemplateSchema } from "../integrations/documents.js";
import { KEBAB_CASE_ID } from "../knowledge/identifiers.js";
import { BUDGET_TIERS, CAPABILITIES, CONTENT_READINESS, DESIGN_CHARACTERS, PROJECT_TYPES, SITE_RUNTIMES, WORKFLOW_PHASES } from "../types.js";
import type { ProjectPlan } from "../types.js";
import type { AssertAssignable } from "../workflows/schema.js";

/** Plan text: never empty, and never changed by parsing (no trimming, unlike the brief and catalog schemas). */
const text = z.string().min(1);
const id = z.string().regex(KEBAB_CASE_ID, "id must be kebab-case");
const capabilities = z.array(z.enum(CAPABILITIES));
const phase = z.enum(WORKFLOW_PHASES);
const character = z.enum(DESIGN_CHARACTERS);
const color = z.string().regex(/^#[0-9a-f]{6}$/, "must be a colour as #rrggbb in lower case");

/**
 * The embedded brief. Like the rest of the plan its structure is checked and unknown fields are dropped,
 * so a brief field added later does not make an older reader refuse the plan; ProjectBriefSchema, which is
 * strict and normalizes text, would. A program that plans from it again gets the full checks from buildPlan.
 */
const PlanBriefSchema = z.object({
  project: z.object({
    name: text,
    slug: id.optional(),
    purpose: text,
    type: z.enum(PROJECT_TYPES).optional(),
    locales: z.array(text).optional(),
  }),
  business: z
    .object({
      name: text.optional(),
      industry: text.optional(),
      brandContext: text.optional(),
      existingWebsite: text.optional(),
      domain: text.optional(),
      competitors: z.array(text).optional(),
    })
    .optional(),
  goals: z.object({ primaryOutcome: text, kpis: z.array(text).optional() }),
  audience: z.object({ primary: text, regions: z.array(text).optional() }),
  features: z.array(text),
  constraints: z
    .object({
      budgetTier: z.enum(BUDGET_TIERS).optional(),
      deadline: z.iso.date().optional(),
      preferredStack: text.optional(),
      hosting: text.optional(),
      mustUse: z.array(text).optional(),
    })
    .optional(),
  assets: z
    .object({
      logo: z.boolean().optional(),
      brandGuidelines: z.boolean().optional(),
      content: z.enum(CONTENT_READINESS).optional(),
      images: z.enum(CONTENT_READINESS).optional(),
    })
    .optional(),
  design: z.object({ character: character.optional(), primaryColor: color.optional() }).optional(),
  notes: z.string().optional(),
});

const NormalizedFeatureSchema = z.object({
  source: text,
  capabilities,
  standardPage: z.boolean(),
  custom: z.boolean(),
  excluded: z.literal(true).optional(),
});

const ClassificationSchema = z.object({
  type: z.enum(PROJECT_TYPES),
  confidence: z.number().min(0).max(1),
  reasons: z.array(text),
  hasExistingSite: z.boolean(),
});

const ProjectProfileSchema = z.object({
  type: z.enum(PROJECT_TYPES),
  capabilities,
  hasExistingSite: z.boolean(),
  hasCustomFeatures: z.boolean(),
  locales: z.array(text),
  budgetTier: z.enum(BUDGET_TIERS),
  contentReadiness: z.enum(CONTENT_READINESS),
});

const gapBase = { id, field: text, question: text };

/** A blocking gap carries no assumption; every other gap must carry one (NEXORA-OP-1 §4.5). */
const RequirementGapSchema = z.discriminatedUnion("severity", [
  z.object({ ...gapBase, severity: z.literal("blocking"), assumption: z.never().optional() }),
  z.object({ ...gapBase, severity: z.enum(["important", "optional"]), assumption: text }),
]);

const StackRecommendationSchema = z.object({
  framework: text,
  language: text,
  styling: text,
  cms: text.nullable(),
  hosting: text,
  data: text.nullable(),
  testing: z.array(text),
  rationale: z.array(text),
  alternatives: z.array(text),
  overridden: z.boolean(),
  frameworkSource: z.enum(["preferredStack", "mustUse"]).optional(),
  constraintNotes: z.array(text),
  // Any id, not a list of the known ones: a platform added later must not make an older reader refuse the plan.
  frameworkId: id.nullable(),
  backendId: id.nullable(),
  cmsId: id.nullable(),
  commerceId: id.nullable(),
  hostingId: id.nullable(),
  runtime: z.enum(SITE_RUNTIMES),
});

const ExternalDependencySchema = z.object({
  id,
  kind: z.enum(["account", "access", "credential", "decision", "content"]),
  title: text,
  reason: text,
  cost: z.enum(["free", "freemium", "paid", "varies"]),
  requiresUser: z.boolean(),
  neededBy: id,
  policyRef: text.optional(),
  providerId: id.nullable(),
});

const PlannedWorkflowSchema = z.object({
  id,
  name: text,
  phase,
  mode: z.enum(["reuse", "configure", "custom"]),
  notes: z.array(text),
  steps: z.array(text),
  outputs: z.array(text),
  validation: z.array(text),
  // Names as the catalog gives them: its schema asks only for non-empty text.
  agents: z.array(text),
  skills: z.array(text),
  dependsOn: z.array(id),
  clientDocuments: z.array(id),
  generated: z.boolean(),
});

/** The registry's template fields, without its trimming and without refusing unknown fields. */
const PlannedDocumentSchema = z.object({ ...ClientDocumentTemplateSchema.shape, title: text, purpose: text });

/**
 * Runtime schema of the project plan, i.e. of the JSON that `nexora plan --format json` writes: a
 * program that reads a plan does so with readPlan (./read.ts), which applies this schema, or with verifyPlan (./verify.ts) when it builds from it. The schema
 * checks the structure of the plan; readPlan also checks the agreement between its parts (e.g. readiness
 * against the gaps, or the digest against the brief), which buildPlan guarantees with the bundled catalog.
 *
 * Unknown fields are dropped, not refused, so a reader accepts a plan from a newer engine that only
 * added fields: the schemaVersion policy keeps version 1 for such changes (docs/architecture/OVERVIEW.md,
 * "Plan contract"). A plan from an older engine can lack a field added since; it is refused on purpose,
 * with the path of the field, because a default would hide that the plan does not say it: plan the brief
 * again. A field the engine writes and this schema does not declare is caught by the tests and by CI's
 * smoke step, which compare the parsed plan with the original.
 */
export const ProjectPlanSchema = z.object({
  schemaVersion: z.literal(1),
  engineVersion: text,
  planningDate: z.iso.date().nullable(),
  project: z.object({ name: text, slug: id, purpose: text }),
  brief: PlanBriefSchema,
  briefDigest: z.string().regex(/^[0-9a-f]{64}$/, "must be a SHA-256 digest in lower-case hex"),
  classification: ClassificationSchema,
  features: z.array(NormalizedFeatureSchema),
  profile: ProjectProfileSchema,
  gaps: z.array(RequirementGapSchema),
  assumptions: z.array(text),
  stack: StackRecommendationSchema,
  design: z.object({ character, primaryColor: color.nullable() }),
  dependencies: z.array(ExternalDependencySchema),
  workflows: z.array(PlannedWorkflowSchema),
  validationPlan: z.array(text),
  clientDocuments: z.array(PlannedDocumentSchema),
  readiness: z.enum(["ready-to-start", "ready-with-assumptions", "blocked"]),
  blockingQuestions: z.array(text),
});

/**
 * Compile-time guarantee, in both directions, that the schema and the ProjectPlan type describe the
 * same plan. Assignability does not see an optional field that only one side has; the exact type
 * equality check in tests/plan-schema.test.ts does.
 */
export type _PlanSchemaOutputContractCheck = AssertAssignable<z.output<typeof ProjectPlanSchema>, ProjectPlan>;
export type _PlanTypeContractCheck = AssertAssignable<ProjectPlan, z.output<typeof ProjectPlanSchema>>;
