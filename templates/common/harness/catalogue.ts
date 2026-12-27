import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { type DefaultTreeAdapterTypes, parse } from "parse5";
import type { BrowserContext, Page } from "playwright-core";

const FOLDER = ".harness/catalogue";
/** The start of its addresses. No page of the site has one: the browser alone answers it. */
const ADDRESS = "/.catalogue/";

/** The frame of a page as it is written: its <head>, and the attributes of <html> and <body>. */
interface Frame {
  root: string;
  head: string;
  body: string;
}

/** Nothing for a page that has no <head> of its own with styles, such as one that only sends its visitors on. */
function readFrame(page: string): Frame | undefined {
  const find = (parent: DefaultTreeAdapterTypes.ParentNode | undefined, name: string): DefaultTreeAdapterTypes.Element | undefined =>
    parent?.childNodes.find((node): node is DefaultTreeAdapterTypes.Element => node.nodeName === name);
  const attributesOf = (element: DefaultTreeAdapterTypes.Element | undefined): string => {
    const tag = element?.sourceCodeLocation?.startTag;
    return element && tag ? page.slice(tag.startOffset + element.tagName.length + 1, tag.endOffset - 1) : "";
  };
  const root = find(parse(page, { sourceCodeLocationInfo: true }), "html");
  const head = find(root, "head");
  const hasStyles = head?.childNodes.some(
    (node) => node.nodeName === "style" || ("attrs" in node && node.attrs.some(({ name, value }) => name === "rel" && /(?:^|\s)stylesheet(?:\s|$)/i.test(value))),
  );
  // The parser makes a missing <head> itself, without a place.
  const place = head?.sourceCodeLocation;
  return place && hasStyles ? { root: attributesOf(root), head: page.slice(place.startOffset, place.endOffset), body: attributesOf(find(root, "body")) } : undefined;
}

/**
 * Every component in every look, once per language, as tests/components.test.ts has written it. The browser gets it as the
 * start page with another language and content: in the styles of the build, with no script allowed to run, and never as a part
 * of the build. Where the start page has no styles, the first of the other pages that has some takes its place. Returns the
 * addresses.
 */
export async function serveCatalogue(context: BrowserContext, origin: string, pages: readonly string[]): Promise<string[]> {
  const files = globSync(`${FOLDER}/*.html`).sort();
  if (files.length === 0) throw new Error(`There is no ${FOLDER}/<language>.html; the test tests/components.test.ts writes it.`);
  let frame: Frame | undefined;
  for (const page of new Set(["/", ...pages])) {
    const response = await context.request.get(origin + page);
    frame = readFrame(await response.text());
    if (frame) break;
  }
  // Without styles the catalogue would fit every width, and say nothing.
  if (!frame) throw new Error("No page has a <head> with styles to show the catalogue of the components in.");
  const { root, head, body } = frame;
  return Promise.all(
    files.map(async (file) => {
      // The first of two attributes with the same name counts: lang and dir are those of the catalogue.
      const html = readFileSync(file, "utf8").replace("><body>", () => `${root}>${head}<body${body}>`);
      const address = ADDRESS + basename(file, ".html");
      const headers = { "content-type": "text/html; charset=utf-8", "content-security-policy": "script-src 'none'" };
      await context.route(origin + address, (route) => route.fulfill({ headers, body: `<!doctype html>${html}` }));
      return address;
    }),
  );
}

/**
 * Notes each address of another server that the catalogue asks for, with the first of its pages that does. Nothing for another
 * page: that one can need a map or a film. Call it before the tab opens the page. It does not see what a style asks for only in a
 * state such as hover, which the check "design" reports, nor a script: the catalogue refuses each one before it is asked for,
 * also those of the start page. That policy does not reach into a frame with a page of the site: a script and a late picture
 * there are not noted.
 */
export function noteForeign(tab: Page, url: string, foreign: Map<string, string>): void {
  const { origin, pathname } = new URL(url);
  if (!pathname.startsWith(ADDRESS)) return;
  tab.on("request", (request) => {
    const address = request.url();
    // Playwright tells of a refused script, too.
    if (request.resourceType() === "script" || /^(?:data|blob):/.test(address) || new URL(address).origin === origin) return;
    if (!foreign.has(address)) foreign.set(address, pathname);
  });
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
async function listUnseen(): Promise<string[]> {
  // Of those with the same name the browser keeps only one open. One whose button nobody can see stays closed.
  for (const details of document.querySelectorAll("details")) {
    details.removeAttribute("name");
    if ((details.querySelector(":scope > summary") ?? details).checkVisibility()) details.open = true;
  }
  /** Shows what moves or fades as it stays. One without an end has no such state. */
  const finishAnimations = (): void => {
    for (const animation of document.getAnimations()) if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
  };
  /** A closed <details> is itself visible, but not a text that stands directly in it. */
  const isShown = (element: Element): boolean =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !element.matches("details:not([open])");
  /** Nothing may lie over a link. It gets the focus first, because the skip link shows itself only then. */
  const canBeHit = (link: HTMLElement): boolean => {
    link.focus({ preventScroll: true });
    finishAnimations();
    link.scrollIntoView({ block: "center", behavior: "instant" });
    const [line] = link.getClientRects();
    return line !== undefined && link.contains(document.elementFromPoint(line.x + line.width / 2, line.y + line.height / 2));
  };
  finishAnimations();
  const unseen: string[] = [];
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    const element = node instanceof Element ? node : node.parentElement;
    const name = node instanceof Element ? (node.matches("img, input, select, textarea") ? `<${node.localName}>` : "") : `"${(node.textContent ?? "").trim()}"`;
    if (!element || name === "" || name === '""') continue;
    // No browser draws these.
    if (element.closest("input[type=hidden], script, style, noscript, datalist, svg title, svg desc")) continue;
    // The texts of a list or a field belong to that field. A button that opens something may go when that is open without it.
    if (node !== element && element.closest("select, textarea, summary")) continue;
    // A text only for a screen reader is no link, and may stay unseen. A disabled button does not have to answer.
    const link = element.closest<HTMLElement>("a, button:enabled");
    if ((link && !canBeHit(link)) || !isShown(element)) unseen.push(name);
  }
  // What waits until a visitor comes near is asked for now. noteForeign() hears of a picture before
  // its decode() ends, and of the rest before the page has its own address again. A policy of the site can refuse that request.
  for (const lazy of document.querySelectorAll('[loading="lazy" i]')) lazy.setAttribute("loading", "eager");
  await Promise.allSettled([fetch(location.href), ...[...document.images].map((image) => image.decode())]);
  return unseen;
}
