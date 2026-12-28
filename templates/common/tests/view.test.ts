import { afterEach, describe, expect, it, vi } from "vitest";
import { placeOf } from "../src/structure/addresses.ts";
import type { Block, BlockKind, Page, Structure } from "../src/structure/types.ts";
import { blockStates, frameOf, notFoundView, type PageView, viewOf } from "../src/structure/view.ts";

// Languages of its own, whatever those of this site are: two with words of their own, and two that share the English ones.
const site = vi.hoisted(() => ({ name: "Example & Sons", locales: ["pl", "en", "ar", "uk"] }));
vi.mock("../src/site.ts", () => site);
const ALL = site.locales;

const titles = (text: string) => ALL.map((locale) => ({ locale, title: locale === "uk" ? null : `${text} ${locale}` }));
const block = (id: string, kind: BlockKind, more: Partial<Block> = {}): Block => ({ id, kind, topic: null, titles: titles(id), form: null, needs: [], ...more });
const page = (id: string, blocks: readonly Block[], more: Partial<Page> = {}): Page => ({
  id, type: "content", topic: null, parent: null, navigation: "primary", access: "public", blocks,
  versions: titles(id).map((one) => ({ ...one, path: id === "home" ? "" : id })),
  ...more,
});
const home = page("home", [block("introduction", "text", { titles: ALL.map((locale) => ({ locale, title: null })) })], { type: "home", navigation: "none" });
const contact = page("contact", [block("contact", "contact"), block("enquiry", "form", { form: "enquiry-form" }), block("introduction", "custom")]);
const everywhere = [block("languages", "languages", { titles: [] }), block("analytics", "analytics", { titles: [] })];
const structure: Structure = { runtime: "server", onePage: false, pages: [home, contact], everywhere, forms: [] };
const at = (one: Page, locale: string): PageView => viewOf(structure, placeOf(one, locale) ?? expect.fail(`${one.id} has no place in ${locale}`));

describe("what a page shows", () => {
  it("has its own title and that of the site for the browser, and the name of the site alone on a start page", () => {
    expect([at(home, "pl").title, at(contact, "en").title, at(contact, "uk").title]).toEqual(["Example & Sons", "contact en – Example & Sons", "Title missing (contact) – Example & Sons"]);
    expect([at(home, "en").heading, at(contact, "uk").heading]).toEqual([{ text: "Example & Sons", lang: "en", missing: false }, { text: "Title missing (contact)", lang: "en", missing: true }]);
  });

  it("states its language and direction, and those of the words that it borrows", () => {
    expect(at(home, "pl")).toMatchObject({ locale: "pl", dir: "ltr", wordsLang: "pl", wordsDir: "ltr" });
    expect(at(home, "ar")).toMatchObject({ locale: "ar", dir: "rtl", wordsLang: "en", wordsDir: "ltr" });
  });

  it("has the header of its language, in which only the page itself is current", () => {
    expect(at(contact, "en").header).toEqual({
      name: site.name,
      home: "/en/",
      current: "/en/contact/",
      navigation: { label: "Main navigation", menu: "Menu", skip: "Skip to content", items: [{ href: "/en/contact/", label: "contact en" }] },
    });
    expect(at(home, "en").header.current).toBeUndefined();
    const alone = frameOf({ ...structure, pages: [home] }, "/", "x");
    expect(alone.header).toEqual({ name: site.name, home: "/", current: undefined, navigation: undefined });
  });

  it("holds each block in its order with a notice in its place, then those that stand on every page", () => {
    expect(at(contact, "en").blocks).toEqual([
      // It has the title of the page, which stands there as the heading already.
      { id: "contact", title: null, state: "not-built", notice: "This part of the page does not work yet.", form: null },
      { id: "enquiry", title: { text: "enquiry en", lang: "en", missing: false }, state: "not-built", notice: "This part of the page does not work yet.", form: "enquiry-form" },
      { id: "introduction", title: { text: "introduction en", lang: "en", missing: false }, state: "unsupported", notice: "This part of the page does not work yet.", form: null },
      // Without a title, the notice says which part it stands for.
      { id: "analytics", title: null, state: "not-built", notice: "This part of the page does not work yet. (analytics)", form: null },
    ]);
    expect(at(home, "pl").blocks[0]).toEqual({ id: "introduction", title: { text: "Brak tytułu (introduction)", lang: "pl", missing: true }, state: "no-content", notice: "Brakuje jeszcze tego tekstu.", form: null });
  });

  it("has the choice of the language in the frame, with the id of its block", () => {
    const { languages, languagesId } = at(contact, "en");
    expect(languagesId).toBe("languages");
    expect(languages.map(({ href, current }) => [href, current])).toEqual([["/contact/", false], ["/en/contact/", true], ["/ar/contact/", false], ["/uk/contact/", false]]);
  });

  it("is plain data, which a framework may send to the browser", () => {
    for (const view of [at(contact, "ar"), notFoundView(structure, null)]) expect(structuredClone(view)).toEqual(view);
  });

  it("names the kinds that are not built yet: the list gets shorter with each one that works", () => {
    const kinds = Object.entries(blockStates);
    expect(kinds.filter(([, state]) => state === "built").map(([kind]) => kind)).toEqual(["languages"]);
    expect(kinds.filter(([, state]) => state === "no-content").map(([kind]) => kind)).toEqual(["text"]);
    // What only somebody who writes it for this site can build.
    expect(kinds.filter(([, state]) => state === "unsupported").map(([kind]) => kind)).toEqual(["custom"]);
    expect(kinds.filter(([, state]) => state === "not-built").map(([kind]) => kind).sort()).toEqual([
      "account", "analytics", "booking", "cart", "checkout", "contact", "downloads", "editing", "entries", "entry", "form", "gallery", "live-chat", "map", "media",
      "outside", "payment", "product", "products", "result", "search", "sign-in",
    ]);
  });
});

describe("the page for unknown addresses", () => {
  it("speaks on a server the language in whose part of the site the address lies", () => {
    expect(notFoundView(structure, "/en/nothing/")).toMatchObject({
      type: "not-found",
      locale: "en",
      title: "Page not found – Example & Sons",
      parts: [{ lang: "en", title: "Page not found", starts: [{ href: "/en/", locale: "en", label: "Go to the start page", lang: "en" }] }],
    });
    expect(notFoundView(structure, "/nothing/").parts).toMatchObject([{ lang: "pl", starts: [{ href: "/", label: "Przejdź do strony głównej" }] }]);
    // Arabic has no words of its own: the page is Arabic, its text says that it is English.
    expect(notFoundView(structure, "/ar/nothing/")).toMatchObject({ locale: "ar", dir: "rtl", parts: [{ lang: "en", dir: "ltr", starts: [{ href: "/ar/", lang: "en", dir: "ltr" }] }] });
  });

  it.each([["whose address nobody knows", structure, null], ["of a host of files", { ...structure, runtime: "static" as const }, "/404"]])("speaks every language of the site: one %s", (_, own, address) => {
    const { locale, parts, languages, header } = notFoundView(own, address);
    expect([locale, header.current, languages.some(({ current }) => current)]).toEqual(["pl", undefined, false]);
    expect(parts.map(({ lang, title }) => [lang, title])).toEqual([["pl", "Nie znaleziono strony"], ["en", "Page not found"]]);
    expect(parts[0]?.starts).toEqual([{ href: "/", locale: "pl", label: "Przejdź do strony głównej", lang: "pl", dir: "ltr" }]);
    // The languages that share the English words are told apart by their own names.
    expect(parts[1]?.starts.map(({ href, label, lang, dir }) => [href, label, lang, dir])).toEqual([["/en/", "English", "en", "ltr"], ["/ar/", "العربية", "ar", "rtl"], ["/uk/", "українська", "uk", "ltr"]]);
  });
});

describe("a site in one language", () => {
  afterEach(() => vi.doUnmock("../src/site.ts"));

  it("shows a notice where the choice of the language was planned", async () => {
    vi.resetModules();
    vi.doMock("../src/site.ts", () => ({ name: "Example", locales: ["en"] }));
    const { viewOf: view, notFoundView: notFound } = await import("../src/structure/view.ts");
    const { blocks, languages } = view(structure, { page: home, locale: "en", address: "/", entry: null });
    expect(languages).toEqual([]);
    expect(blocks.map(({ id, state }) => [id, state])).toEqual([["introduction", "no-content"], ["languages", "not-built"], ["analytics", "not-built"]]);
    expect(notFound(structure, null).parts).toHaveLength(1);
  });
});
