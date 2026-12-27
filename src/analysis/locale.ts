import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, NormalizedFeature } from "../types.js";
import { containsTerm, normalizeText } from "../knowledge/text.js";
import { languageClauses, siteLanguages } from "./features.js";
import { COUNTRY_CODES, LANGUAGE_NAMES, languageCodes } from "./languages.js";

const POLISH_DIACRITICS = /[ąćęłńóśźż]/i;

/**
 * Frequent Polish function/business words (normalized, without diacritics). Words that also occur
 * in English or German ("kontakt", "blog") are deliberately excluded to avoid false positives.
 */
const POLISH_WORDS = new Set([
  "i",
  "oraz",
  "dla",
  "jest",
  "lub",
  "sie",
  "przez",
  "ktory",
  "ktora",
  "ktore",
  "nasz",
  "nasza",
  "nasze",
  "naszych",
  "strona",
  "strony",
  "strone",
  "firma",
  "firmy",
  "klient",
  "klienci",
  "klientow",
  "uslugi",
  "uslug",
  "sklep",
  "sprzedaz",
  "zamowienia",
  "oferta",
  "oferty",
  "mozliwosc",
  "polska",
  "polsce",
  "polski",
]);

/** Polish words needed (when no diacritics are present) before the brief is considered Polish. */
const POLISH_WORD_THRESHOLD = 2;

const POLAND_REGION_TERMS = ["poland", "polska", "polsce", "pl"] as const;

/** All free text of the brief, for language detection. */
function briefTexts(brief: ProjectBrief): string[] {
  return [
    brief.project.name,
    brief.project.purpose,
    brief.business?.name,
    brief.business?.industry,
    brief.business?.brandContext,
    brief.goals.primaryOutcome,
    ...(brief.goals.kpis ?? []),
    brief.audience.primary,
    ...brief.features,
    brief.constraints?.preferredStack,
    brief.constraints?.hosting,
    ...(brief.constraints?.mustUse ?? []),
    brief.notes,
  ].filter((text): text is string => typeof text === "string" && text.length > 0);
}

/** True when the brief appears to be written in (or targeted at) Polish. */
export function detectPolish(brief: ProjectBrief): boolean {
  const texts = briefTexts(brief);
  if (texts.some((text) => POLISH_DIACRITICS.test(text))) return true;
  if ((brief.audience.regions ?? []).some((region) => containsTerm(region, POLAND_REGION_TERMS))) return true;
  const words = new Set(normalizeText(texts.join(" ")).split(/[^a-z0-9]+/));
  let hits = 0;
  for (const word of words) {
    if (POLISH_WORDS.has(word)) hits += 1;
  }
  return hits >= POLISH_WORD_THRESHOLD;
}

/** Letters and words that only one of the two languages has. */
const ONLY_POLISH = /[ąęłśźż]/;
const ENGLISH_WORDS = new Set(["the", "and", "with", "our", "your", "from"]);
const SURE_POLISH = new Set(["oraz", "dla", "jest", "lub", "sie", "przez", "ktory", "ktora", "ktore", "nasz", "nasza", "nasze", "naszych", "strona", "strony", "strone", "uslugi", "uslug", "sklep", "sprzedaz", "mozliwosc"]);
/** English words that other languages have too: they count only where the site has none of these. */
const SHARED_ENGLISH: ReadonlyMap<string, readonly string[]> = new Map([
  ["of", ["nl", "af"]],
  ["for", ["da", "nb", "nn", "no"]],
  ["is", ["nl", "af", "ga"]],
  ["are", ["it", "ro"]],
  ["to", ["pl", "cs", "sk", "da", "nb", "nn", "no"]],
  ["by", ["da", "nb", "nn", "no", "sv", "cs", "sk"]],
]);
/** Polish words that Czech, Slovak and others have too: they count only where the site has no third language. */
const SHARED_POLISH = new Set([...POLISH_WORDS, "z", "ze", "w", "na", "do", "o", "po", "od", "przy"]);
/** Letters of neither language, and frequent words of others. */
const OTHER_LETTER = /[^\P{L}a-ząćęłńóśźżé]/u;
const OTHER_WORDS = new Set("und der das mit von zur y el los las para por les et pour avec une och een voor della degli".split(" "));

export type WordingLanguage = "pl" | "en" | undefined;
const hasThird = (languages: ReadonlySet<string>): boolean => [...languages].some((language) => language !== "pl" && language !== "en");
/** What the words of a text show: one entry for each different word that tells a language. */
function languageSigns(text: string, languages: ReadonlySet<string>): { pl: Set<string>; en: Set<string>; other: Set<string> } {
  const third = hasThird(languages);
  const signs = { pl: new Set<string>(), en: new Set<string>(), other: new Set<string>() };
  for (const word of text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u)) {
    const plain = normalizeText(word);
    if (OTHER_LETTER.test(word) || OTHER_WORDS.has(word)) signs.other.add(word);
    else if (ONLY_POLISH.test(word) || SURE_POLISH.has(plain) || (!third && (POLISH_DIACRITICS.test(word) || SHARED_POLISH.has(plain)))) signs.pl.add(word);
    else if (ENGLISH_WORDS.has(word) || SHARED_ENGLISH.get(word)?.some((language) => languages.has(language)) === false) signs.en.add(word);
  }
  return signs;
}

/**
 * The language that each of the wishes is written in, as the titles made from them are in it. A wish is read by its own words
 * first. One that shows nothing ("Calculator") has the language of the others; on a site in Polish or English alone, that of the
 * site. Undefined when that is not sure either: an open title is shown as open, and a wrong one is not. The purpose is not
 * read, because it is often in another language than the wishes. Other languages come with P5.
 */
export function wordingLanguages(features: readonly string[], locales: readonly string[]): WordingLanguage[] {
  const languages = new Set(locales.map((locale) => locale.split("-")[0] ?? locale));
  const third = hasThird(languages);
  const all = languageSigns(features.join(" "), languages);
  /** With a third language one word is no proof for the whole list. */
  const least = third ? 2 : 1;
  const first = !third && languages.size === 1 ? [...languages][0] : undefined;
  const site = first === "pl" || first === "en" ? first : undefined;
  const none = all.pl.size + all.en.size + all.other.size === 0;
  const others: WordingLanguage =
    all.pl.size >= least && all.pl.size > all.en.size + all.other.size ? "pl" : all.en.size >= least && all.en.size > all.pl.size + all.other.size ? "en" : none ? site : undefined;
  return features.map((feature) => {
    const { pl, en, other } = languageSigns(feature, languages);
    if (other.size > 0) return undefined;
    if (pl.size !== en.size) return pl.size > en.size ? "pl" : "en";
    return pl.size > 0 ? undefined : others;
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
 */
function namedLanguages(features: readonly NormalizedFeature[]): string[] {
  const words = features
    .filter((feature) => feature.capabilities.includes("multilingual"))
    .flatMap((feature) => languageClauses(feature.source).join(" ").split(/[^a-z0-9]+/));
  const tags = features.flatMap((feature) => languageCodes(feature.source) ?? []);
  for (const word of words) {
    const tag = LANGUAGE_NAMES.find(([, names]) => containsTerm(word, names))?.[0];
    if (tag !== undefined && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** Tags that name a language of LANGUAGE_NAMES in another way: the two Norwegian ones, and country codes. */
const SAME_LANGUAGE: Readonly<Record<string, string>> = { nb: "no", nn: "no", ...COUNTRY_CODES };

const languageOf = (tag: string): string => {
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
/**
 * A clause that refuses a language ("but not in German", "without German"). The refusal stands before the language:
 * elsewhere it is about something else ("German version without Google Translate", "not only in English but also in German").
 */
const REFUSES_LANGUAGE = new RegExp(
  `(?<![a-z0-9])(?:no|not|without|except|excluding|bez|brak|nie)(?: (?:need|for|in|into|an?|the|any|po|w|jezyku|wersj[a-z]*))* ${LANGUAGE}`,
);

/** The languages that others replace ("Ukrainian version instead of a Russian version"), as far as the clause names them there. */
const BEFORE_REPLACED =
  "(?:(?:an?|the|our|current|existing|old|previous|(?:version|one)(?= in )|(?:nasz|obecn|dotychczasow|istniejac|poprzedni|aktualn|star)ej|wersji(?! [a-z]+a(?![a-z0-9]))|w jezyku|po|in) )*";
const REPLACED_LANGUAGES = new RegExp(
  `(?:^| )(?:instead of|zamiast) ${BEFORE_REPLACED}${LANGUAGE}(?: (?:(?:or|lub) ${BEFORE_REPLACED}|(?:and|i|oraz|&) (?:(?:in|po|wersji) )?)${LANGUAGE})*(?: (?:versions?|one|wersji)(?![a-z0-9]))?`,
  "g",
);

/** The languages that the multilingual features plainly name for the site, for a question: fewer than namedLanguages reads. */
function plainlyNamedLanguages(features: readonly NormalizedFeature[]): string[] {
  const texts = features
    .filter((feature) => feature.capabilities.includes("multilingual"))
    .flatMap((feature) => languageClauses(feature.source))
    .map((clause) => clause.replace(REPLACED_LANGUAGES, " ").replace(/ {2,}/g, " ").trim())
    .filter((clause) => !REFUSES_LANGUAGE.test(clause))
    .flatMap((clause) => clause.match(SITE_LANGUAGES) ?? []);
  const words = texts.flatMap((text) => text.split(" "));
  return words.flatMap((word) => LANGUAGE_NAMES.find(([, names]) => containsTerm(word, names))?.[0] ?? []);
}

/** Languages that the features name for the site and that are not among its locales, as when the brief lists others. */
export function unplannedLanguages(features: readonly NormalizedFeature[], locales: readonly string[]): string[] {
  const planned = new Set(locales.map(languageOf));
  const listed = features.flatMap((feature) => languageCodes(feature.source) ?? []);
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

/**
 * Resolve the site's locales (first = primary). Explicit `project.locales` are used as given
 * (canonicalized and deduplicated case-insensitively: "en" and "EN" are one locale), and a single one is
 * the primary to which the languages the features ask for are added, as described below; otherwise
 * the one language the features state for the whole site ("English only") is taken, else the first of a
 * list of language codes ("PL / EN / DE", whose others are added below), else Polish is detected from the
 * brief, falling back to English. A Polish brief whose list leaves Polish out ("Wersje językowe: EN, DE")
 * keeps it as the primary, as with a list of names. A multilingual site with a single
 * locale gets the languages its multilingual features name ("English, French and German" -> en,
 * fr, de); when none is named, a second locale is assumed: "en", or — when English is primary —
 * "pl" only for a Polish brief/audience. "Wersja polska" adds Polish only to a site whose primary
 * locale is another one. `assumed` is true whenever any locale was inferred.
 * `features` are the normalized features of the brief.
 */
export function resolveLocales(
  brief: ProjectBrief,
  capabilities: Capability[],
  features: readonly NormalizedFeature[],
): { locales: string[]; assumed: boolean } {
  const given = brief.project.locales;
  let assumed = false;
  let locales: string[];
  const polish = detectPolish(brief);
  const stated = siteLanguages(features);
  const own = stated.filter((language) => !language.only).map((language) => language.tag);
  if (given && given.length > 0) {
    locales = [...new Set(given.map(canonicalLocale))];
  } else {
    // Two different statements ("English only", "Tylko po polsku") contradict each other: neither is taken.
    const only = new Set(stated.filter((language) => language.only).map((language) => language.tag));
    const listed = features.flatMap((feature) => languageCodes(feature.source) ?? []);
    const detected = polish && !listed.includes("pl") ? "pl" : (listed[0] ?? "en");
    locales = [(only.size === 1 ? [...only][0] : undefined) ?? detected];
    assumed = true;
  }

  const multilingual = capabilities.includes("multilingual");
  if ((multilingual || own.length > 0) && locales.length === 1) {
    const primary = locales[0] ?? "en";
    const named = [...new Set([...namedLanguages(features), ...own])].filter((tag) => tag !== languageOf(primary));
    const guess = languageOf(primary) !== "en" ? ["en"] : polish ? ["pl"] : [];
    const added = named.length > 0 ? named : multilingual ? guess : [];
    // English primary, no other language named and nothing Polish: nothing is added — the second
    // language stays an open question (locales gap) rather than a guess, so nothing is assumed here.
    if (added.length > 0) {
      locales.push(...added);
      assumed = true;
    }
  }
  return { locales, assumed };
}
