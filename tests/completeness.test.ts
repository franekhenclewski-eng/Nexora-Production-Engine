/**
 * What a site has of its plan (src/plan/completeness.ts, ADR-0009): each rule on its own with what a check could have found, sites of
 * several trades and formats, and the defects of tests/planted/pages/ in the data of a project. In built projects the same defects
 * are tried by `npm run check:projects`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { loadBriefFile } from "../src/brief/load.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { LIMITATIONS, limitationsOf } from "../src/generator/limitations.js";
import { projectMetadata } from "../src/generator/metadata.js";
import { METADATA_FILE } from "../src/generator/project/root.js";
import { renderScaffold } from "../src/generator/render.js";
import { HARNESS_CHECKS, LimitationSchema } from "../src/generator/result.js";
import { SCAFFOLDS } from "../src/generator/scaffold.js";
import { STRUCTURE_FILE } from "../src/generator/structure.js";
import { buildPlan } from "../src/index.js";
import { MAX_PAGE_VERSIONS, pageVersions } from "../src/knowledge/pages.js";
import { BLOCK_KINDS } from "../src/knowledge/vocabulary.js";
import { addressOf, completenessOf, CompletenessSchema, EVIDENCE, FoundPagesSchema, openIn } from "../src/plan/completeness.js";
import type { BlockState, FoundPages } from "../src/plan/completeness.js";
import type { PlannedPage, ProjectPlan } from "../src/types.js";
import { DRAFT_BRIEFS } from "./draft-briefs.js";
import { exampleBriefs } from "./example-briefs.js";
import { expectedPages } from "./planted/pages/expected.js";
import { defectsBrief, plantInMetadata, plantInStructure, plantPages } from "./planted/pages/plant.js";
import { misreported } from "./planted/trial.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const base = mkdtempSync(join(tmpdir(), "nexora-completeness-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const planOf = (features: string[], more: Partial<ProjectBrief> & { locales?: string[] } = {}): ProjectPlan => {
  const { locales = ["en"], ...rest } = more;
  return buildPlan({ project: { name: "Alder Row", purpose: "Present the house", locales }, goals: { primaryOutcome: "More enquiries" }, audience: { primary: "Local clients" }, features, ...rest });
};
type Found = FoundPages["versions"][number];
/** What a check finds on the site of a plan that is all there. */
function foundFor({ site, project, profile }: ProjectPlan, state: BlockState = "complete"): FoundPages {
  const versionsOf = (page: PlannedPage): Found[] => page.versions.map(({ locale, path, title }) => {
    const heading = page.type === "home" ? project.name : (title ?? page.id);
    /** As the renderer of a project writes it: not once more where it is that of the page. */
    const headingOf = (titles: PlannedPage["blocks"][number]["titles"]): string | null => {
      const own = titles.find((one) => one.locale === locale)?.title ?? null;
      return own === heading ? null : own;
    };
    return {
      page: page.id, locale, address: addressOf(locale, path, profile.locales), status: 200, lang: locale, heading, linked: true, noindex: page.access !== "public" || profile.indexing === "refused", description: false,
      blocks: [...page.blocks, ...site.everywhere].map(({ id, form, needs, titles }) => ({ id, state, form: form === null ? null : { id: form, place: "form" }, needs: [...needs], heading: headingOf(titles) })),
      entries: page.type === "entry" ? { found: 2, looked: [] } : null,
    };
  });
  return { versions: site.pages.flatMap(versionsOf), unplanned: { pages: [], forms: [] } };
}
/** The version of a page that a check found, for a test to change. */
function at(found: FoundPages, page: string, locale = "en"): Found {
  const version = found.versions.find((one) => one.page === page && one.locale === locale);
  if (version === undefined) throw new Error(`no ${page}@${locale}`);
  return version;
}
function blockAt(found: FoundPages, page: string, id: string, locale = "en"): Found["blocks"][number] {
  const block = at(found, page, locale).blocks.find((one) => one.id === id);
  if (block === undefined) throw new Error(`no ${id} on ${page}@${locale}`);
  return block;
}
/** Compares after a change, and holds the answer to its format. */
function compare(plan: ProjectPlan, change: (found: FoundPages) => void = () => undefined): ReturnType<typeof completenessOf> {
  const found = foundFor(plan);
  change(found);
  const answer = completenessOf(plan, FoundPagesSchema.parse(found));
  expect(CompletenessSchema.parse(answer.completeness)).toEqual(answer.completeness);
  return answer;
}

describe("the problems of a site", () => {
  const plan = planOf(["Team", "Contact form"], { locales: ["en", "pl"] });

  it("are none when each page is there as the plan has it", () => {
    expect(compare(plan)).toMatchObject({ problems: [], unplanned: [] });
  });

  it.each<[string, (found: FoundPages) => void, string[]]>([
    ["a page that nobody looked for", (found) => void (found.versions = found.versions.filter(({ page }) => page !== "team")), ["team@en /team/: the check did not look for it", "team@pl /pl/zespol/: the check did not look for it"]],
    ["a page that stands there twice", (found) => void found.versions.push(at(found, "team")), ["team@en /team/: the check looked for it 2 times"]],
    ["another address", (found) => void (at(found, "team").address = "/crew/"), ["team@en /team/: the check looked at /crew/"]],
    ["no answer", (found) => void (at(found, "team").status = null), ["team@en /team/: there was no answer"]],
    ["a wrong status, which hides the rest", (found) => void Object.assign(at(found, "team"), { status: 404, blocks: [], heading: null, linked: false }), ["team@en /team/: answered with status 404"]],
    ["a block that is not there, with its form", (found) => void (at(found, "contact").blocks = at(found, "contact").blocks.filter(({ id }) => id !== "contact-form")), ['contact@en /contact/: the block "contact-form" is missing']],
    ["a form that is not there", (found) => void (blockAt(found, "contact", "contact-form").form = null), ['contact@en /contact/: the form "contact-form" is missing']],
    ["another form", (found) => void (blockAt(found, "contact", "contact-form").form = { id: "order", place: "form" }), ['contact@en /contact/: the form "contact-form" is missing']],
    ["a block that does not say what it needs", (found) => void (blockAt(found, "contact", "contact-form").needs = []), ['contact@en /contact/: the block "contact-form" does not name what it needs']],
    ["no way to a page", (found) => void (at(found, "team").linked = false), ["team@en /team/: no link leads to it"]],
    ["another language", (found) => void (at(found, "team").lang = "pl"), ["team@en /team/: its language is another one"]],
    ["no language", (found) => void (at(found, "team").lang = null), ["team@en /team/: its language is another one"]],
    ["another heading", (found) => void (at(found, "team").heading = "Contact"), ["team@en /team/: its heading is not the title in the plan"]],
    ["no heading", (found) => void (at(found, "team").heading = null), ["team@en /team/: its heading is not the title in the plan"]],
    ["another name on the start page", (found) => void (at(found, "home", "pl").heading = "Example"), ["home@pl /pl/: its heading is not the title in the plan"]],
    ["two mistakes of one page", (found) => void Object.assign(at(found, "team"), { heading: "x", linked: false }), ["team@en /team/: no link leads to it", "team@en /team/: its heading is not the title in the plan"]],
  ])("name %s", (_name, change, expected) => {
    expect(compare(plan, change).problems).toEqual(expected);
  });

  it("name a page that search engines may list although not everybody may open it, and one that they may not although everybody may", () => {
    const portal = planOf(["Client login", "Team"], { constraints: { hosting: "VPS" } });
    const turn = (found: FoundPages): void => found.versions.forEach((version) => void (version.noindex = !version.noindex));
    const { problems, completeness } = compare(portal, turn);
    expect(problems.filter((line) => line.endsWith(": search engines may list it"))).toEqual(["account@en /my-account/: search engines may list it"]);
    expect(problems.filter((line) => line.endsWith(": search engines may not list it"))).toHaveLength(portal.site.pages.length - 1);
    // Such a page is there all the same.
    expect(completeness.pages.missing).toBe(0);
    // On a site that is not to be found it is every page, the public ones too.
    const hidden = planOf(["Team", "Not to be found by search engines"]);
    expect(hidden.site.pages.every(({ access }) => access === "public")).toBe(true);
    expect(compare(hidden, turn).problems).toEqual(hidden.site.pages.map(({ id }) => expect.stringMatching(new RegExp(`^${id}@en /.*: search engines may list it$`)) as string));
  });

  it("compare the language without regard to capital letters, as a page may write it in both ways", () => {
    expect(compare(planOf(["Team"], { locales: ["pt-BR"] }), (found) => found.versions.forEach((version) => (version.lang = "pt-br"))).problems).toEqual([]);
  });

  it("name two parts of one page that changed their titles, also where the whole site is one page", () => {
    const studio = planOf(["Prices", "FAQ", "Contact form"], { project: { name: "Alder Row", purpose: "A one-page website of a tattoo studio", locales: ["en", "pl"] } } as Partial<ProjectBrief>);
    const start = studio.site.pages.find(({ type }) => type === "home");
    expect(start?.blocks.map(({ id }) => id)).toEqual(expect.arrayContaining(["prices", "faq"]));
    const { problems, completeness } = compare(studio, (found) => {
      const [prices, faq] = [blockAt(found, "home", "prices"), blockAt(found, "home", "faq")];
      [prices.heading, faq.heading] = [faq.heading, prices.heading];
      blockAt(found, "home", "contact-form", "pl").heading = null;
    });
    expect(problems).toEqual([
      'home@en /: the heading of the block "prices" is not its title in the plan',
      'home@en /: the heading of the block "faq" is not its title in the plan',
      'home@pl /pl/: the heading of the block "contact-form" is not its title in the plan',
    ]);
    // It is a part of the site all the same, as a page with another heading is.
    expect(completeness.pages.missing).toBe(0);
  });

  it("say nothing of the heading in a block that has the title of its page, has none in the plan, or is of a kind without one", () => {
    const change = (found: FoundPages): void => {
      // The first heading there is one of the content: the page does not repeat its own.
      blockAt(found, "team", "team").heading = "Ada Example";
      blockAt(found, "home", "introduction").heading = "Good morning";
      blockAt(found, "home", "languages").heading = "Languages";
    };
    expect(compare(plan, change).problems).toEqual([]);
    const untitled = structuredClone(plan);
    for (const { versions } of untitled.site.pages.filter(({ id }) => id === "team")) for (const version of versions) version.title = null;
    // The heading of a page without a title is the one that the page shows.
    expect(compare(untitled, (found) => ["en", "pl"].forEach((locale) => void (at(found, "team", locale).heading = locale === "en" ? "Team" : "Zespół"))).problems).toEqual([]);
  });

  it("count a page as missing for all of them but another heading, which is a page all the same", () => {
    const { pages } = compare(plan, (found) => {
      at(found, "team").linked = false;
      at(found, "team", "pl").heading = "x";
      blockAt(found, "contact", "contact-form").form = null;
    }).completeness;
    expect(pages.versions.map(({ page, locale, state }) => `${page}@${locale} ${state}`)).toEqual(expect.arrayContaining(["team@en missing", "team@pl complete", "contact@en missing"]));
    expect(pages.missing).toBe(2);
    expect(pages.versions.find(({ page, locale }) => page === "contact" && locale === "en")).toMatchObject({ missingBlocks: [], missingForms: ["contact-form"] });
  });

  it("say nothing of a check that could not tell what links lead to, nor of a page that only a control opens", () => {
    expect(compare(plan, (found) => found.versions.forEach((version) => (version.linked = null))).problems).toEqual([]);
    const portal = planOf(["Client login"], { constraints: { hosting: "VPS" } });
    const opened = compare(portal, (found) => void (at(found, "sign-in").linked = false));
    expect(opened.problems).toEqual([]);
    expect(opened.completeness.pages.versions.find(({ page }) => page === "sign-in")).toMatchObject({ linked: false, state: "complete" });
  });

  it("compare a heading as a page shows it: composed in another way, with other spaces and without what comes after 200 characters", () => {
    const inOneLine = "x".repeat(199);
    for (const [title, heading] of [
      ["Café  de\u00a0la\nGare \ud800", "Cafe\u0301 de la Gare \ufffd"],
      [`${inOneLine}yz`, `${inOneLine}y`],
      // The check cuts a character of two units in the middle, and so does the comparison.
      [`${inOneLine}\u{1f33f} garden`, `${inOneLine}\ud83c`],
    ] as const) {
      const titled = structuredClone(plan);
      for (const { versions } of titled.site.pages.filter(({ id }) => id === "team")) for (const version of versions) version.title = title;
      expect(compare(titled, (found) => ["en", "pl"].forEach((locale) => void (at(found, "team", locale).heading = heading))).problems, title).toEqual([]);
      expect(compare(titled, (found) => ["en", "pl"].forEach((locale) => void (at(found, "team", locale).heading = `-${heading.slice(1)}`))).problems, title).toHaveLength(2);
    }
  });

  it("are not about what the site has beyond the plan", () => {
    const more = compare(plan, (found) => {
      found.versions.push({ ...at(found, "team"), page: "crew", address: "/crew/" });
      found.unplanned = { pages: ["/extra/"], forms: ["survey"] };
    });
    expect(more).toMatchObject({ problems: [], unplanned: ["/crew/", "/extra/", "survey"] });
  });
});

describe("the state of a page, a function and a connection", () => {
  const plan = planOf(["Contact form", "Prices"]);
  const stateFor = (state: BlockState): unknown[] => {
    const { pages, capabilities, integrations } = compare(plan, (found) => void (blockAt(found, "contact", "contact-form").state = state)).completeness;
    const page = pages.versions.find((version) => version.page === "contact");
    return [[page?.state, page?.reason], [capabilities[0]?.state, capabilities[0]?.reason], [integrations[0]?.state, integrations[0]?.reason], page?.open];
  };

  it("is that of the block", () => {
    const open = (state: BlockState): object[] => [{ block: "contact-form", state }];
    expect(stateFor("complete")).toEqual([["complete", null], ["implemented", null], ["implemented", null], []]);
    expect(stateFor("needs-configuration")).toEqual([["needs-configuration", null], ["needs-configuration", null], ["needs-configuration", null], open("needs-configuration")]);
    for (const state of ["draft", "no-content"] as const) expect(stateFor(state)).toEqual([["incomplete", "needs-content"], ["incomplete", "needs-content"], ["incomplete", "needs-content"], open(state)]);
    expect(stateFor("not-built")).toEqual([["incomplete", "not-built"], ["incomplete", "not-built"], ["incomplete", "not-built"], open("not-built")]);
    expect(stateFor("unsupported")).toEqual([["unsupported", null], ["unsupported", null], ["unsupported", null], open("unsupported")]);
  });

  it("is not-built for a form that is only a notice in a block that seems to be complete", () => {
    const { problems, completeness } = compare(plan, (found) => void (blockAt(found, "contact", "contact-form").form = { id: "contact-form", place: "notice" }));
    expect(problems).toEqual([]);
    expect(completeness.capabilities[0]).toMatchObject({ id: "contact-form", state: "incomplete", reason: "not-built" });
    expect(completeness.pages.versions.find(({ page }) => page === "contact")).toMatchObject({ state: "incomplete", reason: "not-built", open: [{ block: "contact-form", state: "not-built" }] });
    expect(openIn(completeness)).toEqual(expect.arrayContaining(["page contact@en", "function contact-form"]));
    // A notice that says why it stands there keeps its state.
    const waiting = compare(plan, (found) => void Object.assign(blockAt(found, "contact", "contact-form"), { state: "needs-configuration", form: { id: "contact-form", place: "notice" } }));
    expect(waiting.completeness.capabilities[0]).toMatchObject({ state: "needs-configuration" });
  });

  it("is the worst one of several, over all pages and languages", () => {
    const two = planOf(["Newsletter", "Contact form"], { locales: ["en", "pl"] });
    const { capabilities, pages } = compare(two, (found) => {
      blockAt(found, "home", "newsletter").state = "draft";
      blockAt(found, "home", "newsletter", "pl").state = "unsupported";
    }).completeness;
    expect(capabilities.find(({ id }) => id === "newsletter")).toMatchObject({ state: "unsupported", pages: ["home"], evidence: "not-tried", by: [] });
    expect(pages).toMatchObject({ unsupported: 1 });
  });

  it("is not-built for a function without a block, and for one whose block is missing", () => {
    const without = structuredClone(plan);
    for (const { blocks } of without.site.pages) for (const block of blocks) block.capability = null;
    expect(compare(without).completeness.capabilities[0]).toMatchObject({ id: "contact-form", state: "incomplete", reason: "not-built", pages: [] });
    const missing = compare(plan, (found) => void (at(found, "contact").blocks = []));
    expect(missing.completeness.capabilities[0]).toMatchObject({ state: "incomplete", reason: "not-built" });
  });

  it("knows a bespoke function by its place in the brief, never by its name", () => {
    const custom = planOf(["Drone racing league table", "Contact form"]);
    expect(custom.features.map((feature) => feature.custom)).toEqual([true, false]);
    const found = foundFor(custom, "unsupported");
    const { completeness } = completenessOf(custom, found);
    expect(completeness.capabilities.map(({ id, kind, state }) => [id, kind, state])).toEqual([["contact-form", "capability", "unsupported"], ["feature-0", "custom", "unsupported"]]);
    expect(JSON.stringify(completeness)).not.toContain("Drone racing");
  });

  it("names a connection once with every page that needs it, its provider as in the plan and no variable that no step reads", () => {
    const shop = planOf(["Online payments with Stripe"], { constraints: { hosting: "VPS" } });
    expect(compare(shop).completeness.integrations).toContainEqual({ id: "payment-provider-account", providerId: "stripe", state: "implemented", reason: null, variables: [], pages: ["payment", "payment-result"] });
  });
});

describe("the texts, files and languages", () => {
  const start = { page: "home", block: "introduction", locale: "en", what: "title" };

  it("names drafts, missing texts and missing titles, and counts them for each language", () => {
    const plan = planOf(["Prices", "Team"], { locales: ["en", "pl"] });
    const { content, locales } = compare(plan, (found) => {
      blockAt(found, "prices", "prices").state = "draft";
      blockAt(found, "team", "team", "pl").state = "no-content";
    }).completeness;
    expect(content).toEqual({
      drafts: [{ page: "prices", block: "prices", locale: "en", what: "text" }],
      missing: [{ page: "team", block: "team", locale: "pl", what: "text" }, start, { ...start, locale: "pl" }],
    });
    expect(locales).toEqual([
      { locale: "en", state: "incomplete", openTexts: 1, openTitles: 1, interfaceWords: true },
      { locale: "pl", state: "incomplete", openTexts: 1, openTitles: 1, interfaceWords: true },
    ]);
  });

  it("calls a language a draft when nothing is missing in it", () => {
    const plan = planOf(["Prices"]);
    for (const { blocks } of plan.site.pages) for (const { titles } of blocks) for (const one of titles) one.title ??= "Welcome";
    const locales = (state: BlockState): unknown => compare(plan, (found) => void (blockAt(found, "prices", "prices").state = state)).completeness.locales[0]?.state;
    expect([locales("complete"), locales("draft"), locales("no-content")]).toEqual(["complete", "draft", "incomplete"]);
  });

  it("names a text that stands on every page once, on the start page", () => {
    const plan = planOf(["Prices", "Live chat"]);
    const [block] = plan.site.everywhere;
    if (block === undefined) throw new Error("nothing stands on every page");
    const { content } = compare(plan, (found) => found.versions.forEach(({ blocks }) => blocks.forEach((one) => void (one.id === block.id && (one.state = "no-content"))))).completeness;
    expect(content.missing.filter((text) => text.block === block.id)).toEqual([{ page: "home", block: block.id, locale: "en", what: "text" }]);
  });

  it("asks for the files of each place that shows one, once for all languages", () => {
    const plan = planOf(["Photo gallery", "Downloads", "Prices"], { locales: ["en", "pl"] });
    // No rule plans a recording yet.
    for (const { id, blocks } of plan.site.pages) for (const block of blocks) if (id === "prices") block.kind = "media";
    const { assets } = compare(plan).completeness;
    expect(new Set(assets.needed.map(({ kind }) => kind))).toEqual(new Set(["picture", "document", "media"]));
    expect(assets).toMatchObject({ placed: 0, missing: assets.needed.length });
    expect(new Set(assets.needed.map(({ page, block }) => `${page} ${block}`)).size).toBe(assets.needed.length);
  });

  it("takes the page of an entry without entries as one that waits for content, and says so with the page alone", () => {
    const plan = planOf(["Blog"]);
    const [entry] = plan.site.pages.filter(({ type }) => type === "entry");
    if (entry === undefined) throw new Error("the blog has no page for an entry");
    const { problems, completeness } = compare(plan, (found) => void Object.assign(at(found, entry.id), { status: null, heading: null, linked: null, blocks: [], entries: { found: 0, looked: [] } }));
    expect(problems).toEqual([]);
    expect(completeness.pages.versions.find(({ page }) => page === entry.id)).toMatchObject({ state: "incomplete", reason: "needs-content", missingBlocks: [], open: [], entries: { found: 0 } });
    expect(completeness.capabilities.find(({ id }) => id === "blog")).toMatchObject({ state: "incomplete", reason: "needs-content" });
    expect(completeness.content.missing).toEqual([start]);
    expect(limitationsOf(plan, { status: "compatible", hostingId: "vercel", message: "" }, completeness)).toContainEqual(expect.objectContaining({ id: "entries-missing", about: [entry.id] }));
  });
});

describe("sites of many trades and formats", () => {
  const plans: [string, ProjectPlan][] = [
    ...exampleBriefs().map(({ name, brief }): [string, ProjectPlan] => [name, buildPlan(brief)]),
    ...DRAFT_BRIEFS.map(({ id, brief }): [string, ProjectPlan] => [id, buildPlan(brief)]),
    ["a clinic in Arabic", planOf(["Online booking", "Team", "Contact form"], { locales: ["ar", "en"] })],
    ["a landing page", planOf(["Contact form"], { project: { name: "Alder Row", purpose: "A one-page landing page for a fair", locales: ["en"] } } as Partial<ProjectBrief>)],
    ["a portal with accounts", planOf(["Client login", "Documents to download"], { constraints: { hosting: "VPS" } })],
  ];

  it.each(plans)("%s: all of it there is no problem, and nothing built is no complete page", (_name, plan) => {
    const all = compare(plan);
    expect(all).toMatchObject({ problems: [], unplanned: [] });
    expect(all.completeness.pages.planned.versions).toBe(all.completeness.pages.versions.length);
    expect(all.completeness.capabilities.filter(({ kind }) => kind === "capability").map(({ id }) => id)).toEqual(plan.profile.capabilities);
    // Every function of the plan has a block on some page, so it can be built.
    expect(all.completeness.capabilities.filter(({ pages }) => pages.length === 0).map(({ id }) => id)).toEqual([]);
    expect(all.completeness.capabilities.filter(({ state }) => state !== "implemented")).toEqual([]);

    const nothing = completenessOf(plan, foundFor(plan, "not-built")).completeness;
    expect(nothing.pages.complete).toBe(0);
    expect(nothing.capabilities.filter(({ state }) => state === "implemented")).toEqual([]);
    const none = completenessOf(plan, { versions: [], unplanned: { pages: [], forms: [] } });
    expect(none.problems).toHaveLength(nothing.pages.planned.versions);
    expect(none.completeness.pages.missing).toBe(nothing.pages.planned.versions);
    expect(openIn(none.completeness).length).toBeGreaterThan(nothing.pages.planned.versions);
    for (const limitation of limitationsOf(plan, { status: "unknown", hostingId: null, message: "x" }, nothing)) expect(LimitationSchema.parse(limitation)).toEqual(limitation);
  });

  it("keeps the order of the plan, whatever order the check had, and gives the same answer each time", () => {
    for (const [name, plan] of plans) {
      const found = foundFor(plan, "draft");
      const answer = JSON.stringify(completenessOf(plan, found));
      expect(JSON.stringify(completenessOf(plan, { ...found, versions: found.versions.toReversed() })), name).toBe(answer);
      expect(completenessOf(plan, found).completeness.pages.versions.map(({ page, locale }) => `${page}@${locale}`), name).toEqual(plan.site.pages.flatMap(({ id, versions }) => versions.map(({ locale }) => `${id}@${locale}`)));
    }
  });

  it("reads the largest site that a plan may have, with the page of an entry for each list, and no more", () => {
    const large = planOf(["Blog", "Events", ...Array.from({ length: 160 }, (_, index) => `Room ${index + 1000} with a view`)], { locales: ["en", "pl", "de"] });
    const count = pageVersions(large.site);
    expect(count).toBeGreaterThan(MAX_PAGE_VERSIONS * 0.9);
    const found = foundFor(large);
    // Those of entries do not count for the limit of a plan.
    expect(found.versions.length).toBeGreaterThan(count);
    expect(FoundPagesSchema.safeParse(found).success).toBe(true);
    const [one] = found.versions;
    const tooMany = { ...found, versions: Array.from({ length: 2 * MAX_PAGE_VERSIONS + 1 }, () => one) };
    expect(FoundPagesSchema.safeParse(tooMany).error?.issues.map(({ path }) => path.join("."))).toEqual(["versions"]);
  });
});

describe("the evidence for a function", () => {
  it("has a line for each kind of block, and names tests and checks that exist in every framework", () => {
    expect(Object.keys(EVIDENCE).sort()).toEqual([...BLOCK_KINDS].sort());
    const testsOf = (id: string): string[] => ["common/tests", `${id}/files/tests`].flatMap((folder) => readdirSync(join(ROOT, "templates", folder))).map((file) => `tests/${file.replace(/\.tsx?$/, "")}`);
    for (const [kind, { evidence, by }] of Object.entries(EVIDENCE)) {
      expect(by.length > 0, kind).toBe(evidence !== "not-tried");
      for (const name of by) {
        if (name.startsWith("check:")) expect(HARNESS_CHECKS, kind).toContain(name.slice("check:".length));
        else if (evidence === "in-engine-trials") expect(existsSync(join(ROOT, name)), name).toBe(true);
        else for (const { id } of SCAFFOLDS) expect(testsOf(id), `${kind} in ${id}`).toContain(name);
      }
    }
  });

  it("is given only for what works, and is the weakest one of its blocks", () => {
    const plan = planOf(["Contact form", "Multilingual site"], { locales: ["en", "pl"] });
    const evidenceFor = (state: BlockState): unknown => {
      const { capabilities } = compare(plan, (found) => found.versions.forEach(({ blocks }) => blocks.forEach((block) => void (block.id === "languages" && (block.state = state))))).completeness;
      const { evidence, by } = capabilities.find(({ id }) => id === "multilingual") ?? {};
      return [evidence, by];
    };
    expect(evidenceFor("complete")).toEqual(["in-this-project", ["tests/pages.test", "check:pages"]]);
    expect(evidenceFor("not-built")).toEqual(["not-tried", []]);
    expect(compare(plan).completeness.capabilities.find(({ id }) => id === "contact-form")).toMatchObject({ state: "implemented", evidence: "not-tried", by: [] });
  });
});

describe("the limitations", () => {
  it("say for each id where it is built, or that the client or a decision is waited for", () => {
    for (const [id, limitation] of Object.entries(LIMITATIONS)) expect(LimitationSchema.safeParse({ id, description: "x", about: [], ...limitation }).success, id).toBe(true);
  });

  it("are the same for a dry run and for a site of which nothing is built, but for what only the site can tell", () => {
    const loaded = loadBriefFile(join(ROOT, "examples/briefs/clinic-modernization.yaml"));
    if (!loaded.ok) throw new Error(loaded.pretty);
    const plan = buildPlan(loaded.brief);
    const hosting = { status: "compatible", hostingId: "vercel", message: "" } as const;
    const dry = limitationsOf(plan, hosting, null);
    const found = foundFor(plan, "no-content");
    for (const { blocks } of found.versions) for (const block of blocks) if (block.id === "languages") block.state = "complete";
    for (const { id, blocks } of plan.site.pages) for (const block of blocks) if (block.capability !== null) for (const { locale } of plan.site.pages[0]?.versions ?? []) blockAt(found, id, block.id, locale).state = "not-built";
    const built = limitationsOf(plan, hosting, completenessOf(plan, found).completeness);
    const others = (limitations: typeof dry) => limitations.map(({ id, description }) => [id, id === "texts-missing" ? "" : description]);
    expect(others(built)).toEqual(others(dry));
    const texts = [dry, built].map((limitations) => limitations.find(({ id }) => id === "texts-missing")?.description);
    expect(texts).toEqual(["The plan gives the pages no content: a notice will stand in the place of each part", "These pages are there, but without all of their content: where a part has none, a notice stands in its place"]);
  });

  it("name no page as one without content that is not there at all", () => {
    const plan = planOf(["Contact form", "Our history"]);
    const found = foundFor(plan, "no-content");
    for (const { title } of plan.site.pages.flatMap(({ versions }) => versions)) expect(title).toBeDefined();
    const [history] = plan.site.pages.filter(({ id }) => id === "history");
    for (const version of history?.versions ?? []) version.title = null;
    const gone = found.versions.filter(({ page }) => page === "history");
    expect(gone).toHaveLength(1);
    const about = (): string[] => limitationsOf(plan, { status: "compatible", hostingId: "vercel", message: "" }, completenessOf(plan, found).completeness).find(({ id }) => id === "texts-missing")?.about ?? [];
    expect(about()).toContain("history");
    for (const version of gone) Object.assign(version, { status: 404, blocks: [] });
    expect(about()).toContain("home");
    expect(about()).not.toContain("history");
  });

  it("wait for a decision only where the system is not settled, and say otherwise when it is connected", () => {
    const plan = planOf(["Online shop", "News"]);
    const settled = (stack: Partial<ProjectPlan["stack"]>) =>
      limitationsOf({ ...plan, stack: { ...plan.stack, ...stack } }, { status: "compatible", hostingId: "vercel", message: "" }, null)
        .filter(({ id }) => /^(?:cms|commerce)-/.test(id)).map(({ id, disposition, planned }) => [id, disposition, planned]);
    expect(settled({ cms: null, cmsId: null, commerceId: null })).toEqual([["commerce-open", "needs-decision", null]]);
    expect(settled({ cms: "A CMS", cmsId: null, commerceId: "shopify" })).toEqual([["cms-open", "needs-decision", null], ["commerce-unconnected", "later-stage", "Stage III"]]);
    expect(settled({ cms: "Sanity", cmsId: "sanity", commerceId: "shopify" })).toEqual([["cms-source", "later-part", "Stage II, Part III"], ["commerce-unconnected", "later-stage", "Stage III"]]);
    expect(settled({ cms: "Contentful", cmsId: "contentful", commerceId: null })).toEqual([["cms-unconnected", "later-stage", "Stage III"], ["commerce-open", "needs-decision", null]]);
    expect(settled({ cms: "Webflow", cmsId: "webflow", commerceId: null })[0]).toEqual(["cms-builder", "needs-decision", null]);
  });

  it("name nothing to build where every function works", () => {
    const plan = planOf(["Contact form"]);
    const { completeness } = compare(plan);
    expect(limitationsOf(plan, { status: "compatible", hostingId: "vercel", message: "" }, completeness).map(({ id }) => id)).toEqual(["texts-missing"]);
  });
});

describe("the planted defects", () => {
  const variants = SCAFFOLDS.flatMap((scaffold) => scaffold.runtimes.map((runtime) => [`${scaffold.id} ${runtime}`, scaffold, runtime] as const));

  /** What a check finds that asks the site of these two files as the harness does; `isServed` leaves out a page without a route, and `isMarked` says which one has a mark for search engines that it should not have. */
  function foundIn(structure: string, metadata: string, isServed: (id: string) => boolean, isMarked: (id: string) => boolean): FoundPages {
    const { pages, everywhere, indexing } = JSON.parse(structure.slice(structure.indexOf(" = {") + 3, structure.lastIndexOf(";"))) as ProjectPlan["site"] & { indexing: string };
    const expected = JSON.parse(metadata) as ReturnType<typeof projectMetadata>;
    const shown = new Map(pages.filter(({ id }) => isServed(id)).flatMap((page) => page.versions.map((version) => [addressOf(version.locale, version.path, expected.locales), { page, version }] as const)));
    const versions = expected.pages.flatMap((page) => page.versions.map(({ locale, address }): Found => {
      const own = shown.get(address);
      const none: Found = { page: page.id, locale, address, status: 404, lang: null, heading: null, linked: null, noindex: false, description: false, blocks: [], entries: null };
      if (own === undefined) return none;
      const heading = page.type === "home" ? expected.name : own.version.title;
      const headingOf = (titles: PlannedPage["blocks"][number]["titles"]): string | null => {
        const title = titles.find((one) => one.locale === locale)?.title ?? null;
        return title === heading ? null : title;
      };
      const wanted = new Set([...page.blocks, ...expected.everywhere].map(({ id }) => id));
      return {
        ...none, status: 200, lang: locale, heading, linked: page.type === "home" || own.page.navigation !== "none" || !page.linked,
        noindex: own.page.access !== "public" || indexing === "refused" || isMarked(page.id),
        blocks: [...own.page.blocks, ...everywhere].filter(({ id }) => wanted.has(id)).map(({ id, form, needs, titles }) => ({ id, state: "no-content", form: form === null ? null : { id: form, place: "notice" }, needs, heading: headingOf(titles) })),
      };
    }));
    const known = new Set(expected.pages.flatMap((page) => page.versions.map(({ address }) => address)));
    return { versions, unplanned: { pages: [...shown.keys()].filter((address) => !known.has(address) && !address.includes("careers") && !address.includes("kariera")), forms: [] } };
  }

  it.each(variants)("are found by the comparison, each once and nothing else: %s", (_name, scaffold, runtime) => {
    const plan = buildPlan(defectsBrief(scaffold.name, runtime));
    expect([plan.readiness === "blocked", plan.stack.frameworkId, plan.stack.runtime]).toEqual([false, scaffold.id, runtime]);
    const { files, frameworkVersion } = renderScaffold(scaffold, plan);
    const structure = String(files.find(({ path }) => path === STRUCTURE_FILE)?.content);
    const metadata = `${JSON.stringify(projectMetadata(plan, scaffold, { planDigest: "a".repeat(64), frameworkVersion, generatedAt: "2026-12-23T10:00:00.000Z" }), null, 2)}\n`;
    const good = completenessOf(plan, foundIn(structure, metadata, () => true, () => false));
    expect(good).toMatchObject({ problems: [], unplanned: [] });

    const { problems, unplanned } = completenessOf(plan, foundIn(plantInStructure(structure), plantInMetadata(metadata), (id) => id !== "payment-result", (id) => id === "privacy"));
    const expected = expectedPages(runtime);
    expect(misreported(problems.map((line) => line.replace(": ", " :: ")), expected.comparison)).toEqual([]);
    expect(unplanned).toEqual(expected.unplanned);

    // In a folder, with the route of the framework that a server needs, and back again to the byte.
    const project = mkdtempSync(join(base, "planted-"));
    for (const { path, content } of [...files, { path: METADATA_FILE, content: metadata }]) {
      mkdirSync(dirname(join(project, path)), { recursive: true });
      writeFileSync(join(project, path), content);
    }
    const listed = (): string[] => readdirSync(project, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
    const before = listed().map((file) => [file, readFileSync(file, "base64")]);
    const restore = plantPages(project, scaffold.id, runtime);
    expect(before.length - listed().length > 0).toBe(runtime === "server");
    expect(readFileSync(join(project, STRUCTURE_FILE), "utf8")).toBe(plantInStructure(structure));
    restore();
    expect(listed().map((file) => [file, readFileSync(file, "base64")])).toEqual(before);
    // A second time there is no place for them any more.
    writeFileSync(join(project, STRUCTURE_FILE), plantInStructure(structure));
    expect(() => plantPages(project, scaffold.id, runtime)).toThrow(/The site has no page "team"/);
  });
});
