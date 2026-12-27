/**
 * How the wording of a feature is read for the list of pages (ADR-0009): which known subject it names, whether it says more than
 * its function does, and what it refuses. In doubt nothing is recognised, and the page keeps the words of the client.
 */
import { NAMED_LANGUAGES, TOPIC_IDS, topicOf, topicTitle, type TopicId } from "./pages.js";
import { PAYMENT_PROVIDER_TERMS } from "./providers.js";
import { anyTerm, normalizeText, withoutRefusals } from "./text.js";
import type { Capability } from "./vocabulary.js";

/** Whether every word is one of `words`: a pattern for a whole word, or several joined by "|". */
const onlyWords = (words: string): ((text: string) => boolean) => {
  const known = new RegExp(`^(?:${words})$`);
  return (text) => {
    const all = text.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
    return all.length > 0 && all.every((word) => known.test(word));
  };
};
const JOINING = "and|or|with|the|our|your|an?|in|on|by|at|to|via|through|i|oraz|lub|z|ze|na|w|do|przez|nasz[a-z]*|und|mit|unsere?";

// --- known subjects -----------------------------------------------------------------------------------------------------

/** Words before the name of a page that say nothing about it. */
const LEAD = /^(?:(?:the|our|an?|nasz[ae]?|nasi|strona|podstrona|zakladka|sekcja) )+/;
/** What is on a page: "with ..." behind its name says so and names nothing else ("Team with photos"). */
const ON_PAGE = onlyWords(
  `${JOINING}|short|krotki[a-z]*|prices?|photos?|pictures?|images?|maps?|descriptions?|hours|bios?|cen[a-z]*|cennik[a-z]*|zdjeci[a-z]*|map[aey]|opis[a-z]*|godzin[a-z]*|biogram[a-z]*|preisen?|fotos|bildern`,
);
/** Subjects behind which anything after "with" is on the page ("Menu with wines"): elsewhere it changes the meaning ("Projects with schools"). */
const WITH_ANYTHING = new Set<TopicId>(["menu", "prices"]);
/** Subjects behind which a colon or brackets list the contents ("Offer: weddings, christenings"), and no other sense ("Program: loyalty points"). */
const LISTS_CONTENTS = new Set<TopicId>(["about", "offer", "services", "prices", "menu", "faq"]);
// --- the start page and what is on it ------------------------------------------------------------------------------------

const START_NAME = "home[\\s-]?page|(?:start|front|main)[\\s-]?page|strona\\s+(?:główna|glowna|startowa)|startseite";
const START_LOOK =
  "the|our|an?|new|modern|simple|nice|beautiful|attractive|clean|elegant|fresh|minimal(?:ist)?|nasza|nowa|nowoczesna|prosta|ładna|ladna|czytelna|przejrzysta|elegancka|estetyczna|atrakcyjna|minimalistyczna|unsere|neue|moderne|eine";
const START_HEAD = new RegExp(`^(?:(?:${START_LOOK})\\s+)*(?:${START_NAME})(?=$|[^\\p{L}\\p{N}])\\s*`, "iu");
/** Large pictures and the like, which are no subject ("Homepage slider"). */
const ON_START =
  "hero|sliders?|banner[a-z]*|baner[a-z]*|carousel|slajder[a-z]*|karuzel[a-z]*|video|wideo|animation|cta|call|action|images?|photos?|pictures?|sections?|sekcj[a-z]*";
const isDecoration = onlyWords(`${JOINING}|big|large|full|screen|${ON_START}`);
/** What may stand behind the name and list the contents: "with ...", a colon, one dash, or brackets. */
const START_LISTS = [
  /^(?:with|z|ze|mit|including|incl\.|featuring|(?:that|which)\s+(?:has|shows)|zawierająca)\s+(.+)$/iu,
  /^((?:without|bez|ohne)\s.+)$/iu,
  /^:\s*(.+)$/u,
  /^[-–—]\s+(?!.*\s[-–—]\s)(.+)$/u,
  /^\((?!(?:for|dla|für)\s)([^()]+)\)$/iu,
];
/** "Reviews on the home page", "Slider na stronie głównej": group 1 is what stands there. */
const ON_START_PAGE = new RegExp(
  `^(.+?)[\\s,:–—-]+(?:(?:on|at|for)\\s+(?:(?:the|our)\\s+)?(?:home[\\s-]?page|(?:start|front|main)[\\s-]?page)|na\\s+(?:naszej\\s+)?stron(?:ie|ę|e)\\s+(?:głównej|glownej|startowej|główną|glowna|startową|startowa)|auf\\s+(?:der|unserer)\\s+startseite)$`,
  "iu",
);
/** Polish names behind "z" ("z opiniami i mapą"), as they are called alone. */
const BEHIND_WITH: Readonly<Record<string, string>> = {
  ...{ opiniami: "opinie", referencjami: "referencje", realizacjami: "realizacje", cennikiem: "cennik", cenami: "ceny", ofertą: "oferta", usługami: "usługi", zespołem: "zespół", kadrą: "kadra", historią: "historia" },
  ...{ partnerami: "partnerzy", sponsorami: "sponsorzy", certyfikatami: "certyfikaty", wydarzeniami: "wydarzenia", aktualnościami: "aktualności", galerią: "galeria", mapą: "mapa", mapką: "mapka", blogiem: "blog" },
  ...{ kontaktem: "kontakt", numerem: "numer", telefonem: "telefon", adresem: "adres", danymi: "dane", kontaktowymi: "kontaktowe", kontaktowym: "kontaktowy", godzinami: "godziny", formularzem: "formularz", newsletterem: "newsletter" },
  ...{ kalkulatorem: "kalkulator", pytaniami: "pytania", programem: "program", banerem: "baner", sliderem: "slider", filmem: "film", kalendarzem: "kalendarz", regulaminem: "regulamin" },
};
const BEHIND_WITH_PLAIN = new Map(Object.entries(BEHIND_WITH).flatMap(([form, name]) => [[form, name], [normalizeText(form), name]]));
export const namedAlone = (wording: string): string => wording.replace(/\p{L}+/gu, (word) => BEHIND_WITH_PLAIN.get(word.toLowerCase()) ?? word);

const LISTED = /\s*[,;•|]\s*/u;
const JOINED = /^(.+?)\s+(?:and|und|i|oraz|&|\+)\s+(.+)$/iu;
/** The things of a list. "and" parts two only where the first is known by itself: "Logos of clients and partners" is one. */
function listedParts(list: string): string[] {
  return list.split(LISTED).flatMap((piece) => {
    const parts: string[] = [];
    let rest = piece.replace(/^(?:and|und|i|oraz)\s+/iu, "");
    for (;;) {
      const [, first = "", others = ""] = topicNamed(rest) !== undefined ? [] : (JOINED.exec(rest) ?? []);
      const known = first !== "" && (isDecoration(normalizeText(first)) || topicNamed(namedAlone(first)) !== undefined || FUNCTION_ON_START.test(normalizeText(namedAlone(first))));
      if (!known) return [...parts, rest];
      parts.push(first);
      rest = others;
    }
  });
}
/** Functions that may stand on a start page beside known subjects. */
const FUNCTION_ON_START = /^(?:(?:contact|quote|enquiry) form|formularz(?: [a-z]+)?|maps?|mapa(?: dojazdu)?|(?:photo )?gallery|galeria(?: zdjec)?|newsletter|news|aktualnosci|blog|(?:online )?booking|kontaktformular|karte)$/;

export interface StartPageWish {
  /** What it lists, each part by its own name and without what is refused; empty when it names the start page only. */
  parts: string[];
  /** Whether they stand on the start page; "Homepage and contact" and "Homepage, about us, contact" name several pages. */
  onStart: boolean;
}
/** What is left behind the name of the start page at the beginning of a wording; undefined when it speaks of something else. */
function behindStartPage(said: string): string | undefined {
  const head = START_HEAD.exec(said)?.[0];
  if (head === undefined) return /^home\s+(?:with\s+)?(.+)$/iu.exec(said)?.slice(1).find((rest) => isDecoration(normalizeText(rest))) ?? (normalizeText(said) === "home" ? "" : undefined);
  const tail = said.slice(head.length);
  if (tail === "" || isDecoration(normalizeText(tail))) return tail;
  return START_LISTS.map((pattern) => pattern.exec(tail)?.[1]).find((list) => list !== undefined);
}
/**
 * A wish for the start page and what it puts there. The bare word "home" is no clear name of it: "Home with garden" and "Home:
 * care for the elderly" are what an estate agent and a care home offer.
 */
export function startPageWish(wording: string): StartPageWish | undefined {
  const said = withoutEndMark(wording).replace(/\s+/g, " ").trim();
  const parts = (list: string): string[] =>
    list === ""
      ? []
      : listedParts(list)
          .map((part) => namedAlone(part.replace(/^(?:with|z|ze|mit|an?|the|our)\s+/iu, "")).trim())
          .filter((part) => part !== "" && refusedThing(part.replace(/^ohne\s/iu, "no ")) === undefined);
  const behind = behindStartPage(said);
  if (behind !== undefined) return { parts: parts(behind), onStart: true };
  const there = ON_START_PAGE.exec(said)?.[1];
  if (there !== undefined) return { parts: parts(there), onStart: true };
  const beside = new RegExp(`^(?:home|${START_NAME})\\s*(?:&|\\+|,|and|und|i|oraz)\\s+(.+)$`, "iu").exec(said)?.[1];
  const pages = beside === undefined ? [] : parts(beside.replace(/\s+(?:sub)?pages$/iu, ""));
  return pages.length > 0 && pages.every((page) => topicNamed(page) !== undefined) ? { parts: pages, onStart: false } : undefined;
}

// --- known subjects, continued -------------------------------------------------------------------------------------------

const NAMES: readonly [RegExp, TopicId][] = TOPIC_IDS.flatMap((id): [RegExp, TopicId][] => {
  const terms = topicOf(id).terms ?? [];
  return terms.length === 0 ? [] : [[new RegExp(`^(?:${[...terms].sort((a, b) => b.length - a.length).join("|")})(?: (?:page|section))?(?=$|[ :(])(.*)$`), id]];
});
const describesPage = (id: TopicId, tail: string): boolean => {
  if (tail === "") return true;
  const beside = /^ (?:with|z|ze|mit) (.+)$/.exec(tail)?.[1];
  if (beside !== undefined) return WITH_ANYTHING.has(id) || ON_PAGE(beside);
  // "Menu (for children)" and "Menu (no gluten)" are menus of their own, like "Menu without gluten".
  return LISTS_CONTENTS.has(id) && /^(?: ?: .+| ?\((?!(?:for|dla|fur|no|without|bez) )[^()]+\))$/.test(tail);
};

const CONTACT = /(?<![a-z])(?:contact|kontakt(?:u|y|em|ow[a-z]+|formular|daten|seite)?)(?![a-z])/;
/** Contact data and what stands beside it: "Kontakt, mapa i godziny otwarcia", "Contact details and directions". */
const CONTACT_PARTS = onlyWords(
  `${JOINING}|us|page|section|details?|information|info|data|form|maps?|google|location|address|directions|opening|business|office|hours|phone|telephone|mobile|e|e?mail|fax|whatsapp|numbers?|how|find|get|reach|here|where|we|are|contact|only|just|` +
    "strona|kontakt[a-z]*|formularz[a-z]*|dan[ey]|danymi|adres[a-z]*|map[aey]|mapka|dojazd[a-z]*|jak|dojechac|lokalizacj[a-z]*|godzin[a-z]*|otwarcia|pracy|przyjec|telefon[a-z]*|numer[a-z]*|nas|nami|gdzie|jestesmy|znalezc|faks|tylko|jedynie|" +
    "karte|anfahrt|lageplan|adresse|anschrift|offnungszeiten|" +
    // The number itself: "Contact: 0123 456 789".
    "[0-9]+",
);
const HOURS = anyTerm(["opening hours", "business hours", "office hours", "hours of opening", "godzin* otwarcia", "godzin* przyjec", "godzin* pracy", "offnungszeiten"]);
export const namesHours = (wording: string): boolean => HOURS.test(normalizeText(wording));
/** Contact data that a wording names alone. With another word they may be goods: "Business phone", "Mobile phone", "Telefony", "Business address". */
const CONTACT_DATA =
  /^(?:(?:only|just|tylko|jedynie) )?(?:(?:our|the|an?|nasz[ae]?) )?(?:dane (?:kontaktowe|adresowe)|address(?: and .*)?|(?:postal|e ?mail) address|adres(?: (?:pocztowy|e ?mail))?|adresse|anschrift|(?:tele)?phone(?: numbers?)?|telefon|telefonnummer|numery? telefon(?:u|ow))(?: (?:only|tylko))?$/;
/** The kinds of contact data: two of them, in any order, are data and no goods ("Phone and address", "Telefon, e-mail"). */
const CONTACT_KINDS = ["address|adres[a-z]*|anschrift", "(?:tele)?phone(?: numbers?)?|telefon[a-z]*", "e ?mail[a-z]*", "whatsapp", "fax|faks"].map((kind) => new RegExp(`(?<![a-z])(?:${kind})(?![a-z])`));
const listsContactData = (text: string): boolean => {
  // "E-mail address" is one kind and not two.
  const data = text.replace(/(?<![a-z])(?:e ?mail address|adres[a-z]* e ?mail)(?![a-z])/g, "email");
  return CONTACT_KINDS.filter((kind) => kind.test(data)).length > 1;
};
/** Whether a normalized wording is about the contact page and nothing else. */
export const saysContact = (text: string): boolean => CONTACT_PARTS(text) && (CONTACT.test(text) || HOURS.test(text) || CONTACT_DATA.test(text) || listsContactData(text));

const END_MARKS = /(?<![ .,;:!?])[ .,;:!?]+$/;
/** The words of a wish without the mark at its end ("Projects?"). */
export const withoutEndMark = (wording: string): string => wording.replace(END_MARKS, "");

/** Names side by side, as a brief in two languages writes them: "O nas / About us", "Cennik | Prices", "Team (Zespół)". */
const SIDES = /\s*[/|]\s*|\s+[-–—]\s+|\s*\(([^()]*)\)\s*$/u;
const sidesOf = (wording: string): string[] => withoutEndMark(wording).split(SIDES).filter((side) => side !== undefined && side.trim() !== "");
/** The names of the subject that make up the whole wording: one, or one for each language; none when it says anything else. */
export function namesOf(id: TopicId, wording: string): string[] {
  if (isNameOf(id, wording)) return [wording];
  const sides = sidesOf(wording);
  return sides.length > 1 && sides.every((side) => isNameOf(id, side)) ? sides : [];
}

/** The subject that a wording names, when it says nothing else but what is on the page ("Menu with prices"). */
export function topicNamed(wording: string): TopicId | undefined {
  const text = normalizeText(withoutEndMark(wording));
  if (behindStartPage(withoutEndMark(wording).trim()) !== undefined) return "home";
  const found = (of: string): TopicId | undefined =>
    NAMES.find(([name, id]) => {
      const tail = name.exec(of)?.[1];
      return tail !== undefined && describesPage(id, tail);
    })?.[1];
  // As it stands first: "Strona główna" and "Our story" begin with such a word themselves.
  const one = found(text) ?? found(text.replace(LEAD, "")) ?? (saysContact(text) ? "contact" : undefined);
  if (one !== undefined) return one;
  const [first = "", ...others] = sidesOf(wording);
  const topic = others.length > 0 ? topicNamed(first) : undefined;
  return topic !== undefined && namesOf(topic, wording).length > 0 ? topic : undefined;
}
/** Names of lists that no term above has, because a function brings the page. */
const LIST_NAMES: Partial<Record<TopicId, readonly string[]>> = {
  blog: ["articles", "artykuly"],
  news: ["aktualnosci i komunikaty", "aktualnosci i ogloszenia", "news and updates", "news and announcements", "news and events"],
};
const ALL_NAMES = new Map(TOPIC_IDS.map((id) => [id, new Set([...(topicOf(id).terms ?? []), ...(LIST_NAMES[id] ?? []), ...Object.values(topicOf(id).names).map(normalizeText)])]));
const isExactName = (id: TopicId, wording: string): boolean => ALL_NAMES.get(id)?.has(normalizeText(wording)) ?? false;
const OUR = /^(?:our|nasz[ae]?|nasi)\s+/iu;
/** Words around a name that call it a page: no part of the title ("Strona O nas", "The team", "Projects page"). */
const CALLED_PAGE = /^(?:(?:the|an?|strona|podstrona|zakładka|zakladka|sekcja)\s+)+|\s+(?:page|section)$/giu;
/** Whether the wording is a name of the subject and nothing more, but for "our" and the words that call it a page. */
export function isNameOf(id: TopicId, wording: string): boolean {
  const said = withoutEndMark(wording);
  const name = said.replace(CALLED_PAGE, "");
  return [said, name, name.replace(OUR, "")].some((one) => isExactName(id, one));
}
/** The title that such a name gives: "Projects" for "Projects?", "Our projects" for itself, "Team" for "The team". */
export function titleOfName(id: TopicId, wording: string): string {
  const said = withoutEndMark(wording);
  // "Strona główna" and "About us page": a name that holds such a word itself keeps it.
  return isExactName(id, said) ? said : said.replace(CALLED_PAGE, "");
}
/** Two names that differ by "our" only are one ("Projects", "Our projects"). */
export const nameKey = (title: string): string => normalizeText(title.replace(OUR, ""));
/** Whether it is the name of the subject in another language than that of `locale` ("Cennik" on an English page). */
export const isNameElsewhere = (id: TopicId, wording: string, locale: string): boolean => {
  const name = normalizeText(withoutEndMark(wording));
  const isIn = (language: string): boolean => normalizeText(topicTitle(id, language) ?? "") === name;
  return !isIn(locale) && NAMED_LANGUAGES.some(isIn);
};

const LEGAL = TOPIC_IDS.filter((id) => topicOf(id).type === "legal");
/** Beside another legal text only: "Cookies" alone may be for sale. */
const LEGAL_PART: readonly [RegExp, TopicId][] = LEGAL.map((id) => [
  new RegExp(`^(?:${[...(topicOf(id).terms ?? []), ...(id === "cookie-policy" ? ["cookies"] : [])].sort((a, b) => b.length - a.length).join("|")})(?=$|,| (?:and|i|oraz|&|und) )`),
  id,
]);
/** The legal texts that a wording lists, when it lists several and nothing else ("Regulamin i polityka prywatności"); each has a page of its own. */
export function legalTopics(wording: string): TopicId[] {
  const found: TopicId[] = [];
  let rest = normalizeText(wording);
  while (rest !== "") {
    const part = LEGAL_PART.map(([name, id]) => ({ id, length: name.exec(rest)?.[0].length ?? 0 })).sort((a, b) => b.length - a.length)[0];
    if (part === undefined || part.length === 0) return [];
    if (!found.includes(part.id)) found.push(part.id);
    rest = rest.slice(part.length).replace(/^,? ?(?:(?:and|i|oraz|&|und) )?/, "");
  }
  return found.length > 1 ? found : [];
}

const ABOUT = /^(?:about|o|uber) (?=[^ ])/;
/** "Contact lenses" are goods. */
const BEGINS_WITH_CONTACT = /^(?:contact(?! lens)|kontakt)/;
/** Whether a wording names, in other words than the known ones, a page that every site has: "O przychodni", "Contact for bookings". */
export function namesUsual(topic: TopicId, wording: string): boolean {
  const text = normalizeText(wording).replace(LEAD, "");
  return (topic === "about" && ABOUT.test(text)) || (topic === "contact" && BEGINS_WITH_CONTACT.test(text));
}

// --- refusals -----------------------------------------------------------------------------------------------------------

const REFUSAL =
  /^(?:please |prosimy )?(?:(?:we|i) |there (?:is|are|will be) )?(?:no need (?:for|of)|no|not|without|bez|brak|(?:do not|don['’]?t|nie) (?:need|want|have|include|add|show|publish|chce(?:my)?|potrzeb[a-z]*|dodawa[a-z]*|pokazuj[a-z]*)|nie (?:ma|bedzie)) (?:(?:an?|the|any|our|separate|osobn[a-z]*|zadn[a-z]*) )*/;
/** The refusal behind the thing: "FAQ not needed", "Cennik nie jest potrzebny". */
const REFUSED_BEHIND = / (?:(?:is|are|jest|sa) )?(?:not (?:needed|wanted|required|necessary|planned)|unnecessary|niepotrzebn[a-z]*|zbedn[a-z]*|nie (?:(?:jest|sa) )?(?:potrzebn|planowan|wymagan|konieczn)[a-z]*)$/;
/** Where and for how long something is refused: it stays refused ("No prices on the site", "Bez opinii na razie"). */
const REFUSED_WHERE =
  /(?: (?:(?:on|in|from) (?:(?:the|our|this|new) )*(?:web ?)?(?:site|website|page)|online|yet|for now|now|right now|at the moment|at present|at this stage|at all|please|thanks|thank you|na (?:(?:naszej|tej|nowej) )?stronie(?: (?:internetowej|www))?|w (?:serwisie|witrynie|internecie)|na razie|narazie|poki co|obecnie|teraz|jeszcze|w ogole|na tym etapie|na te chwile))+$/;
/** A refusal that names its things behind a colon or a dash: "Not needed: blog". "Zbędne kilogramy" is none. */
export const NOT_NEEDED_LEAD = /^\s*(?:not\s+(?:needed|wanted|required)|niepotrzebn\p{L}*|zbędn\p{L}*)(?:\s*:\s*|\s+[-–—]\s+)/iu;
/** What a clause refuses, normalized: "FAQ" of "No FAQ yet"; undefined when it refuses nothing. "Not only weddings" refuses nothing. */
export function refusedThing(wording: string): string | undefined {
  const text = normalizeText(withoutEndMark(wording.replace(NOT_NEEDED_LEAD, "No ")));
  const lead = REFUSAL.exec(text)?.[0];
  const thing = lead === undefined ? (REFUSED_BEHIND.test(text) ? text.replace(REFUSED_BEHIND, "") : undefined) : text.slice(lead.length).replace(/ (?:needed|required|necessary)$/, "");
  return thing === undefined || /^(?:code|reply|shows?|more|limits?|limitu|limitow|ograniczen|only|just|tylko)(?![a-z])/.test(thing) ? undefined : thing.replace(REFUSED_WHERE, "");
}
/** A refusal for one page only ("No prices on the services page", "Bez filmu na stronie głównej"): no other page goes without it. */
const ON_ONE_PAGE = /.\s(?:(?:on|in|from) (?:the |our )?(?:home ?page|(?!(?:web ?)?site |whole |entire |new |this )(?:[a-z]+ ){1,3}page)|na (?:naszej )?(?:pod)?stronie (?!(?:internetowej|www)$)[a-z]+(?: [a-z]+)?|auf der startseite)$/;
export const refusesOnOnePage = (wording: string): boolean => {
  const text = normalizeText(withoutEndMark(wording));
  return REFUSAL.test(text) && refusedThing(wording) !== undefined && ON_ONE_PAGE.test(text);
};
const REFUSED_LEAD = /^(?:(?:no|bez|the|an?|stron[ya]|podstron[ya]|zakladk[ia]|sekcj[ia]) )*/;
const REFUSED_NAMES: readonly [RegExp, TopicId][] = TOPIC_IDS.flatMap((id): [RegExp, TopicId][] => {
  const { terms = [], refused = [] } = topicOf(id);
  return terms.length === 0 ? [] : [[new RegExp(`^(?:${[...terms, ...refused].join("|")})(?: (?:page|section)s?)?$`), id]];
});
/** What a refusal of pages names, part by part ("No FAQ or careers page"); undefined for a part that is no known subject. */
function refusedParts(wording: string): (TopicId | undefined)[] {
  const rest = refusedThing(wording);
  if (rest === undefined) return [];
  const topic = (part: string): TopicId | undefined => {
    const name = part.replace(REFUSED_LEAD, "");
    return REFUSED_NAMES.find(([pattern]) => pattern.test(part) || pattern.test(name))?.[1] ?? (/^kontaktow(?:a|ej)$/.test(name) ? "contact" : undefined);
  };
  const whole = topic(rest);
  return whole === undefined ? rest.split(/,? (?:or|nor|and|ani|i|oraz|lub) |, /).map(topic) : [whole];
}
/** Whether a wording refuses pages and names nothing else. */
export const namesRefusedPages = (wording: string): boolean => {
  const parts = refusedParts(wording);
  return parts.length > 0 && !parts.includes(undefined);
};
export const refusedTopics = (wording: string): TopicId[] => refusedParts(wording).flatMap((topic) => topic ?? []);
/** What a page may hold or lack: refused beside its name, it says nothing about the subject ("Team (no photos)", "Kontakt, bez mapy"). */
const PART_OF_PAGE = onlyWords(
  `${JOINING}|any|or|${ON_START}|maps?|prices?|descriptions?|bios?|forms?|films?|galler(?:y|ies)|comments?|links?|icons?|text|names?|details|contact|online|booking|order|quote|application|file|upload|` +
    "zdjec|zdjecia|fotografii|filmow|filmu|mapy|cen|cennika|opisow|biogramow|formularz[a-z]*|kontaktow[a-z]*|galerii|komentarzy|linkow|ikon|animacji|nazwisk|rezerwacji|zamowien|wyceny|zgloszeniow[a-z]*",
);
export const namesPartOfPage = (thing: string): boolean => PART_OF_PAGE(thing);
/** Pictures and films, which a site shows without a function or a known subject ("No video, only photos"). */
export const namesMedia = (wording: string): boolean =>
  /^(?:photos?|photographs|pictures?|images?|videos?|films?|recordings|podcasts?|zdjecia|fotografie|obrazy|filmy?|wideo|nagrania|fotos|bilder)$/.test(normalizeText(withoutEndMark(wording)));
/** Whether the wording of an ordinary page does nothing but refuse it ("Bez cennika", "Without a pricing page"). */
export const onlyRefuses = (wording: string): boolean => namesRefusedPages(wording) || withoutRefusals(wording) === "";

// --- functions: does the wording say more than the function? ---------------------------------------------------------------

const PLAIN_CONTACT_FORM = /^(?:the |our |an? )?(?:contact(?: us)? form|formularz kontaktowy|formularz kontaktu|kontaktformular)(?![a-z])/;
/** Whom or what something is for: that makes it another one than the usual one. */
const FOR = /(?:^|[ ,:(])(?:for|about|to|dla|do|o|w sprawie|fur|zu[mr]?|uber) /;
/** The usual contact form, whatever else it is good for, or just "Contact"; any other form gets a page of its own. */
export const isContactForm = (wording: string): boolean => PLAIN_CONTACT_FORM.test(normalizeText(wording)) || topicNamed(wording) === "contact";
export const namesContact = (wording: string): boolean => CONTACT.test(normalizeText(wording));

const PROVIDERS = PAYMENT_PROVIDER_TERMS.flatMap((term) => term.split(/[ .]/)).join("|");
const WAY_OF_PAYING = onlyWords(
  `${JOINING}|pay|paying|payments?|prepayments?|deposits?|online|internet[a-z]*|cards?|credit|debit|bank|transfers?|wallets?|apple|google|visa|mastercard|blik|secure|safe|fast|quick|easy|checkout|methods?|options?|system|gateway|provider|integration|instalments?|installments?|` +
    `platnos[a-z]*|platnicz[a-z]*|zaliczk[a-z]*|zadat[a-z]*|przedplat[a-z]*|kart[aey]?|kartami|przelew[a-z]*|szybki[a-z]*|bezpieczn[a-z]*|zaplac[a-z]*|oplac[a-z]*|bramk[a-z]*|systemy?|integracj[a-z]*|rat[ay]?|ratami|ratal[a-z]*|metod[ay]|form[ay]|${PROVIDERS}`,
);
/** Something that is paid for by itself, and no way of paying for the goods of a shop. */
const SOLD = anyTerm([
  ...["voucher*", "gift card*", "karta podarunkow*", "karty podarunkow*", "bon podarunkow*", "bony podarunkow*", "bonow podarunkow*", "gutschein*"],
  ...["membership*", "czlonkostw*", "czlonkowsk*", "skladk*", "subscription*", "subskrypcj*", "abonament*", "prenumerat*", "ticket*", "bilet*", "karnet*"],
  ...["course*", "kursu", "kursow", "kurs", "access to", "dostep*", "paid content", "paid listing*", "paid job*", "platn* tresci", "platn* ogloszen*", "crowdfunding", "tithe*", "tithing", "ofiar*"],
]);
export const isSold = (wording: string): boolean => SOLD.test(normalizeText(wording));

const NEWSLETTER_FOR = / (?:for|about|dla|o|fur|uber) /;
const NEWSLETTER_OF = /[a-z]['’]s? newsletter/;
/** What the wording of each capability may hold and still say no more than the capability does. */
const PLAIN: Partial<Record<Capability, (text: string) => boolean>> = {
  "contact-form": (text) => saysContact(text) || topicNamed(text) === "contact" || (PLAIN_CONTACT_FORM.test(text) && !FOR.test(text.replace(PLAIN_CONTACT_FORM, ""))),
  payments: WAY_OF_PAYING,
  booking: onlyWords(`${JOINING}|online|bookings?|book|reserve|reservations?|appointments?|schedul[a-z]*|visits?|now|form|calendar|system|tool|module|page|rezerw[a-z]*|zarezerwuj|wizyt[a-z]*|umow[a-z]*|umawian[a-z]*|termin[a-z]*|kalendarz[a-z]*|formularz[a-z]*|internet`),
  // Not "site": a search of the site is another one than that of its products.
  search: onlyWords(`${JOINING}|search|searching|function|bar|box|field|wyszukiw[a-z]*|szukaj[a-z]*|pole`),
  gallery: onlyWords(`${JOINING}|galler(?:y|ies)|photos?|pictures?|images?|page|section|galeri[a-z]*|fotogaleri[a-z]*|zdjec[a-z]*|zdjeciami|fotografii|strona`),
  "file-downloads": onlyWords(`${JOINING}|downloads?|downloadable|files?|documents?|materials?|page|section|plik[a-z]*|dokument[a-z]*|material[a-z]*|pobrania|pobierania|strefa`),
  newsletter: (text) => text.includes("newsletter") && !NEWSLETTER_OF.test(text) && !NEWSLETTER_FOR.test(text.slice(text.indexOf("newsletter"))),
};
/** Whether a wording says nothing beyond the capability, so that two such wishes ("Contact", "Contact form") are one. */
export const saysOnly = (capability: Capability, wording: string): boolean => PLAIN[capability]?.(normalizeText(wording)) ?? true;

const WAY_THERE = anyTerm(["dojazd*", "dojecha*", "directions", "find us", "getting here", "get here", "get there", "our location", "where we are", "gdzie nas", "gdzie jestesmy", "jak do nas", "anfahrt", "lageplan"]);
const PLAIN_MAP = onlyWords(
  `${JOINING}|us|maps?|google|interactive|location|address|of|office|here|map[aey]|mapka|interaktywn[a-z]*|lokalizacj[a-z]*|siedzib[a-z]*|biura|firmy|adres[a-z]*|godzin[a-z]*|otwarcia|opening|hours|karte`,
);
/** Whether a map shows the way to the client. Any other one ("Map of the trails") has its own name and place. */
export const isWayThere = (wording: string): boolean => {
  const text = normalizeText(wording);
  return text === "" || WAY_THERE.test(text) || PLAIN_MAP(text) || saysContact(text);
};

const NEWS = anyTerm(["news", "aktualnosc*", "komunikat*", "ogloszeni*", "announcement*", "neuigkeit*"]);
/** Whether posts are news or a blog: the page is called what the client calls it. */
export const postsTopic = (wording: string): "news" | "blog" => (NEWS.test(normalizeText(wording)) ? "news" : "blog");

const DONATIONS = anyTerm(["donat*", "darowizn*", "spende*", "wplat* na rzecz", "wesprzyj", "support us"]);
export const isDonation = (wording: string): boolean => DONATIONS.test(normalizeText(wording));
/** Donations as a thing of its own beside a shop in one wish; "a part is donated" is none. */
export const listsDonations = (wording: string): boolean => /(?<![a-z])(?:donations|darowizny|spenden)(?![a-z])/.test(normalizeText(wording));

// --- wishes about the whole site -------------------------------------------------------------------------------------------

const WITHOUT_ON_SITE =
  "animations?|stock (?:photos?|photography|images|pictures)|cookies|pop ?ups?|(?:online )?ads|adverts|tracking|trackers|autoplay(?: videos?| music)?|sliders?|carousels?|" +
  "animacji|(?:zdjec|fotografii|obrazow) (?:stockowych|ze stocka|z banku zdjec)|(?:plikow )?cookies|ciasteczek|wyskakujacych okien(?:ek)?|pop ?upow|reklam|sledzenia|autoodtwarzania|sliderow|slajderow|karuzeli";
const WHOLE_SITE = [
  // How it looks and works.
  "responsive(?: web)?(?: design| layout| site| website| page)?|(?:strona |projekt |wersja |witryna )?responsywn[a-z]*(?: strona| projekt| design| wersja| uklad| witryna)?",
  "(?:mobile|phone) (?:friendly|first|ready|optimi[sz]ed|responsive)(?: design| layout| site| website| version)?|mobile version|works? (?:well )?on (?:mobile|phones|all devices)|wersja mobilna|dostosowan[a-z]* do (?:telefonow|smartfonow|urzadzen mobilnych)",
  "(?:fast|quick)(?: page)? (?:loading|load times?|site|website)|(?:page|loading|site) speed|szybki[a-z]* (?:ladowani|dzialani)[a-z]*(?: strony)?|szybka strona|szybkosc(?: ladowania| dzialania)?(?: strony)?",
  "(?:dark|light)(?: (?:and|or) (?:dark|light))? mode|tryb ciemny|ciemny motyw",
  // What others measure.
  "seo(?: friendly| ready| basics| optimi[sz](?:ed|ation))?(?: site| website)?|(?:optymalizacja|pozycjonowanie)(?: pod)? seo",
  "(?:zgodnosc z |zgodna z )?wcag(?: [0-9.]+)?(?: a{1,3})?(?: complian(?:t|ce)| conformity| compatible)?|accessible(?: design| site| website)?|accessibility|dostepnosc cyfrowa",
  "ssl(?: certificate)?|https|certyfikat ssl",
  // What the whole site does without: no page, and no function. "No music" may be what a hotel or a library promises.
  `(?:no|without|bez|zadnych) (?:${WITHOUT_ON_SITE})(?:(?: (?:or|and|nor|i|ani|lub|oraz)|,)(?: (?:no|bez))? (?:${WITHOUT_ON_SITE}))*`,
  // "No app, only a website".
  "(?:(?:simple|normal|zwykla|prosta) )?(?:website|web site|strona (?:internetowa|www)|witryna)",
  // A small part of every page.
  "cookies? (?:banner|notice|consent|pop ?up|bar)(?: banner)?|(?:baner|banner|pasek|komunikat|zgoda)(?: (?:na|o|z))? (?:cookies?|ciasteczk[a-z]*|pliki cookies?|plikach cookies?)",
  "(?:social media|social) (?:links|icons|buttons)|links to (?:our )?social media|(?:linki|odnosniki|ikony|ikonki|przyciski)(?: do| z)? (?:(?:naszych )?(?:social mediow|social media|mediow spolecznosciowych|profili spolecznosciowych))",
].map((part) => new RegExp(`^(?:(?:an?|the|full|fully|pelna|w pelni) )*(?:${part})$`));
const LANGUAGE = "(?:english|polish|german|french|spanish|italian|ukrainian|czech|slovak|dutch|(?:po |w jezyku )?(?:angielsk|polsk|niemieck|francusk|hiszpansk|wlosk|ukrainsk|czesk|slowack|niderlandzk)[a-z]*|(?:auf )?(?:deutsch|englisch|polnisch))";
/** The one language of the site beside a refusal of others ("No Polish, only English"). "English" alone may be a course. */
const ONE_LANGUAGE = new RegExp(`^(?:no|without|bez|not in|nie) [a-z ]{2,40},? (?:only|just|tylko|jedynie|nur) (?:in )?${LANGUAGE}$|^(?:only|just|tylko|jedynie|nur) (?:in )?${LANGUAGE},? (?:no|without|bez|not in|nie) [a-z ]{2,40}$`);
export const statesOneLanguage = (wording: string): boolean => ONE_LANGUAGE.test(normalizeText(withoutEndMark(wording)));
/** The site as a whole behind a password. A page or a gallery of its own behind one is something else. */
const PASSWORD = /(?<![a-z])(?:password|haslo|haslem)(?![a-z])/;
const WHOLE_SITE_BEHIND = /(?<![a-z])(?:the (?:whole |entire )?(?:web)?site|(?:whole|entire) (?:web)?site|password protected (?:web)?site|cal[aejy]+ (?:strona|strony|witryna|witryny))(?![a-z])|^(?:strona|witryna) (?:chroniona|zabezpieczona|na|z) (?:haslem|haslo)$/;
/** Whether a wish is about every page ("Responsive design", "Cookie banner"), so it is no page itself. */
export function isAboutWholeSite(wording: string): boolean {
  const text = normalizeText(wording);
  if (PASSWORD.test(text) && WHOLE_SITE_BEHIND.test(text)) return true;
  const parts = text.split(/, | (?:and|i|oraz|&) /).filter(Boolean);
  const known = (part: string): boolean => WHOLE_SITE.some((pattern) => pattern.test(part));
  return known(text) || (parts.length > 0 && parts.every(known));
}
