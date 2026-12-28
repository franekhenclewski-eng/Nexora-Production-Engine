import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, it } from "vitest";
import OnRequest, { prerender } from "../src/pages/[...request].astro";
import { defaultLocale, localePath } from "../src/locales.ts";
import { locales } from "../src/site.ts";
import { isMadeOnRequest, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { notFoundView, type View, viewOf } from "../src/structure/view.ts";
import { checkPage, checkRobots, timeFor } from "./html.ts";

const container = await AstroContainer.create();
const answerTo = (address: string): Promise<Response> => container.renderToResponse(OnRequest, { request: new Request(`https://example.com${address}`), partial: false });

function check(html: string, view: View): void {
  checkRobots(html, view);
  checkPage(html, view);
}

const places = placesOf(structure).filter(({ page }) => isMadeOnRequest(structure, page));

it("the pages that are made for each request are answered, and no cache keeps them", async () => {
  expect(prerender).toBe(false);
  for (const place of places) {
    const response = await answerTo(place.address);
    expect([response.status, response.headers.get("cache-control")], place.address).toEqual([200, "private, no-store"]);
    check(await response.text(), viewOf(structure, place));
  }
}, timeFor(places.length));

it("an address that no page has gets the status 404, and the page for it in the language of the address", async () => {
  for (const address of [defaultLocale, ...locales].map((locale) => `${localePath(locale)}no-such-page/`)) {
    const response = await answerTo(address);
    expect(response.status, address).toBe(404);
    check(await response.text(), notFoundView(structure, address));
  }
}, timeFor(locales.length));
