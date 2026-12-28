import { afterEach, describe, expect, it, vi } from "vitest";
import { TRIAL } from "../src/structure/access.ts";
import { placeOf } from "../src/structure/addresses.ts";
import type { Block, BlockKind, Page, Structure } from "../src/structure/types.ts";
import { blockStates, closedView, frameOf, notFoundView, type PageView, viewFor, viewOf } from "../src/structure/view.ts";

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
const structure: Structure = { runtime: "server", onePage: false, indexing: "allowed", pages: [home, contact], everywhere, forms: [] };
const at = (one: Page, locale: string): PageView => viewOf(structure, placeOf(one, locale) ?? expect.fail(`${one.id} has no place in ${locale}`));

describe("what a page shows", () => {
  it("has its own title and that of the site for the browser, and the name of the site alone on a start page", () => {
    expect([at(home, "pl").title, at(contact, "en").title, at(contact, "uk").title]).toEqual(["Example & Sons", "contact en – Example & Sons", "Title missing (contact) – Example & Sons"]);
    expect([at(home, "en").heading, at(contact, "uk").heading]).toEqual([{ text: "Example & Sons", lang: "en", missing: false }, { text: "Title missing (contact)", lang: "en", missing: true }]);
  });

  it("tells search engines to leave it out where not everybody may open it or the site is not to be found, and nowhere else", () => {
    const [guests, account] = [page("guests", [], { access: "guests" }), page("account", [], { access: "accounts" })];
    const markOf = (one: Page, more: Partial<Structure> = {}) => viewOf({ ...structure, pages: [home, contact, guests, account], ...more }, placeOf(one, "en") ?? expect.fail()).head.noindex;
    expect([home, contact, guests, account].map((one) => markOf(one))).toEqual([false, false, true, true]);
    expect([home, contact, guests, account].map((one) => markOf(one, { indexing: "refused" }))).toEqual([true, true, true, true]);
    // The page for unknown addresses, and one with a file of its own, go with the start page.
    const unknown = (more: Partial<Structure>) => [notFoundView({ ...structure, ...more }, "/en/nothing/"), notFoundView({ ...structure, ...more }, null), frameOf({ ...structure, ...more }, "/own/", "x")].map(({ head }) => head.noindex);
    expect(unknown({ pages: [home, guests] })).toEqual([false, false, false]);
    expect(unknown({ indexing: "refused" })).toEqual([true, true, true]);
    expect(unknown({ pages: [{ ...home, access: "guests" }] })).toEqual([true, true, true]);
  });

  it("says on a public page no more of a closed one than its title and address", () => {
    const secret = page("party", [block("secret-place", "form", { titles: titles("secret title"), form: "secret-form", needs: ["secret-need"] })], { access: "guests" });
    const pages = [home, contact, secret];
    for (const view of [viewOf({ ...structure, pages }, placeOf(contact, "en") ?? expect.fail()), notFoundView({ ...structure, pages }, "/en/nothing/")]) {
      expect(JSON.stringify(view)).toContain("party en");
      expect(JSON.stringify(view)).not.toContain("secret");
    }
  });

  describe("in place of a page that is closed", () => {
    const secret = (id: string, more: Partial<Page> = {}) => page(id, [block("secret-place", "form", { titles: titles("secret title"), form: "secret-form", needs: ["secret-need"] })], { access: "guests", ...more });
    const party = secret("party");
    const start = secret("home", { type: "home", navigation: "none" });
    const show = (one: Page, locale: string, trial: unknown, more: Partial<Structure> = {}) => viewFor({ ...structure, pages: [home, contact, party], ...more }, placeOf(one, locale) ?? expect.fail(), trial);

    it("says that it is not open yet, in the language of its address, and leads to the start page", () => {
      const view = show(party, "pl", undefined);
      expect(view).toMatchObject({ type: "closed", locale: "pl", title: "Ta strona nie jest jeszcze otwarta – Example & Sons", head: { noindex: true } });
      expect("parts" in view && view.parts).toEqual([
        { lang: "pl", dir: "ltr", title: "Ta strona nie jest jeszcze otwarta", text: "Jest przeznaczona tylko dla wybranych osób. Na razie nikt nie może jej otworzyć.", starts: [{ href: "/", locale: "pl", label: "Przejdź do strony głównej", lang: "pl", dir: "ltr" }] },
      ]);
      expect(show(party, "ar", undefined)).toMatchObject({ locale: "ar", dir: "rtl", parts: [{ lang: "en", dir: "ltr", title: "This page is not open yet" }] });
    });

    it("gives away nothing but the title that every page names: no part of it, also not in the header of a site of one page", () => {
      const pages = [start, contact, party];
      for (const one of [start, party]) {
        const view = show(one, "en", undefined, { pages, onePage: true });
        expect(view.type).toBe("closed");
        expect(JSON.stringify(view)).not.toContain("secret");
        expect(view.header.navigation?.items).toEqual([{ href: "/en/contact/", label: "contact en" }, { href: "/en/party/", label: "party en" }]);
        // A start page that is closed is no way out.
        expect("parts" in view && view.parts.map(({ starts }) => starts)).toEqual([[]]);
        expect(JSON.stringify(show(one, "en", TRIAL.value, { pages, onePage: true }))).toContain("secret");
      }
    });

    it("stands there unless the variable has its one value, and never in place of a page for everybody", () => {
      for (const trial of [undefined, "", "true"]) expect([home, contact, party].map((one) => show(one, "en", trial).type)).toEqual(["page", "page", "closed"]);
      expect([home, contact, party].map((one) => show(one, "en", TRIAL.value).type)).toEqual(["page", "page", "page"]);
    });
  });

  it("states its language and direction, and those of the words that it borrows", () => {
    expect(at(home, "pl")).toMatchObject({ locale: "pl", dir: "ltr", wordsLang: "pl", wordsDir: "ltr" });
    expect(at(home, "ar")).toMatchObject({ locale: "ar", dir: "rtl", wordsLang: "en", wordsDir: "ltr" });
  });

  it("has the header of its language, in which the page itself is current, and the entry above it is marked as such", () => {
    expect(at(contact, "en").header).toEqual({
      name: site.name,
      home: "/en/",
      navigation: { label: "Main navigation", menu: "Menu", skip: "Skip to content", items: [{ href: "/en/contact/", label: "contact en", current: "page" }] },
      // There are four, and the header has room for the names of three.
      languages: { label: "Languages", items: [{ href: "#languages", label: "Languages" }] },
    });
    const branch = page("branch", [], { parent: "contact" });
    const itemsOf = (one: Page) => viewOf({ ...structure, pages: [home, contact, branch] }, placeOf(one, "en") ?? expect.fail()).header.navigation?.items.map(({ href, current }) => [href, current]);
    expect([home, branch].map(itemsOf)).toEqual([[["/en/contact/", undefined]], [["/en/contact/", "true"]]]);
  });

  it("writes no part of the header that has nothing to say", () => {
    const alone = frameOf({ ...structure, pages: [home], everywhere: [] }, "/", "x").header;
    expect(Object.entries(alone)).toEqual([["name", site.name], ["home", "/"]]);
  });

  it("says in the header which text is in another language than what stands around it, and which runs in another direction than the page", () => {
    const { navigation, languages } = at(contact, "ar").header;
    // The words are English on this page, its titles are Arabic.
    expect(navigation).toMatchObject({ menu: "Menu", lang: "en", dir: "ltr" });
    expect(navigation?.items).toEqual([{ href: "/ar/contact/", label: "contact ar", lang: "ar", current: "page" }]);
    expect(languages).toEqual({ label: "Languages", lang: "en", dir: "ltr", items: [{ href: "#languages", label: "Languages" }] });
    // In Ukrainian the title is missing, too, and the note says so in the language of the words around it.
    expect(at(contact, "uk").header.navigation).toMatchObject({ lang: "en", items: [{ href: "/uk/contact/", label: "Title missing (contact)", current: "page" }] });
    expect(at(contact, "uk").header.navigation?.items[0]).not.toHaveProperty("lang");
    expect(at(contact, "pl").header.navigation).not.toHaveProperty("lang");
  });

  it("names up to three languages in the header, each in its own, and none on a page that exists in one alone", () => {
    const only = (...languages: string[]): Page => ({ ...contact, versions: contact.versions.filter(({ locale }) => languages.includes(locale)) });
    const headerOf = (one: Page, locale: string) => viewOf({ ...structure, pages: [home, one] }, placeOf(one, locale) ?? expect.fail()).header.languages;
    expect(headerOf(only("pl", "ar", "uk"), "pl")).toEqual({
      label: "Języki",
      items: [
        { href: "/contact/", hreflang: "pl", label: "polski", current: true },
        { href: "/ar/contact/", hreflang: "ar", label: "العربية", lang: "ar", dir: "rtl" },
        { href: "/uk/contact/", hreflang: "uk", label: "українська", lang: "uk" },
      ],
    });
    // From an Arabic page, whose words are English: the English name needs no language, but its direction.
    expect(headerOf(only("en", "ar"), "ar")?.items).toEqual([
      { href: "/en/contact/", hreflang: "en", label: "English", dir: "ltr" },
      { href: "/ar/contact/", hreflang: "ar", label: "العربية", lang: "ar", current: true },
    ]);
    expect(headerOf(only("en"), "en")).toBeUndefined();
    // Without a list in the footer that has an id, there is nothing to lead to.
    expect(frameOf({ ...structure, everywhere: [] }, "/", "x").header.languages).toBeUndefined();
  });

  it("says below another page how to get up to the start page, and in which language each title and the words are", () => {
    const branch = page("branch", [], { parent: "contact", navigation: "none" });
    const hall = page("hall", [], { parent: "branch", navigation: "none" });
    const trailOf = (one: Page, locale: string) => viewOf({ ...structure, pages: [home, contact, branch, hall] }, placeOf(one, locale) ?? expect.fail()).trail;
    expect([home, contact].map((one) => trailOf(one, "pl"))).toEqual([null, null]);
    expect(trailOf(hall, "pl")).toEqual({
      label: "Jesteś tutaj",
      items: [{ href: "/", label: "home pl" }, { href: "/contact/", label: "contact pl" }, { href: "/branch/", label: "branch pl" }],
      current: { label: "hall pl" },
    });
    // The words are English on both of these pages. On the Arabic one the titles are Arabic; on the Ukrainian one they are missing, and the note is English.
    expect(trailOf(branch, "ar")).toEqual({
      label: "You are here",
      lang: "en",
      items: [{ href: "/ar/", label: "home ar", lang: "ar" }, { href: "/ar/contact/", label: "contact ar", lang: "ar" }],
      current: { label: "branch ar", lang: "ar" },
    });
    expect(trailOf(branch, "uk")).toEqual({
      label: "You are here",
      lang: "en",
      items: [{ href: "/uk/", label: "Title missing (home)" }, { href: "/uk/contact/", label: "Title missing (contact)" }],
      current: { label: "Title missing (branch)" },
    });
    const untitled = { ...branch, versions: branch.versions.map((one) => ({ ...one, title: null })) };
    expect(viewOf({ ...structure, pages: [home, contact, untitled] }, placeOf(untitled, "ar") ?? expect.fail()).trail?.current).toEqual({ label: "Title missing (branch)", dir: "ltr" });
  });

  it("names what a block and the choice of the language need", () => {
    const newsletter = block("newsletter", "form", { needs: ["newsletter-provider", "email"] });
    const choice = block("languages", "languages", { titles: [], needs: ["translations"] });
    const view = viewOf({ ...structure, pages: [page("contact", [newsletter, block("text", "text")])], everywhere: [choice] }, { page: page("contact", [newsletter, block("text", "text")]), locale: "en", address: "/en/contact/", entry: null });
    expect(view.blocks.map(({ id, needs }) => [id, needs])).toEqual([["newsletter", "newsletter-provider email"], ["text", null]]);
    expect([view.languagesNeeds, at(contact, "en").languagesNeeds]).toEqual(["translations", null]);
  });

  it("holds each block in its order with a notice in its place, then those that stand on every page", () => {
    expect(at(contact, "en").blocks).toEqual([
      // It has the title of the page, which stands there as the heading already.
      { id: "contact", title: null, state: "not-built", notice: "This part of the page does not work yet.", form: null, needs: null },
      { id: "enquiry", title: { text: "enquiry en", lang: "en", missing: false }, state: "not-built", notice: "This part of the page does not work yet.", form: "enquiry-form", needs: null },
      { id: "introduction", title: { text: "introduction en", lang: "en", missing: false }, state: "unsupported", notice: "This part of the page does not work yet.", form: null, needs: null },
      // Without a title, the notice says which part it stands for.
      { id: "analytics", title: null, state: "not-built", notice: "This part of the page does not work yet. (analytics)", form: null, needs: null },
    ]);
    expect(at(home, "pl").blocks[0]).toEqual({ id: "introduction", title: { text: "Brak tytułu (introduction)", lang: "pl", missing: true }, state: "no-content", notice: "Brakuje jeszcze tego tekstu.", form: null, needs: null });
  });

  it("has the choice of the language in the frame, with the id of its block", () => {
    const { languages, languagesId } = at(contact, "en");
    expect(languagesId).toBe("languages");
    expect(languages.map(({ href, current }) => [href, current])).toEqual([["/contact/", false], ["/en/contact/", true], ["/ar/contact/", false], ["/uk/contact/", false]]);
  });

  it("is plain data, which a framework may send to the browser", () => {
    for (const view of [at(contact, "ar"), notFoundView(structure, null), closedView(structure, { address: "/ar/contact/", locale: "ar" })]) expect(structuredClone(view)).toEqual(view);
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
    expect([locale, header.navigation?.items.some(({ current }) => current), languages.some(({ current }) => current)]).toEqual(["pl", false, false]);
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
