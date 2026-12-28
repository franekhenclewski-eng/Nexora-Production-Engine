import { error } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

/**
 * The pages that the server makes for each request, the start page too where the whole site is closed; src/params.ts says which.
 * This protects nothing: a page that is not for everybody has to check that here.
 */
export const prerender = false;

/**
 * What the page shows comes from +layout.server.ts, as its header and footer do. That also decides whether a page is there:
 * src/params.ts gets the address without its encoding and leaves out empty parts, so it lets "/en//my-account/" pass.
 */
export const load = (async ({ parent, setHeaders }) => {
  setHeaders({ "cache-control": "private, no-store" });
  if ((await parent()).view.type === "not-found") error(404);
}) satisfies PageServerLoad;
