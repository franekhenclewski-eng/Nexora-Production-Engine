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
const TIMEOUT_S = 30;

const THIS_COMPUTER = /^(?:(?:.+\.)?localhost\.?|127\.[\d.]+|0\.0\.0\.0|\[::1?\])$/;

/** What holds an address. An element with a hyphen in its name is one of the site's own, and so are its attributes. */
const addressAttributes = /^(?:[^-]+ (?:href|src)|video poster|object data)$/;
const sourceSetAttributes = /^[^-]+ (?:srcset|imagesrcset)$/;
const addressMetadata = /^(?:og:(?:image|url)|twitter:image)$/i;

/** Follows every internal link, starting from the pages that the build made, and reports the broken ones. */
export async function checkLinks({ origin, pages }: Site, load = loadResource): Promise<LinkReport> {
  const resources = new Map<string, Resource>();
  const links = [...pages, UNKNOWN].map((page) => ({ from: "the build", to: page, target: URL.parse(page, origin) }));

  const visit = async (url: URL | null): Promise<void> => {
    if (url?.origin !== origin) return;
    const address = withoutFragment(url);
    if (resources.has(address) || resources.size === MAX_ADDRESSES) return;
    let resource = await load(address).catch((error: unknown): Resource => ({ failure: reasonOf(error), references: [] }));
    const { status = 0 } = resource;
    // The page for unknown addresses is read once, not again at each broken link.
    if (status >= 400 && url.pathname !== UNKNOWN) resource = { status, references: [] };
    resources.set(address, resource);
    for (const to of new Set(resource.references)) {
      links.push({ from: address.slice(origin.length), to, target: resolve(to, resource, address) });
    }
    if (resource.redirect !== undefined) await visit(resolve(resource.redirect, resource, address));
  };
  // The list grows while the loop runs: each new resource adds its own links.
  for (const { target } of links) await visit(target);

  const external = new Set<string>();
  /** What a visitor meets at an address, after every redirect. A redirect without a fragment keeps the one it was given. */
  const findProblem = (target: URL | null, passed: readonly string[] = []): string | undefined => {
    if (!target) return "not a valid address";
    if (target.origin !== origin) {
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
    const problem = findAnswerProblem(target, resource);
    if (problem || resource.redirect === undefined) return problem;
    if (passed.includes(address) || passed.length === MAX_REDIRECTS) return "redirects without end";
    const next = resolve(resource.redirect, resource, address);
    if (next && !next.hash) next.hash = target.hash;
    const later = findProblem(next, [...passed, address]);
    return later && `sent on to ${resource.redirect}: ${later}`;
  };
  const problems = links.flatMap(({ from, to, target }): Problem[] => {
    const problem = findProblem(target);
    return problem ? [{ from, to, problem }] : [];
  });

  const found = [...resources]
    .filter(([, { ids, redirect }]) => ids && redirect === undefined)
    .map(([address]) => address.slice(origin.length));
  if (resources.size < MAX_ADDRESSES) return { pages: found, external: [...external].sort(), problems };
  const last = [...resources.keys()].slice(-3).map((address) => address.slice(origin.length));
  problems.unshift({
    from: `the first ${MAX_ADDRESSES} addresses`,
    to: `… ${last.join(", ")}`,
    problem: "the check stopped here; do these pages link to one another without end? If not, raise MAX_ADDRESSES in harness/links.ts",
  });
  // The pages of the build have an end.
  return { pages, external: [...external].sort(), problems };
}

function findAnswerProblem({ pathname, hash }: URL, { status = 0, failure, ids }: Resource): string | undefined {
  if (failure) return failure;
  if (pathname === UNKNOWN && status !== 404) return `no such page, but answered with status ${status}, not 404`;
  if (pathname !== UNKNOWN && status >= 400) return `answered with status ${status}`;
  // ":~:" starts a text to find, which is for the browser.
  const id = hash.slice(1).split(":~:")[0] ?? "";
  // "top" is the start of every page, whether or not an element has that id.
  if (!id || id.toLowerCase() === "top" || !ids || ids.has(id) || ids.has(decode(id))) return undefined;
  return "no element of the page has this id";
}

function resolve(to: string, { base = "" }: Resource, address: string): URL | null {
  return URL.parse(to, URL.parse(base, address) ?? address);
}

function reasonOf(error: unknown): string {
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

export function readPage(html: string): Omit<Resource, "status" | "failure"> {
  const references: string[] = [];
  const ids = new Set<string>();
  let base: string | undefined;
  let redirect: string | undefined;
  /** The method of each form with an id: a button can name its form, before or behind it. */
  const forms = new Map<string, string>();
  const buttons: { action: string; form?: string | undefined; method?: string | undefined; around?: string | undefined }[] = [];
  /** `around` is the method of the form that the node stands in; `scriptless` says that it stands in a <noscript>. */
  const visit = (node: DefaultTreeAdapterTypes.Node, around?: string, scriptless = false): void => {
    if ("attrs" in node) {
      const { tagName } = node;
      scriptless ||= tagName === "noscript";
      const attributes = new Map(node.attrs.map(({ name, value }) => [name, value]));
      if (tagName === "base") base ??= attributes.get("href");
      else {
        for (const [name, value] of attributes) {
          if (name === "id" || (name === "name" && tagName === "a")) ids.add(value);
          else if (addressAttributes.test(`${tagName} ${name}`)) references.push(value.trim());
          else if (sourceSetAttributes.test(`${tagName} ${name}`)) references.push(...readSourceSet(value));
          else if (name === "style") references.push(...readStylesheet(value));
        }
      }
      if (tagName === "form") {
        around = attributes.get("method") ?? "get";
        const [id, action] = [attributes.get("id"), attributes.get("action")];
        if (id !== undefined && !forms.has(id)) forms.set(id, around);
        if (action !== undefined && asksForPage(around)) references.push(action.trim());
      }
      const action = attributes.get("formaction");
      if (action !== undefined) buttons.push({ action: action.trim(), form: attributes.get("form"), method: attributes.get("formmethod"), around });
      if (tagName === "meta") {
        const content = attributes.get("content") ?? "";
        if (addressMetadata.test(attributes.get("property") ?? attributes.get("name") ?? "")) references.push(content.trim());
        if (attributes.get("http-equiv")?.toLowerCase() === "refresh") {
          const { delay = "", next = "" } = readRefresh(content);
          // After a while, the visitor has seen this page too; and with scripting, one in a <noscript> does nothing.
          if (next && Number(delay) === 0 && !scriptless) redirect ??= next;
          else if (next) references.push(next);
        }
      }
    }
    if (node.nodeName === "#text" && "value" in node && node.parentNode?.nodeName === "style") {
      references.push(...readStylesheet(node.value));
    }
    if ("content" in node) visit(node.content, around, scriptless);
    if ("childNodes" in node) for (const child of node.childNodes) visit(child, around, scriptless);
  };
  // Without scripting, the content of <noscript> is read as elements.
  visit(parse(html, { scriptingEnabled: false }));
  for (const { action, form, method, around } of buttons) {
    const ofForm = form === undefined ? around : forms.get(form);
    // A button without a form does nothing.
    if (ofForm !== undefined && asksForPage(method ?? ofForm)) references.push(action);
  }
  return { references, ids, base, redirect };
}

/**
 * A form that only asks for a page is a link: the page has to answer without the fields too, as when somebody opens its
 * address. A form that sends data is not tried out.
 */
function asksForPage(method: string): boolean {
  return !/^(?:post|dialog)$/i.test(method);
}

/** Reads `5; url=/next/`: the seconds to wait and the address, which can stand in quotes and without "url=". */
function readRefresh(content: string): { delay?: string; next?: string } {
  const [, delay, ...next] = /^\s*(\d*)[\d.]*[\s;,]+(?:url\s*=\s*)?(?:"([^"]*)|'([^']*)|(.*))/is.exec(content) ?? [];
  return delay === undefined ? {} : { delay, next: next.find(Boolean)?.trim() ?? "" };
}

/** An address ends at a space, or at a comma before one; what follows, up to the next comma, says when it is used. */
function readSourceSet(value: string): string[] {
  return [...value.matchAll(/([^\s,]\S*?)(?:,+(?=\s|$)|\s[^,]*|$)/g)].map(([, address = ""]) => address);
}

export function readStylesheet(css: string): string[] {
  // A comment is read first, so that an address inside it does not count.
  const matches = css.matchAll(/\/\*.*?(?:\*\/|$)|url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)|@import\s*["']([^"']+)["']|image-set\(/gs);
  return [...matches].flatMap((match) =>
    match[0] === "image-set(" ? readImageSet(css, match.index + match[0].length) : match.slice(1).filter((address) => address !== undefined),
  );
}

/** The addresses without "url", as minified styles have them: image-set("/a.png" 1x, "/b.avif" type("image/avif")). */
function readImageSet(css: string, start: number): string[] {
  const addresses: string[] = [];
  const parts = /"([^"]*)"|'([^']*)'|[()]/g;
  parts.lastIndex = start;
  let depth = 1;
  while (depth > 0) {
    const part = parts.exec(css);
    if (!part) break;
    if (part[0] === "(") depth += 1;
    else if (part[0] === ")") depth -= 1;
    else if (depth === 1) addresses.push(part[1] ?? part[2] ?? "");
  }
  return addresses;
}

function withoutFragment({ origin, pathname, search }: URL): string {
  return origin + pathname + search;
}
