import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Plugin, preview, resolveConfig } from "vite";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath } from "./pages.ts";

const folder = "build";

/** What a build writes. */
export const buildFolders = [folder, ".svelte-kit/output"];

/** What hosts of static sites do for an address without a file: add the slash of a folder, or show 404.html. */
const hostRules: Plugin = {
  name: "host-rules",
  configurePreviewServer: ({ middlewares }) => () => {
    middlewares.use((request, response, next) => {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      const found = statSync(join(folder, decode(pathname)), { throwIfNoEntry: false });
      // Vite has added index.html or .html by now, where there is such a file.
      if (found?.isFile()) next();
      else if (found && !pathname.endsWith("/")) response.writeHead(308, { location: `${pathname}/` }).end();
      else response.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(readFileSync(join(folder, "404.html")));
    });
  },
};

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    // Wrongly encoded, so no file has this name.
    return path;
  }
}

/** Serves the files that go to the host. `npm run preview` does not: it asks SvelteKit for every address without a page. */
export async function startSite(): Promise<Site> {
  refuseBasePath((await resolveConfig({}, "serve")).base);
  const server = await preview({
    configFile: false,
    appType: "mpa",
    logLevel: "error",
    build: { outDir: folder },
    preview: { host: "127.0.0.1", port: 0, open: false },
    plugins: [hostRules],
  });
  const address = server.resolvedUrls?.local[0];
  if (address === undefined) throw new Error("The preview server did not say where it listens.");
  return { origin: new URL(address).origin, pages: pagesIn(folder) };
}
