/**
 * Language names and the plain statements of a site's language. A leaf module: the feature rules (features.ts
 * and features/) and locale.ts read it. All texts are normalized (see normalizeText).
 */

/** Language names (EN + PL, normalized stems) mapped to their BCP 47 tag. */
export const LANGUAGE_NAMES: ReadonlyArray<readonly [string, readonly string[]]> = [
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

const NAMES = LANGUAGE_NAMES.flatMap(([, names]) => names);
const ENGLISH_NAMES = NAMES.filter((name) => !name.endsWith("*"));
/** Polish adjective stems without the "*" ("angielsk"). */
const POLISH_STEMS = NAMES.filter((name) => name.endsWith("*")).map((name) => name.slice(0, -1));
const OTHER_POLISH_STEMS = POLISH_STEMS.filter((stem) => stem !== "polsk");
/** English and Polish, the languages a brief is written in: "Website in English" may name its own one. */
const BRIEF_LANGUAGES = ["english", "polish"];

/**
 * Keywords for one language version of the site ("Ukrainian version", "Wersja ukraińska", "Ukraińska wersja
 * strony"; the adjective first says less on its own: "Szwedzka wersja domku").
 * "Wersja polska" is left out: a Polish text says it of the site's own language (see siteLanguage), not of a second one.
 */
export const LANGUAGE_VERSION_TERMS: readonly string[] = [
  ...ENGLISH_NAMES.map((name) => `${name} version*`),
  ...["wersja", "wersji", "wersje"].flatMap((noun) => OTHER_POLISH_STEMS.map((stem) => `${noun} ${stem}*`)),
  ...["strony", "witryny", "serwisu", "jezykow*"].flatMap((what) =>
    OTHER_POLISH_STEMS.flatMap((stem) => [`${stem}a wersja ${what}`, `${stem}iej wersji ${what}`]),
  ),
];

/** Wording that names one language, by its name or as "w języku ...". */
export const ONE_LANGUAGE = new RegExp([...ENGLISH_NAMES, ...POLISH_STEMS, "w jezyku"].join("|"));

/**
 * Polish and another version ("Wersja polska i angielska", "Wersja polska, ukraińska"; clauses are joined by "|").
 * A bare genitive is left out, as a refusal takes it ("Bez wersji polskiej i ukraińskiej").
 */
export const POLISH_AND_OTHER_VERSION = new RegExp(
  `(?<![a-z0-9])(?:wersja|wersje|w wersji) polsk[a-z]* (?:i |oraz |\\| )?(?:${OTHER_POLISH_STEMS.join("|")})`,
);

const EN_LANGUAGE = `(${ENGLISH_NAMES.join("|")})(?: language)?`;
const PL_LANGUAGE = `(${POLISH_STEMS.join("|")})`;
const EN_SHOP = "(?:(?:online|web|internet) )?shop|online store|webshop|e ?shop";
const PL_SHOP = "sklep(?: (?:internetowy|online))?|internetowy sklep|e ?sklep";
/** One language of a list, and one with the shop after it ("English, German online shop"). */
export const LISTED_LANGUAGE = new RegExp(`^${EN_LANGUAGE}$`);
export const LANGUAGE_SHOP = new RegExp(`^${EN_LANGUAGE} (?:${EN_SHOP})$`);
/** The whole site, or the shop it is, as the subject; one page, a form or a service ("Workshops in English only") is none. */
const EN_SITE =
  `(?:(?:the|our|this|an?|new|simple|company|whole|entire|full) )*(?:web ?sites?|sites?|page|content|texts?|copy|${EN_SHOP})`;
const PL_SITE =
  `(?:(?:cala|nasza|nowa|prosta|cale|wszystkie|caly|nasz|nowy|prosty) )*(?:(?:strona|witryna)(?: (?:internetowa|www|firmowa))?|serwis|tresci|tresc|teksty|${PL_SHOP})`;
const EN_IS = "(?: (?:is|are|be|(?:will|should|must) (?:also )?be|to be|available|written|published|also))*";
const PL_IS = "(?: (?:jest|sa|bedzie|beda|ma byc|maja byc|musi byc|powinna byc|powinien byc|dostepn[aey]|takze|rowniez|tez))*";
const EN_ALSO = "(?:also )?";
const PL_ALSO = "(?:(?:takze|rowniez|tez) )?";
const EN_ONLY = "(?:only|just|exclusively|solely)";
const PL_ONLY = "(?:tylko|wylacznie|jedynie)";
const EN_SUBJECT = `(?:${EN_SITE}${EN_IS} (?:\\| )?)?${EN_ALSO}`;
const PL_SUBJECT = `(?:${PL_SITE}${PL_IS} (?:\\| )?)?${PL_ALSO}`;
const PL_VERSION_OF = "(?: (?:jezykowa|strony|witryny|serwisu))*";
/** Where a Polish text puts the language: "w języku angielskim", "po angielsku", "w wersji angielskiej". */
const plIn = (language: string): string[] => [
  `w jezyku ${language}im`,
  `po ${language}u`,
  `w wersji ${language}iej`,
  `w ${language}iej wersji`,
];

const anyOf = (patterns: readonly string[]): RegExp => new RegExp(`^(?:${patterns.join("|")})$`);

const EN_AND = "(?: (?:and |& |as well as )?| \\| (?:and )?)";
const PL_AND = "(?: (?:i |& |oraz )?| \\| (?:i |a )?)";
const EN_NEXT = `${EN_AND}${EN_ALSO}(?:in )?${EN_LANGUAGE}`;
const PL_NEXT = `${PL_AND}${PL_ALSO}(?:po )?${PL_LANGUAGE}u`;
const EN_TOO = "(?: too| as well)?";
/** The heading of a list of the site's languages; "Languages taught" and "Języki obce" name something else. */
const EN_LANGUAGES = "(?:(?:web ?)?site )?languages?(?: versions?)?";
const PL_LANGUAGES = "(?:jezyki?|wersje)(?: (?:jezykowe|strony|witryny|serwisu))*";
/**
 * A whole feature that names further languages of the site ("Strona po polsku i angielsku", "Strona po angielsku",
 * "Ukraińska wersja"). In English one language counts unless the brief may be written in it (see OWN_LANGUAGE).
 * A list counts under its heading only ("Languages: Polish and English"): a bare "Norwegian and English" may
 * be what a school teaches.
 */
export const FURTHER_LANGUAGES = anyOf([
  `${EN_SUBJECT}(?:available )?in (?:${ENGLISH_NAMES.filter((name) => !BRIEF_LANGUAGES.includes(name)).join("|")})(?: language)?${EN_TOO}`,
  `${PL_SUBJECT}(?:po (?:${OTHER_POLISH_STEMS.join("|")})u|w jezyku (?:${OTHER_POLISH_STEMS.join("|")})im)`,
  `${EN_SUBJECT}(?:available )?in (?:both )?${EN_LANGUAGE}(?:${EN_NEXT})+${EN_TOO}`,
  `${PL_SUBJECT}po ${PL_LANGUAGE}u(?:${PL_NEXT})+`,
  `${PL_SUBJECT}w jezyku ${PL_LANGUAGE}im(?:${PL_AND}${PL_ALSO}(?:w jezyku )?${PL_LANGUAGE}im)+`,
  `${EN_LANGUAGES} \\| ${EN_LANGUAGE}(?:${EN_AND}${EN_LANGUAGE})+`,
  `${PL_LANGUAGES} \\| ${PL_LANGUAGE}[aiy](?:${PL_AND}${PL_LANGUAGE}[aiy])+`,
  `(?:${OTHER_POLISH_STEMS.join("|")})a wersja`,
  `${PL_SUBJECT}w (?:${OTHER_POLISH_STEMS.join("|")})iej wersji`,
]);

/**
 * The heading of a list of language codes, over the text as written: normalizing drops the slashes and the capitals.
 * "Languages", "Trzy wersje językowe", "Strona wielojęzyczna", "Strona w trzech językach".
 */
const CODES_HEADING = new RegExp(
  `^(?:(?:(?:(?:web ?)?site in )?(?:two|three|four|[2-5]) )?${EN_LANGUAGES}|(?:multi-?|bi)lingual(?: (?:web ?)?site)?|(?:web ?)?site(?: in)?` +
    "|(?:(?:dwa|dwie|trzy|cztery|[2-5]|dodatkow[ea]) )?(?:j[eę]zyki?|wersj[ea])(?: (?:j[eę]zykow[ea]|strony|witryny|serwisu))*" +
    "|(?:(?:strona|witryna|serwis)(?: internetow[ay])? )?(?:wielo|dwu|tr[oó]j)j[eę]zyczn(?:[ay](?: (?:strona|witryna|serwis)(?: internetow[ay])?)?|o[sś][cć])" +
    "|(?:strona|witryna|serwis)(?: internetow[ay])? w(?: (?:dw[oó]ch|trzech|czterech|[2-5]))? j[eę]zykach|(?:strona|witryna)(?: internetowa)?)" +
    `\\s*(?:[:(–—-]\\s*)?(?=[a-z]{2}(?![\\p{L}\\p{N}]))`,
  "iu",
);
/** Country codes that clients write for the language. */
export const COUNTRY_CODES: Readonly<Record<string, string>> = { ua: "uk", cz: "cs" };
/** Between two codes, in a text whose runs of white space are single spaces. */
const CODE_SEPARATOR = / ?[/,;|+&] ?(?:(?:and|i|oraz) )?| (?:and|i|oraz) /;

/**
 * The languages of a feature that is nothing but a list of at least two language codes ("PL / EN / DE", "Languages:
 * EN, DE"), in its order; undefined for anything else. Without a heading the codes must be capitals, and "UK", "UA" or
 * "CZ" next to no "EN" may be the country.
 */
export function languageCodes(source: string): string[] | undefined {
  const text = source.replace(/\s+/g, " ").trim().replace(/[.!]$/, "").replace(/^\((.*)\)$/, "$1");
  const list = text.replace(CODES_HEADING, "");
  const headed = list !== text;
  const codes = (headed ? list.replace(/\)$/, "") : list).split(CODE_SEPARATOR);
  const written = codes.map((code) => code.toLowerCase());
  const tags = [...new Set(written.map((code) => COUNTRY_CODES[code] ?? code))];
  if (tags.length < 2 || !tags.every((tag) => LANGUAGE_NAMES.some(([known]) => known === tag))) return undefined;
  const bareSite = /^(?:strona|witryna|(?:web ?)?site)(?: internetowa| in)? ?[:(–—-]? ?$/iu.test(text.slice(0, text.length - list.length));
  const maybeCountries = !tags.includes("en") && written.some((code) => code === "uk" || code in COUNTRY_CODES);
  if ((!headed || bareSite) && (maybeCountries || codes.some((code) => code !== code.toUpperCase()))) return undefined;
  return tags;
}

/** A clause that says the site is in one language only ("Site in English only", "Strona tylko po angielsku"). */
const ONLY_LANGUAGE = anyOf([
  `${EN_SUBJECT}${EN_ONLY} (?:available )?in (?:the )?${EN_LANGUAGE}`,
  `${EN_SUBJECT}in (?:the )?${EN_LANGUAGE} only`,
  `${EN_SUBJECT}${EN_LANGUAGE}(?: version)? only(?: (?:web ?site|site|version|content))?`,
  `${EN_ONLY} (?:the |an )?${EN_LANGUAGE}(?: version)?`,
  ...plIn(PL_LANGUAGE).flatMap((where) => [
    `${PL_SUBJECT}${PL_ONLY} (?:dostepna )?${where}`,
    `${PL_SUBJECT}${where} ${PL_ONLY}`,
  ]),
  `${PL_SUBJECT}${PL_ONLY} (?:jezyk )?${PL_LANGUAGE}i`,
  `${PL_ONLY} (?:wersja ${PL_LANGUAGE}a|${PL_LANGUAGE}a wersja)${PL_VERSION_OF}`,
]);
/**
 * A whole feature that gives the site's language under its heading ("Język strony: polski"). A heading without the
 * site counts for the languages of a brief only: "Język: angielski" may be what a tutor teaches.
 */
const HEADED_LANGUAGE = anyOf([
  `(?:web ?)?site language \\| ${EN_LANGUAGE}`,
  `language \\| (${BRIEF_LANGUAGES.join("|")})`,
  `jezyk (?:strony|witryny|serwisu) \\| ${PL_LANGUAGE}i`,
  "jezyk \\| (polsk)i",
]);
const PL_TOO_FIRST = "(?:(?:i|oraz|plus|takze|rowniez|tez) )*";
const PL_TOO_LAST = "(?: (?:tez|takze|rowniez))?";
/** A whole sentence that names language versions and nothing else, as notes put it ("Wersja ukraińska", "Also a German version"). */
export const LANGUAGE_VERSIONS = anyOf([
  `(?:(?:and|also|plus|an?|the) )*${EN_LANGUAGE}(?:${EN_AND}${EN_LANGUAGE})* versions?(?: of the (?:web ?)?site)?${EN_TOO}`,
  `${PL_TOO_FIRST}wersj[aei]${PL_VERSION_OF} ${PL_LANGUAGE}[a-z]{1,3}(?:${PL_AND}${PL_LANGUAGE}[a-z]{1,3})*${PL_VERSION_OF}${PL_TOO_LAST}`,
  `${PL_TOO_FIRST}${PL_LANGUAGE}a(?:${PL_AND}${PL_LANGUAGE}a)* wersja${PL_VERSION_OF}${PL_TOO_LAST}`,
  `${PL_TOO_FIRST}wersja${PL_VERSION_OF} (?:po ${PL_LANGUAGE}u|w jezyku ${PL_LANGUAGE}im)${PL_TOO_LAST}`,
]);
/**
 * A clause that names what may be the site's own language: Polish in a Polish text ("Wersja polska", "Strona po
 * polsku"), either language of a brief in an English one ("Website in English").
 */
const OWN_LANGUAGE = anyOf([
  `${EN_SUBJECT}(?:available )?in (${BRIEF_LANGUAGES.join("|")})(?: language)?${EN_TOO}`,
  ...plIn("polsk").map((where) => `${PL_SUBJECT}${where}`),
  `(?:wersja polska|polska wersja|wersja w jezyku polskim)${PL_VERSION_OF}`,
]);
/** A refused version that the keywords do not take away ("Bez wersji polskiej", "Bez angielskiej wersji"). */
const NO_VERSION = `(?:bez|brak) (?:wersji polskiej|(?:${POLISH_STEMS.join("|")})iej wersji)${PL_VERSION_OF}`;
export const REFUSED_VERSION = anyOf([NO_VERSION]);
/** What may stand beside the statement: the site or shop, or a refusal of translations the keywords do not take away. */
const BESIDE_LANGUAGE = anyOf([EN_SITE, PL_SITE, "bez tlumaczen", NO_VERSION]);
/** "For now" beside the statement: the site starts in that one language ("Na razie tylko po polsku"). */
const FOR_NOW = /^(?:na razie|na poczatek|na start) | (?:for now|at first|at launch|initially|na razie|na poczatek|na start)$/;

export interface SiteLanguage {
  tag: string;
  /** True for "only in ...": the site has this one language, whatever the brief is written in. */
  only: boolean;
}

const tagOf = (name: string): string | undefined =>
  LANGUAGE_NAMES.find(([, names]) => names.includes(name) || names.includes(`${name}*`))?.[0];

/**
 * The language that the clauses of a feature plainly state for the whole site ("Strona tylko w języku
 * angielskim", "Simple website, English only", "Wersja polska"); undefined when they say anything else.
 */
export function siteLanguage(clauses: readonly string[]): SiteLanguage | undefined {
  const [statement, ...others] = clauses.filter((clause) => !BESIDE_LANGUAGE.test(clause));
  if (statement === undefined) return undefined;
  const headed = HEADED_LANGUAGE.exec(clauses.join(" | "));
  if (headed === null && others.length > 0) return undefined;
  const name = (headed ?? ONLY_LANGUAGE.exec(statement.replace(FOR_NOW, "")))?.slice(1).find((group) => group !== undefined);
  if (name !== undefined) {
    const tag = tagOf(name);
    return tag === undefined ? undefined : { tag, only: true };
  }
  const own = OWN_LANGUAGE.exec(statement);
  return own === null ? undefined : { tag: tagOf(own[1] ?? "polish") ?? "pl", only: false };
}
