/** Isolated projects, with runs in real processes: two at once, one that is terminated, one that is killed (ADR-0006). */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO = fileURLToPath(new URL("../", import.meta.url));
let base = "";
let root = "";
let temporary = "";
/** What a test has started, to be ended also when it fails. */
const started: ChildProcess[] = [];
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-processes-")));
  root = join(base, "projects");
  temporary = join(base, "t");
  for (const folder of [root, temporary]) mkdirSync(folder);
});
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
  if (existsSync(join(root, "pids"))) for (const pid of programs().filter(alive)) process.kill(pid, "SIGKILL");
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** Starts a run; its temporary files go to a folder of the test. */
function start(slug: string, mode: "race" | "hang") {
  const child = spawn(process.execPath, ["--import", "tsx", "tests/project-worker.ts", root, slug, mode], {
    cwd: REPO,
    env: { ...process.env, TMPDIR: temporary },
    stdio: ["ignore", "pipe", "inherit"],
  });
  started.push(child);
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  return { child, done: new Promise<{ code: number | null; output: string }>((ended) => child.on("close", (code) => ended({ code, output }))) };
}
async function until(what: string, holds: () => boolean): Promise<void> {
  for (let i = 0; i < 9000; i += 1) {
    if (holds()) return;
    await delay(10);
  }
  throw new Error(`waited in vain for ${what}`);
}
/** False for a zombie, too: it is dead, only nobody has asked for its exit code. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return !/^State:\s+[ZX]/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch {
    return !existsSync("/proc/self");
  }
}
/** The program of a run that hangs, and the one that this started. */
const programs = (): number[] => readFileSync(join(root, "pids"), "utf8").trim().split(" ").map(Number);
/** Starts a run that hangs. */
async function hanging() {
  const run = start("acme", "hang");
  await until("the program of the run", () => existsSync(join(root, "pids")));
  const pids = programs();
  expect(pids.map(alive)).toEqual([true, true]);
  return { ...run, pids };
}
const runs = (): string[] => readdirSync(join(root, ".nexora/tmp"));

describe("runs in processes of their own", { timeout: 120_000 }, () => {
  it("of four runs of one slug that finish together, exactly one makes the project", async () => {
    const all = [1, 2, 3, 4].map(() => start("acme", "race"));
    await until("four runs that are ready", () => readdirSync(root).filter((name) => name.startsWith("ready-")).length === 4);
    writeFileSync(join(root, "go"), "");
    const results = await Promise.all(all.map(({ done }) => done));
    const outcomes = results.map(({ output }) => /^made|^refused \w+/.exec(output)?.[0] ?? output).sort();
    expect(outcomes).toEqual(["made", "refused PROJECT_EXISTS", "refused PROJECT_EXISTS", "refused PROJECT_EXISTS"]);
    // Whole, and from one run.
    expect(readdirSync(join(root, "acme")).sort()).toEqual(["nexora.project.json", "owner.txt"]);
    const winner = results.findIndex(({ output }) => output.startsWith("made"));
    expect(readFileSync(join(root, "acme/owner.txt"), "utf8")).toBe(String(all[winner]?.child.pid));
    expect(runs()).toEqual([]);
    expect(readdirSync(temporary).filter((name) => name.startsWith("nx-"))).toEqual([]);
  });

  // SIGHUP: the terminal was closed.
  it.each(["SIGTERM", "SIGHUP"] as const)("a run that is ended by %s ends its programs, also deaf ones, and removes everything", async (signal) => {
    const { child, done, pids } = await hanging();
    child.kill(signal);
    expect(await done).toMatchObject({ code: 1, output: expect.stringMatching(/^refused STOPPED: .*it was stopped/) as string });
    expect(readFileSync(join(root, "reason"), "utf8")).toBe("stopped");
    await until("the end of its programs", () => !pids.some(alive));
    expect(existsSync(join(root, "acme"))).toBe(false);
    expect(runs()).toEqual([]);
    expect(readdirSync(temporary).filter((name) => name.startsWith("nx-"))).toEqual([]);
  });

  it("a signal that comes twice within a moment, as npm and tsx pass one on, stops a run like one", async () => {
    const { child, done } = await hanging();
    child.kill("SIGINT");
    await delay(100);
    child.kill("SIGINT");
    expect(await done).toMatchObject({ code: 1, output: expect.stringMatching(/^refused STOPPED/) as string });
    expect(runs()).toEqual([]);
  });

  it("a second Ctrl-C ends a run at once, without the clean-up", async () => {
    const { child, done } = await hanging();
    child.kill("SIGINT");
    await delay(1300);
    child.kill("SIGINT");
    expect(await done).toEqual({ code: null, output: "" });
    expect(child.signalCode).toBe("SIGINT");
    expect(runs()).toHaveLength(1);
  });

  it("a run that was killed is no obstacle: the next run removes what it left, in both places", async () => {
    const { child, done, pids } = await hanging();
    child.kill("SIGKILL");
    await done;
    // Its programs outlive a kill that nothing can catch: ended here by the test that started them.
    for (const pid of pids) if (alive(pid)) process.kill(pid, "SIGKILL");
    const left = runs();
    expect(left).toHaveLength(1);
    expect(existsSync(join(temporary, `nx-${left[0]}`))).toBe(true);
    expect(existsSync(join(root, "acme"))).toBe(false);
    writeFileSync(join(root, "go"), "");
    expect((await start("acme", "race").done).output).toMatch(/^made /);
    expect(runs()).toEqual([]);
    expect(readdirSync(temporary).filter((name) => name.startsWith("nx-"))).toEqual([]);
  });
});
