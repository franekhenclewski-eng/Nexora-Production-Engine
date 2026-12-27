// `npm run task` (scripts/run-task.mjs, scripts/machine-tasks.mjs): which heavy task starts when, with how many cores.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { chainTo, coresOf, coresOfOthers, describeTasks, dropLock, estimate, familyOf, GIB, isWhole, type Machine, membersOf, NOW, parseTask, place, type Process, processList, readRuns, readTasks, removeTask, type Run, running, runOf, saveRun, SCRIPTS, type Task, waiting, windowsProcessList, withLock, writeTask } from "./machine-task-modules.js";

const MINUTE = 60_000;

const base = mkdtempSync(join(tmpdir(), "nexora-tasks-"));
let folder = "";
let count = 0;
beforeEach(() => {
  count += 1;
  folder = join(base, String(count), "notes");
  mkdirSync(folder, { recursive: true });
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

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

it("names the tasks in their order", () => {
  const tasks = [waiting("normal"), waiting("low", { priority: "low", since: NOW - 60 * MINUTE }), waiting("high", { priority: "high", since: NOW - MINUTE })];
  expect([...place(tasks, { coresAllowed: 4, coresOthers: 0, freeBytes: 64 * GIB, keepBytes: 0 }, NOW).keys()].slice(0, 2)).toEqual(["low", "high"]);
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

  it("does not fall from run to run when a script leaves a part of each core free", () => {
    for (const [most, busy] of [[4, 0.35], [8, 0.6], [8, 0.75], [16, 0.7]] as const) {
      const runs: Run[] = [];
      const given = Array.from({ length: 20 }, () => {
        const { coresWanted } = estimate("test", runs.slice(-5), most);
        runs.push({ cores: coresWanted, coresUsed: busy * coresWanted, memoryPeak: GIB, seconds: 60 });
        return coresWanted;
      });
      expect(given.slice(1)).toEqual(given.slice(1).map(() => given[1]));
    }
  });

  it("goes by the highest numbers of a run, and by its average where that is higher", () => {
    const samples = [{ cores: 0.2, memoryBytes: 10 }, { cores: 3, memoryBytes: 70 }, { cores: 1, memoryBytes: 20 }];
    expect(runOf(4, samples, 1.5, 60)).toEqual({ cores: 4, coresUsed: 3, memoryPeak: 70, seconds: 60 });
    // What began and ended between two looks is in the average only.
    expect(runOf(4, samples, 3.5, 60).coresUsed).toBe(3.5);
  });
});

describe("the processes", () => {
  /** Lines of ps: number, parent, group, KiB, share of a core and name. The state is that of a living process unless given. */
  const at = (lines: string[], seconds: Record<string, [seconds: number, ended: number]> = {}): Process[] =>
    processList(lines.map((line) => line.replace(/^(\s*\d+\s+\d+\s+\d+)\s+(?=\d)/, "$1 Ss ")).join("\n"), new Map(Object.entries(seconds).map(([pid, [own, ended]]) => [pid, { seconds: own, ended, session: "10" }])));

  it("are counted for a script with all that it has started", () => {
    const list = at(["  10     1  10  1024  5.0 npm run test", "  11    10  10 2048 50,0 sh", "  12    11  12 4096 10.0 /a b/node", "  13     1  13 9999 99.0 x", "   1     0   1  100  0.0 init", "PID PPID PGID RSS %CPU COMMAND", ""]);
    expect(familyOf(list, 10).map(({ pid }) => pid)).toEqual(["10", "11", "12"]);
    expect(familyOf(list, 11)).toEqual([
      { pid: "11", parent: "10", group: "10", session: null, began: null, dead: false, name: "sh", memoryBytes: 2048 * 1024, cores: 0.5, seconds: null, ended: null },
      { pid: "12", parent: "11", group: "12", session: null, began: null, dead: false, name: "/a b/node", memoryBytes: 4096 * 1024, cores: 0.1, seconds: null, ended: null },
    ]);
    expect(familyOf(list, 99)).toEqual([]);
    // A system that does not say more than ps.
    expect(coresOf(10, list, list, 5)).toBeCloseTo(0.65);
    expect(coresOf(99, list, list, 5)).toBe(0);
  });

  it("are counted, too, when they began and ended between two looks", () => {
    const before = at(["10 1 10 1 0 a", "11 10 10 1 0 a", "20 1 20 1 0 a"], { 10: [1, 2], 11: [3, 0], 20: [50, 50] });
    // 11 has ended with 4 seconds, and others that nobody has seen used 5. 20 belongs to somebody else.
    const after = at(["10 1 10 1 0 a", "12 10 10 1 0 a", "20 1 20 1 0 a"], { 10: [1, 11], 12: [2, 0], 20: [90, 50] });
    expect(coresOf(10, before, after, 4)).toBe(2);
    // The first look, and one after a program with all its time has left the family.
    expect(coresOf(10, [], before, 3)).toBe(2);
    expect(coresOf(10, after, before, 4)).toBe(0);
  });

  it("of tasks are no other programs, whatever the priority of the task", () => {
    const [before, after] = [at(["10 1 10 1 0 a"], { 10: [0, 0] }), at(["10 1 10 1 0 a"], { 10: [8, 0] })];
    const tasks = [running("low", 4, { priority: "low", child: 10 }), waiting("high", { priority: "high" })];
    expect(coresOfOthers(1, 4, tasks, before, after, 2)).toBe(0);
    expect(coresOfOthers(0.75, 8, tasks, before, after, 2)).toBe(2);
    expect(coresOfOthers(null, 4, tasks, before, after, 2)).toBe(0);
    expect(coresOfOthers(0.5, 4, [], before, after, 2)).toBe(2);
  });

  it("are read from what Windows says", () => {
    const row = (ProcessId: number, ParentProcessId: number, Name: string, seconds: number, Began: number | null = ProcessId): object => ({ ProcessId, ParentProcessId, WorkingSetSize: 1024, KernelModeTime: 0, UserModeTime: seconds * 1e7, Name, Began });
    const before = windowsProcessList(JSON.stringify([row(10, 4, "node.exe", 1), row(11, 10, "cmd.exe", 7)]));
    const after = windowsProcessList(JSON.stringify([row(10, 4, "node.exe", 2), row(12, 10, "node.exe", 3)]));
    expect(before[1]).toEqual({ pid: "11", parent: "10", group: null, session: null, began: 11, dead: false, name: "cmd.exe", memoryBytes: 1024, cores: 0, seconds: 7, ended: null });
    // The seconds of 11 are gone with it.
    expect(coresOf(10, before, after, 2)).toBe(2);
    expect(windowsProcessList("")).toEqual([]);
    // 12 has ended, and its number belongs to another program by now.
    const later = windowsProcessList(JSON.stringify([row(11, 10, "cmd.exe", 7), row(12, 10, "other.exe", 1, 50)]));
    expect(membersOf(later, null, [...before, ...after]).map(({ pid }) => pid)).toEqual(["11"]);
    // The desktop names a parent that ended long ago, whose number the script has now. It is no part of the script.
    const desktop = windowsProcessList(JSON.stringify([row(10, 4, "node.exe", 1, 100), row(20, 10, "explorer.exe", 1, 30), row(21, 20, "editor.exe", 1, 120), row(4, 10, "System", 1, null), row(11, 10, "cmd.exe", 1, 101)]));
    expect(membersOf(desktop, 10, []).map(({ pid }) => pid)).toEqual(["10", "11"]);
  });

  it("belong to a script also after their parent has ended", () => {
    const earlier = at(["10 1 10 1 0 npm", "11 10 11 1 0 node", "20 1 20 1 0 x"]).slice(0, 2);
    expect(membersOf(at(["11 1 11 1 0 node", "12 1 11 1 0 new", "20 1 20 1 0 x"]), 10, earlier).map(({ pid }) => pid)).toEqual(["11", "12"]);
    // What has ended is not left, though its parent has not looked yet.
    expect(membersOf(at(["11 1 11 Z 0 0 node"]), 10, earlier)).toEqual([]);
    // The system said nothing this time.
    expect(membersOf([], 10, earlier)).toBe(earlier);
  });

  it("lead from the command to its npm", () => {
    const list = at(["5 1 5 1 0 bash", "10 5 10 1 0 npm run task", "11 10 10 1 0 sh", "12 11 10 1 0 node"]);
    expect(chainTo(list, 12)).toEqual(["12", "11", "10"]);
    expect(isWhole(list, ["12", "11", "10"])).toBe(true);
    // npm has ended: the shell has another parent, or npm is not there any more.
    expect(isWhole(at(["1 0 1 1 0 init", "10 5 10 1 0 defunct", "11 1 10 1 0 sh", "12 11 10 1 0 node"]), ["12", "11", "10"])).toBe(false);
    expect(isWhole(at(["11 10 10 1 0 sh", "12 11 10 1 0 node"]), ["12", "11", "10"])).toBe(false);
    // A shell that has put the command in its own place. The program above npm may end.
    expect(chainTo(at(["10 5 10 1 0 npm run task", "12 10 10 1 0 node"]), 12)).toEqual(["12", "10"]);
    expect(chainTo([], 12)).toEqual([]);
    expect(isWhole([], ["12", "10"])).toBe(true);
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
    writeFileSync(join(folder, "lock", "ended"), "");
    expect(withLock(folder, () => undefined)).toBe(false);
    utimesSync(join(folder, "lock"), new Date(NOW - 9 * MINUTE), new Date(Date.now() - 9 * MINUTE));
    expect(withLock(folder, () => undefined)).toBe(false);
    expect(withLock(folder, () => undefined)).toBe(true);
    expect(readdirSync(folder)).toEqual([]);
  });

  it("GF-0218 are never freed by a task whose lock was given to another one", () => {
    let inner: boolean | undefined;
    withLock(folder, () => {
      // One that saw an old lock here a moment ago wants to remove that one now.
      dropLock(folder, "ended");
      dropLock(folder, "");
      inner = withLock(folder, () => undefined);
    });
    expect(inner).toBe(false);
    // One that was held up for so long that its lock counted as lost.
    withLock(folder, () => {
      rmSync(join(folder, "lock"), { recursive: true });
      mkdirSync(join(folder, "lock"));
      writeFileSync(join(folder, "lock", "next"), "");
    });
    expect(readdirSync(join(folder, "lock"))).toEqual(["next"]);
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

describe("the command line", () => {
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
});
