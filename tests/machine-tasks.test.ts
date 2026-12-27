// `npm run task` (scripts/run-task.mjs, scripts/machine-tasks.mjs): which heavy task starts when, with how many cores.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { getPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const script = (name: string): string => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
const GIB = 1024 ** 3;
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 27, 12);

type Priority = "high" | "normal" | "low";
interface Task {
  id: string;
  pid: number;
  script: string;
  priority: Priority;
  since: number;
  coresWanted: number;
  memoryBytes: number;
  seconds: number | null;
  cores: number | null;
  child: number | null;
  startedAt: number | null;
  coresUsed: number;
  memoryUsed: number;
}
interface Run {
  cores: number;
  coresUsed: number;
  memoryPeak: number;
  seconds: number;
}
interface Machine {
  coresAllowed: number;
  coresOthers: number;
  freeBytes: number;
  keepBytes: number;
}
interface Tasks {
  SCRIPTS: Record<string, { cores: number; memoryBytes: number }>;
  estimate(script: string, runs: Run[], coresAllowed: number): Pick<Task, "coresWanted" | "memoryBytes" | "seconds">;
  place(tasks: Task[], machine: Machine, now: number): Map<string, number>;
  readTasks(folder: string, options?: { clean?: boolean }): Task[];
  writeTask(folder: string, task: Task): void;
  removeTask(folder: string, id: string): void;
  withLock(folder: string, work: () => void): boolean;
  readRuns(folder: string, call: string): Run[];
  saveRun(folder: string, call: string, run: Run): void;
  describeTasks(tasks: Task[], now: number): string[];
}
interface Process {
  pid: string;
  parent: string;
  memoryBytes: number;
  cores: number;
  seconds: number | null;
}
interface Runner {
  parseTask(args: string[]): { priority: Priority; script: string; args: string[] } | undefined;
  processList(output: string, used: Map<string, { seconds: number; ended: number }>): Process[];
  familyOf(processes: Process[], root: number): Process[];
  coresOf(root: number, before: Process[], after: Process[], seconds: number): number;
}
const { SCRIPTS, estimate, place, readTasks, writeTask, removeTask, withLock, readRuns, saveRun, describeTasks } = (await import(pathToFileURL(script("machine-tasks.mjs")).href)) as Tasks;
const { parseTask, processList, familyOf, coresOf } = (await import(pathToFileURL(script("run-task.mjs")).href)) as Runner;

const base = mkdtempSync(join(tmpdir(), "nexora-tasks-"));
let folder = "";
let count = 0;
beforeEach(() => {
  count += 1;
  folder = join(base, String(count), "notes");
  mkdirSync(folder, { recursive: true });
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

const waiting = (id: string, change: Partial<Task> = {}): Task => ({
  id,
  pid: process.pid,
  script: "test",
  priority: "normal",
  since: NOW - 1000,
  coresWanted: 4,
  memoryBytes: 2.5 * GIB,
  seconds: null,
  cores: null,
  child: null,
  startedAt: null,
  coresUsed: 0,
  memoryUsed: 0,
  ...change,
});
const running = (id: string, cores: number, change: Partial<Task> = {}): Task => waiting(id, { cores, startedAt: NOW - 500, ...change });
const idle: Machine = { coresAllowed: 4, coresOthers: 0, freeBytes: 13 * GIB, keepBytes: GIB };
const placed = (tasks: Task[], change: Partial<Machine> = {}): Record<string, number> => Object.fromEntries(place(tasks, { ...idle, ...change }, NOW));

describe("who starts, and with how many cores", () => {
  it.each<[string, Task[], Partial<Machine>, Record<string, number>]>([
    ["a task alone gets all it can use", [waiting("a")], {}, { a: 4 }],
    ["and no more than that", [waiting("a", { coresWanted: 2 })], {}, { a: 2 }],
    ["what other programs use is left to them", [waiting("a")], { coresOthers: 1.6 }, { a: 2 }],
    ["but one core is always there", [waiting("a")], { coresOthers: 4 }, { a: 1 }],
    ["also where the session may use less than one", [waiting("a")], { coresAllowed: 0.5 }, { a: 1 }],
    ["tasks of one priority share evenly", [waiting("a"), waiting("b")], {}, { a: 2, b: 2 }],
    ["and what one cannot use goes to the other", [waiting("a"), waiting("b", { coresWanted: 1 })], {}, { a: 3, b: 1 }],
    ["the one that has waited longer gets the odd core", [waiting("a", { coresWanted: 2 }), waiting("b", { coresWanted: 2, since: NOW - 2000 })], { coresAllowed: 3 }, { a: 1, b: 2 }],
    ["more tasks than cores: the last ones wait", ["a", "b", "c", "d", "e"].map((id, index) => waiting(id, { since: NOW - 5000 + index })), {}, { a: 1, b: 1, c: 1, d: 1 }],
    ["the higher priority first, and the lower one gets what is left", [waiting("low", { priority: "low", since: NOW - 9000 }), waiting("high", { priority: "high", coresWanted: 3 })], {}, { high: 3, low: 1 }],
    ["or nothing", [waiting("normal"), waiting("high", { priority: "high" })], {}, { high: 4 }],
    ["a higher priority does not wait for the cores of a lower one", [running("low", 4, { priority: "low" }), waiting("high", { priority: "high" })], {}, { high: 4 }],
    ["the same priority does", [running("a", 4), waiting("b")], {}, {}],
    ["and takes what the other left", [running("a", 3), waiting("b")], {}, { b: 1 }],
    ["a lower one waits for a higher one", [running("high", 4, { priority: "high" }), waiting("low", { priority: "low" })], {}, {}],
    ["with little memory a task gets fewer cores", [waiting("a")], { freeBytes: 2.6 * GIB }, { a: 2 }],
    ["memory that a running task will still take is not free", [running("a", 1, { coresWanted: 1, memoryBytes: 4 * GIB, memoryUsed: GIB }), waiting("b")], { freeBytes: 5.6 * GIB }, { b: 2 }],
    ["no priority helps where the memory is short", [running("low", 4, { priority: "low", memoryUsed: 2.5 * GIB }), waiting("high", { priority: "high" })], { freeBytes: 1.5 * GIB }, {}],
    ["and nobody overtakes a task that waits for it", [running("a", 1, { memoryUsed: 3 * GIB }), waiting("large", { memoryBytes: 20 * GIB, since: NOW - 2000 }), waiting("small", { memoryBytes: GIB / 10 })], { freeBytes: 3 * GIB }, {}],
    ["nor does a lower one", [running("a", 1, { memoryUsed: 3 * GIB }), waiting("large", { memoryBytes: 20 * GIB }), waiting("small", { priority: "low", memoryBytes: GIB / 10 })], { freeBytes: 3 * GIB }, {}],
    ["a task that finds too little memory waits for a while", [waiting("a", { since: NOW - 4 * MINUTE })], { freeBytes: GIB }, {}],
    ["and then starts, when no other one runs that could make room", [waiting("a", { since: NOW - 6 * MINUTE })], { freeBytes: GIB }, { a: 1 }],
    ["otherwise it waits on", [running("b", 1), waiting("a", { since: NOW - 6 * MINUTE })], { freeBytes: GIB }, {}],
    ["who has waited long starts before a higher priority, but takes nothing from it", [waiting("low", { priority: "low", since: NOW - 11 * MINUTE, coresWanted: 1 }), waiting("normal")], {}, { low: 1, normal: 4 }],
    ["and in the end before the highest", [waiting("low", { priority: "low", since: NOW - 21 * MINUTE }), waiting("high", { priority: "high", since: NOW - 15 * MINUTE })], { freeBytes: 2.1 * GIB }, { low: 1 }],
    ["also before one that has waited long, too", [waiting("low", { priority: "low", since: NOW - 300 * MINUTE }), waiting("normal", { since: NOW - 40 * MINUTE })], { freeBytes: 2.1 * GIB }, { low: 1 }],
    ["but it does not get the cores of its equals", [running("a", 4), waiting("b", { since: NOW - 60 * MINUTE })], {}, {}],
    ["nor those of the more important ones", [running("high", 4, { priority: "high" }), waiting("low", { priority: "low", since: NOW - 60 * MINUTE })], {}, {}],
    ["and does not hold up a more important one, for which there are cores", [running("a", 4), waiting("b", { since: NOW - 60 * MINUTE }), waiting("high", { priority: "high" })], {}, { high: 4 }],
    ["a task that runs does not become more important with time", [running("low", 4, { priority: "low", since: NOW - 60 * MINUTE }), waiting("normal")], {}, { normal: 4 }],
    ["a task that takes more memory than expected gives none away", [running("a", 1, { coresWanted: 1, memoryBytes: GIB, memoryUsed: 6 * GIB }), waiting("b")], { freeBytes: 2.6 * GIB }, { b: 2 }],
    ["nobody waits", [running("a", 4)], {}, {}],
  ])("%s", (_, tasks, machine, expected) => {
    expect(placed(tasks, machine)).toEqual(expected);
  });

  it("does not depend on the order in which the notes are read", () => {
    const tasks = [waiting("a", { priority: "low" }), waiting("b"), waiting("c", { coresWanted: 1 }), running("d", 1), waiting("e", { priority: "high", coresWanted: 1 })];
    expect(placed(tasks)).toEqual({ b: 1, c: 1, e: 1 });
    expect(placed([...tasks].reverse())).toEqual(placed(tasks));
  });
});

describe("what a task is expected to use", () => {
  it("is the number of the script before its first run, within what the session may use", () => {
    expect(estimate("test", [], 4)).toEqual({ coresWanted: 4, memoryBytes: 3 * GIB, seconds: null });
    expect(estimate("check:policy", [], 4).coresWanted).toBe(1);
    expect(estimate("test", [], 1.5).coresWanted).toBe(2);
    expect(estimate("test", [], 0.5).coresWanted).toBe(1);
  });

  it("then comes from the last runs", () => {
    // It never used more than 1.4 cores of its 4: it wants 2.
    const light: Run[] = [{ cores: 4, coresUsed: 1.4, memoryPeak: GIB, seconds: 60 }, { cores: 4, coresUsed: 0.9, memoryPeak: GIB / 2, seconds: 100 }];
    expect(estimate("test", light, 4)).toEqual({ coresWanted: 2, memoryBytes: Math.round(1.1 * GIB), seconds: 80 });
    // One run that filled its cores is enough to want all of them, and one that used a good half of them is not.
    expect(estimate("test", [...light, { cores: 2, coresUsed: 1.7, memoryPeak: GIB / 2, seconds: 80 }], 4).coresWanted).toBe(4);
    expect(estimate("test", [{ cores: 4, coresUsed: 2.4, memoryPeak: GIB, seconds: 60 }], 4).coresWanted).toBe(3);
    // It used all it was given, so it may use more, and will take more memory with it.
    expect(estimate("test", [{ cores: 1, coresUsed: 0.9, memoryPeak: GIB, seconds: 60 }], 4)).toEqual({ coresWanted: 4, memoryBytes: Math.round(1.1 * 2.5 * GIB), seconds: 60 });
  });

  it("counts a script with all that it has started", () => {
    const output = ["  10     1  1024  5.0", "  11    10  2048 50,0", "  12    11  4096 10.0", "  13     1  9999 99.0", "   1     0   100  0.0", "PID PPID RSS %CPU", ""].join("\n");
    const list = processList(output, new Map());
    expect(familyOf(list, 10).map(({ pid }) => pid)).toEqual(["10", "11", "12"]);
    expect(familyOf(list, 11)).toEqual([
      { pid: "11", parent: "10", memoryBytes: 2048 * 1024, cores: 0.5, seconds: null },
      { pid: "12", parent: "11", memoryBytes: 4096 * 1024, cores: 0.1, seconds: null },
    ]);
    expect(familyOf(list, 99)).toEqual([]);
    // A system that does not say more than ps.
    expect(coresOf(10, list, list, 5)).toBeCloseTo(0.65);
    expect(coresOf(99, list, list, 5)).toBe(0);
  });

  it("counts programs that began and ended between two looks", () => {
    const at = (output: string, seconds: Record<string, [seconds: number, ended: number]>): Process[] =>
      processList(output, new Map(Object.entries(seconds).map(([pid, [own, ended]]) => [pid, { seconds: own, ended }])));
    const before = at("10 1 1 0\n11 10 1 0\n20 1 1 0", { 10: [1, 2], 11: [3, 0], 20: [50, 50] });
    // 11 has ended with 4 seconds, and others that nobody has seen used 5. 20 belongs to somebody else.
    const after = at("10 1 1 0\n12 10 1 0\n20 1 1 0", { 10: [1, 11], 12: [2, 0], 20: [90, 50] });
    expect(coresOf(10, before, after, 4)).toBe(2);
    // The first look, and one after a program with all its time has left the family.
    expect(coresOf(10, [], before, 3)).toBe(2);
    expect(coresOf(10, after, before, 4)).toBe(0);
  });
});

describe("the notes", () => {
  it("are read by every task, and removed by the one they are about", () => {
    writeTask(folder, waiting("a"));
    writeTask(folder, running("b", 2));
    expect(readTasks(folder).map(({ id, cores }) => [id, cores]).sort()).toEqual([["a", null], ["b", 2]]);
    removeTask(folder, "a");
    removeTask(folder, "a");
    expect(readTasks(folder).map(({ id }) => id)).toEqual(["b"]);
    expect(readTasks(join(folder, "missing"))).toEqual([]);
  });

  it("count no longer when their task has ended without a word, or cannot be read", () => {
    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    writeTask(folder, waiting("gone", { pid: gone }));
    writeFileSync(join(folder, "silent.task.json"), JSON.stringify({ ...waiting("silent"), seen: Date.now() - 2 * MINUTE }));
    writeFileSync(join(folder, "half.task.json"), '{"id":"half"');
    writeFileSync(join(folder, "strange.task.json"), JSON.stringify({ ...waiting("strange"), script: "constructor", seen: Date.now() }));
    writeFileSync(join(folder, "other.task.json"), JSON.stringify({ ...waiting("../../elsewhere"), seen: Date.now() }));
    writeTask(folder, waiting("here"));
    expect(readTasks(folder).map(({ id }) => id)).toEqual(["here"]);
    // To look at them changes nothing.
    expect(readdirSync(folder)).toHaveLength(6);
    readTasks(folder, { clean: true });
    expect(readdirSync(folder)).toEqual(["here.task.json"]);
  });

  it("count for a task of another user, too", () => {
    writeTask(folder, waiting("root"));
    const kill = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("not permitted"), { code: "EPERM" });
    });
    try {
      expect(readTasks(folder).map(({ id }) => id)).toEqual(["root"]);
    } finally {
      kill.mockRestore();
    }
  });

  it("are changed by one task at a time", () => {
    let inner: boolean | undefined;
    expect(withLock(folder, () => (inner = withLock(folder, () => undefined)))).toBe(true);
    expect(inner).toBe(false);
    // Free again, also after an error.
    expect(() => withLock(folder, () => { throw new Error("broken"); })).toThrow("broken");
    expect(withLock(folder, () => undefined)).toBe(true);
    // The owner of this one was ended in the middle.
    mkdirSync(join(folder, "lock"));
    expect(withLock(folder, () => undefined)).toBe(false);
    utimesSync(join(folder, "lock"), new Date(NOW - 9 * MINUTE), new Date(Date.now() - 9 * MINUTE));
    expect(withLock(folder, () => undefined)).toBe(false);
    expect(withLock(folder, () => undefined)).toBe(true);
  });

  it("keep the last five runs of each call", () => {
    const run = (seconds: number): Run => ({ cores: 4, coresUsed: 2, memoryPeak: GIB, seconds });
    for (const seconds of [1, 2, 3, 4, 5, 6]) saveRun(folder, "test", run(seconds));
    saveRun(folder, "lint", run(9));
    expect(readRuns(folder, "test").map(({ seconds }) => seconds)).toEqual([2, 3, 4, 5, 6]);
    expect(readRuns(folder, "lint")).toEqual([run(9)]);
    expect(readRuns(folder, "build")).toEqual([]);
    writeFileSync(join(folder, "runs.json"), "broken");
    expect(readRuns(folder, "test")).toEqual([]);
    saveRun(folder, "test", run(7));
    expect(readRuns(folder, "test")).toEqual([run(7)]);
  });

  it("are told in words, the running and the important first", () => {
    const tasks = [
      waiting("w", { priority: "high", since: NOW - 30_000 }),
      running("l", 1, { script: "lint", priority: "low", startedAt: NOW - 5000, coresUsed: 0.96, memoryUsed: GIB / 2 }),
      running("t", 3, { startedAt: NOW - 2 * MINUTE, seconds: 240, coresUsed: 2.5, memoryUsed: 2 * GIB }),
    ];
    expect(describeTasks(tasks, NOW)).toEqual([
      "  test (normal) runs for 2 min, usually 4 min; 3 cores given, 2.5 and 2.0 GiB used",
      "  lint (low) runs for 5 s; 1 core given, 1.0 and 0.5 GiB used",
      "  test (high) waits for 30 s",
    ]);
  });
});

describe("the command", () => {
  it.each<[string[], ReturnType<typeof parseTask>]>([
    [["test"], { priority: "normal", script: "test", args: [] }],
    [["--priority", "high", "test", "tests/a.test.ts", "--priority", "x"], { priority: "high", script: "test", args: ["tests/a.test.ts", "--priority", "x"] }],
    [["--priority", "urgent", "test"], undefined],
    [["--priority", "toString", "test"], undefined],
    [["--priority"], undefined],
    [[], undefined],
    // Only the heavy scripts: whatever the guard hook refuses is not to be had this way.
    [["merge-pr", "1"], undefined],
    [["git", "push"], undefined],
    [["constructor"], undefined],
  ])("understands %j", (args, asked) => {
    expect(parseTask(args)).toEqual(asked);
  });

  it("knows scripts that this repository has", () => {
    const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    expect(Object.keys(scripts)).toEqual(expect.arrayContaining(Object.keys(SCRIPTS)));
  });

  /** A repository whose scripts do what a test needs. */
  const project = (scripts: Record<string, string>): string => {
    const home = join(base, String(count), "project");
    mkdirSync(home);
    for (const [name, code] of Object.entries(scripts)) writeFileSync(join(home, `${name}.mjs`), code);
    writeFileSync(join(home, "package.json"), JSON.stringify({ scripts: Object.fromEntries(Object.keys(scripts).map((name) => [name, `node ${name}.mjs`])) }));
    return home;
  };
  const environment = (): NodeJS.ProcessEnv => {
    const env: NodeJS.ProcessEnv = { ...process.env, NEXORA_TASKS_FOLDER: folder };
    delete env["VITEST_MAX_WORKERS"];
    delete env["npm_lifecycle_event"];
    return env;
  };
  /** So a script starts also on a machine that has little memory left at the moment. */
  const small = (...call: string[]): void => saveRun(folder, JSON.stringify(call), { cores: 1, coresUsed: 0.5, memoryPeak: 1024, seconds: 1 });
  const notes = (): string[] => readdirSync(folder).filter((name) => name !== "runs.json");
  const started: ChildProcess[] = [];
  afterEach(() => {
    for (const child of started.splice(0)) child.kill();
  });
  const start = (home: string, args: string[], env = environment()) => {
    const child = spawn(process.execPath, [script("run-task.mjs"), ...args], { cwd: home, env, stdio: ["ignore", "pipe", "pipe"] });
    started.push(child);
    const texts = { out: "", err: "" };
    child.stdout.setEncoding("utf8").on("data", (text: string) => (texts.out += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (texts.err += text));
    const ended = new Promise<number | null>((resolve) => child.on("close", resolve));
    return { child, texts, ended };
  };
  const until = async (found: () => boolean): Promise<void> => {
    while (!found()) await new Promise((resolve) => setTimeout(resolve, 50));
  };

  it("runs a script with its share, its priority and its arguments, and ends as the script does", async () => {
    const home = project({
      lint: 'import { getPriority } from "node:os"; import { setTimeout as delay } from "node:timers/promises"; await delay(1500); import { readFileSync, existsSync } from "node:fs"; const group = "/proc/self/autogroup"; console.log(JSON.stringify({ workers: process.env.VITEST_MAX_WORKERS, nice: getPriority(), group: existsSync(group) ? readFileSync(group, "utf8").trim() : "", args: process.argv.slice(2) })); process.exitCode = 3;',
    });
    small("lint", "--fix", "a b");
    const { ended, texts } = start(home, ["--priority", "low", "lint", "--fix", "a b"]);
    expect(await ended).toBe(3);
    const told = JSON.parse(texts.out.split("\n").find((line) => line.startsWith("{")) ?? "{}") as { workers: string; nice: number; group: string; args: string[] };
    expect(Number(told.workers)).toBeGreaterThanOrEqual(1);
    expect(told.args).toEqual(["--fix", "a b"]);
    if (process.platform !== "win32") expect(told.nice).toBe(Math.max(10, getPriority()));
    // Where Linux shares the processor between sessions first, the session of the script has the priority.
    if (told.group !== "") expect(told.group).toMatch(/ nice 10$/);
    expect(texts.err).toMatch(/^task: lint starts with \d+ cores? of [\d.]+, priority low$/m);
    // It leaves nothing behind, and a run that failed teaches nothing.
    expect(notes()).toEqual([]);
    expect(readRuns(folder, '["lint","--fix","a b"]')).toHaveLength(1);
  }, 60_000);

  it("lets the more important task go first, and learns from a run", async () => {
    small("test", "low");
    small("test", "high");
    const home = project({
      test: 'import { appendFileSync } from "node:fs"; appendFileSync("order", process.argv[2] + " "); setTimeout(() => {}, 3000);',
    });
    // The note of a task that has all cores of any machine, so that the test does not depend on how busy this one is.
    const all = running("all", 1e6, { priority: "high" });
    writeTask(folder, all);
    const alive = setInterval(() => writeTask(folder, all), 5000);
    const low = start(home, ["--priority", "low", "test", "low"]);
    await until(() => low.texts.err.includes("waits for its turn, priority low; 1 other task"));
    const high = start(home, ["--priority", "high", "test", "high"]);
    await until(() => high.texts.err.includes("waits for its turn, priority high; 2 other tasks"));
    expect(existsSync(join(home, "order"))).toBe(false);
    clearInterval(alive);
    removeTask(folder, "all");
    expect(await Promise.all([low.ended, high.ended])).toEqual([0, 0]);
    expect(readFileSync(join(home, "order"), "utf8")).toBe("high low ");
    if (process.platform !== "win32") expect(readRuns(folder, '["test","high"]')).toHaveLength(2);
  }, 120_000);

  const isAlive = (pid: number): boolean => {
    // An ended process may keep its number until its parent has looked.
    if (process.platform === "linux") return existsSync(`/proc/${pid}/stat`) && readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").at(-1)?.startsWith("Z") !== true;
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  const PARENT = 'import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs"; const child = spawn(process.execPath, ["child.mjs"], { stdio: "inherit" }); writeFileSync("pid", String(child.pid)); setInterval(() => {}, 1000);';

  it.runIf(process.platform !== "win32")("gives a script time to clean up when it is ended, and then leaves nothing of it", async () => {
    small("build");
    const home = project({ build: PARENT });
    // The child needs longer than npm and its parent, which end at once.
    writeFileSync(join(home, "child.mjs"), 'import { writeFileSync } from "node:fs"; process.on("SIGINT", () => setTimeout(() => { writeFileSync("cleaned", ""); process.exit(); }, 1500)); setInterval(() => {}, 1000); console.log("runs");');
    const { child, ended, texts } = start(home, ["build"]);
    await until(() => texts.out.includes("runs"));
    // One Ctrl+C can come from the terminal and from npm.
    child.kill("SIGINT");
    await new Promise((resolve) => setTimeout(resolve, 20));
    child.kill("SIGINT");
    expect(await ended).toBe(130);
    expect(existsSync(join(home, "cleaned"))).toBe(true);
    expect(isAlive(Number(readFileSync(join(home, "pid"), "utf8")))).toBe(false);
    expect(notes()).toEqual([]);
  }, 60_000);

  it.runIf(process.platform !== "win32")("ends a script that does not listen, when it is asked again", async () => {
    small("build");
    const home = project({ build: PARENT });
    writeFileSync(join(home, "child.mjs"), 'for (const signal of ["SIGINT", "SIGTERM", "SIGQUIT"]) process.on(signal, () => {}); setInterval(() => {}, 1000); console.log("runs");');
    const { child, ended, texts } = start(home, ["build"]);
    await until(() => texts.out.includes("runs"));
    const pid = Number(readFileSync(join(home, "pid"), "utf8"));
    child.kill("SIGQUIT");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(isAlive(pid)).toBe(true);
    child.kill("SIGQUIT");
    expect(await ended).toBe(131);
    await until(() => !isAlive(pid));
  }, 60_000);

  it.runIf(process.platform !== "win32")("does not start a script for which nobody waits any more", async () => {
    small("build");
    const home = project({ build: "" });
    const all = running("all", 1e6, { priority: "high" });
    writeTask(folder, all);
    // npm starts the command through a shell. That one is ended here, as npm does it, and tells the command nothing.
    const env = { ...environment(), npm_lifecycle_event: "task" };
    const shell = spawn("sh", ["-c", '"$0" "$1" build; true', process.execPath, script("run-task.mjs")], { cwd: home, env, stdio: ["ignore", "ignore", "pipe"] });
    started.push(shell);
    let errors = "";
    shell.stderr.setEncoding("utf8").on("data", (text: string) => (errors += text));
    await until(() => errors.includes("waits for its turn"));
    shell.kill();
    await until(() => notes().join() === "all.task.json");
    expect(errors).not.toContain("starts");
  }, 60_000);

  it("runs a script, and tells how it ended, also where the notes cannot be kept", async () => {
    const home = project({ lint: 'console.log("ran");' });
    writeFileSync(join(home, "file"), "");
    const { ended, texts } = start(home, ["lint"], { ...environment(), NEXORA_TASKS_FOLDER: join(home, "file", "notes") });
    expect(await ended).toBe(0);
    expect(texts.out).toContain("ran");
    expect(texts.err).toContain("the notes cannot be kept");
    expect(texts.err).toContain("lint starts without looking at other tasks");
  }, 60_000);

  it("does not change how a script ends when the notes are lost while it runs", async () => {
    small("lint");
    const home = project({ lint: 'console.log("runs"); setTimeout(() => console.log("done"), 3000);' });
    const { ended, texts } = start(home, ["lint"]);
    await until(() => texts.out.includes("runs"));
    // Neither a note nor the runs can be written from now on.
    rmSync(folder, { recursive: true });
    writeFileSync(folder, "");
    expect(await ended).toBe(0);
    expect(texts.out).toContain("done");
    expect(texts.err.match(/the notes cannot be kept/g)).toHaveLength(1);
  }, 60_000);

  it("explains itself when it is not understood", () => {
    const { status, stderr } = spawnSync(process.execPath, [script("run-task.mjs"), "merge-pr", "1"], { encoding: "utf8", env: environment() });
    expect({ status, stderr: stderr.split("\n")[0] }).toEqual({ status: 2, stderr: "Usage: npm run task -- [--priority high|normal|low] <script> [<arguments>]" });
  }, 60_000);
});
