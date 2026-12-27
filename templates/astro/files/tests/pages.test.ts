import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import { defaultLocale, localePath, textDirection } from "../src/locales.ts";
import NotFound from "../src/pages/404.astro";
import StartPage, { getStaticPaths } from "../src/pages/[...locale]/index.astro";
import { locales, name } from "../src/site.ts";
import { elements, languageLinks, shown } from "./html.ts";

const container = await AstroContainer.create();

describe("the start page", () => {
  it("has the address of its language", () => {
    const paths = getStaticPaths().map(({ params }) => (params.locale === undefined ? "/" : `/${params.locale}/`));
    expect(paths).toEqual(locales.map(localePath));
  });

  it.each(locales)("shows the name of the site, which leads to itself, and states its language: %s", async (locale) => {
    const html = await container.renderToString(StartPage, { props: { locale }, partial: false });
    expect(elements(html, "html")).toMatchObject([{ lang: locale, dir: textDirection(locale) }]);
    expect(elements(html, "title")).toMatchObject([{ text: shown(name) }]);
    expect(elements(html, "h1")).toMatchObject([{ text: shown(name) }]);
    expect(elements(html, "a")[0]).toMatchObject({ href: localePath(locale), text: shown(name) });
    // Of its own direction, also on a page that is written the other way.
    expect(elements(html, "bdi").map(({ text }) => text)).toEqual([shown(name), shown(name)]);
  });

  it.each(locales)("links every language when there are several, and marks its own: %s", async (locale) => {
    const html = await container.renderToString(StartPage, { props: { locale }, partial: false });
    const links = elements(html, "a").filter(({ hreflang }) => hreflang);
    expect(links).toMatchObject(languageLinks);
    const marked = links.filter((link) => link["aria-current"] === "page");
    expect(marked.map(({ hreflang }) => hreflang)).toEqual(locales.length > 1 ? [locale] : []);
  });
});

it("the page for unknown addresses says so, and leads to the start page", async () => {
  const html = await container.renderToString(NotFound, { partial: false });
  expect(elements(html, "html")).toMatchObject([{ lang: defaultLocale, dir: textDirection(defaultLocale) }]);
  expect(elements(html, "title")).toMatchObject([{ text: "404" }]);
  expect(elements(html, "h1")).toMatchObject([{ text: "404" }]);
  expect(elements(html, "a")).toContainEqual(expect.objectContaining({ href: "/", text: shown(name) }));
  expect(elements(html, "bdi").map(({ text }) => text)).toEqual([shown(name), shown(name)]);
});
