/**
 * Wishes that may ask for a language of the site without a rule that reads them so ("Tłumaczenia na angielski i niemiecki" for a
 * hotel, "Englische Version"). Nothing is planned from here: the question `locales` quotes them, so that no language is lost in
 * silence. Beside it stands what a clause refuses or replaces, which is no language of the site either.
 */
import { normalizeText } from "../knowledge/text.js";
import type { NormalizedFeature } from "../types.js";
import { clausesOf, siteLanguages } from "./features.js";
import { isVersionInDoubt, LANGUAGE_NAMES, languageCodes, tagOf } from "./languages.js";

const LANGUAGE = `(?:${LANGUAGE_NAMES.flatMap(([, names]) => names).join("|").replaceAll("*", "[a-z]*")})(?![a-z0-9])`;

/**
 * A clause that refuses a language ("but not in German", "without German"). The refusal stands before the language:
 * elsewhere it is about something else ("German version without Google Translate", "not only in English but also in German").
 */
const REFUSED =
  `(?<![a-z0-9])(?:no|not|without|except|excluding|bez|brak|nie)(?: (?:need|for|in|into|an?|the|any|po|w|jezyku|wersj[a-z]*))* ${LANGUAGE}`;
export const REFUSES_LANGUAGE = new RegExp(REFUSED);
const REFUSED_LANGUAGES = new RegExp(`${REFUSED}(?: (?:or|nor|and|ani|lub|i|oraz) (?:(?:in|po) )?${LANGUAGE})*(?: (?:versions?|wersj[a-z]*)(?![a-z0-9]))?`, "g");

/** The languages that others replace ("Ukrainian version instead of a Russian version"), as far as the clause names them there. */
const BEFORE_REPLACED =
  "(?:(?:an?|the|our|current|existing|old|previous|(?:version|one)(?= in )|(?:nasz|obecn|dotychczasow|istniejac|poprzedni|aktualn|star)ej|wersji(?! [a-z]+a(?![a-z0-9]))|w jezyku|po|in) )*";
const REPLACED_LANGUAGES = new RegExp(
  `(?:^| )(?:instead of|zamiast) ${BEFORE_REPLACED}${LANGUAGE}(?: (?:(?:or|lub) ${BEFORE_REPLACED}|(?:and|i|oraz|&) (?:(?:in|po|wersji) )?)${LANGUAGE})*(?: (?:versions?|one|wersji)(?![a-z0-9]))?`,
  "g",
);
const tidy = (clause: string): string => clause.replace(/ {2,}/g, " ").trim();
/** A clause without the languages that others replace. */
export const withoutReplaced = (clause: string): string => tidy(clause.replace(REPLACED_LANGUAGES, " "));
/** A clause without the languages that it refuses or replaces: what is left is wanted. */
export const wantedLanguages = (clause: string): string => tidy(withoutReplaced(clause).replace(REFUSED_LANGUAGES, " "));

/** Where the language is that of a version, a translation or the site, or the wish is nothing but languages. */
const LIST = `${LANGUAGE}(?:(?: \\|)?(?: (?:and|i|oraz|&))? ${LANGUAGE})*`;
/** What may stand between the texts of the site and their language: whose they are, and that they are or have to be there. */
const OF_WHOLE_SITE =
  "(?:of|on|for) (?:(?:the|our|this|whole|entire) )*(?:web ?)?(?:site|page)|(?:of|on|in) (?:the|our|this) (?:(?:whole|entire|online) )*(?:platform|portal|shop|store|app)|(?:of|on) (?:(?:all|every|each)(?: of)?(?: the| our)? )(?:sub)?pages?|" +
  "(?:na|dla) (?:(?:nasz(?:a|ej)|cal(?:a|ej)) )?(?:stron(?:e|ie|y)|witryn(?:e|ie|y))(?: internetow(?:a|ej))?|na www|na (?:wszystkich|kazdej) (?:pod)?stron(?:ach|ie)|(?:strony|witryny|serwisu|sklepu|portalu|platformy|aplikacji)(?: internetow(?:ej|ego))?|" +
  "is|are|be|must|should|will|has|have|had|needs?|to|ought|also|only|both|available|written|published|provided|delivered|" +
  "jest|sa|ma|maja|musi|musza|powin(?:na|no|ny|ien)|trzeba|byc|bedzie|beda|tez|takze|rowniez|tylko|dostepn[aey]|napisan[aey]";
const OF_THE_SITE = new RegExp(
  `(?<![a-z])(?:${[
    `(?:translat(?:e|ed|ions?)|(?:prze)?tlumacz[a-z]*)(?: [a-z]+){0,4} (?:in|into|to|na|po)(?: jezyk[a-z]*)? ${LANGUAGE}`,
    `${LANGUAGE}(?: language)? (?:translations?|versions?|wersj[a-z]*)`,
    `(?:wersj[a-z]*|versions? in)(?: [a-z]+){0,2} ${LANGUAGE}`,
    `(?:languages?|jezyk[a-z]*)(?: [a-z]+){0,2} \\| ${LANGUAGE}`,
    `(?:web ?sites?|sites?|stron[a-z]*|witryn[a-z]*|serwis[a-z]*)(?: [a-z]+){0,3} (?:in|po|na|w jezyk(?:u|ach)) ${LANGUAGE}`,
    `${LANGUAGE}(?: language)? (?:web ?sites?|sites?|stron[aey]|witryn[aey])(?= internetow| \\||$)`,
    // "Website: Polish, English", "All content in Polish and English", "Main language Polish, second English".
    `(?:web ?sites?|sites?|stron[ay]|witryn[ay]|serwis)(?: internetow[ay])?(?: \\|)? ${LIST}(?= \\||$)`,
    // Those of the site as a whole. "Content writing in English" and "Exhibition texts in Polish" are what somebody offers or shows.
    `(?<=^|\\| )(?:(?:all|the|our|its|page|text|full|complete|whole|entire|cal[aey]|peln[aey]|wszystkie|nasz[ae]) )*(?:content|texts?|tresci?|teksty)(?: (?:${OF_WHOLE_SITE}))* (?:in|po|w jezyk(?:u|ach)) ${LANGUAGE}`,
    // These name nothing that is sold or shown, so any few words may stand behind them.
    `(?:everything|calosc|wszystko)(?:(?: (?:${OF_WHOLE_SITE}))*|(?: [a-z]+){0,3}) (?:in|po|w jezyk(?:u|ach)) ${LANGUAGE}`,
    `(?:main|first|primary|default|second|glown[a-z]*|pierwsz[a-z]*|podstawow[a-z]*|domysln[a-z]*|drug[a-z]*) (?:languages?|jezyk[a-z]*)(?: [a-z]+){0,2}(?: \\|)? ${LANGUAGE}`,
  ].join("|")})`,
);
/** When, and in which order, languages come: what may stand beside them where a wish is nothing but languages ("English first, German in phase two"). */
const ORDER = new RegExp(
  "^(?:first(?:ly)?|now|later|then|next|soon|finally|initially|at|in|from|on|the|an?|and|or|but|also|plus|launch|start|phase|stage|step|year|month|one|two|three|second|third|\\d+|for|after|" +
    "najpierw|teraz|potem|pozniej|nastepnie|wkrotce|docelowo|na|w|od|po|i|oraz|lub|ale|a|takze|tez|rowniez|start(?:u|cie)?|poczatek|poczatku|etap(?:ie|u)?|faz(?:a|ie|y)|roku?|pierwsz[a-z]*|drug[a-z]*|trzeci[a-z]*|\\|)$",
);
/** Whether a wish is nothing but languages and their order. */
const isListOfLanguages = (text: string): boolean => {
  const words = text.split(" ");
  return words.every((word) => ORDER.test(word) || tagOf(word) !== undefined) && words.some((word) => tagOf(word) !== undefined);
};
/** What is taught, read or shown in a language is no version of the site. */
export const TAUGHT =
  /(?<![a-z])(?:courses?|class(?:es)?|lessons?|learn[a-z]*|teach[a-z]*|taught|tutor[a-z]*|exams?|foreign|spoken|books?|films?|kurs[a-z]*|lekcj[a-z]*|nauk[a-z]*|naucza[a-z]*|korepetycj[a-z]*|egzamin[a-z]*|obc(?:y|e|ych)|ksiazk[a-z]*|film[a-z]*)(?![a-z])/;

// --- briefs in other languages than Polish and English --------------------------------------------------------------------

/** Words for a site, a version, a language or a translation, by how they begin. */
const SITE_ELSEWHERE =
  /(?<!\p{L})(?:web|site|sitio|sito|internetseit|homepage|pagin|strank|stranic|honlap|versi|verze|verzi|versao|sprach|langue|idiom|lingu|taal|talen|jazyk|jezi[kc]|sprak|sprog|kiel|nyelv|limb|traduc|traduz|tradui|ubersetz|uebersetz|vertaal|vertal|prekla|preklad|prijevod|prevod|oversatt|oversaett|oversett|kaannos|fordit|ceviri|сайт|сторінк|страниц|верс|мов|язык|език|језик|перекла|перевод|превод|γλωσσ|εκδοσ|μεταφρ)/u;
/** At the end of a wish ("Nur auf Englisch", "En anglais et en allemand"). */
const IN_ELSEWHERE = "auf|en|in|em|no|op|pa|på|na|v|по|на|la|w";
const TAUGHT_ELSEWHERE = /(?<!\p{L})(?:\p{L}*kurs|\p{L}*unterricht|cours|curs|cors|lezion|aula|clase|lecon|les(?:sen)?(?!\p{L})|vyuk|курс|урок)/u;
/** Several languages without their names ("Mehrsprachige Website", "Site bilingue"). */
const SEVERAL_ELSEWHERE =
  /(?<!\p{L})(?:mehrsprachig|zweisprachig|dreisprachig|multiling|pluriling|biling|triling|meertalig|tweetalig|vicejazycn|viacjazycn|dvojjazycn|dvouj|visejezic|dvojezicn|vecjezicn|flersprak|flersprog|tosprak|tosprog|monikiel|kaksikiel|tobbnyelv|ketnyelv|cok dilli|iki dilli|багатомовн|двомовн|многоязычн|двуязычн|многоезич|двуезич|πολυγλωσσ|διγλωσσ)/u;

const elsewhere = new Map<string, readonly (readonly [string, RegExp])[]>();
/** The names of the languages in `spoken`, by how they begin, because most languages inflect them ("anglais", "anglaise"). */
function namesIn(spoken: string): readonly (readonly [string, RegExp])[] {
  const known = elsewhere.get(spoken);
  if (known !== undefined) return known;
  const names = new Intl.DisplayNames(spoken, { type: "language", fallback: "none" });
  const made = LANGUAGE_NAMES.flatMap(([tag]): [string, RegExp][] => {
    const name = names.of(tag);
    if (name === undefined || /[\s(]/.test(name)) return [];
    const plain = normalizeText(name);
    // "angličtina" has the adjective "anglický", "ruština" has "ruský".
    const root = /^(.{2,}?)(?:[cs]+t?|sc)ina$/.exec(plain)?.[1];
    if (["cs", "sk", "sl"].includes(spoken) && root !== undefined) return [[tag, new RegExp(`(?<!\\p{L})${root}(?:[cs]+t?in|[cse]{0,2}k)`, "u")]];
    const begins = plain.slice(0, Math.max(4, plain.length - 2));
    // A name in a script without spaces between words stands anywhere; a short one ("ír") has to be the whole word.
    if (!/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{M}]+$/u.test(plain)) return [[tag, new RegExp(plain, "u")]];
    return [[tag, new RegExp(`(?<!\\p{L})${begins}${plain.length < 4 ? "(?!\\p{L})" : ""}`, "u")]];
  });
  elsewhere.set(spoken, made);
  return made;
}
/** The languages that a wish names in the language of its brief, where they may be those of the site; `several`: it names none. */
function wishedElsewhere(source: string, spoken: string): { languages: string[]; several: boolean } {
  const text = normalizeText(source);
  const none = { languages: [], several: false };
  if (TAUGHT_ELSEWHERE.test(text)) return none;
  const found = namesIn(spoken).filter(([, name]) => name.test(text));
  if (found.length === 0) return { ...none, several: SEVERAL_ELSEWHERE.test(text) };
  const spaced = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(text);
  const ends = found.some(([, name]) => new RegExp(`(?<!\\p{L})(?:${IN_ELSEWHERE}) ${name.source}\\p{L}*\\p{M}*[.!]?$`, "u").test(text));
  return !spaced || ends || SITE_ELSEWHERE.test(text) ? { languages: found.map(([tag]) => tag), several: false } : none;
}

export interface OpenWish {
  source: string;
  /** What it names and the site does not have; none when it asks for several languages without their names. */
  languages: string[];
}
/**
 * The wishes that may ask for a language that is not `planned`, and that no rule reads. `spoken`: the language of the brief.
 * Wishes about one page belong to the question `page-languages`, so the caller leaves them out, and for a translator all of them: for
 * anybody else also "Translation of texts from English to Polish" may be the site, and is planned as a page.
 */
export function openLanguageWishes(features: readonly NormalizedFeature[], planned: ReadonlySet<string>, spoken: string | undefined): OpenWish[] {
  return features.flatMap((feature): OpenWish[] => {
    const { source } = feature;
    if (feature.excluded === true || feature.capabilities.includes("multilingual") || languageCodes(source) !== undefined || siteLanguages([feature]).length > 0) return [];
    const text = clausesOf(source).split(" | ").map(wantedLanguages).filter(Boolean).join(" | ");
    const languages = new Set((OF_THE_SITE.test(text) || isListOfLanguages(text)) && !TAUGHT.test(text) ? text.split(/[^a-z]+/).flatMap((word) => tagOf(word) ?? []) : []);
    if (isVersionInDoubt(source)) languages.add("ar");
    let several = false;
    if (spoken !== undefined && spoken !== "pl" && spoken !== "en") {
      const read = wishedElsewhere(source, spoken);
      for (const tag of read.languages) languages.add(tag);
      several = read.several && planned.size < 2;
    }
    const missing = [...languages].filter((tag) => !planned.has(tag));
    return missing.length > 0 || several ? [{ source, languages: missing }] : [];
  });
}
