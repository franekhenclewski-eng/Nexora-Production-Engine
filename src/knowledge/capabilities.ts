import type { Capability, ProjectType } from "./vocabulary.js";

/** What a capability means for the whole engine: predicates and sets that more than one step reads. */

/**
 * Capabilities that collect or process personal data (GDPR/RODO relevant). Single source of truth
 * for both the privacy gap and the legal-documents dependency.
 */
export const PERSONAL_DATA_CAPABILITIES: readonly Capability[] = [
  "contact-form",
  "e-commerce",
  "payments",
  "booking",
  "newsletter",
  "user-accounts",
  "analytics",
  "live-chat",
];

/** Capabilities that need server-side endpoints whatever the project type. */
const DYNAMIC_CAPABILITIES: readonly Capability[] = ["e-commerce", "user-accounts", "payments"];

/**
 * True when the project needs a server/serverless runtime rather than static hosting: shop and
 * application types, and any project (a content site, a modernization) whose capabilities need
 * server endpoints — e-commerce, user accounts, or payments (checkout sessions and webhooks).
 * Single source of truth for stack selection, the hosting gap and the `dynamic` workflow condition.
 */
export function isDynamicProfile(profile: { type: ProjectType; capabilities: readonly Capability[] }): boolean {
  return (
    profile.type === "e-commerce" ||
    profile.type === "web-application" ||
    DYNAMIC_CAPABILITIES.some((capability) => profile.capabilities.includes(capability))
  );
}
