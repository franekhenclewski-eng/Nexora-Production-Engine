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
 * Ambiguous words that need context are handled in matchCapabilities: bare "shop"/"store"/"sklep"
 * (SHOP_WORDS), "sign up"/"registration"/"membership" (SIGN_UP_TERMS, MEMBERSHIP_TERMS) and
 * generic forms (FORM_TERMS).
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
  // Only unambiguous selling terms: a bare "shop"/"store" may be the physical business itself
  // ("barber shop opening hours", "store locator") — see SHOP_WORDS.
  "e-commerce": [
    "online shop*",
    "online store*",
    "web shop*",
    "webshop*",
    "internet shop*",
    "e shop*",
    "eshop*",
    "shopping cart*",
    "shopping basket*",
    "online shopping",
    "cart",
    "checkout*",
    "e commerce",
    "ecommerce",
    "shopify*",
    "woocommerce",
    "prestashop",
    "magento",
    "sell online",
    "selling online",
    "buy online",
    "sklep internetow*",
    "sklepu internetow*",
    "sklepie internetow*",
    "sklep online",
    "e sklep*",
    "esklep*",
    "koszyk*",
    "sprzedaz online",
    "sprzedaz internetow*",
    "zakupy online",
    "zakupy internetow*",
  ],
  payments: [
    "payment*",
    "pay",
    "pay online",
    "deposit*",
    "prepayment*",
    "zaliczk*",
    "zadatk*",
    "zadatek",
    "przedplat*",
    "card payment*",
    "stripe",
    "payu",
    "przelewy24",
    "blik",
    "platnos*",
    "platnic*",
    // Donations are payments: they need a payment provider, a merchant account and webhooks.
    "donat*",
    "darowizn*",
    "wplat*",
    "zbiork*",
    "crowdfunding",
  ],
  blog: ["blog*", "news", "updates", "article", "articles", "aktualnosc*", "artykul*", "wpis*"],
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
  // Phrases about the site's own language versions. A bare "jezyk*" stem is deliberately absent:
  // it also matches the subject of a language school ("kursy jezyka angielskiego").
  multilingual: [
    "multilingual",
    "multi language",
    "multi lingual",
    "bilingual",
    "translation*",
    "language version*",
    "language switch*",
    "language selector*",
    "several languages",
    "multiple languages",
    "two languages",
    "three languages",
    "english version*",
    "german version*",
    "french version*",
    "polish version*",
    "ukrainian version*",
    "spanish version*",
    "wieloj*",
    "dwujezyczn*",
    "wersja angielsk*",
    "wersji angielsk*",
    "wersje angielsk*",
    "wersja niemieck*",
    "wersji niemieck*",
    "wersja jezykow*",
    "wersje jezykow*",
    "wersji jezykow*",
    "strona w jezyku*",
    "strony w jezyku*",
    "tresci w jezyku*",
    "wersja w jezyku*",
    "wersji w jezyku*",
    "w kilku jezykach",
    "w dwoch jezykach",
    "w trzech jezykach",
    "w wielu jezykach",
    "przelacznik jezyk*",
    "wybor jezyka",
  ],
  "user-accounts": [
    "login",
    "log in",
    "sign in",
    // Whole word (plural allowed), not a stem: "accounting services" is not about user accounts.
    "account",
    "user account*",
    "customer account*",
    "user profile*",
    "customer profile*",
    // Member areas/logins, but not "team members" on an about page.
    "member area*",
    "members area*",
    "members only",
    "member login*",
    "member portal*",
    "member zone*",
    "membership area*",
    "membership portal*",
    "strefa czlonk*",
    "user panel",
    "customer portal",
    "logowan*",
    "zaloguj*",
    "konto*",
    "konta",
    "panel klienta",
    "strefa klienta",
    "profil uzytkownika",
    "profil klienta",
  ],
  search: ["search*", "wyszukiw*", "szukaj*"],
  // No bare "tracking": order, shipment and progress tracking are functional features.
  analytics: [
    "analytic*",
    "visitor tracking",
    "traffic tracking",
    "conversion tracking",
    "tracking pixel*",
    "tracking code*",
    "tag manager",
    "matomo",
    "plausible",
    "umami",
    "heatmap*",
    "analityk*",
    "statystyk*",
  ],
  gallery: ["galler*", "portfolio images", "photo gallery", "galeri*"],
  maps: [
    "map",
    "google maps",
    "location map*",
    "locations map*",
    "map of location*",
    "store locator*",
    "shop locator*",
    "store finder*",
    "mapa*",
    "mapy",
    "mapie",
    "mapk*",
    "lokalizac*",
    "lokalizator*",
    "dojazd*",
  ],
  "live-chat": ["live chat", "chat*", "czat*"],
  "file-downloads": ["download*", "do pobrania", "pobierani*"],
};

/**
 * "Shop"/"store"/"sklep" on their own are ambiguous: "Shop", "Sklep z płatnościami" or "Jewellery
 * shop with 50 products" sell online, but "Barber shop opening hours" and "Store locator" describe
 * the physical business. A bare shop word means e-commerce only when it heads the feature or comes
 * with selling context, and never together with physical-shop context.
 */
const SHOP_WORDS = ["shop", "store", "sklep", "sklepu", "sklepie", "sklepy", "sklepem"] as const;
const SHOP_HEAD = /^(?:(?:our|my|the|a|an|nasz|nasza|naszego|wlasny|wlasnego)\s+)?(?:shop|store|sklep)/;
const SELLING_TERMS = [
  "product*",
  "produkt*",
  "sell*",
  "sale*",
  "buy*",
  "purchas*",
  "order*",
  "zamow*",
  "sprzeda*",
  "kup*",
  "towar*",
  "asortyment*",
] as const;
const PHYSICAL_SHOP_TERMS = [
  "opening hours",
  "hours",
  "locator*",
  "finder*",
  "location*",
  "address*",
  "find us",
  "visit us",
  "directions",
  "godzin*",
  "otwarci*",
  "lokalizator*",
  "lokalizac*",
  "adres*",
  "dojazd*",
  "stacjonarn*",
] as const;

/**
 * "Sign up" and "registration" are ambiguous: "newsletter sign-up" is a subscription, "rejestracja
 * wizyt" is appointment booking, and "event registration" or "volunteer sign-up form" collect data
 * through a form. These terms (and "membership") imply user accounts only when the same feature
 * describes neither a newsletter/waitlist nor booking, nor a form/event; a form or event makes them
 * a data-collecting form (contact-form capability) instead.
 */
const SIGN_UP_TERMS = ["sign up", "signup", "register", "registration", "rejestrac*", "zapisz sie"] as const;
const MEMBERSHIP_TERMS = ["membership*"] as const;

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

/**
 * Generic data-collecting forms. They mean contact-form whenever no more specific capability
 * matched ("Consultation request form", "Formularz adopcyjny", "Wolontariat - zgłoszenia").
 */
const FORM_TERMS = [
  "form",
  "formularz*",
  "application",
  "zgloszen*",
  "wniosek",
  "wnioski",
  "wniosk*",
  "questionnaire*",
  "survey*",
  "ankiet*",
  "rsvp",
] as const;

/** Contact details shown on a page (address, phone, e-mail) — a standard page unless a form is meant. */
const CONTACT_DETAILS_TERMS = [
  "contact details",
  "contact detail",
  "contact information",
  "contact info",
  "contact data",
  "dane kontaktow*",
  "dane adresow*",
] as const;
/** Wording that makes a "contact details" feature a form after all. */
const CONTACT_FORM_WORDING = [
  ...FORM_TERMS,
  "message*",
  "enquir*",
  "inquir*",
  "request*",
  "wiadomosc*",
  "zapyta*",
  "napisz",
  "write to us",
] as const;

/**
 * Ordinary content pages (EN + PL) built by core-development without a bespoke workflow. Only
 * considered when no capability matched, so "Contact form" or "Product search" keep their
 * capabilities.
 */
export const STANDARD_PAGE_TERMS = [
  // About / team / history
  "about",
  "our story",
  "who we are",
  "history",
  "mission",
  "team",
  "staff",
  "our people",
  "o nas",
  "o firmie",
  "o mnie",
  "historia*",
  "misja",
  "zespol*",
  "kadra",
  "personel",
  // Offer / services / pricing
  "offer",
  "offering*",
  "services",
  "service list*",
  "practice area*",
  "areas of practice",
  "what we do",
  "specjalizacj*",
  "obszary praktyki",
  "czym sie zajmujemy",
  "service page*",
  "pricing",
  "price list*",
  "prices",
  "oferta",
  "oferty",
  "ofert*",
  "uslug*",
  "cennik*",
  "ceny",
  // FAQ
  "faq*",
  "frequently asked*",
  "pytania i odpowiedzi",
  "czeste pytania",
  "najczesciej zadawane*",
  // People profiles
  "doctor*",
  "physician*",
  "specialist*",
  "therapist*",
  "trainer*",
  "instructor*",
  "experts",
  "speaker*",
  "lekarz*",
  "specjalis*",
  "terapeu*",
  "trener*",
  "instruktor*",
  "eksper*",
  "prelegen*",
  "mowc*",
  // Agenda / schedule / events
  "agenda",
  "programme",
  "conference program*",
  "event program*",
  "schedule",
  "timetable*",
  "events",
  "event calendar*",
  "program konferencji",
  "program wydarzen*",
  "harmonogram*",
  "grafik zajec",
  "plan zajec",
  "rozklad*",
  "wydarzen*",
  // Products / menu (catalogue pages; selling is the e-commerce capability)
  "product*",
  "catalog*",
  "catalogue*",
  "menu",
  "produkt*",
  "katalog*",
  "karta dan",
  // Social proof / work
  "testimonial*",
  "review*",
  "case stud*",
  "references",
  "portfolio*",
  "our work",
  "projects",
  "partners",
  "sponsors",
  "our clients",
  "awards",
  "opini*",
  "referencj*",
  "rekomendac*",
  "realizacj*",
  "partnerzy",
  "sponsorzy",
  "klienci",
  "certyfikat*",
  "nagrod*",
  // Careers
  "career*",
  "job offer*",
  "job opening*",
  "vacanc*",
  "kariera",
  "karier*",
  "praca",
  "oferty pracy",
  "rekrutacj*",
  // Legal
  "terms*",
  "privacy policy",
  "cookie policy",
  "imprint",
  "impressum",
  "legal notice*",
  "regulamin*",
  "polityka prywatnosci",
  "polityka cookie*",
  // Contact details / home / opening hours
  ...CONTACT_DETAILS_TERMS,
  "opening hours",
  "home page",
  "homepage",
  "strona glowna",
  "godziny otwarcia",
] as const;

/**
 * Words that mark a feature as bespoke functionality even when it also names a page-like topic
 * ("Price calculator", "Loyalty programme dashboard", "AI-generated training plans"): such features
 * stay custom and are never downgraded to a standard page or a generic form.
 */
const CUSTOM_FUNCTIONALITY_TERMS = [
  "calculator*",
  "configurator*",
  "generator*",
  "generated",
  "ai",
  "artificial intelligence",
  "tool",
  "tools",
  "dashboard*",
  "integration*",
  "api",
  "app",
  "apps",
  "platform*",
  "workspace*",
  "automat*",
  "personalis*",
  "personaliz*",
  "builder*",
  "quiz*",
  "game*",
  "simulat*",
  "interactive",
  "real time",
  "realtime",
  "3d",
  "virtual tour*",
  "kalkulator*",
  "konfigurator*",
  "narzedzi*",
  "aplikacj*",
  "system*",
  "kreator*",
  "symulat*",
  "interaktywn*",
  "wirtualn*",
  "gra",
  "gry",
] as const;

/** Order capabilities canonically (CAPABILITIES order) and drop duplicates. */
function canonicalOrder(capabilities: Iterable<Capability>): Capability[] {
  const set = new Set(capabilities);
  return CAPABILITIES.filter((capability) => set.has(capability));
}

/** True when a bare shop word ("Shop", "store") means selling online in this feature. */
function sellsOnline(feature: string): boolean {
  if (!containsTerm(feature, SHOP_WORDS) || containsTerm(feature, PHYSICAL_SHOP_TERMS)) return false;
  return SHOP_HEAD.test(normalizeText(feature)) || containsTerm(feature, SELLING_TERMS);
}

/** Map a single free-text feature to canonical capabilities. */
function matchCapabilities(feature: string): Capability[] {
  const matched = new Set(CAPABILITIES.filter((capability) => containsTerm(feature, CAPABILITY_KEYWORDS[capability])));

  if (!matched.has("e-commerce") && sellsOnline(feature)) matched.add("e-commerce");

  const formContext = containsTerm(feature, FORM_TERMS) || containsTerm(feature, EVENT_TERMS);
  const signUp =
    (containsTerm(feature, SIGN_UP_TERMS) || containsTerm(feature, MEMBERSHIP_TERMS)) &&
    !matched.has("newsletter") &&
    !matched.has("booking") &&
    !matched.has("user-accounts");
  if (signUp) matched.add(formContext ? "contact-form" : "user-accounts");

  // "Contact details" are shown on a page; they are a form only when the feature says so.
  if (
    matched.has("contact-form") &&
    containsTerm(feature, CONTACT_DETAILS_TERMS) &&
    !containsTerm(feature, CONTACT_FORM_WORDING)
  ) {
    matched.delete("contact-form");
  }

  // A generic data-collecting form with no more specific capability is a (contact) form.
  if (matched.size === 0 && containsTerm(feature, FORM_TERMS) && !containsTerm(feature, CUSTOM_FUNCTIONALITY_TERMS)) {
    matched.add("contact-form");
  }

  // Selling online always requires taking payments, even when the feature does not say so.
  if (matched.has("e-commerce")) matched.add("payments");
  return canonicalOrder(matched);
}

/** True when a feature without capabilities is an ordinary content page (see STANDARD_PAGE_TERMS). */
function isStandardPage(feature: string): boolean {
  return containsTerm(feature, STANDARD_PAGE_TERMS) && !containsTerm(feature, CUSTOM_FUNCTIONALITY_TERMS);
}

/**
 * Normalize the brief's free-text features. A feature may map to several capabilities; a feature
 * without capabilities is either a standard content page (`standardPage: true`, built by
 * core-development) or kept with `custom: true` so a bespoke workflow can be generated for it.
 * Duplicates (same text after normalization: case, diacritics, whitespace) are dropped, keeping
 * the first occurrence.
 */
export function normalizeFeatures(features: string[]): NormalizedFeature[] {
  const seen = new Set<string>();
  const result: NormalizedFeature[] = [];
  for (const raw of features) {
    const source = raw.trim();
    const key = normalizeText(source);
    if (seen.has(key)) continue;
    seen.add(key);
    const capabilities = matchCapabilities(source);
    const standardPage = capabilities.length === 0 && isStandardPage(source);
    result.push({ source, capabilities, standardPage, custom: capabilities.length === 0 && !standardPage });
  }
  return result;
}

/** All capabilities across features, deduplicated, in CAPABILITIES order. */
export function collectCapabilities(features: NormalizedFeature[]): Capability[] {
  return canonicalOrder(features.flatMap((feature) => feature.capabilities));
}
