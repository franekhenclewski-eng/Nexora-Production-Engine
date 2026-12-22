import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, NormalizedFeature } from "../types.js";
import { containsTerm, languageClauses, normalizeText, siteLanguages } from "./features.js";
import { LANGUAGE_NAMES, languageCodes } from "./languages.js";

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

const languageOf = (tag: string): string => tag.split("-")[0] ?? tag;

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
