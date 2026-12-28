/**
 * The words with which a client says who may see a site or a part of it, and that search engines are to leave it out. A wording is
 * read, doubtful or not concerned: a doubtful one is asked about and closes nothing (src/analysis/access.ts). The value of a password
 * that a wording gives away is read in password-value.ts.
 *
 * Every expression runs over a text of words with one space between them (wordsOf), and each repetition in it has a limit.
 */
import { normalizeText, withoutRefusals } from "../knowledge/text.js";
import type { Capability, PageAccess } from "../types.js";
import { withoutQuotedPassword, type PasswordWords } from "./password-value.js";

/** What stands before a closed page: one password for all who are invited, or a sign-in of each person. */
export type Door = Exclude<PageAccess, "public">;
export interface AccessWish {
  door: Door;
  /** Whether it closes the whole site, or only what it names. */
  scope: "site" | "part";
  /** False for a wording that only may mean a closed door. */
  sure: boolean;
  /** Whether it says so by a refusal ("No access without a login"): then it refuses no login. */
  byRefusal: boolean;
  /** Whether it refuses accounts or a login beside the door ("Members only, no accounts"). */
  noAccount?: true;
  /** Whether it is about the time before the launch only ("On a password until we open"). */
  forNow?: true;
  /** Whether it only speaks of who enters the house of the client ("Wstęp tylko dla członków"). */
  ofHouse?: true;
  /** Whether only a rule beside the floor closes it (byOtherWords): the function that is planned for it stays one. */
  added?: true;
  /** Whether it leaves something open that nobody can tell from the rest yet ("Everything except the home page is for members only"). */
  excepting?: true;
}

const words = (body: string, flags = ""): RegExp => new RegExp(`(?<![a-z0-9])(?:${body})(?![a-z0-9])`, flags);
const everywhere = (body: string): RegExp => words(body, "g");
const wordsOf = (source: string): string => normalizeText(source).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The words with a comma where a clause ends, so that a refusal does not reach into the next one. */
const clausesOf = (source: string): string => normalizeText(source).replace(/[,;:.!?()|]+/g, " , ").replace(/[^\p{L}\p{N},]+/gu, " ").trim();
const squeezed = (text: string): string => text.replace(/ {2,}/g, " ").trim();

// --- who ------------------------------------------------------------------------------------------------------------------

/** People who come one by one, so that each has an account; the others share one password. */
const ONE_BY_ONE =
  "employees?|staff|personnel|team members?|members?|dealers?|wholesalers?|resellers?|distributors?|suppliers?|contractors?|franchisees?|partners?|investors?|shareholders?|trustees?|" +
  "subscribers?|residents?|tenants?|clients?|customers?|patients?|students?|pupils?|trainees?|volunteers?|teachers?|drivers?|doctors?|nurses?|healthcare professionals?|" +
  "authori[sz]ed(?: users?| persons?| people)?|alumni|alumnus|owners?|the board|" +
  "(?:logged|signed) in(?: users?| visitors?)?|registered(?: users?| visitors?| members?)?|" +
  "pracowni\\w*|personelu|zalogi|zespolu|czlonk\\w*|klubowicz\\w*|dealer\\w*|hurtowni\\w*|kontrahent\\w*|dostawc\\w*|podwykonawc\\w*|franczyzobiorc\\w*|partner\\w*|inwestor\\w*|" +
  "akcjonariusz\\w*|udzialowc\\w*|wspolnik\\w*|zalogowan\\w*|zarejestrowan\\w*(?: uzytkownik\\w*)?|mieszkanc\\w*|lokator\\w*|najemc\\w*|klient\\w*|pacjent\\w*|uczni\\w*|" +
  "student\\w*|kursant\\w*|wolontariusz\\w*|nauczyciel\\w*|kierowc\\w*|lekarz\\w*|abonent\\w*|dzialkowc\\w*|upowaznion\\w*|uprawnion\\w*|absolwent\\w*|wlasciciel\\w*|zarzad(?:u|em|owi|zie)?";
const TOGETHER =
  "guests?|family|families|friends|relatives|grandparents|loved ones|parents?|invited(?: people| guests| ones)?|(?:people|those|guests) (?:who |whom |that )?we invite|invitees?|attendees?|participants?|" +
  "gosc\\w*|rodzin\\w*|dziadk\\w*|bliskich|krewnych|przyjaciol|znajomych|rodzic\\w*|zaproszon\\w*|uczestnik\\w*";
const GROUP = `(?:${ONE_BY_ONE}|${TOGETHER})`;
const NAMES_ONE_BY_ONE = words(ONE_BY_ONE);
/** "Family members" are the family. */
const FAMILY_MEMBERS = everywhere("family members?|members of (?:the |our )?family|czlonk\\w* (?:naszej |najblizszej )?rodziny");

// --- what ---------------------------------------------------------------------------------------------------------------

/** Things that a website holds and a place does not. */
const HELD =
  "galer\\w*|gallery|galleries|albums?|album\\w*|photos?|pictures?|zdjec\\w*|foto\\w*|documents?|documentation|dokument\\w*|papers|data ?sheets?|files?|plik\\w*|materials?|material\\w*|downloads?|pobrani\\w*|minutes|protokol\\w*|" +
  "price ?lists?|cennik\\w*|podstron\\w*|zakladk\\w*|aktualnosc\\w*|articles?|artykul\\w*|recordings?|nagra\\w*|video\\w*|wideo|film\\w*|directory|reports?|raport\\w*|announcements?|ogloszen\\w*|" +
  "komunikat\\w*|knowledge base|baz\\w* wiedzy|uchwal\\w*|resolutions?|procedur\\w*|procedures?|instrukcj\\w*|manuals?|blog|pages?|rotas?";
/** Things that may as well be at the place itself: a zone, a menu, a timetable. */
const MAY_BE_HELD =
  "prices?|cen|ceny|section|sekcj\\w*|area|zone|stref\\w*|czesc|part|news|forum|spis\\w*|list|lista|calendar|kalendarz\\w*|form|formularz\\w*|shop|sklep\\w*|catalogue|katalog\\w*|menu|schedule|grafik\\w*|" +
  "plan\\w*|wynik\\w*|results";
/** What is private or not public when a sentence says so of it; a private area, part or menu may as well be at the place itself. */
const SHOWN_THING = `${HELD}|prices?|cen|ceny|news|forum|lista|list|calendar|kalendarz\\w*|shop|sklep\\w*|catalogue|katalog\\w*|wynik\\w*|results|everything|wszystko`;
const SITE_NAME = "(?:web ?)?site|website|stron\\w*|witryn\\w*|serwis\\w*|portal\\w*|platform\\w*";

// --- how ------------------------------------------------------------------------------------------------------------------

const SITE_PART = "site|stron\\w*|witryn\\w*|galeri\\w*|album\\w*|dokument\\w*|sekcj\\w*|podstron\\w*|cennik\\w*|stref\\w*|forum|materialy|zdjecia|pliki|calosc";
/** A password, a PIN or a code that opens something. */
const KEY = words(
  "(?:password|pin|code) protect(?:ed|s)?|protected (?:by|with) (?:an? |the )?(?:pin|code)|na (?:kod|pin)|passcode|pin code|access codes?|(?:with|behind|by|for) (?:\\w+ ){0,2}?password|" +
    "codes? from (?:the |your |an )?invitation|kod\\w* z zaproszeni\\w*|zabezpiecz\\w* (?:\\w+ ){0,3}?haslem|" +
    "password (?:for|to (?:see|view|open|enter|access)|needed|required|only|protection)|(?:requires?|needs?|knows?|knowing|enter\\w*|has|have) (?:a |the )?password|" +
    "chronion\\w* haslem|zabezpieczon\\w* haslem|(?:z|za) haslem|(?:dostep\\w*|wejsci\\w*|otwieran\\w*|widoczn\\w*|logowani\\w*) (?:\\w+ ){0,2}?(?:haslem|na haslo|kodem)|" +
    `(?:${SITE_PART}) (?:\\w+ ){0,2}?na haslo|po (?:podaniu|wpisaniu) hasla|` +
    "haslo (?:dla (?:gosci|rodzin\\w*|klient\\w*|rodzic\\w*|uczestnik\\w*)|dostepu|do (?:strony|galerii|witryny))|kod(?:em)? dostepu|kodu dostepu|pinem",
);
/** "Gallery with a PIN"; a map has pins of another kind. */
const PIN = words("(?:with|by|behind|using) (?:an? |the |one )?pins?(?! codes?)|z pinem");
const PIN_ON_MAP = words("maps?|map[aeyi]|badges?|przypink\\w*");
/** The password of an account, unless the site itself is named with it. */
const LOGIN = words("log ?in|login\\w*|logow\\w*|sign in");
const LOGIN_TO_SITE = words("site|stron\\w*|galler\\w*|galeri\\w*");
/** Codes and passwords for a door, a network or a discount. */
const KEY_OF_SOMETHING_ELSE = words(
  "wi ?fi|check ?in|zameldowani\\w*|drzwi|doors?|locks?|lockers?|zamek|zamk(?:a|i|ow|iem|u)|gates?|bram\\w*|furtk\\w*|szlaban\\w*|skryt\\w*|paczkomat\\w*|" +
    "rabat\\w*|znizk\\w*|promocj\\w*|discounts?|coupons?|kupon\\w*|vouchers?",
);
const NO_KEY = everywhere(
  "(?:reset\\w*|recover\\w*|chang\\w*|forg[oe]t\\w*|lost|manag\\w*) (?:(?:of|the|your|a) ){0,3}passwords?|passwords? (?:reset\\w*|recovery|manager\\w*|change\\w*|hint)|" +
    "(?:reset\\w*|odzyskiwani\\w*|zmian\\w*|przypomn\\w*|przypomin\\w*) hasl\\w*|(?:no|without|without an?|without any|no need for|no need for a|bez|bez koniecznosci podawania) (?:passwords?|hasla|kodu dostepu)",
);
/** What speaks of passwords without a door: a lesson about them, a game, the trade of a host. */
const ABOUT_KEYS = words(
  "tutorials?|how to|guides?|poradnik\\w*|blog (?:article|post)|hosting|contests?|konkurs\\w*|krzyzow\\w*|crosswords?|escape rooms?|quests?|wordpress\\w*|excel",
);
/** Names a lesson, unless it is about what belongs to it ("Course materials password protected"). */
const LESSON = words("courses?|kurs|kursy|szkoleni\\w*|workshops?|warsztaty|webinar\\w*|lessons?");
/** A test version behind a password says nothing about the site that is published. */
const BEFORE_LAUNCH = words(
  "test version|staging|preview version|before (?:the )?(?:launch|publication|going live)|until (?:the )?launch|wersj\\w* (?:testow\\w*|robocz\\w*)|" +
    "przed (?:publikacja|startem|uruchomieniem)|do czasu (?:publikacji|startu|uruchomienia)",
);

/** What goes on after the launch as well. */
const ALSO_AFTER = words("also|as well|too|and after|rowniez|takze|i po|oraz po|a takze");
const MONTH = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|stycz|lut|marc|kwie|maj|czerw|lip|sierp|wrze|pazdz|listop|grud";
/** A door for some time only: what is published afterwards is open. "Hidden until login" has no end. */
const FOR_NOW = words(
  `until(?! (?:\\w+ ){0,3}?(?:log|logs|logged|login|sign|signs|signed|signing|logging)(?![a-z]))|till|while (?:we|it|the site) (?:build|is being built|are building)|(?:during|under) construction|preview of|(?:then|afterwards|later) (?:open|public)|` +
    `for now|temporar\\w*|w budowie|(?:podczas|w trakcie|na czas) (?:budowy|prac|tworzenia)|do (?:czasu|momentu|otwarcia|startu|premiery|uruchomienia|publikacji|konca)|do \\d{1,2} (?:${MONTH})\\w*|` +
    "(?:potem|pozniej|nastepnie) (?:publiczn\\w*|otwart\\w*)|na razie|tymczasow\\w*|podglad\\w* (?:strony|witryny)",
);

const ONLY = "only|exclusively|solely|just|tylko|wylacznie|jedynie";
/** What may stand between "only" and "for", so that "Only local produce for our guests" is about the produce. */
const OPEN_TO = "be|seen|shown|displayed|shared|used|read|viewed|opened|byc|jest|sa|available|accessible|access|reachable|open|visible|viewable|intended|meant|and|exclusively|i|oraz|wylacznie|dostepn\\w*|widoczn\\w*|otwart\\w*|przeznaczon\\w*|do uzytku";
const LIMITED_TO = "(?:restricted|limited|reserved)(?: access)? (?:to|for)|(?:zastrzezon\\w*|zarezerwowan\\w*) (?:tylko |wylacznie )?dla";
const ONLY_FOR = words(
  `(?:(?:${ONLY}) (?:(?:${OPEN_TO}) ){0,3}(?:for|to|by|dla)|${LIMITED_TO}) (?:\\w+ ){0,3}?${GROUP}|` +
    `(?:${ONLY}) (?:\\w+ ){0,2}?${GROUP} (?:\\w+ ){0,4}?(?:can|may|should|see|shown|have access|has access|widz\\w*|moga|maja dostep|ma dostep)|` +
    `(?:for|dla) (?:\\w+ ){0,2}?${GROUP} (?:(?:of|from|z|ze) (?:\\w+ ){1,3}?)?(?:only|exclusively|tylko|wylacznie)|` +
    `(?:widz\\w*|zobacz\\w*|oglada\\w*|(?:ma|maja) dostep|dostep (?:ma|maja)) (?:tylko|wylacznie|jedynie) (?:\\w+ ){0,2}?${GROUP}|` +
    "(?:members?|staff|employees?|guests?|clients?|customers?|family|dealers?|residents?|parents?|partners?|investors?|patients?|subscribers?|alumni|owners?|authori[sz]ed (?:users?|persons?|people)|invitation|invite) only|" +
    `(?:${ONLY}) (?:by|on|with|through) (?:an? |the |our )?invit\\w*|(?:tylko|wylacznie) (?:z|za|na) zaproszeni\\w*`,
);
/** "Only our employees", and nothing else: who the site is for, or what it is about ("Only authorised dealers"). */
const ONLY_PEOPLE = new RegExp(`^(?:only|exclusively|tylko|wylacznie|jedynie) (?:[a-z]+ ){0,2}?${GROUP}$`);
/** Closes a site or a document, and says of a medicine how it is taken. */
const INTERNAL_USE = words("internal use(?: only)?|(?:do )?uzytku wewnetrznego");
/** "Each couple sees only their own gallery": one password for all would show it to the others. */
const OWN_ONLY = words(
  `(?:sees?|views?|opens?|access to|widzi|widza|(?:ma|maja) dostep do) (?:${ONLY}) (?:their|his|her|its|swoj\\w*|wlasn\\w*)|(?:${ONLY}) (?:see|sees|view|open|access) (?:their|his|her|its)`,
);
/** Who changes the site, and who is shown on it: neither says who may see it. */
const EDITS_ONLY = words(
  `(?:edit(?:ing|s)?|publishing|changing|updating|edycj\\w*|edytowani\\w*|publikowani\\w*|zmienianie) (?:\\w+ ){0,3}?(?:${ONLY}) (?:for|by|to|dla|przez)|` +
    `(?:edited|published|changed|updated|maintained|edytowan\\w*|publikowan\\w*|zmienian\\w*|aktualizowan\\w*) (?:${ONLY}) (?:by|przez)|` +
    `(?:${ONLY}) (?:\\w+ ){0,2}?${GROUP} (?:\\w+ ){0,2}?(?:edit|publish|change|update|maintain|edytowac|edytuj\\w*|publikowac|publikuj\\w*|zmieniac|zmieniaj\\w*|aktualizowac|aktualizuj\\w*)`,
);
const SHOWN_ONLY = words(`(?:${ONLY}) (?:\\w+ ){0,3}?${GROUP} (?:\\w+ ){0,3}?(?:shown|appear|presented|pokazan\\w*|pokazywan\\w*|przedstawi\\w*)(?=$| (?:on|in|here|there|na|w|tu)(?![a-z]))`);
const SEES = words("sees?|seen|view|viewed|read|open|visit|widz\\w*|zobacz\\w*|czyta\\w*|oglada\\w*|przeglada\\w*");
/** "Visible to parents" without "only" may just say whom it is for. */
const SHOWN_TO = words(`(?:visible|widoczn\\w*|dostepn\\w*) (?:\\w+ ){0,2}?(?:to|for|dla) (?:\\w+ ){0,2}?${GROUP}`);
const FOR_ALL = words("all|every\\w*|any\\w*|wszystk\\w*|kazd\\w*|disab\\w*|niepelnosprawn\\w*|wheelchair|wozk\\w*|wcag|always|zawsze|24|free of charge");
const LOG_IN = "log ?in|logging in|sign ?in|signing in";
/** A door that each person opens with a login. It counts beside the site or a thing on it: "Comments after logging in" closes no page. */
const LOGIN_DOOR = words(
  `(?:behind|after|until) (?:an? |the |one )?(?:\\w+ )?(?:${LOG_IN}|login wall)|(?:requir\\w*|needs?) (?:an? |the |users to |visitors to |people to |you to )?(?:${LOG_IN}|account)|` +
    `(?:must|have to|has to|need to|needs to|should) (?:first )?(?:(?:log|sign) in|be (?:logged|signed) in) (?:first |before|to (?:see|view|open|access|read|enter|visit|download)(?![a-z]))|` +
    `(?:log|logs|sign|signs) in to (?:see|view|open|access|read|download|enter|visit)|(?:${LOG_IN}) (?:only|(?:is )?(?:required|needed))|` +
    "wymaga\\w* (?:logowania|zalogowania|konta)|(?:po|za) (?:za)?logowani(?:u|em)|(?:za)?log(?:owac|uj\\w*)(?: sie)? (?:\\w+ )?(?:zeby|aby|by) (?:\\w+ )?(?:zobaczyc|widziec|obejrzec|przeczytac|pobrac|wejsc|otworzyc)",
);
/** The login of a function on an open page. */
const LOGIN_TO_ACT = words(
  "(?:comment(?:s|ing)?|komentarz\\w*|komentowani\\w*|order(?:s|ing)?|zamowieni\\w*|zamawiani\\w*|bookings?|rezerwacj\\w*|reviews?|opini\\w*|ratings?|purchases?|zakup\\w*|posting) (?:\\w+ )?(?:after|behind|requir\\w*|po|za|wymaga\\w*)",
);
/** A login beside the site or a thing on it, in words that no rule reads. */
const LOGIN_WORD = words(`${LOG_IN}|logins?|log(?:s|ged) in|sign(?:s|ed) in|logow\\w*|zalogow\\w*|loguj\\w*`);
/** The place where one signs in, and the way: no part of the site that somebody would close. */
const LOGIN_PLACE = everywhere(
  `(?:${LOG_IN}|admin) (?:pages?|forms?|screens?|buttons?|panels?|boxes|box|area)|(?:stron\\w*|formularz\\w*|przycisk\\w*|ekran\\w*|panel\\w*) logowania|logowani\\w* (?:do|przez) (?:panel\\w*|cms|google|facebook\\w*)`,
);
/** "Job board, login not needed". */
const NO_LOGIN = everywhere(
  `(?:not|never|[a-z]{2,6}n t) (?:(?:requir\\w*|needs?|have|has|want|ask|to|an?|the|for|any|users|visitors|be) ){0,5}(?:${LOG_IN}|logged in)|nie (?:trzeba|musza|musi|musisz|potrzeba) (?:sie )?(?:za)?logowac|` +
    `(?:no|without|bez|nie wymaga\\w*) (?:\\w+ )?(?:${LOG_IN}|logowani\\w*|zalogowani\\w*)|(?:${LOG_IN}|logowanie) (?:(?:is|jest) )?(?:not|nie) (?:needed|required|necessary|wymagan\\w*|potrzebn\\w*)|(?:${LOG_IN}) (?:optional|unnecessary)`,
);
/** Whoever is logged in: no other wording speaks of the site itself so plainly. */
const LOGGED_IN = words("(?:logged|signed) in|after (?:logging|signing) in|after log ?in|zalogowan\\w*|po zalogowaniu");
/** "Prices visible after logging in". */
const AFTER_LOGIN = words(
  `(?:${ONLY}|visible|available|accessible|widoczn\\w*|dostepn\\w*) (?:\\w+ ){0,3}?(?:after (?:logging|signing) in|after log ?in|po zalogowaniu)|` +
    "(?:log ?in|sign in|account) (?:is )?(?:required|needed) to (?:see|view|open|access|enter|download)",
);
const LOGGED_IN_OR_NOT = words("(?:zalogowanych|logged in) (?:i|and) (?:niezalogowanych|logged out|not)");
const NOT_ONLY = everywhere("(?:nie tylko|not only|not just)(?: \\w+){0,4}");
const NETWORK = words("(?:only|tylko|wylacznie) (?:\\w+ ){0,3}?(?:from|within|inside|z|ze|w) (?:\\w+ ){0,3}?(?:network|vpn|sieci|adres\\w* ip|ip address(?:es)?|komputer\\w*)");
const LINK = words(
  "(?:with|via|through|by) (?:the |a )?(?:secret |private )?link only|only (?:people |those |guests )?(?:with|via|through|by) (?:the |a )?(?:secret |private )?link|" +
    "(?:people|anyone|those) with the link|tylko (?:z|przez|po) link\\w*|(?:osob\\w*|kto) (?:ma |z )link\\w*|(?:secret|private|tajn\\w*|prywatn\\w*|ukryt\\w*) link\\w*",
);

/** A site or an area for the people of one organisation. Several intranets are what a software house sells. */
const NET = "(?:intranet|extranet|ekstranet)(?!(?:s|ow)(?![a-z]))\\w*";
const ZONE = words(
  `${NET}|(?:wewnetrzn\\w*|pracownicz\\w*) (?:portal\\w*|stron\\w*|serwis\\w*|witryn\\w*|baz\\w* wiedzy)|(?:portal\\w*|stref\\w*|panel\\w*|serwis\\w*) (?:pracowni\\w*|wewnetrzn\\w*)|` +
    "internal (?:site|website|web ?site|portal|area|pages?(?! (?:anchors?|templates?|links?|linking|navigation|layouts?|banners?|design))|knowledge base|documents?)|(?:employee|staff) (?:portal|area|zone|site|website|intranet)|data room",
);
const ZONE_IS_SITE = /^(?:(?:our|the|an|company|corporate|nasz|firmowy|a) ){0,2}(?:(?:intranet|extranet|ekstranet)(?![a-z])|internal (?:site|website|portal)(?![a-z])|wewnetrzn\w* (?:portal|strona|serwis)(?![a-z]))/;
/** The door of another system. */
const LINK_TO_ZONE = words(
  "(?:link\\w*|odnosnik\\w*|przycisk\\w*|button|przejsci\\w*) (?:\\w+ ){0,3}?(?:do|to|for) (?:\\w+ ){0,3}?(?:intranet\\w*|extranet\\w*|ekstranet\\w*|portal\\w*|strefy|panelu|area|site|website)",
);
/** The zones that a software house sells; "internal pages" and "data room" are too common for that. */
const ZONE_NAME = `(?:${NET}|portal\\w* (?:pracowni\\w*|wewnetrzn\\w*)|(?:employee|staff) portals?)`;
/** An intranet as a trade, what a software house builds for others, and one that is there already and stays. */
const ZONE_ELSEWHERE = words(
  "(?:intranet|extranet|ekstranet)(?:s|ow|y|ach|ami)|" +
    `(?:offers?|ofert\\w*|services?|uslug\\w*|case stud(?:y|ies)|portfolio|realizacj\\w*|wdroz\\w*|wdraz\\w*|we (?:build|make|sell|develop|implement|create|design)|develop\\w*|sprzeda\\w*|tworzymy|budujemy|projektujemy|products?|produkt\\w*|` +
    `consulting|solutions?|training|szkoleni\\w*|articles? (?:on|about)|poradnik\\w*|guides?|already have|mamy(?: juz)?|istniejac\\w*|existing|integrat\\w*|integracj\\w*) (?:\\w+ ){0,3}?${ZONE_NAME}|` +
    `${ZONE_NAME} (?:(?:and|or|i|lub|oraz) \\w+ )?(?:\\w+ )?(?:products?|produkt\\w*|demo|modules?|modul|development|services?|solutions?|software|consulting|vendors?|implementations?|design|integrations?|migrations?|for sale|stays|remains|unchanged|zostaje|pozostaje|bez zmian)|` +
    `${ZONE_NAME} (?:for|dla) (?:\\w+ )?(?:clinics|hospitals|schools|companies|businesses|firms|organi[sz]ations|offices|firm|przedsiebiorstw|szkol|szpitali|klinik|gmin|urzedow)`,
);

const HIDDEN = "private|hidden|secret|closed|locked|unlisted";
/** What may stand between "private" and "gallery"; a "private school website" is that of a private school. */
const KIND_OF_PAGE = "family|clients?|customers?|guests?|members?|wedding|photo|picture|online|own|our|wholesale|dealers?|trade|password protected";
const CLOSED = words(
  `(?:${HIDDEN}) (?:(?:${KIND_OF_PAGE}) ){0,2}(?:site|website|pages?|galler(?:y|ies)|albums?|price lists?|prices|section|link|photos|area for \\w+)|` +
    "(?:prywatn|ukryt|tajn|zamkniet)\\w* (?:(?:rodzinn\\w*|slubn\\w*|internetow\\w*|hurtow\\w*|klienck\\w*) )?(?:stron|witryn|serwis|portal|platform|galeri|album|cennik|sekcj|podstron|link|zdjeci)\\w*|" +
    "(?:strona|witryna|galeria|podstrona|sekcja|cennik) (?:prywatn[ay]|ukryt[ay]|tajn[ay]|zamkniet[ay])",
);
const CLOSED_ELSEWHERE = words(
  "prywatn\\w* galeri\\w* sztuki|private (?:art )?galler(?:y|ies) (?:hire|views?|viewings?|of art)|private art galler(?:y|ies)|hidden gems?|" +
    "closed (?:on|for|during|at|until|from|in)|zamkniet\\w* (?:w|we|od|do|na|z powodu)|link(?:s|i|ow)? (?:zamkniet|closed)\\w*",
);

const PUBLIC_THING = "stron\\w*|witryn\\w*|galeri\\w*|album\\w*|zdjeci\\w*";
/** What the refusal of publicity stands beside, and how a sentence says that something is so. */
const NOT_THING = `(?:${SHOWN_THING}|${PUBLIC_THING})`;
const BE = "is|are|to be|must be|should be|will be|shall be|has to be|have to be|needs? to be|stays?";
const BYC = "(?:ma|maja|powinn\\w*|musi|musza|moze|moga) byc|jest|sa|bedzie|beda";
/** People from outside; "języki obce" are languages. */
const STRANGERS = "strangers|outsiders|the public|the outside|unauthori[sz]ed(?: people| persons?| users?)?|(?<!jezyk\\w{0,4} )obc(?:y|ych|ym)|(?:osob\\w* )?(?:postronn\\w*|niepowolan\\w*|nieupowaznion\\w*|nieuprawnion\\w*|z zewnatrz)";
/** Says it by a refusal: "not public", "Nikt obcy nie może wejść". */
const NOT_PUBLIC = words(
  `(?:site|website|page|everything|photos?|gallery|albums?) (?:(?:${BE}) )?(?:private|not public)(?=$| (?:and|but|please))|(?:${SHOWN_THING}) (?:${BE}) private(?=$| (?:and|but|please))|` +
    "(?:make|keep) (?:(?:the|this|our|whole) ){0,3}(?:site|website|page|everything|photos|gallery) private|" +
    "not (?:to )?(?:be )?(?:made )?public(?! (?:holidays?|transport|sector|procurement|money|funds?))|not (?:be )?open to (?:the )?(?:public|every(?:one|body))|" +
    `(?:${PUBLIC_THING}) (?:ma byc |maja byc |jest |sa |powinn\\w* byc )?(?:prywatn[aey]|niepubliczn\\w*)(?=$| (?:i|a|ale|na))|` +
    `(?:${SHOWN_THING}) (?:${BYC}) (?:prywatn[aey]|niepubliczn\\w*)(?=$| (?:i|a|ale|na))|` +
    `${NOT_THING} (?:\\w+ ){0,2}?nie (?:(?:ma|maja|powinn\\w*|moze|moga|jest|sa|byc) ){0,2}publiczn\\w*|` +
    `not (?:be )?(?:seen|visible|accessible|available|shown|open|viewed) (?:to|by|for) (?:\\w+ )?(?:${STRANGERS})|(?:do not|don t|never|not) (?:let|allow|show) (?:\\w+ ){0,3}?(?:${STRANGERS})|hide (?:\\w+ ){1,4}?from (?:\\w+ )?(?:${STRANGERS})|` +
    "(?:do not|don t|never) make (?:\\w+ ){0,3}?public|nie (?:udostepnia|pokazywa|publikowa)\\w* (?:\\w+ ){0,3}?publicznie|nie upubliczniac|" +
    `nie(?:dostepn|widoczn)\\w* (?:\\w+ )?(?:dla|przez) (?:\\w+ )?(?:${STRANGERS})|z zewnatrz (?:\\w+ )?niedostepn\\w*|nie (?:pokazywac|udostepniac) (?:\\w+ ){0,3}?(?:${STRANGERS})|` +
    `(?:nie chcemy|nie chce|do not want|don t want) (?:\\w+ ){0,4}?(?:${PUBLIC_THING}|sites?|website|pages?|gallery|photos?|albums?) (?:\\w+ ){0,2}?(?:public|publiczn\\w*)(?! (?:holidays?|transport|sector))|` +
    "(?:nobody|no one|no strangers|nikt obcy|nikt z zewnatrz|nikt poza|nobody else|strangers (?:must not|should not|cannot|can t)|obcy nie) (?:\\w+ ){0,5}?(?:see|enter|open|widz\\w*|zobacz\\w*|wejsc|wejdzie)",
);
/** "No access without a password", "Bez hasła nikt nie wejdzie": the refusal of an open door. */
const SHUT = "nobody|no one|no access|no entry|nikt|brak dostepu|niedostepn\\w*|nie (?:wejdzie|zobaczy|mozna (?:wejsc|zobaczyc|otworzyc))|cannot be (?:seen|opened|viewed)|not (?:accessible|visible|available|viewable)";
const KEYS = "password|passcode|pin|code|hasla|kodu|pinu|link|linku";
const LOGINS = "login|logging in|account|logowania|zalogowania|konta";
const LOCKED = words(
  `(?:${SHUT}) (?:\\w+ ){0,5}?(?:without|bez|unless|except|poza|oprocz) (?:\\w+ ){0,2}?(?:${KEYS}|${LOGINS})|(?:no access|no entry|brak dostepu) (?:\\w+ ){0,3}?(?:unless|except|poza|oprocz) (?:\\w+ ){0,2}?${GROUP}|(?:without|bez) (?:an? |the )?(?:${KEYS}|${LOGINS}) (?:${SHUT})`,
);
const LOCKED_BY_LOGIN = words(LOGINS);
const LOCKED_BY_KEY = words(KEYS);

// --- the whole site or a part ---------------------------------------------------------------------------------------------

const OCCASION = "wedding|slub\\w*|wesel\\w*|jubilee|jubileusz\\w*|birthday|urodzin\\w*|party|anniversary|baptism|chrzcin\\w*|chrzest|komuni\\w*|funeral|memorial";
/** Words that say nothing beside the door: what is left when they are taken out is what it stands before. */
const FILLER =
  "a|an|the|our|my|your|of|and|or|with|without|by|to|for|in|on|is|are|be|it|this|that|all|whole|entire|can|cannot|may|see|seen|view|viewed|open|opened|opens|enter|know|knows|have|has|who|people|person|" +
  "visitors?|users?|one|single|common|shared|same|only|just|exclusively|solely|restricted|limited|reserved|private|protected|protection|behind|after|requires?|required|needed|access|accessible|" +
  "available|visible|online|company|corporate|internal|via|through|link|secret|hidden|closed|locked|unlisted|from|within|network|vpn|site|sites|website|websites|webpage|web|content|everything|" +
  "other|others|nobody|anyone|else|outside|log|login|sign|do|na|z|ze|w|we|i|lub|oraz|dla|po|za|jest|sa|ma|maja|byc|ta|to|ten|cal[ayej]*|calosc|jedn[ymoa]*|wspoln\\w*|tylko|wylacznie|jedynie|" +
  "zastrzezon\\w*|zarezerwowan\\w*|chronion\\w*|haslem|password|passcode|passwords|kodem|pinem|zabezpieczon\\w*|otwieran\\w*|otwart\\w*|przeznaczon\\w*|ochrona|dostep\\w*|niedostepn\\w*|widoczn\\w*|" +
  "widz\\w*|zobacz\\w*|wej\\w*|mozna|moga|osob\\w*|podani\\w*|wpisani\\w*|zalogowaniu|prywatn\\w*|ukryt\\w*|tajn\\w*|zamkniet\\w*|wewnetrzn\\w*|link\\w*|stron\\w*|witryn\\w*|serwis\\w*|portal\\w*|" +
  "internetow\\w*|www|intranet\\w*|extranet\\w*|ekstranet\\w*|firm\\w*|nasz\\w*|sieci|kto|ktorzy|znaja|zna|goscie|" +
  "public|publiczn\\w*|not|no|bez|brak|make|keep|must|should|strangers?|nikt|obcy|moze|powinn\\w*|nie|zewnatrz|poza|oprocz|unless|except|pin|code|niepubliczn\\w*|izb\\w*|wspolnot\\w*|klub\\w*|invitations?|zaproszeni\\w*|want|don t|chcemy|zeby|aby|byla|" +
  "stowarzyszeni\\w*|fundacj\\w*|szpital\\w*|szkol(?:a|y|e|o|ach|om)?|szkoln\\w*|przedszkol\\w*|biur\\w*|zarzad\\w*|associations?|hospital|clubs?|school|office|board|reachable|haslo|hasla|kodu?|please|prosze|prosimy|strictly|" +
  "require|needs?|shall|will|being|first|before|they|them|we|you|us|seeing|anything|something|use|used|uses|protect|protects|codes?|pins?|invites?|every(?:one|body)|building|platform\\w*|any|" +
  "entry|entrance|wstep\\w*|that|which|ktor\\w*|musi|musza|bedzie|wymaga\\w*|zalogowania|logowani\\w*|zaloguj\\w*|logowac|zalogowac|trzeba|sie|by|wszystk\\w*|zabezpiecz\\w*|uzytku|uzytkownik\\w*|mieszkan|domow|lokali|but|ale|lecz|konta?|accounts?|obc(?:ych|ym)|" +
  "postronn\\w*|niepowolan\\w*|outsiders|unauthori[sz]ed|allow|let|show|shown";
const BESIDE_NOTHING = everywhere(`${GROUP}|${OCCASION}|${FILLER}|\\d+`);

const WEB_THING = words(`${HELD}|${MAY_BE_HELD}`);
const HELD_THING = words(HELD);
const AT_THE_PLACE = words(
  "hotel\\w*|spa|basen\\w*|pools?|parking\\w*|saun\\w*|silowni\\w*|gym|plac\\w* zabaw|playground|beach|plaz\\w*|restaura\\w*|lounge|bar|taras\\w*|ogrod\\w*|garden|garage|" +
    "rabat\\w*|znizk\\w*|discount\\w*|promocj\\w*|menu|trails?|szlak\\w*|roads?|routes?|caves?|jaskin\\w*|special|specjaln\\w*|deals?|lower|nizsz\\w*|free|darmow\\w*|bezplatn\\w*|gratis",
);
/** The site named with the door before it: whatever else it says, the whole site is meant. */
const SITE_FIRST = words(
  `(?:site|website|strona|witryna|portal) (?:(?:${OCCASION}|internetow\\w*|www|is|are|be|to|should|must|will|jest|ma|musi|moze|has|needs|shall|can|may|byc|powinna|bedzie|visible|available|accessible|open|dostepn\\w*|widoczn\\w*|` +
    "otwart\\w*|for|the|our|dla|cala|calkowicie|w calosci|fully|members|staff|employees|clients|family|guests|rodziny|gosci|czlonkow|klientow|pracownikow) ){0,5}" +
    `(?:${ONLY}|password protected|behind (?:a |one )?password|with (?:a |one )?password|chronion\\w* haslem|zabezpieczon\\w* haslem|na haslo|z haslem|za haslem)|` +
    `password protected (?:(?:${OCCASION}|family|private) ){0,2}(?:site|website)|(?:private|prywatna) (?:(?:${OCCASION}|family|rodzinna|internetowa) ){0,2}(?:site|website|strona|witryna)`,
);
/** "Closed website for the residents of the Lipowa estate": the site is closed, whatever else is said of the people. */
const CLOSED_SITE = words(`^(?:closed|private|zamkniet\\w*|prywatn\\w*) (?:${SITE_NAME}) (?:for|dla)`);
/** All pages are the site, and no part of it. */
const ALL_PAGES = everywhere("(?:all|every|each|wszystki\\w*|kazd\\w*) (?:(?:the|of|our|its|nasze|naszych) ){0,2}(?:web ?pages?|pages?|subpages?|podstron\\w*|stron(?:y|a)?)");
/** What is left when something is taken out: "the rest only for members", "everything except the home page". */
const REST = "rest(?! (?:areas?|rooms?|zones?|days?|homes?|stops?|and))|remainder|(?<!(?:nobody|no one|anyone|anybody|someone) )else|reszt\\w*|pozostal\\w*";
const REST_CLOSED = words(`(?:${REST}) (?:\\w+ ){0,4}?(?:${ONLY}|password|haslo|haslem|login|zalogowani\\w*|private|prywatn\\w*|closed|zamkniet\\w*)`);
const REST_OPEN = words(`(?:everything|all|site|website|wszystko|calosc|strona|${REST}) (?:\\w+ ){0,3}?(?:public|open|publiczn\\w*|otwart\\w*|jawn\\w*|ogolnodostepn\\w*|for every\\w*|for all|dla wszystkich)`);
const EXCEPT = words("except|apart from|other than|excluding|oprocz|poza|z wyjatkiem|za wyjatkiem");
const WHOLE = words("whole (?:site|website)|entire (?:site|website)|everything|site|website|cal[aey]j?|calosc|wszystk\\w*|stron[aey]|witryn\\w*");
const PART_OF_SITE = words("parts?|sections?|areas?|zones?|pages?|subpages?|corner|rest|except|czesc\\w*|sekcj\\w*|podstron\\w*|zakladk\\w*|reszta|oprocz|poza");

/** Places on a site that are often for some people only, and the words that say so. */
const DOOR_PLACE = "portals?|areas?|zones?|section|stref\\w*|portal\\w*|sekcj\\w*";
const LIMITED = "restricted|limited|protected|secured?|ograniczon\\w*|chronion\\w*|zastrzezon\\w*|kontrolowan\\w*";
const DOUBT_THING = `(?:${HELD}|${MAY_BE_HELD}|groups?|grup\\w*|site|website|stron\\w*|witryn\\w*|serwis\\w*|case stud(?:y|ies)|information|informacj\\w*)`;
/** Words that can mean a closed door: a wording with them that no rule reads is asked about, never passed over. */
const DOUBT = words(
  "passwords?|haslo|hasla|haslem|(?:access|entry|entrance) (?:with|by) (?:a |the )?(?:code|pin)|(?:dostep|wejscie) (?:\\w+ )?(?:po podaniu |na )?(?:kodu?|kodem|pinu?)|niepubliczn\\w*|non public|portal (?:mieszkan\\w*|pracowni\\w*|rodzic\\w*|czlonk\\w*)|" +
    `(?:${DOOR_PLACE}) (?:(?:for|dla) )?(?:(?:the|our|naszych) )?(?:${ONE_BY_ONE})|(?:${ONE_BY_ONE}) (?:portal|area|zone)|(?:portal|area|zone) (?:\\w+ ){1,2}?(?:for|dla) (?:\\w+ )?(?:${ONE_BY_ONE})|` +
    `(?:${LIMITED}) (?:access|dostep\\w*|areas?|zones?|sections?|stref\\w*|sekcj\\w*|contents?|tresc\\w*|site|website|stron\\w*)|(?:access|dostep\\w*|stref\\w*|tresc\\w*) (?:(?:is|jest) )?(?:${LIMITED})|` +
    `(?:secur\\w*|bezpieczn\\w*|confidential|poufn\\w*) (?:\\w+ )?(?:${HELD})|` +
    `(?:${HELD}) (?:\\w+ ){0,5}?(?:${STRANGERS}|(?:with|z) (?:\\w+ )?(?:codes?|kod(?:em|ami)))|(?:${STRANGERS}) (?:\\w+ ){0,5}?(?:${HELD})|` +
    `(?:not|nie|never) (?:\\w+ ){0,4}?(?:public|publiczn\\w*)(?! (?:holidays?|transport|sector|procurement|money|funds?)) (?:\\w+ ){0,3}?(?:${HELD})|(?:${HELD}) (?:\\w+ ){0,4}?(?:not|nie|never) (?:\\w+ ){0,4}?(?:public|publiczn\\w*)|` +
    `(?:${HELD}) (?:\\w+ ){0,3}?(?:(?:for|dla) (?:(?:our|the|naszych) )?(?:employees|staff|members|pracownikow|personelu|czlonkow)|(?:for|dla) (?:\\w+ ){1,2}?(?:only|exclusively|tylko|wylacznie)|(?:only|exclusively|tylko|wylacznie) (?:for|dla))|` +
    `(?:private|secret|hidden|internal|closed|restricted|confidential|prywatn(?!osc)\\w*|tajn\\w*|ukryt\\w*|wewnetrzn\\w*|zamkniet\\w*|zastrzezon\\w*|poufn\\w*) ${DOUBT_THING}|` +
    `${DOUBT_THING} (?:prywatn[aey]|tajn[aey]|ukryt[aey]|wewnetrzn[aey]|zamkniet[aey]|zastrzezon[aey]|poufn[aey])`,
);
/** "Not everybody should see the site", "Strona nie dla każdego". */
const NOT_FOR_ALL = words(
  `(?:not|nie) (?:every(?:one|body)|all|kazd\\w*|wszyscy) (?:\\w+ ){0,3}?(?:see|enter|widz\\w*|zobacz\\w*|wejsc)|(?:${SITE_NAME}) (?:(?:is|jest) )?(?:not|nie) (?:for|dla) (?:every(?:one|body)|all|kazdego|wszystkich)|(?:${SITE_NAME}) (?:\\w+ ){1,3}?(?:prywatn[ay]|private)$`,
);
/** "Only for" somebody, and nothing else: nobody says so of a public page. Age and sex are no door. */
const FOR_SOMEBODY_ONLY = /^(?:(?:access|entry|dostep|wstep|site|website|strona|is|jest|open|available|dostepn\w*) ){0,4}(?:only|exclusively|strictly|tylko|wylacznie|jedynie) (?:for|dla) (?!(?:all|every|wszystk|adult|doros|pelnolet|osob pelnolet|wom[ae]n|men|man|kobiet|mezczyzn|kids|child|dzieci|senior|order|zamowien|\d))[a-z]+(?: [a-z]+){0,2}$/;
const NO_DOUBT = words(
  "wheelchair\\w*|disab\\w*|niepelnosprawn\\w*|private (?:messages?|area hire|art gallery|collection|lessons?|tuition)|prywatn\\w* (?:wiadomosc\\w*|galeri\\w* sztuki|kolekcj\\w*|lekcj\\w*)|" +
    "(?:schowek|drzwi|medycyn\\w*|audyt\\w*) wewnetrzn\\w*|internal (?:medicine|doors?|audits?)|closed (?:on|for|during)|zamkniet\\w* (?:w|we|od|do)|" +
    "nasze haslo|rabat na haslo|pod haslem|krzyzow\\w*|hasl[oa] (?:reklamow\\w*|przewodni\\w*|dnia|kampanii|firmy|roku)|(?:for|dla) (?:all|every\\w*|wszystkich)|" +
    "(?:integrat\\w*|integracj\\w*|zintegrow\\w*|connected|synced|polaczen\\w*|polaczon\\w*) (?:\\w+ ){0,3}?(?:portals?|portal\\w*|areas?|stref\\w*)|" +
    "(?:protected|chronion\\w*) (?:areas?|obszar\\w*) (?:of|nature|landscape|species|przyrody|krajobrazu)|(?:qr|kod\\w* qr|source|postal|postcode|discount|promo\\w*) codes?|internal pages? (?:anchors?|templates?|links?|linking|navigation|layouts?|banners?|design)",
);

/** What may stand between a refusal and the door that it refuses: "must not be", "nie powinna być". */
const NOT_A =
  "be|is|are|to|have|has|need|needs|want|wants|should|must|will|get|a|an|any|the|our|it|this|site|website|page|just|byc|jest|sa|ma|maja|moze|moga|powinn\\w*|musi|musza|bedzie|beda|chce|chcemy|zadn\\w*|tej|calej|cala|stron\\w*|" +
  "witryn\\w*|zeby|aby|byla|byl|bylo|byly";
/** A door that the client refuses: "The website must not be password protected", "Strona nie jest tylko dla członków", "To nie jest intranet". */
const OPEN_DOOR = everywhere(
  `(?:not|never|nothing|nie|nic|[a-z]{2,6}n t) (?:(?:${NOT_A}) ){0,6}(?:` +
    `(?:password|pin|code) protect\\w*|(?:behind |with |by )?(?:an? |any |the )?(?:passwords?|login)(?: protect\\w*)?|(?:chronion\\w*|zabezpieczon\\w*|zabezpieczac) (?:zadnym )?hasl\\w*|(?:na|za|pod|z) (?:hasl\\w*|logowaniem)|hasl\\w*|logowania|zalogowania|` +
    `(?:(?:${OPEN_TO}) ){0,2}(?:${ONLY}|restricted|limited|reserved) (?:(?:${OPEN_TO}) ){0,2}(?:for|to|by|dla) (?:\\w+ ){0,2}?${GROUP}|(?:(?:for|dla) (?:\\w+ ){0,2}?${GROUP}|members?|staff|employees?|clients?|customers?|guests?|invitation|login) (?:${ONLY})(?! (?:for|to|by|dla|our|${GROUP}))|` +
    `private|hidden|closed|locked|secret|prywatn\\w*|ukryt\\w*|tajn\\w*|zamkniet\\w*|(?:(?:internal|company|firmow\\w*|nasz\\w*|wewnetrzn\\w*) )?(?:${NET}|portal\\w*|serwis\\w* wewnetrzn\\w*))`,
);

/** Hidden from a search engine is not closed to people. */
const HIDDEN_FROM_SEARCH = everywhere("(?:hidden|closed|locked|unlisted|ukryt\\w*|zamkniet\\w*|niedostepn\\w*) (?:from|for|to|przed|dla|w|on|in) (?:the |all |wszystkimi )?(?:search engines?|google|bing|wyszukiwar\\w*)");

/** A refusal of accounts for everybody; "No accounts for clients" is one for some, and who does without registration may be given an account. */
const NO_ACCOUNT = words(
  "(?:no|without|bez|no need for|nie (?:chcemy|chce|potrzebujemy|trzeba)|(?:not|[a-z]{2,6}n t) (?:want|need)) (?:(?:any|an|a|user|member|customer|individual|zadnych|osobnych|indywidualnych) ){0,2}" +
    "(?:accounts?|log ?ins?|logging in|sign ?ins?|kont|konta|logowania|zakladania kont)(?! (?:pages?|forms?|buttons?|for|dla|of|klient\\w*|uzytkownik\\w*))",
);
/** Names an account, or a place that needs one. */
const ACCOUNT_WORD = words(`accounts?|kont\\w*|log ?ins?|logged in|signed in|sign ?in|logow\\w*|zalogow\\w*|registered|zarejestrowan\\w*|areas?|zones?|stref\\w*|panel\\w*|portal\\w*|${NET}`);
/** What a login may stand before although the place itself has it as well. */
const SHOWN_BY_LOGIN = words("prices?|cen|ceny|shop|sklep\\w*|news|forum|catalogue|katalog\\w*|wynik\\w*|results|list|lista");
const NAMES_SITE = words(SITE_NAME);
const PUBLIC_SITE = words("(?:web ?)?site|website|stron\\w*|witryn\\w*|serwis\\w*");
/** "Forum closed" refuses a forum, but an area that is closed is one for some people. */
const CLOSED_AREA = words("^(?:stref\\w*|sekcj\\w*|areas?|zones?|sections?) (?:closed|zamkniet\\w*)$");
const FOR_WHOM = words(`for|dla|${GROUP}`);
const ONLY_WORD = words(ONLY);

/** What a wording leaves beside the door, the people and the words around them. */
const besideDoor = (text: string): string => squeezed(text.replace(BESIDE_NOTHING, " "));

/** The wording without what only looks like a door, and with one name for the whole site. */
const settled = (said: string): string =>
  squeezed(said.replace(FAMILY_MEMBERS, "family").replace(NO_KEY, " ").replace(NOT_ONLY, " ").replace(ALL_PAGES, "site"));

/** `rest`: the text to tell the whole site from a part by, without what the wording refuses beside the door ("Not public, no shop"). */
function read(said: string, rest = said): AccessWish | undefined {
  const text = settled(said);
  if (LOGGED_IN_OR_NOT.test(text) || SHOWN_ONLY.test(text) || (EDITS_ONLY.test(text) && !SEES.test(text))) return undefined;
  const beforeLaunch = BEFORE_LAUNCH.test(said);
  const goesOn = beforeLaunch && (ZONE.test(text) || ALSO_AFTER.test(text));
  if (beforeLaunch && !goesOn) return undefined;

  const beside = besideDoor(settled(rest));
  const besideLogin = text.replace(LOGIN_PLACE, " ").replace(NO_LOGIN, " ");
  const elsewhere = CLOSED_ELSEWHERE.test(text);
  const locked = LOCKED.test(said);
  const pin = PIN.test(text) && !PIN_ON_MAP.test(text);
  const key = (locked && LOCKED_BY_KEY.test(said)) || ((pin || KEY.test(text)) && !KEY_OF_SOMETHING_ELSE.test(text) && !(LOGIN.test(text) && !LOGIN_TO_SITE.test(text)));
  const loginDoor = LOGIN_DOOR.test(besideLogin) && !LOGIN_TO_ACT.test(besideLogin) && (beside === "" || HELD_THING.test(beside) || SHOWN_BY_LOGIN.test(beside));
  const login = (locked && !key && LOCKED_BY_LOGIN.test(said)) || AFTER_LOGIN.test(text) || loginDoor || (LOGGED_IN.test(text) && SHOWN_TO.test(text));
  const elsewhereZone = ZONE_ELSEWHERE.test(text);
  const linked = LINK_TO_ZONE.test(text);
  const zone = !elsewhereZone && !linked && ZONE.test(text);
  const network = NETWORK.test(text);
  const ownOnly = OWN_ONLY.test(text) && WEB_THING.test(text);
  const internal = INTERNAL_USE.test(text);
  const only = ONLY_FOR.test(text) || network || ownOnly || internal;
  const closed = !elsewhere && (CLOSED.test(text) || LINK.test(text));
  const hushed = NOT_PUBLIC.test(text);
  const byRefusal = hushed || locked;
  if (!key && !zone && !only && !closed && !byRefusal && !login) {
    const shown = SHOWN_TO.test(text) && !FOR_ALL.test(text);
    const doubt = (DOUBT.test(text) || ONLY_PEOPLE.test(text) || FOR_SOMEBODY_ONLY.test(text)) && !NO_DOUBT.test(text) && !elsewhere && !KEY_OF_SOMETHING_ELSE.test(text);
    const notForAll = NOT_FOR_ALL.test(text);
    const mayBeClosed = notForAll || (LOGIN_WORD.test(text) ? LOGIN_WORD.test(besideLogin) && (NAMES_SITE.test(besideLogin) || HELD_THING.test(besideLogin)) : doubt);
    return !linked && (shown || elsewhereZone || mayBeClosed) ? { door: "guests", scope: "part", sure: false, byRefusal: notForAll } : undefined;
  }
  const atThePlace = AT_THE_PLACE.test(text);
  // "Private client galleries" says whose galleries they are, "Client-only galleries" who may see them.
  const oneByOne = zone || login || network || ownOnly || internal || (!key && (only || byRefusal || !closed) && NAMES_ONE_BY_ONE.test(text));
  const door: Door = oneByOne ? "accounts" : "guests";
  if (!locked && !atThePlace && (REST_CLOSED.test(text) || (EXCEPT.test(text) && WHOLE.test(text) && !REST_OPEN.test(text)))) return { door, scope: "site", sure: true, byRefusal, excepting: true };

  const site = beside === "" || (!PART_OF_SITE.test(text) && ((zone && ZONE_IS_SITE.test(text)) || SITE_FIRST.test(text) || (CLOSED_SITE.test(text) && !WEB_THING.test(beside))));
  const forNow = FOR_NOW.test(text);
  const aboutKeys = key && !only && (ABOUT_KEYS.test(text) || (LESSON.test(text) && !HELD_THING.test(text)));
  // "Private website of an author" says whose it is, "Private website for our class" who may see it.
  const personal = closed && site && beside !== "" && !key && !only && !zone && !byRefusal && !login && !FOR_WHOM.test(text);
  const plain = key || zone || (closed && !atThePlace) || site || locked || login || LOGGED_IN.test(text) || HELD_THING.test(text) || (WEB_THING.test(text) && !atThePlace);
  const sure = plain && !goesOn && !forNow && !aboutKeys && !personal;
  return { door, scope: site ? "site" : "part", sure, byRefusal, ...(forNow ? { forNow } : {}) };
}

/**
 * The floor: what this closes stays closed, and only limitsEntryOnly may take a whole site from it. A wording that is harmless and
 * closed all the same ("Private prices") costs a question; one that is opened by mistake shows the photos of children.
 */
function plainly(source: string): AccessWish | undefined {
  const normal = normalizeText(source);
  const text = squeezed(wordsOf(normal).replace(HIDDEN_FROM_SEARCH, " "));
  const said = squeezed(squeezed(clausesOf(normal).replace(OPEN_DOOR, " ").replaceAll(",", " ")).replace(HIDDEN_FROM_SEARCH, " "));
  // One password needs no account. "No access without a login" asks for one.
  const noAccount = !LOCKED.test(text) && NO_ACCOUNT.test(text);
  const asGuests: Partial<AccessWish> = noAccount ? { door: "guests", noAccount } : {};
  if (said !== text) {
    // A door that is refused closes nothing, and what else the wording closes is not the whole site ("We don't want a login, members only" closes it).
    const other = read(said);
    return other && { ...other, ...asGuests, sure: other.sure && (noAccount || other.scope === "part") };
  }
  const wanted = squeezed(wordsOf(withoutRefusals(source)).replace(HIDDEN_FROM_SEARCH, " "));
  const whole = read(said, wanted);
  if (whole === undefined || CLOSED_AREA.test(said)) return whole;
  // "Contact form, no intranet" refuses the closed door; "not public" is one.
  const found = whole.byRefusal || wanted === said ? whole : read(wanted);
  if (found === undefined) return undefined;
  // "No accounts for clients, only for employees" limits what it refuses. "Only for employees, no newsletter" closes the site.
  const limitsRefusal = found.scope === "site" && !found.byRefusal && !noAccount && !said.startsWith(wanted) && !KEY.test(wanted) && !ZONE.test(wanted) && !namesSite(wanted);
  return { ...found, ...asGuests, sure: found.sure && !limitsRefusal };
}

/** "Wstęp tylko dla członków", "Klub tylko dla członków": the door of a house, and nothing in the wording but it and its people. Any other word keeps the site closed. */
const ENTRY = "wstep|wstepu|wejscie|wejscia|entry|entrance|admission";
const ENTERS = words(ENTRY);
const CLUB_ONLY = new RegExp(
  `^(?:(?:the|our|a|nasz|private|prywatny) ){0,2}(?:(?:klub|club) (?:(?:is|jest) )?(?:(?:${ONLY}) (?:for|by|dla|za|z)|(?:for|dla) (?:\\w+ )?${GROUP} (?:${ONLY})) .*|(?:klub|club) (?:for|dla) (?:\\w+ )?${GROUP} (?:${ONLY})|${GROUP} only club)$`,
);
const HOUSE_FIRST = words(`^(?:(?:the|our|a|nasz) )?(?:klub|club|${ENTRY})`);
const OF_HOUSE = everywhere(`${ENTRY}|${ONLY}|${GROUP}|klub\\w*|clubs?|schools?|szkol\\w*|offices?|biur\\w*|private|prywatny|invitation|zaproszeni\\w*|the|our|a|to|of|for|by|with|is|do|na|za|z|dla|jest|nasz\\w*`);
/** The people of a site, and not of a house: they have an account. */
const OF_SITE = words(`${LOGGED_IN.source}|users?|uzytkowni\\w*|registered|zarejestrowan\\w*|authori[sz]ed|upowaznion\\w*|uprawnion\\w*|subscribers?|abonent\\w*`);
const limitsEntryOnly = (text: string): boolean => (ENTERS.test(text) || CLUB_ONLY.test(text)) && ONLY_WORD.test(text) && !OF_SITE.test(text) && squeezed(text.replace(OF_HOUSE, " ")) === "";

/** Until somebody types the password: such a door has no end, unlike one "until we open". */
const UNTIL_PASSWORD =
  "(?:until (?:(?:\\w+ ){0,3}?(?:enters?|types?|gives?|provides?|knows?) (?:\\w+ ){0,2}?(?:password|passcode)|(?:the |a )?(?:password|passcode) (?:from (?:\\w+ ){1,3}?)?(?:is|has been) (?:entered|typed|given|provided))|" +
  "do (?:czasu|momentu) (?:podania|wpisania|wprowadzenia) (?:\\w+ )?hasla)";
const SHUT_NOW = "hidden|locked|closed|blocked|invisible|unavailable|not (?:visible|accessible|available)|zamkniet\\w*|ukryt\\w*|niewidoczn\\w*|niedostepn\\w*|zablokowan\\w*";
/** What the floor does not know as a password: each is written in words that it knows, so that it says itself what they close. */
const OTHER_WORDS_FOR_KEY: readonly [RegExp, string][] = [
  [everywhere("(?:no|without|bez) (?:an? |any )?(?:log ?ins?|logging in|sign ?ups?|accounts?|registration|logowania|rejestracji|kont|konta)(?: ,)? (?:(?:but|just|only|ale|lecz|tylko) )?(?:(?:an?|one|the|jedno|wspolne) )?" +
    `(?:password|haslo) (?:for|from|dla|z) (?:\\w+ ){0,2}?(?:${GROUP}|invitation|zaproszeni\\w*)`), "password protected"],
  [everywhere("(?:(?:log|sign) in with (?:the |a )?|loguj\\w* sie )?(?:password from (?:the |your |an? )?invitation|hasl(?:o|em) z zaproszeni\\w*)"), "password protected"],
  [everywhere("haslo dla (?:(?:wszystkich|kazde(?:go|j)|naszych|calej) ){1,2}(?:gosc\\w*|rodzin\\w*|klient\\w*|rodzic\\w*|uczestnik\\w*)"), "password protected"],
  [everywhere(`((?:dostep\\w*|wejsci\\w*|${SITE_NAME}|${HELD}) (?:\\w+ ){0,2}?)po hasle`), "$1password protected"],
  // With anything else behind it, it is a motto ("Zdjęcia pod hasłem: Zima w mieście").
  [everywhere(`((?:${SITE_NAME}|${HELD}) (?:\\w+ ){0,3}?)pod haslem(?=(?: ,)?$|(?: ,)? (?:tylko )?dla (?:\\w+ )?${GROUP}(?![a-z]))`), "$1password protected"],
  // From the last word for it on, so that the thing stays named ("Hidden gallery locked until ...").
  [everywhere(`(?:${SHUT_NOW}) ((?:(?!(?:${SHUT_NOW}) )\\w+ ){0,4}?)${UNTIL_PASSWORD}`), "$1password protected"],
];
const PEOPLE = `dzieci|dluznik\\w*|${GROUP}`;
/** What is shown to somebody and is nothing that visitors do. */
const SHOWN = `zdjecia|zdjec|fotografie|galeri\\w*|albumy?|dokument\\w*|pliki|wyniki|wynikow|nagrania|filmy?|protokol\\w*|raport\\w*|materialy|list[aey] (?:${PEOPLE})`;
/**
 * "Zdjęcia dzieci z przedszkola na hasło": what is there already and is shown to some, with other words before "na hasło". A photo
 * session, a print or a discount is sold with a password, and stays open and asked about.
 */
const SHOWN_BY_KEY = everywhere(
  `((?:${SHOWN}) (?:(?!\\d)\\w+ ){0,6}?)na haslo` +
    "(?! (?:reklamow|przewodni|roku|kampani|firmy))",
);
const SOLD_BY_KEY = words("^sesj\\w*|w (?:\\w+ )?studi(?:o|u)|upomin\\w*|reklamow\\w*|promocyjn\\w*|wydruk\\w*|odbit\\w*|rabat\\w*|znizk\\w*|taniej|promocj\\w*|cen[aye]|zl|pln|konkurs\\w*|plebiscyt\\w*|pomysl\\w*|propozycj\\w*");
/** What visitors come to do and not to see: only the floor closes it. */
const VISITOR_FUNCTION =
  "bookings?|reservations?|rezerwacj\\w*|appointments?|wizyt\\w*|zapis\\w*|contact|kontakt\\w*|forms?|formularz\\w*|orders?|ordering|zamowieni\\w*|zamawiani\\w*|checkout|cart|koszyk\\w*|payments?|platnosc\\w*|newsletter\\w*|" +
  "calculators?|kalkulator\\w*|quiz\\w*|surveys?|ankiet\\w*|polls?|sondaz\\w*|vot(?:e|es|ing)|glosowan\\w*|chats?|czat\\w*|search|wyszukiwark[ai]|wyszukiwani\\w*|comments?|komentarz\\w*|uploads?|registration|rejestracj\\w*|szuka\\w*|filtr\\w*|sortow\\w*";
const DOES_SOMETHING = words(VISITOR_FUNCTION);
const SELLS = words("shop|sklep\\w*");
/** "Nie mogą być widoczne dla obcych", "mają nie być pokazywane przez osoby z zewnątrz". */
const KEPT_BACK =
  `nie (?:(?:ma|maja|moze|moga|powinn\\w*|jest|sa|beda|bedzie|byc|byly|byla|bylo) ){0,3}(?:dostepn|widoczn|pokazywan|udostepnian|publikowan)\\w* (?:\\w+ )?(?:dla|przez) (?:\\w+ )?(?:${STRANGERS})|` +
  "nie (?:moze|moga|powinn\\w*|ma|maja) byc (?:dostepn|widoczn|pokazywan|udostepnian|publikowan)\\w* dla (?:wszystkich|kazdego)(?=$| (?:,|i|a|ale|na|tylko)(?![a-z]))";
const IS_KEPT_BACK = words(KEPT_BACK);
const KEPT_THING = words(`${HELD}|${SITE_NAME}|wynik\\w*|results|list[aey]|lists?|ceny|cen|prices|wszystko|everything`);
const BEFORE_NIE = "(?:(?:ale|i|a|lecz|bo|wiec|to|one|ona|on|absolutnie|oczywiscie|w ogole|w zadnym razie) ){0,2}";
/**
 * A clause about the thing before it: "Galeria z wycieczki, nie może być …", "Zdjęcia dzieci, które nie są …". "Galeria sali, która nie
 * jest dostępna …" may speak of the hall, so that the thing before is only meant where it can be nothing else.
 */
const ABOUT_THING_BEFORE = new RegExp(`^${BEFORE_NIE}(?:nie |ktor\\w* ${BEFORE_NIE}(?:(?:nie )?(?:moze|moga|powinn\\w*|ma|maja) |nie (?:\\w+ )?(?:widoczn|pokazywan|udostepnian|publikowan)))`);
const MANY_BEFORE = /^(?:\w+ )?(?:zdjecia|fotografie|wyniki|dokumenty|pliki|nagrania|filmy|albumy|protokoly|raporty|materialy) .* , ktore /;
const ONE_BEFORE = new RegExp(`^(?:album|film|(?:${SHOWN}) (?:(?:naszych|wszystkich) )?(?:${PEOPLE})(?![a-z])|list[aey] (?:${PEOPLE})(?![a-z])).* , ktor`);
const saysOfThingBefore = (clause: string, before: string): boolean => ABOUT_THING_BEFORE.test(clause) || MANY_BEFORE.test(`${before} , ${clause}`) || ONE_BEFORE.test(`${before} , ${clause}`);
/** "Zdjęcia dzieci z wizyty w zoo" are photos, "Galeria i zapisy" is a function as well. */
const BEGINS_WITH_SHOWN = new RegExp(`^(?:(?:nasze|wszystkie|te) )?(?:${SHOWN})(?![a-z])`);
const AND_FUNCTION = words(`(?:i|oraz|lub) (?:\\w+ )?(?:${VISITOR_FUNCTION}|shop|sklep\\w*)`);
const namesFunction = (clause: string): boolean => (DOES_SOMETHING.test(clause) || SELLS.test(clause)) && (!BEGINS_WITH_SHOWN.test(clause) || AND_FUNCTION.test(clause));
/**
 * The refusal in words that the floor knows, where its own clause names something that is shown. "Sklep internetowy, dane klientów nie
 * mogą być widoczne dla obcych" speaks of privacy, and "Galeria sali, która nie jest dostępna dla osób z zewnątrz" of the hall.
 */
function inPlainRefusal(clauses: string): string {
  const all = clauses.split(" , ");
  if (all.some(namesFunction)) return clauses;
  return all
    .map((clause, i) => (KEPT_THING.test(saysOfThingBefore(clause, all[i - 1] ?? "") ? `${all[i - 1] ?? ""} ${clause}` : clause) ? clause.replace(IS_KEPT_BACK, "niedostepne dla obcych") : clause))
    .join(" , ");
}
const MAY_BE_SHOWN = words(`${HELD}|wynik\\w*|list[aey]|prices?|ceny|news|shop|sklep\\w*|results`);
function byOtherWords(source: string): AccessWish | undefined {
  const clauses = clausesOf(withoutQuotedPassword(source));
  const refused = inPlainRefusal(clauses);
  const read = OTHER_WORDS_FOR_KEY.reduce((text, [pattern, plain]) => text.replace(pattern, plain), refused);
  const known = squeezed(SOLD_BY_KEY.test(clauses) || SELLS.test(clauses) ? read : read.replace(SHOWN_BY_KEY, "$1password protected"));
  if (known === clausesOf(source) || (refused === clauses && DOES_SOMETHING.test(known))) return undefined;
  const wish = plainly(known);
  if (wish?.sure !== true || (wish.scope === "part" && !MAY_BE_SHOWN.test(known))) return undefined;
  // "Entry with the password “red door”" may be about the house.
  if (HOUSE_FIRST.test(known) && !namesSite(source) && !HELD_THING.test(known)) return { ...wish, scope: "part", sure: false, ofHouse: true };
  return { ...wish, added: true, ...(NO_ACCOUNT.test(clauses) ? { door: "guests", noAccount: true } : {}) };
}

const CHAT = words("chats?|czat\\w*");
/** "Live chat for clients only", and nothing behind it: "only during opening hours" limits the time. */
const CHAT_FOR_SOME = words(
  `(?:live )?(?:chats?|czat\\w*) (?:(?!(?:and|or|i|oraz|lub|not|nie|by|przez|maps?|map[aey]|shop|sklep\\w*|${HELD}|${VISITOR_FUNCTION})(?![a-z]))\\w+ ){0,6}?(?:(?:${ONLY}) (?:for|to|dla) (?:\\w+ ){0,2}?${GROUP}|(?:for|to|dla) (?:\\w+ ){0,2}?${GROUP} (?:${ONLY}))$|^${GROUP} only (?:live )?(?:chats?)$`,
);
const FOR_ALL_LOGGED_IN = words("(?:all|every|wszystk\\w*) (?:(?:the|our|nasz\\w*) )?(?:registered|logged in|signed in|zarejestrowan\\w*|zalogowan\\w*)");
const CHAT_WITH_LOGIN = words(`(?:for|dla) (?:\\w+ ){0,2}?(?:registered|zarejestrowan\\w*)(?! (?:and|or|i|oraz|lub)(?![a-z]))|${LOGGED_IN.source}|${LOGIN_DOOR.source}`);
/**
 * A chat stands on every page. It is `closed` where the limit stands beside its own name; where anything else near it speaks of a door
 * it stays on every page and is `asked` about.
 */
export function chatOf(source: string): "closed" | "asked" | undefined {
  const clauses = clausesOf(source).split(" , ");
  const own = clauses.filter((clause) => CHAT.test(clause));
  if (own.length === 0) return undefined;
  if (own.every((clause) => CHAT_FOR_SOME.test(clause))) return "closed";
  if (own.every((clause) => (FOR_ALL.test(clause) && !FOR_ALL_LOGGED_IN.test(clause)) || (NO_LOGIN.test(clause) && !ONLY_WORD.test(clause)))) return undefined;
  const text = squeezed(clauses.join(" ").replace(NO_LOGIN, " "));
  return plainly(source) !== undefined || (CHAT_WITH_LOGIN.test(text) && !ALSO_AFTER.test(text)) ? "asked" : undefined;
}

/** What may mean a closed door and passes the floor without a question. */
const ASKED_AS_WELL = words(
  `nie (?:ma|maja|moze|moga|powin\\w*) (?:\\w+ ){0,2}?(?:widziec|zobaczyc|ogladac|przegladac|czytac) (?:\\w+ ){0,3}?(?:${STRANGERS})|(?:do not|don t|never|not) (?:let|allow|show) (?:(?!open )\\w+ ){1,9}?to (?:${STRANGERS})|` +
    `(?:(?:sees?|views?|opens?|access to|widzi|widza|widziec|zobacz\\w*|oglada\\w*|(?:ma|maja) dostep do) (?:${ONLY})|(?:${ONLY}) (?:see|sees|view|open|access)) (?:(?:the|of|${HELD}) ){1,4}(?:their|his|her|its|swoj\\w*|wlasn\\w*)|` +
    `(?:${SITE_NAME}|${HELD}) (?:\\w+ ){0,3}?pod haslem|(?:${SITE_NAME}|${HELD}) (?:\\w+ ){0,3}?(?:${SHUT_NOW}|zabezpieczon\\w*) (?:\\w+ ){0,5}?(?:code|pin|kodu|kodem|pinu|pinem)(?: is entered)?$`,
);
/** The same of what is shown, in words that close nothing by themselves: "ukryte przed obcymi", "not for the public", "nie pokazywane nikomu obcemu". */
const ASKED_IF_SHOWN = words(
  `(?:ukryt|schowan)\\w* przed (?:\\w+ )?(?:${STRANGERS}|obcymi)|(?:hidden|kept) from (?:\\w+ )?(?:${STRANGERS})|(?:not|nie) (?:for|dla) (?:${STRANGERS})|` +
    `nie (?:(?:ma|maja|moze|moga|powinn\\w*|jest|sa|beda|bedzie|byc) ){0,3}(?:pokazywan|udostepnian|publikowan)\\w* (?:nikomu|(?:\\w+ )?(?:${STRANGERS}))`,
);
const isAskedAsWell = (source: string, text: string): boolean => ASKED_AS_WELL.test(text) || IS_KEPT_BACK.test(clausesOf(source)) || (ASKED_IF_SHOWN.test(text) && KEPT_THING.test(text));
const TYPES_CODE = words("until (?:\\w+ ){0,4}?(?:enters?|types?|gives?|entered|typed|given)|do (?:czasu|momentu) (?:podania|wpisania|wprowadzenia)");

/** Who may see the site or a part of it, as far as the wording says so; undefined when it is about something else. */
export function accessOf(source: string): AccessWish | undefined {
  const text = wordsOf(source);
  const plain = plainly(source);
  if (plain?.sure === true) return plain.scope === "site" && limitsEntryOnly(text) ? { ...plain, sure: false, ofHouse: true } : plain;
  const other = byOtherWords(source);
  if (other !== undefined) return other;
  const doubt: AccessWish = plain ?? { door: "guests", scope: "part", sure: false, byRefusal: false };
  const chat = chatOf(source);
  // Beside a chat for some people only nothing else may be named, or it would be closed with it ("Booking and live chat for clients only").
  if (chat === "closed" && clausesOf(source).split(" , ").every((clause) => (CHAT.test(clause) ? /^(?:the|our|a|nasz)?$/.test(clause.replace(CHAT_FOR_SOME, " ").trim()) : besideDoor(clause) === ""))) return { ...doubt, door: doubt.noAccount || !NAMES_ONE_BY_ONE.test(text) ? "guests" : "accounts", scope: "part", sure: true };
  if (plain === undefined) return chat !== undefined || isAskedAsWell(source, text) ? doubt : undefined;
  // Such a door is not the one before the launch, whatever it is.
  const { forNow, ...lasting } = plain;
  return forNow && !TYPES_CODE.test(text) ? plain : lasting;
}

/** Whether a wording says "only", or names something on the site: then an account alone does not close what it means. A portal is where the account is. */
export function namesWhatIsClosed(source: string): boolean {
  const text = wordsOf(source);
  return ONLY_WORD.test(text) || HELD_THING.test(text) || PUBLIC_SITE.test(text);
}
/** Whether a wording says that something is for some people only. */
export const saysOnly = (source: string): boolean => ONLY_WORD.test(wordsOf(source));
/** Whether a wording asks for accounts by a word of its own: "Members only" just names the people. */
export const namesAccount = (source: string): boolean => ACCOUNT_WORD.test(wordsOf(source));

/** A sentence about a thing that another wish asks for: "The gallery must not be public", "Galeria ma być na hasło". */
const ABOUT_ANOTHER = words(
  "^(?:the|our|this|these|those) (?:\\w+ ){1,3}?(?:must|should|is|are|has to|have to|needs?|can|cannot|may|stays?)|" +
    "^(?:(?:ta|te|nasza|nasze) )?(?:\\w+ ){1,3}?(?:ma|maja|nie ma|nie maja|powinn[aeoy]|nie powinn[aeoy]|nie moze|nie moga) (?:nie )?byc",
);
export const isAboutAnother = (source: string): boolean => ABOUT_ANOTHER.test(wordsOf(source));

/** Whether the wording trusts in something that keeps nobody out: an address that is not told, or the network of an office. */
export const trustsIn = (source: string): ("link" | "network")[] => {
  const text = wordsOf(source);
  return [...(LINK.test(text) ? (["link"] as const) : []), ...(NETWORK.test(text) ? (["network"] as const) : [])];
};

const AREA = everywhere(`${PART_OF_SITE.source}|stref\\w*|panel\\w*`);
/** What an account holds by itself. */
const OF_ACCOUNT = everywhere("order history|orders?|profiles?|settings|accounts?|registration|historia zamowien|zamowieni\\w*|profil\\w*|ustawieni\\w*|kont\\w*|rejestracj\\w*|logowani\\w*");
/** What a planned capability delivers. */
const OF_CAPABILITY: Partial<Record<Capability, RegExp>> = {
  gallery: everywhere("galer\\w*|gallery|galleries|albums?|album\\w*|photos?|pictures?|zdjec\\w*|foto\\w*"),
  "file-downloads": everywhere("documents?|dokument\\w*|files?|plik\\w*|materials?|material\\w*|downloads?|pobrani\\w*|pdf\\w*"),
  blog: everywhere("blog|news|aktualnosc\\w*|articles?|artykul\\w*"),
  "e-commerce": everywhere("shop|sklep\\w*|price ?lists?|prices?|cennik\\w*|ceny|cen|catalogue|katalog\\w*"),
  booking: everywhere("calendar|kalendarz\\w*|schedule|grafik\\w*"),
  "contact-form": everywhere("form|formularz\\w*"),
  "live-chat": everywhere("live chat|chat|czat\\w*"),
};
/** What a wording names beside the door that `capabilities` do not deliver; empty for "Strefa pracownika" and "Intranet dla pracowników". */
export function thingBehindDoor(source: string, capabilities: readonly Capability[]): string {
  let text = besideDoor(wordsOf(withoutRefusals(source)).replace(FAMILY_MEMBERS, " "));
  for (const pattern of [AREA, OF_ACCOUNT, ...capabilities.flatMap((capability) => OF_CAPABILITY[capability] ?? [])]) text = text.replace(pattern, " ");
  return squeezed(text);
}
/** What a password in a title is told by: something is named before it, and it is itself no word for a group, a thing, a place or a time. */
const HAS_OCCASION = words(OCCASION);
const TIME = words(`(?:${MONTH})[a-z]*|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|(?:spring|summer|autumn|winter|week|day|month|year|hour)s?|wiosn\\w*|lat[oa]|jesien\\w*|zim\\w*|tygod\\w*|dnia|dni|rok\\w*|godzin\\w*|temporar\\w*|tymczasow\\w*`);
const USUAL_SUBJECT = words(
  "invoices?|faktur\\w*|contracts?|umow[aey]?|regulations|regulamin\\w*|notes|notat\\w*|lectures?|wyklad\\w*|weddings|concerts?|koncert\\w*|trips?|excursions?|wyciecz\\w*|holidays?|wakacj\\w*",
);
const SET_OF_PEOPLE = words("groups?|grup\\w*|class(?:es)?|klas\\w*|teams?|zespol\\w*|redakcj\\w*|rad[ay]|council|committee");
export const PASSWORD_WORDS: PasswordWords = {
  isBehindThing: (before) => besideDoor(wordsOf(before)) !== "" || namesSite(before) || HAS_OCCASION.test(wordsOf(before)),
  meansSomething: (word) => [WEB_THING, USUAL_SUBJECT, AT_THE_PLACE, DOES_SOMETHING, SET_OF_PEOPLE, TIME, ONLY_WORD].some((pattern) => pattern.test(wordsOf(word))) || besideDoor(wordsOf(word)) === "",
};
export const namesWebThing = (text: string): boolean => WEB_THING.test(text);
/** Whether a sentence names something that only a site holds, such as pictures or documents. */
export const namesHeldThing = (source: string): boolean => HELD_THING.test(wordsOf(source));

// --- search engines ---------------------------------------------------------------------------------------------------------

const ENGINES = "search engines?|google|bing|wyszukiwar\\w*";
/** Products of Google that are no search. */
const GOOGLE_PRODUCTS = everywhere(
  "google (?:analytics|ads|adwords|maps?|fonts?|forms?|calendar|workspace|drive|docs|sheets|play|pay|meet|tag\\w*|translate|reviews?|business|my business|login|sign in|accounts?|places|photos)|" +
    "(?:map|kalendarz|opini|formularz|kont|reklam|czcion|font|analityk|wizytowk|dysk|logowani)\\w* (?:w |z |od |na |przez )?google",
);
const SHOWS = "finds?|found|findable|com(?:e|es|ing) up|turn(?:s|ing)? up|appear\\w*|show\\w*|list\\w*|visible|seen|index\\w*|results?|widoczn\\w*|widac|znajd\\w*|znalez\\w*|pojawi\\w*|pokaz\\w*|pokazyw\\w*|wyswietl\\w*|wyszuk\\w*|dostepn\\w*|wynik\\w*";
const JOINS =
  "want|to|be|being|get|should|have|let|it|us|the|this|our|site|website|page|pages|up|in|on|by|via|through|any|search|of|with|chce|chcemy|ma|maja|moze|moga|powinn\\w*|byc|bylo|nas|jej|zeby|aby|" +
  "strona|strone|strony|stronie|witryn\\w*|w|we|dla|przez|z|na|przed|for|from|all";
const MAY = "ma|maja|moze|powin\\w*|chcemy|chce|byc|to|be|get|do|let|allow|want";
/** Behind "nobody": how it is to be, and not how it is. */
const SHOULD = "should|must|may|shall|is to|nie ma|ma nie|nie powin\\w*";
/** Says it by its own word: whatever else stands beside it. */
const NO_INDEX =
  words(
    "noindex\\w*|no index(?:ing|ed)|no index(?=$| (?:please|for|by|in|tag|on))|" +
      `(?:bez|nie|no|not|don t|wylacz\\w*|disable\\w*|block\\w*|blok\\w*|zablok\\w*) (?:(?:${MAY}) ){0,3}(?:za)?(?:indeksow\\w*|indeksuj\\w*|indexed|indexing|index(?=$| (?:it|this|the|our|my|site|website|pages?)(?![a-z])))`,
  );
const LEAVES_OUT = [
  NO_INDEX,
  words(`(?:niewidoczn|ukry[tj]|niedostepn|schowan|zablokowan|wykluczon|hidden|invisible|excluded|blocked|unlisted)\\w* (?:(?:${JOINS}|wszystkich|${SHOWS}) ){0,5}(?:${ENGINES})`),
  words(`(?:keep|kept|leave) (?:\\w+ ){0,4}?(?:out of|off|away from) (?:(?:${JOINS}|${SHOWS}) ){0,4}(?:${ENGINES})|hide (?:\\w+ ){0,4}?from (?:the )?(?:${ENGINES})|(?:block|zablok\\w*) (?:(?:the|all|dostep|wszystkie|dla) ){0,2}(?:search engines|google|bing|wyszukiwarki|wyszukiwarek|wyszukiwarkom)`),
  words(`(?:nie|not|never|cannot|don t|shouldn t|can t|mustn t) (?:(?:${JOINS}) ){0,6}(?:${SHOWS}) (?:(?:${JOINS}|${SHOWS}) ){0,6}(?:${ENGINES})|(?:nie|not|never) (?:(?:${MAY}) ){0,3}(?:w|in|on) (?:${ENGINES})|` +
      `(?:zeby|aby) (?:\\w+ ){0,3}?nie (?:byl[aoiy]) (?:\\w+ )?(?:w|na) (?:${ENGINES})|(?:nobody|no one|nikt) (?:${SHOULD}) (?:\\w+ ){0,5}?(?:${SHOWS}) (?:\\w+ ){0,5}?(?:${ENGINES})|` +
      `(?:nie chcemy|nie chce|not want|don t want|should not|must not) (?:(?:${JOINS}|zeby|aby) ){0,7}(?:byc|byla|bylo|byly|be|being) (?:w|in|on) (?:${ENGINES})`,
  ),
];
/** A refusal beside the search engines that no rule reads: it is asked about, never passed over. */
const MAY_LEAVE_OUT = words(
  `(?:nie|not|never|nobody|no one|nikt|cannot|[a-z]{2,6}n t|hide|hidden) (?:\\w+ ){0,8}?(?:${SHOWS}|search|szuka\\w*) (?:\\w+ ){0,8}?(?:search engines?|google|bing|wyszukiwar(?:ek|kach|kami|kom))`,
);
/** Praise, and what stands in more than one place. */
const NOT_LEFT_OUT = words("nie tylko|not only|not just|dobrze|well");
/** How it is today: a client who is not found complains of it. */
const TODAY = words(
  "jestesmy|nas|us|we are|we re|we (?:do not|don t|can t|cannot)|nie jest|isn t|is not|are not|aren t|does not|doesn t|nie (?:pojawia(?:ja|my)?|wyswietla(?:ja|my)?|pokazuj(?:e|a|emy)|widac|ma w)|current\\w*|obecn\\w*|dzis\\w*|today|teraz|now|yet|jeszcze",
);
const WISHED = words(
  "nie chcemy|nie chce|nie zycz\\w*|(?:do not|don t) want|nie powinn\\w*|nie moze|nie ma byc|nie maja byc|ma nie|should not|shouldn t|must not|mustn t|not to be|(?:is|are) not to|please|prosze|prosimy|" +
  `(?:zeby|aby) (?:\\w+ ){0,3}?nie|(?:nobody|no one|nikt) (?:${SHOULD})`);
/** A state in the present tense or the past: a complaint, or a wish in the words of one. */
const STATED = words(
  "(?:jest|sa|jestesmy|is|are|re|isn t|aren t|was|were|got|zostal[aoiy]?|(?:has|have) been) (?:(?:[a-z]+ly|[a-z]+ie|still|now|wciaz|not) ){0,2}" +
    "(?:(?:niewidoczn|ukry[tj]|niedostepn|schowan|zablokowan|wykluczon|usuniet|hidden|invisible|excluded|blocked|unlisted|removed|widoczn)\\w*|kept (?:out|off|away)|visible|found|listed|indexed)|" +
    "does not|doesn t|cannot|can t|nie (?:mozna|da sie|ma (?!byc)(?:\\w+ )?w)|(?:nobody|no one|nikt) (?:nie )?(?:can|moze)",
);
/** "Nobody finds anything in our search engine": the search of the site, and no search engine that lists it. */
const OWN_ENGINE = words("(?:our|own|shop|store|the (?:shop|store|site|website) s) search engine|search engine (?:(?:that |which )?we have|(?:of|on|in) (?:the |our |this )?(?:shop|store|site|website|page))");
/** The search of the site itself. */
const SITE_SEARCH = words("wyszukiwarka|search box|site search");
const BECAUSE = words("because|since|as|bo|poniewaz|gdyz");
const OUTSIDE_SEARCH = words("search engines|google|bing|wyszukiwarek|wyszukiwarkach|wyszukiwarkami|wyszukiwarkom");
const BESIDE_SEARCH = everywhere(
  `${ENGINES}|${SHOWS}|${JOINS}|${MAY}|noindex\\w*|(?:za)?indeks\\w*|(?:niewidoczn|ukry[tj]|niedostepn|schowan|zablokowan|zablok|wykluczon|wylacz|blok|hidden|invisible|excluded|blocked|unlisted)\\w*|` +
    "disable|block|keep|kept|leave|hide|out|off|away|robots|txt|meta|byla|byly|want|nie|never|don t|shouldn t|can t|mustn t|tag|entirely|completely|calkowicie|wszystkich|ani|nor|either|inn\\w*|able",
);

/** "Do not block search engines", "Strona nie może być zablokowana dla wyszukiwarek": the refusal of a refusal leaves nothing out. */
const NOT_HIDDEN = everywhere(
  `(?:nie|not|never|cannot|[a-z]{2,6}n t) (?:(?:${MAY}|must|should|can|will|please|the|our|it|site|website|strona|strony|jest|sa|byla|byly|trzeba|wolno|(?:, )?(?:zeby|aby|that)) ){0,6}` +
    "(?:block|disabl|hide|hidden|exclud|zablok|blok|wylacz|ukry|wyklucz|niewidoczn|niedostepn|invisible|unlisted)\\w*",
);
const NAMES_ENGINE = words(ENGINES);
/** The site's own search and sign-in: a page of the site, not the search engines and not the whole site. */
const OWN_PAGE = words(
  "(?:site|internal|on ?site|website) search|search pages?|search results? pages?|wyszukiwarka(?! (?:google|bing))|(?:log ?in|sign ?in|account|results?) pages?|stron\\w* (?:logowania|wyszukiwania|wynikow|konta)|" +
    "(?<!(?:in|from|of|on|google|bing|engines?) (?:(?:the|any|all|its|google) )?)search results?(?! (?:of|in|on|from) )|(?<!(?:w|we|z|ze|google) )wynik\\w* wyszukiwani\\w*(?! (?:google|w ))",
);
const REFUSES = everywhere(
  "nikt(?: \\w+)? nie|nie|not|never|no|cannot|[a-z]{2,6}n t|without|bez|nobody|nikt|noindex\\w*|(?:block|disabl|hide|hidden|exclud|zablok|blok|wylacz|ukry|wyklucz|niewidoczn|niedostepn|invisible|unlisted)\\w*|out|off|away",
);
const MAX_PLAIN_WORDS = 12;
/** Whether a wording keeps the search engines away in short words with one refusal in them: any other may mean the opposite, and nobody would see the mistake. */
export function leavesOutPlainly(source: string): boolean {
  const text = wordsOf(source);
  return (text.match(REFUSES) ?? []).length === 1 && text.split(" ").length <= MAX_PLAIN_WORDS;
}

const searchWords = (source: string, plain = NOT_HIDDEN): string => squeezed(clausesOf(source.replace(/['’]/g, " ")).replace(GOOGLE_PRODUCTS, " ").replace(plain, " ").replaceAll(",", " "));
const besideSearch = (text: string): string => besideDoor(squeezed(text.replace(BESIDE_SEARCH, " ")));
/**
 * Whether search engines are to leave out the whole site or only what is named; "maybe" for a wording that may as well say how it is
 * today ("The site is hidden in Google"), and undefined when it says nothing of that.
 */
export function leftOutOfSearch(source: string): "site" | "part" | "maybe" | undefined {
  const text = searchWords(source);
  const leavesOut = LEAVES_OUT.some((pattern) => pattern.test(text));
  if ((!leavesOut && !MAY_LEAVE_OUT.test(text)) || NOT_LEFT_OUT.test(text)) return undefined;
  if (OWN_ENGINE.test(text) && !OUTSIDE_SEARCH.test(text) && !NO_INDEX.test(text)) return undefined;
  // "A product search, because nobody finds them in Google" asks for the search and says why.
  if (!leavesOut && namesOwnSearch(source) && BECAUSE.test(text)) return undefined;
  if (TODAY.test(text) && !WISHED.test(text)) return undefined;
  if (!NO_INDEX.test(text) && SITE_SEARCH.test(text) && !OUTSIDE_SEARCH.test(text)) return undefined;
  if (!leavesOut || STATED.test(text)) return "maybe";
  return !OWN_PAGE.test(text) && besideSearch(text) === "" ? "site" : "part";
}
export const refusesIndexing = (source: string): boolean => leftOutOfSearch(source) === "site";
/** "We do not want the site to be hidden from Google": the site stays listed, and the wish is no page and no search. */
export const asksToBeListed = (source: string): boolean => {
  const text = searchWords(source);
  return text !== searchWords(source, GOOGLE_PRODUCTS) && NAMES_ENGINE.test(text) && leftOutOfSearch(source) === undefined && !OWN_PAGE.test(text) && besideSearch(text) === "";
};
/** Whether a wording speaks of the search engines and names nothing on the site beside them. */
export const isAboutSearchOnly = (source: string): boolean => refusesIndexing(source) || asksToBeListed(source) || (leftOutOfSearch(source) === "maybe" && !WEB_THING.test(besideSearch(searchWords(source))));

const OWN_SEARCH = words("search(?! (?:engines?|results?(?! pages?)|console))|wyszukiwarka|wyszukiwani\\w*|szukaj|szukani\\w*");
/** Whether the wording asks for a search on the site beside what it says about the search engines. */
export const namesOwnSearch = (source: string): boolean => OWN_SEARCH.test(wordsOf(source));
const SITE_WORD = words("(?:web ?)?sites?|websites?|webpage|web|online|everything|stron\\w*|witryn\\w*|serwis\\w*|portal\\w*|platform\\w*|intranet\\w*|extranet\\w*|ekstranet\\w*");
/** Whether a sentence speaks of a site at all: "The club is for members only" is about the club. */
export const namesSite = (source: string): boolean => SITE_WORD.test(wordsOf(source));

/** Whether the wording says who may see something, or that search engines may not: then its refusal is no refused page. */
export const saysWhoMaySee = (source: string): boolean => accessOf(source)?.sure === true || leftOutOfSearch(source) !== undefined;
