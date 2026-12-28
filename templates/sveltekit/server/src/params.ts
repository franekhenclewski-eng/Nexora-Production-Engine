import { defineParams } from "@sveltejs/kit/params";
import { addressFrom, isMadeOnRequest, partsOf, placesOf } from "./structure/addresses.ts";
import { structure } from "./structure/pages.ts";

const requested = new Set(placesOf(structure).filter(({ page }) => isMadeOnRequest(structure, page)).map(({ address }) => address));

export const params = defineParams({
  /** The address of a page that the server makes for each request. */
  onRequest: (path) => (requested.has(addressFrom(partsOf(path))) ? path : undefined),
});
