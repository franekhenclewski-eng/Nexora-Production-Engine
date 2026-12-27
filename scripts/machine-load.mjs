#!/usr/bin/env node
/**
 * How busy this machine is, and whether another heavy task (a full test run, `npm run check:projects`) still fits.
 *
 *   npm run machine                     one measurement
 *   npm run machine -- --watch [<s>]    a line every <s> seconds (5) until Ctrl+C
 *   npm run machine -- --json           for a program; with --watch one object per line
 *
 * It measures the machine it runs on: the container of a cloud session, or the user's computer in a local one. It needs
 * Node.js and nothing else, so it also runs before `npm ci`. It reads and prints only, and sends nothing anywhere.
 * Linux and macOS also give the load average and the busiest programs; Windows has neither.
 */
import { execFile } from "node:child_process";
import { realpathSync, statfsSync } from "node:fs";
import os from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const GIB = 1024 ** 3;
const SAMPLE_MS = 1000;
/** Where a machine counts as busy or full. Below "free" nothing is left for a heavy task without slowing the others. */
export const LIMITS = {
  cpu: { busy: 0.7, full: 0.9 },
  // Programs that run or wait for a core, for each core. It also counts a short past, so its limits are wider.
  load: { busy: 1, full: 1.75 },
  memoryFree: { busy: 0.2, full: 0.1 },
  diskFreeBytes: { busy: 10 * GIB, full: 3 * GIB },
};
const LEVELS = ["free", "busy", "full"];
const ADVICE = {
  free: "another heavy task fits",
  busy: "only light work fits",
  full: "start nothing heavy now",
};

/** The share of the time between two os.cpus() in which the cores worked, 0 to 1. */
export function cpuShare(before, after) {
  let idle = 0;
  let all = 0;
  for (const [index, { times }] of after.entries()) {
    const earlier = before[index]?.times;
    if (earlier === undefined) continue;
    for (const kind of Object.keys(times)) all += times[kind] - earlier[kind];
    idle += times.idle - earlier.idle;
  }
  return all > 0 ? Math.min(1, Math.max(0, 1 - idle / all)) : 0;
}

/** The free share of the memory that `memory_pressure -Q` of macOS reports: there os.freemem() counts files kept for later as used. */
export function macFreeShare(output) {
  const percent = /free percentage:\s*(\d{1,3})%/.exec(output)?.[1];
  return percent === undefined ? undefined : Math.min(100, Number(percent)) / 100;
}

/** The busiest programs in the output of `ps -Ao pcpu=,rss=,comm=`: a name without its folder and arguments, which may be private. */
export function busiest(output, count = 5) {
  const programs = new Map();
  for (const line of output.split("\n")) {
    const [, cpu, kib, path] = /^\s*(\d+(?:[.,]\d+)?)\s+(\d+)\s+(.+?)\s*$/.exec(line) ?? [];
    if (path === undefined) continue;
    const file = path.slice(path.lastIndexOf("/") + 1) || path;
    // Linux shows the name of a program's first thread, and this is what newer versions of Node.js call theirs.
    const name = /^(?:node-)?MainThread$/.test(file) ? "node" : file;
    const known = programs.get(name) ?? { name, processes: 0, cores: 0, memoryBytes: 0 };
    known.processes += 1;
    known.cores += Number(cpu.replace(",", ".")) / 100;
    known.memoryBytes += Number(kib) * 1024;
    programs.set(name, known);
  }
  return [...programs.values()].sort((a, b) => b.cores - a.cores || b.memoryBytes - a.memoryBytes).slice(0, count);
}

/** "free", "busy" or "full", with what makes it so. */
export function judge({ cores, cpu, load, memory, disk }) {
  let level = 0;
  const reasons = [];
  const look = (what, value, limit, worse) => {
    const found = worse(value, limit.full) ? 2 : worse(value, limit.busy) ? 1 : 0;
    if (found > 0) reasons.push(what);
    level = Math.max(level, found);
  };
  const above = (value, limit) => value >= limit;
  const below = (value, limit) => value <= limit;
  look("processor", cpu, LIMITS.cpu, above);
  if (load !== null) look("programs waiting for a core", load / cores, LIMITS.load, above);
  look("memory", memory.freeBytes / memory.totalBytes, LIMITS.memoryFree, below);
  if (disk !== null) look("disk", disk.freeBytes, LIMITS.diskFreeBytes, below);
  return { level: LEVELS[level], reasons };
}

/** The output of a program of the system, or an empty text when there is none. */
async function outputOf(file, args) {
  try {
    return (await promisify(execFile)(file, args, { encoding: "utf8", timeout: 5000, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch {
    return "";
  }
}

async function memoryNow() {
  const machine = os.totalmem();
  const limit = process.constrainedMemory();
  // A container that may use much less than the machine has. Its free memory counts files kept for later as used.
  if (limit > 0 && limit < machine * 0.75) return { totalBytes: limit, freeBytes: Math.min(limit, process.availableMemory()) };
  const share = process.platform === "darwin" ? macFreeShare(await outputOf("/usr/bin/memory_pressure", ["-Q"])) : undefined;
  return { totalBytes: machine, freeBytes: share === undefined ? os.freemem() : Math.round(machine * share) };
}

function diskNow(folder) {
  try {
    const { bavail, blocks, bsize } = statfsSync(folder);
    return { totalBytes: blocks * bsize, freeBytes: bavail * bsize };
  } catch {
    return null;
  }
}

/** One measurement, which takes `sampleMs`. */
export async function measure({ sampleMs = SAMPLE_MS, folder = process.cwd() } = {}) {
  const windows = process.platform === "win32";
  const before = os.cpus();
  await delay(sampleMs);
  const now = {
    at: new Date().toISOString(),
    platform: process.platform,
    cores: os.availableParallelism(),
    cpu: cpuShare(before, os.cpus()),
    load: windows ? null : os.loadavg()[0],
    memory: await memoryNow(),
    disk: diskNow(folder),
  };
  return { ...now, ...judge(now), programs: windows ? [] : busiest(await outputOf("ps", ["-Ao", "pcpu=,rss=,comm="])) };
}

const percent = (share) => `${Math.round(share * 100)}%`;
const gib = (bytes) => `${(bytes / GIB).toFixed(1)} GB`;

const verdictOf = ({ level, reasons }) => `${level.toUpperCase()}: ${ADVICE[level]}${reasons.length > 0 ? ` (${reasons.join(", ")})` : ""}`;

export function report(now) {
  const { cores, cpu, load, memory, disk, programs } = now;
  return [
    verdictOf(now),
    `Processor  ${percent(cpu)} of ${cores} cores${load === null ? "" : `; ${load.toFixed(1)} programs running or waiting in the last minute`}`,
    `Memory     ${gib(memory.freeBytes)} of ${gib(memory.totalBytes)} free`,
    `Disk       ${disk === null ? "unknown" : `${gib(disk.freeBytes)} of ${gib(disk.totalBytes)} free`}`,
    ...(programs.length > 0 ? ["Busiest programs (cores on average, on Linux since each began; memory):"] : []),
    ...programs.map(({ name, processes, cores: used, memoryBytes }) => `  ${used.toFixed(1).padStart(4)}  ${gib(memoryBytes).padStart(8)}  ${name}${processes > 1 ? ` (${processes})` : ""}`),
  ].join("\n");
}

/** One line of --watch. */
export function reportLine(now) {
  const { at, cpu, load, memory, disk } = now;
  return [
    at.slice(11, 19),
    `processor ${percent(cpu).padStart(4)}`,
    ...(load === null ? [] : [`waiting ${load.toFixed(1).padStart(5)}`]),
    `memory free ${gib(memory.freeBytes)}`,
    ...(disk === null ? [] : [`disk free ${gib(disk.freeBytes)}`]),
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
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) return console.log(USAGE);
  const options = parseArguments(args);
  if (options === undefined) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const { watch, json } = options;
  if (watch === undefined) {
    const now = await measure();
    return console.log(json ? JSON.stringify(now, null, 2) : report(now));
  }
  for (;;) {
    const now = await measure();
    console.log(json ? JSON.stringify(now) : reportLine(now));
    await delay(watch * 1000 - SAMPLE_MS);
  }
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
