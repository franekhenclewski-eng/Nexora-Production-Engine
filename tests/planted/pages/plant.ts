/**
 * Plants what can be missing or wrong with the pages of a site, so that the check "pages" of its harness and the comparison with the
 * plan (completenessOf) can be tried on it. Each defect has a page of its own, and expected.ts says what has to be reported of it.
 * All of them but one are changes of data: of src/structure/pages.ts, and one of nexora.project.json too.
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
  features: ["Team", "Prices", "Services", "FAQ", "History", "Partners", "Careers", "Certificates", "Contact form", "Newsletter", ...(runtime === "server" ? ["Online payments with Stripe"] : [])],
  constraints: { preferredStack: framework, hosting: runtime === "server" ? "VPS" : "GitHub Pages" },
});

/** What answers a page that is made at each request. Without a server there is no such page. */
const ON_REQUEST: Readonly<Record<string, string>> = {
  astro: "src/pages/[...request].astro",
  "next-js": "src/app/on-request",
  sveltekit: "src/routes/[...path=onRequest]",
};

interface Block { id: string; form: string | null; needs: string[] }
interface Version { locale: string; path: string; title: string | null }
interface Page { id: string; navigation: string; versions: Version[]; blocks: Block[] }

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
  const structure = JSON.parse(text.slice(start, end)) as { pages: Page[] };
  const { pages } = structure;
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
  takeOut(pages, ({ id }) => id === "careers", 'page "careers"');
  return `${text.slice(0, start)}${JSON.stringify(structure, null, 2)}${text.slice(end)}`;
}

/** The text of METADATA_FILE without the page that the data of the site does not have, either. */
export function plantInMetadata(text: string): string {
  const metadata = JSON.parse(text) as { pages: { id: string }[] };
  takeOut(metadata.pages, ({ id }) => id === "careers", 'page "careers"');
  return `${JSON.stringify(metadata, null, 2)}\n`;
}

/** Writes the defects into the sources of a project with the site of defectsBrief. They count from its next build on; the function that it returns takes them out again. */
export function plantPages(project: string, framework: string, runtime: string): () => void {
  const changes = [
    [join(project, STRUCTURE_FILE), plantInStructure],
    [join(project, METADATA_FILE), plantInMetadata],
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

/**
 * Code for `node --input-type=module --eval` in the folder of the built project, as RUN_DESIGN in ../trial.ts: its last line is what
 * the check "pages" finds and reports, as JSON. What the check "links" reports is not looked at.
 */
export const RUN_PAGES = `
import { readFileSync } from "node:fs";
import { checkLinks } from "./harness/links.ts";
import { checkPlanned, readExpected, startsOf } from "./harness/planned.ts";
import { startSite } from "./harness/site.ts";
const site = await startSite();
const expected = readExpected(readFileSync(${JSON.stringify(METADATA_FILE)}, "utf8"));
const { pages, linked } = await checkLinks(site, undefined, startsOf(expected));
console.log(JSON.stringify(await checkPlanned(site.origin, expected, { all: pages, linked })));
process.exit();`;
