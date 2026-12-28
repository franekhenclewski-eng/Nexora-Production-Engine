import { once } from "node:events";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

// How templates/common/harness/planned.ts looks for the pages of nexora.project.json, on a small server with pages written by
// hand. What the three frameworks build is looked at by `npm run check:projects`.
interface Block {
  id: string;
  form: string | null;
  needs: string[];
}
interface Page {
  id: string;
  type: string;
  access: string;
  linked: boolean;
  versions: { locale: string; address: string }[];
  blocks: Block[];
}
interface Expected {
  indexing: string;
  pages: Page[];
  everywhere: Block[];
}
interface Version {
  page: string;
  locale: string;
  address: string;
  status: number | null;
  lang: string | null;
  heading: string | null;
  linked: boolean | null;
  noindex: boolean;
  description: boolean;
  blocks: { id: string; state: string; form: object | null; needs: string[]; heading: string | null }[];
  entries: { found: number; looked: string[] } | null;
}
interface Outcome {
  found: { versions: Version[]; unplanned: { pages: string[]; forms: string[] } };
  problems: string[];
}
interface ClosedPage {
  page: string;
  locale: string;
  address: string;
  blocks: string[];
  titles: string[];
}
interface Planned {
  closedIn(expected: Expected, found: Outcome["found"]): ClosedPage[];
  checkClosed(origin: string, asked: ClosedPage[]): Promise<string[]>;
  checkPlanned(origin: string, expected: Expected, reached: { all: string[]; linked: string[] | null; onlyHidden?: string[] }): Promise<Outcome>;
  readExpected(text: string): Expected;
  startsOf(expected: Expected): string[];
  blocksOf(expected: Expected, pages: string[]): Map<string, string[]>;
}
const { blocksOf, checkClosed, checkPlanned, closedIn, readExpected, startsOf } = (await import(pathToFileURL(join(process.cwd(), "templates/common/harness/planned.ts")).href)) as Planned;

const { checkLinks } = (await import(pathToFileURL(join(process.cwd(), "templates/common/harness/links.ts")).href)) as {
  checkLinks(site: { origin: string; pages: string[] }, load: undefined, starts: string[]): Promise<{ pages: string[]; linked: string[] | null; onlyHidden?: string[] }>;
};

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
});
async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener).listen(0, "127.0.0.1");
  servers.push(server);
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const NOTICE = `<div data-unfinished="no-content">x</div>`;
/** The page "team", as it has to be: with one block, a form and what it needs. */
const FORM = `<section id="ask" data-needs="mail captcha"><div data-unfinished="not-built" data-form="contact-form">x</div></section>`;
const EVERYWHERE = `<nav id="languages">x</nav>`;
interface Parts {
  lang?: string;
  head?: string;
  heading?: string;
  main?: string;
  footer?: string;
}
const html = ({ lang = ` lang="pl"`, head = "<title>x</title>", heading = "<h1>Zespół</h1>", main = `<section id="team">${NOTICE}</section>${FORM}`, footer = EVERYWHERE }: Parts = {}): string =>
  `<!doctype html><html${lang}><head>${head}</head><body><main id="main">${heading}${main}</main><footer>${footer}</footer></body></html>`;

const TEAM: Page = {
  id: "team",
  type: "content",
  access: "public",
  linked: true,
  versions: [{ locale: "pl", address: "/zespol/" }],
  blocks: [
    { id: "team", form: null, needs: [] },
    { id: "ask", form: "contact-form", needs: ["mail", "captcha"] },
  ],
};
const LANGUAGES: Block = { id: "languages", form: null, needs: [] };

/** Checks a site of these pages, on which links lead to all of them; any other address is answered with 404 and the page `unknown`. */
async function check(site: Record<string, string>, pages: Page[] = [TEAM], { all = Object.keys(site), linked = all as string[] | null, onlyHidden = [] as string[], indexing = "allowed", unknown = undefined as string | undefined } = {}): Promise<Outcome> {
  const origin = await serve(({ url = "/" }, response) => {
    const page = site[url];
    response.writeHead(page === undefined ? 404 : 200, { "content-type": "text/html" }).end(page ?? unknown);
  });
  return checkPlanned(origin, { indexing, pages, everywhere: [LANGUAGES] }, { all, linked, onlyHidden });
}
const where = "team@pl /zespol/";

describe("the check of the planned pages", () => {
  it("accepts a page with all that belongs to it, and says what is there", async () => {
    const { found, problems } = await check({ "/zespol/": html() });
    expect(problems).toEqual([]);
    expect(found).toEqual({
      versions: [
        {
          page: "team",
          locale: "pl",
          address: "/zespol/",
          status: 200,
          lang: "pl",
          heading: "Zespół",
          linked: true,
          noindex: false,
          description: false,
          blocks: [
            { id: "team", state: "no-content", form: null, needs: [], heading: null },
            { id: "ask", state: "not-built", form: { id: "contact-form", place: "notice" }, needs: ["mail", "captcha"], heading: null },
            { id: "languages", state: "complete", form: null, needs: [], heading: null },
          ],
          entries: null,
        },
      ],
      unplanned: { pages: [], forms: [] },
    });
  });

  it.each<[string, Parts, string[]]>([
    ["another language", { lang: ` lang="en"` }, ['its language is "en"']],
    ["no language", { lang: "" }, ['its language is ""']],
    ["no title", { head: "" }, ["has no title"]],
    ["a title only in a drawing", { head: "", heading: "<h1>x</h1><svg><title>x</title></svg>" }, ["has no title"]],
    ["an empty title", { head: "<title> </title>" }, ["has no title"]],
    ["no heading", { heading: "" }, ["has 0 headings of the first level, not 1"]],
    ["a heading without text", { heading: "<h1><b> </b></h1>" }, ["has 0 headings of the first level, not 1"]],
    ["two headings", { heading: "<h1>x</h1><h1>y</h1>" }, ["has 2 headings of the first level, not 1"]],
    ["no block", { main: FORM }, ['the block "team" is missing']],
    ["no block with a form, which gives one line", { main: `<p id="team">x</p>` }, ['the block "ask" is missing']],
    ["a block that only a template holds", { main: `<template><p id="team">x</p></template>${FORM}` }, ['the block "team" is missing']],
    ["a block twice", { main: `<p id="team">x</p>${FORM}`, footer: `${EVERYWHERE}<p id="team">x</p><p id="team">x</p>` }, ['the block "team" is there 3 times']],
    ["a block outside <main>", { main: FORM, footer: `<p id="team">x</p>${EVERYWHERE}` }, ['the block "team" is not in <main>']],
    ["no block that stands on every page", { footer: "" }, ['the block "languages" is missing']],
    ["an unknown state", { main: `<p id="team" data-unfinished="nearly">x</p>${FORM}` }, ['the block "team" has the unknown state "nearly"']],
    ["the state of what is finished", { main: `<p id="team" data-unfinished="complete">x</p>${FORM}` }, ['the block "team" has the unknown state "complete"']],
    ["a hidden block", { main: `<section hidden id="team">${NOTICE}</section>${FORM}` }, ['the block "team" is hidden']],
    ["a block in something hidden, which gives one line", { main: `${FORM}<div hidden="hidden"><section id="team"></section></div>` }, ['the block "team" is hidden']],
    ["every block of a hidden <main>", { heading: "", main: `</main><main hidden><h1>x</h1><section id="team">${NOTICE}</section>${FORM}` }, ['the block "team" is hidden', 'the block "ask" is hidden']],
    ["an empty block", { main: `<section id="team"></section>${FORM}` }, ['the block "team" is empty']],
    ["a block of empty boxes and code", { main: `<section id="team"> <p>&nbsp;</p><!-- x --><script>x</script><style>x</style><template>x</template><input type="hidden"></section>${FORM}` }, ['the block "team" is empty']],
    ["a block in which everything is hidden", { main: `<section id="team"><h2 hidden>x</h2><p hidden>x <img src="x"></p></section>${FORM}` }, ['the block "team" is empty']],
    ["an empty block without its form, which gives one line", { main: `<p id="team">x</p><p id="ask" data-needs="mail captcha"></p>` }, ['the block "ask" is empty']],
    ["a block with nothing but its hidden form, which gives one line", { main: `<p id="team">x</p><section id="ask" data-needs="mail captcha"><form hidden data-form="contact-form"><input></form></section>` }, ['the block "ask" is empty']],
    ["a notice in place of a form that does not say so", { main: `<p id="team">x</p><p id="ask" data-needs="mail captcha"><b data-form="contact-form">later</b></p>` }, ['the block "ask" has only a notice in place of the form "contact-form", and no state that says so']],
    ["no form", { main: `<p id="team">x</p><p id="ask" data-needs="mail captcha">x</p>` }, ['the form "contact-form" is missing in the block "ask"']],
    ["a form that nobody sees", { main: `<p id="team">x</p><p id="ask" data-needs="mail captcha">x<span hidden><b data-form="contact-form" data-unfinished="not-built">x</b></span></p>` }, ['the form "contact-form" is hidden']],
    ["a hidden form beside its notice, which says nothing of itself", { main: `<p id="team">x</p><div id="ask" data-needs="mail captcha"><form hidden data-form="contact-form"><input></form><b data-form="contact-form">later</b></div>` }, ['the block "ask" has only a notice in place of the form "contact-form", and no state that says so']],
    ["the form in another block", { main: `<p id="team" data-form="contact-form">x</p><p id="ask" data-needs="mail captcha">x</p>` }, ['the form "contact-form" is missing in the block "ask"']],
    ["no word of what it needs", { main: `<p id="team">x</p><p id="ask"><b data-form="contact-form" data-unfinished="not-built">x</b></p>` }, ['the block "ask" does not name what it needs: mail captcha']],
    ["what it needs in another order", { main: `<p id="team">x</p><p id="ask" data-needs="captcha mail"><b data-form="contact-form" data-unfinished="not-built">x</b></p>` }, ['the block "ask" does not name what it needs: mail captcha']],
    ["a need that the block does not have", { main: `<p id="team" data-needs="mail">x</p>${FORM}` }, ['the block "team" does not name what it needs: nothing']],
  ])("finds %s", async (_name, parts, problems) => {
    expect((await check({ "/zespol/": html(parts) })).problems).toEqual(problems.map((problem) => `${where}: ${problem}`));
  });

  it("gives no better state than not-built to a block whose form nobody sees, and names no mark for it that the results do not have", async () => {
    const { found } = await check({ "/zespol/": html({ main: `<p id="team">x</p><div id="ask" data-needs="mail captcha"><h2>Ask</h2><form hidden data-form="contact-form"><input></form></div>` }) });
    expect(found.versions[0]?.blocks[1]).toEqual({ id: "ask", state: "not-built", form: { id: "contact-form", place: "form" }, needs: ["mail", "captcha"], heading: "Ask" });
    // As in a closed <details>, a visitor can reach this one.
    expect((await check({ "/zespol/": html({ main: `<p id="team">x</p><div id="ask" data-needs="mail captcha"><h2>Ask</h2><form hidden="until-found" data-form="contact-form"><input></form></div>` }) })).problems).toEqual([]);
  });

  it("gives no better state than not-built to a block that nobody sees, is empty or has a notice for its form", async () => {
    const seen = async (main: string) => (await check({ "/zespol/": html({ main }) })).found.versions[0]?.blocks.slice(0, 2).map(({ state }) => state);
    expect(await seen(`<p id="team" hidden>x</p><p id="ask" data-needs="mail captcha"><b data-form="contact-form">later</b></p>`)).toEqual(["not-built", "not-built"]);
    expect(await seen(`<p id="team"></p><p id="ask" hidden data-unfinished="unsupported">x</p>`)).toEqual(["not-built", "unsupported"]);
  });

  it.each(["<img>", "<svg></svg>", "<video></video>", "<iframe></iframe>", "<input>", "<select></select>", "<textarea></textarea>", "<button></button>", "<noscript>x</noscript>", `<details><summary></summary>x</details>`, `<p hidden="until-found">x</p>`])("takes a block with %s for one that is not empty", async (content) => {
    expect((await check({ "/zespol/": html({ main: `<div id="team"><div>${content}</div></div>${FORM}` }) })).problems).toEqual([]);
  });

  it("gives the first heading in each block that a visitor sees, as one line", async () => {
    const main = `<section id="team"><h2 hidden>no</h2><h3> </h3><div><h3>Nasz\n <bdi>zespół</bdi> ${"x".repeat(300)}</h3></div><h2>later</h2></section><h2>between</h2>${FORM}`;
    const { found, problems } = await check({ "/zespol/": html({ main }) });
    expect(problems).toEqual([]);
    expect(found.versions[0]?.blocks.map(({ heading }) => heading)).toEqual([`Nasz zespół ${"x".repeat(188)}`, null, null]);
  });

  it("takes a page that sends its visitors on at once for a redirect, with one line, but not one that waits", async () => {
    const refresh = (content: string) => `<meta http-equiv="Refresh" content="${content}">`;
    // One with all of its marks, and one that has nothing else.
    for (const page of [html({ head: `<title>x</title>${refresh("0;url=/team/")}` }), `<!doctype html>${refresh("0;url=/team/")}`]) {
      const { found, problems } = await check({ "/zespol/": page });
      expect(problems).toEqual([`${where}: sends its visitors on to /team/`]);
      expect(found.versions[0]).toMatchObject({ status: 200, lang: null, heading: null, blocks: [] });
    }
    for (const head of [refresh("9;url=/team/"), refresh("60"), `<noscript>${refresh("0;url=/team/")}</noscript>`]) expect((await check({ "/zespol/": html({ head: `<title>x</title>${head}` }) })).problems).toEqual([]);
  });

  it.each<[string, string, string[]]>([
    ["React streams", `<!--$?--><template id="B:0"></template>…<!--/$--><div hidden id="S:0"><a href="/zespol/">x</a></div>`, []],
    ["a button opens", `<button aria-expanded="false" aria-controls="menu">Menu</button><nav hidden id="menu"><a href="/zespol/">x</a></nav>`, []],
    ["nothing opens", `<nav hidden id="menu"><a href="/zespol/">x</a></nav>`, [`${where}: a start page leads to it only by way of a hidden link`]],
    ["is not there", "", [`${where}: no link leads to it from a start page`]],
  ])("judges the link to a page in what %s", async (_name, start, problems) => {
    const site: Record<string, string> = { "/": start, "/zespol/": html() };
    const origin = await serve(({ url = "/" }, response) => void response.writeHead(site[url] === undefined ? 404 : 200, { "content-type": "text/html" }).end(site[url]));
    const { pages, linked, onlyHidden = [] } = await checkLinks({ origin, pages: Object.keys(site) }, undefined, ["/"]);
    expect((await check(site, [TEAM], { all: pages, linked, onlyHidden })).problems).toEqual(problems);
  });

  it("names every version that is not there, with one line for each and in the order of the list", async () => {
    const versions = Array.from({ length: 9 }, (_, index) => ({ locale: "pl", address: `/${index}/` }));
    const { found, problems } = await check({ "/4/": html() }, [{ ...TEAM, versions }], { linked: [] });
    expect(problems).toEqual(versions.map(({ address }) => `team@pl ${address}: ${address === "/4/" ? "no link leads to it from a start page" : "answered with status 404, not 200"}`));
    expect(found.versions.map(({ status }) => status)).toEqual([404, 404, 404, 404, 200, 404, 404, 404, 404]);
  });

  it("takes a redirect for no page, and names an address without an answer", async () => {
    const origin = await serve((request, response) => {
      if (request.url === "/zespol/") response.writeHead(308, { location: "/team/" }).end();
      else if (request.url === "/team/") response.writeHead(200, { "content-type": "text/html" }).end(html());
      else request.destroy();
    });
    const page = { ...TEAM, versions: [...TEAM.versions, { locale: "en", address: "/en/team/" }] };
    const { found, problems } = await checkPlanned(origin, { indexing: "allowed", pages: [page], everywhere: [] }, { all: [], linked: null });
    expect(problems).toEqual([`${where}: answered with status 308, not 200`, expect.stringMatching(/^team@en \/en\/team\/: no answer \(.*(?:closed|ECONNRESET)/)]);
    expect(found.versions.map(({ status, blocks }) => [status, blocks])).toEqual([[308, []], [null, []]]);
  });

  it("wants a link only to the pages that have to have one, and only when it is known what links lead to", async () => {
    const site = { "/zespol/": html() };
    expect((await check(site, [TEAM], { linked: [] })).problems).toEqual([`${where}: no link leads to it from a start page`]);
    expect((await check(site, [TEAM], { linked: [], onlyHidden: ["/zespol/"] })).problems).toEqual([`${where}: a start page leads to it only by way of a hidden link`]);
    const unlinked = await check(site, [{ ...TEAM, linked: false }], { linked: [], onlyHidden: ["/zespol/"] });
    expect([unlinked.problems, unlinked.found.versions[0]?.linked]).toEqual([[], false]);
    const untold = await check(site, [TEAM], { linked: null });
    expect([untold.problems, untold.found.versions[0]?.linked]).toEqual([[], null]);
    // A link can ask for more than the page alone.
    expect((await check(site, [TEAM], { linked: ["/zespol/?from=home"] })).problems).toEqual([]);
  });

  it("compares the language without regard to capital letters", async () => {
    expect((await check({ "/zespol/": html({ lang: ` lang="PL"` }) })).problems).toEqual([]);
  });

  it("counts the worst of two states, and the form itself before a notice about it", async () => {
    const main = `<section id="team"><p data-unfinished="draft"></p><p data-unfinished="unsupported">x</p><p data-unfinished="needs-configuration"></p></section>
      <section id="ask" data-needs=" mail  captcha "><p data-form="contact-form" data-unfinished="needs-configuration"></p><form data-form="contact-form"><input></form></section>`;
    const { found, problems } = await check({ "/zespol/": html({ main }) });
    expect(problems).toEqual([]);
    expect(found.versions[0]?.blocks.slice(0, 2)).toEqual([
      { id: "team", state: "unsupported", form: null, needs: [], heading: null },
      { id: "ask", state: "needs-configuration", form: { id: "contact-form", place: "form" }, needs: ["mail", "captcha"], heading: null },
    ]);
  });

  it("reads the heading as one line, whether search engines may list the page, and its description", async () => {
    const parts = { head: `<title>x</title><meta name="Robots" content="nofollow,NoIndex"><meta name="description" content="x">`, heading: `<h1>\n  <bdi>Nasz <!-- -->zespół</bdi>\n  <style>b {}</style> ${"x".repeat(300)}</h1>` };
    const { found, problems } = await check({ "/zespol/": html(parts) }, [{ ...TEAM, access: "guests" }]);
    expect(problems).toEqual([]);
    expect(found.versions[0]).toMatchObject({ noindex: true, description: true, heading: `Nasz zespół ${"x".repeat(188)}` });
    for (const [content, noindex] of [["none", true], ["NONE", true], ["max-snippet:20, none", true], ["nonesuch", false], ["max-image-preview:none", false], ["max-image-preview: none", false], ["all", false]] as const) {
      const listed = await check({ "/zespol/": html({ head: `<title>x</title><meta name="robots" content="${content}">` }) });
      expect(listed.found.versions[0]?.noindex, content).toBe(noindex);
    }
    const without = { head: `<title>x</title><meta name="robots" content="index, max-snippet:20"><meta name="description" content=" ">` };
    expect((await check({ "/zespol/": html(without) })).found.versions[0]).toMatchObject({ noindex: false, description: false });
  });

  it("wants a page out of search engines where not everybody may open it or the site is not to be found, and only there", async () => {
    const [open, marked] = [html(), html({ head: `<title>x</title><meta name="robots" content="noindex">` })];
    const say = async (page: string, access: string, indexing: string) => (await check({ "/zespol/": page }, [{ ...TEAM, access }], { indexing, unknown: marked })).problems;
    for (const [access, indexing] of [["guests", "allowed"], ["accounts", "allowed"], ["public", "refused"], ["guests", "refused"]] as const) {
      expect(await say(marked, access, indexing), `${access} ${indexing}`).toEqual([]);
      expect(await say(open, access, indexing), `${access} ${indexing}`).toEqual([`${where}: search engines may list it, because it has no noindex`]);
    }
    expect(await say(open, "public", "allowed")).toEqual([]);
    expect(await say(marked, "public", "allowed")).toEqual([`${where}: search engines may not list it, because it has noindex`]);
  });

  it("wants the page for unknown addresses out of search engines too where the site is not to be found, and says so once", async () => {
    const marked = html({ head: `<title>x</title><meta name="robots" content="noindex">` });
    const home = { ...TEAM, id: "home", type: "home", versions: [{ locale: "pl", address: "/" }, { locale: "en", address: "/en/" }] };
    const site = { "/": marked, "/en/": marked.replace(`lang="pl"`, `lang="en"`) };
    const say = async (unknown: string | undefined, more: Record<string, string> = {}, indexing = "refused") => (await check({ ...site, ...more }, [indexing === "refused" ? home : { ...home, access: "guests" }], { indexing, unknown, all: ["/", "/en/"] })).problems;
    expect(await say(marked)).toEqual([]);
    const reason = "search engines may list the page for unknown addresses, because it has no noindex";
    expect(await say(html())).toEqual([`/no-such-folder/no-such-page.html: ${reason}`]);
    expect(await say(undefined)).toEqual([`/no-such-folder/no-such-page.html: ${reason}`]);
    // A server can make another one in each language.
    expect(await say(marked, { "/en/no-such-page/": html() })).toEqual([`/en/no-such-page/: ${reason}`]);
    expect(await say(html(), {}, "allowed")).toEqual([]);
  });

  it("lists pages and forms that nobody has planned, which is no mistake", async () => {
    const extra = html({ main: "", footer: `<form data-form="survey"></form>` });
    const site = { "/zespol/": html({ footer: `${EVERYWHERE}<form data-form="survey"></form><b data-form="contact-form"></b><b data-form="order"></b>` }), "/new/": extra, "/404/": extra, "/_not-found/": extra };
    const { found, problems } = await check(site, [TEAM], { all: [...Object.keys(site), "/new/?page=2", "/no-such-folder/no-such-page.html", "/en/no-such-page/"], linked: null });
    expect(problems).toEqual([]);
    expect(found.unplanned).toEqual({ pages: ["/new/"], forms: ["order", "survey"] });
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`/${index}/`, extra]));
    expect((await check({ ...many, "/zespol/": html() })).found.unplanned.pages).toHaveLength(40);
  });

  it("asks for a page whose address has letters that a browser encodes", async () => {
    const encoded = "/zesp%C3%B3%C5%82/";
    const { found, problems } = await check({ [encoded]: html() }, [{ ...TEAM, versions: [{ locale: "pl", address: "/zespół/" }] }]);
    expect([problems, found.unplanned.pages]).toEqual([[], []]);
  });

  it("reads a page of a thousand blocks, and repeats of no text more than the result can hold", async () => {
    const ids = Array.from({ length: 1000 }, (_, index) => `b-${index}`);
    const main = ids.map((id) => `<section id="${id}" data-needs="${"n ".repeat(id === "b-0" ? 60 : 0)}">${NOTICE}</section>`).join("");
    const page = { ...TEAM, blocks: ids.map((id) => ({ id, form: null, needs: [], heading: null })) };
    const { found, problems } = await check({ "/zespol/": html({ main: `${main}<p id="x" data-form="${"f".repeat(300)}"></p>`, lang: ` lang="${"l".repeat(300)}"` }) }, [page]);
    expect(problems).toEqual([`${where}: its language is "${"l".repeat(200)}"`, `${where}: the block "b-0" does not name what it needs: nothing`]);
    expect(found.versions[0]?.blocks).toHaveLength(1001);
    expect(found.versions[0]?.blocks[0]?.needs).toHaveLength(50);
    expect([found.versions[0]?.lang?.length, found.unplanned.forms[0]?.length]).toEqual([100, 100]);
  });
});

describe("the page of an entry", () => {
  const POST: Page = { id: "post", type: "entry", access: "public", linked: true, versions: [{ locale: "pl", address: "/blog/:entry/" }], blocks: [{ id: "post", form: null, needs: [] }] };
  const HINT = ". Every page directly below a list counts as an entry of it, unless nexora.project.json names it as a page";
  const post = (state = "") => html({ main: `<p id="post"${state && ` data-unfinished="${state}"`}>x</p>` });

  it("is not missing while there is no entry", async () => {
    // Neither a further page of the list, nor what lies deeper, nor the list itself is one.
    const { found, problems } = await check({ "/blog/2/": post() }, [POST], { all: ["/blog/", "/blog/2/", "/blog/a/b/", "/blog/a.html", "/blog/A/", "/blogs/a/"] });
    expect(problems).toEqual([]);
    expect(found.versions[0]).toEqual({
      page: "post", locale: "pl", address: "/blog/:entry/", status: null, lang: null, heading: null, linked: null, noindex: false, description: false, blocks: [], entries: { found: 0, looked: [] },
    });
    expect(found.unplanned.pages).toEqual([]);
  });

  it("is that of the only entry", async () => {
    const { found, problems } = await check({ "/blog/one/": post("draft") }, [POST]);
    expect(problems).toEqual([]);
    expect(found.versions[0]).toMatchObject({ status: 200, heading: "Zespół", linked: true, entries: { found: 1, looked: ["/blog/one/"] } });
    expect(found.versions[0]?.blocks[0]).toMatchObject({ id: "post", state: "draft" });
    expect(found.unplanned.pages).toEqual([]);
  });

  it("is looked at in the first, the last and the longest of five, and the worst one counts", async () => {
    const site = { "/blog/one/": post(), "/blog/two/": "", "/blog/the-longest-3/": post("no-content"), "/blog/four/": "", "/blog/five/": post("draft") };
    const { found, problems } = await check(site, [POST]);
    expect(problems).toEqual([]);
    expect(found.versions[0]?.entries).toEqual({ found: 5, looked: ["/blog/one/", "/blog/five/", "/blog/the-longest-3/"] });
    expect(found.versions[0]?.blocks[0]?.state).toBe("no-content");
    expect(found.unplanned.pages).toEqual([]);
  });

  it("names the entry in which something is missing", async () => {
    const site = { "/blog/one/": post("unsupported"), "/blog/two/": html({ main: "" }) };
    const { found, problems } = await check(site, [POST], { all: [...Object.keys(site), "/blog/gone/"], linked: ["/blog/one/", "/blog/two/"] });
    // "gone" is the last one, and has the longest id.
    expect(problems).toEqual(["post@pl /blog/gone/: answered with status 404, not 200"]);
    expect(found.versions[0]).toMatchObject({ status: 404, blocks: [] });
    const { found: both, problems: missing } = await check(site, [POST]);
    expect(missing).toEqual([`post@pl /blog/two/: the block "post" is missing${HINT}`]);
    expect(both.versions[0]?.blocks.map(({ id }) => id)).toEqual(["languages"]);
  });

  it("is held to its blocks also when it belongs to no entry, and the message says how to name a page of another kind", async () => {
    const [site, linked] = [{ "/blog/archive/": html({ main: "<p>x</p>" }), "/blog/one/": post() }, ["/blog/archive/", "/blog/one/"]];
    expect((await check(site, [POST], { linked })).problems).toEqual([`post@pl /blog/archive/: the block "post" is missing${HINT}`]);
    // As the message says, with no more than the check asks of any page.
    const archive: Page = { id: "archive", type: "content", access: "public", linked: true, versions: [{ locale: "pl", address: "/blog/archive/" }], blocks: [] };
    const { found, problems } = await check(site, [POST, archive], { linked });
    expect(problems).toEqual([]);
    expect(found.versions[0]?.entries).toEqual({ found: 1, looked: ["/blog/one/"] });
    // An entry that has one of its blocks is one, and a page that is no entry gets no such advice.
    const two = { ...POST, blocks: [...POST.blocks, { id: "price", form: null, needs: [] }] };
    expect((await check({ "/blog/one/": post() }, [two])).problems).toEqual(['post@pl /blog/one/: the block "price" is missing']);
  });

  it("is not a planned page whose address looks like one", async () => {
    const team = { ...TEAM, versions: [{ locale: "pl", address: "/blog/zespol/" }] };
    const { found, problems } = await check({ "/blog/zespol/": html(), "/blog/one/": post() }, [team, POST]);
    expect(problems).toEqual([]);
    expect(found.versions[1]?.entries).toEqual({ found: 1, looked: ["/blog/one/"] });
  });
});

describe("the check of the pages that are not for everybody", () => {
  const MEMBERS: Page = { ...TEAM, access: "accounts" };
  const OPEN = html({ head: `<title>x</title><meta name="robots" content="noindex">`, main: `<section id="team"><h2>Secret plan</h2>${NOTICE}</section>${FORM}` });
  const [HEADERS, HEAD] = [{ "content-type": "text/html", "cache-control": "private, no-store" }, `<title>Closed</title><meta name="robots" content="noindex">`];
  const SHUT = html({ head: HEAD, heading: "<h1>Closed</h1>", main: "" });
  const unknown = html({ heading: "<h1>Gone</h1>", main: "" });
  /** The page as it was found open, and what a server that opens nothing says of it. */
  async function ask(listener: RequestListener, page = MEMBERS, open = OPEN): Promise<string[]> {
    const expected: Expected = { indexing: "allowed", pages: [page], everywhere: [LANGUAGES] };
    const origin = await serve(({ url = "/" }, response) => void response.writeHead(url === "/zespol/" ? 200 : 404).end(url === "/zespol/" ? open : unknown));
    const { found } = await checkPlanned(origin, expected, { all: ["/zespol/"], linked: ["/zespol/"] });
    return checkClosed(await serve(listener), closedIn(expected, found));
  }
  /** A site with the guard, whose closed page says this. */
  const guarded = (page = SHUT, headers: Record<string, string> = HEADERS): RequestListener => ({ url }, response) => void response.writeHead(url === "/zespol/" ? 403 : 404, headers).end(url === "/zespol/" ? page : unknown);

  it("accepts a page that is closed and says nothing of itself, and asks for no page that is for everybody", async () => {
    expect(await ask(guarded())).toEqual([]);
    expect(await ask(() => expect.fail(), TEAM)).toEqual([]);
  });

  it("finds the page that is shown when the guard is removed", async () => {
    const removed: RequestListener = ({ url }, response) => void response.writeHead(url === "/zespol/" ? 200 : 404, HEADERS).end(url === "/zespol/" ? OPEN : unknown);
    expect(await ask(removed)).toEqual([`${where}: is not for everybody, but answered with status 200, not 403`]);
  });

  it.each<[string, RequestListener, string[]]>([
    ["shows the page with the status of a closed one", guarded(OPEN), ['names its block "team"', 'names its block "ask"', 'shows the title "Secret plan" of a block']],
    ["leads to a part of it", guarded(html({ head: HEAD, heading: `<a href="/zespol/#ask">x</a>`, main: "" })), ['names its block "ask"']],
    ["has a title of it in its data", guarded(html({ head: HEAD, main: `<script>self.data = [{"title":"Secret plan"}]</script>` })), ['shows the title "Secret plan" of a block']],
    ["may be listed and kept", guarded(html({ main: "" }), { "content-type": "text/html" }), ["a cache may keep the answer", "search engines may list it, because it has no noindex"]],
  ])("finds an answer that %s", async (_name, listener, wrong) => {
    expect(await ask(listener)).toEqual(wrong.map((problem) => `${where}: is closed, but ${problem}`));
  });

  // What code writes for these characters, and a heading that the page has in several texts.
  const flight = (title: string): string => `<script>self.__next_f.push([1,${JSON.stringify(`7:["$","h2",null,{"children":${JSON.stringify(title).replace(/[&<>]/g, (letter) => `\\u00${letter.charCodeAt(0).toString(16)}`)}}]`)}])</script>`;
  it.each([
    ["Fees & fines", "Fees &amp; fines"],
    ["The \"inner\" circle", "The &quot;inner&quot; circle"],
    ["Debts < 100 > 50", "Debts &lt; 100 &gt; 50"],
    ["It's the members' plan", "It's the members' plan"],
    ["Our secret plan", "Our <em>secret</em> plan"],
  ])("finds the title %s in the data of a closed page, in a heading and in the text of a script", async (title, written) => {
    const open = html({ head: `<title>x</title><meta name="robots" content="noindex">`, main: `<section id="team"><h2>${written}</h2>${NOTICE}</section>${FORM}` });
    const lines = [`${where}: is closed, but shows the title "${title}" of a block`];
    const inJson = JSON.stringify([{ title }]);
    const inHtml = JSON.stringify([{ title }]).replace(/[&<>]/g, (letter) => `\\u00${letter.charCodeAt(0).toString(16).toUpperCase()}`);
    for (const main of [flight(title), `<script type="application/json">${inJson}</script>`, `<script>self.data = ${inHtml}</script>`, `<h2>${written}</h2>`]) {
      expect(await ask(guarded(html({ head: HEAD, main })), MEMBERS, open)).toEqual(lines);
    }
    expect(await ask(guarded(), MEMBERS, open)).toEqual([]);
    // The frame has the same words in as many parts.
    const footer = `${EVERYWHERE}<h2>${written}</h2>${flight(title)}`;
    expect(await ask(({ url }, response) => void response.writeHead(url === "/zespol/" ? 403 : 404, HEADERS).end(html({ head: HEAD, main: "", footer })), MEMBERS, open)).toEqual([]);
  });

  it.each([302, 404, 500])("takes the status %i for no refusal", async (status) => {
    expect(await ask((_request, response) => void response.writeHead(status, { location: "/" }).end(SHUT))).toEqual([`${where}: is not for everybody, but answered with status ${status}, not 403`]);
  });

  it("asks for the head of the page, too, and does not take a word of the frame for one of the page", async () => {
    const forgotten: RequestListener = (request, response) => (request.method === "HEAD" ? void response.writeHead(200, HEADERS).end() : guarded()(request, response));
    expect(await ask(forgotten)).toEqual([`${where}: is not for everybody, but a request for its head is answered with status 200, not 403`]);
    const footer = `${EVERYWHERE}<a href="/">Secret plan</a>`;
    expect(await ask(({ url }, response) => void response.writeHead(url === "/zespol/" ? 403 : 404, HEADERS).end(html({ head: HEAD, main: "", footer })))).toEqual([]);
  });

  it("asks for the whole address of an entry that is longer than a text in the result", async () => {
    const entry: Page = { ...MEMBERS, type: "entry", versions: [{ locale: "pl", address: "/blog/:entry/" }] };
    const expected: Expected = { indexing: "allowed", pages: [entry], everywhere: [LANGUAGES] };
    const address = `/blog/${"how-we-dry-the-oak-".repeat(12)}slowly/`;
    const origin = await serve(({ url }, response) => void response.writeHead(url === address ? 200 : 404).end(url === address ? OPEN : unknown));
    const { found } = await checkPlanned(origin, expected, { all: [address], linked: [address] });
    expect(closedIn(expected, found).map((page) => page.address)).toEqual([address]);
  });

  it("asks for the entries that were looked at in place of an address with a gap", () => {
    const entry: Page = { ...MEMBERS, type: "entry", versions: [{ locale: "pl", address: "/blog/:entry/" }] };
    const version: Version = { page: "team", locale: "pl", address: "/blog/:entry/", status: 200, lang: "pl", heading: "x", linked: true, noindex: true, description: false, blocks: [{ id: "team", state: "complete", form: null, needs: [], heading: "Secret plan" }], entries: { found: 2, looked: ["/blog/a/", "/blog/b/"] } };
    const asked = closedIn({ indexing: "allowed", pages: [entry], everywhere: [] }, { versions: [version], unplanned: { pages: [], forms: [] } });
    expect(asked).toEqual(["/blog/a/", "/blog/b/"].map((address) => ({ page: "team", locale: "pl", address, blocks: ["team", "ask"], titles: ["Secret plan"] })));
  });
});

describe("the list of the pages in nexora.project.json", () => {
  const read = (change: object) => readExpected(JSON.stringify({ schemaVersion: 2, indexing: "allowed", pages: [TEAM], everywhere: [], ...change }));

  it("is read, with the start pages of every language", () => {
    const home = { ...TEAM, id: "home", type: "home", versions: [{ locale: "pl", address: "/" }, { locale: "en", address: "/en/" }] };
    expect(startsOf(read({ pages: [home, TEAM] }))).toEqual(["/", "/en/"]);
  });

  it("says which blocks belong on each page of the site, those of an entry on the page of every entry", () => {
    const post = { ...TEAM, id: "post", type: "entry", versions: [{ locale: "pl", address: "/blog/:entry/" }], blocks: [{ id: "post", form: null, needs: [] }] };
    const team = { ...TEAM, versions: [{ locale: "pl", address: "/zespół/" }, { locale: "en", address: "/blog/team/" }] };
    const blocks = blocksOf(read({ pages: [post, team], everywhere: [LANGUAGES] }), ["/zesp%C3%B3%C5%82/", "/blog/team/?x=1", "/blog/one/", "/blog/two/", "/blog/2/", "/extra/"]);
    const [ofTeam, ofPost] = [["team", "ask", "languages"], ["post", "languages"]];
    expect([...blocks]).toEqual([["/zesp%C3%B3%C5%82/", ofTeam], ["/blog/team/?x=1", ofTeam], ["/blog/one/", ofPost], ["/blog/two/", ofPost]]);
  });

  it.each<[string, object, string]>([
    ["no pages", { pages: [] }, 'no list of "pages"'],
    ["a page of the version before", { pages: [TEAM, { id: "old", type: "content", versions: TEAM.versions, blocks: ["old"], forms: [] }] }, 'the page "old" needs'],
    ["a page that is none", { pages: [null] }, "the page number 1 needs"],
    ["a page in no language", { pages: [TEAM, { ...TEAM, id: "prices", versions: [] }] }, 'the page "prices" needs id, type, access (public, guests or accounts), linked (true or false), versions (at least one,'],
    ["a page of which nobody knows who may open it", { pages: [TEAM, { ...TEAM, id: "prices", access: "members" }] }, 'the page "prices" needs'],
    ["no word on search engines", { indexing: undefined }, '"indexing"'],
    ["an unknown word on search engines", { indexing: "none" }, '"indexing"'],
    ["an address without its slashes", { pages: [{ ...TEAM, versions: [{ locale: "pl", address: "zespol" }] }] }, 'the page "team" needs'],
    ["no blocks of every page", { everywhere: undefined }, '"everywhere"'],
    ["blocks of every page as ids", { everywhere: ["languages"] }, '"everywhere"'],
  ])("is refused with %s", (_name, change, message) => {
    expect(() => read(change)).toThrow(message);
  });
});
