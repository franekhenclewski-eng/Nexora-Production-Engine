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

/** The milliseconds for a test that renders this many pages. A site can have 500, and the five seconds that Vitest gives end far below that. */
export const timeFor = (pages: number): number => 5_000 + pages * 200;

/** Holds the HTML of a page, the header and the footer included, to its view: every link in its order, the headings, the blocks and what stands in their place. */
export function checkPage(html: string, view: View): void {
  const { header, footer, languages, languagesId, words, wordsLang, wordsDir } = view;
  // Of these attributes, only those that the element has.
  const attributes = ["href", "hreflang", "lang", "dir", "aria-current"];
  const links = elements(html, "a").map(({ text, ...link }) => ({ text, ...Object.fromEntries(Object.entries(link).filter(([name]) => attributes.includes(name))) }));
  const entry = ({ href, label, current }: NavigationEntry) => ({ text: shown(label.text), href, lang: label.lang, ...(current && { "aria-current": current }) });
  expect(links).toEqual([
    ...(header.navigation ? [{ text: header.navigation.skip, href: "#main" }] : []),
    { text: shown(header.name), href: header.home },
    ...(header.navigation?.items ?? []).map(({ href, label }) => ({ text: shown(label), href, ...(href === header.current && { "aria-current": "page" }) })),
    ...(view.type === "page" ? view.below.map(entry) : view.parts.flatMap(({ starts }) => starts.map(({ href, label, locale, lang, dir }) => ({ text: shown(label), href, hreflang: locale, lang, dir })))),
    ...footer.map(entry),
    ...languages.map(({ href, name, locale, dir, current }) => ({ text: shown(name), href, hreflang: locale, lang: locale, dir, ...(current && { "aria-current": "page" }) })),
  ]);
  expect(elements(html, "nav").map((nav) => [nav["aria-label"], nav["lang"], nav["id"]])).toEqual([
    ...(header.navigation ? [[words.mainNavigation, undefined, undefined]] : []),
    ...(footer.length > 0 ? [[words.footerNavigation, wordsLang, undefined]] : []),
    ...(languages.length > 0 ? [[words.languages, wordsLang, languagesId]] : []),
  ]);

  const headings = ["h1", "h2"].map((level) => elements(html, level).map(({ text, lang }) => [text, lang]));
  const notices = elements(html, "div").filter((element) => "data-unfinished" in element);
  if (view.type === "page") {
    expect(headings).toEqual([[[shown(view.heading.text), view.heading.lang]], view.blocks.flatMap(({ title }) => (title ? [[shown(title.text), title.lang]] : []))]);
    expect(elements(html, "section").map(({ id }) => id)).toEqual([undefined, ...view.blocks.map(({ id }) => id)]);
    expect(elements(html, "p").map(({ text, lang, dir }) => [text, lang, dir])).toEqual(view.blocks.map(({ notice }) => [shown(notice), wordsLang, wordsDir]));
    expect(notices.map((notice) => [notice["data-unfinished"], notice["data-form"], notice["text"]])).toEqual(view.blocks.map(({ state, form, notice }) => [state, form ?? undefined, shown(notice)]));
  } else {
    const [first, ...others] = view.parts.map(({ title }) => [title, undefined]);
    expect(headings).toEqual([[first], others]);
    expect(elements(html, "section").map(({ lang, dir }) => [lang, dir])).toEqual(view.parts.map(({ lang, dir }) => [lang, dir]));
    for (const { text } of view.parts) expect(elements(html, "p").map((element) => element["text"])).toContain(text);
  }
}
