import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import type { BrowserContext, Page } from "playwright-core";

const FOLDER = ".harness/catalogue";
/** The start of its addresses. No page of the site has one: the browser alone answers it. */
const ADDRESS = "/.catalogue/";

/**
 * Every component in every look, once per language, as tests/components.test.ts has written it. The browser gets it as the
 * start page with another content: in the styles of the build, with no script allowed to run, and never as a part of the build.
 * Returns the addresses.
 */
export async function serveCatalogue(context: BrowserContext, origin: string): Promise<string[]> {
  const files = globSync(`${FOLDER}/*.html`).sort();
  if (files.length === 0) throw new Error(`There is no ${FOLDER}/<language>.html; the test tests/components.test.ts writes it.`);
  const response = await context.request.get(`${origin}/`);
  const [, head, body] = /(<head\b.*<\/head>).*?(<body\b[^>]*>)/is.exec(await response.text()) ?? [];
  // Without its styles the catalogue would fit every width, and say nothing.
  if (!head || !body) throw new Error("The start page has no <head> and <body> to show the catalogue of the components in.");
  return Promise.all(
    files.map(async (file) => {
      const html = readFileSync(file, "utf8").replace("<body>", () => head + body);
      const address = ADDRESS + basename(file, ".html");
      const headers = { "content-type": "text/html; charset=utf-8", "content-security-policy": "script-src 'none'" };
      await context.route(origin + address, (route) => route.fulfill({ headers, body: `<!doctype html>${html}` }));
      return address;
    }),
  );
}

/** Keeps a picture when this is the catalogue. For people: whoever has to approve the design sees it there. */
export async function photograph(tab: Page, url: string, width: number, state = ""): Promise<void> {
  const { pathname } = new URL(url);
  if (pathname.startsWith(ADDRESS)) await tab.screenshot({ path: `${FOLDER}/${pathname.slice(ADDRESS.length)}-${width}${state}.png`, fullPage: true });
}

/**
 * The texts, pictures and fields of the catalogue that nobody can see, after everything was opened; none for another page.
 * Keeps a second picture when something is open.
 */
export async function findUnseen(tab: Page, url: string, width: number): Promise<string[]> {
  if (!new URL(url).pathname.startsWith(ADDRESS)) return [];
  if ((await tab.locator("details[open]").count()) > 0) await photograph(tab, url, width, "-open");
  return tab.evaluate(listUnseen);
}

/** Runs in the page. */
function listUnseen(): string[] {
  const isShown = (element: Element): boolean => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  /** The skip link shows itself only when it has the focus. A text only for a screen reader is no link, and may stay unseen. */
  const canBeHit = (link: HTMLElement): boolean => {
    link.scrollIntoView({ block: "center" });
    link.focus();
    const [line] = link.getClientRects();
    return line !== undefined && document.elementsFromPoint(line.x + line.width / 2, line.y + line.height / 2).some((element) => link.contains(element));
  };
  const unseen: string[] = [];
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    const element = node instanceof Element ? node : node.parentElement;
    const name = node instanceof Element ? (node.matches("img, input, select, textarea") ? `<${node.localName}>` : "") : `"${(node.textContent ?? "").trim()}"`;
    // The texts of a list or a field belong to that field. A button that opens something may go when that is open without it.
    if (!element || name === "" || name === '""' || (node !== element && element.closest("select, textarea, summary"))) continue;
    const link = element.closest<HTMLElement>("a, button");
    if (!isShown(element) || (link && !canBeHit(link))) unseen.push(name);
  }
  return unseen;
}
