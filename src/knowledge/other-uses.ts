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
 * "/" and "-" are spaces here, so `before` also sees the thing named before a slash: "Alergie / kontakt" is no contact
 * allergy, and that row asks for the adjective.
 */
export type OtherUse = { before?: string; after?: string; phrase?: string; rest?: string; plural?: true };

/** What of a website has two languages, in English and in Polish. "On site" is a place. */
const SITE = "(?:web|(?<! on )site|page(?!ant)|portal|platform|intranet|apps?(?![a-z])|blog|chat|content|version|shop|store|newsletter)";
const SITE_PL = "(?:stron|witryn|serwis|portal|platform|podstron|aplikacj|blog|czat|tresc|opis|wersj|sklep|menu|newsletter)";
/** One of the words begun by `words`, unless the website is named within three words ("Bilingual school booking website"). */
const notOfSite = (words: string): string => `(?:${words})[a-z]*(?![a-z]|(?: [a-z]+){0,2} (?:${SITE}|${SITE_PL}))`;

/** People, schools and events with two languages: the languages are spoken there, and the site may have one. */
const SPEAK_LANGUAGES = notOfSite("nurser|preschool|pre school|kindergarten|school|class(?!if|ic)|education|child|famil|storytime|wedding|celebrant|staff|recruit|nann|employee|candidate|call cent|customer (?:support|service)|label");
const SPEAK_LANGUAGES_PL = notOfSite("przedszkol|zlob|szkol|oddzial|klas(?!y[cfk])|edukac|naucz|wychow|dziec|rodzin|wesel|konferans|opiekun|personel|pracowni|infolini|etykiet|obslug[a-z]* (?:klient|gosc)");
/** Only the nominatives: "Strona szkoły dwujęzyczna" is a site in two languages. */
const SCHOOLS_PL = "przedszkole|zlobek|szkola|liceum|klas[ay]|oddzialy?|edukacja|nauczanie|wychowanie";
/**
 * The other meaning of a Polish adjective of languages: right behind a school, or right before who speaks them. Not where the
 * adjective belongs to a site, right behind it ("Strona dwujęzyczna szkoły") or before it ("Szkoła / dwujęzyczna strona").
 */
const speaksPl = (adjective: string): string =>
  `(?<!(?<![a-z0-9])(?:(?:stron|witryn|serwis|portal|platform|podstron|wersj)[a-z]*|menu)(?: internetow[a-z]*)? ${adjective})` +
  `(?:(?<=(?<![a-z0-9])(?:${SCHOOLS_PL}) ${adjective})[a-z]*(?![a-z]| ${SITE_PL})|[a-z]* ${SPEAK_LANGUAGES_PL})`;

/** A queue for a place, a flat or an animal. */
const QUEUE_PL = "do (?:zlob|przedszkol|szkol(?!en))|na (?:szczeni|koci(?:ak|at|et)|mieszkan)";

/** Money beside the goods that are collected: "Zbiórka karmy, koców i pieniędzy". */
const AND_MONEY = "(?: \\|| [a-z]+){0,3} (?:i|oraz|lub|albo) (?:pieni|funduszy|srodk[a-z]*(?! (?:czyst|higien|opatrun)|[a-z]))";

/** The maps a surveyor draws, and pictures that only have the name of a map. */
const MAPS_PL = "mysli|marzen|ciala|skory|cery|ryzyka(?! powodz)|i (?:kompas|busol)|do celow projekt|sytuacyjn|zasadnicz|ewidencyjn|geodezyjn";

/** The parcels, books and stores of other shops: "Fulfilment for e-commerce" is a service. */
const SERVES_SHOPS: OtherUse = {
  before: "prawo|(?:fulfil[a-z]*|ksiegowosc|logistyka|magazynowanie|opakowania) dla|(?:fulfil[a-z]*|accounting|logistics|packaging) for",
  after: "(?:fulfil|logisti|accounting|packaging)[a-z]*(?! (?:shop|store|integrat|sync|option|module|plugin)|[a-z])|law(?![a-z])",
};

/**
 * Keywords with another meaning: products whose name is an ordinary word too ("sanity checks", "town square"), and words
 * of a function that are something else in a trade ("golf cart", "statystyki meczów"). Not a full list: any other use counts
 * as the product or function. A phrase that is as often the function has no row ("Talent search", "Company registration").
 */
export const ORDINARY_USES: ReadonlyMap<string, OtherUse> = new Map<string, OtherUse>([
  // Products.
  ["sanity", { after: "check|test" }],
  [
    "payload",
    {
      before: "request|response|json|xml|api|http|webhook|event|data|form|page|initial|javascript|js|total|max|maximum",
      after: "size|limit|under|below|over|weight|budget|of|validation",
    },
  ],
  [
    "square",
    {
      before: "town|market|city|village|public|main|central|per|on the|at the|in the",
      after: "met|foot|feet|inch|kilomet|m |km|cm|image|photo|picture|logo|icon|crop|format|layout|shape|corner|tile|grid|button|thumbnail",
    },
  ],
  ["paddle", { before: "stand up|kayak|canoe", after: "tennis|board|boat|court|steamer|sport|club" }],
  ["mews", { before: "cobbled|converted|historic|quiet|victorian|in a", after: "house|home|cottage|street|apartment|flat|building|development" }],
  ["acuity*", { before: "visual|hearing|mental" }],
  ["hugo", { after: "boss" }],

  // A shop: basketball, baskets for gifts, Easter and graves; carts that drive or sell; the hour a guest leaves the hotel;
  // who fits out shops or serves them.
  [
    "koszyk*",
    {
      before: "wiklin[a-z]*|(?<!(?:kart[a-z]*|bon[a-z]*) )prezentow[a-z]*|upominkow[a-z]*|swiateczn[a-z]*|swieceni[a-z]*|wielkanocn[a-z]*|piknikow[a-z]*|kwiatow[a-z]*",
      after: "wiklin|prezent|upomin|swiat|wielkan|piknik|kwiat|z kwiat|ze znicz|pogrzeb|funeral|ratunk|rattan|pleci|dla (?:kota|psa)(?![a-z])",
      rest: "ar|ow[a-z]",
    },
  ],
  [
    "cart",
    {
      plural: true,
      before: "golf|food|coffee|ice cream|hot dog|candy|sweet|popcorn|prosecco|gin|horse|horse and|pony|pony and|donkey|hand|luggage|go",
      after: "racing|hire|rental|rides|driving|track(?!ing|er)",
    },
  ],
  ["checkout*", { before: "check in and|check in|late|early", phrase: " (?:time|hour|until|till|before|policy|[0-9])" }],
  ["shop", { plural: true, after: "fitting|fitter|front(?!end| (?:door|page|end))" }],
  ["e commerce", SERVES_SHOPS],
  ["ecommerce", SERVES_SHOPS],

  // Payments: subsidies, taxes and debts, the devices that take cards, prepaid meters.
  ["payment*", { after: "protection insur|terminal", phrase: "(?<=farm payment) scheme|(?<=(?:late|interim) payment)s?(?! (?:online|by card|reminder)|[a-z])" }],
  ["card payment*", { after: "terminal" }],
  ["platnos*", { before: "wnios[a-z]* o|odzyskiwan[a-z]*|niezaplacon[a-z]*", after: "bezposredni[a-z]* dla rol|obszarow|onw(?![a-z])" }],
  ["platnic*", { before: "(?<!bramk[a-z]* i )terminal[a-z]*|zator[a-z]*", rest: "y(?![a-z])" }],
  ["zaliczk*", { after: "alimentac|podatkow|(?:na )?(?:pit|cit)(?![a-z])|na podat" }],
  ["prepayment*", { after: "(?:[a-z]+ )?meter" }],
  ["przedplat*", { before: "licznik[a-z]*|licznik[a-z]* [a-z]+|uklad[a-z]*", after: "liczni" }],
  ["billing", { before: "medical" }],
  ["voucher*", { before: "childcare|nhs|optical" }],
  // Boxes and accounts in a bank, a depository, ashes laid to rest, minerals in the ground.
  ["deposit*", { before: "term|mineral", after: "protection|return scheme|account", phrase: "(?<=safe deposit) box", rest: "or|ion" }],
  // Donations: braided hair and cash machines, donors of organs and deeds, a gift before a notary, and what is collected or
  // gathered instead of money.
  ["wplat*", { rest: "a(?:[cjn](?!h)|l)|omat" }],
  ["donat*", { before: "(?<!(?:church|pipe) )organ|hair|body|egg|sperm|milk", phrase: "(?:e|ing) (?:your )?hair(?![a-z]| (?:or|and) money)", rest: "ell|ariusz|yst|yw|yzm" }],
  ["darowizn*", { before: "umow[a-z]*|podat[a-z]* od|(?:spadek|spadk[a-z]*) i|zachow[a-z]* i", after: `nieruchomosci|mieszkania|dzialki|i spad|(?:karmy|wlosow)(?!${AND_MONEY})` }],
  [
    "zbiork*",
    {
      before: "miejsc[a-z]*|punkt[a-z]*|selektywn[a-z]*",
      after:
        "(?:selektywn|odpad|smieci|elektro|makulatur|surowc|zuzyt|bateri|plastik|nakret|opakowan|zlom|gruzu|choinek|" +
        "tekstyl|odziez|ubran|kocow|zabawek|ksiazek|przybor|zywnosc|karmy|lekow|darow(?![a-z]| pieniez)|krwi|podpis|" +
        `zboz|plonow|mleka|harcer|zuch|gromad|druzyn|zastep|uczestnik)[a-z]*(?!${AND_MONEY}|[a-z])`,
    },
  ],

  // A blog: bliss and blessings, articulation, goods called "artykuły", the articles of a company, the entry fee and the
  // entry in a register, new versions of software.
  ["blog*", { rest: "osl|osta[nw]|osc|o(?![a-z])|ie(?![a-z])|i(?:ej|ch|m)(?![a-z])|i (?:relaks(?!acyjn)|odpocz|wypocz|spokoj|stan(?![a-z])|nastroj|sen(?![a-z])|masaz(?!yst))|a (?:cisz|chwil|atmosf)" }],
  ["article", { plural: true, after: "of (?:association|incorporation|faith)" }],
  ["articles", { after: "of (?:association|incorporation|faith)" }],
  [
    "artykul*",
    {
      rest: "ac",
      phrase:
        // Goods have an adjective in the plural: "Artykuły szkolnego psychologa" and "Artykuły kosmetycznych ekspertów" are texts.
        "(?<!porad[a-z]* (?:i|oraz) artykul)[a-z]* (?:agd|rtv|gospodarstw[a-z]* domow|chemii gospodarcz|pierwszej potrzeby|wyposazenia|wiary(?![a-z])|dla (?:zwierzat|niemowl|psow|kotow)|" +
        "(?:biurow|spozywcz|papiernicz|pismiennicz|szkoln|dzieciec|plastyczn|higienicz|sanitarn|kosmetyczn|drogeryjn|fryzjersk|chemiczn|czystosciow|jednorazow|opakowaniow|" +
        "przemyslow|budowlan|elektryczn|hydrauliczn|instalacyjn|metalow|srubow|sciern|wykonczeniow|dekoracyjn|reklamow|promocyjn|zoologiczn|jezdzieck|pogrzebow|dewocyjn)" +
        "(?:ie?|[eoy]|(?<=artykul(?:ow|ach) [a-z]{1,20})[iy]ch|[iy]mi?)(?![a-z]))",
    },
  ],
  [
    "wpis*",
    {
      after: "sakrament|na list|do (?:rejestr|ewidencj|ksieg|ksiag|zlotej ksi|hipotek|krs|ceidg|bdo)|[wz] (?:rejestr|ksie[dg]|krs|ceidg|bik(?![a-z]))",
      rest: "ow[eya](?![a-z])|ow(?:ego|ych|ym|emu)|a(?:c(?!h)|n|l|w)|yw|uj|z",
    },
  ],
  ["updates", { before: "software|firmware|security|plugin" }],

  // Contact: what touches, not whom to reach, and the "kontakt" in the wall.
  [
    "contact*",
    {
      before: "skin to skin|eye|light|semi",
      rest: "less|able|ors?(?![a-z])",
      phrase:
        "(?<=food contact) material|(?<=full contact) (?:karate|kick|martial)| cent(?:re|er)s? (?:outsourc|service|solution)|" +
        " (?:lens|sport(?!s? (?:department|office|director|editor|desk))|(?:karate|kick ?box[a-z]*|martial arts?)(?![a-z]| (?:club|school|coach|trainer|instructor|teacher|team))|adhesive|glue|cement|grill|dermatitis|juggling|improv)",
    },
  ],
  [
    "kontakt*",
    {
      after: "skora do skory|ze? (?:natura|przyroda|zywa kultura|zwierzetami|konmi|koniem|zus|us|zywnoscia)(?![a-z])|z urzed[a-z]* skarb",
      rest: "ron|or",
      phrase:
        "ow[a-z]* (?:sport|zapal|karate)|ow(?:e|ego|ym) zoo|(?:y|ow) (?:i (?:wlaczni|gniazd)|elektryczn)|(?:u|ow) z zywnosc|" +
        "(?<=(?:sport[a-z]*|karate|alergi[a-z]*|klej[a-z]*|grill[a-z]*|gniazd[a-z]*|zoo|minizoo) kontakt)ow[a-z]|" +
        "(?:y|ow)(?<=(?:gniazd[a-z]*|wlacznik[a-z]*) i kontakt(?:y|ow)|(?:montaz|wymiana|naprawa) kontaktow)(?![a-z])",
    },
  ],
  ["inquir*", { phrase: "y (?:based|led)|(?<=public inquir)y" }],
  ["enquir*", { phrase: "y (?:based|led)" }],
  ["formularz*", { after: "samokopiuj", phrase: "(?<=druk formularz)y(?![a-z])" }],

  // Accounts: the circus, the books of a firm and a bank, what an office or a parish enters in its registers.
  ["konto*", { rest: "r|tek" }],
  ["konta", { after: "osobist(?:e|ego)(?! (?:dla )?(?:klient|uzytkown|pacjent|czlonk|uczni|kursant)|[a-z])|oszczednosc|ksiegow(?!ych)" }],
  [
    "account",
    {
      plural: true,
      before: "annual|statutory|final|year end|(?<![a-z] )management|savings|deposit|escrow|key|statement of|annual reports? and|report and|bookkeeping and",
      after: "payable|receivable|preparation|and annual report",
      phrase: "(?<=(?:church|charity) account)s?(?![a-z0-9]| for (?:member|donor|volunteer|parishioner|supporter))",
    },
  ],
  [
    "registration",
    {
      plural: true,
      before: "birth|death|voter|vat|trademark|trade mark|land",
      after: "of (?:births|deaths|marriages|a (?:birth|death|marriage))",
      // Not for an event: "Car registration for the rally".
      phrase: "(?<=(?:marriage|vehicle|car) registration)s?(?! for (?:the|an?|our) |[a-z0-9])",
    },
  ],
  ["register", { plural: true, before: "parish|marriage|baptism|cash", after: "a (?:birth|stillbirth|death|marriage)(?![a-z])|office(?![a-z])" }],
  [
    "rejestrac*",
    {
      // Not for an event or a repair, nor in the account of a customer: "Rejestracja aut na przegląd", "Rejestracja spółek w portalu".
      after:
        "urodze|zgon|malzenst[a-z]*(?! na |[a-z])|pobytu|spol(?:ek|ki)(?![a-z]| w (?:panel|portal|system|serwis|aplikacj))|znak|czasu prac|dzialalnosc|jako (?:platnik|podatnik)|" +
        "(?:aut|(?:pojazd|samochod)[a-z]*)(?! (?:(?:na|do|online)(?![a-z])|klient|w (?:panel|portal|system|serwis|aplikacj))|[a-z])",
    },
  ],

  // Booking: a name or a domain kept free, who is made a director, the plan of a factory, the priest who calls on families.
  ["rezerwac*", { after: "znak|nazwy|nazw(?![a-z])|domen" }],
  ["reservation*", { after: "of (?:title|rights)" }],
  ["appointment*", { after: "of (?:an? )?(?:director|trustee|administrator|executor|guardian|auditor)|setting(?!s)" }],
  ["scheduling", { before: "production|construction|project" }],
  ["wizyta", { after: "duszpastersk|biskup" }],
  ["wizyty", { after: "duszpastersk|studyjn" }],

  // Newsletter: a queue for a place, not for an announcement.
  ["waiting list*", { before: "nursery|(?<!(?:dance|riding|summer|swim|cooking|language|music|driving|ski) )school|housing|puppy|kitten", after: "for (?:nurser|pupp|kitten|a (?:place(?! (?:on|in|at) (?:the|a|our) (?!nurser|preschool|pre school|kindergarten|school|care))|puppy|kitten))" }],
  ["lista oczekujac*", { after: QUEUE_PL }],
  ["liste oczekujac*", { after: QUEUE_PL }],
  ["listy oczekujac*", { after: QUEUE_PL }],

  // Languages: who speaks two, and the multi-core processor.
  ["bilingual", { after: SPEAK_LANGUAGES }],
  ["multilingual", { after: SPEAK_LANGUAGES }],
  ["dwujezyczn*", { phrase: speaksPl("dwujezyczn") }],
  ["wieloj*", { phrase: speaksPl("wieloj"), rest: "a" }],

  // Chat: a hide of a photographer, a talk over coffee, the chatbots a software firm builds.
  ["czat*", { rest: "own" }],
  ["chat", { plural: true, before: "coffee and|tea and|cake and|knit and|stay and|walk and|chit|in for a", after: "and coffee" }],
  ["chatbot*", { after: "development", phrase: "(?<=(?:tworzenie|wdrazanie|budowa|projektowanie) chatbot)ow" }],

  // Search: a lamp, rescuers, headhunters and lawyers, the ranking in Google, animals that look for a home, leaks.
  [
    "search*",
    {
      before: "executive|paid|patent|trademark|trade mark|land registry|conveyancing|leak|drain",
      rest: "light",
      phrase:
        " and (?:rescue|selection(?! (?:filter|of (?!candidate|staff|employee|executive|manager|personnel))))|(?<=(?:job|career) search) coach|(?<=(?:animals|dogs|cats|pets|puppies|kittens|soul) search)ing(?! by )|" +
        " (?:warrant|party(?! )|dogs?(?![a-z ])|dog training|(?:advertising|marketing)(?! (?:material|space|job|offer)))| engine (?:optim|market|position|rank)",
    },
  ],
  ["wyszukiw*", { before: "(?:reklam[a-z]*|kampani[a-z]*|widocznosc[a-z]*|pozycjonowani[a-z]*) w|optymalizacj[a-z]* pod", phrase: "ani[a-z]* (?:wyciek|uster|nieszczel)" }],
  ["szukaj*", { phrase: "a (?:[a-z]+ )?(?:dom(?:u|ow)?(?![a-z])|rodzin|opiekun|wlascicie)", rest: "ac" }],

  // Visits counted: the results of a team or a parish, laboratory and business analysis.
  [
    "statystyk*",
    {
      phrase: "(?<=(?:strzelcy|tabela|terminarz) i statystyk)[a-z]*(?! (?:odwiedz|stron|ruch|wejsc)|[a-z])",
      after: "druzyn|mecz|zawodni|lig|sezon|gracz|rozgryw|turniej|spotkan|bramk|strzelc|koszykar|pilkar|siatkar|klubu|parafi(?!aln[a-z]* stron)|gminy|schronisk|adopc|urodzen|bezroboc|demograf",
    },
  ],
  ["analityk*", { after: "medycz|laborator|chemicz|sportow|biznes[a-z]*(?!(?: na)? (?:stron|witryn)|[a-z])|finans|predykc|przemysl|obraz|danych(?! (?:o|z|ze) |(?: na)? (?:stron|witryn|odwiedz|uzytkown|ruch|klient))" }],
  [
    "analytic*",
    {
      before: "match|(?<!video )player|predictive|people|hr",
      phrase:
        "(?<=(?<!(?:site|customer|visitor|traffic|user|personal|google) )(?:data|business) analytic)s(?! (?:on|of|for) (?:the |our )?(?:web|site|visitor)|[a-z])|" +
        "al (?:laborator|balance|chemi|test)",
    },
  ],

  ["galeri*", { after: "handlow", rest: "owiec" }],

  // Downloads: blood and samples, the data of a lorry.
  ["pobierani*", { after: "krwi(?![a-z])|wymaz|nasieni|mocz|odcisk|prob(?:ek|ki)(?! (?:dzwiek|audio|muzy|glos|nagran|tekst|ksiaz|e ?book|utwor|czcion|font|wideo|film|kurs|material[a-z]* (?:pdf|wideo|audio|eduk|szkol)|kart|pdf))|material[a-z]* (?:do bada|biolog|genet)|danych z tacho" }],
  ["download*", { before: "tacho[a-z]*|driver card", after: "from tacho" }],

  // A map of the place: thoughts and dreams, old and surveyed maps, the plumber who finds a leak, the visit at the customer's
  // home, the building of roads.
  ["map", { plural: true, before: "mind|treasure|body|antique|(?<!interactive )(?:old|historic)|starych|dawnych|aktualizacj[a-z]*", after: "reading(?! room)|and compass|collection(?! point)" }],
  ["mapa*", { after: MAPS_PL }],
  ["mapy", { before: "czytani[ae]|stare|dawne", after: MAPS_PL }],
  ["directions", { before: "stage|career" }],
  [
    "lokalizac*",
    {
      after:
        "wyciek|przeciek|nieszczel|uster|uszkodz|awari|zwarc|zatorow|rur(?![a-z])|przylacz|studzien(?:ek|ki)|przewod(?!nik)|kabl|infrastruktury podziemn|podziemnych instal|" +
        "oprogram|(?:gier|gry)(?! (?:teren|miejsk|plener))|pojazd[a-z]* gps|gps (?:flot|pojazd)|mikrocz|zyl(?![a-z])",
    },
  ],
  ["lokalizator*", { after: "gps|kabl|pojazd" }],
  [
    "dojazd*",
    {
      before: "bezplatn[a-z]*|darmow[a-z]*|koszt[a-z]*|(?:fryzjer|barber|kosmetyczka|makijaz|masaz|fizjoterapeuta|trener|animator|weterynarz|groomer) z",
      after:
        "gratis|w cenie|wliczon|0 zl|24 ?h|mechanik|serwisant|hydraulik|pogotow|uczniow(?![a-z])|na miejsce awari|" +
        "do (?:klient|pacjent|chor(?:ego|ej|ych)(?![a-z])|uczni(?:a|ow)(?![a-z])|pa(?:nny|na|ry) mlod|zwierz(?:ecia|at|aka)|awari|domu(?! (?!klient|pacjent|chor)[a-z])|kazd[a-z]* (?:klient|pacjent|chor|dom|adres|miejsc|zlecen))",
      phrase: "(?<=(?:budow|remont|utwardz|wykon|napraw|uklad|odsniez)[a-z]* drogi? dojazd)ow[a-z]*(?! do |[a-z])",
    },
  ],
]);
