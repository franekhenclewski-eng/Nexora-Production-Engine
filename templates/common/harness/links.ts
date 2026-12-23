import { type DefaultTreeAdapterTypes, parse } from "parse5";

/** The built site, running. site.ts starts it inside the harness's own process, so it always ends with it. */
export interface Site {
  origin: string;
  /** Addresses of the pages that the build wrote; one rendered on request is found through a link to it. */
  pages: string[];
}

export interface Resource {
  /** The HTTP status that the site answered with. */
  status: number;
  /** Every address that the resource refers to, as written. */
  references: string[];
  /** The ids that a fragment can point to; only an HTML page has them. */
  ids?: Set<string>;
  /** The page only sends its visitors on to another one. */
  redirects?: boolean;
}

export interface LinkReport {
  /** The HTML pages that were found, the one for unknown addresses among them. */
  pages: string[];
  /** For a person to look at. They are not opened: another site being down is no defect of this one. */
  external: string[];
  problems: { from: string; to: string; problem: string }[];
}

/** An address that no page has. A site that answers it as if it had one would hide every broken link. */
export const UNKNOWN = "/no-such-page.html";

const addressAttributes = ["href", "src", "poster", "data"];
const sourceSetAttributes = ["srcset", "imagesrcset"];

/** Follows every internal link, starting from the pages that the build made, and reports the broken ones. */
export async function checkLinks({ origin, pages }: Site, load = loadResource): Promise<LinkReport> {
  const resources = new Map<string, Resource>();
  const links = [...pages, UNKNOWN].map((page) => ({ from: "the build", to: page, target: URL.parse(page, origin) }));
  // The list grows while the loop runs: each new resource adds its own links.
  for (const { target } of links) {
    if (target?.origin !== origin) continue;
    const address = withoutFragment(target);
    if (resources.has(address)) continue;
    const resource = await load(address);
    resources.set(address, resource);
    for (const to of new Set(resource.references)) {
      links.push({ from: address.slice(origin.length), to, target: URL.parse(to, address) });
    }
  }

  const external = new Set<string>();
  const problems: LinkReport["problems"] = [];
  for (const { from, to, target } of links) {
    if (target && target.origin !== origin) {
      if (/^https?:$/.test(target.protocol)) external.add(target.href);
      continue;
    }
    const problem = target ? findProblem(target, resources.get(withoutFragment(target))) : "not a valid address";
    if (problem) problems.push({ from, to, problem });
  }
  return {
    pages: [...resources].filter(([, { ids, redirects }]) => ids && !redirects).map(([address]) => address.slice(origin.length)),
    external: [...external].sort(),
    problems,
  };
}

function findProblem({ pathname, hash }: URL, resource?: Resource): string | undefined {
  if (pathname === UNKNOWN) return resource?.status === 404 ? undefined : `no such page, but answered with status ${resource?.status}, not 404`;
  if (!resource || resource.status >= 400) return `answered with status ${resource?.status}`;
  // ":~:" starts a text to find, which is for the browser.
  const id = decode(hash.slice(1).split(":~:")[0] ?? "");
  // "top" is the start of every page, whether or not an element has that id.
  if (id && id !== "top" && resource.ids && !resource.ids.has(id)) return "no element of the page has this id";
  return undefined;
}

/** Undoes percent-encoding, where it is right. */
function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

async function loadResource(address: string): Promise<Resource> {
  const response = await fetch(address, { redirect: "manual", headers: { accept: "text/html, */*;q=0.8" }, signal: AbortSignal.timeout(30_000) });
  const { status, headers } = response;
  const body = await response.text();
  const redirect = headers.get("location");
  if (redirect) return { status, references: [redirect] };
  const type = headers.get("content-type") ?? "";
  if (type.startsWith("text/html")) return { status, ...readPage(body) };
  return { status, references: type.startsWith("text/css") ? readStylesheet(body) : [] };
}

export function readPage(html: string): Omit<Required<Resource>, "status"> {
  const references: string[] = [];
  const ids = new Set<string>();
  let redirects = false;
  const visit = (node: DefaultTreeAdapterTypes.Node): void => {
    if ("attrs" in node) {
      const attributes = new Map(node.attrs.map(({ name, value }) => [name, value]));
      for (const [name, value] of attributes) {
        if (name === "id" || (name === "name" && node.tagName === "a")) ids.add(value);
        else if (addressAttributes.includes(name)) references.push(value.trim());
        else if (sourceSetAttributes.includes(name)) references.push(...readSourceSet(value));
        else if (name === "style") references.push(...readStylesheet(value));
      }
      const [, next] = /^\s*\d+\s*[;,]\s*url\s*=\s*["']?([^"']+)/i.exec(attributes.get("content") ?? "") ?? [];
      if (next && attributes.get("http-equiv")?.toLowerCase() === "refresh") {
        references.push(next);
        redirects = true;
      }
    }
    if (node.nodeName === "#text" && "value" in node && node.parentNode?.nodeName === "style") references.push(...readStylesheet(node.value));
    if ("content" in node) visit(node.content);
    if ("childNodes" in node) node.childNodes.forEach(visit);
  };
  // Without scripting, the content of <noscript> is read as elements.
  visit(parse(html, { scriptingEnabled: false }));
  return { references, ids, redirects };
}

function readSourceSet(value: string): string[] {
  return value.split(/,\s+/).flatMap((candidate) => candidate.trim().split(/\s+/, 1));
}

export function readStylesheet(css: string): string[] {
  const addresses = css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)|@import\s+["']([^"']+)["']/g);
  return [...addresses].map((match) => match.slice(1).find((address) => address !== undefined) ?? "");
}

function withoutFragment({ origin, pathname, search }: URL): string {
  return origin + pathname + search;
}
