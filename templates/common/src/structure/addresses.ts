import { defaultLocale, localePath } from "../locales.ts";
import { locales } from "../site.ts";
import type { BlockKind, Page, Structure } from "./types.ts";

/** A page in one language, or one entry of a list in one language. */
export interface Place {
  page: Page;
  locale: string;
  /** With "/" at both ends. */
  address: string;
  entry: string | null;
}

/** The ids of the entries of a list in a language. */
export type EntriesOf = (list: Page, locale: string) => readonly string[];
export const NO_ENTRIES: EntriesOf = () => [];

const ENTRY = ":entry";
/** An id that an address shows as it is. One of digits only would be a further page of the list, such as "/blog/2/". */
const ENTRY_ID = /^(?!\d+$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Blocks that show what belongs to one request, such as what became of a payment. */
const OF_A_REQUEST: ReadonlySet<BlockKind> = new Set(["result"]);

/** Undefined where the page does not exist in this language. The page of an entry needs the id of one, and no other page takes any. */
export function placeOf(page: Page, locale: string, entry: string | null = null): Place | undefined {
  const version = page.versions.find((one) => one.locale === locale);
  if (!version || (page.type === "entry") !== (entry !== null)) return undefined;
  const path = entry === null ? version.path : version.path.slice(0, -ENTRY.length) + entry;
  return { page, locale, address: `${localePath(locale)}${path === "" ? "" : `${path}/`}`, entry };
}

/**
 * Every place of the site, in the order of its pages. It stops at an address that two of them have, and at an entry whose id is
 * no address: either would hide a page without a word.
 */
export function placesOf({ pages }: Structure, entriesOf: EntriesOf = NO_ENTRIES): Place[] {
  const taken = new Map<string, string>();
  return pages.flatMap((page) =>
    page.versions.flatMap(({ locale }) =>
      entriesIn(pages, page, locale, entriesOf).flatMap((entry) => {
        const place = placeOf(page, locale, entry);
        if (!place) return [];
        const name = entry === null ? `the page "${page.id}"` : `the entry "${entry}" of "${page.parent}"`;
        if (entry !== null && !ENTRY_ID.test(entry)) {
          throw new Error(`${name} (${locale}) cannot have an address: its id needs small letters from a to z, digits and single hyphens, and not digits alone.`);
        }
        const other = taken.get(place.address);
        if (other !== undefined) throw new Error(`Two pages have the address ${place.address}: ${other} and ${name}.`);
        taken.set(place.address, name);
        return [place];
      }),
    ),
  );
}

/** The entries that a page stands for in a language; for a page that is none, itself. */
function entriesIn(pages: readonly Page[], page: Page, locale: string, entriesOf: EntriesOf): readonly (string | null)[] {
  if (page.type !== "entry") return [null];
  const list = pages.find(({ id }) => id === page.parent);
  return list ? entriesOf(list, locale) : [];
}

/** The same page or entry in every language that it exists in, this one included, in the order of the languages. */
export function versionsOf({ pages }: Structure, place: Place, entriesOf: EntriesOf = NO_ENTRIES): Place[] {
  return locales.flatMap((locale) => {
    if (locale === place.locale) return place;
    return entriesIn(pages, place.page, locale, entriesOf).includes(place.entry) ? (placeOf(place.page, locale, place.entry) ?? []) : [];
  });
}

/**
 * Whether the server makes the page for each request. What is built in advance is a file that everybody can open, so a page that
 * is not for everybody must never be, and a site without a server cannot have one.
 */
export function isMadeOnRequest({ runtime }: Structure, page: Page): boolean {
  if (runtime === "server") return page.access !== "public" || page.blocks.some(({ kind }) => OF_A_REQUEST.has(kind));
  if (page.access !== "public") throw new Error(`The page "${page.id}" is not for everybody, and a site without a server cannot protect it.`);
  return false;
}

/** The parts of an address, as a catch-all route has them; none for the start page. */
export const partsOf = (address: string): string[] => address.split("/").filter(Boolean);
export const addressFrom = (parts: readonly string[]): string => (parts.length === 0 ? "/" : `/${parts.join("/")}/`);

/**
 * The address that a request means: "/my%2Daccount/" is "/my-account/". An encoded slash stays encoded, because it separates
 * nothing, and a path that cannot be read stays as it is; no page has either of them.
 */
export function requestedAddress(pathname: string): string {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
}

/** The language in whose part of the site an address lies, also one that no page has. */
export function localeAt(address: string): string {
  const [first] = partsOf(address);
  return locales.find((locale) => locale !== defaultLocale && localePath(locale) === `/${first}/`) ?? defaultLocale;
}
