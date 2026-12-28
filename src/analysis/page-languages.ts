/**
 * The languages of a single page, where its wish names them ("Careers, only in Polish"). A page has every language of the site
 * unless the brief says that it has only some (ADR-0009). planSite and readPlan's check of the site read it from here, so that
 * no plan has a page with fewer languages than its wishes give it.
 */
import { startPageWish, topicNamed } from "../knowledge/page-wording.js";
import { topicTitle, type TopicId } from "../knowledge/pages.js";
import { normalizeText } from "../knowledge/text.js";
import type { BlockKind, Capability, NormalizedFeature, PageType, PlannedPage, RequirementGap, SiteSource } from "../types.js";
import { asksForFunction, siteLanguages, thingsInLanguages } from "./features.js";
import { isOffered, mayMeanSite, saysOnSite, thingInLanguage, wordingOf, type Wording } from "./language-wishes.js";
import { inWordsOf, isElsewhereCode, LANGUAGE_NAMES, LIMITS_LANGUAGES, namesLanguage, ONLY_SITE, saysOnly, splitLanguages, splitLanguagesInside, tagOf, wantedInAnother, withoutSeveralLanguages, type LanguagesOfWish } from "./languages.js";
import { languageOf, nameLanguages } from "./locale.js";
import { plainWording, quotedWording } from "./plain-wording.js";
import { lastClause, readWish, type Wish } from "./refused-wishes.js";

interface PageWish extends Omit<LanguagesOfWish, "untranslated"> {
  /** What it refuses and what is left, both without the words about the language ("Cennik tylko po polsku, bez FAQ"). */
  wish: Wish;
  /** Whether the language may as well be that of the thing itself ("Events only in English"): asked, and nothing is left out. */
  unsure?: boolean;
}

/** Subjects that may be held or sold in a language ("Events in English"): their words speak of a page only where they say so. */
const IN_A_LANGUAGE: ReadonlySet<TopicId> = new Set<TopicId>([
  "offer", "services", "events", "programme", "speakers", "team", "portfolio", "partners", "sponsors", "certificates", "service-area", "delivery", "delivery-and-returns", "returns",
]);
/** A wish that calls itself a page. */
const SAYS_PAGE = /(?<![a-z])(?:pages?|sections?|subpages?)$|^(?:(?:pod)?stron[ay]|sekcj[ae]|zakladk[ai])(?![a-z])/;
/** The functions that are a page or a form with words of their own; what is booked or sold is a thing in a language. */
const WRITTEN = ["blog", "newsletter", "contact-form"] as const;
/** The list, the questions and the check of the site read the same feature several times. */
const cached = <T>(read: (feature: NormalizedFeature) => T): ((feature: NormalizedFeature) => T) => {
  const known = new WeakMap<NormalizedFeature, { value: T }>();
  return (feature) => {
    const found = known.get(feature) ?? { value: read(feature) };
    known.set(feature, found);
    return found.value;
  };
};
/** What a wish says about the languages of its page; undefined when it says nothing, or speaks of the site or of something else. */
export const pageWish = cached(readPageWish);
function readPageWish(feature: NormalizedFeature): PageWish | undefined {
  if (feature.excluded === true) return undefined;
  const said = plainWording(feature.source);
  const [stated] = siteLanguages([feature]);
  // A shop is mostly the whole site; where the site has more languages than its shop, the shop alone is meant.
  if (stated !== undefined) return stated.only && feature.capabilities.includes("e-commerce") ? { wording: said, wish: readWish(said), languages: [stated.tag], only: true } : undefined;
  const found = languagesBeside(said, feature.capabilities);
  if (found === undefined) return undefined;
  const { untranslated, besideRefusal, ...split } = found;
  const { wording } = split;
  const plain = normalizeText(wording);
  if (plain === "" || namesLanguage(plain) || ONLY_SITE.test(plain)) return undefined;
  const topic = topicNamed(wording);
  const isPage =
    split.wish.wanted === "" ||
    untranslated ||
    SAYS_PAGE.test(plain) ||
    (topic !== undefined && !IN_A_LANGUAGE.has(topic)) ||
    startPageWish(wording) !== undefined ||
    WRITTEN.some((capability) => feature.capabilities.includes(capability));
  if (feature.capabilities.includes("e-commerce")) return undefined;
  // What is not limited to a language needs no doubt about whose language it is.
  if (isPage || (topic !== undefined && split.negated !== undefined)) return split;
  if (topic === undefined) return undefined;
  // Beside a refusal and before brackets ("Services (EN)") the page stands under its name alone: the question holds the language.
  if (besideRefusal || topicNamed(said) !== undefined) return { ...split, unsure: true };
  return split.only ? { ...split, wording: said, wish: readWish(said), unsure: true } : undefined;
}

interface LanguagesBeside extends LanguagesOfWish {
  wish: Wish;
  /** Whether the wish refuses something as well. */
  besideRefusal: boolean;
}
/**
 * The words about the language stand at the end of the wish, or before a refusal behind it. They are read before readWish, which
 * leaves out "only" and brackets, and they belong to the clause that they end: to the page that is wanted, or to one that is refused.
 */
function languagesBeside(said: string, capabilities: readonly Capability[]): LanguagesBeside | undefined {
  const found = splitLanguagesInside(said);
  if (found === undefined) {
    const { wanted, ...others } = readWish(said);
    const split = wanted === said ? undefined : splitLanguages(wanted);
    return split && { ...split, wish: { ...others, wanted: split.wording }, besideRefusal: true };
  }
  const { behind, ...split } = found;
  const inAnother = wantedInAnother(said);
  const { before, clause } = lastClause(inAnother?.wording ?? split.wording);
  const refused = readWish(clause);
  // Behind a mark the language is that of the whole wish ("Cennik, bez FAQ, tylko po polsku"), and not of the clause before it.
  const apart = inAnother === undefined && split.negated !== "refused" && /^\s*[,;:\u2013\u2014-]/u.test(said.slice(split.wording.length));
  if (refused.wanted !== "" || apart) {
    const together = readWish(`${split.wording}${behind}`);
    // "No FAQ, careers" may refuse both, but "No FAQ, careers only in Polish" wants the careers.
    const wish = together.wanted === "" && refused.wanted !== "" && split.only ? { ...together, topics: readWish(before).topics, wanted: refused.wanted } : together;
    return wish.wanted === "" ? undefined : { ...split, wording: wish.wanted, wish, besideRefusal: wish.wanted !== split.wording };
  }
  // "Bez cennika po angielsku" refuses one language of a page, and a refusal is no title: the page has its usual name.
  const others = readWish(`${before}${behind}`.replace(/^[\s,;:()\u2013\u2014-]+/u, ""));
  const [topic, another] = refused.topics.length > 0 ? refused.topics : WRITTEN.filter((capability) => capabilities.includes(capability));
  const usual = topic === undefined || another !== undefined || split.untranslated ? null : topicTitle(topic, "en");
  const name = others.wanted === "" ? usual : others.wanted;
  // "No FAQ or reviews in Polish": one wish is one page, so none of the two stands under the refusal, and the question names it.
  if (name === null && refused.topics.length > 1) return { ...split, languages: inAnother?.refused ?? split.languages, only: false, negated: "refused", wish: { ...refused, topics: [...refused.topics, ...others.topics] }, besideRefusal: true };
  if (name === null) return undefined;
  const wish = { ...readWish(name), topics: others.topics };
  // "No prices in Polish, only in English" says in which language the page is wanted.
  if (inAnother !== undefined && others.wanted === "") return { ...split, wording: name, wish, besideRefusal: true, elsewhere: false };
  return { ...split, languages: inAnother?.refused ?? split.languages, wording: name, only: false, negated: "refused", wish, besideRefusal: true };
}
/** What a wish refuses and what is left of it in the words of the client, without the languages of its page. The one reading for the list of pages and the questions. */
export const wishOf = cached((feature: NormalizedFeature): Wish => {
  const wish = pageWish(feature)?.wish ?? readWish(plainWording(feature.source));
  const wanted = thingsInLanguages(feature).length === 0 ? wish.wanted : withoutSeveralLanguages(wish.wanted);
  return { ...wish, wanted: inWordsOf(feature.source, wanted) };
});

/** The page that a wish for a language version names beside it ("Kariera, wersja angielska"): it is planned, whatever becomes of the language. */
const pageOfVersion = (feature: NormalizedFeature): TopicId | undefined => {
  if (feature.capabilities.join() !== "multilingual") return undefined;
  const wish = pageWish(feature);
  const topic = wish === undefined ? undefined : topicNamed(wish.wording);
  return topic === "home" ? undefined : topic;
};
/** Whether a wish for several languages is a wish for an ordinary page as well: that one, or what it says is in them ("Bilingual price list"). */
export const isPageOfVersion = cached((feature: NormalizedFeature): boolean => {
  if (feature.capabilities.join() !== "multilingual") return false;
  const things = thingsInLanguages(feature);
  return pageOfVersion(feature) !== undefined || (things.length > 0 && things.every(({ standardPage }) => standardPage));
});

/**
 * What a wish that pageWish does not read says of a language: that something is only in it or not translated ("Online booking,
 * English only", "Bez tłumaczeń bloga"), or that there are `more` ("Client portal, not only in Polish"). `wanted`: the languages
 * that it is to have, without one that the site lacks and that is only the language of what is offered. `unsure`: it may be either. `open`: nothing says "only".
 */
function limitsUnread(feature: NormalizedFeature, locales: readonly string[]): { more?: readonly string[]; wanted: readonly string[]; unsure?: boolean; open?: true } | undefined {
  const said = plainWording(feature.source);
  const text = clausesAsSaid(said);
  const found = LIMITS_LANGUAGES.exec(text);
  const has = (language: string): boolean => hasLanguage(locales, language);
  const rest = (part: string): string => part.replace(/[^\p{L}\p{N} ]/gu, " ").replace(/ {2,}/g, " ").trim();
  if (found !== null) {
    const languages = [...new Set(found[0].split(/[^a-z]+/).flatMap((word) => tagOf(word) ?? []))];
    if (/^(?:not|nie) /.test(found[0]) && saysOnly(found[0])) return { more: languages, wanted: [] };
    const beside = rest(text.replace(found[0], " "));
    // The languages of the whole site are read by siteLanguages, but no rule reads that it has no translation.
    const named = beside.split(" ").filter((word) => tagOf(word) === undefined && !BESIDE_LANGUAGE.test(word)).join(" ");
    const whole = named === "" || ONLY_SITE.test(named);
    if (whole && !/translat|tlumacz/.test(found[0])) return undefined;
    if (/^(?:not|nie|no|without|bez|brak) /.test(found[0])) return { wanted: [] };
    const owner = ownerOfLanguage(feature, text.replace(found[0], " | ").replace(/[^\p{L}\p{N}| ]/gu, " ").replace(/ {2,}/g, " "), wordingOf(text));
    return { wanted: languages.filter((language) => has(language) || owner !== "offer"), unsure: owner === "unsure" };
  }
  const codes = CODES_ANYWHERE.exec(said);
  const code = (codes?.[1] ?? codes?.[2])?.toLowerCase() ?? "";
  if (codes !== null && isLanguage(code) && rest(normalizeText(said.replace(codes[0], " "))) !== "") {
    // "DE only" may be where something is sold, and "UK only", "HR only" and "IT only" hardly ever name a language.
    return has(code) ? { wanted: [code] } : isElsewhereCode(code) ? undefined : { wanted: [] };
  }
  // "Client portal in German", "Photo captions in German": without "only" it matters where the site lacks the language. What the question
  // `locales` asks about is left to it.
  const inLanguage = thingInLanguage(text);
  const lacking = inLanguage?.languages.filter((language) => !has(language)) ?? [];
  if (inLanguage !== undefined && lacking.length > 0 && !mayMeanSite(text)) {
    const said = HELD_ALONE.test(inLanguage.thing) ? "offer" : ownerOfLanguage(feature, inLanguage.thing, wordingOf(text));
    const owner = said === "offer" && saysOnSite(text) ? "unsure" : said;
    // Services may be given in a language, so the name of such a page says no more than "may".
    // Alone in brackets it counts only behind a page or a function, as it may be what these are about: "Blog (German)", "Wine (German)".
    if (inLanguage.weak ? feature.capabilities.length > 0 || HAS_WORDS.test(inLanguage.thing) : inLanguage.bare ? owner === "site" : owner !== "offer") return { wanted: lacking, unsure: inLanguage.bare || owner === "unsure" || feature.standardPage, open: true };
  }
  // "Menu PL i EN": several codes behind a known page, one of them that of the site, are hardly countries.
  const [, page = "", both = ""] = CODES_LISTED.exec(said) ?? [];
  const several: string[] = both.toLowerCase().match(/[a-z]{2}/g) ?? [];
  const known = topicNamed(page);
  if (several.some(has) && several.every(isLanguage) && !several.every(has) && known !== undefined && !IN_A_LANGUAGE.has(known)) return { wanted: several.filter((language) => !has(language)), unsure: true, open: true };
  // "Volunteering (PL)": without "only" codes count where all are of languages of the site: "Delivery (PL/DE)" names countries.
  const listed: string[] = CODES_BEHIND.exec(said)?.[1]?.toLowerCase().match(/[a-z]{2}/g) ?? [];
  return listed.length > 0 && listed.join() !== "uk" && listed.every(has) && !locales.every((locale) => listed.includes(languageOf(locale))) ? { wanted: listed } : undefined;
}
/** Pages and parts that are texts, so that a language beside them is that of the words even without an "in" ("Menu polsko-angielskie"). */
const HAS_WORDS = /^(?:menu|karta dan|oferta|cennik|(?:pod)?strona|formularz|regulamin|katalog|faq)(?![a-z])|(?<![a-z])(?:pages?|forms?|menus?|price ?lists?|prices|offers?|catalogues?|faqs?)$/;
/** Held in a language wherever no "only" speaks of their page: "Events in German". */
const HELD_ALONE = /(?<![a-z])(?:events?|speakers?)$|^(?:[a-z]+(?:[ntw]e|[cs]kie) )?(?:wydarzeni[ea]|imprezy|prelegenci)(?![a-z])/;
/**
 * Things of the site that people read or fill in there: parts that the rules know as neither a function nor a page, and pages that stand
 * beside the word for what they are about ("Course FAQ", "Cennik szkoleń"). "Panel discussions" and "Area tours" are none.
 */
const PART_OF_SITE = new RegExp(
  "(?<![a-z])(?:pages?|sections?|portals?|panels?|forms?|areas?|zones?|knowledge base|help cent(?:re|er)|documentation|case stud(?:y|ies)|downloads?|(?:pod)?stron[aey]|sekcj[aei]|portal[a-z]*|panel[a-z]*|formularz[a-z]*|stref[a-z]*|baz[aey] wiedzy|centrum pomocy|dokumentacj[a-z]*|studi(?:a|um|ow) przypadk(?:ow|u)|do pobrania|" +
    "shops?|stores?|sklep[a-z]*|faqs?|prices|price lists?|cennik[a-z]*|careers?|vacanc(?:y|ies)|recruitment|karier[a-z]*|rekrutacj[a-z]*)(?![a-z])" +
    "(?! (?:(?:guided|walking) )?(?:discussions?|debates?|talks?|sessions?|lectures?|tours?|shows?|concerts?|performances?|workshops?|class(?:es)?|courses?|dyskusyjn[a-z]*)(?![a-z]))",
);
const JOINS_THINGS = / (?:and|or|i|oraz|lub) /;
/**
 * Whose language it is that a wish names beside "only". A page or a function has that of the site. What is itself sold, taught, held or
 * shown has its own, where the wish names nothing else. Anything between them is in doubt, and the plan asks in neutral words, so that no
 * list of pages has to be complete.
 */
function ownerOfLanguage(feature: NormalizedFeature, beside: string, wording: Wording): "site" | "offer" | "unsure" {
  // What it is about says nothing against a page or a function: "Tour booking form", "Training portal". It decides only without one.
  if (feature.capabilities.length > 0 || PART_OF_SITE.test(beside)) return "site";
  const parts = beside.split("|").flatMap((clause) => clause.trim().split(JOINS_THINGS)).filter((part) => part !== "");
  if (parts.length > 0 && parts.every((part) => isOffered(part, wording))) return "offer";
  const isPage = (part: string): boolean => {
    const topic = topicNamed(part);
    return topic !== undefined && !IN_A_LANGUAGE.has(topic);
  };
  return feature.standardPage || asksForFunction(beside) || parts.some(isPage) ? "site" : "unsure";
}
const isLanguage = (code: string): boolean => LANGUAGE_NAMES.some(([tag]) => tag === code);
/** Words that only lead to a language or join two of them. */
const BESIDE_LANGUAGE = /^(?:and|but|in|into|not|no|without|only|just|versions?|languages?|i|oraz|a|ale|na|po|w|nie|bez|tylko|wylacznie|jedynie|wersj[a-z]*|jezyk[a-z]*)$/;
/** The wish with its clauses apart, and nothing taken from it: prepareFeature leaves out what is refused. */
const clausesAsSaid = (said: string): string => normalizeText(said.replace(/[,;:()[\]\u2013\u2014]| - /g, " | ")).replace(/ {2,}/g, " ");
/** Codes in brackets that end a wish, behind a word. */
const CODES_BEHIND = /[^\s([] ?[([] ?([A-Z]{2}(?: ?[/,+&] ?[A-Z]{2}){0,30}) ?[)\]][.!]?$/u;
const CODES_LISTED = /^(\S[^:(\u2013\u2014]{0,60}?)(?: ?[:(\u2013\u2014-] ?| )([A-Z]{2}(?:(?: ?[/,+&] ?| (?:and|i|oraz) )[A-Z]{2}){1,10})\)?$/u;
const CODES_ANYWHERE = /(?<!\p{L})(?:(?:only|just|tylko|wyłącznie|jedynie) ([A-Z]{2})|([A-Z]{2})[ -](?:only|tylko))(?!\p{L})/u;

/** The words of a wish that name its subject. */
export const subjectWording = (feature: NormalizedFeature): string => pageWish(feature)?.wording ?? plainWording(feature.source);

const hasLanguage = (locales: readonly string[], language: string): boolean => locales.some((locale) => languageOf(locale) === language);
/** Whether the codes of a wish are a country or a department on this site ("Prices (UK only)" where it has no Ukrainian). */
const namesNoLanguage = ({ elsewhere, languages }: PageWish, locales: readonly string[]): boolean =>
  elsewhere === true && languages !== "first" && !languages.every((language) => hasLanguage(locales, language));
const named = ({ languages }: PageWish, locales: readonly string[]): readonly string[] => (languages === "first" ? locales.slice(0, 1).map(languageOf) : languages);
/** The languages of the site that a wish limits its page to; undefined when it leaves them all, or names none that the site has. */
function limits(feature: NormalizedFeature | undefined, locales: readonly string[]): string[] | undefined {
  const wish = feature === undefined ? undefined : pageWish(feature);
  if (wish === undefined || !wish.only || wish.unsure === true || namesNoLanguage(wish, locales)) return undefined;
  const kept = locales.filter((locale) => named(wish, locales).includes(languageOf(locale)));
  return kept.length === 0 ? undefined : kept;
}

/**
 * The languages of a page: all of the site, or, where every wish behind it has a limit, those of all the limits together ("Careers only
 * in Polish" beside "Careers only in German" wants both). The start page and the legal pages have all, whatever a wish says: every
 * visitor needs them. `from`: the sources of the page and of its blocks.
 */
function pageLocales(type: PageType, from: readonly SiteSource[], features: readonly NormalizedFeature[], locales: readonly string[]): readonly string[] {
  if (type === "home" || type === "legal" || locales.length < 2) return locales;
  const wishes = from.map((source) => (source.from === "feature" ? limits(features[source.feature], locales) : undefined));
  return wishes.length === 0 || wishes.includes(undefined) ? locales : locales.filter((locale) => wishes.some((wish) => wish?.includes(locale)));
}

/** What the languages of a page depend on, in a plan and while it is made. */
interface PageOfSite {
  type: PageType;
  sources: readonly SiteSource[];
  blocks: readonly { kind: BlockKind; sources: readonly SiteSource[] }[];
}
interface PagesOfSite<Page> {
  pages: readonly Page[];
  topicOf: (page: Page) => string | null;
  parentOf: (page: Page) => Page | null | undefined;
}
/** Steps of the shop: a basket in a language without products would lead nowhere. */
const OF_THE_SHOP: readonly (string | null)[] = ["cart", "checkout"] satisfies TopicId[];
const PAYMENT_RESULT = "payment-result" satisfies TopicId;
/**
 * The pages whose languages another one takes: the list for its entries, the shop for its basket and checkout, and all pages where
 * something is paid for that of the result, which nobody sees who cannot pay; else itself.
 */
function leadingPages<Page extends PageOfSite>(page: Page, site: PagesOfSite<Page>): readonly Page[] {
  const parent = site.parentOf(page);
  if (parent) return [parent];
  const topic = site.topicOf(page);
  if (OF_THE_SHOP.includes(topic)) return [site.pages.find((one) => one.type !== "entry" && site.topicOf(one) === "shop") ?? page];
  if (topic !== PAYMENT_RESULT) return [page];
  const paid = site.pages.filter((one) => site.topicOf(one) !== PAYMENT_RESULT && one.blocks.some(({ kind }) => kind === "payment"));
  return paid.length === 0 ? [page] : paid.flatMap((one) => leadingPages(one, site));
}
/** The languages of a page of the site. The plan is made with it, and siteProblems holds a plan to it. */
export function languagesOfPage<Page extends PageOfSite>(page: Page, site: PagesOfSite<Page>, features: readonly NormalizedFeature[], locales: readonly string[]): readonly string[] {
  const spoken = new Set(leadingPages(page, site).flatMap((one) => pageLocales(one.type, sourcesOf(one), features, locales)));
  return locales.filter((locale) => spoken.has(locale));
}

/** The sources of a planned page and of all that stands on it. */
export const sourcesOf = ({ sources, blocks }: { sources: readonly SiteSource[]; blocks: readonly { sources: readonly SiteSource[] }[] }): SiteSource[] => [...sources, ...blocks.flatMap((block) => block.sources)];

/** How the question calls a page, so that readPlan finds it there. */
export const calledPage = ({ id, versions }: PlannedPage): string => {
  const title = versions.find((version) => version.title !== null)?.title;
  return title === undefined || title === null ? `\`${id}\`` : `"${title}" (\`${id}\`)`;
};

/**
 * The question about the pages that do not have every language, and about the wishes for a language that the plan does not follow.
 * `translates`: the client is a translator, whose wishes name the languages of the work ("Contracts in German").
 */
export function pageLanguagesGap(pages: readonly PlannedPage[], features: readonly NormalizedFeature[], locales: readonly string[], translates = false): RequirementGap | undefined {
  const fewer = pages.filter(({ type, versions }) => type !== "entry" && versions.length < locales.length);
  const limited = fewer.map((page) => `${calledPage(page)} only in ${nameLanguages(page.versions.map(({ locale }) => locale))}`);
  const open = features.flatMap((feature, at) => {
    const said = `"${quotedWording(feature.source)}"`;
    const wish = pageWish(feature);
    if (wish === undefined) {
      const stated = siteLanguages([feature]);
      const whole = stated.some(({ tag, only }) => only && locales.some((locale) => languageOf(locale) !== tag));
      if (whole) return [`${said} is about the whole site, which has ${nameLanguages(locales)}`];
      const read = stated.length > 0 || feature.capabilities.includes("multilingual") ? undefined : limitsUnread(feature, locales);
      const unread = translates && read?.open === true && read.unsure === true ? undefined : read;
      if (unread?.more !== undefined) return locales.every((locale) => unread.more?.includes(languageOf(locale))) ? [`${said} asks for further languages, and the site has only ${nameLanguages(locales)}`] : [];
      // On a site in one language, too: nobody else would say that the site does not have it.
      const lacking = (unread?.wanted ?? []).filter((language) => !locales.some((locale) => languageOf(locale) === language));
      if (lacking.length > 0) return [unread?.unsure === true ? `${said} may mean the language of a page or of what is offered, and the site does not have ${nameLanguages(lacking)}` : `${said} names ${nameLanguages(lacking)}, which the site does not have`];
      return unread !== undefined && locales.length > 1 ? [`${said} may take a language from the site or a part of it, and the plan leaves out none for it`] : [];
    }
    const languages = named(wish, locales);
    // "FAQ (IT/HR)" on a site that has one of the two may be either.
    if (namesNoLanguage(wish, locales)) return languages.some((language) => hasLanguage(locales, language)) ? [`${said} may take a language from the site or a part of it, and the plan leaves out none for it`] : [];
    const missing = languages.filter((language) => !locales.some((locale) => languageOf(locale) === language));
    if (wish.unsure) {
      const lacks = missing.length > 0 ? `, and the site does not have ${nameLanguages(missing)}` : "";
      return locales.length > 1 || lacks !== "" ? [`${said} may mean the language of the page or of what the page is about${lacks}`] : [];
    }
    if (wish.negated === "refused") {
      const had = languages.filter((language) => locales.some((locale) => languageOf(locale) === language));
      if (wish.wish.wanted === "") return [`${said} refuses several pages in ${nameLanguages(languages)} only, and the plan has none of them for it`];
      return had.length > 0 ? [`${said} refuses ${nameLanguages(had)}, and the page is planned with it all the same`] : [];
    }
    if (missing.length > 0) return [`${said} names ${nameLanguages(missing)}, which the site does not have`];
    if (wish.negated === "more" && locales.every((locale) => languages.includes(languageOf(locale)))) return [`${said} asks for further languages, and the site has only ${nameLanguages(locales)}`];
    if (wish.negated === "more" || languages.length === new Set(locales.map(languageOf)).size) return [];
    if (!wish.only) return [`${said} does not say whether the page has no other language`];
    const followed = fewer.some((page) => sourcesOf(page).some((source) => source.from === "feature" && source.feature === at));
    return followed ? [] : [`${said} stands on a page that has every language, because it is the start page or a legal page, or other wishes stand on it too`];
  });
  if (limited.length + open.length === 0) return undefined;
  return {
    id: "page-languages",
    field: "features",
    severity: open.length > 0 ? "important" : "optional",
    question: `Is this right about the languages of single pages? ${[...limited, ...open].map((point) => `${point}.`).join(" ")}`,
    assumption:
      (limited.length === 0 ? "" : `Planned with fewer languages than the site: ${limited.join("; ")}. `) +
      `${limited.length === 0 ? "Every page has" : "All other pages have"} each language of the site (${locales.join(", ")}).`,
  };
}
