import { languageName, localePath, textDirection } from "../locales.ts";
import { locales } from "../site.ts";
import { type EntriesOf, type Place, placeOf, versionsOf } from "./addresses.ts";
import type { Page, Structure, Title } from "./types.ts";
import { wordsFor } from "./words.ts";

/** Most entries of the header. The footer names every page of the top level. */
export const MAX_HEADER_ENTRIES = 7;
/** Most languages that the header names; their names stand in one line on a phone. For more of them it leads to the list in the footer. */
export const MAX_HEADER_LANGUAGES = 3;

export interface Label {
  text: string;
  /** The language of the text: another one than that of the page where the title is missing and there are no words for that. */
  lang: string;
  /** Nobody has given this title yet. */
  missing: boolean;
}

export interface NavigationEntry {
  href: string;
  label: Label;
  /** For aria-current: "page" on the page itself, "true" on a page above it. */
  current?: "page" | "true";
}

export interface LanguageEntry {
  href: string;
  locale: string;
  name: string;
  dir: "ltr" | "rtl";
  current: boolean;
}

export interface Navigation {
  header: NavigationEntry[];
  footer: NavigationEntry[];
  /** From the start page down to this one; empty at the top level. */
  trail: NavigationEntry[];
  /**
   * The pages below this one, or where the language has none, those that lie below the same page: this one among them, marked, so that
   * the list is the same on each. Empty where it would be this one alone, and on an entry: its overview leads to the others.
   */
  below: NavigationEntry[];
  /** This page in the languages that it exists in; empty on a site in one language. */
  languages: LanguageEntry[];
}

export function labelOf(titles: readonly Title[], locale: string, id: string): Label {
  const title = titles.find((one) => one.locale === locale)?.title ?? null;
  if (title !== null) return { text: title, lang: locale, missing: false };
  const { lang, words } = wordsFor(locale);
  return { text: `${words.missingTitle} (${id})`, lang, missing: true };
}

/** The pages above a page, the nearest one last. A page that comes a second time ends a circle. */
function above(pages: readonly Page[], page: Page): Page[] {
  const way = [page];
  for (;;) {
    const next = pages.find(({ id }) => id === way[0]?.parent);
    if (!next || way.includes(next)) return way.slice(0, -1);
    way.unshift(next);
  }
}

/**
 * Where the links of a page lead, in its language: a page that does not exist there is left out. `place` is null on the page for
 * unknown addresses, where nothing is current and the languages lead to their start pages. An entry has its title in the content.
 * Of a page that is not public a public one names the title and no more, so the header leaves out the parts of a closed start page.
 */
export function navigationOf(
  structure: Structure,
  place: Place | null,
  locale: string,
  { entryTitle = null, entriesOf }: { entryTitle?: string | null; entriesOf?: EntriesOf } = {},
): Navigation {
  const { pages, onePage } = structure;
  const way = place ? above(pages, place.page) : [];
  const entry = (page: Page): NavigationEntry[] => {
    const own = page.id === place?.page.id;
    const target = own ? place : placeOf(page, locale);
    if (!target) return [];
    const label = own && entryTitle !== null ? { text: entryTitle, lang: locale, missing: false } : labelOf(page.versions, locale, page.id);
    return [{ href: target.address, label, ...(own ? { current: "page" as const } : way.includes(page) ? { current: "true" as const } : {}) }];
  };
  const start = pages.filter(({ type }) => type === "home");
  const isInside = place !== null && place.page.access !== "public";
  const withParts = onePage ? start.filter(({ access }) => access === "public" || isInside) : [];
  const parts = withParts.flatMap((page) => partsOfPage(page, locale));
  const top = pages.filter(({ parent, navigation }) => parent === null && navigation !== "none");
  const main = top.filter(({ navigation }) => navigation === "primary").flatMap(entry);
  const children = (id: string): Page[] => pages.filter(({ parent, type }) => parent === id && type !== "entry");
  const under = place ? children(place.page.id).filter((page) => page !== place.page).flatMap(entry) : [];
  const beside = under.length === 0 && place?.page.parent && place.page.type !== "entry" ? children(place.page.parent).flatMap(entry) : [];
  return {
    // The parts of the start page stand first, but take only the places that the other pages leave: they can be scrolled to as well.
    header: [...parts.slice(0, Math.max(0, MAX_HEADER_ENTRIES - main.length)), ...main].slice(0, MAX_HEADER_ENTRIES),
    footer: top.flatMap(entry),
    // Each page once, whatever somebody puts below what; the way begins at the start page, so none leads to it.
    trail: place && way.length > 0 && !start.includes(place.page) ? [...new Set([...start, ...way, place.page])].flatMap(entry) : [],
    below: beside.length > 1 ? beside : under,
    languages:
      locales.length === 1
        ? []
        : (place ? versionsOf(structure, place, entriesOf) : locales.map((other) => ({ locale: other, address: localePath(other) }))).map(({ locale: other, address }) => ({
            href: address,
            locale: other,
            name: languageName(other),
            dir: textDirection(other),
            current: place !== null && other === locale,
          })),
  };
}

/** The parts of a page that have a title, each at its place on the page. */
function partsOfPage({ blocks }: Page, locale: string): NavigationEntry[] {
  return blocks.map(({ id, titles }) => ({ href: `${localePath(locale)}#${id}`, label: labelOf(titles, locale, id) })).filter(({ label }) => !label.missing);
}
