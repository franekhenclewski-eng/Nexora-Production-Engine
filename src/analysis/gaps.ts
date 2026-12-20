import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, Classification, GapSeverity, ProjectProfile, RequirementGap } from "../types.js";
import { containsTerm, normalizeFeatures, normalizeText } from "./features.js";
import { isDynamicProfile } from "./profile.js";

/**
 * Payment providers (merchant accounts) recognised in constraints.mustUse and in payment features
 * (normalized keyword notation). Payment *methods* such as BLIK or cards are deliberately absent:
 * they are offered through a provider, so naming one does not settle the provider decision.
 */
export const PAYMENT_PROVIDER_TERMS = [
  "stripe",
  "payu",
  "przelewy24",
  "p24",
  "tpay",
  "paypal",
  "adyen",
  "mollie",
  "imoje",
  "paynow",
  "autopay",
  "square",
  "braintree",
  "klarna",
  "shopify payments",
  "paddle",
  "lemon squeezy",
  "lemonsqueezy",
  "checkout com",
  "worldpay",
  "sumup",
  "zettle",
  "gocardless",
  "revolut",
  "payoneer",
  "dotpay",
  "hotpay",
  "blue media",
  "bluemedia",
] as const;

/** Scheduling/booking providers recognised in constraints.mustUse and in booking features. */
export const BOOKING_PROVIDER_TERMS = [
  "calendly",
  "cal com",
  "booksy",
  "acuity*",
  "simplybook*",
  "setmore",
  "microsoft bookings",
  "google calendar",
  "znanylekarz",
  "doctolib",
  "versum",
  "profitroom",
  "hotres",
  "kwhotel",
  "cloudbeds",
  "mews",
  "booking com",
  "fresha",
  "reservio",
  "bookero",
  "zoho bookings",
  "opentable",
  "thefork",
  "resy",
] as const;

/**
 * Words that make a constraints.mustUse entry name the provider for a capability even when the
 * provider itself is unknown to NEXORA ("Booking engine from Profitroom", "Payments via Acme Pay").
 */
const PROVIDER_ROLE_TERMS: Readonly<Record<"payments" | "booking", readonly string[]>> = {
  payments: ["payment*", "merchant*", "platnos*", "platnic*", "bramk*"],
  booking: ["booking*", "reservation*", "scheduling", "scheduler*", "calendar*", "rezerwac*", "kalendarz*"],
};

/**
 * Capabilities that collect or process personal data (GDPR/RODO relevant). Single source of truth
 * for both the privacy gap and the legal-documents dependency (re-exported by dependencies/detect).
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

/** Region names that put the audience under GDPR (EU/EEA, with Poland in EN and PL). */
const EU_REGION_TERMS = [
  "eu",
  "eea",
  "europe*",
  "unia europejska",
  "ue",
  "poland",
  "polska",
  "polsce",
  "pl",
  "germany",
  "niemcy",
  "france",
  "francja",
  "austria",
  "belgium",
  "bulgaria",
  "croatia",
  "cyprus",
  "czechia",
  "czech republic",
  "czechy",
  "denmark",
  "estonia",
  "finland",
  "greece",
  "hungary",
  "ireland",
  "italy",
  "latvia",
  "lithuania",
  "litwa",
  "luxembourg",
  "malta",
  "netherlands",
  "portugal",
  "romania",
  "slovakia",
  "slowacja",
  "slovenia",
  "spain",
  "sweden",
  "norway",
  "iceland",
  "liechtenstein",
  // GDPR-equivalent regimes: UK GDPR and the Swiss FADP.
  "united kingdom",
  "uk",
  "gb",
  "great britain",
  "england",
  "scotland",
  "wales",
  "wielka brytania",
  "switzerland",
  "szwajcaria",
] as const;

/**
 * Entries of the brief that name a provider for a capability: constraints.mustUse entries that name
 * a known provider or describe the role ("Booking engine from Profitroom"), plus features that map
 * to that capability and name a known provider (e.g. "Payments via Stripe"). Restricting the
 * feature check to features of the capability avoids false hits such as "square photos" for Square.
 */
export function namedProviders(
  brief: ProjectBrief,
  capability: Extract<Capability, "payments" | "booking">,
): string[] {
  const terms = capability === "payments" ? PAYMENT_PROVIDER_TERMS : BOOKING_PROVIDER_TERMS;
  const fromMustUse = (brief.constraints?.mustUse ?? []).filter(
    (entry) =>
      containsTerm(entry, terms) ||
      (containsTerm(entry, PROVIDER_ROLE_TERMS[capability]) && !containsTerm(entry, PAYMENT_METHOD_TERMS)),
  );
  const fromFeatures = normalizeFeatures(brief.features)
    .filter((feature) => feature.capabilities.includes(capability) && containsTerm(feature.source, terms))
    .map((feature) => feature.source);
  return [...new Set([...fromMustUse, ...fromFeatures])];
}

/**
 * Payment *methods* (offered through a provider): naming one in constraints.mustUse ("BLIK",
 * "Card payments") neither names nor hints at the provider.
 */
const PAYMENT_METHOD_TERMS = [
  "blik",
  "card*",
  "karta*",
  "karty",
  "kartami",
  "apple pay",
  "google pay",
  "bank transfer*",
  "przelew*",
  "cash*",
  "gotowk*",
  "pobrani*",
  "cod",
] as const;

/** Common mustUse tools that are certainly not payment/booking providers (CMS, frameworks, hosting...). */
const NON_PROVIDER_TOOL_TERMS = [
  "wordpress",
  "wix",
  "squarespace",
  "webflow",
  "drupal",
  "joomla",
  "sanity",
  "contentful",
  "strapi",
  "payload",
  "decap",
  "keystatic",
  "next*",
  "astro",
  "react",
  "vue*",
  "nuxt",
  "svelte*",
  "angular",
  "tailwind*",
  "typescript",
  "node*",
  "php",
  "laravel",
  "django",
  "netlify",
  "vercel",
  "cloudflare",
  "aws",
  "azure",
  "google analytics",
  "google workspace",
  "microsoft 365",
  "office 365",
  "mailchimp",
  "mailerlite",
  "brevo",
  "hubspot",
  "salesforce",
  "github",
  "gitlab",
  "figma",
  "canva",
] as const;

/**
 * constraints.mustUse entries NEXORA does not recognise as any payment/booking provider or role
 * (e.g. "Paddle" before it was listed, "Acme Pay"): when no provider is named, one of them may well
 * be the client's provider, so the gap is downgraded to an assumption instead of blocking the plan.
 */
export function unrecognizedMustUse(brief: ProjectBrief): string[] {
  const known = [
    ...PAYMENT_PROVIDER_TERMS,
    ...BOOKING_PROVIDER_TERMS,
    ...PROVIDER_ROLE_TERMS.payments,
    ...PROVIDER_ROLE_TERMS.booking,
    ...PAYMENT_METHOD_TERMS,
    ...NON_PROVIDER_TOOL_TERMS,
  ];
  return (brief.constraints?.mustUse ?? []).filter((entry) => !containsTerm(entry, known));
}

/**
 * Regions that mean a worldwide or international audience — which includes EU/UK visitors, so
 * GDPR/UK GDPR applies as well.
 */
const GLOBAL_REGION_TERMS = [
  "worldwide",
  "world",
  "global*",
  "international*",
  "everywhere",
  "all",
  "all countries",
  "emea",
  "caly swiat",
  "swiat",
  "miedzynarodow*",
  "globaln*",
] as const;

/** First number written before a product word ("800 products", "ok. 1 200 produktów", "2,500 SKUs"). */
const PRODUCT_COUNT = /(\d{1,3}(?:[ ,.]\d{3})+|\d+)\s*\+?\s*(?:products?|produkt\w*|items?|skus?|artikel\w*|towar\w*)\b/;

/** Product count stated in the features, if any. */
export function statedProductCount(brief: ProjectBrief): number | undefined {
  for (const feature of brief.features) {
    const match = PRODUCT_COUNT.exec(normalizeText(feature));
    if (match?.[1]) return Number(match[1].replace(/[ ,.]/g, ""));
  }
  return undefined;
}

/** Healthcare signals (industry/purpose): health data is special-category data under GDPR Art. 9. */
const HEALTH_TERMS = [
  "health*",
  "healthcare",
  "medical",
  "medicine",
  "clinic*",
  "hospital*",
  "dental*",
  "dentist*",
  "patient*",
  "therap*",
  "physiotherap*",
  "klinik*",
  "przychodni*",
  "szpital*",
  "stomatolog*",
  "lekar*",
  "medyczn*",
  "zdrowi*",
  "pacjen*",
  "fizjoterap*",
  "terapi*",
] as const;

const SEVERITY_RANK: Record<GapSeverity, number> = { blocking: 0, important: 1, optional: 2 };

/** Measurable signals per capability, used to derive KPIs from the primary outcome. */
const KPI_SIGNALS: Partial<Record<Capability, string>> = {
  "e-commerce": "orders and checkout conversion rate",
  booking: "completed bookings",
  "contact-form": "qualified contact-form leads",
  newsletter: "newsletter sign-ups",
  "user-accounts": "registered and returning users",
  "file-downloads": "downloads",
};

function deriveKpis(brief: ProjectBrief, profile: ProjectProfile): string {
  const signals = profile.capabilities
    .map((capability) => KPI_SIGNALS[capability])
    .filter((signal): signal is string => signal !== undefined);
  const measured = signals.length > 0 ? signals.join(", ") : "goal conversions (key call-to-action clicks)";
  return (
    `KPIs are derived from the primary outcome ("${brief.goals.primaryOutcome}"): ${measured}, ` +
    "plus organic traffic and Core Web Vitals, measured monthly against a post-launch baseline."
  );
}

/** Product-catalog assumption: the stated product count when the brief gives one, else ~100. */
function productCatalogAssumption(brief: ProjectBrief, classification: Classification): string {
  const count = statedProductCount(brief);
  const source = classification.hasExistingSite
    ? "imported from the existing store during migration and managed in the commerce platform's admin panel"
    : "entered and managed in the commerce platform's admin panel";
  return count !== undefined
    ? `About ${count} products (as stated in the brief), ${source}${count > 500 ? "; bulk import (CSV/API) is planned rather than manual entry" : ""}.`
    : `Up to ~100 products, ${source}.`;
}

/**
 * Identify missing but necessary requirements. Every non-blocking gap carries an explicit
 * assumption NEXORA proceeds with; blocking gaps (decisions only the client can make, e.g.
 * financial/legal) carry none. Result order: blocking, important, optional — stable within each.
 */
export function analyzeGaps(
  brief: ProjectBrief,
  profile: ProjectProfile,
  classification: Classification,
): RequirementGap[] {
  const gaps: RequirementGap[] = [];
  const has = (capability: Capability): boolean => profile.capabilities.includes(capability);

  // Project type inferred rather than given.
  if (!brief.project.type) {
    const percent = Math.round(classification.confidence * 100);
    gaps.push({
      id: "project-type",
      field: "project.type",
      severity: classification.confidence < 0.7 ? "important" : "optional",
      question: `The project was classified as "${classification.type}" (confidence ${percent}%). Is this the right archetype?`,
      assumption: `Project is planned as a ${classification.type} (inferred: ${classification.reasons.join(" ")})`,
    });
  }

  const secondLanguageOpen = has("multilingual") && profile.locales.length === 1;
  if (secondLanguageOpen) {
    gaps.push({
      id: "locales",
      field: "project.locales",
      severity: "important",
      question: "The site should be multilingual: which languages besides the primary one?",
      assumption: `Primary language ${profile.locales.join(", ")}; the additional language(s) are not named in the brief and are confirmed before the translation work starts (i18n routing is prepared from the start).`,
    });
  } else if (!brief.project.locales || brief.project.locales.length === 0) {
    gaps.push({
      id: "locales",
      field: "project.locales",
      severity: "optional",
      question: "Which language versions should the website have?",
      assumption: `Website language(s): ${profile.locales.join(", ")} (first is primary), inferred from the brief.`,
    });
  }

  if (!brief.constraints?.budgetTier) {
    gaps.push({
      id: "budget",
      field: "constraints.budgetTier",
      severity: "optional",
      question: "What budget tier applies (low, medium or high)?",
      assumption: "Medium budget tier: proven open-source tooling, free or freemium services where adequate.",
    });
  }

  if (!brief.constraints?.deadline) {
    gaps.push({
      id: "deadline",
      field: "constraints.deadline",
      severity: "optional",
      question: "Is there a fixed launch date or deadline?",
      assumption: "No fixed deadline: a standard timeline is estimated per workflow phase in the plan.",
    });
  }

  const assets = brief.assets;
  if (assets?.logo !== true && assets?.brandGuidelines !== true) {
    gaps.push({
      id: "brand-assets",
      field: "assets.logo",
      severity: "important",
      question: "Do you have a logo and brand guidelines (colours, typography) we should follow?",
      assumption:
        "No brand assets available: NEXORA prepares a lightweight brand/design system (palette, typography, logo wordmark placeholder) for client approval.",
    });
  } else if (assets.brandGuidelines !== true) {
    gaps.push({
      id: "brand-guidelines",
      field: "assets.brandGuidelines",
      severity: "optional",
      question: "Are there brand guidelines beyond the logo?",
      assumption: "Design tokens (palette, typography) are derived from the existing logo and approved by the client.",
    });
  }

  if (profile.contentReadiness === "none") {
    gaps.push({
      id: "content-readiness",
      field: "assets.content",
      severity: "important",
      question: "Who provides the website copy and media, and when will it be ready?",
      assumption:
        "Content is not ready: a content workstream runs with structured placeholders and NEXORA-drafted copy submitted for client approval.",
    });
  } else if (profile.contentReadiness === "partial") {
    gaps.push({
      id: "content-completion",
      field: "assets.content",
      severity: "optional",
      question: "Which content is still missing and who will supply it?",
      assumption: "Missing content is drafted by NEXORA from the existing material and submitted for client approval.",
    });
  }

  const unrecognized = unrecognizedMustUse(brief);
  if (has("payments") && namedProviders(brief, "payments").length === 0) {
    const question =
      "Which payment provider should be used (e.g. Stripe, PayU, Przelewy24), and does the client already have or will open a merchant account with it?";
    if (unrecognized.length > 0) {
      // The client named tools NEXORA does not recognise: one of them is most likely the provider.
      gaps.push({
        id: "payment-provider",
        field: "constraints.mustUse",
        severity: "important",
        question: `Is ${unrecognized.map((entry) => `"${entry}"`).join(" or ")} the payment provider, with a merchant account in the client's name?`,
        assumption: `The payment provider is the one named in constraints.mustUse (${unrecognized.join("; ")}); the merchant account is opened and verified by the client.`,
      });
    } else {
      // Blocking: opening a payment account is the client's financial and legal decision (NEXORA-OP-1).
      gaps.push({ id: "payment-provider", field: "constraints.mustUse", severity: "blocking", question });
    }
  }

  if (has("e-commerce")) {
    gaps.push({
      id: "product-catalog",
      field: "features",
      severity: "important",
      question: "How many products will be sold and where does the product data (descriptions, prices, stock) come from?",
      assumption: productCatalogAssumption(brief, classification),
    });
  }

  if (has("booking") && namedProviders(brief, "booking").length === 0) {
    gaps.push({
      id: "booking-provider",
      field: "constraints.mustUse",
      severity: "important",
      question: "Do you already use a booking/scheduling system (e.g. Calendly, Booksy, Cal.com)?",
      assumption:
        unrecognized.length > 0
          ? `The booking/scheduling system is the one named in constraints.mustUse (${unrecognized.join("; ")}), embedded or integrated.`
          : "An external scheduling provider is embedded; the provider is chosen during architecture.",
    });
  }

  const processesPersonalData = PERSONAL_DATA_CAPABILITIES.some(has);
  const regions = brief.audience.regions ?? [];
  // The legal-documents dependency (privacy policy, DPA) follows the personal-data capabilities
  // alone; this gap additionally asks about the GDPR/UK GDPR regime, which applies to EU/UK and to
  // worldwide/international audiences (they include EU visitors).
  const euRelevant =
    regions.length === 0 ||
    regions.some((region) => containsTerm(region, EU_REGION_TERMS) || containsTerm(region, GLOBAL_REGION_TERMS)) ||
    profile.locales.some((locale) => locale.toLowerCase().split("-")[0] === "pl");
  if (processesPersonalData && euRelevant) {
    const healthContext = `${brief.business?.industry ?? ""}\n${brief.project.purpose}`;
    const healthNote = containsTerm(healthContext, HEALTH_TERMS)
      ? " Health data is special-category data (GDPR Art. 9): forms and booking collect only the minimum needed, and no medical details reach third-party tools without a DPA."
      : "";
    gaps.push({
      id: "privacy-compliance",
      field: "audience.regions",
      severity: "important",
      question: "Does the client have a privacy policy, a designated data controller and data processing agreements?",
      assumption:
        "GDPR/RODO (or UK GDPR) applies: NEXORA prepares a privacy policy draft, cookie consent and a data processing agreement (DPA) template for client legal review." +
        healthNote,
    });
  }

  if (classification.hasExistingSite && !brief.business?.existingWebsite) {
    gaps.push({
      id: "existing-site-url",
      field: "business.existingWebsite",
      severity: "important",
      question: "What is the address (URL) of the current website?",
      assumption:
        "The brief describes rebuilding or migrating an existing website without giving its address: the URL is requested at the start of the audit, which until then works from material the client supplies.",
    });
  }

  if (classification.type === "modernization" || classification.hasExistingSite) {
    gaps.push({
      id: "existing-site-access",
      field: "business.existingWebsite",
      severity: "important",
      question: "Can you provide access to the current website's CMS, hosting and analytics?",
      assumption:
        "A public audit of the existing site runs first; CMS/hosting/analytics access is requested before any migration step.",
    });
  }

  // Features no catalog workflow covers get a bespoke workflow; their scope must be pinned down and
  // any third-party service they need (e.g. an AI API) surfaced before money is spent (NEXORA-OP-1 §4.1).
  const customFeatures = normalizeFeatures(brief.features).filter((feature) => feature.custom);
  if (customFeatures.length > 0) {
    const list = customFeatures.map((feature) => `"${feature.source}"`).join(", ");
    gaps.push({
      id: "custom-features",
      field: "features",
      severity: "important",
      question: `What exactly should ${list} do (acceptance criteria), do they rely on third-party services or data, and do they collect personal data?`,
      assumption:
        `A bespoke workflow is planned for ${list}: NEXORA drafts the scope and acceptance criteria in the architecture phase for client approval; any paid third-party service it needs is put to the user for authorization before use, and any personal data it collects is added to the privacy policy and DPA review.`,
    });
  }

  if (!brief.goals.kpis || brief.goals.kpis.length === 0) {
    gaps.push({
      id: "kpis",
      field: "goals.kpis",
      severity: "optional",
      question: "How will you measure the website's success?",
      assumption: deriveKpis(brief, profile),
    });
  }

  if (!brief.constraints?.hosting) {
    const domain = classification.hasExistingSite
      ? "The existing domain is reused"
      : "The client owns or will purchase the domain";
    const hosting = isDynamicProfile(profile)
      ? "managed serverless/Node hosting on a free or entry tier is used, upgraded only when traffic requires it"
      : "free-tier static hosting is used where the stack allows it";
    gaps.push({
      id: "domain-hosting",
      field: "constraints.hosting",
      severity: "important",
      question: "Do you own a domain, and is there a preferred or existing hosting provider?",
      assumption: `${domain}; ${hosting}. Any purchase remains the client's decision.`,
    });
  }

  // Array.prototype.sort is stable, so the insertion order above is kept within each severity.
  return gaps.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}
