import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Layout, { generateMetadata } from "../src/app/on-request/[[...path]]/layout.tsx";
import Page from "../src/app/on-request/[[...path]]/page.tsx";
import { defaultLocale, localePath } from "../src/locales.ts";
import { proxy } from "../src/proxy.ts";
import { locales } from "../src/site.ts";
import { TRIAL } from "../src/structure/access.ts";
import { isMadeOnRequest, partsOf, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { notFoundView, type View, viewFor } from "../src/structure/view.ts";
import { checkPage, elements, timeFor } from "./html.ts";

// Outside of a request it would stop here.
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: () => Promise.resolve() }));

const places = placesOf(structure);
const requested = places.filter(({ page }) => isMadeOnRequest(structure, page));
const statusOf = (address: string) => proxy(new NextRequest(`https://example.com${address}`)).status;
const unknown = [defaultLocale, ...locales].map((locale) => `${localePath(locale)}no-such-page/`);

async function check(address: string, view: View): Promise<void> {
  // Next.js gives the start page no parts at all.
  const params = Promise.resolve(address === "/" ? {} : { path: partsOf(address) });
  const { title, robots } = await generateMetadata({ params, children: null });
  expect([title, robots]).toEqual([view.title, view.head.noindex ? { index: false } : undefined]);
  const html = renderToStaticMarkup(await Layout({ params, children: await Page({ params, searchParams: Promise.resolve({}) }) }));
  expect(elements(html, "html")).toMatchObject([{ lang: view.locale, dir: view.dir }]);
  checkPage(html, view);
}

// The variable of a developer who looks at closed pages must not change what the tests see.
beforeEach(() => void vi.stubEnv(TRIAL.variable, ""));
afterEach(() => vi.unstubAllEnvs());

it.each([["", "are closed where they are not for everybody"], [TRIAL.value, "are all shown on the computer of a developer who asks for it"]])("the pages that are made for each request, with the variable %j, %s, with their status", async (trial) => {
  vi.stubEnv(TRIAL.variable, trial);
  for (const place of requested) {
    const view = viewFor(structure, place, trial);
    expect(view.type).toBe(place.page.access === "public" || trial !== "" ? "page" : "closed");
    await check(place.address, view);
    expect(statusOf(place.address), place.address).toBe(view.type === "page" ? 200 : 403);
  }
}, timeFor(requested.length));

describe("an address that no page has", () => {
  it("shows the page for it in the language of the address", async () => {
    for (const address of unknown) await check(address, notFoundView(structure, address));
  }, timeFor(unknown.length));

  it("shows it too where an encoded slash makes it look like that of a page", async () => {
    for (const { address } of requested) {
      const parts = partsOf(address);
      if (parts.length < 2) continue;
      const params = Promise.resolve({ path: [parts.join("/")] });
      expect((await generateMetadata({ params, children: null })).title, address).toBe(notFoundView(structure, `/${parts.join("%2F")}/`).title);
    }
  });

  it("gets the status 404, and that of a page does not, also where letters of it are encoded", () => {
    expect(unknown.map(statusOf)).toEqual(unknown.map(() => 404));
    const encoded = (address: string) => address.replace(/[a-z0-9]/g, (letter) => `%${letter.charCodeAt(0).toString(16)}`);
    for (const { page, address } of places) expect([address, encoded(address)].map(statusOf), address).toEqual(page.access === "public" ? [200, 200] : [403, 403]);
    expect(["/%E0%A4%A/", ...places.map(({ address }) => address.replace(/(?<=.)\/(?=.)/, "%2F")).filter((address) => address.includes("%"))].filter((address) => statusOf(address) !== 404)).toEqual([]);
  });
});
