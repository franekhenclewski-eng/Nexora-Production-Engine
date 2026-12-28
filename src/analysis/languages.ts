/**
 * Language names and the plain statements of a site's language. It imports nothing but the reading of text. All
 * texts are normalized (see normalizeText) where nothing else is said.
 */
import { normalizeText } from "../knowledge/text.js";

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

/** "Second language: Spanish", "Drugi język: niemiecki": also the heading of a subject in a school, where nothing names the site. */
export const NUMBERED_LANGUAGE = /^(?:(?:second|third) languages?|(?:drugi|trzeci) jezyk) \|/;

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

/** Clauses before and behind the rest that begin with a refusal. */
const REFUSING = "(?:(?:and|but|i|ale|lecz|a) )?(?:no|not|without|bez|brak|nie|we (?:do not|don['’]?t) (?:want|need)) ";
const REFUSED_BEFORE = new RegExp(`^(?:${REFUSING}[^,;()]*[,;] ?)+`, "iu");
const BEGINS_REFUSING = new RegExp(`^ ?${REFUSING}`, "iu");
/** A refusal behind a dash or an "and", inside of a clause. */
const REFUSED_INSIDE = new RegExp(`(?: [-–—] | (?=(?:and|i) (?:no|bez) ))${REFUSING}`, "iu");
/**
 * A text without the refusals that end it. It is cut from its end, mark by mark, so that each clause is read once: one expression
 * for the whole row would try every way to share the dashes of a clause out between the refusals.
 */
function beforeRefusals(text: string): string {
  let end = text.length;
  for (;;) {
    const to = text[end - 1] === ")" ? end - 1 : end;
    let mark = to - 1;
    while (mark >= 0 && !/[,;()]/.test(text[mark] ?? "")) mark -= 1;
    const clause = text.slice(mark + 1, to);
    const opens = mark >= 0 && text[mark] !== ")";
    if (opens && BEGINS_REFUSING.test(clause)) {
      end = text[mark - 1] === " " ? mark - 1 : mark;
      continue;
    }
    const inside = REFUSED_INSIDE.exec(clause)?.index;
    if (inside === undefined) return text.slice(0, end);
    end = mark + 1 + inside;
    // Behind a bracket the refusals may go on before it ("PL/EN (no shop) - no blog").
    if (inside > 0 || opens) return text.slice(0, end);
  }
}
const besideRefusals = (source: string): string => beforeRefusals(source.replace(/\s+/g, " ").trim().replace(REFUSED_BEFORE, ""));

/**
 * The languages of a feature that is nothing but a list of at least two language codes ("PL / EN / DE", "Languages:
 * EN, DE"), in its order; undefined for anything else. Without a heading the codes must be capitals, and "UK", "UA" or
 * "CZ" next to no "EN" may be the country. What the wish refuses beside them ("PL/EN, bez sklepu") is left out.
 */
export function languageCodes(source: string): string[] | undefined {
  const text = besideRefusals(source).replace(/[.!]$/, "").replace(/^\((.*)\)$/, "$1");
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
const codeOfVersion = (source: string): string | undefined => {
  const found = ONE_VERSION.exec(besideRefusals(source))?.groups;
  return (found?.after ?? found?.before)?.toLowerCase();
};
/** "AR version" may be Arabic, and augmented reality at least as well: the question `locales` quotes it. */
export const isVersionInDoubt = (source: string): boolean => codeOfVersion(source) === "ar";
/** The language of such a wish; undefined for anything else, and for "Wersja PL", which a Polish text says of its own language. */
export function versionCode(source: string): string | undefined {
  const code = codeOfVersion(source);
  if (code === undefined || code === "uk" || code === "ar" || (code === "pl" && /wersj/i.test(source))) return undefined;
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
/** Another language refused beside the statement ("No Polish, only English", "Tylko po polsku, bez angielskiego"). */
const NO_LANGUAGE = `(?:no|not in|without) ${EN_LANGUAGE}|(?:bez|nie) (?:${PL_LANGUAGE}iego|po ${PL_LANGUAGE}u|w jezyku ${PL_LANGUAGE}im)`;
/** What may stand beside the statement: the site or shop, or a refusal of translations the keywords do not take away. */
const BESIDE_LANGUAGE = anyOf([EN_SITE, PL_SITE, "bez tlumaczen", NO_VERSION, NO_LANGUAGE]);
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

/** What Polish texts shorten the names of languages to. */
const SHORT_NAMES: Readonly<Record<string, string>> = { ang: "angielsk", niem: "niemieck", ukr: "ukraińsk", franc: "francusk", hiszp: "hiszpańsk", "wł": "włosk", ros: "rosyjsk" };
const SHORT = `(${Object.keys(SHORT_NAMES).join("|")})`;
/** "J." with a capital is a first name ("Biuro przy ul. J. Polskiego"), and an English name of a language behind it a surname ("Photos by J. English"). */
const IN_SHORT = /(?<!\p{L})([Ww]\s)?(?:j|[Jj][eę]z)\.\s?(\p{Ll}+)(\.?)/gu;
const POLISH_NAME = /[sc]k(?:i|iego|im|iemu)$/;
const BY_SHORT = new RegExp(`(?<!\\p{L})po ${SHORT}\\.`, "giu");
/** Alone "wł." is mostly "włączone" or "właściciel". */
const ALONE_SHORT = new RegExp(`(?<=[\\s([/,])(${Object.keys(SHORT_NAMES).filter((short) => short !== "wł").join("|")})(?:\\.(?=\\s?(?:[)\\]/,]|i\\s|$))|(?=[)\\]]))`, "giu");
/** `changed`: takes each name as it is written out, and as the client wrote it. */
function writeLanguagesOut(source: string, changed: (long: string, short: string) => void): string {
  if (!/[.)\]]/.test(source)) return source;
  const stem = (short: string): string | undefined => SHORT_NAMES[short.toLowerCase()];
  const write = (whole: string, long: string): string => {
    changed(long, whole);
    return long;
  };
  return source
    .replace(IN_SHORT, (whole, within: string | undefined, name: string, dot: string) => {
      const long = stem(name);
      const plain = normalizeText(name);
      if (long === undefined && !(POLISH_NAME.test(plain) && tagOf(plain) !== undefined)) return whole;
      return write(whole, `${within === undefined ? "języka" : `${within}języku`} ${long === undefined ? `${name}${dot}` : `${long}${within === undefined ? "iego" : "im"}`}`);
    })
    .replace(BY_SHORT, (whole, name: string) => (stem(name) === undefined ? whole : write(whole, `po ${stem(name) ?? ""}u`)))
    .replace(ALONE_SHORT, (whole, name: string) => (stem(name) === undefined ? whole : write(whole, `${stem(name) ?? ""}i`)));
}
/**
 * A wish with the names of languages written out, so that no full stop cuts it: "Oferta w jęz. ang." is one "w języku angielskim".
 * Only to read a language: a title keeps the words of the client (inWordsOf).
 */
export const withLanguagesWritten = (source: string): string => writeLanguagesOut(source, () => undefined);
/** A part of a wish that was read with the languages written out, in the words of the `source` again. */
export function inWordsOf(source: string, part: string): string {
  let said = part;
  writeLanguagesOut(source, (long, short) => {
    // Without the words before it ("Chcemy jęz. ang. na stronie") a part begins with a capital.
    said = said.replaceAll(long, () => short).replace(new RegExp(`^${long}`, "iu"), () => short.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()));
  });
  return said;
}

const EN_LANGUAGE_LIST = `${EN_LANGUAGE}(?: (?:and |& )?(?:in )?${EN_LANGUAGE})*`;
const PL_IN = `(?:po ${PL_LANGUAGE}u|w (?:jezyku|jezykach) ${PL_LANGUAGE}im|w wersji(?: jezykowej)? ${PL_LANGUAGE}iej|w ${PL_LANGUAGE}iej wersji(?: jezykowej)?|wersja(?: jezykowa)? ${PL_LANGUAGE}a|${PL_LANGUAGE}a wersja(?: jezykowa)?)`;
/**
 * The end of a wish for a page that says in which languages it is ("Careers page only in English", "Cennik w wersji polskiej i
 * angielskiej"), or that it is not translated. Over its normalized words, joined by single spaces.
 */
const PAGE_LANGUAGES = new RegExp(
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
const TIME_BESIDE = / (?:for now|at first|at launch|initially|na razie|na poczatek|na start|poki co)$/;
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
    `${EN_ONLY} (?:the |an? )?${EN_LANGUAGE}(?: versions?|(?=[ |]*$))`,
    `(?:nie )?${PL_ONLY} (?:(?:dostepn[aey]|na razie) )*${PL_IN}`,
    `${PL_IN} ${PL_ONLY}`,
    `nie (?:po ${PL_LANGUAGE}u|w (?:jezyku|wersji) ${PL_LANGUAGE}(?:im|iej))`,
    `${PL_ONLY} (?:jezyk )?${PL_LANGUAGE}i(?=$| [|])`,
    "(?:without|no) (?:any )?translations?|not translated|untranslated|bez tlumaczen(?:ia)?|nie ?tlumaczon[aey]",
    `(?:without|no) (?:an? |the )?${EN_LANGUAGE} (?:versions?|translations?)`,
    `(?:bez|brak) (?:wersji ${PL_LANGUAGE}iej|${PL_LANGUAGE}iej wersji|wersji w jezyku ${PL_LANGUAGE}im)`,
  ].join("|")})(?![a-z])`,
);
/** The site itself, as the rest of a wish that is no page of it ("Strona także", "Website also available" before a language). */
export const ONLY_SITE = anyOf([`(?:the |our )?(?:${EN_SITE})${EN_IS}`, `${PL_SITE}${PL_IS}`]);
/** The subject of a wish for a page in only some languages ("Kariera tylko w polskiej wersji językowej"), normalized; undefined for any other. */
export function limitedSubject(text: string): string | undefined {
  const plain = text.replaceAll(" | ", " ").replace(TIME_BESIDE, "");
  const phrase = PAGE_LANGUAGES.exec(plain)?.[0];
  return phrase !== undefined && saysOnly(phrase) ? plain.slice(0, -phrase.length).replace(TIME_BESIDE, "") : undefined;
}

/** What the end of a wish says about the languages of its page. */
export interface LanguagesOfWish {
  /** The wish without the words about the language: they are no part of its subject and of its title. */
  wording: string;
  /** The languages named; "first": none but the first one of the site ("Blog without translations"). */
  languages: readonly string[] | "first";
  /** Whether the wish says that there are no others, by "only" or by a list of several. */
  only: boolean;
  /** The languages are not the whole of it ("Blog not only in Polish"), or are those that the page is not to have ("Blog, but not in English"). */
  negated?: "more" | "refused";
  /** Whether the wish refuses any translation, or a certain one: only what has words of its own is translated. */
  untranslated: boolean;
  /**
   * Whether the languages are nothing but codes that may as well be a country or a department (isElsewhereCode). Only the languages of
   * the site tell: one that has them all has the page in them, and on any other one the page has no language of its own.
   */
  elsewhere?: boolean;
}

const CODE_LIST = "(?<codes>[A-Z]{2}(?: ?[/,+&] ?[A-Z]{2}){0,30})";
/** What stands between the subject and the codes, from its first character on, so that a long run of it is tried once. */
const BEFORE_CODES = "(?<![\\s,;:\u2013\u2014-])[\\s,;:\u2013\u2014-]+";
const ONLY = "(?<only>[Oo]nly|[Jj]ust|[Tt]ylko|[Ww]yłącznie|[Jj]edynie)";
/** Codes at the end, in brackets ("Careers (PL)") or beside "only" ("Cennik tylko PL"); "UK" and "UA" may be the country. */
const CODES = [
  new RegExp(`(?<!\\s)\\s*[([] ?(?:(?<not>[Nn]ot|[Nn]ie) )?(?:${ONLY} )?${CODE_LIST} ?[)\\]]$`),
  new RegExp(`(?<!\\s)\\s*[([] ?${CODE_LIST} ${ONLY} ?[)\\]]$`),
  new RegExp(`${BEFORE_CODES}(?:(?<not>[Nn]ot|[Nn]ie) )?${ONLY} ${CODE_LIST}$`),
  new RegExp(`${BEFORE_CODES}${CODE_LIST} ${ONLY}$`),
];
/** Codes that beside "only" are rather a country or a department where the site lacks the language ("Prices (UK only)", "Careers, IT only"). */
export const isElsewhereCode = (code: string): boolean => code === "uk" || code === "hr" || code === "it";
const NEGATION = /^(?:not|nie)$/;
/** Another language refused at the end by its name alone ("Prices only in English, no Polish"). */
const NO_LANGUAGE_BEHIND = /[\s,;:(\u2013\u2014-](?:(?:and|but|i|a|ale) )?(?:no|without|bez) (\p{L}+)\)?$/iu;
/** Read from the first of them alone, so that a long row of spaces inside a text is not read again from each. */
const MARKS_AT_END = /(?<![\s,;:(\u2013\u2014-])[\s,;:(\u2013\u2014-]+$/u;
function beforeRefusedLanguage(said: string): string | undefined {
  const found = NO_LANGUAGE_BEHIND.exec(said);
  return found === null || tagOf(normalizeText(found[1] ?? "")) === undefined ? undefined : said.slice(0, found.index).replace(MARKS_AT_END, "");
}
/** Words that lead to the negation: "Blog, but not only in Polish". */
const BEFORE_NEGATION = /^(?:but|and|ale|lecz|a|i)$/;

/** A wish cut into its subject and what its end says about languages; undefined when it says nothing there. In the written form, as a title needs it. */
export function splitLanguages(said: string): LanguagesOfWish | undefined {
  const sides = said.split(/[/|]/).map((side) => cutLanguages(side.trim()));
  // One page by its name in each language: "O nas (PL) / About us (EN)".
  if (sides.length > 1 && sides.every((side) => side !== undefined && side.negated === undefined && !side.untranslated && side.languages.length === 1)) {
    const each = sides.filter((side) => side !== undefined);
    const elsewhere = each.every((side) => side.elsewhere === true);
    return { wording: each.map(({ wording }) => wording).join(" / "), languages: [...new Set(each.flatMap(({ languages }) => languages))], only: true, untranslated: false, ...(elsewhere && { elsewhere }) };
  }
  const last = cutLanguages(said);
  // "Blog only in English, not in Polish", "Blog, not in Polish, only in English": the refusal of the others says "only" once more.
  const beforeRefusal = last?.negated === "refused" ? last.wording : last === undefined ? beforeRefusedLanguage(said) : undefined;
  const wanted = beforeRefusal === undefined ? undefined : cutLanguages(beforeRefusal);
  // Beside a language that is refused the codes are languages too ("Blog only IT, not in Polish").
  if (wanted !== undefined && wanted.negated === undefined && !wanted.untranslated) return { ...wanted, only: true, elsewhere: false };
  const refused = last === undefined || last.negated !== undefined || last.untranslated ? undefined : cutLanguages(last.wording);
  return last !== undefined && refused?.negated === "refused" ? { ...last, wording: refused.wording, only: true, elsewhere: false } : last;
}
/** Where one clause of a wish ends: at a mark, or before the "and" of a refusal. */
const CLAUSE_ENDS = /(?<!\s)(?:\s*[,;:(\n]|\s+[-–—](?=\s)|\s+(?=(?:and|but|i|a|ale|lecz)\s+(?:no|not|bez|nie)\s))/giu;
/** More refusals than these behind one page are no list that a client writes, and a long text would take long to read. */
const MAX_CLAUSES_BEHIND = 10;
const REFUSES_BEHIND = /^[^\p{L}]*(?=\p{L})(?:[^,;:()\n]*\s)?(?:no|not|without|bez|brak|nie|unnecessary|niepotrzebn\p{L}*|zbędn\p{L}*|(?:do|does)n['’]?t)(?!\p{L})/iu;
/**
 * The same where a refusal stands behind the words about the language ("Prices (Polish only), no FAQ"). `behind`: all that follows
 * them, with the mark before it.
 */
export function splitLanguagesInside(said: string): (LanguagesOfWish & { behind: string }) | undefined {
  const whole = splitLanguages(said);
  if (whole !== undefined) return { ...whole, behind: "" };
  for (const { index } of [...said.matchAll(CLAUSE_ENDS)].slice(-MAX_CLAUSES_BEHIND).reverse()) {
    const behind = said.slice(index);
    const split = REFUSES_BEHIND.test(behind) ? splitLanguages(said.slice(0, index)) : undefined;
    if (split !== undefined) return { ...split, behind };
  }
  return undefined;
}
/**
 * "No prices in Polish, only in English": what is refused in one language and wanted in another one. `wording` still holds the
 * refusal, `stated` is the end that names the wanted languages, and `refused` are the other ones.
 */
export function wantedInAnother(said: string): (LanguagesOfWish & { stated: string; refused: readonly string[] }) | undefined {
  const plain = said.replace(/\s+/g, " ").trim();
  const wanted = cutLanguages(plain);
  if (wanted === undefined || !wanted.only || wanted.untranslated) return undefined;
  const refused = cutLanguages(wanted.wording);
  if (refused === undefined || refused.negated !== undefined || refused.untranslated) return undefined;
  if (wanted.languages === "first" || refused.languages === "first") return undefined;
  if (refused.languages.some((language) => wanted.languages.includes(language))) return undefined;
  return { ...wanted, wording: refused.wording, stated: plain.slice(wanted.wording.length), refused: refused.languages };
}
function cutLanguages(said: string): LanguagesOfWish | undefined {
  const plainSaid = said.replace(/\s+/g, " ");
  const codes = CODES.map((pattern) => pattern.exec(plainSaid)).find((match) => match !== null);
  if (codes !== undefined) {
    const written: string[] = codes.groups?.["codes"]?.toLowerCase().match(/[a-z]{2}/g) ?? [];
    const more = codes.groups?.["not"] !== undefined && codes.groups["only"] !== undefined;
    const only = codes.groups?.["only"] !== undefined || written.length > 1;
    if (!written.every((code) => LANGUAGE_NAMES.some(([tag]) => tag === code)) || (written.includes("uk") && !only)) return undefined;
    if (codes.groups?.["not"] !== undefined && !more) return { wording: plainSaid.slice(0, codes.index).trim(), languages: written, only: false, negated: "refused", untranslated: false };
    const elsewhere = only && written.every(isElsewhereCode);
    return { wording: plainSaid.slice(0, codes.index).trim(), languages: written, only: only && !more, ...(more && { negated: "more" }), untranslated: false, ...(elsewhere && { elsewhere }) };
  }
  // The words are compared in their normalized form and cut off in the written one.
  const words = [...said.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  const plain = words.map(([word]) => normalizeText(word));
  const text = plain.join(" ").replace(TIME_BESIDE, "");
  const found = PAGE_LANGUAGES.exec(text);
  if (found === null || found.index === 0) return undefined;
  const phrase = found[0].trim();
  const before = text.slice(0, found.index).replace(TIME_BESIDE, "").split(" ");
  const not = NEGATION.test(before.at(-1) ?? "");
  if (not) {
    before.pop();
    if (BEFORE_NEGATION.test(before.at(-1) ?? "")) before.pop();
  }
  if (before.length === 0) return undefined;
  const wording = said.slice(0, words[before.length]?.index ?? 0).replace(MARKS_AT_END, "");
  const languages = [...new Set(phrase.split(" ").flatMap((word) => tagOf(word) ?? []))];
  const untranslated = languages.length === 0;
  const refuses = !untranslated && (/^(?:without|no|bez|brak) /.test(phrase) || (not && !saysOnly(phrase)));
  if (not && untranslated) return undefined;
  if (not || refuses) return { wording, languages, only: false, negated: refuses ? "refused" : "more", untranslated };
  return { wording, languages: untranslated ? "first" : languages, only: untranslated || languages.length > 1 || saysOnly(phrase), untranslated };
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
/** One word of such an offer. Each word is read by itself, because a word such as "to" fits the list in more than one way. */
const WORD_OF_TRANSLATING = new RegExp(`^(?:${TRANSLATING}|${TRANSLATED}|${LANGUAGE_WORDS}|${BESIDE_TRANSLATING})$`);
const onlyTranslating = (text: string): boolean => text.trim().split(" ").every((word) => WORD_OF_TRANSLATING.test(word));
const NAMES_TRANSLATING = new RegExp(`(?<![a-z])(?:${TRANSLATING})(?![a-z])`);
const TRANSLATORS_WORK = new RegExp(
  `(?<![a-z])(?:${TRANSLATED}|translation (?:agency|agencies|bureau|office)|from (?:${LANGUAGE_WORDS})|interpret[a-z]*|z (?:jezyka )?(?:${LANGUAGE_WORDS})|tlumacz[a-z]* (?:jezyk[a-z]* )?(?:${LANGUAGE_WORDS}))(?![a-z])`,
);
/** The offer of a translator ("Legal translations into English and French", "Tłumaczenia z angielskiego"), and nothing beside it. */
export const offersTranslation = (text: string): boolean => onlyTranslating(text) && NAMES_TRANSLATING.test(text) && TRANSLATORS_WORK.test(text);
const EN_PEOPLE =
  "(?:staff|team|guides?|doctors?|nurses?|teachers?|reception|receptionists?|assistants?|customer (?:service|care|support)|call cent(?:re|er)|speakers?|translat[a-z]*|interpret[a-z]*|kindergartens?|schools?|classes)";
/** The nouns of a school and a class only: "szkolny portal", "szkolenia" and "klasyczne menu" are none. */
const PL_PEOPLE = "(?:(?:obslug|personel|zespol|kadr|przewodni|lekarz|recepcj|konsultant|tlumacz|przedszkol|zlob)[a-z]*|(?:szkol|klas)(?:a|y|e|ie|om|ach|ami)?)";
/** People and their help in several languages ("Multilingual staff", "Obsługa wielojęzyczna"): no version of the site by itself (see namesSiteOfPeople). */
export const MULTILINGUAL_PEOPLE = new RegExp(
  `(?<![a-z])(?:(?:multilingual|bilingual) ${EN_PEOPLE}|(?:wieloj|dwuj)ezyczn[a-z]* ${PL_PEOPLE}|${PL_PEOPLE} (?:wieloj|dwuj)ezyczn[a-z]*)(?![a-z])`,
  "g",
);
const SITE_OF_PEOPLE = /(?<![a-z])(?:web ?sites?|sites?|homepage|stron[aey]|witryn[aey]|serwis)(?![a-z])/;
/** Behind the people: where, when and for whom they are there, and no other thing. */
const ABOUT_PEOPLE = /^(?:at|in|on|for|of|with|from|to|by|who|that|available|speaking|every|w|we|na|dla|do|z|ze|przy|od|przez|klient[a-z]*|gosc[a-z]*|pacjent[a-z]*|\d+)(?![a-z])/;
/** Before the people: a word that belongs to them, or that leads to them ("Hotel z wielojęzyczną obsługą"). */
const LEADS_TO_PEOPLE = /(?<![a-z])(?:nasz[a-z]*|z|ze|w|we|dla|do|od|przez|przy|o)$/;
/**
 * Whether another thing stands beside such people, so that it may be the one in several languages: behind them in English
 * ("Bilingual school portal"), and in Polish where the adjective may belong to the noun before it ("Formularz dwujęzyczny
 * szkoły") or behind it ("Szkoła / dwujęzyczne formularze").
 */
const standsBesideThing = (part: string): boolean =>
  [...part.matchAll(MULTILINGUAL_PEOPLE)].some((people) => {
    const before = part.slice(0, people.index).trim();
    const after = part.slice(people.index + people[0].length).trim();
    const english = /^(?:multi|bi)lingual/.test(people[0]);
    const adjectiveFirst = /^(?:wieloj|dwuj)ezyczn/.test(people[0]);
    return (!adjectiveFirst && after !== "" && !ABOUT_PEOPLE.test(after)) || (!english && before !== "" && !LEADS_TO_PEOPLE.test(before));
  });
/**
 * Whether the site itself, or another thing on it, stands beside such people, so that it may be what has the languages
 * ("Bilingual school website", "Strona szkoły dwujęzycznej", "Multilingual staff profiles"). The plan then asks (languagesGuessed).
 */
export const namesSiteOfPeople = (text: string): boolean =>
  text.split(" | ").some((clause) => clause.search(MULTILINGUAL_PEOPLE) >= 0 && (SITE_OF_PEOPLE.test(clause) || clause.split(/ (?:and|i|oraz) /).some(standsBesideThing)));
const NAMES_LANGUAGE = new RegExp(`(?<![a-z])(?:${LANGUAGE_WORDS})(?![a-z])`);
const IN_LANGUAGES = /(?<![a-z])(?:in (?:both|two|three|several|many|\d+) languages|w (?:obu|dwoch|trzech|kilku|wielu|\d+) jezykach)(?![a-z])/;
/** Whether a clause beside the people gives the site or its texts languages ("strona po polsku", "informacje w obu językach"). */
export const givesSiteLanguages = (clause: string): boolean => (SITE_OF_PEOPLE.test(clause) && NAMES_LANGUAGE.test(clause)) || IN_LANGUAGES.test(clause);
const SEVERAL_LANGUAGES =
  /(?<!\p{L})(?:(?:multi|bi)[ -]?lingual|multi[ -]language|(?:wielo|dwu)j[eę]zyczn\p{L}*|(?:in|w) (?:both|two|three|several|many|multiple|obu|dw[oó]ch|trzech|kilku|wielu|\d+) (?:languages|j[eę]zykach))(?!\p{L})/giu;
const MARKS_BETWEEN = /[,;:()\n]|\s[-–—]\s/;
const tidied = (text: string): string => text.replace(/\s+/g, " ").replace(/ (?=[,;:)])/g, "").trim();
/** A version of the site, or its texts, switch and controls as a whole ("Multilingual content for foreign patients"). */
const OF_WHOLE_SITE =
  /(?<![a-z])(?:versions?|wersj[a-z]*|languages?|jezyk[a-z]*)(?![a-z])|^(?:content|texts?|information|navigation|interface|tresc|tresci|teksty?|informacje|nawigacja|interfejs)(?= (?:for|of|on|about|dla|na|w|o|strony|witryny)(?![a-z])|$)/;
/**
 * What a wish names as being in several languages, without the words that say so: "price list" of "Bilingual price list", "Cennik
 * przedszkola" of "Cennik dwujęzycznego przedszkola". Neither the site itself nor a version of it is such a thing; `isPage`: it is
 * a page all the same ("Dwujęzyczna strona kariery").
 */
export const namedInSeveralLanguages = (source: string, isPage: (thing: string) => boolean): string[] =>
  source.split(MARKS_BETWEEN).flatMap((clause) => {
    const thing = tidied(clause.replace(SEVERAL_LANGUAGES, " "));
    const plain = normalizeText(thing);
    const isSite = SITE_OF_PEOPLE.test(plain) || OF_WHOLE_SITE.test(plain) || ONLY_SITE.test(plain);
    return thing === tidied(clause) || !/\p{L}/u.test(thing) || (isSite && !isPage(thing)) ? [] : [thing];
  });
/** A wording without the words that say so; they stay where they belong to people ("Cennik dwujęzycznego przedszkola"). */
export const withoutSeveralLanguages = (wording: string): string =>
  normalizeText(wording).search(MULTILINGUAL_PEOPLE) >= 0 ? wording : tidied(wording.replace(SEVERAL_LANGUAGES, " "));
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
