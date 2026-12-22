import { z } from "zod";
import { BUDGET_TIERS, CAPABILITIES, CONTENT_READINESS, PROJECT_TYPES, WORKFLOW_PHASES } from "../types.js";
import type { WorkflowCondition, WorkflowDefinition } from "../types.js";

const nonEmptyString = z.string().trim().min(1);

/** Kebab-case identifier, e.g. "core-development". */
export const KEBAB_CASE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Condition DSL (see WorkflowCondition). All present keys must hold (AND).
 * List-valued keys must be non-empty: an empty list would be ambiguous ("never" vs "always").
 */
export const WorkflowConditionSchema = z.strictObject({
  projectTypes: z.array(z.enum(PROJECT_TYPES)).min(1).optional(),
  anyCapability: z.array(z.enum(CAPABILITIES)).min(1).optional(),
  allCapabilities: z.array(z.enum(CAPABILITIES)).min(1).optional(),
  noneOfCapabilities: z.array(z.enum(CAPABILITIES)).min(1).optional(),
  existingSite: z.boolean().optional(),
  customFeatures: z.boolean().optional(),
  multiLocale: z.boolean().optional(),
  budgetTiers: z.array(z.enum(BUDGET_TIERS)).min(1).optional(),
  contentReadiness: z.array(z.enum(CONTENT_READINESS)).min(1).optional(),
  dynamic: z.boolean().optional(),
});

export const AdaptationRuleSchema = z.strictObject({
  when: WorkflowConditionSchema,
  note: nonEmptyString,
});

/** Schema of one reusable workflow file in workflows/catalog/*.yaml. */
export const WorkflowDefinitionSchema = z.strictObject({
  id: nonEmptyString,
  name: nonEmptyString,
  phase: z.enum(WORKFLOW_PHASES),
  description: nonEmptyString,
  appliesWhen: WorkflowConditionSchema.optional(),
  dependsOn: z.array(nonEmptyString).default([]),
  steps: z.array(nonEmptyString).min(1),
  outputs: z.array(nonEmptyString).default([]),
  validation: z.array(nonEmptyString).default([]),
  agents: z.array(nonEmptyString).default([]),
  skills: z.array(nonEmptyString).default([]),
  clientDocuments: z.array(nonEmptyString).default([]),
  adaptation: z
    .strictObject({
      configure: z.array(AdaptationRuleSchema).default([]),
      redesign: z.array(AdaptationRuleSchema).default([]),
    })
    .default({ configure: [], redesign: [] }),
});

/** Compile-time check that Actual is assignable to Expected; used in both directions, it ties a schema to its type. */
export type AssertAssignable<Actual extends Expected, Expected> = Actual;

/**
 * Compile-time guarantee, in both directions, that the schemas and the shared contract describe the same
 * data. Assignability does not see an optional field that only one side has; the exact type equality check
 * in tests/shared-definitions.test.ts does.
 */
export type _WorkflowDefinitionContractCheck = AssertAssignable<
  z.output<typeof WorkflowDefinitionSchema>,
  WorkflowDefinition
>;
export type _WorkflowDefinitionTypeCheck = AssertAssignable<
  WorkflowDefinition,
  z.output<typeof WorkflowDefinitionSchema>
>;
export type _WorkflowConditionContractCheck = AssertAssignable<
  z.output<typeof WorkflowConditionSchema>,
  WorkflowCondition
>;
export type _WorkflowConditionTypeCheck = AssertAssignable<
  WorkflowCondition,
  z.output<typeof WorkflowConditionSchema>
>;
