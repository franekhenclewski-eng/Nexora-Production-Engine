import { isDynamicProfile } from "../knowledge/capabilities.js";
import type { ProjectProfile, WorkflowCondition } from "../types.js";

/**
 * Evaluate a workflow condition against a project profile.
 *
 * - `undefined` (no condition) always matches.
 * - Every key that is present must hold (logical AND); absent keys are unconstrained.
 * - `multiLocale` compares against "more than one locale".
 * - `dynamic` compares against isDynamicProfile (the same predicate stack selection and the
 *   hosting gap use).
 * - `restricted` compares against "some page is not public", `indexed` against "search engines may list the site".
 * - List keys use membership: `anyCapability` needs at least one, `allCapabilities` needs all,
 *   `noneOfCapabilities` needs none of them.
 */
export function matchesCondition(cond: WorkflowCondition | undefined, profile: ProjectProfile): boolean {
  if (cond === undefined) return true;
  if (cond.projectTypes !== undefined && !cond.projectTypes.includes(profile.type)) return false;
  if (cond.anyCapability !== undefined && !cond.anyCapability.some((c) => profile.capabilities.includes(c))) {
    return false;
  }
  if (
    cond.allCapabilities !== undefined &&
    !cond.allCapabilities.every((c) => profile.capabilities.includes(c))
  ) {
    return false;
  }
  if (
    cond.noneOfCapabilities !== undefined &&
    cond.noneOfCapabilities.some((c) => profile.capabilities.includes(c))
  ) {
    return false;
  }
  if (cond.existingSite !== undefined && cond.existingSite !== profile.hasExistingSite) return false;
  if (cond.customFeatures !== undefined && cond.customFeatures !== profile.hasCustomFeatures) return false;
  if (cond.multiLocale !== undefined && cond.multiLocale !== profile.locales.length > 1) return false;
  if (cond.budgetTiers !== undefined && !cond.budgetTiers.includes(profile.budgetTier)) return false;
  if (cond.contentReadiness !== undefined && !cond.contentReadiness.includes(profile.contentReadiness)) {
    return false;
  }
  if (cond.dynamic !== undefined && cond.dynamic !== isDynamicProfile(profile)) return false;
  if (cond.restricted !== undefined && cond.restricted !== (profile.access !== "public")) return false;
  if (cond.indexed !== undefined && cond.indexed !== (profile.indexing === "allowed")) return false;
  return true;
}
