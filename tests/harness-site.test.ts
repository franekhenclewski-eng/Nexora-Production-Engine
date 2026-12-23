import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

// templates/sveltekit/server/harness/site.ts, with a small stand-in for the server that a build writes. The real one is
// checked by `npm run check:projects`.
let folder = "";
const HANDLER = `
  let requests = 0;
  export const handler = (request, response) => {
    requests += 1;
    response.end();
  };
  export const seen = () => ({ requests, NODE_ENV: process.env.NODE_ENV, SET: process.env.SET, FROM_FILE: process.env.FROM_FILE });
  export const atStart = seen();`;
const TABLE = [
  ["/", { file: "index.html" }],
  ["/__data.json", { file: "__data.json" }],
  ["/c%23", { file: "c%23.html" }],
  ["/end ", { file: "end .html" }],
  ["/legal.html", { file: "legal.html" }],
];
const TRY = `
  const { startSite } = await import("./harness/site.ts");
  const { origin, pages } = await startSite();
  const { seen, atStart } = await import("./build/handler.js");
  const requests = seen().requests;
  await fetch(origin);
  console.log(JSON.stringify({ pages, atStart, requests, then: seen().requests }));
  process.exit();`;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "site-"));
  for (const name of ["harness", "build/client"]) mkdirSync(join(folder, name), { recursive: true });
  cpSync("templates/sveltekit/server/harness/site.ts", join(folder, "harness/site.ts"));
  cpSync("templates/common/harness/pages.ts", join(folder, "harness/pages.ts"));
  symlinkSync(resolve("node_modules"), join(folder, "node_modules"));
  writeFileSync(join(folder, "build/client/static.html"), "");
  writeFileSync(join(folder, "package.json"), `{ "type": "module" }`);
  writeFileSync(join(folder, "build/handler.js"), HANDLER);
  writeFileSync(join(folder, "build/adapter-node.js"), `export const prerendered_assets = ${JSON.stringify({ entries: TABLE })};`);
  writeFileSync(join(folder, ".env"), "SET=file\nFROM_FILE=file\n");
  writeFileSync(join(folder, "try.js"), TRY);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("starts the built SvelteKit server as in production, and finds the address of every built page", { timeout: 60_000 }, () => {
  const { NODE_ENV: _, ...env } = process.env;
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8", env: { ...env, SET: "shell" } });
  expect(stderr).not.toContain("Error");
  expect(JSON.parse(stdout)).toEqual({
    pages: ["/", "/c%23", "/end%20", "/legal.html", "/static.html"],
    // What is set already wins over .env.
    atStart: { requests: 0, NODE_ENV: "production", SET: "shell", FROM_FILE: "file" },
    // No page is asked for before the checks begin, so none can stop them.
    requests: 0,
    then: 1,
  });
});
