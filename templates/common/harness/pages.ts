import { globSync } from "node:fs";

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
