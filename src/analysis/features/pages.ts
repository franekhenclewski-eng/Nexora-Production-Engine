/**
 * Page rules: the terms of ordinary pages, the terms of bespoke functions, and the functions that a page name may still
 * ask for (isStandardPage, namesPageFunction, namesFunction).
 */
import { containsTerm } from "../../knowledge/text.js";
import { ordersService } from "./selling.js";
import { beforeNegators, ONLINE_CONTEXT } from "./words.js";

/** Contact details shown on a page (address, phone, e-mail) — a standard page unless a form is meant. */
export const CONTACT_DETAILS_TERMS = [
  "contact details",
  "contact detail",
  "contact information",
  "contact info",
  "contact data",
  "dane kontaktow*",
  "dane adresow*",
  "phone*",
  "telefon*",
  "numer telefonu",
  "kontakt telefoniczny",
] as const;

/** An HTML sitemap page ("Site map", "Mapa strony") is a standard page, not the maps capability. */
export const SITEMAP_TERMS = [
  "site map*",
  "sitemap*",
  "mapa strony",
  "mapy strony",
  "mapa witryny",
  "mapy witryny",
] as const;

/**
 * Ordinary content pages (EN + PL) built by core-development without a bespoke workflow. Only
 * considered when no capability matched, so "Contact form" or "Product search" keep their
 * capabilities.
 */
export const STANDARD_PAGE_TERMS = [
  // About / team / history
  "about",
  "our story",
  "who we are",
  "history",
  "mission",
  "team",
  "staff",
  "our people",
  "o nas",
  "o firmie",
  "o mnie",
  "historia*",
  "misja",
  "zespol*",
  "kadra",
  "personel",
  // Offer / services / pricing
  "offer",
  "offering*",
  "services",
  "service list*",
  "practice area*",
  "areas of practice",
  "what we do",
  "specjalizacj*",
  "obszary praktyki",
  "czym sie zajmujemy",
  "service page*",
  "pricing",
  "price list*",
  "prices",
  "membership plan*",
  "membership price*",
  "membership pricing",
  "membership fee*",
  "contact lens*",
  "soczewk*",
  "service area*",
  "areas we cover",
  "obszar dzialania",
  "wizytowk*",
  "oferta",
  "oferty",
  "ofert*",
  "uslug*",
  "cennik*",
  "ceny",
  // FAQ
  "faq*",
  "frequently asked*",
  "pytania i odpowiedzi",
  "czeste pytania",
  "najczesciej zadawane*",
  // People profiles
  "doctor*",
  "physician*",
  "specialist*",
  "therapist*",
  "trainer*",
  "instructor*",
  "experts",
  "speaker*",
  "lekarz*",
  "specjalis*",
  "terapeu*",
  "trener*",
  "instruktor*",
  "eksper*",
  "prelegen*",
  "mowc*",
  "lawyer*",
  "attorney*",
  "solicitor*",
  "barrister*",
  "advocate*",
  "notar*",
  "prawnik*",
  "prawnicy",
  "adwokat*",
  "radca prawn*",
  "radcy prawn*",
  "radcow prawn*",
  "bio",
  "bios",
  // Agenda / schedule / events
  "agenda",
  "programme",
  "conference program*",
  "event program*",
  "schedule",
  "timetable*",
  "events",
  "event calendar*",
  "program konferencji",
  "program wydarzen*",
  "harmonogram*",
  "grafik zajec",
  "plan zajec",
  "plan lekcji",
  "rozklad*",
  "wydarzen*",
  // Products / menu (catalogue pages; selling is the e-commerce capability)
  "product*",
  "catalog*",
  "catalogue*",
  "menu",
  "produkt*",
  "katalog*",
  "karta dan",
  // Social proof / work
  "testimonial*",
  "review*",
  "case stud*",
  "references",
  "portfolio*",
  "our work",
  "projects",
  "partners",
  "sponsors",
  "our clients",
  "awards",
  "opini*",
  "referencj*",
  "rekomendac*",
  "realizacj*",
  "partnerzy",
  "sponsorzy",
  "klienci",
  "certyfikat*",
  "nagrod*",
  // Careers
  "career*",
  "job offer*",
  "job opening*",
  "vacanc*",
  "kariera",
  "karier*",
  "praca",
  "oferty pracy",
  "rekrutacj*",
  // Shipping / returns (no bare "dostaw*" stem: "Śledzenie dostawy" is a functional feature)
  "returns",
  "return policy",
  "refund*",
  "shipping",
  "delivery information",
  "delivery info",
  "zwrot*",
  "reklamacj*",
  "informacje o dostawie",
  "warunki dostawy",
  "koszty dostawy",
  "strefy dostawy",
  // Payment information: bank account number, payment on site
  "numer konta",
  "nr konta",
  "numer rachunku",
  "nr rachunku",
  "rachunek bankow*",
  "rachunku bankow*",
  "konto bankow*",
  "konta bankow*",
  "dane do przelewu",
  "dane bankow*",
  "bank account*",
  "bank details",
  "account number*",
  "iban",
  "przelew",
  "przelewem",
  "bank transfer*",
  // Legal
  "terms*",
  "privacy policy",
  "cookie policy",
  "imprint",
  "impressum",
  "legal notice*",
  "regulamin*",
  "polityka prywatnosci",
  "polityka cookie*",
  "rodo",
  "gdpr",
  "klauzul*",
  "documentation",
  "dokumentacj*",
  "social medi*",
  "find us on",
  // A list of retailers or stockists ("Where to buy - online retailers"), not a shop.
  "where to buy",
  "stockist*",
  "gdzie kupic",
  ...SITEMAP_TERMS,
  // Contact details / home / opening hours
  ...CONTACT_DETAILS_TERMS,
  "opening hours",
  "home page",
  "homepage",
  "strona glowna",
  "godziny otwarcia",
] as const;

/**
 * Words that mark a feature as bespoke functionality even when it also names a page-like topic
 * ("Price calculator", "Loyalty programme dashboard", "AI-generated training plans"): such features
 * stay custom and are never downgraded to a standard page or a generic form.
 */
export const CUSTOM_FUNCTIONALITY_TERMS = [
  "calculator*",
  "configurator*",
  "generator*",
  "generated",
  "ai",
  "artificial intelligence",
  "tool",
  "tools",
  "dashboard*",
  "integration*",
  "api",
  "app",
  "apps",
  "mobile application*",
  "web application*",
  "platform*",
  "workspace*",
  "automat*",
  "personalis*",
  "personaliz*",
  "builder*",
  "quiz*",
  "game*",
  "simulat*",
  "interactive",
  "real time",
  "realtime",
  "3d",
  "virtual tour*",
  "kalkulator*",
  "konfigurator*",
  "narzedzi*",
  "aplikacj*",
  "system*",
  "kreator*",
  "symulat*",
  "interaktywn*",
  "wirtualn*",
  "gra",
  "gry",
] as const;

/** What a site lists, in the forms these phrases take; no services, prices or plans, which a page may compare too. */
const LISTED_ITEM =
  "(?:(?:products?|offers?|job offers?|jobs?|listings?|vacanc(?:y|ies)|properties|property|events?|reviews?|models?|catalog(?:ue)?s?)(?![a-z])" +
  "|(?:produkt|ofert|ogloszen|wydarzen|opini|nieruchomosc|katalog)[a-z]*(?![a-z]))";
/** The same and what else a visitor narrows down: people, classes and projects. */
const FILTERED_ITEM =
  `(?:${LISTED_ITEM}|(?:doctors?|specialists?|trainers?|instructors?|lawyers?|classes|courses?|projects?|schedule|timetable|agenda|menu|portfolio|case studies)(?![a-z])` +
  "|(?:lekarz|specjalist|trener|instruktor|prawnik|zajec|kurs|realizacj|projekt|harmonogram|uslug)[a-z]*(?![a-z]))";
const EXCHANGED_ITEM = `(?:${LISTED_ITEM}|(?:orders?|price lists?)(?![a-z])|(?:cennik|zamowie)[a-z]*(?![a-z]))`;
/** Whose workspace it is, one person ("Panel lekarza"): "Panel ekspertów" and "Panel discussion speakers" are talks. */
const PROFESSIONAL = "(?:lekarza|trenera|instruktora|prawnika|adwokata|notariusza|terapeuty|specjalisty)";
const PROFESSIONALS = "(?:lekarzy|trenerow|instruktorow|prawnikow|adwokatow|notariuszy|terapeutow|specjalistow)";
const PROFESSION = "(?:doctor|physician|trainer|instructor|therapist|lawyer|attorney|solicitor|specialist)";
/** Stems of country names in both languages, as they stand after a preposition. */
const COUNTRY =
  "(?:(?:" +
  "chin|turc|turk|wloch|ital|niem|german|japon|japan|azj|asia|europ|indi(?!v)|hiszpan|spain|portugal|franc[jeu]|" +
  "pol(?:sk|and)|czech|slowac|slovak|slowen|sloven|ukrain|litw|lithuan|lotw|latvia|eston|wegier|wegr|hungar|" +
  "rumun|roman|bulgar|chorwac|croat|serb|grec|greec|cypr|austri|szwajcar|switz|holand|niderland|netherland|" +
  "belg|luksemburg|luxemb|irland|ireland|szkoc|scotland|angli|england|brytan|brit|dani|denmark|szwec|swed|" +
  "norweg|norw|finland|island|iceland|skandynaw|scandinav|ameryk|americ|kanad|canad|meksyk|mexic|brazyl|brazil|" +
  "argent|united (?:states|kingdom)|afryk|africa|egip|egyp|marok|morocc|izrael|israel|emirat|kore|tajland|thai|" +
  "wietnam|vietnam|indonez|tajwan|taiwan|austral|balkan" +
  ")[a-z]*|usa|us|uk|eu|ue|unii)";
/** What goods are and where they come from or go to: an importer's trade ("Import of products from China"), no exchange of data. */
const TRADE_PLACE =
  "(?:(?:roln|spozywcz|mlecz|miesn|przemyslow|tekstyln)[a-z]*|" +
  `(?:z|ze|do|na|from|to|into|in) (?:(?:the|wielkiej|great|south|north|east|west|poludniow|polnocn|wschodni|zachodni)[a-z]* )?${COUNTRY}(?! (?:[a-z]+ )?(?:portal|system|serwis|sklep|platform|baz|api|marketplace|website|shop|warehouse|feed))|` +
  "za granice|zza granicy|na (?:rynki|rynek)|(?:to|from) (?:foreign|other countries)|(?:to|from|do|z) (?:over |ponad )?[0-9]+ (?:countries|kraj[a-z]*)|worldwide|abroad|overseas|internationally|" +
  "(?:directly|prosto|bezposrednio) (?:from|od) (?:(?:local|small|the|our|nasz[a-z]*|lokaln[a-z]*) )?(?:growers|producers|farmers|makers|manufacturers|producent|rolnik|plantator|wytworc)[a-z]*(?! (?:przez|via|through|by|as|xml|csv|api|feed)(?![a-z])))";
/** Filters that are goods, by what stands before and after the word. */
const GOODS_FILTER = "air|oil|water|fuel|hepa|carbon|charcoal|cabin|coffee|dust|sand|pool";
const FILTERED_MATTER =
  "powietrza|wody|oleju|paliwa|hepa|weglow[a-z]*|kabinow[a-z]*|osmotyczn[a-z]*|uv|spf|do (?:wody|powietrza|kawy|oleju|basen[a-z]*|akwari[a-z]*|odkurzacz[a-z]*)|" +
  "for (?:the )?(?:water|air|oil|vacuum[a-z]*|aquariums?|pools?|coffee|boilers?)";
/** Behind "opinii": what an expert writes for a client ("Wystawianie opinii psychologicznych"), and no review by a visitor. */
const EXPERT_OPINION =
  "(?:(?:psycholog|pedagog|lekarsk|medyczn|bieg|sadow|technicz|rzeczoznaw|prawn)[a-z]*|o stanie|(?:i|oraz) (?:orzecze|ekspertyz|zaswiadcze|diagnoz)[a-z]*)(?![a-z])";
/**
 * Functions told with nothing but a page word ("Product filters", "Import ofert z Asari", "Panel lekarza"). Without them
 * the page word wins, and the function is in no workflow and no question. They are phrases and no
 * CUSTOM_FUNCTIONALITY_TERMS: "Oferta filtrów powietrza", "Import and export services" and "Compare pricing plans" are
 * pages, and "Application form with e-mail notification" is a form.
 */
const PAGE_FUNCTION = new RegExp(
  `(?<![a-z0-9])(?:${[
    // Filters, sorting and comparison of what is listed.
    `(?<!(?<![a-z0-9])(?:${GOODS_FILTER}|uslug[aieo]|uslugi|service|services) )(?:filter|filtering|sort|sorting|filtrowanie|filtrowania|filtruj|sortowanie|sortowania|sortuj)(?: (?:and|i|oraz) (?:filtering|sorting|filtrowanie|sortowanie))?(?: (?:of|the|our|all|wszystkich|naszych))* ${FILTERED_ITEM}`,
    "(?:filter|filtering|filtrowanie|filtrowania) (?:by|wedlug|po)(?![a-z])",
    `(?:product|offer|job|listing|property|event|catalog|catalogue|category|price|advanced) filters?(?! (?:${FILTERED_MATTER})(?![a-z]))(?![a-z])`,
    `filters (?:for|on|in|of) (?:(?:the|our) )?${FILTERED_ITEM}`,
    "(?:filter|sort)able(?![a-z])",
    `(?:z )?mozliwosc(?:i|ia)? (?:(?:latwego|szybkiego) )?(?:filtrowania|sortowania|porownania|porownywania)(?![a-z])`,
    `mozliwosc(?:i|ia)? (?:dodania|dodawania|wystawienia|wystawiania|oceny|oceniania|zapisania) (?:[a-z]+ )?${LISTED_ITEM}(?! ${EXPERT_OPINION})`,
    "(?:allergen|dietary|size|colou?r|date|location) filters?(?![a-z])",
    `${FILTERED_ITEM} (?:[a-z]+ )?(?:with (?:(?!(?:${GOODS_FILTER}|uv|spf)(?![a-z]))[a-z]+ )?(?:filter(?:s|ing)|sorting)|z (?:filtrami|filtrowaniem|sortowaniem|filtrem (?:ceny|cen|kategorii|lokalizacji|daty|rozmiaru)))(?! (?:${FILTERED_MATTER})(?![a-z]))(?![a-z])`,
    "filtry (?:produktow|ofert|ogloszen|katalogu|wyszukiwania|kategorii)",
    `compar(?:e|ing) (?:(?:the|our|your|selected|different) )*${LISTED_ITEM}`,
    "(?:product|offer|model|property) comparisons?(?![a-z])",
    `comparison of (?:(?:the|our|selected) )*${LISTED_ITEM}`,
    `porownywani[ea](?![a-z])|porownywark[a-z]*|(?:porownaj|porownanie) (?:wybrane |wybranych )?${LISTED_ITEM}`,
    // Messages the site sends when something changes.
    "(?:e ?mail|sms|text|push|price|job|product|offer|stock|availability|event)(?: [a-z]+)? (?:alerts|notifications)(?![a-z])",
    "(?:alerts?|notifications?) (?:about|for|on|when|of)(?![a-z])",
    "powiadomien[a-z]*(?![a-z]| (?:parafialn|duszpasterski|o (?:smierci|pogrzeb|slub|zgon))[a-z]*)|powiadamiani[a-z]+|alerty(?![a-z])|alert(?:u|em)? o(?![a-z])",
    // Data that comes from or goes to another system. "Price list synced with our ERP" stays a page: the plan names the system there.
    `(?:import|export|eksport|importu|eksportu|importing|exporting|(?:im|eks)portowani[ea]|sync|synchroni[sz](?:e|ing|ation)|synchronizacj[aei]|synchronizowani[ea])(?: (?:of|the|our|all|and|i|oraz|import|export|eksport))* (?!(?<=^export )offer$)${EXCHANGED_ITEM}(?! ${TRADE_PLACE}(?![a-z]))`,
    `(?:product|offer|listing|order|event|review|catalog|catalogue|price list) (?:data )?(?:import|export|sync|synchroni[sz]ation)(?![a-z])(?! (?:${TRADE_PLACE}|services?|company|companies|markets?|manager|department)(?![a-z]))`,
    "(?:import|export|eksport)[a-z]* (?:[a-z]+ ){0,4}(?:csv|xml|excela?|xlsx?|json|erp|baselinkera?)(?![a-z])",
    // What a visitor keeps for later.
    `(?:saved?|saving) (?:(?:the|their|favou?rite) )*${LISTED_ITEM}`,
    `(?:zapisan[eya]|zapisywanie|obserwowan[aey]|obserwowanie|(?<!nasze )ulubione) (?:wybranych )?${LISTED_ITEM}`,
    "(?:to favou?rites|do ulubionych|wish ?lists?|list[aey] zyczen)(?![a-z])",
    // A place to work in, for one person of the staff.
    `(?:panel|kalendarz|terminarz) (?:dostepnosci )?(?:${PROFESSIONAL}|dla ${PROFESSIONAL}|dla ${PROFESSIONALS})(?![a-z])`,
    `kalendarz (?:dostepnosci )?${PROFESSIONALS}(?! dyzurn)(?![a-z])`,
    "(?:biezac|aktualn)[a-z]* (?:dostepnosc|stan)[a-z]* (?:produkt|towar|magazyn)[a-z]*(?![a-z])",
    `integracj[aei] (?:[a-z]+ )?${EXCHANGED_ITEM} z(?:e)? `,
    `${PROFESSION}(?:['’]?s['’]?)? (?:panel(?! (?:discussion|talk|debate))|(?:availability )?calendar)(?![a-z])`,
    // Questions put to someone. "Questions to ask a lawyer" is an article, so only at the start.
    "^ask (?:an?|the)(?! (?:team|staff))(?![a-z])",
    "zadaj pytanie|zadawani[ea] pytan",
    // Documents made for the visitor. Leads, traffic and energy are generated by a firm, not by its site.
    "generowani[ea](?! (?:leadow|popytu|ruchu|sprzedazy|energii|pradu|ciepla|przychodow|zyskow|oszczednosci)(?![a-z]))",
    "(?:generat(?:e|es|ing)|generation of) (?:(?:an?|the|your|own|pdf|personal) )*(?:certificates?|offers?|price lists?|documents?|documentation|quotes?|product|catalog(?:ue)?s?|schedules?|contracts?)(?![a-z])",
    "(?:certificate|document|documentation|offer|contract|catalog(?:ue)?) generation(?![a-z])",
    "version(?:ed|ing)(?![a-z])|wersjonowan[a-z]*",
    // Prices of one customer. "Usługi, ceny indywidualne" says that the price is agreed.
    "(?:customer|client|buyer|partner|contract) specific (?:pric|offer|discount|catalog)[a-z]*",
    "individual (?:prices|pricing|price lists?) (?:for|per) (?:[a-z]+ )?(?:customers?|clients?|partners?|buyers?)(?![a-z])",
    "(?:prices|pricing|price lists?) per (?:customer|client|partner)(?![a-z])",
    "indywidualn[a-z]* (?:cenniki|cennikow|(?:ceny|cennik)(?: [a-z]+)? dla)(?![a-z])|ceny indywidualne dla(?![a-z])",
    // What visitors and firms add themselves. "Add a testimonials section" and "Dodaj opinie klientów" instruct us.
    `(?:sellers|vendors|users|customers|clients|members|visitors|patients|employers|companies|organi[sz]ers|partners|artists) (?:can|may) (?:add|post|submit|upload|publish|list|rate|review|write|edit|manage)(?![a-z])`,
    `(?:sellers|vendors|users|customers|clients|members|employers|companies|organi[sz]ers|partners|artists) (?:add|post|submit|upload|publish|list|edit|manage) (?:their|own)(?![a-z])`,
    `list their own(?![a-z])`,
    `(?:customers|clients|users|members|visitors|patients|buyers) (?:rate|review)(?![a-z])`,
    `(?:allow|let|letting|allowing) (?:(?:our|your|the) )?(?:customers|clients|users|members|visitors|patients|buyers) (?:to )?(?:add|post|submit|upload|publish|rate|review|write|edit)(?![a-z])`,
    `(?:user|customer|member|visitor) (?:submitted|generated|contributed)(?![a-z])`,
    `${LISTED_ITEM} (?:left|submitted|added|posted) by (?:(?:our|the|verified) )?(?:customers|clients|users|members|visitors|patients|buyers)(?![a-z])`,
    `${LISTED_ITEM} (?:dodawan|zglaszan|wystawian|zamieszczan)[a-z]* przez(?! (?:nas(?![a-z])|(?:nasz[a-z]* )?(?:pracowni|wlascicie|biuro|redakcj|administra|zespol)))(?![a-z])`,
    "(?:sprzedawcy|sprzedajacy|uzytkownicy|klienci|czlonkowie|pracodawcy|firmy|pacjenci|organizatorzy|partnerzy|kontrahenci|artysci) (?:(?:moga|sami|samodzielnie) )*(?:doda(?:ja|wac|c)|wystawi(?:aja|ac|c)|oceni(?:aja|ac|c)|(?:o)?publik(?:uja|owac)|zamieszcza(?:ja|c)|zamiescic|edyt(?:uja|owac)|porown(?:uja|ywac|ac))(?![a-z])",
    // An expert writes opinions and a host moderates events; visitors do both on a site as well.
    `(?:doda(?:wa)?ni[ea]|wystawi[ae]ni[ea]|oceniani[ea]|(?:moderacj[aei]|moderation of)(?! (?:wydarzen|events)(?! (?:[a-z]+ )*(?:przez|dodan|dodawan|zgloszon|zglaszan|added|submitted|posted|by)))) (?:[a-z]+ )?${LISTED_ITEM}(?! ${EXPERT_OPINION})`,
    `(?:submit|submitting|posting|leave|leaving|write|writing) (?:(?:an?|your|their|own|new|product|customer) )*(?:reviews?|testimonials?|offers?|job offers?|listings?|events?)(?![a-z])`,
    "post (?:an?|your) (?:[a-z]+ )?(?:offer|listing|review|event|vacancy)(?![a-z])",
    "add (?:a|your) (?:[a-z]+ )?(?:review|testimonial|listing|job offer)(?! (?:section|page|carousel|slider)s?)(?![a-z])",
    "(?:dodaj|zglos|zostaw|wystaw|napisz) (?:nam )?(?:swoj[a-z]* |wlasn[a-z]* )?(?:opinie|oferte|ogloszenie|wydarzenie)(?! (?:klient|nasz|o nas))(?![a-z])",
  ].join("|")})`,
);
/** A smallest order is a rule of the basket, unless it stands in a price list or in the terms. */
const MINIMUM_ORDER = /(?<![a-z])(?:minimum order|minimaln[a-z]+ (?:kwot|wartosc|ilosc)[a-z]* zamowien)/;
/** Names of that page, wherever the feature has them: they hold what stands beside them ("Price list, minimum order of 20 pieces"). */
const ORDER_TERMS_PAGE = ["cennik*", "price list*", "pricing", "terms*", "regulamin*", "warunk*"] as const;
/**
 * Words that name it only beside the smallest order or as a whole clause ("Delivery information, minimum order 50 zl"):
 * "Free delivery over 50 zl" behind "Minimum order value check." is another matter.
 */
export const DELIVERY_TERMS = ["information", "informacj*", "delivery", "dostaw*", "shipping"] as const;
const DELIVERY_PAGE = /^(?:(?:information|informacj[a-z]*|delivery|dostaw[a-z]*|shipping|and|on|about|i|o)(?: |$))+$/;
/**
 * Reviews on another site ("Leave us a review on Google") are a link, unless this site is named beside it ("... on Google or on
 * our website"). The words between hold no second review and no "and".
 */
const REVIEWED_ELSEWHERE = new RegExp(
  "(?<![a-z])(?:reviews?|testimonials?|opini[a-z]*) (?:(?!(?:review|testimonial|opini)|(?:and|or|i|oraz|lub)(?![a-z]))[a-z]+ ){0,5}(?:on|na|w) (?:portalu )?" +
    "(?:google|facebook|tripadvisor|booking|yelp|trustpilot|znanylekarz)[a-z]*(?![a-z])" +
    "(?!(?: [a-z]+){0,4} (?:and|or|i|oraz|lub|albo) (?:here|tu|tutaj|u nas|(?:on|na) (?:(?:the|our|this|nasz[a-z]*|tej) )?(?:site|website|page|stron[a-z]*))(?![a-z]))",
  "g",
);

/** Where a panel is a talk ("Panel prawnika - program konferencji"). */
const TALK = /(?<![a-z])(?:konferenc|conference|kongres|congress|debat|prelegen|speakers)/;
/** A clause that calls the one before it what the client does for others ("Generowanie dokumentów - usługi"). */
const OFFERED = /^(?:(?:nasze|our) )?(?:uslugi|services)$/;

/** True when a prepared text names a smallest order as a rule of the basket (MINIMUM_ORDER). */
function limitsOrders(text: string): boolean {
  const clauses = text.split(" | ");
  return (
    clauses.some((clause) => MINIMUM_ORDER.test(beforeNegators(clause)) && !containsTerm(clause, DELIVERY_TERMS)) &&
    !clauses.some((clause) => DELIVERY_PAGE.test(clause)) &&
    !containsTerm(text, ORDER_TERMS_PAGE)
  );
}

/** A clause with a function (PAGE_FUNCTION) of the site itself: where reviews stand on another site, the rest must name something. */
function asksFunction(clause: string): boolean {
  const own = clause.replace(REVIEWED_ELSEWHERE, " ").replace(/ +/g, " ").trim();
  return PAGE_FUNCTION.test(own) && (own === clause || LISTED.test(own));
}
const LISTED = new RegExp(`(?<![a-z])${LISTED_ITEM}`);
/** An order by phone or mail needs nothing on the site ("Order cleaning by phone"). */
const ORDERED_BY_PHONE = /(?<![a-z])(?:by (?:phone|telephone|e ?mail)|telefoniczn[a-z]*|mailem|mailowo)(?![a-z])/;

/** True when a prepared text asks for a function though its only known word is that of a page (PAGE_FUNCTION). */
export function namesPageFunction(text: string): boolean {
  const talk = TALK.test(text);
  const wanted = beforeNegators(text).split(" | ");
  const clauses = wanted.map((clause, index) => {
    const offered = OFFERED.test(wanted[index + 1] ?? "");
    return clause.replace(talk ? /(?<![a-z])panel(?![a-z])/g : /$/, " ").replace(offered ? /(?<![a-z])(?:generowani[ea]|generation)(?![a-z])/g : /$/, " ").trim();
  });
  return (
    clauses.some(
      (clause) => asksFunction(clause) || (ordersService(clause) && !(ORDERED_BY_PHONE.test(clause) && !containsTerm(clause, ONLINE_CONTEXT))),
    ) || limitsOrders(text)
  );
}

/** True when a function is asked for beside a payment on site ("Kalkulator raty, płatność w salonie"), so the feature is no page. */
export const namesFunction = (text: string): boolean =>
  containsTerm(beforeNegators(text), CUSTOM_FUNCTIONALITY_TERMS) || namesPageFunction(text);

/**
 * Names of the home page that count only as the whole feature: "Home delivery calculator" and "Landing page
 * builder" are something else, and "Landing page without registration" describes the whole site.
 */
export const HOME_PAGE_NAMES: ReadonlySet<string> = new Set([
  "home",
  "start page",
  "main page",
  "landing page",
  "strona startowa",
]);

/**
 * A loyalty programme as the feature itself ("Loyalty programme for regular customers", "Program lojalnościowy z
 * nagrodami"): "programme" and "nagrody" are otherwise names of pages. Its rules or a page about it stay a page.
 */
export const LOYALTY_PROGRAMME = new RegExp(
  "^(?:(?:(?:our|the|an?|new|simple|online|digital|customer) )*(?:loyalty(?: (?:and|&) rewards?)?|rewards?) program(?:me)?s?" +
    "|(?:(?:nasz|nowy|prosty) )?program lojalnosciowy)" +
    "(?=$| (?:\\||for|with|and|where|that|in|via|dla|z|ze|i|oraz|w|na|przez|gdzie) )" +
    "(?! (?:\\||and|with|i|oraz|z|ze) (?:(?:its|the|our|jego) )?(?:rules|terms|regulations|conditions|information|info|details|faq|(?:not|nie)(?![a-z])|zasad|regulamin|informacj|opis|warunk))",
);

/** A Polish page about a loyalty programme ("Zasady programu lojalnościowego", "O programie lojalnościowym"). */
const LOYALTY_PAGE =
  /^(?:o|zasady|opis|korzysci(?: z)?|informacj[ae] o|jak dziala) (?:(?:nasz[a-z]*|now[a-z]*) )?program(?:u|ie)? lojalnosciow(?:y|ego|ym)$/;

/** The customer's orders sent to or read from elsewhere ("Order history export to our ERP"): "history" is no page about the firm here. */
const ORDER_HISTORY = /(?<![a-z])(?:(?:order|purchase|transaction)s? history|histori[a-z]* (?:zamowien|zakupow|transakcji))(?![a-z])/;
const DATA_EXCHANGE = /(?<![a-z])(?:e(?:x|ks)port|import|sync|(?:z)?synchroni[sz]|integra|zintegrowan)[a-z]*/;

/** True when a feature without capabilities is an ordinary content page (see STANDARD_PAGE_TERMS). */
export function isStandardPage(feature: string): boolean {
  return (
    !LOYALTY_PROGRAMME.test(feature) &&
    !(ORDER_HISTORY.test(feature) && DATA_EXCHANGE.test(feature)) &&
    (LOYALTY_PAGE.test(feature) || containsTerm(feature, STANDARD_PAGE_TERMS)) &&
    !containsTerm(feature, CUSTOM_FUNCTIONALITY_TERMS) &&
    !namesPageFunction(feature)
  );
}
