/**
 * The quality harness of this project: `npm ci`, then `npm run verify`. It writes .harness/result.json and exits with
 * 1 unless every check passed. A check that cannot run is "failed", or "skipped" when a check it needs did not pass;
 * neither counts as passed.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { checkLinks, type Site } from "./links.ts";
import { checkOverflow } from "./responsive.ts";
import { buildFolders, startSite } from "./site.ts";

interface Outcome {
  passed: boolean;
  details: string[];
  log?: string;
}

interface CheckResult extends Omit<Outcome, "passed"> {
  id: string;
  status: "passed" | "failed" | "skipped";
  durationMs: number;
}

const FOLDER = ".harness";
const MAX_DETAILS = 40;
const MAX_LINE = 500;
/** Windows has no process groups; there a console ends its programs together. */
const groups = process.platform !== "win32";

const results: CheckResult[] = [];
let running: ChildProcess | undefined;

// The site and the browser end with this process. A command is a process of its own, with children.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (running) end(running);
    process.exit(128 + constants.signals[signal]);
  });
}

process.chdir(resolve(import.meta.dirname, ".."));
rmSync(FOLDER, { recursive: true, force: true });
mkdirSync(FOLDER);

const startedAt = new Date().toISOString();
await check("project", command("project", ["harness/project.ts"]));
await check("types", script("types"));
await check("lint", script("lint"));
await check("test", script("test"));
await check("build", async () => {
  // What an earlier build has left must not pass for the result of this one.
  for (const folder of buildFolders) rmSync(folder, { recursive: true, force: true });
  return script("build")();
});

let site: Site | undefined;
let pages: string[] = [];
await check(
  "links",
  async () => {
    site = await startSite();
    const links = await checkLinks(site);
    pages = links.pages;
    const problems = links.problems.map(({ from, to, problem }) => `${from}: ${to} (${problem})`);
    if (site.pages.length === 0) problems.push("The build has no page.");
    return { passed: problems.length === 0, details: [...problems, ...links.external.map((url) => `Not opened: ${url}`)] };
  },
  ["build"],
);
await check(
  "responsive",
  async () => {
    if (site === undefined || pages.length === 0) throw new Error("The built site did not start, so no page was measured.");
    const problems = await checkOverflow(site.origin, pages);
    return { passed: problems.length === 0, details: problems };
  },
  ["build"],
);

const status = results.every((result) => result.status === "passed") ? "passed" : "failed";
const result = { schemaVersion: 1, status, startedAt, node: process.version, checks: results };
writeFileSync(`${FOLDER}/result.json`, `${JSON.stringify(result, null, 2)}\n`);
// Said, not left to the event loop: the server of the site would keep the process alive.
process.exit(status === "passed" ? 0 : 1);

async function check(id: string, run: () => Promise<Outcome>, needs: string[] = []): Promise<void> {
  const missing = needs.filter((need) => results.find((result) => result.id === need)?.status !== "passed");
  if (missing.length > 0) {
    report({ id, status: "skipped", durationMs: 0, details: [`Needs: ${missing.join(", ")}`] });
    return;
  }
  const start = performance.now();
  const { passed, details, log } = await run().catch((error: unknown): Outcome => ({ passed: false, details: String(error).split("\n") }));
  const durationMs = Math.round(performance.now() - start);
  const listed = details.slice(0, MAX_DETAILS).map((line) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line));
  if (details.length > MAX_DETAILS) listed[MAX_DETAILS - 1] = `and ${details.length - MAX_DETAILS + 1} more`;
  report({ id, status: passed ? "passed" : "failed", durationMs, details: listed, ...(log === undefined ? {} : { log }) });
}

function report(result: CheckResult): void {
  results.push(result);
  console.log(`${result.status.padEnd(8)}${result.id} (${result.durationMs} ms)`);
  if (result.status !== "passed") for (const line of result.details) console.log(`        ${line}`);
}

function script(id: string): () => Promise<Outcome> {
  return command(id, ["--run", id]);
}

/** Runs node with the arguments. The output goes to a log, whose end explains a failure. */
function command(id: string, args: string[]): () => Promise<Outcome> {
  return () =>
    new Promise((done, fail) => {
      const log = `${FOLDER}/${id}.log`;
      const file = openSync(log, "w");
      const child = spawn(process.execPath, args, { stdio: ["ignore", file, file], detached: groups, env: { ...process.env, NO_COLOR: "1" } });
      running = child;
      child.on("error", fail);
      child.on("close", (code) => {
        running = undefined;
        end(child);
        closeSync(file);
        const lines = stripVTControlCharacters(readFileSync(log, "utf8")).split(/\r?\n/).filter((line) => line.trim() !== "");
        done({ passed: code === 0, details: code === 0 ? [] : lines.slice(-MAX_DETAILS), log });
      });
    });
}

/** Ends a command and whatever it has started. */
function end({ pid }: ChildProcess): void {
  if (pid === undefined) return;
  try {
    process.kill(groups ? -pid : pid, "SIGKILL");
  } catch {
    // Nothing of it is left.
  }
}
