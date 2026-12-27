import { z } from "zod";
import { credentialIssues } from "../brief/credentials.js";
import type { ProjectBrief } from "../brief/schema.js";
import type { ProjectPlan } from "../types.js";
import { CUSTOM_FEATURE_PREFIX } from "../workflows/planner.js";
import { digestBrief, projectSlug } from "./identity.js";
import { ProjectPlanSchema } from "./schema.js";
import { siteProblems } from "./site.js";

export type PlanReadResult =
  | { ok: true; plan: ProjectPlan }
  /** What is wrong with the plan, one sentence per problem. */
  | { ok: false; problems: string[] };

function repeated(what: string, values: readonly string[]): string[] {
  const seen = new Set<string>();
  const twice = values.filter((value) => seen.has(value) || !seen.add(value));
  return [...new Set(twice)].map((value) => `${what} "${value}" occurs more than once`);
}

/**
 * Where the parts of a plan contradict each other. With the bundled catalog buildPlan never writes such a
 * plan; an edited one can be. With an injected catalog that lacks a bundled workflow it can write one: a
 * dependency then names a workflow that is not planned, and refusing it is right. Only what is listed here is
 * checked. Not noticed are, for example, an assumption or validation entry removed or edited, one of several
 * non-blocking gaps removed, and a catalog workflow removed together with every reference to it.
 */
function disagreements(plan: ProjectPlan): string[] {
  const problems: string[] = [];
  const order = plan.workflows.map((workflow) => workflow.id);
  const documents = plan.clientDocuments.map((document) => document.id);

  const blocking = plan.gaps.filter((gap) => gap.severity === "blocking");
  if ((plan.readiness === "blocked") !== blocking.length > 0) {
    problems.push(`readiness is "${plan.readiness}", but the plan has ${blocking.length} blocking gap(s)`);
  }
  if (plan.readiness === "ready-to-start" && plan.gaps.length > blocking.length) {
    problems.push('readiness is "ready-to-start", but the plan has gaps with assumptions');
  }
  if (plan.readiness === "ready-with-assumptions" && plan.gaps.length === 0) {
    problems.push('readiness is "ready-with-assumptions", but the plan has no gap');
  }
  if (JSON.stringify(plan.blockingQuestions) !== JSON.stringify(blocking.map((gap) => gap.question))) {
    problems.push("blockingQuestions are not the questions of the blocking gaps");
  }

  const { name, purpose } = plan.brief.project;
  const slug = projectSlug(plan.brief);
  if (plan.project.name !== name) problems.push("project.name is not the name in the brief");
  if (plan.project.purpose !== purpose) problems.push("project.purpose is not the purpose in the brief");
  if (plan.project.slug !== slug) problems.push("project.slug is not the slug the brief gives");

  const listed: [string, readonly string[]][] = [
    ["workflow", order],
    ["gap", plan.gaps.map((gap) => gap.id)],
    ["dependency", plan.dependencies.map((dependency) => dependency.id)],
    ["client document", documents],
    ["capability", plan.profile.capabilities],
  ];
  // One by one: as the arguments of a single call, tens of thousands of them would exceed the call stack.
  for (const [what, ids] of listed) for (const problem of repeated(what, ids)) problems.push(problem);

  plan.workflows.forEach((workflow, position) => {
    for (const id of workflow.dependsOn) {
      const at = order.indexOf(id);
      if (at === -1) problems.push(`workflow "${workflow.id}" depends on "${id}", which is not planned`);
      else if (at >= position) problems.push(`workflow "${workflow.id}" depends on "${id}", which does not come before it`);
    }
    for (const id of workflow.clientDocuments) {
      if (!documents.includes(id)) problems.push(`workflow "${workflow.id}" needs client document "${id}", which the plan does not list`);
    }
  });
  for (const dependency of plan.dependencies) {
    if (!order.includes(dependency.neededBy)) {
      problems.push(`dependency "${dependency.id}" is needed by "${dependency.neededBy}", which is not planned`);
    }
  }

  for (const [position, feature] of plan.features.entries()) {
    const classes = [feature.capabilities.length > 0, feature.standardPage, feature.custom, feature.excluded === true];
    const count = classes.filter(Boolean).length;
    if (count !== 1) problems.push(`features.${position} is in ${count} classes (capabilities, standardPage, custom, excluded), not in one`);
  }
  const custom = plan.features.filter((feature) => feature.custom).length;
  const bespoke = plan.workflows.filter((workflow) => workflow.generated && workflow.id.startsWith(CUSTOM_FEATURE_PREFIX)).length;
  if (custom !== bespoke) {
    problems.push(`the plan has ${custom} custom feature(s), but ${bespoke} generated ${CUSTOM_FEATURE_PREFIX}* workflow(s)`);
  }

  for (const capability of new Set(plan.features.flatMap((feature) => feature.capabilities))) {
    if (!plan.profile.capabilities.includes(capability)) {
      problems.push(`a feature has the capability "${capability}", which the profile does not`);
    }
  }
  if (plan.profile.hasCustomFeatures !== plan.features.some((feature) => feature.custom)) {
    problems.push("profile.hasCustomFeatures does not agree with the features");
  }
  if (plan.classification.type !== plan.profile.type) {
    problems.push(`the classification says "${plan.classification.type}", the profile "${plan.profile.type}"`);
  }
  if (plan.classification.hasExistingSite !== plan.profile.hasExistingSite) {
    problems.push("classification.hasExistingSite does not agree with profile.hasExistingSite");
  }
  for (const problem of siteProblems(plan)) problems.push(problem);
  return problems;
}

/**
 * Reads a plan to show or inspect it. A program that builds from one uses verifyPlan (verify.ts), which also finds an
 * edit that keeps the parts in agreement.
 *
 * It takes the parsed JSON that `nexora plan --format json` writes and checks the structure (ProjectPlanSchema), the
 * agreement between its parts, and the digest of the brief it was made from; a brief with a credential is refused as
 * by validateBrief. A refused plan is not repaired: plan the brief again. A blocked plan is read like any other
 * (docs/architecture/OVERVIEW.md, "Plan contract").
 */
export function readPlan(value: unknown): PlanReadResult {
  const parsed = ProjectPlanSchema.safeParse(value);
  if (!parsed.success) return { ok: false, problems: z.prettifyError(parsed.error).split("\n✖ ").map((issue) => issue.replace(/^✖ /, "")) };
  const plan: ProjectPlan = parsed.data;
  const problems = disagreements(plan);
  // The brief as it stands in the file: the schema drops brief fields that only a newer engine knows.
  const { brief } = value as { brief: ProjectBrief };
  try {
    if (digestBrief(brief) !== plan.briefDigest) problems.push("briefDigest is not the digest of the brief: the brief was edited");
    for (const { path, message } of credentialIssues(brief)) problems.push(`brief.${path.join(".")}: ${message}`);
  } catch {
    // An unknown field of the brief can be nested deeper than the call stack.
    return { ok: false, problems: [...problems, "the brief is nested too deeply to be read"] };
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, plan };
}
