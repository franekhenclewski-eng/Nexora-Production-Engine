/**
 * How the engine reads and quotes the client's prose (the purpose, the goal, the notes): its sentences, a quotation in a question,
 * and the words that say that a sentence is about another site or about later.
 */

/** Most quotations in one question, and most characters of each. */
const MAX_QUOTES = 5;
const MAX_QUOTE_LENGTH = 200;

export function quote(text: string): string {
  const characters = [...text.replace(/\s+/g, " ").trim()];
  return `"${characters.length > MAX_QUOTE_LENGTH ? `${characters.slice(0, MAX_QUOTE_LENGTH).join("").trimEnd()}…` : characters.join("")}"`;
}

/** The items, at most MAX_QUOTES of them, as one list. */
export function list(items: readonly string[], separator = "; "): string {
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
export function sentences(line: string): string[] {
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

/** Someone else's site or the present one. */
export const OTHER_SITE_TERMS = [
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
export const LATER_TERMS = [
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
