import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, Classification, ProjectType } from "../types.js";
import { containsTerm, normalizeText, withoutRefusals } from "../knowledge/text.js";

/** Modernization intent (EN + PL stems). Only counts when an existing website is referenced. */
const MODERNIZATION_TERMS = [
  "redesign*",
  "moderni*",
  "refresh*",
  "migrat*",
  "rebuild*",
  "revamp*",
  "przebudow*",
  "moderniz*",
  "odswiez*",
  "migrac*",
  "przeprojektow*",
  "unowoczes*",
  "nowa wersja",
  "nowej wersji",
] as const;

const MODERNIZATION_STEMS = "(?:redesign|moderni|refresh|migrat|migrac|rebuild|revamp|przebudow|odswiez|przeprojektow|unowoczes)";

/**
 * Sentences of `text`, normalized (lowercase, no diacritics). A line break and a "." / "!" / "?" / ";"
 * followed by whitespace end a sentence ("next.js" or "2.0" do not). Negation scopes never cross them.
 */
function normalizedSentences(text: string): string[] {
  return text
    .split(/\n|(?<![.!?;])[.!?;]+(?=\s|$)/)
    .map(normalizeText)
    .filter((sentence) => sentence.length > 0);
}

/**
 * A dash with spaces on both sides ("No rush - redesign"); normalizeText would erase it. Only
 * horizontal whitespace, so a line break (a sentence end) is never replaced.
 */
const SPACED_DASH = /[^\S\n][-\u2013\u2014][^\S\n]/g;
/** Clause boundaries inside a normalized sentence (the spaced dash is turned into a comma first). */
const CLAUSE_SEPARATOR = /([,:])/;

/**
 * Past a comma or colon a Polish refusal closes its clause, but for a time or a reason: what follows is otherwise
 * its own subject ("Przebudowa strony, nie planujemy sklepu").
 */
const REFUSAL_END =
  "(?:(?<![,:]\\s*nie\\s[^,:]*)|(?=\\s*(?:$|[,:])|\\s+(?:teraz|obecnie|jeszcze|juz|tego|jej|go|ich|zadnej|przy|przed|po|w|na|od|dla|przez|do|i|ani|bo|gdyz|poniewaz)(?![a-z0-9])))";

/**
 * Remove negated modernization statements ("no migration needed", "we do not plan a redesign",
 * "bez przebudowy", "migracja nie jest potrzebna") so they do not count as modernization intent.
 * A negation applies within its own sentence only ("No budget. We want redesign" keeps the
 * redesign); a negation before the stem also stops at a ",", ":" or spaced dash ("No budget,
 * redesign of the website" keeps the redesign). The after-pattern ("Migration: not needed", "Migracja
 * strony - nie dotyczy") may follow them, but another subject after a comma keeps the work ("Przebudowa strony,
 * zdjęcia nie są potrzebne"). Returns normalized text (lowercase, no diacritics),
 * sentences joined by " . ".
 */
export function stripNegatedModernization(text: string): string {
  const before = new RegExp(
    `\\b(?:no|not|without|never|nie|bez|zadnej|zadnego|zadna)\\b(?:\\s+\\S+){0,3}?\\s+${MODERNIZATION_STEMS}\\S*`,
    "g",
  );
  const after = new RegExp(
    `\\b${MODERNIZATION_STEMS}[^\\s,]*(?:\\s+[^\\s,]+){0,3}?(?:\\s*,)?\\s+(?:is\\s+|are\\s+)?` +
      `(?:not\\s+(?:needed|planned|required|necessary)|unnecessary|niepotrzebn\\S*|(?:nie\\s+(?:jest|sa)\\s+(?:potrzebn|konieczn|wymagan|planowan)[^\\s,:]*|nie\\s+planujemy)${REFUSAL_END}|nie\\s+dotyczy|(?:nie|brak)$)`,
    "g",
  );
  return normalizedSentences(text.replace(SPACED_DASH, " , "))
    .map((sentence) =>
      sentence
        .replace(after, " ")
        .split(CLAUSE_SEPARATOR)
        .map((clause) => clause.replace(before, " "))
        .join(""),
    )
    .join(" . ");
}

/**
 * Wording that refers to the client's current website ("obecnej strony", "our existing site",
 * "the old WordPress"). Together with MODERNIZATION_TERMS it reveals an existing site even when
 * the brief gives no URL; on its own ("current offers") it does not.
 */
const EXISTING_SITE_TERMS = [
  "existing",
  "current",
  "old",
  "outdated",
  "legacy",
  "our website",
  "our site",
  "our store",
  "our shop",
  "obecn*",
  "istniejac*",
  "dotychczasow*",
  "stara",
  "starej",
  "stary",
  "starego",
  "starym",
  "przestarzal*",
  "naszej strony",
  "nasza strone",
  "naszego sklepu",
  "aktualnej strony",
  "aktualna strone",
] as const;

/** EXISTING_SITE_TERMS as a regular expression over normalized text (see compileTerm's notation). */
const EXISTING_SITE_PATTERN = EXISTING_SITE_TERMS.map((term) =>
  term.endsWith("*") ? `${term.slice(0, -1)}[a-z0-9]*` : `${term}(?![a-z0-9])`,
).join("|");

/**
 * Remove statements that the client has *no* existing website ("we have no existing website",
 * "we don't have a current site", "nie mamy obecnej strony", "brak istniejacej strony"), so a
 * negated site reference never counts as one. The negation must directly precede the site wording
 * (only determiners such as "an"/"any"/"jeszcze" in between): "not happy with our current site"
 * still refers to an existing site. Works per sentence; returns normalized text.
 */
export function stripNegatedExistingSite(text: string): string {
  const negated = new RegExp(
    `(?<![a-z0-9])(?:no|none|without|never had|(?:do|does|did)\\s+not\\s+have|(?:don|doesn|didn|haven|hasn)['\u2019]?t(?:\\s+(?:have|got))?|have\\s+not(?:\\s+got)?|nie\\s+(?:mamy|mam|ma|posiadamy|posiadam|posiada)|bez|brak)` +
      `(?:\\s+(?:a|an|any|the|our|yet|jeszcze|zadnej|zadnego|zadnych|zadna|naszej|naszego)){0,2}\\s+(?:${EXISTING_SITE_PATTERN})`,
    "g",
  );
  return normalizedSentences(text)
    .map((sentence) => sentence.replace(negated, " "))
    .join(" . ");
}

/** "Kompleksowa przebudowa", "Planujemy przebudowę", "Chcemy odświeżyć": what may stand before the work on the site. */
const REBUILD_LEAD =
  "(?:(?:kompleksow|calkowit|gruntown|peln|planowan|potrzebn|konieczn)[a-z]*(?: jest)?|projekt|celem jest|cel|chcemy|chce|chcielibysmy|planujemy|potrzebujemy|zlecamy|stworzenie|przygotowanie|wykonanie) ";
const REBUILD =
  "(?:przebudow(?:a|e|y|ac)|odswiez(?:enie|enia|yc)|z?moderniz(?:acja|acje|acji|owac)|migracj[aei]|przeprojektowa(?:nie|nia|c)|unowoczesni(?:enie|enia|c)|redesign|now(?:a wersja|a wersje|ej wersji))";
/** One site: "przebudowa stron internetowych" is what an agency sells, "serwis samochodowy" and "witryna sklepowa" are places. The "aut-" words are listed whole: a site's name may begin so, too ("serwisu autohandel.pl"). */
const ONE_SITE =
  "(?:(?:naszej|naszego|calej|calego|firmowej|firmowego|nasza|cala|firmowa|nasz|caly|firmowy) )?" +
  "(?:stron[ye]|witryn[ye](?! (?:sklepow|wystawow|chlodnicz))|portalu?|(?:sklepu?|serwisu?) (?:internetow|online|www)[a-z]*|" +
  "serwisu?(?! (?:samochod|motoryz|motocykl|rower|komputer|narciar|opon|agd|rtv|gsm|telefon|sprzet|auta?(?![a-z0-9])|autoryzowan|automatyk|automatow|autobus|autokar|napraw|techniczn|pogwarancyjn|klimatyz|grzewcz|maszyn|urzadzen)))(?![a-z])";
/**
 * The work on the client's one site as what the text is about ("Przebudowa strony hotelu"): Polish needs no word for
 * "existing" there. Only at the start of a sentence, or after a spaced dash (" , ", see stripNegatedModernization):
 * further on it may be a service of the client.
 */
const SITE_REBUILD = new RegExp(
  `(?:^| [.,] )(?:${REBUILD_LEAD})*${REBUILD} (?:i (?:${REBUILD}|rozbudow[aey]) )?${ONE_SITE}` +
    // A finished one ("Przebudowa strony hotelu była w 2022 roku").
    "(?!(?: (?!(?:ktor[a-z]*|bo|poniewaz|gdyz|zeby|aby) )[a-z0-9]+){0,6} (?:byla|odbyla|zakonczyla|zakonczona|zakonczono|wykonano)(?![a-z]))",
);

const SITE_WORK = "(?:redesign|rebuild|refresh|revamp|moderni[sz]ation|migration)";
const SITE_NOUN = "(?:website|online (?:shop|store)|(?<!(?:camp|building|construction|industrial|historic|heritage|work) )site)";
/**
 * What follows shows a service for sale ("and SEO agency", "for small businesses", "for a monthly fee"), or work that is
 * done, refused or regular upkeep. A word that opens a reason ("as it was built in 2012") ends the search.
 */
const NOT_ORDERED =
  "(?! and (?!(?:an?|the|our|new) )(?:[a-z0-9]+ ){0,3}(?:agency|company|studio|services?|support packages|packages)(?= |$))" +
  "(?!(?: (?!(?:as|because|since|which|that|who|whose|where|so|it|one|after|current|old) )[a-z0-9]+){0,8} (?:firms|businesses|industry|sector|fee|was|were|been|done|not|out of scope|every|once)(?![a-z0-9]))";
/** From 2026, the year of this rule, on: a year before it dates a finished work ("Website redesign in 2019"). */
const YEAR_TO_COME = "20(?:2[6-9]|[3-9]\\d)";
/** When the work is wanted ("next year", "in spring", "by the end of March 2027"); a wish for later counts as one for now. */
const WHEN =
  "(?: (?:later|soon|asap|(?:next|this|in|by|before|until|during|at|within)(?: (?:the|end|of|early|late|mid|near|next|this|a|few|coming|one|two|three|four|five|six|\\d{1,2}))* " +
  "(?:(?:future|year|years|month|months|weeks?|quarter|season|spring|summer|autumn|fall|winter|january|february|march|april|may|june|july|august|september|october|november|december|q[1-4])" +
  `(?: \\d{1,2})?(?:,? ${YEAR_TO_COME})?|${YEAR_TO_COME})))?`;
/** The same in English: "Redesign of the hotel website", "Redesign our website", "Hotel website redesign". */
const SITE_REBUILD_ENGLISH = new RegExp(
  "(?:^| [.:] |(?<!(?:(?:web|digital|seo|marketing|creative|web design) (?:agency|studio|company)|web ?designer|web developer|freelancer|case study)) , )" +
    "(?:(?:we|i) (?:want|need|would like|are looking for|am looking for|plan|are planning) )?" +
    "(?:(?:a|an|the|our|full|complete|total|planned|major|visual|partial|graphic) )*(?:" +
    `${SITE_WORK} (?:and ${SITE_WORK} )?of (?:(?!(?:and|for|of|in|on) )[a-z0-9]+ ){0,4}${SITE_NOUN}(?=${WHEN}(?:[,:]| (?:for|of|with|and|to|in|from|on|so|into|focused|[.,:]) |$))|` +
    `(?:to )?(?:redesign|rebuild|refresh|revamp|moderni[sz]e|migrate) (?:the|our|my) (?:(?!(?:and|for|of|in|on) )[a-z0-9]+ ){0,4}?${SITE_NOUN}(?=${WHEN}(?:[,:]| (?:for|of|with|and|to|from|so|[.,:]) |$))|` +
    `(?:(?!(?:and|for|of|in|on|about|to|with|should|website|site|blog|page|portfolio|future|previous|last|we|you|that|which|who|does|do|not|no|without|offer(?:s|ing)?|promoting|presenting|provid(?:es?|ing)|sell(?:s|ing)?|deliver(?:s|ing)?|speciali[sz](?:es|ing)|doing) )[a-z0-9]+ ){0,4}?${SITE_NOUN} ${SITE_WORK}(?=${WHEN}(?: (?:(?:for|of) (?:an?|the|our|my) |(?:with|and|to|from|project|as|because|since|so) |for (?![^.,:]*(?:[a-z]s|free|less|business)(?![a-z0-9]))|[.,:] )| project$|$)))` +
    NOT_ORDERED,
);

const BLOG_TERMS = [
  "blog*",
  "magazine*",
  "news",
  "article",
  "articles",
  "magazyn*",
  "aktualnosc*",
  "artykul*",
  "wiadomosc*",
] as const;

const PORTFOLIO_TERMS = ["portfolio*"] as const;

const LANDING_TERMS = [
  "landing*",
  "one page*",
  "onepage*",
  "single page*",
  "campaign*",
  "launch*",
  "waitlist*",
  "wait list*",
  "jednostronic*",
  "kampani*",
] as const;

/** No "our" or "nasza": "Our web app ..." and "Nasza aplikacja webowa ..." mostly tell of one that exists and needs a website. */
const PURPOSE_OPENING =
  "^(?:(?:an?|the|new|simple|small|modern|custom|bespoke|dedicated|online|responsive|internal|private|build|building|creation of|(?:(?:design|planning) and )?development of|" +
  "(?:we|i) (?:need|want|plan|would like) to (?:build|create|launch|develop)|we need|i need|we want|i want|" +
  "(?:we are|we['’]re|i am|i['’]m) (?:looking for|building)|looking for|create|now[aey]|nowoczesn[aey]j?|prost[aey]j?|mal[aey]j?|dedykowan[aey]j?|responsywn[aey]j?|wewnetrzn[aey]j?|budowa|zbudowac|stworzenie|stworzyc|" +
  "(?:zaprojektowanie i )?(?:wykonanie|opracowanie|wdrozenie)|zaprojektowanie|potrzebn[aey]|potrzebujemy|potrzebuje|szukamy|zalezy nam na|chcemy|chcialbym|chcialabym|chcielibysmy) )*";
const APPLICATION_START = new RegExp(
  PURPOSE_OPENING +
    "(?:(?:progressive )?(?:web|browser)(?: based)? ?app(?:lication)?|aplikacj[aei] (?:(?:web|internet)ow(?:a|ej)|przegladarkow(?:a|ej))|(?:web|internet)ow(?:a|ej) aplikacj[aei])(?![a-z0-9])" +
    // A firm that builds or sells them, and a page about one.
    "(?! (?:developments?|developers?|programmers?|design(?:s|ers?|ing)?|testing|testers?|security|consult(?:ing|anc(?:y|ies)|ants?|ations?)|agency|company|studios?|services?|hosting|builders?|makers?|" +
    "landing|launch(?:es|ed|ing)?|websites?|sites?|pages?)(?![a-z0-9]))" +
    // These are what an application may be for, too ("Web app training planner"), so nothing but who or what for may follow.
    "(?! (?:training|courses?|integrators?|vendors?|resellers?|(?:prototype |demo )?presentations?)(?=$| (?:for|in|about|from|with|and|of|at|by|presenting|offering|pages?)(?![a-z])))",
);
const FORUM_START = new RegExp(
  PURPOSE_OPENING +
    "(?:(?:(?:community|discussion|online|internet) )+forum(?! (?:events?|conferences?|meetings?|halls?|evenings?|nights?)(?![a-z0-9]))|" +
    "(?:internetowe )?forum (?:dyskusyjne|internetowe|spolecznosciowe|online)|internetowe forum)(?![a-z0-9])" +
    "(?! (?:developments?|developers?|design(?:s|ers?|ing)?|hosting|software|agency|company|services?|sponsorships?|archive[ds]?|brochures?|websites?|sites?|pages?)(?![a-z0-9]))" +
    // A council holds its community forum in a hall, unless it is called an online one.
    "(?<!(?<!(?:online|internet|discussion) )community forum(?= of (?:the |our )?(?:[a-z]+ )?council(?![a-z])))",
);
/** What a page that presents something is called: "product website", "one-page website", "strona internetowa produktu". */
const PRESENTING_KIND = "(?:company|product|marketing|promotional|brochure|business|conference|event|sales|presentation|landing|info|information)";
const PRESENTED = "(?:firm|wykonawc|produkt|konferenc|wydarz|informac|wizytow|promoc|promuj|marketing|reklam|sprzedazow|prezent|naszej aplikacj)";
/** A verb behind the noun tells something about a site or a screen ("website must work on phones"), and an application may have a page of each thing. */
const NAMES_NO_SITE =
  "(?! (?:(?:must|should|has|needs?|will|is|can|not|already|exists?|stays?|remains?|ma|musi|powinna|bedzie|jest|nie|juz|istnieje|zostaje|pozostaje|per|editor|builder)(?![a-z])|(?:for|of) (?:each|every) |dla kazd))";
/**
 * A clause that calls the site a page about the application ("Aplikacja internetowa - wizytówka kancelarii", "...: product
 * website", "... Website with features and pricing"). A bare "site" or "page" may be the application itself ("... Our site
 * shows field records", "..., a page per dealer with orders"), so there the words behind it have to tell what it is for.
 */
const PRESENTING_CLAUSE = new RegExp(
  `^(?:(?:(?:an?|the|our|its|new|public|simple|small|one page|single page) )*(?:(?:(?:${PRESENTING_KIND} )?web ?site|${PRESENTING_KIND} (?:site|web ?page|page))(?![a-z])${NAMES_NO_SITE}|` +
    "(?:site|web ?page|page)(?=$| (?:about|presenting|promoting|to (?:promote|present|sell|advertise)|of the product|for (?:the|our) (?:product|app|application|launch)|with (?:(?:the|a|our) )?(?:pricing|prices|price list|offer|description))(?![a-z])))|" +
    `strona (?:(?:internetow[a-z]*|www) )?${PRESENTED}[a-z]*(?![a-z])${NAMES_NO_SITE}|(?:(?:prosta|nasza|firmowa) )?wizytowk)`,
);
/** What only people who meet have: a date, a hall, speakers. "Meetings" alone may be announced on a forum. */
const EVENT_CLAUSE =
  /(?<![a-z])(?:conference|konferenc[a-z]*|kongres[a-z]*|speakers|prelegen[a-z]*|town hall|(?:weekly|monthly|yearly|annual|regular) meetings? (?:in|at)|(?:cotygodniow|comiesieczn|coroczn|regularn)[a-z]* spotkan[a-z]* (?:w|na(?! zywo)))(?![a-z])|^\d{1,2} [a-z]+(?: \d{4})?$/;

/**
 * True for a purpose that begins with the application itself ("Web application for monitoring a fleet", "Community forum for
 * potters", "Aplikacja webowa do obsługi zleceń"). Only at its start: "Website for our web application" presents one.
 * So does a firm that builds them ("Web application development agency", "Aplikacje webowe dla firm") or a page about one
 * ("Web app landing page"). What the application is for says nothing against it ("Web application for scheduling
 * meetings"), so a website, a meeting and a date are looked for in the clauses behind the first alone.
 */
function isApplicationPurpose(purpose: string): boolean {
  const [first = "", ...rest] = purpose.split(/[,;:.!?()\n]|\s[-–—]\s/).map(normalizeText);
  if (rest.some((clause) => PRESENTING_CLAUSE.test(clause))) return false;
  return APPLICATION_START.test(first) || (FORUM_START.test(first) && !rest.some((clause) => EVENT_CLAUSE.test(withoutRefusals(clause))));
}

/**
 * What leaves open whether the application itself is wanted: a website named beside it ("Web app Farmio. The website must
 * show pricing.") and a community forum, which may as well be a meeting in a hall.
 */
const MAY_BE_NO_APPLICATION =
  /(?<![a-z])(?:web ?sites?|site|stron(?:[aey]|ie)?|witryn[a-z]*)(?![a-z])|(?<!(?:online|internet|discussion) )community forum(?![a-z])/;

/**
 * Capabilities that represent a site's primary content. A blog-content site is one whose only
 * content capability is the blog (a gallery or a download centre would point elsewhere).
 */
const CONTENT_CAPABILITIES: readonly Capability[] = ["blog", "gallery", "file-downloads"];

function result(
  type: ProjectType,
  confidence: number,
  reasons: string[],
  hasExistingSite: boolean,
): Classification {
  return { type, confidence, reasons, hasExistingSite };
}

/**
 * Classify the project into a ProjectType. An explicit `project.type` wins (confidence 1);
 * otherwise ordered rules are evaluated and the first match wins (confidence 0.5..0.9).
 */
export function classifyProject(brief: ProjectBrief, capabilities: Capability[]): Classification {
  const purpose = brief.project.purpose;
  const purposeAndNotes = `${purpose}\n${brief.notes ?? ""}`;
  const wanted = stripNegatedModernization(purposeAndNotes);
  const siteRebuild = SITE_REBUILD.test(wanted) || SITE_REBUILD_ENGLISH.test(wanted);
  const modernizationIntent = siteRebuild || containsTerm(wanted, MODERNIZATION_TERMS);
  const hasUrl = Boolean(brief.business?.existingWebsite);
  // Without a URL, an existing site is still evident from "rebuild/migrate" + "current/old site" or "przebudowa strony".
  // Negated site wording ("we have no existing website") is not a reference to a current site.
  const describedSite =
    !hasUrl &&
    (siteRebuild || (modernizationIntent && containsTerm(stripNegatedExistingSite(purposeAndNotes), EXISTING_SITE_TERMS)));
  const hasExistingSite = hasUrl || describedSite;
  const reasons: string[] = [];

  if (brief.project.type) {
    // A modernization has a site to modernize, also when the brief gives neither its URL nor a description.
    return result(
      brief.project.type,
      1,
      [`Project type given explicitly in the brief: ${brief.project.type}.`],
      hasExistingSite || brief.project.type === "modernization",
    );
  }

  const has = (capability: Capability): boolean => capabilities.includes(capability);

  if (hasExistingSite) {
    if (modernizationIntent) {
      reasons.push(
        describedSite
          ? "The purpose/notes describe redesigning or migrating the current website (no URL given in business.existingWebsite)."
          : "Existing website referenced and the purpose/notes describe a redesign or migration.",
      );
      return result("modernization", 0.9, reasons, hasExistingSite);
    }
    reasons.push("Existing website referenced, but no redesign/migration intent found — treated as a new build.");
  }

  if (has("e-commerce")) {
    reasons.push("Features include e-commerce (shop, cart or checkout).");
    return result("e-commerce", 0.85, reasons, hasExistingSite);
  }

  if (has("user-accounts")) {
    reasons.push("Features include user accounts/login, which implies application behaviour.");
    return result("web-application", 0.75, reasons, hasExistingSite);
  }

  // Before the rules that read a word anywhere in the purpose: an application "for managing campaigns" is no campaign page.
  if (isApplicationPurpose(purpose)) {
    reasons.push("Purpose begins with a web application or a forum, which implies application behaviour.");
    // Below 0.7 the type is an important question instead of an optional one.
    return result("web-application", MAY_BE_NO_APPLICATION.test(normalizeText(purpose)) ? 0.6 : 0.7, reasons, hasExistingSite);
  }

  const contentCapabilities = CONTENT_CAPABILITIES.filter(has);
  if (contentCapabilities.length === 1 && contentCapabilities[0] === "blog" && containsTerm(purpose, BLOG_TERMS)) {
    reasons.push("Blog is the only content capability and the purpose is publishing-oriented.");
    return result("blog-content", 0.8, reasons, hasExistingSite);
  }

  if (containsTerm(`${brief.project.name}\n${purpose}`, PORTFOLIO_TERMS)) {
    reasons.push("Project name or purpose mentions a portfolio.");
    return result("portfolio", 0.8, reasons, hasExistingSite);
  }

  if (containsTerm(purpose, LANDING_TERMS)) {
    reasons.push("Purpose describes a single-page landing, campaign or launch.");
    return result("landing-page", 0.7, reasons, hasExistingSite);
  }

  reasons.push("No specialised signals found — defaulting to a marketing/company website.");
  return result("marketing-site", 0.5, reasons, hasExistingSite);
}
