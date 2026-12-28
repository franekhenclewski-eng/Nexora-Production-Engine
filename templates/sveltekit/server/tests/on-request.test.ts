import { expect, it, type Mock, vi } from "vitest";
import { params } from "../src/params.ts";
import { load as loadLayout } from "../src/routes/+layout.server.ts";
import { load, prerender } from "../src/routes/[...path=onRequest]/+page.server.ts";
import { isMadeOnRequest, partsOf, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import type { View } from "../src/structure/view.ts";

const requested = placesOf(structure).filter(({ page }) => isMadeOnRequest(structure, page));
/** What the route does with a request that src/params.ts has let through. */
async function ask(address: string): Promise<{ view: View; setHeaders: Mock }> {
  const { view } = loadLayout({ url: new URL(`https://example.com${address}`) } as Parameters<typeof loadLayout>[0]);
  const setHeaders = vi.fn();
  await load({ parent: () => Promise.resolve({ view }), setHeaders } as unknown as Parameters<typeof load>[0]);
  return { view, setHeaders };
}

it("the server makes for each request exactly the pages that are not the same for everybody", () => {
  const accepts = (address: string) => !("issues" in params.onRequest["~standard"].validate(partsOf(address).join("/")));
  for (const { page, address } of placesOf(structure)) expect(accepts(address), address).toBe(isMadeOnRequest(structure, page));
  expect(accepts("/no-such-page/")).toBe(false);
  expect(prerender).toBe(false);
});

it("such a page is shown at its address, also where letters of it are encoded, and no cache keeps it", async () => {
  for (const { page, address } of requested) {
    for (const spelling of [address, address.replace(/[a-z]/g, (letter) => `%${letter.charCodeAt(0).toString(16)}`)]) {
      const { view, setHeaders } = await ask(spelling);
      expect(view, spelling).toMatchObject({ type: "page", blocks: page.blocks.map(({ id }) => ({ id })) });
      expect(setHeaders).toHaveBeenCalledWith({ "cache-control": "private, no-store" });
    }
  }
});

it("an address that src/params.ts lets through and no page has gets the status 404", async () => {
  for (const { address } of requested) {
    for (const spelling of [`${address}/`, `/${address}`, address.replace(/(?<=.)\/(?=.)/, "//"), `/${partsOf(address).join("%2F")}/`].filter((other) => other !== address)) {
      await expect(ask(spelling), spelling).rejects.toMatchObject({ status: 404 });
    }
  }
});
