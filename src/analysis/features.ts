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

function cachedTerm(term: string): RegExp {
  let pattern = termCache.get(term);
  if (!pattern) {
    pattern = compileTerm(term);
    termCache.set(term, pattern);
  }
  return pattern;
}

/** True when normalized `text` contains any keyword (see compileTerm for the notation). */
export function containsTerm(text: string, terms: readonly string[]): boolean {
  const normalized = normalizeText(text);
  return terms.some((term) => cachedTerm(term).test(normalized));
}

/** Normalized `text` with every occurrence of the keywords replaced by a space. */
function removeTerms(text: string, terms: readonly string[]): string {
  return terms.reduce(
    (result, term) => result.replace(new RegExp(cachedTerm(term).source, "g"), " "),
    normalizeText(text),
  );
}

/**
 * English booking imperatives ("Book a table", "Book now"). "Book" is also a noun ("Our new book now
 * available", "Buy a book a month", "Book your copy today"), so they count only as an imperative
 * (see booksImperatively).
 */
const BOOK_IMPERATIVES = ["book a", "book an", "book online", "book now", "book your"] as const;

/** Donation wording: payments, unless only a bank account number for transfers is shown. */
const DONATION_TERMS = ["donat*", "darowizn*", "wplat*", "zbiork*"] as const;

/**
 * Keyword dictionary (English + Polish, normalized) per canonical capability.
 * Polish entries are mostly stems because of inflection ("koszyk", "koszyka", "koszykiem").
 * Ambiguous words that need context are handled in matchCapabilities: bare "shop"/"store"/"sklep"
 * (SHOP_WORDS), ordering/selling verbs (ORDERING_TERMS, SELL_VERBS), "sign up"/"registration"/
 * "membership" (SIGN_UP_TERMS, MEMBERSHIP_TERMS), paid subscriptions (SUBSCRIPTION_TERMS), quote
 * requests (QUOTE_TERMS) and generic forms (FORM_TERMS). Negated wording ("No online payments",
 * "Bez logowania") is removed first (see prepareFeature).
 */
export const CAPABILITY_KEYWORDS: Readonly<Record<Capability, readonly string[]>> = {
  "contact-form": [
    "contact*",
    "inquir*",
    "enquir*",
    "quote request",
    // Quote phrases only: a bare "quote" is also a testimonial ("Customer quotes"). Polish "wycena"
    // and "zapytanie" are QUOTE_TERMS (generic-form fallback), so "Kalkulator wyceny" stays custom.
    "get a quote",
    "request a quote",
    "free quote",
    "quote form*",
    "ask for a quote",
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
    // No bare "pay": "Pay parking near the venue" and "Equal pay policy" take no payments.
    "pay online",
    "pay by card",
    "pay now",
    "pay for",
    "pay with",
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
    // Gift vouchers/cards are sold online. No bare "ticket*"/"bilet*": "Support tickets" is not a sale.
    "voucher*",
    "gift card*",
    "karta podarunkow*",
    "karty podarunkow*",
    "karte podarunkow*",
    "kart podarunkow*",
    "bon podarunkow*",
    "bony podarunkow*",
    "bonu podarunkow*",
    "bonow podarunkow*",
    // Recurring billing. Polish "subskrypcja"/"abonament" are handled by SUBSCRIPTION_TERMS.
    "billing",
    "recurring payment*",
    "monthly subscription*",
    "subscription box*",
    "box subscription*",
    "paid subscription*",
    "subscription billing",
    "subscription payment*",
    // Donations are payments: they need a payment provider, a merchant account and webhooks
    // (unless only a bank account number for transfers is shown, see BANK_TERMS).
    ...DONATION_TERMS,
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
    // Imperatives (see BOOK_IMPERATIVES). "book shop" is not booking; e-books are joined to "ebook".
    ...BOOK_IMPERATIVES,
    "zarezerwuj*",
    "rezerwuj*",
    // Phrases only: a bare "umow" is also the genitive plural of "umowa" ("Wzory umów").
    "umow sie",
    "umow wizyt*",
    "umow termin*",
    "umow konsultac*",
    "umow spotkani*",
    "umow przeglad*",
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
    // No bare "subskrypc*": a Polish "subskrypcja" is usually a paid subscription (SUBSCRIPTION_TERMS).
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
    "client portal*",
    "patient portal*",
    "customer dashboard*",
    "portal klienta",
    "portal pacjenta",
    "strefa pacjenta",
    "wyniki badan online",
    "logowan*",
    "zaloguj*",
    // "account"/"konto" may also be a bank account (see BANK_TERMS).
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
    "dojecha*",
    "directions",
    "find us",
    "getting here",
    "how to get here",
    "gdzie nas znalezc",
  ],
  // No "chat*" stem: it matches Polish "chata" (cabin) and "chateau". AI chatbots stay custom.
  "live-chat": ["live chat", "chat", "chatbot*", "chat widget*", "czat*"],
  // The imperative "pobierz*" is DOWNLOAD_VERBS ("Pobierz aplikację" is an app, not a download).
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
 * Selling or ordering online without a shop word ("Order online", "Sprzedaż biletów", "Zamawianie
 * jedzenia z dostawą"): e-commerce. Order/ticket tracking and service booking are excluded (see
 * ordersOnline), so "Online order tracking" and "Zamów wizytę online" are not commerce.
 */
const ORDERING_TERMS = [
  "online order*",
  "order online",
  "food order*",
  "zamow online",
  "zamowienia online",
  "zamowienie online",
  "zamowien online",
  "zamawianie online",
  "zamawianie jedzenia",
  "sell tickets",
  "ticket sale*",
  "buy tickets",
  "online tickets",
  "sprzedaz biletow",
  "bilety online",
  // Pre-orders and product orders are sales even without "online".
  "pre order*",
  "preorder*",
  "order a cake",
  "order cakes",
  "cake order*",
  "catering order*",
  "zamow tort*",
  "zamowienia tortow",
  "zamow catering*",
  "zamowienia cateringu",
  "zamowienie cateringu",
] as const;
/** Selling/ordering verbs that mean e-commerce together with ONLINE_CONTEXT. Word forms, no "kup*" ("kupony"). */
const SELL_VERBS = [
  "order",
  "orders",
  "ordering",
  "pre order*",
  "preorder*",
  "zamow*",
  "zamawia*",
  "sell",
  "selling",
  "sells",
  "sprzeda*",
  "buy",
  "buying",
  "purchas*",
  "kup",
  "kupic",
  "kupuj*",
  "zakup*",
] as const;
const ONLINE_CONTEXT = [
  "online",
  "internet*",
  "przez strone",
  "na stronie",
  "via the website",
  "on the website",
  "on our website",
  "through the website",
] as const;
/** Ordering wording after the sale (order tracking and history): never a sale itself. */
const POST_SALE_ORDER_CONTEXT = ["track*", "sledz*", "status*", "histor*"] as const;
/**
 * What is ordered is not a product: booked services, quotes, callbacks and contact requests ("Zamów
 * wizytę online", "Zamów wycenę online", "Zamów oddzwonienie przez stronę").
 */
const NON_SALE_ORDER_CONTEXT = [
  "consult*",
  "konsultac*",
  "appointment*",
  "wizyt*",
  "visit",
  "visits",
  "session*",
  "sesj*",
  "spotkan*",
  "meeting*",
  "wycen*",
  "quote*",
  "valuation*",
  "oddzwon*",
  "callback*",
  "call back",
  "kontakt*",
  "contact*",
  "rozmow*",
] as const;
/**
 * Context that keeps a bare ordering/selling verb + "online" from meaning a shop (the explicit
 * ORDERING_TERMS still count): free samples and catalogues, property sales and classifieds ("Oferty
 * sprzedaży mieszkań na stronie", "Ogłoszenia - kupię sprzedam online"), and a booked date
 * ("Zamów termin online").
 */
const NON_SHOP_VERB_CONTEXT = [
  "probk*",
  "sample*",
  "katalog*",
  "catalog*",
  "catalogue*",
  "mieszka*",
  "nieruchomo*",
  "house",
  "houses",
  "your home",
  "apartment*",
  "property",
  "properties",
  "real estate",
  "ogloszen*",
  "classified*",
  "termin*",
  // The visitor sells to the client (car or house buyers): not the client's shop.
  "sell your",
  "sprzedaj swoj*",
  "sprzedaj nam",
] as const;
/** At most this many words between an ordering/selling verb and its ONLINE_CONTEXT ("Kup karnet online"). */
const ORDER_VERB_REACH = 3;

/**
 * Polish "subskrypcja"/"abonament"/"prenumerata" are usually paid subscriptions (payments); with
 * e-mail context ("Subskrypcja newslettera", "Email subscription") a subscription is a newsletter.
 * A subscription price list ("Cennik abonamentów") is a standard page.
 */
const SUBSCRIPTION_TERMS = ["subskrypc*", "abonament*", "prenumerat*"] as const;
const MAIL_SUBSCRIPTION_TERMS = [...SUBSCRIPTION_TERMS, "subscription*", "subscribe*"] as const;
const MAIL_CONTEXT = [
  "newsletter*",
  "e mail*",
  "email*",
  "mail*",
  "mailing*",
  "powiadomien*",
  "notification*",
  "wiadomosc*",
] as const;
/** Price-list wording ("Membership plans", "Cennik abonamentów"): a standard page, not accounts or payments. */
const PRICE_LIST_TERMS = ["plan", "plans", "pricing", "price*", "cennik*", "ceny", "cena", "fee", "fees"] as const;

/** Online-payment wording that keeps payments next to bank-transfer or on-site payment wording. */
const ONLINE_PAYMENT_TERMS = [
  "online",
  "internet*",
  "blik",
  "payu",
  "przelewy24",
  "stripe",
  "paypal",
  "tpay",
  "card*",
  "kart*",
  "checkout*",
] as const;

/**
 * Bank-transfer context: "Numer konta do darowizn" or "Bank account details" show a bank account
 * number on a page; neither the "konto"/"account" (user accounts) nor the donation (payments) needs
 * an online integration.
 */
const BANK_TERMS = [
  "bank*",
  "numer konta",
  "nr konta",
  "przelew",
  "przelewu",
  "przelewem",
  "przelewow",
  "bank transfer*",
  "wire transfer*",
  "numer rachunku",
  "nr rachunku",
  "rachunek bankow*",
  "rachunku bankow*",
  "iban",
  "swift",
] as const;
/** The user-accounts keywords that also name a bank account. */
const ACCOUNT_WORDS = ["account", "konto*", "konta"] as const;
/** Wording that makes "konto"/"account" a user account even next to bank context. */
const USER_ACCOUNT_CONTEXT = [
  "konto klienta",
  "konta klienta",
  "konto uzytkownika",
  "konta uzytkownika",
  "zaloz konto",
  "zalozenie konta",
  "zakladanie konta",
  "rejestracja konta",
  "create an account",
  "create account*",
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
/**
 * Classes, lessons and patients turn a sign-up into booking ("Sign up for classes", "Rejestracja
 * pacjentów online"), like "zapisy na zajęcia". Whole words "class"/"classes" ("classic" is not a
 * class); no "trial" ("Free trial signup" is a SaaS account).
 */
const BOOKING_SIGN_UP_CONTEXT = [
  "class",
  "classes",
  "lesson*",
  "zajeci*",
  "zajec",
  "lekcj*",
  "pacjent*",
  "patient*",
] as const;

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
 * Course registration is a registration form like a workshop ("Rejestracja na kurs"), but an online
 * course (e-learning) needs accounts.
 */
const COURSE_TERMS = ["course", "courses", "kurs", "kursy", "kursu", "kursow"] as const;
const ONLINE_COURSE_TERMS = [
  "online course*",
  "kurs online",
  "kursy online",
  "kursow online",
  "e learning",
  "elearning",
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

/**
 * Polish quote requests ("Wycena naprawy", "Wynajem sali - zapytanie"): a form, but only through the
 * generic-form fallback, so a price calculator ("Kalkulator wyceny remontu") stays custom.
 */
const QUOTE_TERMS = ["wycen*", "zapytani*", "zapytaj*"] as const;

/** Contact details shown on a page (address, phone, e-mail) — a standard page unless a form is meant. */
const CONTACT_DETAILS_TERMS = [
  "contact details",
  "contact detail",
  "contact information",
  "contact info",
  "contact data",
  "dane kontaktow*",
  "dane adresow*",
  "phone*",
  "telefon*",
  "numer telefonu",
  "kontakt telefoniczny",
] as const;
/** "Contact lenses" / "Soczewki kontaktowe" are an optician's products, not a contact form. */
const LENS_TERMS = ["lens", "lenses", "soczewk*"] as const;

/** Social-media links ("Find us on Facebook") are a standard page, not the maps capability. */
const SOCIAL_TERMS = [
  "facebook",
  "instagram",
  "linkedin",
  "tiktok",
  "youtube",
  "twitter",
  "pinterest",
  "social*",
  "socjal*",
] as const;

/** An HTML sitemap page ("Site map", "Mapa strony") is a standard page, not the maps capability. */
const SITEMAP_TERMS = ["site map*", "sitemap*", "mapa strony", "mapy strony", "mapa witryny", "mapy witryny"] as const;

/**
 * AI wording: an "AI chatbot" is a bespoke AI service, not a live chat staffed by the client. No
 * bare "assistant": "Chat with a sales assistant" is a live chat.
 */
const AI_CONTEXT = [
  "ai",
  "gpt*",
  "chatgpt",
  "llm*",
  "openai",
  "sztuczn*",
  "virtual assistant*",
  "wirtualn* asystent*",
] as const;

/**
 * A translation agency's own offer ("Translation services", "Certified translations offer"), not
 * translated site versions ("Website translation of all service pages").
 */
const TRANSLATION_SERVICE_CONTEXT = [
  "translation service*",
  "translations service*",
  "translation offer*",
  "translations offer*",
  "translation agenc*",
  "certified",
  "sworn",
  "tlumacz*",
] as const;
/** SEO wording ("Visible in Google search") is not on-site search unless ON_SITE_SEARCH_TERMS say so. */
const SEO_TERMS = ["google", "bing", "search engine*", "seo", "pozycjonowan*"] as const;
const ON_SITE_SEARCH_TERMS = [
  "site search",
  "product search",
  "search bar*",
  "search box*",
  "search field*",
  "wyszukiwarka produkt*",
  "wyszukiwanie produkt*",
  "na stronie",
  "on the site",
  "on site",
  "product*",
  "produkt*",
] as const;

/** Polish download imperative ("Pobierz e-booka"); not with app wording ("Pobierz aplikację"). */
const DOWNLOAD_VERBS = ["pobierz*"] as const;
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
  "membership plan*",
  "membership price*",
  "membership pricing",
  "membership fee*",
  "contact lens*",
  "soczewk*",
  "service area*",
  "areas we cover",
  "obszar dzialania",
  "wizytowk*",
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
  "lawyer*",
  "attorney*",
  "solicitor*",
  "barrister*",
  "advocate*",
  "notar*",
  "prawnik*",
  "prawnicy",
  "adwokat*",
  "radca prawn*",
  "radcy prawn*",
  "radcow prawn*",
  "bio",
  "bios",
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
  "plan lekcji",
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
  // Shipping / returns (no bare "dostaw*" stem: "Śledzenie dostawy" is a functional feature)
  "returns",
  "return policy",
  "refund*",
  "shipping",
  "delivery information",
  "delivery info",
  "zwrot*",
  "reklamacj*",
  "informacje o dostawie",
  "warunki dostawy",
  "koszty dostawy",
  "strefy dostawy",
  // Payment information: bank account number, payment on site
  "numer konta",
  "nr konta",
  "numer rachunku",
  "nr rachunku",
  "rachunek bankow*",
  "rachunku bankow*",
  "konto bankow*",
  "konta bankow*",
  "dane do przelewu",
  "bank account*",
  "bank details",
  "account number*",
  "iban",
  "przelew",
  "przelewem",
  "bank transfer*",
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
  "rodo",
  "gdpr",
  "klauzul*",
  "documentation",
  "dokumentacj*",
  "social medi*",
  "find us on",
  // A list of retailers or stockists ("Where to buy - online retailers"), not a shop.
  "where to buy",
  "stockist*",
  "gdzie kupic",
  ...SITEMAP_TERMS,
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
  "mobile application*",
  "web application*",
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

/**
 * Capability-related keyword groups. A negation ("No online payments", "Bez logowania") is only
 * applied when the negated words name one of them, and it never reaches past a different group
 * ("Rezerwacja online bez logowania" keeps the booking).
 */
const NEGATABLE_GROUPS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ...CAPABILITIES.map((capability) => [capability, CAPABILITY_KEYWORDS[capability]] as const),
  ["e-commerce", [...SHOP_WORDS, ...ORDERING_TERMS, ...SELL_VERBS]],
  ["payments", SUBSCRIPTION_TERMS],
  ["user-accounts", [...SIGN_UP_TERMS, ...MEMBERSHIP_TERMS]],
  ["contact-form", [...FORM_TERMS, ...QUOTE_TERMS]],
  ["file-downloads", DOWNLOAD_VERBS],
];

function termGroups(text: string): Set<string> {
  return new Set(NEGATABLE_GROUPS.filter(([, terms]) => containsTerm(text, terms)).map(([group]) => group));
}

/** Words (normalized) that negate the capability wording after them. */
const NEGATORS = new Set([
  "no",
  "not",
  "without",
  "bez",
  "brak",
  "nie",
  "zadnych",
  "zadnego",
  "zadnej",
  "zadna",
  "zadne",
  "zaden",
]);
/** Words that end a negation's scope ("No shop, only a catalogue", "Nie tylko sklep"). */
const NEGATION_BREAKS = new Set([
  "but",
  "ale",
  "lecz",
  "only",
  "tylko",
  "jedynie",
  "just",
  "except",
  "oprocz",
  "poza",
  "however",
  "natomiast",
]);
/** List connectors: a negation keeps going over them ("No shop or payments", "Bez sklepu i płatności"). */
const LIST_CONNECTORS = new Set(["or", "nor", "and", "lub", "albo", "ani", "i", "oraz", "czy"]);
/** At most this many words after a negator are negated. */
const NEGATION_SCOPE = 5;
/**
 * The negated capability wording must begin within this many words after the negator: "Bez
 * płatności online" and "Nie potrzebujemy rezerwacji" negate, but in "No setup fee for user
 * accounts" the negator belongs to "fee", not to the accounts.
 */
const NEGATION_REACH = 2;
/**
 * Prepositions that introduce the complement of a negated non-capability word ("No fee for online
 * booking", "Bez prowizji za płatności online", "Brak kolejek dzięki rezerwacji online"): the
 * negation stops there, so the capability after them is kept.
 */
const COMPLEMENT_PREPOSITIONS = new Set(["for", "on", "with", "of", "za", "przy", "dzieki", "z", "na"]);
/** Polish negators that govern the genitive ("bez logowania", "brak sklepu"). */
const GENITIVE_NEGATORS = new Set(["bez", "brak"]);
/** Nominative "-cja"/"-cje" nouns ("rezerwacja", "rejestracje"); their genitive ends in "-cji". */
const NOMINATIVE_CJA = /cj[ae]$/;
/**
 * Negator + next word pairs that are not negations of what follows: "No more queues with online
 * booking", "Nie przegap nowości z bloga" (do not miss), "No-show deposits" (a noun).
 */
function isFalseNegation(word: string, next: string): boolean {
  if (word === "no") return /^(?:shows?|more)$/.test(next);
  if (word === "nie") return next.startsWith("przegap");
  return false;
}
/** Trailing negation ("Online shop not needed", "Rezerwacje nie są potrzebne"). */
const TRAILING_NEGATION = new RegExp(
  [
    "(?:^|\\s)(?:(?:is|are)\\s+)?",
    "(?:not\\s+(?:needed|required|necessary|wanted|planned)|unnecessary|niepotrzebn\\S*|zbedn\\S*",
    "|nie\\s+(?:jest|sa)\\s+(?:potrzebn|wymagan)\\S*|nie\\s+potrzebujemy|nie\\s+planujemy)(?=\\s|$)",
  ].join(""),
);
/** Clause boundaries in the raw feature text (a negation never crosses them). */
const CLAUSE_BREAK = /[,;:.!?()[\]\n]|\s[-–—]\s/;
/**
 * Payment on site or in cash ("Płatność na miejscu", "Pay in person", "Cash only"): not an online
 * payment, so no payments capability (unless online payment is named as well).
 */
const ON_SITE_PAYMENT = new RegExp(
  [
    "(?<![a-z0-9])(?:(?:platnos|platnic|zaplat|oplat|payment|paying|pay)\\S*(?:\\s+\\S+){0,3}?\\s+",
    "(?:na miejscu|przy odbiorze|w lokalu|on site|onsite|in person|on arrival",
    "|at the (?:venue|door|desk|counter|reception)|gotowk\\S*|cash)",
    "|cash only|only cash|gotowk\\S*)(?![a-z0-9])",
  ].join(""),
  "g",
);

/**
 * End index (inclusive) of the words negated by a negator just before `words[start]`, or -1 when
 * the negation names no capability wording. The capability wording must begin within
 * NEGATION_REACH words of the negator, with no complement preposition before it. The scope ends at
 * NEGATION_SCOPE words, a break word, another negator, a complement preposition, or a word that
 * starts a different capability group without a list connector.
 */
function negationScopeEnd(words: readonly string[], start: number): number {
  const genitive = GENITIVE_NEGATORS.has(words[start - 1] ?? "");
  let groups: Set<string> | undefined;
  let end = -1;
  for (let index = start; index < Math.min(words.length, start + NEGATION_SCOPE); index++) {
    const word = words[index] ?? "";
    if (NEGATION_BREAKS.has(word) || NEGATORS.has(word)) break;
    const current = termGroups(words.slice(start, index + 1).join(" "));
    if (groups) {
      if (COMPLEMENT_PREPOSITIONS.has(word)) break;
      const fresh = [...current].some((group) => !groups?.has(group));
      if (fresh && !LIST_CONNECTORS.has(words[index - 1] ?? "")) break;
      // "Bez logowania i rezerwacja online": a nominative "-cja/-cje" noun is outside "bez"/"brak".
      if (genitive && LIST_CONNECTORS.has(words[index - 1] ?? "") && NOMINATIVE_CJA.test(word)) break;
    } else if (current.size === 0) {
      // Nothing negatable yet: a complement preposition ends the negation ("No fee for ...").
      if (COMPLEMENT_PREPOSITIONS.has(word)) return -1;
      continue;
    } else if (wordingStart(words, start, index) - start > NEGATION_REACH) {
      return -1;
    }
    groups = current;
    end = index;
  }
  return end;
}

/** Start index of the capability wording that ends at `end` (inclusive), not before `start`. */
function wordingStart(words: readonly string[], start: number, end: number): number {
  for (let begin = end; begin >= start; begin--) {
    if (termGroups(words.slice(begin, end + 1).join(" ")).size > 0) return begin;
  }
  return start;
}

/**
 * Start index of the shortest run of words ending at `end` (exclusive) that names capability
 * wording, looking back at most NEGATION_SCOPE words and not past a break word; -1 when none.
 */
function negatedRunStart(words: readonly string[], end: number): number {
  for (let start = end - 1; start >= Math.max(0, end - NEGATION_SCOPE); start--) {
    if (NEGATION_BREAKS.has(words[start] ?? "") || NEGATORS.has(words[start] ?? "")) return -1;
    if (termGroups(words.slice(start, end).join(" ")).size > 0) return start;
  }
  return -1;
}

/**
 * Remove "X not needed" statements from a normalized clause: the shortest capability wording before
 * the phrase, plus earlier items joined by a list connector ("Logowanie i newsletter nie są
 * potrzebne"), so "Contact form where phone is not required" keeps its "contact".
 */
function stripTrailingNegation(clause: string): { text: string; negated: boolean } {
  const match = TRAILING_NEGATION.exec(clause);
  if (!match) return { text: clause, negated: false };
  const before = clause.slice(0, match.index).split(" ").filter(Boolean);
  let start = negatedRunStart(before, before.length);
  if (start < 0) return { text: clause, negated: false };
  while (start >= 2 && LIST_CONNECTORS.has(before[start - 1] ?? "")) {
    const previous = negatedRunStart(before, start - 1);
    if (previous < 0) break;
    start = previous;
  }
  const after = clause.slice(match.index + match[0].length);
  return { text: [...before.slice(0, start), after].join(" ").trim(), negated: true };
}

/** Remove negated capability wording ("no online payments", "bez logowania") from a normalized clause. */
function stripLeadingNegations(clause: string): { text: string; negated: boolean } {
  const words = clause.split(" ").filter(Boolean);
  const kept: string[] = [];
  let negated = false;
  for (let index = 0; index < words.length; index++) {
    const word = words[index] ?? "";
    const negator = NEGATORS.has(word) && !isFalseNegation(word, words[index + 1] ?? "");
    const end = negator ? negationScopeEnd(words, index + 1) : -1;
    if (end < 0) {
      kept.push(word);
      continue;
    }
    negated = true;
    index = end;
  }
  return { text: kept.join(" "), negated };
}

interface PreparedFeature {
  /** Normalized text without negated and on-site payment wording; clauses joined by " | ". */
  text: string;
  /** True when negated capability wording was removed ("No user accounts", "Bez newslettera"). */
  negated: boolean;
  /** True when the feature describes payment on site or in cash (a standard page). */
  onSitePayment: boolean;
}

/**
 * Prepare a feature for keyword matching, per clause (split at punctuation and dashes): normalize,
 * join "e book" into "ebook" (not the "book" of booking), drop payment-on-site wording and drop
 * negated capability wording — the same idea as stripNegatedModernization in classify.ts, but
 * per keyword occurrence, so "Bez płatności online - płatność na miejscu" and "No user accounts"
 * take no capability while "No-show deposits" and "Rezerwacja online bez logowania" keep theirs.
 */
function prepareFeature(feature: string): PreparedFeature {
  let negated = false;
  let onSitePayment = false;
  const clauses: string[] = [];
  for (const raw of feature.split(CLAUSE_BREAK)) {
    let clause = normalizeText(raw)
      .replace(/(?<![a-z0-9])e book/g, "ebook")
      .replace(ON_SITE_PAYMENT, (span) => {
        if (containsTerm(span, ONLINE_PAYMENT_TERMS)) return span;
        onSitePayment = true;
        return " ";
      })
      .replace(/\s+/g, " ")
      .trim();
    // A clause that is only "not needed" ("Rezerwacje online - niepotrzebne") negates the previous one.
    if (clauses.length > 0 && TRAILING_NEGATION.exec(clause)?.index === 0) {
      clause = `${clauses.pop() ?? ""} ${clause}`;
    }
    const trailing = stripTrailingNegation(clause);
    const leading = stripLeadingNegations(trailing.text);
    negated ||= trailing.negated || leading.negated;
    clauses.push(leading.text);
  }
  return { text: clauses.filter((clause) => clause !== "").join(" | "), negated, onSitePayment };
}

const NON_IMPERATIVE_BOOKING = CAPABILITY_KEYWORDS.booking.filter(
  (term) => !(BOOK_IMPERATIVES as readonly string[]).includes(term),
);
/** Book-as-a-noun wording (publishers, authors): "Book your copy", "signed copies of the book". */
const BOOK_NOUN_CONTEXT = [
  "copy",
  "copies",
  "ebook*",
  "author*",
  "publish*",
  "novel*",
  "chapter*",
  "paperback*",
  "hardcover*",
  "ksiazk*",
] as const;
/** Words that may come right before an imperative "book" ("Click to book a table", "You can book online"). */
const BOOK_IMPERATIVE_LEAD = /(?:^|(?:^|\s)(?:to|please|and|or|then|now|here|can|click|tap|easily|simply)\s)book\s/;

/** True when a clause starts (or continues) with a booking imperative ("Book a table", "Click to book now"). */
function booksImperatively(feature: string): boolean {
  if (containsTerm(feature, BOOK_NOUN_CONTEXT)) return false;
  return feature
    .split(" | ")
    .some((clause) => BOOK_IMPERATIVE_LEAD.test(clause) && containsTerm(clause, BOOK_IMPERATIVES));
}

/** True when a bare shop word ("Shop", "store") means selling online in this feature. */
function sellsOnline(feature: string): boolean {
  if (!containsTerm(feature, SHOP_WORDS) || containsTerm(feature, PHYSICAL_SHOP_TERMS)) return false;
  return SHOP_HEAD.test(normalizeText(feature)) || containsTerm(feature, SELLING_TERMS);
}

/** Word indexes (in normalized `text`) where any of the keywords starts. */
function termWordIndexes(text: string, terms: readonly string[]): number[] {
  const indexes: number[] = [];
  for (const term of terms) {
    for (const match of text.matchAll(new RegExp(cachedTerm(term).source, "g"))) {
      indexes.push(text.slice(0, match.index).split(" ").length - 1);
    }
  }
  return indexes;
}

/** True when a clause has an ordering/selling verb close to online wording ("Sell gift vouchers online"). */
function verbNearOnline(clause: string): boolean {
  const verbs = termWordIndexes(clause, SELL_VERBS);
  const online = termWordIndexes(clause, ONLINE_CONTEXT);
  return verbs.some((verb) => online.some((at) => Math.abs(at - verb) <= ORDER_VERB_REACH + 1));
}

/** True when the feature orders or sells online without a shop word ("Order online", "Bilety online"). */
function ordersOnline(feature: string, matched: ReadonlySet<Capability>): boolean {
  if (matched.has("booking") || containsTerm(feature, POST_SALE_ORDER_CONTEXT)) return false;
  if (containsTerm(feature, NON_SALE_ORDER_CONTEXT)) return false;
  if (containsTerm(feature, ORDERING_TERMS)) return true;
  if (containsTerm(feature, NON_SHOP_VERB_CONTEXT)) return false;
  // The verb and the online wording must be in the same clause (clauses are joined by " | ").
  return normalizeText(feature).split(" | ").some(verbNearOnline);
}

const NON_TRANSLATION_MULTILINGUAL = CAPABILITY_KEYWORDS.multilingual.filter((term) => term !== "translation*");
const NON_ACCOUNT_WORD_KEYWORDS = CAPABILITY_KEYWORDS["user-accounts"].filter(
  (term) => !(ACCOUNT_WORDS as readonly string[]).includes(term),
);
const NON_DONATION_PAYMENT_KEYWORDS = CAPABILITY_KEYWORDS.payments.filter(
  (term) => !(DONATION_TERMS as readonly string[]).includes(term),
);
const FORM_FALLBACK_TERMS = [...FORM_TERMS, ...QUOTE_TERMS] as const;
/** A public-procurement page ("Zapytania ofertowe", EU-funded tenders) is a standard page, not a quote form. */
const PROCUREMENT_TERMS = ["zapytania ofertowe", "zapytan ofertowych"] as const;

/** Map a single prepared feature text (see prepareFeature) to canonical capabilities. */
function matchCapabilities(feature: string): Capability[] {
  const matched = new Set(CAPABILITIES.filter((capability) => containsTerm(feature, CAPABILITY_KEYWORDS[capability])));

  // Keyword hits that the context shows to be something else.
  if (matched.has("maps") && !containsTerm(removeTerms(feature, SITEMAP_TERMS), CAPABILITY_KEYWORDS.maps)) {
    matched.delete("maps");
  }
  if (
    matched.has("maps") &&
    containsTerm(feature, SOCIAL_TERMS) &&
    !containsTerm(removeTerms(feature, ["find us"]), CAPABILITY_KEYWORDS.maps)
  ) {
    matched.delete("maps");
  }
  if (matched.has("booking") && !containsTerm(feature, NON_IMPERATIVE_BOOKING) && !booksImperatively(feature)) {
    matched.delete("booking");
  }
  if (
    matched.has("contact-form") &&
    containsTerm(feature, LENS_TERMS) &&
    !containsTerm(removeTerms(feature, ["contact lens*", "kontaktow*"]), CAPABILITY_KEYWORDS["contact-form"])
  ) {
    matched.delete("contact-form");
  }
  if (matched.has("live-chat") && containsTerm(feature, AI_CONTEXT) && !containsTerm(feature, ["live chat"])) {
    matched.delete("live-chat");
  }
  if (
    matched.has("multilingual") &&
    containsTerm(feature, TRANSLATION_SERVICE_CONTEXT) &&
    !containsTerm(feature, NON_TRANSLATION_MULTILINGUAL)
  ) {
    matched.delete("multilingual");
  }
  // "Medical billing services" are the client's own offer, not recurring billing on the site.
  if (
    matched.has("payments") &&
    containsTerm(feature, ["billing service*"]) &&
    !containsTerm(removeTerms(feature, ["billing service*"]), CAPABILITY_KEYWORDS.payments)
  ) {
    matched.delete("payments");
  }
  if (matched.has("search") && containsTerm(feature, SEO_TERMS) && !containsTerm(feature, ON_SITE_SEARCH_TERMS)) {
    matched.delete("search");
  }
  // A bank account number for transfers is neither a user account nor an online payment.
  if (containsTerm(feature, BANK_TERMS)) {
    if (
      matched.has("user-accounts") &&
      !containsTerm(feature, NON_ACCOUNT_WORD_KEYWORDS) &&
      !containsTerm(feature, USER_ACCOUNT_CONTEXT)
    ) {
      matched.delete("user-accounts");
    }
    if (
      matched.has("payments") &&
      !containsTerm(feature, NON_DONATION_PAYMENT_KEYWORDS) &&
      !containsTerm(feature, [...ONLINE_PAYMENT_TERMS, "card*", "kart*"])
    ) {
      matched.delete("payments");
    }
  }

  if (!matched.has("e-commerce") && (sellsOnline(feature) || ordersOnline(feature, matched))) matched.add("e-commerce");

  // Subscriptions: e-mail subscriptions are newsletters, other Polish subscriptions are paid.
  if (containsTerm(feature, MAIL_SUBSCRIPTION_TERMS) && containsTerm(feature, MAIL_CONTEXT)) {
    matched.add("newsletter");
  } else if (
    containsTerm(feature, SUBSCRIPTION_TERMS) &&
    !matched.has("newsletter") &&
    (!containsTerm(feature, PRICE_LIST_TERMS) || containsTerm(feature, ONLINE_CONTEXT) || matched.has("e-commerce"))
  ) {
    matched.add("payments");
  }

  const formContext =
    containsTerm(feature, FORM_TERMS) ||
    containsTerm(feature, EVENT_TERMS) ||
    (containsTerm(feature, COURSE_TERMS) && !containsTerm(feature, ONLINE_COURSE_TERMS));
  const signUpWording = containsTerm(feature, SIGN_UP_TERMS);
  // Membership plans/prices are a price list and buying a membership is a sale, not accounts.
  const membership =
    containsTerm(feature, MEMBERSHIP_TERMS) &&
    !containsTerm(feature, PRICE_LIST_TERMS) &&
    !containsTerm(feature, SELL_VERBS) &&
    !matched.has("e-commerce") &&
    !matched.has("payments");
  const signUpCovered = matched.has("newsletter") || matched.has("booking") || matched.has("user-accounts");
  if ((signUpWording || membership) && !signUpCovered) {
    if (signUpWording && containsTerm(feature, BOOKING_SIGN_UP_CONTEXT)) matched.add("booking");
    else matched.add(formContext ? "contact-form" : "user-accounts");
  }

  // "Contact details" are shown on a page; they are a form only when the feature says so.
  if (
    matched.has("contact-form") &&
    containsTerm(feature, CONTACT_DETAILS_TERMS) &&
    !containsTerm(feature, CONTACT_FORM_WORDING)
  ) {
    matched.delete("contact-form");
  }

  if (
    !matched.has("file-downloads") &&
    containsTerm(feature, DOWNLOAD_VERBS) &&
    !containsTerm(feature, CUSTOM_FUNCTIONALITY_TERMS)
  ) {
    matched.add("file-downloads");
  }

  // A generic data-collecting form or quote request with no more specific capability is a (contact) form.
  if (
    matched.size === 0 &&
    containsTerm(removeTerms(feature, PROCUREMENT_TERMS), FORM_FALLBACK_TERMS) &&
    !containsTerm(feature, CUSTOM_FUNCTIONALITY_TERMS)
  ) {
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
 * A feature whose capability wording is all negated ("No user accounts", "Bez newslettera") is
 * marked `excluded: true`: no capabilities and neither a standard page nor custom (unless what
 * remains is one).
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
    const prepared = prepareFeature(source);
    const capabilities = matchCapabilities(prepared.text);
    const standardPage = capabilities.length === 0 && (prepared.onSitePayment || isStandardPage(prepared.text));
    const custom =
      capabilities.length === 0 &&
      !standardPage &&
      (!prepared.negated || containsTerm(prepared.text, CUSTOM_FUNCTIONALITY_TERMS));
    const excluded = capabilities.length === 0 && !standardPage && !custom;
    result.push(excluded ? { source, capabilities, standardPage, custom, excluded } : { source, capabilities, standardPage, custom });
  }
  return result;
}

/** All capabilities across features, deduplicated, in CAPABILITIES order. */
export function collectCapabilities(features: NormalizedFeature[]): Capability[] {
  return canonicalOrder(features.flatMap((feature) => feature.capabilities));
}
