import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SCAFFOLDS } from "../src/generator/scaffold.js";
import { EXPECTED } from "./planted/expected.js";
import { misreported, plant } from "./planted/trial.js";

// How templates/common/harness/design.ts asks the browser, with a stand-in for Playwright, and the planting of mistakes. What
// the check finds in a real browser is tried by `npm run check:projects`.
let folder = "";
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "design-"));
  mkdirSync(join(folder, "node_modules"));
  symlinkSync(resolve("node_modules/parse5"), join(folder, "node_modules/parse5"), "junction");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("the check of the design", { timeout: 60_000 }, () => {
  /**
   * Every page shows the same mistake; "/second" one more, and it is left once while it is read; "/gone" loses its tab. Of
   * "/unstyled" a stylesheet is missing; "/broken" is answered with an error, and "/unknown" is the page for unknown addresses.
   * A rule on every page uses two variables; only "/second" declares one of them, and gives the site its address. The catalogue
   * shows one more mistake.
   */
  const PLAYWRIGHT = `
    export const seen = { asked: {}, tokens: [], reset: "", closed: 0 };
    const newPage = async () => {
      let page, listen, closed = false;
      const answer = (path, type, status) => ({ url: () => "http://127.0.0.1" + path, status: () => status, request: () => ({ resourceType: () => type }) });
      return {
        on: (event, listener) => { if (event === "response") listen = listener; },
        goto: async (url) => {
          page = new URL(url).pathname;
          listen(answer(page, "document", 200));
          listen(answer("/good.css", "stylesheet", 200));
          if (page === "/unstyled") for (const type of ["stylesheet", "image"]) listen(answer("/missing-" + type, type, 404));
          return answer(page, "document", { "/broken": 500, "/unknown": 404 }[page] ?? 200);
        },
        waitForLoadState: async () => {},
        isClosed: () => closed,
        close: async () => { closed = true; seen.closed += 1; },
        evaluate: async (question, { tokens, reset }) => {
          seen.asked[page] = (seen.asked[page] ?? 0) + 1;
          Object.assign(seen, { tokens, reset });
          if (page === "/gone") closed = true;
          if (page === "/gone" || (page === "/second" && seen.asked[page] === 1)) throw new Error("left");
          const undeclared = [["--late", "--late is declared nowhere"], ["--never", "--never is declared nowhere"]];
          const styles = [
            [".a:hover", 'background: url("https://cdn.example/a.png"), url(//cdn.example/b.png), image-set("https://cdn.example/c.png" 1x)', "http://127.0.0.1/x/a.css"],
            [".b", 'background: url("c.png"), url("http://127.0.0.1/d.png"), url(#e), url("https://site.example/f.png"), url("data:,http://g.example"); content: "url(https://h.example/)"', "http://127.0.0.1/x/a.css"],
            ["<i> style", 'filter: url(#e), url(i.svg)', "https://base.example/"],
          ];
          if (page.startsWith("/.catalogue/")) return { findings: ["everywhere", "in the catalogue"], declared: [], undeclared, styles };
          return page === "/second" ? { findings: ["everywhere", "only here"], declared: ["--late", "https://site.example"], undeclared: undeclared.slice(1), styles } : { findings: ["everywhere"], declared: [], undeclared, styles };
        },
      };
    };
    const request = { get: async () => ({ text: async () => "<html><head><style></style></head><body></body></html>" }) };
    const context = { route: async () => {}, request, newPage };
    export const chromium = { launch: async () => ({ newContext: async () => context, close: async () => {} }) };`;
  const TRY = `
    import { seen } from "playwright-core";
    import { checkDesign } from "./harness/design.ts";
    const findings = await checkDesign("http://127.0.0.1", ["/first", "/second", "/gone", "/unstyled", "/broken", "/unknown"], process.argv[2] === "with-catalogue").catch(String);
    console.log(JSON.stringify({ findings, ...seen }));
    process.exit();`;
  /** With the languages of a catalogue the check reads it, too. */
  const check = (tokens: string, brand: string, catalogue?: string[]): { findings: unknown; tokens: unknown; asked: unknown; reset: unknown; closed: unknown } => {
    for (const name of ["harness", "src/design", "node_modules/playwright-core", "node_modules/tailwindcss"]) mkdirSync(join(folder, name), { recursive: true });
    for (const name of ["design", "responsive", "catalogue", "links", "pages"]) cpSync(`templates/common/harness/${name}.ts`, join(folder, `harness/${name}.ts`));
    const files = {
      "package.json": `{ "type": "module" }`,
      "node_modules/playwright-core/package.json": `{ "type": "module", "exports": "./index.js" }`,
      "node_modules/playwright-core/index.js": PLAYWRIGHT,
      "node_modules/tailwindcss/package.json": `{ "name": "tailwindcss" }`,
      "node_modules/tailwindcss/preflight.css": "small { font-size: 80%; }",
      "src/design/tokens.css": tokens,
      "src/design/brand.css": brand,
      "try.js": TRY,
    };
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    mkdirSync(join(folder, ".harness/catalogue"), { recursive: true });
    for (const locale of catalogue ?? []) writeFileSync(join(folder, `.harness/catalogue/${locale}.html`), `<html lang="${locale}"><body></body></html>`);
    const { stdout, stderr } = spawnSync(process.execPath, ["try.js", catalogue === undefined ? "" : "with-catalogue"], { cwd: folder, encoding: "utf8" });
    expect(stderr).not.toContain("Error");
    return JSON.parse(stdout) as ReturnType<typeof check>;
  };

  it("reports a mistake once, with the first page that shows it, and a page that cannot be read", () => {
    const { findings, asked, closed } = check("@theme { --spacing-4: 1rem; }", "");
    const own = (findings as string[]).filter((finding) => !finding.includes("asks another server"));
    expect(own).toEqual(["/first: everywhere", "/second: only here", "/gone: the page :: could not be read (Error: left)", "/unstyled: stylesheet /missing-stylesheet :: cannot be read: status 404; correct its address", "/broken: the page :: could not be read (Error: status 500)", "/first: --never is declared nowhere"]);
    // A page that was left while it was read is read again, but no closed tab is asked, and no page that is an error.
    expect(asked).toEqual({ "/first": 1, "/second": 2, "/gone": 1, "/unstyled": 1, "/unknown": 1 });
    expect(closed).toBe(6);
  });

  it("reads the catalogue of the components after the pages, and without it says so and reads the pages all the same", () => {
    const { findings, asked } = check("@theme { --spacing-4: 1rem; }", "", ["pl", "ar"]);
    expect(findings).toEqual(expect.arrayContaining(["/first: everywhere", "/.catalogue/ar: in the catalogue"]));
    expect((findings as string[]).filter((finding) => finding.startsWith("/.catalogue/"))).toHaveLength(1);
    expect(asked).toMatchObject({ "/first": 1, "/.catalogue/ar": 1, "/.catalogue/pl": 1 });
    rmSync(join(folder, ".harness"), { recursive: true });
    const without = check("@theme { --spacing-4: 1rem; }", "", []).findings as string[];
    expect(without[0]).toMatch(/^the catalogue of the components could not be shown \(Error: .*tests\/components\.test\.ts writes it\.\)$/);
    expect(without).toContain("/first: everywhere");
  });

  it("reports each file of another server that a style names, and none of the site, whatever its address is written like", () => {
    const { findings } = check("@theme { --spacing-4: 1rem; }", "");
    const foreign = (findings as string[]).filter((finding) => finding.includes("asks another server")).map((finding) => finding.split(" :: ")[0]);
    expect(foreign).toEqual([
      ...["https://cdn.example/a.png", "http://cdn.example/b.png", "https://cdn.example/c.png"].map((address) => `/first: .a:hover asks another server for ${address}`),
      "/first: <i> style asks another server for https://base.example/i.svg",
    ]);
  });

  it("compares with the values of both files, without what is only in a comment", () => {
    const { tokens, reset } = check("/* --color-old: red; */\n@theme {\n  --spacing-4: 1rem;\n  --shadow-card:\n    0 1px 2px red,\n    0 2px 4px red\n}", "@theme { --color-ink: #123456; }");
    expect(tokens).toEqual([["--spacing-4", "1rem"], ["--shadow-card", "0 1px 2px red,\n    0 2px 4px red"], ["--color-ink", "#123456"]]);
    expect(reset).toContain("small");
  });

  it("does not pass when the design system declares nothing", () => {
    expect(check("", "/* nothing */").findings).toBe("Error: src/design/tokens.css and src/design/brand.css declare nothing.");
  });
});

describe("the planted mistakes", () => {
  const styles = () => join(folder, "src/design/design.css");
  beforeEach(() => cpSync("templates/common/src/design", join(folder, "src/design"), { recursive: true }));

  it.each(SCAFFOLDS.map(({ id }) => id))("have a place in a project of %s", (framework) => {
    plant(folder, framework);
    expect(readFileSync(styles(), "utf8")).toContain('@import "./brand.css";\n@import "../planted/global.css";\n');
  });

  it("are refused when design.css does not import brand.css in the line that they follow", () => {
    writeFileSync(styles(), readFileSync(styles(), "utf8").replace('@import "./brand.css";', "@import './brand.css';"));
    expect(() => plant(folder, "astro")).toThrow('design.css of the project holds @import "./brand.css"; 0 times');
  });

  it("are refused when a look of a component is no longer the one that they change", () => {
    const looks = join(folder, "src/design/classes.ts");
    writeFileSync(looks, readFileSync(looks, "utf8").replace("tick size-6 shrink-0 border border-field", "tick size-6 shrink-0 border border-ink"));
    expect(() => plant(folder, "astro")).toThrow("classes.ts of the project holds tick size-6 shrink-0 border border-field  0 times");
  });

  it("count only when each is reported once, and nothing else is", () => {
    const findings = EXPECTED.map(([mark, reason]) => `${mark} :: ${reason}`);
    expect(misreported(findings)).toEqual([]);
    expect(misreported(findings.slice(1))).toEqual([expect.stringMatching(/^reported 0 times: /)]);
    expect(misreported([...findings, "/: <i> :: something else"])).toEqual(["reported by mistake: /: <i> :: something else"]);
    expect(misreported([...findings, findings[0] ?? ""])).toEqual([expect.stringMatching(/^reported 2 times: /)]);
  });
});
