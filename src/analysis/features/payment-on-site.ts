/**
 * Payment that needs no online provider: in cash, by card at the client's premises, or on delivery. withoutOnSitePayment
 * takes such wording out of a clause.
 */
import { PAYMENT_PROVIDER_TERMS } from "../../knowledge/providers.js";
import { containsTerm, escapeRegExp } from "../../knowledge/text.js";
import { ONLINE_PAYMENT_TERMS } from "./payments.js";
import { orderedWords } from "./words.js";

/**
 * Payment on site or in cash ("Płatność na miejscu", "Pay in person", "Cash only"): not an online
 * payment, so no payments capability (unless online payment is named as well).
 */
const ON_SITE_PAYMENT = new RegExp(
  [
    "(?<![a-z0-9])(?:(?:platnos|platnic|zaplat|oplat|payment|paying|pay)\\S*(?:\\s+\\S+){0,3}?\\s+",
    "(?:na miejscu|przy odbiorze|w lokalu|on site|onsite|in person|on arrival",
    "|at the (?:venue|door|desk|counter|reception)|gotowk\\S*|cash)",
    "|cash only|only cash|gotowk\\S*)(?![a-z0-9])",
  ].join(""),
  "g",
);

/** How the money is handed over; nothing that names another subject, so "Płatności i umawianie wizyt w gabinecie" keeps both. */
const PAID_HOW =
  "karta|kartami|karty|kart|platnicz[a-z]*|kredytow[a-z]*|debetow[a-z]*|gotowk[a-z]*|zblizeniow[a-z]*|terminalem|lub|albo|i|oraz|tylko|wylacznie|jedynie|takze|rowniez|mozliwa|dostepna|bezposrednio|dopiero|" +
  "by|with|in|using|a|the|your|credit|debit|bank|contactless|cards?|cash|only|or|and|is|are|accepted|possible|made|taken|directly|also";
/** The client's own rooms, the home of the customer to whom someone comes, or the moment goods are handed over. "Płatności w sklepie" is said of an online shop too. "In store" is left to click and collect (COLLECT_TERMS). */
const PREMISES =
  "(?:na|w|we) (?:(?:nasz[a-z]+|wszystkich|kazdym|kazdej|obu) ){0,2}(?:miejscu|gabine(?:cie|tach)|salon(?:ie|ach)|warszta(?:cie|tach)|kancelarii|klini(?:ce|kach)|przychodni(?:ach)?|poradni(?:ach)?|biur(?:ze|ach)|" +
  "(?<!platnosci w )sklep(?:ie|ach)(?! (?:internetow|online|www))|recepcji|lokal(?:u|ach)|studiu|studio|hotel(?:u|ach)|pensjona(?:cie|tach)|hostelu|schronisku|campingu|kempingu|polu namiotowym|osrodku|obiekcie|" +
  "restaurac(?:ji|jach)|kawiar(?:ni|niach)|cukierni(?:ach)?|piekarni(?:ach)?|siedzibie|plac(?:owce|owkach)|oddzia(?:le|lach)|zakladzie|urzedzie|sekretariacie|aptece|aptekach|szpitalu|pracowni|kwiaciarni|pralni|myjni|" +
  "klub(?:ie|ach)|silowni|basenie|stoku|lowisku|stadninie|stacji|kasie(?! (?:sklepu )?(?:internetow|online|www))|szkole|przedszkolu|zlobku|bibliotece|muzeum|kinie|teatrze|barze|pubie|taksowce|autobusie|busie|domu klienta)|" +
  "u (?:klient(?:a|ow)|kierowcy|kuriera|dostawcy|montera|serwisanta|fachowca|specjalisty|instruktora|trenera|lekarza|dentysty|stomatologa|weterynarza|fizjoterapeuty|notariusza|adwokata|prawnika|fryzjera|kosmetyczki|mechanika|przewodnika)|przy odbiorze|" +
  "(?:at|in|on) (?:(?:(?:any|all|each) of )?(?:the|our|your) (?:(?!(?:virtual|digital)(?![a-z]))[a-z]+ )?)?(?:clinics?|practices?|salons?|garages?|workshops?|offices?|studios?|surger(?:y|ies)|reception|front desk|desk|counter|venues?|door|hotels?|hostels?|guest ?houses?|campsites?|restaurants?|cafes?|premises|pharmac(?:y|ies)|theat(?:re|er)|cinema|vet['’]?s?|dentist['’]?s?|hairdresser['’]?s?|gyms?|(?:swimming )?pool|till|bar|taxi|cab|van|museum|library|nursery|school(?: office)?|box office|ticket (?:office|desk)|customer['’]?s (?:home|house))|" +
  "to (?:the|your|our) (?:driver|courier|fitter|technician|instructor|trainer)|" +
  "at (?:the|our|your) (?:shop|store)|on site|onsite|in person|on arrival|(?:on|at) (?:delivery|collection|pick ?up)";
/**
 * Cards a firm takes, told without a payment word. Other cards ("karty Multisport", "gift cards") are none, and "Accept
 * credit cards" tells the site to take them.
 */
const ACCEPTS_CARDS =
  "(?:we (?:also )?accept|akceptujemy|przyjmujemy|honorujemy) (?:(?:all|major|most|both|also|cash|credit|debit|payment|bank|contactless|visa|mastercard|and|or|gotowke|wszystkie|rowniez|takze|i|oraz|lub) )*" +
  "(?:cards?|karty(?: (?:platnicze|kredytowe|debetowe|bankowe|visa|mastercard|i|oraz|lub))*)(?= ?$| (?:and|or|i|oraz|lub|in|at|on|w|na|online)(?![a-z]))";
/** Behind the name of a place: its online system ("in the nursery portal", "w bibliotece cyfrowej"), which is no place. */
const ITS_SYSTEM = `(?: ${orderedWords("{0,2}")}(?:portal|system|app|website|engine|platform)| (?:cyfrow|wirtualn|internetow)[a-z]*)(?![a-z])`;
/**
 * Paying the client in person, by card too ("Płatność kartą w gabinecie", "We accept cards"): a page may say so, and no
 * payment provider is needed. ON_SITE_PAYMENT has the older, looser form for the places it knows.
 */
const PREMISES_PAYMENT = new RegExp(
  `(?<![a-z0-9])(?:(?:platnos[a-z]*|zapla[tc][a-z]*|oplat[a-z]*|payments?|paying|pay)(?: (?:${PAID_HOW})){0,7} (?:${PREMISES})(?!${ITS_SYSTEM})|${ACCEPTS_CARDS})(?![a-z0-9])`,
  "g",
);
/** Wording of an online payment that a card alone is not: people also pay by card at the counter. */
const ONLINE_ONLY_TERMS = ONLINE_PAYMENT_TERMS.filter((term) => term !== "card*" && term !== "kart*");
/** Providers through which nobody pays at a counter: not those that also make card terminals or have an ordinary name. */
const ONLINE_PROVIDER = PAYMENT_PROVIDER_TERMS.filter((name) => !["square", "paddle", "sumup", "zettle", "revolut"].includes(name)).map(escapeRegExp).join("|");
/** The client's own website or app as the place where one pays: "na naszej stronie internetowej", "via our website". */
const ON_THE_SITE =
  "(?:na|przez|poprzez|w|za posrednictwem) (?:(?:nasz[a-z]*|hotelow[a-z]*|swoj[a-z]*) )?(?:stron(?:a|e|y|ie|ach)|witryn(?:e|ie))(?: (?:internetow[a-z]*|www))?|website|web site|(?:on|via|through) (?:the|our|this) (?:site|page)|app|aplikacj[a-z]*";
/** The system through which one pays: "przez dziennik elektroniczny", "via the parent portal". */
const THROUGH_SYSTEM =
  "(?:przez|poprzez|via|through) (?:(?:the|our|nasz[a-z]*) )?(?:[a-z]+ )?(?:portal|system|panel|dziennik|silnik|platform|bramk)[a-z]*";
/** The same as a place ("lub w panelu klienta", "or in the parent portal"). "W systemie ratalnym" is an instalment plan, so no "system". */
const IN_SYSTEM =
  "(?:(?:(?:w|na|in|on) (?:(?:the|our|your|nasz[a-z]*) )?(?:[a-z]+ )?)?(?:panelu|portalu|platformie|dzienniku elektronicznym)|(?:in|on) (?:the |our |your )?(?:[a-z]+ )?(?:portal|panel|platform))";
const ONLINE_WAY = `(?:online|${THROUGH_SYSTEM}|${IN_SYSTEM}|zdalnie|remotely|(?:na raty )?(?:przez )?internet[a-z]*|${ON_THE_SITE}|szybki(?:m|mi)? przelew[a-z]*|checkout|blik(?:iem)?|paypo|twisto|(?:payment )?link(?:iem|a|u)?|(?:${ONLINE_PROVIDER})(?:em)?)`;
/** These phones are held to the terminal too, so they count only as another way ("... lub Apple Pay"). */
export const OR_WALLET = "(?:(?:przez|by|with|via|z) )?(?:apple|google) pay";
/** What begins another subject than the payment ("... lub rezerwacja online"), and a refusal. */
const BOOKED = "z?a?rezerw|book|reserv|appoint|umow|umaw|zapis|rejestr|regist";
const BOOKED_OR_REFUSED = `(?:(?:${BOOKED}|niedostepn)[a-z]*|nie|not|no|bez|without|brak|unavailable)(?![a-z])`;
/** Begins the booking or the order as the moment of paying ("... lub przy rezerwacji online", "... or when you book on our website"): no other subject. */
const WHEN_BOOKED =
  `(?:przy|podczas|w (?:trakcie|momencie|chwili)|when|while|during|at the time of) (?=(?:[a-z]+ ){0,2}(?:${BOOKED}|zam[ao]w|zakup|order|buy|purchas))(?:[a-z]+ ){0,6}`;
const OTHER_SUBJECT =
  `(?:${BOOKED_OR_REFUSED}|(?:kontakt|contact|konsult|consult|porad|formularz|zapyta|enquir|inquir|sklep|sprzed|sell|kurs|zajec|cennik|katalog|catalog|ofert|grafik|kalendarz|calendar|informac|opini|review|pobierz|pobran|download|zobacz)[a-z]*|` +
  "(?:sign|wizyt[ay]|visits?|forms?|shop|store|courses?|class(?:es)?|prices?|offers?|information|details|see|czat|chat)(?![a-z]))";
/** Up to so many words that begin nothing else: "w salonie fryzjerskim po usłudze", "lub szybko i bezpiecznie online". */
const wordsWithout = (stop: string, most: number): string => `(?:(?!${stop})[a-z0-9'’]+ ){0,${most}}`;
/**
 * Begins a way to pay: a preposition, an adverb ("wygodnie", "securely"), a Polish instrumental ("przelewem") or the money
 * itself. A noun or another verb does not: "lub teleporada online" and "or cancel online" pay nothing.
 */
export const BEGINS_A_WAY =
  "(?:z|za|od|w|na|po|przez|poprzez|juz|takze|rowniez|in|on|at|by|with|via|through|using|also|up|upfront|beforehand|ahead|earl(?:y|ier)|later|" +
  "(?:przelew|kart|gotowk|przedplat|zalicz|zadat|zlecen)[a-z]*|raty|calosc|reszta|bank|cards?|credit|(?:direct )?debit|cash|instal+ments?|(?:a )?deposit|standing order|" +
  "[a-z]+(?:(?<![ae])nie|wo|ko|iej|kim|szym|[lnw]ym)|(?!(?:app|rep|supp)ly)[a-z]+ly) ";
/** An account number, an invoice or details that stand on the website, where nobody pays ("przelewem na konto podane na stronie"). */
const SHOWN_THERE = "(?:konto|rachunek|faktur[aey]|danych|podan[a-z]*|invoice|shown|listed|details)(?![a-z])";
/** Behind "or": a verb of paying ("lub opłać wizytę online"), the moment or a way to pay, and then the website. */
const PAID_THERE =
  `(?:(?:${BEGINS_A_WAY}(?:[a-z]+ )?)?${WHEN_BOOKED}|(?:zaplac[a-z]*|oplac[a-z]*|pay|prepay) ${wordsWithout(OTHER_SUBJECT, 4)}|${BEGINS_A_WAY}${wordsWithout(`(?:${OTHER_SUBJECT}|${SHOWN_THERE})`, 4)}|(?:the|our|your|nasz[a-z]*) )?` +
  `(?:${ONLINE_WAY}|${OR_WALLET})`;
/** Behind "or" and "and": another way to come or call describes the next noun, too ("online or phone booking"). */
const OTHER_CHANNEL = "(?! (?:phone|telephone|telefoniczn[a-z]*|in person|stacjonarn[a-z]*|osobist[a-z]*|offline|e ?mail[a-z]*|mailow[a-z]*|mobile) [a-z])";
/**
 * "... lub online", "... or on our website", "w salonie fryzjerskim lub z góry przez internet": the money may also be paid
 * there. A system one pays through needs no "or" ("w przedszkolu przez dziennik elektroniczny"). After "and" only words of
 * paying may stand before the way, and no noun behind it: "... i rezerwacja online" and "... and online booking" book.
 */
const OR_ONLINE = new RegExp(
  `^ ${wordsWithout(`(?:${BOOKED_OR_REFUSED}|(?:lub|albo|badz|or)(?![a-z]))`, 4)}(?:(?:lub|albo|badz|or) ${PAID_THERE}|(?:i|oraz|and) ${WHEN_BOOKED}${ONLINE_WAY}|${THROUGH_SYSTEM}|` +
    `(?<!(?<![a-z])(?:i|oraz|and) (?:[a-z]+ ){1,4})(?!(?:i|oraz|a|and) (?:aplikacj|app|website|web site))(?:(?:i|oraz|a|and|also|takze|rowniez|through|przez|via|na|w|at|on|in|the|our|by|z|with|gory|karta|oplat[a-z]*|platnos[a-z]*|zaplat[a-z]*|payments?|pay) )+${ONLINE_WAY}(?=$| (?:(?:lub|albo|i|oraz|or|and)${OTHER_CHANNEL}|karta|by|blik|with|via|through|before|when|in|for|przez|przed|przy|podczas|z)(?![a-z])))(?![a-z0-9])`,
);
/** Straight after the place: "Płatność na miejscu przez Tpay". */
const WAY_NEXT = new RegExp(`^ (?:(?:przez|by|via|z|with) )?${ONLINE_WAY}(?![a-z0-9])`);
/** The same after a comma: the way is the whole item ("Płatność w gabinecie, online lub przelewem"), another one, or what is paid for ("..., za teleporadę online"). */
const ONLINE_NEXT = new RegExp(
  `^(?:(?:(?:lub|albo|or|and|i) )?(?:(?:przez|by|na|w|in|with|karta|kartami|cards?|credit|debit|przelewem|gotowka|cash) ){0,3}(?:(?:lub|albo|or) )?(?:(?:(?:through|via|on) )?(?:our|the) )?${ONLINE_WAY}(?=$| (?:(?:lub|albo|i|oraz|or|and)${OTHER_CHANNEL}|karta|by|blik)(?![a-z]))|` +
    `(?:(?:lub|albo|badz|or) ${PAID_THERE}|(?:za|a za|for) ${wordsWithout(OTHER_SUBJECT, 5)}${ONLINE_WAY})(?![a-z0-9]))`,
);
/** A clause that names nothing but ways to pay. */
export const WAYS_TO_PAY = new RegExp(`^(?:(?:${PAID_HOW}|przelewem|gotowka|${ONLINE_WAY})(?: |$))+$`);
const NAMES_ONLINE_WAY = new RegExp(`(?<![a-z0-9])${ONLINE_WAY}(?![a-z0-9])`);
/** The clause behind a payment; in a list of ways ("w gabinecie, gotówką, kartą, online") the online one, wherever it stands. */
export function nextWay(clauses: readonly string[], at: number): string {
  if ((clauses[at] ?? "") === "") return "";
  for (const clause of clauses.slice(at, at + 6)) {
    if (!WAYS_TO_PAY.test(clause)) break;
    if (NAMES_ONLINE_WAY.test(clause)) return "online";
  }
  return clauses[at] ?? "";
}
/** A verb or noun of paying that is no payment keyword by itself ("Pay at the salon or online"). */
const PAYING = /^(?:pay|paying|zapla|oplat)/;
const REFUSED_RIGHT_BEFORE = /(?:^| )(?:(?:[a-z]+n['’]t|dont|doesnt|cant)|(?:no|not|without|nie|bez|brak|zadn[a-z]+)(?: [a-z]+)?) $/;

/** The last words before `offset`: a long clause may name many payments, and each must not read all of it again. */
const wordsBefore = (text: string, offset: number): string => text.slice(Math.max(0, offset - 60), offset);

/** `clause` (normalized) without payment on site or in cash, and whether it had any. `next`: the clause after it. */
export function withoutOnSitePayment(clause: string, next: string): { text: string; found: boolean } {
  if (clause === "") return { text: "", found: false };
  let found = false;
  const alsoOnline = (rest: string): boolean => OR_ONLINE.test(rest) || WAY_NEXT.test(rest) || (/^(?: [a-z]+){0,2} *$/.test(rest) && ONLINE_NEXT.test(next));
  /** The span as it stands, named as what it is where the online way is only named behind it. */
  const kept = (span: string, rest: string): string => (PAYING.test(span) && alsoOnline(rest) ? `online payment ${span}` : span);
  const online = (span: string, offset: number, whole: string, terms: readonly string[]): boolean => {
    const rest = whole.slice(offset + span.length);
    const before = wordsBefore(whole, offset);
    return (
      containsTerm(span, terms) ||
      alsoOnline(rest) ||
      // "Online payment or cash": the word before belongs to the payment; "Rezerwacja online, ..." does not.
      (span.startsWith("payment") && /(?:^| )online $/.test(before))
    );
  };
  const text = clause
    .replace(PREMISES_PAYMENT, (span, offset: number, whole: string) => {
      if (REFUSED_RIGHT_BEFORE.test(wordsBefore(whole, offset))) return span;
      if (online(span, offset, whole, ONLINE_ONLY_TERMS)) return kept(span, whole.slice(offset + span.length));
      found = true;
      return " ";
    })
    .replace(ON_SITE_PAYMENT, (span, offset: number, whole: string) => {
      // "Płatność kartą lub gotówką" names no place, so its card may be one used online.
      const cash = /(?:gotowk\S*|cash)$/.test(span);
      if (online(span, offset, whole, cash ? ONLINE_PAYMENT_TERMS : ONLINE_ONLY_TERMS)) return cash ? span : kept(span, whole.slice(offset + span.length));
      found = true;
      return " ";
    });
  return { text: text.replace(/\s+/g, " ").trim(), found };
}
