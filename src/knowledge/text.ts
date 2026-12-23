/**
 * Keyword matching over normalized text: the notation every rule table of the engine is written in.
 */

/**
 * Normalize free text for keyword matching: lower case, diacritics removed (NFD + strip combining
 * marks, plus "ł" -> "l" which NFD does not decompose), hyphens/underscores/slashes turned into
 * spaces and whitespace collapsed. "Płatności e-commerce" -> "platnosci e commerce".
 */
export function normalizeText(text: string): string {
  if (NORMALIZED.test(text)) return text;
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/ł/g, "l")
    .replace(/[-_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Words with nothing for normalizeText to change: most texts it is given were normalized before. */
const NORMALIZED = /^[a-z0-9|.,']+(?: [a-z0-9|.,']+)*$/;

/** `value` as a regular expression that matches it literally. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compile a keyword into a regular expression over normalized text.
 *
 * Notation: a trailing "*" marks a stem (prefix match, e.g. "rezerwac*" matches "rezerwacja",
 * "rezerwacje"); otherwise the keyword must be a whole word, optionally followed by an English
 * plural "s"/"es" ("map" matches "maps" but not "mapping"). A "*" inside a phrase marks a stem
 * word of the phrase ("wirtualn* asystent*" matches "wirtualnym asystentem"). Keywords must already
 * be normalized (no diacritics, spaces instead of hyphens). A match must always start at a word
 * boundary. A phrase ending in an article or possessive ("book a", "book your") takes no plural
 * tail: "Book as a gift card" and "Book yours today" are not "book a"/"book your". A single-word
 * term ("our", "a") keeps the tail ("ours", "as").
 */
const NO_PLURAL_LAST_WORD = /\s(?:a|an|the|your|our|my|their)$/;

const WORD_START = "(?<![a-z0-9])";

function compileTerm(term: string): RegExp {
  const stem = term.endsWith("*");
  const body = (stem ? term.slice(0, -1) : term)
    .split("*")
    .map(escapeRegExp)
    .join("[a-z0-9]*");
  const plural = stem || NO_PLURAL_LAST_WORD.test(term) ? "" : "(?:s|es)?";
  const tail = stem ? "" : `${plural}(?![a-z0-9])`;
  return new RegExp(`${WORD_START}${body}${tail}`);
}

const termCache = new Map<string, RegExp>();

/** {@link compileTerm} of a term, compiled once. */
export function cachedTerm(term: string): RegExp {
  let pattern = termCache.get(term);
  if (!pattern) {
    pattern = compileTerm(term);
    termCache.set(term, pattern);
  }
  return pattern;
}

/** One pattern that matches where any of the keywords does: trying them one by one takes most of the planning time. */
export const anyTerm = (terms: readonly string[]): RegExp =>
  new RegExp(`${WORD_START}(?:${terms.map((term) => compileTerm(term).source.slice(WORD_START.length)).join("|")})`);

/** The pattern of each keyword list that was used before; a list made for one call is not worth a pattern. */
const listCache = new WeakMap<readonly string[], RegExp | null>();

/** True when normalized `text` contains any keyword (see compileTerm for the notation). */
export const containsTerm = (text: string, terms: readonly string[]): boolean => hasTerm(normalizeText(text), terms);

/** containsTerm for a text that is normalized already. */
export function hasTerm(normalized: string, terms: readonly string[]): boolean {
  let pattern = listCache.get(terms);
  if (pattern === null) listCache.set(terms, (pattern = anyTerm(terms)));
  else if (pattern === undefined && terms.length > 3) listCache.set(terms, null);
  return pattern ? pattern.test(normalized) : terms.some((term) => cachedTerm(term).test(normalized));
}

/** `compute` with its results kept as long as the caller keeps the function: a long list names the same few things again. */
export function remembered<T>(compute: (text: string) => T): (text: string) => T {
  const known = new Map<string, { value: T }>();
  return (text) => {
    const entry = known.get(text) ?? { value: compute(text) };
    known.set(text, entry);
    return entry.value;
  };
}

/** Normalized `text` with every occurrence of the keywords replaced by a space. */
export function removeTerms(text: string, terms: readonly string[]): string {
  return terms.reduce(
    (result, term) =>
      result.replace(new RegExp(cachedTerm(term).source, "g"), " "),
    normalizeText(text),
  );
}

/** Words (normalized) that negate the capability wording after them. */
export const NEGATORS: ReadonlySet<string> = new Set([
  "no",
  "not",
  "without",
  "bez",
  "brak",
  "nie",
  "zadnych",
  "zadnego",
  "zadnej",
  "zadna",
  "zadne",
  "zaden",
]);
