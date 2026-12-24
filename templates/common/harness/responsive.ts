import { setTimeout as sleep } from "node:timers/promises";
import { type Browser, type BrowserContext, chromium, type LaunchOptions, type Page } from "playwright-core";

/** The breakpoints that every page has to fit, in CSS pixels. */
const WIDTHS = [360, 768, 1024, 1440];

interface Measurement {
  missing: string[];
  excess: number;
  elements: string[];
  hidden: boolean;
}

/** Opens every page at every width. Returns a line for each one that is wider than the window, or lacks what a page declares. */
export async function checkPages(origin: string, pages: readonly string[]): Promise<string[]> {
  const browser = await launch();
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    // Only the site itself: the result must not depend on another server.
    await context.route((url) => url.origin !== origin, (route) => route.abort());
    // A set, because what a page lacks is the same at every width.
    const problems = new Set<string>();
    for (const page of pages) {
      try {
        for (const width of WIDTHS) {
          const { missing, excess, elements, hidden } = await measureAt(context, origin + page, width);
          for (const what of missing) problems.add(`${page}: ${what}`);
          const which = elements.join(", ") || "the body";
          if (excess > 0) problems.add(`${page} at ${width} px: ${excess} px too wide (${which})${hidden ? HIDDEN : ""}`);
        }
      } catch (error) {
        problems.add(`${page}: could not be measured (${String(error).split("\n")[0]})`);
      }
    }
    return [...problems];
  } finally {
    await browser.close();
  }
}

/** Opens the page in a tab of its own: in the same one, a page that is still on its way to another would stop the next goto(). */
async function measureAt(context: BrowserContext, url: string, width: number): Promise<Measurement> {
  const tab = await context.newPage();
  try {
    await tab.setViewportSize({ width, height: 900 });
    await openPage(tab, url);
    return await askPage(tab, () => tab.evaluate(measure));
  } finally {
    await tab.close();
  }
}

/** The page for unknown addresses, with the status 404, is a page of the site, too. Any other error is none. */
export async function openPage(tab: Page, url: string): Promise<void> {
  const status = (await tab.goto(url))?.status() ?? 200;
  if (status >= 400 && status !== 404) throw new Error(`status ${status}`);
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

/** Unlike goto(), evaluate() has no limit of its own: a page can compute, or wait for a font, without end. */
async function tooLong(): Promise<never> {
  await sleep(30_000, undefined, { ref: false });
  throw new Error("no answer within 30 s; does its code compute, or a font load, without end?");
}

const HIDDEN =
  ". overflow-x on <html> or <body> hides this, and with it whatever else is too wide. Put an element that may stand outside " +
  "the window into a container of its own with position: relative and overflow-x: clip";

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

/** Runs in the page: what it lacks, how much wider than the window it is, and the first elements that stick out. */
async function measure(): Promise<Measurement> {
  await document.fonts.ready;
  const root = document.documentElement;
  const { scrollWidth, clientWidth } = root;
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
    return toLeft ? left < 0 : right > clientWidth;
  };
  const culprits = new Set<Element>();
  // Texts too: a long word stands out of a paragraph that is itself no wider than the window.
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    const element = node instanceof Element ? node : node.parentElement;
    if (element && sticksOut(node) && !isContained(node)) culprits.add(element);
  }
  const elements = [...culprits]
    .slice(0, 3)
    .map((element) => `<${element.tagName.toLowerCase()} class="${element.getAttribute("class") ?? ""}">`);
  const hidden = [root, document.body].some((element) => /hidden|clip/.test(overflow(element)));
  // With an overflow on both, the body cuts off what is too wide before the root can count it. The page is loaded again for
  // the next width.
  if (overflow(root) !== "visible") {
    // In a flexible <html>, a body without an overflow would grow with what scrolls inside it.
    if (getComputedStyle(document.body).minWidth === "auto") document.body.style.setProperty("min-width", "0", "important");
    document.body.style.setProperty("overflow", "visible", "important");
  }
  return { missing, excess: Math.max(scrollWidth, root.scrollWidth) - clientWidth, elements, hidden };
}
