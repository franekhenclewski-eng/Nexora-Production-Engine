import { createRawSnippet } from "svelte";
import { render } from "svelte/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ErrorPage from "../src/lib/ErrorPage.svelte";
import { localePath } from "../src/locales.ts";
import { params } from "../src/params.ts";
import { load } from "../src/routes/+layout.server.ts";
import Layout from "../src/routes/+layout.svelte";
import StartPage from "../src/routes/[[locale=locale]]/+page.svelte";
import { entries } from "../src/routes/[[locale=locale]]/+page.ts";
import { locales, name } from "../src/site.ts";
import { elements, languageLinks, shown } from "./html.ts";

/** What SvelteKit tells the components about the page. */
const page = vi.hoisted(() => ({ url: new URL("https://example.com/"), params: {} as { locale?: string } }));
vi.mock("$app/state", () => ({ page }));
beforeEach(() => {
  page.url.pathname = "/";
  page.params = {};
});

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
    expect(elements(head, "title")).toMatchObject([{ text: shown(name) }]);
    expect(elements(body, "h1")).toMatchObject([{ text: shown(name) }]);
    // Of its own direction, also on a page that is written the other way.
    expect(elements(body, "bdi")).toMatchObject([{ text: shown(name) }]);
  });
});

describe("the frame of a page", () => {
  const children = createRawSnippet(() => ({ render: () => "<p>content</p>" }));
  const frame = (data = load()) => render(Layout, { props: { children, data, params: {} } }).body;

  it("shows the page", () => {
    expect(elements(frame(), "p")).toMatchObject([{ text: "content" }]);
  });

  it.each(locales)("leads from the name of the site to the start page in the same language: %s", (locale) => {
    page.params.locale = localePath(locale).slice(1, -1) || undefined;
    expect(elements(frame(), "a")[0]).toMatchObject({ href: localePath(locale), text: shown(name) });
  });

  it.each(locales)("links every language when there are several, and marks that of the page: %s", (locale) => {
    page.url.pathname = localePath(locale);
    const links = elements(frame(), "a").filter(({ hreflang }) => hreflang);
    expect(links).toMatchObject(languageLinks);
    const marked = links.filter((link) => link["aria-current"] === "page");
    expect(marked.map(({ hreflang }) => hreflang)).toEqual(locales.length > 1 ? [locale] : []);
  });

  it("loads the whole page of another language, so that its lang and dir are right", () => {
    expect(elements(frame(), "nav").every((nav) => "data-sveltekit-reload" in nav)).toBe(true);
  });

  it("shows the names of the languages that the server has made", () => {
    const languages = ["pl", "en"].map((locale) => ({ locale, name: `made-up ${locale}`, dir: "ltr" as const }));
    expect(elements(frame({ languages }), "a").filter(({ hreflang }) => hreflang).map(({ text }) => text)).toEqual(["made-up pl", "made-up en"]);
  });
});

it("the page for errors shows the status, and leads to the start page", () => {
  const { head, body } = render(ErrorPage, { props: { status: 503 } });
  expect(elements(head, "title")).toMatchObject([{ text: "503" }]);
  expect(elements(body, "h1")).toMatchObject([{ text: "503" }]);
  expect(elements(body, "a")).toContainEqual(expect.objectContaining({ href: "/", text: shown(name) }));
  expect(elements(body, "bdi")).toMatchObject([{ text: shown(name) }]);
});
