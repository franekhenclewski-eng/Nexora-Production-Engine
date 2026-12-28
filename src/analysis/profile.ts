import type { ProjectBrief } from "../brief/schema.js";
import { CAPABILITIES } from "../types.js";
import type { Capability, Classification, NormalizedFeature, ProjectProfile } from "../types.js";
import { OPEN_SITE, strictestDoor, type SiteAccess } from "./access.js";
import { collectCapabilities } from "./features.js";
import { furtherLanguageFeatures } from "./locale.js";

/**
 * Build the ProjectProfile that workflow conditions are evaluated against.
 * Defaults: budget tier "medium" (documented as an assumption by gap analysis) and content
 * readiness "none" when the brief does not say — the safe choice, as it plans a content workstream.
 *
 * An e-commerce project always has the e-commerce and payments capabilities, even when its feature
 * list does not spell out "shop" or "checkout" (e.g. type given explicitly with "Product pages"):
 * the commerce workflow, payment-provider decision and commerce accounts depend on them.
 *
 * A plain statement of a further language ("Website in English" in a Polish brief) makes the site multilingual.
 *
 * `required` adds capabilities the brief requires outside its features — buildPlan passes those of
 * the constraints (a payment provider such as Stripe means payments, a booking engine means
 * booking, a named CMS means cms; see constraintCapabilities), so a required provider or platform is
 * never dropped from the plan.
 *
 * `access`: what the brief says about who may see the site (readAccess); without it everything is public.
 */
export function buildProfile(
  brief: ProjectBrief,
  classification: Classification,
  features: NormalizedFeature[],
  locales: string[],
  required: readonly Capability[] = [],
  access: SiteAccess = OPEN_SITE,
): ProjectProfile {
  const capabilities = profileCapabilities(
    classification,
    features,
    furtherLanguageFeatures(features, locales).length > 0 ? [...required, "multilingual"] : required,
  );
  return {
    type: classification.type,
    capabilities,
    hasExistingSite: classification.hasExistingSite,
    hasCustomFeatures: features.some((feature) => feature.custom),
    locales: [...locales],
    budgetTier: brief.constraints?.budgetTier ?? "medium",
    contentReadiness: brief.assets?.content ?? "none",
    // Accounts always bring a page that only their owner sees.
    access: capabilities.includes("user-accounts") ? "accounts" : (strictestDoor(access) ?? "public"),
    indexing: access.indexing,
  };
}

function profileCapabilities(
  classification: Classification,
  features: NormalizedFeature[],
  required: readonly Capability[],
): Capability[] {
  const capabilities = new Set([...collectCapabilities(features), ...required]);
  if (classification.type === "e-commerce") {
    capabilities.add("e-commerce");
    capabilities.add("payments");
  }
  return CAPABILITIES.filter((capability) => capabilities.has(capability));
}
