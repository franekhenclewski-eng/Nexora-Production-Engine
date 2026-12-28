import type { ProjectBrief } from "../brief/schema.js";
import { mayCollectPersonalData, PERSONAL_DATA_CAPABILITIES } from "../knowledge/capabilities.js";
import { besideStartPage, namesInside, refusesOnOnePage, startPageWish, topicNamed } from "../knowledge/page-wording.js";
import { platformsIn } from "../knowledge/platforms.js";
import { PROVIDER_TERMS } from "../knowledge/providers.js";
import { anyTerm, containsTerm, NEGATORS, normalizeText, removeTerms, withoutRefusals as withoutRefusedWords } from "../knowledge/text.js";
import { clientHosting } from "../stack/hosting.js";
import type {
  Capability,
  ExternalDependency,
  NormalizedFeature,
  PlannedWorkflow,
  ProjectProfile,
  RequirementGap,
  StackRecommendation,
} from "../types.js";
import { requiresPlainly } from "./certainty.js";
import { isPageOfVersion, pageWish, wishOf } from "./page-languages.js";
import { LIST_MARK, withoutWishWords } from "./plain-wording.js";
import { readWish, refusesKnown, refusesPage } from "./refused-wishes.js";
import {
  capabilitiesOfProse,
  excludedCapabilities,
  languageClauses,
  namesPageFunction,
  normalizeFeatures,
  refusedGenitive,
  restated,
  siteLanguages,
  thingsInLanguages,
  STANDARD_PAGE_TERMS,
  welcomeThings,
} from "./features.js";
import { FURTHER_LANGUAGES, LANGUAGE_NAMES, LANGUAGE_VERSIONS, languageCodes } from "./languages.js";

/**
 * Gaps for what the brief says and the plan leaves out: wording in the purpose, the goal, the notes, a part
 * of a feature or constraints.mustUse that no planning rule turned into work. Each one asks, and quotes the
 * brief except for the notes, where it names only the line (GF-0113); none adds anything to the plan. They read
 * free text, so they rather miss a case than ask about an ordinary brief.
 */

/** Most quotations in one question, and most characters of each. */
const MAX_QUOTES = 5;
const MAX_QUOTE_LENGTH = 200;

function quote(text: string): string {
  const characters = [...text.replace(/\s+/g, " ").trim()];
  return `"${characters.length > MAX_QUOTE_LENGTH ? `${characters.slice(0, MAX_QUOTE_LENGTH).join("").trimEnd()}…` : characters.join("")}"`;
}

/** The items, at most MAX_QUOTES of them, as one list. */
function list(items: readonly string[], separator = "; "): string {
  const more = items.length - MAX_QUOTES;
  return items.slice(0, MAX_QUOTES).join(separator) + (more > 0 ? ` and ${more} more` : "");
}

/** An answer that begins with "No", and the words with which it asks for the thing after all ("No, but we need one"). */
const ANSWERED_NO = /^(?:no(?!\. ?1 \p{L})|nie)(?:[.,!]|$| (?:thank|dzięk))/iu;
const WISH = "(?:want|need|wish|plan|chc|potrzeb|planuj)\\p{L}*";
const ASKS_AFTER_ALL = new RegExp(`(?<!\\p{L})(?:${WISH}|(?:would|\\p{L}+['’]d) (?:like|love)|(?:please|prosimy|proszę) (?!(?:keep|leave|do|don|only|just|no|not|call|contact|use (?:the|our) phone|o kontakt|tylko|bez|nie)(?!\\p{L}))\\p{L}+|doda(?:ć|nie|j\\p{L}*)|but|ale)(?!\\p{L})`, "iu");
const NOT_WISHED = new RegExp(`(?<!\\p{L})(?:nie|not?|\\p{L}{2,5}n['’]t) (?:really |even |any )?${WISH}`, "giu");

/**
 * Sentences of a line, without the mark of a list before it: up to a full stop that a capital letter follows ("np. sklep"
 * is no end). A question that "No" answers asks for nothing ("Wersja angielska? Nie, tylko polska."), unless the answer,
 * up to the next question, holds a wish ("Do you have a shop? No. We want one.").
 */
function sentences(line: string): string[] {
  const parts = line
    .replace(/^\s{0,20}(?:[-–—*•·]|\d{1,2}[.)])\s+/u, "")
    .split(/(?<=[.!?])\s+(?=["„(]?\p{Lu})/u)
    .map((part) => part.trim())
    .filter((part) => part !== "");
  return parts.filter((part, index) => {
    if (!part.endsWith("?") || !ANSWERED_NO.test(parts[index + 1] ?? "")) return true;
    const rest = parts.slice(index + 1);
    const next = rest.findIndex((other) => other.endsWith("?"));
    const answer = (next === -1 ? rest : rest.slice(0, next)).join(" ");
    return ASKS_AFTER_ALL.test(answer.replace(NOT_WISHED, " "));
  });
}

/** Prose for a capability that the feature rules read only in the short wording of a feature list. */
const IN_PROSE: readonly (readonly [readonly Capability[], RegExp])[] = [
  [
    ["e-commerce", "payments"],
    /(?<![a-z])(?:sell|selling|buy|sprzedaz|sprzedawac|sprzedajemy|kupic|kupowac|kupuja) (?:(?!(?:by|with|through|dzieki)(?![a-z]))[a-z]+ ){0,6}(?:online|on the internet|przez internet|w internecie)(?! (?:ads?|marketing|campaigns?))(?![a-z])/,
  ],
  [["e-commerce", "payments"], /(?<![a-z])(?:sklep(?:em|u|ie) (?:internetow[a-z]*|online)|internetow(?:ego|emu|ym) sklep(?:u|owi|em|ie))(?![a-z])/],
  [
    ["booking"],
    /(?<![a-z])(?:book|reserve|sign up for) (?:(?:a|an|the|their|your) )?(?:[a-z]+ )?(?:visits?|appointments?|tables?|rooms?|lessons?|class(?:es)?|sessions?|treatments?|consultations?|tours?|stays?) (?:[a-z]+ ){0,2}(?:online|(?:on|through|via) the (?:web)?site)(?![a-z])/,
  ],
  [
    ["booking"],
    /(?<![a-z])zapisuj[a-z]* (?:[a-z]+ ){0,3}?na (?:[a-z]+ )?(?:zajecia|lekcje|treningi|wizyt[ey]|zabiegi|konsultacj[ea]) (?:[a-z]+ ){0,2}(?:online|przez (?:internet|(?:nasza )?strone))(?![a-z])/,
  ],
  [["user-accounts"], /(?<![a-z])(?:sie (?:za)?logowac|(?:za)?logowac sie|loguja sie)(?![a-z])/],
];

const CLAUSE_SEPARATOR = /[,;:()\n]|\s[-–—]\s|(?<=\s)(?:but|ale)(?=\s)/u;
/** "... and we need", "... and can book", "... i chcemy": a new statement, which a refusal before it does not cover. */
const NEW_STATEMENT =
  /\s(?=(?:and|so)\s+(?:(?:we|i|the client)['’\s]|(?:can|want|need|would)\s)|(?:i|a|oraz|więc)\s+(?:chc|potrzeb|klient|musi(?!e|a)|prosi|mogą|trzeba)\p{L}*)/iu;
/** A refusal after what it refuses ("Blog isn't needed", "Sklep nie jest planowany"): the clause wishes for nothing. */
const REFUSED_BEFORE =
  /(?<!\p{L})(?:(?:isn['’]?t|aren['’]?t|won['’]?t\s+be|(?:is|are|will)\s+not(?:\s+be)?)\s+(?:\p{L}+\s+)?(?:needed|required|necessary|wanted|planned)|nie\s+(?:jest|są|będzie|będą)\s+(?:\p{L}+\s+){0,2}(?:potrzebn|planowan|wymagan|konieczn|przewidzian)\p{L}*)(?!\p{L})/iu;
/** "Bloga na razie nie potrzebujemy": the refused thing stands first and the verb ends the clause. */
const REFUSED_FIRST =
  /(?<!\p{L})nie\s+(?:chce(?:my)?|potrzebuje(?:my)?|planuje(?:my)?)(?:\s+(?:teraz|obecnie|na\s+razie|na\s+tym\s+etapie))?\s*[.!]?\s*$/iu;
/**
 * From a negated verb to the end of the clause ("We don't want to sell online"). A doubt, a reminder or the
 * present state ("not sure if", "don't forget", "nie mamy jeszcze") refuses nothing. Of "no" only "no need" and
 * "no plans" are read here; the rest, "bez" and "without" are left to the feature rules.
 */
const REFUSED_AFTER =
  /(?<!\p{L})(?:(?:(?!(?:ca|is|are|was|have|has)n['’])\p{L}+n['’]t|dont|not|nie)(?!\p{L})(?!\s+(?:(?:only|just|sure|certain|know|forget|hesitate|work|have(?!\s+to(?!\p{L})))(?!\p{L})|tylko|zapom|wie|mam|działa))|no\s+(?:need|plans?)(?!\p{L})).*$/iu;
/** A condition ("If it is not too expensive we would like ...") or a kind of customer ("those who don't live nearby"), no refusal. */
const NO_REFUSAL =
  /^\s*(?:if|jeśli|jeżeli)\s|(?<!\p{L})who\s+(?:(?:do|does|are|is)\s+not|\p{L}+n['’]t)\s+(?!(?:want|need|wish)(?!\p{L}))/iu;
/** "Nie chcemy, by ..." refuses what follows its comma. */
const REFUSED_CONTENT = /,\s+(?=(?:żeby|aby|by)\s)/giu;

/** A further thing of a refused list ("a newsletter or live chat"): a few words, none of which states or wishes something new. */
const LISTED = /^\s*(?:[\p{L}\p{N}'’-]+\s+){0,6}[\p{L}\p{N}'’-]+\s*[.!]?\s*$/u;
const NOT_LISTED =
  /(?<!\p{L})(?:we|you|they|it|is|are|will|would|can|could|has|have|do|just|only|instead|rather|enough|because|so|tylko|jedynie|raczej|zamiast|wystarcz\p{L}*|jest|są|będ\p{L}*|może|mogą|bo|więc|natomiast|wol\p{L}*|za\s+to)(?!\p{L})/iu;
/** "without a shop, payments or accounts": "or" says that the refusal goes on; after "and" the list may be what is wanted. */
const WITHOUT = /(?<!\p{L})(?:without|no|bez)\s+\p{L}[^,]*$/iu;
const OR_LIST = /(?<!\p{L})(?:or|nor|lub|ani|czy)(?!\p{L})/iu;

const NAMED = /(?<!\p{L})(?:shops?|stores?|sklep\p{L}*)(?!\p{L})/iu;
const AND_LIST = /(?<!\p{L})(?:and|i|oraz)(?!\p{L})/iu;
/** What a refused list does not hold: "with online booking", "customers book online", "include a map", "contact by email or chat". */
const OPENS_WISH = /^\s*(?:(?:or|and|nor|lub|i|ani|oraz)\s+)?(?:with|plus|include|z|ze|customers?|clients?|guests?|patients?|members?|klien\p{L}*|pacjen\p{L}*|go[śs]ci\p{L}*)\s|(?<!\p{L})(?:by|via|through|przez)(?!\p{L})/iu;
const MAX_LISTED = 10;

/** Index of the last part of the list a refusal opens at `from`; `from` when what follows is no refused list. */
function refusedListEnd(parts: readonly string[], from: number, verb: boolean): number {
  for (let at = from + 2; at < parts.length && at <= from + 2 * MAX_LISTED && [",", ":"].includes(parts[at - 1] ?? ""); at += 2) {
    const item = (parts[at] ?? "").split(NEW_STATEMENT)[0] ?? "";
    if (!LISTED.test(item) || NOT_LISTED.test(item) || OPENS_WISH.test(item) || containsTerm(item, WISH_TERMS)) return from;
    const or = OR_LIST.test(item);
    const and = AND_LIST.test(item);
    // Each thing is a plain name: "płatność kartą lub gotówką" and "breakfast or half board" are no things of a list.
    const names = item.replace(/[.!]+\s*$/, "").split(/(?<!\p{L})(?:or|nor|and|lub|ani|i|oraz)(?!\p{L})/iu).map((name) => name.trim()).filter((name) => name !== "");
    const polish = /(?<!\p{L})(?:nie|bez)(?!\p{L})/iu.test(parts[from] ?? "");
    if (!names.every((name) => normalizeFeatures([`No ${name}`]).some((part) => part.excluded === true))) return from;
    if (polish && !names.every((name) => refusedGenitive(name))) return from;
    if (or || (and && verb)) return at;
  }
  return from;
}

/** The text without what its clauses refuse; the text itself when they refuse nothing. */
function withoutRefusals(text: string): string {
  let list = false;
  const clauses: string[] = [];
  const kept: string[] = [];
  const parts = text.replace(REFUSED_CONTENT, " ").split(new RegExp(`(${CLAUSE_SEPARATOR.source})`, "u"));
  let listEnd = -1;
  for (let at = 0; at < parts.length; at += 2) {
    // The refusal goes on over the commas of a list ("We don't want a blog, a newsletter or live chat").
    const listed = list && [",", ":"].includes(parts[at - 1] ?? "");
    for (const [index, clause] of (parts[at] ?? "").split(NEW_STATEMENT).entries()) {
      clauses.push(clause);
      if (listed && index === 0 && at <= listEnd) {
        kept.push("");
        continue;
      }
      const refuses = !NO_REFUSAL.test(clause);
      const whole = refuses && (REFUSED_BEFORE.test(clause) || REFUSED_FIRST.test(clause));
      const left = whole ? "" : refuses ? clause.replace(REFUSED_AFTER, "") : clause;
      list = refuses && !whole && (left !== clause || WITHOUT.test(clause));
      if (list) {
        const refusedWords = clause.slice(left.length);
        const named = NAMED.test(refusedWords) || normalizeFeatures([refusedWords]).some((part) => part.capabilities.length > 0 || part.excluded === true);
        // "Patients don't need an account, booking and payment online" waives the account and wants the rest.
        listEnd = refusedListEnd(parts, at, left !== clause && named && !containsTerm(left, VISITORS));
      }
      kept.push(left);
    }
  }
  if (kept.every((clause, index) => clause === clauses[index])) return text;
  return kept.map((clause) => clause.trim()).filter((clause) => clause !== "").join(", ");
}

/** The capabilities a sentence wishes for, read without the `ignored` terms (removing them folds the text, so refusals go first). */
function capabilitiesIn(sentence: string, ignored: readonly string[] = []): Capability[] {
  const wished = withoutRefusals(sentence);
  const text = ignored.length === 0 || wished === "" ? wished : removeTerms(wished, ignored);
  if (text === "") return [];
  const prose = isNegated(text) ? [] : IN_PROSE.filter(([, pattern]) => pattern.test(normalizeText(wished))).flatMap(([capabilities]) => capabilities);
  return [...new Set([...capabilitiesOfProse(text), ...prose])];
}

const ONLINE_TERMS = [
  "online",
  "on line",
  "internet*",
  "web",
  "website",
  "site",
  "e commerce",
  "ecommerce",
  "webshop",
  "przez stron*",
  "na stronie",
  "card*",
  "karta",
  "karty",
  "log in",
] as const;

/** Bookings, orders or payments taken without the website. */
const OFFLINE_TERMS = [
  "phone*",
  "telephone*",
  "telefon*",
  "call",
  "dzwon*",
  "zadzwon*",
  "in person",
  "walk in",
  "osobiscie",
  "stacjonarn*",
  "brick and mortar",
  "opening hours",
  "godziny otwarcia",
] as const;

/** A shop or a payment in a town ("our shop in Leeds", "sklep w Krakowie"): a place people visit. */
const IN_A_TOWN = /(?<!\p{L})(?:in|w|we|at|przy)\s+\p{Lu}/u;

/** The client's own shop ("our bike shop", "nasz sklep"), named without anything online: more likely a place than a function. */
const OWN_SHOP = /(?<![a-z])(?:(?:our|the|my) (?:[a-z]+ )?(?:shop|store)|nasz[a-z]* (?:[a-z]+ )?sklep[a-z]*)(?![a-z])/;

/**
 * The client's trade is shops, bookings or payments; the website itself has none of them. A trade serves shops
 * in the plural, and a preposition ends its name: "Online shop for our company" and "Producent mebli ze
 * sklepem internetowym" are clients with a shop of their own.
 */
const TRADE = [
  /(?<![a-z])(?:shop|store|commerce|payment|booking|reservation)s? (?:(?!(?:for|of|with|and|by|from|in|at|to|on|a|an|the|our)(?![a-z]))[a-z]+ ){0,2}(?:agency|agencies|software|suppliers?|providers?|consultants?|consultancy|consulting|develop[a-z]*|design(?:ers?)?|studio|compan(?:y|ies))(?![a-z])/,
  /(?<![a-z])(?:software|provider|consultancy|consulting) for (?:[a-z]+ ){0,3}(?:shops?|stores?|commerce|payments?|bookings?|reservations?)(?![a-z])/,
  /(?<![a-z])(?:agency|studio|suppliers?|developers?|consultants?|company|services?|solutions?|marketing|accounting|bookkeeping|manufacturers?|producers?|photograph(?:ers?|y)|warehouses?|couriers?|logistics) for (?:[a-z]+ ){0,2}(?:shops|stores|commerce)(?![a-z])/,
  /(?<![a-z])(?:we (?:build|design|create|develop|make|help)|building|designing|developing) (?:[a-z]+ ){0,3}(?:shops|stores|commerce (?:sites|websites|platforms))(?![a-z])/,
  /(?<![a-z])(?:booking|reservation) agency|(?<![a-z])payment (?:terminal|disputes?|apps?)(?![a-z])|(?<![a-z])card terminal|(?<![a-z])spor[a-z]* o platnosci/,
  /(?<![a-z])(?:agencj|oprogramowani|producen|dostawc|wdraza)[a-z]* (?:(?!(?:z|ze|i|oraz|w|na|przez)(?![a-z]))[a-z]+ ){0,4}(?:sklep(?:y|ow|om|ami|ach)(?![a-z])|platnos|rezerwac|e commerce)/,
  // Trades that also take bookings of their own ("Strona fotografa - rezerwacja sesji"), so only shops count.
  /(?<![a-z])(?:ksiegowo|rachunkow|kurier|magazyn|fotograf)[a-z]* (?:(?!(?:z|ze|i|oraz|w|na|przez)(?![a-z]))[a-z]+ ){0,4}(?:sklep(?:y|ow|om|ami|ach)(?![a-z])|e commerce)/,
  /(?<![a-z])(?:tworz|projektuj|buduj)[a-z]* (?:[a-z]+ ){0,2}sklepy(?![a-z])|(?<![a-z])(?:sklepom|dla (?:[a-z]+ )?sklepow)(?![a-z])/,
  /(?<![a-z])(?:how to|jak) (?:sell|sprzedawac)(?![a-z])|(?<![a-z])(?:szkole[a-z]*|kurs[a-z]*) ze? sprzedazy/,
];

/** True when the wording is about something other than what the website does. */
function isAboutElsewhere(sentence: string): boolean {
  const text = normalizeText(sentence);
  if (TRADE.some((pattern) => pattern.test(text))) return true;
  const online = containsTerm(text, ONLINE_TERMS.filter((term) => term !== "site" && term !== "website"));
  return !online && containsTerm(text, OFFLINE_TERMS);
}

const TRADING: readonly Capability[] = ["e-commerce", "payments"];

/** The capabilities without a shop or a payment that is a place people visit; the rest of the sentence still counts. */
function withoutPlace(sentence: string, capabilities: Capability[]): Capability[] {
  const text = normalizeText(sentence);
  const online = containsTerm(text, ONLINE_TERMS.filter((term) => term !== "site" && term !== "website"));
  if (online || !(IN_A_TOWN.test(sentence) || OWN_SHOP.test(text))) return capabilities;
  return capabilities.filter((capability) => !TRADING.includes(capability));
}

/** Capabilities that decide what is built: one named only in the purpose or the goal is asked about. */
const DECISIVE: readonly Capability[] = ["e-commerce", "payments", "user-accounts", "booking"];

/** A goal that only wants more of something ("More bookings", "Więcej rezerwacji") names no function. */
const GROWTH_TERMS = ["more", "increase*", "grow*", "boost*", "higher", "wiecej", "zwieksz*", "wzrost*", "fewer", "mniej"] as const;

/**
 * "Members renew their membership" and "Clients sign up for a consultation" name no login, "w rezerwacie" is a nature
 * reserve, and payment terminals are goods.
 */
const NO_FUNCTION = ["membership*", "sign up for", "rezerwacie", "payment terminal*", "card terminal*", "terminal* platnicz*"] as const;

/** "Take into account" and the client's account manager are no accounts on the website. */
const NO_ACCOUNT = ["into account", "on account of", "account manager*", "account executive*"] as const;

/** The accounts an accounting office keeps are no accounts on the website. */
const ACCOUNTING_TERMS = ["rachunkow*", "ksiegow*", "accounting", "bookkeeping"] as const;
const ACCOUNTS = ["accounts", "konta", "kont"] as const;

/**
 * Gap for a shop, payments, user accounts or booking that the purpose or the primary outcome names while
 * the plan has none and no feature refuses it (NX-AUD-082).
 */
export function unlistedCapabilitiesGap(
  brief: ProjectBrief,
  profile: ProjectProfile,
  features: readonly NormalizedFeature[],
): { gap: RequirementGap; capabilities: Capability[] } | undefined {
  const refused = excludedCapabilities(features);
  const found = new Set<Capability>();
  const read = (text: string, goal: boolean): string[] =>
    sentences(text).filter((sentence) => {
      if (isAboutElsewhere(sentence)) return false;
      if (goal && containsTerm(sentence, GROWTH_TERMS) && !containsTerm(sentence, ONLINE_TERMS)) return false;
      const accounting = containsTerm(sentence, ACCOUNTING_TERMS) ? ACCOUNTS : [];
      const named = withoutPlace(sentence, capabilitiesIn(sentence, [...NO_FUNCTION, ...NO_ACCOUNT, ...accounting]));
      // Payments that only come with the shop follow the answer about the shop.
      if (named.includes("e-commerce") && refused.includes("e-commerce")) return false;
      const missing = DECISIVE.filter(
        (capability) => named.includes(capability) && !profile.capabilities.includes(capability) && !refused.includes(capability),
      );
      for (const capability of missing) found.add(capability);
      return missing.length > 0;
    });
  const fromPurpose = read(brief.project.purpose, false);
  const quotes = [...fromPurpose, ...read(brief.goals.primaryOutcome, true)].map(quote);
  if (quotes.length === 0) return undefined;
  const capabilities = DECISIVE.filter((capability) => found.has(capability));
  const names = capabilities.join(", ");
  return {
    capabilities,
    gap: {
      id: "unlisted-capabilities",
      field: fromPurpose.length > 0 ? "project.purpose" : "goals.primaryOutcome",
      severity: "important",
      question: `The purpose or goal (${list([...new Set(quotes)])}) seems to name ${names}, but no feature asks for it: should the website have it?`,
      assumption: `The plan does not include ${names}: it is built only from the features. If the website needs it, the client confirms it, it is added to the features and the plan is made again.`,
    },
  };
}

/** An age check, which a shop with alcohol or vapes names beside its basket. All its names mean the same function. */
const AGE_CHECK =
  /(?<![a-z0-9])(?:age (?:verification|confirmation|gate|check)s?|(?:verif(?:y|ying|ication of)|check(?:ing)?|confirm(?:ing|ation of)?) (?:(?:the|your|their|(?:customer|buyer)(?:['’]?s|s['’])?) )*ages?|(?:weryfikacj|potwierdzen|potwierdzan|sprawdzan|sprawdzen|kontrol)[a-z]* (?:[a-z]+ )?(?:wieku|pelnoletnosci|ukonczenia 18))(?![a-z0-9])/;

/** Bespoke functions that no capability workflow builds. Goods sold under the same names are left out below. */
const FUNCTION_NAMES = [
  /(?<![a-z0-9])(?:calculators?|configurators?|simulators?|kalkulator[a-z]*|konfigurator[a-z]*|symulator[a-z]*|kreator[a-z]*|quiz(?:zes|[a-z]{0,3})|(?:cost|price|quote) estimators?|virtual tours?|wirtualn[a-z]* (?:spacer|wycieczk)[a-z]*)(?![a-z0-9])/,
  /(?<![a-z0-9])(?:name|pdf|quote|qr|qr code|code|document|invoice|contract|offer|certificate|label) generators?(?![a-z0-9])/,
  /(?<![a-z0-9])generator[a-z]* (?:ofert|umow|pdf|kodow|dokumentow|faktur|wycen|certyfikatow|nazw)(?![a-z0-9])/,
  /(?<![a-z0-9])(?:page|pizza|product|bundle|box|outfit|menu|meal|resume|cv|quote|package|bouquet|sandwich|burger|set|pc|cake|gift) builders?(?![a-z0-9])/,
  /(?<![a-z0-9])(?:3d|360) (?:[a-z]+ )?(?:previews?|view(?:er)?|planner|tour|walkthrough)(?![a-z0-9])|(?<![a-z0-9])(?:podglad[a-z]*|spacer[a-z]*|planer[a-z]*) (?:[a-z]+ )?3d(?![a-z0-9])/,
  /(?<![a-z0-9])(?:mini|browser|interactive|memory|quiz) ?games?(?![a-z0-9])|(?<![a-z0-9])(?:interaktywn[a-z]*|przegladarkow[a-z]*) gr[aey](?![a-z0-9])|^(?:a )?game$|^gr[ay]$/,
  /(?<![a-z0-9])(?<!(?:team|staff|board|council|crew) )members?(?:['’]s|s['’])? profiles?(?![a-z0-9])|(?<![a-z0-9])profil[a-z]* czlonk[a-z]*(?![a-z0-9]| (?:zespol|zarzad|rad|zalog|personel))/,
  AGE_CHECK,
] as const;
/** Goods in the plural ("Online shop with calculators", "Sklep z kalkulatorami"), and a thing booked or sold ("Simulator booking"). */
const GOODS = /(?:calculators|simulators|configurators|(?:kalkulator|symulator)(?:y|ow|ami|ach|om))(?![a-z0-9])/;
const FUNCTION_AS_SUBJECT = /^ ?(?:(?:session|slot|ticket|online) )?(?:booking|reservation|shop|store|rental|hire|sales?)s?(?![a-z0-9])/;
/** Words after which the function is what the feature is about, not a part of it ("Blog about calculators", "Book a simulator"). */
const ABOUT_WORDS = /(?:^|(?<![a-z0-9]))(?:for|of|about|o|dla|book|reserve|buy|sell|rent|rezerwac[a-z]*|zarezerwuj|rezerwuj|galeri[a-z]*|wynajem|wynajmu|sprzedaz[a-z]*)(?: (?:a|an|the|our|your|flight|driving))?$/;

/** The bespoke function a segment of a feature names, if any. */
function namesFunction(segment: string, shop: boolean): boolean {
  const text = normalizeText(segment);
  return FUNCTION_NAMES.some((pattern) => {
    const match = pattern.exec(text);
    if (match === null) return false;
    if (shop && GOODS.test(match[0])) return false;
    return (
      !FUNCTION_AS_SUBJECT.test(text.slice(match.index + match[0].length)) && !ABOUT_WORDS.test(text.slice(0, match.index).trim())
    );
  });
}

/**
 * Names of pages as a whole segment of a list. Polish ones in the nominative only: "Galeria realizacji i
 * usług" names no services page. The pages a shop, a form or a map brings along (products, returns, contact
 * details, bank transfer) are not listed.
 */
const PAGE_NAME =
  /^(?:(?:the|our|company|a|an|nasza?|nasze|strona|podstrona|zakladka|sekcja) )*(?:about(?: us| me| the company)?|our story|who we are|history|mission|team|offer|services|pricing|price lists?|prices|faqs?|doctors|lawyers|trainers|specialists|experts|timetable|schedule|events|menu|testimonials|reviews|case studies|references|portfolio|work|projects|partners|sponsors|clients|awards|careers?|job offers|practice areas|areas of practice|obszary praktyki|o nas|o firmie|o mnie|historia(?: firmy)?|misja|zespol|kadra|oferta|uslugi|cennik|ceny|(?:najczestsze |czeste )?pytania(?: i odpowiedzi)?|lekarze|specjalisci|trenerzy|prawnicy|harmonogram|grafik zajec|plan zajec|wydarzenia|karta dan|opinie(?: klientow)?|referencje|realizacje|partnerzy|sponsorzy|klienci|certyfikaty|nagrody|kariera|praca)(?: (?:pages?|sections?|subpages?))?$/;
/** Names that are a page even after "with" or "for" ("Contact form for guests, about us"). */
const CERTAIN_PAGE = /(?:^| )(?:about(?: us| me)|o nas|o firmie|o mnie|faqs?)(?: (?:pages?|sections?))?$|^(?!product )(?:[a-z]+ ){1,2}(?:sub)?pages?$/;
/** A complement: the list after it may name what the capability is for ("Booking for doctors and trainers"). The Polish "we" stands before "w" or "f" and a consonant ("we Wrocławiu"), unlike an English one ("we sell"). */
const COMPLEMENT =
  /(?<![a-z0-9])(?:for|with|of|by|to|from|in|on|at|per|via|about|search|dla|do|z|ze|na|w|we(?= [wf][^aeiouy ])(?! (?:writ|wrap|fram|fry|fly))|od|po|przy|przez|wedlug)(?![a-z0-9])/;
/** True for a text after which a list may go on with a complement; a search at its end is a thing of the list ("Blog, search, pricing"). */
const opensComplement = (text: string): boolean => COMPLEMENT.test(text.replace(/(?:^| )search$/, ""));

const LIST_SEPARATOR = /[,;&+\n]|(?<=\s)(?:and|i|oraz|plus)(?=\s)/u;
const PART_SEPARATOR = /[,;:&+()\n]|\s[-–—]\s|(?<=\s)(?:and|i|oraz|plus|with|z|ze|incl\.|including|but|ale)(?=\s)/u;

/** True when a clause holds a negation: what it names may be what the client does not want. */
const isNegated = (clause: string): boolean => {
  const text = normalizeText(clause);
  return /(?<![a-z])(?:don['’]?t|doesn['’]?t|nor|ani)(?![a-z])/.test(text) || text.split(/[^a-z0-9]+/).some((word) => NEGATORS.has(word));
};

/** True for a part that would be a function of its own as a feature ("porównywarka ofert"); a shop takes the orders itself. */
function isFunctionAlone(part: string, shop: boolean): boolean {
  const text = normalizeText(part);
  return namesPageFunction(text) && !(shop && /(?<![a-z])(?:order|zamow|zamaw)/.test(text)) && normalizeFeatures([part]).some(({ custom }) => custom);
}

/** The bespoke functions a capability-backed feature names next to its capability. */
function functionParts(feature: NormalizedFeature): string[] {
  const shop = feature.capabilities.includes("e-commerce");
  return feature.source
    .split(CLAUSE_SEPARATOR)
    .filter((clause) => !isNegated(clause))
    .flatMap((clause) => {
      const named = namesFunction(clause, shop);
      return clause.split(PART_SEPARATOR).filter((part) => (named && namesFunction(part, shop)) || isFunctionAlone(part, shop));
    });
}

const BOOKED_WORDS = ["booking*", "search*", "shop*", "gallery", "galleries", "form*", "newsletter*", "calendar*"] as const;

/** The pages a capability-backed feature lists next to its capability (text in brackets explains, so it lists none). */
function pageParts(feature: NormalizedFeature): string[] {
  const parts: string[] = [];
  let complement = false;
  const source = feature.source.replace(/\([^)]*\)?/g, " ");
  // Two slashes make a list ("O nas / cennik / galeria"); one may give two names of the same thing ("Portfolio / gallery").
  const slashes = source.split(/\s\/\s/);
  const listed = slashes.length > 2 || slashes.some((part) => CERTAIN_PAGE.test(normalizeText(part)));
  const segments = (listed ? slashes : [source]).flatMap((part) => part.split(LIST_SEPARATOR)).map((part) => part.trim());
  for (const [index, segment] of segments.entries()) {
    const text = normalizeText(segment).replace(/[.!]+$/, "");
    const next = normalizeText(segments[index + 1] ?? "");
    const certain = CERTAIN_PAGE.test(text) && text !== "home page" && normalizeFeatures([segment]).some((part) => part.standardPage);
    // "Services and events booking" books both: the word belongs to the capability that follows.
    const shared = index === 0 && next !== "" && !PAGE_NAME.test(next) && normalizeFeatures([removeTerms(next, BOOKED_WORDS)]).some((part) => part.standardPage);
    if (certain) complement = false;
    if (certain || (!complement && !shared && PAGE_NAME.test(text) && !isNegated(segment))) parts.push(segment);
    else if (opensComplement(text) || /:|\s[-–—]\s/.test(segment)) complement = true;
  }
  return parts;
}

/** An assistant that answers by itself. A plain "chatbot" is the live chat, which has a workflow; "wirtualna asystentka" is a trade. */
const AI_ASSISTANT =
  /(?<![a-z0-9])(?:(?:ai|gpt|chat ?gpt|artificial intelligence) (?:[a-z]+ )?(?:assistants?|chat ?bots?|chats?|bots?|agents?|advis[eo]rs?|concierges?|receptionists?|stylists?|helpers?)|(?:virtual|shopping) assistants?|voice assistant|(?:assistant|chat ?bot|chat|bot)s? (?:powered by|based on|using|with) (?:ai|gpt|chat ?gpt|artificial intelligence)|(?:ch|cz)at(?: ?bot)?[a-z]{0,4} ai|chat ?bot[a-z]{0,4} (?:chat ?)?gpt|(?:asystent|agent|doradc|bot|konsultant)[a-z]{0,4} (?:[a-z]+ )?(?:ai|sztucznej inteligencji)|(?:asystent|(?:ch|cz)at(?: ?bot)?|bot)[a-z]{0,4} (?:opart[a-z]* na|z|ze) (?:ai|(?:chat ?)?gpt|sztuczn[a-z]* inteligencj[a-z]*)|ai asystent[a-z]*|(?:wirtualn|inteligentn)(?:y|i|ego|emu|ym|ych|ymi) (?:asystent|doradc)[a-z]*)(?![a-z0-9])/;
const LOYALTY =
  /(?<![a-z0-9])(?:loyalty (?:(?:and|&) rewards? )?(?:program(?:me)?s?|schemes?|systems?|clubs?|cards?|points)|(?:rewards?|points) (?:program(?:me)?s?|schemes?|systems?|clubs?)|rewards? points|(?:program|klub|system|kart|punkt)[a-z]* (?:lojalnosciow[a-z]*|(?:dla )?stal(?:ego|ych) klient[a-z]*)|program[a-z]* punktow[a-z]*|klub[a-z]{0,3} klient[a-z]*)(?![a-z0-9])/;
const JOB_BOARD =
  /(?<![a-z0-9])(?:(?:jobs?|careers?|vacanc(?:y|ies)|recruitment) (?:boards?|portals?)|(?:tablic|gield|portal|serwis|baz)[a-z]* (?:(?:z )?(?:ofert|ogloszen)[a-z]* (?:o )?prac[a-z]*|prac[ay]|rekrutacyjn[a-z]*))(?![a-z0-9])/;
/** Those who use a site from outside; the panel of anybody else may be the one with which the site is run. */
const GROUPS = "customer|client|user|member|partner|supplier|vendor|seller|dealer|agent|investor|donor|volunteer|patient|parent|student|teacher|tenant|resident|b2b";
const GROUPS_PL = "klien|uzytkown|czlonk|partner|dostawc|sprzedaw|dealer|agent|inwestor|pacjen|rodzic|uczni|student|kursant|nauczyc|najemc|mieszkan|b2b";
/** A panel or a portal by whose it is: panels are goods and talks as well. */
const DASHBOARD = new RegExp(
  "(?<![a-z0-9])(?:dashboard(?:s|y|u|em|ow|ami|ach)?|pulpit(?:em)?|" +
    `(?:${GROUPS}|staff|employee|owner|manager|sales|reporting|control) (?:panel|portal)s?(?! (?:discussion|talk|debate))|` +
    // In the singular, because panels for somebody are goods ("solar panels for residents").
    `(?<!(?:discussion|expert|solar|wall) )(?:panel|portal) for (?:(?:the|our) )?(?:${GROUPS}|staff|employee|owner|manager)s?(?! (?:discussion|talk|debate))|` +
    `(?:panel|portal)[a-z]{0,3} (?:dla )?(?:${GROUPS_PL}|pracowni|wlascicie|menedzer|raport|zarzadz)[a-z]*|^panel(?:em)?$)(?![a-z0-9])`,
);
const FOR_A_GROUP = new RegExp(
  `(?<![a-z0-9])(?:(?:${GROUPS})s? (?:panel|portal|dashboard)|(?:panel|portal|dashboard)[a-z]{0,3} (?:(?:for|dla) )?(?:(?:the|our) )?(?:${GROUPS}|${GROUPS_PL}))`,
);
/**
 * What a customer account shows, unlike the panel of a supplier or a partner. One "for customers and dealers" is for somebody
 * else too, and other words before "dashboard for" say what it shows ("energy usage dashboard for clients").
 */
const CUSTOMER_PANEL = new RegExp(
  "^(?:(?:(?!(?:in|on|for|with|to|of|inside|within) )[a-z0-9]+ ){0,3}(?:customer|client|user)s? (?:panel|portal|dashboard)|" +
    "(?:(?:an?|the|our|own|we|also|need|want|simple|separate|online|chcemy|prost[a-z]*|osobn[a-z]*|wlasn[a-z]*) ){0,4}" +
    "(?:panel|portal|dashboard|pulpit)[a-z]{0,3} (?:(?:for|dla) )?(?:(?:the|our|naszych) )?(?:customer|client|user|klien|uzytkown)[a-z]*(?![a-z,]| (?:and|or|i|oraz|lub|&) ))",
);
const WIDGET = /(?<![a-z0-9])wid[gz]et(?:s|y|u|em|ow|ami|ach)?(?![a-z0-9])/;
/** Things of their own when they stand alone in a list ("Online shop and mobile app"); in the singular, as goods come in the plural. */
const SEPARATE_THING = /(?<![a-z0-9])(?:app|forum|marketplace|intranet|directory|(?:notice|message) board|aplikacja|tablica ogloszen)(?![a-z0-9])/;
/** At most two words behind the name, or more of them that say whom or what it is for ("mobile app for our customers"). */
const ONLY_SEPARATE_THING = new RegExp(
  `^(?:(?!(?:an?|or|our|web|progressive|via|through|in|for|to|of|the) )[a-z0-9]+ ){0,2}${SEPARATE_THING.source}` +
    "(?:(?: (?!webow|internetow|progresywn)[a-z]+){0,2}|(?: (?!webow|internetow|progresywn)[a-z]+)? (?:for|of|dla|na|do)(?: [a-z0-9]+){1,5})$",
);
/** The catalogue of a shop by another name. */
const GOODS_DIRECTORY = /^(?:[a-z]+ )?products? directory$|^directory of (?:(?:all|the|our) ){0,3}products$/;
/** Bespoke things often named beside a capability. Unlike FUNCTION_NAMES they are topics of a blog too, so where they stand counts. */
const BESPOKE_NAMES: readonly RegExp[] = [AI_ASSISTANT, LOYALTY, JOB_BOARD, DASHBOARD, WIDGET];
/** Those that are a system of somebody when the feature is connected to them ("integrated with the supplier portal"). */
const SYSTEMS: readonly RegExp[] = [LOYALTY, JOB_BOARD, DASHBOARD];
/** The end of a text that connects what follows "with" or "to" ("Online shop integrated", "synchronizacja stanów"); "w połączeniu z" is "together with". */
const CONNECTS =
  /(?<![a-z])(?:(?:integrated|connected|linked|synced|synchroni[sz]ed|zintegrowan[a-z]*|(?:po|pod)laczon[a-z]*|zsynchronizowan[a-z]*)|(?:integration|connection|sync|synchroni[sz]ation|integracj[a-z]*|(?<!(?<![a-z])w )polaczeni[a-z]*|synchronizacj[a-z]*)(?: [a-z]+){0,3})$/;
const CONNECTED_TO = /(?<![a-z])(?:connected|linked|synced) to(?: (?:the|our))?$/;
/** Before the name of a system: it is still to be made ("integrated with a loyalty programme", "z nowym programem"). */
const TO_BE_MADE = /(?<![a-z])(?:an?(?! (?:existing|current)(?![a-z]))|new|now(?:y|a|e|ym|ego|emu|ej))(?![a-z])/;
/** A site has one of these, whatever it is called. */
const ONE_OF_A_KIND: readonly RegExp[] = [AGE_CHECK, AI_ASSISTANT, LOYALTY, JOB_BOARD];
/** A noun behind the name of a bespoke thing makes it a word of something else ("loyalty programme news", "dashboard cameras"). */
const OTHER_NOUN =
  /^ (?:news|updates?|members?|holders?|participants?|rules?|terms|info|information|users|cam(?:era)?s?|covers?|mats?|kits?|lights?|stickers?|stands?|templates?|designs?|tips|guides?|articles?|reviews?|makers?|librar(?:y|ies)|courses?|training|workshops?|webinars?|development|software|services?|consult[a-z]*|agenc(?:y|ies)|market|picks|highlights|accessor(?:y|ies))(?![a-z])/;
/** Many of them, in the genitive ("Galeria aplikacji, dashboardów i stron"): what something is about. */
const OF_MANY = /^(?:dashboard|wid[gz]et|asystent|agent|bot|chatbot|program|klub|system|serwis)ow(?![a-z])/;
const PLURAL_NAME = /(?:s|(?:dashboard|wid[gz]et|bot|czat)(?:y|ow)|ami|ach)(?: ai)?$|^(?:programy|karty|kluby|panele|portale)(?![a-z])/;
/** What an assistant works with, behind its noun ("chatbots powered by AI", "boty oparte na AI"). */
const WORKS_WITH = / (?:powered by|based on|using|with|opart[a-z]* na|ze?) (?:ai|(?:chat ?)?gpt|artificial intelligence|sztuczn[a-z]* [a-z]+)$/;
/** Words that make the rest of a feature its topic ("Blog about chatbots, dashboards"). */
const TOPIC_WORDS = /(?<![a-z])(?:about|on|o|na temat|covering)(?![a-z])/;
/** Words before a name that only speak of it: "tips on choosing an AI assistant", "poradami, jak wybrać asystenta AI". No bare "-ing": "marketing dashboard". */
const SPEAKS_OF =
  /(?<![a-z])(?:how|jak)(?![a-z])|(?<![a-z])(?:tips?|guides?|articles?|news|porad[a-z]*|artykul[a-z]*) [a-z]|(?<![a-z])(?:choosing|using|comparing|building|buying|creating|making|setting up)(?: (?:an?|the|our))?$/;
/** Texts of a blog or a newsletter, whose "of" or "about" opens its topics. */
const TEXTS = /(?<![a-z])(?:case stud(?:y|ies)|articles?|posts|stories|guides?|tips|news|porad[a-z]*|artykul[a-z]*|wpis[a-z]*) [a-z]/;
/** Whom or what the capability is for, up to a name that stands with it ("Newsletter dla członków klubu stałego klienta"). */
const CAPABILITY_FOR = /(?<![a-z])(?:(?:dla|o|do|for|about|on)(?: [a-z]+){1,3}|do|w sprawie|na temat|(?:booking|hir(?:e|ing)) (?:an?|the))$/;
/** A thing that is shown to those who book it ("Rezerwacja demo naszego asystenta AI"). */
const SHOWN = /(?<![a-z])(?:demos?|demonstrations?|prezentacj[a-z]*|pokaz[a-z]*)(?![a-z])/;
/** What a feature names when its panel or portal is only a place to log in ("Employee portal with login"). */
const LOGIN = /(?<![a-z])(?:log(?:in|ins|ged)|log ?in|sign in|logowan[a-z]*|zalogowa[a-z]*|user accounts?|password[a-z]*|hasl[a-z]*)(?![a-z])/;
/** The panel with which a site is run, which a blog, a content system, a shop and a booking service bring along: by its name or by what is done in it. */
const RUNS_THE_SITE =
  /(?<![a-z])(?:admin[a-z]*|editors?|cms|redak[a-z]*|edytor[a-z]*|control|owners?|managers?|wlasciciel[a-z]*|menedzer[a-z]*|manag(?:e|ing|ement)|zarzadz[a-z]*|edit(?:ing)?|edytow[a-z]*|add(?:ing)?|dodaw[a-z]*|publish(?:ing)?|publikow[a-z]*|orders?|zamowien[a-z]*|products?|produkt[a-z]*|stock|inventory)(?![a-z])/;
const REPORTS = /(?<![a-z])(?:sales|sprzedaz|report|raport|analy|statist|statyst|marketing|financ|finans)/;
const CALENDAR = ["calendar*", "kalendarz*", "availability", "dostepnosc*"] as const;
/** A widget through which a shop is paid or delivers. */
const SHOP_WIDGET = ["inpost*", "courier*", "kurier*", "paczkomat*", "parcel*", "delivery", "shipping", "dostaw*", "wysylk*", "payment*", "platnosc*"] as const;

/** A usual page that a feature names beside a capability, and where it is no part of that capability. */
interface PageKind {
  name: RegExp;
  asked: (at: PagePlace) => boolean;
}
interface PagePlace {
  /** The part, as {@link pieceKey} writes it. */
  key: string;
  /** The capabilities of the feature, and those of the brief. */
  own: readonly Capability[];
  all: readonly Capability[];
  /** The site takes personal data, so the plan holds the draft of a privacy policy. */
  privacy: boolean;
  /** What the part stands behind. */
  complement: "" | "with" | "other";
  /** At the start of a feature whose capability may be about it ("Delivery and pickup booking"). */
  leads: boolean;
  /** Behind words that name a topic ("Blog about law, privacy policy"). */
  topical: boolean;
}
const has = (capabilities: readonly Capability[], ...any: Capability[]): boolean => any.some((capability) => capabilities.includes(capability));
/** A form and a newsletter come with a consent, and what they are "with" is that ("Contact form with terms and conditions"); a text to download is a file. */
const asksForText = ({ own, complement, topical }: PagePlace): boolean =>
  !(topical && has(own, "blog", "newsletter")) &&
  !has(own, "file-downloads") &&
  (complement === "" || !has(own, "contact-form", "newsletter", "live-chat", "search"));
/** The plan of a site that takes personal data asks about its privacy policy and drafts it with the cookie consent. */
const asksForPrivacy = (at: PagePlace): boolean => !at.privacy && asksForText(at);
/** They belong to a contact form, a map or a search, and behind "with" to the days of a booking or the answers of a chat. */
const OPENING_HOURS: PageKind = {
  name: /^(?:(?:opening|visiting|business|working|office) (?:hours|times)(?: (?:of|in|on|for|during)(?: [a-z]+){1,4})?|godzin(?:y|ami) (?:otwarcia|pracy|przyjec|zwiedzania)(?: [a-z]+){0,3})$/,
  asked: ({ own, complement }) =>
    !has(own, "contact-form", "maps", "search") && (complement === "" || !has(own, "newsletter", "booking", "live-chat")),
};
const JOB_OPENINGS = "(?:(?:current|open|latest) )?(?:job (?:openings?|listings?|postings?|vacancies|adverts|ads)|vacancies)";
/** A blog and a gallery have none of their own; "vacancies" of a booking are its free rooms. */
const JOBS: PageKind = {
  name: new RegExp(`^(?:${JOB_OPENINGS}|(?:aktualn[a-z]+ )?(?:ofert(?:y|ami) pracy|ogloszenia(?:mi)? o prace|wakat(?:y|ami)))$`),
  asked: ({ key, own, complement }) =>
    (complement === "" || (complement === "with" && has(own, "blog", "gallery"))) && !(key.endsWith("vacancies") && !key.includes("job") && has(own, "booking")),
};
/** A careers page, as {@link pieceKey} writes it: it holds the job openings. */
const CAREERS = /^(?:careers?|jobs|karier[ay]|praca)(?: (?:at|with|in|w|u) .+)?$/;
/**
 * Texts and details that no workflow of a capability builds. Each is a whole part of a list, in Polish in the nominative or,
 * behind "z", the instrumental: "akceptacja regulaminu" is a field of a form. Bare "RODO" and "GDPR" are a rule to keep, no page.
 */
const PAGE_KINDS: readonly PageKind[] = [
  {
    name: /^(?:(?:(?:general|website|online|shop|store|sales|booking|rental) ){0,2}terms(?: (?:and|&) conditions)?(?: (?:of|for)(?: [a-z]+){1,4})?|t & cs?|regulamin(?:y|em|ami)?(?: [a-z]+){0,5}|owu|ogoln[a-z]+ warunk(?:i|ami)(?: [a-z]+){0,2}|(?:zasady i )?warunki (?:sprzedazy|uslugi|korzystania))$/,
    asked: asksForText,
  },
  {
    name: /^(?:privacy (?:(?:and|&) cookies? )?(?:policy|notice|statement)|polityk(?:a|e) prywatnosci(?: i (?:plikow )?cookies?)?|klauzula informacyjna(?: rodo)?)$/,
    asked: asksForPrivacy,
  },
  { name: /^(?:cookies? (?:policy|notice)|polityk(?:a|e) (?:plikow )?cookies?)$/, asked: asksForPrivacy },
  {
    name: /^(?:legal (?:notices?|information|texts?|documents?)|imprint|impressum|not[ay] prawn[ae]|informacje prawne|teksty prawne|dokumenty prawne)$/,
    asked: asksForText,
  },
  OPENING_HOURS,
  {
    // A contact form or a map anywhere in the brief brings the details, behind "with" they are fields, and an account, a booking and a search show those of somebody else.
    name: /^(?:contact (?:details|information|info|data)|dane (?:kontaktowe|adresowe)|address (?:and|&) (?:tele)?phone(?: number)?|adres i (?:numer )?telefonu?)$/,
    asked: ({ own, all, complement, leads }) =>
      !has(all, "contact-form", "maps") && !has(own, "user-accounts", "booking", "search") && complement === "" && !leads,
  },
  {
    // A shop delivers and takes back, payments come with their refunds, and an account shows its returns.
    name: /^(?:(?:delivery|shipping|returns?|refunds?)(?: (?:and|&) (?:delivery|shipping|returns|refunds))?(?: (?:information|info|policy|costs|options|methods))?|(?:dostawa|wysylka|zwroty|reklamacje)(?: (?:i|oraz) (?:dostawa|zwroty|reklamacje|wymiany))?|(?:koszty|warunki|sposoby|formy) dostawy|polityka zwrotow)$/,
    asked: ({ own, all, complement, leads }) =>
      !has(all, "e-commerce", "payments") && !has(own, "user-accounts") && complement === "" && !leads,
  },
  JOBS,
];
/** Words of editing, with which a feature says what a content system is for. */
const EDITS = /(?<![a-z])(?:edit|updat|chang|manag|zmieni|edyt|edycj|aktualiz|zarzadz|modyfik)[a-z]*/;
/** Words behind which "z" names what is kept to, no part of the site. */
const CONDITION = /(?<![a-z])(?:zgodn[a-z]*|zapozna[a-z]*(?: sie)?|in (?:accordance|line|compliance))$/;
const PAGE_LEAD = /^(?:(?:also|as well as|a takze|takze|tez|rowniez|oraz|the|our|an?|nasz[ae]?|nasze|strona|podstrona|zakladka|sekcja) )+/;

/** Names that hold a separator themselves. */
const ONE_NAME = new RegExp(
  [
    String.raw`(?:terms|delivery|shipping|returns|refunds|dostawa|wysyłka|zwroty|reklamacje|zasady)\s*(?:&|\s(?:and|i|oraz)\s)\s*(?:conditions|delivery|shipping|returns|refunds|dostawa|zwroty|reklamacje|wymiany|warunki)`,
    String.raw`t\s*&\s*cs?|loyalty\s+(?:and|&)\s+rewards?|privacy\s+(?:and|&)\s+cookies?|polityk\p{L}*\s+prywatności\s+i\s+(?:plików\s+)?cookies?`,
    String.raw`address\s+(?:and|&)\s+(?:tele)?phone|adres\s+i\s+(?:numer\s+)?telefonu?`,
    String.raw`(?:portal|serwis|tablic|baz)\p{L}*\s+z\s+(?:ofertami|ogłoszeniami)`,
    String.raw`(?:assistant|chat\s?bot|chat|bot)s?\s+with\s+(?:ai|(?:chat\s?)?gpt|artificial\s+intelligence)`,
    String.raw`(?:asystent|(?:ch|cz)at(?:\s?bot)?|bot)\p{L}{0,4}\s+ze?\s+(?:ai|(?:chat\s?)?gpt|sztuczn\p{L}*\s+inteligencj\p{L}*)`,
  ]
    .map((name) => String.raw`(?<!\p{L})(?:${name})(?!\p{L})`)
    .join("|"),
  "giu",
);
const JOINT = "\u0001";
const JOINED_AND = "\u0002";
const PIECE_SEPARATOR = /(\s\/\s|[,;:&+()\n]|\s[-–—]\s|[.!?]\s|(?<=\s)(?:and|i|oraz|plus|with|z|ze|incl\.|including|but|ale)(?=\s))/u;
const WITH = /^(?:with|z|ze|incl\.|including)$/;
const pieceKey = (piece: string): string => normalizeText(piece).replace(/[.!?]+$/, "").replace(/ ?& ?/g, " & ").replace(PAGE_LEAD, "").replace(/ (?:pages?|sections?)$/, "");

/** The text cut at PIECE_SEPARATOR: pieces at the even indexes, the separators between them at the odd ones. */
const cut = (source: string): string[] =>
  source
    .replace(ONE_NAME, (name) => name.replace(/\s+/g, JOINT).replaceAll("&", JOINED_AND))
    .split(PIECE_SEPARATOR)
    .map((part) => part.replaceAll(JOINT, " ").replaceAll(JOINED_AND, "&"));

/** A feature in pieces, each with the separator before it. */
function piecesOf(source: string): { piece: string; separator: string }[] {
  const split = cut(source);
  return split.flatMap((piece, at) => (at % 2 === 0 ? [{ piece: piece.trim(), separator: (split[at - 1] ?? "").trim() }] : []));
}

/** The end of a sentence, which ends a refusal too; a short word before the dot is an abbreviation ("incl. Shop"). */
const SENTENCE_END = /(?<=\p{L}{4}[.!?])\s+(?=\p{Lu})/u;

const NOT_WANTED =
  "(?:not (?:needed|wanted|required|necessary|planned|yet|now)|unnecessary|nie(?: (?:potrzeba|trzeba|teraz))?|niepotrzebn[a-z]*|zbedn[a-z]*)" +
  "(?: (?:yet|now|for now|right now|at the moment|na razie|teraz|obecnie))?";
/** A thing and its refusal ("mobile app not needed"). In "job board where registration is not needed" something else is refused. */
const REFUSED_THING = new RegExp(`^(?!.* (?:where|that|which|when|if|gdzie|ktor[a-z]*|gdy|jesli) ).+ ${NOT_WANTED}$`);
/** The refusal alone, as an answer ("mobile app: no"). */
const ANSWER_NO = new RegExp(`^(?:no|${NOT_WANTED})$`);

/**
 * A feature without each thing that a refusal right behind it refuses, for {@link withoutRefusals} keeps the thing. Of two joined
 * by "and" only the second is refused: "cennik i galeria niepotrzebna" wants the first, and a question too many loses no wish.
 */
function withoutRefusedThings(source: string): string {
  const parts = cut(source);
  const separatorBefore = (at: number): string => (parts[at - 1] ?? "").trim();
  for (let at = 0; at < parts.length; at += 2) {
    const text = normalizeText(parts[at] ?? "").replace(/[.!?]+$/, "");
    const answer = at > 0 && /^[:?(–—-]$/.test(separatorBefore(at)) && ANSWER_NO.test(text);
    if (!answer && !REFUSED_THING.test(text)) continue;
    const thing = answer ? at - 2 : at;
    for (let index = thing; index <= at; index += 2) {
      parts[index] = "";
      // The list goes on: neither the "and" around the refused thing nor the ":" before the answer is left.
      if (index > thing || /^\p{L}/u.test(separatorBefore(index))) parts[index - 1] = ", ";
    }
    if (/^\p{L}/u.test(separatorBefore(at + 2))) parts[at + 1] = ", ";
  }
  return parts.join("");
}

/** A bespoke thing in a piece, as the brief writes it. `open`: its description may go on in the next pieces. */
interface BespokeName {
  text: string;
  pattern: RegExp;
  open: boolean;
}
/** Words that open a description behind a name ("a dashboard showing orders", "job board for nurses"). */
const DESCRIBED = /(?<![a-z])(?:for|of|to|that|which|where|by|in|on|dla|do|o|w|na|ktor[a-z]*|[a-z]{3,}(?:ing|acy|aca|acym))(?![a-z])/;

/**
 * The name of a bespoke thing in a piece; undefined when the piece only speaks of it. `topical`: it stands behind words that
 * name a topic, where a name in the plural is one of the topics. `connected`: it stands behind "integrated with".
 */
function bespokeName(piece: string, own: readonly Capability[], topical: boolean, connected: boolean): BespokeName | undefined {
  const text = normalizeText(piece).replace(/[.!?]+$/, "");
  for (const pattern of BESPOKE_NAMES) {
    const match = pattern.exec(text);
    if (match === null) continue;
    const [name] = match;
    const before = text.slice(0, match.index).trim();
    const plural = PLURAL_NAME.test(name.replace(WORKS_WITH, ""));
    const after = text.slice(match.index + name.length);
    if (OTHER_NOUN.test(after) || OF_MANY.test(name) || (plural && topical)) continue;
    if (SYSTEMS.includes(pattern) && ((connected && !TO_BE_MADE.test(before)) || CONNECTED_TO.test(before))) continue;
    const planned = normalizeFeatures([piece]).some(({ capabilities }) => capabilities.length > 0);
    if (pattern === DASHBOARD || pattern === WIDGET) {
      const group = FOR_A_GROUP.test(text);
      // "Customer dashboard" is an account and "Chat widget" a live chat; in the plural they are goods of a shop, unless they are somebody's.
      if (planned || (plural && !group && has(own, "e-commerce"))) continue;
      if (pattern === DASHBOARD && !group && has(own, "analytics")) continue;
      if (pattern === DASHBOARD && !group && !REPORTS.test(text)) {
        if (has(own, "cms") || (RUNS_THE_SITE.test(text) && has(own, "blog", "e-commerce", "booking"))) continue;
      }
      if (pattern === WIDGET && has(own, "booking") && containsTerm(text, CALENDAR)) continue;
      // The widget of the service that provides the capability, or of a carrier.
      const services = Object.entries(PROVIDER_TERMS).filter(([capability]) => own.some((one) => one === capability));
      if (pattern === WIDGET && services.some(([, terms]) => containsTerm(text, terms))) continue;
      if (pattern === WIDGET && has(own, "e-commerce") && containsTerm(text, SHOP_WIDGET)) continue;
    }
    if (!planned) {
      if (COMPLEMENT.test(before) || TOPIC_WORDS.test(before) || SPEAKS_OF.test(before)) continue;
      return { text: piece, pattern, open: DESCRIBED.test(pattern === DASHBOARD ? name + after : after) };
    }
    // An account "for" a job board is of no use without one.
    if (!has(own, "user-accounts") && (CAPABILITY_FOR.test(before) || ABOUT_WORDS.test(before))) continue;
    const written = piece.normalize("NFC").replace(/\s+/g, " ");
    const same = normalizeText(written).length === written.length;
    return { text: same ? written.slice(match.index, match.index + name.length) : piece, pattern, open: false };
  }
  return undefined;
}

/** Pages whose name is a group of people, for whom a thing may be ("job board for nurses and doctors"). */
const PEOPLE_PAGE = /^(?:doctors|lawyers|trainers|specialists|experts|clients|partners|sponsors|staff)$/;
/** True for a piece that is planned or asked about by itself, so it is no part of the description before it. */
const isThing = (piece: string): boolean =>
  !PEOPLE_PAGE.test(normalizeText(piece)) &&
  (PAGE_NAME.test(normalizeText(piece)) ||
    PAGE_KINDS.some(({ name }) => name.test(pieceKey(piece))) ||
    [...FUNCTION_NAMES, ...BESPOKE_NAMES, SEPARATE_THING].some((name) => name.test(normalizeText(piece))) ||
    normalizeFeatures([piece]).some(({ capabilities, standardPage }) => capabilities.length > 0 || standardPage));

/** Index of the piece that ends the description open at `from`: "a dashboard showing orders, invoices and points" is one wish. */
function descriptionEnd(pieces: readonly { piece: string; separator: string }[], from: number): number {
  for (let at = from + 1; at < pieces.length; at++) {
    const { piece, separator } = pieces[at] ?? { piece: "", separator: "" };
    const last = /^(?:and|i|oraz|&)$/.test(separator);
    if (piece === "" || (!last && separator !== ",") || isThing(piece) || isNegated(piece)) return from;
    if (last) return at;
  }
  return from;
}

/**
 * The bespoke things and usual pages that a feature wants beside its capability, judged by where they stand: not refused, no
 * topic of a blog and no complement of the capability. `all`: the capabilities of the brief; `privacy`: see {@link PagePlace}.
 */
function namedParts(feature: NormalizedFeature, all: readonly Capability[], privacy: boolean): string[] {
  const own = feature.capabilities;
  const parts: string[] = [];
  let complement: PagePlace["complement"] = "";
  let topical = false;
  let ofTexts = false;
  let shown = false;
  // What a content system is for: its opening hours and prices are texts to edit, no pages to build.
  let edits = false;
  // The last piece that belongs to a part found before it.
  let taken = -1;
  let refused = false;
  let refusedTo = -1;
  let explains = "";
  // The capabilities named so far, and the text that was not read for them yet.
  const named: Capability[] = [];
  let unread = "";
  // The words of a wish go last: they end the list of a refusal before them ("We don't want a blog, we need an app").
  const wanted = feature.source.split(SENTENCE_END).map((sentence) => withoutWishWords(withoutRefusals(sentence)));
  const pieces = piecesOf(wanted.reduce((before, sentence) => `${before.trim().replace(/[.!?]*$/, ".")} ${sentence}`));
  // The last piece of the list that each piece begins or goes on with, when "or" ends it; -1 for any other.
  const listEnds = pieces.map(() => -1);
  for (let at = pieces.length - 1; at > 0; at--) {
    if (pieces[at]?.separator !== ",") continue;
    listEnds[at] = OR_LIST.test(pieces[at]?.piece ?? "") ? at : (listEnds[at + 1] ?? -1);
  }
  for (const [index, { piece, separator }] of pieces.entries()) {
    if (!/^\p{L}/u.test(separator)) refused = false;
    if (separator === ")" && explains === "(") explains = "";
    // What stands behind "Blog:" are its topics; a shop and an account have parts.
    if (/^[:(–—-]$/.test(separator) && explains === "") {
      named.push(...normalizeFeatures([unread]).flatMap(({ capabilities }) => capabilities));
      unread = "";
      if (named.length > 0 && !has(named, "e-commerce", "user-accounts")) explains = separator;
    }
    if (WITH.test(separator) && complement === "") complement = "with";
    unread += ` ${piece}`;
    const text = normalizeText(piece);
    topical ||= TOPIC_WORDS.test(text) || (has(own, "gallery") && /(?<![a-z])of(?![a-z])/.test(text));
    ofTexts ||= TEXTS.test(text);
    shown = has(own, "booking") && (SHOWN.test(text) || (shown && /^(?:and|i|oraz|&)$/.test(separator)));
    edits ||= has(own, "cms") && (complement === "other" || EDITS.test(text));
    if (isNegated(piece)) {
      refused = true;
      // "without a loyalty programme, a job board or a dashboard" refuses the whole list.
      refusedTo = Math.max(refusedTo, listEnds[index + 1] ?? -1);
    }
    if (piece === "" || refused || index <= refusedTo || index <= taken || explains !== "") continue;
    const key = pieceKey(piece);
    const next = pieces[index + 1];
    const leads = index === 0 && containsTerm(next?.piece ?? "", BOOKED_WORDS);
    // "Intranet with a login" is what the feature is about, not a part beside it.
    const listed = complement === "" && separator !== "(" && !(index === 0 && WITH.test(next?.separator ?? ""));
    // What "with" follows: "Online shop integrated with ...", "Rezerwacja zgodnie z ...".
    const lead = WITH.test(separator) ? normalizeText(pieces[index - 1]?.piece ?? "") : "";
    const bespoke = shown || (index === 0 && /^panel(?:em)?$/.test(key)) ? undefined : bespokeName(piece, own, topical || ofTexts, CONNECTS.test(lead));
    const described = (from: number): string => {
      taken = descriptionEnd(pieces, from);
      return pieces.slice(index + 1, taken + 1).reduce((whole, part) => `${whole}${part.separator === "," ? "" : " "}${part.separator} ${part.piece}`, piece);
    };
    // "Employee portal with login" is what the feature is about, and the plan holds its login.
    const login = normalizeText(index === 0 ? feature.source : (next?.piece ?? ""));
    const portal = bespoke?.pattern === DASHBOARD && !normalizeText(bespoke.text).includes("dashboard") && has(own, "user-accounts") && LOGIN.test(login);
    const kind = PAGE_KINDS.find(({ name }) => name.test(key));
    if (bespoke !== undefined && !portal) {
      const ends = bespoke.pattern === WIDGET && /wid[gz]et[a-z]*$/.test(text);
      if (ends && next !== undefined && WITH.test(next.separator)) parts.push(described(index + 1));
      else parts.push(bespoke.open ? described(index) : bespoke.text);
    } else if (kind !== undefined) {
      // "Rezerwacja zgodnie z regulaminem" is a condition, and a translation is of a text that there is.
      if (!CONDITION.test(lead) && !edits && !has(own, "multilingual") && kind.asked({ key, own, all, privacy, complement, leads, topical })) {
        parts.push(kind === OPENING_HOURS && DESCRIBED.test(key) ? described(index) : piece);
      }
    } else if (listed && ONLY_SEPARATE_THING.test(key) && normalizeFeatures([piece]).every(({ capabilities }) => capabilities.length === 0)) {
      if (!has(own, "e-commerce") || !GOODS_DIRECTORY.test(key)) parts.push(DESCRIBED.test(key) ? described(index) : piece);
    }
    if (opensComplement(key)) complement = "other";
  }
  return parts.map((part) => part.replace(/^(?:(?:also|as well as|a także|także|też|również)\s+)+/iu, "").replace(/[.!?]+$/, ""));
}

/**
 * Gap for the pages and bespoke functions that a feature names next to a capability (NX-AUD-083): such a
 * feature is delivered by the workflows of its capabilities, which build neither. Parts that another feature
 * asks for are planned there.
 */
export function featurePartsGap(brief: readonly NormalizedFeature[]): RequirementGap | undefined {
  const features = brief.map((feature) => ({ ...feature, source: withoutWishWords(feature.source.replace(LIST_MARK, "")), written: feature.source }));
  const plannedPages = features
    .filter((feature) => feature.standardPage)
    // Of several pages that are not required but welcome only what is left has one ("FAQ and prices not required, but nice to have").
    .map(({ source }) => (welcomeThings(source) === undefined ? source : readWish(source).wanted))
    .flatMap((source) => [source, ...source.split(PART_SEPARATOR)].map(pageKey));
  const planned = features.filter((feature) => feature.custom).map((feature) => normalizeText(feature.source));
  const all = features.flatMap((feature) => feature.capabilities);
  const privacy = has(all, ...PERSONAL_DATA_CAPABILITIES) || features.some(mayCollectPersonalData);
  // The usual pages that a feature of the brief holds: a page of its own, or a contact form or a map with its opening hours.
  const told = new Set<PageKind>();
  for (const { source, capabilities, excluded } of features) {
    const kinds = capabilities.length === 0 ? PAGE_KINDS : has(capabilities, "contact-form", "maps") ? [OPENING_HOURS] : [];
    if (excluded === true || kinds.length === 0) continue;
    const keys = piecesOf(source).map(({ piece }) => pieceKey(piece));
    for (const kind of kinds) if (keys.some((key) => kind.name.test(key))) told.add(kind);
    if (capabilities.length === 0 && (JOB_BOARD.test(normalizeText(source)) || keys.some((key) => CAREERS.test(key)))) told.add(JOBS);
  }
  /**
   * What a feature that begins with the start page and goes on to other things names there: functions that nothing in the brief brings
   * ("shop" of "Homepage, shop, contact", which is read as the shop where the client works), and beside a function known pages
   * ("prices" of "Homepage. It shows prices and a gallery").
   */
  const besideStart = ({ source, capabilities, custom, excluded }: NormalizedFeature): { functions: string[]; pages: string[] } => {
    const pieces = custom || excluded === true ? [] : piecesOf(besideStartPage(source) ?? "").map(({ piece }) => piece);
    const isOpen = (piece: string): boolean => normalizeFeatures([piece]).some((read) => read.capabilities.some((capability) => !all.includes(capability)));
    const isPage = (name: string): boolean => ![undefined, "contact"].includes(topicNamed(name)) && capabilitiesOfProse(name).length === 0;
    return { functions: pieces.filter(isOpen), pages: capabilities.length === 0 ? [] : pieces.flatMap((piece) => namesInside(piece, () => false).filter(isPage)) };
  };
  const isPlanned = (part: string): boolean => {
    const text = normalizeText(part);
    const key = pageKey(part);
    const kind = PAGE_KINDS.find(({ name }) => name.test(pieceKey(part)));
    if (kind !== undefined && told.has(kind)) return true;
    if (has(all, "user-accounts") && CUSTOMER_PANEL.test(text) && !REPORTS.test(text)) return true;
    if (key !== "" && plannedPages.some((page) => page === key || page.startsWith(`${key} `))) return true;
    // A function only: "offer" is a page, though "Offer comparison tool" is planned.
    if (namesPageFunction(text) && planned.some((source) => source.includes(text))) return true;
    return [...FUNCTION_NAMES, ...BESPOKE_NAMES, SEPARATE_THING].some((pattern) => {
      const name = pattern.exec(text)?.[0];
      if (name === undefined) return false;
      const words = qualifiers(text, name);
      return planned.some((source) => {
        const other = pattern.exec(source)?.[0];
        if (ONE_OF_A_KIND.includes(pattern) && other !== undefined) return true;
        if (other?.slice(0, 8) !== name.slice(0, 8)) return false;
        const others = qualifiers(source, other);
        // "Mortgage calculator" and "Fuel calculator" are two; a bare "calculator" may be either.
        return words.length === 0 || others.length === 0 || words.some((word) => others.includes(word));
      });
    });
  };
  /** What is not required and welcome all the same, where the plan has nothing for it ("FAQ and blog not required, but nice to have"). */
  const welcome = (written: string, { excluded }: NormalizedFeature): string[] =>
    (welcomeThings(written.replace(LIST_MARK, ""))?.things ?? []).filter((thing) => {
      const functions = normalizeFeatures([thing]).flatMap(({ capabilities }) => capabilities);
      return functions.length > 0 ? functions.some((capability) => !all.includes(capability)) : (excluded === true || topicNamed(thing) !== undefined) && !isPlanned(thing);
    });
  const found = features
    .filter((feature) => !isForStartPage(feature))
    .map(({ written, ...marked }) => {
      const said = { ...marked, source: withoutRefusedThings(written.replace(LIST_MARK, "")) };
      const feature = { ...marked, source: withoutWishWords(said.source) };
      const { functions, pages } = besideStart(feature);
      const beside = feature.capabilities.length > 0 ? [...pageParts(feature), ...functionParts(feature), ...namedParts(said, all, privacy)] : [];
      // What is in several languages, where the plan has only the languages for it.
      const things = beside.length > 0 || isPageOfVersion({ ...marked, source: written }) ? [] : thingsInLanguages(feature).filter(({ capabilities }) => capabilities.length === 0).map((thing) => thing.source);
      const parts = [...beside, ...pages, ...functions, ...things].map((part) => part.trim().replace(/^(?:an?|the)\s+/i, ""));
      const place = (part: string): number => (feature.source.includes(part) ? feature.source : written).indexOf(part);
      const open = parts.filter((part) => (functions.includes(part) || !isPlanned(part)) && !refusesKnown(part));
      return { source: written, refused: marked.excluded === true, parts: [...new Set([...open, ...welcome(written, marked)])].sort((a, b) => place(a) - place(b)) };
    })
    .filter(({ parts }) => parts.length > 0);
  if (found.length === 0) return undefined;
  const parts = list(found.flatMap((entry) => entry.parts.map(quote)), ", ");
  return {
    id: "feature-parts-unplanned",
    field: "features",
    severity: "important",
    question: `${list(found.map((entry) => `${quote(entry.source)} also names ${list(entry.parts.map(quote), ", ")}`))}, which no planned workflow builds: should it be built as a feature of its own?`,
    assumption: `The plan does not include ${parts}: ${found.every(({ refused }) => refused) ? "the brief says that it is not required" : "only the other part of the feature is planned"}. If it is wanted, it is listed as a separate feature and the plan is made again.`,
  };
}

/** A usual name of a page and nothing else: "FAQ", "Nasz zespół", "Opening hours". */
const USUAL_PAGE = new RegExp(`^(?:${STANDARD_PAGE_TERMS.map((term) => (term.endsWith("*") ? term : `${term}s?`).replaceAll("*", "[a-z0-9]*")).join("|")}|contact|kontakt)$`);
const isUsualPage = (source: string): boolean =>
  source.split(LIST_SEPARATOR).map((part) => normalizeText(part).replace(/[.!]+$/, "")).every((part) => PAGE_NAME.test(part) || USUAL_PAGE.test(part));

/** The same without the words about languages. A page that is refused in one language only stands under its usual name (page-languages asks). */
const isUsualWish = (feature: NormalizedFeature): boolean => {
  const page = pageWish(feature);
  if (page?.negated === "refused" && topicNamed(page.wording) !== undefined) return true;
  return isUsualPage(page?.wording ?? (isPageOfVersion(feature) ? wishOf(feature).wanted : feature.source));
};

const PAYMENT_WORDS = [
  ...["paid", "pay", "payable", "paying", "payment*", "prepay*", "donate", "donation*", "deposit", "fundrais*"],
  ...["platn*", "odplatn*", "oplat*", "oplac", "oplacac", "oplacaj*", "oplacan*", "oplacen*", "oplaci*", "oplacon*", "zaplat*", "zaplac*", "wplat*", "wplac*", "przedplat*", "darowizn*", "zaliczk*", "zadatk*"],
];
/**
 * Words of selling, asked about beside a capability only ("Photo gallery where clients can buy prints"): a page or a custom
 * feature with them is named anyway, and flats for sale are not paid on the website.
 */
const SELLING_WORDS = ["buy", "sell", "for sale", "purchase", "kup", "kupic", "kupna", "zakupu", "sprzedaz", "sprzedaza"];
const PAYMENT_AND_SELLING_WORDS = [...PAYMENT_WORDS, ...SELLING_WORDS];
/** No bare "account" or "konto": a feature names one in a bank or on Instagram, too. */
const LOGIN_WORDS = [
  ...["log in", "login*", "logged in", "logging in", "sign in", "members only", "member only", "registered users", "registered customers", "password*"],
  ...["an account", "your account", "user account*", "customer account*", "client account*", "member account*"],
  ...["logowan*", "zalogowa*", "tylko dla czlonkow", "dla zarejestrowan*", "zarejestrowan* klient*", "zarejestrowan* uzytkownik*"],
  ...["kont* klient*", "kont* uzytkownik*", "haslo", "hasla", "haslem"],
];
/** Money handed over or transferred, which the site only tells about, and what is given without any. */
const NO_ONLINE_PAYMENT = [
  ...["cash", "gotowk*", "przelew*", "bank transfer*", "bank details", "account number*", "numer konta", "nr konta", "numer rachunku", "nr rachunku"],
  ...["dane bankow*", "konto bankow*", "blood", "krwi*", "food bank*", "bank* zywnosci"],
];

/** True when a feature asks for one of the words and does not refuse it. */
const speaksOf = (source: string, words: readonly string[]): boolean => containsTerm(withoutRefusedWords(source), words);

/** True when a feature read as refused asks for one of the words and refuses none of them ("Płatny basen, bez rezerwacji"; not "Dary rzeczowe, bez wpłat"). */
function asksBesideRefusal(source: string, words: readonly string[]): boolean {
  const count = (text: string): number => normalizeText(text).match(new RegExp(anyTerm(words), "g"))?.length ?? 0;
  const asked = count(withoutRefusedWords(withoutRefusals(source)));
  return asked > 0 && asked === count(source);
}

/** True when a feature may ask for a payment: not one on site or by transfer, unless the web is named after it ("payment at the clinic, by card or online"). */
function maySeekPayment(feature: NormalizedFeature): boolean {
  const { source } = feature;
  const words = feature.capabilities.length > 0 ? PAYMENT_AND_SELLING_WORDS : PAYMENT_WORDS;
  if (!(feature.excluded ? asksBesideRefusal : speaksOf)(source, words)) return false;
  const clauses = source.split(CLAUSE_SEPARATOR);
  const from = clauses.slice(clauses.findIndex((clause) => containsTerm(clause, words)));
  if (speaksOf(from.join(", "), ["online", "internet*", "website", "przez stron*", "na stronie"])) return true;
  // The feature rules read a payment on site as a page; no other payment is one without the name of a page.
  const paid = clauses.length === 1 ? [feature] : normalizeFeatures(from.slice(0, 1));
  const onSite = paid.some((clause) => clause.standardPage && !containsTerm(clause.source, STANDARD_PAGE_TERMS));
  return !onSite && !containsTerm(source, NO_ONLINE_PAYMENT);
}

/** What a feature may ask for in words that no rule turned into the capability. */
interface OpenNeed {
  id: string;
  /** The first one is asked about; another one brings it along. */
  capabilities: readonly [Capability, ...Capability[]];
  asksFor: (feature: NormalizedFeature) => boolean;
  /** What it is called in the plan, and what the features mean by it. */
  name: string;
  mayMean: string;
  assumption: (features: string) => string;
}
const OPEN_NEEDS: readonly OpenNeed[] = [
  {
    id: "payment-unplanned",
    capabilities: ["payments", "e-commerce"],
    asksFor: maySeekPayment,
    name: "payments",
    mayMean: "something is paid: is it to be paid on the website?",
    assumption: (features) =>
      `Nothing is paid on the website for ${features}: what it may cost is paid at the place or by bank transfer. If the client wants it paid online, that is written into the features and the plan is made again.`,
  },
  {
    id: "accounts-unplanned",
    capabilities: ["user-accounts"],
    asksFor: ({ source, excluded }) => !excluded && speaksOf(source.replace(NO_NEED_FOR, "you don't need"), LOGIN_WORDS),
    name: "user accounts",
    mayMean: "visitors log in: do they need an account on the website for it?",
    assumption: (features) =>
      `Nobody logs in on the website for ${features}: it is open to every visitor. If the client wants a login there, that is written into the features and the plan is made again.`,
  },
];

/** "No need for an account to book" says the same as "You don't need an account to book". */
const NO_NEED_FOR = /(?:there(?:\s+is|['’]s)\s+)?no\s+need\s+for(?=\s)/giu;

const REFUSED_FOR_NOW = /\s+(?:yet|for\s+now|at\s+the\s+moment|jeszcze|na\s+razie)[\s.!]*$/iu;
/** Whether a wish is for the start page: what it lists is planned there or asked about by a question of its own (start-page-parts). */
const isForStartPage = (feature: NormalizedFeature): boolean => startPageWish(wishOf(feature).wanted) !== undefined;

/**
 * True for a feature read as refused that says more than the refusal: "Zapłać rachunek bez logowania" and "Order without
 * online payment" say how a thing is done. A plain refusal leaves nothing, or behind its first word one word of the
 * refused thing ("Bez sklepu internetowego", "We do not want an online shop").
 */
function saysMoreThanRefusal(feature: NormalizedFeature): boolean {
  const { source, excluded, standardPage } = feature;
  // An ordinary page that is refused for something else ("No shop, only a catalogue"): what else it is, only the client knows.
  if (standardPage) {
    const wish = wishOf(feature);
    return wish.wanted !== "" && refusesPage(wish);
  }
  if (excluded !== true) return false;
  if (refusesOnOnePage(source)) return false;
  const said = restated(source).replace(REFUSED_FOR_NOW, "");
  const [first = ""] = normalizeText(said).split(" ");
  const left = withoutRefusedWords(said).replace(/^we(?: do)?(?: |$)/, "").trim();
  return left !== "" && (left.includes(" ") || !(NEGATORS.has(first) || first === "we"));
}

/**
 * Gaps that keep a misread wording from passing in silence, whatever the trade: every feature read as a page with content
 * only is named, but for the usual pages, and so is one read as refused that says more than that. A feature that speaks of
 * money or of logging in is asked about when it brings no payments or accounts. Where another feature brings them, a page
 * is only told of beside the other pages, and a custom feature has a question of its own. `asked`: capabilities another gap
 * already asks about.
 */
export function silentReadingGaps(profile: ProjectProfile, features: readonly NormalizedFeature[], asked: readonly Capability[]): RequirementGap[] {
  const settled = [...excludedCapabilities(features), ...asked];
  const quoted = (of: readonly NormalizedFeature[]): string => of.map(({ source }) => quote(source)).join(", ");
  const gaps: RequirementGap[] = [];
  const named = new Set<NormalizedFeature>();
  const beside: string[] = [];
  for (const need of OPEN_NEEDS) {
    const among = (capabilities: readonly Capability[]): boolean => need.capabilities.some((capability) => capabilities.includes(capability));
    // "No online shop" says nothing about a paid consultation.
    if (settled.includes(need.capabilities[0])) continue;
    const planned = among(profile.capabilities);
    const speaking = features.filter((feature) => !among(feature.capabilities) && need.asksFor(feature));
    const pages = planned ? speaking.filter((feature) => feature.standardPage) : [];
    if (pages.length > 0) beside.push(` The ${need.name} of the plan are for its other features, not for ${quoted(pages)}.`);
    const open = planned ? speaking.filter((feature) => feature.capabilities.length > 0) : speaking;
    if (open.length === 0) continue;
    for (const feature of open) named.add(feature);
    gaps.push({
      id: need.id,
      field: "features",
      severity: "important",
      question: `The plan has ${planned ? `${need.name} for other features only` : `no ${need.name}`}, but ${quoted(open)} may mean that ${need.mayMean}`,
      assumption: need.assumption(quoted(open)),
    });
  }

  const refused = features.filter((feature) => saysMoreThanRefusal(feature) && siteLanguages([feature]).length === 0);
  if (refused.length > 0) {
    gaps.push({
      id: "refused-features",
      field: "features",
      severity: "optional",
      question: `Does any of these also ask for something, such as a page, or a function that needs no login: ${quoted(refused)}?`,
      assumption:
        `Read as refused, with nothing built for them: ${quoted(refused)}.` +
        " If one of them asks for something as well, the client says what, it is written into the features and the plan is made again.",
    });
  }

  const pages = features.filter(
    (feature) =>
      (feature.standardPage || isPageOfVersion(feature)) && !named.has(feature) && siteLanguages([feature]).length === 0 && !isUsualWish(feature) && !isForStartPage(feature) && !refusesPage(wishOf(feature)),
  );
  if (pages.length === 0) return gaps;
  gaps.push({
    id: "content-pages",
    field: "features",
    severity: "optional",
    question: `Is any of these more than text and pictures, such as something visitors order, pay, fill in or log in to: ${quoted(pages)}?`,
    assumption:
      `Planned as content to read, without a function for visitors, a payment or a login: ${quoted(pages)}.${beside.join("")}` +
      " If one of them is to do something, the client says what, it is written into the features and the plan is made again.",
  });
  return gaps;
}

/** Articles, prepositions and words that fit any calculator or configurator ("simple", "3D", "product"). */
const QUALIFIES_NOTHING =
  /^(?:an?|the|our|your|of|for|with|in|on|and|or|to|online|z|ze|do|dla|na|i|w|o|simple|interactive|small|easy|below|products?|produkt[a-z]*|3d|prost[a-z]*|interaktywn[a-z]*)$/;
/** The words that say which calculator or configurator is meant, as stems: "kredytu" and "kredytowy" are the same one. */
function qualifiers(text: string, name: string): string[] {
  const words = text.replace(name, " ").match(/[a-z0-9]+/g) ?? [];
  return words
    .filter((word) => !QUALIFIES_NOTHING.test(word))
    .map((word) => (/^(?:quotes?|costs?)$/.test(word) ? "price" : word).slice(0, 4));
}

/** A page name without the words around it, for comparison. */
function pageKey(text: string): string {
  return normalizeText(text).replace(/(?<![a-z])(?:the|our|a|an|pages?|sections?|strona|podstrona|nasza?|nasze)(?![a-z])/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Wording of a wish in the notes; prose without it mostly describes something else. */
const WISH_TERMS = [
  "need",
  "needed",
  "want",
  "would like",
  "we'd like",
  "must",
  "should",
  "please",
  "add",
  "also",
  "require",
  "required",
  "has to",
  "have to",
  "wish",
  "potrzeb*",
  "chce*",
  "chcial*",
  "ma byc",
  "maja byc",
  "ma miec",
  "musi",
  "musza",
  "powin*",
  "prosimy",
  "prosze",
  "dodac",
  "dodajcie",
  "takze",
  "rowniez",
  "tez",
  "przyda*",
  "would be nice",
  "would be great",
  "would be useful",
  "nice to have",
  "additionally",
  "dodatkowo",
] as const;
/** Someone else's site or the present one. */
const OTHER_SITE_TERMS = [
  "competitor*",
  "konkurenc*",
  "konkurent*",
  "current",
  "currently",
  "existing",
  "old",
  "obecn*",
  "aktualn*",
  "dotychczas*",
  "stara",
  "starej",
  "starym",
  "inspirat*",
  "inspirac*",
  "similar to",
  "link*",
  "allegro",
  "etsy",
  "medium",
] as const;
/** Not part of this project. */
const LATER_TERMS = [
  "later",
  "in the future",
  "next year",
  "second phase",
  "phase 2",
  "after launch",
  "one day",
  "eventually",
  "w przyszlosci",
  "pozniej",
  "kiedys",
  "drugi etap*",
  "drugim etapie",
  "po starcie",
  "za rok",
  "przyszlym roku",
] as const;
/** Working with the client, per capability it is mistaken for: invoices, meetings, access and files. */
const COLLABORATION_TERMS: Partial<Record<Capability, readonly string[]>> = {
  payments: ["invoice*", "instalment*", "installment*", "faktur*", "rata", "raty", "ratach", "zaliczk*", "first payment", "final payment", "upfront", "payment terms", "transz*", "warunki platnosci", "warunkow platnosci", "budget*", "budzet*"],
  booking: ["call", "meeting*", "spotkani*", "rozmow*", "zoom", "photographer*", "fotograf*"],
  "user-accounts": ["login detail*", "password*", "hasl*", "credential*", "hosting*", "dostep*", "access", "bank*", "dane do logowania", "instagram*", "facebook page", "facebook account", "linkedin", "youtube", "tiktok", "domain", "domena", "domeny", "domene", "email account*", "e mail account*", "konta e mail", "konta email", "kont e mail", "kont email", "google ads", "wplac* na konto", "wplac* na nasze konto", "przelew* na konto", "przela* na konto", ...ACCOUNTING_TERMS],
  "file-downloads": ["dropbox", "drive", "zip", "logo", "wetransfer", "photo*", "zdjec*", "brief"],
  gallery: ["dropbox", "drive", "wetransfer"],
  maps: ["rank*", "visib*", "widoczn*", "reviews", "opinie", "find", "found", "znalez*", "profile", "wizytowk*", "sitemap"],
  cms: ["login detail*", "password*", "hasl*", "credential*"],
  search: ["google", "seo", "rank*", "found", "find us", "pozycj*", "in search result*", "in the search result*", "of search result*", "of the search result*", "search engines", "wysoko", "wyszukiwarkach", "widoczn* w wyszukiwarce", "stronie wyszukiwarki"],
};
const FORM_TERMS = ["form", "formularz*"] as const;

const SERVICE =
  "(?:google|microsoft|apple|meta|facebook|stripe|paypal|payu|przelewy24|tpay|mailchimp|mailerlite|hubspot|github|cloudflare|openai|canva|allegro|amazon|inpost|booksy|calendly)";
/** An account with a service ("a Google account", "konto w Google"), which the client has or opens. */
const SERVICE_ACCOUNT = new RegExp(
  `(?<!\\p{L})(?:${SERVICE}(?: (?:business|developer|workspace|cloud|merchant|analytics|maps)){0,2} accounts?|` +
    `kont(?:o|a|em) (?:(?:w|na|u) )?${SERVICE}(?: (?:i|oraz) ${SERVICE})?)(?!\\p{L})`,
  "giu",
);
/** The visitors of the site: an account they need is about signing in. "Klient" and "the client" are the client. */
const VISITORS = ["users", "customer*", "clients", "members", "visitors", "patients", "parents", "students", "klienci", "klientom", "klientow", "uzytkowni*", "pacjenci", "rodzice", "uczniowie", "studenci"] as const;

/** True when the only accounts a sentence names are the client's own with a service. */
function namesOwnAccountOnly(sentence: string): boolean {
  const rest = sentence.replace(SERVICE_ACCOUNT, " ");
  return rest !== sentence && !containsTerm(sentence, VISITORS) && !capabilitiesIn(rest).includes("user-accounts");
}

/** The capabilities a sentence of the notes asks for. */
function wishedCapabilities(sentence: string): Capability[] {
  if (containsTerm(sentence, OTHER_SITE_TERMS) || containsTerm(sentence, LATER_TERMS) || isAboutElsewhere(sentence)) return [];
  const wish = containsTerm(sentence, WISH_TERMS);
  return withoutPlace(sentence, capabilitiesIn(sentence, containsTerm(sentence, NO_ACCOUNT) ? NO_ACCOUNT : [])).filter(
    (capability) =>
      (wish ||
        requiresPlainly(sentence, capability) ||
        (DECISIVE.includes(capability) && containsTerm(sentence, ["online", "internetow*"]))) &&
      !containsTerm(sentence, COLLABORATION_TERMS[capability] ?? []) &&
      (capability !== "user-accounts" || !namesOwnAccountOnly(sentence)) &&
      (capability !== "contact-form" || containsTerm(sentence, FORM_TERMS)),
  );
}

const LANGUAGE = `(?:${LANGUAGE_NAMES.flatMap(([, names]) => names).join("|").replaceAll("*", "[a-z]*")})`;
const NEXT_LANGUAGE = `(?:, |,? (?:and|or|i|oraz) )(?:(?:in|po|w jezyku) )?${LANGUAGE}`;
/** The site and then its language, with nothing but the wish between them ("The site should also be available in German"). */
const SITE_LANGUAGE = new RegExp(
  // "The brief for the site in German", "Teksty na stronę po niemiecku": something else is in that language.
  "(?<![a-z]|(?<![a-z])(?:about|for|of|on|na|o|dla|do) (?:(?:the|our|this|your|new|nasz[a-z]*|nowa|te) )*)" +
    "(?:(?:web ?)?site(?: (?:is|be|will|should|must|needs?|has|have|to|also|available|published|written|only|entirely|fully|exclusively))* in(?: both)?|" +
    "(?:strona|strone|witryna|witryne|serwis)(?: (?:internetow[ae]|www|ma|musi|powinna|powinien|bedzie|jest|byc|takze|rowniez|tez|dostepn[aey]|byla|byl|tylko|wylacznie|jedynie|w calosci|w pelni))* (?:po|w jezyku)) " +
    `(${LANGUAGE}(?:${NEXT_LANGUAGE})*)(?!${NEXT_LANGUAGE})` +
    "(?= ?(?:$|[^a-z ]|(?:language|only|tylko|wylacznie|too|also|as|and|but|for|because|by|tez|takze|rowniez|i|a|ale|oraz|dla|bo)(?![a-z])))",
);

/** The languages a text names, as tags. */
const languagesIn = (text: string): string[] =>
  LANGUAGE_NAMES.filter(([, names]) => containsTerm(text, names)).map(([tag]) => tag);

/**
 * The languages a sentence of the notes asks the site for, as tags: in prose, or as a statement of nothing else in the
 * short wording of a feature list ("English only", "Wersja ukraińska", "PL / EN / DE"). `only`: it wants no other one.
 */
function wishedLanguages(sentence: string): { tags: string[]; only: boolean } {
  const none = { tags: [], only: false };
  if (containsTerm(sentence, OTHER_SITE_TERMS) || containsTerm(sentence, LATER_TERMS)) return none;
  const [stated] = siteLanguages([{ source: sentence }]);
  // "English only, no German version": the refusal beside the statement says the same.
  if (isNegated(sentence)) return stated?.only === true ? { tags: [stated.tag], only: true } : none;
  const named = SITE_LANGUAGE.exec(normalizeText(sentence))?.[1];
  if (named !== undefined) return { tags: languagesIn(named), only: stated?.only === true };
  const codes = languageCodes(sentence);
  if (codes !== undefined) return { tags: codes, only: false };
  if (stated !== undefined) return { tags: [stated.tag], only: stated.only };
  const statement = languageClauses(sentence).join(" | ");
  return FURTHER_LANGUAGES.test(statement) || LANGUAGE_VERSIONS.test(statement) ? { tags: languagesIn(statement), only: false } : none;
}

/** A clause that refuses one language version. Only refusals and courtesies may stand beside it: "No German version, so guests call us" is a complaint. */
const NO_LANGUAGE_VERSION = new RegExp(`^(?:no|without(?: an?)?|bez|brak) (?:${LANGUAGE} versions?|wersji ${LANGUAGE}|${LANGUAGE} wersji)$`);
const BESIDE_REFUSAL = /^(?:please|prosze|thank you|thanks|dziekuj[a-z]+|(?:no|without|bez|brak) [^ ]+)$/;

/** The languages of the site that a sentence of the notes refuses, as tags. */
function refusedLanguages(sentence: string): string[] {
  if (containsTerm(sentence, OTHER_SITE_TERMS) || containsTerm(sentence, LATER_TERMS)) return [];
  const clauses = normalizeText(sentence).trim().replace(/[.!]$/, "").split(",").map((clause) => clause.trim());
  const refusals = clauses.filter((clause) => NO_LANGUAGE_VERSION.test(clause));
  if (refusals.length === 0) return [];
  const isRefusal = (clause: string): boolean => BESIDE_REFUSAL.test(clause) || (/^(?:no|without|bez|brak) /.test(clause) && excludedCapabilities(normalizeFeatures([clause])).length > 0);
  return clauses.every((clause) => refusals.includes(clause) || isRefusal(clause)) ? refusals.flatMap(languagesIn) : [];
}

/** What may follow "not needed" when the whole thing is refused: nothing, a time or a reason, but no place or use ("on the home page"). */
const WHOLLY_REFUSED =
  /^(?:\s+(?:now|right now|for now|at this stage|at the moment|yet|please|teraz|obecnie|na razie|na tym etapie))?\s*(?:$|[.,;:!)]|\s(?:[-–—]|but|and|because|as|since|ale|bo|i|a)\s)/iu;

/** True when a trailing refusal is limited to a place, a use or a group ("The map isn't needed on the contact page"). */
function limitsOnly(sentence: string): boolean {
  const match = REFUSED_BEFORE.exec(sentence);
  return match !== null && !WHOLLY_REFUSED.test(sentence.slice(match.index + match[0].length).replace(/\s+/g, " "));
}

/** "We have no newsletter", "There is no blog yet": what the client has today, no refusal. */
const PRESENT_STATE = /^\s*(?:(?:we|i|the client)\s+(?:have|has|had)|there\s+(?:is|are))\s+no(?!\p{L})/iu;

/** "We do not want ..." as the negation the feature rules read, without the site it is about, a courtesy or "at this stage". */
function asRefusal(sentence: string): string {
  // From here on every run of white space is one space, so the patterns below need no repetition of it.
  return sentence
    .replace(/\s+/g, " ")
    .replace(REFUSED_BEFORE, (words) => (/^nie/i.test(words) ? "nie jest potrzebne" : "not needed"))
    .replace(/^\s*(?:(?:we|the client|i)\s+)?(?:do not|don['’]t|does not|doesn['’]t)\s+(?:want|need|require|plan|intend|take|accept)\s+(?!.*\b(?:without|unless)\b)(?:(?:any|an?)\s+)?/i, "No ")
    .replace(/^No to sell (?:anything )?online(?=\s*(?:[.,!]|$))/i, "No online shop")
    .replace(/^No (?:customers|clients|patients|guests|users|people) to book online(?=\s*(?:[.,!]|$))/i, "No online booking")
    .replace(/^\s*(?:klient(?:ka)?\s+)?(?:nie\s+(?:chce|potrzebuje)|rezygnuje(?:my)?\s+z)(?=\s)/i, (words) => (/z$/i.test(words) ? "Bez" : "Nie chcemy"))
    .replace(/[ ,]{1,3}(?:please|at this stage|prosz[eę]|na tym etapie)(?= ?[.!]? ?$)/i, "")
    .replace(/ (?:on|in) (?:the|this|our) (?:web)?site(?= ?[.!]? ?$)| na (?:naszej |tej )?stronie(?= ?[.!]? ?$)/i, "");
}

/**
 * Gap for sentences of the notes that name a capability or a language of the site the plan lacks, or refuse a
 * capability it has or, in the bare form "No German version", a language (NX-AUD-091).
 * No other rule reads requirements there. It names the line, not what stands there: notes are where a client writes a
 * private remark, and the question is passed on (GF-0113). `asked`: capabilities another gap already asks about.
 */
export function notesGap(brief: ProjectBrief, profile: ProjectProfile, asked: readonly Capability[]): RequirementGap | undefined {
  const missing: string[] = [];
  const contradicted: string[] = [];
  const planned = [...new Set(profile.locales.map((locale) => locale.split("-")[0] ?? locale))];
  const lines = (brief.notes ?? "").split("\n");
  // The first line of each sentence: one that is repeated is asked about once.
  const places = new Map(lines.flatMap((line, index) => sentences(line).map((sentence) => [sentence, index + 1] as const)).reverse());
  for (const [sentence, line] of [...places].reverse()) {
    const refused = containsTerm(sentence, OTHER_SITE_TERMS) || limitsOnly(sentence) || PRESENT_STATE.test(sentence)
      ? []
      : excludedCapabilities(normalizeFeatures([asRefusal(sentence)])).filter((capability) => profile.capabilities.includes(capability));
    if (refused.length > 0) contradicted.push(`line ${line} (${refused.join(", ")})`);
    const wished = wishedCapabilities(sentence).filter(
      (capability) => !profile.capabilities.includes(capability) && !asked.includes(capability),
    );
    const { tags, only } = wishedLanguages(sentence);
    const languages = tags.filter((tag) => !planned.includes(tag));
    const unwanted = refusedLanguages(sentence).filter((tag) => planned.includes(tag));
    if (only && languages.length === 0 && planned.length > 1) contradicted.push(`line ${line} (languages other than ${tags.join(", ")})`);
    else if (unwanted.length > 0) contradicted.push(`line ${line} (language: ${unwanted.join(", ")})`);
    const named = [
      ...wished.filter((capability) => capability !== "multilingual" || languages.length === 0),
      ...(languages.length > 0 ? [`language: ${languages.join(", ")}`] : []),
    ];
    if (named.length > 0) missing.push(`line ${line} (${named.join(", ")})`);
  }
  if (missing.length + contradicted.length === 0) return undefined;
  const readings = [
    ...(missing.length > 0 ? [`name something no feature asks for: ${list(missing)}`] : []),
    ...(contradicted.length > 0 ? [`refuse something the plan builds: ${list(contradicted)}`] : []),
  ];
  return {
    id: "notes-requirements",
    field: "notes",
    severity: "important",
    question: `The notes ${readings.join(", and ")}. What applies?`,
    assumption:
      "The plan follows the features and the constraints, not the notes. What the client confirms is moved to the features and the plan is made again.",
  };
}

/** Words of a constraints.mustUse entry that do not name the thing required. */
const MUST_USE_FILLER = /^(?:cms|hosting|platform|platforma|framework|account|konto|the|a|an|our|nasz[ae]?|compliance|compliant|zgodnosc|z)$/;

const wordsOf = (text: string): string[] =>
  (normalizeText(text).match(/[\p{L}\p{N}.+#]+/gu) ?? []).map((word) => word.replace(/^\.+|\.+$/g, "")).filter((word) => word !== "");

/** What a chosen framework is itself built on, though the plan does not name it. */
const BUILT_ON: readonly (readonly [RegExp, RegExp])[] = [
  [/^(?:react(?:\.?js)?|node(?:\.?js)?)$/, /next\.js/i],
  [/^(?:php|mysql)$/, /wordpress|woocommerce|prestashop|drupal|joomla|magento/i],
];

/** Other names of what the plan names differently; WCAG 2.2 AA includes the earlier versions and level A. */
const SAME_AS: readonly (readonly [RegExp, string])[] = [
  [/^(?:dostepnosc )?wcag(?: ?2(?:\.[012])?)?(?: (?:level |poziom )?aa?)?(?: accessibility)?$/, "wcag 2.2 aa"],
  [/^cookies? (?:consent )?(?:banner|notice)$|^baner cookies?$/, "cookie consent"],
  [/^rwd$|^responsive (?:web ?)?design$|^(?:strona )?responsywn[a-z]*(?: strona)?$|^mobile first(?: design)?$/, "responsive"],
];

/** What a text only offers: "e.g." lists, "A / B" and the two ways to sign in. */
const OFFERED = [
  /(?<![a-z])e\.g\.(?:(?![.?!](?:\s|$))[^);:])*/gi,
  /\([^()]* \/ [^()]*\)/g,
  /(?<![\p{L}\p{N}.])[\p{L}\p{N}.]+(?: \p{Lu}[\p{L}\p{N}.]*)*(?: \/ [\p{L}\p{N}.]+(?: \p{Lu}[\p{L}\p{N}.]*)*)+/gu,
  /Auth\.js(?= with OAuth apps, or )|, or Supabase Auth/g,
] as const;

/**
 * The end of a question that names the features a capability was read from (plannedFor in gaps.ts). A tool named there is only
 * repeated, not settled: "Partner login via Keycloak SSO" does not decide on Keycloak.
 */
const READ_FROM = / (?:is|are) planned for ".*$/s;
/** Gaps that only repeat features and ask what they mean, or say what is not planned ("without a payment or a login"): they settle nothing either. */
const ONLY_ASK = new Set([
  ...["server-need", "payment-unplanned", "accounts-unplanned", "refused-features", "feature-parts-unplanned", "capability-conflict", "content-pages", "start-page-parts"],
]);

/** A text of the plan without what it only offers; what it quotes is the client's and stays. */
const withoutOffers = (text: string): string =>
  text
    .split(/("[^"]*")/)
    .map((part) => (part.startsWith('"') ? part : OFFERED.reduce((left, pattern) => left.replace(pattern, " "), part)))
    .join("");

/**
 * Gap for the constraints.mustUse entries the plan does not settle on (NX-AUD-090): no gap, stack choice,
 * dependency or workflow names them, or only as one of several options ("e.g. Resend / Formspree"). A known
 * platform counts by its name ("Next.js 15"), unless the entry names another product with it ("WordPress with
 * Elementor").
 */
export function mustUseGap(
  brief: ProjectBrief,
  plan: {
    gaps: readonly RequirementGap[];
    stack: StackRecommendation;
    dependencies: readonly ExternalDependency[];
    workflows: readonly PlannedWorkflow[];
  },
): RequirementGap | undefined {
  const entries = [...new Set(brief.constraints?.mustUse ?? [])];
  if (entries.length === 0) return undefined;
  const { gaps, stack, dependencies, workflows } = plan;
  const base = `${stack.framework} ${stack.cms ?? ""}`;
  const { framework, language, styling, cms, data, testing, constraintNotes, hosting } = stack;
  const chosen = [framework, language, styling, cms ?? "", data ?? "", ...testing, ...constraintNotes];
  const asText = (texts: readonly string[]): string => ` ${wordsOf(texts.join("\n")).join(" ")} `;
  const hostedByClient = clientHosting(brief) !== undefined;
  const settled = [
    ...workflows.flatMap((workflow) => [workflow.name, ...workflow.notes, ...workflow.steps, ...workflow.validation]),
    ...(hostedByClient ? [hosting] : []),
  ];
  const mayOffer = [
    ...gaps.filter((gap) => !ONLY_ASK.has(gap.id)).flatMap((gap) => [gap.question.replace(READ_FROM, " "), gap.assumption ?? ""]),
    ...chosen,
    ...dependencies.flatMap((dependency) => [dependency.title, dependency.reason]),
    ...(hostedByClient ? [] : [hosting]),
  ];
  const planned = asText([...settled, ...mayOffer.map(withoutOffers)]);
  const withOffers = asText([...settled, ...mayOffer]);
  const names = (words: readonly string[]): boolean => planned.includes(` ${words.join(" ")} `);
  const missing = entries.filter((entry) => {
    const words = wordsOf(entry);
    // An entry that offers a choice itself ("Stripe / PayU") is met by the same choice in the plan.
    if (entry.includes("/") && withOffers.includes(` ${words.join(" ")} `)) return false;
    if (names(words) || BUILT_ON.some(([entry, on]) => entry.test(words.join(" ")) && on.test(base))) return false;
    const core = words.filter((word) => !MUST_USE_FILLER.test(word));
    if (SAME_AS.some(([name, planned]) => name.test(core.join(" ")) && names([planned]))) return false;
    const platforms = platformsIn([entry]);
    if (platforms.length > 0) {
      const capitalized = capitalizedWords(entry);
      const products = (removeTerms(entry, platforms.map((platform) => platform.term)).match(/[\p{L}\p{N}]+/gu) ?? []).filter(
        (word) => !MUST_USE_FILLER.test(word) && capitalized.has(word),
      );
      return !platforms.every((platform) => names(wordsOf(platform.name))) || !products.every((word) => names([word]));
    }
    return core.length === 0 || !names(core);
  });
  if (missing.length === 0) return undefined;
  const quoted = missing.map(quote).join(", ");
  return {
    id: "must-use-unplanned",
    field: "constraints.mustUse",
    severity: "important",
    question: `${quoted}: required by constraints.mustUse, but the plan does not settle on it. How should the website use or meet it?`,
    assumption: `Required by the client and not settled in the plan yet: ${quoted}. The role of each is confirmed with the client in the architecture workflow.`,
  };
}

/** The words of the entry that stand in it with a capital letter, not as its first word, normalized. */
function capitalizedWords(entry: string): Set<string> {
  return new Set((entry.match(/[\p{L}\p{N}]+/gu) ?? []).slice(1).filter((word) => /^\p{Lu}/u.test(word)).map(normalizeText));
}
