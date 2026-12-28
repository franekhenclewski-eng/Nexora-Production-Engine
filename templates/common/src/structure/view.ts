import type { BreadcrumbsProps, HeaderProps } from "../design/props.ts";
import { defaultLocale, languageName, localePath, textDirection } from "../locales.ts";
import { locales, name } from "../site.ts";
import { mayBeShown } from "./access.ts";
import { localeAt, type Place } from "./addresses.ts";
import { type Label, labelOf, type LanguageEntry, MAX_HEADER_LANGUAGES, type NavigationEntry, navigationOf } from "./navigation.ts";
import type { Block, BlockKind, Page, Structure } from "./types.ts";
import { type Words, wordsFor } from "./words.ts";

/** Why a notice stands in place of a part: its text is not there yet, its function is not built yet, or nobody can build it from a plan alone. */
export type Unfinished = "no-content" | "not-built" | "unsupported";
/** What the site makes of each kind of block. A kind that works leaves the list of the open ones here and gets its place in the renderer. */
export const blockStates: Readonly<Record<BlockKind, "built" | Unfinished>> = {
  text: "no-content",
  contact: "not-built",
  gallery: "not-built",
  media: "not-built",
  map: "not-built",
  downloads: "not-built",
  outside: "not-built",
  entries: "not-built",
  entry: "not-built",
  products: "not-built",
  product: "not-built",
  cart: "not-built",
  checkout: "not-built",
  payment: "not-built",
  result: "not-built",
  form: "not-built",
  booking: "not-built",
  search: "not-built",
  "sign-in": "not-built",
  account: "not-built",
  "live-chat": "not-built",
  analytics: "not-built",
  editing: "not-built",
  languages: "built",
  custom: "unsupported",
};

export interface BlockView {
  id: string;
  /** Null where it would only say the heading of the page once more, or the kind has none. */
  title: Label | null;
  state: Unfinished;
  notice: string;
  form: string | null;
  /** The ids of what it does not work without, for data-needs. */
  needs: string | null;
}

/** What stands around every page. All of it is plain data, because a framework may send it to the browser. */
export interface Frame {
  locale: string;
  dir: "ltr" | "rtl";
  /** For the tab of the browser and a list of search results. */
  title: string;
  /** What a page says to search engines: with `noindex` none may list it. */
  head: { noindex: boolean };
  header: HeaderProps;
  footer: NavigationEntry[];
  /** Empty on a site in one language. */
  languages: LanguageEntry[];
  /** The id of the block that the choice of the language is, and what that block needs, as in BlockView. */
  languagesId: string | undefined;
  languagesNeeds: string | null;
  /** The language of the words is another one than that of the page where there are no words for that. */
  words: Words;
  wordsLang: string;
  wordsDir: "ltr" | "rtl";
}

export interface PageView extends Frame {
  type: "page";
  /** The way from the start page down to this one, for Breadcrumbs; null at the top level. Its language is that of the words. */
  trail: (BreadcrumbsProps & { lang?: string }) | null;
  heading: Label;
  below: NavigationEntry[];
  blocks: BlockView[];
}

/** What a page without blocks says in one language. */
export interface MessagePart {
  lang: string;
  dir: "ltr" | "rtl";
  title: string;
  text: string;
  /** The ways to the start pages. */
  starts: { href: string; locale: string; label: string; lang: string; dir: "ltr" | "rtl" }[];
}

export interface NotFoundView extends Frame {
  type: "not-found";
  parts: MessagePart[];
}

/** What stands at the address of a page that the visitor may not see. The answer has the status 403. */
export interface ClosedView extends Frame {
  type: "closed";
  parts: MessagePart[];
}

export type View = PageView | NotFoundView | ClosedView;

const titleOf = (text: string): string => `${text} – ${name}`;
const idsOf = (needs: readonly string[] = []): string | null => (needs.length > 0 ? needs.join(" ") : null);

/** What an element says of its text: a language only where it is not that of the element around it, a direction only where it is not that of the page. */
const told = (own: string, around: string, page: string): { lang?: string; dir?: "ltr" | "rtl" } => ({
  ...(own !== around && { lang: own }),
  ...(textDirection(own) !== textDirection(page) && { dir: textDirection(own) }),
});

/**
 * Whether search engines have to leave a page out. A page for unknown addresses, or with a file of its own, is none of pages.ts and
 * goes with the start page. No robots.txt forbids anything: a search engine that may not read a page never sees this mark.
 */
function isUnlisted({ pages, indexing }: Structure, page: Page | undefined): boolean {
  const own = page ? [page] : pages.filter(({ type }) => type === "home");
  return indexing === "refused" || own.some(({ access }) => access !== "public");
}

/** The frame of a page. One that has a file of its own, and is not in pages.ts, gets it by its address, and nothing is marked in it. */
export function frameOf(structure: Structure, at: Place | string, title: string): Frame {
  const place = typeof at === "string" ? null : at;
  const locale = typeof at === "string" ? localeAt(at) : at.locale;
  const { lang, dir, words } = wordsFor(locale);
  const { header, footer, languages } = navigationOf(structure, place, locale);
  const choice = structure.everywhere.find(({ kind }) => kind === "languages");
  const named = languages.map((one) => ({ href: one.href, hreflang: one.locale, label: one.name, ...told(one.locale, lang, locale), ...(one.current && { current: true }) }));
  // The whole list stands in the footer.
  const ways = languages.length <= MAX_HEADER_LANGUAGES ? named : choice ? [{ href: `#${choice.id}`, label: words.languages }] : [];
  return {
    locale,
    dir: textDirection(locale),
    title,
    head: { noindex: isUnlisted(structure, place?.page) },
    header: {
      name,
      home: localePath(locale),
      ...(header.length > 0 && {
        navigation: {
          label: words.mainNavigation,
          menu: words.menu,
          skip: words.skip,
          ...told(lang, locale, locale),
          items: header.map(({ href, label, current }) => ({ href, label: label.text, ...told(label.lang, lang, locale), ...(current && { current }) })),
        },
      }),
      // A page that exists in one language only has no other one to lead to.
      ...(languages.length > 1 && ways.length > 0 && { languages: { label: words.languages, ...told(lang, locale, locale), items: ways } }),
    },
    footer,
    languages,
    languagesId: choice?.id,
    languagesNeeds: idsOf(choice?.needs),
    words,
    wordsLang: lang,
    wordsDir: dir,
  };
}

/** What a server shows at a place: the page, or that it is closed. `trial` is the value of the variable in access.ts. */
export const viewFor = (structure: Structure, place: Place, trial: unknown): PageView | ClosedView => (mayBeShown(place.page, trial) ? viewOf(structure, place) : closedView(structure, place));

/** The page itself, whoever may see it. Only what is built in advance, and so is for everybody, takes it from here; a server asks viewFor. */
export function viewOf(structure: Structure, place: Place): PageView {
  const { page, locale } = place;
  const isStart = page.type === "home";
  const own = labelOf(page.versions, locale, page.id);
  const frame = frameOf(structure, place, isStart ? name : titleOf(own.text));
  const heading = isStart ? { text: name, lang: locale, missing: false } : own;
  const { trail, below } = navigationOf(structure, place, locale);
  const { wordsLang, words } = frame;
  // The frame draws the choice of the language, where there is one.
  const blocks = [...page.blocks, ...structure.everywhere].filter(({ kind }) => kind !== "languages" || frame.languages.length === 0);
  return {
    ...frame,
    type: "page",
    // The page itself ends the way, with its heading.
    trail: trail.length === 0 ? null : {
      label: words.trail,
      ...(wordsLang !== locale && { lang: wordsLang }),
      items: trail.slice(0, -1).map(({ href, label }) => ({ href, label: label.text, ...told(label.lang, wordsLang, locale) })),
      current: { label: heading.text, ...told(heading.lang, wordsLang, locale) },
    },
    heading,
    below,
    blocks: blocks.map((block) => blockView(block, locale, heading, words)),
  };
}

function blockView({ id, kind, titles, form, needs }: Block, locale: string, heading: Label, words: Words): BlockView {
  const label = titles.length === 0 ? null : labelOf(titles, locale, id);
  const state = blockStates[kind] === "built" ? "not-built" : blockStates[kind];
  const notice = state === "no-content" ? words.missingText : words.notBuilt;
  // Without a title of its own the notice has to say which part it stands for.
  return { id, title: label?.text === heading.text ? null : label, state, notice: label ? notice : `${notice} (${id})`, form, needs: idsOf(needs) };
}

/**
 * The page for an address that no page has, in the language in whose part of the site it lies. A host of files has one such page for
 * all of them, and `null` is an address that nobody knows: then it speaks every language of the site.
 */
export function notFoundView(structure: Structure, address: string | null): NotFoundView {
  const locale = address === null ? defaultLocale : localeAt(address);
  const isForAll = address === null || structure.runtime === "static";
  const { words } = wordsFor(locale);
  return {
    ...frameOf(structure, address ?? "/", titleOf(words.notFoundTitle)),
    type: "not-found",
    parts: messageParts(isForAll ? [locale, ...locales.filter((other) => other !== locale)] : [locale], (words) => [words.notFoundTitle, words.notFoundText]),
  };
}

/**
 * The page at the address of one that is closed, in the language of the address. Of the page itself it says nothing: its frame is that of
 * an address that no page has, so it does not even name the page as the current one.
 */
export function closedView(structure: Structure, { address, locale }: Pick<Place, "address" | "locale">): ClosedView {
  const { words } = wordsFor(locale);
  const frame = frameOf(structure, address, titleOf(words.closedTitle));
  const isStartOpen = structure.pages.some(({ type, access }) => type === "home" && access === "public");
  return {
    ...frame,
    head: { noindex: true },
    type: "closed",
    // A start page that is closed itself is no way out.
    parts: messageParts([locale], (own) => [own.closedTitle, own.closedText]).map((part) => (isStartOpen ? part : { ...part, starts: [] })),
  };
}

/** One part for each language that has words; the languages without any share the English ones, and are named there. */
function messageParts(languages: readonly string[], messageIn: (words: Words) => [title: string, text: string]): MessagePart[] {
  const groups = Map.groupBy(languages, (locale) => wordsFor(locale).words);
  return [...groups].map(([words, own]) => {
    const { lang, dir } = wordsFor(own[0] ?? defaultLocale);
    const [title, text] = messageIn(words);
    return {
      lang,
      dir,
      title,
      text,
      starts: own.map((locale) => ({
        href: localePath(locale),
        locale,
        ...(own.length === 1 ? { label: words.toStart, lang, dir } : { label: languageName(locale), lang: locale, dir: textDirection(locale) }),
      })),
    };
  });
}
