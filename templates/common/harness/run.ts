/**
 * The quality harness of this project: `npm ci`, then `npm run verify`. It writes .harness/result.json and exits with
 * 0 only when every check has run and passed. A check that cannot run is "failed", or "skipped" when a check it needs did
 * not pass; neither counts as passed. A run that is ended early leaves no result.json.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { delimiter, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import { Worker } from "node:worker_threads";
// Only types: a module that needs a package is loaded inside its check, so that a missing package fails that check.
import type { Site } from "./links.ts";
import type * as Planned from "./planned.ts";
import type { ClosedPage, Expected, FoundPages, Reached } from "./planned.ts";
import type { Finding } from "./project.ts";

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
/** What the project is and which pages it has to have. */
const METADATA = "nexora.project.json";
const MAX_DETAILS = 40;
const MAX_LINE = 500;
/** How long a command that has to end may take to do so by itself. */
const GRACE_MS = 2000;
/** How long the built site may take to start. */
const START_S = 60;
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
// It reports the end of npm, and ends this process when a page blocks it.
const watch = new Worker(new URL("./watch.ts", import.meta.url));
// Nothing runs before it knows npm: an npm that ended earlier would leave the shell that it started, and nobody would stop.
await once(watch, "message");
watch.on("message", () => void stop("the program that started it has ended", 1));
setInterval(() => watch.postMessage("alive"), 1000).unref();
watch.unref();

const startedAt = new Date().toISOString();
await check("project", () => command("project", process.execPath, ["harness/project.ts"]));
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
let reached: Reached = { all: [], linked: null };
await check(
  "links",
  async () => {
    // The pages that are not for everybody are looked at as they are planned; the check "pages" also asks for them without this.
    if (await readPlanned(({ hasClosed }, expected) => hasClosed(expected))) {
      const { TRIAL } = await import("../src/structure/access.ts");
      process.env[TRIAL.variable] = TRIAL.value;
    }
    const { startSite } = await import("./site.ts");
    // Code of the site can run then and wait without end, for example for a database that does not answer.
    const late = sleep(START_S * 1000, undefined, { ref: false }).then(() => Promise.reject(new Error(`The built site did not start within ${START_S} s.`)));
    site = await Promise.race([startSite(), late]);
    pages = site.pages;
    reached = { all: pages, linked: null };
    if (pages.length === 0) throw new Error("The build has no page.");
    const { checkLinks } = await import("./links.ts");
    const links = await checkLinks(site, undefined, await readPlanned(({ startsOf }, expected) => startsOf(expected)));
    pages = links.pages;
    reached = { all: pages, linked: links.linked, onlyHidden: links.onlyHidden };
    // An address can hold a whole page. The end of the line, which says what is wrong, has to stay.
    const short = (address: string): string => (address.length > 200 ? `${address.slice(0, 200)}…` : address);
    const problems = links.problems.map(({ from, to, problem }) => `${short(from)}: ${short(to)} (${problem})`);
    return { passed: problems.length === 0, details: [...problems, ...links.external.map((url) => `Not opened: ${url}`)] };
  },
  ["build"],
);
/** What the check "pages" has seen, also when something is missing. */
let foundPages: FoundPages | null = null;
await check(
  "pages",
  async () => {
    if (!site) throw new Error("The built site did not start, so no page was asked for.");
    const { checkPlanned, closedIn, readExpected } = await import("./planned.ts");
    const expected = readExpected(readFileSync(METADATA, "utf8"));
    const { found, problems } = await checkPlanned(site.origin, expected, reached);
    foundPages = found;
    problems.push(...(await askClosed(closedIn(expected, found))));
    return { passed: problems.length === 0, details: problems };
  },
  ["build"],
);
await check(
  "responsive",
  () =>
    readPages(async (origin, built) => {
      const blocks = await readPlanned(({ blocksOf }, expected) => blocksOf(expected, built));
      return (await import("./responsive.ts")).checkPages(origin, built, true, blocks);
    }),
  ["build"],
);
await check("design", () => readPages(async (...built) => (await import("./design.ts")).checkDesign(...built, true)), ["build"]);

const status = results.every((result) => result.status === "passed") ? "passed" : "failed";
// `open` stays empty until the content of the site is a file of its own.
const result = { schemaVersion: 3, status, startedAt, node: process.version, checks: results, pages: foundPages, findings: readFindings(), tests: readTests(), open: null };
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
  const listed = details.slice(0, MAX_DETAILS).map(shorten);
  if (details.length > MAX_DETAILS) listed[MAX_DETAILS - 1] = `and ${details.length - MAX_DETAILS + 1} more`;
  report({ id, status: passed ? "passed" : "failed", durationMs, details: listed, ...(log === undefined ? {} : { log }) });
}

function shorten(line: string): string {
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line;
}

/** An answer from the list of the planned pages; undefined where that cannot be read, which the check "pages" reports. */
async function readPlanned<Answer>(ask: (planned: typeof Planned, expected: Expected) => Answer): Promise<Answer | undefined> {
  try {
    const planned = await import("./planned.ts");
    return ask(planned, planned.readExpected(readFileSync(METADATA, "utf8")));
  } catch {
    return undefined;
  }
}

/** Whether the pages that are not for everybody are closed on a server that has not been told to open them: a line for each mistake. */
async function askClosed(asked: readonly ClosedPage[]): Promise<string[]> {
  if (asked.length === 0) return [];
  writeFileSync(`${FOLDER}/closed.json`, `${JSON.stringify({ asked }, null, 2)}\n`);
  const { passed, details } = await command("closed", process.execPath, ["harness/closed.ts"]);
  const { problems } = readOwn<{ problems: string[] }>("closed.json");
  return passed && problems ? problems : ["Nobody can tell whether the pages that are not for everybody are closed:", ...details];
}

/** What the check "project" has written down, when it did not pass. */
function readFindings(): Finding[] {
  if (results.find(({ id }) => id === "project")?.status === "passed") return [];
  const { findings = [] } = readOwn<{ findings: Finding[] }>("project.json");
  return findings.slice(0, MAX_DETAILS).map(({ kind, message }) => ({ kind, message: shorten(message) }));
}

/** How many unit tests there are; null when Vitest has not written it down, for example because the script "test" runs something else, or the numbers cannot be true. */
function readTests(): { total: number; passed: number } | null {
  const { numTotalTests: total, numPassedTests: passed } = readOwn<{ numTotalTests: number; numPassedTests: number }>("tests.json");
  return isCount(total) && isCount(passed) && passed <= total ? { total, passed } : null;
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

/** A file that a check has left; empty when there is none, or it cannot be read. */
function readOwn<Content extends object>(file: string): Partial<Content> {
  try {
    return (JSON.parse(readFileSync(`${FOLDER}/${file}`, "utf8")) ?? {}) as Partial<Content>;
  } catch {
    return {};
  }
}

/** A check that opens the pages of the built site in a browser and returns a line for each problem. */
async function readPages(findProblems: (origin: string, pages: string[]) => Promise<string[]>): Promise<Outcome> {
  if (!site) throw new Error("The built site did not start, so no page was opened.");
  if (pages.length === 0) throw new Error("No page was found, so none was opened.");
  const problems = await findProblems(site.origin, pages);
  return { passed: problems.length === 0, details: problems };
}

function report(result: CheckResult): void {
  results.push(result);
  console.log(`${result.status.padEnd(8)}${result.id} (${result.durationMs} ms)`);
  if (result.status !== "passed") for (const line of result.details) console.log(`        ${line}`);
}

/** Runs a script of package.json. Not with "node --run": it ends with 0 when a signal has killed the shell, or the tool in its place. */
async function script(id: string): Promise<Outcome> {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
  const line = scripts[id];
  if (!line) throw new Error(`package.json has no script "${id}".`);
  return command(id, line, [], true);
}

/** Runs a program. The output goes to a log, whose end explains a failure. */
async function command(id: string, program: string, args: string[], shell = false): Promise<Outcome> {
  const log = `${FOLDER}/${id}.log`;
  const file = openSync(log, "w");
  const PATH = [resolve("node_modules/.bin"), process.env.PATH].join(delimiter);
  const child = spawn(program, args, { shell, stdio: ["ignore", file, file], detached: groups, env: { ...process.env, PATH, NO_COLOR: "1" } });
  running = child;
  const [code, signal] = (await once(child, "close")) as [number | null, NodeJS.Signals | null];
  await end(child);
  running = undefined;
  closeSync(file);
  if (code === 0) return { passed: true, details: [], log };
  const lines = stripVTControlCharacters(readFileSync(log, "utf8")).split(/\r?\n/).filter((line) => line.trim() !== "");
  const ending = code === null ? `It was ended by ${signal}` : `It ended with exit code ${code}`;
  return { passed: false, details: lines.length > 0 ? lines.slice(-MAX_DETAILS) : [`${ending} and printed nothing.`], log };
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
