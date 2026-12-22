import { validateBrief } from "../brief/schema.js";
import type { ProjectPlan } from "../types.js";
import { buildPlan } from "./build.js";
import { canonicalJson, ENGINE_VERSION } from "./identity.js";
import { readPlan, type PlanReadResult } from "./read.js";

/**
 * Reads a plan for a program that builds from it: readPlan, and then the embedded brief is planned again and compared.
 * readPlan alone accepts an edit that keeps the parts in agreement, for example a blocking gap taken out together with
 * its question; the brief gives it back. The plan returned is the one made here, never the file's.
 *
 * It is refused, with the reasons, when it was made by another engine version, when the brief is not valid, or when a
 * part differs. A part also differs when the rules, the catalog or the document registry changed since, or when the
 * plan was made with others than the bundled ones. The answer is the same each time: plan the brief again.
 *
 * It does not say who edited a plan: whoever can change the brief can also plan it. And a blocked plan is a true one,
 * so whoever builds from a plan checks `readiness` first.
 */
export function verifyPlan(value: unknown): PlanReadResult {
  const read = readPlan(value);
  if (!read.ok) return read;
  if (read.plan.engineVersion !== ENGINE_VERSION) {
    const made = /^\d{1,5}(?:\.\d{1,5}){2}$/.test(read.plan.engineVersion) ? `engine ${read.plan.engineVersion}` : "another engine";
    return { ok: false, problems: [`the plan was made by ${made}, this is ${ENGINE_VERSION}: plan the brief again`] };
  }
  // The brief as it stands in the file: the plan's schema drops fields it does not know and checks no value.
  const brief = validateBrief((value as ProjectPlan).brief);
  if (!brief.ok) return { ok: false, problems: brief.errors.map((error) => `brief: ${error}`) };
  const plan = buildPlan(brief.brief, { today: read.plan.planningDate ?? undefined });
  const differing = (Object.keys(plan) as (keyof ProjectPlan)[]).filter((key) => canonicalJson(plan[key]) !== canonicalJson(read.plan[key]));
  return differing.length > 0
    ? { ok: false, problems: differing.map((key) => `${key} is not what the engine makes of the brief: plan the brief again`) }
    : { ok: true, plan };
}
