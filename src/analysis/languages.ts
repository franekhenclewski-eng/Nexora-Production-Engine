/**
 * Language names and the plain statements of a site's language. A leaf module: it imports nothing. All texts are
 * normalized (see normalizeText).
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
  ["el", ["greek", "greck*"]],
  ["bg", ["bulgarian", "bulgarsk*"]],
  ["hr", ["croatian", "chorwack*"]],
  ["sr", ["serbian", "serbsk*"]],
  ["sl", ["slovenian", "slovene", "slowensk*"]],
  ["et", ["estonian", "estonsk*"]],
  ["lv", ["latvian", "lotewsk*"]],
  ["be", ["belarusian", "bialorusk*"]],
  ["tr", ["turkish", "tureck*"]],
  ["he", ["hebrew", "hebrajsk*"]],
  ["fa", ["persian", "farsi", "persk*"]],
  ["ko", ["korean", "koreansk*"]],
  ["vi", ["vietnamese", "wietnamsk*"]],
  ["hi", ["hindi"]],
  ["ur", ["urdu"]],
  ["bn", ["bengali", "bengalsk*"]],
  ["th", ["thai", "tajsk*"]],
  ["id", ["indonesian", "indonezyjsk*"]],
  ["ka", ["georgian", "gruzinsk*"]],
  ["hy", ["armenian", "ormiansk*"]],
  ["kk", ["kazakh", "kazachsk*"]],
  ["sq", ["albanian", "albansk*"]],
  ["mk", ["macedonian", "macedonsk*"]],
  ["ca", ["catalan", "katalonsk*"]],
  ["ga", ["irish", "irlandzk*"]],
  ["cy", ["welsh", "walijsk*"]],
  ["is", ["icelandic", "islandzk*"]],
];
/** Codes that a list of bare capitals may mean as languages; "HR" or "ID" beside no "EN" is rather something else ("IT / HR"). */
const PLAIN_CODES: ReadonlySet<string> = new Set("en pl de fr es it uk ru cs sk lt nl pt sv no da fi hu ro zh ja ar".split(" "));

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
  `${PL_SUBJECT}w jezyk(?:u|ach) ${PL_LANGUAGE}im(?:${PL_AND}${PL_ALSO}(?:w jezyku )?${PL_LANGUAGE}im)+`,
  `${EN_LANGUAGES} \\| ${EN_LANGUAGE}(?:${EN_AND}${EN_LANGUAGE})+`,
  `${PL_LANGUAGES} \\| ${PL_LANGUAGE}[aiy](?:${PL_AND}${PL_LANGUAGE}[aiy])+`,
  `(?:${OTHER_POLISH_STEMS.join("|")})a wersja`,
  `${PL_SUBJECT}w (?:${OTHER_POLISH_STEMS.join("|")})iej wersji`,
  // "Website translated into Norwegian", "Tłumaczenie strony na angielski", "Second language: Slovenian".
  `(?:${EN_SITE}${EN_IS} translated|translations? of ${EN_SITE}|${EN_SITE} translations?) (?:in)?to ${EN_LANGUAGE}(?:${EN_AND}${EN_LANGUAGE})*`,
  `(?:${PL_SITE}${PL_IS} przetlumaczon[aey]|(?:prze)?tlumaczeni[ae] (?:calej )?(?:strony|witryny|serwisu)(?: internetow[a-z]+)?) na (?:jezyki? )?${PL_LANGUAGE}i(?:${PL_AND}(?:na )?${PL_LANGUAGE}i)*`,
  `(?:second|third|additional|further|extra) (?:site )?languages?(?: versions?)? \\| ${EN_LANGUAGE}(?:${EN_AND}${EN_LANGUAGE})*`,
  `(?:dodatkow[ye]|drugi|trzeci|kolejn[ye]) (?:jezyki?|wersj[ae] jezykow[ae])(?: (?:strony|witryny|serwisu))? \\| ${PL_LANGUAGE}[aiy](?:${PL_AND}${PL_LANGUAGE}[aiy])*`,
]);

/**
 * The heading of a list of language codes, over the text as written: normalizing drops the slashes and the capitals.
 * "Languages", "Trzy wersje językowe", "Strona wielojęzyczna", "Strona w trzech językach"; the word for "languages" or
 * "versions" in other languages as well ("Sprachen", "Langues", "Verze"), because the codes are the same everywhere.
 */
const HEADING_ELSEWHERE =
  "sprach(?:en|versionen)|langues?|versions(?: linguistiques)?|idiomas?|l[ií]nguas?|lingue|versiones|vers[oõ]es|versioni|talen|taalversies|spr[aå]k|spr[aå]kversioner|sprog|kielet|kieliversiot|jazyk(?:y|ov[eé] (?:verze|verzie))|verze|verzie|jezici|jeziki|verzije|" +
  "nyelvek|limbi|diller|kalbos|valodas|keeled|мови|мовні версії|версії|языки|языковые версии|версии|езици|језици|γλώσσες";
const CODES_HEADING = new RegExp(
  `^(?:(?:(?:(?:web ?)?site in )?(?:two|three|four|[2-5]) )?${EN_LANGUAGES}|(?:multi-?|bi)lingual(?: (?:web ?)?site)?|(?:web ?)?site(?: in)?` +
    "|(?:(?:dwa|dwie|trzy|cztery|[2-5]|dodatkow[ea]) )?(?:j[eę]zyki?|wersj[ea])(?: (?:j[eę]zykow[ea]|strony|witryny|serwisu))*" +
    "|(?:(?:strona|witryna|serwis)(?: internetow[ay])? )?(?:wielo|dwu|tr[oó]j)j[eę]zyczn(?:[ay](?: (?:strona|witryna|serwis)(?: internetow[ay])?)?|o[sś][cć])" +
    `|(?:strona|witryna|serwis)(?: internetow[ay])? w(?: (?:dw[oó]ch|trzech|czterech|[2-5]))? j[eę]zykach|(?:strona|witryna)(?: internetowa)?|${HEADING_ELSEWHERE})` +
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
  const maybeOther = !tags.includes("en") && !tags.every((tag) => PLAIN_CODES.has(tag));
  if ((!headed || bareSite) && (maybeCountries || maybeOther || codes.some((code) => code !== code.toUpperCase()))) return undefined;
  return tags;
}

/** One version of the site by its code ("Wersja EN", "DE version"); the codes are capitals, and "UK" may be the country. */
const ONE_VERSION = /^(?:(?:oraz|also|plus|dodatkow[aoy]|dodatkowa) )?(?:(?:[Ww]ersj[aei]|[Vv]ersion)(?: (?:j[eę]zykow[ae]|strony|witryny|serwisu))?(?: ?[:(–—-])? ?(?<after>[A-Z]{2})\)?|(?<before>[A-Z]{2})[ -](?:[Vv]ersion|[Ww]ersja))[.!]?$/;
/** The language of such a wish; undefined for anything else, and for "Wersja PL", which a Polish text says of its own language. */
export function versionCode(source: string): string | undefined {
  const found = ONE_VERSION.exec(source.replace(/\s+/g, " ").trim())?.groups;
  const code = (found?.after ?? found?.before)?.toLowerCase();
  if (code === undefined || code === "uk" || (code === "pl" && /wersj/i.test(source))) return undefined;
  const tag = COUNTRY_CODES[code] ?? code;
  return LANGUAGE_NAMES.some(([known]) => known === tag) ? tag : undefined;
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
  `(?:wersja polska|polska wersja|wersja w jezyku polskim|wersja pl)${PL_VERSION_OF}`,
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

/** The language that a word names, also in a Polish form ("polsku", "polska"). */
export const tagOf = (word: string): string | undefined =>
  LANGUAGE_NAMES.find(([, names]) => names.some((name) => (name.endsWith("*") ? word.startsWith(name.slice(0, -1)) : word === name)))?.[0];
/** Whether any word of a text is the name of a language. */
export const namesLanguage = (text: string): boolean => text.split(" ").some((word) => tagOf(word) !== undefined);

const EN_LANGUAGE_LIST = `${EN_LANGUAGE}(?: (?:and |& )?(?:in )?${EN_LANGUAGE})*`;
const PL_IN = `(?:po ${PL_LANGUAGE}u|w (?:jezyku|jezykach) ${PL_LANGUAGE}im|w wersji(?: jezykowej)? ${PL_LANGUAGE}iej|w ${PL_LANGUAGE}iej wersji(?: jezykowej)?|wersja(?: jezykowa)? ${PL_LANGUAGE}a|${PL_LANGUAGE}a wersja(?: jezykowa)?)`;
/**
 * The end of a wish for a page that says in which languages it is ("Careers page only in English", "Cennik w wersji polskiej i
 * angielskiej"), or that it is not translated. Over its normalized words, joined by single spaces.
 */
export const PAGE_LANGUAGES = new RegExp(
  ` (?:${[
    `(?:${EN_ONLY} )?(?:available )?(?:${EN_ONLY} )?in (?:both )?(?:the )?${EN_LANGUAGE_LIST}(?: versions?)?(?: ${EN_ONLY})?`,
    `${EN_ONLY} (?:the )?${EN_LANGUAGE_LIST}(?: versions?)?`,
    `${EN_LANGUAGE_LIST}(?: versions?)? ${EN_ONLY}`,
    `(?:${PL_ONLY} )?(?:dostepn[aey] )?(?:${PL_ONLY} )?${PL_IN}(?: (?:(?:i|oraz) )?(?:${PL_IN}|${PL_LANGUAGE}(?:u|im|iej|a)))*(?: ${PL_ONLY})?`,
    `${PL_ONLY} ${PL_LANGUAGE}i`,
    "(?:without|no) translations?",
    "(?:not translated|untranslated)",
    "bez tlumaczen(?:ia)?",
    "nie ?tlumaczon[aey]",
    `(?:without|no) (?:an? |the )?${EN_LANGUAGE} (?:versions?|translations?)`,
    `(?:bez|brak) (?:wersji ${PL_LANGUAGE}iej|${PL_LANGUAGE}iej wersji|wersji w jezyku ${PL_LANGUAGE}im)`,
  ].join("|")})$`,
);
/** Whether the words of PAGE_LANGUAGES hold "only". */
export const saysOnly = (phrase: string): boolean => new RegExp(`(?<![a-z])(?:${EN_ONLY}|${PL_ONLY})(?![a-z])`).test(phrase);
/** A time beside them: the page starts in those languages, and the plan is about the start ("Kariera na razie tylko po polsku"). */
export const TIME_BESIDE = / (?:for now|at first|at launch|initially|na razie|na poczatek|na start|poki co)$/;
/**
 * Anywhere in a wish: words that limit something to a language or refuse its translation ("English-only careers page", "Bez
 * tłumaczeń bloga"). "Only Polish cuisine" does not: there the name of the language belongs to what follows.
 */
export const LIMITS_LANGUAGES = new RegExp(
  `(?<![a-z])(?:${[
    `(?:(?:not )?${EN_ONLY} )?(?:available )?in (?:the )?${EN_LANGUAGE}(?: versions?)? ${EN_ONLY}`,
    `(?:not )?${EN_ONLY} (?:available )?in (?:the )?${EN_LANGUAGE}`,
    `not (?:available )?in (?:the )?${EN_LANGUAGE}`,
    `${EN_LANGUAGE}(?: versions?)? ${EN_ONLY}`,
    `${EN_ONLY} (?:the |an? )?${EN_LANGUAGE}(?: versions?|$)`,
    `(?:nie )?${PL_ONLY} (?:(?:dostepn[aey]|na razie) )*${PL_IN}`,
    `${PL_IN} ${PL_ONLY}`,
    `nie (?:po ${PL_LANGUAGE}u|w (?:jezyku|wersji) ${PL_LANGUAGE}(?:im|iej))`,
    `${PL_ONLY} (?:jezyk )?${PL_LANGUAGE}i(?=$| [|])`,
    "(?:without|no) (?:any )?translations?|not translated|untranslated|bez tlumaczen(?:ia)?|nie ?tlumaczon[aey]",
    `(?:without|no) (?:an? |the )?${EN_LANGUAGE} (?:versions?|translations?)`,
    `(?:bez|brak) (?:wersji ${PL_LANGUAGE}iej|${PL_LANGUAGE}iej wersji|wersji w jezyku ${PL_LANGUAGE}im)`,
  ].join("|")})(?![a-z])`,
);
/** The site itself, as the rest of a wish that is no page of it. */
export const ONLY_SITE = anyOf([`(?:the |our )?(?:${EN_SITE})`, PL_SITE]);
/** The subject of a wish for a page in only some languages ("Kariera tylko w polskiej wersji językowej"), normalized; undefined for any other. */
export function limitedSubject(text: string): string | undefined {
  const plain = text.replaceAll(" | ", " ").replace(TIME_BESIDE, "");
  const phrase = PAGE_LANGUAGES.exec(plain)?.[0];
  return phrase !== undefined && saysOnly(phrase) ? plain.slice(0, -phrase.length).replace(TIME_BESIDE, "") : undefined;
}

// --- translators ----------------------------------------------------------------------------------------------------------

const TRANSLATING =
  "translations?|translating|translators?|interpreting|interpretation|interpreters?|proofreading|transcription|subtitling|locali[sz]ation|tlumacz[a-z]*|korekt[ay]|transkrypcj[aie]|lokalizacj[aie]";
/** What a translation is of or for: it tells the work of a translator from a site in several languages. */
const TRANSLATED =
  "legal|medical|technical|literary|certified|sworn|speciali[sz]ed|specialist|written|oral|simultaneous|consecutive|conference|business|commercial|academic|scientific|patent|financial|audiovisual|court|liaison|documents?|contracts?|manuals?|certificates?|diplomas?|books?|" +
  "(?:prawn|prawnicz|medyczn|techniczn|literack|przysiegl|uwierzytelni|poswiadczon|specjalistyczn|pisemn|ustn|symultaniczn|konsekutywn|konferencyjn|biznesow|handlow|naukow|akademick|patentow|finansow|audiowizualn|sadow|dokument|umow|dyplom|swiadectw|instrukcj)[a-z]*|tekstow|aktow|ksiazek";
const BESIDE_TRANSLATING =
  "and|of|for|from|to|into|between|in|both|the|a|an|our|your|i|z|w|services?|offer|agency|agencies|bureau|office|multilingual|languages?|professional|express|urgent|ordinary|standard|texts?|companies|individuals|[a-z]{2}|\\d+|\\||" +
  "oraz|dla|jezyk[a-z]*|biuro|biura|agencja|oferta|uslugi|zwykle|profesjonalne|ekspresowe|pilne|firm|osob|klientow|prywatnych|indywidualnych";
const LANGUAGE_WORDS = [...ENGLISH_NAMES, ...POLISH_STEMS.map((stem) => `${stem}[a-z]*`)].join("|");
const ONLY_TRANSLATING = new RegExp(`^(?:(?:${TRANSLATING}|${TRANSLATED}|${LANGUAGE_WORDS}|${BESIDE_TRANSLATING})(?: |$))+$`);
const NAMES_TRANSLATING = new RegExp(`(?<![a-z])(?:${TRANSLATING})(?![a-z])`);
const TRANSLATORS_WORK = new RegExp(
  `(?<![a-z])(?:${TRANSLATED}|translation (?:agency|agencies|bureau|office)|from (?:${LANGUAGE_WORDS})|interpret[a-z]*|z (?:jezyka )?(?:${LANGUAGE_WORDS})|tlumacz[a-z]* (?:jezyk[a-z]* )?(?:${LANGUAGE_WORDS}))(?![a-z])`,
);
/** The offer of a translator ("Legal translations into English and French", "Tłumaczenia z angielskiego"), and nothing beside it. */
export const offersTranslation = (text: string): boolean => ONLY_TRANSLATING.test(text) && NAMES_TRANSLATING.test(text) && TRANSLATORS_WORK.test(text);
/** People and their help in several languages ("Multilingual staff", "Obsługa wielojęzyczna"): no version of the site by itself (see speaksOfPeople). */
export const MULTILINGUAL_PEOPLE =
  /(?<![a-z])(?:(?:multilingual|bilingual) (?:staff|team|guides?|doctors?|nurses?|teachers?|reception|receptionists?|assistants?|customer (?:service|care|support)|call cent(?:re|er)|speakers?|translat[a-z]*|interpret[a-z]*|kindergartens?|schools?|classes)|(?:wieloj|dwuj)ezyczn[a-z]* (?:obslug|personel|zespol|kadr|przewodni|lekarz|recepcj|konsultant|tlumacz|przedszkol|szkol|zlob|klas)[a-z]*|(?:obslug|personel|zespol|kadr|przewodni|recepcj|przedszkol|szkol|zlob|klas)[a-z]* (?:wieloj|dwuj)ezyczn[a-z]*)(?![a-z])/g;
const SITE_OF_PEOPLE = /(?<![a-z])(?:web ?sites?|sites?|homepage|stron[aey]|witryn[aey]|serwis)(?![a-z])/;
/** Whether the site itself, or the languages of it, stand in a clause beside such people ("Bilingual school website", "Strona szkoły dwujęzycznej"). */
export const namesSiteOfPeople = (text: string): boolean => text.search(MULTILINGUAL_PEOPLE) >= 0 && text.split(" | ").some((clause) => clause.search(MULTILINGUAL_PEOPLE) >= 0 && SITE_OF_PEOPLE.test(clause));
/** The clauses of a feature without those people, as far as something is left. */
export const besidePeople = (text: string): string[] =>
  text
    .split(" | ")
    .map((clause) => clause.replace(MULTILINGUAL_PEOPLE, " ").replace(/ {2,}/g, " ").trim().replace(/^(?:and|with|i|oraz|z) | (?:and|with|i|oraz|z)$/g, ""))
    .filter((clause) => clause !== "");
const HEADED_LANGUAGES = anyOf([`(?:working )?languages \\| ${EN_LANGUAGE}(?:${EN_AND}${EN_LANGUAGE})+`, `jezyki(?: (?:tlumaczen|robocze|obce))? \\| ${PL_LANGUAGE}[aiy](?:${PL_AND}${PL_LANGUAGE}[aiy])+`]);
const SITE_WORDS = /(?<![a-z])(?:web ?sites?|sites?|pages?|versions?|multilingual|bilingual|stron[a-z]*|witryn[a-z]*|serwis[a-z]*|wersj[a-z]*|(?:wielo|dwu)jezyczn[a-z]*)(?![a-z])/;
/** What a translator lists as languages of the work ("Languages: English, German"), where anybody else means the site. */
export const listsWorkingLanguages = (text: string): boolean => HEADED_LANGUAGES.test(text);
/** A wish of a translator that is about the work: the site is not named. */
export const isTranslatorsWork = (text: string): boolean => listsWorkingLanguages(text) || (NAMES_TRANSLATING.test(text) && !SITE_WORDS.test(text));
const TRANSLATOR =
  "(?:translators?|interpreters?|(?:translation|interpreting)(?: and (?:interpreting|localisation|localization))? (?:agency|agencies|bureau|office|company|studio|business|services?)|" +
  "(?:biur|agencj|kancelari|firm)[a-z]* tlumacz[a-z]*|tlumacz(?:a|y|ka|ki|em|ow|om)?|uslug[a-z]* tlumaczeniow[a-z]*)";
/** What only bears the name: a program, or something for those who translate ("AI translator app", "Python interpreter"). */
const NO_TRANSLATOR =
  /(?<![a-z])(?:apps?|aplikacj[a-z]*|software|saas|plugins?|widgets?|tools?|devices?|python|ruby|javascript|ai|gpt|machine|online translator|wtyczk[a-z]*|oprogramowan[a-z]*|program(?:u|y)?)(?![a-z])/;
/** In a sentence also what is made or held for translators. */
const FOR_TRANSLATORS = /(?<![a-z])(?:training|courses?|jobs?|equipment|booths?|rooms?|szkolen[a-z]*|kurs[a-z]*)(?![a-z])/;
/** Words that lead away from the client: to a part of the offer, to others, or to what the client looks for. */
const LEADS_ELSEWHERE =
  "(?:for|with|of|and|or|to|by|in|at|that|where|who|we|you|they|our|also|can|bring|need|have|use|using|hire|find|book|offer[a-z]*|work[a-z]*|looking|dla|z|ze|i|oraz|lub|do|w|na|przez|tez|takze|rowniez|mamy|oferuj[a-z]*|szukam[a-z]*|zatrudnia[a-z]*|korzysta[a-z]*|wspolprac[a-z]*)";
const NAMES_TRANSLATOR = new RegExp(`(?<![a-z])${TRANSLATOR}(?![a-z])`);
/**
 * The text says that the client is one: it begins with the trade, the site is "of" or "for" one, or somebody says "we are". Up
 * to four words that describe the trade may stand between ("website of a sworn German translator"), and none that leads to
 * something else ("website for a clinic with interpreters").
 */
const IS_TRANSLATOR = new RegExp(
  "(?:^|(?<![a-z])(?:(?:web ?)?sites?|pages?|homepage|portfolio) (?:of|for) |(?<![a-z])(?:stron[aey]|witryn[aey]|wizytowk[aei]|serwis)(?: (?:internetow[a-z]*|www|firmow[a-z]*|wizytowk[a-z]*))*(?: dla)? |" +
    "(?<![a-z])(?:we are|i am|i['’]m|we run|i run|we work as|i work as|jestem|jestesmy|prowadz(?:e|imy)|pracuje jako) )" +
    `(?:(?!${LEADS_ELSEWHERE}(?![a-z]))[a-z]+ ){0,4}${TRANSLATOR}(?![a-z])`,
);
/** Whether the trade of the client, in the words of its industry, or its name is that of a translator. */
export const isTranslatingTrade = (text: string): boolean => (NAMES_TRANSLATOR.test(text) || /(?<![a-z])(?:translations?|tlumaczenia)$/.test(text)) && !NO_TRANSLATOR.test(text);
/** Whether a text about the client says that it is one; one named in passing ("patients can bring an interpreter") says nothing. */
export const saysTranslator = (text: string): boolean => text.split(/[.,;:!?()|\n]| - /).some((clause) => IS_TRANSLATOR.test(clause.trim()) && !NO_TRANSLATOR.test(clause) && !FOR_TRANSLATORS.test(clause));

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
