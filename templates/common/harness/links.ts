import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { decode } from "./pages.ts";

/** The built site, running. site.ts starts it inside the harness's own process, so it always ends with it. */
export interface Site {
  origin: string;
  /** Addresses of the pages that the build wrote; one rendered on request is found through a link to it. */
  pages: string[];
}

export interface Resource {
  /** The HTTP status that the site answered with. */
  status?: number;
  /** Why there was no answer. */
  failure?: string;
  /** Where the site sends its visitors on to, as written. */
  redirect?: string | undefined;
  /** The other addresses that the resource refers to, as written. */
  references: string[];
  /** Those of them that a visitor can use: links, forms that ask for a page, and where the page leads after a while. */
  ways?: string[];
  /** The same in what no visitor sees. */
  hiddenWays?: string[];
  /** The addresses that the page gives itself in <link rel="canonical">, as written. */
  canonical?: string[];
  /** What the addresses are relative to, where the page says so. */
  base?: string | undefined;
  /** The ids that a fragment can point to; only an HTML page has them. */
  ids?: Set<string>;
}

interface Problem {
  from: string;
  to: string;
  problem: string;
}

export interface LinkReport {
  /** The HTML pages that were found, the one for unknown addresses among them; where the check stopped, those of the build. */
  pages: string[];
  /** For a person to look at. They are not opened: another site being down is no defect of this one. */
  external: string[];
  problems: Problem[];
  /**
   * The addresses that a visitor reaches from the start pages, these included. Null when nobody has named the start pages, and when
   * the check has stopped at its limit.
   */
  linked: string[] | null;
  /** The further addresses that a start page leads to only by way of a hidden link, where there are any. */
  onlyHidden?: string[];
}

/**
 * An address that no page has. A site that answers it as if it had one would hide every broken link. It lies in a folder:
 * there a relative address on the page for unknown addresses leads nowhere.
 */
export const UNKNOWN = "/no-such-folder/no-such-page.html";

/** Where the check stops: pages made on request, such as those of a calendar, can link to one another without end. */
export const MAX_ADDRESSES = 5000;
/** Browsers give up after 20. */
const MAX_REDIRECTS = 20;
export const TIMEOUT_S = 30;
/**
 * What a browser would run, or once did, instead of opening a page: also a page in the address itself, even one to download, which
 * belongs in a file. An SVG can run code in a frame too, but is left out, as it is a usual picture.
 */
const CODE = /^(?:javascript|vbscript):|^data:\s*(?:text\/(?:html|xml|xsl)|application\/(?:xml|(?:xhtml|rss|atom)\+xml))\s*[;,]/i;
/** What React writes for a form that only its code can send. It is no link. */
const FORM_OF_REACT = "javascript:throw new Error('React form unexpectedly submitted.')";

const THIS_COMPUTER = /^(?:(?:.+\.)?localhost\.?|127\.[\d.]+|0\.0\.0\.0|\[::1?\])$/;

/** What holds an address. An element with a hyphen in its name is one of the site's own, and so are its attributes. */
const addressAttributes = /^(?:[^-]+ (?:href|src)|video poster|object data)$/;
const sourceSetAttributes = /^[^-]+ (?:srcset|imagesrcset)$/;
const addressMetadata = /^(?:og:(?:image|url)|twitter:image)$/i;

/**
 * Follows every internal link, starting from the pages that the build made, and reports the broken ones. `starts` are the addresses
 * of the start page in each language.
 */
export async function checkLinks({ origin, pages }: Site, load = loadResource, starts?: readonly string[]): Promise<LinkReport> {
  const resources = new Map<string, Resource>();
  /** The servers under which the site will be found, as its pages say. */
  const own = new Set<string>();
  /** An address on such a server is one of this site. */
  const toHere = (url: URL | null): URL | null => (url && own.has(url.origin) ? new URL(origin + url.pathname + url.search + url.hash) : url);
  /** At its limit the check has left out an address. */
  let isCut = false;
  const links = [...pages, UNKNOWN].map((page) => ({ from: "the build", to: page, target: URL.parse(page, origin) }));

  const visit = async (target: URL | null, unknown = target?.pathname === UNKNOWN): Promise<void> => {
    const url = toHere(target);
    if (url?.origin !== origin) return;
    const address = withoutFragment(url);
    if (resources.has(address)) return;
    if (resources.size === MAX_ADDRESSES) {
      isCut = true;
      return;
    }
    let resource = await load(address).catch((error: unknown): Resource => ({ failure: reasonOf(error), references: [] }));
    const { status = 0 } = resource;
    // The page for unknown addresses is read once, not again at each broken link.
    if (status >= 400 && !unknown) resource = { status, references: [] };
    resources.set(address, resource);
    for (const server of findOwnServers(resource, url)) own.add(server);
    for (const to of new Set(resource.references)) {
      links.push({ from: address.slice(origin.length), to, target: resolve(to, resource, address) });
    }
    if (resource.redirect !== undefined) await visit(resolve(resource.redirect, resource, address), unknown);
  };
  // Once more when a page has named a server of the site: a link to it can stand on a page that was read before.
  for (let known = -1; known < own.size; ) {
    known = own.size;
    // The list grows while the loop runs: each new resource adds its own links.
    for (const { target } of links) await visit(target);
  }

  const external = new Set<string>();
  /** What a visitor meets at an address, after every redirect. A redirect without a fragment keeps the one it was given. */
  const findProblem = (to: URL | null, passed: readonly string[] = [], unknown = to?.pathname === UNKNOWN): string | undefined => {
    const target = toHere(to);
    if (!target) return "not a valid address";
    if (unknown && target.origin !== origin) return "no such page, but sent on to another site, not answered with status 404";
    if (target.origin !== origin) {
      if (CODE.test(target.href) && target.href !== FORM_OF_REACT) {
        return "an address that runs code and leads nowhere; does it come from a CMS or a visitor, and unchecked?";
      }
      if (!/^https?:$/.test(target.protocol)) return undefined;
      if (THIS_COMPUTER.test(target.hostname)) {
        return "an address of this computer, which no visitor can open; the server may have made it from the address of the request";
      }
      external.add(target.href);
      return undefined;
    }
    const address = withoutFragment(target);
    const resource = resources.get(address);
    // Only where the check stopped at its limit.
    if (!resource) return undefined;
    const problem = findAnswerProblem(target, resource, unknown);
    if (problem || resource.redirect === undefined) return problem;
    if (passed.includes(address) || passed.length === MAX_REDIRECTS) return "redirects without end";
    const next = resolve(resource.redirect, resource, address);
    if (next && !next.hash) next.hash = target.hash;
    const later = findProblem(next, [...passed, address], unknown && resource.status !== 404);
    return later && `sent on to ${resource.redirect}: ${later}`;
  };
  const problems = links.flatMap(({ from, to, target }): Problem[] => {
    const problem = findProblem(target);
    return problem ? [{ from, to, problem }] : [];
  });

  const findLinked = (from: readonly string[], withHidden: boolean): string[] => {
    const reached = new Set<string>();
    const targets = from.map((start) => URL.parse(start, origin));
    // This list grows, too.
    for (const target of targets) {
      const url = toHere(target);
      const address = url ? withoutFragment(url) : "";
      const resource = resources.get(address);
      if (!resource || reached.has(address)) continue;
      reached.add(address);
      const { ways = [], hiddenWays = [], redirect } = resource;
      for (const to of [...ways, ...(withHidden ? hiddenWays : []), ...(redirect === undefined ? [] : [redirect])]) targets.push(resolve(to, resource, address));
    }
    return [...reached].map((address) => address.slice(origin.length));
  };

  const found = [...resources]
    .filter(([, { ids, redirect }]) => ids && redirect === undefined)
    .map(([address]) => address.slice(origin.length));
  if (!isCut) {
    const report: LinkReport = { pages: found, external: [...external].sort(), problems, linked: null };
    if (!starts) return report;
    const linked = findLinked(starts, false);
    const seen = new Set(linked);
    const onlyHidden = findLinked(starts, true).filter((address) => !seen.has(address));
    return { ...report, linked, ...(onlyHidden.length > 0 ? { onlyHidden } : {}) };
  }
  const last = [...resources.keys()].slice(-3).map((address) => address.slice(origin.length));
  problems.unshift({
    from: `the first ${MAX_ADDRESSES} addresses`,
    to: `… ${last.join(", ")}`,
    problem: "the check stopped here; do these pages link to one another without end? If not, raise MAX_ADDRESSES in harness/links.ts",
  });
  // The pages of the build have an end.
  return { pages, external: [...external].sort(), problems, linked: null };
}

/** The servers that a page names for its own address. One that it names for another page can be a site from which its text comes. */
function findOwnServers({ canonical = [], base }: Resource, { href, pathname }: URL): string[] {
  const withoutSlash = (path: string): string => path.replace(/\/$/, "");
  return canonical
    .flatMap((to) => resolve(to, { base }, href) ?? [])
    // An address of this computer stays the mistake that it is.
    .filter((url) => /^https?:$/.test(url.protocol) && !THIS_COMPUTER.test(url.hostname) && withoutSlash(url.pathname) === withoutSlash(pathname))
    .map((url) => url.origin);
}

function findAnswerProblem({ hash }: URL, { status = 0, failure, redirect, ids }: Resource, unknown: boolean): string | undefined {
  if (failure) return failure;
  if (unknown && status !== 404 && redirect === undefined) return `no such page, but answered with status ${status}, not 404`;
  if (!unknown && status >= 400) return `answered with status ${status}`;
  // ":~:" starts a text to find, which is for the browser.
  const id = hash.slice(1).split(":~:")[0] ?? "";
  // "top" is the start of every page, whether or not an element has that id.
  if (!id || id.toLowerCase() === "top" || !ids || ids.has(id) || ids.has(id.replace(/(?:%[\da-f]{2})+/gi, decode))) return undefined;
  return "no element of the page has this id";
}

function resolve(to: string, { base = "" }: Pick<Resource, "base">, address: string): URL | null {
  return URL.parse(to, URL.parse(base, address) ?? address);
}

/** Why there was no answer. */
export function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return `no answer (${String(error)})`;
  // The message of fetch is always "fetch failed"; the cause says more.
  return error.name === "TimeoutError" ? `no answer within ${TIMEOUT_S} s` : `no answer (${String(error.cause ?? error)})`;
}

async function loadResource(address: string): Promise<Resource> {
  const signal = AbortSignal.timeout(TIMEOUT_S * 1000);
  const response = await fetch(address, { redirect: "manual", headers: { accept: "text/html, */*;q=0.8" }, signal });
  const { status, headers } = response;
  const redirect = status >= 300 && status < 400 ? (headers.get("location") ?? undefined) : undefined;
  const type = redirect === undefined ? (headers.get("content-type") ?? "").toLowerCase() : "";
  if (type.startsWith("text/html")) return { status, ...readPage(await response.text()) };
  if (type.startsWith("text/css")) return { status, references: readStylesheet(await response.text()) };
  // Nothing in it is a link, and it can be a film, or a stream without end.
  await response.body?.cancel();
  return { status, redirect, references: [] };
}

/** An element with the attribute "hidden", or the content of a <template> that is no shadow root, and the closest one around it. */
interface Hidden {
  id?: string | undefined;
  around: Hidden | null;
}

/** The ids of what a control opens; `hidden` is what it stands in itself. */
interface Control {
  opens: readonly string[];
  hidden: Hidden | null;
}

/** What React sends later waits in <div hidden id="S:0">, in a table also in a <table>, until its own script moves it to its place. */
const STREAMED = /^S:[\da-f]+$/;

/** What of the hidden a visitor comes to see: what React moves into the page, and what a control opens that can be seen itself. */
function findOpened(all: readonly Hidden[], controls: readonly Control[]): ReadonlySet<Hidden> {
  const opened = new Set<Hidden>();
  const isSeen = (hidden: Hidden | null): boolean => hidden === null || opened.has(hidden);
  // Once more as long as something opens: a menu can hold the button of a further one.
  for (let known = -1; known < opened.size; ) {
    known = opened.size;
    const ids = new Set(controls.flatMap(({ opens, hidden }) => (isSeen(hidden) ? opens : [])));
    for (const one of all) if (one.id !== undefined && isSeen(one.around) && (STREAMED.test(one.id) || ids.has(one.id))) opened.add(one);
  }
  return opened;
}

/** The names of a control in an attribute "role". A link is one, too, once it says whether something of its page is open. */
const CONTROL_ROLE = /^(?:button|tab|menuitem|combobox)$/i;
/** A style of the element itself that takes it off the page. What a stylesheet hides is seen in a browser only. */
const NOT_DRAWN = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i;

/** The ids of what a control opens, as it says itself; one that nobody can use, or an element of another kind, opens nothing by a click. */
function opensOf(tagName: string, attributes: ReadonlyMap<string, string>): string[] {
  const role = attributes.get("role")?.trim() ?? "";
  const isControl =
    tagName === "button" ||
    CONTROL_ROLE.test(role) ||
    (tagName === "input" && /^button$/i.test(attributes.get("type")?.trim() ?? "")) ||
    (tagName === "a" && attributes.has("aria-expanded"));
  const isOff = (attributes.has("disabled") && /^(?:button|input)$/.test(tagName)) || attributes.get("aria-disabled")?.trim() === "true";
  if (!isControl || isOff || NOT_DRAWN.test(attributes.get("style") ?? "")) return [];
  // Older pages name the list of a combobox in "aria-owns".
  const named = [attributes.get("aria-controls") ?? "", /^combobox$/i.test(role) ? (attributes.get("aria-owns") ?? "") : ""];
  return [attributes.get("popovertarget") ?? "", ...named.flatMap((ids) => ids.split(/\s+/))].filter(Boolean);
}

/** What can hold a shadow root, besides the elements of a site's own. */
const SHADOW_HOST = /^(?:article|aside|blockquote|body|div|footer|h[1-6]|header|main|nav|p|section|span|[a-z][^\s-]*-.*)$/;

/** Whether a browser draws the content of a <template> in the place of its parent as soon as it reads it: the first with this attribute only. */
function isShadowRoot(node: DefaultTreeAdapterTypes.Template): boolean {
  const isDeclared = (one: DefaultTreeAdapterTypes.ChildNode): boolean =>
    one.nodeName === "template" && "attrs" in one && one.attrs.some(({ name, value }) => name === "shadowrootmode" && /^(?:open|closed)$/i.test(value));
  const host = node.parentNode;
  return host !== null && SHADOW_HOST.test(host.nodeName) && isDeclared(node) && host.childNodes.find(isDeclared) === node;
}

export function readPage(html: string): Omit<Resource, "status" | "failure"> {
  const references: string[] = [];
  const links: { to: string; hidden: Hidden | null }[] = [];
  const allHidden: Hidden[] = [];
  const controls: Control[] = [];
  const canonical: string[] = [];
  const ids = new Set<string>();
  let base: string | undefined;
  let redirect: string | undefined;
  /** What stands in a <template> or in something hidden that nothing opens leads no visitor anywhere, but its address has to be right all the same. */
  const addWay = (to: string, hidden: Hidden | null): void => {
    references.push(to);
    links.push({ to, hidden });
  };
  const hide = (around: Hidden | null, id?: string): Hidden => {
    const hidden = { id, around };
    allHidden.push(hidden);
    return hidden;
  };
  /** The method of each form with an id: a button can name its form, before or behind it. */
  const forms = new Map<string, string>();
  const buttons: { action: string; form?: string | undefined; method?: string | undefined; around?: string | undefined; hidden: Hidden | null }[] = [];
  /** `around` is the method of the form that the node stands in; `scriptless` says that it stands in a <noscript>, `hidden` is the closest hidden element around it. */
  const visit = (node: DefaultTreeAdapterTypes.Node, around?: string, scriptless = false, hidden: Hidden | null = null): void => {
    if ("attrs" in node) {
      const { tagName } = node;
      scriptless ||= tagName === "noscript";
      const attributes = new Map(node.attrs.map(({ name, value }) => [name, value]));
      // With "until-found" a search in the page opens it, so a visitor can reach it as in a closed <details>.
      if (attributes.has("hidden") && attributes.get("hidden")?.toLowerCase() !== "until-found") hidden = hide(hidden, attributes.get("id"));
      const opens = opensOf(tagName, attributes);
      if (opens.length > 0) controls.push({ opens, hidden });
      if (tagName === "base") base ??= attributes.get("href");
      else {
        for (const [name, value] of attributes) {
          if (name === "id" || (name === "name" && tagName === "a")) ids.add(value);
          else if (/^(?:a|area) href$/.test(`${tagName} ${name}`)) addWay(value.trim(), hidden);
          else if (addressAttributes.test(`${tagName} ${name}`)) references.push(value.trim());
          else if (sourceSetAttributes.test(`${tagName} ${name}`)) references.push(...readSourceSet(value));
          else if (name === "style") references.push(...readStylesheet(value));
        }
      }
      if (tagName === "form") {
        around = attributes.get("method") ?? "get";
        const [id, action] = [attributes.get("id"), attributes.get("action")];
        if (id !== undefined && !forms.has(id)) forms.set(id, around);
        if (action !== undefined && isLink(action, around)) addWay(action.trim(), hidden);
      }
      const action = attributes.get("formaction");
      if (action !== undefined) buttons.push({ action: action.trim(), form: attributes.get("form"), method: attributes.get("formmethod"), around, hidden });
      if (tagName === "link" && /(?:^|\s)canonical(?:\s|$)/i.test(attributes.get("rel") ?? "")) canonical.push(attributes.get("href") ?? "");
      if (tagName === "meta") {
        const content = attributes.get("content") ?? "";
        if (addressMetadata.test(attributes.get("property") ?? attributes.get("name") ?? "")) references.push(content.trim());
        if (attributes.get("http-equiv")?.toLowerCase() === "refresh") {
          const { delay = "", next = "" } = readRefresh(content);
          // After a while, the visitor has seen this page too; and with scripting, one in a <noscript> does nothing.
          if (next && Number(delay) === 0 && !scriptless) redirect ??= next;
          else if (next) addWay(next, hidden);
        }
      }
    }
    if (node.nodeName === "#text" && "value" in node && node.parentNode?.nodeName === "style") {
      references.push(...readStylesheet(node.value));
    }
    if ("content" in node) visit(node.content, around, scriptless, isShadowRoot(node) ? hidden : hide(hidden));
    if ("childNodes" in node) for (const child of node.childNodes) visit(child, around, scriptless, hidden);
  };
  // Without scripting, the content of <noscript> is read as elements.
  visit(parse(html, { scriptingEnabled: false }));
  for (const { action, form, method, around, hidden } of buttons) {
    const ofForm = form === undefined ? around : forms.get(form);
    // A button without a form does nothing.
    if (ofForm !== undefined && isLink(action, method ?? ofForm)) addWay(action, hidden);
  }
  const opened = findOpened(allHidden, controls);
  const waysOf = (isSeen: boolean): string[] => links.flatMap(({ to, hidden }) => ((hidden === null || opened.has(hidden)) === isSeen ? [to] : []));
  return { references, ways: waysOf(true), hiddenWays: waysOf(false), canonical, ids, base, redirect };
}

/**
 * A form that only asks for a page is a link: the page has to answer without the fields too, as when somebody opens its
 * address. A form that sends data is not tried out, but code in its address would run all the same.
 */
function isLink(action: string, method: string): boolean {
  return /^post$/i.test(method) ? CODE.test(URL.parse(action)?.href ?? "") : !/^dialog$/i.test(method);
}

/** Reads `5; url=/next/`: the whole seconds to wait (a browser takes 0.9 for 0) and the address, also in quotes or without "url=". */
function readRefresh(content: string): { delay?: string; next?: string } {
  const [, delay, ...next] = /^\s*(\d*)(?:\.[\d.]*)?[\s;,]+(?:url\s*=\s*)?(?:"([^"]*)|'([^']*)|(.*))/is.exec(content) ?? [];
  return delay === undefined ? {} : { delay, next: next.find(Boolean)?.trim() ?? "" };
}

/** An address ends at a space, or at a comma before one; what follows, up to the next comma, says when it is used. */
function readSourceSet(value: string): string[] {
  return [...value.matchAll(/([^\s,]+(?:,+[^\s,]+)*)(?:,+|\s[^,]*|$)/g)].map(([, address = ""]) => address);
}

const DOUBLE_QUOTED = /"([^"\\\n]*(?:\\.[^"\\\n]*)*)"/.source;
const SINGLE_QUOTED = /'([^'\\\n]*(?:\\.[^'\\\n]*)*)'/.source;
/** Comments, other texts and escaped characters are parts too, so that nothing inside them counts. */
const STYLE_PARTS = new RegExp(
  [
    /\/\*.*?(?:\*\/|$)|\\./.source,
    String.raw`url\(\s*(?:${DOUBLE_QUOTED}|${SINGLE_QUOTED}|(?=[^\s)])([^"'()\s\\]*(?:\\(?:[\da-fA-F]{1,6}\s|.)[^"'()\s\\]*)*))\s*\)`,
    String.raw`@import\s*(?:${DOUBLE_QUOTED}|${SINGLE_QUOTED})`,
    `(?<text>${DOUBLE_QUOTED}|${SINGLE_QUOTED})`,
    /image-set\(|[()]/.source,
  ].join("|"),
  "gs",
);

export function readStylesheet(css: string): string[] {
  const addresses: string[] = [];
  /** How many brackets are open since that of image-set(). Directly in it a text is an address: image-set("/a.png" 1x). */
  let depth = 0;
  for (const part of css.matchAll(STYLE_PARTS)) {
    if (part[0] === "image-set(" || (part[0] === "(" && depth > 0)) depth += 1;
    else if (part[0] === ")" && depth > 0) depth -= 1;
    if (part.groups?.text !== undefined && depth !== 1) continue;
    const address = part.slice(1).findLast((group) => group !== undefined);
    if (address !== undefined) addresses.push(undoEscapes(address));
  }
  return addresses;
}

/** Minified styles write "/a(1).png" as /a\(1\).png; a character can also stand as its number. */
function undoEscapes(text: string): string {
  return text.replace(/\\(?:([\da-f]{1,6})\s?|(.))/gis, (_, code?: string, character = "") =>
    code ? String.fromCodePoint(Math.min(Number.parseInt(code, 16), 0x10ffff)) : character,
  );
}

function withoutFragment({ origin, pathname, search }: URL): string {
  return origin + pathname + search;
}
