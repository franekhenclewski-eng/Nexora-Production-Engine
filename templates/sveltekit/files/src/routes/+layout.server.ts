import * as env from "$app/env/private";
import { TRIAL } from "../structure/access.ts";
import { placesOf, requestedAddress } from "../structure/addresses.ts";
import { structure } from "../structure/pages.ts";
import { notFoundView, viewFor } from "../structure/view.ts";
import type { LayoutServerLoad } from "./$types";

/**
 * Everything that a page shows, also the one for an address that no page has, or in place of a page that is closed: viewFor decides whether
 * a page may be shown, also when a link of the site asks for its data alone. Stands here and not in +layout.svelte, because that also
 * runs in the browser, which would write other names of the languages.
 */
export const load = (({ url }) => {
  // Read by its name, because a site without such pages does not have it in src/env.ts.
  const trial = (env as Readonly<Record<string, unknown>>)[TRIAL.variable];
  const asked = requestedAddress(url.pathname);
  const place = placesOf(structure).find(({ address }) => address === asked);
  return { view: place ? viewFor(structure, place, trial) : notFoundView(structure, asked) };
}) satisfies LayoutServerLoad;
