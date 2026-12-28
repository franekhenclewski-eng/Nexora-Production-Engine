import { closesPart, statesIndexing } from "../analysis/access.js";
import { calledPage, languagesOfPage } from "../analysis/page-languages.js";
import { isRefused, statesLanguage } from "../analysis/pages.js";
import {
  CAPABILITY_BLOCKS,
  FORM_BLOCKS,
  languagePrefixes,
  LEGAL_DEPENDENCY,
  MAX_PAGE_VERSIONS,
  pageVersions,
  RESERVED_IDS,
  RESERVED_PATHS,
  TOPIC_IDS,
  topicPlace,
  UNTITLED_BLOCKS,
} from "../knowledge/pages.js";
import { PAGE_ACCESS } from "../types.js";
import type { PlannedBlock, PlannedPage, ProjectPlan, SiteSource } from "../types.js";

/** Pages that lie below themselves, and not those below them. Each page is walked once, so a long chain takes no longer than a flat list. */
function circular(parents: ReadonlyMap<string, string | null>): string[] {
  const walked = new Set<string>();
  const round: string[] = [];
  for (const start of parents.keys()) {
    const way = new Set<string>();
    let at: string | null | undefined = start;
    while (typeof at === "string" && !way.has(at) && !walked.has(at)) {
      way.add(at);
      at = parents.get(at);
    }
    const ids = [...way];
    if (typeof at === "string" && way.has(at)) round.push(...ids.slice(ids.indexOf(at)));
    for (const id of ids) walked.add(id);
  }
  return round;
}

/** Where `site` contradicts itself or another part of the plan; readPlan refuses such a plan. */
export function siteProblems(plan: ProjectPlan): string[] {
  const { pages, everywhere, forms } = plan.site;
  const { locales, capabilities } = plan.profile;
  const problems: string[] = [];
  const twice = (what: string, values: readonly string[]): void => {
    const seen = new Set<string>();
    for (const value of values) {
      if (seen.has(value)) problems.push(`${what} "${value}" occurs more than once`);
      seen.add(value);
    }
  };
  twice("page", pages.map(({ id }) => id));
  twice("form", forms.map(({ id }) => id));
  const byId = new Map(pages.map((page) => [page.id, page]));
  const languages = locales.join();
  const entries = new Map<string | null, number>();
  for (const { type, parent } of pages) if (type === "entry") entries.set(parent, (entries.get(parent) ?? 0) + 1);

  // --- pages and their addresses ---
  const starts = pages.filter(({ type }) => type === "home").length;
  if (starts !== 1) problems.push(`the site has ${starts} start pages, not one`);
  const prefixes = new Set(languagePrefixes(locales));
  const taken = new Map<string, string>();
  const lists = pages.filter(({ type }) => type === "collection");
  const parentOf = ({ type, parent }: PlannedPage): PlannedPage | undefined => (type === "entry" && parent !== null ? byId.get(parent) : undefined);
  for (const page of pages) {
    const said = `page "${page.id}"`;
    const parent = page.parent === null ? undefined : byId.get(page.parent);
    // A page has all languages of the site, unless each wish behind it names only some.
    const spoken = languagesOfPage(page, { pages, topicOf: ({ topic }) => topic, parentOf }, plan.features, locales);
    if (page.versions.map(({ locale }) => locale).join() !== spoken.join()) {
      const why = spoken.length === locales.length ? "each language of the site" : "each language that the brief gives it";
      problems.push(`${said} does not have one version in ${why} (${spoken.join(", ")})`);
    }
    if (page.type !== "entry" && page.versions.length < locales.length && !plan.gaps.some(({ id, question }) => id === "page-languages" && question.includes(calledPage(page)))) {
      problems.push(`${said} lacks a language of the site, and no question names it`);
    }
    if (page.parent !== null && parent === undefined) problems.push(`${said} lies below "${page.parent}", which is not planned`);
    if (page.parent !== null && page.navigation !== "none") problems.push(`${said} lies below another page, so it cannot stand in the navigation`);
    const known = TOPIC_IDS.find((id) => id === page.topic);
    // Basket, sign-in and the like: a control on other pages leads there. Nothing leads to a bespoke function but the menu.
    const byControl = page.type === "function" && known !== undefined && topicPlace(known).navigation === "none";
    if (page.parent === null && page.navigation === "none" && page.type !== "home" && !byControl) {
      problems.push(`${said} stands in no navigation and below no page, and it is no function that a control leads to: nobody would find it`);
    }
    if (page.type === "entry" && parent?.type !== "collection") problems.push(`${said} is an entry, but no collection stands above it`);
    const own = entries.get(page.id) ?? 0;
    if (page.type === "collection" && own !== 1) problems.push(`the collection "${page.id}" has ${own} entry pages, not one`);
    for (const { locale, path, title } of page.versions) {
      const where = `${said}: the address "${path}" (${locale})`;
      const parts = path.split("/");
      const first = parts[0] ?? "";
      const last = parts.at(-1) ?? "";
      if ((path === "") !== (page.type === "home")) problems.push(`${where} is ${path === "" ? "that of the start page" : "not that of a start page"}`);
      if (RESERVED_PATHS.includes(first) || (locale === locales[0] && prefixes.has(first))) problems.push(`${where} is reserved`);
      if ((last === ":entry") !== (page.type === "entry")) problems.push(`${where}: only an entry page ends in ":entry", and each one does`);
      if (parent?.type === "collection" && /^\d+$/.test(last)) problems.push(`${where} is that of a further page of the list`);
      const list = lists.find((one) => one.id !== page.parent && one.versions.some((version) => version.locale === locale && path.startsWith(`${version.path}/`)));
      if (list !== undefined) problems.push(`${where} lies below the list "${list.id}", which is not above it: it would be that of an entry or of a further page`);
      const above = parent?.versions.find((version) => version.locale === locale);
      if (parent !== undefined && above === undefined) problems.push(`${where} is in a language that the page above it does not have`);
      if (above !== undefined && !path.startsWith(`${above.path}/`)) problems.push(`${where} does not lie below that of "${page.parent ?? ""}"`);
      const key = `${locale} ${path}`;
      const other = taken.get(key);
      if (other !== undefined) problems.push(`pages "${other}" and "${page.id}" have the same address "${path}" (${locale})`);
      taken.set(key, page.id);
      if (page.type === "entry" && title !== null) problems.push(`${said} has a title, but that of an entry comes from the content`);
    }
  }
  for (const id of circular(new Map(pages.map((page) => [page.id, page.parent])))) problems.push(`page "${id}" lies below itself`);
  const versions = pageVersions(plan.site);
  if (versions > MAX_PAGE_VERSIONS !== plan.gaps.some(({ id, severity }) => id === "site-size" && severity === "blocking")) {
    problems.push(`the site has ${versions} page versions (at most ${MAX_PAGE_VERSIONS}), which does not agree with the gap "site-size"`);
  }

  // --- who may see the pages ---
  const strictest = PAGE_ACCESS.findLast((access) => pages.some((page) => page.access === access)) ?? "public";
  if (plan.profile.access !== strictest) problems.push(`the profile says that the strictest access is "${plan.profile.access}", but that of the pages is "${strictest}"`);
  if (strictest !== "public") {
    if (plan.stack.runtime !== "server") problems.push(`a page is not open to everybody (${strictest}), but only a server can keep somebody out`);
    if (!pages.some((page) => page.access === "public" && page.topic === "sign-in" && page.blocks.some(({ kind }) => kind === "sign-in"))) {
      problems.push(`a page is not open to everybody (${strictest}), but no public page lets people in`);
    }
  }
  for (const page of pages) {
    if (page.type === "home" && page.access !== "public" && plan.profile.indexing !== "refused") problems.push("the start page is not open to everybody, but search engines may list the site");
    if (page.type === "legal" && page.access !== "public") problems.push(`page "${page.id}" is a legal text, which everybody has to be able to read`);
    const list = page.type === "entry" && page.parent !== null ? byId.get(page.parent) : undefined;
    if (list !== undefined && list.access !== page.access) problems.push(`page "${page.id}" is open to "${page.access}", but its list to "${list.access}"`);
  }

  // --- blocks and forms ---
  const dependencies = new Set(plan.dependencies.map(({ id }) => id));
  const planned = new Set(forms.map(({ id }) => id));
  const shown = new Set<string>();
  const common = new Set(everywhere.map(({ id }) => id));
  const checkBlock = (block: PlannedBlock, where: string, spoken: string): void => {
    const said = `block "${block.id}" ${where}`;
    if (RESERVED_IDS.includes(block.id)) problems.push(`${said} has an id that every page uses`);
    if (FORM_BLOCKS.includes(block.kind) !== (block.form !== null)) problems.push(`${said} is of the kind "${block.kind}" and names ${block.form === null ? "no form" : "a form"}`);
    if (block.form !== null) {
      if (!planned.has(block.form)) problems.push(`${said} shows the form "${block.form}", which is not planned`);
      shown.add(block.form);
    }
    for (const need of block.needs) if (!dependencies.has(need)) problems.push(`${said} needs "${need}", which is no dependency of the plan`);
    if (block.capability !== null) {
      if (!capabilities.includes(block.capability)) problems.push(`${said} has the capability "${block.capability}", which the profile does not`);
      if (!CAPABILITY_BLOCKS[block.capability].includes(block.kind)) problems.push(`${said} is of the kind "${block.kind}", which does not deliver "${block.capability}"`);
    }
    const titled = block.titles.map(({ locale }) => locale).join();
    if (titled !== (UNTITLED_BLOCKS.includes(block.kind) ? "" : spoken)) problems.push(`${said} does not have the titles of its languages`);
  };
  twice("block for every page", everywhere.map(({ id }) => id));
  for (const block of everywhere) {
    checkBlock(block, "on every page", languages);
    const asking = block.sources.map((source) => (source.from === "feature" ? plan.features[source.feature] : undefined));
    if (block.kind === "live-chat" && asking.length > 0 && asking.every((feature) => feature !== undefined && closesPart(feature))) {
      problems.push(`block "${block.id}" stands on every page, but the brief asks for it only behind a door`);
    }
  }
  for (const page of pages) {
    const spoken = page.versions.map(({ locale }) => locale).join();
    twice(`page "${page.id}": block`, page.blocks.map(({ id }) => id));
    for (const block of page.blocks) {
      if (common.has(block.id)) problems.push(`block "${block.id}" stands on page "${page.id}" and on every page`);
      checkBlock(block, `on page "${page.id}"`, spoken);
    }
  }
  for (const id of planned) if (!shown.has(id)) problems.push(`form "${id}" stands on no page`);
  for (const form of forms) twice(`form "${form.id}": field`, form.fields.map(({ id }) => id));
  const switches = everywhere.some(({ kind }) => kind === "languages");
  if (switches !== (locales.length > 1 || capabilities.includes("multilingual"))) {
    problems.push(`the site has ${locales.length} language(s) ${switches ? "and a" : "but no"} choice of the language`);
  }

  // --- the site against the features, the capabilities and the dependencies ---
  const blocks = [...pages.flatMap((page) => page.blocks), ...everywhere];
  const delivered = new Set(blocks.flatMap(({ capability, kind }) => (capability === null ? [] : [`${capability} ${kind}`])));
  for (const capability of capabilities) {
    for (const kind of CAPABILITY_BLOCKS[capability]) if (!delivered.has(`${capability} ${kind}`)) problems.push(`the capability "${capability}" has no block of the kind "${kind}"`);
  }
  const sources: SiteSource[] = [...pages, ...blocks].flatMap((part) => part.sources);
  const featuresOf = (from: readonly SiteSource[]): Set<number> => new Set(from.flatMap((source) => (source.from === "feature" ? [source.feature] : [])));
  const named = featuresOf(sources);
  // What a page says about its sources proves nothing: the start page of a site of one page names every feature.
  const built = featuresOf(blocks.flatMap((block) => block.sources));
  const byFeature = new Set(blocks.flatMap(({ capability, kind, sources: from }) => from.flatMap((source) => (source.from === "feature" ? [`${source.feature} ${capability ?? kind}`] : []))));
  for (const [index, feature] of plan.features.entries()) {
    if (isRefused(feature)) {
      if (named.has(index)) problems.push(`features.${index} is refused in the brief, but the site delivers it`);
      continue;
    }
    if (!(statesLanguage(feature) || statesIndexing(feature) ? named : built).has(index)) problems.push(`features.${index} stands on no page`);
    for (const capability of feature.capabilities) if (!byFeature.has(`${index} ${capability}`)) problems.push(`features.${index} asks for "${capability}", which no block delivers for it`);
    if (feature.custom && !byFeature.has(`${index} custom`)) problems.push(`features.${index} is bespoke, but no block of the kind "custom" is there for it`);
  }
  for (const index of named) if (index >= plan.features.length) problems.push(`the site names features.${index}, which does not exist`);
  for (const source of sources) {
    if (source.from === "capability" && !capabilities.includes(source.capability)) problems.push(`the site names the capability "${source.capability}" as a source, which the profile does not have`);
    if (source.from === "legal" && !dependencies.has(source.dependency)) problems.push(`the site names the dependency "${source.dependency}" as a source, which the plan does not have`);
  }
  if (dependencies.has(LEGAL_DEPENDENCY) && !pages.some((page) => page.type === "legal" && page.sources.some((source) => source.from === "legal" && source.dependency === LEGAL_DEPENDENCY))) {
    problems.push(`the plan needs "${LEGAL_DEPENDENCY}", but no legal page is there for it`);
  }
  return [...new Set(problems)];
}
