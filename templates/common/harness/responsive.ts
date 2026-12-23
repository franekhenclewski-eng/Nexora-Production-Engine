import { type Browser, chromium, type LaunchOptions } from "playwright-core";

/** The breakpoints that every page has to fit, in CSS pixels. */
const WIDTHS = [360, 768, 1024, 1440];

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
      // A tab of its own: one that has failed to open a page disturbs the next page.
      const tab = await context.newPage();
      try {
        for (const width of WIDTHS) {
          await tab.setViewportSize({ width, height: 900 });
          await tab.goto(origin + page);
          const { missing, excess, elements, hidden } = await tab.evaluate(measure);
          for (const what of missing) problems.add(`${page}: ${what}`);
          const which = elements.join(", ") || "the body";
          if (excess > 0) problems.add(`${page} at ${width} px: ${excess} px too wide (${which})${hidden ? HIDDEN : ""}`);
        }
      } catch (error) {
        problems.add(`${page}: could not be measured (${String(error).split("\n")[0]})`);
      }
      await tab.close();
    }
    return [...problems];
  } finally {
    await browser.close();
  }
}

const HIDDEN =
  ". overflow-x on <html> or <body> hides this, and with it whatever else is too wide. Put an element that may stand outside " +
  "the window into a container of its own with position: relative and overflow-x: clip";

/** The browser of HARNESS_BROWSER; without it Playwright's own, then an installed Chrome or Edge. */
async function launch(): Promise<Browser> {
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
  throw new Error(`No browser to measure the pages with. Run "npm run harness:browser", or set HARNESS_BROWSER to the program file of a Chromium.\n${reasons.join("\n")}`);
}

/** Runs in the page: what it lacks, how much wider than the window it is, and the first elements that stick out. */
async function measure(): Promise<{ missing: string[]; excess: number; elements: string[]; hidden: boolean }> {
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
  /** Something below the body scrolls or cuts it off, so it does not make the page wider. */
  const isContained = (element: Element): boolean => {
    for (let box = element.parentElement; box && box !== document.body; box = box.parentElement) {
      if (overflow(box) !== "visible") return true;
    }
    return false;
  };
  // A page written from right to left grows to the left.
  const toLeft = getComputedStyle(root).direction === "rtl";
  const elements = [...document.body.querySelectorAll("*")]
    .filter((element) => {
      const { left, right } = element.getBoundingClientRect();
      return (toLeft ? left < 0 : right > clientWidth) && !isContained(element);
    })
    .slice(0, 3)
    .map((element) => `<${element.tagName.toLowerCase()} class="${element.getAttribute("class") ?? ""}">`);
  const hidden = [root, document.body].some((element) => /hidden|clip/.test(overflow(element)));
  return { missing, excess: scrollWidth - clientWidth, elements, hidden };
}
