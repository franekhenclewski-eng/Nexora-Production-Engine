import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { afterEach, expect, it, vi } from "vitest";
import OnRequest, { prerender } from "../src/pages/[...request].astro";
import { defaultLocale, localePath } from "../src/locales.ts";
import { locales } from "../src/site.ts";
import { TRIAL } from "../src/structure/access.ts";
import { isMadeOnRequest, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { notFoundView, type View, viewFor } from "../src/structure/view.ts";
import { checkPage, checkRobots, timeFor } from "./html.ts";

const container = await AstroContainer.create();
const answerTo = (address: string): Promise<Response> => container.renderToResponse(OnRequest, { request: new Request(`https://example.com${address}`), partial: false });

function check(html: string, view: View): void {
  checkRobots(html, view);
  checkPage(html, view);
}

const places = placesOf(structure).filter(({ page }) => isMadeOnRequest(structure, page));

afterEach(() => vi.unstubAllEnvs());

it.each([["", "are closed where they are not for everybody"], [TRIAL.value, "are all shown on the computer of a developer who asks for it"]])("the pages that are made for each request, with the variable %j, %s, and no cache keeps them", async (trial) => {
  vi.stubEnv(TRIAL.variable, trial);
  expect(prerender).toBe(false);
  for (const place of places) {
    const view = viewFor(structure, place, trial);
    expect(view.type).toBe(place.page.access === "public" || trial !== "" ? "page" : "closed");
    const response = await answerTo(place.address);
    expect([response.status, response.headers.get("cache-control")], place.address).toEqual([view.type === "page" ? 200 : 403, "private, no-store"]);
    check(await response.text(), view);
  }
}, timeFor(places.length));

it("an address that no page has gets the status 404, and the page for it in the language of the address", async () => {
  for (const address of [defaultLocale, ...locales].map((locale) => `${localePath(locale)}no-such-page/`)) {
    const response = await answerTo(address);
    expect(response.status, address).toBe(404);
    check(await response.text(), notFoundView(structure, address));
  }
}, timeFor(locales.length));
