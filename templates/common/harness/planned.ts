/**
 * The check "pages": asks for every page that nexora.project.json names, in every language, and looks for what has to stand on it.
 * It knows a page only by its HTML: the ids of the blocks and the attributes data-unfinished, data-form and data-needs. It judges
 * neither texts nor titles.
 */
import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { reasonOf, TIMEOUT_S, UNKNOWN } from "./links.ts";

export interface ExpectedBlock {
  /** Its id in the HTML. */
  id: string;
  form: string | null;
  /** Ids of what it does not work without. */
  needs: readonly string[];
}

export interface ExpectedPage {
  id: string;
  type: string;
  /** Whether a link has to lead to it from a start page. */
  linked: boolean;
  /** ":entry" in an address stands for the id of an entry. */
  versions: readonly { locale: string; address: string }[];
  blocks: readonly ExpectedBlock[];
}

/** The parts of nexora.project.json that the check needs. */
export interface Expected {
  pages: readonly ExpectedPage[];
  /** What stands on every page. */
  everywhere: readonly ExpectedBlock[];
}

/** What the check "links" has found: every page, and what links lead to from the start pages (null when it could not tell). */
export interface Reached {
  all: readonly string[];
  linked: readonly string[] | null;
}

/** From good to bad: where a block has several, the worst one counts. */
const BLOCK_STATES = ["complete", "needs-configuration", "draft", "no-content", "not-built", "unsupported"] as const;
export type BlockState = (typeof BLOCK_STATES)[number];

export interface FoundBlock {
  id: string;
  state: BlockState;
  /** Whether the form itself is there, or a notice in its place. */
  form: { id: string; place: "form" | "notice" } | null;
  needs: string[];
}

export interface FoundVersion {
  page: string;
  locale: string;
  address: string;
  /** Null when there was no answer, or no entry to ask for. */
  status: number | null;
  lang: string | null;
  heading: string | null;
  linked: boolean | null;
  noindex: boolean;
  description: boolean;
  blocks: FoundBlock[];
  /** Only for the page of an entry. */
  entries: { found: number; looked: string[] } | null;
}

export interface FoundPages {
  versions: FoundVersion[];
  /** Pages and forms that nexora.project.json does not name. They are no mistake: a page may be added later. */
  unplanned: { pages: string[]; forms: string[] };
}

/** What stands on an element with an id, and inside it. */
interface Marks {
  isInMain: boolean;
  needs: string[];
  states: string[];
  forms: { id: string; place: "form" | "notice" }[];
}

export interface PageMarks {
  lang: string | null;
  title: string;
  /** The text of each <h1> that has any. */
  headings: string[];
  noindex: boolean;
  description: boolean;
  /** By id; more than one where the page gives an id twice. */
  elements: Map<string, Marks[]>;
  /** Every id in data-form. */
  forms: string[];
}

interface Answer {
  status: number;
  html: string;
}

type Look = Omit<FoundVersion, "page" | "locale" | "address" | "entries">;

const AT_ONCE = 4;
/** Longest text of a page that a result repeats. */
const MAX_TEXT = 200;
const MAX_UNPLANNED = 40;
const MAX_NEEDS = 50;
const ENTRY = ":entry/";
/** The last part of the address of an entry. One of digits only is a further page of the list. */
const ENTRY_PART = /^(?!\d+\/$)[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Pages for unknown addresses that a build writes under an address of their own. */
const FOR_UNKNOWN: readonly string[] = [UNKNOWN, "/404/", "/_not-found/"];
const HTML = "http://www.w3.org/1999/xhtml";

const cut = (text: string, length = MAX_TEXT): string => text.slice(0, length);
const inOneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const wordsOf = (text = ""): string[] => text.split(/\s+/).filter(Boolean);

type Test = (value: unknown) => boolean;
const isText: Test = (value) => typeof value === "string" && value !== "";
const isListOf = (isOne: Test): Test => (value) => Array.isArray(value) && value.every(isOne);
const isWith = (fields: Record<string, Test>): Test => (value) =>
  typeof value === "object" && value !== null && Object.entries(fields).every(([name, isRight]) => isRight((value as Record<string, unknown>)[name]));
const isBlock = isWith({ id: isText, form: (form) => form === null || isText(form), needs: isListOf(isText) });
const isPage = isWith({
  id: isText,
  type: isText,
  linked: (linked) => typeof linked === "boolean",
  versions: isListOf(isWith({ locale: isText, address: (address) => typeof address === "string" && /^\/(?:[^\s/]+\/)*$/.test(address) })),
  blocks: isListOf(isBlock),
});

/** Reads nexora.project.json, which a person may have changed: a page without one of its fields must not be passed over. */
export function readExpected(text: string): Expected {
  const { pages, everywhere } = JSON.parse(text) as Partial<Expected>;
  if (!Array.isArray(pages) || pages.length === 0) throw new Error('nexora.project.json has no list of "pages".');
  const wrong = pages.findIndex((page) => !isPage(page));
  if (wrong !== -1) {
    const { id } = (pages[wrong] ?? {}) as Partial<ExpectedPage>;
    throw new Error(
      `nexora.project.json: the page ${id === undefined ? `number ${wrong + 1}` : `"${id}"`} needs id, type, linked (true or false), versions ` +
        `(each with locale, and address with "/" at both ends) and blocks (each with id, form, which may be null, and the list needs).`,
    );
  }
  if (!isListOf(isBlock)(everywhere)) throw new Error('nexora.project.json needs the list "everywhere", in which each block has id, form, which may be null, and the list needs.');
  return { pages, everywhere: everywhere ?? [] };
}

/** The addresses of the start page, one for each language. */
export const startsOf = ({ pages }: Expected): string[] => pages.filter(({ type }) => type === "home").flatMap(({ versions }) => versions.map(({ address }) => address));

/**
 * `found` says what is there, also what is not finished; `problems` has a line for everything that is missing or wrong. One mistake
 * gives one line for each page and language: a page that does not answer has no further one.
 */
export async function checkPlanned(origin: string, expected: Expected, reached: Reached, load = fetchPage): Promise<{ found: FoundPages; problems: string[] }> {
  const { pages, everywhere } = expected;
  /** The lines of each version. */
  const problems: string[][] = [];
  /** As the check "links" has them: encoded, and without what a visitor has asked for in the address. */
  const pathOf = (address: string): string => new URL(origin + address).pathname;
  const all = new Set(reached.all.map(pathOf));
  const linked = reached.linked && new Set(reached.linked.map(pathOf));
  const plannedForms = new Set([...everywhere, ...pages.flatMap(({ blocks }) => blocks)].flatMap(({ form }) => form ?? []));
  /** The forms of all pages. */
  const forms = new Set<string>();
  const jobs = pages.flatMap((page) => page.versions.map(({ locale, address }) => ({ page, locale, address, entriesOf: address.endsWith(`/${ENTRY}`) ? pathOf(address.slice(0, -ENTRY.length)) : null })));
  const known = new Set(jobs.filter(({ entriesOf }) => entriesOf === null).map(({ address }) => pathOf(address)));

  /** One address of one page. */
  const lookAt = async (address: string, { blocks, linked: hasToBeLinked }: ExpectedPage, locale: string, report: (problem: string) => void): Promise<Look> => {
    const isLinked = linked && linked.has(pathOf(address));
    const nothing: Look = { status: null, lang: null, heading: null, linked: isLinked, noindex: false, description: false, blocks: [] };
    const answer = await load(origin + address).catch(reasonOf);
    if (typeof answer === "string") {
      report(answer);
      return nothing;
    }
    if (answer.status !== 200) {
      report(`answered with status ${answer.status}, not 200`);
      return { ...nothing, status: answer.status };
    }
    const { lang, title, headings, noindex, description, elements, forms: own } = readPlannedPage(answer.html);
    for (const form of own) forms.add(form);
    if (lang?.toLowerCase() !== locale.toLowerCase()) report(`its language is "${cut(lang ?? "")}"`);
    if (title === "") report("has no title");
    if (headings.length !== 1) report(`has ${headings.length} headings of the first level, not 1`);
    const found = [
      ...blocks.flatMap((block) => findBlock(block, elements, true, report) ?? []),
      ...everywhere.flatMap((block) => findBlock(block, elements, false, report) ?? []),
    ];
    if (hasToBeLinked && isLinked === false) report("no link leads to it from a start page");
    return { status: 200, lang: lang === null ? null : cut(lang, 100), heading: headings[0] === undefined ? null : cut(headings[0]), linked: isLinked, noindex, description, blocks: found };
  };

  const lookAtJob = async ({ page, locale, address, entriesOf }: (typeof jobs)[number], index: number): Promise<FoundVersion> => {
    const lines: string[] = [];
    problems[index] = lines;
    const look = (at: string): Promise<Look> => lookAt(at, page, locale, (problem) => void lines.push(`${page.id}@${locale} ${cut(at)}: ${problem}`));
    const version = { page: page.id, locale, address };
    if (entriesOf === null) return { ...version, ...(await look(address)), entries: null };
    const entries = findEntries(all, entriesOf, known);
    const looked = [...new Set([entries[0], entries.at(-1), entries.toSorted((a, b) => b.length - a.length)[0]])].filter((entry) => entry !== undefined);
    const looks: Look[] = [];
    for (const entry of looked) looks.push(await look(entry));
    const [worst] = looks.toSorted((a, b) => badnessOf(b, page) - badnessOf(a, page));
    return {
      ...version,
      ...(worst ?? { status: null, lang: null, heading: null, linked: null, noindex: false, description: false, blocks: [] }),
      entries: { found: entries.length, looked: looked.map((entry) => cut(entry)) },
    };
  };

  const versions: FoundVersion[] = [];
  // Shared by all of them, so each job is taken once.
  const queue = jobs.entries();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const [index, job] of queue) versions[index] = await lookAtJob(job, index);
    }),
  );

  const lists = jobs.flatMap(({ entriesOf }) => entriesOf ?? []);
  const ofEntries = new Set(lists.flatMap((list) => findEntries(all, list, known)));
  const isFurtherPage = (address: string): boolean => lists.some((list) => address.startsWith(list) && /^\d+\/$/.test(address.slice(list.length)));
  // Sorted, because the pages answer in no certain order.
  const unplannedForms = [...forms].filter((form) => !plannedForms.has(form)).map((form) => cut(form, 100)).sort().slice(0, MAX_UNPLANNED);
  const unplanned: string[] = [];
  for (const address of all) {
    if (known.has(address) || ofEntries.has(address) || isFurtherPage(address) || FOR_UNKNOWN.includes(address)) continue;
    // The page for unknown addresses of a language, for example.
    if ((await load(origin + address).catch(() => undefined))?.status === 404) continue;
    if (unplanned.push(cut(address, 500)) === MAX_UNPLANNED) break;
  }
  return {
    found: { versions, unplanned: { pages: unplanned, forms: unplannedForms } },
    problems: problems.flat(),
  };
}

/** The addresses of the entries below that of their list, in the order in which links lead to them. */
function findEntries(all: ReadonlySet<string>, list: string, known: ReadonlySet<string>): string[] {
  return [...all].filter((address) => address.startsWith(list) && ENTRY_PART.test(address.slice(list.length)) && !known.has(address));
}

/** What the page of an entry is held to is the worst one: one without an answer, then one without a block, then by the states of its blocks. */
function badnessOf({ status, blocks }: Look, page: ExpectedPage): number {
  if (status !== 200) return Number.MAX_SAFE_INTEGER;
  const missing = page.blocks.filter(({ id }) => !blocks.some((block) => block.id === id)).length;
  return missing * BLOCK_STATES.length + Math.max(0, ...blocks.map(({ state }) => BLOCK_STATES.indexOf(state)));
}

/** Looks for a block and what belongs to it. One that is not there gives no second line for its form or for what it needs. */
function findBlock({ id, form, needs }: ExpectedBlock, elements: PageMarks["elements"], hasToBeInMain: boolean, report: (problem: string) => void): FoundBlock | undefined {
  const [marks, ...others] = elements.get(id) ?? [];
  if (!marks) {
    report(`the block "${id}" is missing`);
    return undefined;
  }
  if (others.length > 0) report(`the block "${id}" is there ${others.length + 1} times`);
  if (hasToBeInMain && !marks.isInMain) report(`the block "${id}" is not in <main>`);
  let state: BlockState = "complete";
  for (const value of new Set(marks.states)) {
    const known = BLOCK_STATES.find((one) => one === value && one !== "complete");
    if (!known) report(`the block "${id}" has the unknown state "${cut(value)}"`);
    // What nobody understands must not pass for something better.
    const read = known ?? "unsupported";
    if (BLOCK_STATES.indexOf(read) > BLOCK_STATES.indexOf(state)) state = read;
  }
  const own = marks.forms.filter((one) => one.id === form);
  if (form !== null && own.length === 0) report(`the form "${form}" is missing in the block "${id}"`);
  if (marks.needs.join(" ") !== needs.join(" ")) report(`the block "${id}" does not name what it needs: ${needs.join(" ") || "nothing"}`);
  return {
    id,
    state,
    // The form itself counts, also where a notice stands beside it.
    form: own.find(({ place }) => place === "form") ?? own[0] ?? marks.forms.find((one) => ID.test(one.id)) ?? null,
    needs: marks.needs.filter((need) => ID.test(need)).slice(0, MAX_NEEDS),
  };
}

/** What a page says about itself. What stands in a <template> is not on the page. */
export function readPlannedPage(html: string): PageMarks {
  const page: PageMarks = { lang: null, title: "", headings: [], noindex: false, description: false, elements: new Map(), forms: [] };
  let hasTitle = false;
  /** `around` are the marks of the elements with an id in which the node stands. */
  const visit = (node: DefaultTreeAdapterTypes.Node, around: readonly Marks[], isInMain: boolean): void => {
    if ("attrs" in node) {
      const { tagName } = node;
      const isHtml = node.namespaceURI === HTML;
      const attributes = new Map(node.attrs.map(({ name, value }) => [name, value]));
      const id = attributes.get("id");
      if (id !== undefined) {
        const marks: Marks = { isInMain, needs: wordsOf(attributes.get("data-needs")), states: [], forms: [] };
        page.elements.set(id, [...(page.elements.get(id) ?? []), marks]);
        around = [...around, marks];
      }
      const [state, form] = [attributes.get("data-unfinished"), attributes.get("data-form")];
      if (state !== undefined) for (const { states } of around) states.push(state);
      if (form !== undefined) {
        page.forms.push(form);
        for (const { forms } of around) forms.push({ id: form, place: tagName === "form" ? "form" : "notice" });
      }
      if (isHtml && tagName === "html") page.lang = attributes.get("lang") ?? null;
      if (isHtml && tagName === "main") isInMain = true;
      if (isHtml && tagName === "title" && !hasTitle) {
        hasTitle = true;
        page.title = inOneLine(textOf(node));
      }
      if (isHtml && tagName === "h1") {
        const text = inOneLine(textOf(node));
        if (text !== "") page.headings.push(text);
      }
      if (isHtml && tagName === "meta") {
        const [name, content = ""] = [attributes.get("name")?.trim().toLowerCase(), attributes.get("content")];
        if (name === "robots" && /(?:^|[\s,])noindex(?:[\s,]|$)/i.test(content)) page.noindex = true;
        if (name === "description" && content.trim() !== "") page.description = true;
      }
    }
    if ("childNodes" in node) for (const child of node.childNodes) visit(child, around, isInMain);
  };
  // Without scripting, the content of <noscript> is read as elements.
  visit(parse(html, { scriptingEnabled: false }), [], false);
  return page;
}

/** The text that a visitor reads in an element. */
function textOf(node: DefaultTreeAdapterTypes.Node): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  if (node.nodeName === "script" || node.nodeName === "style" || !("childNodes" in node)) return "";
  return node.childNodes.map(textOf).join("");
}

/** A redirect is an answer, too: whoever follows the plan has to find the page itself. */
async function fetchPage(address: string): Promise<Answer> {
  const signal = AbortSignal.timeout(TIMEOUT_S * 1000);
  const response = await fetch(address, { redirect: "manual", headers: { accept: "text/html" }, signal });
  const { status } = response;
  if (status === 200) return { status, html: await response.text() };
  await response.body?.cancel();
  return { status, html: "" };
}
