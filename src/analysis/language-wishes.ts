/**
 * Wishes that may ask for a language of the site without a rule that reads them so ("Tłumaczenia na angielski i niemiecki" for a
 * hotel, "Englische Version"). Nothing is planned from here: the question `locales` quotes them, so that no language is lost in
 * silence. Beside it stands what a clause refuses or replaces, which is no language of the site either.
 */
import { normalizeText } from "../knowledge/text.js";
import type { ProjectBrief } from "../brief/schema.js";
import type { NormalizedFeature } from "../types.js";
import { clausesOf, siteLanguages } from "./features.js";
import { isVersionInDoubt, LANGUAGE_NAMES, languageCodes, tagOf, withLanguagesWritten } from "./languages.js";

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
const OF_THE_SITE = new RegExp(
  `(?<![a-z])(?:${[
    `(?:translat(?:e|ed|ions?)|(?:prze)?tlumacz[a-z]*)(?: [a-z]+){0,4} (?:in|into|to|na|po)(?: jezyk[a-z]*)? ${LANGUAGE}`,
    `${LANGUAGE}(?: language)? (?:translations?|versions?|wersj[a-z]*)`,
    `(?:wersj[a-z]*|versions? in)(?: [a-z]+){0,2} ${LANGUAGE}`,
    `(?:languages?|jezyk[a-z]*)(?: [a-z]+){0,2} \\| ${LANGUAGE}`,
    `(?:web ?sites?|sites?|stron[a-z]*|witryn[a-z]*|serwis[a-z]*)(?: [a-z]+){0,3} (?:in|po|na|w jezyk(?:u|ach)) ${LANGUAGE}`,
    `${LANGUAGE}(?: language)? (?:web ?sites?|sites?|stron[aey]|witryn[aey])(?= internetow| \\||$)`,
    // "Website: Polish, English", "Main language Polish, second English".
    `(?:web ?sites?|sites?|stron[ay]|witryn[ay]|serwis)(?: internetow[ay])?(?: \\|)? ${LIST}(?= \\||$)`,
    // "German page", "Angielski cennik": a menu may be that of a cuisine, and the question is a neutral one.
    `${LANGUAGE}(?: language)? (?:(?:landing|web|home|info|contact) ?)?(?:(?:sub)?pages?|options?|menus?|price ?lists?|offers?|resources|podstron[a-z]*|ofert[ay]|cennik|menu)(?![a-z])`,
    `(?:switch[a-z]*|toggle|chang(?:e|ing)|przelacz[a-z]*|zmian[a-z]*|zmieni[a-z]*)(?: [a-z]+){0,3} (?:to|into|between|na|miedzy|pomiedzy) ${LANGUAGE}`,
    `support(?:s|ing)? ${LIST}(?= \\||$)`,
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
const TAUGHT =
  /(?<![a-z])(?:courses?|class(?:es)?|lessons?|learn[a-z]*|teach[a-z]*|taught|tutor[a-z]*|exams?|foreign|spoken|books?|films?|kurs[a-z]*|lekcj[a-z]*|nauk[a-z]*|naucza[a-z]*|korepetycj[a-z]*|egzamin[a-z]*|obc(?:y|e|ych)|ksiazk[a-z]*|film[a-z]*)(?![a-z])/;
/** The site by its name, so that what is taught or read is only what it is about ("Website for our courses in German"). "On-site courses" are courses. */
const NAMES_SITE = /(?<![a-z])(?:web ?sites?|(?<!on )sites?|homepage|stron[aeyi]|witryn[a-z]*)(?![a-z])/;

// --- what is sold, taught, held or shown in a language ---------------------------------------------------------------------

/** What people do together, at a place or by telephone: whatever stands before it, its language is that of the thing. */
const HELD_EN =
  "courses?|class(?:es)?|lessons?|tuition|tutoring|teaching|exams?|talks?|lectures?|speech(?:es)?|sessions?|workshops?|seminars?|webinars?|trainings?|coaching|counselling|mentoring|mass(?:es)?|sermons?|worship|therap(?:y|ies)|consultations?|conversations?|" +
  "debates?|meetings?|meetups?|evenings?|nights?|walks?|ceremon(?:y|ies)|weddings?|retreats?|camps?|trips?|excursions?|tastings?|dinners?|part(?:y|ies)|festivals?|competitions?|clubs?|childcare|(?:copy)?writing|proofreading|editing|subtitling|interpreting|marketing|advertising|printing|" +
  "help ?lines?|hotlines?|(?:legal|tax|financial|career|debt|personal) advice|(?:phone|telephone|personal|learning|homework|bereavement) support|(?:personal|roadside) assistance|" +
  "(?:church|sunday|morning|evening|christmas|easter|carol|prayer|religious|funeral|memorial|wedding|notary|legal|court|interpreting|translation|interpretation|counselling|care|phone|telephone|customer|consular) services?";
/** What is sold or shown to people, and now and then on the site itself ("Virtual tour", "Film about our company"). One of these alone may be it, too ("Magazine"). */
const SHOWN_EN =
  "e?books?|audiobooks?|novels?|comics?|magazines|newspapers|journals|films|movies|cinema|screenings?|songs?|music|games|quizzes|(?:radio|tv|television) programmes?|tours?|audio ?guides?|theat(?:re|er)|plays?|shows?|exhibitions?|performances?|concerts?|readings?|storytelling|podcasts|broadcasts?|discussions?";
/** The same in Polish, each word with its real endings: "Wystawcy" are no "Wystawy", and a "Kurs walut" is read on the site. */
const HELD_PL =
  "kurs(?:y|ow)?(?! (?:walut|wymian|dolar|euro|frank|funt|akcji|gield))|lekcj[aei]|nauk[ai]|korepetycj[ei]|egzamin(?:y|ow)?|wyklad(?:y|ow)?|prelekcj[aei]|wystapieni[ea]|warsztat(?:y|ow)|seminari(?:um|a|ow)|webinar(?:y|ow|ium|ia)?|szkoleni[ea]|szkolen|zajecia|zajec|" +
  "konferencj[aei]|spotkani[ea]|wieczor(?:y|ki|ow)?|wyciecz(?:ka|ki|ek)|oprowadzani[ea]|nabozenstw[oa]?|kazani[ea]|msz[aey]|koncert(?:y|ow)?|terapi[aei]|konsultacj[aei]|konwersacj[aei]|debat[ay]|dyskusj[aei]|panele? dyskusyjn[a-z]*|coaching|mentoring|marketing|ceremoni[aei]|" +
  "sluby?|chrzty|rekolekcje|pielgrzymk[ai]|degustacj[aei]|obozy|doradztw[oa]|poradnictw[oa]|porad[ay] (?:prawn|podatkow|finansow|zawodow|psychologiczn)[a-z]*|infolini[aei]|obslug[ai] (?:telefoniczn[a-z]*|klient(?:a|ow)|gosci|pacjent(?:a|ow))|wsparci[ea] (?:telefoniczn|psychologiczn|osobist)[a-z]*|" +
  "uslugi (?:notarialn|prawn|tlumacz|przewodnic|pogrzebow|opiekuncz|doradcz|konsularn)[a-z]*|(?:pisani[ea]|redagowani[ea]|tworzeni[ea]|korekt[ay])(?= (?:tekst|tresc|artykul|scenariusz|napis|ksiazek|prac|stron|muzyk)|$)";
const SHOWN_PL =
  "ksiazk[ai]|ksiazek|czasopism[ao]?|gazety|powiesci?|komiks(?:y|ow)?|filmy|kin[oa]|seans(?:e|ow)?|piosenk[ai]|muzyk[ai]|zwiedzani[ea]|spacer(?:y|ow)?|audioprzewodnik(?:i|ow)?|audiobook(?:i|ow)?|ebook(?:i|ow)?|spektakl(?:e|i)?|przedstawieni[ea]|wystaw[ay]|pokaz(?:y|ow)?|podcasty|audycj[aei]|teatr|" +
  "gr[ay] (?:planszow|karcian|towarzysk|terenow|miejsk)[a-z]*";
/** What makes a part of the site of a thing that is shown: it is watched there, or is about the client. */
const SHOWN_ON_SITE =
  /(?<![a-z])(?:virtual|online|interactive|digital|video|recorded|streamed|360|slides?|guest|compan(?:y|ies)|corporate|products?|promotional|promo|image|instruction(?:al)?|training|about (?:us|our)|wirtualn[a-z]*|interaktywn[a-z]*|cyfrow[a-z]*|wideo|nagran[a-z]*|slajd[a-z]*|firm(?:a|y|ie)|firmow[a-z]*|produkt[a-z]*|promocyjn[a-z]*|reklamow[a-z]*|wizerunkow[a-z]*|instruktazow[a-z]*|szkoleniow[a-z]*|z cwiczeniami|with exercises|(?:free|darmow[a-z]*|bezplatn[a-z]*) (?:e ?books?|ebook[a-z]*|guides?)|download[a-z]*|do pobrania|o (?:nas|nasz[a-z]*))(?![a-z])/;
/** The same for what is taught or held: a recording of it is watched on the site, and so is a lecture that is online. An "Online course" is still taught. */
const RECORDED = /(?<![a-z])(?:recorded|recordings?|video|downloads?|downloadable|nagran[a-z]*|wideo|do pobrania)(?![a-z])|^(?=.*(?<![a-z])online(?![a-z])).*(?<![a-z])(?:lectures?|talks?|sermons?|wyklad(?:y|ow)?|prelekcj[aei]|kazani[ea])(?![a-z])/;
/** Where the head of an English name ends: "Guided tours | of the old town". */
const BEHIND_HEAD = / (?:for|of|with|without|about|on|in|at|by|from|to|during|after|before|that|which|who|where)(?![a-z]).*$/;
/** A name that begins so is about the thing, or tells people what to do: "How to book lessons", "About our courses". */
const NO_NAME = /^(?:how|what|why|when|where|who|about|learn|read|find|see|watch|download|book (?:an?|the|our|your)|register|join|jak|co|dlaczego|kiedy|gdzie|o) /;
const headEn = (heads: string): RegExp => new RegExp(`(?<![a-z])(?:${heads})$`);
/** A Polish name begins with its head, or with an adjective before it: "Wykłady otwarte", "Publiczne wykłady". No noun has these endings ("Lista kursów"). */
const headPl = (heads: string): RegExp => new RegExp(`^(?:[a-z]+(?:[ntw]e|[cs]kie) )?(?:${heads})(?![a-z])`);
const HELD = { en: headEn(HELD_EN), pl: headPl(HELD_PL) };
const SHOWN = { en: headEn(SHOWN_EN), pl: headPl(SHOWN_PL) };
/** A wish that names its language in Polish has a Polish name: "Film reviews only in German" begins with no "film". */
const SAYS_IT_IN_POLISH = /(?<![a-z])(?:po|w jezyk(?:u|ach)|tylko|wylacznie|jedynie|[a-z]+[sc]ko [a-z]+[sc]k[a-z]+)(?![a-z])/;
export type Wording = "en" | "pl";
/** The language that a normalized wish names a language in. */
export const wordingOf = (text: string): Wording => (SAYS_IT_IN_POLISH.test(text) ? "pl" : "en");
/**
 * Whether a normalized name is that of a thing which is itself sold, taught, held or shown, so that a language beside it is that of the
 * thing. Only the head of the name counts: "Theatre plays" are played, and a "Theatre programme" is read on the site, as is a "List of
 * courses". Whatever is not listed here is in doubt, and the plan asks.
 */
function isOfferedItself(name: string, wording: Wording): boolean {
  if (NO_NAME.test(name)) return false;
  const head = wording === "en" ? name.replace(BEHIND_HEAD, "") : name;
  return (HELD[wording].test(head) && !RECORDED.test(name)) || (SHOWN[wording].test(head) && !SHOWN_ON_SITE.test(name));
}

// --- the texts of the site -------------------------------------------------------------------------------------------------

/** The texts of the site, or all of it. */
const CONTENT =
  "(?:contents?|texts?|copy|wording|descriptions?|captions?|instructions?|information|interface|navigation|everything|(?:sub)?pages|(?:every|each) (?:sub)?page|tresc[a-z]*|zawartosc[a-z]*|podpis(?:y|ow)|instrukcj[a-z]*|tekst(?:y|ow|ami|ach)?|opis(?:y|ow)?|informacj[a-z]*|interfejs[a-z]*|nawigacj[a-z]*|podstron[a-z]*|calosc|wszystko)(?![a-z])";
const NAMES_CONTENT = new RegExp(`(?<![a-z])${CONTENT}`);
/** Whether a normalized wording names the site or texts, whoever they are for: the question `locales` is about them. */
export const namesSiteOrTexts = (wording: string): boolean => NAMES_SITE.test(wording) || NAMES_CONTENT.test(wording);
/**
 * Texts that are made for others, or shown elsewhere than on the site, by the name of the work or of the thing: "Content writing", "Song
 * texts". No verb is among them, as it tells who writes the texts of the site ("Texts we write ourselves", "Teksty pisze redakcja").
 */
const MADE_FOR_OTHERS =
  /(?<![a-z])(?:(?:copy)?writing|marketing|seo|creation|creating|production|producing|editing|proofreading|strateg(?:y|ies)|subtitl(?:es|ed|ing)|exhibitions?|songs?|lyrics|messag(?:es?|ing)|poems?|poetry|speech(?:es)?|adverts?|advertis(?:ing|ements?)|print(?:ed|ing)|leaflets?|brochures?|flyers?|posters?|scripts?|sms|social media|design|copywriting[a-z]*|pisani[ae]|tworzeni[ae]|redagowani[ae]|redakcj[aei]|korekt[aey]|reklam[ay]?|reklamow[a-z]*|marketingow[a-z]*|napis(?:y|ow)|piosen(?:ka|ki|ek)|wiersz[ey]?|poezj[aei]|poetyck[a-z]*|wystaw[aey]?|przemowien[a-z]*|przemow[aey]?|ulot(?:ka|ki|ek)|broszur[ay]?|plakat(?:y|ow)?|druku|drukowan[a-z]*|scenariusz(?:e|y|a)?|literack[a-z]*|projektowani[ae])(?![a-z])/;
/** The same where a text is for something or by somebody: "Texts for exhibitions", "Texts by local poets", "Teksty na zamówienie". */
const FOR_OTHERS = / (?:for|by|to|on|do|dla|na) (?:[a-z]+ ){0,3}(?:exhibitions?|magazines?|newspapers?|books?|songs?|films?|poets?|artists?|authors?|leaflets?|brochures?|flyers?|posters?|social media|print|order|commission|wystaw[ey]?|czasopism|gazet|ksiazek|piosenek|filmow|poet(?:y|ow)|ulotek|broszur|plakatow|druku|mediow spolecznosciowych|zamowienie|zlecenie)(?![a-z])/;
/** A part of the site, or all texts, so that they are its own whatever else is said of them ("Marketing texts on our pages", "Our copywriter delivers all texts"). */
const ON_SITE = /(?<![a-z])(?:web ?sites?|sites?|(?:sub|home)?pages?|web|portals?|platforms?|apps?|shops?|stores?|(?:pod)?stron[a-z]*|witryn[a-z]*|serwis[a-z]*|portal[a-z]*|platform[a-z]*|aplikacj[a-z]*|sklep[a-z]*|www|all (?:(?:of|the|our) )*(?:contents?|texts?)|cal(?:a|ej) tresci?|wszystkie (?:tresci|teksty))(?![a-z])/;
/** Whoever says who writes a text, or that it is or has to be so, speaks of the site: "Content by our editors", "Treści przygotuje redakcja". */
const SAYS_WHO = /(?<![a-z])(?:we|our|ours|ourselves|us|my|is|are|be|will|should|must|has|have|provide[sd]?|deliver(?:s|ed)?|suppl(?:y|ies|ied)|nasz[a-z]*|nam|sam[aie]?|jest|sa|beda|bedzie|ma|maja|powinn[a-z]*|(?:na)?pisz(?:e|a|emy)|tworzymy|tworza|przygot(?:uj|owuj)[a-z]*|dostarcz[a-z]*)(?![a-z])/;
/** What a text is about says nothing of whom it is made for: "Texts about our courses". */
const SUBJECT = / (?:about|on(?! commission)|o) .*$/;
const DESCRIBES = /(?<![a-z])(?:descriptions?|captions?|information|opis(?:y|ow)?|podpis(?:y|ow)|informacj[a-z]*)(?![a-z])/;
const isMadeForOthers = (part: string, wording: Wording): boolean => {
  if (isOfferedItself(part, wording)) return true;
  // Descriptions of what is shown elsewhere are read here: "Exhibition descriptions".
  const said = DESCRIBES.test(part) ? part.replace(SUBJECT, "").replace(/(?<![a-z])(?:exhibitions?|wystaw[aey]?)(?![a-z])/g, " ") : part.replace(SUBJECT, "");
  // Information is for its readers, whatever their trade: "Informacje dla reklamodawców".
  return !ON_SITE.test(part) && !SAYS_WHO.test(part) && (MADE_FOR_OTHERS.test(said.replace(/ (?:for|by|dla) .*$/, "")) || (!/^(?:[a-z]+ )?informa/.test(said) && FOR_OTHERS.test(said)));
};
/** Where a wish says behind the language that the thing is on the site: "Sermons in Polish on the website". "On site" is a place. */
const SHOWN_THERE = /(?<![a-z])(?:on|in|na|w)(?: (?:the|our|this|your|a|naszej|naszym|tej))? (?:web ?(?:site|page)|(?<=(?:the|our|this|your) )(?:site|page|app|portal)|stronie|witrynie|serwisie|portalu|aplikacji)(?![a-z])/;
export const saysOnSite = (text: string): boolean => SHOWN_THERE.test(text);
/** The same for any part of a wish: a thing that is offered, or texts for others. */
export const isOffered = (part: string, wording: Wording): boolean => isOfferedItself(part, wording) || (NAMES_CONTENT.test(part) && isMadeForOthers(part, wording));
const JOINS_THINGS = / (?:and|or|i|oraz|lub|&) /;
/** Whether a clause names texts of the site, among other things or alone. In doubt it does: the question is a small harm, and a lost language is not. */
const isContent = (clause: string, wording: Wording): boolean => clause.split(JOINS_THINGS).some((part) => NAMES_CONTENT.test(part) && !isMadeForOthers(part, wording));
/** "In German", "in plain German", "should be German". */
const IN_LANGUAGE = new RegExp(` (?:(?:in|into|po|w jezyk(?:u|ach))(?: [a-z]+)?|be|are|is|byc|sa|jest|beda) ${LANGUAGE}`);
/** A clause that only names the language of the one before it ("Content, in German", "Treść: niemiecki"). */
const ONLY_LANGUAGES = new RegExp(`^(?:(?:only|also|both|in|tylko|takze|po|w jezyku) ){0,3}${LIST}(?: only)?$`);
const LANGUAGE_CONTENT = new RegExp(`(?<![a-z])${LANGUAGE}(?: language)? ${CONTENT}`);
/** Languages at the end of a clause without a word that leads to them ("User interface Arabic and English"). */
const ENDS_WITH_LANGUAGES = new RegExp(` ${LIST}$`);
/** A subject, and no language of the text: "Information about German", "Content for learning German". */
const LEADS_TO_SUBJECT = / (?:about|on|o|for|dla|to|and|or|from|z|of)$/;
/** "We also need German", "Prosimy dodać niemiecki": a language that is asked for by its name alone. */
const ASKS_FOR_LANGUAGE = new RegExp(
  `(?<![a-z])(?:add|adding|include|including|need|needs|want|wants|potrzebn[a-z]*|potrzebuj[a-z]*|doda[a-z]*|chc(?:e|emy)|przyda(?:lby)? sie)(?: (?:the|a|an|also|to|please|language|version|in|tez|takze|rowniez|jeszcze|jezyk[a-z]*|wersj[a-z]*)){0,3} ${LIST}(?: (?:too|as well|also|please|later|tez|takze|rowniez))?$`,
);
const namesSiteOrContent = (clause: string, wording: Wording): boolean => NAMES_SITE.test(clause) || isContent(clause, wording);
/** Whether a wish gives the site or its texts a language, however much stands between the two. */
function isContentInLanguage(text: string, wording: Wording): boolean {
  const clauses = text.split(" | ");
  return clauses.some((clause, at) => {
    const said = clause.search(IN_LANGUAGE);
    if (said >= 0 ? namesSiteOrContent(clause.slice(0, said), wording) : ONLY_LANGUAGES.test(clauses[at + 1] ?? "") && isContent(clause, wording)) return true;
    const end = clause.search(ENDS_WITH_LANGUAGES);
    if (end >= 0 && !LEADS_TO_SUBJECT.test(clause.slice(0, end)) && !TAUGHT.test(clause) && isContent(clause.slice(0, end), wording)) return true;
    return LANGUAGE_CONTENT.test(clause) && isContent(clause, wording);
  });
}
/** Whether a wish that no rule reads may mean the language of the site. `text`: its normalized clauses, `wording`: that of the whole wish. */
export const mayMeanSite = (text: string, wording = wordingOf(text)): boolean =>
  isContentInLanguage(text, wording) || ((OF_THE_SITE.test(text) || isListOfLanguages(text) || text.split(" | ").some((clause) => ASKS_FOR_LANGUAGE.test(clause))) && (!TAUGHT.test(text) || NAMES_SITE.test(text)));

/** "... in German", "... po niemiecku dla turystów": where a clause says in which language something is, and nothing that the language belongs to ("in German cuisine"). */
const SAID_IN = new RegExp(
  ` (?:(?:also|both|fully|only) )?(?:in|into|po|w jezyk(?:u|ach))(?: (?:both|the|plain|simple|easy|good|fluent|clear))? ${LIST}(?=$| (?:for|on|at|by|with|when|if|as|too|also|please|and|or|dla|na|przy|przez|z|ze|od|do|w|gdy|jesli|tez|takze|rowniez|i|oraz|lub|later|needed|pozniej|mile|potrzebn[a-z]*)(?![a-z]))`,
);
/** The same where it has to be so: "Booking form has to be German". */
const HAS_TO_BE = new RegExp(` (?:should|must|(?:has|have|needs?) to|ma|maja|musi|musza|powinn[a-z]*)(?: (?:also|tez|takze|rowniez))? (?:be|byc) (?:in |po |w jezyku )?${LIST}$`);
/** A clause that is nothing but languages, which may say as much of the one before it: "Blog (German)", but not "Wine (German)". */
const NOTHING_BUT_LANGUAGES = new RegExp(`^ *(?:(?:also|plus|and|tez|takze|rowniez|oraz|i) )?${LIST} *$`);
/** Two languages in one word: "Menu polsko-angielskie". */
const PAIR = new RegExp(` [a-z]+[sc]ko ${LANGUAGE}$`);
/**
 * What a wish says to be in a language, without an "only", and that language: the clause before it, or the one that it stands behind
 * ("Leaflets, in German"). `bare`: the language stands there alone. `weak`: no "in" leads to it, so it may as well be where goods come
 * from or a nation ("Cheese must be French", "Przyjaźń polsko-niemiecka"), and counts only behind a page or a function.
 */
export function thingInLanguage(text: string): { thing: string; languages: string[]; bare: boolean; weak: boolean } | undefined {
  const clauses = text.split("|").map((clause) => ` ${wantedLanguages(clause)}`);
  for (const [at, clause] of clauses.entries()) {
    const bare = at > 0 && NOTHING_BUT_LANGUAGES.test(clause);
    const inside = bare ? null : (HAS_TO_BE.exec(clause) ?? SAID_IN.exec(clause));
    const found = bare ? NOTHING_BUT_LANGUAGES.exec(clause) : (inside ?? PAIR.exec(clause));
    if (found === null) continue;
    const thing = clause.slice(0, found.index).trim() || (clauses[at - 1] ?? "").trim();
    // "Menu: English, German" goes on behind each comma.
    const listed = bare ? clauses.slice(at + 1).filter((next) => NOTHING_BUT_LANGUAGES.test(next)).join(" ") : "";
    if (thing !== "") return { thing, languages: [...new Set(`${found[0]} ${listed}`.split(/[^a-z]+/).flatMap((word) => tagOf(word) ?? []))], bare, weak: !bare && !/ (?:in|into|po|w jezyk(?:u|ach)) /.test(found[0]) };
  }
  return undefined;
}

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
/** The languages that a wish names in the language of its brief, where they may be those of the site; `several`: it names none. `prose`: only a language at the end counts, as a "Website für ein französisches Restaurant" is none in French. */
function wishedElsewhere(source: string, spoken: string, prose = false): { languages: string[]; several: boolean } {
  const text = normalizeText(source);
  const none = { languages: [], several: false };
  if (TAUGHT_ELSEWHERE.test(text)) return none;
  const found = namesIn(spoken).filter(([, name]) => name.test(text));
  if (found.length === 0) return { ...none, several: SEVERAL_ELSEWHERE.test(text) };
  const spaced = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(text);
  const named = `(?:${found.map(([, name]) => name.source).join("|")})\\p{L}*\\p{M}*`;
  const ends = new RegExp(`(?<!\\p{L})(?:${IN_ELSEWHERE}) ${named}(?:,? (?:\\p{L}{1,3} )?${named}){0,5}[.!]?$`, "u").test(text);
  return ends || (!prose && (!spaced || SITE_ELSEWHERE.test(text))) ? { languages: found.map(([tag]) => tag), several: false } : none;
}

/** Where a sentence ends, and no abbreviation ("w jęz. ang."). */
const SENTENCES = /(?<=[.!?])(?<!(?<!\p{L})(?:j|jęz|jez|ang|niem|ukr|franc|hiszp|wł|ros)\.)\s+|[;\n]+/iu;
/** A sentence that wants something. */
const WANTS = /(?<![a-z])(?:please|need|needs|want|wants|would like|should|must|has to|have to|add|translated|prosimy|prosze|potrzeb[a-z]*|chce|chcemy|chcielibysmy|powinn[a-z]*|musi|musza|ma byc|maja byc|doda[a-z]*|mile widzian[a-z]*|welcome|nice to have)(?![a-z])/;
/** Or says that it is there in a language, which counts only of the site and its texts: "Interpreters are available in Urdu". */
const IS_THERE = /(?<![a-z])(?:available|dostepn[a-z]*)(?![a-z])/;
/** "Immigrants who need a page in Spanish". */
const A_PAGE = / (?:need|want)s? an? (?:web ?)?page in /;
const SITE_NAME = "(?:web ?sites?|sites?|homepage|stron[aey]|witryn[aey]|serwis)";
const IN_SEVERAL = "(?:in (?:two|three|four|several|many|multiple|different) languages|w (?:dwoch|trzech|czterech|kilku|wielu) jezykach)";
const SEVERAL_EN = "(?:bilingual|trilingual|multilingual)";
const SEVERAL_PL = "(?:dwu|troj|wielo)jezyczn";
/** A word of the name of a client, and none that tells what is done or offered there: "a choir singing", "a school with lessons". */
const OF_CLIENT = "(?!(?:with|who|that|which|where|and|in|on|about|z|ze|w|o|i|oraz|gdzie|ktor[a-z]*|[a-z]+(?:ing|ed)|[a-z]+(?:ac|on|an)(?:ego|ej|ych|a|y|e))(?![a-z]))[a-z]+";
/** A site in several languages that it does not name. A "Website of a bilingual school" is none, and neither is a "Strona dwujęzycznego przedszkola". */
const SEVERAL_FOR_SITE = new RegExp(
  `(?<![a-z])(?:${SEVERAL_EN} (?:(?!school|nursery|kindergarten|preschool|education)[a-z]+ ){0,2}${SITE_NAME}|${SITE_NAME} ${SEVERAL_EN}|${SEVERAL_PL}(?:[aey]|ej) (?:internetow[a-z]* )?${SITE_NAME}|${SITE_NAME}(?: internetow[a-z]*)? ${SEVERAL_PL}[aey]|` +
    `${SITE_NAME}(?: internetow[a-z]*)?(?: (?:of|for)(?: (?:an?|the|our|my|this)(?: ${OF_CLIENT}){1,3}|(?: ${OF_CLIENT}){1,3}(?<!s))|(?: dla)?(?: ${OF_CLIENT}){1,3})? ${IN_SEVERAL})(?![a-z])`,
);
/** What people do in a language, or are served in: that is no language of the site ("We want to speak in German", "customer service in German"). */
const SAID_OF_PEOPLE =
  /(?<![a-z])(?:to|who|we|they|and) (?:speak|talk|work|study|learn|teach|live|read|write|sing)(?: [a-z]+){0,2}$|(?<![a-z])(?:exams?|services?|support|lessons?|courses?|classes|jobs?|obslug[aei]?|egzamin[a-z]*|lekcj[a-z]*|kurs[a-z]*|zajec[a-z]*|prac[aey]|(?:mowic|rozmawiac|pracowac|uczyc sie|studiowac)(?: [a-z]+){0,2})$/;
/** "Holidays in Italian villas" names no language: there the name belongs to what follows, unless the site is in it or something is wanted. */
const BELONGS_TO_NEXT = new RegExp(`(?<= in)(?<!(?:site|page|version)s? in) ${LANGUAGE}(?= (?!(?:versions?|language|for|on|at|by|with|when|if|as|too|also|please|and|or|so|because|but|later|only)(?![a-z])|${LANGUAGE})[a-z])`, "g");
/**
 * The sentences beside the wishes (purpose, goal, audience, notes) that may ask for a language that is not `planned`. Nothing is planned
 * from them, and none is read where the brief gives the languages itself. The goal and the audience are about people, so they count only
 * where they name the site or its texts. `spoken`: the language of the brief.
 */
export function openLanguageSentences({ project, goals, audience, notes = "" }: ProjectBrief, planned: ReadonlySet<string>, spoken: string | undefined): OpenWish[] {
  if ((project.locales ?? []).length > 0) return [];
  const sentences = [project.purpose, goals.primaryOutcome, audience.primary, notes].flatMap((text, at) => text.split(SENTENCES).map((sentence) => ({ sentence, ofPeople: at === 1 || at === 2 })));
  return sentences.flatMap(({ sentence, ofPeople }): OpenWish[] => {
    const source = sentence.trim();
    if (source === "") return [];
    const said = clausesOf(source).split(" | ").map(wantedLanguages).filter(Boolean).join(" | ").replace(BELONGS_TO_NEXT, (name, _at, all: string) => (WANTS.test(all) ? name : ""));
    const wording = wordingOf(said);
    const found = thingInLanguage(said);
    const wants = found !== undefined && !found.bare && !found.weak && (WANTS.test(said) || (IS_THERE.test(said) && namesSiteOrTexts(said))) && !isOffered(found.thing, wording) && !SAID_OF_PEOPLE.test(found.thing);
    const asks = ofPeople ? (namesSiteOrTexts(said) && mayMeanSite(said, wording)) || (wants && A_PAGE.test(` ${said}`)) : mayMeanSite(said, wording) || wants;
    const languages = asks ? said.split(/[^a-z]+/).flatMap((word) => tagOf(word) ?? []) : [];
    const elsewhere = spoken !== undefined && spoken !== "pl" && spoken !== "en" && SITE_ELSEWHERE.test(normalizeText(source)) ? wishedElsewhere(source, spoken, true).languages : [];
    const missing = [...new Set([...languages, ...elsewhere])].filter((tag) => !planned.has(tag));
    return missing.length > 0 || (planned.size < 2 && SEVERAL_FOR_SITE.test(said)) ? [{ source, languages: missing }] : [];
  });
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
    const languages = new Set(mayMeanSite(text, wordingOf(normalizeText(withLanguagesWritten(source)))) ? text.split(/[^a-z]+/).flatMap((word) => tagOf(word) ?? []) : []);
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
