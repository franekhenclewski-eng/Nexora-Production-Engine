/**
 * What a keyword of the rule tables means elsewhere: read by the keyword notation (./text.ts) wherever the keyword is used.
 */

/**
 * The words around a keyword that show its other meaning, as regular expressions over normalized text. `before` are the
 * words right before it. `after` is the beginning of the words right after it, or after the word that a stem begins. `phrase`
 * is read right behind the letters of the keyword and may look back over them, for a meaning that both sides show. `rest` is
 * what follows the letters of a stem in another word ("koszyk*" in "koszykówka", "blog*" in "błogi relaks"). `plural` keeps the
 * plural tail, which a product has none of.
 *
 * Only `rest` counts in a refusal: "No management accounts" refuses something, whatever these accounts are.
 *
 * "/" and "-" are spaces here, so the word before a keyword may be another item of the feature: "Zestawy prezentowe / koszyk"
 * is a cart and "Alergie / kontakt" is no contact allergy. Where that may be, a Polish row asks for the form that belongs to the keyword
 * ("prezentowe koszyki"), an English one that the words begin the clause (`FIRST`) or that nothing else follows (`endOr`).
 * What stands behind a keyword is bounded the same way: name the words that keep the other meaning, not those that end it.
 * A look-behind for whole words begins with `WORD` or `FIRST`: "Hockey accounts" are no key accounts.
 */
export type OtherUse = { before?: string; after?: string; phrase?: string; rest?: string; plural?: true };

/** The clause ends here. */
const END = "(?! ?[a-z0-9])";
/** One of these words follows (each is the beginning of a word), or the clause ends. */
const endOr = (more: string): string => `(?: (?:${more})|${END})`;
/** In a look-behind: a word begins here. */
const WORD = "(?<![a-z0-9])";
/** In a look-behind: the clause begins here, no word stands before. */
const FIRST = "(?<![a-z0-9] |[a-z0-9])";
/** One of these words (each is the beginning of a word) stands among the next ones, behind at most `words` others, also in a later clause. */
const soon = (words: number, wanted: string): string => `[^a-z0-9]{0,4}(?:[a-z0-9]+[^a-z0-9]{1,4}){0,${words}}(?:${wanted})`;
/** In a look-behind: one of these words stands shortly before, also in an earlier clause. */
const lately = (wanted: string): string => `${WORD}(?:${wanted})[a-z0-9 |]{0,60} `;

/** What of a website has two languages, in English and in Polish. "On site" is a place. */
const SITE = "(?:web|(?<! on )site|page(?!ant)|portal|platform|intranet|apps?(?![a-z])|blog|chat|content|version|shop|store|newsletter)";
const SITE_PL = "(?:stron|witryn|serwis|portal|platform|podstron|aplikacj|blog|czat|tresc|opis|wersj|sklep|menu|newsletter)";
/** One of the words, unless the website is named soon after them ("Bilingual school booking website"). */
const notOfSite = (words: string): string => `(?:${words})(?![a-z]|(?: [a-z]+){0,4} (?:${SITE}|${SITE_PL}))`;

/** People, schools and events with two languages: the languages are spoken there, and the site may have one. */
const SPEAK_LANGUAGES =
  notOfSite(
    "nurser(?:y|ies)|preschools?|pre schools?|kindergartens?|schools?|class(?:es)?|education|child ?care|children|famil(?:y|ies)|storytimes?|weddings?|celebrants?|staff|" +
      "recruit(?:ers?|ment)|nann(?:y|ies)|employees?|candidates?|call cent(?:re|er)s?|customer (?:support|service)",
  ) +
  endOr(
    "ceremon|celebrant|host|team|agent|assistant|teacher|teaching|nurse(?![a-z])|carer|lawyer|group|lesson|agenc|consult|place(?![a-z])|on site(?![a-z])|" +
      `for (?:children|kids|babies|toddlers|adults|ages|[0-9])|in (?:english|polish|spanish|german|french|welsh|irish)(?![a-z])|in [a-z]{2,20}${END}|from (?:age|birth|[0-9])`,
  );
/** Not where the site is named right before the word: "Website bilingual / families". */
const speaks = (word: string): string => `(?<!${SITE}(?:site)?s?(?: (?:is|to be|should be|must be))? ${word}) (?:${SPEAK_LANGUAGES})`;
const SPEAKERS_PL = notOfSite(
  "przedszkol[a-z]{1,3}|zlob[a-z]{1,4}|szkol(?:a|y|e|om|ach|)|oddzial[a-z]{0,3}|klas(?:a|y|e|ie|ach|)|edukacj[a-z]|nauczani[a-z]{1,2}|nauczyciel[a-z]{0,4}|wychowan[a-z]{2,3}|wychowaw[a-z]{1,4}|" +
    "dzieci(?:|om|ach)|dziecko|rodzin[a-z]{0,3}|wesel[a-z]{1,2}|konferansjer[a-z]{0,4}|opiekun[a-z]{0,4}|personel[a-z]{0,2}|pracowni[a-z]{1,4}|infolini[a-z]{1,2}|etykiet[a-z]{0,2}|obslug[a-z]{1,2} (?:klient|gosc)[a-z]{1,3}",
);
const FOLLOWS_SPEAKER_PL = "(?:dla|w|we|nr|im|imienia) |z (?:jezyk|angiel|niemiec|francus|hiszpan|ukrain)|polsk|angiel|niemiec";
/**
 * The other meaning of a Polish adjective of languages: right behind a school, or right before who speaks them, in the form that
 * belongs to them. Not where it belongs to something of the site: "Strona dwujęzyczna szkoły", "Szkoła / dwujęzyczna strona".
 * In the nominative any word before it may be what has two languages ("Aktualności dwujęzyczne szkoły"), so it begins the clause.
 */
const speaksPl = (stem: string, tail = ""): string =>
  `(?<!${WORD}(?:(?:stron|witryn|serwis|portal|platform|podstron|wersj|tresc|opis|formularz|ofert|ulotk|material|dokument|informacj|napis|ogloszeni)[a-z]{0,3}|menu)(?: internetow[a-z]{1,3})? ${stem})${tail}` +
  `(?:(?:(?<=${WORD}(?:szkola|klasa|edukacja) ${stem}${tail})a|(?<=${WORD}(?:przedszkole|liceum|nauczanie|wychowanie|klasy|oddzialy) ${stem}${tail})e|(?<=${WORD}(?:zlobek|oddzial) ${stem}${tail})y)${endOr(FOLLOWS_SPEAKER_PL)}|` +
  `(?:(?<=(?:${FIRST}|${WORD}(?:nasz[ae]?|i|oraz) )${stem}${tail})(?:a (?=szkola|klasa|edukacj|rodzina|infolini|obslug|etykieta|opiekunk|nauczyciel|konferansjer)|y (?=konferansjer|personel|nauczyciel|opiekun|pracowni|oddzial|zlobek)|e )|(?:ej|ego|emu|ych|ym|ymi) )` +
  `${SPEAKERS_PL}${endOr(FOLLOWS_SPEAKER_PL)})`;

/** A queue for a place, a flat or an animal: "Lista oczekujących do szkoły tańca" is a course. */
const QUEUE_PL =
  `do (?:zlobk|przedszkol[a-z]{1,2}(?![a-z])|szkol(?:y|)${endOr("podstawow|sredni|ponadpodst|publiczn|muzyczn")})|` +
  "na (?:szczeni(?:eta|at|aka|aki|ak)|koci(?:eta|at|aka|aki|ak)|mieszkani[ea] (?:komunaln|socjaln|chronion|tbs)[a-z]*)(?![a-z])";
/** The same in English, not a class for the puppy. */
const YOUNG_ANIMALS = `(?:a )?(?:pupp(?:y|ies)|kittens?)${endOr("and (?:pupp|kitten|dog|cat)|from|available")}`;
/** People leave their address on the list and are told, which is a newsletter whatever they wait for. */
const TOLD_PL = soon(8, "e ?mail|mail|sms|powiad|newsletter|online");
const TOLD = soon(8, "sign(?:ing)? ?up|join|e ?mail|mail|sms|text|notif|alert|newsletter|online");
const PLACE_IN_SCHOOL = "a place (?:in|at) (?:(?:the|our|a) )?";

/** Money beside the goods that are collected ("Zbiórka karmy, koców i pieniędzy"), or money that they are to bring. */
const MONEY_PL =
  "(?:pieni|fundusz|finans|gotowk|wplat|wplac|zaplac|oplat|oplac|przelew|dat(?:k|ek)|kwest|kwot|skladk|zrzutk|skarbonk|wspar|wspom|wesprz|wspier|podatk|procent|siepomaga|blik|kart(?:a|y|e)(?![a-z])|" +
  "zlot(?:y|owk)|[0-9]*zl(?![a-z])|pln(?![a-z])|srodk[a-z]*(?! (?:czyst|higien|opatrun)|[a-z]))";
const NO_MONEY =
  `(?!${soon(12, MONEY_PL)}|(?: [a-z]+){0,3} (?:online|przez internet|na (?:leczeni|remont|sprzet|cel(?:e|)(?![a-z])|zakup|operacj|rehabilit|budow)))`;
/** The same beside hair that is donated ("Donate your hair, time or money"). */
const NO_MONEY_EN =
  `(?!${soon(8, "money|funds?(?![a-z])|cash|gift|giv(?:e|ing)|month|donat|sponsor|support us|[£$€] ?[0-9]|[0-9]+ ?(?:pounds?|euros?|dollars?|gbp|usd|eur|pln)(?![a-z])")})`;
/** What is given instead of money. */
const GOODS_PL =
  "karmy|kocow|koldr|odziezy|ubran|butow|zabawek|ksiazek|podrecznikow|przyborow|zywnosci|lekow|krwi|wlosow|tekstyli(?:ow)?|srodkow (?:czystosci|higien[a-z]+|opatrunkowych)";
const COLLECTED_PL =
  "(?:selektywn|odpad|smieci|elektro(?!niczn)|makulatur|surowc|zuzyt|bateri|plastik|nakret|opakowan)[a-z]*|zlomu|gruzu|choinek|zboz|zboza|plonow|mleka|podpisow";
/** Goods of a trade. A shop sells the others too, but its articles may be texts on them: "Artykuły budowlane". */
const TRADE_GOODS =
  "biurow|spozywcz|papiernicz|pismiennicz|plastyczn|dzieciec|higieniczn|sanitarn|drogeryjn|fryzjersk|jednorazow|opakowaniow|elektryczn|hydrauliczn|metalow|srubow|sciern|pogrzebow|dewocyjn";
/** Of those the goods nobody writes texts on. */
const PLAIN_GOODS = "(?:biurow|spozywcz|papiernicz|pismiennicz|higieniczn|jednorazow|opakowaniow|metalow|srubow|sciern)i?e";
const SOLD_GOODS =
  `${TRADE_GOODS}|szkoln|kosmetyczn|chemiczn|czystosciow|przemyslow|budowlan|instalacyjn|wykonczeniow|dekoracyjn|reklamow|promocyjn|zoologiczn|jezdzieck`;
/** Animals and babies the goods are for. */
const GOODS_FOR = "dla (?:zwierzat|niemowlat|niemowlaka|psow|kotow)";

/** What a basket is made or given for. */
const BASKETS = "wiklinow|rattanow|plecion|prezentow|upominkow|swiateczn|wielkanocn|piknikow|kwiatow|pogrzebow";

/** Carts that drive or sell. */
const CARTS =
  "golf|ice cream|hot dog|popcorn|candy floss|cotton candy|bar|gin|wine|prosecco|champagne|cocktail|drinks?|coffee|tea|cake|donut|dessert|sweets?|pizza|food|flower|pony|donkey|horse|go|luggage";

/** Devices that take cards, which a firm sells. One of them, or one "online", may be how the client is paid. */
const CARD_TERMINALS = `(?<=(?<!${WORD}(?:online|virtual|web|internet|mobile) )${WORD}card payment) terminals${endOr("rental|hire|leas|repair|for (?:shops|retail|restaurants|taxi|small)")}`;

/** A visit that is told of. People sign up for it too: "Zapisy na wizyty duszpasterskie". */
const visit = (word: string, whose: string): string =>
  `(?<!${lately("zapis|umaw|umow|rezerw|termin|kalendarz")}${word}) (?:${whose})[a-z]{0,6}(?![a-z]|${soon(6, "zapis|umaw|umow|rezerw|termin|wybor|wybier|kalendarz|online|formularz")})`;

/** The registers and books of an office or a parish: "Wpisy do księgi gości" are written by visitors. */
const BOOKS_PL = "ksi(?:eg|ag|edz)[a-z]{0,3} (?:wieczyst|parafialn|metrykaln|chrztow|chrzcieln|slubow|zmarlych|rachunkow|przychod|udzial)";

/** What touches: sports, glue, sockets, a zoo. Behind another noun the adjective is of the address: "Informacje kontaktowe zoo". */
const TOUCHES_PL = `(?<=(?:${FIRST}|${WORD}(?:w|do|nasze|male) )kontakt)`;
/** The website, not the firm, is reached with these. */
const OF_ADDRESS_PL = "formul|numer|telefon|adres|dan[ey]|e ?mail|mail|info|osob|stron|punkt|sms|zakladk|sekcj|podstron|okn|okien|panel|blok|wiadomosc|modul|link|przycisk";

/** The maps a surveyor draws, and pictures that only have the name of a map. */
const MAPS_PL =
  `(?:mysli|marzen|ciala|skory|cery)(?![a-z])|ryzyka${END}|i (?:kompas|busol)|do celow projekt|sytuacyjno|(?:zasadnicz|ewidencyjn|geodezyjn)[a-z]{1,3}${END}`;

/** The hour a guest leaves, not how long it takes to pay or the hour of a delivery ("Checkout time slots"). */
const CHECKOUT_HOUR = endOr("(?:(?:is|by|at|until|before) )?(?:[0-9]{1,2}(?![0-9]| ?(?:s(?![a-z])|sec|min))|noon|midday)|and (?:check|parking)|for guests");

/** The parcels, books and stores of other shops: "Fulfilment for e-commerce" is a service. */
const servesShops = (shop: string): OtherUse => ({
  before: "(?:fulfil[a-z]*|ksiegowosc|logistyka|magazynowanie|opakowania) dla|(?:fulfil[a-z]*|accounting|logistics|packaging) for",
  // Alone only at the beginning: "Blog / e-commerce / logistics" is a list.
  phrase:
    `(?<=${FIRST}${shop}) (?:fulfil[a-z]*|logistics?|packaging|law)${END}|` +
    " (?:fulfil[a-z]*|logistics?|packaging) (?:service|compan|partner|provider|warehous|cent(?:re|er)|material|suppl|for (?:brand|retail|seller|merchant))|" +
    " law (?:firm|advice|advis|consult|specialist|solicitor|lawyer|course)",
});

/**
 * Keywords with another meaning: products whose name is an ordinary word too ("sanity checks", "town square"), and words
 * of a function that are something else in a trade ("golf cart", "statystyki meczów"). Not a full list: any other use counts
 * as the product or function.
 *
 * The principle: an entry names only what can hardly be the function of a website. When in doubt the function stays, because
 * a function too many stands in the plan, where it is seen and struck out, but one that is lost is seen by nobody. So a phrase
 * that is as often the function has no row: "Talent search", "Company registration", "Data analytics", "Food cart", "Search dogs".
 */
export const ORDINARY_USES: ReadonlyMap<string, OtherUse> = new Map<string, OtherUse>([
  // Products.
  ["sanity", { after: "(?:check|test)(?:s|ed|ing)?(?![a-z])" }],
  [
    "payload",
    {
      // "Next.js / Payload" and "REST API, Payload CMS" name the product.
      phrase: `(?<=${WORD}(?:request|response|json|xml|api|http|webhook|event|data|form|page|initial|(?<!\\.)js|total|max|maximum) payload)(?! (?:cms|headless|as (?:the|a|our) ))`,
      after: "size|limit|weight|budget|validation|of|(?:under|below|over) (?:[0-9]|the |a )",
    },
  ],
  [
    "square",
    {
      phrase: `(?<=${WORD}(?:town|market|city|village|public|main|central|per|on the|at the|in the) square)(?! (?:pay|pos(?![a-z])|point of sale|terminal|reader|app(?![a-z])|account|integration|online|checkout))`,
      after: "met(?:re|er)|foot|feet|inch|kilomet|m |km|cm|image|photo|picture|logo|icon|crop|format|layout|shape|corner|tile|grid|thumbnail",
    },
  ],
  ["paddle", { before: "stand up|kayak|canoe", after: "tennis|board|boat|court|steamer|sport|club" }],
  [
    "mews",
    {
      before: "cobbled|converted|historic|quiet|victorian",
      after: "house|home|cottage|street|apartment|flat|building|development",
      phrase: `(?<=${WORD}in a mews)${END}`,
    },
  ],
  ["acuity*", { before: "visual|hearing|mental" }],
  ["hugo", { after: "boss" }],

  // A shop: basketball, baskets for gifts, Easter and graves; carts that drive or sell; the hour a guest leaves the hotel;
  // who fits out shops or serves them.
  [
    "koszyk*",
    {
      phrase:
        `(?<=(?:${BASKETS})(?:e|ych|ymi) koszyk)(?:i|ow|ach|ami)(?![a-z])|(?:i|ow|ach|ami) (?:${BASKETS})(?:e|ych|ymi)(?![a-z])| (?:${BASKETS})y${endOr("(?:dla|na|z|ze|od) ")}|` +
        `(?:i|ow) ze? (?:kwiat|znicz|prezent|upomin|slodycz)|(?<=swieceni[ea] koszyk)(?:a|ow)(?![a-z])| dla (?:kota|psa)${END}`,
      rest: "ar|ow(?:k|c|ek)",
    },
  ],
  [
    "cart",
    {
      plural: true,
      after: `racing|track(?:${END}| (?:day|hire|event|session))`,
      // One of them alone may be another item ("Ice cream / cart"), except behind "or", where a refusal goes on.
      phrase:
        `(?<=${WORD}(?:${CARTS}) cart)s?(?: (?:hire|rental|rides?)${endOr("for|in|at|and|compan|service|with|prices")}| for (?:weddings?|events?|parties)(?![a-z]))|` +
        `(?<=${WORD}(?:horse|pony|donkey) and cart)|(?<=${FIRST}(?:golf|ice cream|hot dog|pony|donkey|hand|go) cart)s${END}|(?<=${FIRST}popcorn cart)s?${END}|` +
        `(?<=${WORD}n?or (?:golf|ice cream|hot dog) cart)s?${END}`,
    },
  ],
  [
    "checkout*",
    {
      before: "check in and|check in|late|early",
      phrase:
        `(?<!(?:fast|faster|quick|quicker|short|shorter|reduced?) checkout) times?${CHECKOUT_HOUR}| hours?${CHECKOUT_HOUR}| (?:until|till|before) (?:noon|midday|[0-9])|` +
        ` [0-9]{1,2}(?: [0-9]{2})? ?[ap]m(?![a-z0-9])| [0-9]{1,2} [0-9]{2}${END}`,
    },
  ],
  [
    "shop",
    {
      plural: true,
      // A shop of carpets or kitchens fits them: "Carpet shop / fitting".
      phrase: `(?<=${FIRST}shop) (?:fitt(?:ing|ers?)${endOr("compan|contract|project")}|fronts?${endOr("design|install|repair|glaz|shutter|sign|refurb|manufactur|lighting|cleaning")})`,
    },
  ],
  ["e commerce", servesShops("e commerce")],
  ["ecommerce", servesShops("ecommerce")],

  // Payments: subsidies, taxes and debts, the devices that take cards, prepaid meters.
  [
    "payment*",
    {
      phrase: ` protection insur|(?<=${WORD}farm payment) scheme|(?<=${WORD}late payment)s? (?:recover|legislat|law(?![a-z])|interest|advice|debt|fees?${END})|${CARD_TERMINALS}`,
    },
  ],
  ["card payment*", { phrase: CARD_TERMINALS }],
  [
    "platnos*",
    {
      after: "bezposredni(?:e|ch|a|ej) dla rol|obszarow|onw(?![a-z])",
      phrase:
        `(?<=${WORD}wnios[a-z]{1,4} o platnos)[a-z]{1,4}${endOr("obszarow|bezposredni(?:e|ch|a|ej)(?![a-z])|koncow|posredni")}|` +
        "(?<=(?:odzyskiwani[ea]|dochodzeni[ea]|windykacj[aei]) (?:zaleglych|niezaplaconych|przeterminowanych|naleznych) platnos)ci(?![a-z])",
    },
  ],
  [
    "platnic*",
    {
      phrase:
        `(?<=(?:${FIRST}|${WORD}(?:wynaj[a-z]{2,3}|sprzedaz|serwis|dzierzaw[ay]|kas[ya] fiskaln[ea] i) )terminal[a-z]{0,3} platnic)z[a-z]{1,3}${endOr("i kas[ya]|dla (?:firm|gastronom|taks)|mobiln|wynaj")}|` +
        `(?<=${WORD}zator[a-z]{0,3} platnic)z`,
      rest: "y(?![a-z])",
    },
  ],
  ["zaliczk*", { after: `alimentac|podatkow|(?:na )?(?:pit|cit)${endOr("[0-9]")}|na podat` }],
  // The device, not its top-up: "Doładowanie licznika przedpłatowego".
  ["prepayment*", { after: `(?:(?:electricity|gas|energy|water|smart|token|key) )?meters?${endOr("install|suppl|replac|repair")}` }],
  [
    "przedplat*",
    {
      phrase:
        `(?<=${WORD}liczniki?(?: (?:energii|pradu|gazu|wody|ciepla))? przedplat)ow[ye]${END}|(?<=(?:montaz|wymian[ay]|instalacj[aei]|sprzedaz) licznik(?:a|ow)(?: (?:energii|pradu|gazu|wody|ciepla))? przedplat)ow|` +
        `(?<!doladowani[a-z]{1,2} przedplat)ow(?:y|e|ych) licznik(?:i|ow|)${endOr("energii|pradu|gazu|wody|ciepla")}|(?<=${WORD}uklad(?:y|ow|) (?:pomiarow[a-z]{1,2} )?przedplat)ow`,
    },
  ],
  ["billing", { phrase: `(?<=${WORD}medical billing)${endOr("and coding|service|compan|outsourc|special|course|training")}` }],
  ["voucher*", { phrase: `(?<=(?:childcare|nhs|nhs optical) voucher)s?${endOr("accepted|welcome|scheme")}` }],
  // Boxes and accounts in a bank, a depository, ashes laid to rest, minerals in the ground.
  [
    "deposit*",
    {
      phrase:
        `(?<=(?:(?:${FIRST}|${WORD}(?:fixed|bank) )term|${WORD}mineral) deposit)s?${END}| protection${endOr("scheme|certificat|service|rule|advice")}| return scheme|(?<=${WORD}safe deposit) box`,
      rest: "or|ion",
    },
  ],
  // Donations: braided hair and cash machines, donors of organs and deeds, a gift before a notary, and what is collected or
  // gathered instead of money.
  ["wplat*", { rest: "a(?:[cjn](?!h)|l)|omat" }],
  [
    "donat*",
    {
      // A parish collects for its organ: "Church organ donations".
      phrase:
        `(?<=(?:${FIRST}organ|${WORD}(?:body|egg|sperm|milk)) donat)ion${endOr("card|awareness|law|coordinat|transplant")}|(?<=${WORD}hair donat)ions?${END}${NO_MONEY_EN}|` +
        `(?:e|ing) (?:your )?hair${endOr("to charity|for wigs")}${NO_MONEY_EN}`,
      rest: "ell|ariusz|yst|yw|yzm",
    },
  ],
  [
    "darowizn*",
    {
      phrase:
        `(?<=(?:${WORD}umow[ae]|[a-z] umow[aey]) darowizn)y?${endOr("mieszkan|nieruchom|dzialk|samochod|u notariusz|notarialn")}|(?<=${WORD}podat(?:ek|ku|ki|kow) od (?:spadkow i )?darowizn)y?(?![a-z])|` +
        `(?<=${WORD}zachow(?:ek|ku) i darowizn)|[ae] (?:nieruchomosci|mieszkania|dzialki)(?![a-z])|[aey]? (?:karmy|wlosow)(?![a-z])${NO_MONEY}`,
    },
  ],
  [
    "zbiork*",
    {
      phrase:
        `[aeio] (?:${GOODS_PL}|${COLLECTED_PL})(?![a-z])${NO_MONEY}|(?<=selektywn[a-z]{1,3} zbiork)|(?<=${WORD}(?:miejsc|punkt)[a-z]{0,3} zbiork)i${endOr("i (?:godzin|wyjazd)|uczestnik|autokar")}|` +
        `[aei] (?:harcersk(?:a|ie|i|iej)|harcerzy|zuchow|zastep(?:u|ow)|gromad(?:y|)|uczestnikow)${endOr("o (?:godz|[0-9])|na (?:parkingu|placu|dworcu|peronie)")}`,
    },
  ],

  // A blog: bliss and blessings, articulation, goods called "artykuły", the articles of a company, the entry fee and the
  // entry in a register, new versions of software.
  [
    "blog*",
    {
      rest:
        "osl|osta[nw]|osc|o(?![a-z])|ie(?![a-z])|i(?:ej|ch|m)(?![a-z])|a (?:cisz|chwil|atmosf)|" +
        // "Kategorie / blogi / relaks" is a list.
        `(?<=(?:${FIRST}|${WORD}na )blog)i (?:relaks|odpoczynek|wypoczynek|spokoj|stan|nastroj|sen|masaz)${endOr("(?:w|przy|dla|na|po|z|i) ")}`,
    },
  ],
  ["article", { plural: true, after: `of (?:association|incorporation|faith${END})` }],
  ["articles", { after: `of (?:association|incorporation|faith${END})` }],
  [
    "artykul*",
    {
      rest: "ac",
      phrase:
        "(?:y|ow|ach|ami) (?:agd(?![a-z])|rtv(?![a-z])|gospodarstw[a-z]* domow|chemii gospodarcz|pierwszej potrzeby|wyposazenia|wiary(?![a-z]))|" +
        // Goods have an adjective in the plural: "Artykuły kosmetycznych ekspertów" are texts, and so are "Porady i artykuły sanitarne".
        `(?<=${FIRST}artykul)y (?:${GOODS_FOR}|(?:(?:${TRADE_GOODS})o (?:${SOLD_GOODS})|${TRADE_GOODS})i?e)${endOr(`(?:i|oraz) (?:${SOLD_GOODS}|psow|kotow|akcesori|opakowania|srodki|sprzet)`)}|` +
        `(?<=(?:${FIRST}|${WORD}(?:nasze|tylko|oferta|katalog) )artykul)y ${PLAIN_GOODS}${endOr("online|z dostaw|(?:i|oraz) chemi")}|` +
        `(?<=${WORD}(?:sprzedaz[ay]?|hurtowni[aei]?|producent|dystrybutor|dostaw[ay]|zakup|rabat(?:y|) na|promocj[ae] na|sklep(?:y|) z) artykul)(?:ow|ach|ami) (?:${GOODS_FOR}|(?:[a-z]{4,12}o )?(?:${SOLD_GOODS})(?:i?ch|ych|ymi|imi))(?![a-z])`,
    },
  ],
  [
    "wpis*",
    {
      after:
        `sakrament|na liste (?:zabyt|unesco|dziedzictw|adwokat|radcow|bieglych)|do (?:rejestr|ewidencj|hipotek|krs(?![a-z])|ceidg|bdo(?![a-z])|${BOOKS_PL})|` +
        `[wz] (?:krs|ceidg|bik)(?![a-z])|w rejestrze (?:dluzn|przedsieb|zabyt|dzialaln)|[wz] ${BOOKS_PL}`,
      rest: "ow[eya](?![a-z])|ow(?:ego|ych|ym|emu)|a(?:c(?!h)|n|l|w)|yw|uj|z",
    },
  ],
  ["updates", { phrase: `(?<=${FIRST}(?:firmware|security|plugin) updates)${endOr("and (?:backup|maint|monitor)|service")}` }],

  // Contact: what touches, not whom to reach, and the "kontakt" in the wall.
  [
    "contact*",
    {
      rest: "less|able|ors?(?![a-z])",
      phrase:
        `(?<=${WORD}skin to skin contact)|(?<=(?:${FIRST}|${WORD}(?:make|making|keep|good) )eye contact)${END}|(?<=${WORD}food contact) (?:material|surface|plastic)|` +
        `(?<=${WORD}(?:full|light|semi) contact) (?:karate|kick|martial|boxing|sparring|fighting)| cent(?:re|er)s? outsourc| (?:lens|dermatitis)|` +
        ` (?:adhesive|glue)s?${endOr("tape|remov")}| grills?${endOr("rental|hire|repair|plate|with")}| juggling${endOr("workshop|show|class|lesson|ball|perform")}| improv(?:isation)?${endOr("class|workshop|jam|lesson")}|` +
        // "Contact sports club" asks to be put through to it.
        ` sports?${endOr(`(?:training|injur[a-z]*|class(?:es)?|gear|lessons?|tournaments?|competitions?|photos?|today)${endOr("for|and")}|for (?:kids|children|teen|women|men|adults|beginners|everyone|all)(?![a-z])`)}`,
    },
  ],
  [
    "kontakt*",
    {
      after: "skora do skory|ze? (?:natura|przyroda|zywa kultura|zwierzetami|konmi|koniem|zus|zywnoscia)(?![a-z])|z urzed[a-z]* skarb",
      rest: "ron|or",
      phrase:
        `${TOUCHES_PL}(?:ow(?:e|ego|ym) (?:zoo|minizoo|karate)(?![a-z])|ow(?:e|y|ych) sport(?:y|ow|)(?![a-z]))|ow(?:e|ego|ym) zapaleni[a-z]{1,2} skor|` +
        `(?:y|ow) (?:i (?:wlaczni|gniazd)|elektryczn)|(?:u|ow) z zywnosc|` +
        `(?<=${WORD}(?:sport(?:y|u|ow|)|karate|alergi[aei]|klej(?:e|ow|u|)|grill(?:e|a|ow|)|gniazd(?:a|o|)|gniazdek|zoo|minizoo) kontakt)ow[a-z]{1,3}(?![a-z]| (?:${OF_ADDRESS_PL}))|` +
        `(?<=(?:gniazd(?:a|)|gniazdek|gniazdka|wlacznik(?:i|ow)) i kontakt)(?:y|ow)${END}|(?<=montaz kontakt)ow(?![a-z])`,
    },
  ],
  ["inquir*", { phrase: `y (?:based|led)${endOr("learn|teach|project|educat|curricul|science|lesson")}|(?<=${WORD}public inquir)y (?:archive|report|transcript|hearing|evidence|law|into)` }],
  ["enquir*", { phrase: `y (?:based|led)${endOr("learn|teach|project|educat|curricul|science|lesson")}` }],
  ["formularz*", { after: "samokopiuj", phrase: `(?<=${WORD}druk formularz)y${END}` }],

  // Accounts: the circus, the books of a firm and a bank, what an office or a parish enters in its registers.
  ["konto*", { rest: "r|tek" }],
  ["konta", { after: `oszczednosc|ksiegowe${END}` }],
  [
    "account",
    {
      plural: true,
      phrase:
        // "User management / accounts" are of the users.
        `(?<=(?:${WORD}(?:annual|statutory|final|year end)|${FIRST}management) account)s${endOr("preparation|and (?:tax|audit|payroll|bookkeep|vat)|for (?:limited|small|charit)")}|` +
        `(?<=${WORD}(?:savings|escrow|key) account)s?${endOr("manage")}|(?<=${WORD}(?:statement of|annual reports? and|bookkeeping and) account)s${END}|s? (?:payable|receivable)|s preparation`,
    },
  ],
  [
    "registration",
    {
      plural: true,
      before: "birth|death|voter|vat|trademark|trade mark|land",
      after: "of (?:births|deaths|marriages|a (?:birth|death|marriage))",
      // Not for an event, nor in the account of a customer: "Car registration for the rally".
      phrase: `(?<=${WORD}(?:marriage|vehicle|car) registration)s?${endOr("for imported|document|service|certificat|plate|tax(?![a-z])|transfer|abroad")}`,
    },
  ],
  [
    "register",
    {
      plural: true,
      before: "cash",
      after: `a (?:birth|stillbirth|death|marriage)${endOr("online|at |in |with |and ")}|office${endOr("ceremon|wedding|appointment")}`,
      // One of them alone may be the sign-up of a parish: "Baptism / register".
      phrase: `(?<=${WORD}(?:parish|marriage|baptism) register)(?:s${END}|s? (?:archive|search|office|entries|from [0-9]|of (?:birth|baptism|marriage|death|burial)))`,
    },
  ],
  [
    "rejestrac*",
    {
      // Not for an event or a repair, nor in the account of a customer: "Rejestracja aut na przegląd", "Rejestracja spółek w portalu".
      after:
        `urodzen(?:ia|)(?![a-z])|zgon(?:u|ow)(?![a-z])|malzenstwa(?:${END}| zawart)|malzenstwa? (?:w (?:usc|urzedz)|zagraniczn)|pobytu (?:czasow|stal|cudzoziem|obywatel)|czasu prac|dzialalnosci(?: gospodarcz|${END}| w (?:ceidg|urzedz))|jako (?:platnik|podatnik)|znak(?:u|ow)${endOr("towar|graficzn|slown|firmow")}|` +
        `spolki${END}|spol(?:ek|ki) (?:z o |akcyjn|komandyt|jawn|cywiln|w (?:krs|s24|ue|uk|usa|anglii|czechach|estonii|niemczech|irlandii|holandii)(?![a-z])|na (?:cyprze|malcie|slowacji|litwie|lotwie|ukrainie|wegrzech)(?![a-z]))|` +
        `(?:aut|(?:pojazd|samochod)ow)${endOr("z (?:zagranic|niemiec|usa|ue|unii|belg|franc|holand)|sprowadz|zabytk|w (?:urzedz|wydzial|starostw)|i (?:ubezpiecz|tablic)")}`,
    },
  ],

  // Booking: a name or a domain kept free, who is made a director, the plan of a factory, the priest who calls on families.
  ["rezerwac*", { after: `znak(?:u|ow) (?:towar|graficzn|slown)|nazwy?(?![a-z])|domen(?:y|)${endOr("internet|i (?:hosting|nazw)")}` }],
  ["reservation*", { after: "of (?:title|rights)(?![a-z])" }],
  ["appointment*", { after: "of (?:an? )?(?:director|trustee|administrator|executor|guardian|auditor)|setting (?:service|agenc|compan|for b2b)" }],
  ["scheduling", { phrase: `(?<=${FIRST}production scheduling)${endOr("software|service|consult|and (?:planning|cost|control)")}` }],
  ["wizyta", { phrase: visit("wizyta", "duszpastersk|biskup") }],
  ["wizyty", { phrase: visit("wizyty", "duszpastersk|studyjn") }],

  // Newsletter: a queue for a place, not for an announcement. The list of a dance school is one for the next course.
  [
    "waiting list*",
    {
      phrase:
        `(?<!${WORD}(?:sign(?:ing)? ?up (?:for|to)|join(?:ing)?|(?:notify|tell|email) [a-z ]{0,30}) (?:(?:a|the|our|your) )?(?:[a-z]{1,12} )?waiting list)(?!${TOLD})` +
        `(?:(?<=${WORD}(?:nursery|(?:${FIRST}|(?:primary|secondary|infant|junior|pre|boarding|special) )school|housing|puppy|kitten) waiting list)|` +
        `s? for (?:${YOUNG_ANIMALS}|(?:${PLACE_IN_SCHOOL})?(?:nurser(?:y|ies)|preschool|pre school|kindergarten|school)(?: places?)?${END}))`,
    },
  ],
  ["lista oczekujac*", { after: `(?!${TOLD_PL})(?:${QUEUE_PL})` }],
  ["liste oczekujac*", { after: `(?!${TOLD_PL})(?:${QUEUE_PL})` }],
  ["listy oczekujac*", { after: `(?!${TOLD_PL})(?:${QUEUE_PL})` }],

  // Languages: who speaks two, and the multi-core processor.
  ["bilingual", { phrase: speaks("bilingual") }],
  ["multilingual", { phrase: speaks("multilingual") }],
  ["dwujezyczn*", { phrase: speaksPl("dwujezyczn") }],
  ["wieloj*", { phrase: speaksPl("wieloj", "ezyczn"), rest: "a" }],

  // Chat: a hide of a photographer, a talk over coffee, the chatbots a software firm builds.
  ["czat*", { rest: "own" }],
  [
    "chat",
    {
      plural: true,
      phrase:
        `(?<=${WORD}(?:(?:coffee|tea|cake|knit|stay|walk) and|chit|(?:drop|pop|come|call) in for a) chat)s?${endOr("morning|afternoon|group|session|club|(?:over|with) (?:a )?(?:coffee|tea|cake)")}|` +
        `(?<=${FIRST}chat) and coffee${endOr("morning|afternoon")}`,
    },
  ],
  ["chatbot*", { phrase: `(?<=(?:tworzenie|wdrazanie|budowa|projektowanie) chatbot)ow${END}` }],

  // Search: a lamp, rescuers, headhunters, the ranking in Google, animals that look for a home, leaks.
  [
    "search*",
    {
      before: "executive|leak",
      rest: "light",
      phrase:
        ` and rescue${endOr("team|service|training|operation|equipment|drone|helicopter|volunteer|mission|unit|exercise")}|` +
        `(?<=${FIRST}search) and selection${endOr(`of (?:candidates|staff|employees|executives|managers|personnel)${END}|service|consult|process`)}|` +
        `(?<=${WORD}(?:job|career) search) coach(?:ing|es)?${END}|(?<=${WORD}(?:animals|dogs|cats|pets|puppies|kittens) search)ing for (?:(?:a|an|their|new|loving|good|forever) ){0,4}(?:homes?|famil(?:y|ies)|owners?)${END}|(?<=${WORD}soul search)ing|` +
        `(?<=${FIRST}search) (?:warrants?|party)${END}|(?<=(?:${FIRST}|${WORD}(?:google|bing|paid) )search) (?:advertising|marketing)${endOr("agency|service|campaign|consult|strateg|management")}|(?<=${FIRST}paid search)${endOr("campaign|ads(?![a-z])|advertis|marketing|management|agency")}|` +
        " engine (?:optimi[sz]ation|marketing|positioning)",
    },
  ],
  [
    "wyszukiw*",
    {
      phrase:
        `(?<=(?:reklam[ay]?|kampani[aei]|widocznosc|widocznosci|pozycjonowani[ea]) w wyszukiw)ar(?:ce|kach)${endOr("google|internet|bing")}|(?<=optymalizacj[aei] pod wyszukiw)ark[ia]${endOr("google|internet")}|` +
        "ani[a-z]{1,2} (?:wyciek|nieszczel)",
    },
  ],
  [
    "szukaj*",
    {
      // "Kupujący szukają domów" on a portal.
      phrase:
        `a(?<=${WORD}(?:psy|psiaki|koty|kociaki|kocieta|kroliki|zwierzaki|zwierzeta|szczeniaki|szczenieta) szukaja) (?:(?:nowego|nowych|kochajacego|kochajacych|cieplego) )?(?:dom(?:u|ow)|rodzin[y]?|opiekun(?:a|ow)|wlascicieli?)(?![a-z])`,
      rest: "ac",
    },
  ],

  // Visits counted: the results of a team or a parish, laboratory analysis.
  [
    "statystyk*",
    {
      phrase:
        `(?<=(?:strzelcy|tabela|terminarz) i statystyk)i${END}|` +
        `[a-z]{0,3} (?:druzyn|mecz|zawodni|lig(?:i|a|owe|owych)?(?![a-z])|sezonu(?![a-z])|gracz|rozgryw|turniej|bramek|bramkow|bramkarz|strzel(?:c|ec)|koszykar|pilkar|siatkar|adopc|urodzen|bezroboc|demograf|(?:parafi(?:i|alne)|gminy|schroniska)${END})[a-z]*` +
        "(?![a-z]|(?: [a-z]+){0,4} (?:odwiedz|wejsc|wyswietl|klikn|ruch|(?:i|oraz) stron))",
    },
  ],
  ["analityk*", { after: `medyczn|laborator|chemicz|sportow[a-z]{1,2}${END}|finansow[a-z]{1,2}${END}|predykc[a-z]{1,5}${END}|obrazu${END}` }],
  [
    "analytic*",
    {
      phrase: `(?<=(?:${WORD}(?:match|predictive)|${FIRST}(?:player|people|hr)) analytic)s${endOr("for (?:clubs|teams|coaches)|service|consult")}|al (?:laborator|balance|chemi|test)`,
    },
  ],

  ["galeri*", { after: "handlow(?:a|e|ej|ych)(?![a-z])", rest: "owiec" }],

  // Downloads: blood and samples, the data of a lorry.
  [
    "pobierani*",
    {
      after:
        "krwi(?![a-z])|wymaz|nasieni|moczu|odcisk|danych z tacho|materialu (?:do bada|biolog|genet)|" +
        "prob(?:ek|ki) (?:gruntu|gleb|wody|sciek|osad|powietrza|zywnosci|krwi|moczu|dna|betonu|asfalt|paliw|srodowisk|laborator|(?:material(?:u|ow) )?(?:do bada|biolog|genet))",
    },
  ],
  ["download*", { phrase: `(?<=${WORD}(?:tacho|tachograph|driver card) download)(?:s (?:service|tool|kit)|${endOr("service|tool|kit|device")})`, after: "from tacho" }],

  // A map of the place: thoughts and dreams, old and surveyed maps, the plumber who finds a leak, the visit at the customer's
  // home, the building of roads.
  [
    "map",
    {
      plural: true,
      before: "mind",
      phrase:
        `(?<=(?:${WORD}antique|${FIRST}old) map)s${END}|(?<=(?:starych|dawnych) map)${END}|(?<=aktualizacj[aei] map) (?:nawig|gps|samochod|w nawig)|(?<=${FIRST}(?:treasure|body) map)| reading (?:for|course|skill|lesson|class|and (?:compass|navigation))| and compass`,
    },
  ],
  ["mapa*", { after: MAPS_PL }],
  ["mapy", { phrase: `(?<=(?:czytani[ae]|stare|dawne) mapy)${END}`, after: MAPS_PL }],
  ["directions", { phrase: `(?<=${FIRST}stage directions)${END}` }],
  [
    "lokalizac*",
    {
      // What is found in the ground or in a wall. A town shows faults on a map or lets people mark them there, and
      // "Lokalizacja / awarie" are two pages.
      phrase:
        `(?<!${lately("zglosz|zglos|zglasz|zaznacz|wskaz")}lokalizac)[a-z]{1,4} (?:(?:wyciek|przeciek|przewod|przylacz)(?:u|a|y|ow|)|zator(?:u|ow)|nieszczelnosci|zwarc(?:ia|)|rur|studzien(?:ek|ki)|kabl(?:i|a)|infrastruktury podziemnej|podziemnych instalacji|` +
        `(?:uster(?:ki|ek)|uszkodzen(?:ia|)|awarii) (?:kabl|rur|instalacj|sieci|przewod|przylacz|wodociag|kanaliz|podziemn)[a-z]*)(?![a-z]|${soon(6, "na map|w aplikac|online|zdjeci|opis|formularz|pinezk|zglosz|zglas")})`,
      after: "oprogram|mikrocz|zyl(?![a-z])",
    },
  ],
  ["lokalizator*", { after: `gps${END}|kabl` }],
  [
    "dojazd*",
    {
      phrase:
        `(?<=${FIRST}(?:koszt|koszty) dojazd)u${END}|(?<=(?:fryzjer|barber|kosmetyczka|makijaz|masaz|fizjoterapeuta|trener|animator|weterynarz|groomer) z dojazd)em${endOr("do ")}|` +
        `(?<=${WORD}(?:budow[aye]|remont(?:y|u|)|utwardzani[ea]|wykonani[ea]|wykonywani[ea]|napraw[ay]|odsniezani[ea]) drog(?:i|) dojazd)ow(?:ych|ej)(?! do |[a-z])|` +
        // "Kontakt / dojazd / 24h" is a list.
        `(?<=(?:${FIRST}|${WORD}(?:szybki|ekspresowy|darmowy|bezplatny) )dojazd) (?:gratis|24 ?h)(?![a-z])`,
      after:
        "w cenie|wliczon|0 zl|(?:mechanika|serwisanta|hydraulika|pogotowia)(?![a-z])|na miejsce awari|" +
        "do (?:(?:domu )?(?:klient|pacjent|chor(?:ego|ej|ych)(?![a-z]))|uczni(?:a|ow)(?![a-z])|pa(?:nny|na|ry) mlod|zwierz(?:ecia|aka)|awari|kazd[a-z]* (?:klient|pacjent|chor(?:ego|ej)(?![a-z])|zlecen))|" +
        `do (?:kazdego )?domu${END}`,
    },
  ],
]);
