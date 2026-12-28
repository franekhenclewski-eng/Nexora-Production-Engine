/**
 * What the pages of a project stand on (templates/common/src/structure/, ADR-0009), against the plan: the same closed lists, and
 * for the site of every example brief and draft an address for each page and a way to it. Its own tests, with every case of the
 * functions, are in templates/common/tests/structure.test.ts.
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadBriefFile } from "../src/brief/load.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { TRIAL } from "../src/generator/render.js";
import { projectPages } from "../src/generator/structure.js";
import { buildPlan } from "../src/index.js";
import { MAX_HEADER_ENTRIES, NAMED_LANGUAGES, pageVersions } from "../src/knowledge/pages.js";
import { pagesWithoutLink } from "../src/plan/completeness.js";
import type { PlannedPage, PlannedSite, ProjectPlan } from "../src/types.js";
import { DRAFT_BRIEFS } from "./draft-briefs.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const COMMON = join(ROOT, "templates/common/src");
const TYPES = join(COMMON, "structure/types.ts");

interface Place { page: PlannedPage; locale: string; address: string; entry: string | null }
type Structure = PlannedSite & { runtime: string; onePage: boolean; indexing: string };
type Links = readonly { href: string; current?: string }[];
interface View { type: string; title: string; head: { noindex: boolean }; parts?: { title: string; starts: Links }[] }
interface Functions {
  TRIAL: { variable: string; value: string };
  mayBeShown(page: { access: string }, trial: unknown): boolean;
  viewFor(structure: Structure, place: Place, trial: unknown): View;
  MAX_HEADER_ENTRIES: number;
  wordLanguages: readonly string[];
  localePath(locale: string): string;
  placesOf(structure: Structure, entriesOf?: () => readonly string[]): Place[];
  navigationOf(structure: Structure, place: Place, locale: string): { header: Links; footer: Links; trail: Links; below: Links; languages: Links };
}
/** The functions as a project in these languages has them. */
async function functionsFor(locales: readonly string[]): Promise<Functions> {
  const load = (file: string): Promise<object> => import(pathToFileURL(join(COMMON, file)).href) as Promise<object>;
  vi.resetModules();
  vi.doMock(join(COMMON, "site.ts"), () => ({ name: "Example", locales }));
  return Object.assign({}, ...(await Promise.all(["locales.ts", "structure/addresses.ts", "structure/navigation.ts", "structure/words.ts", "structure/access.ts", "structure/view.ts"].map(load)))) as Functions;
}
afterEach(() => vi.doUnmock(join(COMMON, "site.ts")));

const EXAMPLES = join(ROOT, "examples/briefs");
const briefs: [string, ProjectBrief][] = [
  ...readdirSync(EXAMPLES).map((file): [string, ProjectBrief] => {
    const loaded = loadBriefFile(join(EXAMPLES, file));
    if (!loaded.ok) throw new Error(loaded.pretty);
    return [file, loaded.brief];
  }),
  ...DRAFT_BRIEFS.map(({ id, brief }): [string, ProjectBrief] => [id, brief]),
];
const structureOf = ({ site, stack, profile }: ProjectPlan): Structure => ({ ...site, runtime: stack.runtime, onePage: profile.type === "landing-page", indexing: profile.indexing });

describe("the pages of a plan in a project", () => {
  it("have the types of the plan, and its closed lists word for word", () => {
    const folder = mkdtempSync(join(tmpdir(), "structure-"));
    try {
      const file = join(folder, "lists.ts");
      const lists = ["PageType", "PageAccess", "SiteIndexing", "NavigationPlace", "BlockKind", "FormPurpose", "FieldType"];
      writeFileSync(file, [
        `import type * as Project from ${JSON.stringify(TYPES)};`,
        `import type * as Plan from ${JSON.stringify(join(ROOT, "src/types.ts"))};`,
        "type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;",
        ...lists.map((list) => `export const same${list}: Same<Project.${list}, Plan.${list}> = true;`),
        "export const data = (site: Plan.PlannedSite, runtime: Plan.SiteRuntime): Project.Structure => ({ ...site, runtime, onePage: false, indexing: 'allowed' });",
        // This one is wrong on purpose: without it a test that compares nothing would pass.
        "export const planted: Same<Project.PageType, Plan.PageAccess> = true;",
      ].join("\n"));
      const program = ts.createProgram([file], { strict: true, noEmit: true, skipLibCheck: true, allowImportingTsExtensions: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, typeRoots: [join(ROOT, "node_modules/@types")], types: ["node"], lib: ["lib.es2024.d.ts"] });
      const source = program.getSourceFile(file);
      const wrong = [...program.getSemanticDiagnostics(source), ...program.getSyntacticDiagnostics(source), ...program.getGlobalDiagnostics()].map(({ start = 0 }) => source?.text.slice(start).split(":")[0]);
      expect(wrong).toEqual(["planted"]);
    } finally {
      rmSync(folder, { recursive: true });
    }
  }, 60_000);

  it("have the header of the plan, and words in the languages that the plan has names of pages in", async () => {
    const functions = await functionsFor(["en"]);
    expect(functions.MAX_HEADER_ENTRIES).toBe(MAX_HEADER_ENTRIES);
    expect([...functions.wordLanguages].sort()).toEqual([...NAMED_LANGUAGES].sort());
  });

  it.each(briefs)("%s: each version has an address, and a link leads to each page but those that a control opens", async (_, brief) => {
    for (const locales of [undefined, ["pl", "en", "uk", "ar"]]) {
      const plan = buildPlan(locales ? { ...brief, project: { ...brief.project, locales } } : brief);
      const { placesOf, navigationOf, localePath } = await functionsFor(plan.profile.locales);
      const structure = structureOf(plan);
      const places = placesOf(structure);
      expect(places).toHaveLength(pageVersions(plan.site));
      expect(new Set(places.map(({ address }) => address)).size).toBe(places.length);
      // nexora.project.json gets them from the engine alone, so that a check can hold the site to them.
      const expected = projectPages(plan).pages.filter(({ type }) => type !== "entry").flatMap(({ versions }) => versions.map(({ address }) => address));
      expect(expected).toEqual(places.map(({ address }) => address));

      // What a visitor reaches from the start page. An entry is reached by its list.
      const byAddress = new Map(places.map((place) => [place.address, place]));
      const reached = new Set(["/"]);
      for (const address of reached) {
        const place = byAddress.get(address);
        if (!place) throw new Error(`A link leads to ${address}, where no page is`);
        const { header, footer, trail, below, languages } = navigationOf(structure, place, place.locale);
        for (const { href } of [...header, ...footer, ...trail, ...below, ...languages]) reached.add(href.split("#")[0] ?? "");
        expect(header.length).toBeLessThanOrEqual(MAX_HEADER_ENTRIES);
      }
      const missed = places.filter(({ address }) => !reached.has(address)).map(({ page }) => page);
      // The result of a run names them, and it asks the engine and not the functions of the project.
      expect(new Set(pagesWithoutLink(plan.site).map(({ id }) => id))).toEqual(new Set(missed.map(({ id }) => id)));
      // So does nexora.project.json, from which the check `pages` knows which of them has to be found.
      expect(new Set(projectPages(plan).pages.filter(({ linked }) => !linked).map(({ id }) => id))).toEqual(new Set(missed.map(({ id }) => id)));
      expect(missed.filter(({ type, navigation, parent }) => type !== "function" || navigation !== "none" || parent !== null).map(({ id }) => id)).toEqual([]);
      expect(plan.profile.locales.every((locale) => reached.has(localePath(locale)))).toBe(true);
    }
  });

  it("stand in the header of a site of one page before the parts of the start page that find no place there", async () => {
    const wishes = ["About us", "Pricing", "Photo gallery", "Testimonials", "Team", "FAQ", "Opening hours", "Contact form", "Blog"];
    const plan = buildPlan({ project: { name: "Fabrikam", purpose: "Company website", type: "landing-page", locales: ["en"] }, goals: { primaryOutcome: "More enquiries" }, audience: { primary: "Clients" }, features: wishes });
    const { placesOf, navigationOf } = await functionsFor(["en"]);
    const structure = structureOf(plan);
    const [start] = placesOf(structure);
    if (!start) throw new Error("no start page");
    expect(start.page.blocks.length).toBeGreaterThan(MAX_HEADER_ENTRIES);
    const header = navigationOf(structure, start, "en").header.map(({ href }) => href);
    expect(header).toHaveLength(MAX_HEADER_ENTRIES);
    expect(header.filter((href) => !href.includes("#"))).toEqual(["/blog/"]);
    // The parts stand first all the same: they are what the page itself is about.
    expect(header.at(-1)).toBe("/blog/");
  });

  it("name the start page once above a page that somebody puts below it", async () => {
    const plan = buildPlan({ project: { name: "Fabrikam", purpose: "Company website", type: "marketing-site", locales: ["en"] }, goals: { primaryOutcome: "More enquiries" }, audience: { primary: "Clients" }, features: ["Team"] });
    const { placesOf, navigationOf } = await functionsFor(["en"]);
    const structure = structureOf(plan);
    const pages = structure.pages.map((page) => (page.id === "team" ? { ...page, parent: "home" } : page));
    const place = placesOf({ ...structure, pages }).find(({ page }) => page.id === "team");
    if (!place) throw new Error("no page of the team");
    expect(navigationOf({ ...structure, pages }, place, "en").trail.map(({ href }) => href)).toEqual(["/", "/team/"]);
  });

  it("stand once in each list of links, whatever somebody puts below what", async () => {
    const plan = buildPlan({ project: { name: "Fabrikam", purpose: "Company website", type: "marketing-site", locales: ["en"] }, goals: { primaryOutcome: "More enquiries" }, audience: { primary: "Clients" }, features: ["Team", "Blog", "About us"] });
    const { placesOf, navigationOf } = await functionsFor(["en"]);
    const structure = structureOf(plan);
    const ids = structure.pages.map(({ id }) => id);
    const [twice, wrong]: [string[], string[]] = [[], []];
    for (const onePage of [false, true]) {
      for (const [one, two] of ids.flatMap((id) => ids.map((other) => [id, other] as const))) {
        for (const above of ids) {
          // One page below another one, and that one below a third: the start page, a circle and a page below itself among them.
          const pages = structure.pages.map((page) => ({ ...page, parent: page.id === one ? two : page.id === two ? above : page.parent }));
          for (const place of placesOf({ ...structure, onePage, pages }, () => ["bread"])) {
            const { header, footer, trail, below } = navigationOf({ ...structure, onePage, pages }, place, "en");
            for (const links of [header, footer, trail, below]) {
              const hrefs = links.map(({ href }) => href);
              if (new Set(hrefs).size < hrefs.length) twice.push(`${place.address} with ${one} below ${two} below ${above}: ${hrefs.join(" ")}`);
            }
            if (place.address === "/" && trail.length > 0) twice.push(`a way to the start page with ${one} below ${two} below ${above}`);
            // Those below this page, else those beside it with this one marked, else none. An entry is reached from its overview.
            const lying = (id: string | null): PlannedPage[] => pages.filter(({ parent, type }) => parent === id && type !== "entry");
            const [own, beside] = [lying(place.page.id).filter(({ id }) => id !== place.page.id), place.page.parent === null || place.entry !== null ? [] : lying(place.page.parent)];
            const expected = own.length > 0 ? own.length : beside.length > 1 ? beside.length : 0;
            const marked = below.filter(({ current }) => current === "page").length;
            if (below.length !== expected || marked !== (own.length === 0 && expected > 0 ? 1 : 0)) wrong.push(`${place.address} with ${one} below ${two} below ${above}: ${below.map(({ href }) => href).join(" ")}`);
          }
        }
      }
    }
    expect([twice, wrong]).toEqual([[], []]);
  });

  it("lead to the pages beside one whose own pages its language does not have, and never to that one alone", async () => {
    const plan = buildPlan({ project: { name: "Fabrikam", purpose: "Company website", type: "marketing-site", locales: ["en", "pl"] }, goals: { primaryOutcome: "More enquiries" }, audience: { primary: "Clients" }, features: ["Team", "Blog", "Careers", "About us"] });
    const { placesOf, navigationOf } = await functionsFor(["en", "pl"]);
    const structure = structureOf(plan);
    // As somebody orders the pages later: the blog and the careers below the team, and a page in English alone below the blog.
    const parents: Record<string, string> = { blog: "team", careers: "team", about: "blog" };
    const pages = structure.pages.map((page) => ({ ...page, parent: parents[page.id] ?? page.parent, versions: page.id === "about" ? page.versions.filter(({ locale }) => locale === "en") : page.versions }));
    const below = (id: string, locale: string, without = ""): number => {
      const site = { ...structure, pages: pages.filter((page) => page.id !== without) };
      const place = placesOf(site).find((one) => one.page.id === id && one.locale === locale);
      if (!place) throw new Error(`no page ${id}`);
      return navigationOf(site, place, locale).below.length;
    };
    expect([below("team", "pl"), below("blog", "en"), below("blog", "pl"), below("blog", "pl", "careers")]).toEqual([2, 1, 2, 0]);
  });
});

describe("a page that is not for everybody", () => {
  it("is closed until its protection is built, unless the variable for trials has its one value", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { mayBeShown, ...functions } = await functionsFor(["en"]);
    // The generator writes this name into the project that has such pages.
    expect(functions.TRIAL).toEqual(TRIAL);
    for (const access of ["guests", "accounts", "an access that nobody knows"]) {
      for (const trial of [undefined, "", "1", "true", ` ${TRIAL.value}`, TRIAL.value.toUpperCase()]) expect(mayBeShown({ access }, trial), `${access}, ${trial}`).toBe(false);
      expect(mayBeShown({ access }, TRIAL.value)).toBe(true);
    }
    expect(mayBeShown({ access: "public" }, undefined)).toBe(true);
  });

  it("gives away none of its blocks and forms in any example brief or draft, and is not listed by search engines", async () => {
    let count = 0;
    for (const [name, brief] of briefs) {
      const plan = buildPlan(brief, { today: "2026-12-23" });
      const structure = structureOf(plan);
      const { placesOf, viewFor } = await functionsFor(plan.profile.locales);
      for (const place of placesOf(structure).filter(({ page }) => page.access !== "public")) {
        count += 1;
        const view = viewFor(structure, place, undefined);
        expect(view, `${name} ${place.address}`).toMatchObject({ type: "closed", head: { noindex: true }, parts: [{}] });
        const text = JSON.stringify(view);
        for (const { id, form } of place.page.blocks) for (const secret of [`"${id}"`, `${place.address}#${id}`, ...(form === null ? [] : [`"${form}"`])]) expect(text.includes(secret), `${name} ${place.address}: ${secret}`).toBe(false);
      }
    }
    expect(count).toBeGreaterThan(10);
  });

  it("can be the start page, and the pages for everybody stay open: the site of a wedding for its guests", async () => {
    const [, brief] = briefs.find(([name]) => name === "en-wedding-guests") ?? [];
    if (!brief) throw new Error("no brief of a wedding");
    const plan = buildPlan(brief, { today: "2026-12-23" });
    const structure = structureOf(plan);
    const { placesOf, viewFor } = await functionsFor(plan.profile.locales);
    const typeOf = new Map(placesOf(structure).map((place) => [place.address, viewFor(structure, place, undefined).type]));
    expect(typeOf.get("/")).toBe("closed");
    const legal = placesOf(structure).filter(({ page }) => page.type === "legal").map(({ address }) => address);
    expect(legal.length).toBeGreaterThan(0);
    for (const address of [...legal, "/sign-in/"]) expect(typeOf.get(address), address).toBe("page");
  });
});
