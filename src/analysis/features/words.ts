/**
 * What several rule modules of this folder share: selling, form, quote, collection and price-list words, online wording,
 * list connectors, and helpers that find and order words in a text. The first module of the order in ../features.ts.
 */
import { cachedTerm, containsTerm, hasTerm, NEGATORS } from "../../knowledge/text.js";
import { CAPABILITIES } from "../../types.js";
import type { Capability } from "../../types.js";

/** Selling/ordering verbs that mean e-commerce together with ONLINE_CONTEXT. Word forms, no "kup*" ("kupony"). */
export const SELL_VERBS = [
  "order",
  "orders",
  "ordering",
  "pre order*",
  "preorder*",
  "zamow*",
  "zamawia*",
  "sell",
  "selling",
  "sells",
  "sprzeda*",
  "buy",
  "buying",
  "purchas*",
  "kup",
  "kupic",
  "kupisz",
  "kupuj*",
  "zakup*",
] as const;
export const ONLINE_CONTEXT = [
  "online",
  "internet*",
  "przez strone",
  "na stronie",
  "via the website",
  "on the website",
  "on our website",
  "through the website",
] as const;
const NO_ORDERED_WORD = "of|for|about|from|with|and|or|on|in|to|do|na|dla|o|z|ze|w|od|i|lub|albo|oraz|po|przez";
/** The words between an ordering verb and what is ordered ("a sworn", "profesjonalne"): none that starts another phrase. */
export const orderedWords = (count: string): string => `(?:(?!(?:${NO_ORDERED_WORD})(?![a-z]))[a-z0-9]+ )${count}`;
/** Price-list wording ("Membership plans", "Cennik abonamentów"): a standard page, not accounts or payments. */
export const PRICE_LIST_TERMS = [
  "plan",
  "plans",
  "pricing",
  "price*",
  "cennik*",
  "ceny",
  "cena",
  "fee",
  "fees",
] as const;

/**
 * Generic data-collecting forms. They mean contact-form whenever no more specific capability
 * matched ("Consultation request form", "Formularz adopcyjny", "Wolontariat - zgłoszenia").
 */
export const FORM_TERMS = [
  "form",
  "formularz*",
  "application",
  "zgloszen*",
  "wniosek",
  "wnioski",
  "wniosk*",
  "questionnaire*",
  "survey*",
  "ankiet*",
  "rsvp",
] as const;

/**
 * Polish quote requests ("Wycena naprawy", "Wynajem sali - zapytanie"): a form, but only through the
 * generic-form fallback, so a price calculator ("Kalkulator wyceny remontu") stays custom.
 */
export const QUOTE_TERMS = ["wycen*", "zapytani*", "zapytaj*"] as const;

/** The clauses of a prepared text, each up to its first negator: what follows is refused ("Import ofert bez duplikatów" keeps the import), but not after "not only". */
export function beforeNegators(text: string): string {
  return text
    .split(" | ")
    .map((clause) => {
      const words = clause.split(" ");
      const at = words.findIndex((word, index) => NEGATORS.has(word) && !/^(?:only|just|tylko)$/.test(words[index + 1] ?? ""));
      return at < 0 ? clause : words.slice(0, at).join(" ");
    })
    .join(" | ");
}

/** True when a clause that names one of `terms` also names one of `context`: a link to Facebook in another clause says nothing of them. */
export const besideTerms = (text: string, terms: readonly string[], context: readonly string[]): boolean =>
  beforeNegators(text)
    .split(" | ")
    .some((clause) => containsTerm(clause, terms) && containsTerm(clause, context));

/** Order capabilities canonically (CAPABILITIES order) and drop duplicates. */
export function canonicalOrder(capabilities: Iterable<Capability>): Capability[] {
  const set = new Set(capabilities);
  return CAPABILITIES.filter((capability) => set.has(capability));
}
/** List connectors: a negation keeps going over them ("No shop or payments", "Bez sklepu i płatności"). */
export const LIST_CONNECTORS = new Set([
  "or",
  "nor",
  "and",
  "lub",
  "albo",
  "ani",
  "i",
  "oraz",
  "czy",
]);

export const LIST_CONNECTOR = new RegExp(`(?:^| )(?:${[...LIST_CONNECTORS].join("|")})(?= |$)`);

/**
 * Click-and-collect wording ("Reserve online, collect in store", "Reserve online, pick up at the
 * pharmacy", "Reserve online, pay in store"): a "reserve" imperative next to it reserves products.
 */
export const COLLECT_TERMS = [
  "collect*",
  "pick up",
  "pickup",
  "picked up",
  "odbierz*",
  "odbior*",
  "in store",
  "w sklepie",
] as const;

/** Word indexes (in normalized `text`) where any of the keywords starts: keyword by keyword, so not in the order of the text, and an index may stand twice. */
export function termWordIndexes(text: string, terms: readonly string[]): number[] {
  const indexes: number[] = [];
  if (!hasTerm(text, terms)) return indexes;
  for (const term of terms) {
    // The spaces before a match, counted on from the match before it.
    let at = 0;
    let spaces = 0;
    for (const match of text.matchAll(
      new RegExp(cachedTerm(term).source, "g"),
    )) {
      for (; at < match.index; at++) if (text[at] === " ") spaces++;
      indexes.push(spaces);
    }
  }
  return indexes;
}
