/**
 * What a built site has of its plan (ADR-0009, decision 4). The check `pages` of the harness says what it found (FoundPagesSchema);
 * completenessOf compares that with the plan itself, never with a file of the project. Pure: no file, no process, no clock. It
 * imports only the plan's types and src/knowledge/, so that everybody who judges a project can use it.
 */
import { z } from "zod";
import { KEBAB_CASE_ID } from "../knowledge/identifiers.js";
import { MAX_PAGE_VERSIONS, NAMED_LANGUAGES } from "../knowledge/pages.js";
import { PAGE_TYPES } from "../types.js";
import type { BlockKind, PlannedBlock, PlannedPage, PlannedSite, ProjectPlan } from "../types.js";

const Id = z.string().regex(KEBAB_CASE_ID);
const Count = z.int().nonnegative();
/** Counted first: to judge a long list of wrong entries one by one takes seconds. */
export const listOf = <T extends z.ZodType>(entry: T, max: number) => z.array(z.unknown()).max(max, { abort: true }).pipe(z.array(entry));

/**
 * What `data-unfinished` says of a block, from good to bad; `complete` is a block without that mark. The worst one of several
 * counts.
 */
export const BLOCK_STATES = ["complete", "needs-configuration", "draft", "no-content", "not-built", "unsupported"] as const;
export type BlockState = (typeof BLOCK_STATES)[number];

/** Most characters of a heading that the check keeps. */
const MAX_HEADING_LENGTH = 200;

const FoundBlockSchema = z.object({
  id: Id,
  state: z.enum(BLOCK_STATES),
  /** The place of its form: the form itself, or the notice that stands for it. Null without `data-form`. */
  form: z.object({ id: Id, place: z.enum(["form", "notice"]) }).nullable(),
  /** What `data-needs` names. */
  needs: z.array(Id).max(50),
  /** The first heading in it, with single spaces; null when there is none. */
  heading: z.string().max(MAX_HEADING_LENGTH).nullable(),
});

const FoundVersionSchema = z.object({
  page: Id,
  locale: z.string().min(1),
  /** As in nexora.project.json, ":entry" included. */
  address: z.string(),
  /** Null when there was no answer, or no entry to ask for. */
  status: z.int().nullable(),
  lang: z.string().max(100).nullable(),
  /** The first <h1>, with single spaces. */
  heading: z.string().max(MAX_HEADING_LENGTH).nullable(),
  /** Whether links alone lead to it from a start page; null when the check `links` could not tell. */
  linked: z.boolean().nullable(),
  noindex: z.boolean(),
  description: z.boolean(),
  /** The blocks that this page, or every page, should have and that are there. */
  blocks: listOf(FoundBlockSchema, 1000),
  /** Only for the page of an entry: how many there are, and the addresses of those that were looked at. */
  entries: z.object({ found: Count, looked: z.array(z.string().max(2000)).max(3) }).nullable(),
});

/** What the check `pages` of a project found: `pages` in .harness/result.json. */
export const FoundPagesSchema = z.object({
  // MAX_PAGE_VERSIONS does not count the pages of entries, of which each list has one.
  versions: listOf(FoundVersionSchema, 2 * MAX_PAGE_VERSIONS),
  /** Addresses of pages that no planned one has, and ids of forms that are not planned. */
  unplanned: z.object({ pages: z.array(z.string().max(500)).max(40), forms: z.array(z.string().max(100)).max(40) }),
});
export type FoundPages = z.infer<typeof FoundPagesSchema>;
type FoundVersion = FoundPages["versions"][number];

const Reason = z.enum(["not-built", "needs-content"]).nullable();
const reasoned = ({ state, reason }: { state: string; reason: string | null }): boolean => (state === "incomplete") === (reason !== null);
const REASONED = { path: ["reason"], message: "belongs to the state incomplete, and only to it" };
/** The states of a function or a connection. */
const PartState = z.enum(["implemented", "needs-configuration", "incomplete", "unsupported"]);

/** A text that is a draft or missing; one of a block that stands on every page is named once, on the start page. */
const OpenTextSchema = z.object({
  page: Id,
  /** Null for the title of the page. */
  block: Id.nullable(),
  locale: z.string(),
  what: z.enum(["text", "title"]),
});

const VersionSchema = z
  .object({
    page: Id,
    locale: z.string(),
    address: z.string(),
    type: z.enum(PAGE_TYPES),
    /** `missing`: the page, or a part of it that has to be there, is not. */
    state: z.enum(["complete", "needs-configuration", "incomplete", "unsupported", "missing"]),
    reason: Reason,
    missingBlocks: z.array(Id),
    missingForms: z.array(Id),
    /** Its blocks that are there and not complete. */
    open: z.array(z.object({ block: Id, state: z.enum(BLOCK_STATES) })),
    /** False for a page that only a control or another system opens; null when nobody could tell. */
    linked: z.boolean().nullable(),
    /** Only for the page of an entry. */
    entries: z.object({ found: Count, looked: z.array(z.string()) }).nullable(),
  })
  .refine(reasoned, REASONED);

/** What the plan asks for, in pages, their versions in each language (the page of an entry counts as one) and forms. */
export const PlannedCountsSchema = z.object({ pages: Count, versions: Count, forms: Count });

/** The six places of the result of a generation (ADR-0009). Everything stands in the order of the plan. */
export const CompletenessSchema = z.object({
  pages: z
    .object({
      planned: PlannedCountsSchema,
      // Versions of pages.
      complete: Count,
      needsConfiguration: Count,
      incomplete: Count,
      unsupported: Count,
      missing: Count,
      versions: z.array(VersionSchema),
    })
    .refine(({ planned, complete, needsConfiguration, incomplete, unsupported, missing, versions }) =>
      planned.versions === versions.length && planned.versions === complete + needsConfiguration + incomplete + unsupported + missing, { path: ["planned"], message: "does not agree with the versions" }),
  capabilities: z.array(
    z
      .object({
        /** A capability of the plan, or "feature-<index>" for a bespoke function, whose name is the client's text. */
        id: Id,
        kind: z.enum(["capability", "custom"]),
        state: PartState,
        reason: Reason,
        pages: z.array(Id),
        /** Where it was tried: a mark in a page says that it is there, not that it works. */
        evidence: z.enum(["in-this-project", "in-engine-trials", "not-tried"]),
        /** The tests by name; empty for "not-tried". */
        by: z.array(z.string()),
      })
      .refine(reasoned, REASONED),
  ),
  integrations: z.array(
    z
      .object({
        /** Its id in plan.dependencies. */
        id: Id,
        providerId: Id.nullable(),
        state: PartState,
        reason: Reason,
        /** The environment variables that it reads. */
        variables: z.array(z.string()),
        pages: z.array(Id),
      })
      .refine(reasoned, REASONED),
  ),
  /** Places for the client's files, in any language. */
  assets: z.object({ needed: z.array(z.object({ page: Id, block: Id, kind: z.enum(["picture", "media", "document"]) })), placed: Count, missing: Count }),
  content: z.object({ drafts: z.array(OpenTextSchema), missing: z.array(OpenTextSchema) }),
  locales: z.array(
    z.object({
      locale: z.string(),
      state: z.enum(["complete", "draft", "incomplete"]),
      openTexts: Count,
      openTitles: Count,
      /** Whether the words of the interface, such as "Menu", are there in this language. */
      interfaceWords: z.boolean(),
    }),
  ),
});
export type Completeness = z.infer<typeof CompletenessSchema>;
type Version = Completeness["pages"]["versions"][number];
type OpenText = z.infer<typeof OpenTextSchema>;

type Evidence = Pick<Completeness["capabilities"][number], "evidence" | "by">;
const NOT_TRIED: Evidence = { evidence: "not-tried", by: [] };
/**
 * Where a kind of block is tried: names of tests of a project (without the ending, which depends on the framework), of its checks
 * ("check:<id>") or of trials of the engine. A line changes only together with the test that it names.
 */
export const EVIDENCE: Readonly<Record<BlockKind, Evidence>> = {
  text: NOT_TRIED,
  contact: NOT_TRIED,
  gallery: NOT_TRIED,
  media: NOT_TRIED,
  map: NOT_TRIED,
  downloads: NOT_TRIED,
  outside: NOT_TRIED,
  entries: NOT_TRIED,
  entry: NOT_TRIED,
  products: NOT_TRIED,
  product: NOT_TRIED,
  cart: NOT_TRIED,
  checkout: NOT_TRIED,
  payment: NOT_TRIED,
  result: NOT_TRIED,
  form: NOT_TRIED,
  booking: NOT_TRIED,
  search: NOT_TRIED,
  "sign-in": NOT_TRIED,
  account: NOT_TRIED,
  "live-chat": NOT_TRIED,
  analytics: NOT_TRIED,
  editing: NOT_TRIED,
  languages: { evidence: "in-this-project", by: ["tests/pages.test", "check:pages"] },
  custom: NOT_TRIED,
};
const EVIDENCE_FROM_WEAK = ["not-tried", "in-engine-trials", "in-this-project"] as const;

/** The environment variables of each dependency that the site is connected to. A step that builds a connection adds its line. */
const INTEGRATION_VARIABLES: Readonly<Record<string, readonly string[]>> = {};

/** The kinds of blocks that show a file of the client. */
const ASSETS: Partial<Record<BlockKind, Completeness["assets"]["needed"][number]["kind"]>> = { gallery: "picture", product: "picture", media: "media", downloads: "document" };

/** What the state of a block makes of the page or the function that it belongs to. */
const STATE_OF = {
  complete: { state: "complete", reason: null },
  "needs-configuration": { state: "needs-configuration", reason: null },
  draft: { state: "incomplete", reason: "needs-content" },
  "no-content": { state: "incomplete", reason: "needs-content" },
  "not-built": { state: "incomplete", reason: "not-built" },
  unsupported: { state: "unsupported", reason: null },
} as const satisfies Record<BlockState, Pick<Version, "state" | "reason">>;

const worst = (states: readonly BlockState[]): BlockState => BLOCK_STATES[Math.max(0, ...states.map((state) => BLOCK_STATES.indexOf(state)))] ?? "unsupported";
const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

/** The address of a page. The start page of the first language is "/", of any other one "/<language>/". */
export const addressOf = (locale: string, path: string, locales: readonly string[]): string =>
  ["", ...(locale === locales[0] ? [] : [locale.toLowerCase()]), ...(path === "" ? [] : [path]), ""].join("/");

/**
 * The pages that no link of a project leads to: they are opened by a control, such as the basket, or by another system. Header and
 * footer name the pages of the top level that have a place there, and each page those below it. A page of an entry is none of them.
 */
export function pagesWithoutLink({ pages }: PlannedSite): PlannedPage[] {
  const isLinked = ({ type, navigation, parent }: PlannedPage): boolean => {
    if (type === "home" || (parent === null && navigation !== "none")) return true;
    const above = pages.find(({ id }) => id === parent);
    return above !== undefined && isLinked(above);
  };
  return pages.filter((page) => page.type !== "entry" && !isLinked(page));
}

/** Whether the engine has words of the interface in this language. */
export const hasInterfaceWords = (locale: string): boolean => NAMED_LANGUAGES.some((language) => language === locale.toLowerCase().split("-")[0]);

/** For the time before the check has run, and for a dry run. */
export const plannedCounts = ({ site: { pages, forms } }: ProjectPlan): z.infer<typeof PlannedCountsSchema> => ({
  pages: pages.length,
  versions: pages.reduce((sum, { versions }) => sum + versions.length, 0),
  forms: forms.length,
});

/** The form in which two headings are compared: a page has single spaces, no half of a character, and may compose its characters in another way. Cut first, as the check does: that can leave half of a character. */
const comparable = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, MAX_HEADING_LENGTH).replace(/\p{Surrogate}/gu, "\ufffd").normalize("NFC");

/** One version of a page as it was found. */
interface Look {
  page: PlannedPage;
  version: Version;
  problems: string[];
  /** The planned blocks that it shows, with their state; one that is missing counts as not built. */
  blocks: { block: PlannedBlock; state: BlockState }[];
}

function lookAt({ project, site, profile }: ProjectPlan, page: PlannedPage, planned: PlannedPage["versions"][number], found: readonly FoundVersion[], isLinked: boolean): Look {
  const { locale, title } = planned;
  const address = addressOf(locale, planned.path, profile.locales);
  const own = [...page.blocks, ...site.everywhere];
  const [one] = found;
  const base = { page: page.id, locale, address, type: page.type, missingBlocks: [], missingForms: [], open: [], linked: one?.linked ?? null, entries: one?.entries ?? null };
  const where = `${page.id}@${locale} ${address}`;
  /** Nothing else is known of such a page, so nothing else is said of it. */
  const missing = (problem: string): Look => ({
    page,
    version: { ...base, state: "missing", reason: null },
    problems: [`${where}: ${problem}`],
    blocks: own.map((block) => ({ block, state: "not-built" })),
  });
  if (one === undefined) return missing("the check did not look for it");
  if (found.length > 1) return missing(`the check looked for it ${found.length} times`);
  if (one.address !== address) return missing(`the check looked at ${one.address}`);
  if (page.type === "entry" && one.entries?.found === 0) {
    // There is nothing to look at yet. The blocks of every page are seen on the others.
    return { page, version: { ...base, state: "incomplete", reason: "needs-content" }, problems: [], blocks: page.blocks.map((block) => ({ block, state: "no-content" })) };
  }
  if (one.status !== 200) return missing(one.status === null ? "there was no answer" : `answered with status ${one.status}`);

  const problems: string[] = [];
  /** Another heading than in the plan, or another word to search engines: that part of the site is there all the same. */
  const others: string[] = [];
  const isAnother = (shown: string | null, expected: string): boolean => comparable(shown ?? "") !== comparable(expected);
  // The title of an entry is that of the entry, and an unknown one is an open point, not another page.
  const heading = page.type === "home" ? project.name : page.type === "entry" ? null : title;
  if (heading !== null && isAnother(one.heading, heading)) others.push("its heading is not the title in the plan");
  const missingBlocks: string[] = [];
  const missingForms: string[] = [];
  const blocks = own.map((block): Look["blocks"][number] => {
    const shown = one.blocks.find(({ id }) => id === block.id);
    if (shown === undefined) {
      missingBlocks.push(block.id);
      if (block.form !== null) missingForms.push(block.form);
      problems.push(`the block "${block.id}" is missing`);
      return { block, state: "not-built" };
    }
    if (block.form !== null && shown.form?.id !== block.form) {
      missingForms.push(block.form);
      problems.push(`the form "${block.form}" is missing`);
    }
    if (shown.needs.join(" ") !== block.needs.join(" ")) problems.push(`the block "${block.id}" does not name what it needs`);
    const ownTitle = block.titles.find((given) => given.locale === locale)?.title ?? null;
    // A page does not repeat its heading above a block of the same title, so the first heading there is one of the content.
    const isLeftOut = ownTitle !== null && [heading, one.heading].some((of) => of !== null && !isAnother(of, ownTitle));
    if (ownTitle !== null && !isLeftOut && isAnother(shown.heading, ownTitle)) others.push(`the heading of the block "${block.id}" is not its title in the plan`);
    // The two marks of a notice and of a finished block contradict each other, and the worse one counts.
    const isOnlyNotice = block.form !== null && shown.form?.place === "notice" && shown.state === "complete";
    return { block, state: isOnlyNotice ? "not-built" : shown.state };
  });
  if (isLinked && one.linked === false) problems.push("no link leads to it");
  if (one.lang?.toLowerCase() !== locale.toLowerCase()) problems.push("its language is another one");
  const isUnlisted = page.access !== "public" || profile.indexing === "refused";
  if (one.noindex !== isUnlisted) others.push(isUnlisted ? "search engines may list it" : "search engines may not list it");
  const isMissing = problems.length > 0;
  problems.push(...others);

  const lacksTitle = [...(["home", "entry"].includes(page.type) ? [] : [title]), ...own.flatMap(({ titles }) => titles.filter((given) => given.locale === locale).map((given) => given.title))].includes(null);
  const state = worst([...blocks.map((block) => block.state), ...(lacksTitle ? (["no-content"] as const) : [])]);
  return {
    page,
    version: {
      ...base,
      ...(isMissing ? { state: "missing", reason: null } : STATE_OF[state]),
      missingBlocks,
      missingForms,
      open: blocks.flatMap(({ block: { id }, state: of }) => (of === "complete" || missingBlocks.includes(id) ? [] : [{ block: id, state: of }])),
    },
    problems: problems.map((problem) => `${where}: ${problem}`),
    blocks,
  };
}

/**
 * Compares what the check found with the plan, joined by the id of the page and the language, never by address or title. A problem
 * stops the project; it holds ids, languages and addresses, and no other word of the client. `unplanned` is what the site has
 * beyond its plan.
 */
export function completenessOf(plan: ProjectPlan, found: FoundPages): { completeness: Completeness; problems: string[]; unplanned: string[] } {
  const { site, profile, features, dependencies } = plan;
  const keyOf = (page: string, locale: string): string => `${page}@${locale}`;
  const byKey = new Map<string, FoundVersion[]>();
  for (const version of found.versions) byKey.set(keyOf(version.page, version.locale), [...(byKey.get(keyOf(version.page, version.locale)) ?? []), version]);
  const withoutLink = new Set(pagesWithoutLink(site));
  const looks = site.pages.flatMap((page) => page.versions.map((version) => lookAt(plan, page, version, byKey.get(keyOf(page.id, version.locale)) ?? [], !withoutLink.has(page))));
  const planned = new Set(looks.map(({ version }) => keyOf(version.page, version.locale)));

  /** The worst state of these blocks on all pages, and the pages that they stand on. Without a block nothing is built. */
  const stateOf = (isMeant: (block: PlannedBlock) => boolean): { state: z.infer<typeof PartState>; reason: Version["reason"]; pages: string[]; kinds: BlockKind[] } => {
    const meant = looks.flatMap(({ page, blocks }) => blocks.filter(({ block }) => isMeant(block)).map(({ block, state }) => ({ page: page.id, kind: block.kind, state })));
    const { state, reason } = STATE_OF[meant.length === 0 ? "not-built" : worst(meant.map((one) => one.state))];
    return { state: state === "complete" ? "implemented" : state, reason, pages: unique(meant.map(({ page }) => page)), kinds: unique(meant.map(({ kind }) => kind)) };
  };
  const functionOf = (id: string, kind: "capability" | "custom", isMeant: (block: PlannedBlock) => boolean): Completeness["capabilities"][number] => {
    const { kinds, ...rest } = stateOf(isMeant);
    const lines = kinds.map((one) => EVIDENCE[one]);
    const evidence = rest.state === "incomplete" || rest.state === "unsupported" ? "not-tried" : (EVIDENCE_FROM_WEAK.find((level) => lines.some((line) => line.evidence === level)) ?? "not-tried");
    return { id, kind, ...rest, evidence, by: evidence === "not-tried" ? [] : unique(lines.flatMap(({ by }) => by)) };
  };

  const needed = new Set([...site.pages.flatMap(({ blocks }) => blocks), ...site.everywhere].flatMap(({ needs }) => needs));
  const assets = site.pages.flatMap(({ id: page, blocks }) => blocks.flatMap(({ id: block, kind }) => (ASSETS[kind] === undefined ? [] : [{ page, block, kind: ASSETS[kind] }])));

  // Of an entry page without entries nothing was seen; that it has none is said with the page.
  const seen = looks.filter(({ version: { state, entries, type } }) => state !== "missing" && !(type === "entry" && entries?.found === 0));
  const textsOf = (state: BlockState): OpenText[] =>
    seen.flatMap(({ page, version: { locale }, blocks }) =>
      blocks
        .filter((one) => one.state === state && (page.type === "home" || !site.everywhere.includes(one.block)))
        .map(({ block }): OpenText => ({ page: page.id, block: block.id, locale, what: "text" })));
  const titles = site.pages.flatMap((page): OpenText[] =>
    page.versions.flatMap(({ locale, title }) => {
      const blocks = page.type === "home" ? [...page.blocks, ...site.everywhere] : page.blocks;
      const untitled = blocks.filter((block) => block.titles.some((given) => given.locale === locale && given.title === null));
      const own = title === null && page.type !== "home" && page.type !== "entry" ? [null] : [];
      return [...own, ...untitled.map(({ id }) => id)].map((block): OpenText => ({ page: page.id, block, locale, what: "title" }));
    }));
  const content = { drafts: textsOf("draft"), missing: [...textsOf("no-content"), ...titles] };
  const count = (state: Version["state"]): number => looks.filter(({ version }) => version.state === state).length;

  return {
    problems: looks.flatMap(({ problems }) => problems),
    unplanned: unique([...found.versions.filter(({ page, locale }) => !planned.has(keyOf(page, locale))).map(({ address }) => address), ...found.unplanned.pages, ...found.unplanned.forms]),
    completeness: {
      pages: {
        planned: plannedCounts(plan),
        complete: count("complete"),
        needsConfiguration: count("needs-configuration"),
        incomplete: count("incomplete"),
        unsupported: count("unsupported"),
        missing: count("missing"),
        versions: looks.map(({ version }) => version),
      },
      capabilities: [
        ...profile.capabilities.map((id) => functionOf(id, "capability", ({ capability }) => capability === id)),
        ...features.flatMap(({ custom }, index) => (custom ? [functionOf(`feature-${index}`, "custom", ({ sources }) => sources.some((source) => source.from === "feature" && source.feature === index))] : [])),
      ],
      integrations: dependencies
        .filter(({ id }) => needed.has(id))
        .map(({ id, providerId }) => {
          const { state, reason, pages } = stateOf(({ needs }) => needs.includes(id));
          return { id, providerId, state, reason, variables: [...(INTEGRATION_VARIABLES[id] ?? [])], pages };
        }),
      // No step places a file yet.
      assets: { needed: assets, placed: 0, missing: assets.length },
      content,
      locales: profile.locales.map((locale) => {
        const missing = content.missing.filter((text) => text.locale === locale);
        const drafts = content.drafts.filter((text) => text.locale === locale);
        const interfaceWords = hasInterfaceWords(locale);
        const openTitles = missing.filter(({ what }) => what === "title").length;
        return {
          locale,
          state: missing.length > 0 || !interfaceWords ? "incomplete" : drafts.length > 0 ? "draft" : "complete",
          openTexts: missing.length + drafts.length - openTitles,
          openTitles,
          interfaceWords,
        };
      }),
    },
  };
}

/** What is open of the plan, by its ids: a project of which this names nothing has everything that the plan asks for. */
export function openIn({ pages, capabilities, integrations, assets, content, locales }: Completeness): string[] {
  return [
    ...pages.versions.filter(({ state }) => state !== "complete").map(({ page, locale }) => `page ${page}@${locale}`),
    ...capabilities.filter(({ state }) => state !== "implemented").map(({ id }) => `function ${id}`),
    ...integrations.filter(({ state }) => state !== "implemented").map(({ id }) => `connection ${id}`),
    ...(assets.missing > 0 ? [`${assets.missing} files`] : []),
    ...content.drafts.map(({ page, block, locale }) => `draft ${[page, block].filter(Boolean).join("#")}@${locale}`),
    ...content.missing.map(({ page, block, locale, what }) => `${what} ${[page, block].filter(Boolean).join("#")}@${locale}`),
    ...locales.filter(({ state }) => state !== "complete").map(({ locale }) => `language ${locale}`),
  ];
}
