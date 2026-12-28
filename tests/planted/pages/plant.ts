/**
 * Plants what can be missing or wrong with the pages of a site, so that the check "pages" of its harness and the comparison with the
 * plan (completenessOf) can be tried on it. Each defect has a page of its own, but the one of the contact has two, and expected.ts
 * says what has to be reported of it. Most of them are changes of data: of src/structure/pages.ts, and one of nexora.project.json too. A
 * block that nobody sees is one of the renderer or of the styles, and a public page that search engines may not list one of the view.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ProjectBrief } from "../../../src/brief/schema.js";
import { METADATA_FILE } from "../../../src/generator/project/root.js";
import { STRUCTURE_FILE } from "../../../src/generator/structure.js";

/** The site that gets the defects, as the engine plans it for this framework, with a server or without one. The studio is made up. */
export const defectsBrief = (framework: string, runtime: string): ProjectBrief => ({
  project: { name: "Brackenfold Studio", purpose: "Present the studio", locales: ["pl", "en"] },
  goals: { primaryOutcome: "More enquiries" },
  audience: { primary: "Local clients" },
  features: ["Team", "Prices", "Services", "FAQ", "History", "Partners", "Careers", "Certificates", "Portfolio", "Reviews", "Events", "Opening hours", "Contact form", "Newsletter", ...(runtime === "server" ? ["Online payments with Stripe", "Password protected client gallery"] : [])],
  constraints: { preferredStack: framework, hosting: runtime === "server" ? "VPS" : "GitHub Pages" },
});

/** What answers a page that is made at each request. Without a server there is no such page. */
const ON_REQUEST: Readonly<Record<string, string>> = {
  astro: "src/pages/[...request].astro",
  "next-js": "src/app/on-request",
  sveltekit: "src/routes/[...path=onRequest]",
};

/** What draws the blocks of a page. */
const RENDERER: Readonly<Record<string, string>> = {
  astro: "src/blocks/Content.astro",
  "next-js": "src/blocks/content.tsx",
  sveltekit: "src/lib/blocks/Content.svelte",
};
const STYLES = "src/design/design.css";
/** What says of each page whether search engines may list it. */
const VIEW = "src/structure/view.ts";
/** The page of the plan that only guests may open. A site without a server cannot have one. */
const CLOSED = "password-protected-client-gallery";

interface Block { id: string; titles: { locale: string; title: string | null }[]; form: string | null; needs: string[] }
interface Version { locale: string; path: string; title: string | null }
interface Page { id: string; navigation: string; access: string; versions: Version[]; blocks: Block[] }

/** Otherwise a defect would be missing, and the check would seem to be blind. */
function placeOf<T>(place: T | undefined, name: string): T {
  if (place === undefined) throw new Error(`The site has no ${name}: the planted defect has no place in it`);
  return place;
}
function takeOut<T>(list: T[], isMeant: (entry: T) => boolean, name: string): void {
  placeOf(list.find(isMeant), name);
  list.splice(list.findIndex(isMeant), 1);
}

/** The text of STRUCTURE_FILE with every defect that is one of data. */
export function plantInStructure(text: string): string {
  const [start, end] = [text.indexOf(" = {") + " = ".length, text.lastIndexOf(";")];
  const structure = JSON.parse(text.slice(start, end)) as { runtime: string; pages: Page[] };
  const { runtime, pages } = structure;
  const pageOf = (id: string): Page => placeOf(pages.find((page) => page.id === id), `page "${id}"`);
  const versionOf = (id: string, locale: string): Version => placeOf(pageOf(id).versions.find((version) => version.locale === locale), `version of "${id}" in "${locale}"`);
  const blockOf = (id: string, block: string): Block => placeOf(pageOf(id).blocks.find((one) => one.id === block), `block "${block}" on "${id}"`);

  takeOut(pages, ({ id }) => id === "team", 'page "team"');
  versionOf("prices", "pl").path += "-x";
  takeOut(pageOf("services").blocks, ({ id }) => id === "services", 'block "services"');
  placeOf(blockOf("contact", "contact-form").form ?? undefined, "contact form");
  blockOf("contact", "contact-form").form = null;
  placeOf(blockOf("home", "newsletter").needs[0], "newsletter with something that it needs");
  blockOf("home", "newsletter").needs = [];
  takeOut(pageOf("faq").versions, ({ locale }) => locale === "en", 'English version of "faq"');
  if (pageOf("history").navigation === "none") throw new Error('No link leads to "history" as it is: the planted defect has no place in it');
  pageOf("history").navigation = "none";
  for (const { locale } of pageOf("partners").versions) {
    const [one, other] = [versionOf("partners", locale), versionOf("certificates", locale)];
    if (one.title === null || other.title === null || one.title === other.title) throw new Error(`"partners" and "certificates" need two titles in "${locale}"`);
    [one.title, other.title] = [other.title, one.title];
  }
  const [form, contact] = [blockOf("contact", "contact-form"), blockOf("contact", "contact")];
  if (form.titles.some(({ title }, index) => title === null || title === contact.titles[index]?.title)) throw new Error('The two blocks of "contact" need two titles in each language');
  [form.titles, contact.titles] = [contact.titles, form.titles];
  takeOut(pages, ({ id }) => id === "careers", 'page "careers"');
  if (runtime === "server") {
    if (pageOf(CLOSED).access !== "guests") throw new Error(`"${CLOSED}" is not closed as it is: the planted defect has no place in it`);
    pageOf(CLOSED).access = "public";
  }
  return `${text.slice(0, start)}${JSON.stringify(structure, null, 2)}${text.slice(end)}`;
}

/** The text of METADATA_FILE without the page that the data of the site does not have, either. */
export function plantInMetadata(text: string): string {
  const metadata = JSON.parse(text) as { pages: { id: string }[] };
  takeOut(metadata.pages, ({ id }) => id === "careers", 'page "careers"');
  return `${JSON.stringify(metadata, null, 2)}\n`;
}

/** The text of the renderer with a block that is hidden and one that has nothing in it. */
function plantInRenderer(text: string): string {
  const [tag, notice] = ["data-needs={needs}>", ">{notice}</p>"];
  for (const place of [tag, notice]) if (text.split(place).length !== 2) throw new Error(`The renderer has not one ${place}: the planted defect has no place in it`);
  return text.replace(tag, `hidden={id === "portfolio"} ${tag}`).replace(notice, '>{id === "reviews" ? "" : notice}</p>');
}
/** The text of the view with a public page that is marked as not for search engines. */
function plantInView(text: string): string {
  const place = "noindex: isUnlisted(";
  if (text.split(place).length !== 2) throw new Error(`The view has not one ${place}: the planted defect has no place in it`);
  return text.replace(place, `noindex: place?.page.id === "privacy" || isUnlisted(`);
}
/** The text of the styles with a rule that hides a block. */
const plantInStyles = (text: string): string => `${text}\n#events {\n  display: none;\n}\n`;

/** Writes the defects into the sources of a project with the site of defectsBrief. They count from its next build on; the function that it returns takes them out again. */
export function plantPages(project: string, framework: string, runtime: string): () => void {
  const changes = [
    [join(project, STRUCTURE_FILE), plantInStructure],
    [join(project, METADATA_FILE), plantInMetadata],
    [join(project, placeOf(RENDERER[framework], `renderer in "${framework}"`)), plantInRenderer],
    [join(project, STYLES), plantInStyles],
    [join(project, VIEW), plantInView],
  ] as const;
  const planted = changes.map(([file, change]) => {
    const text = readFileSync(file, "utf8");
    return { file, text, changed: change(text) };
  });
  const route = runtime === "server" ? join(project, placeOf(ON_REQUEST[framework], `route for requests in "${framework}"`)) : undefined;
  if (route !== undefined && !existsSync(route)) throw new Error(`The project has no ${route}: the planted defect has no place in it`);
  const files = route === undefined ? [] : statSync(route).isFile() ? [route] : readdirSync(route, { recursive: true, encoding: "utf8" }).map((name) => join(route, name)).filter((file) => statSync(file).isFile());
  const deleted = files.map((file) => ({ file, content: readFileSync(file) }));

  for (const { file, changed } of planted) writeFileSync(file, changed);
  if (route !== undefined) rmSync(route, { recursive: true });
  return () => {
    for (const { file, text } of planted) writeFileSync(file, text);
    for (const { file, content } of deleted) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  };
}

/** The pages that the check "responsive" opens: only a browser sees that the styles hide a block. */
const MEASURED = ["/wydarzenia/", "/en/events/"];
/**
 * Code for `node --input-type=module --eval` in the folder of the built project, as RUN_DESIGN in ../trial.ts: its last line is what
 * the check "pages" finds and reports, and what the check "responsive" says of the pages of MEASURED, as JSON. What the check "links"
 * reports is not looked at.
 */
export const RUN_PAGES = `
import { readFileSync } from "node:fs";
import { checkLinks } from "./harness/links.ts";
import { blocksOf, checkPlanned, readExpected, startsOf } from "./harness/planned.ts";
import { checkPages } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
import { TRIAL } from "./src/structure/access.ts";
process.env[TRIAL.variable] = TRIAL.value;
const site = await startSite();
const expected = readExpected(readFileSync(${JSON.stringify(METADATA_FILE)}, "utf8"));
const { pages, linked } = await checkLinks(site, undefined, startsOf(expected));
const planned = await checkPlanned(site.origin, expected, { all: pages, linked });
const measured = await checkPages(site.origin, ${JSON.stringify(MEASURED)}, false, blocksOf(expected, pages));
console.log(JSON.stringify({ ...planned, measured }));
process.exit();`;
