/**
 * Plain refusals ("No blog", "Bez forum") of capabilities, pages and bespoke functions. prepareFeature takes the refusals
 * out of a feature before its capabilities are read.
 */
import { NOT_NEEDED_LEAD, refusedThing, topicNamed } from "../../knowledge/page-wording.js";
import { containsTerm, NEGATORS, normalizeText, remembered } from "../../knowledge/text.js";
import { wantedInAnother, withLanguagesWritten } from "../languages.js";
import {
  capabilityWords,
  CLAUSE_BREAK,
  GENERIC_NEGATED_WORD,
  GENITIVE_ACCOUNT_TERMS,
  GENITIVE_TRANSLATION_TERMS,
  isFalseNegation,
  namesTranslationsOf,
  NEGATION_SCOPE,
  POLISH_TRANSACTION_VERBS,
  PROVIDER_WORD,
  PURPOSE_MARKERS,
  spanCapabilities,
  stripLeadingNegations,
  stripTrailingNegation,
  TRAILING_NEGATION,
  TRANSACTION_VERBS,
} from "./negation.js";
import type { NegatedSpan } from "./negation.js";
import { CUSTOM_FUNCTIONALITY_TERMS } from "./pages.js";
import { nextWay, withoutOnSitePayment } from "./payment-on-site.js";
import { LIST_CONNECTOR, LIST_CONNECTORS } from "./words.js";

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
export const TRAILING_WORDS = new RegExp(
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
export const REFUSED_LOYALTY = new RegExp(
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
  /^(?:(?:you|we|customers|clients|users|visitors|guests|patients) )?(?:(?:do|does)(?: not|n['’]?t) need|(?:there is )?no need for) (?:an? )?((?:accounts?|registration|login) to ([a-z]+)(?: online| an? [a-z]+)*)$/;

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
    if (clause === "") continue;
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

/**
 * The text with one character for each run of white space, a line break where the run holds one. The expressions below read it so,
 * and none of them has to try a long run of spaces in every way it can be shared out.
 */
const squeezed = (text: string): string => text.replace(/\s+/g, (run) => (run.includes("\n") ? "\n" : " "));
/**
 * "We don't want a blog, only a newsletter": a refusal with what is wanted in its place, which says the same as "No blog, only a
 * newsletter". "Only for members" and "only if ..." limit the refusal instead, and so does an adjective ("We don't need a fancy
 * booking tool, just a calendar"): the thing has to be refused plainly (see plainlyRefused).
 */
const REFUSED_FOR_ANOTHER =
  /^\s?(?:please\s)?(?:we|i)\s(?:do\snot|don['’]?t)\s(?:want|need)\s(?:(?:an?|the|any|our)\s)?([^\s,;:.()][^,;:.()\n]{0,59}?)(?=(?:[,;]|\s[-–—])\s?(?:but\s)?(?:only|just)\s(?!(?:for|to|if|when|where|on|in|at|with)\s))/iu;
/** "No need for a shop", whatever follows but a limit: "No need for a shop, we sell at markets". */
const NO_NEED =
  /^\s?(?:there\sis\s)?no\sneed\s(?:for|of)\s(?:(?:an?|the|any|our)\s)?([^\s,;:.!()][^,;:.!()\n]{0,59}?)(?=\s?(?:$|[;.!(\n])|\s?,\s?(?!(?:only|just)\s(?:for|to|if|when|where|on|in|at|with)\s)|\s(?:[-–—]|yet|but|as|because|since)\s)/iu;
/** The end of such a clause, or a word that dates it or goes on from it: "We don't sell online courses" is another matter. */
const CLAUSE_ENDS =
  "(?=\\s?(?:$|[,;:.!(\\n])|\\s(?:[-–—]\\s|(?:yet|now|currently|any\\s?more|at\\sthe\\smoment|for\\snow|right\\snow|but|and|because|as|so|only|just|jeszcze|teraz|obecnie|na\\srazie|ale|lecz|tylko|bo|i)(?!\\p{L})))";
/** Refusals of a shop that name none: "We don't sell online, only in the shop", "Nie sprzedajemy przez internet". */
const SELLS_NOTHING_ONLINE = new RegExp(`^\\s?(?:(?:we|i)\\s(?:do\\snot|don['’]?t)\\ssell\\sonline|(?:there\\s(?:are|will\\sbe)\\s)?no\\s(?:online\\ssales?|sales?\\sonline))${CLAUSE_ENDS}`, "iu");
const NIE_SPRZEDAJE = new RegExp(`^\\s?nie\\s(?:sprzedaj(?:emy|ę)|prowadz(?:imy|ę)\\ssprzedaży)\\s(?:online|internetowej|przez\\sinternet|w\\sinternecie)${CLAUSE_ENDS}`, "iu");
/** Ends the list behind "Not needed:". */
const LIST_ENDS = /[.;!?(\n]|\s[-–—]\s|(?:\s?,\s?|\s)(?:but|only|just|ale|lecz|tylko|za\sto|we\s(?:want|need)|chcemy)\s/iu;
/** Not the "and" of "terms and conditions" or "delivery and returns". */
const LIST_JOINS = /\s?,\s?(?:(?:and|or|i|oraz|lub|ani)\s)?|(?<!(?:^|[\s,])(?:terms|delivery|shipping|questions|dostawa|zwroty|pytania))\s(?:and|or|i|oraz|lub|ani)\s/iu;
/** "Not needed: shop, blog" refuses each of the things, as "No shop, no blog" does. */
function refuseEach(feature: string): string {
  const lead = NOT_NEEDED_LEAD.exec(feature)?.[0];
  if (lead === undefined) return feature;
  const rest = feature.slice(lead.length);
  const end = rest.search(LIST_ENDS);
  const listed = end < 0 ? rest : rest.slice(0, end);
  return `No ${listed.split(LIST_JOINS).filter(Boolean).join(", no ")}${rest.slice(listed.length)}`;
}
/** "FAQ instead of a contact form" wants the FAQ and refuses the form. */
const IN_PLACE_OF = /^(.*?\S)\s(instead\sof|rather\sthan|zamiast)\s(?:(?:an?|the|any|our)\s)?([^\s,;:.!()][^,;:.!()\n]{0,59}?)(?=\s?(?:$|[,;:.!()\n])|\s[-–—]\s)/iu;
/** The same the other way round: "Instead of a shop, a catalogue". */
const IN_PLACE_FIRST = /^\s?(instead\sof|rather\sthan|zamiast)\s(?:(?:an?|the|any|our)\s)?([^\s,;:.!()][^,;:.!()\n]{0,59}?)\s?,\s?/iu;
/** What people do instead of something else, and no function of the site. */
const ACTIVITY = /^(?:buying|purchas(?:e|ing)|ordering|paying|booking|kupn[ao]|kupowania|zakupu|zamawiania|placenia|rezerwowania)$/;
/** Nothing on a site has a longer name, and each word more would read a long clause once more. */
const MAX_REFUSED_WORDS = 40;
/** What a clause refuses, in the words of the client ("Contact form" of "Contact form not required"). */
function refusedAsWritten(clause: string): string | undefined {
  const thing = refusedThing(clause);
  if (thing === undefined || thing === "") return undefined;
  const words = clause.trim().split(/\s+/);
  const length = thing.split(" ").length;
  if (length > MAX_REFUSED_WORDS) return undefined;
  return words.map((_, at) => words.slice(at, at + length).join(" ")).find((part) => normalizeText(part) === thing);
}
/** The end of a wish that only says how much it is wanted ("..., but nice to have"): a remark on the thing before it, and no thing itself. */
const HOW_MUCH_WANTED =
  /(?:\s?[,;:(]\s?(?:(?:but|although|though|ale|lecz|choć)\s)?|\s[-–—]\s|\s(?:but|although|though|ale|lecz|choć)\s)(?:(?:it\s)?(?:is|are|would\sbe|jest|są|byłoby|byłby|byłaby)\s)?(?:(?:a\s)?nice[\s-]to[\s-]have|optional|welcome|mile\swidzian\p{L}*|opcjonaln\p{L}*)\s?\)?[\s.!]*$/iu;
/** The same where it takes back what stands before it. */
const TAKES_BACK = /^[\s,;:(–—-]*(?:but|although|though|ale|lecz|choć)\s/iu;
/** A single thing that only is not required (in one of the groups), so that a remark of this kind takes it back without a "but" as well. */
const NOT_REQUIRED =
  /^(?:(?:not\s(?:required|needed|necessary)|unnecessary|nie\s?(?:(?:jest|są)\s)?(?:wymagan|potrzebn|konieczn)\p{L}*)(?:\s?:\s?|\s[-–—]\s)(.+)|(.*?[^\s,:(–—-])(?:\s?[,:(]\s?|\s[-–—]\s|\s)(?:(?:(?:is|are)\s)?not|isn['’]?t|aren['’]?t|nie(?:\s(?:jest|są))?)\s(?:required|needed|necessary|wymagan\p{L}*|potrzebn\p{L}*|konieczn\p{L}*)|(.*?[^\s,:(–—-])(?:\s?[,:(]\s?|\s[-–—]\s|\s)(?:(?:is|are|jest|są)\s)?(?:unnecessary|niepotrzebn\p{L}*|niewymagan\p{L}*|niekonieczn\p{L}*))$/iu;
const notRequired = (clause: string): string | undefined => NOT_REQUIRED.exec(clause)?.slice(1).find((part) => part !== undefined)?.trim();
/** A mark inside of what is not required stands between two things ("Online booking / payment not required"); one at its end does not ("Live chat: not needed"). */
const TWO_THINGS = /[,;:.!?()\n/|&+]|\s[-–—]\s/u;
/** What is no second thing: "Menu (PDF)". */
const CODE_BEHIND = /\s\(\p{Lu}{2,4}\)$/u;
const END_MARKS = /(?<![\s,;:(–—-])[\s,;:(–—-]+$/u;
/** Begins with a refusal or a sentence of its own, or sets one thing against another: "FAQ but blog". */
const SETS_AGAINST = /^(?:no|not|without|bez|brak|nie|we|i) | (?:but|although|though|unless|if|when|ale|lecz|choc|chociaz|chyba|jesli|jezeli|gdy|a) /;
/** Words that join two things, and not a thing to its detail ("of", "for", "about"). */
const JOINS_TWO = /^(?:and|or|nor|plus|with|without|as|so|while|because|even|where|which|whose|that|whether|i|oraz|lub|albo|z|ze|bez|bo|gdzie|ktor[a-z]*)$/;
const namesPart = (words: readonly string[]): boolean => topicNamed(words.join(" ")) !== undefined || isPlainFunction(words);
/**
 * Whether a refusal that is taken back brings back nothing but the one thing that stands before it, whatever detail that has ("Photo
 * gallery of our projects"). It does not where the refusal as it stands leaves another function or page that is wanted ("Shop where
 * registration", "FAQ and blog"), or where the thing is two functions ("Blog and newsletter"): there it is read as it stands.
 */
function isOneThing(thing: string): boolean {
  const name = normalizeText(thing);
  if (TWO_THINGS.test(thing.replace(CODE_BEHIND, "")) || SETS_AGAINST.test(name)) return false;
  const all = spanCapabilities(name);
  if (all.size === 0) return true;
  const { text, negated, spans } = stripTrailingNegation(`${name} not required`, true);
  if (!negated) return false;
  const refused = spanCapabilities(spans.flatMap(({ words }) => words).join(" "));
  const left = stripLeadingNegations(text).text;
  if ([...spanCapabilities(left)].some((capability) => !refused.has(capability))) return false;
  const words = left.split(" ");
  const joined = words.findIndex((word, at) => at > 0 && JOINS_TWO.test(word));
  if (joined > 0 && (namesPart(words.slice(0, joined)) || namesPart(words.slice(0, joined - 1)))) return false;
  const [first, ...others] = name.split(LIST_CONNECTOR).map((part) => spanCapabilities(part.trim())).filter(({ size }) => size > 0);
  return others.every((other) => [...other].every((capability) => first?.has(capability)));
}
const namesFunctionIn = (text: string): boolean => spanCapabilities(normalizeText(text)).size > 0;
const isKnown = (thing: string): boolean => namesFunctionIn(thing) || topicNamed(thing) !== undefined;
/**
 * A wish without such an end. A refusal that is the whole of it and is taken back is none: "Contact form not required, but nice to
 * have" wants the form, and so does "Contact form not required, nice to have". Any other one stays ("No contact form, nice to have",
 * "Online booking, no payments, nice to have", "No pets - welcome"). A remark that takes back is about its own sentence
 * only: "We want an online shop. Blog not required, but nice to have" wants both.
 */
export function withoutHowMuch(feature: string): string {
  const { before, lead, thing } = takenBack(feature);
  // Behind another sentence only what a site can have, and only beside a function: a wish is planned as its functions or as one page, so
  // "Services. Online booking not required, but nice to have" stays the page, and the booking is asked about (welcomeThings).
  const comesBack = thing !== undefined && isOneThing(thing) && (lead === "" || (namesFunctionIn(lead) && isKnown(thing)));
  return comesBack ? `${lead}${thing}` : `${before}${/\([^()]*$/.test(before) && /\)[\s.!]*$/.test(feature) ? ")" : ""}`;
}
/** A clause that a refusal is alone in. Behind a full stop it is a wish of its own; behind a colon or in brackets it may be a detail of what stands before it. */
const CLAUSE_STARTS = /([.!?]\s|\n)|:[^\S\n]|\(/gu;
function ownClause(text: string): { lead: string; own: string; isBehindStop: boolean } | undefined {
  const start = [...text.matchAll(CLAUSE_STARTS)].filter(({ 0: mark, index }) => index + mark.length < text.length).at(-1);
  if (start === undefined) return undefined;
  const lead = text.slice(0, start.index + start[0].length);
  const own = text.slice(lead.length);
  return /[()\n]/.test(own) ? undefined : { lead, own, isBehindStop: start[1] !== undefined };
}
/** A wish without the remark at its end, and what the clause before it says is not required and the remark takes back. */
function takenBack(feature: string): { before: string; lead: string; thing?: string; detail?: string } {
  const text = squeezed(feature);
  const end = HOW_MUCH_WANTED.exec(text)?.index;
  if (end === undefined || end === 0) return { before: feature, lead: "" };
  const before = text.slice(0, end);
  const takesBack = TAKES_BACK.test(text.slice(end));
  const clause = takesBack ? ownClause(before) : undefined;
  const alone = clause === undefined ? undefined : notRequired(clause.own.trim())?.replace(END_MARKS, "");
  if (clause?.isBehindStop === true && alone !== undefined) return { before, lead: clause.lead, thing: alone };
  const thing = ((takesBack ? refusedAsWritten(before) : undefined) ?? notRequired(before.trim()))?.replace(END_MARKS, "");
  return { before, lead: "", ...(thing !== undefined && { thing }), ...(alone !== undefined && { detail: alone }) };
}
const BEFORE_DETAIL = /(?<![\s.!?:(])[\s.!?:(]+$/u;
/** Between the things of a list. What a thing goes with may be a function of its own as well: "Event calendar with ticket sales". */
const BETWEEN_THINGS = /\s?[,;/&+]\s?(?:(?:and|or|i|oraz|lub)\s)?|\s(?:and|or|nor|plus|with|i|oraz|lub|albo|z|ze)\s/iu;
const ARTICLES = /(^|[,;/&+]\s?|\s(?:and|or|plus|with)\s)an?\s/giu;
/** What is no list: a detail of the thing, or a sentence about it ("Shop where registration"). */
const TELLS_MORE = /[:.!?()\n|]|\s[-–—]\s|\s(?:where|which|whose|that|whether|as|so|while|because|even|gdzie|bo|kt[oó]r\p{L}*)\s/iu;
/**
 * What is not required and welcome all the same, where it is several things ("FAQ and blog not required, but nice to have") or stands
 * behind another one ("Online shop (newsletter not required, but nice to have)"). Read as it stands, the
 * refusal takes some or all of them out of the plan (see isOneThing), so whoever makes the plan has to ask about those. `first`: what
 * the wish begins with, the name of a page where one is planned for it.
 */
export function welcomeThings(feature: string): { first: string; things: string[] } | undefined {
  const { before, lead, thing: said, detail } = takenBack(feature);
  const thing = detail ?? said;
  // The English article is no Polish "a" ("Online shop, a blog").
  if (thing === undefined || TELLS_MORE.test(thing) || SETS_AGAINST.test(normalizeText(thing.replace(ARTICLES, "$1")))) return undefined;
  const things = thing.split(BETWEEN_THINGS).map((one) => one.replace(ARTICLES, "$1").trim()).filter((one) => one !== "");
  const [first = ""] = things;
  if (detail !== undefined) return { first: before.slice(0, before.lastIndexOf(detail)).replace(BEFORE_DETAIL, ""), things };
  return things.length > 1 || (lead !== "" && !namesFunctionIn(lead) && isKnown(thing)) ? { first: lead.replace(BEFORE_DETAIL, "") || first, things } : undefined;
}
export const saysNotRequired = (wording: string): boolean => notRequired(wording) !== undefined;
/** "No blog in Polish, only in English" wants the blog, in English: "blog, only in English". */
function wantedInOneLanguage(feature: string): string {
  if (!NEGATED_START.test(feature)) return feature;
  const found = wantedInAnother(feature);
  const thing = found === undefined || /[,;:]/.test(found.wording) ? undefined : refusedAsWritten(found.wording);
  return found === undefined || thing === undefined ? feature : `${thing}${found.stated}`;
}
const NEGATED_START = /^\s*(?:please|prosimy|we|i|no|not|without|bez|brak|nie|don['’]?t)\s/iu;

/**
 * A feature with its refusals in the one form that the rules read: "No ...", or "bez ..." behind something wanted. A thing that is
 * no function of a site stays as it is said ("Leasing zamiast kupna", "Renting instead of buying").
 */
export function restated(feature: string, isPlain: IsPlain = isPlainCapability): string {
  const isRefused = (thing: string): boolean => plainlyRefused(normalizeText(thing).split(" "), isPlain) !== undefined;
  const instead = (whole: string, thing: string): string => (isRefused(thing) ? `No ${thing}` : whole);
  return refuseEach(wantedInOneLanguage(withoutHowMuch(squeezed(feature))))
    .replace(SELLS_NOTHING_ONLINE, "No online shop")
    .replace(NIE_SPRZEDAJE, "Bez sklepu internetowego")
    .replace(REFUSED_FOR_ANOTHER, instead)
    .replace(NO_NEED, instead)
    .replace(IN_PLACE_FIRST, (whole, lead: string, thing: string) => (!isRefused(thing) ? whole : /^zamiast$/iu.test(lead) ? `Bez ${thing}, tylko ` : `No ${thing}, just `))
    .replace(IN_PLACE_OF, (whole, wanted: string, lead: string, thing: string) =>
      !ACTIVITY.test(normalizeText(thing)) && isRefused(thing) ? `${wanted}, ${/^zamiast$/iu.test(lead) ? "bez" : "no"} ${thing}` : whole,
    );
}

export interface PreparedFeature {
  /** The feature with its refusals in one form (restated). */
  said: string;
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

/**
 * Prepare a feature for keyword matching, per clause (split at punctuation and dashes): normalize,
 * join "e book" into "ebook" (not the "book" of booking), drop payment-on-site wording, reduce a
 * refusal stated plainly in a sentence ("We don't want a blog", see plainRefusal) and drop
 * negated capability wording — the same idea as stripNegatedModernization in classify.ts, but
 * per keyword occurrence, so "Bez płatności online - płatność na miejscu" and "No user accounts"
 * take no capability while "No-show deposits" and "Rezerwacja online bez logowania" keep theirs.
 */
export function prepareFeature(feature: string): PreparedFeature {
  let negated = false;
  let onSitePayment = false;
  const besidePayment: string[] = [];
  const clauses: string[] = [];
  // Per clause: does the raw clause hold a hyphenated "no-" compound (see negatesWholeClause)?
  const hyphenated: boolean[] = [];
  const spans: NegatedSpan[][] = [];
  const isPlain = remembered(isPlainCapability);
  const said = restated(withLanguagesWritten(feature), isPlain);
  const raws = said.split(CLAUSE_BREAK);
  const folded = raws.map((raw) => normalizeText(raw).replace(/(?<![a-z0-9])e book/g, "ebook"));
  const normalized = folded.map((clause, index) => {
    const { text, found } = withoutOnSitePayment(clause, nextWay(folded, index + 1));
    onSitePayment ||= found;
    // What is left of the payment's own item ("Płatność w sekretariacie [szkoły]") belongs to it.
    const items = text.split(LIST_CONNECTOR).map((item) => item.trim());
    if (!found || items.length > 1) besidePayment.push(...items);
    return text;
  });
  repeatRefusals(normalized, said.match(new RegExp(CLAUSE_BREAK, "g")) ?? [], isPlain);
  // A refusal in a sentence is plain only when the feature does nothing but refuse: what stands beside it is
  // wanted ("Loyalty cards, we don't want an app") or limits it ("..., only for doctors", "..., members do").
  const refusals =
    normalized.length > MAX_REFUSED_ITEMS ? [] : normalized.map((clause) => waivedAccount(clause) ?? plainRefusal(clause, isPlain));
  const plain = refusals.some(Boolean) && normalized.every(
    (clause, index) => clause === "" || refusals[index] !== undefined || TRAILING_WORDS.test(clause) || refusesFurther(clause, isPlain),
  );
  // One clause, or one and its refusal ("Contact form - not needed"); "/" stands between two things ("Contact / form").
  const [, second = "", ...more] = normalized.filter((clause) => clause !== "");
  const alone = !feature.includes("/") && more.length === 0 && (second === "" || TRAILING_NEGATION.exec(second)?.index === 0);
  for (const [index, raw] of raws.entries()) {
    let compound = HYPHENATED_NEGATOR.test(raw);
    const refused = plain ? refusals[index] : undefined;
    let clause = refused?.text ?? normalized[index] ?? "";
    // Nothing stands between two marks beside each other: a row of a thousand commas is read at once.
    if (clause === "" && refused === undefined) {
      clauses.push("");
      hyphenated.push(compound);
      spans.push([]);
      continue;
    }
    // A clause that is only "not needed" ("Rezerwacje online - niepotrzebne") negates the previous
    // one (whose own negations are taken again with it).
    if (clauses.length > 0 && (clauses.at(-1)?.length ?? 0) < 300 && TRAILING_NEGATION.exec(clause)?.index === 0) {
      clause = `${clauses.pop() ?? ""} ${clause}`;
      compound = hyphenated.pop() ?? false;
      spans.pop();
    }
    const trailing = stripTrailingNegation(clause, alone);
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
    said,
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
