/**
 * Booking rules: when "book" and "reserve" are verbs, booking without an object, tables in a restaurant or in a shop,
 * bookings by telephone, and signing up for a class or an event.
 */
import { cachedTerm, containsTerm, NEGATORS } from "../../knowledge/text.js";
import { BOOK_IMPERATIVES, CAPABILITY_KEYWORDS } from "./keywords.js";
import { COLLECT_TERMS, LIST_CONNECTORS, ONLINE_CONTEXT, SELL_VERBS, termWordIndexes } from "./words.js";

/**
 * A bare booking verb after a purpose or modal word ("No account required to book", "Guests can
 * book"): negatable booking wording ("No need to book"); booking only at the end of its clause or
 * before online/time wording (see BARE_BOOKING), so "Join our book club" is not booking.
 */
export const BARE_BOOKING_VERBS = [
  "to book",
  "can book",
  "to reserve",
  "can reserve",
] as const;
const BARE_BOOKING =
  /(?:^|\s)(?:to|can|please|then|easily|simply|just|and)\s+(?:book|reserve)(?=$|\s+(?:online|now|here|today|in advance|ahead)(?![a-z0-9]))/;
/**
 * Offline channels ("Call us to book", "Email us to book", "Ask at reception to book") and
 * non-booking leads ("Too late to book", "Nothing to book"): a bare booking verb with them is not
 * online booking, unless online wording (BARE_BOOKING_ONLINE) is named as well.
 */
const OFFLINE_BOOKING_CHANNELS = [
  "call",
  "calls",
  "calling",
  "phone",
  "telephone",
  "ring",
  "text",
  "sms",
  "whatsapp",
  "email",
  "e mail",
  "mail us",
  "message",
  "messenger",
  "write",
  "contact",
  "visit",
  "ask",
  "speak",
  "talk",
  "telefonicznie",
  "walk in",
  "walk ins",
  "reception",
  "front desk",
  "in store",
  "in person",
  "too late",
  "nothing",
] as const;

/**
 * "Order a table" / "Zamów stolik" is a restaurant reservation only with restaurant context
 * (RESTAURANT_TABLE_CONTEXT) or when the table is the whole object ("Zamów stolik online", "Order a
 * table for 4 online", see TABLE_BOOKING_TAIL); otherwise a table product is ordered ("Order a table
 * lamp online", "Zamów stolik RTV online", "Zamów stolik z IKEA online"). See booksTable.
 */
export const TABLE_BOOKING_TERMS = ["zamow stolik", "order a table"] as const;
/** Furniture wording: "Zamów stolik kawowy online" buys a coffee table, even with dinner wording. */
const FURNITURE_CONTEXT = [
  "kawow*",
  "nocn*",
  "ogrodow*",
  "drewnian*",
  "mebl*",
  "furniture",
  "coffee",
  "bedside",
  "wooden",
  "chair*",
  "krzes*",
] as const;
/** Restaurant or party wording that makes an ordered table a reservation ("Zamów stolik dla 4 osób"). */
const RESTAURANT_TABLE_CONTEXT = [
  "restaurant*",
  "restauracj*",
  "bistro*",
  "pub",
  "cafe",
  "kawiarni*",
  "dinner*",
  "lunch*",
  "brunch*",
  "breakfast*",
  "kolacj*",
  "obiad*",
  "sniadani*",
  // Food ordered next to the table ("Zamów stolik lub catering", "Order a table or takeaway").
  "catering",
  "cateringu",
  "takeaway",
  "take away",
  "na wynos",
  "people",
  "person",
  "persons",
  "guest",
  "guests",
  "osob*",
  "gosci",
  "wesel*",
  "wedding*",
  "urodzin*",
  "birthday*",
  "party",
  "imprez*",
  "rocznic*",
  "anniversar*",
] as const;
/**
 * Words that may follow the ordered table when it is the whole object: online and time wording,
 * a party size or a day ("Order a table for 4 online", "Zamów stolik na sobotę teraz").
 */
const TABLE_BOOKING_TAIL = new RegExp(
  [
    "^(?:online|now|teraz|today|tonight|tomorrow|dzis|dzisiaj|jutro|here|tutaj|internet\\S*|przez|strone|stronie",
    "|via|the|our|website|site|on|for|dla|na|at|in|w|o|a|an|godz\\S*|godzin\\S*|pm|am|h|\\d+",
    "|one|two|three|four|five|six|seven|eight|nine|ten|twelve|dwa|dwie|dwoch|trzy|trzech|cztery|czterech",
    "|piec|pieciu|szesc|szesciu|osiem|osmiu|dziesiec|dziesieciu|weekend\\S*|evening|wieczor\\S*",
    "|przy|by|near|garden|ogrodku|ogrodzie|terrace|tarasie|patio|window|oknie|oknem|outside|inside|indoor|outdoor|sali|vip",
    "|monday|tuesday|wednesday|thursday|friday|saturday|sunday",
    "|poniedzial\\S*|wtor\\S*|srod\\S*|czwart\\S*|piat\\S*|sobot\\S*|niedziel\\S*)$",
  ].join(""),
);

/** TABLE_BOOKING_TAIL place words that may also be where a furniture table goes ("for the garden"). */
const TABLE_PLACE_WORDS =
  /^(?:garden|terrace|patio|outside|inside|indoor|outdoor)$/;

/** True when `item[at]` follows "for" or "for the" ("Order a table for the garden"). */
function placedFor(item: readonly string[], at: number): boolean {
  return (
    item[at - 1] === "for" ||
    (["the", "our", "your", "a"].includes(item[at - 1] ?? "") &&
      item[at - 2] === "for")
  );
}

/** Food ordered right after a reserved table ("Zamów stolik lub zamów jedzenie online"). */
const TABLE_FOOD_TERMS = [
  "jedzeni*",
  "food",
  "pizz*",
  "tort*",
  "posilk*",
  "dani*",
  "meal*",
  "sushi",
  "burger*",
] as const;

/** Delivery wording: an ordered table that is delivered is furniture ("Zamów stolik dziś, dostawa jutro"). */
const TABLE_DELIVERY_TERMS = [
  "dostaw*",
  "delivery",
  "delivered",
  "shipping",
  "wysylk*",
  "kurier*",
] as const;

/** TABLE_BOOKING_TAIL words that name no party, time or place ("Order a table online now"). */
const TABLE_TAIL_FILLER =
  /^(?:online|now|here|internet\S*|via|the|our|website|site|on|for|at|in|by|a|an)$/;
/**
 * Classes, lessons, training sessions and patients turn a sign-up into booking ("Sign up for classes",
 * "Zapisz się na trening", "Rejestracja pacjentów online"), like "zapisy na zajęcia". Whole words
 * "class"/"classes" ("classic" is not a class); no bare "trial" ("Free trial signup" is a SaaS account), no
 * "training" or "trening*" ("Sign up for training platform", "Zapisz się na plan treningowy"), and no bare
 * "session" (sessions of a conference are registered for in a form).
 */
export const BOOKING_SIGN_UP_CONTEXT = [
  "class",
  "classes",
  "lesson*",
  "zajeci*",
  "zajec",
  "lekcj*",
  "pacjent*",
  "patient*",
] as const;
/** Sessions one attends ("Sign up for a trial session"), unless their clause speaks of watching or of films. */
export const SESSION_TERMS = [
  "trening",
  "treningi",
  ...["trial", "taster", "training", "workout", "fitness", "yoga", "pilates", "coaching", "therapy", "massage", "photo"].map((kind) => `${kind} session*`),
  ...["coachingow*", "terapeutyczn*", "treningow*", "jogi", "pilatesu", "masazu", "zdjeciow*"].map((kind) => `sesje ${kind}`),
  "trial training*",
] as const;
export const WATCHED =
  /(?<![a-z])(?:watch|stream|oglada[a-z]*|obejrz[a-z]*|videos?|wideo|films|film(?:y|ow|ach|ami)|recorded|recordings|nagran(?:e|ych|ia|iach|iami)|on demand|na zadanie)(?![a-z])/;

/** What a sign-up opens an account for, though an activity stands beside it ("Sign up for the yoga app"). */
const NO_ACTIVITY =
  "(?:platform|app(?![a-z])|apps|aplikac|course|kurs|plan|program|newsletter|teacher|instructor|instruktor|training|szkol|studies|studia|communit|spoleczn|club|klub|membership|czlonkostw|abonament|karnet|subscri|challenge|wyzwan|portal|serwis|forum|account|konto|alert|news|updates|publi[ck])";
const PREPOSITION = "(?:online|now|today|here|teraz|dzis|tutaj|with|at|in|on|from|by|via|for|and|or|of|about|w|we|z|ze|u|dla|przez|do|od|i|lub|oraz|na|o)(?![a-z])";
/**
 * The rest of a sign-up for one activity ("Sign up for hot yoga", "Zapisz się na masaż pleców", "Zapisz się do lekarza"),
 * and not for a plan, a course or a platform. An English activity is the last noun: "yoga videos" and "massage exam" are none.
 */
export const SIGN_UP_FOR_ACTIVITY = new RegExp(
  `(?<![a-z])(?:(?:for|na) (?:(?!${NO_ACTIVITY}|${PREPOSITION})[a-z]+ ){0,4}(?:yoga|pilates|zumba|massages?|therapy|consultations?|haircuts?|manicures?|pedicures?|facials?|` +
    `(?:joge|zumbe|masaze?|terapie|strzyzenie|paznokcie|konsultacj[ae])(?: (?!${NO_ACTIVITY}|${PREPOSITION})[a-z]+){0,3})(?=$| (?:\\||${PREPOSITION}))|` +
    "do (?:(?:nasz[a-z]*|swoj[a-z]*) )?(?:lekarza|dentysty|stomatologa|specjalisty|fizjoterapeuty|psychologa|dietetyka|weterynarza|fryzjera|barbera|kosmetyczki|kosmetologa|masazysty)(?![a-z]))",
);

export const NON_IMPERATIVE_BOOKING = CAPABILITY_KEYWORDS.booking.filter(
  (term) => !(BOOK_IMPERATIVES as readonly string[]).includes(term),
);
/** Book-as-a-noun wording (publishers, authors): "Book your copy", "signed copies of the book". */
const BOOK_NOUN_CONTEXT = [
  "copy",
  "copies",
  "ebook*",
  "author*",
  "publish*",
  "novel*",
  "chapter*",
  "paperback*",
  "hardcover*",
  "ksiazk*",
] as const;
/**
 * Words that may come right before an imperative "book" ("Click to book a table", "You can book
 * online", "Just book online", "Pre-book your table").
 */
const BOOK_IMPERATIVE_LEAD =
  /(?:^|(?:^|\s)(?:to|please|and|or|then|now|here|can|click|tap|easily|simply|just|quickly|instantly|also|pre)\s)(?:book|reserve)\s/;

/** The word a booking verb takes as its object, past an article or possessive ("book a table" -> "table"). */
const BOOKED_OBJECT =
  /(?<![a-z0-9])(?:book|reserve)\s(?:(?:a|an|the|your|our|my)\s)?([a-z0-9]+)/g;
/** Objects that are booked, never a book: the place or appointment named right after the verb. */
const BOOKED_OBJECT_TERMS = [
  "table*",
  "stolik*",
  "room*",
  "pokoj*",
  "seat*",
  "miejsc*",
  "appointment*",
  "consultation*",
  "wizyt*",
  "konsultacj*",
] as const;

/**
 * True when book-noun wording (BOOK_NOUN_CONTEXT) makes "book" a noun ("Book your copy today",
 * "Signed copies available, book now", "Reserve a signed or unsigned copy"), unless a booking verb
 * names a place or appointment as its object: then the book noun is a separate matter ("Book a table
 * and bring a copy of your ID", "Book a table. Bring a copy of your ID").
 */
function namesBookNoun(feature: string): boolean {
  if (!containsTerm(feature, BOOK_NOUN_CONTEXT)) return false;
  return ![...feature.matchAll(BOOKED_OBJECT)].some((match) =>
    containsTerm(match[1] ?? "", BOOKED_OBJECT_TERMS),
  );
}

/**
 * True when the feature names an offline booking channel (OFFLINE_BOOKING_CHANNELS) that is not
 * waived by a negator just before it ("No phone call needed to book" books online).
 */
function usesOfflineChannel(feature: string): boolean {
  return feature.split(" | ").some((clause) => {
    const words = clause.split(" ");
    return termWordIndexes(clause, OFFLINE_BOOKING_CHANNELS).some(
      (at) =>
        !words
          .slice(Math.max(0, at - 2), at)
          .some((word) => NEGATORS.has(word)),
    );
  });
}

/**
 * "Book ..." imperatives were booking before the "reserve ..." ones were added; only the latter yield
 * to an offline channel ("Call us to reserve a table", "Reserve a table by phone"), so "Call us to
 * book a table" keeps its earlier outcome.
 */
const BOOK_VERB_IMPERATIVES = BOOK_IMPERATIVES.filter((term) =>
  term.startsWith("book "),
);
const RESERVE_IMPERATIVES = BOOK_IMPERATIVES.filter((term) =>
  term.startsWith("reserve "),
);
/**
 * Guide or question wording before a bare booking verb ("Where to book", "How to reserve", "Things
 * to book in advance"): a guide about booking, not booking on the site (see SHOPPING_GUIDE_TERMS).
 */
const BOOKING_GUIDE_TERMS = [
  "where",
  "when",
  "who",
  "what",
  "how",
  "things",
  "places",
  "tips",
  "guide*",
  "gdzie",
  "kiedy",
] as const;

/** Online wording that keeps a bare booking verb next to an offline channel ("Visit our website to book"). */
const BARE_BOOKING_ONLINE = [
  ...ONLINE_CONTEXT,
  "website",
  "web site",
  "our site",
  "app",
] as const;

/**
 * True when a clause starts (or continues) with a booking imperative ("Book a table", "Click to book
 * now") or ends with a bare booking verb after a purpose word ("No account required to book"), but
 * not a bare booking verb through an offline channel ("Call us to book", OFFLINE_BOOKING_CHANNELS).
 */
export function booksImperatively(feature: string): boolean {
  if (namesBookNoun(feature)) return false;
  const offline =
    usesOfflineChannel(feature) && !containsTerm(feature, BARE_BOOKING_ONLINE);
  // Click and collect reserves products, not a booking ("Reserve online, collect in store"), unless
  // a table or room is reserved ("Reserve a table or order for collection online").
  const collect =
    containsTerm(feature, COLLECT_TERMS) &&
    !containsTerm(feature, RESERVED_PLACE_TERMS);
  // A booking request through a form keeps HEAD's contact form ("Use the form to book").
  const form = containsTerm(feature, BOOKING_FORM_TERMS);
  return feature
    .split(" | ")
    .some(
      (clause) =>
        (BOOK_IMPERATIVE_LEAD.test(clause) &&
          (containsTerm(clause, BOOK_VERB_IMPERATIVES) ||
            (!offline &&
              !collect &&
              containsTerm(clause, RESERVE_IMPERATIVES)))) ||
        (!offline && !form && bareBooking(clause, collect)),
    );
}
/** Places that are booked even next to click-and-collect wording. */
const RESERVED_PLACE_TERMS = [
  "table*",
  "stolik*",
  "room*",
  "pokoj*",
  "seat*",
  "miejsc*",
] as const;
/** Forms named next to a bare booking verb ("Fill in the form to book", "Want to book? Use our online form"). */
const BOOKING_FORM_TERMS = ["form", "formularz*"] as const;

/**
 * True when a clause ends with a bare booking verb (BARE_BOOKING) that does not follow guide or
 * question wording ("Where to book", "When to book", "Who can book", "Things to book in advance"),
 * and is not "reserve" next to click-and-collect wording (`collect`, see COLLECT_TERMS).
 */
function bareBooking(clause: string, collect = false): boolean {
  const match = BARE_BOOKING.exec(clause);
  return (
    match !== null &&
    !(collect && match[0].endsWith("reserve")) &&
    !containsTerm(clause.slice(0, match.index), BOOKING_GUIDE_TERMS)
  );
}

/**
 * True when the feature orders a restaurant table ("Zamów stolik online", "Order a table for 4
 * online", "Zamów stolik na wesele"): restaurant or party context, or only online, time, party-size
 * or place wording after the table (TABLE_BOOKING_TAIL) up to the next list item, with at least one
 * such word before a list connector. A table product ("Order a table lamp online", "Zamów stolik RTV
 * online", "Zamów stolik kawowy", "Zamów stolik lub sofę online") is not booked.
 */
export function booksTable(feature: string): boolean {
  if (containsTerm(feature, FURNITURE_CONTEXT)) return false;
  return feature.split(" | ").some((clause) =>
    TABLE_BOOKING_TERMS.some((term) => {
      const match = cachedTerm(term).exec(clause);
      if (!match) return false;
      if (containsTerm(feature, RESTAURANT_TABLE_CONTEXT)) return true;
      const tail = clause
        .slice(match.index + match[0].length)
        .split(" ")
        .filter(Boolean);
      const itemEnd = tail.findIndex((word) => LIST_CONNECTORS.has(word));
      // A list item right after the table ("Zamów stolik lub sofę online", "Order a table and a lamp
      // online") names another product: the table is booked only when time, party or place wording
      // (or the end of the clause) comes before the next item. A next item with its own ordering verb
      // is a separate order ("Zamów stolik lub zamów jedzenie online"), not another product.
      // Only food ordered that way goes with a reserved table: "Zamów stolik lub kup sofę online" buys
      // furniture, like "Zamów stolik lub sofę online".
      if (itemEnd === 0) {
        const next = tail.slice(1).join(" ");
        if (
          !termWordIndexes(next, SELL_VERBS).includes(0) ||
          !containsTerm(next, TABLE_FOOD_TERMS)
        )
          return false;
      }
      const item = tail.slice(0, itemEnd < 0 ? tail.length : itemEnd);
      if (!item.every((word) => TABLE_BOOKING_TAIL.test(word))) return false;
      // Delivery wording without food names a furniture order ("Zamów stolik dziś, dostawa jutro").
      if (
        containsTerm(feature, TABLE_DELIVERY_TERMS) &&
        !containsTerm(feature, TABLE_FOOD_TERMS)
      )
        return false;
      // English "Order a table (online|now)" may also buy furniture: it needs a party, time or place
      // word ("Order a table for two", "Order a table for Saturday"); a place after "for" is where the
      // furniture goes ("Order a table for the garden"). "Zamów stolik online" is idiomatic.
      return (
        !term.startsWith("order") ||
        item.some(
          (word, at) =>
            !TABLE_TAIL_FILLER.test(word) &&
            !(TABLE_PLACE_WORDS.test(word) && placedFor(item, at)),
        )
      );
    }),
  );
}
