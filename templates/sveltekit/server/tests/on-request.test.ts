import { afterEach, expect, it, type Mock, vi } from "vitest";
import { params } from "../src/params.ts";
import { load as loadLayout } from "../src/routes/+layout.server.ts";
import { load, prerender } from "../src/routes/[...path=onRequest]/+page.server.ts";
import { TRIAL } from "../src/structure/access.ts";
import { isMadeOnRequest, partsOf, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { type View, viewFor, viewOf } from "../src/structure/view.ts";

/** What the server has read when it started. */
const env = vi.hoisted((): Record<string, string | undefined> => ({ OPEN_CLOSED_PAGES: undefined }));
vi.mock("$app/env/private", () => env);
afterEach(() => void (env[TRIAL.variable] = undefined));

const requested = placesOf(structure).filter(({ page }) => isMadeOnRequest(structure, page));
const dataFor = (address: string): { view: View } => loadLayout({ url: new URL(`https://example.com${address}`) } as Parameters<typeof loadLayout>[0]);
/** What the route does with a request that src/params.ts has let through. */
async function ask(address: string): Promise<{ view: View; setHeaders: Mock }> {
  const { view } = dataFor(address);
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

const spellings = (address: string): string[] => [address, address.replace(/[a-z]/g, (letter) => `%${letter.charCodeAt(0).toString(16)}`)];

it("such a page is closed where it is not for everybody, also where letters of its address are encoded: the frame says so, and the request fails with the status 403", async () => {
  for (const place of requested.filter(({ page }) => page.access !== "public")) {
    for (const trial of [undefined, "", "true"]) {
      env[TRIAL.variable] = trial;
      for (const spelling of spellings(place.address)) {
        expect(dataFor(spelling).view, spelling).toEqual(viewFor(structure, place, trial));
        expect(dataFor(spelling).view.type).toBe("closed");
        await expect(ask(spelling), spelling).rejects.toMatchObject({ status: 403 });
      }
    }
  }
});

it.each([
  ["without the variable, each one that is for everybody", undefined, requested.filter(({ page }) => page.access === "public")],
  ["on the computer of a developer who asks for it, every one", TRIAL.value, requested],
])("such a page is shown at its address, and no cache keeps it: %s", async (_, trial, shown) => {
  env[TRIAL.variable] = trial;
  for (const place of shown) {
    for (const spelling of spellings(place.address)) {
      const { view, setHeaders } = await ask(spelling);
      expect(view, spelling).toEqual(viewOf(structure, place));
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
