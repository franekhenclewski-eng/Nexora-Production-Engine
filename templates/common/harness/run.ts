/**
 * The quality harness of this project: `npm ci`, then `npm run verify`. It writes .harness/result.json and exits with
 * 0 only when every check has run and passed. A check that cannot run is "failed", or "skipped" when a check it needs did
 * not pass; neither counts as passed. A run that is ended early leaves no result.json.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
// Only types: a module that needs a package is loaded inside its check, so that a missing package fails that check.
import type { Site } from "./links.ts";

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
/** How long a command that has to end may take to do so by itself. */
const GRACE_MS = 2000;
/** Windows has no process groups; there a console ends its programs together. */
const groups = process.platform !== "win32";

process.chdir(resolve(import.meta.dirname, ".."));
// First of all: what an earlier run has left must not pass for the result of this one.
rmSync(FOLDER, { recursive: true, force: true });
mkdirSync(FOLDER);

const results: CheckResult[] = [];
let running: ChildProcess | undefined;
let stopping = false;
let finished = false;

// The site runs in this process, and its code can call process.exit(0).
process.on("exit", (code) => {
  if (finished || code !== 0) return;
  console.error("The harness was ended before its last check, perhaps by process.exit in the code of the site.");
  process.exitCode = 1;
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => void stop(signal, 128 + constants.signals[signal]));
}
// npm does not pass every signal on, so its end is a reason to stop too. It starts this process through a shell.
const parent = process.ppid;
const caller = Number(spawnSync("ps", ["-o", "ppid=", "-p", `${parent}`]).stdout);
setInterval(() => {
  if (process.ppid !== parent || !isAlive(caller)) void stop("the program that started it has ended", 1);
}, 1000).unref();

const startedAt = new Date().toISOString();
await check("project", () => command("project", ["harness/project.ts"]));
await check("types", () => script("types"));
await check("lint", () => script("lint"));
await check("test", () => script("test"));
await check("build", async () => {
  const { buildFolders } = await import("./site.ts");
  // What an earlier build has left must not pass for the result of this one.
  for (const folder of buildFolders) rmSync(folder, { recursive: true, force: true });
  return script("build");
});

let site: Site | undefined;
let pages: string[] = [];
await check(
  "links",
  async () => {
    const { startSite } = await import("./site.ts");
    site = await startSite();
    pages = site.pages;
    if (pages.length === 0) throw new Error("The build has no page.");
    const { checkLinks } = await import("./links.ts");
    const links = await checkLinks(site);
    pages = links.pages;
    const problems = links.problems.map(({ from, to, problem }) => `${from}: ${to} (${problem})`);
    return { passed: problems.length === 0, details: [...problems, ...links.external.map((url) => `Not opened: ${url}`)] };
  },
  ["build"],
);
await check(
  "responsive",
  async () => {
    if (!site) throw new Error("The built site did not start, so no page was measured.");
    if (pages.length === 0) throw new Error("No page was found, so none was measured.");
    const { checkPages } = await import("./responsive.ts");
    const problems = await checkPages(site.origin, pages);
    return { passed: problems.length === 0, details: problems };
  },
  ["build"],
);

const status = results.every((result) => result.status === "passed") ? "passed" : "failed";
const result = { schemaVersion: 1, status, startedAt, node: process.version, checks: results };
writeFileSync(`${FOLDER}/result.json`, `${JSON.stringify(result, null, 2)}\n`);
finished = true;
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
  // No further check: stop() is about to end the process.
  if (stopping) await new Promise(() => {});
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

function script(id: string): Promise<Outcome> {
  return command(id, ["--run", id]);
}

/** Runs node with the arguments. The output goes to a log, whose end explains a failure. */
async function command(id: string, args: string[]): Promise<Outcome> {
  const log = `${FOLDER}/${id}.log`;
  const file = openSync(log, "w");
  const child = spawn(process.execPath, args, { stdio: ["ignore", file, file], detached: groups, env: { ...process.env, NO_COLOR: "1" } });
  running = child;
  const [code] = (await once(child, "close")) as [number | null];
  await end(child);
  running = undefined;
  closeSync(file);
  if (code === 0) return { passed: true, details: [], log };
  const lines = stripVTControlCharacters(readFileSync(log, "utf8")).split(/\r?\n/).filter((line) => line.trim() !== "");
  return { passed: false, details: lines.slice(-MAX_DETAILS), log };
}

/** Ends the run without a result. The site and the browser end with this process; a command is a group of its own. */
async function stop(reason: string, code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.error(`The harness stops: ${reason}.`);
  if (running) await end(running);
  process.exit(code);
}

/** Ends a command and whatever it has started: asks them first, so that they can end what they started themselves. */
async function end({ pid }: ChildProcess): Promise<void> {
  if (pid === undefined) return;
  const target = groups ? -pid : pid;
  try {
    process.kill(target, "SIGTERM");
    for (const asked = performance.now(); performance.now() - asked < GRACE_MS; process.kill(target, 0)) await sleep(20);
    process.kill(target, "SIGKILL");
  } catch {
    // Nothing of it is left.
  }
}

/** Also true for 0, which stands for a process that is not known. */
function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    // It belongs to another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
