/**
 * An offer for whoever says a word ("Free coffee with the password …"): the word closes nothing and is no secret. The check of a brief
 * (src/brief/credentials.ts) and the reading of who may see a site (src/analysis/access-wording.ts) take the same rule from here.
 */
import { normalizeText } from "./text.js";

const words = (body: string, flags = ""): RegExp => new RegExp(`(?<![a-z0-9])(?:${body})(?![a-z0-9])`, flags);

const DELIVERY = "delivery|shipping|dostaw\\w*|wysylk\\w*|przesylk\\w*";
/** What is sold or given at the counter although its name speaks of a thing that a site shows: "photo shoot", "entry to the museum". */
const SOLD = words(
  `(?:${DELIVERY})(?: (?:of|for))? (?!(?:na|with|for|dla|on|od|w|z)(?![a-z]))(?:\\w+ ){0,2}?\\w+(?= (?:na|with|for|dla|on|from|od|w|z)(?![a-z]))|(?:photo|film|video) ?(?:shoots?|sessions?|prints?)|prints?|sesj\\w* (?:zdjeciow|foto)\\w*|wydruk\\w*|odbit\\w*|` +
    "(?:courses?|lessons?|workshops?|kurs\\w*|lekcj\\w*|warsztat\\w*)(?! (?:materials?|notes?|recordings?|videos?|documents?|files?|material\\w*|nagra\\w*|notat\\w*|dokument\\w*|plik\\w*))|tickets?|bilet\\w*|" +
    "(?:entry|entrance|admission|wstep\\w*|wejsci\\w*) (?:to|for|do|na) (?:the |a )?(?:muze\\w*|museums?|zoo|concerts?|koncert\\w*|exhibitions?|wystaw\\w*|cinema|kin[ao]|theat\\w*|teatr\\w*|pools?|basen\\w*|parks?|parku?|festival\\w*|festiwal\\w*|castle|zam\\w*)",
  "g",
);
/** What a password opens on a site: a line that names one speaks of a door, whatever it costs. */
const OPENED = words(
  "galler(?:y|ies)|galeri\\w*|album\\w*|documents?|documentation|dokument\\w*|protok\\w*|minutes|plik\\w*|files?|folder\\w*|material\\w*|downloads?|pobier\\w*|pobra\\w*|stron(?:a|e|y|ie)?|podstron\\w*|witryn\\w*|websites?|sites?|pages?|" +
    "portal\\w*|stref\\w*|zones?|sekcj\\w*|sections?|members area|panel\\w*|log ?in\\w*|logow\\w*|wi ?fi|network|siec|sieci|intranet\\w*|accounts?|kont[oa]|cennik\\w*|price lists?|servers?|serwer\\w*|systems?|system\\w*|admin\\w*|" +
    "access|entry|dostep\\w*|wstep\\w*|wejsci\\w*|archiv\\w*|archiw\\w*|registr(?:y|ies)|(?:gift|wish) lists?|list\\w* prezent\\w*",
);
/** What a site shows as well as sells: with a lower price it is sold, and where it is free somebody opens it with the word. */
const SHOWN_OR_SOLD = words(
  "zdjec\\w*|foto\\w*|photos?|photograph\\w*|pictures?|videos?|wideo|films?|filmy|nagra\\w*|recordings?|webinar\\w*|e ?books?|content|tresc\\w*|resources?|tools?|narzedzi\\w*|templates?|szablon\\w*|wzor\\w*|scenariusz\\w*|lectures?|wyklad\\w*|" +
    "sheet music|scores?|nut(?:y|ami)?|presentations?|prezentacj\\w*|worksheets?|kart(?:y|ami)? pracy|recipes?|przepis\\w*|patterns?|guides?|poradnik\\w*|reports?|raport\\w*|notes|notatk\\w*",
);
const SAID = "na haslo|(?:with|for|by|using) (?:the |a )?password";
/** `what` a few words before the password in the same clause, or behind it: "Tańsze bilety na hasło …", "Na hasło … deser gratis". */
const beside = (what: string, between: number): RegExp => words(`(?:${what}),?(?: \\w+){0,${between}},? (?:${SAID})|(?:${SAID}) \\w+,?(?: \\w+){0,${between}} (?:${what})`);
/** A lower price, but not "100% private" and no "day off". */
const LOWER_PRICE = beside("[0-9]{1,2} ?(?:%|procent|percent)(?: (?:off|less|taniej|mniej))?|[0-9]{1,4} (?:zl|pln|eur|euro|gbp|pounds?|usd|dollars?) (?:off|less|taniej|mniej)|half (?:off|price)|pol ceny|taniej|tansz\\w*|cheaper|nizsz\\w* cen\\w*|lower prices?", 6);
const GIFT = beside("gifts?|prezent\\w*|bon(?:y|u|em)?|bonus\\w*|(?:special|today s) (?:offers?|deals?)|ofert\\w* (?:specjaln|promocyjn)\\w*", 0);
const FREE = words("free|gratis|darmow\\w*|bezplatn\\w*|za darmo");
/** What a house gives to its guests: whoever they are, it is no page. */
const GOODS = words(
  `${DELIVERY}|coffees?|teas?|desserts?|cakes?|ice cream|cookies?|snacks?|pizzas?|toppings?|drinks?|shots?|beers?|wine|breakfasts?|lunch(?:es)?|dinners?|meals?|parking|haircuts?|massages?|manicures?|samples?|trials?|consultations?|fittings?|upgrades?|gift wrapping|` +
    "kaw(?:a|y|e)|herbat\\w*|deser\\w*|ciast\\w*|napoj\\w*|piw[oa]|lod(?:y|ow)|sniadani\\w*|obiad\\w*|strzyzeni\\w*|masaz\\w*|probk\\w*|konsultacj\\w*|przymiark\\w*|pakowani\\w* prezent\\w*",
);
/** Somebody for whom it is meant, and not for all. */
const FOR_SOME = words("(?:for|dla) (?!(?:free|all|every\\w*|each|any\\w*|you|orders?|wszystkich|kazd\\w*|ciebie|zamowien\\w*)(?![a-z]))\\w+");
const KEY = words("passwords?|passcodes?|hasl(?:o|a|em)", "g");

/**
 * Whether a wording with a password offers a lower price or something of the house to whoever says it. A thing of the site ("Free resources
 * for teachers") or a gift for somebody is no such offer, and neither is a line with two passwords: one of them may open something.
 */
export function isOfferForAll(wording: string): boolean {
  const text = normalizeText(wording);
  if ((text.match(KEY) ?? []).length !== 1) return false;
  const rest = text.replace(SOLD, " ");
  if (OPENED.test(rest)) return false;
  if (LOWER_PRICE.test(text)) return true;
  if (SHOWN_OR_SOLD.test(rest)) return false;
  return (GIFT.test(text) && !FOR_SOME.test(text)) || (FREE.test(text) && (rest !== text || GOODS.test(text)));
}
