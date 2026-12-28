/**
 * Two sites that search engines may not list at all, each built once in a clone of a project. With a server it is the site of a
 * wedding: one page, closed to everybody but the guests, so the server makes the start page for each request. No example brief has
 * a closed start page in every framework. Without a server nobody can be kept out, so there it is a site that is only not to be found.
 * The closed site is looked at three times: opened by the variable for trials, as every visitor finds it, and without its guard.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
 * Takes the guard out of the place where the view is made. In Next.js the status comes from somewhere else, so there a check that
 * looks at nothing but the status would not see it.
 */
export function plantOpen(project: string): void {
  const file = join(project, "src/structure/view.ts");
  const [text, guard] = [readFileSync(file, "utf8"), "mayBeShown(place.page, trial) ?"];
  if (text.split(guard).length !== 2) throw new Error(`The view has not one ${guard}: the planted defect has no place in it`);
  writeFileSync(file, text.replace(guard, "(mayBeShown(place.page, trial) || true) ?"));
}

/**
 * Code for `node --input-type=module --eval` in the folder of the built project: its last line is what the check "pages" finds, and
 * the list of what is wrong, as JSON. On the way from the public sign-in to the start page a link of the site is used, not the address.
 */
export const runClosed = (runtime: string): string => `
import { readFileSync, writeFileSync } from "node:fs";
import { checkLinks } from "./harness/links.ts";
import { checkPlanned, closedIn, readExpected, startsOf } from "./harness/planned.ts";
import { launch } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
import { TRIAL } from "./src/structure/access.ts";
process.env[TRIAL.variable] = TRIAL.value;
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
  // What the check "pages" would ask of a server that opens nothing (harness/closed.ts).
  writeFileSync(".harness/closed.json", JSON.stringify({ asked: closedIn(expected, found) }));
  const marks = await tab.locator("meta[name=robots]").evaluateAll((all) => all.map(({ content }) => content).join());
  if (marks !== "noindex") wrong.push("the start page says to search engines, after a link: " + marks);
}
console.log(JSON.stringify({ found, wrong }));
process.exit();`;

/**
 * Code of the same kind, for the closed site as every visitor finds it: its last line is the list of what is wrong. No way of the
 * frameworks to ask for a page may show a part of the closed one: its address in other spellings, the data that a link asks for in place
 * of a page, and the click itself. The variable has a value here, but not the one that opens the pages.
 */
export const RUN_SHUT = `
import { readFileSync } from "node:fs";
import { readExpected } from "./harness/planned.ts";
import { launch } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
import { TRIAL } from "./src/structure/access.ts";
process.env[TRIAL.variable] = "true";
const { origin } = await startSite();
const wrong = [];
const SECRET = ${JSON.stringify(CONFIDENTIAL)};
const ask = async (address, init = {}) => {
  const response = await fetch(origin + address, { redirect: "manual", ...init });
  const text = await response.text();
  if (text.includes(SECRET)) wrong.push([init.method ?? "GET", address, JSON.stringify(init.headers ?? {}), "shows a part of the closed page"].join(" "));
  return { status: response.status, cache: response.headers.get("cache-control") ?? "", text };
};
for (const [address, words] of [["/", "not open yet"], ["/pl/", "nie jest jeszcze otwarta"], ["/%70l/", "nie jest jeszcze otwarta"], ["/?x=1", "not open yet"]]) {
  for (const method of ["GET", "HEAD"]) {
    const { status, cache, text } = await ask(address, { method });
    if (status !== 403) wrong.push(method + " " + address + " is answered with the status " + status + ", not 403");
    if (!cache.includes("no-store")) wrong.push(method + " " + address + " may be kept: " + cache);
    if (method === "GET" && !text.includes(words)) wrong.push(address + " does not say that it is not open yet");
  }
}
// The data of a page without its document, as Next.js and SvelteKit ask for it, and addresses that a proxy or a route may miss.
const RSC = [{ RSC: "1" }, { RSC: "1", "Next-Router-Prefetch": "1" }, { RSC: "1", "Next-Router-Prefetch": "1", "Next-Router-Segment-Prefetch": "/_tree" }, { "x-middleware-subrequest": "src/proxy:src/proxy:src/proxy:src/proxy:src/proxy" }];
for (const address of ["/", "/pl/", "/%70l/", "/pl", "//pl/", "/pl//", "/PL/", "/on-request/", "/on-request/pl/", "/index/", "/index.html", "/pl/index.html", "/pl.html"]) for (const headers of [{}, ...RSC]) await ask(address, { headers });
for (const address of ["/__data.json", "/pl/__data.json", "/%70l/__data.json", "/pl/__data.json?x-sveltekit-invalidated=11", "/index.rsc", "/pl.rsc", "/pl/index.rsc", "/pl.txt", "/pl.segments/_tree.segment.rsc", "/_next/data/x/pl.json"]) await ask(address);
for (const method of ["POST", "PUT", "OPTIONS"]) await ask("/pl/", { method });
const open = readExpected(readFileSync(${JSON.stringify(METADATA_FILE)}, "utf8")).pages.filter(({ access }) => access === "public").flatMap(({ versions }) => versions.map(({ address }) => address));
if (open.length === 0) wrong.push("the site has no page for everybody");
for (const address of open) {
  const { status } = await ask(address);
  if (status !== 200) wrong.push(address + " is for everybody, but answered with the status " + status);
}
const tab = await (await launch()).newPage();
tab.on("pageerror", (error) => wrong.push(String(error)));
tab.on("response", async (response) => {
  if ((await response.text().catch(() => "")).includes(SECRET)) wrong.push("the browser gets a part of the closed page from " + response.url());
});
await tab.goto(origin + "/sign-in/");
await tab.locator("header a", { hasText: "Maja & Tom" }).click();
await tab.locator("h1", { hasText: "This page is not open yet" }).waitFor({ timeout: 10_000 }).catch(() => wrong.push("a link to the closed start page does not lead to the page that says so"));
// Next.js adds a mark of its own to an answer with such a status.
const seen = await tab.evaluate(() => [document.title, ...new Set([...document.querySelectorAll("meta[name=robots]")].map(({ content }) => content))].join(" | "));
if (seen !== "This page is not open yet – Maja & Tom | noindex") wrong.push("after a link the head of the closed page says: " + seen);
if ((await tab.content()).includes(SECRET)) wrong.push("the browser shows a part of the closed page");
console.log(JSON.stringify(wrong));
process.exit();`;
