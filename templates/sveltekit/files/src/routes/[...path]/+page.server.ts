import { error } from "@sveltejs/kit";
import { addressFrom, isMadeOnRequest, partsOf, placesOf } from "../../structure/addresses.ts";
import { structure } from "../../structure/pages.ts";
import type { EntryGenerator, PageServerLoad } from "./$types";

/** Every page of src/structure/pages.ts that is the same for everybody, built in advance. */
const places = placesOf(structure).filter(({ page }) => !isMadeOnRequest(structure, page));

export const entries: EntryGenerator = () => places.map(({ address }) => ({ path: partsOf(address).join("/") }));

/** What the page shows comes from +layout.server.ts, as its header and footer do. */
export const load = (({ params }) => {
  if (!places.some(({ address }) => address === addressFrom(partsOf(params.path)))) error(404);
}) satisfies PageServerLoad;
