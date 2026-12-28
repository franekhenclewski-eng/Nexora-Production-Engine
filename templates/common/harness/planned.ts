/**
 * The check "pages": asks for every page that nexora.project.json names, in every language, and looks for what has to stand on it.
 * It knows a page only by its HTML: the ids of the blocks, the attributes data-unfinished, data-form and data-needs, and what the
 * page says to search engines. It judges neither texts nor titles. A page that is not for everybody is asked for twice: of a server that
 * opens it for this check, and of one that does not (closed.ts), which has to refuse it.
 */
import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { readPage, reasonOf, TIMEOUT_S, UNKNOWN } from "./links.ts";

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
  /** Who may open it. Search engines may list a page only when everybody may. */
  access: string;
  /** Whether a link has to lead to it from a start page. */
  linked: boolean;
  /** ":entry" in an address stands for the id of an entry. */
  versions: readonly { locale: string; address: string }[];
  blocks: readonly ExpectedBlock[];
}

/** The parts of nexora.project.json that the check needs. */
export interface Expected {
  /** "refused": search engines may list no page of the site. */
  indexing: string;
  pages: readonly ExpectedPage[];
  /** What stands on every page. */
  everywhere: readonly ExpectedBlock[];
}

/** What the check "links" has found: every page, and what links lead to from the start pages (null when it could not tell). */
export interface Reached {
  all: readonly string[];
  linked: readonly string[] | null;
  /** What they lead to only by way of a hidden link. */
  onlyHidden?: readonly string[] | undefined;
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
  /** The first heading in it, with single spaces; null when there is none. */
  heading: string | null;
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
  /** Pages and forms that nexora.project.json does not name. They are no mistake: a page may be added later. One directly below a list is not among them: it counts as an entry. */
  unplanned: { pages: string[]; forms: string[] };
}

/** A page that is not for everybody, as a server that nobody has told to open it is asked for it. */
export interface ClosedPage {
  page: string;
  locale: string;
  address: string;
  /** The ids of its own blocks, and the headings that the open page has in them. */
  blocks: string[];
  titles: string[];
}

/** What stands on an element with an id, and inside it. */
interface Marks {
  isInMain: boolean;
  /** It, or an element around it, has the attribute "hidden". */
  isHidden: boolean;
  /** Nothing in it that is not hidden is a text, a picture, a field or a frame. */
  isEmpty: boolean;
  heading: string | null;
  needs: string[];
  states: string[];
  /** Also one that is hidden inside a block that is not. */
  forms: { id: string; place: "form" | "notice"; isHidden: boolean }[];
}

export interface PageMarks {
  lang: string | null;
  title: string;
  /** The text of each <h1> that has any. */
  headings: string[];
  /** The text of every heading as a whole: a text can stand in several parts ("Our <em>best</em> work"). */
  titles: string[];
  noindex: boolean;
  description: boolean;
  /** By id; more than one where the page gives an id twice. */
  elements: Map<string, Marks[]>;
  /** Every id in data-form. */
  forms: string[];
  /** Each text in it as one line, also in its code. */
  texts: string[];
  /** The addresses with "#" to which its links lead, as written. */
  parts: string[];
}

interface Answer {
  status: number;
  html: string;
}

type Look = Omit<FoundVersion, "page" | "locale" | "address" | "entries">;

const AT_ONCE = 4;
/** Longest text of a page that a result repeats. */
const MAX_TEXT = 200;
/** Longest address of an entry in the result. The closed pages are asked for by it, so a cut one would be another page. */
const MAX_ADDRESS = 2000;
const MAX_UNPLANNED = 40;
const MAX_NEEDS = 50;
const ENTRY = ":entry/";
/** The last part of the address of an entry. One of digits only is a further page of the list. */
const ENTRY_PART = /^(?!\d+\/$)[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Pages for unknown addresses that a build writes under an address of their own. */
const FOR_UNKNOWN: readonly string[] = [UNKNOWN, "/404/", "/_not-found/"];
/** Below a start page: an address that no page has, and without a dot, which would be that of a file. */
const NO_PAGE = "no-such-page/";
const ACCESS: readonly unknown[] = ["public", "guests", "accounts"];
const INDEXING: readonly unknown[] = ["allowed", "refused"];
const HTML = "http://www.w3.org/1999/xhtml";
/** What a visitor sees or uses without a text in it: pictures, films, frames and fields. */
const CONTENTS: ReadonlySet<string> = new Set(["img", "svg", "canvas", "video", "audio", "iframe", "embed", "object", "input", "select", "textarea", "button", "meter", "progress"]);

const cut = (text: string, length = MAX_TEXT): string => text.slice(0, length);
/** What a character is written as in code: "\\u0026" for "&", also in JSON inside a text of code, and as it stands in HTML. */
const ESCAPE = /\\(?:u([\da-f]{4})|x([\da-f]{2})|([^\s]))|&(?:#(\d{1,6})|#x([\da-f]{1,5})|(amp|lt|gt|quot|apos));/gi;
const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** Code writes a text that it hands on inside another text, so a character can be escaped more than once. */
const MAX_ESCAPED = 3;
const withoutEscapes = (text: string): string => {
  let plain = text;
  for (let turn = 0; turn < MAX_ESCAPED; turn++) {
    const next = plain.replace(ESCAPE, (_, long?: string, short?: string, one?: string, decimal?: string, hex?: string, name = "") => {
      if (one !== undefined) return /[nrt]/.test(one) ? " " : one;
      const code = decimal === undefined ? Number.parseInt(long ?? short ?? hex ?? "", 16) : Number(decimal);
      return Number.isNaN(code) ? (NAMED[name.toLowerCase()] ?? "") : code > 0x10ffff ? "" : String.fromCodePoint(code);
    });
    if (next === plain) break;
    plain = next;
  }
  return plain;
};
const inOneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The worse one of two states. */
const worseOf = (one: BlockState, other: BlockState): BlockState => (BLOCK_STATES.indexOf(one) > BLOCK_STATES.indexOf(other) ? one : other);
/** An address as the check "links" has it: encoded, and without what a visitor has asked for in it. */
const pathOf = (address: string): string => new URL(`http://127.0.0.1${address}`).pathname;
/** The address of the list to whose entries this one belongs; null for that of any other page. */
const listOf = (address: string): string | null => (address.endsWith(`/${ENTRY}`) ? pathOf(address.slice(0, -ENTRY.length)) : null);
const wordsOf = (text = ""): string[] => text.split(/\s+/).filter(Boolean);

type Test = (value: unknown) => boolean;
const isText: Test = (value) => typeof value === "string" && value !== "";
const isListOf = (isOne: Test): Test => (value) => Array.isArray(value) && value.every(isOne);
const isWith = (fields: Record<string, Test>): Test => (value) =>
  typeof value === "object" && value !== null && Object.entries(fields).every(([name, isRight]) => isRight((value as Record<string, unknown>)[name]));
const isBlock = isWith({ id: isText, form: (form) => form === null || isText(form), needs: isListOf(isText) });
const isVersion = isWith({ locale: isText, address: (address) => typeof address === "string" && /^\/(?:[^\s/]+\/)*$/.test(address) });
const isPage = isWith({
  id: isText,
  type: isText,
  access: (access) => ACCESS.includes(access),
  linked: (linked) => typeof linked === "boolean",
  // Without one the page would be asked for in no language, and nobody would hear of it.
  versions: (versions) => isListOf(isVersion)(versions) && (versions as unknown[]).length > 0,
  blocks: isListOf(isBlock),
});

/** Reads nexora.project.json, which a person may have changed: a page without one of its fields must not be passed over. */
export function readExpected(text: string): Expected {
  const { indexing, pages, everywhere } = JSON.parse(text) as Partial<Expected>;
  if (!Array.isArray(pages) || pages.length === 0) throw new Error('nexora.project.json has no list of "pages".');
  const wrong = pages.findIndex((page) => !isPage(page));
  if (wrong !== -1) {
    const { id } = (pages[wrong] ?? {}) as Partial<ExpectedPage>;
    throw new Error(
      `nexora.project.json: the page ${id === undefined ? `number ${wrong + 1}` : `"${id}"`} needs id, type, access (public, guests or accounts), linked (true or false), versions ` +
        `(at least one, each with locale, and address with "/" at both ends) and blocks (each with id, form, which may be null, and the list needs).`,
    );
  }
  if (!isListOf(isBlock)(everywhere)) throw new Error('nexora.project.json needs the list "everywhere", in which each block has id, form, which may be null, and the list needs.');
  // Without it nobody would hear that search engines may list a site that is not meant for them.
  if (indexing === undefined || !INDEXING.includes(indexing)) throw new Error('nexora.project.json needs "indexing", which is "allowed" or "refused".');
  return { indexing, pages, everywhere: everywhere ?? [] };
}

/** The addresses of the start page, one for each language. */
export const startsOf = ({ pages }: Expected): string[] => pages.filter(({ type }) => type === "home").flatMap(({ versions }) => versions.map(({ address }) => address));

/** Whether the site has a page that is not for everybody. */
export const hasClosed = ({ pages }: Expected): boolean => pages.some(({ access }) => access !== "public");

/** The pages that are not for everybody, with what must not be seen of them: checkPlanned has found it on the open ones. */
export function closedIn({ pages }: Expected, { versions }: FoundPages): ClosedPage[] {
  return pages.filter(({ access }) => access !== "public").flatMap(({ id, blocks }) => {
    const own = blocks.map((block) => block.id);
    return versions.filter(({ page }) => page === id).flatMap(({ locale, address, entries, blocks: found }) => {
      const titles = found.flatMap(({ id: block, heading }) => (heading !== null && own.includes(block) ? [heading] : []));
      return (entries ? entries.looked : [address]).map((at) => ({ page: id, locale, address: at, blocks: own, titles }));
    });
  });
}

/**
 * Asks for each of these pages as a visitor does whom nobody has let in, and gives a line for what is wrong: another status than 403, an
 * answer that a cache may keep or a search engine may list, and whatever it says of the page. One that is open gives one line.
 */
export async function checkClosed(origin: string, asked: readonly ClosedPage[]): Promise<string[]> {
  const problems: string[] = [];
  for (const { page, locale, address, blocks, titles } of asked) {
    const report = (problem: string): void => void problems.push(`${page}@${locale} ${cut(address)}: ${problem}`);
    try {
      const { status, headers, html } = await ask(origin + address);
      if (status !== 403) {
        report(`is not for everybody, but answered with status ${status}, not 403`);
        continue;
      }
      const { status: ofHead } = await ask(origin + address, "HEAD");
      if (ofHead !== 403) report(`is not for everybody, but a request for its head is answered with status ${ofHead}, not 403`);
      if (!/\bno-store\b/i.test(headers.get("cache-control") ?? "")) report("is closed, but a cache may keep the answer");
      const { noindex, elements, parts, ...shown } = readPlannedPage(html);
      if (!noindex) report("is closed, but search engines may list it, because it has no noindex");
      for (const block of blocks) if (elements.has(block) || parts.includes(`#${block}`) || parts.includes(`${address}#${block}`)) report(`is closed, but names its block "${block}"`);
      // A word such as "Menu" can also stand in the frame, which is the same at an address that no page has.
      const [ofPage, ofFrame] = [shown, readPlannedPage((await ask(origin + address + NO_PAGE)).html)].map(({ texts, titles: headings }) => [...texts, ...headings].map((text) => ({ text, plain: withoutEscapes(text) })));
      for (const title of titles) if (!ofFrame?.some((text) => holds(text, title)) && ofPage?.some((text) => holds(text, title))) report(`is closed, but shows the title "${title}" of a block`);
    } catch (error) {
      report(reasonOf(error));
    }
  }
  return problems;
}

/** Whether a text is this title, which can be cut, or is code in which a string begins with it, however its characters are written there. */
const holds = ({ text, plain }: { text: string; plain: string }, title: string): boolean => cut(text) === title || plain.includes(`"${withoutEscapes(title)}`);

/** The ids of the blocks that belong on each of these pages of the site; a page that is not planned is left out. */
export function blocksOf({ pages, everywhere }: Expected, all: readonly string[]): Map<string, string[]> {
  const paths = new Set(all.map(pathOf));
  const versions = pages.flatMap((page) => page.versions.map(({ address }) => ({ address, list: listOf(address), ids: [...page.blocks, ...everywhere].map(({ id }) => id) })));
  const known = new Map(versions.filter(({ list }) => list === null).map(({ address, ids }) => [pathOf(address), ids]));
  const own = new Map(known);
  for (const { list, ids } of versions) if (list !== null) for (const entry of findEntries(paths, list, known)) own.set(entry, ids);
  return new Map(all.flatMap((address) => {
    const ids = own.get(pathOf(address));
    return ids ? [[address, ids] as const] : [];
  }));
}

/**
 * `found` says what is there, also what is not finished; `problems` has a line for everything that is missing or wrong. One mistake
 * gives one line for each page and language: a page that does not answer, or sends its visitors on, has no further one.
 */
export async function checkPlanned(origin: string, expected: Expected, reached: Reached, load = fetchPage): Promise<{ found: FoundPages; problems: string[] }> {
  const { indexing, pages, everywhere } = expected;
  /** The lines of each version. */
  const problems: string[][] = [];
  const all = new Set(reached.all.map(pathOf));
  const linked = reached.linked && new Set(reached.linked.map(pathOf));
  const onlyHidden = new Set(reached.onlyHidden?.map(pathOf));
  const plannedForms = new Set([...everywhere, ...pages.flatMap(({ blocks }) => blocks)].flatMap(({ form }) => form ?? []));
  /** The forms of all pages. */
  const forms = new Set<string>();
  const jobs = pages.flatMap((page) => page.versions.map(({ locale, address }) => ({ page, locale, address, entriesOf: listOf(address) })));
  const known = new Set(jobs.filter(({ entriesOf }) => entriesOf === null).map(({ address }) => pathOf(address)));

  /** One address of one page. */
  const lookAt = async (address: string, { type, access, blocks, linked: hasToBeLinked }: ExpectedPage, locale: string, report: (problem: string) => void): Promise<Look> => {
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
    // Without a server, a redirect is a page of its own that no visitor sees.
    const { redirect } = readPage(answer.html);
    if (redirect !== undefined) {
      report(`sends its visitors on to ${cut(redirect)}`);
      return { ...nothing, status: answer.status };
    }
    const { lang, title, headings, noindex, description, elements, forms: own } = readPlannedPage(answer.html);
    for (const form of own) forms.add(form);
    if (lang?.toLowerCase() !== locale.toLowerCase()) report(`its language is "${cut(lang ?? "")}"`);
    if (title === "") report("has no title");
    if (headings.length !== 1) report(`has ${headings.length} headings of the first level, not 1`);
    const isUnlisted = access !== "public" || indexing === "refused";
    if (noindex !== isUnlisted) report(isUnlisted ? "search engines may list it, because it has no noindex" : "search engines may not list it, because it has noindex");
    // It may be a page of its own that somebody has added below the list: from its address nobody can tell.
    const hint = type === "entry" && blocks.every(({ id }) => !elements.has(id)) ? ". Every page directly below a list counts as an entry of it, unless nexora.project.json names it as a page" : "";
    const found = [
      ...blocks.flatMap((block) => findBlock(block, elements, true, report, hint) ?? []),
      ...everywhere.flatMap((block) => findBlock(block, elements, false, report) ?? []),
    ];
    if (hasToBeLinked && isLinked === false) report(onlyHidden.has(pathOf(address)) ? "a start page leads to it only by way of a hidden link" : "no link leads to it from a start page");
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
      entries: { found: entries.length, looked: looked.map((entry) => cut(entry, MAX_ADDRESS)) },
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

  // The page for unknown addresses. With a server each language has its own, and one for the address of a file that is missing.
  const ofUnknown: string[] = [];
  for (const address of indexing === "refused" ? [UNKNOWN, ...startsOf(expected).map((start) => start + NO_PAGE)] : []) {
    const answer = await load(origin + address).catch(reasonOf);
    if (typeof answer !== "string" && readPlannedPage(answer.html).noindex) continue;
    // It is the same one everywhere, or made in the same way, so one line is enough.
    ofUnknown.push(`${address}: ${typeof answer === "string" ? answer : "search engines may list the page for unknown addresses, because it has no noindex"}`);
    break;
  }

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
    problems: [...problems.flat(), ...ofUnknown],
  };
}

/** The addresses of the entries below that of their list, in the order in which links lead to them. */
function findEntries(all: ReadonlySet<string>, list: string, known: Pick<ReadonlySet<string>, "has">): string[] {
  return [...all].filter((address) => address.startsWith(list) && ENTRY_PART.test(address.slice(list.length)) && !known.has(address));
}

/** What the page of an entry is held to is the worst one: one without an answer, then one without a block, then by the states of its blocks. */
function badnessOf({ status, blocks }: Look, page: ExpectedPage): number {
  if (status !== 200) return Number.MAX_SAFE_INTEGER;
  const missing = page.blocks.filter(({ id }) => !blocks.some((block) => block.id === id)).length;
  return missing * BLOCK_STATES.length + Math.max(0, ...blocks.map(({ state }) => BLOCK_STATES.indexOf(state)));
}

/** Looks for a block and what belongs to it. One that is not there gives no second line for its form or for what it needs, and an empty one none for its form. */
function findBlock({ id, form, needs }: ExpectedBlock, elements: PageMarks["elements"], hasToBeInMain: boolean, report: (problem: string) => void, hint = ""): FoundBlock | undefined {
  const [marks, ...others] = elements.get(id) ?? [];
  if (!marks) {
    report(`the block "${id}" is missing${hint}`);
    return undefined;
  }
  if (others.length > 0) report(`the block "${id}" is there ${others.length + 1} times`);
  if (hasToBeInMain && !marks.isInMain) report(`the block "${id}" is not in <main>`);
  // What nobody can see is not finished, whatever it says of itself.
  let state: BlockState = marks.isHidden || marks.isEmpty ? "not-built" : "complete";
  if (marks.isHidden) report(`the block "${id}" is hidden`);
  else if (marks.isEmpty) report(`the block "${id}" is empty`);
  for (const value of new Set(marks.states)) {
    const known = BLOCK_STATES.find((one) => one === value && one !== "complete");
    if (!known) report(`the block "${id}" has the unknown state "${cut(value)}"`);
    // What nobody understands must not pass for something better.
    state = worseOf(state, known ?? "unsupported");
  }
  const all = marks.forms.filter((one) => one.id === form);
  // One that nobody sees counts only where there is no other.
  const own = all.some((one) => !one.isHidden) ? all.filter((one) => !one.isHidden) : all;
  // In an empty block it is a part of the same mistake.
  if (!marks.isHidden && !marks.isEmpty && own.length > 0 && own.every((one) => one.isHidden)) {
    report(`the form "${form}" is hidden`);
    state = worseOf(state, "not-built");
  }
  const isNotice = own.length > 0 && own.every(({ place }) => place === "notice");
  if (isNotice && state === "complete") {
    report(`the block "${id}" has only a notice in place of the form "${form}", and no state that says so`);
    state = "not-built";
  }
  if (form !== null && own.length === 0 && !marks.isEmpty) report(`the form "${form}" is missing in the block "${id}"`);
  if (marks.needs.join(" ") !== needs.join(" ")) report(`the block "${id}" does not name what it needs: ${needs.join(" ") || "nothing"}`);
  // The form itself counts, also where a notice stands beside it.
  const shown = own.find(({ place }) => place === "form") ?? own[0] ?? marks.forms.find((one) => ID.test(one.id));
  return {
    id,
    state,
    form: shown ? { id: shown.id, place: shown.place } : null,
    needs: marks.needs.filter((need) => ID.test(need)).slice(0, MAX_NEEDS),
    heading: marks.heading === null ? null : cut(marks.heading),
  };
}

/** What a page says about itself. What stands in a <template> is not on the page. */
export function readPlannedPage(html: string): PageMarks {
  const page: PageMarks = { lang: null, title: "", headings: [], titles: [], noindex: false, description: false, elements: new Map(), forms: [], texts: [], parts: [] };
  let hasTitle = false;
  /** `around` are the marks of the elements with an id in which the node stands. */
  const visit = (node: DefaultTreeAdapterTypes.Node, around: readonly Marks[], isInMain: boolean, isHidden: boolean): void => {
    const fill = (): void => {
      if (!isHidden) for (const marks of around) marks.isEmpty = false;
    };
    if (node.nodeName === "#text" && "value" in node && node.value.trim() !== "") {
      fill();
      page.texts.push(inOneLine(node.value));
    }
    if ("attrs" in node) {
      const { tagName } = node;
      const isHtml = node.namespaceURI === HTML;
      const attributes = new Map(node.attrs.map(({ name, value }) => [name, value]));
      // With "until-found" a search in the page and a link to it open it, so a visitor can reach it as in a closed <details>.
      if (isHtml && attributes.has("hidden") && attributes.get("hidden")?.toLowerCase() !== "until-found") isHidden = true;
      const href = attributes.get("href");
      if (href?.includes("#")) page.parts.push(href);
      const id = attributes.get("id");
      if (id !== undefined) {
        const marks: Marks = { isInMain, isHidden, isEmpty: true, heading: null, needs: wordsOf(attributes.get("data-needs")), states: [], forms: [] };
        page.elements.set(id, [...(page.elements.get(id) ?? []), marks]);
        around = [...around, marks];
      }
      if (CONTENTS.has(tagName) && !(tagName === "input" && attributes.get("type")?.toLowerCase() === "hidden")) fill();
      if (isHtml && /^h[1-6]$/.test(tagName)) {
        const text = inOneLine(textOf(node));
        if (text !== "") {
          page.titles.push(text);
          if (!isHidden) for (const marks of around) marks.heading ??= text;
        }
      }
      const [state, form] = [attributes.get("data-unfinished"), attributes.get("data-form")];
      if (state !== undefined) for (const { states } of around) states.push(state);
      if (form !== undefined) {
        page.forms.push(form);
        for (const { forms } of around) forms.push({ id: form, place: tagName === "form" ? "form" : "notice", isHidden });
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
        // "none" forbids both, to list the page and to follow its links. In "max-image-preview: none" it is the value of something else.
        if (name === "robots" && /(?:^|[\s,])(?:noindex|(?<!:\s*)none)(?:[\s,]|$)/i.test(content)) page.noindex = true;
        if (name === "description" && content.trim() !== "") page.description = true;
      }
    }
    // Their text is code.
    if (node.nodeName === "script" || node.nodeName === "style") {
      page.texts.push(...("childNodes" in node ? node.childNodes : []).flatMap((child) => ("value" in child ? inOneLine(child.value) : [])));
      return;
    }
    if ("childNodes" in node) for (const child of node.childNodes) visit(child, around, isInMain, isHidden);
  };
  // Without scripting, the content of <noscript> is read as elements.
  visit(parse(html, { scriptingEnabled: false }), [], false, false);
  return page;
}

/** The text that a visitor reads in an element. */
function textOf(node: DefaultTreeAdapterTypes.Node): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  if (node.nodeName === "script" || node.nodeName === "style" || !("childNodes" in node)) return "";
  return node.childNodes.map(textOf).join("");
}

async function ask(address: string, method = "GET"): Promise<Answer & { headers: Headers }> {
  const response = await fetch(address, { method, redirect: "manual", headers: { accept: "text/html" }, signal: AbortSignal.timeout(TIMEOUT_S * 1000) });
  return { status: response.status, headers: response.headers, html: await response.text() };
}

/** A redirect is an answer, too: whoever follows the plan has to find the page itself. */
async function fetchPage(address: string): Promise<Answer> {
  const signal = AbortSignal.timeout(TIMEOUT_S * 1000);
  const response = await fetch(address, { redirect: "manual", headers: { accept: "text/html" }, signal });
  const { status } = response;
  // The page for unknown addresses has the status 404.
  if (status === 200 || status === 404) return { status, html: await response.text() };
  await response.body?.cancel();
  return { status, html: "" };
}
