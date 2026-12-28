/**
 * matchCapabilities: which capabilities a text without its negations names, and the order in which the rules win. Beside
 * it stand the contexts of accounts, social networks, courses, search engines and translation services.
 */
import { containsTerm, normalizeText, removeTerms } from "../../knowledge/text.js";
import { CAPABILITIES } from "../../types.js";
import type { Capability } from "../../types.js";
import { besidePeople, FURTHER_LANGUAGES, givesSiteLanguages, MULTILINGUAL_PEOPLE, namesSiteOfPeople, offersTranslation, POLISH_AND_OTHER_VERSION } from "../languages.js";
import {
  BOOKING_SIGN_UP_CONTEXT,
  booksImperatively,
  booksTable,
  NON_IMPERATIVE_BOOKING,
  SESSION_TERMS,
  SIGN_UP_FOR_ACTIVITY,
  WATCHED,
} from "./booking.js";
import { CAPABILITY_KEYWORDS, PAID_ACCESS_TERMS, PRIVATE_MESSAGE_TERMS, ROLE_TERMS, VOUCHER_TERMS } from "./keywords.js";
import { CONTACT_DETAILS_TERMS, CUSTOM_FUNCTIONALITY_TERMS, SITEMAP_TERMS, STANDARD_PAGE_TERMS } from "./pages.js";
import {
  AGENCY_TERMS,
  BANK_TERMS,
  BLOOD_DONATION_CONTEXT,
  BLOOD_DONOR_PEOPLE,
  BLOOD_NON_GIVING,
  donatesMoney,
  FOOD_BANK_TERMS,
  GOODS_GIVEN_TERMS,
  IN_KIND_TERMS,
  INTERNET_SUBSCRIPTION,
  MAIL_CONTEXT,
  MAIL_SUBSCRIPTION_TERMS,
  MONEY_GIVEN_TERMS,
  NON_DONATION_PAYMENT_KEYWORDS,
  OFFLINE_VOUCHER_CONTEXT,
  ONLINE_PAYMENT_TERMS,
  PAID_ACCESS,
  PAID_CONTENT_TERMS,
  PAID_MEMBERSHIP,
  PAID_NOTICE_TERMS,
  pricesOf,
  PRINTED,
  SUBSCRIPTION_OFFER_TERMS,
  SUBSCRIPTION_TERMS,
} from "./payments.js";
import { ordersOnline, ordersQuote, ordersQuoteFirst, ordersService, sellsOnline, TRANSLATED_BOOK } from "./selling.js";
import {
  beforeNegators,
  besideTerms,
  canonicalOrder,
  FORM_TERMS,
  ONLINE_CONTEXT,
  PRICE_LIST_TERMS,
  QUOTE_TERMS,
  SELL_VERBS,
} from "./words.js";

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
export const SIGN_UP_TERMS = [
  "sign up",
  "signup",
  "register",
  "registration",
  "rejestrac*",
  "zapisz sie",
] as const;
export const MEMBERSHIP_TERMS = ["membership*"] as const;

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
/** "Contact lenses" / "Soczewki kontaktowe" are an optician's products, not a contact form. */
const LENS_TERMS = ["lens", "lenses", "soczewk*", "soczewek"] as const;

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
export const DOWNLOAD_VERBS = ["pobierz*"] as const;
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

const NON_TRANSLATION_MULTILINGUAL = CAPABILITY_KEYWORDS.multilingual.filter(
  (term) => term !== "translation*",
);
const NON_ACCOUNT_WORD_KEYWORDS = CAPABILITY_KEYWORDS["user-accounts"].filter(
  (term) => !(ACCOUNT_WORDS as readonly string[]).includes(term),
);
const FORM_FALLBACK_TERMS = [...FORM_TERMS, ...QUOTE_TERMS] as const;
/** A public-procurement page ("Zapytania ofertowe", EU-funded tenders) is a standard page, not a quote form. */
const PROCUREMENT_TERMS = ["zapytania ofertowe", "zapytan ofertowych"] as const;

/**
 * A link to the portal of a trade that exists elsewhere ("Link to our dealer portal", "Button to our wholesale portal"): the site
 * has no accounts of its own for it. A login named beside it still counts, and so does a customer portal: that one is usually a
 * part of the job, and the plan asks where it stands when the hosting has no server for it.
 */
const LINK_TO_ZONE =
  /(?<=^|\| )(?:(?:an?|the|simple) )?(?:links?|buttons?|redirect) to (?:(?!(?:and|with|or)(?![a-z]))[a-z'’]+ ){0,3}(?:trade|wholesale|dealers?|b2b) (?:portal|area|zone)s?(?![a-z])/g;

/** Told to more people than the signed-in ones ("Cennik nie tylko dla zalogowanych"), so nothing is hidden from the rest. */
const NOT_ONLY_FOR = /(?<![a-z])(?:nie tylko|not (?:only|just)) (?:(?:dla|for|to) |(?=(?:(?:po|after|when|our|the|your|nas[iz][a-z]*|tych|those|klient[a-z]*|osob[a-z]*|uzytkownik[a-z]*|czlonk[a-z]*) ){0,2}(?:zalogowan|zarejestrowan|logged in|logging in|signed in|signing in|registered)))(?:(?! (?:but|ale|lecz) )[^|])*/g;
/** "Cennik tylko dla zarejestrowanych", with nobody else named behind it: "dla zarejestrowanych pojazdów" is a car park. */
const FOR_REGISTERED = /(?<![a-z])dla zarejestrowanych(?= ?$| \|)/;

/**
 * Map a single prepared feature text (see prepareFeature) to canonical capabilities. `pricesBeside`: a price list stands in it
 * as a thing of its own (see pricesOf).
 */
export function matchCapabilities(feature: string, pricesBeside = false): Capability[] {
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
    (containsTerm(feature, TRANSLATION_SERVICE_CONTEXT) || ordersService(feature) || TRANSLATED_BOOK.test(feature) || offersTranslation(feature)) &&
    !containsTerm(feature, NON_TRANSLATION_MULTILINGUAL) &&
    !FURTHER_LANGUAGES.test(feature)
  ) {
    matched.delete("multilingual");
  }
  // The people alone make no site in several languages; the site beside them may, and then the plan asks (languagesGuessed).
  if (
    matched.has("multilingual") &&
    feature.search(MULTILINGUAL_PEOPLE) >= 0 &&
    !namesSiteOfPeople(feature) &&
    !besidePeople(feature).some((clause) => FURTHER_LANGUAGES.test(clause) || givesSiteLanguages(clause) || containsTerm(clause, CAPABILITY_KEYWORDS.multilingual))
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
  // Messages in a social network and the roles of a CMS need no accounts on the site.
  if (matched.has("user-accounts")) {
    const elsewhere = [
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
  // An agency writes "paid content" for others, a newspaper prints notices, and clothes are no money.
  if (matched.has("payments")) {
    const elsewhere = [
      ...(besideTerms(feature, PAID_CONTENT_TERMS, AGENCY_TERMS) ? PAID_CONTENT_TERMS : []),
      ...(PRINTED.test(feature) && !containsTerm(beforeNegators(feature), ONLINE_CONTEXT) ? PAID_NOTICE_TERMS : []),
      ...(containsTerm(beforeNegators(feature), MONEY_GIVEN_TERMS) ? [] : GOODS_GIVEN_TERMS),
    ];
    if (!containsTerm(removeTerms(feature, elsewhere), CAPABILITY_KEYWORDS.payments)) matched.delete("payments");
  }
  // "Premium subscription pricing", "Cennik płatnych ogłoszeń": a price list, as for memberships.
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
      (containsTerm(feature, BOOKING_SIGN_UP_CONTEXT) ||
        // Training sessions may also be films for members; classes and lessons are attended.
        // The registration form of an event stays one, whatever sessions it has.
        ((matched.has("contact-form") || !formContext) &&
          feature.split(" | ").some((clause) => containsTerm(clause, SESSION_TERMS) && !WATCHED.test(clause))) ||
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
