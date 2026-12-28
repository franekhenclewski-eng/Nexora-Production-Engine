/**
 * An offer for whoever says a word ("Free coffee with the password …"): the word closes nothing and is no secret. The check of a brief
 * (src/brief/credentials.ts) and the reading of who may see a site (src/analysis/access-wording.ts) take the same rule from here.
 *
 * The rule is narrow, because a door that is taken for an offer opens the photos of children: the price has to belong to the thing
 * right beside the password, and nothing that a site shows may stand anywhere else. In doubt a wording is no offer.
 */
import { normalizeText } from "./text.js";

const words = (body: string, flags = ""): RegExp => new RegExp(`(?<![a-z0-9])(?:${body})(?![a-z0-9])`, flags);
const squeezed = (text: string): string => text.replace(/ {2,}/g, " ").trim();

const DELIVERY = "delivery|shipping|dostaw\\w*|wysylk\\w*|przesylk\\w*";
/** Before the password, or before whom it is for, a delivery ends. "And" begins another thing. */
const NEXT = "(?:na|with|for|dla|on|from|od|w|z)(?![a-z])";
const DELIVERED = `(?: (?!${NEXT}|(?:and|or|plus|i|oraz|a|lub|gratis|free|half|taniej|cheaper|darmow\\w*|bezplatn\\w*)(?![a-z]))\\w+){1,3}?(?=$| ${NEXT})`;
/** An English noun that nothing goes on with: "meals", but not "meal plans". */
const HEAD = "(?! (?!(?:for|with|on|of|at|in|and|or|to|during|after|before|every|each|today|now|gratis|free|half|cheaper|included|is|are|by|from|when)(?![a-z]))[a-z])";
const PLACES = "muze\\w*|museums?|zoo|concerts?|koncert\\w*|exhibitions?|wystaw\\w*|cinema|kin[ao]|theat\\w*|teatr\\w*|pools?|basen\\w*|parks?|parku?|festival\\w*|festiwal\\w*|castle|zam\\w*";
/** What a house hands over on the spot: no page can hold it, whoever it is for. */
const COUNTER =
  `(?:${DELIVERY})(?: (?:of|for)(?: the)?)?${DELIVERED}|(?:${DELIVERY})|(?:coffees?|teas?|desserts?|cakes?|ice cream|cookies?|snacks?|pizzas?|toppings?|drinks?|shots?|beers?|wine|breakfasts?|lunch(?:es)?|dinners?|meals?|parking|haircuts?|massages?|manicures?|gift wrapping|(?:photo )?prints?|tickets?|trial lessons?)${HEAD}|` +
  "kaw(?:a|y|e)|herbat\\w*|deser\\w*|ciast\\w*|napoj\\w*|piw[oa]|lod(?:y|ow)|sniadani\\w*|obiad\\w*|strzyzeni\\w*|masaz\\w*|pakowani\\w* prezent\\w*|wydruk\\w*|odbit\\w*|bilet\\w*|lekcj\\w* prob\\w*|" +
  "(?:souvenir|keepsake) photos?|pamiatkow\\w* (?:zdjecie|fotografi[ae])|(?:zdjecie|fotografi[ae]) pamiatkow\\w*|" +
  `(?:entry|entrance|admission|wstep\\w*|wejsci\\w*) (?:to|for|do|na) (?:the |a )?(?:${PLACES})`;
/** What it does for one person or shows once. For a group it may as well stand on a page ("Free consultations for patients with the password …"). */
const SERVICE =
  `(?:photo|film|video) ?(?:shoots?|sessions?)${HEAD}|sesj\\w* (?:zdjeciow|foto)\\w*|(?:courses?|lessons?|workshops?|samples?|trials?|consultations?|fittings?|upgrades?|visits?)${HEAD}|kurs\\w*|lekcj\\w*|warsztat\\w*|probk\\w*|konsultacj\\w*|przymiark\\w*|wizyt\\w*|` +
  "(?:free (?:entry|entrance|admission)|wstep\\w* (?:wolny|gratis|bezplatny|darmowy)|(?:wolny|darmowy|bezplatny) wstep)(?! (?:to|for|into|on|do|na (?!haslo)|dla)(?![a-z]))";
const OVER_COUNTER = words(COUNTER);
/** Taken out before the wording is searched for what a site shows: "photo shoot", "delivery of documents", "entry to the museum". */
const SOLD = words(`${COUNTER}|${SERVICE}`, "g");

/** What a site shows as well as sells by the piece: only with a lower price and nothing more said of it is it sold ("Photos -20%"). */
const BY_THE_PIECE =
  "zdjec\\w*|fotografi\\w*|photos?|photographs?|pictures?|album\\w*|videos?|wideo|films?|filmy|nagra\\w*|recordings?|webinar\\w*|e ?books?|templates?|szablon\\w*|presentations?|prezentacj\\w*|patterns?|guides?|poradnik\\w*|recipes?|przepis\\w*";
/** What a password opens on a site: a wording that names one speaks of a door, whatever else is free or cheaper. */
const SHOWN = words(
  `${BY_THE_PIECE}|foto\\w*|galler(?:y|ies)|galeri\\w*|documents?|documentation|dokument\\w*|protok\\w*|minutes|plik\\w*|files?|folder\\w*|material\\w*|downloads?|pobier\\w*|pobra\\w*|stron(?:a|e|y|ie)?|podstron\\w*|witryn\\w*|websites?|sites?|pages?|` +
    "portal\\w*|stref\\w*|zones?|sekcj\\w*|sections?|members area|panel\\w*|log ?in\\w*|logow\\w*|wi ?fi|network|siec|sieci|intranet\\w*|accounts?|kont[oa]|cennik\\w*|price lists?|wholesale|hurtow\\w*|servers?|serwer\\w*|systems?|system\\w*|admin\\w*|" +
    "access|entry|entrance|admission|dostep\\w*|wstep\\w*|wejsci\\w*|archiv\\w*|archiw\\w*|registr(?:y|ies)|content|tresc\\w*|resources?|tools?|narzedzi\\w*|wzor\\w*|scenariusz\\w*|lectures?|wyklad\\w*|sheet music|scores?|nut(?:y|ami)?|" +
    "worksheets?|kart(?:y|ami)? pracy|reports?|raport\\w*|notes|notatk\\w*|slides?|slajd\\w*|handouts?|checklists?|lists?|list(?:a|e|y|ami)|names|nazwisk\\w*|results?|wynik\\w*|grades|oceny|plans?|plan(?:y|ow|u)?|contracts?|umow\\w*|exams?|egzamin\\w*|" +
    "schedules?|grafik\\w*|harmonogram\\w*|calendars?|kalendarz\\w*|timetables?|jadlospis\\w*|menus?|forum|news|aktualnosc\\w*|blog|catalogues?|katalog\\w*",
);
const PIECES = words(BY_THE_PIECE, "g");
const FILLS = words("all|our|the|of|on|for|with|wszystk\\w*|nasz\\w*|na|ze|z", "g");

const SAID = "na haslo|(?:with|for|by|using) (?:the |a )?password";
const BEFORE_KEY = new RegExp(`^(.*?)(?<![a-z0-9])(?:${SAID})(?![a-z0-9])(?: \\S+)?(.*)$`, "s");
/** A lower price, but not "100% private" and no "day off". */
const LOWER = "[0-9]{1,2} ?(?:%|procent|percent)(?: (?:off|less|taniej|mniej))?|[0-9]{1,4} (?:zl|pln|eur|euro|gbp|pounds?|usd|dollars?) (?:off|less|taniej|mniej)|half (?:off|price)|(?:za )?pol ceny|taniej|tansz\\w*|cheaper";
const LOWER_PRICE = words(LOWER);
const LOWER_PRICES = words(LOWER, "g");
/** For a group the prices themselves may be what the password opens ("Lower prices for partners"). */
const PRICES = words("nizsz\\w* cen\\w*|lower prices?");
const GIFT = words("(?:gifts?|prezent\\w*|bon(?:y|u|em)?|bonus\\w*|(?:special|today s) (?:offers?|deals?)|ofert\\w* (?:specjaln|promocyjn)\\w*)$|^(?:gifts?|prezent\\w*|bon(?:y|u|em)?|bonus\\w*)");
const FREE = words("free|gratis|darmow\\w*|bezplatn\\w*|za darmo|w cenie(?! [0-9])|included|wolny");
/** Somebody for whom it is meant, and not for all. */
const FOR_SOME = words("(?:for|dla) (?!(?:free|all|every\\w*|each|any\\w*|you|your|orders?|wszystkich|kazd\\w*|ciebie|zamowien\\w*|first|next|pierwsz\\w*|the first|the next)(?![a-z]))\\w+(?: \\w+){0,3}", "g");
const KEY = words("passwords?|passcodes?|hasl(?:o|a|em)", "g");
/** Where another thing begins. Before the words are normalized: there a hyphen is a space. */
const CLAUSE_END = /[,;:!?()|–—]+|\.(?=\s|$)|\s-\s/u;
const AND = / (?:and|or|plus|i|oraz|lub|a) | ?[&+] ?/;

/** The clause with the password: what the word is for, and what else is said in it. */
function around(clause: string): { thing: string; more: string } | undefined {
  const found = BEFORE_KEY.exec(clause);
  if (found === null) return undefined;
  const [before, after] = [squeezed(found[1] ?? ""), squeezed(found[2] ?? "")];
  return before === "" ? { thing: after, more: "" } : { thing: before, more: after };
}

/**
 * Whether a wording with a password offers a lower price or something of the house to whoever says it. A thing of the site ("Free resources
 * for teachers"), a price beside another thing ("Photos with the password …, prints cheaper") or a gift for somebody is no such offer, and
 * neither is a line with two passwords: one of them may open something.
 */
export function isOfferForAll(wording: string): boolean {
  if ((normalizeText(wording).match(KEY) ?? []).length !== 1) return false;
  const clauses = wording.split(CLAUSE_END).map(normalizeText).filter((clause) => clause !== "");
  const at = clauses.findIndex((clause) => BEFORE_KEY.test(clause));
  const found = around(clauses[at] ?? "");
  if (found === undefined) return false;
  // "Na hasło MAMA20, deser gratis": the clause of the password names nothing, so what stands beside it does.
  const beside = found.thing === "" ? (at > 0 ? at - 1 : at + 1) : at;
  const thing = beside === at ? found.thing : (clauses[beside] ?? "");
  const others = [found.more, ...clauses.filter((_, other) => other !== at && other !== beside)];
  if (others.some((text) => SHOWN.test(text.replace(SOLD, " ")))) return false;

  const lower = LOWER_PRICE.test(thing);
  if (SHOWN.test(thing.replace(SOLD, " "))) return lower && squeezed(thing.replace(LOWER_PRICES, " ").replace(PIECES, " ").replace(FILLS, " ").replace(/[^a-z0-9]+/g, " ")) === "";
  if (thing.replace(FOR_SOME, "") !== thing) {
    // Coffee for the guests is coffee, and "10% off for members" names nothing that a page could hold.
    const bare = lower && !/[a-z0-9]/.test(thing.replace(FOR_SOME, " ").replace(LOWER_PRICES, " "));
    return bare || ((lower || FREE.test(thing)) && squeezed(thing.replace(FOR_SOME, " ")).split(AND).every((part) => OVER_COUNTER.test(part)));
  }
  return lower || PRICES.test(thing) || GIFT.test(thing) || (FREE.test(thing) && thing.split(AND).every((part) => part.replace(SOLD, "") !== part));
}
