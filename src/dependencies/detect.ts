import { asksGuests, OPEN_SITE, type SiteAccess } from "../analysis/access.js";
import { bookingChannels, bookingContext, namedProviders, providerCandidates } from "../analysis/gaps.js";
import type { ProjectBrief } from "../brief/schema.js";
import { mayCollectPersonalData, PERSONAL_DATA_CAPABILITIES } from "../knowledge/capabilities.js";
import { isHostingProvider } from "../knowledge/hosting.js";
import { slugify } from "../knowledge/identifiers.js";
import { LEGAL_DEPENDENCY } from "../knowledge/pages.js";
import { platformsIn } from "../knowledge/platforms.js";
import {
  commerceExample,
  excludedPlatforms,
  migrationSourcePlatforms,
  requiredPlatforms,
  nonJavaScriptOwner,
  preferredCommerce,
} from "../stack/select.js";
import type {
  Capability,
  CostClass,
  ExternalDependency,
  NormalizedFeature,
  ProjectProfile,
  StackRecommendation,
} from "../types.js";
import { WORKFLOW_LIFECYCLE_ORDER, type LifecycleWorkflowId } from "../workflows/lifecycle.js";
import { customFeatureName, uniqueId } from "../workflows/planner.js";
import { connectsBusinessSystem, namedServices, providerIdOf, servicesNamed, usesExternalSystem } from "./services.js";

/**
 * External dependency detection.
 *
 * Identifies infrastructure, accounts, access, credentials, client decisions and content that must
 * be secured early so they never block development late in the project. Anything that only the
 * user can provide (money, accounts in the client's name, legal decisions, secrets) is marked
 * `requiresUser` and, where it falls under the operating policy, carries a `policyRef`.
 */

/** Open-source commerce platforms (KNOWN_PLATFORMS names) the client hosts: no licence or subscription. */
const SELF_HOSTED_COMMERCE_PLATFORMS: ReadonlySet<string> = new Set(["Medusa", "Saleor", "WooCommerce", "PrestaShop"]);

/** Cost of a commerce platform the brief names. Magento is open source, or paid as Adobe Commerce. */
function commercePlatformCost(name: string): CostClass {
  if (name === "Magento") return "varies";
  return SELF_HOSTED_COMMERCE_PLATFORMS.has(name) ? "freemium" : "paid";
}

/**
 * Workflow ids `neededBy` may name, in lifecycle order: the bundled catalog's one lifecycle order
 * (WORKFLOW_LIFECYCLE_ORDER in workflows/lifecycle), not a copy of it. detectDependencies sorts by
 * it; buildPlan then orders the dependencies by their workflow's position in the plan
 * ({@link orderByPlannedWorkflows}).
 */
export const DEPENDENCY_WORKFLOW_ORDER = WORKFLOW_LIFECYCLE_ORDER;
export type DependencyWorkflowId = LifecycleWorkflowId;

const POLICY_FINANCIAL = "NEXORA-OP-1 §4.1";
const POLICY_SECURITY = "NEXORA-OP-1 §4.3";
const POLICY_LEGAL = "NEXORA-OP-1 §4.4";
const POLICY_SECRETS = "NEXORA-OP-1 §6";

type Dependency = ExternalDependency & { neededBy: DependencyWorkflowId };

const DEFAULT_DATABASE = "PostgreSQL (Supabase / Neon free tier)";

/** Booking dependency text with a tool of the right class (see bookingContext in analysis/gaps). */
function bookingDependencyReason(brief: ProjectBrief, features: readonly NormalizedFeature[]): string {
  const { kind, examples } = bookingContext(brief, features);
  const list = examples.join(" / ");
  switch (kind) {
    case "rooms":
      return `Online room booking needs a hotel booking engine with a channel manager (e.g. ${list}) connected to the property's room inventory.`;
    case "tables":
      return `Online table reservations need a restaurant reservation system (e.g. ${list}) connected to the restaurant's table plan.`;
    case "appointments":
      return "Online booking needs a scheduling service (e.g. Cal.com / Calendly) connected to the client's calendar.";
  }
}

function has(profile: ProjectProfile, capability: Capability): boolean {
  return profile.capabilities.includes(capability);
}

/** Sort by workflow lifecycle order, then id (stable, locale-independent). */
function compareDependencies(a: Dependency, b: Dependency): number {
  const byWorkflow =
    DEPENDENCY_WORKFLOW_ORDER.indexOf(a.neededBy) - DEPENDENCY_WORKFLOW_ORDER.indexOf(b.neededBy);
  if (byWorkflow !== 0) return byWorkflow;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Detect external dependencies for a project. Pure and deterministic; ids are unique. `features` are
 * the normalized features of the brief, the ones the profile was built from. `workflows` are the
 * planned ones: a custom feature that works with an external system needs access to it before its own
 * generated workflow, so without them that access is not listed. It comes last here, because only the plan knows
 * where that workflow stands: buildPlan orders the list by it (orderByPlannedWorkflows). `access` is what the brief
 * says about who may see the site; without it everything is public. The ids are unique because
 * normalizeFeatures drops a feature that is listed twice.
 */
export function detectDependencies(
  brief: ProjectBrief,
  profile: ProjectProfile,
  stack: StackRecommendation,
  features: readonly NormalizedFeature[],
  workflows: readonly { id: string; name: string }[] = [],
  access: SiteAccess = OPEN_SITE,
): ExternalDependency[] {
  const found = new Map<string, Dependency>();
  // First registration wins — guarantees no duplicate ids even if rules overlap.
  const add = ({ providerId = null, ...dep }: Omit<Dependency, "providerId"> & { providerId?: string | null }): void => {
    if (!found.has(dep.id)) found.set(dep.id, { ...dep, providerId });
  };

  // --- Always required -------------------------------------------------------------------------
  add({
    id: "repository-access",
    kind: "access",
    title: "Source repository access",
    reason: "NEXORA works in a Git repository; CI, previews and deployments are wired to it.",
    cost: "free",
    requiresUser: false,
    neededBy: "project-intake",
  });
  add({
    id: "domain-and-dns",
    kind: "account",
    title: "Domain registration and DNS access",
    reason:
      "Production launch needs a domain owned by the client and DNS access for hosting, e-mail and verification records.",
    cost: "varies",
    requiresUser: true,
    neededBy: "deployment-preparation",
    policyRef: POLICY_FINANCIAL,
  });
  add({
    id: "hosting-account",
    kind: "account",
    title: "Hosting account",
    reason: `Hosting per stack recommendation: ${stack.hosting}. The account must be owned by the client; free tiers may require upgrading as traffic grows.`,
    cost: "freemium",
    requiresUser: true,
    neededBy: "deployment-preparation",
    policyRef: POLICY_FINANCIAL,
    providerId: isHostingProvider(stack.hostingId) ? stack.hostingId : null,
  });

  // Shops are served by a commerce platform (customer accounts included); payments without a shop
  // are integrated by the payments-integration workflow.
  const commerce = profile.type === "e-commerce" || has(profile, "e-commerce");
  const sources = migrationSourcePlatforms(brief, profile);

  // --- Existing website (audit / migration) ----------------------------------------------------
  if (profile.hasExistingSite) {
    // Without the query: a preview link can carry a key there.
    const url = brief.business?.existingWebsite?.split(/[?#]/)[0];
    add({
      id: "existing-site-access",
      kind: "access",
      title: "Access to the existing website",
      reason: `The audit needs admin/CMS, analytics and Search Console access to the current site${url ? ` (${url})` : ""}.`,
      cost: "free",
      requiresUser: true,
      neededBy: "site-audit",
      policyRef: POLICY_SECURITY,
    });
    add({
      id: "existing-content-export",
      kind: "content",
      title: "Export of existing content",
      reason:
        `Content, media and URL inventory of the current site${sources.length > 0 ? ` (current platform: ${sources.map((platform) => platform.name).join(", ")})` : ""} for migration and redirect mapping (public pages can be crawled; full export needs site access).`,
      cost: "free",
      requiresUser: false,
      neededBy: "content-production",
    });
  }

  // --- Brand and content -----------------------------------------------------------------------
  if (brief.assets?.logo !== true) {
    add({
      id: "brand-assets",
      kind: "decision",
      title: "Logo and brand assets",
      reason:
        "No logo confirmed in the brief: the client provides one, or approves that the name of the site stands in its place (a new logo is a possible extra cost).",
      cost: "varies",
      requiresUser: true,
      neededBy: "design-system",
    });
  }
  if (profile.contentReadiness !== "ready") {
    add({
      id: "client-content",
      kind: "content",
      title: "Website content from the client",
      reason: `Content readiness is "${profile.contentReadiness}": texts, images and approvals are needed (placeholder content is used until delivered).`,
      cost: "varies",
      requiresUser: true,
      neededBy: "content-production",
    });
  }

  // --- Capability-driven services --------------------------------------------------------------
  if (has(profile, "cms") || stack.cms !== null) {
    // Git-based CMSs run on the repository itself (free, no extra account); headless CMSs need a
    // client-owned workspace on a freemium plan.
    const gitBased = stack.cms !== null && /git-based/i.test(stack.cms);
    add({
      id: "cms-access",
      kind: "account",
      title: "CMS editor access",
      reason: gitBased
        ? `Editors log in to ${stack.cms} through the Git provider; editor accounts must be invited.`
        : `Content editing via ${stack.cms ?? "a CMS chosen in the architecture workflow"}; a client-owned workspace is required.`,
      cost: gitBased ? "free" : "freemium",
      requiresUser: !gitBased,
      neededBy: "cms-integration",
      providerId: stack.cmsId,
      ...(gitBased ? {} : { policyRef: POLICY_FINANCIAL }),
    });
  }
  if (has(profile, "contact-form")) {
    const named = namedServices(brief, features, "contact-form");
    add({
      id: "form-email-delivery",
      providerId: providerIdOf(named, "contact-form"),
      kind: "account",
      title: "Form / transactional e-mail delivery",
      reason:
        named.length > 0
          ? `Contact form submissions go to the service named in the brief (${named.join("; ")}); the client grants NEXORA integration access, and the sender domain of any e-mail must be verified via DNS by the client.`
          : "Contact form submissions need an e-mail delivery service (e.g. Resend / Formspree); the sender domain must be verified via DNS by the client.",
      cost: "freemium",
      requiresUser: true,
      neededBy: "forms-and-integrations",
      policyRef: POLICY_FINANCIAL,
    });
  }
  if (has(profile, "newsletter")) {
    const named = namedServices(brief, features, "newsletter");
    add({
      id: "newsletter-provider",
      providerId: providerIdOf(named, "newsletter"),
      kind: "account",
      title: "Newsletter provider account",
      reason:
        named.length > 0
          ? `Newsletter sign-up uses the mailing service named in the brief (${named.join("; ")}) with double opt-in; the client grants NEXORA integration access.`
          : "Newsletter sign-up needs a mailing provider (e.g. Buttondown / MailerLite / Brevo) with double opt-in.",
      cost: "freemium",
      requiresUser: true,
      neededBy: "forms-and-integrations",
      policyRef: POLICY_FINANCIAL,
    });
  }
  if (has(profile, "booking")) {
    const named = namedProviders(brief, features, "booking");
    // Only candidates for the booking system: a payment-only entry ("Acme Pay") is not one (GF-0013), and an
    // entry whose name says nothing about booking ("Trello") is never presumed to be it (GF-0022).
    const { hinted: candidates, unhinted } = providerCandidates(brief, "booking");
    // A calendar or OTA channel in constraints.mustUse is integrated with the booking system, never presented as it (GF-0037).
    // Also next to a named booking system (GF-0046); an entry that is itself the named system is not repeated.
    const channels = bookingChannels(brief, features).filter((channel) => !named.includes(channel));
    const channelNote =
      channels.length === 0
        ? ""
        : ` ${channels.join("; ")} (constraints.mustUse) ${channels.length === 1 ? "is integrated with it as a calendar or listing channel" : "are integrated with it as calendars or listing channels"}, not as the booking system.`;
    add({
      id: "booking-provider",
      providerId: providerIdOf(named, "booking"),
      kind: "account",
      title: "Booking / scheduling provider",
      reason:
        (named.length > 0
          ? `Online booking uses the scheduling service named in the brief (${named.join("; ")}), connected to the client's calendar; the client grants NEXORA integration access.`
          : candidates.length > 0
            ? `Online booking presumably uses the system named in constraints.mustUse (${candidates.join("; ")}); the client confirms it and grants NEXORA integration access.`
            : unhinted.length > 0
              ? `${bookingDependencyReason(brief, features)} Whether the tool required in constraints.mustUse (${unhinted.join("; ")}) is that system is confirmed with the client; it is not assumed.`
              : bookingDependencyReason(brief, features)) + channelNote,
      cost: "freemium",
      requiresUser: true,
      neededBy: "forms-and-integrations",
      policyRef: POLICY_FINANCIAL,
    });
  }
  if (has(profile, "user-accounts")) {
    // In a shop, stack.data is the commerce platform (which provides customer accounts), not a
    // database: the auth provider and database cover only accounts beyond it (e.g. a member area).
    // Auth.js is a JavaScript library: with a back end in another language its own auth is used.
    const owner = nonJavaScriptOwner(stack);
    const provider =
      owner === undefined
        ? "Auth.js with OAuth apps, or Supabase Auth"
        : owner.server
          ? `the authentication of ${owner.name} with OAuth apps, or Supabase Auth`
          : "the authentication of the separate back end, or Supabase Auth";
    add({
      id: "auth-provider",
      kind: "account",
      title: "Authentication provider",
      reason: commerce
        ? `Customer accounts come with the commerce platform; accounts beyond them (e.g. a member area) need an auth provider (${provider}).`
        : `User accounts need an auth provider (${provider}).`,
      cost: "freemium",
      requiresUser: true,
      neededBy: "core-development",
      policyRef: POLICY_FINANCIAL,
    });
    add({
      id: "database",
      kind: "account",
      title: "Managed database",
      reason: commerce
        ? `Account data beyond the commerce platform's customer records needs a database: ${DEFAULT_DATABASE}.`
        : `User data needs a database: ${stack.data ?? DEFAULT_DATABASE}.`,
      cost: "freemium",
      requiresUser: true,
      neededBy: "core-development",
      policyRef: POLICY_FINANCIAL,
    });
  }
  if (asksGuests(access)) {
    add({
      id: "guest-password",
      kind: "credential",
      title: "Password for guests",
      reason:
        "One password opens the closed pages: the client chooses it and gives it to the guests. It is stored as a secret, never in the repository.",
      cost: "free",
      requiresUser: true,
      neededBy: "core-development",
      policyRef: POLICY_SECRETS,
    });
  }
  if (has(profile, "maps")) {
    add({
      id: "maps-api-key",
      kind: "credential",
      title: "Maps API key",
      reason:
        "Interactive maps need an API key (e.g. Google Maps / Mapbox, or keyless OpenStreetMap embed); the key is stored as a secret, never committed.",
      cost: "freemium",
      requiresUser: true,
      neededBy: "forms-and-integrations",
      policyRef: POLICY_SECRETS,
    });
  }
  if (has(profile, "live-chat")) {
    const named = namedServices(brief, features, "live-chat");
    add({
      id: "live-chat-provider",
      providerId: providerIdOf(named, "live-chat"),
      kind: "account",
      title: "Live chat provider account",
      reason: `${
        named.length > 0
          ? `Live chat uses the chat service named in the brief (${named.join("; ")})`
          : "Live chat needs a chat service (e.g. Tawk.to / Crisp)"
      } in the client's name, staffed by the client; the widget loads only after consent.`,
      cost: "freemium",
      requiresUser: true,
      neededBy: "forms-and-integrations",
      policyRef: POLICY_FINANCIAL,
    });
  }
  if (commerce) {
    // Low/medium budgets use a managed subscription platform (paid); high budgets go headless with
    // open-source Medusa (licence-free, infrastructure on freemium tiers). A platform required by
    // constraints.mustUse or named in constraints.preferredStack is named instead, with its own cost;
    // one the client migrates away from or rules out (excludedPlatforms) never is.
    const paid = profile.budgetTier !== "high";
    const required = requiredPlatforms(brief).find(
      (platform) => platform.layer === "commerce" && platformsIn([stack.data ?? ""]).some(({ name }) => name === platform.name),
    );
    const preferred = preferredCommerce(brief);
    const named = required ?? preferred;
    const example = commerceExample(paid ? "managed" : "self-hosted", excludedPlatforms(brief, profile));
    add({
      id: "commerce-platform-account",
      providerId: stack.commerceId,
      kind: "account",
      title: "Commerce platform account",
      reason: required
        ? `${required.name} account (required by constraints.mustUse) in the client's name.`
        : preferred
          ? `${preferred.name} account (named in constraints.preferredStack) in the client's name.`
          : paid
            ? `Managed commerce platform subscription${example === undefined ? "" : ` (e.g. ${example})`} in the client's name.`
            : `Headless commerce backend (${example === undefined ? "" : `e.g. ${example}, `}open-source) — infrastructure accounts in the client's name.`,
      cost: named ? commercePlatformCost(named.name) : paid ? "paid" : "freemium",
      requiresUser: true,
      neededBy: "commerce-integration",
      policyRef: POLICY_FINANCIAL,
    });
  }
  if (has(profile, "payments")) {
    const named = namedProviders(brief, features, "payments");
    // Only candidates for the payment provider: a booking-only entry ("Acme Appointments") is not one, and an
    // entry whose name says nothing about payments ("Trello") is never presumed to be it (GF-0022).
    const { hinted: candidates, unhinted } = providerCandidates(brief, "payments");
    add({
      id: "payment-provider-account",
      providerId: providerIdOf(named, "payments"),
      kind: "account",
      title: "Payment provider account",
      reason:
        named.length > 0
          ? `Online payments via the provider named in the brief (${named.join("; ")}) need a merchant account verified in the client's legal name; transaction fees apply.`
          : candidates.length > 0
            ? `Online payments presumably via the provider named in constraints.mustUse (${candidates.join("; ")}) need a merchant account verified in the client's legal name; transaction fees apply.`
            : unhinted.length > 0
              ? `Online payments need a merchant account verified in the client's legal name; transaction fees apply. Whether the tool required in constraints.mustUse (${unhinted.join("; ")}) is the payment provider is confirmed with the client; it is not assumed.`
              : "Online payments need a merchant account (e.g. Stripe / PayU / Przelewy24) verified in the client's legal name; transaction fees apply.",
      cost: "paid",
      requiresUser: true,
      neededBy: commerce ? "commerce-integration" : "payments-integration",
      policyRef: POLICY_FINANCIAL,
    });
  }
  if (has(profile, "analytics")) {
    const named = namedServices(brief, features, "analytics");
    add({
      id: "analytics-account",
      providerId: providerIdOf(named, "analytics"),
      kind: "account",
      title: named.length > 0 ? "Analytics account" : "Privacy-friendly analytics",
      reason: `Analytics via ${
        named.length > 0
          ? `the tool named in the brief (${named.join("; ")})`
          : "a privacy-friendly tool (Plausible / Umami self-hosted)"
      }; cookie-based analytics requires a consent banner (GDPR/ePrivacy).`,
      cost: "freemium",
      requiresUser: true,
      neededBy: "deployment-preparation",
      policyRef: POLICY_FINANCIAL,
    });
  }

  // --- Legal ------------------------------------------------------------------------------------
  const personalData = PERSONAL_DATA_CAPABILITIES.filter((c) => has(profile, c));
  const collecting = features.filter(mayCollectPersonalData).map((feature) => `"${feature.source}"`);
  if (personalData.length > 0 || collecting.length > 0) {
    add({
      id: LEGAL_DEPENDENCY,
      kind: "decision",
      title: "Privacy policy and data processing agreement",
      reason: `${personalData.length > 0 ? `Personal data is processed (${personalData.join(", ")})` : `${collecting.join(", ")} may collect personal data, and in that case`}: the client must approve a privacy policy (drafted by NEXORA) and sign a DPA based on the data-processing-agreement template in the Microsoft 365 'Nexora documents' folder.`,
      cost: "varies",
      requiresUser: true,
      neededBy: "deployment-preparation",
      policyRef: POLICY_LEGAL,
    });
  }

  // --- Business systems connected to a capability or a page ("Price list synced with our ERP") -------
  const custom = externalSystemAccess(features, workflows);
  const usedIds = new Set(custom.map((dep) => dep.id));
  const named = servicesNamed([
    ...(["contact-form", "newsletter", "live-chat", "analytics"] as const)
      .filter((capability) => has(profile, capability))
      .flatMap((capability) => namedServices(brief, features, capability)),
    ...(["payments", "booking"] as const)
      .filter((capability) => has(profile, capability))
      .flatMap((capability) => namedProviders(brief, features, capability)),
  ]);
  for (const feature of features.filter((candidate) => connectsBusinessSystem(candidate, named))) {
    const id = uniqueId(`external-system-${slugify(feature.source)}`, usedIds);
    usedIds.add(id);
    add({ ...systemAccess(feature.source), id, neededBy: integratingWorkflow(feature.capabilities, commerce) });
  }

  return [...[...found.values()].sort(compareDependencies), ...custom];
}

/** The workflow that connects a system to a feature: that of the shop or the payments, else the forms, the CMS or the site. */
function integratingWorkflow(capabilities: readonly Capability[], commerce: boolean): DependencyWorkflowId {
  const any = (...wanted: Capability[]): boolean => wanted.some((capability) => capabilities.includes(capability));
  if (any("e-commerce")) return "commerce-integration";
  if (any("payments")) return commerce ? "commerce-integration" : "payments-integration";
  if (any("contact-form", "newsletter", "booking", "maps", "live-chat")) return "forms-and-integrations";
  return any("cms", "blog") ? "cms-integration" : "core-development";
}

const EXTERNAL_SYSTEM_TITLE = "Access to the external system: ";
/** The dependency on an outside system of each feature that has one, by the text of the feature. */
export const externalSystems = (dependencies: readonly ExternalDependency[]): ReadonlyMap<string, string> =>
  new Map(dependencies.filter(({ title }) => title.startsWith(EXTERNAL_SYSTEM_TITLE)).map(({ title, id }) => [title.slice(EXTERNAL_SYSTEM_TITLE.length), id]));

/** What access to the external system of a feature asks of the client. */
function systemAccess(source: string): Omit<ExternalDependency, "id" | "neededBy"> {
  return {
    kind: "access",
    title: `${EXTERNAL_SYSTEM_TITLE}${source}`,
    reason: `"${source}" works with a system outside the website: the client provides access to it (account or API key, stored as a secret) and its documentation.`,
    cost: "varies",
    requiresUser: true,
    policyRef: POLICY_SECRETS,
    providerId: null,
  };
}

/** Access to the external system of each custom feature that works with one, needed by its generated workflow. */
function externalSystemAccess(
  features: readonly NormalizedFeature[],
  workflows: readonly { id: string; name: string }[],
): ExternalDependency[] {
  return features
    .filter((feature) => feature.custom && usesExternalSystem(feature.source))
    .flatMap(({ source }) => {
      const workflow = workflows.find((wf) => wf.name === customFeatureName(source));
      if (workflow === undefined) return [];
      return [
        {
          ...systemAccess(source),
          id: workflow.id.replace(/^custom-feature-/, "external-system-"),
          neededBy: workflow.id,
        },
      ];
    });
}

/**
 * Order dependencies by the position of their `neededBy` workflow in the plan (stable: dependencies
 * of the same workflow keep their order, by id). A dependency whose workflow is not planned (never
 * the case for the bundled catalog) goes last, in lifecycle order, and one naming an unknown
 * workflow after those. The plan's dependency order then always follows its workflow order,
 * whatever order the planner chose.
 */
export function orderByPlannedWorkflows(
  dependencies: readonly ExternalDependency[],
  workflows: readonly { id: string }[],
): ExternalDependency[] {
  const position = new Map(workflows.map((wf, index) => [wf.id, index]));
  const lifecycle: readonly string[] = WORKFLOW_LIFECYCLE_ORDER;
  const key = (dep: ExternalDependency): number => {
    const planned = position.get(dep.neededBy);
    if (planned !== undefined) return planned;
    const index = lifecycle.indexOf(dep.neededBy);
    return workflows.length + (index === -1 ? lifecycle.length : index);
  };
  return [...dependencies].sort((a, b) => key(a) - key(b));
}
