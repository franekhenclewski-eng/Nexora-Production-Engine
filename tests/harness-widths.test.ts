import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

// How templates/common/harness/responsive.ts asks the browser, with a stand-in for Playwright. What it measures is tried in
// a real browser by `npm run check:projects`.
let folder = "";
const LONG = `https://other.example/${"%C5%82".repeat(40)}.png`;
/**
 * "/left" is left four times during the measurement, "/gone" loses its tab. "/broken" is answered with an error, and "/unknown"
 * is the page for unknown addresses. Every page asks for the addresses of ASKED. The first question for what nobody can see
 * fails: it has to be asked like the others, with their limit of time. In "/.catalogue/cut" four things are cut off. The pages of
 * the site give themselves an address on own.example. The pages of REFRESH send their visitor on with a <meta>, and the browser
 * has not left them yet when they have loaded; from "/stuck" it never gets away.
 */
const ASKED = [
  ["image", "https://other.example/a.png"],
  ["font", "https://other.example/a.woff2"],
  ["image", LONG],
  ["image", "https://own.example/a.png"],
  ["document", "http://127.0.0.1:8080/frame.html"],
  // Refused before it is asked for.
  ["script", "https://other.example/a.js"],
  ["image", "http://127.0.0.1/a.png"],
  ["image", "data:image/gif;base64,R0lGODlhAQABAAAAACw="],
  ["image", "blob:https://other.example/1"],
];
const REFRESH = {
  "/sends-on": ["0;url=/good", "/good"],
  "/twice": [" 0.5 ; URL='/half'", "/half"],
  "/half": ["0,/good", "/good"],
  "/stuck": ["0;url=/download"],
  "/seen": ["3;url=/good", "/good"],
  "/seen-too": ["\n 5; url=/good", "/good"],
  "/again": ["0", "/again"],
  "/itself": ['0; url="/itself#top"', "/itself"],
  "/mail": ["0;url=mailto:biuro@acme.example"],
  // In the browser both show a page of its own.
  "/abroad": ["0;url=https://other.example/shop", "/blocked"],
  "/unreadable": ["0;url=http://", "/blank"],
};
const PLAYWRIGHT = `
  const REFRESH = ${JSON.stringify(REFRESH)};
  export const asked = {};
  export const inVain = [];
  /** How wide the window was and how large the text, each time a page was asked for. */
  export const views = [];
  let failed = false;
  const newPage = async () => {
    let page, width, text = 16, closed = false;
    const listeners = [];
    const tab = {
      on: (event, listener) => { if (event === "request") listeners.push(listener); },
      setViewportSize: async (size) => { width = size.width; },
      setFontSizes: ({ fontSizes }) => { text = fontSizes.standard; },
      screenshot: async () => {},
      locator: () => ({ count: async () => 0 }),
      goto: async (url) => {
        page = new URL(url).pathname;
        views.push([page, width, text]);
        for (const [type, address] of ${JSON.stringify(ASKED)}) for (const tell of listeners) tell({ resourceType: () => type, url: () => address });
        return { status: () => ({ "/broken": 500, "/unknown": 404 })[page] ?? 200 };
      },
      waitForLoadState: async () => {},
      // Asks the page as the browser does, until the answer is yes; a page that is still loading has no <meta> yet.
      waitForFunction: async (question, argument, { timeout }) => {
        if (!(timeout > 0 && timeout < 30_000)) throw new Error("no limit of time");
        for (const readyState of ["loading", "complete", "loading", "complete", "loading", "complete"]) {
          const [content, next] = REFRESH[page] ?? [];
          const metas = readyState === "complete" && content ? [{ content }] : [];
          globalThis.location = new URL(page, "http://127.0.0.1");
          globalThis.document = { readyState, baseURI: location.href, querySelectorAll: () => metas };
          if (question(argument)) return;
          if (readyState === "complete") page = next ?? page;
        }
        inVain.push(page);
        throw new Error("Timeout");
      },
      isClosed: () => closed,
      close: async () => { closed = true; },
      evaluate: async (question, argument) => {
        // The blocks of which nothing is shown, of those that the check asks for.
        if (question.name === "findHidden") return argument.ids.filter((id) => id.startsWith("unseen") || (id === "in-the-menu" && !argument.isToOpen));
        if (question.name === "listUnseen" && failed) return { unseen: [], cutOff: page === "/.catalogue/cut" ? ["a", "b", "c", "d"] : [] };
        if (question.name === "listUnseen") { failed = true; throw new Error("left"); }
        asked[page] = (asked[page] ?? 0) + 1;
        if (page === "/gone") closed = true;
        if (page === "/gone" || (page === "/left" && asked[page] % 5 > 0)) throw new Error("left");
        const excess = page === "/large" && text === 32 ? 7 : 0;
        return { missing: [], excess, elements: excess ? ["<table>"] : [], hidden: false, own: page.startsWith("/.catalogue/") ? [] : ["https://own.example"] };
      },
    };
    return tab;
  };
  const newCDPSession = async (tab) => ({ send: async (method, settings) => tab[method.replace("Page.s", "s")](settings) });
  const start = { text: async () => "<html><head><style></style></head><body></body></html>" };
  const context = { route: async () => {}, routeWebSocket: async () => {}, newPage, newCDPSession, request: { get: async () => start } };
  export const chromium = { launch: async () => ({ newContext: async () => context, close: async () => {} }) };`;
const TRY = `
  import { asked } from "playwright-core";
  import { checkPages } from "./harness/responsive.ts";
  console.log(JSON.stringify({ problems: await checkPages("http://127.0.0.1", ["/good", "/left", "/gone", "/broken", "/unknown"]), asked }));
  process.exit();`;
const TRY_CATALOGUE = `
  import { checkPages } from "./harness/responsive.ts";
  console.log(JSON.stringify(await checkPages("http://127.0.0.1", ["/good"], true)));
  process.exit();`;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "widths-"));
  for (const name of ["harness", "node_modules/playwright-core"]) mkdirSync(join(folder, name), { recursive: true });
  for (const file of ["harness/responsive.ts", "harness/catalogue.ts"]) cpSync(join("templates/common", file), join(folder, file));
  symlinkSync(resolve("node_modules/parse5"), join(folder, "node_modules/parse5"), "junction");
  writeFileSync(join(folder, "package.json"), `{ "type": "module" }`);
  writeFileSync(join(folder, "node_modules/playwright-core/package.json"), `{ "type": "module", "exports": "./index.js" }`);
  writeFileSync(join(folder, "node_modules/playwright-core/index.js"), PLAYWRIGHT);
  writeFileSync(join(folder, "try.js"), TRY);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("measures the pages of the site also when the catalogue of the components cannot be shown, and says so", { timeout: 60_000 }, () => {
  writeFileSync(join(folder, "try.js"), TRY.replace(/\[.*\]/, '["/good", "/gone"], true'));
  const { stdout } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(JSON.parse(stdout)).toEqual({
    problems: [expect.stringMatching(/^the catalogue of the components could not be shown \(Error: There is no .*\)$/), "/gone: could not be measured (Error: left)"],
    asked: { "/good": 5, "/gone": 1 },
  });
});

it("measures again a page that was left during the measurement, but asks no closed tab and no page that is an error", { timeout: 60_000 }, () => {
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(stderr).not.toContain("Error");
  expect(JSON.parse(stdout)).toEqual({
    problems: ["/gone: could not be measured (Error: left)", "/broken: could not be measured (Error: status 500)"],
    // In five views; the first failure ends the check of a page.
    asked: { "/good": 5, "/left": 25, "/gone": 1, "/unknown": 5 },
  });
});

it("opens each page at four widths and, with text of twice its size, on the narrowest phone, and says at which one it is too wide", { timeout: 60_000 }, () => {
  writeFileSync(join(folder, "try.js"), TRY.replace("{ asked }", "{ views }").replace(", asked }", ", views }").replace(/\["\/good.*?\]/, '["/large"]'));
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(stderr).not.toContain("Error");
  expect(JSON.parse(stdout)).toEqual({
    problems: ["/large at 320 px with text of 200 %: 7 px too wide (<table>)"],
    views: [[360, 16], [768, 16], [1024, 16], [1440, 16], [320, 32]].map((view) => ["/large", ...view]),
  });
});

it("measures the page behind one that sends its visitor on at once, and not that one", { timeout: 60_000 }, () => {
  writeFileSync(join(folder, "try.js"), TRY.replace(/\[.*\]/, '["/sends-on", "/twice", "/stuck", "/seen", "/seen-too", "/again"]'));
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(stderr).not.toContain("Error");
  // A visitor sees a page that waits, one that the browser cannot leave, and one that only loads itself again.
  expect(JSON.parse(stdout)).toEqual({ problems: [], asked: { "/good": 10, "/stuck": 5, "/seen": 5, "/seen-too": 5, "/again": 5 } });
});

it("GF-0223 waits only for a page that the browser leaves for another one", { timeout: 60_000 }, () => {
  const pages = '["/again", "/itself", "/mail", "/abroad", "/unreadable", "/sends-on", "/stuck"]';
  writeFileSync(join(folder, "try.js"), TRY.replace("{ asked }", "{ asked, inVain }").replace(", asked }", ", asked, inVain }").replace(/\["\/good.*?\]/, pages));
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(stderr).not.toContain("Error");
  const each = { "/again": 5, "/itself": 5, "/mail": 5, "/blocked": 5, "/blank": 5, "/good": 5, "/stuck": 5 };
  // That an address of the site is a file to download, the page does not say.
  expect(JSON.parse(stdout)).toEqual({ problems: [], asked: each, inVain: Array(5).fill("/stuck") });
});

it("names each address of another server once that the catalogue asks for, and none that only a page of the site does or that is the site's own", { timeout: 60_000 }, () => {
  mkdirSync(join(folder, ".harness/catalogue"), { recursive: true });
  for (const locale of ["pl", "ar"]) writeFileSync(join(folder, `.harness/catalogue/${locale}.html`), `<html lang="${locale}"><body></body></html>`);
  writeFileSync(join(folder, "try.js"), TRY_CATALOGUE);
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(stderr).not.toContain("Error");
  // The catalogue has two pages, and each is opened in five views. Another port is another server.
  expect(JSON.parse(stdout)).toEqual(
    ["https://other.example/a.png", "https://other.example/a.woff2", `${LONG.slice(0, 100)}…`, "http://127.0.0.1:8080/frame.html"].map(
      (address) => `/.catalogue/ar: asks another server for ${address} (no component may: keep the file in the project; src/ or tests/catalogue.ts names the address)`,
    ),
  );
});

it("says in each view what is cut off in the catalogue, with the first three as examples", { timeout: 60_000 }, () => {
  mkdirSync(join(folder, ".harness/catalogue"), { recursive: true });
  writeFileSync(join(folder, ".harness/catalogue/cut.html"), "<html><body></body></html>");
  writeFileSync(join(folder, "try.js"), TRY_CATALOGUE);
  const { stdout } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  const problems = JSON.parse(stdout) as string[];
  expect(problems.filter((problem) => !problem.includes("another server"))).toEqual(
    ["360 px", "768 px", "1024 px", "1440 px", "320 px with text of 200 %"].map((view) => `/.catalogue/cut at ${view}: 4 things that are cut off (a, b, c)`),
  );
});

it("asks on each page for the blocks that belong there, and names those of which nothing is shown in each view", { timeout: 60_000 }, () => {
  writeFileSync(
    join(folder, "try.js"),
    `import { checkPages } from "./harness/responsive.ts";
     console.log(JSON.stringify(await checkPages("http://127.0.0.1", ["/good", "/other", "/none"], false, new Map([["/good", ["team", "unseen-a", "in-the-menu", "unseen-b"]], ["/other", ["team"]]]))));
     process.exit();`,
  );
  const { stdout } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(JSON.parse(stdout)).toEqual(
    ["360 px", "768 px", "1024 px", "1440 px", "320 px with text of 200 %"].flatMap((view) => ["unseen-a", "unseen-b"].map((id) => `/good at ${view}: the block "${id}" shows nothing, because its styles hide it`)),
  );
});
