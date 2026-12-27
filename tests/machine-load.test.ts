// `npm run machine` (scripts/machine-load.mjs): how busy the machine is, on the container of a cloud session and on a
// user's computer alike. The parts that differ by system are tried with the output of each system.
import { spawn, spawnSync } from "node:child_process";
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
  cpu: number;
  load: number | null;
  memory: Space;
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
}
type Cpus = { times: Record<"user" | "nice" | "sys" | "idle" | "irq", number> }[];
interface Module {
  cpuShare(before: Cpus, after: Cpus): number;
  macFreeShare(output: string): number | undefined;
  busiest(output: string, count?: number): Program[];
  judge(state: State): { level: Level; reasons: string[] };
  report(now: Measurement): string;
  reportLine(now: Measurement): string;
  parseArguments(args: string[]): { watch: number | undefined; json: boolean } | undefined;
}
const { cpuShare, macFreeShare, busiest, judge, report, reportLine, parseArguments } = (await import(pathToFileURL(SCRIPT).href)) as Module;

const GIB = 1024 ** 3;
const calm: State = { cores: 4, cpu: 0.2, load: 1, memory: { totalBytes: 16 * GIB, freeBytes: 10 * GIB }, disk: { totalBytes: 200 * GIB, freeBytes: 50 * GIB } };
const measured: Measurement = { ...calm, at: "2026-12-27T11:40:05.000Z", platform: "linux", level: "free", reasons: [], programs: [{ name: "node", processes: 3, cores: 1.25, memoryBytes: GIB }] };
const core = (user: number, idle: number): Cpus[number] => ({ times: { user, nice: 0, sys: 0, idle, irq: 0 } });

describe("the measurement", () => {
  it("takes the work of all cores between two moments, whatever they did before", () => {
    expect(cpuShare([core(1000, 9000), core(0, 0)], [core(1100, 9000), core(50, 50)])).toBeCloseTo(0.75);
    expect(cpuShare([core(5, 5)], [core(5, 5)])).toBe(0);
    // A core that was switched on in between has nothing to compare with.
    expect(cpuShare([core(0, 0)], [core(0, 100), core(900, 0)])).toBe(0);
  });

  it("reads the free memory of macOS, and says when it cannot", () => {
    expect(macFreeShare("The system has 17179869184 (1048576 pages with a page size of 16384).\nSystem-wide memory free percentage: 62%\n")).toBe(0.62);
    expect(macFreeShare("")).toBeUndefined();
  });

  it("adds up the processes of a program and leaves out its folder", () => {
    const output = [
      " 12,5  1024 /Users/someone/bin/node",
      " 87.5  2048 MainThread",
      "  3.0   512 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "  0.0     0 kworker/0:1",
      "%CPU RSS COMM",
      "",
    ].join("\n");
    expect(busiest(output, 2)).toEqual([
      { name: "node", processes: 2, cores: 1, memoryBytes: 3 * 1024 ** 2 },
      { name: "Google Chrome", processes: 1, cores: 0.03, memoryBytes: 512 * 1024 },
    ]);
    expect(busiest("")).toEqual([]);
  });
});

describe("the judgement", () => {
  it.each<[string, Partial<State>, Level, string[]]>([
    ["a calm machine", {}, "free", []],
    ["a system without a load average", { load: null }, "free", []],
    ["a disk that cannot be read", { disk: null }, "free", []],
    ["a busy processor", { cpu: 0.75 }, "busy", ["processor"]],
    ["a full processor", { cpu: 0.97 }, "full", ["processor"]],
    ["programs that wait", { load: 5 }, "busy", ["programs waiting for a core"]],
    ["the same number on more cores", { load: 5, cores: 16 }, "free", []],
    ["a processor and a queue that are full", { cpu: 1, load: 12 }, "full", ["processor", "programs waiting for a core"]],
    ["little memory", { memory: { totalBytes: 16 * GIB, freeBytes: 3 * GIB } }, "busy", ["memory"]],
    ["hardly any memory", { memory: { totalBytes: 16 * GIB, freeBytes: GIB } }, "full", ["memory"]],
    ["hardly any disk on a calm machine", { disk: { totalBytes: 200 * GIB, freeBytes: 2 * GIB } }, "full", ["disk"]],
  ])("%s", (_, change, level, reasons) => {
    expect(judge({ ...calm, ...change })).toEqual({ level, reasons });
  });

  it("is said in words, with the numbers", () => {
    expect(report(measured)).toBe(
      [
        "FREE: another heavy task fits",
        "Processor  20% of 4 cores; 1.0 programs running or waiting in the last minute",
        "Memory     10.0 GB of 16.0 GB free",
        "Disk       50.0 GB of 200.0 GB free",
        "Busiest programs (cores on average, on Linux since each began; memory):",
        "   1.3    1.0 GB  node (3)",
      ].join("\n"),
    );
    expect(report({ ...measured, load: null, disk: null, programs: [] })).toMatch(/^Processor {2}20% of 4 cores\n.*\nDisk {7}unknown$/m);
    expect(reportLine({ ...measured, level: "full", reasons: ["processor"] })).toBe("11:40:05  processor  20%  waiting   1.0  memory free 10.0 GB  disk free 50.0 GB  FULL: start nothing heavy now (processor)");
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
    expect(now.memory.freeBytes).toBeGreaterThan(0);
    expect(now.memory.freeBytes).toBeLessThanOrEqual(now.memory.totalBytes);
    expect(["free", "busy", "full"]).toContain(now.level);
    if (process.platform === "linux") expect(now.programs.length).toBeGreaterThan(0);
  });

  it("prints a line per moment until it is ended", async () => {
    const child = spawn(process.execPath, [SCRIPT, "--watch", "1"], { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    for await (const chunk of child.stdout.setEncoding("utf8")) {
      text += chunk as string;
      if (text.split("\n").length > 2) break;
    }
    child.kill();
    expect(text.trim().split("\n").slice(0, 2)).toEqual([expect.stringMatching(/^\d\d:\d\d:\d\d {2}processor /), expect.stringMatching(/(?:FREE|BUSY|FULL): /)]);
  });

  it("explains itself when it is not understood", () => {
    const { status, stderr } = spawnSync(process.execPath, [join(SCRIPT), "--loud"], { encoding: "utf8" });
    expect({ status, stderr: stderr.trim() }).toEqual({ status: 2, stderr: "Usage: npm run machine -- [--watch [<seconds>]] [--json]" });
  });
});
