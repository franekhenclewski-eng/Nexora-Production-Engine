/**
 * Selling rules: shops and orders. They tell an online sale from a physical shop, an ordered service, a ride, a quote and
 * free material.
 */
import { containsTerm, normalizeText, removeTerms } from "../../knowledge/text.js";
import type { Capability } from "../../types.js";
import { booksImperatively, booksTable } from "./booking.js";
import { CAPABILITY_KEYWORDS } from "./keywords.js";
import {
  LIST_CONNECTOR,
  LIST_CONNECTORS,
  ONLINE_CONTEXT,
  orderedWords,
  QUOTE_TERMS,
  SELL_VERBS,
  termWordIndexes,
} from "./words.js";

/**
 * "Shop"/"store"/"sklep" on their own are ambiguous: "Shop", "Sklep z płatnościami" or "Jewellery
 * shop with 50 products" sell online, but "Barber shop opening hours" and "Store locator" describe
 * the physical business. A bare shop word means e-commerce only when it heads the feature or comes
 * with selling context, and never together with physical-shop context.
 */
export const SHOP_WORDS = [
  "shop",
  "store",
  "sklep",
  "sklepu",
  "sklepie",
  "sklepy",
  "sklepem",
] as const;
// Whole shop words only (SHOP_WORDS with English plurals): "Storefront photos" and "Shopping guide"
// are not headed by a shop; "Shoppable gallery" sells its items and still is.
const SHOP_HEAD =
  /^(?:(?:our|my|the|a|an|nasz|nasza|naszego|wlasny|wlasnego)\s+)?(?:shops?|stores?|shoppable|sklep(?:u|ie|y|em)?)(?![a-z0-9])/;
const SELLING_TERMS = [
  "product*",
  "produkt*",
  "sell*",
  "sale*",
  "buy*",
  "purchas*",
  "order*",
  "zamow*",
  "sprzeda*",
  "kup*",
  "towar*",
  "asortyment*",
] as const;
/**
 * Shopping as a verb ("You can shop online", "Zrób zakupy online"): e-commerce only with online
 * wording (ONLINE_CONTEXT), so "Come and shop with us" or "Gdzie zrobić zakupy" stay what they were.
 * After a waived account or registration ("No account needed to shop", "Bez konta zrobisz zakupy")
 * the shopping is online (see stripLeadingNegations).
 */
export const SHOPPING_VERB = new RegExp(
  [
    "(?:^|\\s)(?:to|can|and|then|please|just|simply|easily)\\s+shop(?=\\s|$)",
    "|(?:^|\\s)z?rob(?:ic|isz|i)?\\s+zakupy(?![a-z0-9])",
  ].join(""),
);
/**
 * Browsing the shop as the whole object ("Browse the shop", "Browse our store products"): e-commerce,
 * but not the shop's pages ("Browse the store map", "Browse our store photos").
 */
export const BROWSE_SHOP = new RegExp(
  "(?:^|\\s)browse\\s+(?:the|our)\\s+(?:online\\s+)?(?:shop|store)" +
    "(?=$|\\s+\\||\\s+(?:online|products?|range|collection\\S*)(?![a-z0-9]))",
);
/**
 * A waived account before shopping that the negation itself does not strip ("No need to create an
 * account to shop"): the shopping is online.
 */
const WAIVED_ACCOUNT_SHOPPING =
  /(?:^|\s)(?:no|without)\s+(?:\S+\s+){0,4}?(?:account|login|registration|sign up|signup)\s+(?:\S+\s+){0,2}?to\s+shop(?=\s|$)/;
/** Guides about where or how to shop ("Where to shop in town", "Best places to shop"): not a shop. */
const SHOPPING_GUIDE_TERMS = [
  "where",
  "places",
  "place to",
  "how to",
  "tips",
  "guide*",
  "reasons",
  "gdzie",
  "porad*",
  "przewodnik*",
] as const;
const IN_PERSON_SHOPPING = [
  "in person",
  "in store",
  "locally",
  "osobiscie",
] as const;
const PHYSICAL_SHOP_TERMS = [
  "opening hours",
  "hours",
  "locator*",
  "finder*",
  "location*",
  "address*",
  "find us",
  "visit us",
  "directions",
  "godzin*",
  "otwarci*",
  "lokalizator*",
  "lokalizac*",
  "adres*",
  "dojazd*",
  "stacjonarn*",
] as const;

/**
 * Selling or ordering online without a shop word ("Order online", "Sprzedaż biletów", "Zamawianie
 * jedzenia z dostawą"): e-commerce. Order/ticket tracking and service booking are excluded (see
 * ordersOnline), so "Online order tracking" and "Zamów wizytę online" are not commerce.
 */
export const ORDERING_TERMS = [
  "online order*",
  "order online",
  "food order*",
  "zamow online",
  "zamowienia online",
  "zamowienie online",
  "zamowien online",
  "zamawianie online",
  "zamawianie jedzenia",
  "sell tickets",
  "ticket sale*",
  "buy tickets",
  "online tickets",
  "purchase tickets",
  "sprzedaz biletow",
  "bilety online",
  // Pre-orders and product orders are sales even without "online".
  "pre order*",
  "preorder*",
  "order a cake",
  "order cakes",
  "cake order*",
  "catering order*",
  "zamow tort*",
  "zamowienia tortow",
  "zamow catering*",
  "zamowienia cateringu",
  "zamowienie cateringu",
] as const;
/**
 * Ordering wording after the sale (order tracking, status and history), with the order or parcel
 * word it qualifies: never a sale itself, but it does not undo the ordering named next to it
 * ("Online ordering with order tracking" sells; "Online order tracking" does not).
 */
const ORDER_NOUN =
  "(?:order|orders|ordering|(?:zamowie|deliver|shipment|parcel|przesyl|paczk|dostaw)[^\\s|]*)";
/** Up to two words between a post-sale word and its order noun ("Track your online order"), not a list item. */
const POST_SALE_GAP = "(?:(?!(?:and|or|i|lub|oraz|albo)\\s)[^\\s|]+\\s+){0,2}?";
const POST_SALE_ORDER_SPAN = new RegExp(
  `(?<![a-z0-9])(?:${ORDER_NOUN}\\s+)?(?:track|sledz|status|histor)[^\\s|]*` +
    `(?:\\s+${POST_SALE_GAP}${ORDER_NOUN}(?![^\\s|]))?`,
  "g",
);
const CONTACT_CONTEXT = ["kontakt*", "contact*"] as const;
/**
 * What is ordered is not a product: booked services, quotes, callbacks and contact requests ("Zamów
 * wizytę online", "Zamów wycenę online", "Zamów oddzwonienie przez stronę").
 */
const NON_SALE_ORDER_CONTEXT = [
  ...CONTACT_CONTEXT,
  "consult*",
  "konsultac*",
  "appointment*",
  "wizyt*",
  "visit",
  "visits",
  "session*",
  "sesj*",
  "spotkan*",
  "meeting*",
  "wycen*",
  "quote*",
  "valuation*",
  "oddzwon*",
  "callback*",
  "call back",
  "rozmow*",
  // Rides are ordered, not bought in a shop ("Zamów taksówkę online", "Order a taxi online").
  "taxi",
  "cab",
  "uber",
  "taksowk*",
  "transport",
  "przejazd*",
] as const;
const SERVICE_TAIL = "(?= ?$| (?:\\||online|now|today|here|services?|for|at|on|from|in|through|via|with|by|of|and|or)(?![a-z]))";
/**
 * A service of the client that is ordered ("Zamów sprzątanie online", "Order a translation online"): someone comes or
 * works, and nothing is put in a basket. Only the ordered object itself counts, so "Order cleaning products", "Order a
 * repair manual" and "Zamów środki do sprzątania" are goods, and "Food order service" is a way to order. Buying a
 * service ("Kup usługę online") is a sale. "Serwis kawowy" and "serwis do herbaty" are china. The list is closed, because an unknown object is more often a product.
 */
const ORDERED_SERVICE = new RegExp(
  [
    `(?<![a-z])(?<!how to )order(?:ing(?: of)?)? ${orderedWords("{0,3}")}(?:clean(?:ing)?|translations?|inspections?|repairs?|maintenance|servicing|car wash|laundry|ironing|mowing|gardening|proofreading|pest control)${SERVICE_TAIL}`,
    `(?<![a-z])(?<!how to )order(?:ing(?: of)?)? ${orderedWords("{1,3}")}(?<!(?:catering|food|meal|delivery|room|dinner|tea|coffee) )services?${SERVICE_TAIL}`,
    `(?<![a-z])ordering of (?:our )?services?${SERVICE_TAIL}`,
    `(?<![a-z])(?<!jak )zam(?:ow|owic|owisz|awiaj|awiasz) ${orderedWords("{0,3}")}` +
      "(?:sprzatanie|mycie|pranie|tlumaczeni[ea]|przeglad(?! prasy)|naprawe|naprawy|uslug[ei](?! catering)|serwis(?! [a-z]+y(?![a-z])| do )|remont|przeprowadzke|koszenie|czyszczenie|prasowanie|odsniezanie|wywoz|dezynsekcje|deratyzacje|dezynfekcje|montaz|ciecie|audyt)(?![a-z])",
    `(?<![a-z])zam(?:owieni[ae]|awiani[ae]) (?:na )?${orderedWords("{0,2}")}` +
      "(?:uslug(?! catering)|serwisu(?! [a-z]+ego(?![a-z])| do )|remont(?:u|ow)|przeprowadz(?:ki|ek)|sprzatania|mycia|prania|tlumaczen(?:ia)?|napraw(?:y)?|przeglad(?:u|ow)(?! prasy)|koszenia|czyszczenia|prasowania|odsniezania|wywozu|dezynsekcji|deratyzacji|dezynfekcji|montazu|ciecia|audytu)(?![a-z])",
  ].join("|"),
);
/** A book in another language ("Order Bible translations online"), and no work of a translator ("Zamów tłumaczenie książki online"). */
export const TRANSLATED_BOOK =
  /(?<![a-z])(?:(?:bible|scripture) translations?|translations? of the (?:bible|scriptures?)|(?:the|new|latest) (?:[a-z]+ )?translations? of the (?:book|novel)|tlumaczeni[a-z]* (?:[a-z]+ )?bibli[a-z]*|(?:angielski|polski|niemiecki|francuski|hiszpanski|wloski|ukrainski|now|najnowsz)[a-z]* tlumaczeni[ae] (?:ksiazk|powiesc)[a-z]*)(?![a-z])/;
/**
 * Goods beside the service ("Zamów usługi i produkty online"): they need the basket all the same. In another clause they
 * belong to the price ("Zamów naprawę online, robocizna i części w cenie"), and "części wspólne" are cleaned.
 */
const GOODS_TOO =
  /(?<![a-z])(?:i|oraz|lub|albo|and|or) (?:(?:our|the|new|spare|other|nasze|nowe|inne) )?(?:produkt[a-z]*|towar[a-z]*|czesci(?! wspoln)|akcesori[a-z]*|products?|goods|parts|accessories)(?![a-z])/;
export const ordersService = (text: string): boolean =>
  text.split(" | ").some((clause) => ORDERED_SERVICE.test(clause) && !TRANSLATED_BOOK.test(clause) && !GOODS_TOO.test(clause));
/**
 * "Zamów kurs" orders a ride when a ride destination or channel follows ("Zamów kurs na lotnisko",
 * "Zamów kurs przez aplikację", RIDE_ORDER_ROUTE). At the end of its clause ("Zamów kurs online")
 * it is the usual wording for buying an online course, so it is a ride only when the feature also
 * names a ride (RIDE_CONTEXT, see ordersRide). A course subject after z/do/na ("Zamów kurs z
 * programowania online"), "Zamów kurs angielskiego online" and plural "kursy" are products.
 */
const RIDE_ORDER_ROUTE = new RegExp(
  "(?<![a-z0-9])zamow kurs(?:\\s+online)?\\s+(?:na lotnisko|na dworzec|na stacje|z lotniska|z dworca" +
    "|do centrum|do domu|do hotelu|pod (?:adres|wskazany)|przez aplikacj\\S*|taxi|taksowk\\S*)(?![a-z0-9])",
);
const RIDE_ORDER_BARE = /(?<![a-z0-9])zamow kurs(?:\s+online)?(?=$|\s+\|)/;
/** Ride wording that makes a bare "Zamów kurs (online)" a ride ("Taxi - zamów kurs online"). */
const RIDE_CONTEXT = ["taxi", "taksowk*", "przejazd*", "uber"] as const;
/**
 * Taxi and ride-hailing drivers and their licences or training ("Kurs na taksówkarza - zamów kurs
 * online", "Szkolenie dla kierowców taxi", "Licencja taxi", "Kurs przewozu osób Uber", "Order taxi
 * driver training online"): the ride words qualify the driver or the course, so they are removed
 * before the ride checks of ordersOnline. "Zamów kurs taxi online", "Taxi - zamów kurs online" and a
 * driver's own "Kierowca taxi - zamów kurs online" still order a ride.
 */
const DRIVER_TRAINING_SPAN = new RegExp(
  "(?<![a-z0-9])(?:taksowkarz\\S*|(?:taxi|cab|uber)\\s+drivers?|(?:(?:dla|na)\\s+kierowc|licencj)\\S*\\s+(?:taxi|uber\\S*|taksowk\\S*)" +
    "|(?:kurs\\S*|szkoleni\\S*|licencj\\S*)\\s+(?:na\\s+|z\\s+)?przewoz\\S*\\s+osob\\S*(?:\\s+(?:taxi|uber\\S*))?)(?![a-z0-9])",
  "g",
);
/**
 * Objects ordered next to a booking that are not sold in a shop: prescriptions, trials and demos,
 * brochures and transfers ("Umów wizytę lub zamów receptę online", "Book a viewing or order a brochure
 * online", "Book a room or order an airport transfer online"). Used only for the later items of a
 * booked feature (see ordersOnline), so a standalone "Zamów receptę online" keeps its outcome.
 */
const BOOKED_NON_SALE_CONTEXT = [
  "recept*",
  "prescription*",
  "trial*",
  "demo*",
  "transfer*",
  "brochure*",
  "broszur*",
] as const;
/**
 * Free information material ("Order a free brochure online"); printed brochures may be a print shop's
 * products. Like NON_SALE_ORDER_CONTEXT it covers only its own list item ("Order a free brochure or
 * buy books online" sells the books, see ordersOnline).
 */
const FREE_MATERIAL_CONTEXT = [
  "free brochure*",
  "free leaflet*",
  "bezplatna broszura",
  "bezplatne broszury",
  "bezplatna ulotka",
  "bezplatne ulotki",
] as const;
/**
 * Context that keeps a bare ordering/selling verb + "online" from meaning a shop (the explicit
 * ORDERING_TERMS still count): free samples and catalogues, property sales and classifieds ("Oferty
 * sprzedaży mieszkań na stronie", "Ogłoszenia - kupię sprzedam online"), and a booked date
 * ("Zamów termin online").
 */
const NON_SHOP_VERB_CONTEXT = [
  "probk*",
  "sample*",
  "katalog*",
  "catalog*",
  "catalogue*",
  ...FREE_MATERIAL_CONTEXT,
  "mieszka*",
  "nieruchomo*",
  "house",
  "houses",
  "your home",
  "apartment*",
  "property",
  "properties",
  "real estate",
  "ogloszen*",
  "classified*",
  "termin*",
  // The visitor sells to the client (car or house buyers): not the client's shop.
  "sell your",
  "sell yours",
  "sprzedaj swoj*",
  "sprzedaj nam",
] as const;
/** At most this many words between an ordering/selling verb and its ONLINE_CONTEXT ("Kup karnet online"). */
const ORDER_VERB_REACH = 3;

/**
 * True when a bare shop word ("Shop", "store"), shopping as a verb with online wording ("to shop
 * online", see SHOPPING_VERB) or browsing the shop (BROWSE_SHOP) means selling online in this feature.
 */
export function sellsOnline(feature: string): boolean {
  if (containsTerm(feature, PHYSICAL_SHOP_TERMS)) return false;
  const text = normalizeText(feature);
  if (
    (BROWSE_SHOP.test(text) ||
      WAIVED_ACCOUNT_SHOPPING.test(text) ||
      (SHOPPING_VERB.test(text) && containsTerm(feature, ONLINE_CONTEXT))) &&
    !containsTerm(feature, IN_PERSON_SHOPPING) &&
    !containsTerm(feature, SHOPPING_GUIDE_TERMS)
  ) {
    return true;
  }
  if (!containsTerm(feature, SHOP_WORDS)) return false;
  return SHOP_HEAD.test(text) || containsTerm(feature, SELLING_TERMS);
}

/** True when a clause has an ordering/selling verb close to online wording ("Sell gift vouchers online"). */
function verbNearOnline(clause: string): boolean {
  const verbs = termWordIndexes(clause, SELL_VERBS);
  const online = termWordIndexes(clause, ONLINE_CONTEXT);
  return verbs.some((verb) =>
    online.some((at) => Math.abs(at - verb) <= ORDER_VERB_REACH + 1),
  );
}

/**
 * The feature without the list items that follow its ordering wording ("Order online or visit us"
 * -> "order online"): the context of an item joined by "or"/"lub" is not what is ordered.
 */
function orderedObjectScope(text: string): string {
  return text
    .split(" | ")
    .map((clause) => {
      const words = clause.split(" ");
      const verbs = termWordIndexes(clause, [...SELL_VERBS, ...ORDERING_TERMS]);
      if (verbs.length === 0) return clause;
      const first = Math.min(...verbs);
      const connector = words.findIndex(
        (word, index) => index > first && LIST_CONNECTORS.has(word),
      );
      return connector < 0 ? clause : words.slice(0, connector).join(" ");
    })
    .join(" | ");
}

/** The clauses of a text and the items joined in each ("Order food online and book a table"): each may order something of its own. */
const orderedItems = (text: string): string[] =>
  text.split(" | ").flatMap((clause) => (LIST_CONNECTOR.test(clause) ? [clause, ...clause.split(LIST_CONNECTOR).map((item) => item.trim())] : [clause]));

/** Words that name no object of their own next to an ordering verb ("Free brochure - order online now"). */
const NO_OBJECT_TERMS = [
  ...SELL_VERBS,
  ...ONLINE_CONTEXT,
  "now",
  "here",
  "today",
  "teraz",
  "tutaj",
  "dzis",
  "it",
  "them",
  "your",
  "our",
  "a",
  "an",
  "the",
  "yours",
  "copy",
  "copies",
] as const;
/** False for "zamów online", which orders what is named beside it. */
export const namesObject = (text: string): boolean => /[^\s|]/.test(removeTerms(text, NO_OBJECT_TERMS));

/**
 * The normalized text without the list items and clauses that name free material
 * (FREE_MATERIAL_CONTEXT): "Free brochure - buy tickets online" -> "buy tickets online", "Order a free
 * brochure online" -> "". When what remains names no object of its own ("Free brochure - order
 * online"), the free material is what is ordered, so nothing remains.
 */
function withoutFreeMaterial(text: string): string {
  if (!containsTerm(text, FREE_MATERIAL_CONTEXT)) return text;
  const rest = text
    .split(" | ")
    .map((clause) => {
      if (!containsTerm(clause, FREE_MATERIAL_CONTEXT)) return clause;
      const items: string[][] = [[]];
      for (const word of clause.split(" ")) {
        if (LIST_CONNECTORS.has(word)) items.push([]);
        else items[items.length - 1]?.push(word);
      }
      return items
        .map((item) => item.join(" "))
        .filter(
          (item) => item !== "" && !containsTerm(item, FREE_MATERIAL_CONTEXT),
        )
        .join(" and ");
    })
    .filter((clause) => clause !== "")
    .join(" | ");
  return namesObject(rest) ? rest : "";
}

/** True when ordered text (a feature or one list item) is a sale, given no non-sale object. */
function ordersSale(text: string): boolean {
  if (containsTerm(text, ORDERING_TERMS)) return true;
  if (containsTerm(text, NON_SHOP_VERB_CONTEXT)) return false;
  // The verb and the online wording must be in the same clause (clauses are joined by " | ").
  return text.split(" | ").some(verbNearOnline);
}

/**
 * True when ordered text orders a ride: "Zamów kurs" with a ride destination or channel, or at the
 * end of its clause when the whole feature (`text`) names a ride ("Taxi - zamów kurs online").
 */
function ordersRide(ordered: string, text: string): boolean {
  return (
    RIDE_ORDER_ROUTE.test(ordered) ||
    (RIDE_ORDER_BARE.test(ordered) && containsTerm(text, RIDE_CONTEXT))
  );
}

/**
 * True when a clause names a quote beside its ordering verb, before anything joined to it ("Zamów wycenę lub zamów produkt
 * online", "Order a quote or buy parts online"). Any clause counts, so a quote in a clause after the purchase is found; one
 * joined to the purchase in the same clause is left to ordersQuote.
 */
export function ordersQuoteFirst(feature: string): boolean {
  return orderedObjectScope(normalizeText(feature))
    .split(" | ")
    .some(
      (clause) =>
        termWordIndexes(clause, SELL_VERBS).length > 0 &&
        containsTerm(clause, [...QUOTE_TERMS, "quote", "quotes"]),
    );
}

/** True when an ordering verb takes a quote as its object ("Zamów wycenę", "Order a quote"). */
export function ordersQuote(feature: string): boolean {
  return normalizeText(feature)
    .split(" | ")
    .some((clause) => {
      const quotes = termWordIndexes(clause, [...QUOTE_TERMS, "quote", "quotes"]);
      return termWordIndexes(clause, SELL_VERBS).some((verb) =>
        quotes.some((at) => at - verb >= 1 && at - verb <= 2),
      );
    });
}

/** True when the feature orders or sells online without a shop word ("Order online", "Bilety online"). */
export function ordersOnline(
  feature: string,
  matched: ReadonlySet<Capability>,
): boolean {
  const text = withoutFreeMaterial(
    normalizeText(feature)
      .replace(POST_SALE_ORDER_SPAN, " ")
      .replace(DRIVER_TRAINING_SPAN, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  const booking = matched.has("booking");
  // A service alone becomes a feature of its own and is asked about. Beside a capability nobody would ask, so it is
  // planned as a sale, and a service that is paid online is one anyway. A booking may hold the service.
  const service = (item: string): boolean => (booking || matched.size === 0) && ordersService(item);
  const sells = (item: string): boolean =>
    !containsTerm(item, NON_SALE_ORDER_CONTEXT) && !service(item) && !ordersRide(item, text) && ordersSale(item);
  if (booking) {
    // What is booked is not sold, but an item with its own purchase is ("Reserve a table or order takeaway online",
    // "Order food online and book a table"); prescriptions, trials, brochures and transfers ordered next to a
    // booking are not ("Umów wizytę lub zamów receptę online").
    return orderedItems(text).some(
      (item) =>
        namesObject(item) &&
        !containsTerm(item, [...CAPABILITY_KEYWORDS.booking, ...BOOKED_NON_SALE_CONTEXT]) &&
        !booksTable(item) &&
        !booksImperatively(item) &&
        sells(item),
    );
  }
  const scope = orderedObjectScope(text);
  if (!containsTerm(scope, NON_SALE_ORDER_CONTEXT) && !service(scope) && !ordersRide(scope, text)) return ordersSale(text);
  // Only the items with non-sale context are vetoed: "Order a taxi or buy tickets online" sells. An order without an
  // object is for what stands beside it ("Taxi, order online"), unless that is only a way to get in touch.
  const forAnother = containsTerm(removeTerms(scope, CONTACT_CONTEXT), NON_SALE_ORDER_CONTEXT) || service(scope) || ordersRide(scope, text);
  return orderedItems(text).some((item) => (namesObject(item) || !forAnother) && sells(item));
}
