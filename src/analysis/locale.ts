import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, NormalizedFeature } from "../types.js";
import { isLoan, isRare, languageSigns, likelihood, type LanguageSign } from "../knowledge/language-signs.js";
import { regionLanguages } from "../knowledge/regions.js";
import { containsTerm, normalizeText } from "../knowledge/text.js";
import { clausesOf, languageClauses, normalizeFeatures, siteLanguages } from "./features.js";
import { openLanguageWishes, REFUSES_LANGUAGE, wantedLanguages, withoutReplaced } from "./language-wishes.js";
import { COUNTRY_CODES, isTranslatingTrade, LANGUAGE_NAMES, languageCodes, listsWorkingLanguages, namesSiteOfPeople, NUMBERED_LANGUAGE, saysTranslator, tagOf, versionCode } from "./languages.js";

/** The free text of the brief beside its purpose, for its language. Names stand apart: they say little about it. */
function briefTexts({ project, business, goals, audience, features, constraints, notes }: ProjectBrief): { texts: string[]; names: string[] } {
  const given = (...texts: (string | undefined)[]): string[] => texts.filter((text) => text !== undefined);
  return {
    texts: given(
      business?.industry,
      business?.brandContext,
      goals.primaryOutcome,
      ...(goals.kpis ?? []),
      audience.primary,
      ...features,
      constraints?.hosting,
      ...(constraints?.mustUse ?? []),
      notes,
    ),
    names: given(project.name, business?.name),
  };
}

/** The purpose says what the site is and stands in every brief, so its words count this often. */
const PURPOSE_WEIGHT = 3;
/** The part of the strongest language that the words of another one alone reach when the brief may as well be in that one. */
const RIVAL = 0.5;
/** The part that two languages with the same words reach together, such as Croatian and Serbian. */
const ALIKE = 0.9;
/** So many words of the wishes alone show that they are in another language than the rest. */
const LEAST_WISHED = 2;

type Evidence = Pick<LanguageSign, "word" | "languages" | "shape"> & { times: number };

/** The words of a brief that tell its language, each once. */
function evidenceOf(texts: readonly string[], purpose: string | undefined, names: boolean): Evidence[] {
  const words = new Map<string, Evidence>();
  const add = (text: string, times: number): void => {
    for (const { word, languages, name, shape } of languageSigns(text)) if (names || !name) words.set(word, { word, languages, shape, times: Math.max(times, words.get(word)?.times ?? 0) });
  };
  if (purpose !== undefined) add(purpose, PURPOSE_WEIGHT);
  for (const text of texts) add(text, 1);
  return [...words.values()];
}

/**
 * How much words speak for each language, the most first; one that several languages have counts for each in part. Where the words
 * are the same ones, something else decides, and never the alphabet: `near` are the languages that are at hand (those of the
 * audience, or that of the whole brief), then the `names` in the brief, then how likely a brief is in a language at all.
 */
function weigh(words: readonly Evidence[], { near = [], names = [] }: { near?: readonly string[]; names?: readonly Evidence[] } = {}): [language: string, weight: number][] {
  const sum = (all: readonly Evidence[]): Map<string, number> => {
    const weights = new Map<string, number>();
    for (const { languages, times } of all) for (const language of languages) weights.set(language, (weights.get(language) ?? 0) + times / languages.length);
    return new Map([...weights].map(([language, weight]) => [language, Math.round(weight * 1e6) / 1e6]));
  };
  const weights = sum(words);
  // Japanese is never written in Chinese characters alone.
  if (!words.some(({ languages }) => languages.join() === "ja")) weights.delete("ja");
  for (const language of [...weights.keys()]) {
    if (isRare(language) && !near.includes(language) && !words.some(({ languages }) => languages.includes(language) && languages.every(isRare))) weights.delete(language);
  }
  const named = sum(names);
  const sorted = [...weights].sort(
    ([one, less], [other, more]) => more - less || (named.get(other) ?? 0) - (named.get(one) ?? 0) || likelihood(one) - likelihood(other) || one.localeCompare(other, "en"),
  );
  const most = sorted[0]?.[1] ?? 0;
  const first = sorted.find(([language, weight]) => near.includes(language) && weight >= ALIKE * most);
  return first === undefined ? sorted : [first, ...sorted.filter((entry) => entry !== first)];
}

/** Words that hold an English sentence together: with one of them the purpose is more than the name of a trade ("Website for our wine bar"). */
const JOINS_ENGLISH = /(?<![a-z])(?:the|a|an|and|with|our|your|for|from|of|to|in|that|which|where|we|is|are|by|on|at)(?![a-z])/;
/**
 * The other language that the `texts` beside an English purpose are in: no word there is English alone, and some are in that one.
 * `sure`: the goal or the audience has such words, or more than one text ("Crème brûlée" alone is a dish), and the purpose is only the
 * name of a trade, which clients of every language give in English ("Office cleaning", "Wine bar"). It weighs as much as three other
 * words, and must not outvote what the client wrote.
 */
function besidePurpose({ project: { purpose }, goals, audience }: ProjectBrief, texts: readonly string[]): { language: string; sure: boolean } | undefined {
  const rest = evidenceOf(texts, undefined, false);
  if (rest.some(({ languages }) => languages.join() === "en")) return undefined;
  const isOwn = ({ word, languages }: Evidence): boolean => !languages.includes("en") && !isLoan(word);
  const [[language] = [undefined]] = weigh(rest.filter(isOwn));
  if (language === undefined) return undefined;
  const spoken = texts.filter((text) => evidenceOf([text], undefined, false).some((word) => isOwn(word) && word.languages.includes(language)));
  const told = spoken.includes(goals.primaryOutcome) || spoken.includes(audience.primary);
  return { language, sure: (told || spoken.length > 1) && !JOINS_ENGLISH.test(normalizeText(purpose)) };
}
/** Words that both languages have, in an order that only English has: "Local clients", "IT services". */
const ENGLISH_ORDER = /(?<![a-z])(?:local (?:clients|contacts|patients|services|associations)|(?:it|photo|video) (?:services|clients))(?![a-z])/;

interface BriefLanguage {
  language: string | undefined;
  /** The languages that nearly as much speaks for, as in a brief in two languages, or that have the same words. */
  rivals: string[];
  /** The one word that all of it rests on. */
  only?: string;
}
/**
 * The language that a brief is written in: that of most of its words, the purpose before all. Names ("a bakery in Kraków") count
 * only where nothing else tells one, or the words are those of several languages. No language when no word of the brief is known.
 * An English name of a trade in the purpose does not make English of a brief that is otherwise in another language (besidePurpose).
 */
export function briefLanguage(brief: ProjectBrief): BriefLanguage {
  const { texts, names } = briefTexts(brief);
  const { purpose } = brief.project;
  const near = audienceLanguages(brief);
  const plain = evidenceOf(texts, purpose, false);
  const named = evidenceOf([...names, ...texts], purpose, true);
  const all = weigh(plain).length > 0 ? plain : named;
  const [first] = weigh(all, { near, names: named })[0] ?? [];
  const other = besidePurpose(brief, texts);
  const beside = first === "en" || first === other?.language ? other : undefined;
  // The rest decides then, without the words that the purpose has in English.
  const words = beside?.sure !== true ? all : all.filter(({ languages, times }) => times === 1 || !languages.includes("en"));
  const [[language, most] = [undefined, 0], ...others] = weigh(words, { near, names: named });
  if (language === undefined) return { language, rivals: [] };
  const speak = (other: string, among: readonly Evidence[] = words): Evidence[] => among.filter(({ languages }) => languages.includes(other));
  // The audience settles it between languages with the same words, and an ending that both have proves neither. Most briefs are
  // in Polish or English, so there a language needs a word of its own beside the shared ones ("Restaurant site").
  const alike = near.includes(language)
    ? []
    : others.filter(([other, weight]) => weight >= ALIKE * most && speak(other).some(({ shape, languages }) => !shape && (isThird(language) || !languages.includes(language))));
  // English that rests on words which another language has as well, every one of them, may be that one ("Service client", "Hotel met
  // restaurant"). One such word alone is `only`.
  const english = language === "en" && !near.includes(language) ? speak(language) : [];
  const instead = english.length > 1 && ![purpose, ...texts].some((text) => ENGLISH_ORDER.test(normalizeText(text))) ? others.filter(([other]) => english.every(({ languages }) => languages.includes(other))).slice(0, 1) : [];
  const against = words.filter(({ languages }) => !languages.includes(language));
  // English takes words from everywhere: one word of a third language proves nothing beside a word that only English has.
  const [single, ...further] = speak(language);
  if (isThird(language) && single !== undefined && further.length === 0 && isPlainWord(single.word) && !near.includes(language) && words.some(({ languages }) => languages.join() === "en")) {
    return { language: "en", rivals: [language] };
  }
  // One word that more languages share is a loan word or a slip.
  const apart = weigh(against).filter(([other, weight]) => weight > RIVAL * most && (speak(other, against).length > 1 || speak(other, against).some(({ languages, shape }) => languages.length === 1 && !shape)));
  // The wishes become titles, so another language of theirs counts, however long the rest of the brief is.
  const [[wished, much] = [language, 0], [, next] = ["", 0]] = weigh(evidenceOf(brief.features, undefined, false), { near: [language] });
  const wishes = wished !== language && much >= LEAST_WISHED && much > 2 * next ? [wished] : [];
  // Of the languages of one sentence only the first is meant: Ukrainian brings Belarusian along.
  const rivals = [...new Set([...alike.map(([other]) => other), ...instead.map(([other]) => other), ...apart.slice(0, 1).map(([other]) => other), ...wishes, ...(beside !== undefined && beside.language !== language ? [beside.language] : [])])];
  const [sign, ...more] = speak(language);
  // A script of one language proves it, and there a whole sentence may be one "word".
  const thin = sign !== undefined && more.length === 0 && !near.includes(language) && /\p{Script=Latin}|\p{Script=Cyrillic}/u.test(sign.word);
  return { language, rivals, ...(thin && { only: sign.word }) };
}

/** Whether a word has no letter or script that tells its language: only the table of words knows it. */
const isPlainWord = (word: string): boolean => /^[a-z]+$/.test(word);
const isThird = (language: string | undefined): language is string => language !== undefined && language !== "pl" && language !== "en";
/**
 * The language other than Polish and English that wishes planned as bespoke are in: that of the wishes where their words show one,
 * else that of the brief, as one word such as "Panier" shows nothing by itself. Undefined where all of them are Polish or English.
 */
export function wishesLanguage(brief: ProjectBrief, features: readonly NormalizedFeature[]): string | undefined {
  const { language } = briefLanguage(brief);
  const near = language === undefined ? [] : [language];
  const [[wished, much] = [undefined, 0]] = weigh(evidenceOf(brief.features, undefined, false), { near });
  const spoken = isThird(wished) && much >= LEAST_WISHED ? wished : language;
  if (!isThird(spoken)) return undefined;
  const foreign = features.some(({ custom, source }) => {
    if (!custom) return false;
    const [[own] = [undefined]] = weigh(evidenceOf([source], undefined, false), { near: [spoken] });
    return own === undefined || isThird(own);
  });
  return foreign ? spoken : undefined;
}

/** Whether the client translates for others, so that languages in the wishes may be those of the work: its trade or name, or a text that says so. */
export const isTranslator = ({ business, project }: ProjectBrief): boolean =>
  [business?.industry, business?.name, project.name].some((text) => text !== undefined && isTranslatingTrade(normalizeText(text))) ||
  [business?.brandContext, project.purpose].some((text) => text !== undefined && saysTranslator(normalizeText(text)));

/** The languages of the countries that the audience is in, each once. */
const audienceLanguages = (brief: ProjectBrief): string[] => regionLanguages(brief.audience.regions ?? []);

const languageNames = new Intl.DisplayNames("en-GB", { type: "language" });
/** "German" for "de". */
export const languageName = (tag: string): string => languageNames.of(tag) ?? tag;
export const nameLanguages = (tags: readonly string[]): string => new Intl.ListFormat("en-GB").format(tags.map(languageName));

/** Articles and names of other languages in an English wish are short ("au", "tai", "le"); a longer word is one of the wish ("Panier"). */
const LONGEST_BORROWED = 4;
/** The language of a wish, as the primary subtag of one of the languages of the site; undefined when it is not sure. */
export type WordingLanguage = string | undefined;

/**
 * The language that each of the wishes is written in, as the titles made from them are in it. A wish is read by its own words
 * first. One that shows nothing ("Calculator") has the language of the others; on a site in Polish or English alone, that of the
 * site. Undefined when that is not sure either, or when it is none of the site: an open title is shown as open, and a wrong one
 * is not. On a site in one language that the other wishes are in, a short word of another one that a wish has borrowed ("Au pair
 * matching", "Tone of voice guide") leaves it in that of the site. The purpose is not read, because it is often in another language
 * than the wishes.
 */
export function wordingLanguages(features: readonly string[], locales: readonly string[]): WordingLanguage[] {
  const primary = [...new Set(locales.map((locale) => locale.split("-")[0] ?? locale))];
  /** What words show about the languages of the site; one that several of them have shows nothing. */
  const count = (signs: readonly LanguageSign[]): { own: Map<string, number>; other: number } => {
    const own = new Map<string, number>();
    let other = 0;
    for (const { word, languages } of signs) {
      const here = primary.filter((language) => languages.includes(languageOf(language)));
      if (here.length === 1) for (const language of here) own.set(language, (own.get(language) ?? 0) + 1);
      else if (here.length === 0 && !isLoan(word)) other += 1;
    }
    return { own, other };
  };
  /** The language that more words show than all the others together. */
  const most = ({ own, other }: ReturnType<typeof count>, least: number): WordingLanguage => {
    const sum = [...own.values()].reduce((total, words) => total + words, other);
    return [...own].find(([, words]) => words >= least && 2 * words > sum)?.[0];
  };
  const wishes = features.map((feature) => {
    const signs = languageSigns(feature);
    return signs.some(({ name }) => !name) ? signs.filter(({ name }) => !name) : signs;
  });
  const all = [...new Map(wishes.flat().map((sign) => [sign.word, sign])).values()];
  const third = primary.some((language) => language !== "pl" && language !== "en");
  // On a site in several languages with a third one, one word is no proof for the whole list.
  const others = all.length > 0 ? most(count(all), third && primary.length > 1 ? 2 : 1) : primary.length === 1 && !third ? primary[0] : undefined;
  const [only = "en", ...more] = primary;
  /**
   * Whether a wish of several words has nothing against the one language of the site but such words, no two of one language, and not of
   * Polish or English. Another word has to speak for that language, and for none of those: "El equipo", "Das Team" and "Nos services"
   * are written in the other one.
   */
  const borrows = (signs: readonly LanguageSign[]): boolean => {
    const foreign = signs.filter(({ word, languages }) => !languages.includes(languageOf(only)) && !isLoan(word));
    const spoken = foreign.flatMap(({ languages }) => languages);
    return new Set(spoken).size === spoken.length &&
      signs.some(({ word, languages }) => languages.includes(languageOf(only)) && !isLoan(word) && !languages.some((language) => spoken.includes(language))) &&
      foreign.every(({ word, languages }) => isPlainWord(word) && word.length <= LONGEST_BORROWED && languages.length > 0 && !languages.includes("en") && !languages.includes("pl"));
  };
  return wishes.map((signs) => {
    const shown = count(signs);
    if (shown.own.size + shown.other === 0) return others;
    return most(shown, 1) ?? (more.length === 0 && others === only && borrows(signs) ? only : undefined);
  });
}

/** Canonical BCP 47 form of a tag ("EN" -> "en", "en-gb" -> "en-GB"); lower case when invalid. */
export function canonicalLocale(tag: string): string {
  try {
    return Intl.getCanonicalLocales(tag.trim())[0] ?? tag.trim().toLowerCase();
  } catch {
    return tag.trim().toLowerCase();
  }
}

/**
 * Languages named in the multilingual features, in order of first mention; those of a list of codes first. Such a list
 * is always a multilingual feature: languageCodes reads only a feature that is nothing else, so not "Blog in PL / EN".
 * What a clause refuses or replaces is none ("Wersja angielska, ale nie niemiecka").
 */
function namedLanguages(features: readonly NormalizedFeature[]): string[] {
  const words = features
    .filter((feature) => feature.capabilities.includes("multilingual"))
    .flatMap((feature) => languageClauses(feature.source).map(wantedLanguages).join(" ").split(/[^a-z0-9]+/));
  const tags = [...new Set(features.flatMap((feature) => languageCodes(feature.source) ?? versionCode(feature.source) ?? []))];
  for (const word of words) {
    const tag = LANGUAGE_NAMES.find(([, names]) => containsTerm(word, names))?.[0];
    if (tag !== undefined && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** Tags that name a language of LANGUAGE_NAMES in another way: the two Norwegian ones, and country codes. */
const SAME_LANGUAGE: Readonly<Record<string, string>> = { nb: "no", nn: "no", ...COUNTRY_CODES };

export const languageOf = (tag: string): string => {
  const language = tag.split("-")[0] ?? tag;
  return SAME_LANGUAGE[language] ?? language;
};

const LANGUAGE = `(?:${LANGUAGE_NAMES.flatMap(([, names]) => names).join("|").replaceAll("*", "[a-z]*")})(?![a-z0-9])`;
const NEXT_LANGUAGE = `(?: (?:(?:and|i|oraz|&) )?(?:(?:also|in|po|w jezyku) )?${LANGUAGE})`;
const LANGUAGES = `${LANGUAGE}${NEXT_LANGUAGE}*`;
/**
 * Where a clause names languages of the site: it is a list of them, two stand together, one stands with "version", or
 * one ends it after "in" or "with". Any other name may say what the site is about ("Multilingual blog about Italian cuisine").
 */
const SITE_LANGUAGES = new RegExp(
  `^(?:(?:and|also|plus|i|oraz|takze|rowniez) )*${LANGUAGES}(?: (?:too|as well|later|tez|takze|rowniez|pozniej))?$|(?<![a-z0-9])(?:${LANGUAGE}${NEXT_LANGUAGE}+|${LANGUAGES}(?: language)? versions?(?![a-z0-9])|` +
    `wersj[a-z]*(?: (?:jezykow[a-z]*|strony|witryny|serwisu))* ${LANGUAGES}|${LANGUAGE} wersj[a-z]*|(?:in|into|with|incl|including|po|w jezyku) ${LANGUAGES}$)`,
  "g",
);
/** The languages that the multilingual features plainly name for the site, for a question: fewer than namedLanguages reads. */
function plainlyNamedLanguages(features: readonly NormalizedFeature[]): string[] {
  const texts = features
    .filter((feature) => feature.capabilities.includes("multilingual"))
    .flatMap((feature) => languageClauses(feature.source))
    .map(withoutReplaced)
    .filter((clause) => !REFUSES_LANGUAGE.test(clause))
    .flatMap((clause) => clause.match(SITE_LANGUAGES) ?? []);
  const words = texts.flatMap((text) => text.split(" "));
  return words.flatMap((word) => LANGUAGE_NAMES.find(([, names]) => containsTerm(word, names))?.[0] ?? []);
}

/** Languages that the features name for the site and that are not among its locales, as when the brief lists others. */
export function unplannedLanguages(features: readonly NormalizedFeature[], locales: readonly string[]): string[] {
  const planned = new Set(locales.map(languageOf));
  const listed = features.flatMap((feature) => languageCodes(feature.source) ?? versionCode(feature.source) ?? []);
  const named = [...listed, ...plainlyNamedLanguages(features), ...siteLanguages(features).map(({ tag }) => tag)];
  return [...new Set(named)].filter((tag) => !planned.has(tag));
}

/**
 * The features that plainly state a further language of the site ("Website in English" in a Polish brief). Only
 * the locales tell it from a statement of the site's own language, so the feature has no multilingual capability.
 */
export function furtherLanguageFeatures(
  features: readonly NormalizedFeature[],
  locales: readonly string[],
): NormalizedFeature[] {
  const further = locales.slice(1).map(languageOf);
  return features.filter((feature) => siteLanguages([feature]).some(({ tag, only }) => !only && further.includes(tag)));
}

/** What the features themselves say about the languages of the site: the one that all of it is in, and those of a list of codes. */
function statedLanguages(features: readonly NormalizedFeature[]): { only: string | undefined; listed: string[]; own: string[] } {
  const stated = siteLanguages(features);
  // Two different statements ("English only", "Tylko po polsku") contradict each other: neither is taken.
  const only = [...new Set(stated.filter((language) => language.only).map(({ tag }) => tag))];
  return {
    only: only.length === 1 ? only[0] : undefined,
    listed: features.flatMap((feature) => languageCodes(feature.source) ?? []),
    own: stated.filter((language) => !language.only).map(({ tag }) => tag),
  };
}

/** A site in two languages, so that of several that may be meant only one is taken. */
const BILINGUAL = /(?<![a-z])(?:bilingual|two languages|two language versions|dwujezyczn[a-z]*|dwoch jezyk[a-z]*|dwie wersje jezykowe)(?![a-z])/;
/** A region with more languages than this says who may read the site, and not in which languages it is. */
const MOST_GUESSED = 2;
/**
 * The languages that a site in several languages takes from the regions of its audience, because no wish names one. They are a
 * guess: they stand behind the language of the brief, and the question `locales` names them.
 */
export function guessedLanguages(brief: ProjectBrief, features: readonly NormalizedFeature[], primary: string): string[] {
  const visitors = audienceLanguages(brief);
  if (visitors.length > MOST_GUESSED || namedLanguages(features).length + statedLanguages(features).own.length > 0) return [];
  const guess = visitors.filter((tag) => tag !== languageOf(primary));
  return features.some(({ capabilities, source }) => capabilities.includes("multilingual") && BILINGUAL.test(normalizeText(source))) ? guess.slice(0, 1) : guess;
}

/**
 * Resolve the site's locales (first = primary). Explicit `project.locales` are used as given
 * (canonicalized and deduplicated case-insensitively: "en" and "EN" are one locale), and a single one is
 * the primary to which the languages the features ask for are added, as described below; otherwise
 * the one language the features state for the whole site ("English only") is taken, else the language the brief is written
 * in, also a third one (briefLanguage), else English. In an English brief the first of a list of language codes comes first
 * ("DE / EN"); a brief in another language whose list leaves that one out ("Wersje językowe: EN, DE") keeps it as the
 * primary, as with a list of names. A multilingual site with a single
 * locale gets the languages its multilingual features name ("English, French and German" -> en,
 * fr, de); when none is named, those of the audience's countries (guessedLanguages); when these add nothing, a second locale
 * is assumed: "en", or — when English is primary — the language of the brief. "Wersja polska" adds Polish only to a site whose
 * primary locale is another one. `assumed` is true whenever any locale was inferred.
 * `features` are the normalized features of the brief.
 */
export function resolveLocales(
  brief: ProjectBrief,
  capabilities: Capability[],
  features: readonly NormalizedFeature[],
): { locales: string[]; assumed: boolean } {
  const given = brief.project.locales;
  const written = briefLanguage(brief).language ?? "en";
  const { only, listed, own } = statedLanguages(features);
  let assumed = false;
  let locales: string[];
  if (given && given.length > 0) {
    locales = [...new Set(given.map(canonicalLocale))];
  } else {
    locales = [only ?? (listed.includes(written) || (written === "en" && listed.length > 0) ? (listed[0] ?? written) : written)];
    assumed = true;
  }

  const multilingual = capabilities.includes("multilingual");
  if ((multilingual || own.length > 0) && locales.length === 1) {
    const primary = locales[0] ?? "en";
    const besides = (tags: readonly string[]): string[] => [...new Set(tags)].filter((tag) => tag !== languageOf(primary));
    const named = besides([...namedLanguages(features), ...own]);
    const guess = multilingual ? guessedLanguages(brief, features, primary) : [];
    const added = named.length > 0 || !multilingual ? named : guess.length > 0 ? guess : besides([languageOf(primary) === "en" ? written : "en"]);
    // English primary, no other language named and nothing that points to one: nothing is added — the second
    // language stays an open question (locales gap) rather than a guess, so nothing is assumed here.
    if (added.length > 0) {
      locales = [primary, ...added];
      assumed = true;
    }
  }
  return { locales, assumed };
}

/** Most wishes that a question quotes, and most characters of each. */
const MAX_QUOTED = 5;
const MAX_QUOTE_LENGTH = 200;
const quoted = (source: string): string => {
  const characters = [...source.replace(/\s+/g, " ").trim()];
  return `"${characters.length > MAX_QUOTE_LENGTH ? `${characters.slice(0, MAX_QUOTE_LENGTH).join("").trimEnd()}…` : characters.join("")}"`;
};

/** What a translator's wishes name as languages, where the site lacks one of them, or where anybody else would mean a site in several ("Translations"). */
function languagesOfWork(brief: ProjectBrief, features: readonly NormalizedFeature[], planned: ReadonlySet<string>): string[] {
  if (!isTranslator(brief)) return [];
  return features.flatMap(({ source, capabilities }) => {
    if (capabilities.includes("multilingual")) return [];
    const text = clausesOf(source);
    if (!listsWorkingLanguages(text) && !normalizeFeatures([source]).some((read) => read.capabilities.includes("multilingual"))) return [];
    const named = text.split(/[^a-z]+/).flatMap((word) => tagOf(word) ?? []);
    const missing = [...new Set(named)].filter((tag) => !planned.has(tag));
    if (named.length === 0) return (brief.project.locales ?? []).length > 0 ? [] : [`${quoted(source)} is read as what the client offers, not as translations of the site`];
    return missing.length === 0 ? [] : [`${quoted(source)} is read as the languages the client translates, not as those of the site, which lacks ${nameLanguages(missing)}`];
  });
}

/**
 * The languages that the brief names and the site lacks, because a rule read them as something else or none read them: each
 * as a part of a sentence. `ofSite`: the features that are not about a single page, which has a question of its own.
 */
export function languagesAside(brief: ProjectBrief, features: readonly NormalizedFeature[], ofSite: readonly NormalizedFeature[], locales: readonly string[]): string[] {
  const planned = new Set(locales.map(languageOf));
  const work = languagesOfWork(brief, features, planned);
  const open = isTranslator(brief) ? [] : openLanguageWishes(ofSite, planned, briefLanguage(brief).language).map(({ source, languages }) =>
    languages.length > 0 ? `${quoted(source)} may ask for ${nameLanguages(languages)}, which the site does not have` : `${quoted(source)} may ask for a site in several languages`,
  );
  const all = [...work, ...open];
  return all.length > MAX_QUOTED ? [...all.slice(0, MAX_QUOTED), `${all.length - MAX_QUOTED} more wishes are like these`] : all;
}

/** Languages that the plan has for a reason that is not certain: from the regions, from people who speak several, or from what a school may teach. */
export function languagesGuessed(brief: ProjectBrief, features: readonly NormalizedFeature[], locales: readonly string[]): string[] {
  const multilingual = features.filter(({ capabilities }) => capabilities.includes("multilingual"));
  const [primary = "en", ...others] = locales;
  if (multilingual.length === 0 || (brief.project.locales ?? []).length > 1) return [];
  const guess = guessedLanguages(brief, features, primary).filter((tag) => others.map(languageOf).includes(tag));
  const people = multilingual.find(({ source }) => namesSiteOfPeople(clausesOf(source)));
  const numbered = multilingual.filter(({ source }) => NUMBERED_LANGUAGE.test(clausesOf(source)));
  return [
    ...(guess.length > 0 ? [`no wish names the languages, so the plan takes ${nameLanguages(guess)} from the regions of the audience`] : []),
    ...(people !== undefined && namedLanguages(features).length === 0 ? [`${quoted(people.source)} may speak of the people and not of the languages of the site`] : []),
    ...numbered.slice(0, MAX_QUOTED).map(({ source }) => `${quoted(source)} is read as a language of the site, and may be a subject that is taught`),
  ];
}

/**
 * Why the languages of the site are not certain, as the middle of a sentence; undefined when they are, or when the brief gives
 * them. A brief that says nothing about them is taken at its word: at that of its own language.
 */
export function languageDoubt(brief: ProjectBrief, features: readonly NormalizedFeature[], locales: readonly string[], ofSite = features): string | undefined {
  if ((brief.project.locales ?? []).length > 0) return undefined;
  const reasons = [...languagesAside(brief, features, ofSite, locales), ...languagesGuessed(brief, features, locales)];
  const { only, listed, own } = statedLanguages(features);
  if (only === undefined && listed.length + own.length === 0) reasons.push(...wordingDoubt(brief, locales));
  return reasons.length === 0 ? undefined : reasons.join("; ");
}

/** What the words of the brief leave open about its own language. */
function wordingDoubt(brief: ProjectBrief, locales: readonly string[]): string[] {
  const { language, rivals, only } = briefLanguage(brief);
  if (language === undefined) return ["no word of the brief shows which language it is in"];
  const planned = new Set(locales.map(languageOf));
  const missing = rivals.filter((rival) => !planned.has(rival));
  if (missing.length > 0) return [`the words of the brief point to ${nameLanguages([language])} and nearly as much to ${nameLanguages(missing)}`];
  if (only !== undefined) return [`the brief is read as ${nameLanguages([language])} by one word alone, "${only}"`];
  const visitors = audienceLanguages(brief);
  if (visitors.length > 0 && !visitors.some((visitor) => planned.has(visitor))) return [`the brief is in ${nameLanguages([language])} and its audience is where people speak ${nameLanguages(visitors)}`];
  return [];
}
/** The languages of the audience's regions beside those of the site, for the question which further ones a site in several languages has. */
export const languagesOfAudience = (brief: ProjectBrief, locales: readonly string[]): string[] => audienceLanguages(brief).filter((tag) => !locales.map(languageOf).includes(tag));
