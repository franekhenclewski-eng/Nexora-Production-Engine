import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import type { BrowserContext, Page } from "playwright-core";

const FOLDER = ".harness/catalogue";
/** The start of its addresses. No page of the site has one: the browser alone answers it. */
const ADDRESS = "/.catalogue/";

/**
 * Every component in every look, once per language, as tests/components.test.ts has written it. The browser gets it as the
 * start page with another content: in the styles of the build, without the scripts, and never as a part of the build.
 * Returns the addresses.
 */
export async function serveCatalogue(context: BrowserContext, origin: string): Promise<string[]> {
  const files = globSync(`${FOLDER}/*.html`).sort();
  if (files.length === 0) throw new Error(`There is no ${FOLDER}/<language>.html; the test tests/components.test.ts writes it.`);
  const response = await context.request.get(`${origin}/`);
  const frame = (await response.text()).replace(/<script\b.*?<\/script>/gis, "");
  const [, head, body] = /(<head\b.*<\/head>).*?(<body\b[^>]*>)/is.exec(frame) ?? [];
  // Without its styles the catalogue would fit every width, and say nothing.
  if (!head || !body) throw new Error("The start page has no <head> and <body> to show the catalogue of the components in.");
  return Promise.all(
    files.map(async (file) => {
      const html = readFileSync(file, "utf8").replace("<body>", () => head + body);
      const address = ADDRESS + basename(file, ".html");
      await context.route(origin + address, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>${html}` }));
      return address;
    }),
  );
}

/** Keeps a picture when this is the catalogue. For people: whoever has to approve the design sees it there. */
export async function photograph(tab: Page, url: string, width: number): Promise<void> {
  const { pathname } = new URL(url);
  if (pathname.startsWith(ADDRESS)) await tab.screenshot({ path: `${FOLDER}/${pathname.slice(ADDRESS.length)}-${width}.png`, fullPage: true });
}
