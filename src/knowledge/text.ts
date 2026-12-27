/**
 * Keyword matching over normalized text: the notation every rule table of the engine is written in.
 */

/**
 * Normalize free text for keyword matching: lower case, diacritics of Latin letters removed (NFD + strip
 * combining marks, plus "ł" -> "l" which NFD does not decompose), hyphens/underscores/slashes turned into
 * spaces and whitespace collapsed. "Płatności e-commerce" -> "platnosci e commerce". The marks of other
 * scripts stay: in Thai, Hindi or Japanese they tell one word from another.
 */
export function normalizeText(text: string): string {
  if (NORMALIZED.test(text)) return text;
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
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
 * term ("our", "a") keeps the tail ("ours", "as"). A product named by an ordinary word (ORDINARY_USES)
 * is not matched where the words around it show the ordinary meaning, and takes no plural tail either.
 */
const NO_PLURAL_LAST_WORD = /\s(?:a|an|the|your|our|my|their)$/;

const WORD_START = "(?<![a-z0-9])";

/**
 * Products of the keyword tables whose name is an ordinary word too: the words right before or after it that show
 * the ordinary meaning ("sanity checks", "town square"). Not a full list: any other use counts as the product.
 */
const ORDINARY_USES: ReadonlyMap<string, { before?: string; after?: string }> = new Map([
  ["sanity", { after: "check|test" }],
  [
    "payload",
    {
      before: "request|response|json|xml|api|http|webhook|event|data|form|page|initial|javascript|js|total|max|maximum",
      after: "size|limit|under|below|over|weight|budget|of|validation",
    },
  ],
  [
    "square",
    {
      before: "town|market|city|village|public|main|central|per|on the|at the|in the",
      after: "met|foot|feet|inch|kilomet|m |km|cm|image|photo|picture|logo|icon|crop|format|layout|shape|corner|tile|grid|button|thumbnail",
    },
  ],
  ["paddle", { before: "stand up|kayak|canoe", after: "tennis|board|boat|court|steamer|sport|club" }],
  ["mews", { before: "cobbled|converted|historic|quiet|victorian|in a", after: "house|home|cottage|street|apartment|flat|building|development" }],
  ["acuity*", { before: "visual|hearing|mental" }],
  ["hugo", { after: "boss" }],
]);

function compileTerm(term: string): RegExp {
  const stem = term.endsWith("*");
  const body = (stem ? term.slice(0, -1) : term)
    .split("*")
    .map(escapeRegExp)
    .join("[a-z0-9]*");
  const ordinary = ORDINARY_USES.get(term);
  const plural = stem || ordinary || NO_PLURAL_LAST_WORD.test(term) ? "" : "(?:s|es)?";
  const tail = stem ? "" : `${plural}(?![a-z0-9])`;
  const before = ordinary?.before ? `(?<!${WORD_START}(?:${ordinary.before}) )` : "";
  const after = ordinary?.after ? `(?! (?:${ordinary.after}))` : "";
  return new RegExp(`${WORD_START}${before}${body}${tail}${after}`);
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

/**
 * `compute` with its results kept as long as the caller keeps the function: a long list names the same few things again.
 * Nothing is dropped, so make one inside the call that needs it, never at module level: the texts of one brief are few.
 */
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

/** Not a refusal of what follows: "No-code API", "No limit on uploads", "Nie tylko forum". */
const NO_REFUSAL = "(?!(?:code|reply|shows?|more|limits?|limitu|limitow|ograniczen|only|tylko|przegap[a-z]*)(?![a-z]))";
/** Words between a negator and what it refuses: "We do not need a dashboard". */
const BEFORE_REFUSED = "(?:(?:an?|the|any|need(?: to)?|want(?: to)?|zadn[a-z]*|potrzebuj[a-z]*|chce(?:my)?|mozliwosci) )*";
/** What a site does without while the rest stays wanted: "No login photo upload", "No ads forum". */
const WAIVED = "(?:log in|login|registration|accounts?|ads|adverts|fees?)(?: (?:needed|required))?(?![a-z0-9])";
/**
 * A refusal takes only the word it stands before, because the clause may go on with a wish ("Bez wychodzenia z domu wyślij
 * dokumenty"). English names a thing with two words, so it takes both at the end of a clause ("No push notifications").
 */
const REFUSED = new RegExp(
  `(?<![^ ])(?:(?:no|without) ${NO_REFUSAL}${BEFORE_REFUSED}(?:${WAIVED}|[^ ]+(?: [^ ]+(?=$| (?:or|nor) ))?)|` +
    `(?:${[...NEGATORS].join("|")}|(?:do|does)n['’]?t) ${NO_REFUSAL}${BEFORE_REFUSED}[^ ]+)(?: (?:or|nor|ani|lub) [^ ]+)*`,
  "g",
);
/** One thing that is switched off: "Comments disabled", "Forum closed". Longer texts tell of something else ("Alerts when a road is closed"). */
const SWITCHED_OFF = /^(?:the )?[^ ]+ (?:(?:is|are|jest|sa) )?(?:disabled|turned off|switched off|closed|not (?:allowed|possible|available|needed)|unavailable|wylaczon[a-z]*|zamkniet[a-z]*|niedostepn[a-z]*|niemozliw[a-z]*)$/;

/** What a feature text asks for: without what it refuses and without a function that it says is switched off (normalized). */
export function withoutRefusals(text: string): string {
  return text
    .split(/[,;:.!?()\n]|\s[-–—]\s/)
    .map(normalizeText)
    .map((clause) => (SWITCHED_OFF.test(clause) ? "" : clause.replace(REFUSED, " ").trim()))
    .filter((clause) => clause !== "")
    .join(" | ");
}
