import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import NotFound from "../src/pages/404.astro";
import Page, { getStaticPaths } from "../src/pages/[...path].astro";
import { addressFrom, isMadeOnRequest, partsOf, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { notFoundView, type View, viewOf } from "../src/structure/view.ts";
import { checkPage, checkRobots, elements, shown, timeFor } from "./html.ts";

const container = await AstroContainer.create();

function check(html: string, view: View): void {
  expect(elements(html, "html")).toMatchObject([{ lang: view.locale, dir: view.dir }]);
  expect(elements(html, "title")).toMatchObject([{ text: shown(view.title) }]);
  checkRobots(html, view);
  checkPage(html, view);
}

describe("the pages that are built in advance", () => {
  const built = getStaticPaths();

  it("are those of src/structure/pages.ts that are the same for everybody", () => {
    const places = placesOf(structure).filter(({ page }) => !isMadeOnRequest(structure, page));
    expect(built.map(({ params }) => addressFrom(partsOf(params.path ?? "")))).toEqual(places.map(({ address }) => address));
    expect(built.length).toBeGreaterThan(0);
  });

  it("show their title, blocks and links, in their language, and say whether search engines may list them", async () => {
    for (const { props } of built) check(await container.renderToString(Page, { props, partial: false }), viewOf(structure, props.place));
  }, timeFor(built.length));
});

it("the page for unknown addresses says so in every language, and leads to the start pages", async () => {
  check(await container.renderToString(NotFound, { partial: false }), notFoundView(structure, null));
});
