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
export const DYNAMIC_CAPABILITIES: readonly Capability[] = ["e-commerce", "user-accounts", "payments"];

/** The part of a ProjectProfile that says whether the project needs a server. */
interface DynamicProfile {
  type: ProjectType;
  capabilities: readonly Capability[];
}

/**
 * True when the project needs a server/serverless runtime rather than static hosting: shop and
 * application types, and any project (a content site, a modernization) whose capabilities need
 * server endpoints — e-commerce, user accounts, or payments (checkout sessions and webhooks).
 * Single source of truth for stack selection, the hosting gap and the `dynamic` workflow condition.
 */
export function isDynamicProfile(profile: DynamicProfile): boolean {
  return (
    profile.type === "e-commerce" ||
    profile.type === "web-application" ||
    DYNAMIC_CAPABILITIES.some((capability) => profile.capabilities.includes(capability))
  );
}

/** What makes a profile dynamic (isDynamicProfile), for a question to the client; empty when it is not. */
export function serverNeeds(profile: DynamicProfile): string[] {
  if (!isDynamicProfile(profile)) return [];
  const capabilities = DYNAMIC_CAPABILITIES.filter((capability) => profile.capabilities.includes(capability));
  return capabilities.length > 0 ? capabilities : [`the project type "${profile.type}"`];
}
