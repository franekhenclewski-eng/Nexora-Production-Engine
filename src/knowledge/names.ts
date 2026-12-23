import { normalizeText } from "./text.js";

/** Something a brief may name. Its spellings are normalized words; one that ends in "*" is a stem ("hosting* php"). */
export interface KnownName {
  id: string;
  terms: readonly string[];
  /** Words that add nothing beside this name only. */
  beside?: ReadonlySet<string>;
}

/**
 * Marks that separate words: no name goes across one ("AWS, S3" is two). Any other mark or symbol is a word of its own
 * or part of one, and unknown ("Stripe?").
 */
const SEPARATOR = /[,;:()–—]|\.(?= |$)/g;

/** Marks that normalizing drops: a slash offers a choice ("Stripe / PayU"), a stroke through the letters refuses the name. */
const OPEN_MARK = /\/|[\u0335-\u0338]/;

const matches = (word: string | undefined, part: string): boolean =>
  part.endsWith("*")
    ? word?.startsWith(part.slice(0, -1)) === true && /^[a-z]*$/.test(word.slice(part.length - 1))
    : word === part;

/**
 * Makes the function that says which one of `names` a text settles on, by its id. It takes the known names out of the
 * words of the text, the longest first, and settles only when they are one (it may stand there twice) and every word left
 * is `harmless`. So a word nobody thought of leaves the text open (null), which costs a question, never a wrong id. No
 * order of words is read: only a word that turns the meaning round in no combination may be harmless. A spelling two names
 * share is a mistake in the lists and throws.
 */
export function nameReader(names: readonly KnownName[], harmless: ReadonlySet<string>): (text: string) => string | null {
  const spellings = names
    .flatMap((name) => name.terms.map((term) => ({ name, parts: term.split(" ") })))
    .sort((a, b) => b.parts.length - a.parts.length);
  const owners = new Map<string, string>();
  for (const { name, parts } of spellings) {
    const term = parts.join(" ");
    const owner = owners.get(term);
    if (owner !== undefined && owner !== name.id) throw new Error(`"${term}" is a spelling of both ${owner} and ${name.id}`);
    owners.set(term, name.id);
  }
  return (text) => {
    if (OPEN_MARK.test(text)) return null;
    const words = normalizeText(text).replace(SEPARATOR, " , ").split(" ").filter((word) => word !== "");
    const rest: string[] = [];
    let found: KnownName | undefined;
    for (let at = 0; at < words.length; ) {
      const word = words[at] ?? "";
      const known = spellings.find(({ parts }) => parts.every((part, offset) => matches(words[at + offset], part)));
      if (known === undefined) {
        rest.push(word);
      } else {
        if (found !== undefined && found !== known.name) return null;
        found = known.name;
      }
      at += known?.parts.length ?? 1;
    }
    const isHarmless = (word: string) => word === "," || harmless.has(word) || found?.beside?.has(word) === true;
    return found !== undefined && rest.every(isHarmless) ? found.id : null;
  };
}

/** A list of words written as one text. */
export const wordSet = (words: string): ReadonlySet<string> => new Set(words.split(" "));
