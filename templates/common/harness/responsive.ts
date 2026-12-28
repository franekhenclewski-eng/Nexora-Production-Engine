import { setTimeout as sleep } from "node:timers/promises";
import { type Browser, type BrowserContext, chromium, type LaunchOptions, type Page } from "playwright-core";
import { findUnseen, noteForeign, photograph, serveCatalogue, type Unseen } from "./catalogue.ts";

/** The breakpoints that every page has to fit, in CSS pixels. */
const WIDTHS = [360, 768, 1024, 1440];

/** How a visitor sees a page: how wide the window is, how messages say that, and whether the text has twice its size. */
interface View {
  width: number;
  label: string;
  isLarge: boolean;
}
/** The last one is the narrowest phone with large text (WCAG 2.2, 1.4.4 and 1.4.10): the least room that a page gets. */
const VIEWS: View[] = [
  ...WIDTHS.map((width) => ({ width, label: `${width} px`, isLarge: false })),
  { width: 320, label: "320 px with text of 200 %", isLarge: true },
];

interface Measurement {
  missing: string[];
  excess: number;
  elements: string[];
  hidden: boolean;
  /** The servers that the page names as its own, in <link rel="canonical">. */
  own: string[];
}

/**
 * Opens every page in every view, and with them the catalogue of the components. Returns a line for each one that is wider
 * than the window, or lacks what a page declares, for a catalogue with something that nobody can see or that is cut off, and for
 * each address of another server that the catalogue asks for. `blocks` has the ids of the blocks that belong on each page: one that
 * the styles hide has a line, too. It says nothing about a page whose script sends its visitor to
 * another server at once: that is refused, and the browser shows a page of its own. The check "design" reports it when no page is
 * left, or when the script leads to the same page elsewhere.
 */
export async function checkPages(origin: string, pages: readonly string[], withCatalogue = false, blocks: ReadonlyMap<string, readonly string[]> = new Map()): Promise<string[]> {
  const browser = await launch();
  try {
    const context = await openContext(browser, origin);
    // A set, because what a page lacks is the same in every view.
    const problems = new Set<string>();
    const foreign = new Map<string, string>();
    // The addresses of the site itself, for all its pages. Only the catalogue is asked what it asks for (noteForeign), and it names
    // no address of its own: kept for each page apart, they would never count.
    const own = new Set<string>();
    // Without the catalogue, the pages of the site are measured all the same.
    const missCatalogue = (error: unknown): string[] => {
      problems.add(`the catalogue of the components could not be shown (${String(error).split("\n")[0]})`);
      return [];
    };
    const catalogue = withCatalogue ? await serveCatalogue(context, origin, pages).catch(missCatalogue) : [];
    for (const page of [...pages, ...catalogue]) {
      try {
        for (const view of VIEWS) {
          const { missing, excess, elements, hidden, own: named, unseen, cutOff, withoutContent } = await measureIn(view, context, origin + page, foreign, blocks.get(page) ?? []);
          for (const server of named) own.add(server);
          for (const what of missing) problems.add(`${shorter(page)}: ${what}`);
          const which = elements.join(", ") || "the body";
          if (excess > 0) problems.add(`${shorter(page)} at ${view.label}: ${excess} px too wide (${which})${hidden ? HIDDEN : ""}`);
          for (const id of withoutContent) problems.add(`${shorter(page)} at ${view.label}: the block "${id}" shows nothing, because its styles hide it`);
          if (unseen.length > 0) problems.add(`${shorter(page)} at ${view.label}: ${unseen.length} things that nobody can see, not even with the menu open (${unseen.slice(0, 3).join(", ")})`);
          if (cutOff.length > 0) problems.add(`${shorter(page)} at ${view.label}: ${cutOff.length} things that are cut off (${cutOff.slice(0, 3).join(", ")})`);
        }
      } catch (error) {
        problems.add(`${shorter(page)}: could not be measured (${String(error).split("\n")[0]})`);
      }
    }
    const asked = [...foreign].filter(([address]) => !own.has(new URL(address).origin));
    return [...problems, ...asked.map(([address, page]) => `${shorter(page)}: asks another server for ${shorter(address)}${FOREIGN}`)];
  } finally {
    await browser.close();
  }
}

/** An address may be long, as with letters that it has to encode. What is wrong stands behind it, and has to stay on the line. */
export const shorter = (address: string): string => (address.length > 100 ? `${address.slice(0, 100)}…` : address);

/**
 * Where the pages are opened: only the site itself is asked. A redirect from it to another server is followed, because Playwright
 * asks about its first address only. What a Worker of a page asks for can get through, too; the WebSockets of one and what a
 * SharedWorker asks for mostly do.
 */
export async function openContext(browser: Browser, origin: string): Promise<BrowserContext> {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  await context.routeWebSocket((url) => url.host !== new URL(origin).host, (socket) => socket.close());
  return context;
}

/** Opens the page in a tab of its own: in the same one, a page that is still on its way to another would stop the next goto(). */
async function measureIn({ width, isLarge }: View, context: BrowserContext, url: string, foreign: Map<string, string>, blocks: readonly string[]): Promise<Measurement & Unseen & { withoutContent: string[] }> {
  const tab = await context.newPage();
  noteForeign(tab, url, foreign);
  try {
    await tab.setViewportSize({ width, height: 900 });
    // As a visitor sets it in the browser: every size in rem goes by it, and the breakpoints too.
    if (isLarge) await (await context.newCDPSession(tab)).send("Page.setFontSizes", { fontSizes: { standard: 32 } });
    await openPage(tab, url);
    // With large text the catalogue is so long that its pictures would take longer than everything else.
    if (!isLarge) await photograph(tab, url, width);
    // Asked before and after measure() has opened what a visitor can open: a block may be seen only in one of the two.
    const closed = blocks.length > 0 ? await askPage(tab, () => tab.evaluate(findHidden, { ids: blocks, isToOpen: false })) : [];
    const measurement = await askPage(tab, () => tab.evaluate(measure));
    const withoutContent = closed.length > 0 ? await askPage(tab, () => tab.evaluate(findHidden, { ids: closed, isToOpen: true })) : [];
    return { ...measurement, withoutContent, ...(await askPage(tab, () => findUnseen(tab, url, isLarge ? undefined : width))) };
  } finally {
    await tab.close();
  }
}

/**
 * The page for unknown addresses, with the status 404, is a page of the site, too. Any other error is none. A page may send its
 * visitor on at once with a <meta http-equiv="refresh">, and a busy browser shows it for a moment all the same: the page behind it
 * counts. One that the browser cannot leave is what the visitor sees.
 */
export async function openPage(tab: Page, url: string): Promise<void> {
  const status = (await tab.goto(url))?.status() ?? 200;
  if (status >= 400 && status !== 404) throw new Error(`status ${status}`);
  await tab.waitForFunction(isToStay, undefined, { timeout: 10_000 }).catch(() => undefined);
}

/**
 * Runs in the page: no <meta> sends the visitor on to another page without a delay. Until the page is read, that is not known. A page
 * that only loads itself again has no other behind it, and an address such as mailto: opens none. For one on another server, which
 * openContext() blocks, the browser shows a page of its own.
 */
function isToStay(): boolean {
  const sendsOn = ({ content }: HTMLMetaElement): boolean => {
    const [, quote = "", rest = ""] = /^\s*(?=[\d.])0*(?:\.[\d.]*)?[\s;,]+(?:url\s*=\s*)?(["']?)(.*)/is.exec(content) ?? [];
    const address = (quote ? (rest.split(quote)[0] ?? "") : rest).trim();
    if (!address) return false;
    if (!URL.canParse(address, document.baseURI)) return true;
    const { protocol, origin, pathname, search } = new URL(address, document.baseURI);
    return /^https?:$/.test(protocol) && origin + pathname + search !== location.origin + location.pathname + location.search;
  };
  return document.readyState !== "loading" && ![...document.querySelectorAll<HTMLMetaElement>('meta[http-equiv="refresh" i]')].some(sendsOn);
}

/** The answer of the page to a question, such as evaluate(), within a limit of time. */
export async function askPage<Answer>(tab: Page, question: () => Promise<Answer>): Promise<Answer> {
  return Promise.race([tryToAsk(tab, question), tooLong()]);
}

/** Tries again after a failure: a page that sends its visitors on by script can be left while it answers. */
async function tryToAsk<Answer>(tab: Page, question: () => Promise<Answer>, attempts = 5): Promise<Answer> {
  try {
    // evaluate() does not wait for the page to which this one has sent its visitor: that one can still be loading.
    await tab.waitForLoadState();
    return await question();
  } catch (error) {
    if (attempts === 1 || tab.isClosed()) throw error;
    await sleep(200);
    return tryToAsk(tab, question, attempts - 1);
  }
}

/** Unlike goto(), evaluate() has no limit of its own: a page can compute, or wait for a font or picture, without end. */
async function tooLong(): Promise<never> {
  await sleep(30_000, undefined, { ref: false });
  throw new Error("no answer within 30 s; does its code compute, or a font or picture load, without end?");
}

const HIDDEN =
  ". overflow-x on <html> or <body> hides this, and with it whatever else is too wide. Put an element that may stand outside " +
  "the window into a container of its own with position: relative and overflow-x: clip";

const FOREIGN = " (no component may: keep the file in the project; src/ or tests/catalogue.ts names the address)";

/** The browser of HARNESS_BROWSER; without it Playwright's own, then an installed Chrome or Edge. */
export async function launch(): Promise<Browser> {
  const executablePath = process.env.HARNESS_BROWSER;
  const choices: LaunchOptions[] = executablePath ? [{ executablePath }] : [{}, { channel: "chrome" }, { channel: "msedge" }];
  const reasons: string[] = [];
  for (const options of choices) {
    try {
      return await chromium.launch(options);
    } catch (error) {
      reasons.push(String(error).split("\n")[0] ?? "");
    }
  }
  throw new Error(`No browser to open the pages with. Run "npm run harness:browser", or set HARNESS_BROWSER to the program file of a Chromium.\n${reasons.join("\n")}`);
}

/**
 * Runs in the page: what it lacks, how much wider than the window it is, and the first elements that stick out. It leaves
 * open what a visitor can open.
 */
async function measure(): Promise<Measurement> {
  await document.fonts.ready;
  const root = document.documentElement;
  const viewport = document.querySelector('meta[name="viewport" i]')?.getAttribute("content") ?? "";
  const fitsPhones = /(?:^|[\s,;])width\s*=\s*device-width/i.test(viewport);
  // A file without a doctype, such as the proof for a search engine that the site is yours, is no page for visitors.
  const missing = document.doctype
    ? [
        fitsPhones ? "" : 'no <meta name="viewport"> with width=device-width, so a phone shows it as wide as on a desktop',
        document.title.trim() ? "" : "no <title>, or an empty one",
        root.lang.trim() ? "" : "no language: <html> needs lang",
      ].filter(Boolean)
    : [];
  const overflow = (element: Element): string => getComputedStyle(element).overflowX;
  const position = (node: Node): string => (node instanceof HTMLElement ? getComputedStyle(node).position : "");
  /** Something below the body scrolls or cuts it off, or it stays with the window, so it does not make the page wider. */
  const isContained = (node: Node): boolean => {
    if (position(node) === "fixed") return true;
    // An absolutely placed element is cut off only by the next box that has a position, and by those around that one.
    const box = position(node) === "absolute" ? (node as HTMLElement).offsetParent : node.parentElement;
    return box !== null && box !== document.body && (overflow(box) !== "visible" || isContained(box));
  };
  // A page written from right to left grows to the left.
  const toLeft = getComputedStyle(root).direction === "rtl";
  const sticksOut = (node: Node): boolean => {
    const range = document.createRange();
    range.selectNode(node);
    const { left, right } = (node instanceof Element ? node : range).getBoundingClientRect();
    return toLeft ? left < 0 : right > root.clientWidth;
  };
  const findCulprits = (): string[] => {
    const culprits = new Set<Element>();
    // Texts too: a long word stands out of a paragraph that is itself no wider than the window.
    const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) {
      const node = nodes.currentNode;
      const element = node instanceof Element ? node : node.parentElement;
      if (element && sticksOut(node) && !isContained(node)) culprits.add(element);
    }
    return [...culprits].slice(0, 3).map((element) => `<${element.tagName.toLowerCase()} class="${element.getAttribute("class") ?? ""}">`);
  };
  const measureExcess = (): number => {
    const { scrollWidth, clientWidth } = root;
    if (overflow(root) === "visible") return scrollWidth - clientWidth;
    // With an overflow on both, the body cuts off what is too wide before the root can count it.
    const { style } = document.body;
    const { cssText } = style;
    // In a flexible <html>, a body without an overflow would grow with what scrolls inside it.
    if (getComputedStyle(document.body).minWidth === "auto") style.setProperty("min-width", "0", "important");
    style.setProperty("overflow", "visible", "important");
    const uncut = root.scrollWidth;
    style.cssText = cssText;
    return Math.max(scrollWidth, uncut) - clientWidth;
  };
  // First as it loads, which is what every visitor gets.
  let widest = { excess: measureExcess(), elements: findCulprits() };
  // Then what a visitor can open, one after the other: of those with the same name the browser keeps only one open.
  for (const details of document.querySelectorAll("details")) {
    if (!(details.querySelector(":scope > summary") ?? details).checkVisibility()) continue;
    details.open = true;
    await document.fonts.ready;
    const excess = measureExcess();
    if (excess > widest.excess) widest = { excess, elements: findCulprits() };
  }
  const hidden = [root, document.body].some((element) => /hidden|clip/.test(overflow(element)));
  const addresses = [...document.querySelectorAll<HTMLLinkElement>("link[rel=canonical]")].flatMap(({ href }) => URL.parse(href) ?? []);
  const withoutSlash = (path: string): string => path.replace(/\/$/, "");
  const own = addresses.filter(({ pathname }) => withoutSlash(pathname) === withoutSlash(location.pathname)).map(({ origin }) => origin);
  return { missing, ...widest, hidden, own };
}

/**
 * Runs in the page: the ids of the blocks of which nothing is shown, with everything open that a visitor can open, or as it stands
 * there. Only what is not drawn at all counts: a script can bring in later what is transparent or has "visibility: hidden", and no
 * rule tells that from a mistake. A block that is not there is a matter of the check "pages".
 */
function findHidden({ ids, isToOpen }: { ids: readonly string[]; isToOpen: boolean }): string[] {
  if (isToOpen) {
    for (const element of document.querySelectorAll('[hidden="until-found" i]')) element.removeAttribute("hidden");
    for (const details of document.querySelectorAll("details")) {
      // Of those with the same name the browser keeps only one open.
      details.removeAttribute("name");
      if ((details.querySelector(":scope > summary") ?? details).checkVisibility()) details.open = true;
    }
  }
  /** An element with "display: contents" has no box of its own; what stands in it is drawn all the same. */
  const isDrawn = (element: Element): boolean =>
    element.checkVisibility() || (getComputedStyle(element).display === "contents" && element.parentElement !== null && isDrawn(element.parentElement));
  /** What can show something of its own: a text, or an element with nothing in it, such as a picture or a field. */
  const isContent = (element: Element): boolean =>
    (element.childElementCount === 0 && !element.matches("br, wbr, hr")) || element.matches("select, svg, object, video, audio") || [...element.childNodes].some(({ nodeType, nodeValue }) => nodeType === Node.TEXT_NODE && nodeValue?.trim());
  return ids.filter((id) => {
    const block = document.getElementById(id);
    return block !== null && ![block, ...block.querySelectorAll("*")].some((element) => isContent(element) && isDrawn(element));
  });
}
