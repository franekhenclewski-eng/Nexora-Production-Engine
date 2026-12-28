/**
 * Two sites that search engines may not list at all, each built once in a clone of a project. With a server it is the site of a
 * wedding: one page, closed to everybody but the guests, so the server makes the start page for each request. No example brief has
 * a closed start page in every framework. Without a server nobody can be kept out, so there it is a site that is only not to be found.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectBrief } from "../../src/brief/schema.js";
import { METADATA_FILE } from "../../src/generator/project/root.js";
import { buildPlan } from "../../src/plan/build.js";
import type { ProjectPlan } from "../../src/types.js";

/** The couple is made up. */
const brief = (framework: string, runtime: string): ProjectBrief => ({
  project: { name: "Maja & Tom", purpose: `${runtime === "server" ? "One-page website" : "Website"} that tells the guests of our wedding everything`, locales: ["en", "pl"] },
  goals: { primaryOutcome: "Every guest knows the plan of the day" },
  audience: { primary: "Our guests" },
  features: ["Programme", "Directions", runtime === "server" ? "Password protected site" : "Not to be found by search engines"],
  constraints: { preferredStack: framework, hosting: runtime === "server" ? "VPS" : "GitHub Pages" },
});

/** The title of a part of the closed page: words that stand nowhere else, so that they can be looked for. */
export const CONFIDENTIAL = "Quokka lantern procession";

export function closedPlan(framework: string, frameworkId: string, runtime: string): ProjectPlan {
  const plan = buildPlan(brief(framework, runtime));
  const start = plan.site.pages.find(({ type }) => type === "home");
  const wanted = JSON.stringify(["ready", frameworkId, runtime, runtime === "server" ? "guests" : "public", "refused"]);
  const found = JSON.stringify([plan.readiness === "blocked" ? "blocked" : "ready", plan.stack.frameworkId, plan.stack.runtime, start?.access, plan.profile.indexing]);
  if (found !== wanted) throw new Error(`The site that is not to be listed is ${found}, and not ${wanted}`);
  if (runtime === "server") {
    const part = start?.blocks.find(({ titles }) => titles.length > 0 && titles.every(({ title }) => title !== null));
    if (part === undefined) throw new Error("No part of the closed start page has a title");
    for (const title of part.titles) title.title = CONFIDENTIAL;
  }
  return plan;
}

/** Where a build with a server writes what everybody can open, and which of these files are served as they are. */
const PUBLIC: Readonly<Record<string, readonly (readonly [folder: string, isServed: RegExp])[]>> = {
  astro: [["dist/client", /./]],
  "next-js": [[".next/static", /./], [".next/server/app", /\.(?:html|rsc|body|meta)$/]],
  sveltekit: [["build/client", /\.(?!br$|gz$)\w+$/], ["build/prerendered", /\.(?!br$|gz$)\w+$/]],
};

/** The files that everybody can open and that hold words of the closed page. */
export function openFiles(project: string, framework: string, { site }: ProjectPlan): string[] {
  const title = site.pages.find(({ access }) => access === "public")?.blocks[0]?.titles[0]?.title;
  if (typeof title !== "string") throw new Error("No public page has a part with a title");
  const files = (PUBLIC[framework] ?? []).flatMap(([folder, isServed]) => {
    if (!existsSync(join(project, folder))) throw new Error(`The build has no folder ${folder}`);
    return readdirSync(join(project, folder), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && isServed.test(entry.name)).map((entry) => join(entry.parentPath, entry.name));
  });
  const [page] = files.filter((file) => readFileSync(file, "utf8").includes(title));
  // Otherwise the search would look in the wrong place, and find nothing for that reason.
  if (page === undefined) throw new Error("No file that everybody can open holds a part of a public page");
  return files.filter((file) => readFileSync(file, "utf8").includes(CONFIDENTIAL));
}

/**
 * Code for `node --input-type=module --eval` in the folder of the built project: its last line is what the check "pages" finds, and
 * the list of what is wrong, as JSON. On the way from the public sign-in to the start page a link of the site is used, not the address.
 */
export const runClosed = (runtime: string): string => `
import { readFileSync } from "node:fs";
import { checkLinks } from "./harness/links.ts";
import { checkPlanned, readExpected, startsOf } from "./harness/planned.ts";
import { launch } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
const site = await startSite();
const expected = readExpected(readFileSync(${JSON.stringify(METADATA_FILE)}, "utf8"));
const links = await checkLinks(site, undefined, startsOf(expected));
const { found, problems } = await checkPlanned(site.origin, expected, { all: links.pages, linked: links.linked });
const wrong = [...links.problems.map(({ from, to, problem }) => from + ": " + to + " (" + problem + ")"), ...problems];
for (const { page, locale, noindex } of found.versions) if (!noindex) wrong.push(page + "@" + locale + " has no noindex");
// A robots.txt that forbids would hide the mark, and a sitemap would name what is not to be found.
for (const address of ["/robots.txt", "/sitemap.xml", "/index/", "/%69ndex/", "/on-request/"]) {
  const { status } = await fetch(site.origin + address);
  if (status !== 404) wrong.push(address + " is answered with the status " + status);
}
if (${runtime === "server"}) {
  const holds = async (address) => (await (await fetch(site.origin + address)).text()).includes(${JSON.stringify(CONFIDENTIAL)});
  for (const { address, page } of found.versions) if ((await holds(address)) !== (page === "home")) wrong.push(address + (page === "home" ? " does not show its own part" : " names a part of the closed page"));
  // Next.js by itself shows the start page at "/index/", also with letters of it encoded, and all the same with the status 404.
  for (const address of ["/no-such-page/", "/pl/no-such-page/", "/no-such-page.html", "/index/", "/%69ndex/", "/i%6Edex/", "/%69%6e%64%65%78/"]) if (await holds(address)) wrong.push(address + " names a part of the closed page");
  const tab = await (await launch()).newPage();
  tab.on("pageerror", (error) => wrong.push(String(error)));
  await tab.goto(site.origin + "/sign-in/");
  await tab.locator("header a", { hasText: "Maja & Tom" }).click();
  await tab.locator("h2", { hasText: ${JSON.stringify(CONFIDENTIAL)} }).waitFor({ timeout: 10_000 }).catch(() => wrong.push("no link leads from the sign-in to the start page"));
  const marks = await tab.locator("meta[name=robots]").evaluateAll((all) => all.map(({ content }) => content).join());
  if (marks !== "noindex") wrong.push("the start page says to search engines, after a link: " + marks);
}
console.log(JSON.stringify({ found, wrong }));
process.exit();`;
