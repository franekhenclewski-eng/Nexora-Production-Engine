/**
 * The words with which a client says who may see a site or a part of it, and that search engines are to leave it out. A wording is
 * read, doubtful or not concerned: a doubtful one is asked about and closes nothing (src/analysis/access.ts).
 *
 * Every expression runs over a text of words with one space between them (wordsOf), and each repetition in it has a limit.
 */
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
}

const words = (body: string, flags = ""): RegExp => new RegExp(`(?<![a-z0-9])(?:${body})(?![a-z0-9])`, flags);
const everywhere = (body: string): RegExp => words(body, "g");
const wordsOf = (source: string): string => normalizeText(source).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const squeezed = (text: string): string => text.replace(/ {2,}/g, " ").trim();

// --- who ------------------------------------------------------------------------------------------------------------------

/** People who come one by one, so that each has an account; the others share one password. */
const ONE_BY_ONE =
  "employees?|staff|personnel|team members?|members?|dealers?|wholesalers?|resellers?|distributors?|suppliers?|contractors?|franchisees?|partners?|investors?|shareholders?|trustees?|" +
  "subscribers?|residents?|tenants?|clients?|customers?|patients?|students?|pupils?|trainees?|volunteers?|teachers?|drivers?|doctors?|nurses?|healthcare professionals?|" +
  "(?:logged|signed) in(?: users?| visitors?)?|registered(?: users?| visitors?| members?)?|" +
  "pracowni\\w*|personelu|zalogi|zespolu|czlonk\\w*|klubowicz\\w*|dealer\\w*|hurtowni\\w*|kontrahent\\w*|dostawc\\w*|podwykonawc\\w*|franczyzobiorc\\w*|partner\\w*|inwestor\\w*|" +
  "akcjonariusz\\w*|udzialowc\\w*|wspolnik\\w*|zalogowan\\w*|zarejestrowan\\w*(?: uzytkownik\\w*)?|mieszkanc\\w*|lokator\\w*|najemc\\w*|klient\\w*|pacjent\\w*|uczni\\w*|" +
  "student\\w*|kursant\\w*|wolontariusz\\w*|nauczyciel\\w*|kierowc\\w*|lekarz\\w*|abonent\\w*|dzialkowc\\w*";
const TOGETHER =
  "guests?|family|families|friends|relatives|grandparents|loved ones|parents?|invited(?: people| guests| ones)?|invitees?|attendees?|participants?|" +
  "gosc\\w*|rodzin\\w*|dziadk\\w*|bliskich|krewnych|przyjaciol|znajomych|rodzic\\w*|zaproszon\\w*|uczestnik\\w*";
const GROUP = `(?:${ONE_BY_ONE}|${TOGETHER})`;
const NAMES_ONE_BY_ONE = words(ONE_BY_ONE);
/** "Family members" are the family. */
const FAMILY_MEMBERS = everywhere("family members?|members of (?:the |our )?family|czlonk\\w* (?:naszej |najblizszej )?rodziny");

// --- how ------------------------------------------------------------------------------------------------------------------

const SITE_PART = "stron\\w*|witryn\\w*|galeri\\w*|album\\w*|dokument\\w*|sekcj\\w*|podstron\\w*|cennik\\w*|stref\\w*|forum|materialy|zdjecia|pliki|calosc";
/** A password, a PIN or a code that opens something. */
const KEY = words(
  "(?:password|pin|code) protected|na (?:kod|pin)|passcode|pin code|access code|(?:with|behind|by|for) (?:\\w+ ){0,2}?password|" +
    "password (?:for|to (?:see|view|open|enter|access)|needed|required|only|protection)|(?:requires?|needs?|knows?|knowing|enter\\w*|has|have) (?:a |the )?password|" +
    "chronion\\w* haslem|zabezpieczon\\w* haslem|(?:z|za) haslem|(?:dostep\\w*|wejsci\\w*|otwieran\\w*|widoczn\\w*|logowani\\w*) (?:\\w+ ){0,2}?(?:haslem|na haslo|kodem)|" +
    `(?:${SITE_PART}) (?:\\w+ ){0,2}?na haslo|po (?:podaniu|wpisaniu) hasla|` +
    "haslo (?:dla (?:gosci|rodzin\\w*|klient\\w*|rodzic\\w*|uczestnik\\w*)|dostepu|do (?:strony|galerii|witryny))|kod(?:em)? dostepu|kodu dostepu|pinem",
);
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
/** A test version behind a password says nothing about the site that is published. */
const BEFORE_LAUNCH = words(
  "test version|staging|preview version|before (?:the )?(?:launch|publication|going live)|until (?:the )?launch|wersj\\w* (?:testow\\w*|robocz\\w*)|" +
    "przed (?:publikacja|startem|uruchomieniem)|do czasu (?:publikacji|startu|uruchomienia)",
);

const ONLY = "only|exclusively|solely|just|tylko|wylacznie|jedynie";
/** What may stand between "only" and "for", so that "Only local produce for our guests" is about the produce. */
const OPEN_TO = "available|accessible|access|reachable|open|visible|viewable|intended|meant|and|exclusively|i|oraz|wylacznie|dostepn\\w*|widoczn\\w*|otwart\\w*|przeznaczon\\w*|do uzytku";
const LIMITED_TO = "(?:restricted|limited|reserved)(?: access)? (?:to|for)|(?:zastrzezon\\w*|zarezerwowan\\w*) (?:tylko |wylacznie )?dla";
const ONLY_FOR = words(
  `(?:(?:${ONLY}) (?:(?:${OPEN_TO}) ){0,3}(?:for|to|by|dla)|${LIMITED_TO}) (?:\\w+ ){0,3}?${GROUP}|` +
    `(?:${ONLY}) (?:\\w+ ){0,2}?${GROUP} (?:\\w+ ){0,4}?(?:can|may|should|see|have access|has access|widz\\w*|moga|maja dostep|ma dostep)|` +
    `(?:for|dla) (?:\\w+ ){0,2}?${GROUP} (?:only|exclusively|tylko|wylacznie)|` +
    "(?:members?|staff|employees?|guests?|clients?|customers?|family|dealers?|residents?|parents?|partners?|investors?|patients?|subscribers?|invitation) only|" +
    "(?:tylko|wylacznie) (?:z|za|na) zaproszeni\\w*",
);
/** "Visible to parents" without "only" may just say whom it is for. */
const SHOWN_TO = words(`(?:visible|widoczn\\w*|dostepn\\w*) (?:\\w+ ){0,2}?(?:to|for|dla) (?:\\w+ ){0,2}?${GROUP}`);
const FOR_ALL = words("all|every\\w*|any\\w*|wszystk\\w*|kazd\\w*|disab\\w*|niepelnosprawn\\w*|wheelchair|wozk\\w*|wcag|always|zawsze|24|free of charge");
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
    "internal (?:site|website|web ?site|portal|area|pages?|knowledge base|documents?)|(?:employee|staff) (?:portal|area|zone|site|website|intranet)|data room",
);
const ZONE_IS_SITE = /^(?:(?:our|the|an|company|corporate|nasz|firmowy|a) ){0,2}(?:(?:intranet|extranet|ekstranet)(?![a-z])|internal (?:site|website|portal)(?![a-z])|wewnetrzn\w* (?:portal|strona|serwis)(?![a-z]))/;
/** The door of another system. */
const LINK_TO_ZONE = words(
  "(?:link\\w*|odnosnik\\w*|przycisk\\w*|button|przejsci\\w*) (?:\\w+ ){0,3}?(?:do|to|for) (?:\\w+ ){0,3}?(?:intranet\\w*|extranet\\w*|ekstranet\\w*|portal\\w*|strefy|panelu|area|site|website)",
);
/** An intranet as a trade: what a software house builds for others. */
const ZONE_ELSEWHERE = words(
  "(?:intranet|extranet) (?:solutions?|software|consulting|vendors?)|(?:intranet|extranet|ekstranet)(?:s|ow|y|ach|ami)",
);

const HIDDEN = "private|hidden|secret|closed|locked|unlisted";
/** What may stand between "private" and "gallery"; a "private school website" is that of a private school. */
const KIND_OF_PAGE = "family|clients?|customers?|guests?|members?|wedding|photo|picture|online|own|our|wholesale|dealers?|trade|password protected";
const CLOSED = words(
  `(?:${HIDDEN}) (?:(?:${KIND_OF_PAGE}) ){0,2}(?:site|website|pages?|galler(?:y|ies)|albums?|price lists?|section|link|photos|area for \\w+)|` +
    "(?:prywatn|ukryt|tajn|zamkniet)\\w* (?:(?:rodzinn\\w*|slubn\\w*|internetow\\w*|hurtow\\w*|klienck\\w*) )?(?:stron|witryn|galeri|album|cennik|sekcj|podstron|link|zdjeci)\\w*|" +
    "(?:strona|witryna|galeria|podstrona|sekcja|cennik) (?:prywatn[ay]|ukryt[ay]|tajn[ay]|zamkniet[ay])",
);
const CLOSED_ELSEWHERE = words(
  "prywatn\\w* galeri\\w* sztuki|private (?:art )?galler(?:y|ies) (?:hire|views?|viewings?|of art)|private art galler(?:y|ies)|hidden gems?|" +
    "closed (?:on|for|during|at|until|from|in)|zamkniet\\w* (?:w|we|od|do|na|z powodu)|link(?:s|i|ow)? (?:zamkniet|closed)\\w*",
);

const PUBLIC_THING = "stron\\w*|witryn\\w*|galeri\\w*|album\\w*|zdjeci\\w*";
/** Says it by a refusal: "not public", "Nikt obcy nie może wejść". */
const NOT_PUBLIC = words(
  "(?:site|website|page|everything|photos?|gallery|albums?) (?:is |are |to be |must be |should be |stays? |has to be )?(?:private|not public)(?=$| (?:and|but|please))|" +
    "(?:make|keep) (?:(?:the|this|our|whole) ){0,3}(?:site|website|page|everything|photos|gallery) private|" +
    "not (?:to )?(?:be )?(?:made )?public(?! (?:holidays?|transport|sector|procurement|money|funds?))|not (?:be )?open to (?:the )?(?:public|every(?:one|body))|" +
    `(?:${PUBLIC_THING}) (?:ma byc |maja byc |jest |sa |powinn\\w* byc )?(?:prywatn[aey]|niepubliczn\\w*)(?=$| (?:i|a|ale|na))|` +
    `(?:${PUBLIC_THING}) (?:(?:ma|maja|powinn\\w*|moze|moga|jest|sa) )?nie (?:(?:ma|maja|powinn\\w*|moze|moga|jest|sa|byc) ){0,2}publiczn\\w*|` +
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

// --- what -----------------------------------------------------------------------------------------------------------------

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
  "stowarzyszeni\\w*|fundacj\\w*|szpital\\w*|szkol\\w*|przedszkol\\w*|biur\\w*|zarzad\\w*|associations?|hospital|clubs?|school|office|board|reachable|haslo|hasla|kodu?|please|prosze|prosimy|strictly";
const BESIDE_NOTHING = everywhere(`${GROUP}|${OCCASION}|${FILLER}|\\d+`);

/** Things that a website holds and a place does not. */
const HELD =
  "galer\\w*|gallery|galleries|albums?|album\\w*|photos?|pictures?|zdjec\\w*|foto\\w*|documents?|documentation|dokument\\w*|papers|data ?sheets?|files?|plik\\w*|materials?|material\\w*|downloads?|pobrani\\w*|minutes|protokol\\w*|" +
  "price ?lists?|cennik\\w*|podstron\\w*|zakladk\\w*|aktualnosc\\w*|articles?|artykul\\w*|recordings?|nagra\\w*|video\\w*|wideo|film\\w*|directory|reports?|raport\\w*|announcements?|ogloszen\\w*|" +
  "komunikat\\w*|knowledge base|baz\\w* wiedzy|uchwal\\w*|resolutions?|procedur\\w*|procedures?|instrukcj\\w*|manuals?|blog|pages?|rotas?";
/** Things that may as well be at the place itself: a zone, a menu, a timetable. */
const MAY_BE_HELD =
  "prices?|cen|ceny|section|sekcj\\w*|area|zone|stref\\w*|czesc|part|news|forum|spis\\w*|list|lista|calendar|kalendarz\\w*|form|formularz\\w*|shop|sklep\\w*|catalogue|katalog\\w*|menu|schedule|grafik\\w*|" +
  "plan\\w*|wynik\\w*|results";
const WEB_THING = words(`${HELD}|${MAY_BE_HELD}`);
const HELD_THING = words(HELD);
const AT_THE_PLACE = words(
  "hotel\\w*|spa|basen\\w*|pools?|parking\\w*|saun\\w*|silowni\\w*|gym|plac\\w* zabaw|playground|beach|plaz\\w*|restaura\\w*|lounge|bar|taras\\w*|ogrod\\w*|garden|garage|" +
    "rabat\\w*|znizk\\w*|discount\\w*|promocj\\w*|special|specjaln\\w*|deals?|lower|nizsz\\w*|free|darmow\\w*|bezplatn\\w*|gratis",
);
/** The site named with the door before it: whatever else it says, the whole site is meant. */
const SITE_FIRST = words(
  `(?:site|website|strona|witryna|portal) (?:(?:${OCCASION}|internetow\\w*|www|is|are|be|to|should|must|will|jest|ma|byc|powinna|bedzie|visible|available|accessible|open|dostepn\\w*|widoczn\\w*|` +
    "otwart\\w*|for|the|our|dla|cala|calkowicie|w calosci|fully|members|staff|employees|clients|family|guests|rodziny|gosci|czlonkow|klientow|pracownikow) ){0,5}" +
    `(?:${ONLY}|password protected|behind (?:a |one )?password|with (?:a |one )?password|chronion\\w* haslem|zabezpieczon\\w* haslem|na haslo|z haslem|za haslem)|` +
    `password protected (?:(?:${OCCASION}|family|private) ){0,2}(?:site|website)|(?:private|prywatna) (?:(?:${OCCASION}|family|rodzinna|internetowa) ){0,2}(?:site|website|strona|witryna)`,
);
const PART_OF_SITE = words("parts?|sections?|areas?|zones?|pages?|subpages?|corner|rest|except|czesc\\w*|sekcj\\w*|podstron\\w*|zakladk\\w*|reszta|oprocz|poza");

/** Words that can mean a closed door: a wording with them that no rule reads is asked about, never passed over. */
const DOUBT_THING = `(?:${HELD}|${MAY_BE_HELD}|groups?|grup\\w*|site|website|stron\\w*|witryn\\w*|serwis\\w*|case stud(?:y|ies)|information|informacj\\w*)`;
const DOUBT = words(
  "passwords?|haslo|hasla|haslem|(?:access|entry|entrance) (?:with|by) (?:a |the )?(?:code|pin)|(?:dostep|wejscie) (?:\\w+ )?(?:po podaniu |na )?(?:kodu?|kodem|pinu?)|niepubliczn\\w*|non public|portal (?:mieszkan\\w*|pracowni\\w*|rodzic\\w*|czlonk\\w*)|" +
    `(?:${HELD}) (?:\\w+ ){0,3}?(?:(?:for|dla) (?:(?:our|the|naszych) )?(?:employees|staff|members|pracownikow|personelu|czlonkow)|(?:for|dla) (?:\\w+ ){1,2}?(?:only|exclusively|tylko|wylacznie)|(?:only|exclusively|tylko|wylacznie) (?:for|dla))|` +
    `(?:private|secret|hidden|internal|closed|restricted|confidential|prywatn(?!osc)\\w*|tajn\\w*|ukryt\\w*|wewnetrzn\\w*|zamkniet\\w*|zastrzezon\\w*|poufn\\w*) ${DOUBT_THING}|` +
    `${DOUBT_THING} (?:prywatn[aey]|tajn[aey]|ukryt[aey]|wewnetrzn[aey]|zamkniet[aey]|zastrzezon[aey]|poufn[aey])`,
);
const NO_DOUBT = words(
  "private (?:messages?|area hire|art gallery|collection|lessons?|tuition)|prywatn\\w* (?:wiadomosc\\w*|galeri\\w* sztuki|kolekcj\\w*|lekcj\\w*)|" +
    "(?:schowek|drzwi|medycyn\\w*|audyt\\w*) wewnetrzn\\w*|internal (?:medicine|doors?|audits?)|closed (?:on|for|during)|zamkniet\\w* (?:w|we|od|do)|" +
    "nasze haslo|rabat na haslo|pod haslem|krzyzow\\w*|hasl[oa] (?:reklamow\\w*|przewodni\\w*|dnia|kampanii|firmy|roku)|(?:for|dla) (?:all|every\\w*|wszystkich)",
);

/** Hidden from a search engine is not closed to people. */
const HIDDEN_FROM_SEARCH = everywhere("(?:hidden|closed|locked|unlisted|ukryt\\w*|zamkniet\\w*|niedostepn\\w*) (?:from|for|to|przed|dla|w|on|in) (?:the |all |wszystkimi )?(?:search engines?|google|bing|wyszukiwar\\w*)");

/** What a wording leaves beside the door, the people and the words around them. */
const besideDoor = (text: string): string => squeezed(text.replace(BESIDE_NOTHING, " "));

/** `rest`: the text to tell the whole site from a part by, without what the wording refuses beside the door ("Not public, no shop"). */
function read(said: string, rest = said): AccessWish | undefined {
  const text = squeezed(said.replace(FAMILY_MEMBERS, "family").replace(NO_KEY, " ").replace(NOT_ONLY, " "));
  if (BEFORE_LAUNCH.test(said) || LOGGED_IN_OR_NOT.test(text)) return undefined;
  const elsewhere = CLOSED_ELSEWHERE.test(text);
  const locked = LOCKED.test(said);
  const key = (locked && LOCKED_BY_KEY.test(said)) || (KEY.test(text) && !KEY_OF_SOMETHING_ELSE.test(text) && !(LOGIN.test(text) && !LOGIN_TO_SITE.test(text)));
  const login = (locked && !key && LOCKED_BY_LOGIN.test(said)) || AFTER_LOGIN.test(text) || (LOGGED_IN.test(text) && SHOWN_TO.test(text));
  const elsewhereZone = ZONE_ELSEWHERE.test(text);
  const linked = LINK_TO_ZONE.test(text);
  const zone = !elsewhereZone && !linked && ZONE.test(text);
  const network = NETWORK.test(text);
  const only = ONLY_FOR.test(text) || network;
  const closed = !elsewhere && (CLOSED.test(text) || LINK.test(text));
  const hushed = NOT_PUBLIC.test(text);
  const byRefusal = hushed || locked;
  if (!key && !zone && !only && !closed && !byRefusal && !login) {
    const shown = SHOWN_TO.test(text) && !FOR_ALL.test(text);
    const doubt = DOUBT.test(text) && !NO_DOUBT.test(text) && !elsewhere && !LOGIN.test(text) && !KEY_OF_SOMETHING_ELSE.test(text);
    return !linked && (shown || elsewhereZone || doubt) ? { door: "guests", scope: "part", sure: false, byRefusal } : undefined;
  }
  const site = besideDoor(rest) === "" || (!PART_OF_SITE.test(text) && ((zone && ZONE_IS_SITE.test(text)) || SITE_FIRST.test(text)));
  const sure = key || zone || closed || site || locked || login || LOGGED_IN.test(text) || HELD_THING.test(text) || (WEB_THING.test(text) && !AT_THE_PLACE.test(text));
  // "Private client galleries" says whose galleries they are, "Client-only galleries" who may see them.
  const oneByOne = zone || login || network || (!key && (only || byRefusal || !closed) && NAMES_ONE_BY_ONE.test(text));
  return { door: oneByOne ? "accounts" : "guests", scope: site ? "site" : "part", sure, byRefusal };
}

/** Who may see the site or a part of it, as far as the wording says so; undefined when it is about something else. */
export function accessOf(source: string): AccessWish | undefined {
  const said = wordsOf(source).replace(HIDDEN_FROM_SEARCH, " ");
  const wanted = wordsOf(withoutRefusals(source)).replace(HIDDEN_FROM_SEARCH, " ");
  const whole = read(said, wanted);
  if (whole === undefined) return undefined;
  // "Contact form, no intranet" refuses the closed door; "not public" is one.
  const found = whole.byRefusal || wanted === said ? whole : read(wanted);
  // "No accounts for clients, only for employees" limits what it refuses. "Only for employees, no newsletter" closes the site.
  const limitsRefusal = found?.scope === "site" && !found.byRefusal && !said.startsWith(wanted) && !KEY.test(wanted) && !ZONE.test(wanted) && !namesSite(wanted);
  return found && { ...found, sure: found.sure && !limitsRefusal };
}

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
};
/** What a wording names beside the door that `capabilities` do not deliver; empty for "Strefa pracownika" and "Intranet dla pracowników". */
export function thingBehindDoor(source: string, capabilities: readonly Capability[]): string {
  let text = besideDoor(wordsOf(withoutRefusals(source)).replace(FAMILY_MEMBERS, " "));
  for (const pattern of [AREA, OF_ACCOUNT, ...capabilities.flatMap((capability) => OF_CAPABILITY[capability] ?? [])]) text = text.replace(pattern, " ");
  return squeezed(text);
}
export const namesWebThing = (text: string): boolean => WEB_THING.test(text);

// --- search engines ---------------------------------------------------------------------------------------------------------

const ENGINES = "search engines?|google|bing|wyszukiwar\\w*";
/** Products of Google that are no search. */
const GOOGLE_PRODUCTS = everywhere(
  "google (?:analytics|ads|adwords|maps?|fonts?|forms?|calendar|workspace|drive|docs|sheets|play|pay|meet|tag\\w*|translate|reviews?|business|my business|login|sign in|accounts?|places|photos)|" +
    "(?:map|kalendarz|opini|formularz|kont|reklam|czcion|font|analityk|wizytowk|dysk|logowani)\\w* (?:w |z |od |na |przez )?google",
);
const SHOWS = "found|findable|appear\\w*|show\\w*|list\\w*|visible|seen|index\\w*|results?|widoczn\\w*|widac|znajd\\w*|znalez\\w*|pojawi\\w*|pokaz\\w*|pokazyw\\w*|wyswietl\\w*|wyszuk\\w*|dostepn\\w*|wynik\\w*";
const JOINS =
  "want|to|be|being|get|should|have|let|it|us|the|this|our|site|website|page|pages|up|in|on|by|via|through|any|search|of|with|chce|chcemy|ma|maja|moze|moga|powinn\\w*|byc|bylo|nas|jej|zeby|aby|" +
  "strona|strone|strony|stronie|witryn\\w*|w|we|dla|przez|z|na|przed|for|from|all";
const MAY = "ma|maja|moze|powinn\\w*|chcemy|chce|byc|to|be|get|do|let|allow|want";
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
  words(`(?:nie|not|never|cannot|don t|shouldn t|can t|mustn t) (?:(?:${JOINS}) ){0,6}(?:${SHOWS}) (?:(?:${JOINS}|${SHOWS}) ){0,6}(?:${ENGINES})|(?:nie|not) (?:(?:want|chcemy|to|be|byc) ){0,3}(?:w|in|on) (?:${ENGINES})|` +
      `(?:nie chcemy|nie chce|not want|don t want|should not|must not) (?:(?:${JOINS}|zeby|aby) ){0,7}(?:byc|byla|bylo|byly|be|being) (?:w|in|on) (?:${ENGINES})`,
  ),
];
/** Praise, and what stands in more than one place. */
const NOT_LEFT_OUT = words("nie tylko|not only|not just|dobrze|well");
/** How it is today: a client who is not found complains of it. */
const TODAY = words(
  "jestesmy|nas|us|we are|we re|we (?:do not|don t|can t|cannot)|nie jest|isn t|is not|are not|aren t|does not|doesn t|nie (?:pojawia(?:ja|my)?|wyswietla(?:ja|my)?|pokazuj(?:e|a|emy)|widac|ma w)|current\\w*|obecn\\w*|dzis\\w*|today|teraz|now|yet|jeszcze",
);
const WISHED = words("nie chcemy|nie chce|nie zycz\\w*|(?:do not|don t) want|nie powinn\\w*|nie moze|nie ma byc|nie maja byc|ma nie|should not|shouldn t|must not|mustn t|not to be|please|prosze|prosimy");
/** The search of the site itself. */
const SITE_SEARCH = words("wyszukiwarka|search box|site search");
const OUTSIDE_SEARCH = words("google|bing|wyszukiwarek|wyszukiwarkach|wyszukiwarkami|wyszukiwarkom");
const BESIDE_SEARCH = everywhere(
  `${ENGINES}|${SHOWS}|${JOINS}|${MAY}|noindex\\w*|(?:za)?indeks\\w*|(?:niewidoczn|ukry[tj]|niedostepn|schowan|zablokowan|zablok|wykluczon|wylacz|blok|hidden|invisible|excluded|blocked|unlisted)\\w*|` +
    "disable|block|keep|kept|leave|hide|out|off|away|robots|txt|meta|byla|byly|want|nie|never|don t|shouldn t|can t|mustn t|tag|entirely|completely|calkowicie|wszystkich",
);

/** Whether search engines are to leave out the whole site or only what is named; undefined when the wording does not say so. */
export function leftOutOfSearch(source: string): "site" | "part" | undefined {
  const text = squeezed(wordsOf(source.replace(/['’]/g, " ")).replace(GOOGLE_PRODUCTS, " "));
  if (!LEAVES_OUT.some((pattern) => pattern.test(text)) || NOT_LEFT_OUT.test(text)) return undefined;
  if (TODAY.test(text) && !WISHED.test(text)) return undefined;
  if (!NO_INDEX.test(text) && SITE_SEARCH.test(text) && !OUTSIDE_SEARCH.test(text)) return undefined;
  return besideDoor(squeezed(text.replace(BESIDE_SEARCH, " "))) === "" ? "site" : "part";
}
export const refusesIndexing = (source: string): boolean => leftOutOfSearch(source) === "site";

const OWN_SEARCH = words("search(?! (?:engines?|results?|console))|wyszukiwarka|wyszukiwani\\w*|szukaj|szukani\\w*");
/** Whether the wording asks for a search on the site beside what it says about the search engines. */
export const namesOwnSearch = (source: string): boolean => OWN_SEARCH.test(wordsOf(source));
const SITE_WORD = words("(?:web ?)?sites?|websites?|webpage|web|online|everything|stron\\w*|witryn\\w*|serwis\\w*|portal\\w*|intranet\\w*|extranet\\w*|ekstranet\\w*");
/** Whether a sentence speaks of a site at all: "The club is for members only" is about the club. */
export const namesSite = (source: string): boolean => SITE_WORD.test(wordsOf(source));

/** Whether the wording says who may see something, or that search engines may not: then its refusal is no refused page. */
export const saysWhoMaySee = (source: string): boolean => accessOf(source)?.sure === true || leftOutOfSearch(source) !== undefined;
