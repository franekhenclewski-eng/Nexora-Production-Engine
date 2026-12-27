import { PAYMENT_PROVIDER_TERMS } from "../knowledge/providers.js";
import { anyTerm, cachedTerm, containsTerm, escapeRegExp, hasTerm, NEGATORS, normalizeText, remembered, removeTerms } from "../knowledge/text.js";
import { CAPABILITIES } from "../types.js";
import type { Capability, NormalizedFeature } from "../types.js";
import {
  FURTHER_LANGUAGES,
  LANGUAGE_VERSION_TERMS,
  languageCodes,
  LISTED_LANGUAGE,
  LANGUAGE_SHOP,
  ONE_LANGUAGE,
  POLISH_AND_OTHER_VERSION,
  REFUSED_VERSION,
  siteLanguage,
} from "./languages.js";
import type { SiteLanguage } from "./languages.js";

/**
 * English booking imperatives ("Book a table", "Book now", "Reserve online"). "Book" is also a noun
 * ("Our new book now available", "Buy a book a month", "Book your copy today"), so they count only as
 * an imperative (see booksImperatively).
 */
const BOOK_IMPERATIVES = [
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
/**
 * A bare booking verb after a purpose or modal word ("No account required to book", "Guests can
 * book"): negatable booking wording ("No need to book"); booking only at the end of its clause or
 * before online/time wording (see BARE_BOOKING), so "Join our book club" is not booking.
 */
const BARE_BOOKING_VERBS = [
  "to book",
  "can book",
  "to reserve",
  "can reserve",
] as const;
const BARE_BOOKING =
  /(?:^|\s)(?:to|can|please|then|easily|simply|just|and)\s+(?:book|reserve)(?=$|\s+(?:online|now|here|today|in advance|ahead)(?![a-z0-9]))/;
/**
 * Offline channels ("Call us to book", "Email us to book", "Ask at reception to book") and
 * non-booking leads ("Too late to book", "Nothing to book"): a bare booking verb with them is not
 * online booking, unless online wording (BARE_BOOKING_ONLINE) is named as well.
 */
const OFFLINE_BOOKING_CHANNELS = [
  "call",
  "calls",
  "calling",
  "phone",
  "telephone",
  "ring",
  "text",
  "sms",
  "whatsapp",
  "email",
  "e mail",
  "mail us",
  "message",
  "messenger",
  "write",
  "contact",
  "visit",
  "ask",
  "speak",
  "talk",
  "telefonicznie",
  "walk in",
  "walk ins",
  "reception",
  "front desk",
  "in store",
  "in person",
  "too late",
  "nothing",
] as const;

/**
 * "Order a table" / "Zamów stolik" is a restaurant reservation only with restaurant context
 * (RESTAURANT_TABLE_CONTEXT) or when the table is the whole object ("Zamów stolik online", "Order a
 * table for 4 online", see TABLE_BOOKING_TAIL); otherwise a table product is ordered ("Order a table
 * lamp online", "Zamów stolik RTV online", "Zamów stolik z IKEA online"). See booksTable.
 */
const TABLE_BOOKING_TERMS = ["zamow stolik", "order a table"] as const;
/** Furniture wording: "Zamów stolik kawowy online" buys a coffee table, even with dinner wording. */
const FURNITURE_CONTEXT = [
  "kawow*",
  "nocn*",
  "ogrodow*",
  "drewnian*",
  "mebl*",
  "furniture",
  "coffee",
  "bedside",
  "wooden",
  "chair*",
  "krzes*",
] as const;
/** Restaurant or party wording that makes an ordered table a reservation ("Zamów stolik dla 4 osób"). */
const RESTAURANT_TABLE_CONTEXT = [
  "restaurant*",
  "restauracj*",
  "bistro*",
  "pub",
  "cafe",
  "kawiarni*",
  "dinner*",
  "lunch*",
  "brunch*",
  "breakfast*",
  "kolacj*",
  "obiad*",
  "sniadani*",
  // Food ordered next to the table ("Zamów stolik lub catering", "Order a table or takeaway").
  "catering",
  "cateringu",
  "takeaway",
  "take away",
  "na wynos",
  "people",
  "person",
  "persons",
  "guest",
  "guests",
  "osob*",
  "gosci",
  "wesel*",
  "wedding*",
  "urodzin*",
  "birthday*",
  "party",
  "imprez*",
  "rocznic*",
  "anniversar*",
] as const;
/**
 * Words that may follow the ordered table when it is the whole object: online and time wording,
 * a party size or a day ("Order a table for 4 online", "Zamów stolik na sobotę teraz").
 */
const TABLE_BOOKING_TAIL = new RegExp(
  [
    "^(?:online|now|teraz|today|tonight|tomorrow|dzis|dzisiaj|jutro|here|tutaj|internet\\S*|przez|strone|stronie",
    "|via|the|our|website|site|on|for|dla|na|at|in|w|o|a|an|godz\\S*|godzin\\S*|pm|am|h|\\d+",
    "|one|two|three|four|five|six|seven|eight|nine|ten|twelve|dwa|dwie|dwoch|trzy|trzech|cztery|czterech",
    "|piec|pieciu|szesc|szesciu|osiem|osmiu|dziesiec|dziesieciu|weekend\\S*|evening|wieczor\\S*",
    "|przy|by|near|garden|ogrodku|ogrodzie|terrace|tarasie|patio|window|oknie|oknem|outside|inside|indoor|outdoor|sali|vip",
    "|monday|tuesday|wednesday|thursday|friday|saturday|sunday",
    "|poniedzial\\S*|wtor\\S*|srod\\S*|czwart\\S*|piat\\S*|sobot\\S*|niedziel\\S*)$",
  ].join(""),
);

/** TABLE_BOOKING_TAIL place words that may also be where a furniture table goes ("for the garden"). */
const TABLE_PLACE_WORDS =
  /^(?:garden|terrace|patio|outside|inside|indoor|outdoor)$/;

/** True when `item[at]` follows "for" or "for the" ("Order a table for the garden"). */
function placedFor(item: readonly string[], at: number): boolean {
  return (
    item[at - 1] === "for" ||
    (["the", "our", "your", "a"].includes(item[at - 1] ?? "") &&
      item[at - 2] === "for")
  );
}

/** Food ordered right after a reserved table ("Zamów stolik lub zamów jedzenie online"). */
const TABLE_FOOD_TERMS = [
  "jedzeni*",
  "food",
  "pizz*",
  "tort*",
  "posilk*",
  "dani*",
  "meal*",
  "sushi",
  "burger*",
] as const;

/** Delivery wording: an ordered table that is delivered is furniture ("Zamów stolik dziś, dostawa jutro"). */
const TABLE_DELIVERY_TERMS = [
  "dostaw*",
  "delivery",
  "delivered",
  "shipping",
  "wysylk*",
  "kurier*",
] as const;

/** TABLE_BOOKING_TAIL words that name no party, time or place ("Order a table online now"). */
const TABLE_TAIL_FILLER =
  /^(?:online|now|here|internet\S*|via|the|our|website|site|on|for|at|in|by|a|an)$/;

/** Gift vouchers and cards: payments, unless they are only sold in store, accepted or a discount. */
const VOUCHER_TERMS = [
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
const DONATION_TERMS = ["donat*", "darowizn*", "wplat*", "zbiork*", "datek", "datki", "datkow"] as const;
/** Blood and plasma donation ("Donate blood", "Bank krwi", "Krwiodawstwo"): a donation, but no payment. */
const BLOOD_DONATION_CONTEXT = [
  "blood",
  "krew",
  "krwi",
  "krwia",
  "krwiodaw*",
  "plasma",
  "osocz*",
] as const;
/**
 * Giving blood or plasma itself ("Donate blood", "Book your blood donation online", "Register online
 * to donate plasma"): never a payment, even with online wording.
 */
const BLOOD_GIVING =
  /(?<![a-z0-9])(?:(?:donat|darowizn)\S*\s+(?:blood|plasma|krew|krwi|osocz\S*)|(?:blood|plasma)\s+donat\S*|give\s+blood)(?![a-z0-9])/;
/**
 * Blood donors as people ("Support blood donors", "Darowizny dla krwiodawców") and donor cards
 * ("Blood donor card", "Karta krwiodawcy"): no blood-donation context and no card payment.
 */
const BLOOD_DONOR_PEOPLE =
  /(?<![a-z0-9])(?:blood\s+donors?|krwiodawc(?!z)\S*)(?![a-z0-9])/g;
/**
 * "Blood" that names no blood giving: blood cancers and diseases, blood-bike courier charities
 * ("Blood cancer charity - donate", "Blood bikes - donate", "Fundacja walki z rakiem krwi"): removed
 * before the blood-donation veto, like BLOOD_DONOR_PEOPLE.
 */
const BLOOD_NON_GIVING =
  /(?<![a-z0-9])(?:blood\s+(?:cancer|disease|disorder|bike|biker)\S*|(?:rak|nowotwor|chorob|bialacz)\S*\s+krwi)(?![a-z0-9])/g;
const DONOR_CARD =
  /(?<![a-z0-9])(?:(?:donor|donation)\s+cards?|kart\S*\s+(?:honorow\S*\s+)?(?:krwio)?dawc\S*)(?![a-z0-9])/g;
/**
 * Supporting a cause with a donation ("Support blood donors - donate", "Wesprzyj krwiodawców
 * darowizną"): money, when the donation is not giving blood itself (see moneyDonation).
 */
const SUPPORT_TERMS = ["support*", "wesprzyj*", "wspier*", "wsparci*"] as const;
/** Online or card payment wording that keeps a money donation next to blood-donation wording. */
const ONLINE_DONATION_TERMS = [
  "online",
  "internet*",
  "by card",
  "credit card*",
  "debit card*",
  "karta platnicz*",
] as const;
/** Money wording that keeps payments next to blood-donation wording ("Donate money to the blood bank"). */
const MONEY_TERMS = [
  // Paying in ("Krwiodawstwo - wpłać darowiznę", "Krwiodawstwo - wpłaty kartą").
  "wplac*",
  "wplat*",
  "money",
  "pieniadz*",
  "pieniez*",
  "pieniedz*",
  "funds",
  "fundusz*",
  // Card payments (donor cards are removed first, see DONOR_CARD); no bare English "card" ("ID card").
  "with your card",
  "with a card",
  "with card",
  "card payment*",
  "card donation*",
  "payment card*",
  "karta",
  "karte",
  "karty",
  "kartami",
  "fundrais*",
  "blik",
  "payu",
  "przelewy24",
  "stripe",
  "paypal",
  "tpay",
  "checkout*",
] as const;

/** Food banks ("Donate to the food bank", "Bank żywności"). */
const FOOD_BANK_TERMS = [
  "food bank*",
  "foodbank*",
  "bank zywnosci",
  "banku zywnosci",
  "banki zywnosci",
] as const;
/**
 * Goods given in kind to a food bank ("Food bank - donate food", "Bank żywności - zbiórka"): no
 * payment, unless money, card or online wording is named. The English bank name is removed first, so
 * "Donate to the food bank" stays a (money) donation; the Polish one names the food itself.
 */
const IN_KIND_TERMS = [
  "food",
  "groceries",
  "grocery",
  "tinned",
  "canned",
  "zywnosc*",
  "jedzeni*",
  "produkt*",
  // Other goods, drop-offs and time ("Food bank - donate items", "Donate your time to the food bank").
  "item*",
  "essentials",
  "goods",
  "toiletr*",
  "drop off",
  "collection point*",
  "your time",
  "volunteer*",
  "wolontar*",
  "czas*",
] as const;

/** What visitors do with one another or as members of one site: it needs accounts, though no login is named. */
const MEMBER_PROFILE_TERMS = ["member profile*", "members profile*", "members' profile*", "members’ profile*", "profil czlonka", "profile czlonkow", "profili czlonkow"] as const;
/**
 * Whose members log in to nothing ("Board member profiles", "Profile członków chóru"). A club is none of them: its members
 * are customers as often ("Profil członka klubu fitness z historią wejść").
 */
const STAFF_TERMS = [
  ...["team", "staff", "board", "crew", "faculty", "committee", "council", "band"],
  ...["zespol*", "zarzad*", "rady", "zalogi", "kadry", "komitetu"],
  ...["squad", "troupe", "trio", "quartet", "choir", "orchestra", "ensemble", "cast", "guild", "chamber", "association", "society", "cooperative", "party", "union", "firm", "family", "parliament"],
  ...["choru", "orkiestry", "kapeli", "obsady", "cechu", "izby", "stowarzyszenia", "towarzystwa", "spoldzielni", "partii", "zwiazku", "kancelarii", "rodziny", "parlamentu"],
] as const;
/**
 * Profiles told with whose members they are ("Profile członków drużyny piłkarskiej", "Member profiles of the jazz trio"):
 * no list names every kind of group, so what stands behind the words decides, unless the members do something there. A
 * Polish word in "-e" describes the profiles ("publiczne", "tworzone przez ..."), and one profile ("Profil członka
 * siłowni") is that of a customer.
 */
const PROFILES_OF =
  /(?<![a-z])(?:member profiles (?:of|from) |profil[ei] czlonkow (?!(?:[a-z]*e|z|i|oraz|lub|albo|w|na|do|dla|po|od|przez|online|strony)(?![a-z])))[a-z]/;
const PROFILE_USE_TERMS = [
  ...["edit*", "own", "log in", "login", "logged in", "sign in", "message*", "messaging", "chat*", "communit*", "dating", "match", "matching", "social network*", "network", "platform*", "portal*", "app", "forum", "account*"],
  ...["edyt*", "edycj*", "wlasn*", "logowan*", "zalogow*", "wiadomosc*", "czat*", "spoleczno*", "randk*", "serwis*", "platform*", "aplikacj*", "konto", "konta"],
  ...["user", "client", "customer", "registered", "uzytkownik*", "klient*", "zarejestrowan*"],
] as const;
/** Plural only: "Send us a private message" is a way to get in touch. */
const PRIVATE_MESSAGE_TERMS = ["private messages", "private messaging", "prywatne wiadomosci", "prywatnych wiadomosci", "wiadomosci prywatne"] as const;
const ROLE_TERMS = [
  "role based access",
  "role based permission*",
  "user roles",
  "role uzytkownikow",
  "role i uprawnienia",
  "dostep wedlug rol*",
  "dostep oparty na rolach",
] as const;
/** Something sold on the site that is no product and no subscription box. In a price list it is a page. */
const PAID_ACCESS_TERMS = [
  "premium subscription*",
  "paid access",
  "paid content",
  "paid listing*",
  "paid job listing*",
  "paid job post*",
  // No "paid job offer*": a recruiter's jobs are paid.
  "paid job ad*",
  // No stem "platn* dostep*": it would also match "Płatności dostępne w ...".
  ...["platny", "platnego", "platnym"].map((paid) => `${paid} dostep*`),
  ...["platne", "platnych"].flatMap((paid) => [`${paid} ogloszen*`, `${paid} wyroznien*`, `${paid} tresci`]),
] as const;
/** Words of an English place name before its last one ("the indoor climbing wall"); a virtual gym has no gate. */
const PLACE_NAME = "(?:(?!(?:of|for|from|with|and|or|in|at|on|about|to|online|digital|virtual)(?![a-z]))[a-z]+ ){0,4}";
/**
 * Paid entry through a gate ("Płatny dostęp do plaży", "Paid access to the pool"), which is paid there. Only a place named
 * directly behind the words counts, and in English only as the last noun ("the pool", not "pool plans"). Whatever else is
 * named may be held by the website, so it stays a payment and the plan asks about it.
 */
const PAID_ENTRY = new RegExp(
  "(?<![a-z])(?:platn(?:y|ego|ym) dostep[a-z]* do (?:[a-z]+(?:ego|ej|ych) )?" +
    "(?:(?:plaz|parking|basen|saun|kort|lowisk|jezior|toalet|pryszni|silowni|obiekt|boisk|kapielisk|pomost|lazni|pralni|strzelnic|jaskin|lodowisk)[a-z]*|" +
    "zamk(?:u|ow)|placu|scian(?:ki|ek)|park(?:u|ow)|baz(?:y)? (?:nocleg|wypoczynk|hotel)[a-z]*|wifi|wi fi|internetu|spa|portu|muzeum|stawu|ogrodu|hali|sali|toru|drogi|wiezy|pola|strefy (?:spa|saun|wellness|basen)[a-z]*)" +
    `|paid access (?:roads?|gates?|cards?|to ${PLACE_NAME}` +
    "(?:beach|car park|parking|pool|sauna|spa|courts?|lake|fishery|pond|wifi|wi fi|internet|toilets?|showers?|gym|venue|garden|castle|tower|museum|pier|marina|pitch|playground|laundry|" +
    "climbing wall|park|cave|slope|driving range|(?:golf|race|obstacle|assault|ropes?) course|road)(?=$| (?:\\||for|and|or|with|in|at|on|by|from|near|per|during|all|[0-9]+)(?![a-z]))))(?![a-z])" +
    "(?! (?:[a-z]+ ){0,3}(?:online|cyfrow[a-z]*|wirtualn[a-z]*)(?![a-z]))",
  "g",
);
/** What an agency writes or places for others ("Paid content and social media services"), beside content that readers pay for. */
const PAID_CONTENT_TERMS = ["paid content", "platne tresci", "platnych tresci"] as const;
const AGENCY_TERMS = [
  // A blogger's label for advertising.
  ...["paid content disclosure*", "paid content disclaimer*", "paid content label", "oznaczen* platnych tresci", "oznaczani* platnych tresci"],
  ...["marketing*", "service", "services", "agency", "agencies", "creation", "campaign*", "strategy", "advertis*", "promotion*", "social media"],
  ...["uslug*", "agencj*", "tworzen*", "kampani*", "strategi*", "reklam*", "promocj*"],
] as const;
/** Notices that a newspaper prints ("Płatne ogłoszenia w gazecie - jak zlecić"): they are ordered at its office. */
const PAID_NOTICE_TERMS = ["platne ogloszen*", "platnych ogloszen*", "paid ad*", "paid listing*", "paid notice*"] as const;
/** The newspaper as the only place named: "w gazecie i w internecie" and "na portalu i w gazecie" are paid online too. */
const PRINTED =
  /(?<!(?:^| )(?:i|oraz|lub|albo|and|or) (?:also )?)(?<![a-z])(?:w (?:gazecie|redakcji|prasie|tygodniku|biurze ogloszen)|na lamach|in (?:the|our) (?:newspaper|paper)|in print|disclosure)(?![a-z])(?! (?:i|oraz|lub|albo|and|or)(?![a-z]))/;
/** Things given ("Darowizny rzeczowe dla schroniska"), unless money is named beside them ("Darowizny rzeczowe i finansowe"). */
const GOODS_GIVEN_TERMS = [
  ...["darowizn* rzeczow*", "zbiork* rzeczow*", "rzeczow* zbiork*", "rzeczow* darowizn*"],
  ...["datek rzeczow*", "datki rzeczow*", "datkow rzeczow*", "donation* in kind", "in kind donation*"],
] as const;
const MONEY_GIVEN_TERMS = [...MONEY_TERMS, ...ONLINE_DONATION_TERMS, "finansow*", "przelew*", "financial", "cash"] as const;
/**
 * Keywords that name one use of a capability: a feature that wants it needs the capability, but one that refuses it
 * ("No private messages", "Bez płatnych ogłoszeń") rules out that use alone (see excludedCapabilities).
 */
const CAPABILITY_PARTS: ReadonlyArray<readonly [Capability, readonly string[]]> = [
  ["user-accounts", [...MEMBER_PROFILE_TERMS, ...PRIVATE_MESSAGE_TERMS, ...ROLE_TERMS]],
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
    ...MEMBER_PROFILE_TERMS,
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

/**
 * "Shop"/"store"/"sklep" on their own are ambiguous: "Shop", "Sklep z płatnościami" or "Jewellery
 * shop with 50 products" sell online, but "Barber shop opening hours" and "Store locator" describe
 * the physical business. A bare shop word means e-commerce only when it heads the feature or comes
 * with selling context, and never together with physical-shop context.
 */
const SHOP_WORDS = [
  "shop",
  "store",
  "sklep",
  "sklepu",
  "sklepie",
  "sklepy",
  "sklepem",
] as const;
// Whole shop words only (SHOP_WORDS with English plurals): "Storefront photos" and "Shopping guide"
// are not headed by a shop; "Shoppable gallery" sells its items and still is.
const SHOP_HEAD =
  /^(?:(?:our|my|the|a|an|nasz|nasza|naszego|wlasny|wlasnego)\s+)?(?:shops?|stores?|shoppable|sklep(?:u|ie|y|em)?)(?![a-z0-9])/;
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
/**
 * Shopping as a verb ("You can shop online", "Zrób zakupy online"): e-commerce only with online
 * wording (ONLINE_CONTEXT), so "Come and shop with us" or "Gdzie zrobić zakupy" stay what they were.
 * After a waived account or registration ("No account needed to shop", "Bez konta zrobisz zakupy")
 * the shopping is online (see stripLeadingNegations).
 */
const SHOPPING_VERB = new RegExp(
  [
    "(?:^|\\s)(?:to|can|and|then|please|just|simply|easily)\\s+shop(?=\\s|$)",
    "|(?:^|\\s)z?rob(?:ic|isz|i)?\\s+zakupy(?![a-z0-9])",
  ].join(""),
);
/**
 * Browsing the shop as the whole object ("Browse the shop", "Browse our store products"): e-commerce,
 * but not the shop's pages ("Browse the store map", "Browse our store photos").
 */
const BROWSE_SHOP = new RegExp(
  "(?:^|\\s)browse\\s+(?:the|our)\\s+(?:online\\s+)?(?:shop|store)" +
    "(?=$|\\s+\\||\\s+(?:online|products?|range|collection\\S*)(?![a-z0-9]))",
);
/**
 * A waived account before shopping that the negation itself does not strip ("No need to create an
 * account to shop"): the shopping is online.
 */
const WAIVED_ACCOUNT_SHOPPING =
  /(?:^|\s)(?:no|without)\s+(?:\S+\s+){0,4}?(?:account|login|registration|sign up|signup)\s+(?:\S+\s+){0,2}?to\s+shop(?=\s|$)/;
/** Guides about where or how to shop ("Where to shop in town", "Best places to shop"): not a shop. */
const SHOPPING_GUIDE_TERMS = [
  "where",
  "places",
  "place to",
  "how to",
  "tips",
  "guide*",
  "reasons",
  "gdzie",
  "porad*",
  "przewodnik*",
] as const;
const IN_PERSON_SHOPPING = [
  "in person",
  "in store",
  "locally",
  "osobiscie",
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
  "purchase tickets",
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
  "kupisz",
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
/**
 * Ordering wording after the sale (order tracking, status and history), with the order or parcel
 * word it qualifies: never a sale itself, but it does not undo the ordering named next to it
 * ("Online ordering with order tracking" sells; "Online order tracking" does not).
 */
const ORDER_NOUN =
  "(?:order|orders|ordering|(?:zamowie|deliver|shipment|parcel|przesyl|paczk|dostaw)[^\\s|]*)";
/** Up to two words between a post-sale word and its order noun ("Track your online order"), not a list item. */
const POST_SALE_GAP = "(?:(?!(?:and|or|i|lub|oraz|albo)\\s)[^\\s|]+\\s+){0,2}?";
const POST_SALE_ORDER_SPAN = new RegExp(
  `(?<![a-z0-9])(?:${ORDER_NOUN}\\s+)?(?:track|sledz|status|histor)[^\\s|]*` +
    `(?:\\s+${POST_SALE_GAP}${ORDER_NOUN}(?![^\\s|]))?`,
  "g",
);
const CONTACT_CONTEXT = ["kontakt*", "contact*"] as const;
/**
 * What is ordered is not a product: booked services, quotes, callbacks and contact requests ("Zamów
 * wizytę online", "Zamów wycenę online", "Zamów oddzwonienie przez stronę").
 */
const NON_SALE_ORDER_CONTEXT = [
  ...CONTACT_CONTEXT,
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
  "rozmow*",
  // Rides are ordered, not bought in a shop ("Zamów taksówkę online", "Order a taxi online").
  "taxi",
  "cab",
  "uber",
  "taksowk*",
  "transport",
  "przejazd*",
] as const;
const NO_ORDERED_WORD = "of|for|about|from|with|and|or|on|in|to|do|na|dla|o|z|ze|w|od|i|lub|albo|oraz|po|przez";
/** The words between an ordering verb and what is ordered ("a sworn", "profesjonalne"): none that starts another phrase. */
const orderedWords = (count: string): string => `(?:(?!(?:${NO_ORDERED_WORD})(?![a-z]))[a-z0-9]+ )${count}`;
const SERVICE_TAIL = "(?= ?$| (?:\\||online|now|today|here|services?|for|at|on|from|in|through|via|with|by|of|and|or)(?![a-z]))";
/**
 * A service of the client that is ordered ("Zamów sprzątanie online", "Order a translation online"): someone comes or
 * works, and nothing is put in a basket. Only the ordered object itself counts, so "Order cleaning products", "Order a
 * repair manual" and "Zamów środki do sprzątania" are goods, and "Food order service" is a way to order. Buying a
 * service ("Kup usługę online") is a sale. "Serwis kawowy" and "serwis do herbaty" are china. The list is closed, because an unknown object is more often a product.
 */
const ORDERED_SERVICE = new RegExp(
  [
    `(?<![a-z])(?<!how to )order(?:ing(?: of)?)? ${orderedWords("{0,3}")}(?:clean(?:ing)?|translations?|inspections?|repairs?|maintenance|servicing|car wash|laundry|ironing|mowing|gardening|proofreading|pest control)${SERVICE_TAIL}`,
    `(?<![a-z])(?<!how to )order(?:ing(?: of)?)? ${orderedWords("{1,3}")}(?<!(?:catering|food|meal|delivery|room|dinner|tea|coffee) )services?${SERVICE_TAIL}`,
    `(?<![a-z])ordering of (?:our )?services?${SERVICE_TAIL}`,
    `(?<![a-z])(?<!jak )zam(?:ow|owic|owisz|awiaj|awiasz) ${orderedWords("{0,3}")}` +
      "(?:sprzatanie|mycie|pranie|tlumaczeni[ea]|przeglad(?! prasy)|naprawe|naprawy|uslug[ei](?! catering)|serwis(?! [a-z]+y(?![a-z])| do )|remont|przeprowadzke|koszenie|czyszczenie|prasowanie|odsniezanie|wywoz|dezynsekcje|deratyzacje|dezynfekcje|montaz|ciecie|audyt)(?![a-z])",
    `(?<![a-z])zam(?:owieni[ae]|awiani[ae]) (?:na )?${orderedWords("{0,2}")}` +
      "(?:uslug(?! catering)|serwisu(?! [a-z]+ego(?![a-z])| do )|remont(?:u|ow)|przeprowadz(?:ki|ek)|sprzatania|mycia|prania|tlumaczen(?:ia)?|napraw(?:y)?|przeglad(?:u|ow)(?! prasy)|koszenia|czyszczenia|prasowania|odsniezania|wywozu|dezynsekcji|deratyzacji|dezynfekcji|montazu|ciecia|audytu)(?![a-z])",
  ].join("|"),
);
/** A book in another language ("Order Bible translations online"), and no work of a translator ("Zamów tłumaczenie książki online"). */
const TRANSLATED_BOOK =
  /(?<![a-z])(?:(?:bible|scripture) translations?|translations? of the (?:bible|scriptures?)|(?:the|new|latest) (?:[a-z]+ )?translations? of the (?:book|novel)|tlumaczeni[a-z]* (?:[a-z]+ )?bibli[a-z]*|(?:angielski|polski|niemiecki|francuski|hiszpanski|wloski|ukrainski|now|najnowsz)[a-z]* tlumaczeni[ae] (?:ksiazk|powiesc)[a-z]*)(?![a-z])/;
/**
 * Goods beside the service ("Zamów usługi i produkty online"): they need the basket all the same. In another clause they
 * belong to the price ("Zamów naprawę online, robocizna i części w cenie"), and "części wspólne" are cleaned.
 */
const GOODS_TOO =
  /(?<![a-z])(?:i|oraz|lub|albo|and|or) (?:(?:our|the|new|spare|other|nasze|nowe|inne) )?(?:produkt[a-z]*|towar[a-z]*|czesci(?! wspoln)|akcesori[a-z]*|products?|goods|parts|accessories)(?![a-z])/;
const ordersService = (text: string): boolean =>
  text.split(" | ").some((clause) => ORDERED_SERVICE.test(clause) && !TRANSLATED_BOOK.test(clause) && !GOODS_TOO.test(clause));
/**
 * "Zamów kurs" orders a ride when a ride destination or channel follows ("Zamów kurs na lotnisko",
 * "Zamów kurs przez aplikację", RIDE_ORDER_ROUTE). At the end of its clause ("Zamów kurs online")
 * it is the usual wording for buying an online course, so it is a ride only when the feature also
 * names a ride (RIDE_CONTEXT, see ordersRide). A course subject after z/do/na ("Zamów kurs z
 * programowania online"), "Zamów kurs angielskiego online" and plural "kursy" are products.
 */
const RIDE_ORDER_ROUTE = new RegExp(
  "(?<![a-z0-9])zamow kurs(?:\\s+online)?\\s+(?:na lotnisko|na dworzec|na stacje|z lotniska|z dworca" +
    "|do centrum|do domu|do hotelu|pod (?:adres|wskazany)|przez aplikacj\\S*|taxi|taksowk\\S*)(?![a-z0-9])",
);
const RIDE_ORDER_BARE = /(?<![a-z0-9])zamow kurs(?:\s+online)?(?=$|\s+\|)/;
/** Ride wording that makes a bare "Zamów kurs (online)" a ride ("Taxi - zamów kurs online"). */
const RIDE_CONTEXT = ["taxi", "taksowk*", "przejazd*", "uber"] as const;
/**
 * Taxi and ride-hailing drivers and their licences or training ("Kurs na taksówkarza - zamów kurs
 * online", "Szkolenie dla kierowców taxi", "Licencja taxi", "Kurs przewozu osób Uber", "Order taxi
 * driver training online"): the ride words qualify the driver or the course, so they are removed
 * before the ride checks of ordersOnline. "Zamów kurs taxi online", "Taxi - zamów kurs online" and a
 * driver's own "Kierowca taxi - zamów kurs online" still order a ride.
 */
const DRIVER_TRAINING_SPAN = new RegExp(
  "(?<![a-z0-9])(?:taksowkarz\\S*|(?:taxi|cab|uber)\\s+drivers?|(?:(?:dla|na)\\s+kierowc|licencj)\\S*\\s+(?:taxi|uber\\S*|taksowk\\S*)" +
    "|(?:kurs\\S*|szkoleni\\S*|licencj\\S*)\\s+(?:na\\s+|z\\s+)?przewoz\\S*\\s+osob\\S*(?:\\s+(?:taxi|uber\\S*))?)(?![a-z0-9])",
  "g",
);
/**
 * Objects ordered next to a booking that are not sold in a shop: prescriptions, trials and demos,
 * brochures and transfers ("Umów wizytę lub zamów receptę online", "Book a viewing or order a brochure
 * online", "Book a room or order an airport transfer online"). Used only for the later items of a
 * booked feature (see ordersOnline), so a standalone "Zamów receptę online" keeps its outcome.
 */
const BOOKED_NON_SALE_CONTEXT = [
  "recept*",
  "prescription*",
  "trial*",
  "demo*",
  "transfer*",
  "brochure*",
  "broszur*",
] as const;
/**
 * Free information material ("Order a free brochure online"); printed brochures may be a print shop's
 * products. Like NON_SALE_ORDER_CONTEXT it covers only its own list item ("Order a free brochure or
 * buy books online" sells the books, see ordersOnline).
 */
const FREE_MATERIAL_CONTEXT = [
  "free brochure*",
  "free leaflet*",
  "bezplatna broszura",
  "bezplatne broszury",
  "bezplatna ulotka",
  "bezplatne ulotki",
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
  ...FREE_MATERIAL_CONTEXT,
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
  "sell yours",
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
const MAIL_SUBSCRIPTION_TERMS = [
  ...SUBSCRIPTION_TERMS,
  "subscription*",
  "subscribe*",
] as const;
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
const PRICE_LIST_TERMS = [
  "plan",
  "plans",
  "pricing",
  "price*",
  "cennik*",
  "ceny",
  "cena",
  "fee",
  "fees",
] as const;
/** An offer of subscription packages ("Oferta abonamentów", "Abonament medyczny - pakiety") presents them like a price list. */
const SUBSCRIPTION_OFFER_TERMS = [
  "offer",
  "offers",
  "ofert*",
  "package*",
  "pakiet*",
] as const;
/**
 * "Abonament internetowy" is an internet-access product (an ISP's offer), so its "internet" says
 * what is subscribed to, not that the subscription is bought online.
 */
const INTERNET_SUBSCRIPTION =
  /(?<![a-z0-9])(?:subskrypc|abonament|prenumerat)\S*\s+internet\S*/g;

/**
 * Vouchers that the website does not sell: sold in store ("Gift cards available in store", "Bony
 * podarunkowe do kupienia w salonie"), accepted as payment ("We accept Multisport vouchers") or
 * given away as a discount ("Discount voucher for newsletter subscribers").
 */
const OFFLINE_VOUCHER_CONTEXT = [
  "in store",
  "in our store",
  "in the store",
  "in shop",
  "in our shop",
  "in the shop",
  "in salon",
  "in our salon",
  "in the salon",
  "at the salon",
  "at reception",
  "at the reception",
  "at the counter",
  "at our counter",
  "front desk",
  "na miejscu",
  "w salonie",
  "w sklepie",
  "w lokalu",
  "w recepcji",
  "na recepcji",
  "stacjonarn*",
  "accept*",
  "akceptuj*",
  "przyjmujemy",
  "discount voucher*",
  "voucher rabatow*",
  "vouchery rabatow*",
  "bon rabatow*",
  "bony rabatow*",
] as const;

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
  // Bank-account phrases, no bare "bank*": a food bank ("Donate to the food bank", "Bank żywności")
  // takes donations like any charity.
  "bank account*",
  "bank details",
  "banking details",
  "konto bankow*",
  "konta bankow*",
  "kont bankow*",
  "koncie bankow*",
  "dane bankow*",
  "danych bankow*",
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
const SIGN_UP_TERMS = [
  "sign up",
  "signup",
  "register",
  "registration",
  "rejestrac*",
  "zapisz sie",
] as const;
const MEMBERSHIP_TERMS = ["membership*"] as const;
/** A membership that costs money, so the site also takes payments. Polish "członkostwo" counts only here. */
const PAID_MEMBERSHIP = new RegExp(
  "(?<![a-z])(?:paid (?:[a-z]+ ){0,2}membership|(?:od)?platn[a-z]+ (?:[a-z]+ )?czlonkostw[a-z]*|" +
    // Not "Membership dues are paid at the club", nor "... by the employer".
    "membership (?:[a-z]+ ){0,2}paid(?! by(?![a-z]))(?! (?:at|in|on)(?![a-z])(?!(?: [a-z0-9]+)* (?:online|website|web site|app|advance|full|instalments|installments)(?![a-z]))))",
);
/**
 * Classes, lessons, training sessions and patients turn a sign-up into booking ("Sign up for classes",
 * "Zapisz się na trening", "Rejestracja pacjentów online"), like "zapisy na zajęcia". Whole words
 * "class"/"classes" ("classic" is not a class); no bare "trial" ("Free trial signup" is a SaaS account), no
 * "training" or "trening*" ("Sign up for training platform", "Zapisz się na plan treningowy"), and no bare
 * "session" (sessions of a conference are registered for in a form).
 */
const BOOKING_SIGN_UP_CONTEXT = [
  "class",
  "classes",
  "lesson*",
  "zajeci*",
  "zajec",
  "lekcj*",
  "trening",
  "treningi",
  ...["trial", "taster", "training", "workout", "fitness", "yoga", "pilates", "coaching", "therapy", "massage", "photo"].map((kind) => `${kind} session*`),
  ...["coachingow*", "terapeutyczn*", "treningow*", "jogi", "pilatesu", "masazu", "zdjeciow*"].map((kind) => `sesje ${kind}`),
  "trial training*",
  "pacjent*",
  "patient*",
] as const;

/** A prepared text without the sessions that members only watch ("Sign up and watch our training sessions", "Zapisz się do klubu, treningi wideo"). */
const withoutWatched = (text: string): string =>
  text
    .split(" | ")
    .map((clause) => clause.replace(/(?<![a-z])(?:watch|oglada[a-z]*|obejrz[a-z]*) .*$/, " "))
    .filter((clause) => containsTerm(clause, SIGN_UP_TERMS) || !/(?<![a-z])(?:videos?|wideo)(?![a-z])/.test(clause))
    .join(" | ");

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
const COURSE_TERMS = [
  "course",
  "courses",
  "kurs",
  "kursy",
  "kursu",
  "kursow",
] as const;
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

export const SOCIAL_NETWORKS = ["facebook", "instagram", "linkedin", "tiktok", "youtube", "twitter", "pinterest"] as const;
/** Where private messages are sent without the site ("Prywatne wiadomości na Facebooku"). */
const MESSAGE_NETWORKS = [...SOCIAL_NETWORKS, "messenger", "whatsapp"].map((network) => `${network}*`);
/** Social-media links ("Find us on Facebook") are a standard page, not the maps capability. */
const SOCIAL_TERMS = [...SOCIAL_NETWORKS, "social*", "socjal*"] as const;
/** The client's accounts on social networks ("Konto na Instagramie") are pages elsewhere, not user accounts of the site. */
const SOCIAL_ACCOUNT_TERMS = [
  ...["social", "social media", ...SOCIAL_NETWORKS].map((network) => `${network} account*`),
  ...["social media", ...SOCIAL_NETWORKS].flatMap((network) => [`account on ${network}`, `accounts on ${network}`]),
  ...["social media", ...SOCIAL_NETWORKS].flatMap((network) => [`konto ${network}*`, `konta ${network}*`]),
  ...SOCIAL_NETWORKS.flatMap((network) => [`konto na ${network}*`, `konta na ${network}*`, `konto firmowe na ${network}*`]),
  ...["w mediach spolecznosciowych", "w social media*"].flatMap((place) => [`konto ${place}`, `konta ${place}`]),
  "konta spolecznosciowe",
] as const;
/**
 * A text of nothing but the words such a page or link is told with ("Contact us via our Facebook account"). Any other word
 * leaves the accounts to the site: the visitors may log in with theirs ("Comments with a Facebook account") or connect them
 * ("Linking Instagram accounts").
 */
const SOCIAL_PAGE_WORDS = [
  ...SOCIAL_NETWORKS.map((network) => `${network}[a-z]*`),
  ...["social", "media", "mediach", "spolecznosciow[a-z]*", "accounts?", "konto", "konta", "firmowe"],
  ...["our", "us", "nasz", "nasze", "we have", "mamy", "an?", "the", "and", "i", "on", "in", "na", "w"],
  ...["via", "by", "through", "using", "przez", "with", "link do"],
  ...["page", "footer", "news", "photos", "feed", "follow", "contact", "kontakt"],
];
const SOCIAL_PAGE = new RegExp(`^(?:(?:${SOCIAL_PAGE_WORDS.join("|")})(?![\\p{L}\\d])[^\\p{L}\\d]*)+$`, "u");

/** Marketplaces, where a client may have a shop that is no part of the site. */
export const MARKETPLACE_TERMS = ["etsy", "amazon", "allegro", "ebay", "olx", "vinted"] as const;

/**
 * Social networks, marketplaces and review sites: "Find us on Etsy" or "Find us on TripAdvisor" is
 * a link to a listing (a standard page), not the maps capability ("Find us on Google Maps" is).
 */
const LISTING_PLATFORM_TERMS = [
  ...SOCIAL_TERMS,
  "google",
  ...MARKETPLACE_TERMS,
  "tripadvisor",
  "yelp",
  "booking.com",
  "airbnb",
  "spotify",
  "soundcloud",
  "behance",
  "dribbble",
] as const;

/** An HTML sitemap page ("Site map", "Mapa strony") is a standard page, not the maps capability. */
const SITEMAP_TERMS = [
  "site map*",
  "sitemap*",
  "mapa strony",
  "mapy strony",
  "mapa witryny",
  "mapy witryny",
] as const;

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
const SEO_TERMS = [
  "google",
  "bing",
  "search engine*",
  "seo",
  "pozycjonowan*",
] as const;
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
  "dane bankow*",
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

/** What a site lists, in the forms these phrases take; no services, prices or plans, which a page may compare too. */
const LISTED_ITEM =
  "(?:(?:products?|offers?|job offers?|jobs?|listings?|vacanc(?:y|ies)|properties|property|events?|reviews?|models?|catalog(?:ue)?s?)(?![a-z])" +
  "|(?:produkt|ofert|ogloszen|wydarzen|opini|nieruchomosc|katalog)[a-z]*(?![a-z]))";
/** The same and what else a visitor narrows down: people, classes and projects. */
const FILTERED_ITEM =
  `(?:${LISTED_ITEM}|(?:doctors?|specialists?|trainers?|instructors?|lawyers?|classes|courses?|projects?|schedule|timetable|agenda|menu|portfolio|case studies)(?![a-z])` +
  "|(?:lekarz|specjalist|trener|instruktor|prawnik|zajec|kurs|realizacj|projekt|harmonogram|uslug)[a-z]*(?![a-z]))";
const EXCHANGED_ITEM = `(?:${LISTED_ITEM}|(?:orders?|price lists?)(?![a-z])|(?:cennik|zamowie)[a-z]*(?![a-z]))`;
/** Whose workspace it is, one person ("Panel lekarza"): "Panel ekspertów" and "Panel discussion speakers" are talks. */
const PROFESSIONAL = "(?:lekarza|trenera|instruktora|prawnika|adwokata|notariusza|terapeuty|specjalisty)";
const PROFESSIONALS = "(?:lekarzy|trenerow|instruktorow|prawnikow|adwokatow|notariuszy|terapeutow|specjalistow)";
const PROFESSION = "(?:doctor|physician|trainer|instructor|therapist|lawyer|attorney|solicitor|specialist)";
/** Stems of country names in both languages, as they stand after a preposition. */
const COUNTRY =
  "(?:(?:" +
  "chin|turc|turk|wloch|ital|niem|german|japon|japan|azj|asia|europ|indi(?!v)|hiszpan|spain|portugal|franc[jeu]|" +
  "pol(?:sk|and)|czech|slowac|slovak|slowen|sloven|ukrain|litw|lithuan|lotw|latvia|eston|wegier|wegr|hungar|" +
  "rumun|roman|bulgar|chorwac|croat|serb|grec|greec|cypr|austri|szwajcar|switz|holand|niderland|netherland|" +
  "belg|luksemburg|luxemb|irland|ireland|szkoc|scotland|angli|england|brytan|brit|dani|denmark|szwec|swed|" +
  "norweg|norw|finland|island|iceland|skandynaw|scandinav|ameryk|americ|kanad|canad|meksyk|mexic|brazyl|brazil|" +
  "argent|united (?:states|kingdom)|afryk|africa|egip|egyp|marok|morocc|izrael|israel|emirat|kore|tajland|thai|" +
  "wietnam|vietnam|indonez|tajwan|taiwan|austral|balkan" +
  ")[a-z]*|usa|us|uk|eu|ue|unii)";
/** What goods are and where they come from or go to: an importer's trade ("Import of products from China"), no exchange of data. */
const TRADE_PLACE =
  "(?:(?:roln|spozywcz|mlecz|miesn|przemyslow|tekstyln)[a-z]*|" +
  `(?:z|ze|do|na|from|to|into|in) (?:(?:the|wielkiej|great|south|north|east|west|poludniow|polnocn|wschodni|zachodni)[a-z]* )?${COUNTRY}(?! (?:[a-z]+ )?(?:portal|system|serwis|sklep|platform|baz|api|marketplace|website|shop|warehouse|feed))|` +
  "za granice|zza granicy|na (?:rynki|rynek)|(?:to|from) (?:foreign|other countries)|(?:to|from|do|z) (?:over |ponad )?[0-9]+ (?:countries|kraj[a-z]*)|worldwide|abroad|overseas|internationally|" +
  "(?:directly|prosto|bezposrednio) (?:from|od) (?:(?:local|small|the|our|nasz[a-z]*|lokaln[a-z]*) )?(?:growers|producers|farmers|makers|manufacturers|producent|rolnik|plantator|wytworc)[a-z]*(?! (?:przez|via|through|by|as|xml|csv|api|feed)(?![a-z])))";
/** Filters that are goods, by what stands before and after the word. */
const GOODS_FILTER = "air|oil|water|fuel|hepa|carbon|charcoal|cabin|coffee|dust|sand|pool";
const FILTERED_MATTER =
  "powietrza|wody|oleju|paliwa|hepa|weglow[a-z]*|kabinow[a-z]*|osmotyczn[a-z]*|uv|spf|do (?:wody|powietrza|kawy|oleju|basen[a-z]*|akwari[a-z]*|odkurzacz[a-z]*)|" +
  "for (?:the )?(?:water|air|oil|vacuum[a-z]*|aquariums?|pools?|coffee|boilers?)";
/** Behind "opinii": what an expert writes for a client ("Wystawianie opinii psychologicznych"), and no review by a visitor. */
const EXPERT_OPINION =
  "(?:(?:psycholog|pedagog|lekarsk|medyczn|bieg|sadow|technicz|rzeczoznaw|prawn)[a-z]*|o stanie|(?:i|oraz) (?:orzecze|ekspertyz|zaswiadcze|diagnoz)[a-z]*)(?![a-z])";
/**
 * Functions told with nothing but a page word ("Product filters", "Import ofert z Asari", "Panel lekarza"). Without them
 * the page word wins, and the function is in no workflow and no question. They are phrases and no
 * CUSTOM_FUNCTIONALITY_TERMS: "Oferta filtrów powietrza", "Import and export services" and "Compare pricing plans" are
 * pages, and "Application form with e-mail notification" is a form.
 */
const PAGE_FUNCTION = new RegExp(
  `(?<![a-z0-9])(?:${[
    // Filters, sorting and comparison of what is listed.
    `(?<!(?<![a-z0-9])(?:${GOODS_FILTER}|uslug[aieo]|uslugi|service|services) )(?:filter|filtering|sort|sorting|filtrowanie|filtrowania|filtruj|sortowanie|sortowania|sortuj)(?: (?:and|i|oraz) (?:filtering|sorting|filtrowanie|sortowanie))?(?: (?:of|the|our|all|wszystkich|naszych))* ${FILTERED_ITEM}`,
    "(?:filter|filtering|filtrowanie|filtrowania) (?:by|wedlug|po)(?![a-z])",
    `(?:product|offer|job|listing|property|event|catalog|catalogue|category|price|advanced) filters?(?! (?:${FILTERED_MATTER})(?![a-z]))(?![a-z])`,
    `filters (?:for|on|in|of) (?:(?:the|our) )?${FILTERED_ITEM}`,
    "(?:filter|sort)able(?![a-z])",
    `(?:z )?mozliwosc(?:i|ia)? (?:(?:latwego|szybkiego) )?(?:filtrowania|sortowania|porownania|porownywania)(?![a-z])`,
    `mozliwosc(?:i|ia)? (?:dodania|dodawania|wystawienia|wystawiania|oceny|oceniania|zapisania) (?:[a-z]+ )?${LISTED_ITEM}(?! ${EXPERT_OPINION})`,
    "(?:allergen|dietary|size|colou?r|date|location) filters?(?![a-z])",
    `${FILTERED_ITEM} (?:[a-z]+ )?(?:with (?:(?!(?:${GOODS_FILTER}|uv|spf)(?![a-z]))[a-z]+ )?(?:filter(?:s|ing)|sorting)|z (?:filtrami|filtrowaniem|sortowaniem|filtrem (?:ceny|cen|kategorii|lokalizacji|daty|rozmiaru)))(?! (?:${FILTERED_MATTER})(?![a-z]))(?![a-z])`,
    "filtry (?:produktow|ofert|ogloszen|katalogu|wyszukiwania|kategorii)",
    `compar(?:e|ing) (?:(?:the|our|your|selected|different) )*${LISTED_ITEM}`,
    "(?:product|offer|model|property) comparisons?(?![a-z])",
    `comparison of (?:(?:the|our|selected) )*${LISTED_ITEM}`,
    `porownywani[ea](?![a-z])|porownywark[a-z]*|(?:porownaj|porownanie) (?:wybrane |wybranych )?${LISTED_ITEM}`,
    // Messages the site sends when something changes.
    "(?:e ?mail|sms|text|push|price|job|product|offer|stock|availability|event)(?: [a-z]+)? (?:alerts|notifications)(?![a-z])",
    "(?:alerts?|notifications?) (?:about|for|on|when|of)(?![a-z])",
    "powiadomien[a-z]*(?![a-z]| (?:parafialn|duszpasterski|o (?:smierci|pogrzeb|slub|zgon))[a-z]*)|powiadamiani[a-z]+|alerty(?![a-z])|alert(?:u|em)? o(?![a-z])",
    // Data that comes from or goes to another system. "Price list synced with our ERP" stays a page: the plan names the system there.
    `(?:import|export|eksport|importu|eksportu|importing|exporting|(?:im|eks)portowani[ea]|sync|synchroni[sz](?:e|ing|ation)|synchronizacj[aei]|synchronizowani[ea])(?: (?:of|the|our|all|and|i|oraz|import|export|eksport))* (?!(?<=^export )offer$)${EXCHANGED_ITEM}(?! ${TRADE_PLACE}(?![a-z]))`,
    `(?:product|offer|listing|order|event|review|catalog|catalogue|price list) (?:data )?(?:import|export|sync|synchroni[sz]ation)(?![a-z])(?! (?:${TRADE_PLACE}|services?|company|companies|markets?|manager|department)(?![a-z]))`,
    "(?:import|export|eksport)[a-z]* (?:[a-z]+ ){0,4}(?:csv|xml|excela?|xlsx?|json|erp|baselinkera?)(?![a-z])",
    // What a visitor keeps for later.
    `(?:saved?|saving) (?:(?:the|their|favou?rite) )*${LISTED_ITEM}`,
    `(?:zapisan[eya]|zapisywanie|obserwowan[aey]|obserwowanie|(?<!nasze )ulubione) (?:wybranych )?${LISTED_ITEM}`,
    "(?:to favou?rites|do ulubionych|wish ?lists?|list[aey] zyczen)(?![a-z])",
    // A place to work in, for one person of the staff.
    `(?:panel|kalendarz|terminarz) (?:dostepnosci )?(?:${PROFESSIONAL}|dla ${PROFESSIONAL}|dla ${PROFESSIONALS})(?![a-z])`,
    `kalendarz (?:dostepnosci )?${PROFESSIONALS}(?! dyzurn)(?![a-z])`,
    "(?:biezac|aktualn)[a-z]* (?:dostepnosc|stan)[a-z]* (?:produkt|towar|magazyn)[a-z]*(?![a-z])",
    `integracj[aei] (?:[a-z]+ )?${EXCHANGED_ITEM} z(?:e)? `,
    `${PROFESSION}(?:['’]?s['’]?)? (?:panel(?! (?:discussion|talk|debate))|(?:availability )?calendar)(?![a-z])`,
    // Questions put to someone. "Questions to ask a lawyer" is an article, so only at the start.
    "^ask (?:an?|the)(?! (?:team|staff))(?![a-z])",
    "zadaj pytanie|zadawani[ea] pytan",
    // Documents made for the visitor. Leads, traffic and energy are generated by a firm, not by its site.
    "generowani[ea](?! (?:leadow|popytu|ruchu|sprzedazy|energii|pradu|ciepla|przychodow|zyskow|oszczednosci)(?![a-z]))",
    "(?:generat(?:e|es|ing)|generation of) (?:(?:an?|the|your|own|pdf|personal) )*(?:certificates?|offers?|price lists?|documents?|documentation|quotes?|product|catalog(?:ue)?s?|schedules?|contracts?)(?![a-z])",
    "(?:certificate|document|documentation|offer|contract|catalog(?:ue)?) generation(?![a-z])",
    "version(?:ed|ing)(?![a-z])|wersjonowan[a-z]*",
    // Prices of one customer. "Usługi, ceny indywidualne" says that the price is agreed.
    "(?:customer|client|buyer|partner|contract) specific (?:pric|offer|discount|catalog)[a-z]*",
    "individual (?:prices|pricing|price lists?) (?:for|per) (?:[a-z]+ )?(?:customers?|clients?|partners?|buyers?)(?![a-z])",
    "(?:prices|pricing|price lists?) per (?:customer|client|partner)(?![a-z])",
    "indywidualn[a-z]* (?:cenniki|cennikow|(?:ceny|cennik)(?: [a-z]+)? dla)(?![a-z])|ceny indywidualne dla(?![a-z])",
    // What visitors and firms add themselves. "Add a testimonials section" and "Dodaj opinie klientów" instruct us.
    `(?:sellers|vendors|users|customers|clients|members|visitors|patients|employers|companies|organi[sz]ers|partners|artists) (?:can|may) (?:add|post|submit|upload|publish|list|rate|review|write|edit|manage)(?![a-z])`,
    `(?:sellers|vendors|users|customers|clients|members|employers|companies|organi[sz]ers|partners|artists) (?:add|post|submit|upload|publish|list|edit|manage) (?:their|own)(?![a-z])`,
    `list their own(?![a-z])`,
    `(?:customers|clients|users|members|visitors|patients|buyers) (?:rate|review)(?![a-z])`,
    `(?:allow|let|letting|allowing) (?:(?:our|your|the) )?(?:customers|clients|users|members|visitors|patients|buyers) (?:to )?(?:add|post|submit|upload|publish|rate|review|write|edit)(?![a-z])`,
    `(?:user|customer|member|visitor) (?:submitted|generated|contributed)(?![a-z])`,
    `${LISTED_ITEM} (?:left|submitted|added|posted) by (?:(?:our|the|verified) )?(?:customers|clients|users|members|visitors|patients|buyers)(?![a-z])`,
    `${LISTED_ITEM} (?:dodawan|zglaszan|wystawian|zamieszczan)[a-z]* przez(?! (?:nas(?![a-z])|(?:nasz[a-z]* )?(?:pracowni|wlascicie|biuro|redakcj|administra|zespol)))(?![a-z])`,
    "(?:sprzedawcy|sprzedajacy|uzytkownicy|klienci|czlonkowie|pracodawcy|firmy|pacjenci|organizatorzy|partnerzy|kontrahenci|artysci) (?:(?:moga|sami|samodzielnie) )*(?:doda(?:ja|wac|c)|wystawi(?:aja|ac|c)|oceni(?:aja|ac|c)|(?:o)?publik(?:uja|owac)|zamieszcza(?:ja|c)|zamiescic|edyt(?:uja|owac)|porown(?:uja|ywac|ac))(?![a-z])",
    // An expert writes opinions and a host moderates events; visitors do both on a site as well.
    `(?:doda(?:wa)?ni[ea]|wystawi[ae]ni[ea]|oceniani[ea]|(?:moderacj[aei]|moderation of)(?! (?:wydarzen|events)(?! (?:[a-z]+ )*(?:przez|dodan|dodawan|zgloszon|zglaszan|added|submitted|posted|by)))) (?:[a-z]+ )?${LISTED_ITEM}(?! ${EXPERT_OPINION})`,
    `(?:submit|submitting|posting|leave|leaving|write|writing) (?:(?:an?|your|their|own|new|product|customer) )*(?:reviews?|testimonials?|offers?|job offers?|listings?|events?)(?![a-z])`,
    "post (?:an?|your) (?:[a-z]+ )?(?:offer|listing|review|event|vacancy)(?![a-z])",
    "add (?:a|your) (?:[a-z]+ )?(?:review|testimonial|listing|job offer)(?! (?:section|page|carousel|slider)s?)(?![a-z])",
    "(?:dodaj|zglos|zostaw|wystaw|napisz) (?:nam )?(?:swoj[a-z]* |wlasn[a-z]* )?(?:opinie|oferte|ogloszenie|wydarzenie)(?! (?:klient|nasz|o nas))(?![a-z])",
  ].join("|")})`,
);
/** A smallest order is a rule of the basket, unless it stands in a price list or in the terms. */
const MINIMUM_ORDER = /(?<![a-z])(?:minimum order|minimaln[a-z]+ (?:kwot|wartosc|ilosc)[a-z]* zamowien)/;
/** Names of that page, wherever the feature has them: they hold what stands beside them ("Price list, minimum order of 20 pieces"). */
const ORDER_TERMS_PAGE = ["cennik*", "price list*", "pricing", "terms*", "regulamin*", "warunk*"] as const;
/**
 * Words that name it only beside the smallest order or as a whole clause ("Delivery information, minimum order 50 zl"):
 * "Free delivery over 50 zl" behind "Minimum order value check." is another matter.
 */
const DELIVERY_TERMS = ["information", "informacj*", "delivery", "dostaw*", "shipping"] as const;
const DELIVERY_PAGE = /^(?:(?:information|informacj[a-z]*|delivery|dostaw[a-z]*|shipping|and|on|about|i|o)(?: |$))+$/;
/**
 * Reviews on another site ("Leave us a review on Google") are a link, unless this site is named beside it ("... on Google or on
 * our website"). The words between hold no second review and no "and".
 */
const REVIEWED_ELSEWHERE = new RegExp(
  "(?<![a-z])(?:reviews?|testimonials?|opini[a-z]*) (?:(?!(?:review|testimonial|opini)|(?:and|or|i|oraz|lub)(?![a-z]))[a-z]+ ){0,5}(?:on|na|w) (?:portalu )?" +
    "(?:google|facebook|tripadvisor|booking|yelp|trustpilot|znanylekarz)[a-z]*(?![a-z])" +
    "(?!(?: [a-z]+){0,4} (?:and|or|i|oraz|lub|albo) (?:here|tu|tutaj|u nas|(?:on|na) (?:(?:the|our|this|nasz[a-z]*|tej) )?(?:site|website|page|stron[a-z]*))(?![a-z]))",
  "g",
);

/** The clauses of a prepared text, each up to its first negator: what follows is refused ("Import ofert bez duplikatów" keeps the import), but not after "not only". */
function beforeNegators(text: string): string {
  return text
    .split(" | ")
    .map((clause) => {
      const words = clause.split(" ");
      const at = words.findIndex((word, index) => NEGATORS.has(word) && !/^(?:only|just|tylko)$/.test(words[index + 1] ?? ""));
      return at < 0 ? clause : words.slice(0, at).join(" ");
    })
    .join(" | ");
}

/** True when a clause that names one of `terms` also names one of `context`: a link to Facebook in another clause says nothing of them. */
const besideTerms = (text: string, terms: readonly string[], context: readonly string[]): boolean =>
  beforeNegators(text)
    .split(" | ")
    .some((clause) => containsTerm(clause, terms) && containsTerm(clause, context));

const PAID_ACCESS = anyTerm(PAID_ACCESS_TERMS);
const PRICES_ONLY = /^(?:(?:nasz|our|the) )?(?:cennik|ceny|price list|pricing|prices)$/;
/** "Płatne ogłoszenia, cennik": two things wanted. A dash says what the page is ("Płatne członkostwo - cennik"). */
const PRICES_BESIDE = /[,;]\s*(?:(?:nasz|our|the)\s+)?(?:cennik|ceny|price list|pricing|prices)\s*(?=$|[,;.])/i;
/**
 * True when a prepared text is the price list of what is paid for ("Cennik płatnego dostępu", "Paid membership plans"), so
 * nothing is paid on that page. A price list joined to it ("Paid listings with a price list") leaves the payment wanted.
 */
function pricesOf(text: string, paid: RegExp, beside: boolean): boolean {
  return beforeNegators(text)
    .split(" | ")
    .some((clause) => {
      if (PRICES_ONLY.test(clause)) return !beside;
      const match = paid.exec(clause);
      if (!match) return false;
      const before = clause.slice(0, match.index);
      const [after = ""] = clause.slice(match.index + match[0].length).split(/ (?:with|and|to|for|z|ze|i|oraz|do|dla) /);
      return containsTerm(after, PRICE_LIST_TERMS) || (containsTerm(before, PRICE_LIST_TERMS) && !/ (?:with|and|z|ze|i|oraz) $/.test(before));
    });
}

/** Where a panel is a talk ("Panel prawnika - program konferencji"). */
const TALK = /(?<![a-z])(?:konferenc|conference|kongres|congress|debat|prelegen|speakers)/;
/** A clause that calls the one before it what the client does for others ("Generowanie dokumentów - usługi"). */
const OFFERED = /^(?:(?:nasze|our) )?(?:uslugi|services)$/;

/** True when a prepared text names a smallest order as a rule of the basket (MINIMUM_ORDER). */
function limitsOrders(text: string): boolean {
  const clauses = text.split(" | ");
  return (
    clauses.some((clause) => MINIMUM_ORDER.test(beforeNegators(clause)) && !containsTerm(clause, DELIVERY_TERMS)) &&
    !clauses.some((clause) => DELIVERY_PAGE.test(clause)) &&
    !containsTerm(text, ORDER_TERMS_PAGE)
  );
}

/** A clause with a function (PAGE_FUNCTION) of the site itself: where reviews stand on another site, the rest must name something. */
function asksFunction(clause: string): boolean {
  const own = clause.replace(REVIEWED_ELSEWHERE, " ").replace(/ +/g, " ").trim();
  return PAGE_FUNCTION.test(own) && (own === clause || LISTED.test(own));
}
const LISTED = new RegExp(`(?<![a-z])${LISTED_ITEM}`);
/** An order by phone or mail needs nothing on the site ("Order cleaning by phone"). */
const ORDERED_BY_PHONE = /(?<![a-z])(?:by (?:phone|telephone|e ?mail)|telefoniczn[a-z]*|mailem|mailowo)(?![a-z])/;

/** True when a prepared text asks for a function though its only known word is that of a page (PAGE_FUNCTION). */
export function namesPageFunction(text: string): boolean {
  const talk = TALK.test(text);
  const wanted = beforeNegators(text).split(" | ");
  const clauses = wanted.map((clause, index) => {
    const offered = OFFERED.test(wanted[index + 1] ?? "");
    return clause.replace(talk ? /(?<![a-z])panel(?![a-z])/g : /$/, " ").replace(offered ? /(?<![a-z])(?:generowani[ea]|generation)(?![a-z])/g : /$/, " ").trim();
  });
  return (
    clauses.some(
      (clause) => asksFunction(clause) || (ordersService(clause) && !(ORDERED_BY_PHONE.test(clause) && !containsTerm(clause, ONLINE_CONTEXT))),
    ) || limitsOrders(text)
  );
}

/** What a sign-up opens an account for, though an activity stands beside it ("Sign up for the yoga app"). */
const NO_ACTIVITY =
  "(?:platform|app(?![a-z])|apps|aplikac|course|kurs|plan|program|newsletter|teacher|instructor|instruktor|training|szkol|studies|studia|communit|spoleczn|club|klub|membership|czlonkostw|abonament|karnet|subscri|challenge|wyzwan|portal|serwis|forum|account|konto|alert|news|updates|publi[ck])";
const PREPOSITION = "(?:online|now|today|here|teraz|dzis|tutaj|with|at|in|on|from|by|via|for|and|or|of|about|w|we|z|ze|u|dla|przez|do|od|i|lub|oraz|na|o)(?![a-z])";
/**
 * The rest of a sign-up for one activity ("Sign up for hot yoga", "Zapisz się na masaż pleców", "Zapisz się do lekarza"),
 * and not for a plan, a course or a platform. An English activity is the last noun: "yoga videos" and "massage exam" are none.
 */
const SIGN_UP_FOR_ACTIVITY = new RegExp(
  `(?<![a-z])(?:(?:for|na) (?:(?!${NO_ACTIVITY}|${PREPOSITION})[a-z]+ ){0,4}(?:yoga|pilates|zumba|massages?|therapy|consultations?|haircuts?|manicures?|pedicures?|facials?|` +
    `(?:joge|zumbe|masaze?|terapie|strzyzenie|paznokcie|konsultacj[ae])(?: (?!${NO_ACTIVITY}|${PREPOSITION})[a-z]+){0,3})(?=$| (?:\\||${PREPOSITION}))|` +
    "do (?:(?:nasz[a-z]*|swoj[a-z]*) )?(?:lekarza|dentysty|stomatologa|specjalisty|fizjoterapeuty|psychologa|dietetyka|weterynarza|fryzjera|barbera|kosmetyczki|kosmetologa|masazysty)(?![a-z]))",
);

/** True when a function is asked for beside a payment on site ("Kalkulator raty, płatność w salonie"), so the feature is no page. */
const namesFunction = (text: string): boolean =>
  containsTerm(beforeNegators(text), CUSTOM_FUNCTIONALITY_TERMS) || namesPageFunction(text);

/** Order capabilities canonically (CAPABILITIES order) and drop duplicates. */
function canonicalOrder(capabilities: Iterable<Capability>): Capability[] {
  const set = new Set(capabilities);
  return CAPABILITIES.filter((capability) => set.has(capability));
}

/**
 * Polish genitives of account and language wording ("Bez kont użytkowników", "Bez strefy klienta",
 * "Bez tłumaczeń"): "bez" and "brak" govern the genitive, so these forms name the capability in a
 * plain refusal (PLAIN_GROUPS). They are no positive keywords, and any other negation leaves them.
 */
const GENITIVE_ACCOUNT_TERMS = [
  "kont",
  "panelu klienta",
  "strefy klienta",
  "portalu klienta",
  "profilu klienta",
  "profilu uzytkownika",
  "strefy pacjenta",
  "portalu pacjenta",
] as const;
const GENITIVE_TRANSLATION_TERMS = ["tlumaczen"] as const;

/**
 * Capability-related keyword groups. A negation ("No online payments", "Bez logowania") is only
 * applied when the negated words name one of them, and it never reaches past a different group
 * ("Rezerwacja online bez logowania" keeps the booking).
 */
const NEGATABLE_GROUPS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ...CAPABILITIES.map(
    (capability) => [capability, CAPABILITY_KEYWORDS[capability]] as const,
  ),
  ["booking", [...TABLE_BOOKING_TERMS, ...BARE_BOOKING_VERBS]],
  ["e-commerce", [...SHOP_WORDS, ...ORDERING_TERMS, ...SELL_VERBS]],
  ["payments", SUBSCRIPTION_TERMS],
  ["user-accounts", [...SIGN_UP_TERMS, ...MEMBERSHIP_TERMS]],
  ["contact-form", [...FORM_TERMS, ...QUOTE_TERMS]],
  ["file-downloads", DOWNLOAD_VERBS],
];
/** NEGATABLE_GROUPS with the forms that name a whole capability only in a plain refusal ("Bez kont klientów"). */
const PLAIN_GROUPS: typeof NEGATABLE_GROUPS = [
  ...NEGATABLE_GROUPS,
  ["user-accounts", GENITIVE_ACCOUNT_TERMS],
  ["multilingual", [...GENITIVE_TRANSLATION_TERMS, "multilingual support"]],
  ["file-downloads", ["file download*"]],
  ["gallery", ["galerii zdjec", "gallery of photo"]],
];

/**
 * One pattern per entry of NEGATABLE_GROUPS that matches when any of its keywords does. termGroups runs for every few
 * words after a negator, so it must not try the keywords one by one.
 */
const GROUP_PATTERNS = NEGATABLE_GROUPS.map(([group, terms]) => [group, anyTerm(terms)] as const);
/** The same for PLAIN_GROUPS, with the keywords themselves. */
const PLAIN_PATTERNS = PLAIN_GROUPS.map(([, terms]) => [anyTerm(terms), terms] as const);

function termGroups(text: string): ReadonlySet<string> {
  const normalized = normalizeText(text);
  return new Set(GROUP_PATTERNS.filter(([, pattern]) => pattern.test(normalized)).map(([group]) => group));
}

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
const LIST_CONNECTORS = new Set([
  "or",
  "nor",
  "and",
  "lub",
  "albo",
  "ani",
  "i",
  "oraz",
  "czy",
]);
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
const COMPLEMENT_PREPOSITIONS = new Set([
  "for",
  "on",
  "with",
  "of",
  "from",
  "za",
  "przy",
  "dzieki",
  "z",
  "na",
  "od",
]);
/**
 * Purpose words after the negated wording end the negation: what follows is what the visitor does
 * instead ("No account needed to book online", "Without registration you can book a table").
 */
const PURPOSE_MARKERS = new Set([
  "to",
  "you",
  "aby",
  "zeby",
  "mozesz",
  "mozna",
]);
const MODAL = new Set(["can", "may", "moze", "moga"]);
/** Words that negate the purpose clause after them ("No need to book"): the negation goes on. */
const NEED_WORDS = new Set(["need", "needs", "potrzeby"]);
/**
 * Fee and commission heads: "No booking fees", "Bez opłat rezerwacyjnych", "Bez prowizji od wpłat"
 * negate the fee, not the booking or payment it is charged on, so the capability is kept.
 */
const FEE_TERMS = [
  "fee",
  "fees",
  "commission*",
  "charge*",
  "surcharge*",
  "cost",
  "costs",
  "prowizj*",
  "oplat*",
  "doplat*",
  "koszt*",
] as const;
/** Polish negators that govern the genitive ("bez logowania", "brak sklepu"). */
const GENITIVE_NEGATORS = new Set(["bez", "brak"]);
/** Nominative "-cja"/"-cje" nouns ("rezerwacja", "rejestracje"); their genitive ends in "-cji". */
const NOMINATIVE_CJA = /cj[ae]$/;
/**
 * Negator + next word pairs that are not negations of what follows: "No more queues with online
 * booking", "Nie przegap nowości z bloga" (do not miss), "No-show deposits" and "No-code page
 * builder" (compound nouns).
 */
function isFalseNegation(word: string, next: string): boolean {
  if (word === "no") return /^(?:shows?|more|code)$/.test(next);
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

/** How the money is handed over; nothing that names another subject, so "Płatności i umawianie wizyt w gabinecie" keeps both. */
const PAID_HOW =
  "karta|kartami|karty|kart|platnicz[a-z]*|kredytow[a-z]*|debetow[a-z]*|gotowk[a-z]*|zblizeniow[a-z]*|terminalem|lub|albo|i|oraz|tylko|wylacznie|jedynie|takze|rowniez|mozliwa|dostepna|bezposrednio|dopiero|" +
  "by|with|in|using|a|the|your|credit|debit|bank|contactless|cards?|cash|only|or|and|is|are|accepted|possible|made|taken|directly|also";
/** The client's own rooms, the home of the customer to whom someone comes, or the moment goods are handed over. "Płatności w sklepie" is said of an online shop too. "In store" is left to click and collect (COLLECT_TERMS). */
const PREMISES =
  "(?:na|w|we) (?:(?:nasz[a-z]+|wszystkich|kazdym|kazdej|obu) ){0,2}(?:miejscu|gabine(?:cie|tach)|salon(?:ie|ach)|warszta(?:cie|tach)|kancelarii|klini(?:ce|kach)|przychodni(?:ach)?|poradni(?:ach)?|biur(?:ze|ach)|" +
  "(?<!platnosci w )sklep(?:ie|ach)(?! (?:internetow|online|www))|recepcji|lokal(?:u|ach)|studiu|studio|hotel(?:u|ach)|pensjona(?:cie|tach)|hostelu|schronisku|campingu|kempingu|polu namiotowym|osrodku|obiekcie|" +
  "restaurac(?:ji|jach)|kawiar(?:ni|niach)|cukierni(?:ach)?|piekarni(?:ach)?|siedzibie|plac(?:owce|owkach)|oddzia(?:le|lach)|zakladzie|urzedzie|sekretariacie|aptece|aptekach|szpitalu|pracowni|kwiaciarni|pralni|myjni|" +
  "klub(?:ie|ach)|silowni|basenie|stoku|lowisku|stadninie|stacji|kasie(?! (?:sklepu )?(?:internetow|online|www))|szkole|przedszkolu|zlobku|bibliotece|muzeum|kinie|teatrze|barze|pubie|taksowce|autobusie|busie|domu klienta)|" +
  "u (?:klient(?:a|ow)|kierowcy|kuriera|dostawcy|montera|serwisanta|fachowca|specjalisty|instruktora|trenera|lekarza|dentysty|stomatologa|weterynarza|fizjoterapeuty|notariusza|adwokata|prawnika|fryzjera|kosmetyczki|mechanika|przewodnika)|przy odbiorze|" +
  "(?:at|in|on) (?:(?:(?:any|all|each) of )?(?:the|our|your) (?:(?!(?:virtual|digital)(?![a-z]))[a-z]+ )?)?(?:clinics?|practices?|salons?|garages?|workshops?|offices?|studios?|surger(?:y|ies)|reception|front desk|desk|counter|venues?|door|hotels?|hostels?|guest ?houses?|campsites?|restaurants?|cafes?|premises|pharmac(?:y|ies)|theat(?:re|er)|cinema|vet['’]?s?|dentist['’]?s?|hairdresser['’]?s?|gyms?|(?:swimming )?pool|till|bar|taxi|cab|van|museum|library|nursery|school(?: office)?|box office|ticket (?:office|desk)|customer['’]?s (?:home|house))|" +
  "to (?:the|your|our) (?:driver|courier|fitter|technician|instructor|trainer)|" +
  "at (?:the|our|your) (?:shop|store)|on site|onsite|in person|on arrival|(?:on|at) (?:delivery|collection|pick ?up)";
/**
 * Cards a firm takes, told without a payment word. Other cards ("karty Multisport", "gift cards") are none, and "Accept
 * credit cards" tells the site to take them.
 */
const ACCEPTS_CARDS =
  "(?:we (?:also )?accept|akceptujemy|przyjmujemy|honorujemy) (?:(?:all|major|most|both|also|cash|credit|debit|payment|bank|contactless|visa|mastercard|and|or|gotowke|wszystkie|rowniez|takze|i|oraz|lub) )*" +
  "(?:cards?|karty(?: (?:platnicze|kredytowe|debetowe|bankowe|visa|mastercard|i|oraz|lub))*)(?= ?$| (?:and|or|i|oraz|lub|in|at|on|w|na|online)(?![a-z]))";
/** Behind the name of a place: its online system ("in the nursery portal", "w bibliotece cyfrowej"), which is no place. */
const ITS_SYSTEM = `(?: ${orderedWords("{0,2}")}(?:portal|system|app|website|engine|platform)| (?:cyfrow|wirtualn|internetow)[a-z]*)(?![a-z])`;
/**
 * Paying the client in person, by card too ("Płatność kartą w gabinecie", "We accept cards"): a page may say so, and no
 * payment provider is needed. ON_SITE_PAYMENT has the older, looser form for the places it knows.
 */
const PREMISES_PAYMENT = new RegExp(
  `(?<![a-z0-9])(?:(?:platnos[a-z]*|zapla[tc][a-z]*|oplat[a-z]*|payments?|paying|pay)(?: (?:${PAID_HOW})){0,7} (?:${PREMISES})(?!${ITS_SYSTEM})|${ACCEPTS_CARDS})(?![a-z0-9])`,
  "g",
);
/** Wording of an online payment that a card alone is not: people also pay by card at the counter. */
const ONLINE_ONLY_TERMS = ONLINE_PAYMENT_TERMS.filter((term) => term !== "card*" && term !== "kart*");
/** Providers through which nobody pays at a counter: not those that also make card terminals or have an ordinary name. */
const ONLINE_PROVIDER = PAYMENT_PROVIDER_TERMS.filter((name) => !["square", "paddle", "sumup", "zettle", "revolut"].includes(name)).map(escapeRegExp).join("|");
/** The client's own website or app as the place where one pays: "na naszej stronie internetowej", "via our website". */
const ON_THE_SITE =
  "(?:na|przez|poprzez|w|za posrednictwem) (?:(?:nasz[a-z]*|hotelow[a-z]*|swoj[a-z]*) )?(?:stron(?:a|e|y|ie|ach)|witryn(?:e|ie))(?: (?:internetow[a-z]*|www))?|website|web site|(?:on|via|through) (?:the|our|this) (?:site|page)|app|aplikacj[a-z]*";
/** The system through which one pays: "przez dziennik elektroniczny", "via the parent portal". */
const THROUGH_SYSTEM =
  "(?:przez|poprzez|via|through) (?:(?:the|our|nasz[a-z]*) )?(?:[a-z]+ )?(?:portal|system|panel|dziennik|silnik|platform|bramk)[a-z]*";
/** The same as a place ("lub w panelu klienta", "or in the parent portal"). "W systemie ratalnym" is an instalment plan, so no "system". */
const IN_SYSTEM =
  "(?:(?:(?:w|na|in|on) (?:(?:the|our|your|nasz[a-z]*) )?(?:[a-z]+ )?)?(?:panelu|portalu|platformie|dzienniku elektronicznym)|(?:in|on) (?:the |our |your )?(?:[a-z]+ )?(?:portal|panel|platform))";
const ONLINE_WAY = `(?:online|${THROUGH_SYSTEM}|${IN_SYSTEM}|zdalnie|remotely|(?:na raty )?(?:przez )?internet[a-z]*|${ON_THE_SITE}|szybki(?:m|mi)? przelew[a-z]*|checkout|blik(?:iem)?|paypo|twisto|(?:payment )?link(?:iem|a|u)?|(?:${ONLINE_PROVIDER})(?:em)?)`;
/** These phones are held to the terminal too, so they count only as another way ("... lub Apple Pay"). */
const OR_WALLET = "(?:(?:przez|by|with|via|z) )?(?:apple|google) pay";
/** What begins another subject than the payment ("... lub rezerwacja online"), and a refusal. */
const BOOKED = "z?a?rezerw|book|reserv|appoint|umow|umaw|zapis|rejestr|regist";
const BOOKED_OR_REFUSED = `(?:(?:${BOOKED}|niedostepn)[a-z]*|nie|not|no|bez|without|brak|unavailable)(?![a-z])`;
/** Begins the booking or the order as the moment of paying ("... lub przy rezerwacji online", "... or when you book on our website"): no other subject. */
const WHEN_BOOKED =
  `(?:przy|podczas|w (?:trakcie|momencie|chwili)|when|while|during|at the time of) (?=(?:[a-z]+ ){0,2}(?:${BOOKED}|zam[ao]w|zakup|order|buy|purchas))(?:[a-z]+ ){0,6}`;
const OTHER_SUBJECT =
  `(?:${BOOKED_OR_REFUSED}|(?:kontakt|contact|konsult|consult|porad|formularz|zapyta|enquir|inquir|sklep|sprzed|sell|kurs|zajec|cennik|katalog|catalog|ofert|grafik|kalendarz|calendar|informac|opini|review|pobierz|pobran|download|zobacz)[a-z]*|` +
  "(?:sign|wizyt[ay]|visits?|forms?|shop|store|courses?|class(?:es)?|prices?|offers?|information|details|see|czat|chat)(?![a-z]))";
/** Up to so many words that begin nothing else: "w salonie fryzjerskim po usłudze", "lub szybko i bezpiecznie online". */
const wordsWithout = (stop: string, most: number): string => `(?:(?!${stop})[a-z0-9'’]+ ){0,${most}}`;
/**
 * Begins a way to pay: a preposition, an adverb ("wygodnie", "securely"), a Polish instrumental ("przelewem") or the money
 * itself. A noun or another verb does not: "lub teleporada online" and "or cancel online" pay nothing.
 */
const BEGINS_A_WAY =
  "(?:z|za|od|w|na|po|przez|poprzez|juz|takze|rowniez|in|on|at|by|with|via|through|using|also|up|upfront|beforehand|ahead|earl(?:y|ier)|later|" +
  "(?:przelew|kart|gotowk|przedplat|zalicz|zadat|zlecen)[a-z]*|raty|calosc|reszta|bank|cards?|credit|(?:direct )?debit|cash|instal+ments?|(?:a )?deposit|standing order|" +
  "[a-z]+(?:(?<![ae])nie|wo|ko|iej|kim|szym|[lnw]ym)|(?!(?:app|rep|supp)ly)[a-z]+ly) ";
/** An account number, an invoice or details that stand on the website, where nobody pays ("przelewem na konto podane na stronie"). */
const SHOWN_THERE = "(?:konto|rachunek|faktur[aey]|danych|podan[a-z]*|invoice|shown|listed|details)(?![a-z])";
/** Behind "or": a verb of paying ("lub opłać wizytę online"), the moment or a way to pay, and then the website. */
const PAID_THERE =
  `(?:(?:${BEGINS_A_WAY}(?:[a-z]+ )?)?${WHEN_BOOKED}|(?:zaplac[a-z]*|oplac[a-z]*|pay|prepay) ${wordsWithout(OTHER_SUBJECT, 4)}|${BEGINS_A_WAY}${wordsWithout(`(?:${OTHER_SUBJECT}|${SHOWN_THERE})`, 4)}|(?:the|our|your|nasz[a-z]*) )?` +
  `(?:${ONLINE_WAY}|${OR_WALLET})`;
/**
 * "... lub online", "... or on our website", "w salonie fryzjerskim lub z góry przez internet": the money may also be paid
 * there. A system one pays through needs no "or" ("w przedszkolu przez dziennik elektroniczny"). After "and" only words of
 * paying may stand before the way: "... i rezerwacja online" books.
 */
const OR_ONLINE = new RegExp(
  `^ ${wordsWithout(`(?:${BOOKED_OR_REFUSED}|(?:lub|albo|badz|or)(?![a-z]))`, 4)}(?:(?:lub|albo|badz|or) ${PAID_THERE}|(?:i|oraz|and) ${WHEN_BOOKED}${ONLINE_WAY}|${THROUGH_SYSTEM}|` +
    `(?!(?:i|oraz|a|and) (?:aplikacj|app|website|web site))(?:(?:i|oraz|a|and|also|takze|rowniez|through|przez|via|na|w|at|on|in|the|our|by|z|with|gory|karta|oplat[a-z]*|platnos[a-z]*|zaplat[a-z]*|payments?|pay) )+${ONLINE_WAY})(?![a-z0-9])`,
);
/** Straight after the place: "Płatność na miejscu przez Tpay". */
const WAY_NEXT = new RegExp(`^ (?:(?:przez|by|via|z|with) )?${ONLINE_WAY}(?![a-z0-9])`);
/** The same after a comma: the way is the whole item ("Płatność w gabinecie, online lub przelewem"), another one, or what is paid for ("..., za teleporadę online"). */
const ONLINE_NEXT = new RegExp(
  `^(?:(?:(?:lub|albo|or|and|i) )?(?:(?:przez|by|na|w|in|with|karta|kartami|cards?|credit|debit|przelewem|gotowka|cash) ){0,3}(?:(?:lub|albo|or) )?(?:(?:(?:through|via|on) )?(?:our|the) )?${ONLINE_WAY}(?=$| (?:lub|albo|i|oraz|or|and|karta|by|blik)(?![a-z]))|` +
    `(?:(?:lub|albo|badz|or) ${PAID_THERE}|(?:za|a za|for) ${wordsWithout(OTHER_SUBJECT, 5)}${ONLINE_WAY})(?![a-z0-9]))`,
);
/** A clause that names nothing but ways to pay. */
const WAYS_TO_PAY = new RegExp(`^(?:(?:${PAID_HOW}|przelewem|gotowka|${ONLINE_WAY})(?: |$))+$`);
const NAMES_ONLINE_WAY = new RegExp(`(?<![a-z0-9])${ONLINE_WAY}(?![a-z0-9])`);
/** The clause behind a payment; in a list of ways ("w gabinecie, gotówką, kartą, online") the online one, wherever it stands. */
function nextWay(clauses: readonly string[], at: number): string {
  for (const clause of clauses.slice(at, at + 6)) {
    if (!WAYS_TO_PAY.test(clause)) break;
    if (NAMES_ONLINE_WAY.test(clause)) return "online";
  }
  return clauses[at] ?? "";
}
/** A verb or noun of paying that is no payment keyword by itself ("Pay at the salon or online"). */
const PAYING = /^(?:pay|paying|zapla|oplat)/;
const REFUSED_RIGHT_BEFORE = /(?:^| )(?:(?:[a-z]+n['’]t|dont|doesnt|cant)|(?:no|not|without|nie|bez|brak|zadn[a-z]+)(?: [a-z]+)?) $/;

/** The last words before `offset`: a long clause may name many payments, and each must not read all of it again. */
const wordsBefore = (text: string, offset: number): string => text.slice(Math.max(0, offset - 60), offset);

/** `clause` (normalized) without payment on site or in cash, and whether it had any. `next`: the clause after it. */
function withoutOnSitePayment(clause: string, next: string): { text: string; found: boolean } {
  let found = false;
  const alsoOnline = (rest: string): boolean => OR_ONLINE.test(rest) || WAY_NEXT.test(rest) || (/^(?: [a-z]+){0,2} *$/.test(rest) && ONLINE_NEXT.test(next));
  /** The span as it stands, named as what it is where the online way is only named behind it. */
  const kept = (span: string, rest: string): string => (PAYING.test(span) && alsoOnline(rest) ? `online payment ${span}` : span);
  const online = (span: string, offset: number, whole: string, terms: readonly string[]): boolean => {
    const rest = whole.slice(offset + span.length);
    const before = wordsBefore(whole, offset);
    return (
      containsTerm(span, terms) ||
      alsoOnline(rest) ||
      // "Online payment or cash": the word before belongs to the payment; "Rezerwacja online, ..." does not.
      (span.startsWith("payment") && /(?:^| )online $/.test(before))
    );
  };
  const text = clause
    .replace(PREMISES_PAYMENT, (span, offset: number, whole: string) => {
      if (REFUSED_RIGHT_BEFORE.test(wordsBefore(whole, offset))) return span;
      if (online(span, offset, whole, ONLINE_ONLY_TERMS)) return kept(span, whole.slice(offset + span.length));
      found = true;
      return " ";
    })
    .replace(ON_SITE_PAYMENT, (span, offset: number, whole: string) => {
      // "Płatność kartą lub gotówką" names no place, so its card may be one used online.
      const cash = /(?:gotowk\S*|cash)$/.test(span);
      if (online(span, offset, whole, cash ? ONLINE_PAYMENT_TERMS : ONLINE_ONLY_TERMS)) return cash ? span : kept(span, whole.slice(offset + span.length));
      found = true;
      return " ";
    });
  return { text: text.replace(/\s+/g, " ").trim(), found };
}

/**
 * End index (inclusive) of the words negated by a negator just before `words[start]`, or -1 when
 * the negation names no capability wording. The capability wording must begin within
 * NEGATION_REACH words of the negator, with no complement preposition before it. The scope ends at
 * NEGATION_SCOPE words, a break word, another negator, a complement preposition, a purpose marker
 * ("No account needed to book online"), or just before wording of a different capability group
 * without a list connector. A negated fee or commission ("No booking fees") negates nothing.
 */
function negationScopeEnd(words: readonly string[], start: number): number {
  const end = negatedSpanEnd(words, start);
  return end >= 0 && negatesFee(words.slice(start, end + 1)) ? -1 : end;
}

/**
 * True when the negated words are a fee on the capability ("No booking fees", "No-fee online
 * booking", "Bez opłat rezerwacyjnych"): the negator belongs to the fee, so the capability is kept.
 * Not across a list ("No payments or fees" negates the payments too).
 */
function negatesFee(words: readonly string[]): boolean {
  return (
    containsTerm(words.join(" "), FEE_TERMS) &&
    !words.some((word) => LIST_CONNECTORS.has(word))
  );
}

/** See negationScopeEnd (without the fee rule). */
function negatedSpanEnd(words: readonly string[], start: number): number {
  const genitive = GENITIVE_NEGATORS.has(words[start - 1] ?? "");
  let groups: ReadonlySet<string> | undefined;
  let end = -1;
  // Last word of capability wording that changed the negated groups (the negated wording itself).
  let wordingEnd = -1;
  for (
    let index = start;
    index < Math.min(words.length, start + NEGATION_SCOPE);
    index++
  ) {
    const word = words[index] ?? "";
    if (NEGATION_BREAKS.has(word) || NEGATORS.has(word)) break;
    const current = termGroups(words.slice(start, index + 1).join(" "));
    if (groups) {
      if (COMPLEMENT_PREPOSITIONS.has(word) || PURPOSE_MARKERS.has(word)) break;
      // The subject of what is wanted instead: "Bez rejestracji | klienci mogą dodawać opinie".
      if (MODAL.has(words[index + 1] ?? "")) break;
      const fresh = [...current].some((group) => !groups?.has(group));
      if (fresh && !LIST_CONNECTORS.has(words[index - 1] ?? "")) {
        // A new wording that starts after a gap ("No account needed | book online") or with a
        // transaction verb ("Bez rejestracji | zapłacisz online") is not negated, including its first
        // words; one joined to the negated wording ("No newsletter sign-up") is.
        const begin = wordingStart(words, start, index);
        if (begin > wordingEnd + 1 || TRANSACTION_VERBS.has(words[begin] ?? ""))
          end = Math.min(end, begin - 1);
        break;
      }
      // "Bez logowania i rezerwacja online": a nominative "-cja/-cje" noun is outside "bez"/"brak".
      if (
        genitive &&
        LIST_CONNECTORS.has(words[index - 1] ?? "") &&
        NOMINATIVE_CJA.test(word)
      )
        break;
      if (fresh) wordingEnd = index;
    } else if (current.size === 0) {
      // Nothing negatable yet: a complement preposition ends the negation ("No fee for ..."), and so
      // does a purpose marker after a negated non-capability word ("No password needed to reserve a
      // slot"), but not after "need" itself ("No need to book").
      if (COMPLEMENT_PREPOSITIONS.has(word)) return -1;
      if (
        PURPOSE_MARKERS.has(word) &&
        !words.slice(start, index).every((before) => NEED_WORDS.has(before))
      )
        return -1;
      continue;
    } else if (wordingStart(words, start, index) - start > NEGATION_REACH) {
      return -1;
    } else if (
      genitive &&
      index > start &&
      POLISH_TRANSACTION_VERBS.has(
        words[wordingStart(words, start, index)] ?? "",
      )
    ) {
      // A Polish transaction verb after a noun negated by "bez"/"brak" starts a new clause ("Bez
      // kolejki | kupisz bilet online"), like a purpose marker. English verbs are also nouns ("No
      // e-shop", "No online purchase"), so they stay negated.
      return -1;
    } else {
      wordingEnd = index;
    }
    groups = current;
    end = index;
  }
  return end;
}

/** Start index of the capability wording that ends at `end` (inclusive), not before `start`. */
function wordingStart(
  words: readonly string[],
  start: number,
  end: number,
): number {
  for (let begin = end; begin >= start; begin--) {
    if (termGroups(words.slice(begin, end + 1).join(" ")).size > 0)
      return begin;
  }
  return start;
}

/**
 * Start index of the shortest run of words ending at `end` (exclusive) that names capability
 * wording, looking back at most NEGATION_SCOPE words and not past a break word; -1 when none.
 */
function negatedRunStart(words: readonly string[], end: number): number {
  for (
    let start = end - 1;
    start >= Math.max(0, end - NEGATION_SCOPE);
    start--
  ) {
    if (
      NEGATION_BREAKS.has(words[start] ?? "") ||
      NEGATORS.has(words[start] ?? "")
    )
      return -1;
    if (termGroups(words.slice(start, end).join(" ")).size > 0) return start;
  }
  return -1;
}

/**
 * Remove "X not needed" statements from a normalized clause: the shortest capability wording before
 * the phrase, plus earlier items joined by a list connector ("Logowanie i newsletter nie są
 * potrzebne"), so "Contact form where phone is not required" keeps its "contact".
 */
function stripTrailingNegation(clause: string): {
  text: string;
  negated: boolean;
  spans: NegatedSpan[];
} {
  const match = TRAILING_NEGATION.exec(clause);
  if (!match) return { text: clause, negated: false, spans: [] };
  const before = clause.slice(0, match.index).split(" ").filter(Boolean);
  let start = negatedRunStart(before, before.length);
  // "Booking fee not required": the fee is not needed, the booking is.
  if (start < 0 || negatesFee(before.slice(start)))
    return { text: clause, negated: false, spans: [] };
  while (start >= 2 && LIST_CONNECTORS.has(before[start - 1] ?? "")) {
    const previous = negatedRunStart(before, start - 1);
    if (previous < 0) break;
    start = previous;
  }
  const after = clause.slice(match.index + match[0].length);
  return {
    text: [...before.slice(0, start), after].join(" ").trim(),
    negated: true,
    spans: [
      {
        words: before.slice(start),
        clause: before.slice(start),
        start: 0,
        manner: false,
      },
    ],
  };
}

/**
 * Transaction verbs whose manner a negation right after them may state ("Book without registration",
 * "Buy without an account", "Kup bez rejestracji"): the verb keeps its capability.
 */
const TRANSACTION_VERBS = new Set([
  "book",
  "reserve",
  "buy",
  "order",
  "shop",
  "purchase",
  "pay",
  "kup",
  "kupuj",
  "kupisz",
  "zamow",
  "zamawiaj",
  "zamowisz",
  "zarezerwuj",
  "zarezerwujesz",
  "rezerwuj",
  "zaplac",
  "zaplacisz",
  "oplac",
  "oplacisz",
]);
/** The Polish TRANSACTION_VERBS: always verbs, never the noun a negation names ("Bez kolejki kupisz bilet"). */
const POLISH_TRANSACTION_VERBS = new Set(
  [...TRANSACTION_VERBS].filter(
    (verb) =>
      !["book", "reserve", "buy", "order", "shop", "purchase", "pay"].includes(
        verb,
      ),
  ),
);
/** Up-front payment requirements ("Book without a deposit"): not the payment capability of the site. */
const REQUIREMENT_TERMS = [
  "deposit*",
  "prepayment*",
  "zaliczk*",
  "zadat*",
  "przedplat*",
] as const;

/**
 * True when the negated words only waive an account, a registration or an up-front payment ("without
 * registration", "bez rejestracji", "without a deposit"), which a transaction verb can do without.
 */
function waivesRequirementOnly(negatedWords: readonly string[]): boolean {
  const text = negatedWords.join(" ");
  const requirement = containsTerm(text, REQUIREMENT_TERMS);
  return [...termGroups(text)].every(
    (group) =>
      group === "user-accounts" || (group === "payments" && requirement),
  );
}

/** Index of the last word at which one of the patterns begins, which all start at a word; -1 when none does. */
function lastWordAt(text: string, patterns: readonly RegExp[]): number {
  const starts = patterns.map((pattern) => [...text.matchAll(new RegExp(pattern.source, "g"))].at(-1)?.index ?? -1);
  const start = Math.max(...starts);
  // The match may begin with the space before its first word.
  return start < 0 ? -1 : text.slice(0, start + 1).split(" ").length - 1;
}

/**
 * Remove negated capability wording ("no online payments", "bez logowania") from a normalized clause.
 * `spans` holds the negated words of each negation (without the negator), except a waived
 * requirement that keeps its transaction ("Book without registration").
 */
function stripLeadingNegations(clause: string): {
  text: string;
  negated: boolean;
  spans: NegatedSpan[];
} {
  const words = clause.split(" ").filter(Boolean);
  const kept: string[] = [];
  const spans: NegatedSpan[] = [];
  // Looked up once, and only when an account is waived: a long clause may waive one again and again.
  let shoppingAt: number | undefined;
  const shopsAfter = (index: number): boolean =>
    (shoppingAt ??= lastWordAt(words.join(" "), [SHOPPING_VERB, BROWSE_SHOP])) > index;
  let negated = false;
  for (let index = 0; index < words.length; index++) {
    const word = words[index] ?? "";
    const negator =
      NEGATORS.has(word) && !isFalseNegation(word, words[index + 1] ?? "");
    const end = negator ? negationScopeEnd(words, index + 1) : -1;
    if (end < 0) {
      kept.push(word);
      continue;
    }
    negated = true;
    // "Book without registration" books online: the negation names how, not whether, to book. So
    // does a waived account before or after shopping ("No account needed to shop", "Zrób zakupy bez
    // rejestracji", "Bez konta zrobisz zakupy").
    if (
      waivesRequirementOnly(words.slice(index + 1, end + 1)) &&
      (TRANSACTION_VERBS.has(words[index - 1] ?? "") ||
        SHOPPING_VERB.test(
          words.slice(Math.max(0, index - 2), index).join(" "),
        ) ||
        shopsAfter(index))
    ) {
      kept.push("online");
    } else {
      spans.push({
        words: words.slice(index + 1, end + 1),
        clause: words,
        start: index + 1,
        manner:
          (word === "without" || word === "bez") &&
          kept.some(
            (before) =>
              !GENERIC_NEGATED_WORD.test(before) &&
              !LIST_CONNECTORS.has(before),
          ),
      });
    }
    index = end;
  }
  return { text: kept.join(" "), negated, spans };
}

/** Words a negation covers (without the negator), and their place in their clause. */
interface NegatedSpan {
  words: string[];
  /**
   * The words of the clause, in which the negated ones begin at `start`: capability wording may run past the negation's
   * scope ("No newsletter sign-up" negates "newsletter sign"; "sign up" is still wording). Not copied, as a long
   * clause may hold thousands of negations.
   */
  clause: readonly string[];
  start: number;
  /**
   * True when "without"/"bez" follows the wanted thing in its clause ("Contact form without login",
   * "Pobieranie cennika bez logowania"): the negation says how that thing works.
   */
  manner: boolean;
}

/**
 * "No" joined to the next word by a hyphen in the raw text ("No-reply email notifications",
 * "No-obligation quote calculator"): a compound qualifier of the wanted feature, not a negation of
 * it. normalizeText turns the hyphen into a space, so this is checked on the raw clause.
 */
const HYPHENATED_NEGATOR = /(?<![\p{L}\p{N}])no-\p{L}/iu;
/** Words that say which calculator, app or tool is meant, before its English name ("price calculator"). */
const NAME_PREFIX = /^(?:price|pricing|quote|product|mobile|custom|loan|mortgage|shipping|delivery|savings?|hidden|ai|3d|interactive)$/;
/** The same after a Polish name ("kalkulatora wyceny", "konfiguratora 3D"). */
const NAME_SUFFIX = /^(?:mobiln[a-z]*|cen[ay]?|wycen[ay]?|kosztow|produkt(?:u|ow)|kredytow[a-z]*|dostaw[ay]?|interaktywn[a-z]*|ai|3d)$/;
/** Site functions beside CUSTOM_FUNCTIONALITY_TERMS that a refusal may name in one word, and the fees. */
const OTHER_FUNCTION = /^(?:forums?|wikis?|intranetu?|wishlists?|chatbot(?:s|a|ow)?|comments|komentarzy|fees)$/;
/** Adjectives that say only whose the refused thing is ("a company blog"). */
const OWN_WORD = /^(?:company|corporate|business|own|firmow[a-z]*|wlasn[a-z]*)$/;
/**
 * The only words that may follow what is refused: they date the refusal or soften it ("for now", "at this
 * stage", "before launch", "until spring 2027", "of any kind", "please", "na razie").
 */
const TRAILING_WORDS = new RegExp(
  `^(?:(?:${[
    "(?:(?:for|at|in|on|during|na|w) )?(?:(?:the|this|our|first|initial|tym|ten) )*(?:now|moment|time being|present|launch|start|stage|phase|pilot|year|razie|chwil[ei]|etapie|etap|poczatek|poczatku|teraz|obecnie)",
    "(?:before|after|until|till|by) (?:(?:the|our|a|next|first|soft|official) )*(?:launch|go live|start|opening|release|pilot|phase|stage|beta|mvp|then|later)",
    "(?:before|until|till) (?:(?:the|next|early|late) )*(?:year|spring|summer|autumn|winter|christmas|easter|january|february|march|april|may|june|july|august|september|october|november|december|\\d+)(?: \\d+)?",
    "right now|yet|initially|today|currently|any ?more|any longer|here|either|at all|altogether|of any (?:kind|type|sort)|please|thanks|thank you|w ogole|juz",
  ].join("|")})(?: |$))+$`,
);
/** Closes the refused name ("No configurator needed yet"): what follows must be TRAILING_WORDS. */
const NEEDED_WORD = /^(?:needed|required|necessary)$/;

/** `words` without the TRAILING_WORDS that end them. */
function withoutTrailing(words: readonly string[]): string[] {
  for (let at = Math.max(1, words.length - NEGATION_SCOPE * 2); at < words.length; at++) {
    if (TRAILING_WORDS.test(words.slice(at).join(" "))) return words.slice(0, at);
  }
  return [...words];
}

/** Items of a refused list ("a blog or a newsletter"), without articles. */
function refusedItems(words: readonly string[]): string[][] {
  const items: string[][] = [[]];
  for (const word of words) {
    if (LIST_CONNECTORS.has(word)) items.push([]);
    else if (!/^(?:an?|the|any|our)$/.test(word)) items.at(-1)?.push(word);
  }
  return items;
}

/** True for wording that names whose translations are meant ("tłumaczeń bloga"), not a multilingual site. */
function namesTranslationsOf(words: readonly string[]): boolean {
  const others = words.filter((word) => !containsTerm(word, GENITIVE_TRANSLATION_TERMS));
  return others.length < words.length && capabilityWords(others.join(" ")).size > 0;
}

/**
 * True when the words are the plain name of one capability: its vocabulary (PLAIN_GROUPS) and neutral words.
 * "Accounts to book" says what they are for, and "blog search" is a part of the blog, so both are none.
 */
function isPlainCapability(text: string): boolean {
  const words = text.split(" ");
  const covered = capabilityWords(text);
  return (
    covered.size > 0 &&
    spanCapabilities(text).size <= 1 &&
    !namesTranslationsOf(words) &&
    words.every(
      (word, index) =>
        !PURPOSE_MARKERS.has(word) &&
        ((covered.has(index) && !PROVIDER_WORD.test(word)) || GENERIC_NEGATED_WORD.test(word) || OWN_WORD.test(word)),
    )
  );
}

/**
 * True when the words are the plain name of one bespoke function ("AI configurator", "kalkulatora wyceny",
 * "forum"). In "no cost mortgage calculator" and "bez kosztów kalkulator" the cost is what is negated.
 */
function isPlainFunction(words: readonly string[]): boolean {
  if (LOYALTY_NAME.test(words.join(" "))) return true;
  const names = (word: string): boolean => containsTerm(word, CUSTOM_FUNCTIONALITY_TERMS) || OTHER_FUNCTION.test(word);
  const own = words.filter((word) => !GENERIC_NEGATED_WORD.test(word) && !OWN_WORD.test(word));
  if (own.length === 0) return words.some(names);
  const at = own.findIndex((word) => names(word) && !NAME_PREFIX.test(word) && !NAME_SUFFIX.test(word));
  return at >= 0 && own.every((word, index) => index === at || (index < at ? NAME_PREFIX : NAME_SUFFIX).test(word));
}

/** The plain name of a loyalty programme, as a refusal states it ("No loyalty programme", "Bez programu lojalnościowego"). */
const LOYALTY_NAME = /^(?:(?:customer|online) )?(?:loyalty|rewards?) program(?:me)?s?$|^program(?:u|ow)? lojalnosciow(?:y|ego|ych)$/;
/** The same refused after its name ("Loyalty programme not needed"; a dash or colon joins the clauses with " | "). */
const REFUSED_LOYALTY = new RegExp(
  `^(?:(?:the|our|a) )?(?:${LOYALTY_NAME.source.replace(/[$^]/g, "")})(?: \\|)? (?:(?:is )?not (?:needed|required|necessary|wanted|planned)|isn['’]?t (?:needed|required|necessary|planned)|not (?:now|yet)|no|nie(?: jest)? potrzebny|niepotrzebny|zbedny|na razie nie|nie)(?: (?:for now|yet|at launch|na razie))?$`,
);

/** A refused list that holds a loyalty programme ("No loyalty programme or newsletter"). */
const LOYALTY_LIST = /^(?:no|without|bez|brak) (?=.*(?:loyalty program|program(?:u|ow) lojalnosciow))(.+)$/;

/** A plain refusal has at most this many clauses and things in each, which also bounds the time a long text takes. */
const MAX_REFUSED_ITEMS = 10;

/** isPlainCapability, or the same with its results kept for the clauses of one text. */
type IsPlain = (text: string) => boolean;

/** What the words after a negator refuse: a short list of plain names, then nothing but TRAILING_WORDS. */
function plainlyRefused(words: readonly string[], isPlain: IsPlain): string[][] | undefined {
  const items = refusedItems(withoutTrailing(words));
  // A Polish refusal goes on with "ani"; "i" may join what is wanted ("Bez kont klientów i sklep internetowy").
  if (words.includes("i") || words.includes("oraz") || items.length > MAX_REFUSED_ITEMS) return undefined;
  const plain = items.every((item) => isPlain(item.join(" ")) || isPlainFunction(item));
  return plain ? items : undefined;
}

/**
 * True when a clause after a refusal only goes on refusing ("no newsletter", "not yet"). "Not counting
 * staff" and "no one except our staff" are exceptions, so the refusal before them is not plain.
 */
function refusesFurther(clause: string, isPlain: IsPlain): boolean {
  const [negator = "", ...rest] = clause.split(" ");
  return NEGATORS.has(negator) && (TRAILING_WORDS.test(rest.join(" ")) || plainlyRefused(rest, isPlain) !== undefined);
}

/**
 * True when a whole normalized clause negates bespoke wording ("no ai configurator", "bez kalkulatora",
 * "without a dashboard", "no hidden fees"): a negator and the plain name of a function (isPlainFunction), or
 * a list of them, then nothing but TRAILING_WORDS. Anything else ("No downtime", "No tools required kitchen
 * configurator", "No calculator that rounds up", "No cost calculator") stays custom, and so does "Nie" or
 * "Not" before a verb ("Nie zmieniać adresów URL"), which states a rule for the site; only a transaction verb
 * is refused ("Nie zapłać kaucji"). `hyphenated`: the raw clause holds a "no-" compound.
 */
function negatesWholeClause(clause: string, hyphenated: boolean): boolean {
  const [negator = "", ...rest] = clause.replace(/^no need for /, "no ").split(" ").filter(Boolean);
  const [next = ""] = rest;
  if (!NEGATORS.has(negator) || hyphenated || isFalseNegation(negator, next)) return false;
  const verb = POLISH_TRANSACTION_VERBS.has(next);
  if (/^(?:nie|not)$/.test(negator) && !verb) return false;
  const needed = rest.findIndex((word, index) => index > 0 && NEEDED_WORD.test(word));
  if (needed > 0 && needed < rest.length - 1 && !TRAILING_WORDS.test(rest.slice(needed + 1).join(" "))) return false;
  return refusedItems(needed > 0 ? rest.slice(0, needed) : withoutTrailing(rest)).every(
    (words) => isPlainFunction(words) || (verb && words.length <= 2),
  );
}

/** The verb of a refusal in a normalized sentence. "We don't have" states what is, so it is none. */
const REFUSING_VERB =
  "(?:(?:do|does|should)(?: not|n['’]?t) (?:want|need|build|add|include)|(?:will not|won['’]?t) (?:want|need|have|build|add|include))(?: to (?:have|build|add|include))?|nie (?:chce|chcemy|bedzie|potrzebuje|potrzebujemy|zycze sobie|zyczymy sobie)(?: miec)?";
/** What may stand before it: the client or the site as its subject, and a courtesy or a time. At most 24 of these, or a row of "i" is read again from each of them. */
const REFUSING_SUBJECT =
  "(?:(?:at this stage|for now|we|i|please|really|definitely|still|also|currently|the|our|this|new|website|site|project) ){0,24}";
/**
 * A refusal in a sentence: group 1 is what is refused. The English "We don't need translations" is none, as the
 * client may deliver them; "Nie potrzebujemy tłumaczeń" is one, like "Bez tłumaczeń".
 */
const REFUSAL = new RegExp(`^${REFUSING_SUBJECT}(?:${REFUSING_VERB}) (?!(?:.* )?translations?(?: |$))(.+)$`);
/** Joins two refusals ("We don't want a blog and we don't need an online shop"). */
const JOINED_REFUSAL = new RegExp(` (?:and|but|or|i|oraz|ale) (?=${REFUSING_SUBJECT}(?:${REFUSING_VERB}) )`);
/** "Bez" or "brak" before a genitive the keywords do not know, alone or said of the whole site ("Strona bez tłumaczeń"). */
const GENITIVE_REFUSAL = new RegExp(
  `^((?:[a-z]+ ){0,3})(?:bez|brak) (?=(?:.* )?(?:${[...GENITIVE_ACCOUNT_TERMS, ...GENITIVE_TRANSLATION_TERMS].join("|")})(?: |$))(.+)$`,
);
/** Words that describe the whole site ("Simple company website", "Prosta strona firmowa"). */
const SITE_WORD = /^(?:(?:web)?site|page|landing|simple|company|new|stron[ay]|witryn[ay]|prost[ay]|now[ay]|firmow[ay])$/;
/**
 * "You don't need an account to book online" waives the account of the booking, as "Book without
 * registration" does, when it says nothing more than what is booked ("a table").
 */
const WAIVED_ACCOUNT =
  /^(?:(?:you|we|customers|clients|users|visitors|guests|patients) )?(?:do|does)(?: not|n['’]?t) need (?:an? )?((?:accounts?|registration|login) to ([a-z]+)(?: online| an? [a-z]+)*)$/;

/** What is left of a clause that refuses something, and what it refuses. */
type PlainRefusal = Pick<PreparedFeature, "text"> & { spans: NegatedSpan[] };

/** A clause that only waives an account (WAIVED_ACCOUNT), as the negation the keyword rules know. */
function waivedAccount(clause: string): PlainRefusal | undefined {
  const [, waived = "", verb = ""] = WAIVED_ACCOUNT.exec(clause) ?? [];
  return TRANSACTION_VERBS.has(verb) ? { text: `no ${waived}`, spans: [] } : undefined;
}

/**
 * Read a clause that refuses something in a sentence ("We don't want an online shop", "Nie chcemy mieć
 * bloga firmowego") or with a genitive ("Bez kont klientów"): what is left of it and what it refuses.
 * Only a plain refusal counts: a list of plain names (isPlainCapability, isPlainFunction), then nothing but
 * TRAILING_WORDS, and before it at most the whole site (SITE_WORD). "We don't want the shop to be slow", "... a
 * big shop" and "Staff panel but we don't want accounts" say more, so the clause is left as it is: undefined.
 */
function plainRefusal(clause: string, isPlain: IsPlain): PlainRefusal | undefined {
  const kept: string[] = [];
  const spans: NegatedSpan[] = [];
  for (const part of clause.split(JOINED_REFUSAL)) {
    const genitive = GENITIVE_REFUSAL.exec(part);
    const before = (genitive?.[1] ?? "").split(" ").filter(Boolean);
    const refused = REFUSAL.exec(part)?.[1] ?? (before.every((word) => SITE_WORD.test(word)) ? genitive?.[2] : undefined);
    const listed = refused ?? LOYALTY_LIST.exec(part)?.[1];
    const items = listed === undefined ? undefined : plainlyRefused(listed.split(" "), isPlain);
    if (items === undefined) return undefined;
    kept.push(...before);
    spans.push(...items.map((words) => ({ words, clause: words, start: 0, manner: false })));
  }
  return { text: kept.join(" "), spans };
}

/** What a clause refuses last ("Contact form, no blog", "Blog without comments"): the negator, then what it refuses. */
const REFUSED_LAST = /^(?:.* )?((?:no|without|bez|brak) )(\S.*)$/;
/** Starts the last thing of a list, or joins it to the one before. */
const LAST_JOINER = /(?:^| )(or|nor|and|lub|ani|i|oraz)(?= )/;
/**
 * Genitives a Polish refusal takes: "Bez bloga, galerii i czatu" refuses all three, "Bez bloga, galeria i czat" one. The
 * name begins with it, after an adjective at most: "formularz rezerwacji" and "zapis do newslettera" are wanted.
 */
const REFUSED_GENITIVE =
  /^(?:[a-z]+(?:ego|ej|ych|ich) )?(?:bloga|newslettera|cz?h?atu|sklepu|galerii|mapy|formularza|koszyka|kalkulatora|konfiguratora|panelu|forum|kont|aplikacji|rejestracji|rezerwacji|wyszukiwarki|platnosci|logowania)(?= |$)/;

/** The genitives above that are nominatives too: "Bez kolejek, płatności i mapy" may want the last two. */
const EITHER_CASE = /^(?:mapy|platnosci|forum)(?= |$)/;
/** The things of a list that are not read as functions are at most this long ("czatu na żywo", "opinii klientów"). */
const MAX_NAME_WORDS = 4;

export const refusedGenitive = (name: string): boolean => REFUSED_GENITIVE.test(normalizeText(name));

/**
 * True when the case of the last thing alone shows that a Polish refusal takes the whole list, whatever else it
 * names: "Bez bloga, czatu na żywo i newslettera", "Bez reklam, aktualności i bloga".
 */
function refusedByCase(named: string, items: readonly string[]): boolean {
  const last = (items.at(-1) ?? "").replace(/^(?:lub|ani|i|oraz) /, "").split(/ (?:lub|ani|i|oraz) /);
  const end = last.at(-1) ?? "";
  return (
    REFUSED_GENITIVE.test(end) &&
    !EITHER_CASE.test(end) &&
    [named, ...items.slice(0, -1), ...last].every((name) => name.split(" ").length <= MAX_NAME_WORDS && !/(?:^| )(?:z|ze)(?= |$)/.test(name))
  );
}

/** "no newsletter or live chat" as "no newsletter no live chat": a negator reaches a few words only. A sentence is read whole. */
function repeatInClause(lead: string, list: string, sentence: boolean, isPlain: IsPlain): string {
  const names = list.split(/ (?:or|nor|lub|ani) /);
  const repeated = !sentence && names.every((name) => isPlain(name.replace(/^(?:an?|the|any|our) /, "")));
  return repeated ? names.map((name) => `${lead}${name}`).join(" ") : `${lead}${list}`;
}

/**
 * Repeat a refusal before the further things of its list: a negation does not cross a comma, so "No blog,
 * newsletter or live chat" would ask for the last two. Only a list of plain names whose last one is joined by
 * "or" counts, or by "and" after a refusal in a sentence ("We don't want a blog, a newsletter and a chat"); in
 * Polish "i" also needs the genitive, which is enough for any list (refusedByCase). "No login, newsletter" and "No shop, blog and gallery" may name what is wanted.
 */
function repeatRefusals(clauses: string[], breaks: readonly string[], isPlain: IsPlain): void {
  for (let at = 0; at < clauses.length; at++) {
    const clause = clauses[at] ?? "";
    const sentence = REFUSAL.exec(clause)?.[1];
    const [, negator = "", named = ""] = REFUSED_LAST.exec(clause) ?? [];
    const lead = sentence === undefined ? negator : clause.slice(0, -sentence.length);
    if (lead === "") continue;
    // Cheap first: the names are read only where a joiner ends a list, here or a few clauses further on.
    let joined = -1;
    for (let next = at + 1; joined < 0 && next <= at + MAX_REFUSED_ITEMS && next < clauses.length && breaks[next - 1] === ","; next++) {
      if (NEGATORS.has((clauses[next] ?? "").split(" ")[0] ?? "")) break;
      if (LAST_JOINER.test(clauses[next] ?? "")) joined = next;
    }
    const polish = /^(?:.* )?(?:bez|brak|nie) /.test(lead);
    if (joined > 0 && polish && refusedByCase(sentence ?? named, clauses.slice(at + 1, joined + 1))) {
      for (let next = at + 1; next <= joined; next++) {
        clauses[next] = (clauses[next] ?? "").replace(/^(?:lub|ani|i|oraz) /, "").split(/ (?:lub|ani|i|oraz) /).map((name) => `${lead}${name}`).join(" ");
      }
      at = joined;
      continue;
    }
    const inside = sentence === undefined && / (?:or|nor|lub|ani) /.test(named);
    if ((joined < 0 && !inside) || plainlyRefused((sentence ?? named).split(" "), isPlain) === undefined) continue;
    if (sentence === undefined) clauses[at] = clause.slice(0, -named.length - lead.length) + repeatInClause(lead, named, false, isPlain);
    const items: string[] = [];
    for (let next = at + 1; next <= joined; next++) {
      const item = clauses[next] ?? "";
      const joiner = LAST_JOINER.exec(item)?.[1];
      const plain = item.replace(/^(?:or|nor|and|lub|ani|i|oraz) /, "").replace(/ (?:i|oraz) /g, " ani ");
      const names = plain.split(/ (?:or|nor|and|lub|ani) /);
      if (NEGATORS.has(plain.split(" ")[0] ?? "") || plainlyRefused(plain.split(" "), isPlain) === undefined) break;
      if (polish && !names.every((name) => REFUSED_GENITIVE.test(name)) && joiner !== "ani") break;
      items.push(plain);
      if (joiner === undefined) continue;
      if (/^(?:or|nor|lub|ani)$/.test(joiner) || polish || sentence !== undefined) {
        for (const [index, text] of items.entries()) clauses[at + 1 + index] = repeatInClause(lead, text, sentence !== undefined, isPlain);
        at += items.length;
      }
      break;
    }
  }
}

interface PreparedFeature {
  /** Normalized text without negated and on-site payment wording; clauses joined by " | ". */
  text: string;
  /**
   * The negated wording itself, one entry per negation ("no newsletter pop ups" -> "newsletter pop
   * ups"; "Rezerwacje online - niepotrzebne" -> "rezerwacje online"): what the feature may rule out.
   */
  negatedSpans: NegatedSpan[];
  /** True when negated capability wording was removed ("No user accounts", "Bez newslettera"). */
  negated: boolean;
  /**
   * True when every clause left is a negation of bespoke wording ("No AI configurator", "Bez
   * kalkulatora"; see negatesWholeClause): the feature is excluded, not custom.
   */
  negatedOnly: boolean;
  /** True when the feature describes payment on site or in cash (a standard page). */
  onSitePayment: boolean;
  /** What the feature names beside that payment ("Pay at the garage or [track your repair online]"). */
  besidePayment: string[];
}

const LIST_CONNECTOR = new RegExp(`(?:^| )(?:${[...LIST_CONNECTORS].join("|")})(?= |$)`);

/**
 * Prepare a feature for keyword matching, per clause (split at punctuation and dashes): normalize,
 * join "e book" into "ebook" (not the "book" of booking), drop payment-on-site wording, reduce a
 * refusal stated plainly in a sentence ("We don't want a blog", see plainRefusal) and drop
 * negated capability wording — the same idea as stripNegatedModernization in classify.ts, but
 * per keyword occurrence, so "Bez płatności online - płatność na miejscu" and "No user accounts"
 * take no capability while "No-show deposits" and "Rezerwacja online bez logowania" keep theirs.
 */
function prepareFeature(feature: string): PreparedFeature {
  let negated = false;
  let onSitePayment = false;
  const besidePayment: string[] = [];
  const clauses: string[] = [];
  // Per clause: does the raw clause hold a hyphenated "no-" compound (see negatesWholeClause)?
  const hyphenated: boolean[] = [];
  const spans: NegatedSpan[][] = [];
  const raws = feature.split(CLAUSE_BREAK);
  const folded = raws.map((raw) => normalizeText(raw).replace(/(?<![a-z0-9])e book/g, "ebook"));
  const normalized = folded.map((clause, index) => {
    const { text, found } = withoutOnSitePayment(clause, nextWay(folded, index + 1));
    onSitePayment ||= found;
    // What is left of the payment's own item ("Płatność w sekretariacie [szkoły]") belongs to it.
    const items = text.split(LIST_CONNECTOR).map((item) => item.trim());
    if (!found || items.length > 1) besidePayment.push(...items);
    return text;
  });
  const isPlain = remembered(isPlainCapability);
  repeatRefusals(normalized, feature.match(new RegExp(CLAUSE_BREAK, "g")) ?? [], isPlain);
  // A refusal in a sentence is plain only when the feature does nothing but refuse: what stands beside it is
  // wanted ("Loyalty cards, we don't want an app") or limits it ("..., only for doctors", "..., members do").
  const refusals =
    normalized.length > MAX_REFUSED_ITEMS ? [] : normalized.map((clause) => waivedAccount(clause) ?? plainRefusal(clause, isPlain));
  const plain = refusals.some(Boolean) && normalized.every(
    (clause, index) => clause === "" || refusals[index] !== undefined || TRAILING_WORDS.test(clause) || refusesFurther(clause, isPlain),
  );
  for (const [index, raw] of raws.entries()) {
    let compound = HYPHENATED_NEGATOR.test(raw);
    const refused = plain ? refusals[index] : undefined;
    let clause = refused?.text ?? normalized[index] ?? "";
    // A clause that is only "not needed" ("Rezerwacje online - niepotrzebne") negates the previous
    // one (whose own negations are taken again with it).
    if (clauses.length > 0 && (clauses.at(-1)?.length ?? 0) < 300 && TRAILING_NEGATION.exec(clause)?.index === 0) {
      clause = `${clauses.pop() ?? ""} ${clause}`;
      compound = hyphenated.pop() ?? false;
      spans.pop();
    }
    const trailing = stripTrailingNegation(clause);
    const leading = stripLeadingNegations(trailing.text);
    negated ||= trailing.negated || leading.negated || refused !== undefined;
    clauses.push(leading.text);
    hyphenated.push(compound);
    spans.push([...trailing.spans, ...leading.spans, ...(refused?.spans ?? [])]);
  }
  const kept = clauses
    .map((text, index) => ({ text, hyphenated: hyphenated[index] ?? false }))
    .filter((clause) => clause.text !== "");
  return {
    text: kept.map((clause) => clause.text).join(" | "),
    negatedSpans: spans.flat(),
    negated,
    negatedOnly:
      kept.length > 0 &&
      kept.every((clause) => negatesWholeClause(clause.text, clause.hyphenated)),
    onSitePayment,
    besidePayment,
  };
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
/**
 * Words that may come right before an imperative "book" ("Click to book a table", "You can book
 * online", "Just book online", "Pre-book your table").
 */
const BOOK_IMPERATIVE_LEAD =
  /(?:^|(?:^|\s)(?:to|please|and|or|then|now|here|can|click|tap|easily|simply|just|quickly|instantly|also|pre)\s)(?:book|reserve)\s/;

/** The word a booking verb takes as its object, past an article or possessive ("book a table" -> "table"). */
const BOOKED_OBJECT =
  /(?<![a-z0-9])(?:book|reserve)\s(?:(?:a|an|the|your|our|my)\s)?([a-z0-9]+)/g;
/** Objects that are booked, never a book: the place or appointment named right after the verb. */
const BOOKED_OBJECT_TERMS = [
  "table*",
  "stolik*",
  "room*",
  "pokoj*",
  "seat*",
  "miejsc*",
  "appointment*",
  "consultation*",
  "wizyt*",
  "konsultacj*",
] as const;

/**
 * True when book-noun wording (BOOK_NOUN_CONTEXT) makes "book" a noun ("Book your copy today",
 * "Signed copies available, book now", "Reserve a signed or unsigned copy"), unless a booking verb
 * names a place or appointment as its object: then the book noun is a separate matter ("Book a table
 * and bring a copy of your ID", "Book a table. Bring a copy of your ID").
 */
function namesBookNoun(feature: string): boolean {
  if (!containsTerm(feature, BOOK_NOUN_CONTEXT)) return false;
  return ![...feature.matchAll(BOOKED_OBJECT)].some((match) =>
    containsTerm(match[1] ?? "", BOOKED_OBJECT_TERMS),
  );
}

/**
 * True when the feature names an offline booking channel (OFFLINE_BOOKING_CHANNELS) that is not
 * waived by a negator just before it ("No phone call needed to book" books online).
 */
function usesOfflineChannel(feature: string): boolean {
  return feature.split(" | ").some((clause) => {
    const words = clause.split(" ");
    return termWordIndexes(clause, OFFLINE_BOOKING_CHANNELS).some(
      (at) =>
        !words
          .slice(Math.max(0, at - 2), at)
          .some((word) => NEGATORS.has(word)),
    );
  });
}

/**
 * "Book ..." imperatives were booking before the "reserve ..." ones were added; only the latter yield
 * to an offline channel ("Call us to reserve a table", "Reserve a table by phone"), so "Call us to
 * book a table" keeps its earlier outcome.
 */
const BOOK_VERB_IMPERATIVES = BOOK_IMPERATIVES.filter((term) =>
  term.startsWith("book "),
);
const RESERVE_IMPERATIVES = BOOK_IMPERATIVES.filter((term) =>
  term.startsWith("reserve "),
);
/**
 * Guide or question wording before a bare booking verb ("Where to book", "How to reserve", "Things
 * to book in advance"): a guide about booking, not booking on the site (see SHOPPING_GUIDE_TERMS).
 */
const BOOKING_GUIDE_TERMS = [
  "where",
  "when",
  "who",
  "what",
  "how",
  "things",
  "places",
  "tips",
  "guide*",
  "gdzie",
  "kiedy",
] as const;

/** Online wording that keeps a bare booking verb next to an offline channel ("Visit our website to book"). */
const BARE_BOOKING_ONLINE = [
  ...ONLINE_CONTEXT,
  "website",
  "web site",
  "our site",
  "app",
] as const;

/**
 * True when a clause starts (or continues) with a booking imperative ("Book a table", "Click to book
 * now") or ends with a bare booking verb after a purpose word ("No account required to book"), but
 * not a bare booking verb through an offline channel ("Call us to book", OFFLINE_BOOKING_CHANNELS).
 */
function booksImperatively(feature: string): boolean {
  if (namesBookNoun(feature)) return false;
  const offline =
    usesOfflineChannel(feature) && !containsTerm(feature, BARE_BOOKING_ONLINE);
  // Click and collect reserves products, not a booking ("Reserve online, collect in store"), unless
  // a table or room is reserved ("Reserve a table or order for collection online").
  const collect =
    containsTerm(feature, COLLECT_TERMS) &&
    !containsTerm(feature, RESERVED_PLACE_TERMS);
  // A booking request through a form keeps HEAD's contact form ("Use the form to book").
  const form = containsTerm(feature, BOOKING_FORM_TERMS);
  return feature
    .split(" | ")
    .some(
      (clause) =>
        (BOOK_IMPERATIVE_LEAD.test(clause) &&
          (containsTerm(clause, BOOK_VERB_IMPERATIVES) ||
            (!offline &&
              !collect &&
              containsTerm(clause, RESERVE_IMPERATIVES)))) ||
        (!offline && !form && bareBooking(clause, collect)),
    );
}

/**
 * Click-and-collect wording ("Reserve online, collect in store", "Reserve online, pick up at the
 * pharmacy", "Reserve online, pay in store"): a "reserve" imperative next to it reserves products.
 */
const COLLECT_TERMS = [
  "collect*",
  "pick up",
  "pickup",
  "picked up",
  "odbierz*",
  "odbior*",
  "in store",
  "w sklepie",
] as const;
/** Places that are booked even next to click-and-collect wording. */
const RESERVED_PLACE_TERMS = [
  "table*",
  "stolik*",
  "room*",
  "pokoj*",
  "seat*",
  "miejsc*",
] as const;
/** Forms named next to a bare booking verb ("Fill in the form to book", "Want to book? Use our online form"). */
const BOOKING_FORM_TERMS = ["form", "formularz*"] as const;

/**
 * True when a clause ends with a bare booking verb (BARE_BOOKING) that does not follow guide or
 * question wording ("Where to book", "When to book", "Who can book", "Things to book in advance"),
 * and is not "reserve" next to click-and-collect wording (`collect`, see COLLECT_TERMS).
 */
function bareBooking(clause: string, collect = false): boolean {
  const match = BARE_BOOKING.exec(clause);
  return (
    match !== null &&
    !(collect && match[0].endsWith("reserve")) &&
    !containsTerm(clause.slice(0, match.index), BOOKING_GUIDE_TERMS)
  );
}

/**
 * True when the feature orders a restaurant table ("Zamów stolik online", "Order a table for 4
 * online", "Zamów stolik na wesele"): restaurant or party context, or only online, time, party-size
 * or place wording after the table (TABLE_BOOKING_TAIL) up to the next list item, with at least one
 * such word before a list connector. A table product ("Order a table lamp online", "Zamów stolik RTV
 * online", "Zamów stolik kawowy", "Zamów stolik lub sofę online") is not booked.
 */
function booksTable(feature: string): boolean {
  if (containsTerm(feature, FURNITURE_CONTEXT)) return false;
  return feature.split(" | ").some((clause) =>
    TABLE_BOOKING_TERMS.some((term) => {
      const match = cachedTerm(term).exec(clause);
      if (!match) return false;
      if (containsTerm(feature, RESTAURANT_TABLE_CONTEXT)) return true;
      const tail = clause
        .slice(match.index + match[0].length)
        .split(" ")
        .filter(Boolean);
      const itemEnd = tail.findIndex((word) => LIST_CONNECTORS.has(word));
      // A list item right after the table ("Zamów stolik lub sofę online", "Order a table and a lamp
      // online") names another product: the table is booked only when time, party or place wording
      // (or the end of the clause) comes before the next item. A next item with its own ordering verb
      // is a separate order ("Zamów stolik lub zamów jedzenie online"), not another product.
      // Only food ordered that way goes with a reserved table: "Zamów stolik lub kup sofę online" buys
      // furniture, like "Zamów stolik lub sofę online".
      if (itemEnd === 0) {
        const next = tail.slice(1).join(" ");
        if (
          !termWordIndexes(next, SELL_VERBS).includes(0) ||
          !containsTerm(next, TABLE_FOOD_TERMS)
        )
          return false;
      }
      const item = tail.slice(0, itemEnd < 0 ? tail.length : itemEnd);
      if (!item.every((word) => TABLE_BOOKING_TAIL.test(word))) return false;
      // Delivery wording without food names a furniture order ("Zamów stolik dziś, dostawa jutro").
      if (
        containsTerm(feature, TABLE_DELIVERY_TERMS) &&
        !containsTerm(feature, TABLE_FOOD_TERMS)
      )
        return false;
      // English "Order a table (online|now)" may also buy furniture: it needs a party, time or place
      // word ("Order a table for two", "Order a table for Saturday"); a place after "for" is where the
      // furniture goes ("Order a table for the garden"). "Zamów stolik online" is idiomatic.
      return (
        !term.startsWith("order") ||
        item.some(
          (word, at) =>
            !TABLE_TAIL_FILLER.test(word) &&
            !(TABLE_PLACE_WORDS.test(word) && placedFor(item, at)),
        )
      );
    }),
  );
}

/**
 * True when a bare shop word ("Shop", "store"), shopping as a verb with online wording ("to shop
 * online", see SHOPPING_VERB) or browsing the shop (BROWSE_SHOP) means selling online in this feature.
 */
function sellsOnline(feature: string): boolean {
  if (containsTerm(feature, PHYSICAL_SHOP_TERMS)) return false;
  const text = normalizeText(feature);
  if (
    (BROWSE_SHOP.test(text) ||
      WAIVED_ACCOUNT_SHOPPING.test(text) ||
      (SHOPPING_VERB.test(text) && containsTerm(feature, ONLINE_CONTEXT))) &&
    !containsTerm(feature, IN_PERSON_SHOPPING) &&
    !containsTerm(feature, SHOPPING_GUIDE_TERMS)
  ) {
    return true;
  }
  if (!containsTerm(feature, SHOP_WORDS)) return false;
  return SHOP_HEAD.test(text) || containsTerm(feature, SELLING_TERMS);
}

/** Word indexes (in normalized `text`) where any of the keywords starts. */
function termWordIndexes(text: string, terms: readonly string[]): number[] {
  const indexes: number[] = [];
  if (!hasTerm(text, terms)) return indexes;
  for (const term of terms) {
    // The spaces before a match, counted on from the match before it.
    let at = 0;
    let spaces = 0;
    for (const match of text.matchAll(
      new RegExp(cachedTerm(term).source, "g"),
    )) {
      for (; at < match.index; at++) if (text[at] === " ") spaces++;
      indexes.push(spaces);
    }
  }
  return indexes;
}

/** True when a clause has an ordering/selling verb close to online wording ("Sell gift vouchers online"). */
function verbNearOnline(clause: string): boolean {
  const verbs = termWordIndexes(clause, SELL_VERBS);
  const online = termWordIndexes(clause, ONLINE_CONTEXT);
  return verbs.some((verb) =>
    online.some((at) => Math.abs(at - verb) <= ORDER_VERB_REACH + 1),
  );
}

/**
 * The feature without the list items that follow its ordering wording ("Order online or visit us"
 * -> "order online"): the context of an item joined by "or"/"lub" is not what is ordered.
 */
function orderedObjectScope(text: string): string {
  return text
    .split(" | ")
    .map((clause) => {
      const words = clause.split(" ");
      const verbs = termWordIndexes(clause, [...SELL_VERBS, ...ORDERING_TERMS]);
      if (verbs.length === 0) return clause;
      const first = Math.min(...verbs);
      const connector = words.findIndex(
        (word, index) => index > first && LIST_CONNECTORS.has(word),
      );
      return connector < 0 ? clause : words.slice(0, connector).join(" ");
    })
    .join(" | ");
}

/** The clauses of a text and the items joined in each ("Order food online and book a table"): each may order something of its own. */
const orderedItems = (text: string): string[] =>
  text.split(" | ").flatMap((clause) => (LIST_CONNECTOR.test(clause) ? [clause, ...clause.split(LIST_CONNECTOR).map((item) => item.trim())] : [clause]));

/** Words that name no object of their own next to an ordering verb ("Free brochure - order online now"). */
const NO_OBJECT_TERMS = [
  ...SELL_VERBS,
  ...ONLINE_CONTEXT,
  "now",
  "here",
  "today",
  "teraz",
  "tutaj",
  "dzis",
  "it",
  "them",
  "your",
  "our",
  "a",
  "an",
  "the",
  "yours",
  "copy",
  "copies",
] as const;
/** False for "zamów online", which orders what is named beside it. */
const namesObject = (text: string): boolean => /[^\s|]/.test(removeTerms(text, NO_OBJECT_TERMS));

/**
 * The normalized text without the list items and clauses that name free material
 * (FREE_MATERIAL_CONTEXT): "Free brochure - buy tickets online" -> "buy tickets online", "Order a free
 * brochure online" -> "". When what remains names no object of its own ("Free brochure - order
 * online"), the free material is what is ordered, so nothing remains.
 */
function withoutFreeMaterial(text: string): string {
  if (!containsTerm(text, FREE_MATERIAL_CONTEXT)) return text;
  const rest = text
    .split(" | ")
    .map((clause) => {
      if (!containsTerm(clause, FREE_MATERIAL_CONTEXT)) return clause;
      const items: string[][] = [[]];
      for (const word of clause.split(" ")) {
        if (LIST_CONNECTORS.has(word)) items.push([]);
        else items[items.length - 1]?.push(word);
      }
      return items
        .map((item) => item.join(" "))
        .filter(
          (item) => item !== "" && !containsTerm(item, FREE_MATERIAL_CONTEXT),
        )
        .join(" and ");
    })
    .filter((clause) => clause !== "")
    .join(" | ");
  return namesObject(rest) ? rest : "";
}

/** True when ordered text (a feature or one list item) is a sale, given no non-sale object. */
function ordersSale(text: string): boolean {
  if (containsTerm(text, ORDERING_TERMS)) return true;
  if (containsTerm(text, NON_SHOP_VERB_CONTEXT)) return false;
  // The verb and the online wording must be in the same clause (clauses are joined by " | ").
  return text.split(" | ").some(verbNearOnline);
}

/**
 * True when ordered text orders a ride: "Zamów kurs" with a ride destination or channel, or at the
 * end of its clause when the whole feature (`text`) names a ride ("Taxi - zamów kurs online").
 */
function ordersRide(ordered: string, text: string): boolean {
  return (
    RIDE_ORDER_ROUTE.test(ordered) ||
    (RIDE_ORDER_BARE.test(ordered) && containsTerm(text, RIDE_CONTEXT))
  );
}

/**
 * True when the first ordered item is a quote request ("Zamów wycenę lub zamów produkt online",
 * "Order a quote or buy parts online").
 */
function ordersQuoteFirst(feature: string): boolean {
  return orderedObjectScope(normalizeText(feature))
    .split(" | ")
    .some(
      (clause) =>
        termWordIndexes(clause, SELL_VERBS).length > 0 &&
        containsTerm(clause, [...QUOTE_TERMS, "quote", "quotes"]),
    );
}

/** True when an ordering verb takes a quote as its object ("Zamów wycenę", "Order a quote"). */
function ordersQuote(feature: string): boolean {
  return normalizeText(feature)
    .split(" | ")
    .some((clause) => {
      const quotes = termWordIndexes(clause, [...QUOTE_TERMS, "quote", "quotes"]);
      return termWordIndexes(clause, SELL_VERBS).some((verb) =>
        quotes.some((at) => at - verb >= 1 && at - verb <= 2),
      );
    });
}

/** True when the feature orders or sells online without a shop word ("Order online", "Bilety online"). */
function ordersOnline(
  feature: string,
  matched: ReadonlySet<Capability>,
): boolean {
  const text = withoutFreeMaterial(
    normalizeText(feature)
      .replace(POST_SALE_ORDER_SPAN, " ")
      .replace(DRIVER_TRAINING_SPAN, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  const booking = matched.has("booking");
  // A service alone becomes a feature of its own and is asked about. Beside a capability nobody would ask, so it is
  // planned as a sale, and a service that is paid online is one anyway. A booking may hold the service.
  const service = (item: string): boolean => (booking || matched.size === 0) && ordersService(item);
  const sells = (item: string): boolean =>
    !containsTerm(item, NON_SALE_ORDER_CONTEXT) && !service(item) && !ordersRide(item, text) && ordersSale(item);
  if (booking) {
    // What is booked is not sold, but an item with its own purchase is ("Reserve a table or order takeaway online",
    // "Order food online and book a table"); prescriptions, trials, brochures and transfers ordered next to a
    // booking are not ("Umów wizytę lub zamów receptę online").
    return orderedItems(text).some(
      (item) =>
        namesObject(item) &&
        !containsTerm(item, [...CAPABILITY_KEYWORDS.booking, ...BOOKED_NON_SALE_CONTEXT]) &&
        !booksTable(item) &&
        !booksImperatively(item) &&
        sells(item),
    );
  }
  const scope = orderedObjectScope(text);
  if (!containsTerm(scope, NON_SALE_ORDER_CONTEXT) && !service(scope) && !ordersRide(scope, text)) return ordersSale(text);
  // Only the items with non-sale context are vetoed: "Order a taxi or buy tickets online" sells. An order without an
  // object is for what stands beside it ("Taxi, order online"), unless that is only a way to get in touch.
  const forAnother = containsTerm(removeTerms(scope, CONTACT_CONTEXT), NON_SALE_ORDER_CONTEXT) || service(scope) || ordersRide(scope, text);
  return orderedItems(text).some((item) => (namesObject(item) || !forAnother) && sells(item));
}

const NON_TRANSLATION_MULTILINGUAL = CAPABILITY_KEYWORDS.multilingual.filter(
  (term) => term !== "translation*",
);
const NON_ACCOUNT_WORD_KEYWORDS = CAPABILITY_KEYWORDS["user-accounts"].filter(
  (term) => !(ACCOUNT_WORDS as readonly string[]).includes(term),
);
const NON_DONATION_PAYMENT_KEYWORDS = CAPABILITY_KEYWORDS.payments.filter(
  (term) => !(DONATION_TERMS as readonly string[]).includes(term),
);
const FORM_FALLBACK_TERMS = [...FORM_TERMS, ...QUOTE_TERMS] as const;
/** A public-procurement page ("Zapytania ofertowe", EU-funded tenders) is a standard page, not a quote form. */
const PROCUREMENT_TERMS = ["zapytania ofertowe", "zapytan ofertowych"] as const;

/**
 * True when donation wording other than giving blood or plasma (BLOOD_GIVING) is present: "Donate
 * to our blood donation charity online", "Wesprzyj bank krwi darowizną online".
 */
function moneyDonation(
  feature: string,
  terms: readonly string[] = DONATION_TERMS,
): boolean {
  return containsTerm(
    normalizeText(feature).replace(new RegExp(BLOOD_GIVING.source, "g"), " "),
    terms,
  );
}

/**
 * True when money is clearly given next to blood-donation wording: money or card wording
 * (MONEY_TERMS, donor cards aside), a Polish "darowizna" (never blood), or online or support
 * wording with a donation that is not giving blood ("Support our blood drive with a donation").
 */
function donatesMoney(feature: string): boolean {
  return (
    containsTerm(
      normalizeText(feature).replace(DONOR_CARD, " "),
      MONEY_TERMS,
    ) ||
    moneyDonation(feature, ["darowizn*"]) ||
    (containsTerm(feature, [...ONLINE_DONATION_TERMS, ...SUPPORT_TERMS]) &&
      moneyDonation(feature))
  );
}

/**
 * A link to the portal of a trade that exists elsewhere ("Link to our dealer portal", "Button to our wholesale portal"): the site
 * has no accounts of its own for it. A login named beside it still counts, and so does a customer portal: that one is usually a
 * part of the job, and the plan asks where it stands when the hosting has no server for it.
 */
const LINK_TO_ZONE =
  /(?<=^|\| )(?:(?:an?|the|simple) )?(?:links?|buttons?|redirect) to (?:(?!(?:and|with|or)(?![a-z]))[a-z'’]+ ){0,3}(?:trade|wholesale|dealers?|b2b) (?:portal|area|zone)s?(?![a-z])/g;

/** Told to more people than the signed-in ones ("Cennik nie tylko dla zalogowanych"), so nothing is hidden from the rest. */
const NOT_ONLY_FOR = /(?<![a-z])(?:nie tylko|not (?:only|just)) (?:dla|for|to) (?:(?! (?:but|ale|lecz) )[^|])*/g;
/** "Cennik tylko dla zarejestrowanych", with nobody else named behind it: "dla zarejestrowanych pojazdów" is a car park. */
const FOR_REGISTERED = /(?<![a-z])dla zarejestrowanych(?= ?$| \|)/;

/**
 * Map a single prepared feature text (see prepareFeature) to canonical capabilities. `pricesBeside`: a price list stands in it
 * as a thing of its own (see pricesOf).
 */
function matchCapabilities(feature: string, pricesBeside = false): Capability[] {
  const matched = new Set(
    CAPABILITIES.filter((capability) =>
      containsTerm(feature, CAPABILITY_KEYWORDS[capability]),
    ),
  );

  // A file in two languages ("Instrukcje do pobrania w wersji polskiej i niemieckiej") is no bilingual site.
  if (
    FURTHER_LANGUAGES.test(feature) ||
    (POLISH_AND_OTHER_VERSION.test(feature) &&
      !matched.has("file-downloads") &&
      // A page or tool in two languages ("Cennik w wersji polskiej i angielskiej") stays in the plan.
      (matched.size > 0 ||
        /^(?:strona|witryna|serwis)(?! (?:z|ze|o) )/.test(feature) ||
        // "Wersja polska i angielska całej strony, cennik i oferta": the version is of the site, the pages stand beside it.
        /^wersj[aei] [^|]* cal(?:ej (?:strony|witryny)|ego serwisu)(?![a-z])/.test(feature) ||
        !containsTerm(feature, [...STANDARD_PAGE_TERMS, ...CUSTOM_FUNCTIONALITY_TERMS])))
  ) {
    matched.add("multilingual");
  }

  // Keyword hits that the context shows to be something else.
  if (
    matched.has("maps") &&
    !containsTerm(removeTerms(feature, SITEMAP_TERMS), CAPABILITY_KEYWORDS.maps)
  ) {
    matched.delete("maps");
  }
  if (
    matched.has("maps") &&
    containsTerm(feature, LISTING_PLATFORM_TERMS) &&
    !containsTerm(removeTerms(feature, ["find us"]), CAPABILITY_KEYWORDS.maps)
  ) {
    matched.delete("maps");
  }
  if (
    matched.has("booking") &&
    !containsTerm(feature, NON_IMPERATIVE_BOOKING) &&
    !booksImperatively(feature)
  ) {
    matched.delete("booking");
  }
  if (
    !matched.has("booking") &&
    (booksTable(feature) || booksImperatively(feature))
  )
    matched.add("booking");
  if (
    matched.has("contact-form") &&
    containsTerm(feature, LENS_TERMS) &&
    !containsTerm(
      removeTerms(feature, ["contact lens*", "kontaktow*"]),
      CAPABILITY_KEYWORDS["contact-form"],
    )
  ) {
    matched.delete("contact-form");
  }
  if (
    matched.has("live-chat") &&
    containsTerm(feature, AI_CONTEXT) &&
    !containsTerm(feature, ["live chat"])
  ) {
    matched.delete("live-chat");
  }
  if (
    matched.has("multilingual") &&
    (containsTerm(feature, TRANSLATION_SERVICE_CONTEXT) || ordersService(feature) || TRANSLATED_BOOK.test(feature)) &&
    !containsTerm(feature, NON_TRANSLATION_MULTILINGUAL)
  ) {
    matched.delete("multilingual");
  }
  // "Medical billing services" are the client's own offer, not recurring billing on the site.
  if (
    matched.has("payments") &&
    containsTerm(feature, ["billing service*"]) &&
    !containsTerm(
      removeTerms(feature, ["billing service*"]),
      CAPABILITY_KEYWORDS.payments,
    )
  ) {
    matched.delete("payments");
  }
  if (
    matched.has("search") &&
    containsTerm(feature, SEO_TERMS) &&
    !containsTerm(feature, ON_SITE_SEARCH_TERMS)
  ) {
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

  if (
    matched.has("user-accounts") &&
    !containsTerm(removeTerms(feature, SOCIAL_ACCOUNT_TERMS), CAPABILITY_KEYWORDS["user-accounts"]) &&
    SOCIAL_PAGE.test(normalizeText(feature))
  ) {
    matched.delete("user-accounts");
  }

  if (matched.has("user-accounts") && !containsTerm(feature.replace(LINK_TO_ZONE, " "), CAPABILITY_KEYWORDS["user-accounts"])) {
    matched.delete("user-accounts");
  }
  // Profiles of the team, messages in a social network and the roles of a CMS need no accounts on the site.
  if (matched.has("user-accounts")) {
    const shown =
      besideTerms(feature, MEMBER_PROFILE_TERMS, STAFF_TERMS) || (PROFILES_OF.test(feature) && !containsTerm(feature, PROFILE_USE_TERMS));
    const elsewhere = [
      ...(shown ? MEMBER_PROFILE_TERMS : []),
      ...(besideTerms(feature, PRIVATE_MESSAGE_TERMS, MESSAGE_NETWORKS) ? PRIVATE_MESSAGE_TERMS : []),
      ...(besideTerms(feature, ROLE_TERMS, CAPABILITY_KEYWORDS.cms) ? ROLE_TERMS : []),
    ];
    if (
      containsTerm(feature, elsewhere) &&
      !containsTerm(removeTerms(feature, elsewhere), CAPABILITY_KEYWORDS["user-accounts"])
    )
      matched.delete("user-accounts");
  }
  const toSome = feature.replace(NOT_ONLY_FOR, " ");
  if (FOR_REGISTERED.test(toSome)) matched.add("user-accounts");
  else if (matched.has("user-accounts") && !containsTerm(toSome, CAPABILITY_KEYWORDS["user-accounts"])) matched.delete("user-accounts");
  // Access to a beach is paid at its gate, an agency writes "paid content" for others, a newspaper prints notices, and
  // clothes are no money.
  if (matched.has("payments")) {
    const elsewhere = [
      ...(besideTerms(feature, PAID_CONTENT_TERMS, AGENCY_TERMS) ? PAID_CONTENT_TERMS : []),
      ...(PRINTED.test(feature) && !containsTerm(beforeNegators(feature), ONLINE_CONTEXT) ? PAID_NOTICE_TERMS : []),
      ...(containsTerm(beforeNegators(feature), MONEY_GIVEN_TERMS) ? [] : GOODS_GIVEN_TERMS),
    ];
    if (!containsTerm(removeTerms(feature.replace(PAID_ENTRY, " "), elsewhere), CAPABILITY_KEYWORDS.payments)) matched.delete("payments");
  }
  // "Premium subscription pricing", "Cennik płatnego dostępu": a price list, as for memberships.
  if (
    matched.has("payments") &&
    pricesOf(feature, PAID_ACCESS, pricesBeside) &&
    !containsTerm(removeTerms(feature, PAID_ACCESS_TERMS), CAPABILITY_KEYWORDS.payments)
  ) {
    matched.delete("payments");
  }

  // Blood and plasma donations are not payments ("Donate blood", "Donate to the blood bank"); a
  // money donation to a blood bank is ("Donate to the blood bank online", "Wpłać darowiznę").
  // Blood donors as people are not blood-donation context ("Donations to support blood donors").
  if (
    matched.has("payments") &&
    containsTerm(
      normalizeText(feature)
        .replace(BLOOD_DONOR_PEOPLE, " ")
        .replace(BLOOD_NON_GIVING, " "),
      BLOOD_DONATION_CONTEXT,
    ) &&
    !containsTerm(feature, NON_DONATION_PAYMENT_KEYWORDS) &&
    !donatesMoney(feature)
  ) {
    matched.delete("payments");
  }
  // Food given in kind to a food bank is not a payment ("Food bank - donate food", "Bank żywności - zbiórka").
  if (
    matched.has("payments") &&
    containsTerm(feature, FOOD_BANK_TERMS) &&
    containsTerm(
      removeTerms(feature, ["food bank*", "foodbank*"]),
      IN_KIND_TERMS,
    ) &&
    !containsTerm(feature, NON_DONATION_PAYMENT_KEYWORDS) &&
    !containsTerm(feature, ONLINE_PAYMENT_TERMS) &&
    !donatesMoney(feature)
  ) {
    matched.delete("payments");
  }

  // Vouchers sold in store, accepted or given as a discount are not sold online, unless other
  // payment or online wording says so ("Gift cards available online and in store").
  if (
    matched.has("payments") &&
    containsTerm(feature, OFFLINE_VOUCHER_CONTEXT)
  ) {
    const rest = removeTerms(feature, VOUCHER_TERMS);
    if (
      rest !== normalizeText(feature) &&
      !containsTerm(rest, CAPABILITY_KEYWORDS.payments) &&
      !containsTerm(rest, ONLINE_PAYMENT_TERMS)
    ) {
      matched.delete("payments");
    }
  }

  if (!matched.has("e-commerce") && sellsOnline(feature)) {
    matched.add("e-commerce");
  } else if (!matched.has("e-commerce") && ordersOnline(feature, matched)) {
    matched.add("e-commerce");
    // An ordered quote next to a purchase keeps its quote form ("Zamów wycenę lub zamów produkt
    // online", "Kup online lub zamów wycenę").
    if (ordersQuoteFirst(feature) || ordersQuote(feature))
      matched.add("contact-form");
  }

  // A quote ordered next to an online payment keeps its quote form ("Zamów wycenę lub zapłać online"),
  // which the generic-form fallback no longer adds once payments matched.
  if (
    matched.has("payments") &&
    !matched.has("contact-form") &&
    ordersQuote(feature)
  ) {
    matched.add("contact-form");
  }

  // Subscriptions: e-mail subscriptions are newsletters, other Polish subscriptions are paid.
  if (
    containsTerm(feature, MAIL_SUBSCRIPTION_TERMS) &&
    containsTerm(feature, MAIL_CONTEXT)
  ) {
    matched.add("newsletter");
  } else if (
    containsTerm(feature, SUBSCRIPTION_TERMS) &&
    !matched.has("newsletter") &&
    // Subscribing to a social channel ("Subskrypcja YouTube") is a link, not a paid subscription.
    !containsTerm(feature, SOCIAL_TERMS) &&
    (!containsTerm(feature, [
      ...PRICE_LIST_TERMS,
      ...SUBSCRIPTION_OFFER_TERMS,
    ]) ||
      containsTerm(
        normalizeText(feature).replace(INTERNET_SUBSCRIPTION, " "),
        ONLINE_CONTEXT,
      ) ||
      matched.has("e-commerce"))
  ) {
    matched.add("payments");
  }

  const formContext =
    containsTerm(feature, FORM_TERMS) ||
    containsTerm(feature, EVENT_TERMS) ||
    (containsTerm(feature, COURSE_TERMS) &&
      !containsTerm(feature, ONLINE_COURSE_TERMS));
  const signUpWording = containsTerm(feature, SIGN_UP_TERMS);
  // Membership plans/prices are a price list and buying a membership is a sale, not accounts.
  const paidMembership = PAID_MEMBERSHIP.test(beforeNegators(feature));
  const membership =
    (paidMembership || containsTerm(feature, MEMBERSHIP_TERMS)) &&
    !(paidMembership ? pricesOf(feature, PAID_MEMBERSHIP, pricesBeside) : containsTerm(feature, PRICE_LIST_TERMS)) &&
    !containsTerm(feature, SELL_VERBS) &&
    !matched.has("e-commerce") &&
    // A payment beside a plain "membership" may be all there is to it. "Paid membership" has members, however it is paid.
    (paidMembership || !(matched.has("payments") && containsTerm(removeTerms(feature, PAID_ACCESS_TERMS), CAPABILITY_KEYWORDS.payments)));
  const signUpCovered =
    matched.has("newsletter") ||
    matched.has("booking") ||
    matched.has("user-accounts");
  if ((signUpWording || membership) && !signUpCovered) {
    if (
      signUpWording &&
      (containsTerm(withoutWatched(feature), BOOKING_SIGN_UP_CONTEXT) ||
        // "Zapisz się na konsultację przez formularz" is that form. The contact form is planned anyway, so it stands beside the booking.
        (SIGN_UP_FOR_ACTIVITY.test(feature) && (matched.has("contact-form") || !containsTerm(feature, FORM_TERMS))))
    )
      matched.add("booking");
    else if (formContext) matched.add("contact-form");
    else {
      matched.add("user-accounts");
      // Beside the accounts, not as a payment keyword: payments would rule the membership out.
      if (membership && paidMembership) matched.add("payments");
    }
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
    containsTerm(
      removeTerms(feature, PROCUREMENT_TERMS),
      FORM_FALLBACK_TERMS,
    ) &&
    !containsTerm(feature, CUSTOM_FUNCTIONALITY_TERMS)
  ) {
    matched.add("contact-form");
  }

  // Selling online always requires taking payments, even when the feature does not say so.
  if (matched.has("e-commerce")) matched.add("payments");
  return canonicalOrder(matched);
}

/**
 * Names of the home page that count only as the whole feature: "Home delivery calculator" and "Landing page
 * builder" are something else, and "Landing page without registration" describes the whole site.
 */
const HOME_PAGE_NAMES: ReadonlySet<string> = new Set([
  "home",
  "start page",
  "main page",
  "landing page",
  "strona startowa",
]);

/**
 * A loyalty programme as the feature itself ("Loyalty programme for regular customers", "Program lojalnościowy z
 * nagrodami"): "programme" and "nagrody" are otherwise names of pages. Its rules or a page about it stay a page.
 */
const LOYALTY_PROGRAMME = new RegExp(
  "^(?:(?:(?:our|the|an?|new|simple|online|digital|customer) )*(?:loyalty(?: (?:and|&) rewards?)?|rewards?) program(?:me)?s?" +
    "|(?:(?:nasz|nowy|prosty) )?program lojalnosciowy)" +
    "(?=$| (?:\\||for|with|and|where|that|in|via|dla|z|ze|i|oraz|w|na|przez|gdzie) )" +
    "(?! (?:\\||and|with|i|oraz|z|ze) (?:(?:its|the|our|jego) )?(?:rules|terms|regulations|conditions|information|info|details|faq|(?:not|nie)(?![a-z])|zasad|regulamin|informacj|opis|warunk))",
);

/** A Polish page about a loyalty programme ("Zasady programu lojalnościowego", "O programie lojalnościowym"). */
const LOYALTY_PAGE =
  /^(?:o|zasady|opis|korzysci(?: z)?|informacj[ae] o|jak dziala) (?:(?:nasz[a-z]*|now[a-z]*) )?program(?:u|ie)? lojalnosciow(?:y|ego|ym)$/;

/** The customer's orders sent to or read from elsewhere ("Order history export to our ERP"): "history" is no page about the firm here. */
const ORDER_HISTORY = /(?<![a-z])(?:(?:order|purchase|transaction)s? history|histori[a-z]* (?:zamowien|zakupow|transakcji))(?![a-z])/;
const DATA_EXCHANGE = /(?<![a-z])(?:e(?:x|ks)port|import|sync|(?:z)?synchroni[sz]|integra|zintegrowan)[a-z]*/;

/** True when a feature without capabilities is an ordinary content page (see STANDARD_PAGE_TERMS). */
function isStandardPage(feature: string): boolean {
  return (
    !LOYALTY_PROGRAMME.test(feature) &&
    !(ORDER_HISTORY.test(feature) && DATA_EXCHANGE.test(feature)) &&
    (LOYALTY_PAGE.test(feature) || containsTerm(feature, STANDARD_PAGE_TERMS)) &&
    !containsTerm(feature, CUSTOM_FUNCTIONALITY_TERMS) &&
    !namesPageFunction(feature)
  );
}

/** The language a prepared feature text plainly states for the whole site (see siteLanguage in languages.ts). */
const statedLanguage = (prepared: PreparedFeature): SiteLanguage | undefined =>
  siteLanguage(prepared.text.split(" | "));

/** The clauses of a multilingual feature that may name languages of the site: none that is refused, nor the shop's goods. */
export function languageClauses(source: string): string[] {
  return prepareFeature(source)
    .text.split(" | ")
    .filter((clause, index, clauses) => {
      if (REFUSED_VERSION.test(clause)) return false;
      // "Multilingual site: English, German online shop": the last language of the list, not where the goods come from.
      if (LANGUAGE_SHOP.test(clause) && LISTED_LANGUAGE.test(clauses[index - 1] ?? "")) return true;
      const capabilities = matchCapabilities(clause);
      return !capabilities.includes("e-commerce") || capabilities.includes("multilingual") || siteLanguage([clause]) !== undefined;
    });
}

/** The languages the features plainly state for the whole site ("English only", "Wersja polska"), in brief order. */
export function siteLanguages(features: readonly Pick<NormalizedFeature, "source">[]): SiteLanguage[] {
  return features.flatMap((feature) => statedLanguage(prepareFeature(feature.source)) ?? []);
}

/**
 * Deduplication key of a feature: its normalized text with every run of characters other than
 * Unicode letters and digits collapsed to one space, so "Online shop", "Online shop." and
 * "online-shop!" are one feature while "Blog" and "Blog 2" stay two. A "+" or "#" that ends a word is
 * part of its name ("C++", "C#", "Hall A+"), and currency signs, "<" and ">" stay ("Price list (€)" and
 * "Price list (£)" are two features).
 */
function dedupeKey(feature: string): string {
  return normalizeText(feature)
    .replace(/[^\p{L}\p{N}\p{Sc}<>+#]+|(?<![\p{L}\p{N}+#])[+#]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A thing named beside a payment on site that says no more than how, how not or when to pay. */
const HOW_PAID = new RegExp(
  `^(?:(?:${[...NEGATORS].join("|")}|przy|podczas|przed|when|during|before|after) |${BEGINS_A_WAY}|${OR_WALLET}$)|${WAYS_TO_PAY.source}`,
);
/**
 * True when a feature that is paid for on site also names a bespoke function ("Bike hire, pay at the shop", "Śledzenie naprawy i
 * płatność w warsztacie"), so it is no page about paying. One word ("Parking i płatność na miejscu") and the delivery belong
 * to that page, and a ticket to a sauna is what is paid there.
 */
const namesBesidePayment = (beside: readonly string[]): boolean =>
  beside.some((item) => {
    const named = item.replace(PAID_ENTRY, " ").trim();
    return (
      named.includes(" ") &&
      !HOW_PAID.test(named) &&
      !containsTerm(named, [...DELIVERY_TERMS, ...COLLECT_TERMS]) &&
      normalizeFeatures([named]).some((feature) => feature.custom)
    );
  });

/**
 * True when the words before the first refusal name something of their own ("Bike hire, no online payment", "Śledzenie naprawy
 * bez logowania"): it is wanted all the same. Before a refusal inside a sentence ("There is no blog yet") stands only its
 * subject. The site itself, a time ("Na razie bez sklepu") and an order without an object are nothing of their own either.
 */
function namedBeforeRefusal(source: string): boolean {
  const words = source.split(CLAUSE_BREAK).map(normalizeText).filter(Boolean).join(" | ").split(" ");
  const at = words.findIndex((word, index) => NEGATORS.has(word) && !isFalseNegation(word, words[index + 1] ?? ""));
  if (at < 1 || (words[at - 1] !== "|" && words[at] !== "without" && words[at] !== "bez")) return false;
  const before = words.slice(0, at).join(" ").replace(/ \|$/, "");
  if (!namesObject(before) || TRAILING_WORDS.test(before) || /(?<![a-z])(?:(?:web)?sites?|landing|witryn[a-z]*|stron[a-z]*)(?![a-z])/.test(before)) return false;
  return normalizeFeatures([before]).some((feature) => feature.custom);
}

/**
 * Normalize the brief's free-text features. A feature may map to several capabilities; a feature
 * without capabilities is either a standard content page (`standardPage: true`, built by
 * core-development) or kept with `custom: true` so a bespoke workflow can be generated for it.
 * A plain statement of the site's one language ("English only", "Wersja polska") builds nothing of its own, only
 * the shop it may name ("Online shop, English only"): without one it is marked as a standard page, so nothing
 * bespoke is planned, but the plan does not list it among the pages to build; resolveLocales reads the language
 * (see siteLanguages).
 * A feature whose capability wording is all negated ("No user accounts", "Bez newslettera") is
 * marked `excluded: true`: no capabilities and neither a standard page nor custom (unless what
 * remains is one). So is a feature without capabilities or a standard page whose every clause is
 * negated ("No AI configurator", "Bez kalkulatora", "Without a dashboard"; see negatesWholeClause).
 * Duplicates (same text after normalization: case, diacritics, whitespace and punctuation, see
 * dedupeKey) are dropped, keeping the first occurrence.
 */
export function normalizeFeatures(features: string[]): NormalizedFeature[] {
  const seen = new Set<string>();
  const result: NormalizedFeature[] = [];
  for (const raw of features) {
    const source = raw.trim();
    const key = dedupeKey(source);
    if (seen.has(key)) continue;
    seen.add(key);
    const prepared = prepareFeature(source);
    const language = statedLanguage(prepared);
    const capabilities: Capability[] =
      languageCodes(source) !== undefined
        ? ["multilingual"]
        : matchCapabilities(prepared.text, PRICES_BESIDE.test(source)).filter((capability) => !language || capability !== "multilingual");
    const refusedOnly = !prepared.onSitePayment && (prepared.negatedOnly || REFUSED_LOYALTY.test(prepared.text));
    const besidePayment = capabilities.length === 0 && prepared.onSitePayment && namesBesidePayment(prepared.besidePayment);
    const standardPage =
      capabilities.length === 0 &&
      !refusedOnly &&
      !besidePayment &&
      ((prepared.onSitePayment && !namesFunction(prepared.text)) ||
        isStandardPage(prepared.text) ||
        (!prepared.negated &&
          (language !== undefined || HOME_PAGE_NAMES.has(prepared.text))));
    const custom =
      capabilities.length === 0 &&
      !standardPage &&
      !refusedOnly &&
      !REFUSED_VERSION.test(prepared.text) &&
      (!prepared.negated ||
        besidePayment ||
        LOYALTY_PROGRAMME.test(prepared.text) ||
        containsTerm(prepared.text, CUSTOM_FUNCTIONALITY_TERMS) ||
        namesPageFunction(prepared.text) ||
        (prepared.text !== "" && namedBeforeRefusal(source)));
    const excluded = capabilities.length === 0 && !standardPage && !custom;
    result.push(
      excluded
        ? { source, capabilities, standardPage, custom, excluded }
        : { source, capabilities, standardPage, custom },
    );
  }
  return result;
}

/** All capabilities across features, deduplicated, in CAPABILITIES order. */
export function collectCapabilities(
  features: NormalizedFeature[],
): Capability[] {
  return canonicalOrder(features.flatMap((feature) => feature.capabilities));
}

/**
 * Words that may stand next to capability wording in a negation without narrowing it: "No online
 * shop", "Bez sklepu internetowego", "No customer login", "Nie potrzebujemy newslettera". Any other
 * word names a part or a qualifier of the capability ("No newsletter pop-ups", "No social login",
 * "No live chat bots", "No shop discounts"), which rules out only that part. A word that is generic
 * next to one capability only ("photos" with a gallery, not with downloads) belongs in that
 * capability's NEGATABLE_GROUPS entry instead.
 */
const GENERIC_NEGATED_WORD =
  /^(?:a|an|the|any|our|your|online|internet|web|site|websites?|pages?|sections?|areas?|zones?|features?|functions?|functionality|options?|modules?|systems?|tools?|platforms?|integrations?|integrated|needed|required|necessary|wanted|planned|yet|at|all|customers?|clients?|users?|members?|internetow[a-z]*|stron[a-z]*|sekcj[a-z]*|funkcj[a-z]*|opcj[a-z]*|modul[a-z]*|system[a-z]*|narzedz[a-z]*|platform[a-z]*|integracj[a-z]*|klient[a-z]*|uzytkownik[a-z]*|potrzebujemy|planujemy|chcemy|przewidujemy|potrzebn[a-z]*|wymagan[a-z]*|zywo)$/;
/**
 * Words of a complement that do not narrow the negation before it: a time ("No online shop for
 * now", "Bez sklepu na tym etapie"), an emphasis ("No contact form of any kind"), the whole site
 * ("on this website") or its audience ("No accounts for patients"). A place, a day or another
 * audience does narrow it.
 */
const NON_NARROWING_WORD =
  /^(?:now|moment|time|being|present|launch|start|stage|phase|this|kinds?|types?|sorts?|patients?|razie|chwil[ei]|tym|ten|etapie|etap|poczatek|poczatku|pacjent[a-z]*)$/;
/** One page or section after such a word ("No live chat on this page", "on the start page"): that place only. */
const ONE_PLACE = /^(?:pages?|sections?|areas?|zones?)$/;
/**
 * Provider names among the capability keywords ("No Google Maps", "No Stripe"): the negation rules
 * out that provider, not the capability, which another provider may serve.
 */
const PROVIDER_WORD =
  /^(?:google|stripe|payu|przelewy24|blik|matomo|plausible|umami|shopify|woocommerce|prestashop|magento)$/;

/** Indexes of the words of a normalized text that are capability wording (PLAIN_GROUPS). */
function capabilityWords(text: string): ReadonlySet<number> {
  const covered = new Set<number>();
  // The index of the word each character is in, counted once, so a long text takes linear time.
  const wordAt: number[] = [];
  for (let at = 0, word = 0; at < text.length; at++) wordAt.push(text[at] === " " ? word++ : word);
  for (const [anyOf, terms] of PLAIN_PATTERNS) {
    if (!anyOf.test(text)) continue;
    for (const term of terms) {
      if (!cachedTerm(term).test(text)) continue;
      for (const match of text.matchAll(
        new RegExp(cachedTerm(term).source, "g"),
      )) {
        const first = wordAt[match.index] ?? 0;
        const count = match[0].trim().split(" ").length;
        for (let at = first; at < first + count; at++) covered.add(at);
      }
    }
  }
  return covered;
}

/** Most words in one keyword of PLAIN_GROUPS: whether a word is covered depends on fewer words after it than this. */
const LONGEST_TERM = Math.max(...PLAIN_GROUPS.flatMap(([, terms]) => terms.map((term) => term.split(" ").length)));

/**
 * The covered words of a clause from a span's start on (`coveredWords`: capabilityWords), right up to the first word after
 * the span that is not covered (`next`). Only that much of the clause is read: read whole for every negation, a clause
 * full of them takes quadratic time.
 */
function coveredFromSpan(
  { words, clause, start }: NegatedSpan,
  coveredWords: (text: string) => ReadonlySet<number>,
): { covered: ReadonlySet<number>; next: number } {
  for (let reach = words.length + LONGEST_TERM; ; reach *= 2) {
    const covered = coveredWords(clause.slice(start, start + reach).join(" "));
    let next = words.length;
    while (covered.has(next)) next++;
    if (start + reach >= clause.length || next + LONGEST_TERM <= reach) return { covered, next };
  }
}

/**
 * True when every word of a negated span is capability wording (PLAIN_GROUPS), a list
 * connector, a need word or a generic word (GENERIC_NEGATED_WORD), and no complement after it
 * narrows it: the negation covers the capability itself, not a part or qualifier of it, a provider
 * (PROVIDER_WORD), or one place, day or audience ("No contact form on the home page", "No bookings on
 * Sundays", "No login for the public pages"). A time or an emphasis (NON_NARROWING_WORD) is no
 * narrowing.
 */
function negatesWholeCapability(span: NegatedSpan, coveredWords: (text: string) => ReadonlySet<number>): boolean {
  const { covered, next } = coveredFromSpan(span, coveredWords);
  if (namesTranslationsOf(span.words)) return false;
  const complement = span.clause[span.start + next] ?? "";
  if (COMPLEMENT_PREPOSITIONS.has(complement) || PURPOSE_MARKERS.has(complement)) {
    for (let at = span.start + next + 1; at < span.clause.length; at++) {
      const word = span.clause[at] ?? "";
      if (NEGATION_BREAKS.has(word)) break;
      if (NON_NARROWING_WORD.test(word) && ONE_PLACE.test(span.clause[at + 1] ?? ""))
        return false;
      if (
        !GENERIC_NEGATED_WORD.test(word) &&
        !NON_NARROWING_WORD.test(word) &&
        !COMPLEMENT_PREPOSITIONS.has(word)
      )
        return false;
    }
  }
  return span.words.every(
    (word, index) =>
      (covered.has(index) && !PROVIDER_WORD.test(word)) ||
      LIST_CONNECTORS.has(word) ||
      NEED_WORDS.has(word) ||
      GENERIC_NEGATED_WORD.test(word),
  );
}

/** Capabilities negated words name: a bare shop word is the shop, whose payments count only when named. */
function spanCapabilities(span: string): ReadonlySet<Capability> {
  const groups = termGroups(span);
  const named = new Set(matchCapabilities(span));
  if (groups.has("e-commerce")) named.add("e-commerce");
  if (!groups.has("payments")) named.delete("payments");
  return named;
}

/** Multilingual wording that names more than one language ("No translations"),not one version ("No English version"). */
const WHOLE_MULTILINGUAL_TERMS = [
  ...CAPABILITY_KEYWORDS.multilingual.filter((term) => !ONE_LANGUAGE.test(term)),
  ...GENITIVE_TRANSLATION_TERMS,
];
/**
 * The whole site as the subject of "without" ("Simple company website without user accounts",
 * "Prosta strona firmowa bez logowania"). Polish "strona" is also a single page, so it counts only
 * on its own, with an adjective other than "główna"/"startowa" or with "dla"/"www", not with a noun
 * ("Strona produktu bez logowania").
 */
const WHOLE_SITE =
  /(?<![a-z0-9])(?:websites?|sites?|landing|witryn[a-z]*|stron[ay](?= (?:www|bez|dla|wizytowka|(?!glown|startow)[a-z]+(?:ow|n|sk|ck)[ay])(?![a-z0-9])))(?![a-z0-9])/;
/**
 * A part of the site, or access to it, as the subject ("Public section of the website without login",
 * "Browse the site without login", "Dostęp do strony bez logowania"): other parts may need a login.
 */
const SITE_PART =
  /(?<![a-z0-9])(?:sections?|parts?|areas?|zones?|subpages?|content|brows[a-z]*|visit[a-z]*|view[a-z]*|read[a-z]*|using|access[a-z]*|available|open|the (?:web)?site|sekcj[a-z]*|czesc[a-z]*|podstron[a-z]*|zakladk[a-z]*|tresc[a-z]*|dostep[a-z]*|przeglad[a-z]*|korzystan[a-z]*)(?![a-z0-9])/;

/** True when a feature that builds nothing is about the whole site: "without" says what the site lacks. */
function describesWholeSite(feature: NormalizedFeature): boolean {
  const text = normalizeText(feature.source);
  return (
    feature.excluded === true && WHOLE_SITE.test(text) && !SITE_PART.test(text)
  );
}

/** Capabilities a negation in a booking or shop feature waives as a manner ("Online booking, no payments"). */
export const MANNER_CAPABILITIES: ReadonlySet<Capability> = new Set([
  "payments",
  "user-accounts",
]);

/**
 * Capabilities the brief explicitly rules out: those a negation in any feature names ("No user
 * accounts", "Bez sklepu i płatności online", "Contact form, no newsletter"), taken from the negated
 * wording alone, so "No live chat - ask in our store" rules out the chat, not the shop. A bare shop
 * word counts as the shop ("No shop or payments" rules out e-commerce and payments), as it does for
 * the negation itself. Payments count only when named: "No e-commerce" rules out the shop, not a
 * donation form. Not ruled out:
 * - a part or qualifier of a capability (negatesWholeCapability): "No newsletter pop-ups", "No social
 *   login"; one place, day or audience ("No bookings on Sundays"); one provider ("No Stripe"); nor
 *   one language version ("No English version") for multilingual; nor one use of accounts or payments
 *   (CAPABILITY_PARTS: "No private messages", "No paid listings");
 * - a capability the same feature keeps, and a waived requirement or payment of a booking or shop
 *   feature ("Book without registration", "Rezerwacja online bez logowania", "Online booking, no
 *   payments"), and accounts any feature does without ("Contact form without login"; a separate
 *   clause, "Contact form, no user accounts", still rules them out, and so does a description of the
 *   whole site, "Simple website without user accounts"): the negation says how, not whether;
 * - translations of what the feature builds or describes ("Blog without translations", "Bez tłumaczeń
 *   bloga"): the rest of the site may still be multilingual.
 * In CAPABILITIES order, without duplicates.
 */
export function excludedCapabilities(
  features: readonly NormalizedFeature[],
): Capability[] {
  const coveredWords = remembered(capabilityWords);
  const capabilitiesOf = remembered(spanCapabilities);
  return canonicalOrder(
    features.flatMap((feature) => {
      const kept = new Set(feature.capabilities);
      const transaction = kept.has("booking") || kept.has("e-commerce");
      const { negatedSpans } = prepareFeature(feature.source);
      const wholeSite = negatedSpans.some(({ manner }) => manner) && describesWholeSite(feature);
      return negatedSpans.filter((span) => negatesWholeCapability(span, coveredWords))
        .flatMap(({ words, manner }) => {
          const span = words.join(" ");
          const named = new Set(capabilitiesOf(span));
          if (containsTerm(span, GENITIVE_TRANSLATION_TERMS))
            named.add("multilingual");
          if (!containsTerm(span, WHOLE_MULTILINGUAL_TERMS))
            named.delete("multilingual");
          if (containsTerm(span, GENITIVE_ACCOUNT_TERMS))
            named.add("user-accounts");
          for (const [capability, parts] of CAPABILITY_PARTS) {
            if (containsTerm(span, parts) && !capabilitiesOf(removeTerms(span, parts)).has(capability))
              named.delete(capability);
          }
          const howOnly = manner && !wholeSite;
          if (howOnly) named.delete("user-accounts");
          if (howOnly || !feature.excluded) named.delete("multilingual");
          return [...named];
        })
        .filter(
          (capability) =>
            !kept.has(capability) &&
            !(transaction && MANNER_CAPABILITIES.has(capability)),
        );
    }),
  );
}
