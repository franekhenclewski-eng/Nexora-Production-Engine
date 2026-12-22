import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, NormalizedFeature } from "../types.js";
import { containsTerm, normalizeText } from "./features.js";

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

/** Language names (EN + PL, normalized stems) mapped to their BCP 47 tag. */
const LANGUAGE_NAMES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["en", ["english", "angielsk*"]],
  ["pl", ["polish", "polsk*"]],
  ["de", ["german", "niemieck*"]],
  ["fr", ["french", "francusk*"]],
  ["es", ["spanish", "hiszpansk*"]],
  ["it", ["italian", "wlosk*"]],
  ["uk", ["ukrainian", "ukrainsk*"]],
  ["ru", ["russian", "rosyjsk*"]],
  ["cs", ["czech", "czesk*"]],
  ["sk", ["slovak", "slowack*"]],
  ["lt", ["lithuanian", "litewsk*"]],
  ["nl", ["dutch", "niderlandzk*", "holendersk*"]],
  ["pt", ["portuguese", "portugalsk*"]],
  ["sv", ["swedish", "szwedzk*"]],
  ["no", ["norwegian", "norwesk*"]],
  ["da", ["danish", "dunsk*"]],
  ["fi", ["finnish", "finsk*"]],
  ["hu", ["hungarian", "wegiersk*"]],
  ["ro", ["romanian", "rumunsk*"]],
  ["zh", ["chinese", "chinsk*"]],
  ["ja", ["japanese", "japonsk*"]],
  ["ar", ["arabic", "arabsk*"]],
];

/** Canonical BCP 47 form of a tag ("EN" -> "en", "en-gb" -> "en-GB"); lower case when invalid. */
export function canonicalLocale(tag: string): string {
  try {
    return Intl.getCanonicalLocales(tag.trim())[0] ?? tag.trim().toLowerCase();
  } catch {
    return tag.trim().toLowerCase();
  }
}

/** Languages named in the multilingual features, in order of first mention. */
function namedLanguages(features: readonly NormalizedFeature[]): string[] {
  const words = features
    .filter((feature) => feature.capabilities.includes("multilingual"))
    .flatMap((feature) => normalizeText(feature.source).split(/[^a-z0-9]+/));
  const tags: string[] = [];
  for (const word of words) {
    const tag = LANGUAGE_NAMES.find(([, names]) => containsTerm(word, names))?.[0];
    if (tag !== undefined && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/**
 * Resolve the site's locales (first = primary). Explicit `project.locales` are used as given
 * (canonicalized and deduplicated case-insensitively: "en" and "EN" are one locale); otherwise
 * Polish is detected from the brief, falling back to English. A multilingual site with a single
 * locale gets the languages its multilingual features name ("English, French and German" -> en,
 * fr, de); when none is named, a second locale is assumed: "en", or — when English is primary —
 * "pl" only for a Polish brief/audience. `assumed` is true whenever any locale was inferred.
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
  if (given && given.length > 0) {
    locales = [...new Set(given.map(canonicalLocale))];
  } else {
    locales = [polish ? "pl" : "en"];
    assumed = true;
  }

  if (capabilities.includes("multilingual") && locales.length === 1) {
    const primary = locales[0] ?? "en";
    const language = (tag: string): string => tag.split("-")[0] ?? tag;
    const named = namedLanguages(features).filter((tag) => tag !== language(primary));
    const added = named.length > 0 ? named : language(primary) !== "en" ? ["en"] : polish ? ["pl"] : [];
    // English primary, no other language named and nothing Polish: nothing is added — the second
    // language stays an open question (locales gap) rather than a guess, so nothing is assumed here.
    if (added.length > 0) {
      locales.push(...added);
      assumed = true;
    }
  }
  return { locales, assumed };
}
