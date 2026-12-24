import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

// How templates/common/harness/responsive.ts asks the browser, with a stand-in for Playwright. What it measures is tried in
// a real browser by `npm run check:projects`.
let folder = "";
/** "/left" is left four times during the measurement, "/gone" loses its tab. */
const PLAYWRIGHT = `
  export const asked = {};
  const newPage = async () => {
    let page, closed = false;
    return {
      setViewportSize: async () => {},
      goto: async (url) => { page = new URL(url).pathname; },
      waitForLoadState: async () => {},
      isClosed: () => closed,
      close: async () => { closed = true; },
      evaluate: async () => {
        asked[page] = (asked[page] ?? 0) + 1;
        if (page === "/gone") closed = true;
        if (page === "/gone" || (page === "/left" && asked[page] % 5 > 0)) throw new Error("left");
        return { missing: [], excess: 0, elements: [], hidden: false };
      },
    };
  };
  const context = { route: async () => {}, newPage };
  export const chromium = { launch: async () => ({ newContext: async () => context, close: async () => {} }) };`;
const TRY = `
  import { asked } from "playwright-core";
  import { checkPages } from "./harness/responsive.ts";
  console.log(JSON.stringify({ problems: await checkPages("http://127.0.0.1", ["/good", "/left", "/gone"]), asked }));
  process.exit();`;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "widths-"));
  for (const name of ["harness", "node_modules/playwright-core"]) mkdirSync(join(folder, name), { recursive: true });
  for (const file of ["harness/responsive.ts", "harness/catalogue.ts"]) cpSync(join("templates/common", file), join(folder, file));
  writeFileSync(join(folder, "package.json"), `{ "type": "module" }`);
  writeFileSync(join(folder, "node_modules/playwright-core/package.json"), `{ "type": "module", "exports": "./index.js" }`);
  writeFileSync(join(folder, "node_modules/playwright-core/index.js"), PLAYWRIGHT);
  writeFileSync(join(folder, "try.js"), TRY);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("measures again a page that was left during the measurement, but asks no closed tab", { timeout: 60_000 }, () => {
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8" });
  expect(stderr).not.toContain("Error");
  expect(JSON.parse(stdout)).toEqual({
    problems: ["/gone: could not be measured (Error: left)"],
    // At four widths; the first failure ends the check of a page.
    asked: { "/good": 4, "/left": 20, "/gone": 1 },
  });
});
