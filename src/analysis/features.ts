import { CAPABILITIES } from "../types.js";
import type { Capability, NormalizedFeature } from "../types.js";

/**
 * Normalize free text for keyword matching: lower case, diacritics removed (NFD + strip combining
 * marks, plus "ł" -> "l" which NFD does not decompose), hyphens/underscores/slashes turned into
 * spaces and whitespace collapsed. "Płatności e-commerce" -> "platnosci e commerce".
 */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/ł/g, "l")
    .replace(/[-_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compile a keyword into a regular expression over normalized text.
 *
 * Notation: a trailing "*" marks a stem (prefix match, e.g. "rezerwac*" matches "rezerwacja",
 * "rezerwacje"); otherwise the keyword must be a whole word, optionally followed by an English
 * plural "s"/"es" ("map" matches "maps" but not "mapping"). Keywords must already be normalized
 * (no diacritics, spaces instead of hyphens). A match must always start at a word boundary.
 */
function compileTerm(term: string): RegExp {
  const stem = term.endsWith("*");
  const body = escapeRegExp(stem ? term.slice(0, -1) : term);
  const tail = stem ? "" : "(?:s|es)?(?![a-z0-9])";
  return new RegExp(`(?<![a-z0-9])${body}${tail}`);
}

const termCache = new Map<string, RegExp>();

/** True when normalized `text` contains any keyword (see compileTerm for the notation). */
export function containsTerm(text: string, terms: readonly string[]): boolean {
  const normalized = normalizeText(text);
  return terms.some((term) => {
    let pattern = termCache.get(term);
    if (!pattern) {
      pattern = compileTerm(term);
      termCache.set(term, pattern);
    }
    return pattern.test(normalized);
  });
}

/**
 * Keyword dictionary (English + Polish, normalized) per canonical capability.
 * Polish entries are mostly stems because of inflection ("koszyk", "koszyka", "koszykiem").
 */
export const CAPABILITY_KEYWORDS: Readonly<Record<Capability, readonly string[]>> = {
  "contact-form": [
    "contact*",
    "inquir*",
    "enquir*",
    "quote request",
    "kontakt*",
    "formularz kontakt*",
    "formularz zapyta*",
    "zapytanie ofertowe",
  ],
  "e-commerce": [
    "shop*",
    "store",
    "online store",
    "cart",
    "checkout*",
    "e commerce",
    "ecommerce",
    "webshop",
    "sklep*",
    "koszyk*",
    "sprzedaz online",
    "sprzedaz internetow*",
  ],
  payments: [
    "payment*",
    "pay online",
    "card payment*",
    "stripe",
    "payu",
    "przelewy24",
    "blik",
    "platnos*",
    "platnic*",
  ],
  blog: ["blog*", "news", "article", "articles", "aktualnosc*", "artykul*", "wpis*"],
  cms: [
    "cms",
    "content management",
    "editable",
    "admin panel",
    "panel administr*",
    "edytowaln*",
    "samodzielna edycja",
  ],
  booking: [
    "booking*",
    "reservation*",
    "appointment*",
    "scheduling",
    "rezerwac*",
    "umawian*",
    "umowienie*",
    "zapisy online",
    "zapisy na zajeci*",
    // Whole words only: the stem "wizyt*" would also match "wizytowka" (a business-card website).
    "wizyt",
    "wizyta",
    "wizyte",
    "wizyty",
  ],
  newsletter: [
    "newsletter*",
    "mailing list",
    "email list",
    "subskrypc*",
    "lista mailing*",
    // A waitlist collects e-mail addresses for later announcements — a mailing list, not accounts.
    "waitlist*",
    "wait list*",
    "waiting list*",
    "early access",
    "notify me",
    "lista oczekujac*",
    "liste oczekujac*",
    "listy oczekujac*",
  ],
  multilingual: [
    "multilingual",
    "multi language",
    "multi lingual",
    "bilingual",
    "translation*",
    "language version*",
    "wieloj*",
    "dwujezyczn*",
    "jezyk*",
    "english version*",
    "german version*",
    "wersja angielsk*",
    "wersji angielsk*",
    "wersje angielsk*",
    "wersja niemieck*",
    "wersji niemieck*",
    "wersja jezykow*",
    "wersje jezykow*",
    "wersji jezykow*",
  ],
  "user-accounts": [
    "login",
    "log in",
    "sign in",
    // Whole word (plural allowed), not a stem: "accounting services" is not about user accounts.
    "account",
    "user account*",
    "customer account*",
    // Member areas/logins, but not "team members" on an about page.
    "member area*",
    "members area*",
    "members only",
    "member login*",
    "member portal*",
    "member zone*",
    "membership*",
    "strefa czlonk*",
    "user panel",
    "customer portal",
    "logowan*",
    "zaloguj*",
    "konto*",
    "konta",
    "panel klienta",
    "strefa klienta",
  ],
  search: ["search*", "wyszukiw*", "szukaj*"],
  analytics: ["analytic*", "tracking", "analityk*", "statystyk*"],
  gallery: ["galler*", "portfolio images", "photo gallery", "galeri*"],
  maps: ["map", "google maps", "location*", "mapa*", "mapy", "mapie", "mapk*", "lokalizac*", "dojazd*"],
  "live-chat": ["live chat", "chat*", "czat*"],
  "file-downloads": ["download*", "do pobrania", "pobierani*"],
};

/**
 * "Sign up" and "registration" are ambiguous: "newsletter sign-up" is a subscription, "rejestracja
 * wizyt" is appointment booking and "event registration" is a form. These terms imply user accounts
 * only when the same feature describes neither a newsletter/waitlist nor booking; when it describes
 * an event, the registration is a data-collecting form (contact-form capability) instead.
 */
const SIGN_UP_TERMS = ["sign up", "signup", "register", "registration", "rejestrac*", "zapisz sie"] as const;

/** Event context that turns a sign-up/registration into a registration form rather than accounts. */
const EVENT_TERMS = [
  "event*",
  "conference*",
  "webinar*",
  "workshop*",
  "wydarzen*",
  "konferencj*",
  "szkoleni*",
  "warsztat*",
] as const;

/** Order capabilities canonically (CAPABILITIES order) and drop duplicates. */
function canonicalOrder(capabilities: Iterable<Capability>): Capability[] {
  const set = new Set(capabilities);
  return CAPABILITIES.filter((capability) => set.has(capability));
}

/** Map a single free-text feature to canonical capabilities. */
function matchCapabilities(feature: string): Capability[] {
  const matched = CAPABILITIES.filter((capability) => containsTerm(feature, CAPABILITY_KEYWORDS[capability]));
  const signUp = containsTerm(feature, SIGN_UP_TERMS) && !matched.includes("newsletter") && !matched.includes("booking");
  if (signUp) matched.push(containsTerm(feature, EVENT_TERMS) ? "contact-form" : "user-accounts");
  // Selling online always requires taking payments, even when the feature does not say so.
  if (matched.includes("e-commerce")) matched.push("payments");
  return canonicalOrder(matched);
}

/**
 * Normalize the brief's free-text features. A feature may map to several capabilities; a feature
 * that matches nothing is kept with `custom: true` so a bespoke workflow can be generated for it.
 */
export function normalizeFeatures(features: string[]): NormalizedFeature[] {
  return features.map((source) => {
    const capabilities = matchCapabilities(source);
    return { source, capabilities, custom: capabilities.length === 0 };
  });
}

/** All capabilities across features, deduplicated, in CAPABILITIES order. */
export function collectCapabilities(features: NormalizedFeature[]): Capability[] {
  return canonicalOrder(features.flatMap((feature) => feature.capabilities));
}
