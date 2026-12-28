/**
 * Tries the way up to the start page in a browser, on a site with a page below another one and one below that. No example brief has
 * such pages yet, so the site is one of its own. Its second language is Arabic, for which there are neither titles nor words: the
 * page runs from right to left, and all that it says is English.
 */
import type { ProjectBrief } from "../../src/brief/schema.js";
import { renderScaffold } from "../../src/generator/render.js";
import { SCAFFOLDS } from "../../src/generator/scaffold.js";
import { STRUCTURE_FILE } from "../../src/generator/structure.js";
import { buildPlan } from "../../src/plan/build.js";

/** The studio is made up. */
const brief = (framework: string, runtime: string): ProjectBrief => ({
  project: { name: "Brackenfold Studio", purpose: "Present the studio", locales: ["en", "ar"] },
  goals: { primaryOutcome: "More enquiries" },
  audience: { primary: "Local clients" },
  features: ["Services", "Prices", "FAQ", "Contact form", ...(runtime === "server" ? ["Online payments with Stripe"] : [])],
  constraints: { preferredStack: framework, hosting: runtime === "server" ? "VPS" : "GitHub Pages" },
});
/** Which page lies below which. */
const PARENTS: Readonly<Record<string, string>> = { prices: "services", faq: "prices" };

/** The two files that make the pages of a project those of this site. */
export function trailSite(framework: string, runtime: string): Record<string, string> {
  const scaffold = SCAFFOLDS.find(({ id }) => id === framework);
  if (scaffold === undefined) throw new Error(`There is no scaffold ${framework}`);
  const plan = buildPlan(brief(scaffold.name, runtime));
  if (plan.readiness === "blocked" || plan.stack.frameworkId !== framework || plan.stack.runtime !== runtime) throw new Error(`The site for the way up is ${plan.readiness}, ${plan.stack.frameworkId} and ${plan.stack.runtime}`);
  for (const [id, parent] of Object.entries(PARENTS)) {
    const page = plan.site.pages.find((one) => one.id === id);
    if (page === undefined || !plan.site.pages.some((one) => one.id === parent)) throw new Error(`The site has no page "${id}" or "${parent}": the way up has no place in it`);
    Object.assign(page, { parent, navigation: "none" });
  }
  return Object.fromEntries(renderScaffold(scaffold, plan).files.filter(({ path }) => ["src/site.ts", STRUCTURE_FILE].includes(path)).map(({ path, content }) => [path, String(content)]));
}

/** What a visitor finds on each page, written by hand: address, name and language of every step, and the entry that is marked in the header. */
const missing = (id: string): string => `Title missing (${id})`;
const EXPECTED = {
  "/": null,
  "/services/": null,
  "/prices/": { language: "en", direction: "ltr", steps: [["/", "Home"], ["/services/", "Services"], [null, "Prices"]], marked: "/services/" },
  "/faq/": { language: "en", direction: "ltr", steps: [["/", "Home"], ["/services/", "Services"], ["/prices/", "Prices"], [null, "FAQ"]], marked: "/services/" },
  "/ar/services/": null,
  "/ar/faq/": { language: "en", direction: "rtl", steps: [["/ar/", missing("home")], ["/ar/services/", missing("services")], ["/ar/prices/", missing("prices")], [null, missing("faq")]], marked: "/ar/services/" },
};

/** Code for `node --input-type=module --eval` in the folder of the built project: its last line is the list of what is wrong, as JSON. */
export const TRY_TRAIL = `
import { checkPages, launch } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
const EXPECTED = ${JSON.stringify(EXPECTED)};
const problems = [];
try {
  const { origin } = await startSite();
  const browser = await launch();
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1024, height: 900 }, javaScriptEnabled });
    const tab = await context.newPage();
    tab.on("pageerror", (error) => problems.push(String(error)));
    for (const [address, expected] of Object.entries(EXPECTED)) {
      const say = (problem) => problems.push(address + (javaScriptEnabled ? " with" : " without") + " scripts: " + problem);
      await tab.goto(origin + address);
      const found = await tab.evaluate(() => {
        const nav = document.querySelector("main nav");
        if (!nav) return null;
        const items = [...nav.querySelectorAll("li")];
        const places = items.map((item) => item.getBoundingClientRect().left);
        const isOnward = (one, other) => (document.documentElement.dir === "rtl" ? one > other : one < other);
        return {
          name: nav.getAttribute("aria-label"),
          language: [...new Set([nav, ...nav.querySelectorAll("a, span")].map((element) => element.closest("[lang]").lang))].join(),
          direction: getComputedStyle(nav).direction,
          texts: [...new Set([...nav.querySelectorAll("bdi")].map((text) => getComputedStyle(text).direction))].join(),
          steps: items.map((item) => [item.querySelector("a")?.getAttribute("href") ?? null, item.textContent.trim()]),
          current: items.map((item) => item.firstElementChild.getAttribute("aria-current")).join(),
          marked: [...document.querySelectorAll("header a[aria-current=true]")].map((link) => link.getAttribute("href")).join(),
          isAbove: Boolean(nav.compareDocumentPosition(document.querySelector("h1")) & Node.DOCUMENT_POSITION_FOLLOWING),
          isInOrder: places.every((place, index) => index === 0 || isOnward(places[index - 1], place)),
        };
      });
      const wanted = expected && { name: "You are here", language: expected.language, direction: expected.direction, texts: "ltr", steps: expected.steps, current: ",".repeat(expected.steps.length - 1) + "page", marked: expected.marked, isAbove: true, isInOrder: true };
      if (JSON.stringify(found) !== JSON.stringify(wanted)) say("the way up is " + JSON.stringify(found) + ", and not " + JSON.stringify(wanted));
      // Each step but the last leads to its page, also by the keyboard.
      for (const [index, [href, name]] of (expected?.steps ?? []).slice(0, -1).entries()) {
        await tab.goto(origin + address);
        await tab.locator("main nav a").nth(index).press("Enter");
        await tab.waitForURL(origin + href, { timeout: 10_000 });
        const heading = await tab.locator("h1", { hasText: index === 0 ? "Brackenfold Studio" : name }).waitFor({ timeout: 10_000 }).then(() => null, () => tab.locator("h1").first().textContent());
        if (heading !== null) say("the step " + name + " leads to a page with the heading " + heading);
      }
    }
    await context.close();
  }
  await browser.close();
  // In every view of the check, also in the one with large text.
  problems.push(...(await checkPages(origin, Object.keys(EXPECTED).filter((address) => EXPECTED[address]))));
} catch (error) {
  problems.push(String(error));
}
console.log(JSON.stringify(problems));
process.exit();`;
