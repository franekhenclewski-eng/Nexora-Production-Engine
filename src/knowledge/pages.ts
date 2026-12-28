/**
 * What the engine knows about pages: the subjects with their names, the pages that a kind of site usually has, the blocks that
 * a capability cannot do without, and the addresses that nobody may use (ADR-0009).
 */
import { slugify } from "./identifiers.js";
import type { BlockKind, Capability, FieldType, FormPurpose, NavigationPlace, PageType, ProjectType } from "./vocabulary.js";

/** The languages that the names below exist in. A page of another language takes the English address and has no title yet. */
export const NAMED_LANGUAGES = ["pl", "en", "de"] as const;
type NamedLanguage = (typeof NAMED_LANGUAGES)[number];

interface Topic {
  names: Readonly<Record<NamedLanguage, string>>;
  /** Addresses that slugify would not give; the others are the slug of the name. */
  address?: Partial<Record<NamedLanguage, string>>;
  /** What a feature is called that names this page, as normalized terms (see normalizeText); none when only a function brings it. */
  terms?: readonly string[];
  /** The Polish forms of these terms after a refusal ("Bez cennika"), as far as they differ. */
  refused?: readonly string[];
  /** Other than "content" and "primary". */
  type?: PageType;
  navigation?: NavigationPlace;
}

/** The subjects of pages and blocks. Order means nothing here: the order of the pages is that of the features. */
export const TOPICS = {
  home: { names: { pl: "Strona główna", en: "Home", de: "Startseite" }, terms: ["home", "homepage", "start page", "front page", "main page", "strona glowna", "strona startowa", "startseite"], type: "home", navigation: "none" },
  about: { names: { pl: "O nas", en: "About us", de: "Über uns" }, address: { de: "ueber-uns" }, terms: ["about", "about us", "who we are", "our story", "o nas", "o firmie", "uber uns"] },
  // Somebody who works alone is no "we".
  "about-me": { names: { pl: "O mnie", en: "About me", de: "Über mich" }, address: { de: "ueber-mich" }, terms: ["about me", "my story", "o mnie", "uber mich"] },
  offer: { names: { pl: "Oferta", en: "Offer", de: "Angebot" }, terms: ["offer", "oferta", "angebot"], refused: ["oferty"] },
  services: { names: { pl: "Usługi", en: "Services", de: "Leistungen" }, terms: ["services", "what we do", "uslugi", "zakres uslug", "leistungen"], refused: ["uslug"] },
  prices: { names: { pl: "Cennik", en: "Prices", de: "Preise" }, terms: ["pricing", "prices", "price list", "cennik", "ceny", "preise", "preisliste"], refused: ["cennika", "cen"] },
  menu: { names: { pl: "Menu", en: "Menu", de: "Speisekarte" }, terms: ["menu", "karta dan", "speisekarte"], refused: ["karty dan"] },
  "service-area": { names: { pl: "Obszar działania", en: "Areas we cover", de: "Einsatzgebiet" }, terms: ["service area", "areas we cover", "obszar dzialania", "einsatzgebiet"] },
  team: { names: { pl: "Zespół", en: "Team", de: "Team" }, terms: ["team", "staff", "our people", "zespol", "kadra", "personel"], refused: ["zespolu", "kadry", "personelu"] },
  history: { names: { pl: "Historia", en: "History", de: "Geschichte" }, terms: ["history", "historia", "geschichte"], refused: ["historii"] },
  portfolio: { names: { pl: "Realizacje", en: "Our work", de: "Referenzen" }, terms: ["portfolio", "our work", "projects", "realizacje", "referenzen"], refused: ["realizacji"] },
  reviews: { names: { pl: "Opinie", en: "Reviews", de: "Bewertungen" }, terms: ["reviews", "testimonials", "opinie", "opinie klientow", "referencje", "bewertungen"], refused: ["opinii", "opinii klientow", "referencji"] },
  partners: { names: { pl: "Partnerzy", en: "Partners", de: "Partner" }, terms: ["partners", "partnerzy", "partner"], refused: ["partnerow"] },
  sponsors: { names: { pl: "Sponsorzy", en: "Sponsors", de: "Sponsoren" }, terms: ["sponsors", "sponsorzy", "sponsoren"], refused: ["sponsorow"] },
  certificates: { names: { pl: "Certyfikaty", en: "Certificates", de: "Zertifikate" }, terms: ["certificates", "certifications", "certyfikaty", "zertifikate"], refused: ["certyfikatow"] },
  careers: { names: { pl: "Kariera", en: "Careers", de: "Karriere" }, terms: ["careers", "career", "jobs", "job vacancies", "job offers", "oferty pracy", "kariera", "praca", "karriere"], refused: ["kariery"] },
  faq: { names: { pl: "Najczęstsze pytania", en: "Questions and answers", de: "Häufige Fragen" }, address: { en: "faq", de: "haeufige-fragen" }, terms: ["faq", "faqs", "frequently asked questions", "questions", "questions and answers", "najczestsze pytania", "czeste pytania", "pytania i odpowiedzi", "haufige fragen"], refused: ["najczestszych pytan", "czestych pytan", "pytan i odpowiedzi"] },
  events: { names: { pl: "Wydarzenia", en: "Events", de: "Veranstaltungen" }, terms: ["events", "events calendar", "event calendar", "wydarzenia", "kalendarz wydarzen", "veranstaltungen"], refused: ["wydarzen", "kalendarza wydarzen"] },
  programme: { names: { pl: "Program", en: "Programme", de: "Programm" }, terms: ["programme", "program", "agenda", "conference program", "event program", "program konferencji", "program wydarzenia", "programm"], refused: ["programu", "agendy"] },
  speakers: { names: { pl: "Prelegenci", en: "Speakers", de: "Vortragende" }, terms: ["speakers", "prelegenci", "mowcy", "vortragende"], refused: ["prelegentow", "mowcow"] },
  "delivery-and-returns": { names: { pl: "Dostawa i zwroty", en: "Delivery and returns", de: "Versand und Rückgabe" }, address: { de: "versand-und-rueckgabe" }, terms: ["shipping and returns", "delivery and returns", "dostawa i zwroty", "versand und ruckgabe"], refused: ["dostawy i zwrotow"] },
  // Each by itself as well: a page about the delivery must not promise returns.
  delivery: { names: { pl: "Dostawa", en: "Delivery", de: "Versand" }, terms: ["delivery", "delivery information", "delivery costs", "shipping", "shipping information", "shipping costs", "dostawa", "koszty dostawy", "warunki dostawy", "informacje o dostawie", "versand", "versandkosten"], refused: ["kosztow dostawy"] },
  returns: { names: { pl: "Zwroty", en: "Returns", de: "Rückgabe" }, address: { de: "rueckgabe" }, terms: ["returns", "return policy", "returns policy", "refunds", "refund policy", "zwroty", "zwroty i reklamacje", "reklamacje i zwroty", "polityka zwrotow", "ruckgabe"], refused: ["zwrotow", "zwrotow i reklamacji", "polityki zwrotow"] },
  news: { names: { pl: "Aktualności", en: "News", de: "Neuigkeiten" }, type: "collection" },
  blog: { names: { pl: "Blog", en: "Blog", de: "Blog" }, type: "collection" },
  gallery: { names: { pl: "Galeria", en: "Gallery", de: "Galerie" } },
  downloads: { names: { pl: "Do pobrania", en: "Downloads", de: "Downloads" } },
  booking: { names: { pl: "Rezerwacja", en: "Booking", de: "Buchung" }, type: "function" },
  donations: { names: { pl: "Wesprzyj nas", en: "Donate", de: "Spenden" }, type: "function" },
  shop: { names: { pl: "Sklep", en: "Shop", de: "Shop" }, type: "collection" },
  contact: {
    names: { pl: "Kontakt", en: "Contact", de: "Kontakt" },
    // What stands beside contact data, such as the hours and the way there, is in page-wording.ts.
    terms: ["contact", "contact us", "kontakt"],
    refused: ["kontaktu"],
  },
  payment: { names: { pl: "Płatność", en: "Payment", de: "Zahlung" }, type: "function" },
  "payment-result": { names: { pl: "Wynik płatności", en: "Payment result", de: "Zahlungsergebnis" }, type: "function", navigation: "none" },
  cart: { names: { pl: "Koszyk", en: "Basket", de: "Warenkorb" }, type: "function", navigation: "none" },
  checkout: { names: { pl: "Zamówienie", en: "Checkout", de: "Kasse" }, type: "function", navigation: "none" },
  "sign-in": { names: { pl: "Logowanie", en: "Sign in", de: "Anmelden" }, type: "function", navigation: "none" },
  account: { names: { pl: "Moje konto", en: "My account", de: "Mein Konto" }, type: "function", navigation: "none" },
  search: { names: { pl: "Wyniki wyszukiwania", en: "Search results", de: "Suchergebnisse" }, address: { pl: "szukaj", en: "search", de: "suche" }, type: "function", navigation: "none" },
  "site-map": { names: { pl: "Mapa strony", en: "Site map", de: "Seitenplan" }, terms: ["site map", "sitemap", "mapa strony", "mapa witryny", "seitenplan"], refused: ["mapy strony", "mapy witryny"], navigation: "footer" },
  privacy: { names: { pl: "Polityka prywatności", en: "Privacy policy", de: "Datenschutz" }, terms: ["privacy", "privacy policy", "privacy notice", "polityka prywatnosci", "datenschutz", "datenschutzerklarung"], refused: ["polityki prywatnosci"], type: "legal", navigation: "footer" },
  terms: { names: { pl: "Regulamin", en: "Terms and conditions", de: "AGB" }, address: { en: "terms" }, terms: ["terms", "terms and conditions", "terms & conditions", "terms of service", "terms of use", "regulamin", "regulamin sklepu", "agb"], refused: ["regulaminu"], type: "legal", navigation: "footer" },
  "cookie-policy": { names: { pl: "Polityka cookies", en: "Cookie policy", de: "Cookie-Richtlinie" }, terms: ["cookie policy", "cookies policy", "polityka cookies", "polityka plikow cookies", "cookie richtlinie"], refused: ["polityki cookies"], type: "legal", navigation: "footer" },
  "legal-notice": { names: { pl: "Informacje prawne", en: "Legal notice", de: "Impressum" }, terms: ["legal notice", "imprint", "impressum", "nota prawna", "informacje prawne"], refused: ["noty prawnej", "informacji prawnych"], type: "legal", navigation: "footer" },
  "accessibility-statement": {
    names: { pl: "Deklaracja dostępności", en: "Accessibility statement", de: "Barrierefreiheit" },
    terms: ["accessibility statement", "deklaracja dostepnosci", "barrierefreiheit", "erklarung zur barrierefreiheit"],
    refused: ["deklaracji dostepnosci"],
    type: "legal",
    navigation: "footer",
  },
  // Subjects of blocks, never of a page.
  "contact-form": { names: { pl: "Formularz kontaktowy", en: "Contact form", de: "Kontaktformular" } },
  map: { names: { pl: "Jak dojechać", en: "How to find us", de: "Anfahrt" } },
  newsletter: { names: { pl: "Newsletter", en: "Newsletter", de: "Newsletter" } },
  "guest-password": { names: { pl: "Hasło dla gości", en: "Password for guests", de: "Passwort für Gäste" } },
} as const satisfies Readonly<Record<string, Topic>>;
export type TopicId = keyof typeof TOPICS;

export const topicOf = (id: TopicId): Topic => TOPICS[id];
export const TOPIC_IDS = Object.keys(TOPICS) as TopicId[];

const named = (locale: string): NamedLanguage | undefined => NAMED_LANGUAGES.find((language) => language === locale.split("-")[0]);
export const topicTitle = (id: TopicId, locale: string): string | null => {
  const language = named(locale);
  return language === undefined ? null : topicOf(id).names[language];
};
const addressIn = (id: TopicId, language: NamedLanguage): string => topicOf(id).address?.[language] ?? slugify(topicOf(id).names[language]);
export const topicPath = (id: TopicId, locale: string): string => (id === "home" ? "" : addressIn(id, named(locale) ?? "en"));
export const topicPlace = (id: TopicId): { type: PageType; navigation: NavigationPlace } => ({ type: topicOf(id).type ?? "content", navigation: topicOf(id).navigation ?? "primary" });

/** The blocks without which a capability is not delivered. The rules of the kinds of selling (P9) may ask for fewer. */
export const CAPABILITY_BLOCKS: Readonly<Record<Capability, readonly BlockKind[]>> = {
  "contact-form": ["form"],
  "e-commerce": ["products", "product", "cart", "checkout"],
  payments: ["payment", "result"],
  blog: ["entries", "entry"],
  cms: ["editing"],
  booking: ["booking"],
  newsletter: ["form"],
  multilingual: ["languages"],
  "user-accounts": ["sign-in", "account"],
  search: ["search"],
  analytics: ["analytics"],
  gallery: ["gallery"],
  maps: ["map"],
  "live-chat": ["live-chat"],
  "file-downloads": ["downloads"],
};

/** The dependencies without which the blocks of a capability do not work, as far as the plan has them. */
export const CAPABILITY_NEEDS: Readonly<Record<Capability, readonly string[]>> = {
  "contact-form": ["form-email-delivery"],
  "e-commerce": ["commerce-platform-account"],
  payments: ["payment-provider-account"],
  blog: ["cms-access"],
  cms: ["cms-access"],
  booking: ["booking-provider"],
  newsletter: ["newsletter-provider"],
  multilingual: [],
  "user-accounts": ["auth-provider", "database"],
  search: [],
  analytics: ["analytics-account"],
  gallery: [],
  maps: ["maps-api-key"],
  "live-chat": ["live-chat-provider"],
  "file-downloads": [],
};

/** The dependency for which the site has its privacy page (detectDependencies). */
export const LEGAL_DEPENDENCY = "legal-documents";

/** Kinds without a heading of their own: a page of an entry has that of the entry, and the last four stand on every page. */
export const UNTITLED_BLOCKS: readonly BlockKind[] = ["entry", "product", "live-chat", "analytics", "editing", "languages"];
/** Kinds that show a form of `site.forms`. */
export const FORM_BLOCKS: readonly BlockKind[] = ["form", "checkout"];

/** The least that a form of a purpose asks for. The client approves it in the report. */
export const FORM_FIELDS: Readonly<Record<Extract<FormPurpose, "enquiry" | "sign-up" | "order">, readonly { id: string; type: FieldType; required: boolean }[]>> = {
  enquiry: [
    { id: "name", type: "text", required: true },
    { id: "email", type: "email", required: true },
    { id: "message", type: "textarea", required: true },
  ],
  "sign-up": [
    { id: "email", type: "email", required: true },
    { id: "consent", type: "checkbox", required: true },
  ],
  // Not every order is sent somewhere, and the brief does not say how: so the address may stay empty.
  order: [
    { id: "name", type: "text", required: true },
    { id: "email", type: "email", required: true },
    { id: "delivery-address", type: "textarea", required: false },
  ],
};

const ABOUT = ["about", "about-me"] as const;
/** The pages a kind of site usually has beside those of its functions; each with the subjects that already say it. */
export const USUAL_PAGES: Readonly<Record<ProjectType, readonly (readonly [TopicId, ...TopicId[]])[]>> = {
  "landing-page": [],
  "marketing-site": [[...ABOUT, "history", "team"], ["contact"]],
  portfolio: [ABOUT, ["contact"]],
  "blog-content": [ABOUT, ["contact"]],
  "e-commerce": [ABOUT, ["delivery", "delivery-and-returns"], ["returns", "delivery-and-returns"], ["contact"]],
  "web-application": [ABOUT, ["contact"]],
  modernization: [[...ABOUT, "history", "team"], ["contact"]],
};

/** First words of an address that a framework, the harness or the host uses. */
export const RESERVED_PATHS: readonly string[] = ["404", "500", "api", "assets", "favicon", "index", "on-request", "robots", "sitemap"];
/** Ids that the frame of every page uses, so no block may have them: the link past the navigation leads to "main". */
export const RESERVED_IDS: readonly string[] = ["main"];
/** The id of the page of one entry, from that of its list. */
export const entryId = (list: string): string => `${list}-entry`;
const TOPIC_WORDS = new Set<string>([
  ...RESERVED_PATHS,
  ...RESERVED_IDS,
  ...TOPIC_IDS,
  ...TOPIC_IDS.flatMap((id) => NAMED_LANGUAGES.map((language) => addressIn(id, language))),
  ...TOPIC_IDS.filter((id) => topicPlace(id).type === "collection").map(entryId),
]);
/** The start pages of the further languages ("/en/") stand beside the pages of the first one. */
export const languagePrefixes = (locales: readonly string[]): string[] => locales.slice(1).map((locale) => locale.toLowerCase());
/** Whether a title may not give this word: it belongs to a known subject in some language, or is reserved. */
export const isTakenWord = (word: string, locales: readonly string[]): boolean => TOPIC_WORDS.has(word) || languagePrefixes(locales).includes(word);

/** Most top-level entries the header shows; the footer names every one (ADR-0009, confirmed on a phone in P10). */
export const MAX_HEADER_ENTRIES = 7;
/** Most page versions of a site: pages times languages, without the entries (193). */
export const MAX_PAGE_VERSIONS = 500;
/** The page versions that count for that limit; entries are content. */
export const pageVersions = ({ pages }: { pages: readonly { type: PageType; versions: readonly unknown[] }[] }): number =>
  pages.reduce((sum, { type, versions }) => sum + (type === "entry" ? 0 : versions.length), 0);
/** Most characters of a client's wording that is taken as a title. */
export const MAX_TITLE_LENGTH = 60;
