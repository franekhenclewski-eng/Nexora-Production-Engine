import type { HeaderProps } from "../design/props.ts";
import { defaultLocale, languageName, localePath, textDirection } from "../locales.ts";
import { locales, name } from "../site.ts";
import { localeAt, type Place } from "./addresses.ts";
import { type Label, labelOf, type LanguageEntry, type NavigationEntry, navigationOf } from "./navigation.ts";
import type { Block, BlockKind, Structure } from "./types.ts";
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
}

/** What stands around every page. All of it is plain data, because a framework may send it to the browser. */
export interface Frame {
  locale: string;
  dir: "ltr" | "rtl";
  /** For the tab of the browser and a list of search results. */
  title: string;
  header: HeaderProps;
  footer: NavigationEntry[];
  /** Empty on a site in one language. */
  languages: LanguageEntry[];
  /** The id of the block that the choice of the language is. */
  languagesId: string | undefined;
  /** The language of the words is another one than that of the page where there are no words for that. */
  words: Words;
  wordsLang: string;
  wordsDir: "ltr" | "rtl";
}

export interface PageView extends Frame {
  type: "page";
  heading: Label;
  below: NavigationEntry[];
  blocks: BlockView[];
}

/** What the page for unknown addresses says in one language. */
export interface NotFoundPart {
  lang: string;
  dir: "ltr" | "rtl";
  title: string;
  text: string;
  starts: { href: string; locale: string; label: string; lang: string; dir: "ltr" | "rtl" }[];
}

export interface NotFoundView extends Frame {
  type: "not-found";
  parts: NotFoundPart[];
}

export type View = PageView | NotFoundView;

const titleOf = (text: string): string => `${text} – ${name}`;

/** The frame of a page. One that has a file of its own, and is not in pages.ts, gets it by its address, and nothing is marked in it. */
export function frameOf(structure: Structure, at: Place | string, title: string): Frame {
  const place = typeof at === "string" ? null : at;
  const locale = typeof at === "string" ? localeAt(at) : at.locale;
  const { lang, dir, words } = wordsFor(locale);
  const { header, footer, languages } = navigationOf(structure, place, locale);
  return {
    locale,
    dir: textDirection(locale),
    title,
    header: {
      name,
      home: localePath(locale),
      current: header.find(({ current }) => current === "page")?.href,
      navigation:
        header.length === 0
          ? undefined
          : { label: words.mainNavigation, menu: words.menu, skip: words.skip, items: header.map(({ href, label }) => ({ href, label: label.text })) },
    },
    footer,
    languages,
    languagesId: structure.everywhere.find(({ kind }) => kind === "languages")?.id,
    words,
    wordsLang: lang,
    wordsDir: dir,
  };
}

export function viewOf(structure: Structure, place: Place): PageView {
  const { page, locale } = place;
  const isStart = page.type === "home";
  const own = labelOf(page.versions, locale, page.id);
  const frame = frameOf(structure, place, isStart ? name : titleOf(own.text));
  const heading = isStart ? { text: name, lang: locale, missing: false } : own;
  // The frame draws the choice of the language, where there is one.
  const blocks = [...page.blocks, ...structure.everywhere].filter(({ kind }) => kind !== "languages" || frame.languages.length === 0);
  return {
    ...frame,
    type: "page",
    heading,
    below: navigationOf(structure, place, locale).below,
    blocks: blocks.map((block) => blockView(block, locale, heading, frame.words)),
  };
}

function blockView({ id, kind, titles, form }: Block, locale: string, heading: Label, words: Words): BlockView {
  const label = titles.length === 0 ? null : labelOf(titles, locale, id);
  const state = blockStates[kind] === "built" ? "not-built" : blockStates[kind];
  const notice = state === "no-content" ? words.missingText : words.notBuilt;
  // Without a title of its own the notice has to say which part it stands for.
  return { id, title: label?.text === heading.text ? null : label, state, notice: label ? notice : `${notice} (${id})`, form };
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
    parts: notFoundParts(isForAll ? [locale, ...locales.filter((other) => other !== locale)] : [locale]),
  };
}

/** One part for each language that has words; the languages without any share the English ones, and are named there. */
function notFoundParts(languages: readonly string[]): NotFoundPart[] {
  const groups = Map.groupBy(languages, (locale) => wordsFor(locale).words);
  return [...groups].map(([words, own]) => {
    const { lang, dir } = wordsFor(own[0] ?? defaultLocale);
    return {
      lang,
      dir,
      title: words.notFoundTitle,
      text: words.notFoundText,
      starts: own.map((locale) => ({
        href: localePath(locale),
        locale,
        ...(own.length === 1 ? { label: words.toStart, lang, dir } : { label: languageName(locale), lang: locale, dir: textDirection(locale) }),
      })),
    };
  });
}
