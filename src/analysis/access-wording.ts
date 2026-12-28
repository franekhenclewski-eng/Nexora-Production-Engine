/**
 * The words with which a client says who may see a site or a part of it, and that search engines are to leave it out. A wording is
 * read, doubtful or not concerned: a doubtful one is asked about and closes nothing (src/analysis/access.ts).
 *
 * Every expression runs over a text of words with one space between them (wordsOf), and each repetition in it has a limit.
 */
import { isOfferForAll } from "../knowledge/offers.js";
import { namesServerFeature } from "../knowledge/server-features.js";
import { normalizeText, withoutRefusals } from "../knowledge/text.js";
import type { Capability, PageAccess } from "../types.js";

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
  /** Whether it leaves something open that nobody can tell from the rest yet ("Everything except the home page is for members only"). */
  excepting?: true;
  /** Whether its words close something that need not be on the site, such as the client's house: it is asked about wherever it stands. */
  elsewhere?: true;
  /** Whether it may only be a name ("Private prices", "Hidden pages of the town"): that part stays closed while the client is asked. */
  mayBeName?: true;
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

/** A house that a client may be, or run. */
const HOUSE = "clubs?|klub(?:u|y|ow|ie|owi|em)?|offices?|biur(?:o|a|em|ze|u)|schools?|szkol(?:a|y|e|o|ach|om)?|przedszkol[aeui]|hospitals?|szpital(?:a|u|e|i)?|associations?|stowarzyszeni[aeu]|fundacj[aie]";
/** "Only for club members", "for the office staff only": the house says whose people they are. In "a club, members only" and "a club members only" it may be the club. */
const HOUSE_OF_PEOPLE = new RegExp(
  `(?<=^(?:(?:the|our) )?|^(?!private |closed |an? )[a-z]+ |(?<![a-z0-9])(?:for|by|to|only|exclusively|strictly) (?:(?!an? )[a-z]+ ){0,3}?)(?:clubs?|offices?|schools?|hospitals?|associations?) (?=(?:${GROUP})(?![a-z0-9]))`,
  "g",
);
/** People, a class, a group or a family by a word that names them. */
const KIN =
  "child|children|kids?|bab(?:y|ies)|toddlers?|sons?|daughters?|twins?|grand(?:son|daughter|child|children|kids)s?|wi(?:fe|ves)|husbands?|brothers?|sisters?|mum|mom|dad|classes|class|groups?|committees?|councils?|team|" +
  "dziec\\w*|syn(?:a|ow|owi|em|kow|ka)?|cor(?:ka|ki|ek|ke|eczk\\w*)|blizni\\w*|wnu(?:k|cz)\\w*|zon[ay]|mez(?:a|ow)|brata|braci|siostr\\w*|mamy|taty|klas\\w*|grup\\w*|komitet\\w*|rad[ay]|maluch\\w*|niemowl\\w*";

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

const SITE_PART = "site|stron\\w*|witryn\\w*|galeri\\w*|album\\w*|dokument\\w*|sekcj\\w*|podstron\\w*|cennik\\w*|stref\\w*|forum|materialy|zdjecia|pliki|protokol\\w*|portal\\w*|calosc";
/** Where somebody types the password: a door that stays closed "until" then has no end. */
const TYPES_KEY_EN =
  "(?:\\w+ ){0,3}?(?:enter|enters|type|types|give|gives|provide|provides|know|knows) (?:\\w+ ){0,2}?(?:password|passcode|code|pin)|(?:the |a )?(?:password|passcode|code|pin) (?:from (?:\\w+ ){1,3}?)?(?:is|has been) (?:entered|typed|given|provided)";
const TYPES_KEY_PL = "(?:podania|wpisania|wprowadzenia) (?:\\w+ )?(?:hasla|kodu|pinu)";
/** A password, a PIN or a code that opens something. */
const KEY = words(
  "(?:password|pin|code) protect(?:ed|s)?|protected (?:by|with) (?:an? |the )?(?:pin|code)|na (?:kod|pin)|passcode|pin code|access codes?|(?:with|behind|by|for) (?:\\w+ ){0,2}?password|" +
    "(?:codes?|password) from (?:the |your |an )?invitation|(?:kod\\w*|hasl\\w*) z zaproszeni\\w*|zabezpiecz\\w* (?:\\w+ ){0,3}?haslem|" +
    "password (?:for|to (?:see|view|open|enter|access)|needed|required|only|protection)|(?:requires?|needs?|knows?|knowing|enter\\w*|has|have) (?:a |the )?password|" +
    "(?:chronion|zabezpieczon)\\w* (?:haslem|kodem)|(?:z|za) haslem|(?:dostep\\w*|wejsci\\w*|otwieran\\w*|widoczn\\w*|logowani\\w*) (?:\\w+ ){0,2}?(?:haslem|na haslo|po hasle|kodem)|" +
    `(?:${SITE_PART}) (?:\\w+ ){0,2}?(?:na haslo|po hasle|pod haslem(?=$| (?:tylko )?dla ))|po (?:podaniu|wpisaniu) hasla|(?:${HELD}|wynik\\w*|list[aey]) (?:\\w+ ){0,6}?na haslo(?! (?:reklamow|przewodni|roku))|` +
    "haslo (?:dla (?:(?:wszystkich|kazde(?:go|j)|naszych|calej) ){0,2}(?:gosc\\w*|rodzin\\w*|klient\\w*|rodzic\\w*|uczestnik\\w*)|dostepu|do (?:strony|galerii|witryny))|kod(?:em)? dostepu|kodu dostepu|pinem",
);
const SHUT_NOW =
  "hidden|locked|closed|blocked|invisible|inaccessible|unavailable|private|not (?:be )?(?:visible|accessible|available|shown|open|public)|zamkniet\\w*|ukryt\\w*|niewidoczn\\w*|niedostepn\\w*|zablokowan\\w*|schowan\\w*|" +
  "nie (?:(?:jest|sa|bedzie|beda) )?(?:widoczn|dostepn|otwart)\\w*";
const UNTIL_KEY = `(?:until (?:${TYPES_KEY_EN})|do (?:czasu|momentu) ${TYPES_KEY_PL})`;
/** "Gallery closed until the PIN is entered", in one clause: a code that only confirms, collects or pays something closes nothing. */
const SHUT_UNTIL_KEY = words(`(?:${SHUT_NOW}) (?:\\w+ ){0,5}?${UNTIL_KEY}|${UNTIL_KEY} (?:, )?(?:\\w+ ){0,5}?(?:${SHUT_NOW})`);
const KEY_AND_WHENCE = everywhere(`${UNTIL_KEY}(?: (?:from|z|ze) (?:the |your |an? )?(?:e |text |wiadomosci (?:e )?)?\\w+)?`);
/** Codes that open no page. */
const CODE_OF_SOMETHING_ELSE = words("blik|(?:kod\\w*|pinu) (?:odbioru|pocztow\\w*|promo\\w*|rabat\\w*)|(?:postal|post|zip|promo\\w*|delivery|pick ?up|collection|tracking) codes?|postcodes?");
/** A code that is sent to whoever asks for it, or read off a picture: it says that somebody is a person, and not who it is. */
const CODE_BY_MESSAGE = words(
  "codes? (?:from|in|sent (?:by|in)) (?:the |your |an? )?(?:sms|text(?: message)?|e ?mails?|messages?|picture|image|captcha|app|authenticator)|(?:sms|text|e ?mail|captcha|verification|confirmation|one time) (?:pass)?codes?|captcha|" +
    "kod\\w* (?:z|ze|w) (?:sms\\w*|e ?mail\\w*|mail\\w*|wiadomosci|obrazk\\w*|aplikacji)|kod\\w* (?:sms|weryfikacyjn\\w*|potwierdzaj\\w*|jednorazow\\w*)",
);
/** What everybody does on a site: such a code keeps nobody out of it. */
const FOR_EVERY_VISITOR = words(
  "chats?|czat\\w*|uploads?|uploading|forms?|formularz\\w*|bookings?|reservations?|rezerwacj\\w*|appointments?|visits?|wizyt\\w*|calendars?|kalendarz\\w*|orders?|ordering|zamowieni\\w*|zamawiani\\w*|checkout|cart|basket|koszyk\\w*|shop|store|sklep\\w*|" +
    "payments?|platnosc\\w*|sign ?ups?|registration|rejestracj\\w*|zapis\\w*|newsletter\\w*|contact|kontakt\\w*|comments?|komentarz\\w*|reviews?|opini\\w*|vot(?:e|es|ing)|glosowan\\w*|surveys?|ankiet\\w*",
);
/** The photo or the document that the visitor sends or orders himself: he does not come to see it. */
const SENT_BY_VISITOR = everywhere(
  `(?:uploads?|uploading|sending|submission|submitting|orders?|ordering|wysylani\\w*|przesylani\\w*|wgrywani\\w*|zamowieni\\w*|zamawiani\\w*) (?:(?:of|the|a|your|own|for|na|do|swoich|wlasnych|online|photo|prints?|copies|odbit\\w*|wydruk\\w*|z|ze|from) ){0,5}(?:${HELD})|` +
    `(?:photo|picture|document|file|video) (?:uploads?|submission|prints?)`,
);
/** "Gallery with a PIN"; a map has pins of another kind. */
const PIN = words("(?:with|by|behind|using) (?:an? |the |one )?pins?(?! codes?)|z pinem");
const PIN_ON_MAP = words("maps?|map[aeyi]|badges?|przypink\\w*");
const MAP_WITH_PIN = everywhere("(?:maps?|map[aeyi]) (?:\\w+ ){0,3}?(?:(?:with|z) (?:an? |the |one )?pin(?:s|em|ami)?)(?! codes?)");
/** The word that an offer gives away ("Free coffee with the password …"): the offer itself is read by isOfferForAll. */
const OFFER_KEY = words("(?:na haslo|(?:with|for) (?:the |a )?password) (?!(?:for|only|to|from|protect\\w*|dla|tylko|z|od|do)(?![a-z0-9]))\\w+");
/** The postal codes of India are called PIN codes. */
const POSTAL_PIN = words("pin ?codes? \\d{6}");
const POSTAL_PLACE = words("areas?|deliver\\w*|dostaw\\w*|shipping|ships?|address(?:es)?|offices?|branch(?:es)?|city|districts?|regions?|locations?");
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
    "(?:reset\\w*|odzyskiwani\\w*|zmian\\w*|przypomn\\w*|przypomin\\w*) hasl\\w*|(?:no|without|without an?|without any|no need for|no need for a|bez|bez koniecznosci podawania) (?:(?:log ?ins?|sign ?ins?|accounts?|registration|logowania|konta|kont|rejestracji) (?:and|or|i|ani|lub|oraz) )?(?:(?:no|without|bez) )?(?:passwords?|hasla|hasel|kodu dostepu)",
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
/** A door for some time only: what is published afterwards is open. "Hidden until login" and "Locked until they enter the password" have no end. */
const FOR_NOW = words(
  `until(?! (?:(?:\\w+ ){0,3}?(?:log|logs|logged|login|sign|signs|signed|signing|logging)|${TYPES_KEY_EN})(?![a-z]))|till|while (?:we|it|the site) (?:build|is being built|are building)|(?:during|under) construction|preview of|(?:then|afterwards|later) (?:open|public)|` +
    `for now|temporar\\w*|w budowie|(?:podczas|w trakcie|na czas) (?:budowy|prac|tworzenia)|do (?:(?:czasu|momentu)(?! (?:(?:za)?logowania|${TYPES_KEY_PL}))|otwarcia|startu|premiery|uruchomienia|publikacji|konca)|do \\d{1,2} (?:${MONTH})\\w*|` +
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
  `(?:sees?|views?|opens?|access to|widzi|widza|widziec|zobacz\\w*|oglada\\w*|(?:ma|maja) dostep do) (?:${ONLY}) (?:(?:the|of|${HELD}) ){0,4}(?:their|his|her|its|swoj\\w*|wlasn\\w*)|` +
    `(?:${ONLY}) (?:see|sees|view|open|access) (?:(?:the|of|${HELD}) ){0,4}(?:their|his|her|its)`,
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
    "do (?:czasu|momentu) (?:za)?logowania|wymaga\\w* (?:logowania|zalogowania|konta)|(?:po|za) (?:za)?logowani(?:u|em)|(?:za)?log(?:owac|uj\\w*)(?: sie)? (?:\\w+ )?(?:zeby|aby|by) (?:\\w+ )?(?:zobaczyc|widziec|obejrzec|przeczytac|pobrac|wejsc|otworzyc)",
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
/** A chat on every page is open to everybody, so one for some people only has a door of its own. */
const CHAT = words("chats?|czat\\w*");
const REGISTERED = "registered|zarejestrowan\\w*";
const CHAT_FOR_LOGGED_IN = words(
  `(?:chats?|czat\\w*) (?:\\w+ ){0,3}?(?:for|dla) (?:\\w+ ){0,2}?(?:(?:logged|signed) in|zalogowan\\w*|(?:${REGISTERED})(?=$| (?:\\w+ )?(?:users?|members?|clients?|customers?|patients?|students?|visitors?|only|uzytkownik\\w*|czlonk\\w*|klient\\w*|pacjent\\w*|uczni\\w*|student\\w*|tylko)(?![a-z])))`,
);
/** "Registered nurses" are no users of the site, or are: the chat stays open and is asked about. */
const CHAT_FOR_REGISTERED = words(`(?:chats?|czat\\w*) (?:\\w+ ){0,3}?(?:for|dla) (?:\\w+ ){0,2}?(?:${REGISTERED})`);
/** The other people for whom the same chat is: then it is for everybody. */
const CHAT_FOR_OTHERS = words(
  `unregistered|niezarejestrowan\\w*|niezalogowan\\w*|(?:not|nie|(?:logged|signed) out)(?= (?:logged|signed|${REGISTERED}|zalogowan\\w*)|$)|(?<!(?:in|${REGISTERED}|zalogowan\\w{0,4}) )(?:guests?|visitors?|gosc\\w*)|anonymous|` +
    `every(?:one|body)|anyone|anybody|others?|else|innych|pozostalych|new|nowych|also|too|as well|takze|rowniez|tez|(?:all|wszystk\\w*)(?! (?:\\w+ )?(?:logged|signed|${REGISTERED}|zalogowan\\w*))`,
);
/** It may be a talk between two people, so it is only asked about. */
const PRIVATE_CHAT = words("(?:private|closed|secret|confidential|prywatn\\w*|zamkniet\\w*|poufn\\w*) (?:\\w+ )?(?:chats?|czat\\w*)|czat\\w* (?:prywatn\\w*|zamkniet\\w*|poufn\\w*)|(?:chats?|czat\\w*) (?:with|z) (?:an? )?(?:log ?in|logowaniem)");
/** What only a site does, although no page holds it. */
const SITE_FUNCTION = words("quiz\\w*|polls?|online surveys?|ankiet\\w*|sondaz\\w*|vote|calculators?|kalkulator\\w*");
/** "Quiz for everybody, prizes for members only": whatever is limited there, the function is not. "For all members" says whose it is. */
const FOR_EVERYBODY = words(`(?:for|to|dla) (?:every(?:one|body)|any(?:one|body)|(?:all|wszystkich)(?! (?:\\w+ ){0,2}?${GROUP}))`);
/** With a login and without one. */
const LOGIN_OR_NOT = words(
  `(?:before|without|przed|bez) (?:and|or|i|oraz|lub) (?:after|with|po|z)|(?:after|with|po|z) (?:\\w+ )?(?:and|or|i|oraz|lub) (?:before|without|przed|bez)|also|as well|too|takze|rowniez|tez|` +
    `(?:no|without|before|bez|przed) (?:a |an |any )?(?:${LOG_IN}|logowani\\w*|zalogowani\\w*)`,
);
const FORUM = everywhere("forum\\w*");
/** "Live chat with our staff only during office hours" names who answers and when, and not who may ask. "With a doctor, for patients only" does. */
const ANSWERED_BY = words(`(?:with|z|ze) (?:(?!for |dla )\\w+ ){0,3}?${GROUP} (?:${ONLY})(?= (?!(?:for|dla|to|by)(?![a-z]))[a-z])`);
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

const OCCASION = "wedding|slub\\w*|wesel\\w*|jubilee|jubileusz\\w*|birthday|urodzin\\w*|party|anniversary|baptism|chrzcin\\w*|chrzest|chrztu|komuni\\w*|funeral|memorial";
/** What a clause names although besideDoor leaves nothing of it: "Voting on projects, party for residents only". */
const NAMES_OCCASION = words(`${OCCASION}|entry|entrance|admission|wstep\\w*|wejsci\\w*`);
/** Whose or what a hidden page is, so that the page itself is meant. */
const OF_SOMEBODY = `${GROUP}|${KIN}|${OCCASION}|${HELD}|${SITE_NAME}|${HOUSE}`;
/** What a guide shows, and where: a hidden gallery of anything else is one that somebody hides. */
const GUIDE_SUBJECT =
  "towns?|city|cities|villages?|regions?|country|world|europe|poland|warsaw|krakow|london|paris|history|past|art|nature|architecture|war|museums?|mountains?|forests?|sea|rivers?|" +
  "miast\\w*|wsi|region\\w*|kraj\\w*|swiat\\w*|europy|polski|histori\\w*|sztuk\\w*|przyrod\\w*|architektur\\w*|wojn\\w*|muze\\w*|gor|lasu|morza|krakow\\w*|warszaw\\w*|gdansk\\w*|wroclaw\\w*|poznani\\w*|lodzi";
const TO_SUBJECT = `(?:(?!(?:${OF_SOMEBODY}|from|in|at|and|with|z|ze|w|we|na|i|oraz|dla)(?![a-z0-9]))\\w+ ){0,2}?(?:${GUIDE_SUBJECT})`;
/**
 * "Private" beside prices or clients is often the opposite of public health care or of trade, and "hidden" the word of a guide ("Hidden
 * pages of the town"): such a part is closed and asked about. Whatever else is hidden is no name, above all pictures of people.
 */
const MAY_BE_NAME = everywhere(
  "private (?:clients?|customers?) (?:sites?|websites?|pages?|section|prices?|price lists?)|private (?:prices?|price lists?|section)|prywatn\\w* (?:cennik\\w*|sekcj\\w*)|(?:cennik|sekcja) prywatn[ay]|" +
    `(?:hidden|secret) (?:\\w+ )?pages of (?!(?:(?:the|our|a|an|my|your) ){0,2}(?:${OF_SOMEBODY})(?![a-z0-9]))\\w+|(?:hidden|secret) (?:\\w+ )?(?:site|website|page|galler(?:y|ies)|albums?|section|photos) of ${TO_SUBJECT}|` +
    `(?:ukryt|tajn)\\w* stron\\w* (?!(?:(?:nasz|moj|tej|cal)\\w* ){0,2}(?:dla|z|ze|na|do|w|we|i|oraz|tylko|wylacznie|przed|od|za|bez|po|pod|ktor\\w*|hurtow\\w*|klienck\\w*|internetow\\w*|${OF_SOMEBODY})(?![a-z0-9]))[a-z]+|` +
    `(?:ukryt|tajn)\\w* (?:podstron|galeri|album|sekcj|zdjeci)\\w* ${TO_SUBJECT}`,
);
/** Says for whom it is, or what a page or a section holds that no name has in it: then it is a door, and no name. */
const FOR_PEOPLE = words(`(?:for|dla) (?:\\w+ ){0,3}?(?:${GROUP}|${KIN})`);
const HOLDS_MORE = words(`(?:section|pages?|sekcj\\w*) (?:\\w+ ){0,4}?(?:${HELD}|order history|invoices?|historia zamowien|historie zamowien|faktur\\w*)`);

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
    `not (?:be )?(?:seen|visible|accessible|available|shown|open|viewed) (?:to|by|for) (?:\\w+ )?(?:${STRANGERS})|(?:do not|don t|never|not) (?:let|allow|show) (?:(?:\\w+ ){0,3}?|(?:(?!open )\\w+ ){1,9}?to )(?:${STRANGERS})|hide (?:\\w+ ){1,4}?from (?:\\w+ )?(?:${STRANGERS})|` +
    "(?:do not|don t|never) make (?:\\w+ ){0,3}?public|nie (?:udostepnia|pokazywa|publikowa)\\w* (?:\\w+ ){0,3}?publicznie|nie upubliczniac|" +
    `nie(?:dostepn|widoczn)\\w* (?:\\w+ )?(?:dla|przez) (?:\\w+ )?(?:${STRANGERS})|z zewnatrz (?:\\w+ )?niedostepn\\w*|nie (?:pokazywac|udostepniac) (?:\\w+ ){0,3}?(?:${STRANGERS})|` +
    `nie (?:ma|maja|moze|moga|powin\\w*) (?:\\w+ ){0,2}?(?:widziec|zobaczyc|ogladac|przegladac|czytac|wejsc) (?:\\w+ ){0,3}?(?:${STRANGERS})|` +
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
  "postronn\\w*|niepowolan\\w*|outsiders|unauthori[sz]ed|allow|let|show|shown|until|enters|types?|typed|entered|czasu|momentu|wprowadz\\w*|hasle|loguj\\w*|every|each|kazd\\w*|pod";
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

/** The house itself, and not whose people somebody is ("members of the club"). */
const A_HOUSE = `(?<!(?:${GROUP}) (?:\\w+ ){0,3})(?:${HOUSE})`;
const NAMES_HOUSE = words(A_HOUSE);
/** What limits the entry to the house, and not to its site: "Website of a club for members only", "Strona klubu, wstęp tylko dla członków". */
const HOUSE_ONLY = words(
  `${A_HOUSE} (?:\\w+(?:ego|ej) ){0,2}(?:${ONLY}|(?:for|to|dla) (?:\\w+ ){0,2}?${GROUP} (?:${ONLY})|${GROUP} only)|${GROUP} only (?:\\w+ )?(?:${HOUSE})|` +
    `(?:entry|entrance|admission|wstep\\w*|wejsci\\w*)(?! (?:to|on|into|na|do) (?:\\w+ ){0,3}?(?:${SITE_NAME}))`,
);

/** The house behind the name of its site: "of our tennis club", "naszego klubu". */
const OF_HOUSE = `(?:(?:of|for) (?:(?:the|our|an?) )?(?:(?!(?:${ONLY}|private)(?![a-z]))\\w+ ){0,2}?|(?:nasz\\w* )?)(?:${HOUSE})`;
/** For whom it is, right behind what it belongs to. A comma may stand there, but nothing else that is named ("Portal of the club, the gym only for members"). */
const RIGHT_BEHIND = `(?: \\w+(?:ego|ej)){0,2}(?: (?:is|jest))?(?: ,)?(?: (?:${OPEN_TO})){0,2} (?:${ONLY}|(?:for|to|dla) (?:\\w+ ){0,2}?${GROUP} (?:${ONLY})|${GROUP} only)`;
/** The site itself is called private, a portal or open to some people only: nobody says so of the house that it belongs to. Read over clauses. */
const SITE_ITSELF = words(
  `(?:(?:closed|private|zamkniet\\w*|prywatn\\w*) (?:internetow\\w* )?(?:${SITE_NAME})|(?:strona|witryna|serwis|portal|platforma) (?:internetow[ay] )?(?:zamkniet[ay]|prywatn[ay])|` +
    `portal\\w*|serwis\\w*|platform\\w*|(?:stron\\w*|witryn\\w*|serwis\\w*) internetow\\w*) ${OF_HOUSE}${RIGHT_BEHIND}|` +
    `(?:${SITE_NAME}) ${OF_HOUSE} (?:\\w+ego )?(?:(?:is|jest) )?(?:available|open|visible|accessible|dostepn[ay]|otwart[ay]|widoczn[ay]) (?:${ONLY})`,
);
const SAID_PUBLIC = words("(?<!(?:not|never|nie) )(?:public|publiczn\\w*)");
/** A club with a thing of the site in its name, read before the punctuation goes: "Photos: school play" and "Klub: filmy z obozu" are none. */
const HOUSE_WITH_THING = "(?:film|photo|video) (?:club|association|school)|(?:klub\\w*|stowarzyszeni\\w*|szkol[aey]?) (?:film|foto|wideo|video)[a-z]*(?:ow|cz|iczn)(?:y|a|e|ego|ej|emu|ym)";
const NAMES_HOUSE_WITH_THING = words(HOUSE_WITH_THING);
const HOUSES_WITH_THING = everywhere(HOUSE_WITH_THING);
/** Nothing less than the site: no house is described so. */
const ALL_OF_SITE = words(`(?:whole|entire|cal[aey]j?) (?:\\w+ )?(?:${SITE_NAME})`);
const EVERYTHING = words(`everything|wszystk\\w*|calosc|(?:whole|entire|cal[aey]j?) (?:\\w+ )?(?:${SITE_NAME})`);
/** A school is never for the parents or the teachers only, and no office for its staff: what is limited is the site. */
const SITE_FOR_ITS_PEOPLE = words(
  `(?:schools?|szkol(?:a|y|e)|przedszkol[aeu]|hospitals?|szpital[aeu]|offices?|biura) (?:(?:${SITE_NAME}) )?(?:${ONLY}|for|dla) (?:(?:for|dla|the|our|naszych|wszystkich) ){0,2}(?:parents|teachers|staff|employees|personnel|rodzic\\w*|nauczyciel\\w*|pracowni\\w*|personelu)`,
);
const ENTRY = words("entry|entrance|admission|wstep\\w*|wejsci\\w*");
/** "Hidden pages of our website" are a part of it. */
const PAGES_OF_SITE = words("strony (?:(?:nasz|t|cal)\\w* )?(?:witryn|serwis|portal|stron)\\w*");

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
const PASSWORD = words("passwords?|haslo|hasla|haslem");
/** "Not everybody should see the site", "Strona nie dla każdego". */
const NOT_FOR_ALL = words(
  `(?:not|nie) (?:every(?:one|body)|all|kazd\\w*|wszyscy) (?:\\w+ ){0,3}?(?:see|enter|widz\\w*|zobacz\\w*|wejsc)|(?:${SITE_NAME}) (?:(?:is|jest) )?(?:not|nie) (?:for|dla) (?:every(?:one|body)|all|kazdego|wszystkich)|(?:${SITE_NAME}) (?:\\w+ ){1,3}?(?:prywatn[ay]|private)$`,
);
/** "Only for" somebody, and nothing else: nobody says so of a public page. Age and sex are no door. */
const FOR_SOMEBODY_ONLY = /^(?:(?:access|entry|dostep|wstep|site|website|strona|is|jest|open|available|dostepn\w*) ){0,4}(?:only|exclusively|strictly|tylko|wylacznie|jedynie) (?:for|dla) (?!(?:all|every|wszystk|adult|doros|pelnolet|osob pelnolet|wom[ae]n|men|man|kobiet|mezczyzn|kids|child|dzieci|senior|order|zamowien|\d))[a-z]+(?: [a-z]+){0,2}$/;
/** Things of a site whose name may go on before the password: "Zdjęcia dzieci pod hasłem Kalina". */
const SHOWN_BY_NAME = "galeri\\w*|album\\w*|dokument\\w*|podstron\\w*|cennik\\w*|materialy|zdjecia|pliki|protokol\\w*|nagrania|wynik\\w*";
/** Such a thing for a named group: "pod hasłem" may bring in a motto, but in doubt what is shown to the parents stays closed. */
const PERHAPS_KEY_FOR_GROUP = words(`(?:${SHOWN_BY_NAME}) (?:\\w+ ){0,8}?pod haslem (?:\\w+ ){1,8}?dla (?:\\w+ ){0,2}?${GROUP}`);
/** One class or one group of children: "Galeria tylko dla klasy 3b". */
const ONE_CLASS = words(`(?:${ONLY}) (?:for|dla) (?:(?:the|our|naszej|calej) )?(?:class|group|klasy|grupy)|(?:for|dla) (?:(?:the|our|naszej|calej) )?(?:class|group|klasy|grupy) (?:\\w+ )?(?:${ONLY})`);
const NO_DOUBT = words(
  "wheelchair\\w*|disab\\w*|niepelnosprawn\\w*|private (?:messages?|area hire|art gallery|collection|lessons?|tuition)|prywatn\\w* (?:wiadomosc\\w*|galeri\\w* sztuki|kolekcj\\w*|lekcj\\w*)|" +
    "(?:schowek|drzwi|medycyn\\w*|audyt\\w*) wewnetrzn\\w*|internal (?:medicine|doors?|audits?)|closed (?:on|for|during)|zamkniet\\w* (?:w|we|od|do)|" +
    `nasze haslo|rabat na haslo|(?<!(?:${SITE_PART}) )(?<!(?:${SHOWN_BY_NAME})(?: \\w+){1,3} )pod haslem|krzyzow\\w*|hasl[oa] (?:reklamow\\w*|przewodni\\w*|dnia|kampanii|firmy|roku)|(?<!(?:passwords?|haslo) )(?:for|dla) (?:all|every\\w*|wszystkich)|` +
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
const PAGE_WORD = everywhere("pages?|podstron\\w*");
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

/** A chat, a vote, a quiz: whoever limits it speaks of the site. */
const isSiteFunction = (text: string): boolean => CHAT.test(text) || SITE_FUNCTION.test(text) || namesServerFeature(text);

/**
 * Whether a function is open to everybody although something beside it is limited: "Survey, a gift for clients only". The limit has to stand in
 * the clause of the function itself, or in one that names nothing else ("Voting, for members only"). `clauses`: the wording as clausesOf gives it.
 */
function isOpenFunction(clauses: string): boolean {
  if (!isSiteFunction(clauses)) return false;
  if (FOR_EVERYBODY.test(clauses) || ANSWERED_BY.test(clauses) || (!ONLY_FOR.test(clauses) && LOGIN_WORD.test(clauses) && LOGIN_OR_NOT.test(clauses))) return true;
  const limits = clauses.split(" , ").filter((clause) => ONLY_FOR.test(clause) || LOGGED_IN.test(clause) || LOGIN_DOOR.test(clause));
  return limits.length > 0 && !limits.some((clause) => isSiteFunction(clause) || (besideDoor(clause) === "" && !NAMES_OCCASION.test(clause)));
}

/** The site or a thing on it, which a password may open. */
const namesWhatOpens = (text: string): boolean => WEB_THING.test(text) || NAMES_SITE.test(text) || CHAT.test(text);

/** What the whole wording says before its punctuation and its refusals are taken out. */
interface Whole {
  /** That something is closed until somebody types a password. */
  untilKey: boolean;
  /** That the client's house has a thing of the site in its name. */
  namedByThing: boolean;
  /** That it is an offer for whoever says a word. */
  offer: boolean;
  /** That "only for" stands right behind the name of the site and its house, and nothing else is named between them. */
  siteItself: boolean;
  /** That a chat, a vote or a quiz in it is for everybody. */
  openFunction: boolean;
  /** That its password or code is for a door, a network or a discount. The value of a password names none ("on the password „red door”"). */
  otherKey: boolean;
  /** That it speaks of passwords without a door, or of a lesson. */
  aboutKeys: boolean;
}
/** `rest`: the text to tell the whole site from a part by, without what the wording refuses beside the door ("Not public, no shop"). */
function read(said: string, { untilKey, namedByThing, offer, siteItself, openFunction, otherKey, aboutKeys: speaksOfKeys }: Whole, rest = said): AccessWish | undefined {
  const text = settled(said);
  if (LOGGED_IN_OR_NOT.test(text) || SHOWN_ONLY.test(text) || (EDITS_ONLY.test(text) && !SEES.test(text))) return undefined;
  const beforeLaunch = BEFORE_LAUNCH.test(said);
  const goesOn = beforeLaunch && (ZONE.test(text) || ALSO_AFTER.test(text));
  if (beforeLaunch && !goesOn) return undefined;

  const beside = besideDoor(untilKey ? squeezed(settled(rest).replace(KEY_AND_WHENCE, " ")) : settled(rest));
  const besideLogin = text.replace(LOGIN_PLACE, " ").replace(NO_LOGIN, " ");
  const elsewhere = CLOSED_ELSEWHERE.test(text);
  const locked = LOCKED.test(said);
  const pin = PIN.test(text) && !PIN_ON_MAP.test(text);
  const forEverybody = (offer && OFFER_KEY.test(text)) || (POSTAL_PIN.test(text) && POSTAL_PLACE.test(text) && !HELD_THING.test(text) && !NAMES_SITE.test(text));
  const unsent = text.replace(SENT_BY_VISITOR, " ");
  const sentCode = CODE_BY_MESSAGE.test(text) && (unsent !== text || FOR_EVERY_VISITOR.test(text)) && !HELD_THING.test(unsent.replace(KEY_AND_WHENCE, " ").replace(PAGE_WORD, " "));
  const opensLater = untilKey && !sentCode && !CODE_OF_SOMETHING_ELSE.test(text);
  const named = pin || KEY.test(text.replace(MAP_WITH_PIN, " map "));
  const key = (locked && LOCKED_BY_KEY.test(said)) || (((named && !forEverybody) || (opensLater && namesWhatOpens(text.replace(KEY_AND_WHENCE, " ")))) && !otherKey && !(LOGIN.test(text.replace(NO_LOGIN, " ")) && !LOGIN_TO_SITE.test(text)));
  const loginDoor = LOGIN_DOOR.test(besideLogin) && !LOGIN_TO_ACT.test(besideLogin) && (beside === "" || HELD_THING.test(beside) || SHOWN_BY_LOGIN.test(beside) || CHAT.test(beside));
  const login = (locked && !key && LOCKED_BY_LOGIN.test(said)) || AFTER_LOGIN.test(text) || loginDoor || (LOGGED_IN.test(text) && SHOWN_TO.test(text)) || (CHAT_FOR_LOGGED_IN.test(text) && !CHAT_FOR_OTHERS.test(text));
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
    const doubt = (DOUBT.test(text) || ONLY_PEOPLE.test(text) || FOR_SOMEBODY_ONLY.test(text) || opensLater) && !NO_DOUBT.test(text) && !elsewhere && !otherKey && !forEverybody;
    const notForAll = NOT_FOR_ALL.test(text);
    const mayBeClosed = notForAll || PRIVATE_CHAT.test(text) || (CHAT_FOR_REGISTERED.test(text) && !CHAT_FOR_OTHERS.test(text)) || (LOGIN_WORD.test(text) ? (doubt && PASSWORD.test(text)) || (LOGIN_WORD.test(besideLogin) && (NAMES_SITE.test(besideLogin) || HELD_THING.test(besideLogin))) : doubt);
    const forGroup = HELD_THING.test(text) && !elsewhere && !otherKey && (ONE_CLASS.test(text) || (doubt && PERHAPS_KEY_FOR_GROUP.test(text) && !FOR_ALL.test(text)));
    return !linked && (shown || elsewhereZone || mayBeClosed || forGroup) ? { door: "guests", scope: "part", sure: forGroup, byRefusal: notForAll } : undefined;
  }
  const atThePlace = AT_THE_PLACE.test(text);
  // "Private client galleries" says whose galleries they are, "Client-only galleries" who may see them.
  const oneByOne = zone || login || network || ownOnly || internal || (!key && (only || byRefusal || !closed) && NAMES_ONE_BY_ONE.test(text));
  const door: Door = oneByOne ? "accounts" : "guests";
  // It may be the house that is not for everybody, or the name of something that everybody may see. A thing of the site is neither.
  const byOnly = only && !network && !ownOnly && !internal;
  const isHouse =
    !LOGGED_IN.test(text) && !siteItself && (HOUSE_ONLY.test(text) || (!NAMES_SITE.test(text) && NAMES_HOUSE.test(text))) &&
    !WEB_THING.test(namedByThing ? text.replace(HOUSES_WITH_THING, " ") : text) && !isSiteFunction(text) && !ALL_OF_SITE.test(text) && !(EXCEPT.test(text) && EVERYTHING.test(text)) &&
    !(NAMES_SITE.test(text) && !ENTRY.test(text) && SITE_FOR_ITS_PEOPLE.test(text));
  const isName = closed && !only && !LINK.test(text) && !FOR_PEOPLE.test(text) && !HOLDS_MORE.test(text) && !CLOSED.test(text.replace(MAY_BE_NAME, " "));
  const isOther = !key && !zone && !login && !byRefusal && (byOnly ? isHouse : isName);
  if (!locked && !atThePlace && !isOther && (REST_CLOSED.test(text) || (EXCEPT.test(text) && WHOLE.test(text) && !REST_OPEN.test(text)))) return { door, scope: "site", sure: true, byRefusal, excepting: true };

  const site = (beside === "" && !PAGES_OF_SITE.test(text)) || (!PART_OF_SITE.test(text) && ((zone && ZONE_IS_SITE.test(text)) || SITE_FIRST.test(text) || (CLOSED_SITE.test(text) && !WEB_THING.test(beside)) || (byOnly && siteItself && !WEB_THING.test(beside))));
  const forNow = FOR_NOW.test(text);
  const aboutKeys = key && !only && speaksOfKeys;
  // "Private website of an author" says whose it is, "Private website for our class" who may see it.
  const personal = closed && site && beside !== "" && !key && !only && !zone && !byRefusal && !login && !FOR_WHOM.test(text);
  // A door before one part costs a question, so it stays; the whole site is not shut for a mere description of the client.
  const mayBeName = isOther && !site && (!byOnly || (HELD_THING.test(text) && !NAMES_SITE.test(text) && !ENTRY.test(text) && !atThePlace));
  const signedIn = (login || LOGGED_IN.test(text)) && !openFunction;
  const plain = key || zone || (closed && !atThePlace) || site || locked || signedIn || HELD_THING.test(text) || ((WEB_THING.test(openFunction ? text.replace(FORUM, " ") : text) || (isSiteFunction(text) && !openFunction)) && !atThePlace);
  const sure = plain && !goesOn && !forNow && !aboutKeys && !personal && (!isOther || mayBeName);
  return { door, scope: site ? "site" : "part", sure, byRefusal, ...(forNow ? { forNow } : {}), ...(isOther && !mayBeName ? { elsewhere: true } : {}), ...(mayBeName ? { mayBeName } : {}) };
}

const ofPeople = (normal: string): string => normal.replace(HOUSE_OF_PEOPLE, "");

/** Who may see the site or a part of it, as far as the wording says so; undefined when it is about something else. */
export function accessOf(source: string): AccessWish | undefined {
  const normal = ofPeople(normalizeText(source));
  const clauses = clausesOf(normal);
  const bare = wordsOf(withoutKeyValues(source));
  const whole: Whole = {
    ...{ untilKey: SHUT_UNTIL_KEY.test(clauses), namedByThing: NAMES_HOUSE_WITH_THING.test(normal), offer: isOfferForAll(source) },
    ...{ siteItself: SITE_ITSELF.test(clauses) && !FOR_EVERYBODY.test(clauses) && !SAID_PUBLIC.test(clauses), openFunction: isOpenFunction(clauses) },
    ...{ otherKey: KEY_OF_SOMETHING_ELSE.test(bare), aboutKeys: ABOUT_KEYS.test(bare) || (LESSON.test(bare) && !HELD_THING.test(bare)) },
  };
  const text = squeezed(wordsOf(normal).replace(HIDDEN_FROM_SEARCH, " "));
  const said = squeezed(squeezed(clauses.replace(OPEN_DOOR, " ").replaceAll(",", " ")).replace(HIDDEN_FROM_SEARCH, " "));
  // One password needs no account. "No access without a login" asks for one.
  const noAccount = !LOCKED.test(text) && NO_ACCOUNT.test(text);
  const asGuests: Partial<AccessWish> = noAccount ? { door: "guests", noAccount } : {};
  if (said !== text) {
    // A door that is refused closes nothing, and what else the wording closes is not the whole site ("We don't want a login, members only" closes it).
    const other = read(said, whole);
    return other && { ...other, ...asGuests, sure: other.sure && (noAccount || other.scope === "part") };
  }
  const wanted = squeezed(wordsOf(ofPeople(withoutRefusals(source))).replace(HIDDEN_FROM_SEARCH, " "));
  const first = read(said, whole, wanted);
  if (first === undefined || CLOSED_AREA.test(said)) return first;
  // "Contact form, no intranet" refuses the closed door; "not public" is one.
  const found = first.byRefusal || wanted === said ? first : read(wanted, whole);
  if (found === undefined) return undefined;
  // "No accounts for clients, only for employees" limits what it refuses. "Only for employees, no newsletter" closes the site.
  const limitsRefusal = found.scope === "site" && !found.byRefusal && !noAccount && !said.startsWith(wanted) && !KEY.test(wanted) && !ZONE.test(wanted) && !namesSite(wanted);
  return { ...found, ...asGuests, sure: found.sure && !limitsRefusal };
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

/** The words that give a password or a code, in the text as the client wrote it. */
const KEY_WORD =
  /(?<![\p{L}\p{N}])(?:password|passcode|passphrase|(?:pin|access) code|(?<!(?:dress|zip|post|postal|source|qr|bar|area|country|discount|promo|booking)[ -])code|pin|has(?:ło|lo|łem|lem|ła|la|łu|lu|le)|haśle|kod(?:em|u|zie)?(?: pin)?|pin(?:em|u))(?: dost[ęe]pu)?(?![\p{L}\p{N}])/giu;
/** Of the text behind such a word only this much is read. */
const VALUE_WINDOW = 200;
/** "Password: …", "hasło to …", "the password is …": what follows is the value, or says of what kind the password is. */
const VALUE_LINK = /^\s*(?:[:=]|[-–—](?=\s)|(?:to|jest|is|will be|będzie|brzmi|brzmiąc\p{L}*)(?!\p{L}))\s*/iu;
/** "Hasło do galerii …", "password for the guests …", "hasłem rodzinnym …": a few plain words may stand before the value. */
const VALUE_ABOUT = /^\s+(?:(?:do|dla|for|to|of)(?:\s+\p{Ll}+){1,4}|(?:galeri|stron|witryn|dokument|zdję)\p{Ll}+|(?:wspóln|rodzinn|jedn)\p{L}*)(?=\s*[:=]|\s)/u;
const QUOTED_VALUE = /^\s*\(?\s*["„“”'‘’«][^"„“”'‘’«»]{1,80}["“”'’»](?:\s*\))?/u;
const CAPITAL = String.raw`\p{Lu}[\p{L}\p{N}'’-]*`;
const BRACKETED_VALUE = new RegExp(String.raw`^\s*\(\s*(${CAPITAL}|[^\s()]*\d[^\s()]*)\s*\)`, "u");
/** Behind a colon or "is" up to four words with a capital letter, elsewhere one: a second one, or "and" with one, makes it a name ("Rady Rodziców", "Anna i Tom"). */
const NO_MORE_NAMES = String.raw`(?!\s+(?:(?:i|and|oraz|&)\s+)?\p{Lu})`;
const SEVERAL_WORDS = new RegExp(String.raw`^\s*(${CAPITAL}(?:\s+(?:${CAPITAL}|\d{1,8})){0,3})${NO_MORE_NAMES}(?=\s|[,;.!?)]|$)`, "u");
const ONE_WORD = new RegExp(String.raw`^\s*(${CAPITAL})(?![\p{L}\p{N}'’-])(?:\s+\d{2,8}(?![\p{L}\p{N}]))?${NO_MORE_NAMES}`, "u");
const WITH_DIGITS = /^\s*((?:[^\s,;()]|[,;](?=\S)){0,40}\d(?:[^\s,;()]|[,;](?=\S)){0,40}?(?:[ -]\d{2,8}){0,4})(?=[.!?]?(?:[\s,;)]|$))/u;
/** A plain word that ends the clause. */
const LAST_WORD = /^\s*(\p{Ll}{3,40})(?=\s*(?:[,;.!?)]|$)|\s+(?:for|only|dla|tylko)(?!\p{L}))/u;
/** Says how a password is, whose it is or what is done with it, and not what it is: "hasło rodzinne", "na hasło redakcji", "password encryption". */
const DESCRIBES = /(?:[ngwtł]e|sk?ie|ckie|cze|ego|ej|ych|ich|ów|ji|ii|ym|im|ed|ing|[sct]ion|ment|ity)$/u;
/** Behind a capitalised word only such words go on after a password. Any other makes a phrase of it: "Oceny uczniów", "Floor plans". */
const GOES_ON =
  /^\s*(?:[^\s\p{L}]|$|(?:for|only|from|with|in|on|at|and|or|to|by|until|after|before|is|as|please|needed|required|dla|tylko|wyłącznie|z|ze|w|we|na|od|do|i|oraz|lub|po|przed|przy|jest|podane?|proszę)(?!\p{L}))/u;
/** "3b" is a class, and "2 grupy" counts something. */
const SHORT_NUMBER = /^\d{1,2}[a-z]?$/iu;
/** "8+ characters", "1500 PLN", "100%": it measures something. */
const MEASURE = /^\d[\d.,-]*(?:\+|%|(?=\s+(?:characters?|znak\p{L}*|digits?|cyfr\p{L}*|letters?|liter\p{L}*|pln|zł|eur|usd|m|km)(?![\p{L}\p{N}])))/iu;
const YEAR = /^(?:19|20)\d\d$/;
/** What such a word may be without being a value: a thing, a group or a place that the wish names, or how the password is. */
const NO_VALUE = new RegExp(
  `^(?:${GROUP}|${KIN}|${OCCASION}|${HOUSE}|${HELD}|${MAY_BE_HELD}|${SITE_NAME}|${GUIDE_SUBJECT}|` +
    "invoices?|contracts?|offers?|notes?|timetables?|library|courses?|lessons?|events?|trips?|memories|programme?|recipes?|exams?|tests?|homework|trainings?|accounts?|orders?|votes?|voting|quiz\\w*|chat|groups?|parish\\w*|estate|" +
    "faktur\\w*|umow\\w*|ofert\\w*|notatk\\w*|bibliotek\\w*|kurs\\w*|lekcj\\w*|wydarzen\\w*|wyciecz\\w*|wspomnien\\w*|pamiatk\\w*|ksieg\\w*|program\\w*|przepis\\w*|egzamin\\w*|zadani\\w*|trening\\w*|nuty|prob[ay]?|relacj\\w*|glosowan\\w*|czat\\w*|konkurs\\w*|" +
    "parafi\\w*|osiedl\\w*|gmin\\w*|spoldzielni\\w*|slubn\\w*|komunijn\\w*|przeds\\w*|weseln\\w*|" +
    "ssh|s?ftp|sql|protect\\w*|reset|field|system|access|sent|given|known|per|which|will|so|different|printed|set|chosen|unique|own|separate|optional|mandatory|temporary|permanent|simple|strong|later|instead|afterwards|manager|generator|" +
    "from|at|before|after|when|if|than|as|od|przed|przy|albo|kiedy|gdy|podan\\w*|wyslan\\w*|znan\\w*|osobn\\w*|inn\\w*|rozn\\w*|ustal\\w*|wybran\\w*|wydrukowan\\w*|jednakow\\w*|stal\\w*|prost\\w*|siln\\w*|potrzebn\\w*|koniecz\\w*|obowiazkow\\w*|opcjonaln\\w*|" +
    "recovery|security|encryption|hint|strength|sharing|wall|gate|screen|prompt|page|form|fields?|locks?|entry|secret|safe|regulamin\\w*|statut\\w*|harmonogram\\w*|kosztorys\\w*|tajemnic\\w*|" +
    "tymczasow\\w*|dowoln\\w*|wlasn\\w*|unikaln\\w*|pdf|qr|sms|e ?mail\\w*|blik|wi ?fi)$",
);
const FILLS = new RegExp(`^(?:${FILLER})$`);
/** What a lesson or a course is about: "Materials behind a password: Biology". */
const SUBJECT = new RegExp(
  "(?:olog(?:ia|ii|ie|y)|ograf(?:ia|ii|ie)|ography|onom(?:ia|ii|y)|[ts]yka|istics|omics|ematics)$|" +
    "^(?:chemi[aei]|fizyk[ai]|geometri[ai]|algebr[ay]|informatyk[ai]|literatur\\w*|filozofi[ai]|gramatyk[ai]|religi[ai]|etyk[ai]|wos|polski|angielski|niemiecki|francuski|hiszpanski|" +
    "chemistry|physics|maths?|algebra|geometry|computing|science|music|literature|philosophy|grammar|religion|ethics|english|polish|german|french|spanish|latin)$",
);
/** In capital letters alone a word is none that only fills the sentence: "access code ABY". */
const isNoValue = (word: string): boolean => NO_VALUE.test(wordsOf(word)) || SUBJECT.test(wordsOf(word)) || (!/^\p{Lu}{2,}$/u.test(word) && FILLS.test(wordsOf(word)));
/** The name of a family, a class or a house follows such a word: "na hasło dla rodziny Kowalskich". */
const NAMED_BY = new RegExp(`(?:^| )(?:${HOUSE}|${KIN}|${OCCASION}|famil(?:y|ies)|rodzin\\w*|parish|parafi\\w*|osiedl\\w*|gmin\\w*|firm\\w*|company|hotel\\w*)$`);

/** Whom a wording is for, or the way in: enough to know that what follows "na hasło" is no thing, unless a colon announces one. */
const WHO_OR_ENTRY = words(`${GROUP}|${KIN}|${OCCASION}|access|entry|dostep\\w*|wejsci\\w*|wstep\\w*`);
const SECURED = everywhere("secured?|locked|shared|single|separate|zabezpieczon\\w*");
/** Whether something of the wish is named, and not only its door: then what stands behind the password is no thing any more. */
const namesThing = (text: string): boolean => WEB_THING.test(text) || NAMES_SITE.test(text) || besideDoor(squeezed(text.replace(SECURED, " "))) !== "";
/** "The password", "the shared password": this one, and not a password of some kind. */
const THIS_ONE = /(?<!\p{L})the(?:\s+(?:shared|family|common|single|secret|same))?\s+$/iu;
/** "Festyn pod hasłem Razem" has a motto, "Galeria pod hasłem Kalina" a password. */
const MOTTO = /(?:^|\s)(\S+)\s+pod\s+$/iu;
/** Behind "pod hasłem" several words are a motto, in quotation marks ("Zima w mieście") or not ("Polska na rowerze"), unless they only say for whom it is. */
const SEVERAL_QUOTED = /^\s*["„“”'‘’«]\p{Lu}[^\s"„“”'‘’«»]*\s[^"„“”'‘’«»]*\p{L}/u;
const FIRST_WORD = /^\s*(\p{L}+)(?![\p{L}\p{N}])/u;
const ENDS_OR_FOR_WHOM = words(`^(?:(?:tylko|wylacznie|jedynie) .*|(?:dla) (?:\\w+ ){0,2}?(?:${GROUP}|${KIN}).*)$`);
function isMotto(after: string): boolean {
  if (SEVERAL_QUOTED.test(after)) return true;
  const first = FIRST_WORD.exec(after);
  if (first === null) return false;
  const rest = after.slice(first[0].length);
  return /^\s+[\p{L}\p{N}]/u.test(rest) && !ENDS_OR_FOR_WHOM.test(wordsOf(rest));
}
/** "Nasze hasło: jakość", "Hasło kampanii: Razem" */
const SLOGAN_BEFORE = /(?<!\p{L})(?:nasz\p{L}*|our|new|nowe)\s+$/iu;
const SLOGAN_BEHIND = /^\s+(?:reklamow|przewodni|promocyjn|wyborcz|marketingow|kampanii|akcji|konkursu|festiwalu|festynu|dnia|roku|miesiąca|sezonu|firmy)\p{L}*/iu;
/** A code, a "Kod" or a "PIN" is a password only with digits, in quotation marks or in a place where a door has it: "konkurs Kod Sukcesu" is a name. */
const CODE_WORD = /^(?:code|pin|kod(?:em|u|zie)?|pin(?:em|u))$/iu;
const OPENS_WITH_CODE = /(?:(?<!\p{L})(?:na|za|po podaniu|po wpisaniu|zabezpiecz\p{L}*|chronion\p{L}*|access|entry)\s+|^\s*|[,;:(–—-]\s*)$/iu;
/** The same, and only before a small letter: "with the code Kalina", but not "photos by the Code Club". */
const OPENS_WITH_SMALL = /(?<!\p{L})(?:z|with|behind|by|the|a|an|this|your)\s+$/iu;
const ENDS_WITH_THING = new RegExp(`(?:^| )(?:${HELD}|${SITE_NAME})$`);
/** "Za hasłem: Kalina", "Behind a password: Rosemary": it may be the password or the thing behind it. */
const DOOR_COLON = /(?:(?<!\p{L})(?:za|chronion\p{L}*|zabezpieczon\p{L}*)|(?:behind|with|protected by) an?)\s+$/iu;
const SAYS_SO = /\p{L}/u;

/**
 * Where the value of a password begins and ends in the text behind the word for it, together with what leads to it (":", "is"). A word
 * is a value where the wish says "the password is …", or where it has named its thing before: in "Behind a password: Floor plans"
 * nothing stands before the door, so that what follows is the thing.
 */
function valueBehind(after: string, before: string, word: string): { from: number; to: number; mayBeThing?: true } | undefined {
  const lead = wordsOf(before);
  const motto = /(?:łem|lem)$/iu.test(word) ? MOTTO.exec(before) : null;
  if (motto !== null && ((!HELD_THING.test(wordsOf(motto[1] ?? "")) && !NAMES_SITE.test(wordsOf(motto[1] ?? ""))) || isMotto(after))) return undefined;
  if (/^has/iu.test(word) && (SLOGAN_BEFORE.test(before) || SLOGAN_BEHIND.test(after))) return undefined;
  /** Whether a word alone may be the code: "na kod Kalina", "Galeria, kod Kalina", "Galeria kod Kalina", but not "gra Kod Enigmy". */
  const opens = !CODE_WORD.test(word) || OPENS_WITH_CODE.test(before) || (/^\p{Ll}/u.test(word) && (OPENS_WITH_SMALL.test(before) || ENDS_WITH_THING.test(lead)));
  const thingBefore = namesThing(lead);
  const about = VALUE_ABOUT.exec(after);
  // Shorter and shorter, so that "hasło do galerii to Kalina" does not take "to" for a word of the gallery.
  const starts = [0];
  if (about !== null) {
    const said = about[0];
    for (const { index } of said.matchAll(/\s+/gu)) if (index > 0) starts.push(index);
    starts.push(said.length);
  }
  for (const from of starts) {
    const link = VALUE_LINK.exec(after.slice(from))?.[0] ?? "";
    /** "is", "to", "brzmi", and no colon or dash. */
    const told = SAYS_SO.test(link);
    const text = after.slice(from + link.length);
    const end = (length: number) => ({ from, to: from + link.length + length });
    if (from === 0 || link !== "") {
      const quoted = QUOTED_VALUE.exec(text);
      if (quoted !== null) return end(quoted[0].length);
    }
    const thing = thingBefore || (from > 0 && namesThing(wordsOf(after.slice(0, from))));
    const bracketed = BRACKETED_VALUE.exec(text);
    if (from === 0 && bracketed !== null && (thing || /\d/.test(bracketed[1] ?? "")) && !isNoValue(bracketed[1] ?? "")) return end(bracketed[0].length);
    if (from > 0 && link === "" && (NAMED_BY.test(wordsOf(after.slice(0, from))) || /\s(?:of|for|to|from|and|do|dla|od|z|ze|i|oraz)$/u.test(after.slice(0, from)))) continue;
    const thisOne = from === 0 && link === "" && THIS_ONE.test(before);
    const named = opens || told ? (link === "" ? ONE_WORD : SEVERAL_WORDS).exec(text) : null;
    const colon = from === 0 && !told && link !== "" && DOOR_COLON.test(before) ? ({ mayBeThing: true } as const) : {};
    if (named !== null && !(named[1] ?? "").split(/\s+/).some(isNoValue)) {
      const alone = told || thisOne || GOES_ON.test(text.slice(named[0].length));
      const shouted = /^\p{Lu}{5,}$/u.test(named[1] ?? "") && link === "" && lead !== "" && after.slice(from).trim() === named[1];
      if (shouted || (alone && (told || thisOne || thing || (link === "" && WHO_OR_ENTRY.test(lead))))) return { ...end(named[0].length), ...colon };
    }
    const digits = MEASURE.test(text.trimStart()) ? null : WITH_DIGITS.exec(text);
    if (digits !== null && (link !== "" || !(SHORT_NUMBER.test(digits[1] ?? "") || (from > 0 && YEAR.test(digits[1] ?? ""))))) return end(digits[0].length);
    const plain = LAST_WORD.exec(text)?.[1];
    if (plain === undefined || isNoValue(plain)) continue;
    // "Code" and "pin" have many meanings, so a plain word behind them counts only where a door has them ("kodem", "is").
    const introduced = thisOne || (from === 0 && !/^(?:code|kodu?|kodzie|pin)$/iu.test(word));
    const describes = DESCRIBES.test(plain) && !/(?:to|brzmi)\s*$/iu.test(link) && !(thisOne && !/(?:ed|ing|[sct]ion|ment)$/u.test(plain));
    const announced = link !== "" && (WEB_THING.test(lead) || NAMES_SITE.test(lead));
    if (!describes && (told || announced || (link === "" && thing && introduced))) return { ...end(LAST_WORD.exec(text)?.[0].length ?? 0), ...colon };
  }
  return undefined;
}
function takenOut(wording: string): { text: string; mayBeThing: boolean } {
  let kept = "";
  let at = 0;
  let mayBeThing = false;
  for (const match of wording.matchAll(KEY_WORD)) {
    if (match.index < at) continue;
    const end = match.index + match[0].length;
    const value = valueBehind(wording.slice(end, end + VALUE_WINDOW), wording.slice(Math.max(0, match.index - VALUE_WINDOW), match.index), match[0]);
    if (value === undefined) continue;
    mayBeThing ||= value.mayBeThing === true;
    kept += wording.slice(at, end + value.from);
    at = end + value.to;
  }
  return { text: at === 0 ? wording : (kept + wording.slice(at)).replace(/\s+(?=[,;.!?)]|$)/gu, "").trim(), mayBeThing };
}
/** A wording without the value of a password or a code, which must not become the title or the address of a page. Whatever else it names stays. */
export const withoutKeyValues = (wording: string): string => takenOut(wording).text;
/** Whether what is taken out may as well be the thing behind the door ("Materials behind a password: Rosemary"): then the client is told. */
export const valueMayBeThing = (wording: string): boolean => takenOut(wording).mayBeThing;
const PASSWORD_SAID = words("passwords?|passcodes?|passphrases?|hasl(?:o|a|em|u|e)|hasle");
/** Whether a wording speaks of a password at all: a value stands in no title then, whatever else the wording is about ("Voucher na hasło …"). */
export const saysPassword = (source: string): boolean => PASSWORD_SAID.test(wordsOf(source));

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

const searchWords = (source: string): string => squeezed(clausesOf(source.replace(/['’]/g, " ")).replace(GOOGLE_PRODUCTS, " ").replace(NOT_HIDDEN, " ").replaceAll(",", " "));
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
/** Whether a wording speaks of the search engines and names nothing on the site beside them. */
export const isAboutSearchOnly = (source: string): boolean => refusesIndexing(source) || (leftOutOfSearch(source) === "maybe" && !WEB_THING.test(besideSearch(searchWords(source))));

const OWN_SEARCH = words("search(?! (?:engines?|results?(?! pages?)|console))|wyszukiwarka|wyszukiwani\\w*|szukaj|szukani\\w*");
/** Whether the wording asks for a search on the site beside what it says about the search engines. */
export const namesOwnSearch = (source: string): boolean => OWN_SEARCH.test(wordsOf(source));
const SITE_WORD = words("(?:web ?)?sites?|websites?|webpage|web|online|everything|stron\\w*|witryn\\w*|serwis\\w*|portal\\w*|platform\\w*|intranet\\w*|extranet\\w*|ekstranet\\w*");
/** Whether a sentence speaks of a site at all: "The club is for members only" is about the club. */
export const namesSite = (source: string): boolean => SITE_WORD.test(wordsOf(source));

/** Whether the wording says who may see something, or that search engines may not: then its refusal is no refused page. */
export const saysWhoMaySee = (source: string): boolean => accessOf(source)?.sure === true || leftOutOfSearch(source) !== undefined;
