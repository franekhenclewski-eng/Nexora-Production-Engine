/**
 * The languages of a single page, where its wish names them ("Careers, only in Polish"). A page has every language of the site
 * unless the brief says that it has only some (ADR-0009). planSite and readPlan's check of the site read it from here, so that
 * no plan has a page with fewer languages than its wishes give it.
 */
import { topicNamed } from "../knowledge/page-wording.js";
import type { TopicId } from "../knowledge/pages.js";
import { normalizeText } from "../knowledge/text.js";
import type { NormalizedFeature, PageType, PlannedPage, RequirementGap, SiteSource } from "../types.js";
import { siteLanguages } from "./features.js";
import { LANGUAGE_NAMES, LIMITS_LANGUAGES, namesLanguage, ONLY_SITE, PAGE_LANGUAGES, saysOnly, tagOf, TIME_BESIDE } from "./languages.js";
import { languageOf, nameLanguages } from "./locale.js";
import { plainWording } from "./unplanned.js";

interface PageWish {
  /** The wish without the words about the language: they are no part of its subject and of its title. */
  wording: string;
  /** The languages named; "first": none but the first one of the site ("Blog without translations"). */
  languages: readonly string[] | "first";
  /** Whether the wish says that there are no others, by "only" or by a list of several. */
  only: boolean;
  /** The languages are not the whole of it ("Blog not only in Polish"), or are those that the page is not to have ("Blog, but not in English"). */
  negated?: "more" | "refused";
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
const CODE_LIST = "(?<codes>[A-Z]{2}(?: ?[/,+&] ?[A-Z]{2})*)";
const ONLY = "(?<only>[Oo]nly|[Jj]ust|[Tt]ylko|[Ww]yłącznie|[Jj]edynie)";
/** Codes at the end, in brackets ("Careers (PL)") or beside "only" ("Cennik tylko PL"); "UK" and "UA" may be the country. */
const CODES = [
  new RegExp(`\\s*[([] ?(?:(?<not>[Nn]ot|[Nn]ie) )?(?:${ONLY} )?${CODE_LIST} ?[)\\]]$`),
  new RegExp(`\\s*[([] ?${CODE_LIST} ${ONLY} ?[)\\]]$`),
  new RegExp(`[\\s,;:\u2013\u2014-]+(?:(?<not>[Nn]ot|[Nn]ie) )?${ONLY} ${CODE_LIST}$`),
  new RegExp(`[\\s,;:\u2013\u2014-]+${CODE_LIST} ${ONLY}$`),
];
const NEGATION = /^(?:not|nie)$/;
/** Words that lead to the negation: "Blog, but not only in Polish". */
const BEFORE_NEGATION = /^(?:but|and|ale|lecz|a|i)$/;

/** What a wish says about the languages of its page; undefined when it says nothing, or speaks of the site or of something else. */
export function pageWish(feature: NormalizedFeature): PageWish | undefined {
  if (feature.excluded === true) return undefined;
  const said = plainWording(feature.source);
  const [stated] = siteLanguages([feature]);
  // A shop is mostly the whole site; where the site has more languages than its shop, the shop alone is meant.
  if (stated !== undefined) return stated.only && feature.capabilities.includes("e-commerce") ? { wording: said, languages: [stated.tag], only: true } : undefined;
  const split = splitLanguages(said);
  if (split === undefined) return undefined;
  const { wording, untranslated } = split;
  const plain = normalizeText(wording);
  if (plain === "" || namesLanguage(plain) || ONLY_SITE.test(plain)) return undefined;
  const topic = topicNamed(wording);
  const isPage = untranslated || SAYS_PAGE.test(plain) || (topic !== undefined && !IN_A_LANGUAGE.has(topic)) || WRITTEN.some((capability) => feature.capabilities.includes(capability));
  if (feature.capabilities.includes("e-commerce")) return undefined;
  // What is not limited to a language needs no doubt about whose language it is.
  if (isPage || (topic !== undefined && split.negated !== undefined)) return split;
  return topic !== undefined && split.only ? { ...split, wording: said, unsure: true } : undefined;
}

function splitLanguages(said: string): (PageWish & { untranslated: boolean }) | undefined {
  const plainSaid = said.replace(/\s+/g, " ");
  const codes = CODES.map((pattern) => pattern.exec(plainSaid)).find((match) => match !== null);
  if (codes !== undefined) {
    const written: string[] = codes.groups?.["codes"]?.toLowerCase().match(/[a-z]{2}/g) ?? [];
    const more = codes.groups?.["not"] !== undefined && codes.groups["only"] !== undefined;
    const only = codes.groups?.["only"] !== undefined || written.length > 1;
    if (!written.every((code) => LANGUAGE_NAMES.some(([tag]) => tag === code)) || (written.includes("uk") && !only)) return undefined;
    if (codes.groups?.["not"] !== undefined && !more) return { wording: plainSaid.slice(0, codes.index).trim(), languages: written, only: false, negated: "refused", untranslated: false };
    return { wording: plainSaid.slice(0, codes.index).trim(), languages: written, only: only && !more, ...(more && { negated: "more" }), untranslated: false };
  }
  // The words are compared in their normalized form and cut off in the written one.
  const words = [...said.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  const plain = words.map(([word]) => normalizeText(word));
  const text = plain.join(" ").replace(TIME_BESIDE, "");
  const found = PAGE_LANGUAGES.exec(text);
  if (found === null || found.index === 0) return undefined;
  const phrase = found[0].trim();
  const before = text.slice(0, found.index).replace(TIME_BESIDE, "").split(" ");
  const not = NEGATION.test(before.at(-1) ?? "");
  if (not) {
    before.pop();
    if (BEFORE_NEGATION.test(before.at(-1) ?? "")) before.pop();
  }
  if (before.length === 0) return undefined;
  const wording = said.slice(0, words[before.length]?.index ?? 0).replace(/[\s,;:(\u2013\u2014-]+$/u, "");
  const languages = [...new Set(phrase.split(" ").flatMap((word) => tagOf(word) ?? []))];
  const untranslated = languages.length === 0;
  const refuses = !untranslated && (/^(?:without|no|bez|brak) /.test(phrase) || (not && !saysOnly(phrase)));
  if (not && untranslated) return undefined;
  if (not || refuses) return { wording, languages, only: false, negated: refuses ? "refused" : "more", untranslated };
  return { wording, languages: untranslated ? "first" : languages, only: untranslated || languages.length > 1 || saysOnly(phrase), untranslated };
}

/** The page that a wish for a language version names beside it ("Kariera, wersja angielska"): it is planned, whatever becomes of the language. */
export const pageOfVersion = (feature: NormalizedFeature): TopicId | undefined => {
  if (feature.capabilities.join() !== "multilingual") return undefined;
  const wish = pageWish(feature);
  const topic = wish === undefined ? undefined : topicNamed(wish.wording);
  return topic === "home" ? undefined : topic;
};

/**
 * What a wish that pageWish does not read says of a language: that something is only in it or not translated ("Online booking,
 * English only", "Bez tłumaczeń bloga"), or that there are `more` ("Client portal, not only in Polish").
 */
function limitsUnread(feature: NormalizedFeature): { more?: readonly string[] } | undefined {
  const said = plainWording(feature.source);
  const text = clausesAsSaid(said);
  const found = LIMITS_LANGUAGES.exec(text);
  const rest = (part: string): string => part.replace(/[^\p{L}\p{N} ]/gu, " ").replace(/ {2,}/g, " ").trim();
  if (found !== null) {
    if (/^(?:not|nie) /.test(found[0]) && saysOnly(found[0])) return { more: found[0].split(/[^a-z]+/).flatMap((word) => tagOf(word) ?? []) };
    const beside = rest(text.replace(found[0], " "));
    // The languages of the whole site are read by siteLanguages, but no rule reads that it has no translation.
    const whole = beside === "" || ONLY_SITE.test(beside) || namesLanguage(beside);
    return !whole || /translat|tlumacz/.test(found[0]) ? {} : undefined;
  }
  const codes = CODES_ANYWHERE.exec(said);
  return codes !== null && LANGUAGE_NAMES.some(([tag]) => tag === (codes[1] ?? codes[2])?.toLowerCase()) && rest(normalizeText(said.replace(codes[0], " "))) !== "" ? {} : undefined;
}
/** The wish with its clauses apart, and nothing taken from it: prepareFeature leaves out what is refused. */
const clausesAsSaid = (said: string): string => normalizeText(said.replace(/[,;:()[\]\u2013\u2014]| - /g, " | ")).replace(/ {2,}/g, " ");
const CODES_ANYWHERE = /(?<!\p{L})(?:(?:only|just|tylko|wyłącznie|jedynie) ([A-Z]{2})|([A-Z]{2})[ -](?:only|tylko))(?!\p{L})/u;

/** The words of a wish that name its subject. */
export const subjectWording = (feature: NormalizedFeature): string => pageWish(feature)?.wording ?? plainWording(feature.source);

const named = ({ languages }: PageWish, locales: readonly string[]): readonly string[] => (languages === "first" ? locales.slice(0, 1).map(languageOf) : languages);
/** The languages of the site that a wish limits its page to; undefined when it leaves them all, or names none that the site has. */
function limits(feature: NormalizedFeature | undefined, locales: readonly string[]): string[] | undefined {
  const wish = feature === undefined ? undefined : pageWish(feature);
  if (wish === undefined || !wish.only || wish.unsure === true) return undefined;
  const kept = locales.filter((locale) => named(wish, locales).includes(languageOf(locale)));
  return kept.length === 0 ? undefined : kept;
}

/**
 * The languages of a page: all of the site, or those that every wish behind it limits it to. The start page and the legal
 * pages have all, whatever a wish says: every visitor needs them. `from`: the sources of the page and of its blocks.
 */
export function pageLocales(type: PageType, from: readonly SiteSource[], features: readonly NormalizedFeature[], locales: readonly string[]): readonly string[] {
  if (type === "home" || type === "legal" || locales.length < 2) return locales;
  const wishes = from.map((source) => (source.from === "feature" ? limits(features[source.feature], locales) : undefined));
  return wishes.length === 0 || wishes.includes(undefined) ? locales : locales.filter((locale) => wishes.some((wish) => wish?.includes(locale)));
}

/** Steps of the shop: a basket in a language without products would lead nowhere. */
const OF_THE_SHOP: readonly (string | null)[] = ["cart", "checkout"] satisfies TopicId[];
/** The page whose languages another one takes: the list for its entries, the shop for its basket and checkout; else itself. */
export const leadingPage = <T>(page: T, topic: string | null, parent: T | null | undefined, shop: T | undefined): T => parent ?? (OF_THE_SHOP.includes(topic) ? shop : undefined) ?? page;

/** The sources of a planned page and of all that stands on it. */
export const sourcesOf = ({ sources, blocks }: { sources: readonly SiteSource[]; blocks: readonly { sources: readonly SiteSource[] }[] }): SiteSource[] => [...sources, ...blocks.flatMap((block) => block.sources)];

/** How the question calls a page, so that readPlan finds it there. */
export const calledPage = ({ id, versions }: PlannedPage): string => {
  const title = versions.find((version) => version.title !== null)?.title;
  return title === undefined || title === null ? `\`${id}\`` : `"${title}" (\`${id}\`)`;
};

/** The question about the pages that do not have every language, and about the wishes for a language that the plan does not follow. */
export function pageLanguagesGap(pages: readonly PlannedPage[], features: readonly NormalizedFeature[], locales: readonly string[]): RequirementGap | undefined {
  const fewer = pages.filter(({ type, versions }) => type !== "entry" && versions.length < locales.length);
  const limited = fewer.map((page) => `${calledPage(page)} only in ${nameLanguages(page.versions.map(({ locale }) => locale))}`);
  const open = features.flatMap((feature, at) => {
    const said = `"${plainWording(feature.source)}"`;
    const wish = pageWish(feature);
    if (wish === undefined) {
      const stated = siteLanguages([feature]);
      const whole = stated.some(({ tag, only }) => only && locales.some((locale) => languageOf(locale) !== tag));
      if (whole) return [`${said} is about the whole site, which has ${nameLanguages(locales)}`];
      const unread = stated.length > 0 || feature.capabilities.includes("multilingual") ? undefined : limitsUnread(feature);
      if (unread?.more !== undefined) return locales.every((locale) => unread.more?.includes(languageOf(locale))) ? [`${said} asks for further languages, and the site has only ${nameLanguages(locales)}`] : [];
      return unread !== undefined && locales.length > 1 ? [`${said} may take a language from the site or a part of it, and the plan leaves out none for it`] : [];
    }
    const languages = named(wish, locales);
    if (wish.unsure) return locales.length > 1 ? [`${said} may mean the language of the page or of what the page is about`] : [];
    if (wish.negated === "refused") {
      const had = languages.filter((language) => locales.some((locale) => languageOf(locale) === language));
      return had.length > 0 ? [`${said} refuses ${nameLanguages(had)}, and the page is planned with it all the same`] : [];
    }
    const missing = languages.filter((language) => !locales.some((locale) => languageOf(locale) === language));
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
