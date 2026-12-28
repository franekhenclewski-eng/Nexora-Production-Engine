import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkLinks, MAX_ADDRESSES, readPage, readStylesheet, type Resource, UNKNOWN } from "../harness/links.ts";
import { pagesIn, refuseBasePath, serveFolder } from "../harness/pages.ts";

const origin = "http://site.test";

/** Checks a site that consists of the given HTML and other answers; every other address answers with 404. */
function check(site: Record<string, string | Resource>, pages = ["/"], starts?: string[]) {
  const load = async (address: string) => {
    const answer = site[address.slice(origin.length)] ?? { status: 404, references: [] };
    return typeof answer === "string" ? { status: 200, ...readPage(answer) } : answer;
  };
  return checkLinks({ origin, pages }, load, starts);
}

/** An answer that sends the visitor on. */
function sendOn(redirect: string): Resource {
  return { status: 308, redirect, references: [] };
}

describe("checkLinks", () => {
  it("follows links, and accepts pages and ids that exist", async () => {
    const report = await check({
      "/": `<a href="/de/#%C3%BCber">Über</a><a href="#top">Up</a><a href="/de/#:~:text=x">Text</a>`,
      "/de/": `<h2 id="über">Über</h2>`,
    });
    expect(report).toEqual({ pages: ["/", "/de/"], external: [], problems: [], linked: null });
  });

  it("finds a missing page, a missing file, a missing id and a malformed address", async () => {
    const { problems } = await check({
      "/": `<a href="/gone/">x</a><img srcset="/a.png 1x, /b.png 2x"><a href="#nowhere">y</a><a href="#%zz">z</a><a href="http://">w</a>`,
    });
    expect(problems.map(({ to }) => to)).toEqual(["/gone/", "/a.png", "/b.png", "#nowhere", "#%zz", "http://"]);
  });

  it("finds a built page that does not answer, even when nothing links to it", async () => {
    const { problems } = await check({ "/": "" }, ["/", "/orphan"]);
    expect(problems).toEqual([{ from: "the build", to: "/orphan", problem: "answered with status 404" }]);
  });

  it("finds a site that answers every address as if it had a page there", async () => {
    const { problems } = await check({ "/": "", [UNKNOWN]: "" });
    expect(problems.map(({ to }) => to)).toEqual([UNKNOWN]);
  });

  it("reads the page for unknown addresses once, at an address in a folder", async () => {
    const notFound: Resource = { status: 404, ...readPage(`<a href="./">home</a><a href="/">home</a>`) };
    const { pages, problems } = await checkLinks({ origin, pages: ["/"] }, async (address) =>
      address === `${origin}/` ? { status: 200, ...readPage(`<a href="/gone/one/">x</a>`) } : notFound,
    );
    expect(pages).toEqual(["/", UNKNOWN]);
    expect(problems).toEqual([
      { from: "/", to: "/gone/one/", problem: "answered with status 404" },
      { from: UNKNOWN, to: "./", problem: "answered with status 404" },
    ]);
  });

  it("finds a link to a missing id on the page for unknown addresses", async () => {
    const notFound: Resource = { status: 404, ...readPage(`<a href="#content">skip</a><a href="#top">up</a>`) };
    const { problems } = await checkLinks({ origin, pages: ["/"] }, async (address) => (address === `${origin}/` ? { status: 200, ...readPage("") } : notFound));
    expect(problems).toEqual([{ from: UNKNOWN, to: "#content", problem: "no element of the page has this id" }]);
  });

  it("counts a page that sends on only visitors without scripting", async () => {
    const report = await check({
      "/": `<a href="/shop/#x">x</a>`,
      "/shop/": `<noscript><meta http-equiv="refresh" content="0;url=/plain/"></noscript><p id="x"></p>`,
    });
    expect(report.pages).toEqual(["/", "/shop/"]);
    expect(report.problems.map(({ to }) => to)).toEqual(["/plain/"]);
  });

  it("lists other sites, and leaves mail and phone links alone", async () => {
    const { external, problems } = await check({
      "/": `<a href="https://example.org/x">x</a><a href="mailto:a@example.org">m</a><a href="tel:1">t</a>`,
    });
    expect({ external, problems }).toEqual({ external: ["https://example.org/x"], problems: [] });
  });

  it("finds an address that runs code, however it is written, but no picture, file or form of React", async () => {
    const written = ["javascript:alert(1)", " JavaScript:alert(1)", "java&#9;script&#58;alert(1)", "&#1;javascript:alert(1)", "VBScript:x", "data:text/html,<script>alert(1)</script>", "DATA:Text/HTML;base64,eA==", "data: text/html ,x", "data:application/xhtml+xml,x", "data:text/xml,x", "data:application/xml,x", "data:application/rss+xml,x", "data:application/atom+xml,x", "data:text/xsl,x"];
    const fine = `<img src="data:image/svg+xml,x"><a href="data:text/csv,a;b" download>x</a><a href="data:text/html-sandboxed,x">x</a><a href="mailto:a@example.org">x</a><a href="tel:+48123">x</a>`;
    const forReact = `<form action="javascript:throw new Error(&#x27;React form unexpectedly submitted.&#x27;)"></form>`;
    const { problems } = await check({ "/": `${written.map((href) => `<a href="${href}">x</a>`).join("")}${fine}${forReact}` });
    expect(problems).toHaveLength(written.length);
    expect(problems).toEqual(written.map(() => expect.objectContaining({ from: "/", problem: expect.stringMatching("runs code") })));
  });

  it("finds an address that runs code in a form that sends data, and tries no other address of it", async () => {
    const html = `<form method="post" action=" javascript:a()"></form><form method="POST" action="/order"><button formaction="java&#9;script:b()">x</button></form>
      <form action="/search"><button formaction="data:text/html,c" formmethod="post">x</button></form>
      <form method="dialog" action="javascript:d()"><button formaction="javascript:e()">x</button></form>
      <form method="post" action="javascript:throw new Error(&#x27;React form unexpectedly submitted.&#x27;)"></form>
      <form method="post" action="https://example.org/pay"><button formaction="http://">x</button></form>`;
    const { external, problems } = await check({ "/": html, "/search": "" });
    expect(external).toEqual([]);
    expect(problems).toEqual(["javascript:a()", "java\tscript:b()", "data:text/html,c"].map((to) => ({ from: "/", to, problem: expect.stringMatching("runs code") })));
  });

  it("follows a page that only sends its visitors on, but does not count it as a page", async () => {
    const report = await check({ "/": `<a href="/old/">x</a>`, "/old/": `<meta http-equiv="refresh" content="0;url=/new/">` });
    expect(report.pages).toEqual(["/"]);
    expect(report.problems).toEqual([{ from: "/", to: "/old/", problem: "sent on to /new/: answered with status 404" }]);
  });

  it("counts a page that sends its visitors on after a while", async () => {
    const report = await check({ "/": `<meta http-equiv="refresh" content="300;url=/gone/">` });
    expect(report.pages).toEqual(["/"]);
    expect(report.problems.map(({ to }) => to)).toEqual(["/gone/"]);
  });

  it("follows redirects to the end, with the fragment", async () => {
    const { external, problems } = await check({
      "/": `<a href="/docs#here">a</a><a href="/docs#gone">b</a><a href="/moved#x">c</a><a href="/out">d</a><a href="/bad">e</a>`,
      "/docs": sendOn("/docs/"),
      "/docs/": `<p id="here"></p>`,
      "/moved": sendOn("docs/#here"),
      "/out": sendOn("https://example.org/"),
      "/bad": sendOn("http://"),
    });
    expect(external).toEqual(["https://example.org/"]);
    expect(problems).toEqual([
      { from: "/", to: "/docs#gone", problem: "sent on to /docs/: no element of the page has this id" },
      { from: "/", to: "/bad", problem: "sent on to http://: not a valid address" },
    ]);
  });

  it("finds redirects without end", async () => {
    const { problems } = await check({ "/": `<a href="/a">x</a>`, "/a": sendOn("/b"), "/b": sendOn("/a") });
    expect(problems).toEqual([{ from: "/", to: "/a", problem: "sent on to /b: sent on to /a: redirects without end" }]);
  });

  it("names an address that gives no answer, and goes on", async () => {
    const report = await checkLinks({ origin, pages: ["/"] }, async (address) => {
      if (address.endsWith("/slow")) throw new TypeError("fetch failed", { cause: new Error("other side closed") });
      if (address !== `${origin}/`) return { status: 404, references: [] };
      return { status: 200, ...readPage(`<a href="/slow">x</a><a href="/gone">y</a>`) };
    });
    expect(report.problems).toEqual([
      { from: "/", to: "/slow", problem: "no answer (Error: other side closed)" },
      { from: "/", to: "/gone", problem: "answered with status 404" },
    ]);
  });

  it("stops where pages link to one another without end, and says so first", async () => {
    const report = await checkLinks({ origin, pages: ["/"] }, async (address) => {
      const day = Number(new URL(address).pathname.slice(1));
      return { status: 200, references: [`/${day + 1}`], ids: new Set() };
    });
    expect(report.problems[0]?.from).toBe(`the first ${MAX_ADDRESSES} addresses`);
    expect(report.problems[0]?.to).toMatch(/^… \/\d+, \/\d+, \/\d+$/);
    expect(report.pages).toEqual(["/"]);
  });

  it("does not stop at a site that has just as many addresses as the limit", async () => {
    const pages = Array.from({ length: MAX_ADDRESSES - 1 }, (_, index) => `/${index}`);
    const { problems } = await checkLinks({ origin, pages }, async (address) =>
      address.endsWith(UNKNOWN) ? { status: 404, references: [] } : { status: 200, references: ["/0"], ids: new Set() },
    );
    expect(problems).toEqual([]);
  });

  it("still returns every page of the build then, also one that sends its visitors on", async () => {
    const report = await checkLinks({ origin, pages: ["/", "/en"] }, async (address) => {
      if (address === `${origin}/en`) return sendOn("/en/");
      return { status: 200, references: [`${new URL(address).pathname}x/`], ids: new Set() };
    });
    expect(report.pages).toEqual(["/", "/en"]);
  });

  const ofThisComputer = ["http://localhost:4321/x", "https://a.localhost/", "http://127.0.0.1/", "http://[::1]:3000/", "http://0.0.0.0/"];
  it.each(ofThisComputer)("refuses %s", async (address) => {
    const { external, problems } = await check({ "/": `<a href="${address}">x</a>` });
    expect(external).toEqual([]);
    expect(problems).toEqual([{ from: "/", to: address, problem: expect.stringMatching("an address of this computer") }]);
  });
});

describe("what links lead to from the start pages", () => {
  const linkedFrom = async (site: Record<string, string | Resource>, starts = ["/"]) => (await check(site, Object.keys(site), starts)).linked;

  it("counts no link that no visitor sees as a way, but follows its address", async () => {
    const site = {
      "/": `<template><a href="/a/">x</a></template><nav hidden><p><a href="/b/">x</a></p></nav><a hidden="" href="/c/">x</a><form hidden action="/d/"><button formaction="/e/">x</button></form>
        <div hidden="until-found"><a href="/f/">x</a></div><details><a href="/g/">x</a></details><noscript><a href="/h/">x</a></noscript><template><a href="/gone/">x</a></template>`,
      ...Object.fromEntries(["a", "b", "c", "d", "e", "f", "g", "h"].map((name) => [`/${name}/`, ""])),
    };
    const { linked, problems, pages } = await check(site, ["/"], ["/"]);
    expect(linked).toEqual(["/", "/f/", "/g/", "/h/"]);
    expect(problems.map(({ to }) => to)).toEqual(["/gone/"]);
    expect(pages).toEqual(expect.arrayContaining(["/a/", "/b/", "/c/", "/d/", "/e/"]));
  });

  it("counts a link that React moves into the page itself, and one in what a button or a tab opens", async () => {
    const waysOf = (html: string) => readPage(html).ways;
    const link = `<a href="/a/">x</a>`;
    // As renderToPipeableStream writes it, with a script behind it that puts the content in the place of the template.
    expect(waysOf(`<main><!--$?--><template id="B:0"></template><p>…</p><!--/$--></main><div hidden id="S:0"><ul><li>${link}</li></ul></div><script>$RC("B:0","S:0")</script>`)).toEqual(["/a/"]);
    expect(waysOf(`<table hidden id="S:1f"><tbody><tr><td>${link}</td></tr></tbody></table>`)).toEqual(["/a/"]);
    for (const opened of [
      `<button aria-expanded="false" aria-controls="m">Menu</button><nav id="m" hidden>${link}</nav>`,
      `<nav id="m" hidden>${link}</nav><button aria-controls="x m">Menu</button>`,
      `<button popovertarget="m">Menu</button><nav id="m" popover hidden>${link}</nav>`,
      `<input type="button" popovertarget="m" value="Menu"><nav id="m" popover hidden>${link}</nav>`,
      `<a href="#m" role="tab" aria-controls="m">Menu</a><nav id="m" hidden>${link}</nav>`,
      `<a href="#m" aria-expanded="false" aria-controls="m">Menu</a><nav id="m" hidden>${link}</nav>`,
      `<ul role="menubar"><li role="menuitem" tabindex="0" aria-controls="m">Menu</li></ul><ul id="m" hidden><li>${link}</li></ul>`,
      `<button role="combobox" aria-owns="m">Town</button><div id="m" hidden>${link}</div>`,
      `<button style="display: flex; color: red" aria-controls="m">Menu</button><nav id="m" hidden>${link}</nav>`,
      // A menu in a menu, whose button stands in what the first one opens.
      `<div id="n" hidden><p hidden id="m">${link}</p></div><nav id="o" hidden><button aria-controls="m">More</button></nav><button aria-controls="n o">Menu</button>`,
    ]) expect(waysOf(opened)).toContain("/a/");
  });

  it("counts no link in what nothing opens that a visitor can use", () => {
    const link = `<a href="/a/">x</a>`;
    for (const closed of [
      `<nav id="m" hidden>${link}</nav><button>Menu</button><button aria-controls="other">Menu</button><div id="other"></div>`,
      `<nav id="m" hidden>${link}</nav><p aria-controls="m">Menu</p>`,
      `<nav id="m" hidden>${link}<button aria-controls="m">Close</button></nav>`,
      `<nav id="m" hidden>${link}</nav><button hidden aria-controls="m">Menu</button>`,
      `<nav id="m" hidden>${link}</nav><template><button aria-controls="m">Menu</button></template>`,
      `<nav id="m" hidden><p hidden>${link}</p></nav><button aria-controls="m">Menu</button>`,
      `<div hidden><div hidden id="S:0">${link}</div></div>`,
      `<div hidden id="S:menu">${link}</div>`,
      `<nav id="m" hidden>${link}</nav><a aria-controls="m">Menu</a>`,
      `<nav id="m" hidden>${link}</nav><button aria-owns="m">Menu</button>`,
      `<nav id="m" hidden>${link}</nav><button disabled aria-controls="m">Menu</button>`,
      `<nav id="m" hidden>${link}</nav><button aria-disabled="true" aria-controls="m">Menu</button>`,
      `<nav id="m" hidden>${link}</nav><button style="color: red; display:none" aria-controls="m">Menu</button>`,
    ]) expect(readPage(closed)).toMatchObject({ ways: [], hiddenWays: ["/a/"], references: ["/a/"] });
  });

  it("counts a link in a shadow root that the page itself declares, where a browser makes one", () => {
    const link = `<a href="/a/">x</a>`;
    for (const drawn of [
      `<x-menu><template shadowrootmode="open"><nav>${link}</nav></template></x-menu>`,
      `<div><template shadowrootmode="closed">${link}</template></div>`,
      `<x-menu><template shadowrootmode="open"><button aria-controls="m">Menu</button><nav id="m" hidden>${link}</nav></template></x-menu>`,
    ]) expect(readPage(drawn)).toMatchObject({ ways: ["/a/"], hiddenWays: [] });
    for (const kept of [
      `<x-menu hidden><template shadowrootmode="open">${link}</template></x-menu>`,
      `<x-menu><template shadowrootmode="open"></template><template shadowrootmode="open">${link}</template></x-menu>`,
      `<x-menu><template shadowrootmode="none">${link}</template></x-menu>`,
      `<ul><template shadowrootmode="open">${link}</template></ul>`,
    ]) expect(readPage(kept)).toMatchObject({ ways: [], hiddenWays: ["/a/"], references: ["/a/"] });
  });

  it("names apart what a start page leads to only by way of a hidden link", async () => {
    const site = { "/": `<a href="/a/">x</a><nav hidden><a href="/a/">x</a><a href="/b/">x</a></nav>`, "/a/": "", "/b/": `<a href="/c/">x</a>`, "/c/": "", "/d/": "" };
    expect(await check(site, Object.keys(site), ["/"])).toMatchObject({ linked: ["/", "/a/"], onlyHidden: ["/b/", "/c/"] });
  });

  it("is each page that a visitor can come to, also over others, from the start page of any language", async () => {
    const site = {
      "/": `<a href="/a/">x</a>`,
      "/a/": `<a href="b/#x">x</a><map><area href="/map/"></map>`,
      "/a/b/": "",
      "/map/": "",
      "/en/": `<form action="/en/search/"></form><form method="post" action="/send/"></form>`,
      "/en/search/": "",
      "/send/": "",
      "/alone/": `<a href="/also-alone/">x</a><a href="/">x</a>`,
      "/also-alone/": "",
    };
    expect(await linkedFrom(site, ["/", "/en/"])).toEqual(["/", "/en/", "/a/", "/en/search/", "/a/b/", "/map/"]);
    expect(await linkedFrom(site)).toEqual(["/", "/a/", "/a/b/", "/map/"]);
  });

  it("is not what only the browser asks for", async () => {
    const head = `<link rel="alternate" href="/en/"><link rel="next" href="/2/"><meta property="og:url" content="/og/">`;
    const html = `${head}<img src="/a.png" srcset="/b.png 2x"><iframe src="/frame/"></iframe><style>a { background: url(/c.png) }</style>`;
    expect(await linkedFrom({ "/": html, "/en/": "", "/frame/": "" })).toEqual(["/"]);
  });

  it("goes on over a redirect and a page that sends its visitors on", async () => {
    const site = {
      "/": `<a href="/old">x</a><a href="/later/">x</a>`,
      "/old": sendOn("/new/"),
      "/new/": `<meta http-equiv="refresh" content="0;url=/newest/">`,
      "/newest/": "",
      "/later/": `<meta http-equiv="refresh" content="9;url=/last/">`,
      "/last/": "",
    };
    expect(await linkedFrom(site)).toEqual(["/", "/old", "/later/", "/new/", "/last/", "/newest/"]);
  });

  it("is not known when the check has stopped at its limit", async () => {
    const load = async (address: string) => ({ status: 200, references: [`/${Number(new URL(address).pathname.slice(1)) + 1}`], ids: new Set<string>() });
    expect((await checkLinks({ origin, pages: ["/"] }, load, ["/"])).linked).toBeNull();
  });
});

describe("the own server of the site", () => {
  const canonical = (address: string) => `<link rel="canonical" href="${address}">`;

  it("is checked like the site here, wherever a page names it", async () => {
    const report = await check({
      // Read before any page has named the server.
      "/": `<a href="https://own.example/a/#x">x</a><a href="https://own.example/gone/">x</a><a href="/b/">x</a><a href="https://other.example/">x</a>`,
      "/a/": `<p id="x"></p><a href="https://own.example/c/">x</a>`,
      "/b/": canonical("https://own.example/b/"),
      "/c/": "",
    }, ["/"], ["/"]);
    expect(report).toEqual({
      pages: ["/", "/b/", "/a/", "/c/"],
      external: ["https://other.example/"],
      problems: [{ from: "/", to: "https://own.example/gone/", problem: "answered with status 404" }],
      linked: ["/", "/a/", "/gone/", "/b/", "/c/"],
    });
  });

  it("is not that of a page elsewhere from which a text comes, nor this computer", async () => {
    const { external, problems } = await check({ "/": `${canonical("https://other.example/text/")}<a href="https://other.example/x/">x</a>`, "/a/": canonical("http://localhost:4321/a/") }, ["/", "/a/"]);
    expect(external).toEqual(["https://other.example/text/", "https://other.example/x/"]);
    expect(problems).toEqual([{ from: "/a/", to: "http://localhost:4321/a/", problem: expect.stringMatching("an address of this computer") }]);
  });

  it("does not lead to another server by an address with two slashes", async () => {
    const { problems } = await check({ "/": `${canonical("https://own.example/")}<a href="https://own.example//other.example/">x</a>` });
    expect(problems).toEqual([{ from: "/", to: "https://own.example//other.example/", problem: "answered with status 404" }]);
  });
});

describe("over the network", () => {
  it("does not wait for a stream to end, and names a connection that breaks", async () => {
    const start = `<a href="/stream">x</a><a href="/broken">y</a><a href="/old">z</a>`;
    const server = createServer((request, response) => {
      if (request.url === "/") response.writeHead(200, { "content-type": "Text/HTML" }).end(start);
      else if (request.url === "/stream") response.writeHead(200, { "content-type": "text/event-stream" }).write("data: 1\n\n");
      else if (request.url === "/old") response.writeHead(307, { location: "/" }).end();
      else if (request.url === "/broken") request.destroy();
      else response.writeHead(404).end();
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const { problems, pages } = await checkLinks({ origin: `http://127.0.0.1:${port}`, pages: ["/"] });
    server.close();
    server.closeAllConnections();
    expect(pages).toEqual(["/"]);
    expect(problems).toEqual([{ from: "/", to: "/broken", problem: expect.stringMatching(/^no answer \(.*(?:closed|ECONNRESET)/) }]);
  });
});

describe("readPage", () => {
  it.each([
    ["/a.png 1x,/b.png 2x", ["/a.png", "/b.png"]],
    ["/i,w_1.png 1x, /b.png", ["/i,w_1.png", "/b.png"]],
    ["  /a.png, /b.png 200w 100h , ", ["/a.png", "/b.png"]],
  ])("reads srcset as HTML does: %s", (value, addresses) => {
    expect(readPage(`<img srcset="${value}">`).references).toEqual(addresses);
  });

  it("reads the address of a form that asks for a page, not of one that sends data", () => {
    const html = `<form action="/search"><button formaction="/other">x</button><button formaction="/send" formmethod="post">y</button></form>
      <form action="/order" method="POST"><button formaction="/later">x</button><button formaction="/find" formmethod="get">y</button></form>`;
    expect(readPage(html).references).toEqual(["/search", "/other", "/find"]);
  });

  it("takes the method of a button from its own form, wherever that stands", () => {
    const html = `<button form="send" formaction="/a">x</button><button form="find" formaction="/b">x</button>
      <form id="send" method="post"><button form="find" formaction="/c">x</button></form><button formaction="/d">x</button>
      <form id="find"><button form="send" formaction="/e">x</button></form><button form="gone" formaction="/f">x</button>`;
    expect(readPage(html).references).toEqual(["/b", "/c"]);
  });

  it("reads an attribute only where HTML knows it as an address", () => {
    const html = `<object data="/a.pdf"></object><video poster="/b.png"></video><img src="/c.png">
      <svg><use href="/d.svg#x"/></svg>
      <my-chart data="[1,2]" src="x" href="y" srcset="z" id="chart"></my-chart><div data="1" poster="2"></div>`;
    const { references, ids } = readPage(html);
    expect(references).toEqual(["/a.pdf", "/b.png", "/c.png", "/d.svg#x"]);
    expect(ids).toEqual(new Set(["chart"]));
  });

  it("reads the addresses for previews on other sites", () => {
    const html = `<meta property="og:image" content="/og.png"><meta name="twitter:image" content="/t.png">
      <meta name="description" content="/no">`;
    expect(readPage(html).references).toEqual(["/og.png", "/t.png"]);
  });

  it.each([
    ["0;url=/a", { redirect: "/a", references: [] }],
    ["0; URL='/a'", { redirect: "/a", references: [] }],
    ["0 /a", { redirect: "/a", references: [] }],
    ["5; url=/a", { redirect: undefined, references: ["/a"] }],
    ["5", { redirect: undefined, references: [] }],
    // As in a browser: 0.9 seconds are none.
    ["0.9; url=/a", { redirect: "/a", references: [] }],
    ["1.5; url=/a", { redirect: undefined, references: ["/a"] }],
  ])("reads the refresh %s", (content, expected) => {
    expect(readPage(`<meta http-equiv="Refresh" content="${content}">`)).toMatchObject(expected);
  });
});

it("reads a refresh of very many digits without delay", () => {
  expect(readPage(`<meta http-equiv="refresh" content="${"1".repeat(200_000)}">`)).toMatchObject({ redirect: undefined, references: [] });
});

it("reads very long styles and lists of pictures without delay", () => {
  for (const part of ["url(", "url( ", "url(\\", '\\"', "image-set("]) expect(readStylesheet(part.repeat(50_000))).toEqual([]);
  expect(readStylesheet(`url(${" ".repeat(200_000)}`)).toEqual([]);
  expect(readPage(`<img srcset="/a.png 1x${",".repeat(200_000)}/b.png 2x">`).references).toEqual(["/a.png", "/b.png"]);
});

it("reads addresses from where <base> says", async () => {
  const { problems } = await check({ "/": `<base href="/docs/"><a href="a">x</a><a href="b">y</a>`, "/docs/a": "" });
  expect(problems.map(({ to }) => to)).toEqual(["b"]);
});

it("knows #TOP, and ids that hold a percent sign", async () => {
  const links = `<a href="#TOP">x</a><a href="#a%20b">y</a><a href="#100%">z</a><a href="#50%-żółć">w</a>`;
  const { problems } = await check({ "/": `${links}<i id="a%20b"></i><i id="100%"></i><i id="50%-żółć"></i>` });
  expect(problems).toEqual([]);
});

it("pagesIn returns the addresses that every host serves", () => {
  const folder = mkdtempSync(join(tmpdir(), "pages-"));
  mkdirSync(join(folder, "en"));
  // No "?" among them: Windows does not allow it.
  const files = ["index.html", "404.html", "google1.html", "a b#1.html", "en/index.html", "x.css"];
  for (const file of files) writeFileSync(join(folder, file), "");
  expect(pagesIn(folder)).toEqual(["/", "/a%20b%231.html", "/en/", "/google1.html"]);
  rmSync(folder, { recursive: true });
});

it("serveFolder answers as hosts of static sites do", async () => {
  const folder = mkdtempSync(join(tmpdir(), "served-"));
  mkdirSync(join(folder, "site/en"), { recursive: true });
  const files = ["secret.txt", "site/index.html", "site/404.html", "site/a b.html", "site/en/index.html", "site/x.css", "site/x.bin"];
  for (const file of files) writeFileSync(join(folder, file), file);
  const served = await serveFolder(join(folder, "site"));
  const ask = async (address: string) => {
    const { status, headers, body } = await fetch(served + address, { redirect: "manual" });
    return [status, headers.get("location") ?? headers.get("content-type"), body && (await new Response(body).text())];
  };
  expect(await ask("/")).toEqual([200, "text/html", "site/index.html"]);
  expect(await ask("/en/?x=1")).toEqual([200, "text/html", "site/en/index.html"]);
  expect((await ask("/en")).slice(0, 2)).toEqual([308, "./en/"]);
  // Not "//en/", which is the host "en".
  expect((await ask("//en")).slice(0, 2)).toEqual([308, "./en/"]);
  expect(await ask("/a%20b.html")).toEqual([200, "text/html", "site/a b.html"]);
  expect(await ask("/a%20b")).toEqual([200, "text/html", "site/a b.html"]);
  expect(await ask("/x.css")).toEqual([200, "text/css", "site/x.css"]);
  expect(await ask("/x.bin")).toEqual([200, "application/octet-stream", "site/x.bin"]);
  const unknown = ["/gone", "/gone/", "/a%20b/", "/x.css/", "/..%2Fsecret.txt", "/%", "/%00", `/${"long".repeat(200)}`];
  for (const address of unknown) expect([address, ...(await ask(address))]).toEqual([address, 404, "text/html", "site/404.html"]);
  rmSync(join(folder, "site/404.html"));
  expect(await ask("/gone")).toEqual([404, "text/html", ""]);
  rmSync(folder, { recursive: true });
});

it("refuseBasePath accepts a site at the root only", () => {
  expect([undefined, "", "/"].map(refuseBasePath)).toEqual([undefined, undefined, undefined]);
  expect(() => refuseBasePath("/shop")).toThrow('base path "/shop"');
});

it("reads the addresses in styles and in <noscript>", () => {
  const page = `<style>a{background:url(/a.png)}</style><p style="background:url('/b.png')"></p><noscript><img src="/c.png"></noscript>`;
  expect(readPage(page).references).toEqual(["/a.png", "/b.png", "/c.png"]);
  expect(readStylesheet(`@import "/d.css";a{src:url("/e.woff2")}b{background:url( /f.png )}`)).toEqual(["/d.css", "/e.woff2", "/f.png"]);
  const pictures = `a{b:image-set("/a.png" 1x,'/b.avif' 2x type("image/avif"),url("/c.png") 3x)}@import"/d.css";e{f:"/no.png"}`;
  expect(readStylesheet(pictures)).toEqual(["/a.png", "/b.avif", "/c.png", "/d.css"]);
  expect(readStylesheet(`/* image-set("/no.png") */a{b:image-set(linear-gradient(red,blue) 1x)}c{d:image-set("/a.png"`)).toEqual(["/a.png"]);
  // As the build minifies them.
  const minified = String.raw`a{b:url(/a\(1\).png)}c{d:url("data:,<a b=\"url(#c)\">")}e{f:image-set(url(/g\(1\).png) 1x,"/h\"i.png" 2x)}`;
  expect(readStylesheet(minified)).toEqual(["/a(1).png", 'data:,<a b="url(#c)">', "/g(1).png", '/h"i.png']);
  expect(readStylesheet(String.raw`a{b:url(/zdj\119 cia.png)}`)).toEqual(["/zdjęcia.png"]);
  expect(readStylesheet(String.raw`.a\"b:before{content:"/*"}c{d:url("/e f.png")}`)).toEqual(["/e f.png"]);
  expect(readStylesheet(`/* url(/no.png) */a{b:url("/*.png")}/* url(/no.png)`)).toEqual(["/*.png"]);
});

it("accepts a site that sends an unknown address on to its language first, and reads the page there", async () => {
  const notFound: Resource = { status: 404, ...readPage(`<a href="/gone">x</a>`) };
  const { pages, problems } = await check({ "/": "", [UNKNOWN]: sendOn(`/en${UNKNOWN}`), [`/en${UNKNOWN}`]: notFound });
  expect(pages).toEqual(["/", `/en${UNKNOWN}`]);
  expect(problems).toEqual([{ from: `/en${UNKNOWN}`, to: "/gone", problem: "answered with status 404" }]);
});

it.each(["/", "https://example.org/", UNKNOWN])("finds a site that sends unknown addresses to %s", async (to) => {
  const { problems } = await check({ "/": "", [UNKNOWN]: sendOn(to) });
  expect(problems.map(({ to }) => to)).toEqual([UNKNOWN]);
});
