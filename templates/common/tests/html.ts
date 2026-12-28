import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { expect } from "vitest";
import type { NavigationEntry } from "../src/structure/navigation.ts";
import type { View } from "../src/structure/view.ts";

/** Every element with this tag: its attributes, and its text as a browser shows it. */
export function elements(html: string, tag: string): Record<string, string>[] {
  const textOf = (node: DefaultTreeAdapterTypes.Node): string =>
    "value" in node ? node.value : "childNodes" in node ? node.childNodes.map(textOf).join("") : "";
  const find = (node: DefaultTreeAdapterTypes.Node): Record<string, string>[] => [
    ...("attrs" in node && node.tagName === tag
      ? [{ ...Object.fromEntries(node.attrs.map(({ name, value }) => [name, value])), text: shown(textOf(node)) }]
      : []),
    ...("childNodes" in node ? node.childNodes.flatMap(find) : []),
  ];
  return find(parse(html));
}

export function shown(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Holds what the head of a page says to search engines to its view. */
export function checkRobots(head: string, { head: { noindex } }: View): void {
  expect(elements(head, "meta").filter(({ name }) => name === "robots").map(({ content }) => content)).toEqual(noindex ? ["noindex"] : []);
}

/** The milliseconds for a test that renders this many pages. A site can have 500, and the five seconds that Vitest gives end far below that. */
export const timeFor = (pages: number): number => 5_000 + pages * 200;

/** What an element of the page says of itself: of these attributes, those that it has. */
const only = (element: Record<string, string>, names: readonly string[]): Record<string, string> => Object.fromEntries(Object.entries(element).filter(([name]) => names.includes(name)));

/** Holds the HTML of a page, the header and the footer included, to its view: every link in its order, the headings, the blocks and what stands in their place. */
export function checkPage(html: string, view: View): void {
  const { header, footer, languages, languagesId, languagesNeeds, words, wordsLang, wordsDir } = view;
  const { navigation, languages: choice, action } = header;
  const trail = view.type === "page" ? view.trail : null;
  const links = elements(html, "a").map((link) => only(link, ["text", "href", "hreflang", "lang", "dir", "aria-current"]));
  const langOf = ({ lang }: { lang?: string }) => (lang === undefined ? {} : { lang });
  const entry = ({ href, label, current }: NavigationEntry) => ({ text: shown(label.text), href, lang: label.lang, ...(current && { "aria-current": current }) });
  expect(links).toEqual([
    ...(navigation ? [{ text: navigation.skip, href: "#main", ...langOf(navigation) }] : []),
    { text: header.logo ? "" : shown(header.name), href: header.home },
    ...(navigation?.items ?? []).map(({ href, label, current, ...told }) => ({ text: shown(label), href, ...langOf(told), ...(current && { "aria-current": current }) })),
    ...(choice?.items ?? []).map(({ href, label, hreflang, current, ...told }) => ({ text: shown(label), href, ...(hreflang && { hreflang }), ...langOf(told), ...(current && { "aria-current": "page" }) })),
    ...(action ? [{ text: shown(action.label), href: action.href, ...langOf(action) }] : []),
    ...(trail?.items ?? []).map(({ href, label, ...told }) => ({ text: shown(label), href, ...langOf(told) })),
    ...(view.type === "page" ? view.below.map(entry) : view.parts.flatMap(({ starts }) => starts.map(({ href, label, locale, lang, dir }) => ({ text: shown(label), href, hreflang: locale, lang, dir })))),
    ...footer.map(entry),
    ...languages.map(({ href, name, locale, dir, current }) => ({ text: shown(name), href, hreflang: locale, lang: locale, dir, ...(current && { "aria-current": "page" }) })),
  ]);
  expect(elements(html, "nav").map((nav) => only(nav, ["aria-label", "lang", "id", "data-needs"]))).toEqual([
    ...[navigation, choice].flatMap((part) => (part ? [{ "aria-label": part.label, ...langOf(part) }] : [])),
    ...(trail ? [{ "aria-label": trail.label, ...langOf(trail) }] : []),
    ...(footer.length > 0 ? [{ "aria-label": words.footerNavigation, lang: wordsLang }] : []),
    ...(languages.length > 0 ? [{ "aria-label": words.languages, lang: wordsLang, ...(languagesId && { id: languagesId }), ...(languagesNeeds && { "data-needs": languagesNeeds }) }] : []),
  ]);
  // In the header and on the way up the text alone has a direction of its own, so its place stays that of the page.
  const directions = [
    ...(navigation ? [navigation.dir] : []),
    ...(header.logo ? [] : [undefined]),
    ...[...(navigation ? [navigation, ...navigation.items] : []), ...(choice?.items ?? []), ...(action ? [action] : [])].map(({ dir }) => dir),
    ...(trail ? [...trail.items, trail.current] : []).map(({ dir }) => dir),
  ];
  expect(elements(html, "bdi").slice(0, directions.length).map(({ dir }) => dir)).toEqual(directions);

  const headings = ["h1", "h2"].map((level) => elements(html, level).map(({ text, lang }) => [text, lang]));
  const notices = elements(html, "div").filter((element) => "data-unfinished" in element);
  if (view.type === "page") {
    const ends = elements(html, "span").filter((element) => element["aria-current"] === "page").map(({ text, lang }) => [text, lang]);
    expect(ends).toEqual(trail ? [[shown(trail.current.label), trail.current.lang]] : []);
    expect(headings).toEqual([[[shown(view.heading.text), view.heading.lang]], view.blocks.flatMap(({ title }) => (title ? [[shown(title.text), title.lang]] : []))]);
    expect(elements(html, "section").map((section) => only(section, ["id", "data-needs"]))).toEqual([{}, ...view.blocks.map(({ id, needs }) => ({ id, ...(needs && { "data-needs": needs }) }))]);
    expect(elements(html, "p").map(({ text, lang, dir }) => [text, lang, dir])).toEqual(view.blocks.map(({ notice }) => [shown(notice), wordsLang, wordsDir]));
    expect(notices.map((notice) => [notice["data-unfinished"], notice["data-form"], notice["text"]])).toEqual(view.blocks.map(({ state, form, notice }) => [state, form ?? undefined, shown(notice)]));
  } else {
    const [first, ...others] = view.parts.map(({ title }) => [title, undefined]);
    expect(headings).toEqual([[first], others]);
    expect(elements(html, "section").map(({ lang, dir }) => [lang, dir])).toEqual(view.parts.map(({ lang, dir }) => [lang, dir]));
    for (const { text } of view.parts) expect(elements(html, "p").map((element) => element["text"])).toContain(text);
    expect(notices).toEqual([]);
  }
}
