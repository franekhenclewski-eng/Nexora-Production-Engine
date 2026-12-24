import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Layout, { generateStaticParams, metadata } from "../src/app/[[...path]]/layout.tsx";
import StartPage from "../src/app/[[...path]]/page.tsx";
import NotFound, { metadata as notFoundMetadata } from "../src/app/global-not-found.tsx";
import { defaultLocale, localePath, textDirection } from "../src/locales.ts";
import { locales, name } from "../src/site.ts";
import { elements, languageLinks, shown } from "./html.ts";

const addresses = generateStaticParams();

async function startPage(locale: string): Promise<string> {
  const address = { ...addresses[locales.indexOf(locale)] };
  return renderToStaticMarkup(await Layout({ params: Promise.resolve(address), children: <StartPage /> }));
}

describe("the start page", () => {
  it("has the address of its language", () => {
    expect(addresses.map(({ path }) => ["", ...path, ""].join("/"))).toEqual(locales.map(localePath));
  });

  it.each(locales)("shows the name of the site, which leads to itself, and states its language: %s", async (locale) => {
    const html = await startPage(locale);
    expect(elements(html, "html")).toMatchObject([{ lang: locale, dir: textDirection(locale) }]);
    expect(metadata.title).toBe(name);
    expect(elements(html, "h1")).toMatchObject([{ text: shown(name) }]);
    expect(elements(html, "a")[0]).toMatchObject({ href: localePath(locale), text: shown(name) });
    // Of its own direction, also on a page that is written the other way.
    expect(elements(html, "bdi").map(({ text }) => text)).toEqual([shown(name), shown(name)]);
  });

  it.each(locales)("links every language when there are several, and marks its own: %s", async (locale) => {
    const links = elements(await startPage(locale), "a").filter(({ hreflang }) => hreflang);
    expect(links).toMatchObject(languageLinks);
    const marked = links.filter((link) => link["aria-current"] === "page");
    expect(marked.map(({ hreflang }) => hreflang)).toEqual(locales.length > 1 ? [locale] : []);
  });
});

it("the page for unknown addresses says so, and leads to the start page", () => {
  const html = renderToStaticMarkup(<NotFound />);
  expect(elements(html, "html")).toMatchObject([{ lang: defaultLocale, dir: textDirection(defaultLocale) }]);
  expect(notFoundMetadata.title).toBe("404");
  expect(elements(html, "h1")).toMatchObject([{ text: "404" }]);
  expect(elements(html, "a")).toContainEqual(expect.objectContaining({ href: "/", text: shown(name) }));
  expect(elements(html, "bdi").map(({ text }) => text)).toEqual([shown(name), shown(name)]);
});
