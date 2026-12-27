import type { ProjectBrief } from "../brief/schema.js";
import { platformsIn } from "../knowledge/platforms.js";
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
import {
  excludedCapabilities,
  languageClauses,
  namesPageFunction,
  normalizeFeatures,
  refusedGenitive,
  siteLanguages,
  STANDARD_PAGE_TERMS,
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
  return [...new Set([...normalizeFeatures([text]).flatMap((feature) => feature.capabilities), ...prose])];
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
/** A complement: the list after it may name what the capability is for ("Booking for doctors and trainers"). */
const COMPLEMENT = /(?<![a-z0-9])(?:for|with|of|by|to|from|in|on|at|per|via|about|search|dla|do|z|ze|na|w|we|od|po|przy|przez|wedlug)(?![a-z0-9])/;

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
    else if (COMPLEMENT.test(text) || /:|\s[-–—]\s/.test(segment)) complement = true;
  }
  return parts;
}
/**
 * Gap for the pages and bespoke functions that a feature names next to a capability (NX-AUD-083): such a
 * feature is delivered by the workflows of its capabilities, which build neither. Parts that another feature
 * asks for are planned there.
 */
export function featurePartsGap(features: readonly NormalizedFeature[]): RequirementGap | undefined {
  const plannedPages = features
    .filter((feature) => feature.standardPage)
    .flatMap((feature) => [feature.source, ...feature.source.split(PART_SEPARATOR)].map(pageKey));
  const planned = features.filter((feature) => feature.custom).map((feature) => normalizeText(feature.source));
  const isPlanned = (part: string): boolean => {
    const text = normalizeText(part);
    const key = pageKey(part);
    if (key !== "" && plannedPages.some((page) => page === key || page.startsWith(`${key} `))) return true;
    // A function only: "offer" is a page, though "Offer comparison tool" is planned.
    if (namesPageFunction(text) && planned.some((source) => source.includes(text))) return true;
    return FUNCTION_NAMES.some((pattern) => {
      const name = pattern.exec(text)?.[0];
      if (name === undefined) return false;
      const words = qualifiers(text, name);
      return planned.some((source) => {
        const other = pattern.exec(source)?.[0];
        if (pattern === AGE_CHECK && other !== undefined) return true;
        if (other?.slice(0, 8) !== name.slice(0, 8)) return false;
        const others = qualifiers(source, other);
        // "Mortgage calculator" and "Fuel calculator" are two; a bare "calculator" may be either.
        return words.length === 0 || others.length === 0 || words.some((word) => others.includes(word));
      });
    });
  };
  const found = features
    .filter((feature) => feature.capabilities.length > 0)
    .map((feature) => {
      const parts = [...pageParts(feature), ...functionParts(feature)].map((part) => part.trim().replace(/^(?:an?|the)\s+/i, ""));
      return { source: feature.source, parts: [...new Set(parts)].filter((part) => !isPlanned(part)) };
    })
    .filter(({ parts }) => parts.length > 0);
  if (found.length === 0) return undefined;
  const parts = list(found.flatMap((entry) => entry.parts.map(quote)), ", ");
  return {
    id: "feature-parts-unplanned",
    field: "features",
    severity: "important",
    question: `${list(found.map((entry) => `${quote(entry.source)} also names ${list(entry.parts.map(quote), ", ")}`))}, which no planned workflow builds: should it be built as a feature of its own?`,
    assumption: `The plan does not include ${parts}: only the other part of the feature is planned. If it is wanted, it is listed as a separate feature and the plan is made again.`,
  };
}

/** A usual name of a page and nothing else: "FAQ", "Nasz zespół", "Opening hours". */
const USUAL_PAGE = new RegExp(`^(?:${STANDARD_PAGE_TERMS.map((term) => (term.endsWith("*") ? term : `${term}s?`).replaceAll("*", "[a-z0-9]*")).join("|")}|contact|kontakt)$`);
const isUsualPage = (source: string): boolean =>
  source.split(LIST_SEPARATOR).map((part) => normalizeText(part).replace(/[.!]+$/, "")).every((part) => PAGE_NAME.test(part) || USUAL_PAGE.test(part));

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
    asksFor: ({ source, excluded }) => !excluded && speaksOf(source, LOGIN_WORDS),
    name: "user accounts",
    mayMean: "visitors log in: do they need an account on the website for it?",
    assumption: (features) =>
      `Nobody logs in on the website for ${features}: it is open to every visitor. If the client wants a login there, that is written into the features and the plan is made again.`,
  },
];

/**
 * True for a feature read as refused that says more than the refusal: "Zapłać rachunek bez logowania" and "Order without
 * online payment" say how a thing is done. A plain refusal leaves nothing, or behind its first word one word of the
 * refused thing ("Bez sklepu internetowego", "We do not want an online shop").
 */
function saysMoreThanRefusal({ source, excluded }: NormalizedFeature): boolean {
  if (excluded !== true) return false;
  const [first = ""] = normalizeText(source).split(" ");
  const left = withoutRefusedWords(source).replace(/^we(?: do)?(?: |$)/, "").trim();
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
      question: `Does any of these also ask for something, such as a function that needs no login: ${quoted(refused)}?`,
      assumption:
        `Read as refused, with nothing built for them: ${quoted(refused)}.` +
        " If one of them asks for something as well, the client says what, it is written into the features and the plan is made again.",
    });
  }

  const pages = features.filter(
    (feature) => feature.standardPage && !named.has(feature) && siteLanguages([feature]).length === 0 && !isUsualPage(feature.source),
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
  ...["server-need", "payment-unplanned", "accounts-unplanned", "refused-features", "feature-parts-unplanned", "capability-conflict", "content-pages"],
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
