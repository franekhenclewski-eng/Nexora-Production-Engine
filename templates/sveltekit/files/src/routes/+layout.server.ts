import { placesOf, requestedAddress } from "../structure/addresses.ts";
import { structure } from "../structure/pages.ts";
import { notFoundView, viewOf } from "../structure/view.ts";
import type { LayoutServerLoad } from "./$types";

/**
 * Everything that a page shows, also the one for an address that no page has. Stands here and not in +layout.svelte, because that
 * also runs in the browser, which would write other names of the languages.
 */
export const load = (({ url }) => {
  const asked = requestedAddress(url.pathname);
  const place = placesOf(structure).find(({ address }) => address === asked);
  return { view: place ? viewOf(structure, place) : notFoundView(structure, asked) };
}) satisfies LayoutServerLoad;
