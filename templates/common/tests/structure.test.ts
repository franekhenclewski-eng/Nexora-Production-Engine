import { afterEach, describe, expect, it, vi } from "vitest";
import { addressFrom, type EntriesOf, isMadeOnRequest, localeAt, partsOf, placeOf, placesOf, requestedAddress, versionsOf } from "../src/structure/addresses.ts";
import { labelOf, MAX_HEADER_ENTRIES, navigationOf } from "../src/structure/navigation.ts";
import type { Block, Page, Structure } from "../src/structure/types.ts";
import { wordLanguages, wordsFor } from "../src/structure/words.ts";

// Languages of its own, whatever those of this site are: one that is not first, one of another direction, one with two parts.
const site = vi.hoisted(() => ({ name: "Example", locales: ["pl", "en", "pt-BR", "ar"] }));
vi.mock("../src/site.ts", () => site);
const ALL = site.locales;

const block = (id: string, more: Partial<Block> = {}): Block => ({ id, kind: "text", topic: null, titles: [], form: null, needs: [], ...more });
/** A page whose titles say its id and language. */
const page = (id: string, more: Partial<Page> = {}, languages: readonly string[] = ALL, path = id): Page => ({
  id,
  type: "content",
  topic: null,
  parent: null,
  navigation: "primary",
  access: "public",
  blocks: [],
  versions: languages.map((locale) => ({ locale, path, title: `${id} ${locale}` })),
  ...more,
});
const home = page("home", { type: "home", navigation: "none" }, ALL, "");
const blog = page("blog", { type: "collection" });
const post = page("blog-entry", { type: "entry", parent: "blog", navigation: "none", versions: ALL.map((locale) => ({ locale, path: "blog/:entry", title: null })) });
const structureOf = (pages: readonly Page[], more: Partial<Structure> = {}): Structure => ({ runtime: "static", onePage: false, indexing: "allowed", pages, everywhere: [], forms: [], ...more });
const placeIn = (one: Page, locale: string, entry: string | null = null) => placeOf(one, locale, entry) ?? expect.fail(`${one.id} has no place in ${locale}`);
const hrefs = (entries: readonly { href: string }[]): string[] => entries.map(({ href }) => href);

describe("the addresses", () => {
  it("lie below the start page of their language, and only where the page exists", () => {
    const structure = structureOf([home, page("prices"), page("careers", {}, ["en"], "work/careers")]);
    expect(placesOf(structure).map(({ address }) => address)).toEqual(["/", "/en/", "/pt-br/", "/ar/", "/prices/", "/en/prices/", "/pt-br/prices/", "/ar/prices/", "/en/work/careers/"]);
    expect(placeOf(page("careers", {}, ["en"]), "pl")).toBeUndefined();
  });

  it("have one for each entry of a list, in the languages that the entry has, and none for the pattern itself", () => {
    const entriesOf: EntriesOf = ({ id }, locale) => (id === "blog" ? (locale === "pl" ? ["bread", "2024-review"] : locale === "ar" ? ["bread"] : []) : []);
    const own = (entries?: EntriesOf) => placesOf(structureOf([blog, post]), entries).filter(({ page: { type } }) => type === "entry").map(({ address }) => address);
    expect(own(entriesOf)).toEqual(["/blog/bread/", "/blog/2024-review/", "/ar/blog/bread/"]);
    expect(own()).toEqual([]);
    expect([placeOf(post, "pl"), placeOf(blog, "pl", "bread")]).toEqual([undefined, undefined]);
  });

  it.each([
    ["two pages", [page("team"), page("people", {}, ["en"], "team")], 'the address /en/team/: the page "team" and the page "people"'],
    ["a page and the start page of a language", [home, page("english", {}, ["pl"], "en")], 'the address /en/: the page "home" and the page "english"'],
    ["two entries", [blog, post], 'the address /blog/bread/: the entry "bread" of "blog" and the entry "bread" of "blog"', ["bread", "bread"]],
    ["an entry and a page below its list", [blog, page("archive", { parent: "blog" }, ["pl"], "blog/archive"), post], 'the address /blog/archive/: the page "archive" and the entry "archive" of "blog"', ["archive"]],
  ])("are refused where %s have the same one", (_, pages, message, entries: string[] = []) => {
    expect(() => placesOf(structureOf(pages), (_list, locale) => (locale === "pl" ? entries : []))).toThrow(message);
  });

  it.each(["", "2", "Bread", "a b", "a/b", "..", "a--b", "a.html", "календар"])('are refused for an entry with the id "%s"', (id) => {
    expect(() => placesOf(structureOf([blog, post]), () => [id])).toThrow(`the entry "${id}" of "blog" (pl) cannot have an address`);
  });

  it("are taken apart and put together again as a route has them", () => {
    for (const address of ["/", "/en/", "/pt-br/blog/bread/"]) expect(addressFrom(partsOf(address))).toBe(address);
    // Without the last slash, and one that would be another site if it kept both of its first ones.
    expect([addressFrom(partsOf("/en/prices")), addressFrom(partsOf("//example.com/a"))]).toEqual(["/en/prices/", "/example.com/a/"]);
  });

  it("are read from a request as they are meant, except for a slash that is encoded and what cannot be read", () => {
    expect(["/", "/en/%61-b/", "/%65n/a%2Db/", "/en//a/", "/en%2Fa/", "/a%252Db/", "/%E0%A4%A/"].map(requestedAddress)).toEqual(["/", "/en/a-b/", "/en/a-b/", "/en//a/", "/en%2Fa/", "/a%2Db/", "/%E0%A4%A/"]);
  });

  it("show their language also where no page is", () => {
    expect(["/", "/nothing/", "/en/", "/en/nothing/", "/pt-br/a/b/", "/ar", "/english/", "/pl/", "/fr/"].map(localeAt)).toEqual(["pl", "pl", "en", "en", "pt-BR", "ar", "pl", "pl", "pl"]);
  });

  it("are made for each request where the page is not for everybody or shows what became of a request, and never on a site without a server", () => {
    const account = page("account", { type: "function", access: "accounts" });
    const guests = page("programme", { access: "guests" });
    const result = page("payment-result", { type: "function", blocks: [block("payment-result", { kind: "result" })] });
    const onRequest = (one: Page, runtime: Structure["runtime"]): boolean => isMadeOnRequest(structureOf([], { runtime }), one);
    expect([account, guests, result, blog].map((one) => onRequest(one, "server"))).toEqual([true, true, true, false]);
    expect([result, blog].map((one) => onRequest(one, "static"))).toEqual([false, false]);
    for (const one of [account, guests]) expect(() => onRequest(one, "static")).toThrow(`The page "${one.id}" is not for everybody`);
  });
});

describe("the navigation", () => {
  const many = Array.from({ length: 9 }, (_, index) => page(`p${index + 1}`));
  const privacy = page("privacy", { type: "legal", navigation: "footer" });
  const account = page("account", { type: "function", navigation: "none" });
  const services = page("services", {}, ["pl", "en"]);
  const roofs = page("roofs", { parent: "services", navigation: "none" }, ["pl", "en"], "services/roofs");
  const flat = page("flat", { parent: "roofs", navigation: "none" }, ["pl"], "services/roofs/flat");
  const walls = page("walls", { parent: "services", navigation: "none" }, ["pl"], "services/walls");

  it("has seven entries in the header at most, and every page of the top level in the footer", () => {
    const { header, footer } = navigationOf(structureOf([home, ...many, account, privacy]), placeIn(home, "en"), "en");
    expect(hrefs(header)).toEqual(many.slice(0, MAX_HEADER_ENTRIES).map(({ id }) => `/en/${id}/`));
    expect(hrefs(footer)).toEqual([...many, privacy].map(({ id }) => `/en/${id}/`));
  });

  it("leaves out a page that does not exist in the language, and gives its place in the header to the next one", () => {
    const polish = page("p2", {}, ["pl"]);
    const { header, footer } = navigationOf(structureOf([home, ...many.map((one) => (one.id === "p2" ? polish : one))]), placeIn(home, "ar"), "ar");
    expect(hrefs(header)).toEqual(["p1", "p3", "p4", "p5", "p6", "p7", "p8"].map((id) => `/ar/${id}/`));
    expect(footer).toHaveLength(many.length - 1);
  });

  it("marks the page itself and the pages above it, and leads to those below or beside it", () => {
    const structure = structureOf([home, services, roofs, flat, walls, privacy]);
    const at = (one: Page, locale = "pl") => navigationOf(structure, placeIn(one, locale), locale);
    expect(at(services).header).toEqual([{ href: "/services/", label: { text: "services pl", lang: "pl", missing: false }, current: "page" }]);
    expect(at(flat).header).toMatchObject([{ href: "/services/", current: "true" }]);
    expect(at(privacy).header[0]).not.toHaveProperty("current");
    expect(at(flat).trail.map(({ href, current }) => [href, current])).toEqual([["/", undefined], ["/services/", "true"], ["/services/roofs/", "true"], ["/services/roofs/flat/", "page"]]);
    expect(at(services).trail).toEqual([]);
    expect([services, roofs, walls, privacy].map((one) => hrefs(at(one).below))).toEqual([["/services/roofs/", "/services/walls/"], ["/services/roofs/flat/"], ["/services/roofs/", "/services/walls/"], []]);
    expect(hrefs(at(services, "en").below)).toEqual(["/en/services/roofs/"]);
  });

  it("leads to the pages beside one whose own pages the language does not have, and to none from a page that has no other beside it", () => {
    const floors = page("floors", { parent: "services", navigation: "none" }, ["pl", "en"], "services/floors");
    const at = (one: Page, locale: string, ...pages: Page[]) => navigationOf(structureOf([home, services, ...pages]), placeIn(one, locale), locale).below;
    expect(at(roofs, "en", roofs, flat, floors).map(({ href, current }) => [href, current])).toEqual([["/en/services/roofs/", "page"], ["/en/services/floors/", undefined]]);
    expect(at(floors, "en", floors, walls)).toEqual([]);
    // The other entries are reached from the overview, and a page beside that is none of them.
    const archive = page("archive", { parent: "blog", navigation: "none" }, ALL, "blog/archive");
    expect(navigationOf(structureOf([home, blog, post, archive]), placeIn(post, "en", "bread"), "en").below).toEqual([]);
  });

  it("names the start page once where a page lies below it", () => {
    const below = page("team", { parent: home.id });
    expect(hrefs(navigationOf(structureOf([home, below]), placeIn(below, "pl"), "pl").trail)).toEqual(["/", "/team/"]);
    const start = page("home", { type: "home", navigation: "none", parent: "team" }, ALL, "");
    expect(navigationOf(structureOf([start, page("team")]), placeIn(start, "pl"), "pl").trail).toEqual([]);
  });

  it("ends where the pages above a page lead round in a circle", () => {
    const [a, b] = [page("a", { parent: "b" }), page("b", { parent: "a" })];
    expect(hrefs(navigationOf(structureOf([home, a, b]), placeIn(a, "pl"), "pl").trail)).toEqual(["/", "/b/", "/a/"]);
  });

  it("leads to the same page in each language that it exists in, by the name of the language", () => {
    const languagesOf = (one: Page) => navigationOf(structureOf([home, services, blog]), placeIn(one, "en"), "en").languages;
    expect(languagesOf(services)).toEqual([
      { href: "/services/", locale: "pl", name: "polski", dir: "ltr", current: false },
      { href: "/en/services/", locale: "en", name: "English", dir: "ltr", current: true },
    ]);
    expect(languagesOf(blog).at(-1)).toMatchObject({ href: "/ar/blog/", locale: "ar", dir: "rtl" });
  });

  it("leads from an entry to the same one in the languages that have it, and calls it by its title", () => {
    const structure = structureOf([home, blog, post]);
    const place = placeIn(post, "pl", "bread");
    const entriesOf: EntriesOf = (_, locale) => (locale === "en" ? ["cakes"] : ["bread"]);
    expect(versionsOf(structure, place, entriesOf).map(({ address }) => address)).toEqual(["/blog/bread/", "/pt-br/blog/bread/", "/ar/blog/bread/"]);
    const { trail, languages, below } = navigationOf(structure, place, "pl", { entryTitle: "Chleb", entriesOf });
    expect(trail.map(({ label }) => label.text)).toEqual(["home pl", "blog pl", "Chleb"]);
    expect([languages.length, below]).toEqual([3, []]);
    // Nobody has said which entries there are: the language of the page is the only one that is sure.
    expect(hrefs(navigationOf(structure, place, "pl").languages)).toEqual(["/blog/bread/"]);
  });

  it("marks nothing on the page for unknown addresses, and leads to the start page of each language", () => {
    const { header, trail, below, languages } = navigationOf(structureOf([home, services]), null, "en");
    expect(header).toEqual([{ href: "/en/services/", label: { text: "services en", lang: "en", missing: false } }]);
    expect([trail, below]).toEqual([[], []]);
    expect(languages.map(({ href, current }) => [href, current])).toEqual([["/", false], ["/en/", false], ["/pt-br/", false], ["/ar/", false]]);
  });

  it("says that a title is missing, in the words and with the mark of a language that has them", () => {
    const titles = [{ locale: "en", title: "Prices" }, { locale: "pl", title: null }];
    expect(labelOf(titles, "en", "prices")).toEqual({ text: "Prices", lang: "en", missing: false });
    expect(labelOf(titles, "pl", "prices")).toEqual({ text: "Brak tytułu (prices)", lang: "pl", missing: true });
    expect(labelOf(titles, "ar", "prices")).toEqual({ text: "Title missing (prices)", lang: "en", missing: true });
  });

  it("leads on a site of one page to the parts that have a title, then to its other pages, from everywhere", () => {
    const titled = (id: string): Block => block(id, { titles: ALL.map((locale) => ({ locale, title: locale === "ar" ? null : `${id} ${locale}` })) });
    const start = { ...home, blocks: [block("introduction"), titled("offer"), titled("contact")] };
    const pages = [start, blog, post, privacy];
    const header = (place: Page, locale: string, onePage = true) => hrefs(navigationOf(structureOf(pages, { onePage }), placeIn(place, locale), locale).header);
    expect(header(start, "pl")).toEqual(["/#offer", "/#contact", "/blog/"]);
    expect(header(privacy, "en")).toEqual(["/en/#offer", "/en/#contact", "/en/blog/"]);
    expect(header(start, "ar")).toEqual(["/ar/blog/"]);
    expect(header(start, "pl", false)).toEqual(["/blog/"]);
  });

  it("names on a public page no part of a closed start page, only the titles of other pages", () => {
    const start = { ...home, access: "guests" as const, blocks: [block("offer", { titles: ALL.map((locale) => ({ locale, title: `offer ${locale}` })) })] };
    const closed = { ...blog, access: "guests" as const };
    const structure = structureOf([start, closed, privacy], { runtime: "server", onePage: true, indexing: "refused" });
    const header = (place: Page | null) => navigationOf(structure, place && placeIn(place, "pl"), "pl").header.map(({ href, label }) => [href, label.text]);
    for (const inside of [start, closed]) expect(header(inside)).toEqual([["/#offer", "offer pl"], ["/blog/", "blog pl"]]);
    for (const outside of [privacy, null]) expect(header(outside)).toEqual([["/blog/", "blog pl"]]);
  });

  it("keeps the other pages in the header of a site of one page that has more parts than places", () => {
    const parts = Array.from({ length: MAX_HEADER_ENTRIES + 2 }, (_, at) => block(`part-${at}`, { titles: ALL.map((locale) => ({ locale, title: `Part ${at}` })) }));
    const start = { ...home, blocks: parts };
    const header = hrefs(navigationOf(structureOf([start, services, blog], { onePage: true }), placeIn(start, "pl"), "pl").header);
    expect(header).toHaveLength(MAX_HEADER_ENTRIES);
    expect([header[0], ...header.slice(-2)]).toEqual(["/#part-0", "/services/", "/blog/"]);
  });

  describe("of a site in one language", () => {
    afterEach(() => vi.doUnmock("../src/site.ts"));

    it("has no choice of the language", async () => {
      vi.resetModules();
      vi.doMock("../src/site.ts", () => ({ name: "Example", locales: ["ar"] }));
      const { navigationOf: navigate } = await import("../src/structure/navigation.ts");
      const place = { page: home, locale: "ar", address: "/", entry: null };
      expect([navigate(structureOf([home]), place, "ar").languages, navigate(structureOf([home]), null, "ar").languages]).toEqual([[], []]);
    });
  });
});

describe("the words of the interface", () => {
  const own = wordLanguages.map((language) => [language, wordsFor(language).words] as const);

  it("exist in Polish, English and German", () => {
    expect([...wordLanguages].sort()).toEqual(["de", "en", "pl"]);
  });

  it.each(own)("have each text, and no other: %s", (_, words) => {
    expect(Object.keys(words).sort()).toEqual(Object.keys(wordsFor("en").words).sort());
    expect(Object.entries(words).filter(([, text]) => typeof text !== "string" || text === "" || text !== text.trim())).toEqual([]);
  });

  it("are translated: no two languages share a text that is not listed", () => {
    const SHARED = ["menu"];
    const texts = own.flatMap(([, words]) => Object.entries(words).filter(([key]) => !SHARED.includes(key)).map(([, text]) => text));
    expect(texts.filter((text, at) => texts.indexOf(text) !== at)).toEqual([]);
  });

  it("follow the language without its region, and are English, said as such, for every other one", () => {
    expect(["pl", "de-AT", "en-GB", "pt-BR", "ar", "uk"].map((locale) => [wordsFor(locale).lang, wordsFor(locale).words.menu])).toEqual([["pl", "Menu"], ["de-AT", "Menü"], ["en-GB", "Menu"], ["en", "Menu"], ["en", "Menu"], ["en", "Menu"]]);
    expect(wordsFor("ar")).toMatchObject({ dir: "ltr", words: { skip: "Skip to content" } });
  });
});
