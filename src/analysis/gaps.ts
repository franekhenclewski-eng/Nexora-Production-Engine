import { DOMAIN_NAME, type ProjectBrief } from "../brief/schema.js";
import { DYNAMIC_CAPABILITIES, isDynamicProfile, mayCollectPersonalData, PERSONAL_DATA_CAPABILITIES, serverNeeds } from "../knowledge/capabilities.js";
import { hostRuns, KNOWN_HOSTS } from "../knowledge/hosting.js";
import { handlesHealthData, isGoods, requirementTopics, TOPIC_ORDER, topicText, type BusinessTexts } from "../knowledge/industries.js";
import { nameReader } from "../knowledge/names.js";
import { KNOWN_PLATFORMS, platformId, platformsIn, type KnownPlatform } from "../knowledge/platforms.js";
import { BOOKING_PROVIDER_TERMS, PAYMENT_PROVIDER_TERMS, providerTermId } from "../knowledge/providers.js";
import { SERVICES, SUITES } from "../knowledge/services.js";
import { containsTerm, escapeRegExp, normalizeText, removeTerms, withoutRefusals } from "../knowledge/text.js";
import { DESIGN_CHARACTERS } from "../knowledge/vocabulary.js";
import type {
  Capability,
  Classification,
  DesignCharacter,
  GapSeverity,
  NormalizedFeature,
  ProjectProfile,
  ProjectType,
  RequirementGap,
  StackRecommendation,
} from "../types.js";
import { CAPABILITIES } from "../types.js";
import { contradictsPlainly, requiresPlainly } from "./certainty.js";
import { designCharacter, designDirection } from "./design.js";
import { excludedCapabilities, MARKETPLACE_TERMS, normalizeFeatures, SOCIAL_NETWORKS } from "./features.js";
import {
  frameworksUsedWithPreferred,
  isServerFramework,
  migrationSourcePlatforms,
  missingFrameworks,
  mustUsePlatforms,
  plainMustUsePlatforms,
  prefersCms,
  preferredStack,
  requiredPlatforms,
  selectStack,
  serverLanguages,
  unsettledNeeds,
} from "../stack/select.js";
import { clientHosting, siteHostOf } from "../stack/hosting.js";
import { canonicalLocale, furtherLanguageFeatures, languageDoubt, languageName, languagesAside, languagesGuessed, languagesOfAudience, nameLanguages, unplannedLanguages, wishesLanguage } from "./locale.js";
import { pageWish } from "./page-languages.js";
import { siteAccessGap, type SiteAccess } from "./access.js";
import { featurePartsGap, notesGap, silentReadingGaps, unlistedCapabilitiesGap } from "./unplanned.js";

/**
 * Calendars and OTA listing channels (GF-0037). They hold the client's availability or sell stays on
 * another site, but they are not the booking system that takes bookings on the website: naming one
 * neither implies booking (mustUseCapabilities) nor names the booking provider (namedProviders); it is
 * integrated with the booking system as a channel (see bookingChannels). Any calendar counts, whoever
 * makes it and in either language ("Google Calendar", "Kalendarz Google", "Zoho Calendar").
 */
const BOOKING_CHANNEL_TERMS = [
  "calendar*",
  "kalendarz*",
  "outlook*",
  "icloud*",
  "ical",
  "booking.com",
  "booking com",
  "airbnb",
  "expedia",
  "hotels.com",
  "hotels com",
  "vrbo",
  "agoda",
  "tripadvisor",
  "trivago",
] as const;

/**
 * Normalized `entry` with every calendar or OTA channel name removed, so that the booking role words
 * are read only from the rest of the entry: "Booking.com" or "Google Calendar" alone describes no
 * booking system, while "Booking system from Acme synced with Google Calendar" still does (GF-0037).
 * Same keyword notation and word boundaries as containsTerm.
 */
function withoutBookingChannels(entry: string): string {
  return BOOKING_CHANNEL_TERMS.reduce((text, term) => {
    const stem = term.endsWith("*");
    const body = escapeRegExp(stem ? term.slice(0, -1) : term);
    return text.replace(new RegExp(`(?<![a-z0-9])${body}${stem ? "[a-z0-9]*" : "(?:s|es)?(?![a-z0-9])"}`, "g"), " ");
  }, normalizeText(entry));
}

/**
 * Providers that, named in constraints.mustUse, mean the website itself takes bookings even when no
 * feature says so (see mustUseCapabilities). Calendars and OTA listings are not among them: using
 * Google Calendar or Booking.com does not put a booking engine on the website.
 */
const BOOKING_PROVIDERS_IMPLYING_BOOKING = BOOKING_PROVIDER_TERMS;

/**
 * Capabilities a constraints.mustUse entry requires although no feature names them: a known payment
 * provider (e.g. "Stripe") means payments, a known booking engine (e.g. "Calendly") means booking,
 * and a required CMS or site builder (e.g. "WordPress") means cms. Role or method words alone
 * ("Payments via Acme", "BLIK") do not imply a capability. Injected into the profile by buildPlan
 * so the provider or platform is never dropped from the plan.
 */
export function mustUseCapabilities(brief: ProjectBrief): Capability[] {
  const mustUse = brief.constraints?.mustUse ?? [];
  const capabilities: Capability[] = [];
  if (mustUse.some((entry) => containsTerm(entry, PAYMENT_PROVIDER_TERMS))) capabilities.push("payments");
  if (mustUse.some((entry) => containsTerm(entry, BOOKING_PROVIDERS_IMPLYING_BOOKING))) capabilities.push("booking");
  if (requiredPlatforms(brief).some((platform) => platform.layer === "cms" || platform.layer === "builder")) {
    capabilities.push("cms");
  }
  return capabilities;
}

/** Payment brands known for card terminals: alone in constraints.mustUse they may mean payment at the counter. */
const POINT_OF_SALE_TERMS: readonly string[] = ["square", "sumup", "zettle"];

/** Products an entry of constraints.mustUse may name alone ("Stripe"); a site builder is no plain CMS, so none is listed. */
const REQUIRED_PRODUCT_TERMS = [
  ...PAYMENT_PROVIDER_TERMS.filter((term) => !POINT_OF_SALE_TERMS.includes(term)),
  ...BOOKING_PROVIDER_TERMS,
  ...KNOWN_PLATFORMS.filter((platform) => platform.layer !== "builder").map((platform) => platform.term),
];

/** mustUseCapabilities of the entries that name only products ("Stripe", not "Stripe Terminal in the shop" or "SumUp"). */
function plainMustUseCapabilities(brief: ProjectBrief): Capability[] {
  const mustUse = (brief.constraints?.mustUse ?? []).filter(
    (entry) => !/\p{L}/u.test(removeTerms(entry, REQUIRED_PRODUCT_TERMS)),
  );
  return mustUseCapabilities({ ...brief, constraints: { ...brief.constraints, mustUse } });
}

/**
 * Capabilities the constraints add to the profile: those of constraints.mustUse, and cms for a CMS or
 * site builder named in constraints.preferredStack ("Next.js + Sanity", "WordPress"), which the stack then
 * sets up (prefersCms), so its cms-integration workflow is planned as well.
 */
export function constraintCapabilities(brief: ProjectBrief): Capability[] {
  const capabilities = mustUseCapabilities(brief);
  if (prefersCms(brief) && !capabilities.includes("cms")) capabilities.push("cms");
  return capabilities;
}

/** What is booked online decides which kind of booking system fits (see bookingContext). */
export type BookingKind = "rooms" | "tables" | "appointments";

/** Accommodation booking (phrases, not a bare "room"; see NON_ACCOMMODATION_ROOM_TERMS). */
const ROOM_BOOKING_TERMS = [
  "room booking*",
  "room reservation*",
  "book a room",
  "guest room*",
  "hotel*",
  "hostel*",
  "guest house*",
  "guesthouse*",
  "apartment rental*",
  "holiday rental*",
  "vacation rental*",
  "accommodation*",
  "lodging",
  // No "hospitality": the industry also covers restaurants, so it must not decide room booking.
  "nocleg*",
  "rezerwacja pokoi",
  "rezerwacje pokoi",
  "rezerwacji pokoi",
  "apartament*",
  "pensjonat*",
  "zakwaterowan*",
] as const;

/** Rooms booked by the hour, not for a stay: their booking is an appointment, not accommodation. */
const NON_ACCOMMODATION_ROOM_TERMS = [
  "escape room*",
  "meeting room*",
  "conference room*",
  "rehearsal room*",
  "study room*",
  "pokoj zagadek",
  "pokoje zagadek",
] as const;

/** Restaurant table booking. */
const TABLE_BOOKING_TERMS = [
  "table booking*",
  "table reservation*",
  "book a table",
  "reserve a table",
  "stolik*",
  "restaurant*",
  "restauracj*",
  "gastronomi*",
  "bistro*",
] as const;

const BOOKING_EXAMPLES: Readonly<Record<BookingKind, readonly string[]>> = {
  rooms: ["Profitroom", "Hotres", "Cloudbeds"],
  tables: ["TheFork", "OpenTable"],
  appointments: ["Calendly", "Booksy", "Cal.com"],
};

/**
 * Kind of online booking and example providers of the right tool class: hotel room inventory needs a
 * booking engine with a channel manager, restaurant tables a reservation system, everything else an
 * appointment scheduler. The booking features decide first, then the industry, then the purpose.
 * Shared by the booking-provider gap and dependency so their examples agree.
 */
export function bookingContext(
  brief: ProjectBrief,
  features: readonly NormalizedFeature[],
): { kind: BookingKind; examples: readonly string[] } {
  const bookingFeatures = features
    .filter((feature) => feature.capabilities.includes("booking"))
    .map((feature) => feature.source)
    .join("\n");
  for (const text of [bookingFeatures, brief.business?.industry ?? "", brief.project.purpose]) {
    const kind: BookingKind | undefined =
      containsTerm(text, ROOM_BOOKING_TERMS) && !containsTerm(text, NON_ACCOMMODATION_ROOM_TERMS)
        ? "rooms"
      : containsTerm(text, TABLE_BOOKING_TERMS)
        ? "tables"
        : undefined;
    if (kind !== undefined) return { kind, examples: BOOKING_EXAMPLES[kind] };
  }
  return { kind: "appointments", examples: BOOKING_EXAMPLES.appointments };
}

/**
 * Words that make a constraints.mustUse entry name the provider for a capability even when the
 * provider itself is unknown to NEXORA ("Booking engine from Profitroom", "Payments via Acme Pay").
 */
const PROVIDER_ROLE_TERMS: Readonly<Record<"payments" | "booking", readonly string[]>> = {
  payments: ["payment*", "merchant*", "platnos*", "platnic*", "bramk*"],
  // Calendar words are not a booking role: a calendar is a channel (BOOKING_CHANNEL_TERMS), not the booking system.
  booking: ["booking*", "reservation*", "scheduling", "scheduler*", "rezerwac*"],
};

/** Region names that put the audience under GDPR (EU/EEA, with Poland in EN and PL). */
const EU_REGION_TERMS = [
  "eu",
  "eea",
  "europe*",
  "unia europejska",
  "ue",
  "poland",
  "polska",
  "polsce",
  "pl",
  "germany",
  "niemcy",
  "france",
  "francja",
  "austria",
  "belgium",
  "bulgaria",
  "croatia",
  "cyprus",
  "czechia",
  "czech republic",
  "czechy",
  "denmark",
  "estonia",
  "finland",
  "greece",
  "hungary",
  "ireland",
  "italy",
  "latvia",
  "lithuania",
  "litwa",
  "luxembourg",
  "malta",
  "netherlands",
  "portugal",
  "romania",
  "slovakia",
  "slowacja",
  "slovenia",
  "spain",
  "sweden",
  "norway",
  "iceland",
  "liechtenstein",
  // GDPR-equivalent regimes: UK GDPR and the Swiss FADP.
  "united kingdom",
  "uk",
  "gb",
  "great britain",
  "england",
  "scotland",
  "wales",
  "wielka brytania",
  "switzerland",
  "szwajcaria",
] as const;

/** "Integration with Booksy" or "Booksy" as a feature of its own: the provider, not a quiz or a page about it. */
function connectsOnly(source: string, terms: readonly string[]): boolean {
  const name = normalizeText(source)
    .replace(/^(?:integrat(?:ion|ed)|integracja|connect(?:ion|ed)|polaczenie|synchroni[sz]a[a-z]*) (?:with|to|z|ze) /, "")
    .replace(/ integration$/, "");
  return name.split(" ").length <= 2 && containsTerm(name, terms);
}

/**
 * Entries of the brief that name a provider for a capability: constraints.mustUse entries that name
 * a known provider or describe the role ("Booking engine from Profitroom"), plus features that map
 * to that capability and name a known provider (e.g. "Payments via Stripe"). Restricting the
 * feature check to features of the capability avoids false hits such as "square photos" for Square.
 */
export function namedProviders(
  brief: ProjectBrief,
  features: readonly NormalizedFeature[],
  capability: Extract<Capability, "payments" | "booking">,
): string[] {
  const terms = capability === "payments" ? PAYMENT_PROVIDER_TERMS : BOOKING_PROVIDER_TERMS;
  const fromMustUse = (brief.constraints?.mustUse ?? []).filter(
    (entry) =>
      containsTerm(entry, terms) ||
      // A payment method ("Card payments") is not a payment provider; for booking it is merely how the
      // booking is paid ("Online booking paid by card"), so the booking role still counts. A calendar or
      // OTA channel ("Google Calendar", "Booking.com") is not the booking system, so the booking role is
      // read from the rest of the entry only ("Acme booking engine with Airbnb sync" still counts, GF-0037).
      (capability === "payments"
        ? containsTerm(entry, PROVIDER_ROLE_TERMS.payments) && !containsTerm(entry, PAYMENT_METHOD_TERMS)
        : containsTerm(withoutBookingChannels(entry), PROVIDER_ROLE_TERMS.booking)),
  );
  const fromFeatures = features
    .filter(
      (feature) =>
        containsTerm(feature.source, terms) &&
        (feature.capabilities.includes(capability) || (capability === "booking" && feature.custom && connectsOnly(feature.source, terms))),
    )
    .map((feature) => feature.source);
  return [...new Set([...fromMustUse, ...fromFeatures])];
}

/**
 * constraints.mustUse entries that name a calendar or OTA listing channel but no booking system
 * ("Google Calendar", "Booking.com"): the booking system integrates them, they are not it (GF-0037).
 */
export function bookingChannels(brief: ProjectBrief, features: readonly NormalizedFeature[]): string[] {
  const named = new Set(namedProviders(brief, features, "booking"));
  return (brief.constraints?.mustUse ?? []).filter(
    (entry) => containsTerm(entry, BOOKING_CHANNEL_TERMS) && !named.has(entry),
  );
}

/**
 * Payment *methods* (offered through a provider): naming one in constraints.mustUse ("BLIK",
 * "Card payments") neither names nor hints at the provider.
 */
const PAYMENT_METHOD_TERMS = [
  "blik",
  "card*",
  "karta*",
  "karty",
  "kartami",
  "apple pay",
  "google pay",
  "bank transfer*",
  "przelew*",
  "cash*",
  "gotowk*",
  "pobrani*",
  "cod",
] as const;

/** Common mustUse tools that are certainly not payment/booking providers (CMS, frameworks, hosting...). */
const NON_PROVIDER_TOOL_TERMS = [
  "wordpress",
  "wix",
  "squarespace",
  "webflow",
  "drupal",
  "joomla",
  "sanity",
  "contentful",
  "strapi",
  "payload",
  "decap",
  "keystatic",
  "next.js",
  "nextjs",
  "next js",
  "astro",
  "react",
  "vue*",
  "nuxt",
  "svelte*",
  "angular",
  "tailwind*",
  "typescript",
  "node*",
  "php",
  "laravel",
  "django",
  "netlify",
  "vercel",
  "cloudflare",
  "aws",
  "azure",
  "google analytics",
  "google workspace",
  "microsoft 365",
  "office 365",
  "mailchimp",
  "mailerlite",
  "brevo",
  "hubspot",
  "salesforce",
  "github",
  "gitlab",
  "figma",
  "canva",
] as const;

/**
 * Common mustUse tools that are not payment/booking providers by themselves, but whose names are
 * also part of payment or commerce product names ("Facebook Pay", "Pixel Pay", "Instagram Shopping").
 * Unlike NON_PROVIDER_TOOL_TERMS (whose "Payload" contains "pay"), an entry naming one of them is a
 * known non-provider only when it hints at no payments, booking or shop: otherwise it stays a
 * provider candidate (see unrecognizedMustUse).
 */
const NON_PROVIDER_TOOL_TERMS_UNLESS_HINTED: readonly string[] = [
  // Workspace, collaboration and automation tools (Notion is also used as a headless CMS).
  "notion",
  "slack",
  "trello",
  "asana",
  "jira",
  "confluence",
  "airtable",
  "zapier",
  // normalizeText keeps the dot ("Make.com" -> "make.com"); "make com" covers the spaced spelling.
  "make.com",
  "make com",
  "clickup",
  "monday.com",
  "monday com",
  "basecamp",
  "miro",
  "google drive",
  "google docs",
  "google sheets",
  "dropbox",
  "zoom",
  "microsoft teams",
  "discord",
  // Mailing, chat, form and analytics services.
  ...Object.values(SERVICES).flat(),
  ...Object.values(SUITES).flat(),
  // Consent, social and AI tools.
  "cookiebot",
  "instagram",
  "facebook",
  "pixel",
  "chatgpt",
  "openai",
];

/** Shop wording that, next to a social/workspace tool name, may name a commerce product ("Instagram Shopping", "Facebook Marketplace"). */
const SHOP_HINT_TERMS = ["shop*", "store", "sklep*", "marketplace*", "commerce", "ecommerce", "e commerce"] as const;

/**
 * Hints that an unrecognised mustUse entry is about payments ("Acme Pay", "Bitpay", "Acme Checkout"):
 * "pay" anywhere in a word, because provider names glue it on ("Tpay", "Paynow").
 */
function hintsPayments(entry: string): boolean {
  return normalizeText(entry).includes("pay") || containsTerm(entry, ["checkout*", "billing*", "wallet*", "invoic*", "faktur*"]);
}

/** Hints that an unrecognised mustUse entry is about booking ("Acme Book", "Acme Appointments"). */
function hintsBooking(entry: string): boolean {
  return containsTerm(entry, ["book*", "appointment*", "termin*", "wizyt*", "grafik*"]);
}

/**
 * The unrecognised constraints.mustUse candidates for a capability's provider (see unrecognizedMustUse),
 * split by whether the entry's own name hints at that capability. Only `hinted` entries ("Acme Pay" for
 * payments, "Acme Appointments" for booking) may be stated as the provider in an assumption; `unhinted`
 * ones (a tool such as "Trello" that NEXORA does not list) are only offered as candidates to confirm, so
 * an unrelated tool is never presented as the booking or payment provider (GF-0022).
 */
export function providerCandidates(
  brief: ProjectBrief,
  capability: Extract<Capability, "payments" | "booking">,
): { hinted: string[]; unhinted: string[] } {
  // Shop products ("Instagram Shopping", "Facebook Marketplace") take the payments, so shop wording counts as a payments hint.
  const hints =
    capability === "payments"
      ? (entry: string) => hintsPayments(entry) || containsTerm(entry, SHOP_HINT_TERMS)
      : hintsBooking;
  const candidates = unrecognizedMustUse(brief, capability);
  return { hinted: candidates.filter(hints), unhinted: candidates.filter((entry) => !hints(entry)) };
}

/** `"A" or "B"` for a question. */
function quotedAlternatives(entries: readonly string[]): string {
  return entries.map((entry) => `"${entry}"`).join(" or ");
}

/**
 * constraints.mustUse entries NEXORA does not recognise as any payment/booking provider or role
 * (e.g. "Paddle" before it was listed, "Acme Pay"): when no provider is named, one of them may well
 * be the client's provider, so the gap is downgraded to an assumption instead of blocking the plan.
 * With a `capability`, only the candidates for that capability's provider: an entry that hints at the
 * other capability only ("Acme Pay" for booking, "Acme Appointments" for payments) is left out.
 */
export function unrecognizedMustUse(
  brief: ProjectBrief,
  capability?: Extract<Capability, "payments" | "booking">,
): string[] {
  const known = [
    ...PAYMENT_PROVIDER_TERMS,
    ...BOOKING_PROVIDER_TERMS,
    ...BOOKING_CHANNEL_TERMS,
    ...PROVIDER_ROLE_TERMS.payments,
    ...PROVIDER_ROLE_TERMS.booking,
    ...PAYMENT_METHOD_TERMS,
    ...NON_PROVIDER_TOOL_TERMS,
  ];
  const isKnownTool = (entry: string): boolean =>
    containsTerm(entry, NON_PROVIDER_TOOL_TERMS_UNLESS_HINTED) &&
    !hintsPayments(entry) &&
    !hintsBooking(entry) &&
    !containsTerm(entry, SHOP_HINT_TERMS);
  const hosting = clientHosting(brief);
  const isHosting = (entry: string): boolean => hosting?.field === "constraints.mustUse" && hosting.text === entry;
  const unrecognized = (brief.constraints?.mustUse ?? []).filter(
    (entry) => !containsTerm(entry, known) && !isKnownTool(entry) && !isHosting(entry),
  );
  if (capability === undefined) return unrecognized;
  return unrecognized.filter((entry) =>
    capability === "payments"
      ? hintsPayments(entry) || !hintsBooking(entry)
      : hintsBooking(entry) || !hintsPayments(entry),
  );
}

/**
 * Regions that mean a worldwide or international audience — which includes EU/UK visitors, so
 * GDPR/UK GDPR applies as well.
 */
const GLOBAL_REGION_TERMS = [
  "worldwide",
  "world",
  "global*",
  "international*",
  "everywhere",
  "all",
  "all countries",
  "emea",
  "caly swiat",
  "swiat",
  "miedzynarodow*",
  "globaln*",
] as const;

/** First number written before a product word ("800 products", "ok. 1 200 produktów", "2,500 SKUs"). */
const PRODUCT_COUNT = /(\d{1,3}(?:[ ,.]\d{3})+|\d+)\s*\+?\s*(?:products?|produkt\w*|items?|skus?|artikel\w*|towar\w*)\b/;

/** Product count stated in the features, if any. */
export function statedProductCount(brief: ProjectBrief): number | undefined {
  for (const feature of brief.features) {
    const match = PRODUCT_COUNT.exec(normalizeText(feature));
    if (match?.[1]) return Number(match[1].replace(/[ ,.]/g, ""));
  }
  return undefined;
}

/** Where visitors meet or vote: no capability brings it, whichever stands beside it ("Contact form and a forum"). */
const MEETING_TERMS = ["forum*", "message board*", "voting", "glosowan*"];
/** Wording of a feature that keeps data of many visitors, sends them news of it or shows it live: no static page does. */
const SERVER_FEATURE_TERMS = [
  ...MEETING_TERMS,
  ...["dashboard*", "admin panel*", "api", "real time*", "role based*", "audit log*", "saved search*", "user generated*"],
  ...["upload*", "posting", "post ad*", "post job*", "post listing*", "post offer*", "post comment*", "post question*", "post a", "post their", "post your"],
  ...["add a", "add an", "add their", "add your", "list their", "alert*", "notification*", "private messag*", "direct messag*"],
  ...["comments", "commenting", "realtime"],
  ...["kokpit*", "panel klient*", "panel uzytkownik*", "panel pracodawc*", "panel administr*", "panel zarzadz*", "czasie rzeczywistym"],
  ...["wgrywan*", "wgrani*", "wgraj*", "przesylan* plik*", "przeslani* plik*", "przeslij plik*", "dodaj", "dodawan*", "dodani*", "publikowan* ogloszen*", "powiadom*"],
  ...["od czytelnik*", "od mieszkanc*", "od uzytkownik*", "komentarz*", "komentowan*", "prywatn* wiadomosc*", "wiadomosc* prywatn*", "dziennik* zdarzen*", "zapisane wyszukiwan*"],
];

/**
 * The same words in what the client writes, such as the documentation of an API or a comment on a law, and in what it
 * sells or does elsewhere ("Dashboard cameras", "Fire alert service", "Posting workers abroad"). Only wordings that visitors
 * hardly mean: a question too many costs less than a static site for "Job alert service" or "Comments by our members".
 */
const NO_SERVER_FEATURE = [
  ...["api doc*", "api reference*", "api guide*", "dokumentacj* api", "dokumentacj* rest api"],
  ...["customer comments", "client comments", "expert comments", "comments from customers", "komentarz* klient*", "komentarz* ekspert*"],
  ...["bible comments", "comments on the law", "comments on the act", "comments on the gospel", "comments by the coach*", "comments by the editor*"],
  ...["ewangel*", "biblii", "czytan*", "ustaw*", "kodeks*", "orzecz*", "wyrok*"].map((text) => `komentarz* do ${text}`),
  ...["api development", "api integration service*", "programowan* api", "tworzen* api", "dashboard camera*", "dashboard repair*", "dashboard design*", "dashboard installation*", "car dashboard*", "installation of dashboard*", "kokpit* samochod*"],
  ...["fire alert*", "alert system* installation*", "installation of alert system*", "posting worker*", "posting of worker*", "real time pcr", "dodawan* rusztowan*", "upload speed*"],
  ...["voting location*", "voting station*", "voting result*", "wyniki glosowan*", "forum romanum", "role based training*"],
];

/** Capabilities that show content only. Of the others a form or a newsletter sends notifications, and a CMS has a panel. */
const SHOWING_CAPABILITIES: readonly Capability[] = ["blog", "gallery", "maps", "file-downloads", "search"];

/**
 * Gap for a static site with a feature that sounds like an application (SERVER_FEATURE_TERMS), custom or beside a capability
 * that only shows content ("Gallery where guests upload photos"): no rule plans a server for it, and a plan that is silent
 * about it would be taken for settled.
 */
function serverNeedGap(brief: ProjectBrief, profile: ProjectProfile, features: readonly NormalizedFeature[]): RequirementGap | undefined {
  const asking = features.filter(({ source, custom, standardPage, excluded, capabilities }) => {
    if (standardPage || excluded) return false;
    const terms = custom || capabilities.some((capability) => SHOWING_CAPABILITIES.includes(capability)) ? SERVER_FEATURE_TERMS : MEETING_TERMS;
    return containsTerm(removeTerms(withoutRefusals(source), NO_SERVER_FEATURE), terms);
  });
  if (asking.length === 0 || selectStack(brief, profile).runtime !== "static") return undefined;
  const list = asking.map((feature) => `"${feature.source}"`).join(", ");
  return {
    id: "server-need",
    field: "features",
    severity: "important",
    question: `Do visitors add, send or see data that changes while the site runs in ${list}, and does an existing system or service keep that data?`,
    assumption: `The static site is a provisional choice: ${list} may need a server with a database, or an external service. That is settled with the client before development starts; if the site itself keeps the data, the project type and the stack are chosen again.`,
  };
}

/** What each character looks like, for a client who has to choose one. */
const CHARACTER_WORDS: Readonly<Record<DesignCharacter, string>> = {
  calm: "quiet and clear",
  warm: "friendly",
  editorial: "for reading and pictures",
  bold: "large and loud",
  practical: "compact",
};

/** Says which character was chosen for the client and why; words about the look are nowhere applied by themselves. */
function designCharacterGap(brief: ProjectBrief, type: ProjectType): RequirementGap | undefined {
  const { character, source } = designCharacter(brief, type);
  if (source === "brief") return undefined;
  const described = brief.business?.brandContext !== undefined;
  const others = DESIGN_CHARACTERS.filter((other) => other !== character).map((other) => `${other} (${CHARACTER_WORDS[other]})`);
  const why = source === "industry" ? "for the industry in business.industry" : `for the kind of site (${type})`;
  return {
    id: "design-character",
    field: "design.character",
    severity: described ? "important" : "optional",
    question: `Which character should the design have: ${DESIGN_CHARACTERS.join(", ")}?${described ? " And what in business.brandContext describes the look, such as a ground, a font or a colour?" : ""}`,
    assumption:
      `design.character is not set: "${character}" (${CHARACTER_WORDS[character]}) was chosen ${why}, for client approval. The others are ${others.join(", ")}.` +
      (described
        ? " The words of business.brandContext are not applied by themselves: whoever writes the brief turns them into design.character and design.primaryColor, and what neither can say is agreed with the client."
        : ""),
  };
}

const businessTexts = ({ business, project, audience }: ProjectBrief): BusinessTexts => ({
  industry: business?.industry,
  purpose: project.purpose,
  audience: audience.primary,
});

/** The topics that the client's trade puts on the table (src/knowledge/industries.ts). It names them and states no rule. */
function industryGap(brief: ProjectBrief): RequirementGap | undefined {
  const topics = requirementTopics(businessTexts(brief));
  if (topics.length === 0) return undefined;
  return {
    id: "industry-requirements",
    field: "business.industry",
    severity: "important",
    question: `Which rules does the client have to follow on the website, and what is already in place? To confirm, as far as each applies: ${topics.map(topicText).join("; ")}.`,
    assumption:
      "The brief points to a trade that may have rules of its own; NEXORA names the topics and does not say what applies. Until the client or their lawyer confirms them, the website " +
      `${topics.some(isGoods) ? "puts none of these goods on sale and " : ""}publishes no picture of a child, no legal text and no claim of compliance.`,
  };
}

const HEALTH_NOTE = " Health data is special-category data (GDPR Art. 9):";

/**
 * What the gaps of a plan do not ask about, by name alone ("alcohol"): the topics of trades with rules of their own and, where the
 * plan asks about personal data, health. The table of trades is closed and a brief is free text, so the report names what was not
 * read: a trade that was not recognised must not be passed over in silence.
 */
export function unreadTopics(gaps: readonly RequirementGap[]): string[] {
  const asked = gaps.find(({ id }) => id === "industry-requirements")?.question ?? "";
  const privacy = gaps.find(({ id }) => id === "privacy-compliance");
  return [
    ...TOPIC_ORDER.map(topicText).filter((text) => !asked.includes(text)).map((text) => text.replace(/ \(.*$/, "")),
    ...(privacy !== undefined && !(privacy.assumption ?? "").includes(HEALTH_NOTE) ? ["data about health in forms"] : []),
  ];
}

/** Options of {@link analyzeGaps}. */
export interface AnalyzeGapsOptions {
  /**
   * Reference date (ISO YYYY-MM-DD) the deadline is checked against. Without it no
   * deadline-feasibility gap is produced, so the analysis stays deterministic.
   */
  today?: string;
  /** What the brief says about who may see the site (readAccess); without it nothing is asked about it. */
  access?: SiteAccess;
}

/** Shortest lead time (days) NEXORA plans a website launch in; a closer deadline is flagged. */
export const MIN_LEAD_TIME_DAYS = 28;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from `today` to `deadline` (both ISO YYYY-MM-DD, compared as UTC calendar dates). */
function daysUntil(deadline: string, today: string): number {
  return Math.round((Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

/**
 * Important gap when the deadline is not after the reference date or is closer than the minimum
 * lead time; the date is re-agreed at intake rather than silently accepted.
 */
function deadlineFeasibilityGap(deadline: string, today: string): RequirementGap | undefined {
  const days = daysUntil(deadline, today);
  if (days >= MIN_LEAD_TIME_DAYS) return undefined;
  if (days <= 0) {
    return {
      id: "deadline-feasibility",
      field: "constraints.deadline",
      severity: "important",
      question: `The deadline ${deadline} is not after the planning date ${today}: what is the actual launch date?`,
      assumption: `The deadline ${deadline} has already passed and is treated as outdated: a new launch date is agreed with the client at intake, and the work follows the workflow order of the plan until then.`,
    };
  }
  return {
    id: "deadline-feasibility",
    field: "constraints.deadline",
    severity: "important",
    question: `The deadline ${deadline} is only ${days} day${days === 1 ? "" : "s"} after the planning date ${today} (minimum lead time ${MIN_LEAD_TIME_DAYS} days): is the date fixed, and which features can follow after launch?`,
    assumption: `The deadline ${deadline} is too close for the planned scope: NEXORA proposes a phased launch (a minimum site by the deadline, the remaining features afterwards) and re-agrees the date with the client at intake.`,
  };
}

/** Capabilities that come from the brief's features alone (without mustUse or type inference). */
function featureCapabilities(features: readonly NormalizedFeature[], profile: ProjectProfile): Capability[] {
  const fromFeatures = new Set(features.flatMap((feature) => feature.capabilities));
  // An e-commerce project always takes payments (see buildProfile), so that is not mustUse-only either.
  if (profile.type === "e-commerce" || fromFeatures.has("e-commerce")) fromFeatures.add("payments");
  return [...fromFeatures];
}

/** Booking-provider assumption naming the right tool class (see bookingContext). */
function bookingProviderAssumption(brief: ProjectBrief, features: readonly NormalizedFeature[]): string {
  const { kind } = bookingContext(brief, features);
  const provider =
    kind === "rooms"
      ? "An external hotel booking engine with a channel manager is integrated"
      : kind === "tables"
        ? "An external table reservation system is embedded"
        : "An external scheduling provider is embedded";
  return `${provider}; the provider is chosen during architecture.`;
}

/**
 * The features a costly capability was read from, for the question about it: a feature read wrongly is then seen before anybody
 * opens an account or builds a store for it. Nothing when no feature names it.
 */
function plannedFor(features: readonly NormalizedFeature[], capability: Capability, what: string, unwanted: string): string {
  const sources = features.filter((feature) => feature.capabilities.includes(capability)).map((feature) => `"${feature.source}"`);
  return sources.length === 0 ? "" : ` ${what} planned for ${sources.join(", ")}; if ${unwanted}, the client says so instead.`;
}

/** Booking-provider question with examples of the right tool class (see bookingContext). */
function bookingProviderQuestion(brief: ProjectBrief, features: readonly NormalizedFeature[]): string {
  const { kind, examples } = bookingContext(brief, features);
  const system =
    kind === "rooms"
      ? "a hotel booking engine / channel manager"
      : kind === "tables"
        ? "a table reservation system"
        : "a booking/scheduling system";
  return `Do you already use ${system} (e.g. ${examples.join(", ")})?`;
}

const SEVERITY_RANK: Record<GapSeverity, number> = { blocking: 0, important: 1, optional: 2 };

/** Measurable signals per capability, used to derive KPIs from the primary outcome. */
const KPI_SIGNALS: Partial<Record<Capability, string>> = {
  "e-commerce": "orders and checkout conversion rate",
  booking: "completed bookings",
  "contact-form": "qualified contact-form leads",
  newsletter: "newsletter sign-ups",
  "user-accounts": "registered and returning users",
  "file-downloads": "downloads",
};

/**
 * KPI for payments without a shop or bookings (donations, vouchers, plan checkout). A shop always
 * has payments too and its orders KPI already measures them; payments with bookings are deposits
 * counted by the bookings KPI.
 */
const PAYMENTS_KPI = "completed online payments/donations (count and value)";

function deriveKpis(brief: ProjectBrief, profile: ProjectProfile): string {
  const paymentsMeasuredElsewhere = profile.capabilities.some((capability) => capability === "e-commerce" || capability === "booking");
  const signals = profile.capabilities
    .map((capability) =>
      capability === "payments" && !paymentsMeasuredElsewhere ? PAYMENTS_KPI : KPI_SIGNALS[capability],
    )
    .filter((signal): signal is string => signal !== undefined);
  const measured = signals.length > 0 ? signals.join(", ") : "goal conversions (key call-to-action clicks)";
  return (
    `KPIs are derived from the primary outcome ("${brief.goals.primaryOutcome}"): ${measured}, ` +
    "plus organic traffic and Core Web Vitals, measured monthly against a post-launch baseline."
  );
}

/** Product-catalog assumption: the stated product count when the brief gives one, else ~100. */
function productCatalogAssumption(brief: ProjectBrief, classification: Classification): string {
  const count = statedProductCount(brief);
  const current = migrationSourcePlatforms(brief, { type: classification.type, hasExistingSite: classification.hasExistingSite })
    .filter((platform) => platform.layer === "commerce")
    .map((platform) => platform.name);
  const store = current.length > 0 ? `existing store (${current.join(", ")})` : "existing store";
  const source = classification.hasExistingSite
    ? `imported from the ${store} during migration and managed in the commerce platform's admin panel`
    : "entered and managed in the commerce platform's admin panel";
  return count !== undefined
    ? `About ${count} products (as stated in the brief), ${source}${count > 500 ? "; bulk import (CSV/API) is planned rather than manual entry" : ""}.`
    : `Up to ~100 products, ${source}.`;
}

/**
 * Project types whose archetype has neither a shop nor user accounts. Given explicitly next to a
 * requirement for one of them, the brief contradicts itself: inferred, the type would follow the
 * capability (see TYPE_DECIDING_CAPABILITIES).
 */
const CONTENT_PROJECT_TYPES: readonly ProjectType[] = ["marketing-site", "landing-page", "portfolio", "blog-content"];

/** Capabilities that decide an inferred project type, with that type, in classifyProject's order. */
const TYPE_DECIDING_CAPABILITIES: ReadonlyArray<readonly [Capability, ProjectType]> = [
  ["e-commerce", "e-commerce"],
  ["user-accounts", "web-application"],
];

/**
 * Stack layer a required platform fills. A CMS and a hosted site builder fill the same one (the
 * stack's CMS layer, see applyMustUsePlatforms in stack/select.ts); a server framework (Django) can
 * be the back end of a site framework (Astro), so the two are separate layers.
 */
type ConflictLayer = "framework" | "server" | "content" | "commerce";

const CONFLICT_LAYERS: readonly ConflictLayer[] = ["framework", "server", "content", "commerce"];

const CONFLICT_LAYER_LABELS: Readonly<Record<ConflictLayer, string>> = {
  framework: "site framework",
  server: "server framework",
  content: "CMS or site builder",
  commerce: "commerce platform",
};

function conflictLayer(platform: KnownPlatform): ConflictLayer {
  if (platform.layer === "cms" || platform.layer === "builder") return "content";
  if (platform.layer === "framework") return isServerFramework(platform) ? "server" : "framework";
  return platform.layer;
}

/** Names of the platforms in one layer, in the given (KNOWN_PLATFORMS) order. */
function namesInLayer(platforms: readonly KnownPlatform[], layer: ConflictLayer): string[] {
  return platforms.filter((platform) => conflictLayer(platform) === layer).map((platform) => platform.name);
}

/**
 * Accounts of the client's own side, not of the site's visitors: staff, team, editors, owners and
 * partners, and the systems only they log in to ("Staff login to the admin panel", "Logowanie dla
 * zespołu", "Logowanie do panelu CMS").
 */
const STAFF_ACCOUNT_TERMS = [
  "staff",
  "employee*",
  "admin*",
  "team",
  "editor*",
  "owner*",
  "partner*",
  "doctor*",
  "back office",
  "intranet*",
  "cms",
  "pracownik*",
  "personel*",
  "zespol*",
  "redakc*",
  "redaktor*",
  "wlasciciel*",
  "lekarz*",
  "edycji tresci",
] as const;
/** Accounts of the site's visitors ("No customer accounts", "Bez kont klientów"). */
const VISITOR_ACCOUNT_TERMS = [
  "customer*",
  "client*",
  "user",
  "visitor*",
  "patient*",
  "klient*",
  "uzytkownik*",
  "pacjent*",
] as const;
/**
 * Visitor accounts named as a phrase in normalized text, which a feature may hold next to staff ones
 * ("Customer accounts and admin panel", "Konta klientów i panel administratora"). A visitor word on its
 * own is not enough ("Staff login to manage customer orders"), nor are the staff's "user accounts".
 */
const VISITOR_ACCOUNTS = [
  /(?<![a-z0-9])(?:(?:customer|client|visitor|patient|member)s?|(?<!(?:staff|employee|admin|team|editor) )users?)(?: (?:and|or) [a-z]+)? (?:accounts?|log ?ins?|portals?|zones?|areas?|registrations?)(?![a-z0-9])/,
  /(?<![a-z0-9])(?:accounts?|log ?ins?|portals?|registrations?) for (?:[a-z]+ (?:and|or) )?(?:customers|clients|visitors|patients|users|members)(?![a-z0-9])/,
  /(?<![a-z0-9])(?:kont[a-z]*|stref[a-z]*|portal[a-z]*|logowan[a-z]*|rejestracj[a-z]*) (?:dla (?:[a-z]+ (?:i|oraz|lub) )?)?(?:klient|uzytkownik|pacjent)[a-z]*/,
  /(?<![a-z0-9])panel[a-z]* (?:(?:klienta|uzytkownika|pacjenta)(?![a-z0-9])|dla (?:[a-z]+ (?:i|oraz|lub) )?(?:klient|uzytkownik|pacjent)[a-z]*)/,
] as const;

/**
 * Wording of a link to a login in another system, up to the end of its phrase: "Login link", "Login
 * link to the app", "Link do logowania do systemu zamówień". Accounts named outside it are built here
 * ("User accounts, link to the terms", "Link to the terms and customer login").
 */
const LOGIN_LINK =
  /(?<![\p{L}\p{N}])(?:(?:login|log[\s-]in|sign[\s-]in)\s+links?(?:\s+to(?=\s)(?:(?!\s(?:and|i|oraz|[-–—+&])\s)[^,;()])*)?|(?:links?|linki|odno[sś]nik\p{L}*)(?:\s+logowania)?\s+(?:to|do)(?=\s)(?:(?!\s(?:and|i|oraz|[-–—+&])\s)[^,;()])*)(?![\p{L}\p{N}])/giu;
/** Links that belong to accounts built here: a password reset, a confirmation or a magic link. */
const ACCOUNT_LINK_TERMS = [
  "magic",
  "reset*",
  "password*",
  "confirm*",
  "verif*",
  "activat*",
  "hasl*",
  "potwierdz*",
  "weryfik*",
  "aktyw*",
] as const;
/**
 * A link sent to the user, in a normalized clause: "Login link sent by email" (or the sending in a
 * clause of its own, "..., sent by e-mail"), "Login link by e-mail", "SMS login link". E-mail named
 * for anything else ("Login link to the app, e-mail contact") does not make the login one built here.
 */
const LINK_BY_MESSAGE = [
  /(?:^|(?<![a-z0-9])link[a-z]* (?:.* )?)(?:(?:sent|send) (?:[a-z]+ )?(?:by|via|in|over|to) (?:[a-z]+ )?|(?:(?:wysyl|przesyl)[a-z]*|(?:wysl|przesl)an[a-z]*) (?:[a-z]+ ){0,3})(?:e ?mail|mail|sms)/,
  /(?<![a-z0-9])links? (?:by|via|in|over) (?:an? )?(?:e ?mail|sms)/,
  /(?<![a-z0-9])(?:e ?mail(?:ed)?|sms) (?:with an? )?(?:login|log in|sign in) links?(?![a-z0-9])/,
  /(?<![a-z0-9])logowania (?:przez |w |na )?(?:e ?mail|mail|sms)/,
] as const;

/** True when the feature names accounts only as the target of a link to a login in another system. */
function isLoginLinkOnly(feature: NormalizedFeature): boolean {
  if (containsTerm(feature.source, ACCOUNT_LINK_TERMS)) return false;
  const clauses = feature.source.split(/[,;()]/).map(normalizeText);
  if (clauses.some((clause) => LINK_BY_MESSAGE.some((pattern) => pattern.test(clause)))) return false;
  const source = feature.source.normalize("NFC");
  const rest = source.replace(LOGIN_LINK, " ");
  if (rest === source) return false;
  return !/[\p{L}\p{N}]/u.test(rest) || !normalizeFeatures([rest]).some((part) => part.capabilities.includes("user-accounts"));
}

/**
 * True when the accounts required and those ruled out are different people's: every feature that
 * requires them names the staff and no visitor accounts, and every feature that rules them out names
 * the visitors.
 */
function accountsOfDifferentPeople(requiring: readonly NormalizedFeature[], rulingOut: readonly NormalizedFeature[]): boolean {
  return (
    requiring.length > 0 &&
    requiring.every((feature) => {
      const text = normalizeText(feature.source);
      return containsTerm(text, STAFF_ACCOUNT_TERMS) && !VISITOR_ACCOUNTS.some((pattern) => pattern.test(text));
    }) &&
    rulingOut.every((feature) => containsTerm(feature.source, VISITOR_ACCOUNT_TERMS))
  );
}

/**
 * Gaps for requirements that contradict each other (NX-AUD-003). A certain contradiction is never
 * resolved by an assumption: only the client knows which requirement applies, so the plan is blocked
 * on the question. The first two kinds read free text, so they block only when both sides are plain
 * statements (certainty.ts), and the last two only when the required platforms are named plainly
 * (plainMustUsePlatforms in stack/select.ts: not "Product import from WooCommerce" or "Next.js or
 * Astro") and the preferred stack is plain (readStack there); any other wording that may contradict is
 * an "important" gap with the same question, whose assumption says what the plan builds. One gap per kind,
 * blocking when any contradiction in it is certain. Detected deterministically:
 * - capability-conflict: a capability the plan builds (from a feature, constraints.mustUse or
 *   project.type) that a feature explicitly rules out ("No online shop", see excludedCapabilities),
 *   except staff accounts next to ruled-out visitor accounts (accountsOfDifferentPeople);
 * - project-type-conflict: an explicit content type (marketing site, landing page, portfolio, blog)
 *   next to a shop or user accounts, which make it an e-commerce or web-application project (a link
 *   to a login elsewhere, "Login link to the app", does not, and a bare "Login" or "Accounts" is only asked about);
 * - must-use-conflict: several platforms required for one stack layer (two CMSs or site builders,
 *   two commerce platforms, two site or two server frameworks; a site framework with a server
 *   framework as its back end is no conflict); an important gap when a preferredStack that is not plain
 *   names all of them, as it may say what each is for ("Astro for the site, Next.js for the app");
 * - preferred-stack-conflict: constraints.preferredStack naming a different platform for a layer that
 *   constraints.mustUse fills (a required back end next to a preferred front end, or the reverse, is
 *   combined with it: missingFrameworks in stack/select.ts), or ruling out a required platform
 *   ("Next.js, not WordPress"). Of alternatives ("WordPress or Astro") one that fits is enough. One
 *   that names no framework ("TypeScript and Tailwind CSS") is used with the required one: an
 *   important gap (frameworksUsedWithPreferred in stack/select.ts, which the stack follows);
 * - preferred-stack-unclear, never blocking and instead of the one before: a preferredStack that names a
 *   platform in a text that is not plain ("Currently on Wix", "We prefer WordPress over Wix"), that
 *   leaves the choice open ("No preference between Shopify and Medusa", "Next.js (currently Shopify)"), or,
 *   next to the one before if there is one, that refuses a tool, a host or a language which the plan may still
 *   name ("No Vercel", "No PHP" with a required Laravel).
 */
function conflictGaps(
  brief: ProjectBrief,
  profile: ProjectProfile,
  features: readonly NormalizedFeature[],
): RequirementGap[] {
  const gaps: RequirementGap[] = [];
  const quote = (text: string): string => `"${text}"`;

  const required = mustUseCapabilities(brief);
  const stating = furtherLanguageFeatures(features, profile.locales);
  const requiring = (capability: Capability): NormalizedFeature[] =>
    features.filter(
      (feature) => feature.capabilities.includes(capability) || (capability === "multilingual" && stating.includes(feature)),
    );
  const excluded = new Map(features.map((feature) => [feature, excludedCapabilities([feature])]));
  const rulingOut = (capability: Capability): NormalizedFeature[] =>
    features.filter((feature) => excluded.get(feature)?.includes(capability));

  const conflicting = CAPABILITIES.filter(
    (capability) =>
      rulingOut(capability).length > 0 &&
      profile.capabilities.includes(capability) &&
      !(
        capability === "user-accounts" &&
        !required.includes(capability) &&
        accountsOfDifferentPeople(requiring(capability), rulingOut(capability))
      ),
  );
  if (conflicting.length > 0) {
    const details = conflicting.map((capability) => {
      const requiredBy = requiring(capability).map((feature) => quote(feature.source));
      if (required.includes(capability)) requiredBy.push("constraints.mustUse");
      if (capability === "cms" && prefersCms(brief)) requiredBy.push("constraints.preferredStack");
      if (requiredBy.length === 0) requiredBy.push(`project.type "${profile.type}"`);
      const ruledOutBy = rulingOut(capability).map((feature) => quote(feature.source));
      return `${capability} (required by ${requiredBy.join(", ")}; ruled out by ${ruledOutBy.join(", ")})`;
    });
    const plainMustUse = plainMustUseCapabilities(brief);
    const certain = conflicting.some((capability) =>
      contradictsPlainly(
        capability,
        requiring(capability).map((feature) => feature.source),
        rulingOut(capability).map((feature) => feature.source),
        plainMustUse.includes(capability) || (capability === "e-commerce" && brief.project.type === "e-commerce"),
      ),
    );
    const gap = { id: "capability-conflict", field: "features" };
    gaps.push(
      certain
        ? {
            ...gap,
            severity: "blocking",
            question: `The brief both requires and rules out ${details.join("; ")}: which applies?`,
          }
        : {
            ...gap,
            severity: "important",
            question: `The brief may both require and rule out ${details.join("; ")}: which applies?`,
            assumption: `The plan builds ${conflicting.join(", ")}, as required: the other wording is not read as ruling it out altogether. The client can correct this.`,
          },
    );
  }

  const type = brief.project.type;
  if (type !== undefined && CONTENT_PROJECT_TYPES.includes(type)) {
    // A link to a login in another system builds no accounts here; a magic or reset link does.
    const accounts = requiring("user-accounts");
    const loginLinkOnly =
      !required.includes("user-accounts") &&
      accounts.length > 0 &&
      accounts.every(isLoginLinkOnly);
    const signals = TYPE_DECIDING_CAPABILITIES.filter(
      ([capability]) => profile.capabilities.includes(capability) && !(capability === "user-accounts" && loginLinkOnly),
    );
    const [first] = signals;
    if (first !== undefined) {
      const signalled = signals.map(([capability]) => capability).join(" and ");
      const gap = {
        id: "project-type-conflict",
        field: "project.type",
        question: `The project type is given as "${type}", but the brief requires ${signalled}, which point to the "${first[1]}" type: which type applies?`,
      };
      const certain = signals.some(([capability]) =>
        requiring(capability).some((feature) => requiresPlainly(feature.source, capability)),
      );
      gaps.push(
        certain
          ? { ...gap, severity: "blocking" }
          : {
              ...gap,
              severity: "important",
              assumption: `The project stays a ${type}, as given, and the plan also builds ${signalled}, as the features are read. The client can correct either.`,
            },
      );
    }
  }

  const mustUse = mustUsePlatforms(brief);
  const plainlyRequired = plainMustUsePlatforms(brief);
  const crowded = CONFLICT_LAYERS.map((layer) => [layer, namesInLayer(mustUse, layer)] as const).filter(
    ([, names]) => names.length > 1,
  );
  const preferred = preferredStack(brief);
  if (crowded.length > 0) {
    // "Astro for the site, Next.js for the app" may already say what each of them is for.
    const explained = new Set(preferred?.plain === false ? platformsIn([preferred.text]).map((platform) => platform.name) : []);
    const certain = crowded.some(
      ([, names]) => names.filter((name) => plainlyRequired.has(name)).length > 1 && !names.every((name) => explained.has(name)),
    );
    gaps.push({
      id: "must-use-conflict",
      field: "constraints.mustUse",
      ...(certain
        ? { severity: "blocking" }
        : {
            severity: "important",
            assumption:
              "The plan uses the platforms its stack names: another one named in constraints.mustUse may only be an alternative or be imported from, linked to or replaced. The client can correct this.",
          }),
      question: `constraints.mustUse requires several platforms for one stack layer (${crowded
        .map(([layer, names]) => `${CONFLICT_LAYER_LABELS[layer]}: ${names.join(", ")}`)
        .join("; ")}): which one is used${crowded.length > 1 ? " in each layer" : ""}?`,
    });
  }

  if (preferred?.asks === true || preferred?.refusesTool === true || preferred?.leavesPlatform === true) {
    gaps.push({
      id: "preferred-stack-unclear",
      field: "constraints.preferredStack",
      severity: "important",
      question: `The preferred stack ("${preferred.text}") does not say plainly which platforms are wanted and which are not: which ones should be used?`,
      assumption: preferred.plain
        ? `The plan is built as the recommended stack says; "${preferred.text}" may be meant differently or rule out a tool, a language or a host it names. The client can correct this.`
        : `The plan keeps "${preferred.text}" as the client's words and takes the rest of the stack from the rules and constraints.mustUse: no platform in it is read as a firm choice or refusal. The client can correct this.`,
    });
  }
  if (preferred?.asks === false) {
    const { alternatives, ruledOut } = preferred;
    const plain = mustUse.filter((platform) => plainlyRequired.has(platform.name));
    const together = frameworksUsedWithPreferred(preferred, plain).map((platform) => platform.name);
    // "Integration with Nuxt" next to "Tailwind CSS": not used, but asked about.
    const named = new Set(platformsIn(alternatives).map((platform) => platform.name));
    const aside = mustUse.filter((platform) => platform.layer === "framework" && !plain.includes(platform) && !named.has(platform.name));
    const beside = alternatives.length === 0 ? [] : [...together, ...aside.map((platform) => platform.name)];
    const leftOut = alternatives.map((alternative) => {
      const named = platformsIn([alternative]);
      const missing = new Set(missingFrameworks(alternative, mustUse, alternatives));
      // The preferred stack always replaces the frameworks; other layers only when it names one.
      return CONFLICT_LAYERS.flatMap((layer) => {
        if (layer === "framework" || layer === "server") {
          return namesInLayer(mustUse.filter((platform) => missing.has(platform)), layer);
        }
        const inPreferred = namesInLayer(named, layer);
        return inPreferred.length === 0 ? [] : namesInLayer(mustUse, layer).filter((name) => !inPreferred.includes(name));
      });
    });
    const excluded = mustUse.filter((platform) => ruledOut.includes(platform.name)).map((platform) => platform.name);
    const overridden = [
      ...new Set([...excluded, ...(leftOut.some((names) => names.length === 0) ? [] : (leftOut[0] ?? []))]),
    ];
    if (overridden.length > 0) {
      gaps.push({
        id: "preferred-stack-conflict",
        field: "constraints.preferredStack",
        ...(overridden.some((name) => plainlyRequired.has(name))
          ? { severity: "blocking" }
          : {
              severity: "important",
              assumption: `The plan is built as the recommended stack says: constraints.mustUse may name ${overridden.join(", ")} for something else, such as an import or an integration. The client can correct this.`,
            }),
        question: `The preferred stack ("${preferred.text}") leaves out ${overridden.join(", ")}, required by constraints.mustUse: which applies?`,
      });
    } else if (beside.length > 0) {
      gaps.push({
        id: "preferred-stack-conflict",
        field: "constraints.preferredStack",
        severity: "important",
        question: `The preferred stack ("${preferred.text}") does not name ${beside.join(" or ")}, required by constraints.mustUse: are they used together?`,
        assumption: `The plan uses ${
          together.length > 0 ? `${together.join(" with ")}, required by constraints.mustUse, together with ` : ""
        }the preferred stack ("${preferred.text}")${
          together.length < beside.length ? ": constraints.mustUse may name a platform for something else" : ""
        }. The client can correct this.`,
      });
    }
  }
  return gaps;
}

/**
 * Hosts shared by many sites (social networks, site builders' free subdomains, page hosts): a
 * website address under one of them is a page on someone else's domain, not the client's own.
 */
const SHARED_HOSTS = [
  "facebook.com",
  "fb.com",
  "instagram.com",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "tiktok.com",
  "youtube.com",
  "pinterest.com",
  "google.com",
  "goo.gl",
  "business.site",
  "linktr.ee",
  "wixsite.com",
  "wix.com",
  "webflow.io",
  "squarespace.com",
  "wordpress.com",
  "blogspot.com",
  "weebly.com",
  "jimdosite.com",
  "jimdofree.com",
  "webnode.page",
  "webnode.com",
  "strikingly.com",
  "carrd.co",
  "godaddysites.com",
  "myshopify.com",
  "etsy.com",
  "allegro.pl",
  "booksy.com",
  "znanylekarz.pl",
  "github.io",
  "gitlab.io",
  "netlify.app",
  "vercel.app",
  "pages.dev",
  "web.app",
  "firebaseapp.com",
  "herokuapp.com",
];

/** Path of a start page: the root, a language root ("/pl/") or an index page ("/index.html"). */
const START_PAGE_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?(?:\/|$))?(?:(?:index|default|home)\.[a-z]+)?$/i;

/**
 * The client's own domain from a website address validated by the brief schema, or undefined
 * when the address is not plausibly one: a host name that no registry gives ("https://-bad.example"), a page
 * below the start page ("https://www.facebook.com/fabrikam") or a host under a shared platform (SHARED_HOSTS:
 * "fabrikam.wixsite.com").
 */
function ownDomain(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const host = parsed.hostname;
  if (!DOMAIN_NAME.test(host) || !START_PAGE_PATH.test(parsed.pathname)) return undefined;
  if (SHARED_HOSTS.some((shared) => host === shared || host.endsWith(`.${shared}`))) return undefined;
  return host;
}

/**
 * Identify missing but necessary requirements. Every non-blocking gap carries an explicit
 * assumption NEXORA proceeds with; blocking gaps (decisions only the client can make, e.g.
 * financial/legal, or requirements that certainly contradict each other, see conflictGaps) carry none. Result order: blocking, important, optional — stable within each.
 * `features` are the normalized features of the brief, the ones the profile was built from.
 */
export function analyzeGaps(
  brief: ProjectBrief,
  profile: ProjectProfile,
  classification: Classification,
  features: readonly NormalizedFeature[],
  options: AnalyzeGapsOptions = {},
): RequirementGap[] {
  const gaps: RequirementGap[] = conflictGaps(brief, profile, features);
  const has = (capability: Capability): boolean => profile.capabilities.includes(capability);

  // Project type inferred rather than given.
  if (!brief.project.type) {
    const percent = Math.round(classification.confidence * 100);
    gaps.push({
      id: "project-type",
      field: "project.type",
      severity: classification.confidence < 0.7 ? "important" : "optional",
      question: `The project was classified as "${classification.type}" (confidence ${percent}%). Is this the right archetype?`,
      assumption: `Project is planned as a ${classification.type} (inferred: ${classification.reasons.join(" ")})`,
    });
  }

  const unlisted = unlistedCapabilitiesGap(brief, profile, features);
  if (unlisted) gaps.push(unlisted.gap);

  // The rules of the functions know hardly any words but Polish and English ones, so a shop in another language looks like a page of its own.
  const wishes = wishesLanguage(brief, features);
  if (wishes !== undefined) {
    const language = languageName(wishes);
    gaps.push({
      id: "wishes-language",
      field: "features",
      severity: "important",
      question: `The wishes are in ${language}, and functions such as a form, a booking or a shop are recognized mainly by Polish and English words. Which of the wishes planned as bespoke are such functions, and which are ordinary pages?`,
      assumption: `Each wish in ${language} that is not recognized is planned as a bespoke part under the client's own words; said in English or Polish it is read again.`,
    });
  }

  const secondLanguageOpen = has("multilingual") && profile.locales.length === 1;
  const ofSite = features.filter((feature) => pageWish(feature) === undefined);
  if (secondLanguageOpen) {
    const spoken = languagesOfAudience(brief, profile.locales);
    const why = [...(spoken.length === 0 ? [] : [`The audience is where people speak ${nameLanguages(spoken)}`]), ...languagesAside(brief, features, ofSite, profile.locales), ...languagesGuessed(brief, features, profile.locales)];
    gaps.push({
      id: "locales",
      field: "project.locales",
      severity: "important",
      question: `The site should be multilingual: which languages besides the primary one?${why.map((point) => ` ${point}.`).join("")}`,
      assumption: `Primary language ${profile.locales.join(", ")}; the additional language(s) are not named in the brief and are confirmed before the translation work starts (i18n routing is prepared from the start).`,
    });
  } else if (!brief.project.locales || brief.project.locales.length === 0) {
    const doubt = languageDoubt(brief, features, profile.locales, ofSite);
    gaps.push({
      id: "locales",
      field: "project.locales",
      severity: doubt === undefined ? "optional" : "important",
      question: `Which language versions should the website have?${doubt === undefined ? "" : ` It is not certain: ${doubt}.`}`,
      assumption: `Website language(s): ${profile.locales.join(", ")} (first is primary), inferred from the brief.`,
    });
  } else {
    // One given locale is the primary, to which resolveLocales may add languages: never without saying so.
    const given = new Set(brief.project.locales.map(canonicalLocale));
    const added = profile.locales.filter((locale) => !given.has(locale));
    const missing = unplannedLanguages(features, profile.locales);
    const aside = [...languagesAside(brief, features, ofSite, profile.locales), ...languagesGuessed(brief, features, profile.locales)];
    const planned =
      `Website language(s): ${profile.locales.join(", ")} (first is primary)` +
      (added.length > 0
        ? `. project.locales names only the first; ${added.join(", ")} was added because the features ask for further languages`
        : ", as project.locales lists them");
    if (missing.length > 0) {
      gaps.push({
        id: "locales",
        field: "project.locales",
        severity: "important",
        question: `The features name a language that project.locales leaves out (${missing.join(", ")}). Should the website have it?${aside.map((point) => ` Also: ${point}.`).join("")}`,
        assumption: `${planned}; ${missing.join(", ")} is not planned until the client confirms it.`,
      });
    } else if (aside.length > 0) {
      gaps.push({
        id: "locales",
        field: "project.locales",
        severity: "important",
        question: `Which language versions should the website have? It is not certain: ${aside.join("; ")}.`,
        assumption: `${planned}.`,
      });
    } else if (added.length > 0) {
      gaps.push({
        id: "locales",
        field: "project.locales",
        severity: "optional",
        question: "Which language versions should the website have?",
        assumption: `${planned}.`,
      });
    }
  }

  if (!brief.constraints?.budgetTier) {
    gaps.push({
      id: "budget",
      field: "constraints.budgetTier",
      severity: "optional",
      question: "What budget tier applies (low, medium or high)?",
      assumption: "Medium budget tier: proven open-source tooling, free or freemium services where adequate.",
    });
  }

  const deadline = brief.constraints?.deadline;
  if (!deadline) {
    gaps.push({
      id: "deadline",
      field: "constraints.deadline",
      severity: "optional",
      question: "Is there a fixed launch date or deadline?",
      assumption: "No fixed deadline: the work follows the workflow order of the plan, and dates are agreed with the client.",
    });
  } else if (options.today !== undefined) {
    const feasibility = deadlineFeasibilityGap(deadline, options.today);
    if (feasibility) gaps.push(feasibility);
  }

  const assets = brief.assets;
  if (assets?.logo !== true) {
    gaps.push({
      id: "brand-assets",
      field: "assets.logo",
      severity: "important",
      question: profile.hasExistingSite ? "Do you have a logo, and is the one of the current site kept?" : "Do you have a logo?",
      assumption: "No logo is confirmed: the name of the site stands in its place.",
    });
  }
  const { character, primaryColor } = designDirection(brief, profile.type);
  if (primaryColor === null) {
    gaps.push({
      id: "brand-colors",
      field: "design.primaryColor",
      // Guidelines that the plan does not follow weigh more than colours nobody has named.
      severity: assets?.brandGuidelines === true ? "important" : "optional",
      question: `What is the main colour of the brand (as a hex value, e.g. "#1f5a3c")${assets?.brandGuidelines === undefined ? ", and are there brand guidelines" : ""}?`,
      assumption: `design.primaryColor is not set: the design starts from the default colours of the "${character}" character, for client approval. Colours named elsewhere in the brief${profile.hasExistingSite ? " and those of the current site" : ""} are not taken over by themselves.`,
    });
  }

  const characterGap = designCharacterGap(brief, profile.type);
  if (characterGap) gaps.push(characterGap);

  if (profile.contentReadiness === "none") {
    gaps.push({
      id: "content-readiness",
      field: "assets.content",
      severity: "important",
      question: "Who provides the website copy and media, and when will it be ready?",
      assumption:
        "Content is not ready: a content workstream runs with structured placeholders and NEXORA-drafted copy submitted for client approval.",
    });
  } else if (profile.contentReadiness === "partial") {
    gaps.push({
      id: "content-completion",
      field: "assets.content",
      severity: "optional",
      question: "Which content is still missing and who will supply it?",
      assumption: "Missing content is drafted by NEXORA from the existing material and submitted for client approval.",
    });
  }

  // A payment provider required by constraints.mustUse adds the payments capability even when no
  // feature takes payments (mustUseCapabilities); whether the website itself takes them is confirmed.
  const paymentProviders = namedProviders(brief, features, "payments");
  if (has("payments") && paymentProviders.length > 0 && !featureCapabilities(features, profile).includes("payments")) {
    const list = paymentProviders.map((entry) => `"${entry}"`).join(", ");
    gaps.push({
      id: "payments-scope",
      field: "constraints.mustUse",
      severity: "important",
      question: `${list} is required (constraints.mustUse) but no feature takes payments: does the website itself take payments (e.g. plan checkout), or does billing happen elsewhere (e.g. inside the product)?`,
      assumption: `The website takes payments through ${paymentProviders.join("; ")} (e.g. a checkout for plans or orders); if billing happens elsewhere, the payments integration is dropped at intake.`,
    });
  }

  if (has("payments") && paymentProviders.length === 0) {
    const { hinted, unhinted } = providerCandidates(brief, "payments");
    const question =
      "Which payment provider should be used (e.g. Stripe, PayU, Przelewy24), and does the client already have or will open a merchant account with it?" +
      plannedFor(features, "payments", "Online payments are", "nothing is paid on the website");
    if (hinted.length > 0) {
      // The client named a tool NEXORA does not recognise whose name says it handles payments: most likely the provider.
      gaps.push({
        id: "payment-provider",
        field: "constraints.mustUse",
        severity: "important",
        question: `Is ${quotedAlternatives(hinted)} the payment provider, with a merchant account in the client's name?`,
        assumption: `The payment provider is the one named in constraints.mustUse (${hinted.join("; ")}); the merchant account is opened and verified by the client.`,
      });
    } else if (unhinted.length > 0) {
      // Unknown tools whose names say nothing about payments may still be the provider, but are never
      // assumed to be it (GF-0022): the question names them as candidates to confirm.
      gaps.push({
        id: "payment-provider",
        field: "constraints.mustUse",
        severity: "important",
        question: `Is ${quotedAlternatives(unhinted)} (required by constraints.mustUse) the payment provider? If not, ${question.charAt(0).toLowerCase()}${question.slice(1)}`,
        assumption: `No payment provider is assumed: ${unhinted.join("; ")} is not a known payment provider. The client confirms whether it takes the payments or names the provider, and opens the merchant account in their own name.`,
      });
    } else {
      // Blocking: opening a payment account is the client's financial and legal decision (NEXORA-OP-1).
      gaps.push({ id: "payment-provider", field: "constraints.mustUse", severity: "blocking", question });
    }
  }

  if (has("e-commerce")) {
    gaps.push({
      id: "product-catalog",
      field: "features",
      severity: "important",
      question:
        "How many products will be sold and where does the product data (descriptions, prices, stock) come from?" +
        plannedFor(features, "e-commerce", "An online store is", "nothing is sold on the website"),
      assumption: productCatalogAssumption(brief, classification),
    });
  }

  const siteAccess = options.access && siteAccessGap(options.access);
  if (siteAccess) gaps.push(siteAccess);

  if (has("user-accounts")) {
    gaps.push({
      id: "account-access",
      field: "features",
      severity: "important",
      question:
        "Where the brief does not say it: who gets an account on the website, and do people register themselves or does the client add or approve them?" +
        plannedFor(features, "user-accounts", "User accounts are", "nobody logs in on the website itself"),
      // The closed door is the safe one, also in a shop: trade prices or an administration must not be open to whoever registers.
      assumption:
        "Accounts are opened the way the brief says. Where it does not say who may open one, nobody can register alone until the client confirms it: until then the client adds or approves each account.",
    });
  }

  if (has("booking") && namedProviders(brief, features, "booking").length === 0) {
    const { hinted, unhinted } = providerCandidates(brief, "booking");
    const channels = bookingChannels(brief, features);
    const channelNote =
      channels.length === 0
        ? ""
        : ` ${channels.map((entry) => `"${entry}"`).join(", ")} (constraints.mustUse) ${
            channels.length === 1 ? "is integrated as a calendar or listing channel" : "are integrated as calendars or listing channels"
          }, not as the booking system.`;
    gaps.push({
      id: "booking-provider",
      field: "constraints.mustUse",
      severity: "important",
      question:
        (hinted.length === 0 && unhinted.length > 0
          ? `${bookingProviderQuestion(brief, features)} Is ${quotedAlternatives(unhinted)} (required by constraints.mustUse) meant as the booking system?`
          : bookingProviderQuestion(brief, features)) +
        channelNote +
        plannedFor(features, "booking", "Online booking is", "nobody books on the website"),
      assumption:
        hinted.length > 0
          ? `The booking/scheduling system is the one named in constraints.mustUse (${hinted.join("; ")}), embedded or integrated.`
          : bookingProviderAssumption(brief, features),
    });
  }

  const industry = industryGap(brief);
  if (industry) gaps.push(industry);

  const processesPersonalData = PERSONAL_DATA_CAPABILITIES.some(has);
  const collecting = features.filter(mayCollectPersonalData);
  const regions = brief.audience.regions ?? [];
  // The legal-documents dependency (privacy policy, DPA) follows the personal data
  // alone; this gap additionally asks about the GDPR/UK GDPR regime, which applies to EU/UK and to
  // worldwide/international audiences (they include EU visitors).
  const euRelevant =
    regions.length === 0 ||
    regions.some((region) => containsTerm(region, EU_REGION_TERMS) || containsTerm(region, GLOBAL_REGION_TERMS)) ||
    profile.locales.some((locale) => locale.toLowerCase().split("-")[0] === "pl");
  if ((processesPersonalData || collecting.length > 0) && euRelevant) {
    const healthNote = handlesHealthData(businessTexts(brief))
      ? HEALTH_NOTE + " forms and booking collect only the minimum needed, and no medical details reach third-party tools without a DPA."
      : "";
    gaps.push({
      id: "privacy-compliance",
      field: "audience.regions",
      severity: "important",
      question: "Does the client have a privacy policy, a designated data controller and data processing agreements?",
      assumption:
        (processesPersonalData
          ? "GDPR/RODO (or UK GDPR) applies: "
          : `${collecting.map((feature) => `"${feature.source}"`).join(", ")} may collect personal data; GDPR/RODO (or UK GDPR) then applies: `) +
        "NEXORA prepares a privacy policy draft, cookie consent and a data processing agreement (DPA) template for client legal review." +
        healthNote,
    });
  }

  if (classification.hasExistingSite && !brief.business?.existingWebsite) {
    gaps.push({
      id: "existing-site-url",
      field: "business.existingWebsite",
      severity: "important",
      question: "What is the address (URL) of the current website?",
      assumption:
        "The brief describes rebuilding or migrating an existing website without giving its address: the URL is requested at the start of the audit, which until then works from material the client supplies.",
    });
  }

  if (classification.type === "modernization" || classification.hasExistingSite) {
    gaps.push({
      id: "existing-site-access",
      field: "business.existingWebsite",
      severity: "important",
      question: "Can you provide access to the current website's CMS, hosting and analytics?",
      assumption:
        "A public audit of the existing site runs first; CMS/hosting/analytics access is requested before any migration step.",
    });
  }

  // Features no catalog workflow covers get a bespoke workflow; their scope must be pinned down and
  // any third-party service they need (e.g. an AI API) surfaced before money is spent (NEXORA-OP-1 §4.1).
  const customFeatures = features.filter((feature) => feature.custom);
  if (customFeatures.length > 0) {
    const list = customFeatures.map((feature) => `"${feature.source}"`).join(", ");
    gaps.push({
      id: "custom-features",
      field: "features",
      severity: "important",
      question: `What exactly should ${list} do (acceptance criteria), do they rely on third-party services or data, and do they collect personal data?`,
      assumption:
        `A bespoke workflow is planned for ${list}: NEXORA drafts the scope and acceptance criteria in the architecture phase for client approval; any paid third-party service it needs is put to the user for authorization before use, and any personal data it collects is added to the privacy policy and DPA review.`,
    });
  }

  const serverNeed = serverNeedGap(brief, profile, features);
  if (serverNeed) gaps.push(serverNeed);

  const featureParts = featurePartsGap(features);
  if (featureParts) gaps.push(featureParts);
  gaps.push(...silentReadingGaps(profile, features, unlisted?.capabilities ?? []));

  const notes = notesGap(brief, profile, unlisted?.capabilities ?? []);
  if (notes) gaps.push(notes);

  if (!brief.goals.kpis || brief.goals.kpis.length === 0) {
    gaps.push({
      id: "kpis",
      field: "goals.kpis",
      severity: "optional",
      question: "How will you measure the website's success?",
      assumption: deriveKpis(brief, profile),
    });
  }

  // The domain and the hosting are separate decisions (NX-AUD-043): naming a hosting provider does
  // not say which domain the site uses. A domain given in the brief (business.domain) settles it, unless
  // it is under a shared platform; a known current address on the client's own domain
  // (business.existingWebsite) leaves only its reuse to confirm; one on a shared platform or below the
  // start page tells nothing certain about the client's domain, so the question stays.
  const domainGiven = ownDomain(brief.business?.domain && `https://${brief.business.domain}`) !== undefined;
  const existingWebsite = brief.business?.existingWebsite;
  const currentDomain = ownDomain(existingWebsite);
  if (!domainGiven && currentDomain !== undefined) {
    gaps.push({
      id: "domain",
      field: "business.domain",
      severity: "optional",
      question: `Is the current domain (${currentDomain}) kept for the new website?`,
      assumption: `The existing domain ${currentDomain} is reused.`,
    });
  } else if (!domainGiven && existingWebsite !== undefined) {
    gaps.push({
      id: "domain",
      field: "business.domain",
      severity: "important",
      question: `The current website (${existingWebsite.split(/[?#]/)[0]}) may not be on a domain of its own: do you own a domain for the new website, or should one be registered?`,
      assumption: "The client owns or will purchase the domain; any purchase remains the client's decision.",
    });
  } else if (!domainGiven) {
    gaps.push({
      id: "domain",
      field: "business.domain",
      severity: "important",
      question: classification.hasExistingSite
        ? "Which domain does the current website use, and is it kept for the new website?"
        : "Do you own a domain for the website, or should one be registered?",
      assumption: classification.hasExistingSite
        ? "The existing domain is reused."
        : "The client owns or will purchase the domain; any purchase remains the client's decision.",
    });
  }

  if (clientHosting(brief) === undefined) {
    const hosting = isDynamicProfile(profile)
      ? "Managed serverless/Node hosting on a free or entry tier is used, upgraded only when traffic requires it"
      : "Free-tier static hosting is used where the stack allows it";
    gaps.push({
      id: "hosting",
      field: "constraints.hosting",
      severity: "important",
      question: "Is there a preferred or existing hosting provider?",
      assumption: `${hosting}. Any purchase remains the client's decision.`,
    });
  }

  return sortGaps(gaps);
}

/** How a question names a server of a language: "a Node.js server", "an Elixir server". */
function serverOf(language: string | null): string {
  if (language === null) return "a server";
  const name = language === "TypeScript" ? "Node.js" : language;
  return `${/^[AEIOU]/.test(name) ? "an" : "a"} ${name} server`;
}

/** Reads names that say nothing about a back end or another place: payment providers and frameworks of a front end. */
const nameInPlan = nameReader(
  [
    // Shopify Payments works only in a shop on Shopify.
    ...PAYMENT_PROVIDER_TERMS.filter((term) => term !== "shopify payments").map((term) => ({
      id: providerTermId(term),
      terms: [term],
    })),
    ...KNOWN_PLATFORMS.filter((platform) => platform.layer === "framework" && !isServerFramework(platform)).map(
      ({ name, term }) => ({ id: platformId(name), terms: [term] }),
    ),
  ],
  new Set(),
);

/** Words of a brief that say that part of the site may stand elsewhere, the names with any ending ("na Amazonie"). */
const ELSEWHERE_TERMS = [
  ...["back end*", "backend*", "front end*", "frontend*", "headless", "api", "server*", "serwer*", "host*", "myshopify*"],
  ...[
    ...KNOWN_HOSTS.flatMap(({ terms, ambiguousTerms = [] }) => [...terms, ...ambiguousTerms]),
    ...KNOWN_PLATFORMS.map(({ term }) => term),
    ...MARKETPLACE_TERMS,
    ...SOCIAL_NETWORKS,
  ].map((term) => term.replace(/\*?$/, "*")),
];

/**
 * True when the client himself makes the need for a server certain: the brief gives the type of a shop or a web
 * application, or a feature is a shop, and nothing in it may say that the part stands elsewhere. So a feature that needs
 * a server must be plain ("Online shop", not "Shop via Ecwid"), every other one known, no field may name another place, and
 * there are no notes.
 */
function certainlyNeedsServer({ notes = "", constraints = {}, ...told }: ProjectBrief): boolean {
  const { project, features } = told;
  const { mustUse = [], preferredStack } = constraints;
  const required = [...mustUse, ...(preferredStack === undefined ? [] : [preferredStack])];
  const read = normalizeFeatures(features);
  const isShop = project.type === "e-commerce" || read.some(({ capabilities }) => capabilities.includes("e-commerce"));
  return (
    (isShop || project.type === "web-application") &&
    notes.trim() === "" &&
    required.every((entry) => nameInPlan(entry) !== null) &&
    read.every(({ source, custom, capabilities }) => {
      const needs = capabilities.filter((capability) => DYNAMIC_CAPABILITIES.includes(capability));
      return !custom && (needs.length === 0 || needs.some((capability) => requiresPlainly(source, capability)));
    }) &&
    // Every text is normalized first, so JSON has no line break to write as "\n", whose letter would join the next word.
    !containsTerm(JSON.stringify(told, (_, value: unknown) => (typeof value === "string" ? normalizeText(value) : value)), ELSEWHERE_TERMS)
  );
}

/**
 * Gap for a client's hosting that may not run the planned site: blocking when constraints.hosting certainly cannot and the
 * client himself needs a server (certainlyNeedsServer), otherwise one question. Static files run anywhere, so there is none
 * for them, unless the hosting is a platform that only hosts what is built in it ("Wix") and the site is not. A site that
 * is or may be built in such a platform needs no other hosting. Made after the stack, whose framework and runtime it
 * checks. Without a hosting from the client the `hosting` gap asks.
 */
export function hostingConflictGap(
  brief: ProjectBrief,
  profile: ProjectProfile,
  stack: StackRecommendation,
): RequirementGap | undefined {
  const hosting = clientHosting(brief);
  if (hosting === undefined) return undefined;
  const gap = { id: "hosting-conflict", field: hosting.field };
  const ask = (question: string): RequirementGap => ({
    ...gap,
    severity: "important",
    question,
    assumption: `The site is built as the recommended stack says. It is not assumed that "${hosting.text}" runs it: before the deployment the client confirms that, or a hosting that does is agreed. Any purchase remains the client's decision.`,
  });
  const siteHost = siteHostOf(hosting.text);
  if (siteHost !== undefined) {
    // WordPress.com hosts WordPress; without a framework the engine knows, the text of the stack names the platform.
    const { framework, frameworkId, cmsId } = stack;
    // Whether the site is built in the builder the client names is decided later (the note of selectStack).
    if (cmsId !== null && platformId(siteHost.name).startsWith(cmsId)) return undefined;
    if (frameworkId === null ? containsTerm(framework, [siteHost.term]) : siteHost.term.startsWith(frameworkId)) return undefined;
    return ask(
      `Which hosting is meant by "${hosting.text}"? ${siteHost.name} only hosts what is built in it, and the plan builds ${stack.framework}.`,
    );
  }
  if (siteHostOf(stack.framework) !== undefined) return undefined;

  const languages = serverLanguages(stack);
  const servers = stack.runtime === "static" ? [] : languages.length === 0 ? [null] : languages;
  const unsettled = unsettledNeeds(stack);
  const runs = (language: string | null) => (hosting.hostId === null ? "unknown" : hostRuns(hosting.hostId, "server", language));
  if ([...servers, ...unsettled].every((language) => runs(language) === "yes")) return undefined;
  const cannotRun = servers.some((language) => runs(language) === "no");
  const needs = serverNeeds(profile);
  const site =
    `The plan builds ${stack.framework}${needs.length === 0 ? "" : ` with ${needs.join(", ")}`}, which ` +
    (unsettled.length > 0 && !cannotRun ? "may need a server of its own." : `needs ${servers.map(serverOf).join(" and ")}.`);
  if (!cannotRun) return ask(`Does the hosting ("${hosting.text}") run the planned site? ${site}`);
  const cannot = `The hosting ("${hosting.text}") cannot run the planned site. ${site}`;
  if (certainlyNeedsServer(brief)) {
    return { ...gap, severity: "blocking", question: `${cannot} Which applies: this hosting, or what needs the server?` };
  }
  return ask(`${cannot} Does that part stand elsewhere, is it only a link, or is another hosting meant?`);
}

/** Blocking, important, optional; Array.prototype.sort is stable, so the order is kept within each severity. */
export function sortGaps(gaps: readonly RequirementGap[]): RequirementGap[] {
  return [...gaps].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}
