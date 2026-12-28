import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Layout, { generateMetadata } from "../src/app/on-request/[[...path]]/layout.tsx";
import Page from "../src/app/on-request/[[...path]]/page.tsx";
import { defaultLocale, localePath } from "../src/locales.ts";
import { proxy } from "../src/proxy.ts";
import { locales } from "../src/site.ts";
import { isMadeOnRequest, partsOf, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { notFoundView, type View, viewOf } from "../src/structure/view.ts";
import { checkPage, elements, timeFor } from "./html.ts";

// Outside of a request it would stop here.
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: () => Promise.resolve() }));

const places = placesOf(structure);
const requested = places.filter(({ page }) => isMadeOnRequest(structure, page));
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

it("the pages that are made for each request show their title, blocks and links", async () => {
  for (const place of requested) await check(place.address, viewOf(structure, place));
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
    const statusOf = (address: string) => proxy(new NextRequest(`https://example.com${address}`)).status;
    expect(unknown.map(statusOf)).toEqual(unknown.map(() => 404));
    const encoded = (address: string) => address.replace(/[a-z0-9]/g, (letter) => `%${letter.charCodeAt(0).toString(16)}`);
    expect(places.flatMap(({ address }) => [address, encoded(address)]).filter((address) => statusOf(address) !== 200)).toEqual([]);
    expect(["/%E0%A4%A/", ...places.map(({ address }) => address.replace(/(?<=.)\/(?=.)/, "%2F")).filter((address) => address.includes("%"))].filter((address) => statusOf(address) !== 404)).toEqual([]);
  });
});
