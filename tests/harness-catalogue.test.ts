import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// How templates/common/harness/catalogue.ts makes a page of what the tests of a project have written, with a stand-in for the
// browser. The real pages are opened by `npm run check:projects`.
interface Catalogue {
  serveCatalogue(context: unknown, origin: string): Promise<string[]>;
  photograph(tab: unknown, url: string, width: number): Promise<void>;
  findUnseen(tab: unknown, url: string, width: number): Promise<string[]>;
}
const ORIGIN = "http://127.0.0.1:1";
const engine = process.cwd();
const { serveCatalogue, photograph, findUnseen } = (await import(pathToFileURL(join(engine, "templates/common/harness/catalogue.ts")).href)) as Catalogue;

let folder = "";
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), "catalogue-")));
  process.chdir(folder);
});
afterEach(() => {
  process.chdir(engine);
  rmSync(folder, { recursive: true, force: true });
});

function writeCatalogue(): void {
  mkdirSync(".harness/catalogue", { recursive: true });
  writeFileSync(".harness/catalogue/pl.html", '<html lang="pl" dir="ltr"><body><p>$& styczeń</p></body></html>\n');
  writeFileSync(".harness/catalogue/ar.html", '<html lang="ar" dir="rtl"><body><p>يناير</p></body></html>\n');
}

/** What the browser gets at each address, on a site with this start page. */
async function served(startPage: string): Promise<Record<string, string>> {
  const pages: Record<string, string> = {};
  const context = {
    request: { get: async (url: string) => ({ text: async () => (url === `${ORIGIN}/` ? startPage : "") }) },
    route: async (url: string, answer: (route: object) => unknown) => {
      await answer({
        fulfill: ({ headers, body }: { headers: Record<string, string>; body: string }) => {
          expect(headers).toEqual({ "content-type": "text/html; charset=utf-8", "content-security-policy": "script-src 'none'" });
          pages[url] = body;
        },
      });
    },
  };
  const addresses = await serveCatalogue(context, ORIGIN);
  expect(addresses.map((address) => ORIGIN + address)).toEqual(Object.keys(pages));
  return pages;
}

describe("the catalogue of the components", () => {
  it("is shown in the frame of the start page, without its content, and lets no script run", async () => {
    writeCatalogue();
    const start = `<!DOCTYPE html><html class="a > b" lang='en' data-theme="dark"><head><title>Acme</title><link rel="stylesheet" href="/a.css"><script>one()</script></head>
      <body class="[&>a]:flex"><header>Acme</header><script type="module">
        two()</script></body></html>`;
    const frame = '<head><title>Acme</title><link rel="stylesheet" href="/a.css"><script>one()</script></head><body class="[&>a]:flex">';
    // The first of two attributes with the same name counts.
    const own = `class="a > b" lang='en' data-theme="dark"`;
    expect(await served(start)).toEqual({
      [`${ORIGIN}/.catalogue/ar`]: `<!doctype html><html lang="ar" dir="rtl" ${own}>${frame}<p>يناير</p></body></html>\n`,
      [`${ORIGIN}/.catalogue/pl`]: `<!doctype html><html lang="pl" dir="ltr" ${own}>${frame}<p>$& styczeń</p></body></html>\n`,
    });
  });

  it("is an error when it is missing, or when the start page has no styles to lend", async () => {
    await expect(served("<head></head><body></body>")).rejects.toThrow("tests/components.test.ts writes it");
    writeCatalogue();
    await expect(served("<p>Acme</p>")).rejects.toThrow("The start page has no <head> and <body>");
  });

  it("is photographed, and no other page is", async () => {
    const taken: string[] = [];
    const tab = { screenshot: async ({ path }: { path: string }) => void taken.push(path) };
    for (const path of ["/", "/en/", "/.catalogue/pt-BR"]) await photograph(tab, ORIGIN + path, 360);
    expect(taken).toEqual([".harness/catalogue/pt-BR-360.png"]);
  });

  it("is asked for what nobody can see, and photographed again when something is open; no other page is", async () => {
    const taken: string[] = [];
    const tab = (open: number): object => ({
      screenshot: async ({ path }: { path: string }) => void taken.push(path),
      locator: () => ({ count: async () => open }),
      evaluate: async () => ["<img>"],
    });
    expect(await findUnseen(tab(1), `${ORIGIN}/en/`, 360)).toEqual([]);
    expect(await findUnseen(tab(0), `${ORIGIN}/.catalogue/pl`, 1440)).toEqual(["<img>"]);
    expect(await findUnseen(tab(1), `${ORIGIN}/.catalogue/pl`, 360)).toEqual(["<img>"]);
    expect(taken).toEqual([".harness/catalogue/pl-360-open.png"]);
  });
});
