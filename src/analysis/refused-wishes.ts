/**
 * What a wish refuses and what is left of it: "No shop, only a catalogue" refuses the shop, and "Offer, no FAQ" asks for the offer.
 * The list of pages never takes a refusal as a title, and what stands beside one is planned or asked about (ADR-0009).
 */
import { namedAlone, namesPartOfPage, namesRefusedPages, onlyRefuses, refusedThing, refusedTopics, refusesOnOnePage, saysHowNot, topicNamed } from "../knowledge/page-wording.js";
import type { TopicId } from "../knowledge/pages.js";
import { normalizeText } from "../knowledge/text.js";
import { excludedCapabilities, normalizeFeatures, restated, saysNotRequired, welcomeThings, withoutHowMuch } from "./features.js";

/** Most wishes refuse nothing, and need no closer look. */
const MAY_REFUSE = /(?<!\p{L})(?:no|not|without|bez|brak|nie|(?:do|does)n['’]?t|unnecessary|niepotrzebn\p{L}*|zbędn\p{L}*|zbedn\p{L}*|instead|rather|zamiast)(?!\p{L})/iu;
const SEPARATOR = /(\s*[,;:()\n]\s*|\s+[-–—]\s+|[.!?]\s+|\s+(?=(?:but|ale|lecz|instead(?!\s+of\s)|za\s+to|a\s+nie|and\s+(?:no|not)|i\s+bez)\s))/iu;
/** "No shop only a catalogue": the alternative without a comma before it, behind at least one refused word. */
const ALTERNATIVE_INSIDE = /^(\S+\s+\S.*?)(\s+)(?=(?:only|just|tylko|jedynie|wyłącznie)\s)/iu;
/** Opens what is wanted in place of the refused thing. */
const ALTERNATIVE =
  /^(?:(?:but|only|just|instead|rather|simply|ale|lecz|tylko|jedynie|wyłącznie|wystarcz\p{L}*|za\s+to|zamiast\s+tego|po\s+prostu|we\s+(?:only\s+)?(?:want|need)|chcemy|potrzebujemy)\s+)+(?:(?:with|z|ze)\s+)?|^(?:with|z|ze)\s+/iu;
/** The words above alone: what "z" and "with" open behind a wanted page belongs to that page. */
const ENOUGH = /^(?:wystarcz\p{L}*|(?:only|just|tylko)(?=\s.*\s(?:is|are)\s+enough$))\s+/iu;
/** Says in a sentence how it is done instead: "we quote by hand", "wyceniamy ręcznie". */
const STATEMENT = /^(?:we|i|you|they|it|everything)\s|^\p{L}{2,}(?:emy|amy|imy|ymy)(?!\p{L})/iu;
/** Limits a refusal, and names nothing in its place ("We don't want an app, only for doctors"). */
const LIMIT = /^(?:only|just|tylko|jedynie|wyłącznie)\s+(?:for|if|when|where|dla|gdy|jeśli|jeżeli)\s/iu;
const ARTICLE = /^(?:an?|the)\s+/iu;
const JOINS = /^(?:but|and|ale|lecz|a|i|oraz)\s+/iu;
const ONLY_BEHIND = /\s+(?:only|instead|(?:is|are)\s+enough|will\s+do|tylko|wystarcz\p{L}*|zamiast\s+tego)$/iu;
/** "No-obligation price list" and "No-code tools" refuse nothing. */
const COMPOUND = /(?<![\p{L}\p{N}])no-\p{L}/iu;
/** Functions that the feature rules do not read as refused. */
const FUNCTION = /^(?:online sales?|sales? online|paying online|placenia online|zapisow(?: (?:online|przez internet))?|(?:other|foreign) languages|innych jezykow)$/;
/** What a customer does without: said behind a page it describes the offer ("Services, no appointment needed"). */
const NOT_NEEDED_BY_VISITOR = /(?:appointments?|bookings?|reservations?|registration|tickets?|deposits?|experience|referrals?|prescriptions?) (?:needed|required|necessary)(?: |$)/;
/** Costs that a client promises not to charge: a statement about the offer, and no page or function. */
const COST = /(?<![a-z])(?:fees?|costs?|charges?|oplat[a-z]*|koszt[a-z]*)(?![a-z])/;

/** Whether a clause refuses a page or a function that a site can have. "No win no fee" and "Brak barier" are what the client offers. */
export function refusesKnown(clause: string): boolean {
  const said = clause.replace(JOINS, "").trim();
  const thing = COMPOUND.test(said) ? undefined : refusedThing(said);
  if (thing === undefined) return false;
  if (refusesOnOnePage(said)) return true;
  if (namesRefusedPages(said) || FUNCTION.test(thing)) return true;
  // As the client says it, and without "yet" or "on the site" behind it. A sentence stays one: "We don't want a complicated shop"
  // says how the shop should be, and "no complicated shop" would refuse it.
  const text = normalizeText(said);
  const refused = [said, saysHowNot(said) ? text.slice(0, text.indexOf(thing) + thing.length) : `${/^(?:bez|brak|nie) /.test(text) ? "bez" : "no"} ${thing}`];
  return normalizeFeatures(refused).some((feature) => feature.excluded === true && (excludedCapabilities([feature]).length > 0 || !COST.test(thing)));
}

export interface Wish {
  /** The wording without what it refuses; empty when nothing else is there. */
  wanted: string;
  /** Whether it begins with a refusal, so that the rest stands in place of the refused thing. */
  refuses: boolean;
  /** Whether what is left is said in place of the refused thing ("only ...", "... is enough", "we quote by hand") and is no wish beside it. */
  instead: boolean;
  /** The known subjects that it refuses for the whole site. */
  topics: TopicId[];
  /** Whether `wanted` can be a title: not where it is cut out of "tylko z ..." and nobody knows what it is called alone. */
  sure: boolean;
}

/**
 * "Contact without a form", "Kontakt bez formularza": the page by its name, when what it goes without is a page, a function or a
 * part of a page. "Menu without meat" and "Delivery without contact" say what is offered. "Reviews instead of an FAQ" are the reviews;
 * a function that is replaced is a refusal of its own by now (restated).
 */
function withoutLacking(clause: string): string {
  const [, wanted = "", replaced = ""] = /^(.+?)\s+(?:instead\s+of|rather\s+than|zamiast)\s+(.+)$/iu.exec(clause) ?? [];
  if (wanted !== "") return namesRefusedPages(`no ${replaced}`) ? wanted : clause;
  const [, page = "", lead = "", thing = ""] = /^(.+?)\s+(without|with\s+no|bez)\s+(.+)$/iu.exec(clause) ?? [];
  if (page === "" || topicNamed(page) === undefined || /^(?:contact|kontaktu)$/iu.test(thing)) return clause;
  const no = /^bez$/iu.test(lead) ? "bez" : "no";
  return thing.split(/\s+(?:and|or|i|ani|lub|oraz)\s+/iu).every((one) => namesPartOfPage(normalizeText(one)) || refusesKnown(`${no} ${one}`)) ? page : clause;
}
/** A wording cut before its last clause: what stands before it, and the clause without its mark. */
export function lastClause(wording: string): { before: string; clause: string } {
  const parts = wording.split(SEPARATOR);
  return { before: parts.slice(0, -2).join(""), clause: (parts.at(-1) ?? "").replace(JOINS, "") };
}
const topicsRefusedBy = (clause: string): TopicId[] => (refusesOnOnePage(clause) ? [] : refusedTopics(clause));

export function readWish(feature: string): Wish {
  const wish = readPlainWish(withoutHowMuch(feature));
  // "Testimonials and blog not required, but nice to have": the refusal is taken back, so the title of the known page does not say it.
  // Any other one is the message of its page ("Referral not required").
  const first = saysNotRequired(wish.wanted) ? welcomeThings(feature)?.first : undefined;
  return first === undefined || (topicNamed(first) === undefined && normalizeFeatures([first])[0]?.capabilities.length === 0) ? wish : { ...wish, wanted: first };
}
function readPlainWish(source: string): Wish {
  const plain: Wish = { wanted: source, refuses: false, instead: false, topics: [], sure: true };
  if (!MAY_REFUSE.test(source)) return plain;
  const wording = restated(source);
  if (onlyRefuses(wording)) return { wanted: "", refuses: true, instead: false, topics: refusesOnOnePage(wording) ? [] : refusedTopics(wording), sure: true };
  const parts = wording.split(SEPARATOR);
  // Clauses, each with the separator before it.
  const clauses = parts.flatMap((clause, at): { text: string; before: string }[] => {
    if (at % 2 === 1) return [];
    const before = parts[at - 1] ?? "";
    const [whole = "", first = "", space = ""] = refusedThing(clause) === undefined ? [] : (ALTERNATIVE_INSIDE.exec(clause) ?? []);
    return whole === "" ? [{ text: clause.trim(), before }] : [{ text: first, before }, { text: clause.slice(whole.length), before: space }];
  });
  const said = clauses.filter(({ text }, at) => text !== "" || at === 0);
  const page = topicNamed(said[0]?.text ?? "") !== undefined;
  const refused = said.map(({ text }, at) => {
    if (LIMIT.test(said[at + 1]?.text ?? "")) return false;
    if (at > 0 && NOT_NEEDED_BY_VISITOR.test(normalizeText(text))) return false;
    if (refusesKnown(text)) return true;
    // A part that a known page is without says nothing about its subject ("Team (no photos)"), and "Menu (no gluten)" does.
    const thing = at > 0 && page && !COMPOUND.test(text) ? refusedThing(text.replace(JOINS, "")) : undefined;
    return thing !== undefined && namesPartOfPage(thing);
  });
  for (const [at, { text }] of said.entries()) {
    // With an alternative behind it any refusal is one ("No video, only photos"), and "(yet)" belongs to the refusal before it.
    const next = said[at + 1]?.text ?? "";
    if (ALTERNATIVE.test(next) && !LIMIT.test(next) && !COMPOUND.test(text) && refusedThing(text) !== undefined) refused[at] = true;
    if (at > 0 && refused[at - 1] === true && refusedThing(`no x ${text}`) === "x") refused[at] = true;
  }
  const topics = said.flatMap(({ text }, at) => (refused[at] === true ? topicsRefusedBy(text.replace(JOINS, "")) : []));
  if (!refused.includes(false)) return { wanted: "", refuses: true, instead: false, topics, sure: true };
  let instead = false;
  let sure = true;
  const kept = said.flatMap(({ text, before }, at) => {
    if (refused[at] === true) return [];
    const behind = refused[at - 1] === true;
    const enough = !behind && refused.includes(true) && (ENOUGH.test(text) || ONLY_BEHIND.test(text));
    if (!behind && !enough) return [{ text: withoutLacking(text), before }];
    const lead = (behind ? ALTERNATIVE : ENOUGH).exec(text)?.[0] ?? "";
    const thing = text.slice(lead.length).replace(ARTICLE, "").replace(ONLY_BEHIND, "");
    if (behind && refused[0] === true) instead ||= lead !== "" || ONLY_BEHIND.test(text) || STATEMENT.test(text);
    const alone = /(?:^|\s)(?:z|ze)\s+$/iu.test(lead) ? namedAlone(thing) : { said: thing, sure: true };
    sure &&= alone.sure;
    return [{ text: withoutLacking(alone.said), before }];
  });
  if (!refused.includes(true) && kept.every(({ text }, at) => text === said[at]?.text)) return plain;
  const joined = kept.map(({ text, before }, at) => (at === 0 ? text : `${before}${text}`)).join("");
  const balanced = joined.split("(").length === joined.split(")").length ? joined : joined.replace(/[()]/g, "").replace(/\s+/g, " ");
  return { wanted: balanced.trim(), refuses: refused[0] === true, instead, topics, sure };
}

/** Whether each clause refuses something that a site can have. "No win no fee" asks for nothing either, but names no such thing. */
export const refusesOnly = (wording: string): boolean => {
  const clauses = restated(wording).split(SEPARATOR).filter((clause, at) => at % 2 === 0 && clause.trim() !== "");
  return clauses.length > 0 && clauses.every(refusesKnown);
};

const LIST = /\s*[,;]\s*|\s+(?:and|i|oraz|&)\s+/iu;
/**
 * Whether an ordinary page is refused: with nothing beside the refusal, or with an alternative that names no known page. That one is
 * asked about, because "cash only" and "by phone" are no pages; "No blog, only our team" is the page of the team.
 */
export function refusesPage({ wanted, refuses, topics }: Wish): boolean {
  if (wanted === "") return true;
  if (!refuses) return false;
  const whole = topicNamed(wanted);
  return (whole === undefined ? wanted.split(LIST).map(topicNamed) : [whole]).some((topic) => topic === undefined || topics.includes(topic));
}
