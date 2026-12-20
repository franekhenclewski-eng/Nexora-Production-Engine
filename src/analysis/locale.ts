import type { ProjectBrief } from "../brief/schema.js";
import type { Capability } from "../types.js";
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

/**
 * Resolve the site's locales (first = primary). Explicit `project.locales` are used as given;
 * otherwise Polish is detected from the brief, falling back to English. A multilingual site with a
 * single locale gets a second one ("en", or "pl" when English is primary). `assumed` is true
 * whenever any locale was inferred rather than given.
 */
export function resolveLocales(
  brief: ProjectBrief,
  capabilities: Capability[],
): { locales: string[]; assumed: boolean } {
  const given = brief.project.locales;
  let assumed = false;
  let locales: string[];
  if (given && given.length > 0) {
    locales = [...new Set(given)];
  } else {
    locales = [detectPolish(brief) ? "pl" : "en"];
    assumed = true;
  }

  if (capabilities.includes("multilingual") && locales.length === 1) {
    const primary = locales[0] ?? "en";
    locales.push(primary.toLowerCase().startsWith("en") ? "pl" : "en");
    assumed = true;
  }
  return { locales, assumed };
}
