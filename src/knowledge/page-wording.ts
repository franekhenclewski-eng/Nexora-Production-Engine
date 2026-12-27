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

const NAMES: readonly [RegExp, TopicId][] = TOPIC_IDS.flatMap((id): [RegExp, TopicId][] => {
  const terms = topicOf(id).terms ?? [];
  return terms.length === 0 ? [] : [[new RegExp(`^(?:${[...terms].sort((a, b) => b.length - a.length).join("|")})(?: (?:page|section))?(?=$|[ :(])(.*)$`), id]];
});
const describesPage = (id: TopicId, tail: string): boolean => {
  if (tail === "") return true;
  const beside = /^ (?:with|z|ze) (.+)$/.exec(tail)?.[1];
  if (beside !== undefined) return WITH_ANYTHING.has(id) || ON_PAGE(beside);
  return LISTS_CONTENTS.has(id) && /^(?: ?: .+| ?\((?!(?:for|dla|fur) )[^()]+\))$/.test(tail);
};

const CONTACT = /(?<![a-z])(?:contact|kontakt(?:u|y|em|ow[a-z]+|formular|daten|seite)?)(?![a-z])/;
/** Contact data and what stands beside it: "Kontakt, mapa i godziny otwarcia", "Contact details and directions". */
const CONTACT_PARTS = onlyWords(
  `${JOINING}|us|page|section|details?|information|info|data|form|maps?|google|location|address|directions|opening|business|office|hours|phone|telephone|mobile|e|e?mail|numbers?|how|find|get|reach|here|where|we|are|contact|` +
    "strona|kontakt[a-z]*|formularz[a-z]*|dan[ey]|danymi|adres[a-z]*|map[aey]|mapka|dojazd[a-z]*|jak|dojechac|lokalizacj[a-z]*|godzin[a-z]*|otwarcia|pracy|przyjec|telefon[a-z]*|numer[a-z]*|nas|nami|gdzie|jestesmy|znalezc|" +
    "karte|anfahrt|lageplan|adresse|offnungszeiten",
);
const HOURS = anyTerm(["opening hours", "business hours", "office hours", "hours of opening", "godzin* otwarcia", "godzin* przyjec", "godzin* pracy", "offnungszeiten"]);
export const namesHours = (wording: string): boolean => HOURS.test(normalizeText(wording));
const CONTACT_DATA = /^(?:dane (?:kontaktowe|adresowe)|(?:our )?address(?: and .*)?)$/;
/** Whether the wording is about the contact page and nothing else. */
const saysContact = (text: string): boolean => CONTACT_PARTS(text) && (CONTACT.test(text) || HOURS.test(text) || CONTACT_DATA.test(text));

const END_MARKS = /(?<![ .,;:!?])[ .,;:!?]+$/;
/** The words of a wish without the mark at its end ("Projects?"). */
export const withoutEndMark = (wording: string): string => wording.replace(END_MARKS, "");

/** The subject that a wording names, when it says nothing else but what is on the page ("Menu with prices"). */
export function topicNamed(wording: string): TopicId | undefined {
  const text = normalizeText(withoutEndMark(wording));
  const found = (of: string): TopicId | undefined =>
    NAMES.find(([name, id]) => {
      const tail = name.exec(of)?.[1];
      return tail !== undefined && describesPage(id, tail);
    })?.[1];
  // As it stands first: "Strona główna" and "Our story" begin with such a word themselves.
  return found(text) ?? found(text.replace(LEAD, "")) ?? (saysContact(text) ? "contact" : undefined);
}
/** Names of lists that no term above has, because a function brings the page. */
const LIST_NAMES: Partial<Record<TopicId, readonly string[]>> = {
  blog: ["articles", "artykuly"],
  news: ["aktualnosci i komunikaty", "aktualnosci i ogloszenia", "news and updates", "news and announcements", "news and events"],
};
/** Whether the wording is a name of the subject and nothing more, so that it can be the title of its page as it stands. */
export const isNameOf = (id: TopicId, wording: string): boolean => [...(topicOf(id).terms ?? []), ...(LIST_NAMES[id] ?? [])].includes(normalizeText(withoutEndMark(wording)));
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

const REFUSAL = /^(?:(?:we|i) )?(?:no|not|without|bez|brak|(?:do not|don['’]?t|nie) (?:need|want|have|chce(?:my)?|potrzeb[a-z]*)) (?:(?:an?|the|any|our|separate|osobn[a-z]*|zadn[a-z]*) )*/;
const REFUSED_LEAD = /^(?:(?:no|bez|the|an?|stron[ya]|podstron[ya]|zakladk[ia]|sekcj[ia]) )*/;
const REFUSED_NAMES: readonly [RegExp, TopicId][] = TOPIC_IDS.flatMap((id): [RegExp, TopicId][] => {
  const { terms = [], refused = [] } = topicOf(id);
  return terms.length === 0 ? [] : [[new RegExp(`^(?:${[...terms, ...refused].join("|")})(?: (?:page|section)s?)?$`), id]];
});
/** What a refusal of pages names, part by part ("No FAQ or careers page"); undefined for a part that is no known subject. */
function refusedParts(wording: string): (TopicId | undefined)[] {
  const text = normalizeText(wording);
  const refusal = REFUSAL.exec(text)?.[0];
  if (refusal === undefined) return [];
  const topic = (part: string): TopicId | undefined => {
    const name = part.replace(REFUSED_LEAD, "");
    return REFUSED_NAMES.find(([pattern]) => pattern.test(part) || pattern.test(name))?.[1] ?? (/^kontaktow(?:a|ej)$/.test(name) ? "contact" : undefined);
  };
  const rest = text.slice(refusal.length);
  const whole = topic(rest);
  return whole === undefined ? rest.split(/,? (?:or|nor|and|ani|i|oraz|lub) |, /).map(topic) : [whole];
}
export const refusedTopics = (wording: string): TopicId[] => refusedParts(wording).flatMap((topic) => topic ?? []);
/** Whether the wording of an ordinary page does nothing but refuse it ("Bez cennika", "Without a pricing page"). */
export const onlyRefuses = (wording: string): boolean => {
  const parts = refusedParts(wording);
  return (parts.length > 0 && !parts.includes(undefined)) || withoutRefusals(wording) === "";
};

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
  // A small part of every page.
  "cookies? (?:banner|notice|consent|pop ?up|bar)(?: banner)?|(?:baner|banner|pasek|komunikat|zgoda)(?: (?:na|o|z))? (?:cookies?|ciasteczk[a-z]*|pliki cookies?|plikach cookies?)",
  "(?:social media|social) (?:links|icons|buttons)|links to (?:our )?social media|(?:linki|odnosniki|ikony|ikonki|przyciski)(?: do| z)? (?:(?:naszych )?(?:social mediow|social media|mediow spolecznosciowych|profili spolecznosciowych))",
].map((part) => new RegExp(`^(?:(?:an?|the|full|fully|pelna|w pelni) )*(?:${part})$`));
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
