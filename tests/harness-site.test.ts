import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

// templates/sveltekit/server/harness/site.ts, with a small stand-in for the server that a build writes. The real one is
// checked by `npm run check:projects`.
let folder = "";
const HANDLER = `
  const sockets = new Set();
  const pages = ["/", "/about", "/c%23", "/legal.html", ...Array.from({ length: 200 }, (_, index) => "/p" + index)];
  export const handler = (request, response) => {
    sockets.add(request.socket);
    response.statusCode = pages.includes(request.url) ? 200 : 404;
    response.end("x".repeat(500_000));
  };
  export const seen = { sockets, env: { NODE_ENV: process.env.NODE_ENV, SET: process.env.SET, FROM_FILE: process.env.FROM_FILE } };`;
const TRY = `
  const { startSite } = await import("./harness/site.ts");
  const { pages } = await startSite();
  const { seen } = await import("./build/handler.js");
  const open = [...seen.sockets].filter((socket) => !socket.destroyed).length;
  console.log(JSON.stringify({ pages: pages.slice(0, 4), count: pages.length, open, env: seen.env }));
  process.exit();`;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "site-"));
  for (const name of ["harness", "build/prerendered", "build/client"]) mkdirSync(join(folder, name), { recursive: true });
  cpSync("templates/sveltekit/server/harness/site.ts", join(folder, "harness/site.ts"));
  cpSync("templates/common/harness/pages.ts", join(folder, "harness/pages.ts"));
  symlinkSync(resolve("node_modules"), join(folder, "node_modules"));
  const pages = ["index", "about", "c%23", "legal", ...Array.from({ length: 200 }, (_, index) => `p${index}`)];
  for (const page of pages) writeFileSync(join(folder, `build/prerendered/${page}.html`), "");
  writeFileSync(join(folder, "package.json"), `{ "type": "module" }`);
  writeFileSync(join(folder, "build/handler.js"), HANDLER);
  writeFileSync(join(folder, ".env"), "SET=file\nFROM_FILE=file\n");
  writeFileSync(join(folder, "try.js"), TRY);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("starts the built SvelteKit server as in production, and finds the address of every built page", { timeout: 60_000 }, () => {
  const { NODE_ENV: _, ...env } = process.env;
  const { stdout, stderr } = spawnSync(process.execPath, ["try.js"], { cwd: folder, encoding: "utf8", env: { ...env, SET: "shell" } });
  expect(stderr).not.toContain("Error");
  expect(JSON.parse(stdout)).toEqual({
    pages: ["/", "/about", "/c%23", "/legal.html"],
    count: 204,
    // An answer whose body nobody reads would keep its connection.
    open: 0,
    // What is set already wins over .env.
    env: { NODE_ENV: "production", SET: "shell", FROM_FILE: "file" },
  });
});
