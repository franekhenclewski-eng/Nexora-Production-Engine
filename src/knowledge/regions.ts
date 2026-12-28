/** The language that most people of a country read, for the regions of an audience. */
import { containsTerm, normalizeText } from "./text.js";

/**
 * Countries by that language: their names in English, Polish and their own language, and the codes that stand alone. A country
 * with several of them (Switzerland, Belgium, Canada, India) is left out: it tells nothing.
 */
const COUNTRIES: readonly (readonly [language: string, names: string, codes: string])[] = [
  ["pl", "poland, polska, polsce, polski", "pl"],
  ["en", "united kingdom, great britain, england, scotland, ireland, united states, usa, australia, new zealand, wielka brytania, wielkiej brytanii, anglia, szkocja, irlandia, stany zjednoczone, nowa zelandia", "uk, gb, us, ie, au, nz"],
  ["de", "germany, austria, niemcy, niemczech, deutschland, osterreich", "de, at"],
  ["fr", "france, francja", "fr"],
  ["es", "spain, mexico, argentina, chile, colombia, peru, hiszpania, meksyk, argentyna, kolumbia, espana", "es, mx, ar, cl"],
  ["pt", "portugal, brazil, portugalia, brazylia, brasil", "pt, br"],
  ["it", "italy, wlochy, italia", "it"],
  ["nl", "netherlands, holland, holandia, niderlandy, nederland", "nl"],
  ["cs", "czech republic, czechia, czechy, cesko, ceska republika", "cz"],
  ["sk", "slovakia, slowacja, slovensko", "sk"],
  ["uk", "ukraine, ukraina, украина, україна", "ua"],
  ["ru", "russia, rosja, россия", "ru"],
  ["lt", "lithuania, litwa, lietuva", "lt"],
  ["lv", "latvia, lotwa, latvija", "lv"],
  ["et", "estonia, eesti", "ee"],
  ["sv", "sweden, szwecja, sverige", "se"],
  ["no", "norway, norwegia, norge", "no"],
  ["da", "denmark, dania, danmark", "dk"],
  ["fi", "finland, finlandia, suomi", "fi"],
  ["hu", "hungary, wegry, magyarorszag", "hu"],
  ["ro", "romania, moldova, rumunia, moldawia", "ro"],
  ["bg", "bulgaria, българия", "bg"],
  ["el", "greece, cyprus, grecja, cypr, ελλαδα, κυπρος", "gr"],
  ["hr", "croatia, chorwacja, hrvatska", "hr"],
  ["sr", "serbia, srbija, србија", "rs"],
  ["sl", "slovenia, slowenia, slovenija", "si"],
  ["tr", "turkey, turcja, turkiye", "tr"],
  ["is", "iceland, islandia", "is"],
  ["sq", "albania, shqiperia", "al"],
  ["ar", "egypt, saudi arabia, united arab emirates, uae, qatar, kuwait, jordan, bahrain, oman, egipt, arabia saudyjska, zjednoczone emiraty arabskie, katar, kuwejt, jordania, مصر, السعودية, الإمارات, قطر", "ae, sa, eg, qa"],
  ["he", "israel, izrael, ישראל", "il"],
  ["fa", "iran, ايران, ایران", "ir"],
  ["zh", "china, taiwan, chiny, tajwan, 中国, 台灣", "cn, tw"],
  ["ja", "japan, japonia, 日本", "jp"],
  ["ko", "south korea, korea poludniowa, 한국", "kr"],
  ["vi", "vietnam, wietnam", "vn"],
  ["th", "thailand, tajlandia, ประเทศไทย", "th"],
  ["id", "indonesia, indonezja", "id"],
];
const NAMES = COUNTRIES.map(([language, names, codes]) => ({ language, names: names.split(", ").map(normalizeText), codes: codes.split(", ") }));

/** Codes that are a state of the United States as well: "IL" is Illinois, "DE" Delaware. */
const STATE_CODES: ReadonlySet<string> = new Set(["al", "ar", "de", "id", "il"]);
/** Where a region leaves somebody out, everything behind it is left aside ("Worldwide except Germany", "Outside Poland"). */
const LEFT_OUT =
  /(?<![a-z])(?:except(?:ing)?|excluding|excl|outside|without|not|no|but|other than|apart from|besides|beyond|poza|oprocz|z wyjatkiem|z wylaczeniem|bez|nie|ausser|ausserhalb|aber nicht|hors|sauf|excepto|salvo|fuera de) .*$/;
/** Regions that only have the name of a country in theirs. */
const NAMESAKES = /(?<![a-z])(?:new|nowy) (?:mexico|meksyk)(?![a-z])/g;

/**
 * The languages of the countries that the regions of an audience name, each once, in their order ("Kraków, Poland"); none when
 * they name no known one, or leave it out. A code that is a US state too counts only beside another country that is not the USA.
 */
export function regionLanguages(regions: readonly string[]): string[] {
  const parts = regions.flatMap((region) => normalizeText(region).replace(LEFT_OUT, "").replace(NAMESAKES, " ").split(/[^\p{L}\p{M} ]+/u).map((part) => part.trim())).filter(Boolean);
  const read = (part: string, states: boolean): string[] =>
    NAMES.filter(({ names, codes }) => containsTerm(part, names) || (codes.includes(part) && states === STATE_CODES.has(part))).map(({ language }) => language);
  const abroad = parts.some((part) => read(part, false).some((language) => language !== "en") || /^(?:uk|gb|ie|great britain|united kingdom|ireland)$/.test(part));
  return [...new Set(parts.flatMap((part) => [...read(part, false), ...(abroad ? read(part, true) : [])]))];
}
