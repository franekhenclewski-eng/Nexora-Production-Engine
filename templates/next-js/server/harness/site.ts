import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import next from "next";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath } from "./pages.ts";

/** What a build writes. */
export const buildFolders = [".next"];

/** Serves the build as `next start` does, but inside this process, and on a port that is free. */
export async function startSite(): Promise<Site> {
  refuseBasePath(readManifest<{ basePath: string }>("routes").basePath);
  // `next start` sets it too; packages that are not part of the build look at it.
  Object.assign(process.env, { NODE_ENV: "production" });
  const app = next({ dev: false });
  await app.prepare();
  const server = createServer(app.getRequestHandler()).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  // These two are error pages of Next.js itself.
  const built = Object.keys(readManifest<{ routes: object }>("prerender").routes)
    .filter((route) => route !== "/_not-found" && route !== "/_global-error")
    // In these names Next.js escapes only "/", "#", "?" and "\", and their escaped forms. Any other "%" stands for itself.
    .map((route) => route.replace(/%(?!(?:25)?(?:2f|23|3f|5c))/gi, "%25"));
  // It serves the files of public/ under their full names only.
  const files = pagesIn("public").map((page) => page.replace(/\/$/, "/index.html"));
  return { origin: `http://127.0.0.1:${port}`, pages: [...built, ...files] };
}

/** What the build has written down about itself. */
function readManifest<Content>(name: string): Content {
  return JSON.parse(readFileSync(`.next/${name}-manifest.json`, "utf8")) as Content;
}
