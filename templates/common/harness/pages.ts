import { globSync } from "node:fs";

/** The addresses of the HTML files in a folder: "en/index.html" is "/en/", "about.html" is "/about". */
export function pagesIn(folder: string): string[] {
  return globSync("**/*.html", { cwd: folder })
    .map((file) => file.replaceAll("\\", "/"))
    // The page for unknown addresses has no address of its own; links.ts asks for one of those.
    .filter((file) => file !== "404.html")
    .map((file) => encodeURI(`/${file.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "")}`))
    .sort();
}
