import type { ProjectBrief } from "../brief/schema.js";
import { CAPABILITIES } from "../types.js";
import type { Capability, Classification, NormalizedFeature, ProjectProfile } from "../types.js";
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
 */
export function buildProfile(
  brief: ProjectBrief,
  classification: Classification,
  features: NormalizedFeature[],
  locales: string[],
  required: readonly Capability[] = [],
): ProjectProfile {
  return {
    type: classification.type,
    capabilities: profileCapabilities(
      classification,
      features,
      furtherLanguageFeatures(features, locales).length > 0 ? [...required, "multilingual"] : required,
    ),
    hasExistingSite: classification.hasExistingSite,
    hasCustomFeatures: features.some((feature) => feature.custom),
    locales: [...locales],
    budgetTier: brief.constraints?.budgetTier ?? "medium",
    contentReadiness: brief.assets?.content ?? "none",
  };
}

/** Capabilities that need server-side endpoints whatever the project type. */
const DYNAMIC_CAPABILITIES: readonly Capability[] = ["e-commerce", "user-accounts", "payments"];

/**
 * True when the project needs a server/serverless runtime rather than static hosting: shop and
 * application types, and any project (a content site, a modernization) whose capabilities need
 * server endpoints — e-commerce, user accounts, or payments (checkout sessions and webhooks).
 * Single source of truth for stack selection, the hosting gap and the `dynamic` workflow condition.
 */
export function isDynamicProfile(profile: Pick<ProjectProfile, "type" | "capabilities">): boolean {
  return (
    profile.type === "e-commerce" ||
    profile.type === "web-application" ||
    DYNAMIC_CAPABILITIES.some((capability) => profile.capabilities.includes(capability))
  );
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
