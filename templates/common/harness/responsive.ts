import { type Browser, chromium, type LaunchOptions } from "playwright-core";

/** The breakpoints that every page has to fit, in CSS pixels. */
const WIDTHS = [360, 768, 1024, 1440];

/** Opens every page at every width and returns a line for each one that is wider than the window. */
export async function checkOverflow(origin: string, pages: readonly string[]): Promise<string[]> {
  const browser = await launch();
  try {
    const tab = await browser.newPage({ serviceWorkers: "block" });
    // Only the site itself: the result must not depend on another server.
    await tab.route((url) => url.origin !== origin, (route) => route.abort());
    const problems: string[] = [];
    for (const page of pages) {
      for (const width of WIDTHS) {
        await tab.setViewportSize({ width, height: 900 });
        await tab.goto(origin + page);
        const { excess, elements } = await tab.evaluate(measure);
        if (excess > 0) problems.push(`${page} at ${width} px: ${excess} px too wide (${elements.join(", ") || "the body"})`);
      }
    }
    return problems;
  } finally {
    await browser.close();
  }
}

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

/** Runs in the page: how much wider than the window it is, and the first elements that stick out. */
async function measure(): Promise<{ excess: number; elements: string[] }> {
  await document.fonts.ready;
  const { scrollWidth, clientWidth } = document.documentElement;
  // A page written from right to left grows to the left.
  const toLeft = getComputedStyle(document.documentElement).direction === "rtl";
  const elements = [...document.body.querySelectorAll("*")]
    .filter((element) => {
      const { left, right } = element.getBoundingClientRect();
      return toLeft ? left < 0 : right > clientWidth;
    })
    .slice(0, 3)
    .map((element) => `<${element.tagName.toLowerCase()} class="${element.getAttribute("class") ?? ""}">`);
  return { excess: scrollWidth - clientWidth, elements };
}
