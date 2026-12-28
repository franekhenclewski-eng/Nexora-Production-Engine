import { containsTerm, NEGATORS, normalizeText, removeTerms, withoutRefusals } from "./text.js";
import type { Capability, PageAccess, ProjectType } from "./vocabulary.js";

/** What a capability means for the whole engine: predicates and sets that more than one step reads. */

/**
 * Capabilities that collect or process personal data (GDPR/RODO relevant). Single source of truth
 * for both the privacy gap and the legal-documents dependency, with {@link mayCollectPersonalData} for the features
 * that have no capability.
 */
export const PERSONAL_DATA_CAPABILITIES: readonly Capability[] = [
  "contact-form",
  "e-commerce",
  "payments",
  "booking",
  "newsletter",
  "user-accounts",
  "analytics",
  "live-chat",
];

/** Words of a function in which visitors hand something in: a form under any name. */
const COLLECTING_TERMS = [
  ...["submit*", "submission*", "send", "sending", "upload*", "apply", "applying", "application form*", "intake form*"],
  ...["sign up*", "signup*", "signing", "sign the", "sign a", "enrol*", "registration*", "register for", "register a", "rsvp*"],
  ...["order", "ordering", "request", "requesting", "waiting list*", "waitlist*", "call back", "callback*", "leave a message"],
  ...["condolence*", "petition*", "guest book*", "guestbook*", "survey*", "questionnaire*"],
  // Not a bare "cv": an artist shows one.
  ...["with cv", "with a cv", "your cv", "zostaw cv", "z cv", "cv database*", "baz* cv"],
  // No "przeslani*" alone: it is also what a firm calls its message.
  ...["zglos*", "zglasz*", "przeslij*", "przesylan*", "przeslani* plik*", "przeslani* dokument*", "wyslij*", "wysylanie", "wyslani*", "zamow*", "zamaw*"],
  ...["umow sie*", "umow spotkan*", "umow wizyt*", "umow prezentac*", "umow rozmow*", "umow konsultac*", "umow jazd*", "umawian*"],
  ...["zapisy", "zapisow", "zapis na", "zapis do", "zapisz sie*", "zapisz dzieck*", "zapisywan*", "aplikow*", "aplikuj*"],
  ...["rejestracj*", "zarejestruj*", "kondolenc*", "petycj*", "ksieg* gosci", "ankiet*", "formularz*", "wniosek", "wniosk*", "reklamacj*"],
  ...["intencj*", "prosb*", "lista oczekujacych", "liste oczekujacych"],
];
/** The data by its name, whose refusals NO_PERSONAL_DATA alone reads. */
const PERSONAL_DATA_TERMS = ["personal data", "dane osobowe", "danych osobowych"];

/** The same words where nobody hands anything in. */
const NOT_COLLECTING_TERMS = [
  ...["in order", "order of", "order by", "sort order", "display order", "alphabetical order", "chronological order"],
  ...["made to order", "on request", "by request", "apply filter*", "zapisy posiedzen*", "zapisy nagran*", "zapisy rozmow*"],
  ...["zapisy transmisj*", "zapisy umow*", "zapisy w ksiegach", "zapisy archiwaln*", "zamowien* publiczn*", "na zamowienie"],
  ...["holy orders", "order pick up", "order pickup", "how to apply", "submission guideline*", "request for proposal*", "requests for proposal*", "requesting a permit", "requesting a visa"],
  ...["book signing*", "applying for a grant", "upload speed*", "land survey*", "building survey*", "topographic survey*", "drone survey*", "survey result*", "wyniki ankiet*"],
];
/**
 * Goods right before it, in the plural or by a word for many of them, at the end of a clause ("Kitchens to order", "Furniture
 * to order"); anything else asks for an order ("Call us to order"), and so does a clause that asks or lets choose ("Tell us which
 * furniture to order"). withoutRefusals has made " | " of the end of each clause.
 */
const TO_ORDER =
  /(?<=[a-z]{2}[a-rtv-z]s|(?<![a-z])(?:furniture|joinery|upholstery|jewell?ery|clothing|footwear|lighting|glassware|pottery|embroidery))(?<!(?<![a-z])(?:choos(?:e|es|ing)|(?:select|pick|add|tell|e-?mail|call|send|ask)(?:s|ing)?|which|what) [^|]*) to order(?= \||$)/g;
/** "Umów" at the start is "arrange", unless a kind of contract follows ("Umów o pracę wzory"); elsewhere it is the genitive of "contracts". */
const ARRANGE = /^\s*umów\s(?!(?:o|najmu|zlecenia|sprzedaży|kupna|dzierżawy)\s)/iu;

/**
 * Personal data that is ruled out itself ("Statistics without personal data", "Nie zbieramy danych osobowych"): only words of
 * collecting stand between the negator and it, and nothing behind it limits the refusal ("without personal data stored abroad").
 */
const NO_PERSONAL_DATA = new RegExp(
  `(?<![a-z0-9])(?:${[...NEGATORS].join("|")}|never|(?:do|does)n['’]?t) ` +
    "(?:[a-z]+ (?:or|nor|ani|lub) )?" +
    "(?:(?:any|the|your|of|for|collect[a-z]*|gather[a-z]*|process(?:ing)?|ask(?:ing)?|requir(?:e|ing)|contain(?:ing)?|(?:giv|provid|enter)ing|" +
    "zadn[a-z]*|zbiera[a-z]*|gromadz[a-z]*|pobiera[a-z]*|przetwarza[a-z]*|wymaga[a-z]*|zawiera[a-z]*|podawania|podania) )*" +
    "(?:personal data|dan(?:e|ych) osobow(?:e|ych))(?=$| ?[^a-z0-9 ]| (?:and|or|nor|but|i|oraz|ani|lub|ale) )",
  "g",
);
/** The wording of a feature without that; a dash ends a clause. */
const withoutRefusedData = (source: string): string =>
  source.split(/\s[-–—]\s/).map((part) => normalizeText(part).replace(NO_PERSONAL_DATA, " ")).join(" ");

/** The part of a NormalizedFeature that this predicate reads. */
interface SourceFeature {
  source: string;
  custom: boolean;
}

/**
 * True for a custom feature whose wording says that visitors hand something in ("Zgłoś nieruchomość", "Online condolence
 * book") and does not refuse it ("No petition"). It has no capability that says so, and what it asks for is not known yet: a text says "may".
 */
export const mayCollectPersonalData = ({ source, custom }: SourceFeature): boolean =>
  custom &&
  (ARRANGE.test(source) ||
    containsTerm(withoutRefusedData(source), PERSONAL_DATA_TERMS) ||
    containsTerm(removeTerms(withoutRefusals(source).replace(TO_ORDER, " "), NOT_COLLECTING_TERMS), COLLECTING_TERMS));

/** Capabilities that need server-side endpoints whatever the project type. */
export const DYNAMIC_CAPABILITIES: readonly Capability[] = ["e-commerce", "user-accounts", "payments"];

/** The part of a ProjectProfile that says whether the project needs a server. */
interface DynamicProfile {
  type: ProjectType;
  capabilities: readonly Capability[];
  access: PageAccess;
}

/**
 * True when the project needs a server/serverless runtime rather than static hosting: shop and
 * application types, and any project (a content site, a modernization) whose capabilities need
 * server endpoints — e-commerce, user accounts, or payments (checkout sessions and webhooks) — or with a page that
 * is not for everybody: only a server can keep somebody out.
 * Single source of truth for stack selection, the hosting gap and the `dynamic` workflow condition.
 */
export function isDynamicProfile(profile: DynamicProfile): boolean {
  return (
    profile.type === "e-commerce" ||
    profile.type === "web-application" ||
    profile.access !== "public" ||
    DYNAMIC_CAPABILITIES.some((capability) => profile.capabilities.includes(capability))
  );
}

/** What makes a profile dynamic (isDynamicProfile), for a question to the client; empty when it is not. */
export function serverNeeds(profile: DynamicProfile): string[] {
  if (!isDynamicProfile(profile)) return [];
  const capabilities = DYNAMIC_CAPABILITIES.filter((capability) => profile.capabilities.includes(capability));
  const needs = [...capabilities, ...(profile.access === "guests" ? ["the password for guests"] : [])];
  return needs.length > 0 ? needs : [`the project type "${profile.type}"`];
}
