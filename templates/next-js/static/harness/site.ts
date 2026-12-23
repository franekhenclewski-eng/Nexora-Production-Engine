import { once } from "node:events";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath } from "./pages.ts";

/** What a build writes. */
export const buildFolders = [".next", "out"];

const contentTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
};

/**
 * Serves the build as the simplest file host does: an address that ends in "/" gets its index.html, an unknown one the
 * 404 page, and nothing else is guessed. The .txt files are what next/link asks for.
 */
export async function startSite(): Promise<Site> {
  refuseBasePath((JSON.parse(readFileSync(".next/routes-manifest.json", "utf8")) as { basePath: string }).basePath);
  const server = createServer(async ({ url = "/" }, response) => {
    const file = fileFor(url);
    const body = await readFile(file).catch(() => undefined);
    if (body) response.writeHead(200, { "content-type": contentTypes[extname(file)] ?? "application/octet-stream" }).end(body);
    else response.writeHead(404, { "content-type": "text/html" }).end(await readFile("out/404.html").catch(() => "404"));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, pages: pagesIn("out") };
}

/** The file that an address stands for; no ".." leads out of the folder. Empty when the address is malformed. */
function fileFor(address: string): string {
  try {
    const path = decodeURIComponent(address.split("?", 1)[0] ?? "");
    return join("out", join("/", path), path.endsWith("/") ? "index.html" : "");
  } catch {
    return "";
  }
}
