// `npm run machine` (scripts/machine-load.mjs): how busy the machine is, on the container of a cloud session and on a
// user's computer alike. The parts that differ by system are tried with the output of each system.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../scripts/machine-load.mjs", import.meta.url));

type Level = "free" | "busy" | "full";
interface Space {
  totalBytes: number;
  freeBytes: number;
}
interface State {
  cores: number;
  coresAllowed: number;
  cpu: number | null;
  load: number | null;
  memory: Space & { pressure?: Level };
  disk: Space | null;
}
interface Program {
  name: string;
  processes: number;
  cores: number;
  memoryBytes: number;
}
interface Measurement extends State {
  at: string;
  platform: string;
  level: Level;
  reasons: string[];
  programs: Program[];
  tasks?: Task[];
}
interface Task {
  id: string;
  script: string;
  priority: string;
  cores: number | null;
  [name: string]: unknown;
}
type Cpus = { times: Record<"user" | "nice" | "sys" | "idle" | "irq", number> }[];
interface Slices {
  all: number;
  stopped: number;
}
interface Used {
  seconds: number;
  began: string;
}
interface Module {
  coreTimes(stat: string): Cpus;
  cpuShare(before: Cpus, after: Cpus): number | null;
  allowedShare(share: number | null, session: { cores: number; coresAllowed: number; used: number; stopped: number }): number | null;
  quotaSlices(read: (path: string) => string): Slices[];
  stoppedShare(before: Slices[], after: Slices[]): number;
  macFreeShare(output: string): number | undefined;
  macPressure(output: string): Level | undefined;
  cachedBytes(stat: string): number;
  allowedCores(cores: number, read: (path: string) => string): number;
  coresUsed(before: Map<string, Used>, after: Map<string, Used>, sampleSeconds: number): Map<string, number>;
  busiest(output: string, options?: { cores?: Map<string, number>; count?: number }): Program[];
  judge(state: State): { level: Level; reasons: string[] };
  report(now: Measurement): string;
  reportLine(now: Measurement): string;
  parseArguments(args: string[]): { watch: number | undefined; json: boolean } | undefined;
}
const { coreTimes, cpuShare, allowedShare, macFreeShare, macPressure, cachedBytes, allowedCores, quotaSlices, stoppedShare, coresUsed, busiest, judge, report, reportLine, parseArguments } = (await import(pathToFileURL(SCRIPT).href)) as Module;

const GIB = 1024 ** 3;
const calm: State = { cores: 4, coresAllowed: 4, cpu: 0.2, load: 1, memory: { totalBytes: 16 * GIB, freeBytes: 10 * GIB }, disk: { totalBytes: 200 * GIB, freeBytes: 50 * GIB } };
const measured: Measurement = { ...calm, at: "2026-12-27T11:40:05.000Z", platform: "linux", level: "free", reasons: [], programs: [{ name: "node", processes: 3, cores: 1.25, memoryBytes: GIB }] };
const core = (user: number, idle: number): Cpus[number] => ({ times: { user, nice: 0, sys: 0, idle, irq: 0 } });

describe("the measurement", () => {
  it("takes the work of all cores between two moments, whatever they did before", () => {
    expect(cpuShare([core(1000, 9000), core(0, 0)], [core(1100, 9000), core(50, 50)])).toBeCloseTo(0.75);
    // No time has passed, or the system says nothing about its cores: that is no idle machine.
    expect(cpuShare([core(5, 5)], [core(5, 5)])).toBeNull();
    expect(cpuShare([], [])).toBeNull();
    // A core that was switched on in between has nothing to compare with.
    expect(cpuShare([core(0, 0)], [core(0, 100), core(900, 0)])).toBe(0);
  });

  it("does not take a core that waits for a disk for a busy one", () => {
    // user nice sys idle iowait irq softirq steal guest guest_nice
    const [before, after] = ["cpu  100 0 50 1000 200 0 5 0 0 0\ncpu0 1 1 1 1 1 1 1 1 1 1\n", "cpu  240 0 114 1020 323 0 47 0 0 0\ncpu0 1 1 1 1 1 1 1 1 1 1\n"];
    expect(cpuShare(coreTimes(before), coreTimes(after))).toBeCloseTo(246 / 389);
    // Another system has no such file, and Node.js says it there.
    expect(coreTimes("").length).toBe(cpus().length);
  });

  it("takes a session that may use a part of the cores for full when it uses that part", () => {
    expect(allowedShare(0.03, { cores: 64, coresAllowed: 2, used: 1.9, stopped: 0 })).toBe(0.95);
    expect(allowedShare(0.03, { cores: 64, coresAllowed: 2, used: 2.4, stopped: 0.5 })).toBe(1);
    // The whole machine is full: then its part is, too.
    expect(allowedShare(0.98, { cores: 64, coresAllowed: 2, used: 0.1, stopped: 0 })).toBe(0.98);
    expect(allowedShare(0.5, { cores: 4, coresAllowed: 4, used: 3, stopped: 0 })).toBe(0.5);
    expect(allowedShare(null, { cores: 4, coresAllowed: 2, used: 1, stopped: 0 })).toBeNull();
    // Its programs have ended meanwhile, but the system had to hold them back.
    expect(allowedShare(0.03, { cores: 64, coresAllowed: 2, used: 0.2, stopped: 0.95 })).toBe(0.95);
  });

  it("knows what each process used in between, also one that got the number of another", () => {
    const at = (processes: [pid: string, seconds: number, began: string][]): Map<string, Used> => new Map(processes.map(([pid, seconds, began]) => [pid, { seconds, began }]));
    const before = at([["1", 100, "10"], ["2", 50, "20"], ["3", 7, "30"], ["5", 1, "50"]]);
    // 2 and 5 are other programs now: one has used less than the one before it, and one has used more.
    const after = at([["1", 103, "10"], ["2", 1, "900"], ["4", 2, "901"], ["5", 1.5, "902"]]);
    expect([...coresUsed(before, after, 2)]).toEqual([["1", 1.5], ["2", 0.5], ["4", 1], ["5", 0.75]]);
  });

  it.each<[string, number, Record<string, string>]>([
    ["no limit in version 2", 64, { "/proc/self/cgroup": "0::/\n", "/sys/fs/cgroup/cpu.max": "max 100000\n" }],
    ["no limit in version 1", 64, { "/proc/self/cgroup": "1:cpu:/\n0::/\n", "/sys/fs/cgroup/cpu/cpu.cfs_quota_us": "-1\n", "/sys/fs/cgroup/cpu/cpu.cfs_period_us": "100000\n" }],
    ["a quota in version 2", 1.5, { "/proc/self/cgroup": "0::/\n", "/sys/fs/cgroup/cpu.max": "150000 100000\n" }],
    ["a quota in version 1, next to an empty version 2", 2, { "/proc/self/cgroup": "3:cpuset:/\n1:cpu:/a\n0::/\n", "/sys/fs/cgroup/cpu/a/cpu.cfs_quota_us": "200000\n", "/sys/fs/cgroup/cpu/a/cpu.cfs_period_us": "100000\n" }],
    ["a quota of a group that the container cannot see by its name", 0.5, { "/proc/self/cgroup": "4:cpu,cpuacct:/docker/1f\n", "/sys/fs/cgroup/cpu/cpu.cfs_quota_us": "50000\n", "/sys/fs/cgroup/cpu/cpu.cfs_period_us": "100000\n" }],
    ["a quota where version 1 keeps two controllers in one place", 1, {
      "/proc/self/cgroup": "5:cpuset:/\n4:cpu,cpuacct:/a\n",
      "/proc/self/mountinfo": "30 25 0:26 / /sys/fs/cgroup/cpuset rw,nosuid shared:9 - cgroup cgroup rw,cpuset\n31 25 0:27 / /sys/fs/cgroup/cpu,cpuacct rw,nosuid shared:10 - cgroup cgroup rw,cpu,cpuacct\n",
      "/sys/fs/cgroup/cpu,cpuacct/a/cpu.cfs_quota_us": "100000\n",
      "/sys/fs/cgroup/cpu,cpuacct/a/cpu.cfs_period_us": "100000\n",
    }],
    ["a quota in version 2 at another place", 2, { "/proc/self/cgroup": "0::/a\n", "/proc/self/mountinfo": "29 25 0:25 / /sys/fs/cgroup/unified rw - cgroup2 cgroup2 rw,nsdelegate\n", "/sys/fs/cgroup/unified/a/cpu.max": "200000 100000\n" }],
    ["the smallest quota of the groups above", 3, { "/proc/self/cgroup": "0::/a/b\n", "/sys/fs/cgroup/a/b/cpu.max": "800000 100000\n", "/sys/fs/cgroup/a/cpu.max": "300000 100000\n" }],
    ["the cores it may run on", 5, { "/proc/self/status": "Cpus_allowed:\tff\nCpus_allowed_list:\t0-3,8\n" }],
    ["more cores than there are", 64, { "/proc/self/status": "Cpus_allowed_list:\t0-127\n" }],
    ["fewer cores than the quota", 2, { "/proc/self/status": "Cpus_allowed_list:\t0-1\n", "/proc/self/cgroup": "0::/\n", "/sys/fs/cgroup/cpu.max": "400000 100000\n" }],
  ])("knows how many cores the session may use: %s", (_, expected, files) => {
    expect(allowedCores(64, (path) => files[path] ?? (path === "/proc/self/status" ? "Cpus_allowed_list:\t0-63\n" : ""))).toBe(expected);
  });

  it("knows how often the system held the container back because its quota was used up", () => {
    const stat = (periods: number, throttled: number): string => `usage_usec 5\nnr_periods ${periods}\nnr_throttled ${throttled}\nthrottled_usec 9\n`;
    const slices = (own: string, above: string): Slices[] =>
      quotaSlices((path) => ({ "/proc/self/cgroup": "0::/a\n", "/sys/fs/cgroup/a/cpu.stat": own, "/sys/fs/cgroup/cpu.stat": above })[path] ?? "");
    expect(slices(stat(100, 7), "")).toEqual([{ all: 100, stopped: 7 }, { all: 0, stopped: 0 }]);
    expect(stoppedShare(slices(stat(100, 7), stat(50, 0)), slices(stat(110, 16), stat(60, 1)))).toBe(0.9);
    // Nothing ran in between, there is no quota, or there are no groups at all.
    expect(stoppedShare(slices(stat(100, 7), ""), slices(stat(100, 7), ""))).toBe(0);
    expect(stoppedShare([], [])).toBe(0);
  });

  it("reads the free memory of macOS, and says when it cannot", () => {
    expect(macFreeShare("The system has 17179869184 (1048576 pages with a page size of 16384).\nSystem-wide memory free percentage: 62%\n")).toBe(0.62);
    expect(macFreeShare("")).toBeUndefined();
    expect(["1\n", "2\n", "4\n", ""].map(macPressure)).toEqual(["free", "busy", "full", undefined]);
  });

  it("knows the files that a container keeps for later", () => {
    expect(cachedBytes("anon 5\ninactive_file 20\nactive_file 3\n")).toBe(23);
    expect(cachedBytes("inactive_file 1\nactive_file 1\ntotal_inactive_file 200\ntotal_active_file 30\n")).toBe(230);
    expect(cachedBytes("")).toBe(0);
  });

  it("adds up the processes of a program and leaves out its folder", () => {
    const output = [
      "   11  12,5  1024 /Users/someone/bin/node",
      "12345  87.5  2048 MainThread",
      "   13   3.0   512 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "   14   2.0   256 npm run report -- secret",
      "    2   0.0     0 kworker/0:1",
      "PID %CPU RSS COMM",
      "",
    ].join("\n");
    expect(busiest(output, { count: 3 })).toEqual([
      { name: "node", processes: 2, cores: 1, memoryBytes: 3 * 1024 ** 2 },
      { name: "Google Chrome", processes: 1, cores: 0.03, memoryBytes: 512 * 1024 },
      { name: "npm", processes: 1, cores: 0.02, memoryBytes: 256 * 1024 },
    ]);
    // What a process uses now is worth more than its average since it began, and one that began later has used nothing yet.
    expect(busiest(output, { cores: new Map([["11", 0], ["13", 2]]), count: 2 })).toEqual([
      { name: "Google Chrome", processes: 1, cores: 2, memoryBytes: 512 * 1024 },
      { name: "node", processes: 2, cores: 0, memoryBytes: 3 * 1024 ** 2 },
    ]);
    expect(busiest("   15   1.0     0 ksoftirqd/0").map(({ name }) => name)).toEqual(["ksoftirqd/0"]);
    expect(busiest("")).toEqual([]);
  });
});

const AT = Date.parse(measured.at);
const note = { pid: process.pid, script: "test", priority: "normal", since: AT - 60_000, seen: Date.now(), coresWanted: 4, memoryBytes: GIB, seconds: null, child: null, coresUsed: 0, memoryUsed: 0 };
const tasks: Task[] = [{ ...note, id: "a", cores: 3, startedAt: AT - 30_000 }, { ...note, id: "b", cores: null, startedAt: null, priority: "low" }];

describe("the judgement", () => {
  it.each<[string, Partial<State>, Level, string[]]>([
    ["a calm machine", {}, "free", []],
    ["a system without a load average", { load: null }, "free", []],
    ["a disk that cannot be read", { disk: null }, "free", []],
    ["a busy processor", { cpu: 0.75 }, "busy", ["processor"]],
    ["a full processor", { cpu: 0.97 }, "full", ["processor"]],
    ["a busy processor and tasks that wait", { cpu: 0.75, load: 8 }, "full", ["processor", "tasks waiting for a core"]],
    ["the same number on more cores", { cpu: 0.75, load: 8, cores: 16 }, "busy", ["processor"]],
    ["the minute after a heavy task", { load: 12 }, "free", []],
    ["a system that says nothing about its processor", { cpu: null, load: 5 }, "busy", ["tasks waiting for a core"]],
    ["little memory", { memory: { totalBytes: 32 * GIB, freeBytes: 6 * GIB } }, "busy", ["memory"]],
    ["hardly any memory", { memory: { totalBytes: 32 * GIB, freeBytes: 3.1 * GIB } }, "full", ["memory"]],
    ["a small computer with a good share free, which is too little for a full test run", { memory: { totalBytes: 8 * GIB, freeBytes: 2 * GIB } }, "busy", ["memory"]],
    ["a Mac that is short of memory, whatever it calls free", { memory: { totalBytes: 16 * GIB, freeBytes: 6 * GIB, pressure: "full" } }, "full", ["memory"]],
    ["a Mac that is content", { memory: { totalBytes: 16 * GIB, freeBytes: 2 * GIB, pressure: "free" } }, "free", []],
    ["hardly any disk on a calm machine", { disk: { totalBytes: 200 * GIB, freeBytes: 2 * GIB } }, "full", ["disk"]],
  ])("%s", (_, change, level, reasons) => {
    expect(judge({ ...calm, ...change })).toEqual({ level, reasons });
  });

  it("is said in words, with the numbers", () => {
    expect(report(measured)).toBe(
      [
        "FREE: another heavy task fits",
        "Processor  20% of 4 cores; 1.0 tasks running or waiting in the last minute",
        "Memory     10.0 GiB of 16.0 GiB free",
        "Disk       50.0 GiB of 200.0 GiB free",
        "Busiest programs (cores; memory):",
        "   1.3    1.0 GiB  node (3)",
      ].join("\n"),
    );
    expect(report({ ...measured, tasks })).toContain(["Tasks of npm run task:", "  test (normal) runs for 30 s; 3 cores given, 0.0 and 0.0 GiB used", "  test (low) waits for 60 s", "Busiest programs"].join("\n").replace("60 s", "1 min"));
    expect(reportLine({ ...measured, tasks })).toContain("  tasks 1 running, 1 waiting  FREE: ");
    expect(report({ ...measured, load: null, disk: null, programs: [] })).toMatch(/^Processor {2}20% of 4 cores\n.*\nDisk {7}unknown$/m);
    expect(report({ ...measured, coresAllowed: 2, cpu: null })).toContain("Processor  unknown of the 2 this session may use of 4 cores; ");
    expect(report({ ...measured, coresAllowed: 4 / 3 })).toContain("20% of the 1.3 this session may use of 4 cores; ");
    expect(report({ ...measured, cores: 1, coresAllowed: 1 })).toContain("20% of 1 core;");
    expect(reportLine({ ...measured, level: "full", reasons: ["processor"] })).toBe("11:40:05  processor  20%  waiting   1.0  memory free 10.0 GiB  disk free 50.0 GiB  FULL: start nothing heavy now (processor)");
  });
});

describe("the command", () => {
  it.each<[string[], ReturnType<typeof parseArguments>]>([
    [[], { watch: undefined, json: false }],
    [["--watch"], { watch: 5, json: false }],
    [["--watch", "30", "--json"], { watch: 30, json: true }],
    [["--watch", "--json"], { watch: 5, json: true }],
    [["--watch", "0"], undefined],
    [["--watch", "soon"], undefined],
    [["--loud"], undefined],
  ])("understands %j", (args, options) => {
    expect(parseArguments(args)).toEqual(options);
  });

  it("measures this machine", () => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, "--json"], { encoding: "utf8" });
    expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
    const now = JSON.parse(stdout) as Measurement;
    expect(now.cores).toBeGreaterThan(0);
    expect(now.cpu).toBeGreaterThanOrEqual(0);
    expect(now.cpu).toBeLessThanOrEqual(1);
    expect(now.memory.freeBytes).toBeGreaterThanOrEqual(0);
    expect(now.memory.freeBytes).toBeLessThanOrEqual(now.memory.totalBytes);
    expect(["free", "busy", "full"]).toContain(now.level);
    if (process.platform === "linux") expect(now.programs.length).toBeGreaterThan(0);
  }, 60_000);

  it("shows the tasks that run or wait", () => {
    const folder = mkdtempSync(join(tmpdir(), "nexora-machine-"));
    try {
      const shown = (): unknown => {
        const { stdout } = spawnSync(process.execPath, [SCRIPT, "--json"], { encoding: "utf8", env: { ...process.env, NEXORA_TASKS_FOLDER: folder } });
        return (JSON.parse(stdout) as Measurement).tasks?.map(({ id, cores }) => [id, cores]);
      };
      expect(shown()).toEqual([]);
      writeFileSync(join(folder, "a.task.json"), JSON.stringify({ ...tasks[0], seen: Date.now() }));
      expect(shown()).toEqual([["a", 3]]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 60_000);

  it("prints a line per moment until it is ended", async () => {
    const child = spawn(process.execPath, [SCRIPT, "--watch", "1"], { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    for await (const chunk of child.stdout.setEncoding("utf8")) {
      text += chunk as string;
      if (text.split("\n").length > 2) break;
    }
    child.kill();
    expect(text.trim().split("\n").slice(0, 2)).toEqual([expect.stringMatching(/^\d\d:\d\d:\d\d {2}processor /), expect.stringMatching(/(?:FREE|BUSY|FULL): /)]);
  }, 60_000);

  it("ends quietly when nobody reads on", async () => {
    const child = spawn(process.execPath, [SCRIPT, "--watch", "1"], { stdio: ["ignore", "pipe", "pipe"] });
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (errors += chunk));
    child.stdout.once("data", () => child.stdout.destroy());
    const code = await new Promise((resolve) => child.on("close", resolve));
    expect({ code, errors }).toEqual({ code: 0, errors: "" });
  }, 60_000);

  it("explains itself when it is not understood", () => {
    const { status, stderr } = spawnSync(process.execPath, [SCRIPT, "--loud"], { encoding: "utf8" });
    expect({ status, stderr: stderr.trim() }).toEqual({ status: 2, stderr: "Usage: npm run machine -- [--watch [<seconds>]] [--json]" });
  }, 60_000);
});
