import { once } from "node:events";
import { createReadStream, globSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import { pipeline } from "node:stream";

/** The addresses at which every host serves the HTML files of a folder: "en/index.html" is "/en/", "a.html" is "/a.html". */
export function pagesIn(folder: string): string[] {
  return globSync("**/*.html", { cwd: folder })
    .map((file) => file.replaceAll("\\", "/"))
    // The page for unknown addresses has no address of its own; links.ts asks for one of those.
    .filter((file) => file !== "404.html")
    .map((file) => encodeURI(`/${file.replace(/(^|\/)index\.html$/, "$1")}`).replace(/[?#]/g, encodeURIComponent))
    .sort();
}

/** For startSite: explains why a site under a base path cannot be checked, instead of a list of missing pages. */
export function refuseBasePath(base: string | undefined): void {
  if (!base || base === "/") return;
  throw new Error(`The site has the base path "${base}". This project does not support one: its links and its harness expect "/".`);
}

/** What a browser or the harness cannot tell from the content. */
const contentTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
};

/**
 * For a site without a server of its own: serves its files as most hosts do, and returns the origin. "/a/" is a/index.html;
 * "/a" is a.html, or leads to "/a/"; an address without a file gets 404.html.
 */
export async function serveFolder(folder: string): Promise<string> {
  const server = createServer(({ url = "/" }, response) => {
    const [address = ""] = url.split("?", 1);
    // No ".." leads out of the folder.
    const path = join(folder, join("/", decode(address)));
    const file = (address.endsWith("/") ? [join(path, "index.html")] : [path, `${path}.html`]).find(isFile);
    if (!file && isFile(join(path, "index.html"))) {
      // From the last part alone: the whole address, such as "//en", could name another host.
      response.writeHead(308, { location: `./${address.split("/").at(-1)}/` }).end();
      return;
    }
    const shown = file ?? join(folder, "404.html");
    response.writeHead(file ? 200 : 404, { "content-type": contentTypes[extname(shown)] ?? "application/octet-stream" });
    if (isFile(shown)) pipeline(createReadStream(shown), response, () => {});
    else response.end();
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    // Also for an address that is no name of a file, such as one that is too long.
    return false;
  }
}

/** Undoes percent-encoding, where it is right. */
export function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
