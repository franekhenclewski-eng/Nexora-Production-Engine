import { slugify } from "./identifiers.js";
import { SERVICES, SUITES, type ServiceCapability } from "./services.js";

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
  "checkout.com",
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

/**
 * Scheduling/booking providers recognised in constraints.mustUse and in booking features. Calendars and
 * OTA listing channels are not among them (see BOOKING_CHANNEL_TERMS in analysis/gaps.ts).
 */
export const BOOKING_PROVIDER_TERMS = [
  "calendly",
  // normalizeText keeps the dot ("Cal.com" -> "cal.com"); "cal com" covers the spaced spelling.
  "cal.com",
  "cal com",
  "booksy",
  "acuity*",
  "simplybook*",
  "setmore",
  "microsoft bookings",
  "znanylekarz",
  "doctolib",
  "versum",
  "profitroom",
  "hotres",
  "kwhotel",
  "cloudbeds",
  "mews",
  "fresha",
  "reservio",
  "bookero",
  "zoho bookings",
  "opentable",
  "thefork",
  "resy",
] as const;

/** The capabilities whose dependency asks for an account with a provider. */
export type ProviderCapability = ServiceCapability | "payments" | "booking";

/** Keywords of the providers such a dependency can name. */
export const PROVIDER_TERMS: Readonly<Record<ProviderCapability, readonly string[]>> = {
  payments: PAYMENT_PROVIDER_TERMS,
  booking: BOOKING_PROVIDER_TERMS,
  "contact-form": [...SERVICES["contact-form"], ...SUITES["contact-form"]],
  newsletter: [...SERVICES.newsletter, ...SUITES.newsletter],
  "live-chat": [...SERVICES["live-chat"], ...SUITES["live-chat"]],
  analytics: [...SERVICES.analytics, ...SUITES.analytics],
};

/** Terms that name the same provider as another term, whose id it then has; spellings with the same id ("cal com") need no entry. */
const SAME_PROVIDER: Readonly<Record<string, string>> = {
  p24: "przelewy24",
  lemonsqueezy: "lemon squeezy",
  // Renamed in 2023.
  "blue media": "autopay",
  bluemedia: "autopay",
  sendinblue: "brevo",
  "tawk.to": "tawk",
  "chat crisp": "crisp chat",
  "czat crisp": "crisp chat",
  "via crisp": "crisp chat",
  "przez crisp": "crisp chat",
  ga4: "google analytics",
  "google analytics 4": "google analytics",
};

/** Canonical id of the provider a keyword stands for: "mailchimp*" gives "mailchimp". */
export const providerTermId = (term: string): string => slugify((SAME_PROVIDER[term] ?? term).replaceAll("*", ""));

/** Every provider id a dependency can have for a capability. */
export const providerIds = (capability: ProviderCapability): string[] => [
  ...new Set(PROVIDER_TERMS[capability].map(providerTermId)),
];
