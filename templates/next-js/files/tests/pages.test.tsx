import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readPage } from "../harness/links.ts";
import Layout, { generateStaticParams, metadata } from "../src/app/[[...path]]/layout.tsx";
import StartPage from "../src/app/[[...path]]/page.tsx";
import NotFound from "../src/app/global-not-found.tsx";
import { localePath, textDirection } from "../src/locales.ts";
import { locales, name } from "../src/site.ts";

const addresses = generateStaticParams();

async function startPage(address = addresses[0]): Promise<string> {
  return renderToStaticMarkup(await Layout({ params: Promise.resolve({ ...address }), children: <StartPage /> }));
}

/** What stands in the main headings, as HTML. */
function headings(html: string): (string | undefined)[] {
  return [...html.matchAll(/<h1[^>]*>([^]*?)<\/h1>/g)].map(([, content]) => content);
}

describe("the start page", () => {
  it("has the address of its language", () => {
    expect(addresses.map(({ path }) => ["", ...path, ""].join("/"))).toEqual(locales.map(localePath));
  });

  it.each(locales)("shows the name of the site and states its language: %s", async (locale) => {
    const html = await startPage(addresses[locales.indexOf(locale)]);
    expect(html).toMatch(new RegExp(`^<html lang="${locale}" dir="${textDirection(locale)}">`));
    expect(headings(html)).toEqual([renderToStaticMarkup(name)]);
    expect(metadata.title).toBe(name);
  });

  it("links every language when there are several, and marks its own", async () => {
    const html = await startPage();
    const linked = [...html.matchAll(/ hreflang="([^"]+)"/gi)].map(([, locale]) => locale);
    expect(linked).toEqual(locales.length > 1 ? locales : []);
    if (locales.length > 1) expect(readPage(html).references).toEqual(expect.arrayContaining(locales.map(localePath)));
    expect(html.match(/ aria-current="page"/g) ?? []).toHaveLength(locales.length > 1 ? 1 : 0);
  });
});

it("the page for unknown addresses leads to the start page", () => {
  const html = renderToStaticMarkup(<NotFound />);
  expect(headings(html)).toEqual(["404"]);
  expect(readPage(html).references).toContain("/");
});
