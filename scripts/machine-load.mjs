#!/usr/bin/env node
/**
 * How busy this machine is, and whether another heavy task (a full test run, `npm run check:projects`) still fits.
 *
 *   npm run machine                     one measurement
 *   npm run machine -- --watch [<s>]    a line every <s> seconds (5) until Ctrl+C
 *   npm run -s machine -- --json        for a program (-s: without the lines of npm); with --watch one object per line
 *
 * It measures the machine it runs on: the container of a cloud session, or the user's computer in a local one. It needs
 * Node.js and nothing else, so it also runs before `npm ci`. It reads and prints only, and sends nothing anywhere.
 * It also shows the tasks that `npm run task` runs or lets wait (run-task.mjs).
 * Linux and macOS also give the load average and the busiest programs; Windows has neither. A disk that is slow is not noticed.
 */
import { execFile } from "node:child_process";
import { readdirSync, readFileSync, realpathSync, statfsSync } from "node:fs";
import os from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describeTasks, notesFolder, readTasks } from "./machine-tasks.mjs";

const GIB = 1024 ** 3;
const SAMPLE_MS = 1000;
/** Where a machine counts as busy or full. Below "free" nothing is left for a heavy task without slowing the others. */
export const LIMITS = {
  cpu: { busy: 0.7, full: 0.9 },
  // Tasks that run or wait, for each core, over the last minute. They count only while the processor is busy too, because the
  // number stays high for a minute after a heavy task has ended.
  load: { busy: 1, full: 1.75 },
  // Of the memory, and at least so much of it: a full test run and a browser want their share on a small computer as well.
  memoryFree: { busy: 0.2, full: 0.1 },
  memoryFreeBytes: { busy: 3 * GIB, full: GIB },
  diskFreeBytes: { busy: 10 * GIB, full: 3 * GIB },
};
const LEVELS = ["free", "busy", "full"];
const ADVICE = {
  free: "another heavy task fits",
  busy: "only light work fits",
  full: "start nothing heavy now",
};

/**
 * What the cores have done so far, in the form of os.cpus(); `stat` is the /proc/stat of Linux. There os.cpus() leaves out the
 * time in which a core waits for a disk, so that a machine that only reads files would look busy.
 */
export function coreTimes(stat) {
  const line = /^cpu +(\d+(?: \d+){7,})/m.exec(stat)?.[1];
  if (line === undefined) return os.cpus();
  const [user, nice, sys, idle, waiting, irq, softirq, steal] = line.split(" ").map(Number);
  return [{ times: { user, nice, sys, idle: idle + waiting, irq, softirq, steal } }];
}

/** The share of the time between two coreTimes() in which the cores worked, 0 to 1; null on a system that does not say. */
export function cpuShare(before, after) {
  let idle = 0;
  let all = 0;
  for (const [index, { times }] of after.entries()) {
    const earlier = before[index]?.times;
    if (earlier === undefined) continue;
    for (const kind of Object.keys(times)) all += times[kind] - earlier[kind];
    idle += times.idle - earlier.idle;
  }
  return all > 0 ? Math.min(1, Math.max(0, 1 - idle / all)) : null;
}

/**
 * A container that may use two of 64 cores is full when its programs use both, though the machine has hardly anything to do.
 * `used` misses a program that has ended meanwhile; `stopped`, the share of the time slices in which the system held the
 * container back, does not.
 */
export const allowedShare = (share, { cores, coresAllowed, used, stopped }) => (share === null || coresAllowed >= cores ? share : Math.max(share, Math.min(1, used / coresAllowed), stopped));

/** The share of the memory that `memory_pressure -Q` of macOS calls free: also what programs use and macOS could still move away. */
export function macFreeShare(output) {
  const percent = /free percentage:\s*(\d{1,3})%/.exec(output)?.[1];
  return percent === undefined ? undefined : Math.min(100, Number(percent)) / 100;
}

/** How macOS itself judges its memory: kern.memorystatus_vm_pressure_level is 1 (normal), 2 (warning) or 4 (critical). */
export const macPressure = (output) => ({ 1: "free", 2: "busy", 4: "full" })[output.trim()];

/** The files kept for later in the memory.stat of a cgroup: its use counts them, but they make room when it is needed. */
export function cachedBytes(stat) {
  const value = (name) => new RegExp(`^${name} (\\d+)$`, "m").exec(stat)?.[1];
  // Version 1 has the numbers of the group alone and, with total_, those with the groups in it, as its use counts them.
  return ["inactive_file", "active_file"].reduce((sum, name) => sum + Number(value(`total_${name}`) ?? value(name) ?? 0), 0);
}

/**
 * The busiest programs in the output of `ps -Ao pid=,pcpu=,rss=,comm=`, without their folder. `cores` holds what each process
 * used in the same moments, where the system says so; a process that is not in it began later. Without it the numbers of ps
 * count. Memory that processes share is counted for each of them.
 */
export function busiest(output, { cores, count = 5 } = {}) {
  const programs = new Map();
  for (const line of output.split("\n")) {
    const [, pid, cpu, kib, path] = /^\s*(\d+)\s+(\d+(?:[.,]\d+)?)\s+(\d+)\s+(.+?)\s*$/.exec(line) ?? [];
    if (path === undefined) continue;
    // Only a path has a folder: threads of Linux itself have names such as "ksoftirqd/0".
    const file = path.startsWith("/") ? path.slice(path.lastIndexOf("/") + 1) || path : path;
    // Linux shows the name of a program's first thread, and "MainThread" is what newer versions of Node.js call theirs. A program
    // may also put a title of its own there; npm and its like put their arguments, which are nobody's business.
    const name = file.replace(/^(?:node-)?MainThread$/, "node").replace(/^(npm|npx|pnpm|yarn)\s.*$/, "$1");
    const known = programs.get(name) ?? { name, processes: 0, cores: 0, memoryBytes: 0 };
    known.processes += 1;
    known.cores += cores === undefined ? Number(cpu.replace(",", ".")) / 100 : (cores.get(pid) ?? 0);
    known.memoryBytes += Number(kib) * 1024;
    programs.set(name, known);
  }
  return [...programs.values()].sort((a, b) => b.cores - a.cores || b.memoryBytes - a.memoryBytes).slice(0, count);
}

/** "free", "busy" or "full", with what makes it so. */
export function judge({ cores, cpu, load, memory, disk }) {
  let level = 0;
  const reasons = [];
  const look = (what, found) => {
    if (found > 0) reasons.push(what);
    level = Math.max(level, found);
  };
  const above = (value, limit) => (value >= limit.full ? 2 : value >= limit.busy ? 1 : 0);
  const below = (value, limit) => (value <= limit.full ? 2 : value <= limit.busy ? 1 : 0);
  if (cpu !== null) look("processor", above(cpu, LIMITS.cpu));
  if (load !== null && (cpu === null || cpu >= LIMITS.cpu.busy)) look("tasks waiting for a core", above(load / cores, LIMITS.load));
  if (memory.pressure !== undefined) look("memory", LEVELS.indexOf(memory.pressure));
  else look("memory", Math.max(below(memory.freeBytes / memory.totalBytes, LIMITS.memoryFree), below(memory.freeBytes, LIMITS.memoryFreeBytes)));
  if (disk !== null) look("disk", below(disk.freeBytes, LIMITS.diskFreeBytes));
  return { level: LEVELS[level], reasons };
}

/** The output of a program of the system, or an empty text when there is none. */
async function outputOf(file, args) {
  try {
    // With COLUMNS ps would cut the names.
    const env = { ...process.env, COLUMNS: undefined };
    return (await promisify(execFile)(file, args, { encoding: "utf8", env, timeout: 5000, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch {
    return "";
  }
}

function textOf(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/**
 * The folders of the cgroup this process is in and of those above it, for one controller of version 1 or for version 2. The system
 * says where they are: version 1 may keep several controllers in one place ("cpu,cpuacct"). A container may name a group that it
 * cannot see; then only the last folder exists.
 */
function groupFolders(controller, read = textOf) {
  const [groups, mounts] = [read("/proc/self/cgroup"), read("/proc/self/mountinfo")];
  const versions = [
    [new RegExp(`^\\d+:(?:[^:]*,)?${controller}(?:,[^:]*)?:(.*)$`, "m"), `cgroup \\S+ (?:\\S*,)?${controller}(?:,\\S*)?`, `/sys/fs/cgroup/${controller}`],
    [/^0::(.*)$/m, "cgroup2 .*", "/sys/fs/cgroup"],
  ];
  return versions.flatMap(([line, kind, usual]) => {
    const names = line.exec(groups)?.[1].split("/").filter((name) => name !== "");
    if (names === undefined) return [];
    const root = new RegExp(`^(?:\\S+ ){4}(\\S+) .* - ${kind}$`, "m").exec(mounts)?.[1] ?? usual;
    return [...names, ""].map((_, up) => [root, ...names.slice(0, names.length - up)].join("/"));
  });
}

/** The memory.stat of the cgroup this process is in, or of the first one above it that it can see. */
const memoryStat = () => groupFolders("memory").map((folder) => textOf(`${folder}/memory.stat`)).find((text) => text !== "") ?? "";

async function memoryNow() {
  const totalBytes = os.totalmem();
  if (process.platform === "darwin") {
    const [share, pressure] = [macFreeShare(await outputOf("/usr/bin/memory_pressure", ["-Q"])), macPressure(await outputOf("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"]))];
    return { totalBytes, freeBytes: share === undefined ? os.freemem() : Math.round(totalBytes * share), pressure };
  }
  const limit = process.constrainedMemory();
  if (process.platform !== "linux" || limit <= 0 || limit >= totalBytes) return { totalBytes, freeBytes: os.freemem() };
  // A container that may use less than the machine has. Node.js counts the files it keeps for later as used.
  return { totalBytes: limit, freeBytes: Math.min(limit, os.freemem(), process.availableMemory() + cachedBytes(memoryStat())) };
}

function diskNow(folder) {
  try {
    const { bavail, blocks, bsize, frsize = bsize } = statfsSync(folder);
    return { totalBytes: blocks * frsize, freeBytes: bavail * frsize };
  } catch {
    return null;
  }
}

/**
 * The cores that this session may use: those it may run on, and no more than the processor quota of its container
 * (`docker --cpus`), which may be a part of a core. Node.js does not notice every quota, and rounds the ones it does.
 */
export function allowedCores(cores, read = textOf) {
  const list = /^Cpus_allowed_list:\s*(\S+)$/m.exec(read("/proc/self/status"))?.[1];
  const ranges = list?.split(",").map((range) => range.split("-").map(Number));
  let allowed = Math.min(cores, ranges?.reduce((sum, [first, last = first]) => sum + last - first + 1, 0) ?? os.availableParallelism());
  // Each group above this one may have a quota, too.
  for (const folder of groupFolders("cpu", read)) {
    const [quota, period] = (read(`${folder}/cpu.max`) || `${read(`${folder}/cpu.cfs_quota_us`)} ${read(`${folder}/cpu.cfs_period_us`)}`).trim().split(/\s+/).map(Number);
    // No quota is "max" in version 2 and -1 in version 1.
    if (quota > 0 && period > 0) allowed = Math.min(allowed, quota / period);
  }
  return allowed;
}

/** The time slices of each group with a quota so far, and those in which it had used the quota up. */
export const quotaSlices = (read = textOf) =>
  groupFolders("cpu", read).map((folder) => {
    const stat = read(`${folder}/cpu.stat`);
    const value = (name) => Number(new RegExp(`^${name} (\\d+)$`, "m").exec(stat)?.[1] ?? 0);
    return { all: value("nr_periods"), stopped: value("nr_throttled") };
  });

/** The largest share of the slices between two quotaSlices() in which one of the groups was held back, 0 to 1. */
export const stoppedShare = (before, after) =>
  Math.max(0, ...after.map(({ all, stopped }, index) => (all > before[index]?.all ? (stopped - before[index].stopped) / (all - before[index].all) : 0)));

/**
 * Seconds of processor time that each process of Linux has used, those that its ended children had used (`ended`), its session,
 * and when it began, which tells it from a later one with the same number. There ps gives only the average since a process began.
 */
export function secondsUsed() {
  const used = new Map();
  for (const pid of process.platform === "linux" ? readdirSync("/proc").filter((name) => /^\d+$/.test(name)) : []) {
    // The name, in brackets, may hold anything. After it, utime and stime are fields 14 and 15 of the line, in hundredths, and
    // starttime is field 22. The session is field 6, and the times of the children are fields 16 and 17.
    const fields = textOf(`/proc/${pid}/stat`).split(") ").at(-1).split(" ");
    if (fields.length > 19) used.set(pid, { seconds: (Number(fields[11]) + Number(fields[12])) / 100, ended: (Number(fields[13]) + Number(fields[14])) / 100, session: fields[3], began: fields[19] });
  }
  return used;
}

/** The cores that each process used between two secondsUsed(), which are `sampleSeconds` apart. */
export const coresUsed = (before, after, sampleSeconds) =>
  new Map([...after].map(([pid, { seconds, began }]) => [pid, (seconds - (before.get(pid)?.began === began ? before.get(pid).seconds : 0)) / sampleSeconds]));

/** One measurement, which takes a little more than `sampleMs`. */
export async function measure({ sampleMs = SAMPLE_MS, folder = "." } = {}) {
  const windows = process.platform === "win32";
  const [started, slices, usedBefore, before] = [Date.now(), quotaSlices(), secondsUsed(), coreTimes(textOf("/proc/stat"))];
  await delay(sampleMs);
  const [after, usedAfter, seconds] = [coreTimes(textOf("/proc/stat")), secondsUsed(), (Date.now() - started) / 1000];
  const used = coresUsed(usedBefore, usedAfter, seconds);
  // The cores of the machine, which the load is about, and those that this session may use of them.
  const cores = os.cpus().length || os.availableParallelism();
  const coresAllowed = allowedCores(cores);
  const now = {
    at: new Date().toISOString(),
    platform: process.platform,
    cores,
    coresAllowed,
    cpu: allowedShare(cpuShare(before, after), {
      cores,
      coresAllowed,
      used: [...used.values()].reduce((sum, one) => sum + one, 0),
      stopped: stoppedShare(slices, quotaSlices()),
    }),
    load: windows ? null : os.loadavg()[0],
    memory: await memoryNow(),
    disk: diskNow(folder),
  };
  return { ...now, ...judge(now), programs: windows ? [] : busiest(await outputOf("ps", ["-Ao", "pid=,pcpu=,rss=,comm="]), { cores: used.size > 0 ? used : undefined }) };
}

const percent = (share) => (share === null ? "unknown" : `${Math.round(share * 100)}%`);
const gib = (bytes) => `${(bytes / GIB).toFixed(1)} GiB`;

const verdictOf = ({ level, reasons }) => `${level.toUpperCase()}: ${ADVICE[level]}${reasons.length > 0 ? ` (${reasons.join(", ")})` : ""}`;

export function report(now) {
  const { at, cores, coresAllowed, cpu, load, memory, disk, programs, tasks = [] } = now;
  return [
    verdictOf(now),
    `Processor  ${percent(cpu)} of ${coresAllowed < cores ? `the ${Number(coresAllowed.toFixed(1))} this session may use of ` : ""}${cores} ${cores === 1 ? "core" : "cores"}${load === null ? "" : `; ${load.toFixed(1)} tasks running or waiting in the last minute`}`,
    `Memory     ${gib(memory.freeBytes)} of ${gib(memory.totalBytes)} free`,
    `Disk       ${disk === null ? "unknown" : `${gib(disk.freeBytes)} of ${gib(disk.totalBytes)} free`}`,
    ...(tasks.length > 0 ? ["Tasks of npm run task:", ...describeTasks(tasks, Date.parse(at))] : []),
    ...(programs.length > 0 ? ["Busiest programs (cores; memory):"] : []),
    ...programs.map(({ name, processes, cores: used, memoryBytes }) => `  ${used.toFixed(1).padStart(4)}  ${gib(memoryBytes).padStart(9)}  ${name}${processes > 1 ? ` (${processes})` : ""}`),
  ].join("\n");
}

/** One line of --watch. */
export function reportLine(now) {
  const { at, cpu, load, memory, disk, tasks = [] } = now;
  const running = tasks.filter(({ cores }) => cores !== null).length;
  return [
    at.slice(11, 19),
    `processor ${percent(cpu).padStart(4)}`,
    ...(load === null ? [] : [`waiting ${load.toFixed(1).padStart(5)}`]),
    `memory free ${gib(memory.freeBytes)}`,
    ...(disk === null ? [] : [`disk free ${gib(disk.freeBytes)}`]),
    ...(tasks.length === 0 ? [] : [`tasks ${running} running, ${tasks.length - running} waiting`]),
    verdictOf(now),
  ].join("  ");
}

const USAGE = "Usage: npm run machine -- [--watch [<seconds>]] [--json]";

/** What the command line asks for; undefined when it is not understood. */
export function parseArguments(args) {
  const options = { watch: undefined, json: false };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--json") options.json = true;
    else if (args[index] === "--watch") {
      const next = args[index + 1];
      options.watch = 5;
      if (next !== undefined && !next.startsWith("--")) {
        if (!/^\d{1,4}$/.test(next) || Number(next) < 1) return undefined;
        options.watch = Number(next);
        index += 1;
      }
    } else return undefined;
  }
  return options;
}

async function main(args) {
  // `| head` has read enough.
  process.stdout.on("error", (error) => {
    if (error.code !== "EPIPE") throw error;
    process.exit(0);
  });
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) return console.log(USAGE);
  const options = parseArguments(args);
  if (options === undefined) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const { watch, json } = options;
  if (watch === undefined) {
    const now = { ...(await measure()), tasks: readTasks(notesFolder()) };
    return console.log(json ? JSON.stringify(now, null, 2) : report(now));
  }
  for (;;) {
    const now = { ...(await measure()), tasks: readTasks(notesFolder()) };
    console.log(json ? JSON.stringify(now) : reportLine(now));
    await delay(watch * 1000 - SAMPLE_MS);
  }
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
