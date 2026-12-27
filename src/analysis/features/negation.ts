/**
 * Negations: how far "no", "without", "bez" or "nie" reaches in a clause, which capability it refuses, and what is left of
 * the text without it.
 */
import { anyTerm, cachedTerm, containsTerm, NEGATORS, normalizeText } from "../../knowledge/text.js";
import { CAPABILITIES } from "../../types.js";
import type { Capability } from "../../types.js";
import { BARE_BOOKING_VERBS, TABLE_BOOKING_TERMS } from "./booking.js";
import { DOWNLOAD_VERBS, matchCapabilities, MEMBERSHIP_TERMS, SIGN_UP_TERMS } from "./capabilities.js";
import { CAPABILITY_KEYWORDS } from "./keywords.js";
import { SUBSCRIPTION_TERMS } from "./payments.js";
import { BROWSE_SHOP, ORDERING_TERMS, SHOP_WORDS, SHOPPING_VERB } from "./selling.js";
import { FORM_TERMS, LIST_CONNECTORS, QUOTE_TERMS, SELL_VERBS } from "./words.js";

/**
 * Polish genitives of account and language wording ("Bez kont użytkowników", "Bez strefy klienta",
 * "Bez tłumaczeń"): "bez" and "brak" govern the genitive, so these forms name the capability in a
 * plain refusal (PLAIN_GROUPS). They are no positive keywords, and any other negation leaves them.
 */
export const GENITIVE_ACCOUNT_TERMS = [
  "kont",
  "panelu klienta",
  "strefy klienta",
  "portalu klienta",
  "profilu klienta",
  "profilu uzytkownika",
  "strefy pacjenta",
  "portalu pacjenta",
] as const;
export const GENITIVE_TRANSLATION_TERMS = ["tlumaczen"] as const;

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
 * words after a negator, so it must not try the keywords one by one. A refusal names its keyword in any meaning: were "No
 * management accounts" no refusal, the "accounts" left behind the "no" would be planned.
 */
const GROUP_PATTERNS = NEGATABLE_GROUPS.map(([group, terms]) => [group, anyTerm(terms, true)] as const);
/** The same for PLAIN_GROUPS, with the keywords themselves. */
const PLAIN_PATTERNS = PLAIN_GROUPS.map(([, terms]) => [anyTerm(terms), terms] as const);

function termGroups(text: string): ReadonlySet<string> {
  const normalized = normalizeText(text);
  return new Set(GROUP_PATTERNS.filter(([, pattern]) => pattern.test(normalized)).map(([group]) => group));
}

/** Any of the keywords where the words around it do not show another meaning. */
const IN_OWN_MEANING = anyTerm(NEGATABLE_GROUPS.flatMap(([, terms]) => terms));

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
/** At most this many words after a negator are negated. */
export const NEGATION_SCOPE = 5;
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
export const PURPOSE_MARKERS = new Set([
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
export function isFalseNegation(word: string, next: string): boolean {
  if (word === "no") return /^(?:shows?|more|code)$/.test(next);
  if (word === "nie") return next.startsWith("przegap");
  return false;
}
/** Trailing negation ("Online shop not needed", "Rezerwacje nie są potrzebne"). */
export const TRAILING_NEGATION = new RegExp(
  [
    "(?:^|\\s)(?:(?:is|are)\\s+)?",
    "(?:not\\s+(?:needed|required|necessary|wanted|planned)|unnecessary|niepotrzebn\\S*|zbedn\\S*",
    "|nie\\s+(?:jest|sa)\\s+(?:potrzebn|wymagan)\\S*|nie\\s+potrzebujemy|nie\\s+planujemy)(?=\\s|$)",
  ].join(""),
);
/** Clause boundaries in the raw feature text (a negation never crosses them). */
export const CLAUSE_BREAK = /[,;:.!?()[\]\n]|\s[-–—]\s/;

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

/** Most words of one item of a refused list that show what its keyword means. */
const ITEM_WORDS = 8;

/**
 * True when the item of a list that begins at `from` (at its connector, if it has one) names a keyword only in another
 * meaning: "late checkout", "golf cart hire". It is no function, neither a refused nor a wanted one.
 */
function namesOtherMeaning(words: readonly string[], from: number): boolean {
  const first = LIST_CONNECTORS.has(words[from] ?? "") ? from + 1 : from;
  let end = first;
  while (end < Math.min(words.length, first + ITEM_WORDS) && ![LIST_CONNECTORS, NEGATION_BREAKS, PURPOSE_MARKERS].some((set) => set.has(words[end] ?? "")))
    end++;
  const item = words.slice(first, end).join(" ");
  // Some meanings show only behind the connector, others only where the item begins the text.
  return termGroups(item).size > 0 && !(IN_OWN_MEANING.test(item) && IN_OWN_MEANING.test(words.slice(from, end).join(" ")));
}

/** Where the item of the list that `index` stands in begins, at its connector; -1 when there is none behind `after`. */
function itemConnector(words: readonly string[], index: number, after: number): number {
  for (let at = index; at > after; at--) if (LIST_CONNECTORS.has(words[at] ?? "")) return at;
  return -1;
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
      const connector = fresh ? itemConnector(words, index, wordingEnd) : -1;
      // "No payments or late checkout" refuses both: the hour of a hotel is no function that is wanted instead.
      if (fresh && connector !== index - 1 && !(connector >= 0 && namesOtherMeaning(words, connector))) {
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
    if (termGroups(words.slice(start, end).join(" ")).size > 0) return start - (namesForm(words, start, end) ? 1 : 0);
  }
  return -1;
}

/**
 * True when the word before a run of one word belongs to the same form: "formularz | kontaktowy", "contact | form". What is
 * left of a refused form would be planned as one.
 */
function namesForm(words: readonly string[], start: number, end: number): boolean {
  const [before = "", word = ""] = [words[start - 1], words[start]];
  if (end - start !== 1 || !termGroups(word).has("contact-form")) return false;
  return before.startsWith("formularz") || (/^forms?$/.test(word) && /^(?:contact|enquiry|inquiry)$/.test(before));
}

/**
 * Remove "X not needed" statements from a normalized clause: the shortest capability wording before
 * the phrase, plus earlier items joined by a list connector ("Logowanie i newsletter nie są
 * potrzebne"), so "Contact form where phone is not required" keeps its "contact".
 */
export function stripTrailingNegation(clause: string): {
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
export const TRANSACTION_VERBS = new Set([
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
export const POLISH_TRANSACTION_VERBS = new Set(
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
export function stripLeadingNegations(clause: string): {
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
      waivesRequirementOnly(wordsOfCapabilities({ words: words.slice(index + 1, end + 1), clause: words, start: index + 1 })) &&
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
export interface NegatedSpan {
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

/** True for wording that names whose translations are meant ("tłumaczeń bloga"), not a multilingual site. */
export function namesTranslationsOf(words: readonly string[]): boolean {
  const others = words.filter((word) => !containsTerm(word, GENITIVE_TRANSLATION_TERMS));
  return others.length < words.length && capabilityWords(others.join(" ")).size > 0;
}

/**
 * Words that may stand next to capability wording in a negation without narrowing it: "No online
 * shop", "Bez sklepu internetowego", "No customer login", "Nie potrzebujemy newslettera". Any other
 * word names a part or a qualifier of the capability ("No newsletter pop-ups", "No social login",
 * "No live chat bots", "No shop discounts"), which rules out only that part. A word that is generic
 * next to one capability only ("photos" with a gallery, not with downloads) belongs in that
 * capability's NEGATABLE_GROUPS entry instead.
 */
export const GENERIC_NEGATED_WORD =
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
export const PROVIDER_WORD =
  /^(?:google|stripe|payu|przelewy24|blik|matomo|plausible|umami|shopify|woocommerce|prestashop|magento)$/;

/** Indexes of the words of a normalized text that are capability wording (PLAIN_GROUPS). */
export function capabilityWords(text: string): ReadonlySet<number> {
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

/** The words of a negated span without the items that name a keyword in another meaning ("No newsletter or late checkout"), by index. */
function ownItems({ words, clause, start }: Omit<NegatedSpan, "manner">): ReadonlySet<number> {
  const own = new Set<number>();
  let other = false;
  for (const index of words.keys()) {
    if (index === 0 || LIST_CONNECTORS.has(words[index] ?? "")) other = namesOtherMeaning(clause, start + index);
    if (!other) own.add(index);
  }
  return own;
}

/** The words of a negated span that may name a capability: "late checkout" in "No newsletter or late checkout" names none. */
export function wordsOfCapabilities(span: Omit<NegatedSpan, "manner">): string[] {
  const own = ownItems(span);
  return span.words.filter((_, index) => own.has(index));
}

/**
 * True when every word of a negated span is capability wording (PLAIN_GROUPS), a list
 * connector, a need word or a generic word (GENERIC_NEGATED_WORD), and no complement after it
 * narrows it: the negation covers the capability itself, not a part or qualifier of it, a provider
 * (PROVIDER_WORD), or one place, day or audience ("No contact form on the home page", "No bookings on
 * Sundays", "No login for the public pages"). A time or an emphasis (NON_NARROWING_WORD) is no
 * narrowing. An item of the list that names a keyword in another meaning says nothing of the others.
 */
export function negatesWholeCapability(span: NegatedSpan, coveredWords: (text: string) => ReadonlySet<number>): boolean {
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
  const own = ownItems(span);
  return span.words.every(
    (word, index) =>
      !own.has(index) ||
      (covered.has(index) && !PROVIDER_WORD.test(word)) ||
      LIST_CONNECTORS.has(word) ||
      NEED_WORDS.has(word) ||
      GENERIC_NEGATED_WORD.test(word),
  );
}

/** Capabilities negated words name: a bare shop word is the shop, whose payments count only when named. */
export function spanCapabilities(span: string): ReadonlySet<Capability> {
  const groups = termGroups(span);
  const named = new Set(matchCapabilities(span));
  if (groups.has("e-commerce")) named.add("e-commerce");
  if (!groups.has("payments")) named.delete("payments");
  return named;
}
