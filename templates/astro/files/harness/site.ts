import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { preview } from "astro";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath } from "./pages.ts";

/** What a build writes. */
export const buildFolders = ["dist"];

export async function startSite(): Promise<Site> {
  const host = "127.0.0.1";
  const port = await freePort(host);
  await preview({
    logLevel: "error",
    server: { host, port, open: false },
    integrations: [{ name: "base-path", hooks: { "astro:config:done": ({ config }) => refuseBasePath(config.base) } }],
  });
  // A build with an adapter keeps the pages apart from the code of the server.
  return { origin: `http://${host}:${port}`, pages: pagesIn(existsSync("dist/client") ? "dist/client" : "dist") };
}

/** Asked for beforehand: with an adapter, the preview server does not say which port it took for 0. */
async function freePort(host: string): Promise<number> {
  const server = createServer().listen(0, host);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}
