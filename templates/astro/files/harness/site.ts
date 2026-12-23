import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { preview } from "astro";
import config from "../astro.config.ts";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath, serveFolder } from "./pages.ts";

/** What a build writes. */
export const buildFolders = ["dist"];

export async function startSite(): Promise<Site> {
  refuseBasePath(config.base);
  // A build with an adapter keeps the pages apart from the code of the server. Without one, dist/client is a page of the site.
  if (!config.adapter || !existsSync("dist/client")) return { origin: await serveFolder("dist"), pages: pagesIn("dist") };
  const host = "127.0.0.1";
  const port = await freePort(host);
  await preview({ logLevel: "error", server: { host, port, open: false } });
  return { origin: `http://${host}:${port}`, pages: pagesIn("dist/client") };
}

/** Asked for beforehand: the preview server of an adapter does not say which port it took for 0. */
async function freePort(host: string): Promise<number> {
  const server = createServer().listen(0, host);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}
