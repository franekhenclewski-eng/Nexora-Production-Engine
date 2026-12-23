import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { createRawSnippet } from "svelte";
import { render } from "svelte/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readPage } from "../harness/links.ts";
import ErrorPage from "../src/lib/ErrorPage.svelte";
import { localePath } from "../src/locales.ts";
import { params } from "../src/params.ts";
import Layout from "../src/routes/+layout.svelte";
import StartPage from "../src/routes/[[locale=locale]]/+page.svelte";
import { entries } from "../src/routes/[[locale=locale]]/+page.ts";
import { locales, name } from "../src/site.ts";

/** What SvelteKit tells the components about the page. */
const page = vi.hoisted(() => ({ url: new URL("https://example.com/") }));
vi.mock("$app/state", () => ({ page }));
beforeEach(() => {
  page.url.pathname = "/";
});

/** The text of every element with this tag, as a browser shows it. */
function texts(html: string, tag: string): string[] {
  const text = (node: DefaultTreeAdapterTypes.Node): string =>
    "value" in node ? node.value : "childNodes" in node ? node.childNodes.map(text).join("") : "";
  const find = (node: DefaultTreeAdapterTypes.Node): string[] => [
    ...(node.nodeName === tag ? [shown(text(node))] : []),
    ...("childNodes" in node ? node.childNodes.flatMap(find) : []),
  ];
  return find(parse(html));
}

function shown(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

describe("the start page", () => {
  it("has the address of its language, and no other one", async () => {
    const segments = (await entries()).map(({ locale }) => locale);
    expect(segments.map((segment) => (segment ? `/${segment}/` : "/"))).toEqual(locales.map(localePath));
    const accepts = (segment: string) => !("issues" in params.locale["~standard"].validate(segment));
    expect(segments.filter((segment) => segment && !accepts(segment))).toEqual([]);
    expect(accepts("no-such-language")).toBe(false);
  });

  it("shows the name of the site", () => {
    const { head, body } = render(StartPage);
    expect([texts(head, "title"), texts(body, "h1")]).toEqual([[shown(name)], [shown(name)]]);
  });
});

describe("the frame of a page", () => {
  const children = createRawSnippet(() => ({ render: () => "<p>content</p>" }));
  const frame = () => render(Layout, { props: { children, data: {}, params: {} } }).body;

  it("shows the page", () => {
    expect(texts(frame(), "p")).toEqual(["content"]);
  });

  it.each(locales)("links every language when there are several, and marks that of the page: %s", (locale) => {
    page.url.pathname = localePath(locale);
    const html = frame();
    const links = [...html.matchAll(/<a [^>]*>/g)].map(([link]) => link);
    expect(links.map((link) => / hreflang="([^"]+)"/.exec(link)?.[1])).toEqual(locales.length > 1 ? locales : []);
    expect(readPage(html).references).toEqual(locales.length > 1 ? locales.map(localePath) : []);
    const marked = links.filter((link) => link.includes(' aria-current="page"'));
    expect(marked.map((link) => / hreflang="([^"]+)"/.exec(link)?.[1])).toEqual(locales.length > 1 ? [locale] : []);
  });
});

it("the page for unknown addresses leads to the start page", () => {
  const { head, body } = render(ErrorPage, { props: { status: 404 } });
  expect([texts(head, "title"), texts(body, "h1")]).toEqual([["404"], ["404"]]);
  expect(readPage(body).references).toContain("/");
});
