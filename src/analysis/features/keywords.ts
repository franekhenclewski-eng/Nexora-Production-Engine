/**
 * The keyword table of the capabilities (CAPABILITY_KEYWORDS), the parts of a capability that a refusal may name alone,
 * and the term lists the table is made of.
 */
import type { Capability } from "../../types.js";
import { LANGUAGE_VERSION_TERMS } from "../languages.js";

/**
 * English booking imperatives ("Book a table", "Book now", "Reserve online"). "Book" is also a noun
 * ("Our new book now available", "Buy a book a month", "Book your copy today"), so they count only as
 * an imperative (see booksImperatively).
 */
export const BOOK_IMPERATIVES = [
  "book a",
  "book an",
  "book online",
  "book now",
  "book your",
  "reserve a",
  "reserve an",
  "reserve online",
  "reserve now",
  "reserve your",
] as const;

/** Gift vouchers and cards: payments, unless they are only sold in store, accepted or a discount. */
export const VOUCHER_TERMS = [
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
] as const;

/** Donation wording: payments, unless only a bank account number for transfers is shown. */
export const DONATION_TERMS = ["donat*", "darowizn*", "wplat*", "zbiork*", "datek", "datki", "datkow"] as const;

/** Plural only: "Send us a private message" is a way to get in touch. */
export const PRIVATE_MESSAGE_TERMS = ["private messages", "private messaging", "prywatne wiadomosci", "prywatnych wiadomosci", "wiadomosci prywatne"] as const;
export const ROLE_TERMS = [
  "role based access",
  "role based permission*",
  "user roles",
  "role uzytkownikow",
  "role i uprawnienia",
  "dostep wedlug rol*",
  "dostep oparty na rolach",
] as const;
/** Something sold on the site that is no product and no subscription box. In a price list it is a page. */
export const PAID_ACCESS_TERMS = [
  "premium subscription*",
  "paid content",
  "paid listing*",
  "paid job listing*",
  "paid job post*",
  // No "paid job offer*": a recruiter's jobs are paid.
  "paid job ad*",
  ...["platne", "platnych"].flatMap((paid) => [`${paid} ogloszen*`, `${paid} wyroznien*`, `${paid} tresci`]),
] as const;
/**
 * Keywords that name one use of a capability: a feature that wants it needs the capability, but one that refuses it
 * ("No private messages", "Bez płatnych ogłoszeń") rules out that use alone (see excludedCapabilities).
 */
export const CAPABILITY_PARTS: ReadonlyArray<readonly [Capability, readonly string[]]> = [
  ["user-accounts", [...PRIVATE_MESSAGE_TERMS, ...ROLE_TERMS]],
  ["payments", PAID_ACCESS_TERMS],
];

/**
 * Keyword dictionary (English + Polish, normalized) per canonical capability.
 * Polish entries are mostly stems because of inflection ("koszyk", "koszyka", "koszykiem").
 * Ambiguous words that need context are handled in matchCapabilities: bare "shop"/"store"/"sklep"
 * (SHOP_WORDS), ordering/selling verbs (ORDERING_TERMS, SELL_VERBS), "sign up"/"registration"/
 * "membership" (SIGN_UP_TERMS, MEMBERSHIP_TERMS), paid subscriptions (SUBSCRIPTION_TERMS), quote
 * requests (QUOTE_TERMS) and generic forms (FORM_TERMS). Negated wording ("No online payments",
 * "Bez logowania") is removed first (see prepareFeature).
 */
export const CAPABILITY_KEYWORDS: Readonly<
  Record<Capability, readonly string[]>
> = {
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
    "internetowy sklep",
    "internetowego sklepu",
    "internetowym sklepie",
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
    // Polish pay verbs with online or card wording ("Zapłacisz online kartą"); not "opłacalne" (profitable).
    "zaplac online",
    "zaplacic online",
    "zaplacisz online",
    "oplac online",
    "oplacic online",
    "oplacisz online",
    "zaplac karta",
    "zaplacisz karta",
    "oplacisz karta",
    // Gift vouchers/cards are sold online (see VOUCHER_TERMS). No bare "ticket*"/"bilet*": "Support
    // tickets" is not a sale.
    ...VOUCHER_TERMS,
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
    ...PAID_ACCESS_TERMS,
    // Offerings and dues. A bare "ofiara" is also a victim, and "składki online" an insurance premium.
    "ofiara online",
    "ofiary online",
    "ofiara przez internet",
    "online giving",
    // No stem "tithe*": a tithe barn is a building.
    "tithes",
    "tithing",
    "tithe online",
    "online tithe",
    "skladki czlonkowskie online",
    "skladek czlonkowskich online",
    // Not bare: an employer pays the dues of the social insurance.
    "oplacanie skladek czlonkowsk*",
    "oplacanie skladek online",
    "online membership fees",
    "membership fees online",
    "membership dues online",
  ],
  blog: [
    "blog*",
    "news",
    "updates",
    "article",
    "articles",
    "aktualnosc*",
    "artykul*",
    "wpis*",
  ],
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
    "zapisy na trening",
    "zapisy na treningi",
    // No TABLE_BOOKING_TERMS: an ordered table is a reservation only in context (see booksTable).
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
    ...LANGUAGE_VERSION_TERMS,
    "wieloj*",
    "dwujezyczn*",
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
    // What only some visitors see ("Cennik po zalogowaniu", "Oferta dla zalogowanych"): a public page would publish it.
    "zalogowan*",
    // No bare "logged in": "Flight hours logged in 2025".
    ...["to", "for", "when", "once"].map((before) => `${before} logged in`),
    ...["to", "for", "when", "once"].map((before) => `${before} signed in`),
    ...["customer", "client", "user", "member", "buyer"].flatMap((who) => [`logged in ${who}`, `signed in ${who}`]),
    "after logging in",
    "after signing in",
    // Only what these people get or can do: "Registered member of the dental council" tells who the client is, and
    // "5,000 registered users" how many there are. A bookkeeper works "for registered companies", so there prices or access are named.
    ...["customers", "clients", "users", "members", "buyers"].flatMap((who) => [
      ...["for", "to", "for our", "to our", "only"].map((before) => `${before} registered ${who}`),
      ...["only", "can", "see"].map((after) => `registered ${who} ${after}`),
    ]),
    ...["customer", "client", "user", "member", "buyer"].flatMap((one) => [one, `${one}s`, `${one}s'`]).flatMap((who) => ["area", "zone", "portal", "access", "login"].map((what) => `registered ${who} ${what}`)),
    ...["prices", "pricing", "price list", "offer", "only", "visible", "available"].flatMap((what) => ["for", "to"].map((to) => `${what} ${to} registered companies`)),
    "registered companies only",
    ...["klientow", "uzytkownikow", "czlonkow", "kupujacych", "kontrahentow", "hurtownikow"].map((who) => `dla zarejestrowanych ${who}`),
    ...["klientom", "uzytkownikom", "czlonkom", "kupujacym", "kontrahentom", "firmom"].map((who) => `zarejestrowanym ${who}`),
    ...["klienci", "uzytkownicy", "czlonkowie", "kontrahenci", "firmy"].flatMap((who) => [`tylko zarejestrowani ${who}`, `zarejestrowani ${who} widza`, `zarejestrowani ${who} moga`]),
    ...["ceny", "cennik", "cennika", "oferta", "tylko", "wylacznie", "widoczn*", "dostepn*"].map((what) => `${what} dla zarejestrowanych firm`),
    // Zones of the client's trade customers and of the employers on a job board.
    "panel kontrahent*",
    "strefa kontrahent*",
    "strefa hurtowni*",
    "panel hurtowni*",
    "trade portal*",
    "wholesale portal*",
    "wholesaler portal*",
    "dealer portal*",
    // Not "panel pracodawców": employers in a discussion.
    "panel pracodawcy",
    "panel dla pracodawc*",
    "strefa pracodawcy",
    "employer dashboard*",
    ...PRIVATE_MESSAGE_TERMS,
    ...ROLE_TERMS,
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
