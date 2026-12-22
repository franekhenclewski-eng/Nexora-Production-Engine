import { containsTerm, escapeRegExp, normalizeText } from "../analysis/features.js";
import { BOOKING_PROVIDER_TERMS, PAYMENT_PROVIDER_TERMS } from "../analysis/gaps.js";
import type { ProjectBrief } from "../brief/schema.js";
import { KNOWN_PLATFORMS } from "../stack/select.js";
import type { Capability, NormalizedFeature } from "../types.js";

/**
 * External services the brief names (NX-AUD-092): the plan asks for access to those instead of
 * suggesting others. Payment and booking providers have their own rules (namedProviders in
 * analysis/gaps).
 */

type ServiceCapability = Extract<Capability, "contact-form" | "newsletter" | "live-chat" | "analytics">;

/**
 * Services of each capability, as keywords over normalized text (see compileTerm in analysis/features).
 * Names that are also ordinary words ("Crisp", "Drift", "Kit") are left out or need their context.
 */
const SERVICES: Readonly<Record<ServiceCapability, readonly string[]>> = {
  "contact-form": ["formspree", "mailgun", "postmark", "sendgrid", "typeform", "jotform", "google forms", "netlify forms"],
  newsletter: [
    "mailchimp*",
    "mailerlite*",
    "brevo",
    "sendinblue",
    "buttondown",
    "klaviyo",
    "getresponse",
    "freshmail*",
    "activecampaign",
    "convertkit",
    "campaign monitor",
    "constant contact",
    "mailjet",
    "beehiiv",
    "substack",
    "salesmanago",
  ],
  "live-chat": [
    "intercom",
    "tawk",
    "tawk.to",
    "crisp chat",
    "crisp.chat",
    "chat crisp",
    "czat crisp",
    "via crisp",
    "przez crisp",
    "tidio",
    "smartsupp",
    "olark",
    "userlike",
    "freshchat",
  ],
  analytics: [
    "google analytics",
    "ga4",
    "google tag manager",
    "matomo",
    "piwik*",
    "plausible",
    "umami",
    "fathom",
    "adobe analytics",
    "mixpanel",
    "posthog",
    "hotjar",
    "microsoft clarity",
  ],
};

/**
 * Suites and messengers that serve several purposes: a feature that names one says which, an entry of
 * constraints.mustUse ("HubSpot") does not. SendGrid there is read as the e-mail delivery of the forms.
 */
const SUITES: Readonly<Record<ServiceCapability, readonly string[]>> = {
  "contact-form": ["hubspot*", "salesforce", "pipedrive", "zoho", "livespace"],
  newsletter: ["hubspot*", "salesforce", "sendgrid"],
  "live-chat": ["hubspot*", "zendesk", "salesforce", "messenger*", "whatsapp*"],
  analytics: ["hubspot*"],
};

/** Clause boundaries of a feature text; a hyphen inside a word and a dot inside a name are none. */
const CLAUSE_BREAK = /[,;:()\n]|\s[-–—]\s|[.!?](?=\s|$)/;
/** Words (normalized) that refuse or replace what follows them, up to the end of the clause or a contrast. */
const REFUSED_AFTER =
  /(?<![a-z0-9])(?:no|not|never|without|don'?t|bez|brak|nie|zamiast|instead of|rather than|replac(?:e|es|ing)|leaving|away from|(?:migrat|switch|mov)(?:e|ing) from|rezygnujemy z|odchodzimy od)(?![a-z0-9]).*?(?=(?<![a-z0-9])(?:but|only|just|ale|lecz|tylko)(?![a-z0-9])|$)/g;
/** A refusal after the name ("Mailchimp is no longer used", "Mailchimp nie jest potrzebny"): the clause names nothing. */
const REFUSED_BEFORE =
  /(?<![a-z0-9])(?:(?:is|are) (?:not|no longer)|not (?:needed|wanted|required|allowed)|nie (?:jest|sa|chcemy|uzywamy|potrzeb[a-z]*))(?![a-z0-9])/;

/** Clauses of a feature without the words a negation or a replacement covers, normalized. */
function wantedClauses(text: string): string[] {
  return text
    .split(CLAUSE_BREAK)
    .map(normalizeText)
    .filter((clause) => !REFUSED_BEFORE.test(clause))
    .map((clause) => clause.replace(REFUSED_AFTER, " ").trim());
}

const wants = (text: string, terms: readonly string[]): boolean =>
  wantedClauses(text).some((clause) => containsTerm(clause, terms));

/**
 * The entries of the brief that name a service for a capability: constraints.mustUse entries, features
 * of that capability ("Newsletter via Mailchimp") and custom features that connect a service of it or are
 * its bare name ("Integracja z Mailchimp", "Mailchimp" next to "Newsletter"), quoted as written.
 */
export function namedServices(
  brief: ProjectBrief,
  features: readonly NormalizedFeature[],
  capability: ServiceCapability,
): string[] {
  const required = (brief.constraints?.mustUse ?? []).filter((entry) => wants(entry, SERVICES[capability]));
  const terms = [...SERVICES[capability], ...SUITES[capability]];
  const wanted = features
    .filter(({ source, custom, capabilities }) =>
      custom
        ? wants(source, SERVICES[capability]) && (usesExternalSystem(source) || isServiceName(source, capability))
        : capabilities.includes(capability) && wants(source, terms),
    )
    .map((feature) => feature.source);
  return [...new Set([...required, ...wanted])];
}

const isServiceName = (source: string, capability: ServiceCapability): boolean =>
  SERVICES[capability].some((term) => term.replace("*", "") === normalizeText(source).trim());

/** Business systems a custom feature can only mean as an integration ("Paczkomaty InPost", "Faktury z Fakturowni"). */
const BUSINESS_SYSTEMS = [
  "baselinker*",
  "inpost",
  "paczkomat*",
  "fakturowni*",
  "wfirma",
  "infakt",
  "ifirma",
] as const;
/** A move between systems ("migration to HubSpot") is the subject of a feature, not an exchange of data. */
const NO_MOVE = "(?<!(?<![a-z0-9])(?:migra|przejsci|przenos|switch|mov)[a-z]* )";
/** Where data goes: "Leads sent to HubSpot", not a "Salesforce training quiz" or a "Test wiedzy z HubSpot". */
const CRM_EXCHANGE = new RegExp(
  `(?<![a-z0-9])${NO_MOVE}(?:to|into|do|w) (?:hubspot[a-z]*|salesforce|pipedrive|quickbooks|xero)(?![a-z0-9])`,
);
/** Data that goes to the client's own system: "Orders exported to our ERP", "Zamówienia trafiają do systemu ERP". */
const OWN_SYSTEM = new RegExp(
  `(?<![a-z0-9])(?:${NO_MOVE}(?:(?:to|into) our (?:[^ ]+ )?|do (?:nasz[a-z]+ )?(?:systemu )?)|` +
    "(?:polacz|podlacz)[a-z]* (?:[^ ]+ ){0,2}?(?:z|do) (?:system[a-z]* )?)(?:crm|erp|wms)(?![a-z0-9])",
);

/** Kinds of system outside the website, normalized. "Magazyn energii" is an energy store, not a warehouse. */
const SYSTEM_KIND =
  "(?:crm|erp|wms|pim|pos|api|accounting|warehouse|inventory|booking|reservation)(?![a-z0-9])" +
  "|(?:ksiegow|kadrow|fakturow|finansow|kurier|courier)[a-z]*" +
  "|magazyn(?:em|owym|u|owego)?(?![a-z0-9])(?! (?:energii|ciepla))|system(?:em|u)? rezerwacji";
const INTEGRATION = "(?:integrat(?:ion|ions|e|es|ed|ing)|integracj[a-z]*|zintegrowan[a-z]*|integruj[a-z]*|(?:z)?synchroni[sz][a-z]*|sync(?:ed|s)?)";

/** "Integrated with our CRM", "Synchronizacja stanów z systemem ERP": the kind follows its preposition closely. */
const INTEGRATED_WITH_KIND = new RegExp(
  `(?<![a-z0-9])${INTEGRATION}(?: [^ ]+){0,3}? (?:with|to|from|z|ze|do) (?:[^ ]+ ){0,2}?(?:${SYSTEM_KIND})`,
);
/** "CRM integration", "Integracja ERP". */
const KIND_INTEGRATION = new RegExp(
  `(?<![a-z0-9])(?:(?:crm|erp|wms|pim|pos|api) ${INTEGRATION}|${INTEGRATION} (?:crm|erp|wms|pim|pos|api)(?![a-z0-9]))`,
);
/** Well-known systems whose name follows or precedes the wording directly: "Integracja Allegro", "Slack integration". */
const KNOWN_SYSTEM =
  "(?:allegro|amazon|ebay|slack|zapier|subiekt[a-z]*|comarch|optima|enova|sage|hubspot|salesforce|pipedrive|quickbooks|xero|airtable|trello|google calendar|facebook|instagram|mailchimp|mailerlite|getresponse|klaviyo|brevo|zendesk|intercom)";
const KNOWN_INTEGRATION = new RegExp(
  `(?<![a-z0-9])(?:${KNOWN_SYSTEM} ${INTEGRATION}|${INTEGRATION} ${KNOWN_SYSTEM})(?![a-z0-9])`,
);
/** Data that comes from such a system ("Podgląd salda z systemu księgowego", "Stock levels from our ERP"). */
const FROM_SYSTEM =
  /(?<![a-z0-9])(?:(?:z|ze) (?:[^ ]+ )?systemu (?:erp|crm|wms|ksiegow|kadrow|fakturow|finansow|magazynow)|from (?:the|our|your|an?) (?:[^ ]+ )?(?:erp|crm|wms|accounting system|warehouse system|inventory system)(?![a-z0-9]))/;

const SYSTEM_PATTERNS = [INTEGRATED_WITH_KIND, KIND_INTEGRATION, KNOWN_INTEGRATION, FROM_SYSTEM, CRM_EXCHANGE, OWN_SYSTEM];

const INTEGRATION_WORD = "(?:[Ii]ntegrat(?:ion|ed|e)|[Ii]ntegracj[aięeą]|[Zz]integrowan\\p{L}*|[Ss]ync(?:ed)?|(?:[Ss]|[Zz]s)ynchroni[sz]\\p{L}*)";
/** A product name with a capital inside or an acronym ("BaseLinker", "SAP"); not a technique ("AI", "3D"). */
const COINED_NAME = "(?!(?:AI|AR|VR|EU|UE|UI|UX|PDF|SEO|QR|SaaS|PWA|CMS|IT|HR)(?![\\p{L}\\p{N}]))\\p{L}*\\p{Lu}\\p{Ll}*\\p{Lu}[\\p{L}\\p{N}]*";
/** Capitalised words after "with" that name people or places, not a product. */
const NO_PRODUCT =
  "(?!(?:Local|Nature|Community|Children|Parents|Seniors|Residents|Natur|Społeczn|Lokaln|Mieszka|Rodzic|Senior|Dzie|Ukrai|Pol(?:and|ish|sk|ak)|Europ)\\p{L}*)";
const NAMED_SYSTEM = [
  new RegExp(`(?<!\\p{L})${INTEGRATION_WORD}(?: (?!sensoryczn)\\p{Ll}+){0,3}? (?:with|to|z|ze) (?:(?:our|the|naszym) )?${NO_PRODUCT}\\p{Lu}\\p{L}{2}`, "u"),
  new RegExp(`(?<!\\p{L})${INTEGRATION_WORD} ${COINED_NAME}`, "u"),
  new RegExp(`(?<![\\p{L}\\p{N}])${COINED_NAME} [Ii]ntegration(?!\\p{L})`, "u"),
];

/**
 * True when a custom feature works with a system outside the website, whose owner must give access:
 * integration wording with a product name or a kind of business system, or a known one by name. "AI
 * integration" or a calculator "integrated with the shop" names none.
 */
export function usesExternalSystem(source: string): boolean {
  if (wants(source, BUSINESS_SYSTEMS)) return true;
  if (wantedClauses(source).some((clause) => SYSTEM_PATTERNS.some((pattern) => pattern.test(clause)))) {
    return true;
  }
  // Names need the capitals that normalizing drops, so a clause with any refusal is left out as a whole.
  return source
    .split(CLAUSE_BREAK)
    .filter((clause) => !REFUSED_BEFORE.test(normalizeText(clause)) && normalizeText(clause).search(REFUSED_AFTER) === -1)
    .some((clause) => NAMED_SYSTEM.some((pattern) => pattern.test(clause)));
}

/** Services and parts of the site that another dependency, the stack or a planned workflow covers, by capability. */
const COVERED: Readonly<Partial<Record<Capability, readonly string[]>>> = {
  payments: [...PAYMENT_PROVIDER_TERMS, "blik", "apple pay", "google pay"],
  booking: [
    ...BOOKING_PROVIDER_TERMS,
    "booking system",
    "reservation system",
    "system* rezerwac*",
    "google calendar",
    "kalendarz* google",
    "outlook",
  ],
  maps: ["google maps", "mapbox", "openstreetmap"],
  "user-accounts": ["google", "facebook", "apple", "microsoft", "linkedin"],
  ...Object.fromEntries(
    (Object.keys(SERVICES) as ServiceCapability[]).map((capability) => [capability, [...SERVICES[capability], ...SUITES[capability]]]),
  ),
};
const COVERED_ALWAYS = [...KNOWN_PLATFORMS.map(({ term }) => term), "cms", "blog", "newsletter"];

/**
 * True when a capability-backed feature also connects a business system ("Online shop integrated with our ERP"):
 * usesExternalSystem without the names of what the plan covers already ("integrated with Stripe"). The names are
 * cut from the text as written, whose capitals usesExternalSystem reads, with a Polish ending ("Mailchimpem").
 */
export function connectsBusinessSystem({ source, capabilities }: NormalizedFeature): boolean {
  const terms = [...capabilities.flatMap((capability) => COVERED[capability] ?? []), ...COVERED_ALWAYS]
    .map((term) => escapeRegExp(term).replaceAll("\\*", "\\p{L}*"))
    .join("|");
  const covered = new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms})\\p{L}{0,3}(?![\\p{L}\\p{N}])(?:\\s+API)?(?:\\s+(?:and|i|oraz|&)(?=\\s))?\\s*`, "giu");
  return capabilities.length > 0 && usesExternalSystem(source.replace(covered, ""));
}
