import type { Metadata } from "next";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Layout, { dynamicParams, generateMetadata, generateStaticParams } from "../src/app/[[...path]]/layout.tsx";
import Page from "../src/app/[[...path]]/page.tsx";
import NotFound, { metadata as notFoundMetadata } from "../src/app/global-not-found.tsx";
import { addressFrom, isMadeOnRequest, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { notFoundView, type View, viewOf } from "../src/structure/view.ts";
import { checkPage, elements, timeFor } from "./html.ts";

function check(html: string, { title, robots }: Metadata, view: View): void {
  expect([title, robots]).toEqual([view.title, view.head.noindex ? { index: false } : undefined]);
  expect(elements(html, "html")).toMatchObject([{ lang: view.locale, dir: view.dir }]);
  checkPage(html, view);
}

describe("the pages that are built in advance", () => {
  const places = placesOf(structure).filter(({ page }) => !isMadeOnRequest(structure, page));
  const built = generateStaticParams();

  it("are those of src/structure/pages.ts that are the same for everybody, and no other address is served", () => {
    expect(built.map(({ path }) => addressFrom(path))).toEqual(places.map(({ address }) => address));
    expect(built.length).toBeGreaterThan(0);
    expect(dynamicParams).toBe(false);
  });

  it("show their title, blocks and links, in their language, and say whether search engines may list them", async () => {
    for (const [index, place] of places.entries()) {
      const view = viewOf(structure, place);
      const params = Promise.resolve({ ...built[index] });
      check(renderToStaticMarkup(await Layout({ params, children: await Page({ params, searchParams: Promise.resolve({}) }) })), await generateMetadata({ params, children: null }), view);
    }
  }, timeFor(places.length));
});

it("the page for unknown addresses says so in every language, and leads to the start pages", () => {
  check(renderToStaticMarkup(<NotFound />), notFoundMetadata, notFoundView(structure, null));
});
