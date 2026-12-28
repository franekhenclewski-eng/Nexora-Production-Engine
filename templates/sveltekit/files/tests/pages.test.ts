import { createRawSnippet } from "svelte";
import { render } from "svelte/server";
import { describe, expect, it, vi } from "vitest";
import { defaultLocale, localePath } from "../src/locales.ts";
import ErrorPage from "../src/routes/+error.svelte";
import { load } from "../src/routes/+layout.server.ts";
import Layout from "../src/routes/+layout.svelte";
import { entries, load as loadPage } from "../src/routes/[...path]/+page.server.ts";
import Page from "../src/routes/[...path]/+page.svelte";
import { locales, name } from "../src/site.ts";
import { addressFrom, isMadeOnRequest, partsOf, placesOf } from "../src/structure/addresses.ts";
import { structure } from "../src/structure/pages.ts";
import { closedView, notFoundView, type View, viewOf } from "../src/structure/view.ts";
import { checkPage, checkRobots, elements, shown, timeFor } from "./html.ts";

/** What SvelteKit tells the components about the page. */
const page = vi.hoisted(() => ({ status: 200, data: {} as { view?: unknown } }));
vi.mock("$app/state", () => ({ page }));

/** What the layout loads for an address. */
const dataFor = (address: string): { view: View } => load({ url: new URL(address, "https://example.com") } as Parameters<typeof load>[0]);
/** A page in its frame. */
function inFrame(content: { head: string; body: string }, data: { view: View }): string {
  const children = createRawSnippet(() => ({ render: () => `<div>${content.body}</div>` }));
  const frame = render(Layout, { props: { children, data, params: {} } });
  return `<!doctype html><html><head><title></title>${frame.head}</head><body>${frame.body}</body></html>`;
}
function check(html: string, view: View): void {
  checkRobots(html, view);
  checkPage(html, view);
}
function showError(status: number, data: { view: View }): { head: string; body: string } {
  Object.assign(page, { status, data });
  return render(ErrorPage);
}

describe("the pages that are built in advance", () => {
  const places = placesOf(structure).filter(({ page: one }) => !isMadeOnRequest(structure, one));

  it("are those of src/structure/pages.ts that are the same for everybody, and no other address is served", async () => {
    const paths = (await entries()).map(({ path }) => path);
    expect(paths.map((path) => addressFrom(partsOf(path)))).toEqual(places.map(({ address }) => address));
    expect(paths.length).toBeGreaterThan(0);
    const ask = (path: string) => () => loadPage({ params: { path } } as Parameters<typeof loadPage>[0]);
    for (const path of paths) expect(ask(path)).not.toThrow();
    expect(ask("no-such-page")).toThrow(expect.objectContaining({ status: 404 }));
  });

  it("show their title, blocks and links, in their language, and say whether search engines may list them", () => {
    for (const place of places) {
      const data = dataFor(place.address);
      expect(data.view).toEqual(viewOf(structure, place));
      const content = render(Page, { props: { data, params: { path: partsOf(place.address).join("/") }, form: null } });
      expect(elements(content.head, "title")).toMatchObject([{ text: shown(data.view.title) }]);
      check(inFrame(content, data), data.view);
    }
  }, timeFor(places.length));
});

describe("the frame of a page", () => {
  it("loads the whole page of another language, so that its lang and dir are right", () => {
    const { view } = dataFor("/");
    const reloads = elements(inFrame({ head: "", body: "" }, { view }), "nav").filter((nav) => "data-sveltekit-reload" in nav);
    // Where the page has several, they stand in the header and in the footer.
    expect(reloads.map((nav) => nav["aria-label"])).toEqual([...(view.header.languages ? [view.words.languages] : []), ...(locales.length > 1 ? [view.words.languages] : [])]);
  });
});

describe("the page for errors", () => {
  it("says at an unknown address that no page is there, in its language where a server knows it", () => {
    for (const address of locales.map((locale) => `${localePath(locale)}no-such-page/`)) {
      const data = dataFor(address);
      expect(data.view).toEqual(notFoundView(structure, address));
      const content = showError(404, data);
      expect(elements(content.head, "title")).toMatchObject([{ text: shown(data.view.title) }]);
      check(inFrame(content, data), data.view);
    }
  }, timeFor(locales.length));

  it("says in place of a page that is closed that it is not open yet, in the language of its address", () => {
    for (const locale of locales) {
      const view = closedView(structure, { address: `${localePath(locale)}closed-page/`, locale });
      const content = showError(403, { view });
      expect(elements(content.head, "title")).toMatchObject([{ text: shown(view.title) }]);
      check(inFrame(content, { view }), view);
    }
  }, timeFor(locales.length));

  // The layout knows the start page. A page with a file of its own and an address that cannot be read are unknown to it.
  it.each([[500, "/"], [404, "/"], [500, "/a-page-of-its-own/"], [400, "/%E0%A4%A/"]])("says of a request that fails that it does, and leads to the start page: %i at %s", (status, address) => {
    const data = dataFor(address);
    const { words, wordsLang: lang, wordsDir: dir } = data.view;
    const [title, text] = status === 404 ? [words.notFoundTitle, words.notFoundText] : [words.failedTitle, words.failedText];
    const { head, body } = showError(status, data);
    expect(elements(head, "title")).toMatchObject([{ text: `${title} – ${shown(name)}` }]);
    expect(elements(body, "h1")).toMatchObject([{ text: title }]);
    expect(elements(body, "section")).toMatchObject([{ lang, dir }]);
    expect(elements(body, "p").map((element) => element["text"])).toEqual([text, words.toStart]);
    expect(elements(body, "a")).toMatchObject([{ href: localePath(defaultLocale), text: words.toStart }]);
  });
});
