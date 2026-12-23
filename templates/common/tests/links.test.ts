import { describe, expect, it } from "vitest";
import { checkLinks, readPage, readStylesheet, UNKNOWN } from "../harness/links.ts";

const origin = "http://site.test";

/** Checks a site that consists of the given HTML; every other address answers with 404. */
function check(html: Record<string, string>, pages = ["/"]) {
  return checkLinks({ origin, pages }, async (address) => {
    const page = html[address.slice(origin.length)];
    return page === undefined ? { status: 404, references: [] } : { status: 200, ...readPage(page) };
  });
}

describe("checkLinks", () => {
  it("follows links, and accepts pages and ids that exist", async () => {
    const report = await check({
      "/": `<a href="/de/#%C3%BCber">Über</a><a href="#top">Up</a><a href="/de/#:~:text=x">Text</a>`,
      "/de/": `<h2 id="über">Über</h2>`,
    });
    expect(report).toEqual({ pages: ["/", "/de/"], external: [], problems: [] });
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

  it("lists other sites, and leaves mail and phone links alone", async () => {
    const { external, problems } = await check({
      "/": `<a href="https://example.org/x">x</a><a href="mailto:a@example.org">m</a><a href="tel:1">t</a>`,
    });
    expect({ external, problems }).toEqual({ external: ["https://example.org/x"], problems: [] });
  });

  it("follows a page that only sends its visitors on, but does not count it as a page", async () => {
    const report = await check({ "/": `<a href="/old/">x</a>`, "/old/": `<meta http-equiv="refresh" content="0;url=/new/">` });
    expect(report.pages).toEqual(["/"]);
    expect(report.problems.map(({ to }) => to)).toEqual(["/new/"]);
  });
});

it("reads the addresses in styles and in <noscript>", () => {
  const page = `<style>a{background:url(/a.png)}</style><p style="background:url('/b.png')"></p><noscript><img src="/c.png"></noscript>`;
  expect(readPage(page).references).toEqual(["/a.png", "/b.png", "/c.png"]);
  expect(readStylesheet(`@import "/d.css";a{src:url("/e.woff2")}b{background:url( /f.png )}`)).toEqual(["/d.css", "/e.woff2", "/f.png"]);
});
