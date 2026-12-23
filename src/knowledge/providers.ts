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
