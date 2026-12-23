import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { languageName, localePath, textDirection } from "../src/locales.ts";
import { locales } from "../src/site.ts";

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

/** What the links between the languages have to hold. A site in one language has none. */
export const languageLinks = (locales.length > 1 ? locales : []).map((locale) => ({
  text: shown(languageName(locale)),
  href: localePath(locale),
  hreflang: locale,
  lang: locale,
  dir: textDirection(locale),
}));
