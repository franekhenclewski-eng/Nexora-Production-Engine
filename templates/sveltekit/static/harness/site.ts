import { resolveConfig } from "vite";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath, serveFolder } from "./pages.ts";

/** What a build writes. */
export const buildFolders = ["build", ".svelte-kit/output"];

/** Serves the files that go to the host. `npm run preview` does not: it asks SvelteKit for every address without a page. */
export async function startSite(): Promise<Site> {
  // The last two are those of a build. Not "build" itself: where addresses are relative, its base is "./", whatever the path is.
  refuseBasePath((await resolveConfig({}, "serve", "production", "production")).base);
  return { origin: await serveFolder("build"), pages: pagesIn("build") };
}
