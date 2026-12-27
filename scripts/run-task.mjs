#!/usr/bin/env node
/**
 * Runs a heavy npm script of this repository when the machine has room for it, with a share of the cores that fits its priority.
 *
 *   npm run task -- [--priority high|normal|low] <script> [<arguments of the script>]
 *   npm run task -- --priority high test tests/plan.test.ts
 *
 * Before the start it waits for its turn (place in machine-tasks.mjs) and says so. The script gets its number of cores as
 * VITEST_MAX_WORKERS, which is what the test runs here go by, and a priority of the operating system. Its exit code is the one
 * of the script. `npm run machine` shows the tasks. A script that is started without this command runs as ever and is counted
 * among the other programs. It needs Node.js and npm, and sends nothing anywhere. When this command is ended, it ends the
 * script with all that it has started; only after a SIGKILL, which no program notices, the script goes on.
 */
import { execFile, spawn } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import process from "node:process";
import { clearTimeout, setTimeout as later } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { LIMITS, measure, secondsUsed } from "./machine-load.mjs";
import { estimate, notesFolder, place, PRIORITIES, readRuns, readTasks, removeTask, saveRun, SCRIPTS, withLock, writeTask } from "./machine-tasks.mjs";

/** Longer than for `npm run machine`: what other programs do for a moment only should not decide about a run of minutes. */
const LOOK_MS = 2000;
/** So often a task measures when others start or end meanwhile; then it takes what it has. */
const LOOKS = 4;
const SAMPLE_MS = 5000;
/** A script that was asked to end gets so long for it. */
const GRACE_MS = 10_000;
/** One Ctrl+C may arrive twice, from the terminal and from npm. Only a later one means that somebody will not wait. */
const SAME_SIGNAL_MS = 1000;
const WINDOWS = process.platform === "win32";
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15, ...(WINDOWS ? {} : { SIGQUIT: 3 }) };

const USAGE = `Usage: npm run task -- [--priority high|normal|low] <script> [<arguments>]\nScripts: ${Object.keys(SCRIPTS).join(", ")}`;

/** What the command line asks for; undefined when it is not understood. */
export function parseTask(args) {
  const [flag, value] = args;
  const [priority, script, rest] = flag === "--priority" ? [value, args[2], args.slice(3)] : ["normal", flag, args.slice(1)];
  return Object.hasOwn(PRIORITIES, priority ?? "") && Object.hasOwn(SCRIPTS, script ?? "") ? { priority, script, args: rest } : undefined;
}

/**
 * The processes in the output of `ps -Ao pid=,ppid=,rss=,pcpu=`. `used` is secondsUsed(), which only Linux knows: there a
 * process has the seconds of its ended children, too. Test runs start hundreds of programs that end between two looks.
 */
export const processList = (output, used) =>
  output.split("\n").flatMap((line) => {
    const [, pid, parent, kib, cpu] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+(?:[.,]\d+)?)\s*$/.exec(line) ?? [];
    if (pid === undefined) return [];
    const own = used.get(pid);
    const seconds = own === undefined ? 0 : own.seconds + own.ended;
    return [{ pid, parent, memoryBytes: Number(kib) * 1024, cores: Number(cpu.replace(",", ".")) / 100, seconds: used.size === 0 ? null : seconds }];
  });

/** The process `root` and all that came from it. */
export function familyOf(processes, root) {
  const family = processes.filter(({ pid }) => pid === String(root));
  for (const member of family) family.push(...processes.filter(({ pid, parent }) => parent === member.pid && !family.some((one) => one.pid === pid)));
  return family;
}

const sum = (numbers) => numbers.reduce((all, one) => all + one, 0);

/** The cores that `root` and all that came from it used between two processList(), which are `seconds` apart. */
export function coresOf(root, before, after, seconds) {
  const family = familyOf(after, root);
  if (family.some((one) => one.seconds === null)) return sum(family.map((one) => one.cores));
  // The seconds of a program that ends move to its parent, so the sum goes on. It falls only when one has left the family.
  return Math.max(0, sum(family.map((one) => one.seconds)) - sum(familyOf(before, root).map((one) => one.seconds))) / seconds;
}

async function processesNow() {
  const used = secondsUsed();
  try {
    return processList((await promisify(execFile)("ps", ["-Ao", "pid=,ppid=,rss=,pcpu="], { encoding: "utf8", timeout: 5000, maxBuffer: 16 * 1024 * 1024 })).stdout, used);
  } catch {
    // Windows has no ps. Then nothing is learned, and the numbers of SCRIPTS stay.
    return [];
  }
}

const say = (text) => console.error(`task: ${text}`);
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

let complained = false;
/** Changes the notes, which help other tasks. A disk that is full by now must not change how the script ends. */
function tryTo(change) {
  try {
    change();
  } catch (error) {
    if (!complained) say(`the notes cannot be kept: ${error.message}`);
    complained = true;
  }
}

const runningIds = (tasks) =>
  tasks
    .filter(({ cores }) => cores !== null)
    .map(({ id }) => id)
    .sort()
    .join();

/** The free memory, and the cores that programs other than the tasks of `npm run task` use. */
async function look(tasks) {
  const [before, started] = [await processesNow(), Date.now()];
  const { cpu, coresAllowed, memory } = await measure({ sampleMs: LOOK_MS });
  const [after, seconds] = [await processesNow(), (Date.now() - started) / 1000];
  const used = sum(tasks.filter(({ child }) => child !== null).map(({ child }) => coresOf(child, before, after, seconds)));
  return {
    coresAllowed,
    coresOthers: cpu === null ? 0 : Math.max(0, cpu * coresAllowed - used),
    freeBytes: memory.freeBytes,
    keepBytes: Math.max(LIMITS.memoryFree.full * memory.totalBytes, LIMITS.memoryFreeBytes.full),
  };
}

/** Waits until it is the turn of `task`, and notes its cores. */
async function wait(folder, task) {
  const parent = process.ppid;
  let told;
  for (let looks = 1; ; looks += 1) {
    writeTask(folder, task);
    const seen = readTasks(folder);
    const machine = await look(seen);
    // npm was ended and could not say so. Nobody waits for this task any more.
    if (process.env.npm_lifecycle_event === "task" && process.ppid !== parent) process.exit(1);
    let ahead;
    withLock(folder, () => {
      const [tasks, now] = [readTasks(folder, { clean: true }), Date.now()];
      // What has started or ended meanwhile is in the measurement in part, as if other programs had done it.
      if (runningIds(tasks) !== runningIds(seen) && looks % LOOKS !== 0) return;
      if (!tasks.some(({ id }) => id === task.id)) tasks.push(task);
      const starts = place(tasks, machine, now);
      if (starts.has(task.id)) {
        Object.assign(task, { cores: starts.get(task.id), startedAt: now });
        writeTask(folder, task);
      } else ahead = tasks.length - 1;
    });
    if (task.cores !== null) return say(`${task.script} starts with ${plural(task.cores, "core")} of ${Number(machine.coresAllowed.toFixed(1))}, priority ${task.priority}`);
    if (ahead !== undefined && ahead !== told) say(`${task.script} waits for its turn, priority ${task.priority}; ${ahead === 0 ? "the memory is short" : `${plural(ahead, "other task")} on this machine (npm run machine)`}`);
    told = ahead ?? told;
    // Not all at the same moment.
    await delay(500 + Math.random() * 1000);
  }
}

/**
 * Linux may first share the processor between sessions, whatever the priority of their programs, and only then within one. This
 * sets the priority of the session, which the script has for itself. From an ordinary user Linux takes only about ten such
 * changes a second, for the whole machine, so it is tried again for a while.
 */
async function sessionPriority(pid, nice) {
  for (let tries = 0; tries < 50; tries += 1) {
    try {
      return writeFileSync(`/proc/${pid}/autogroup`, String(nice));
    } catch (error) {
      // A Linux that does not do so, or a script that has ended already.
      if (error.code !== "EAGAIN") return;
    }
    await delay(100 + Math.random() * 100, undefined, { ref: false });
  }
}

function start({ script, args, cores, priority }) {
  const { nice } = PRIORITIES[priority];
  // The script inherits it. Only an administrator may go back to a better one, so it is never made better here.
  os.setPriority(Math.max(os.getPriority(), nice));
  const own = Number.parseInt(process.env.VITEST_MAX_WORKERS ?? "", 10);
  const env = { ...process.env, VITEST_MAX_WORKERS: String(own > 0 ? Math.min(own, cores) : cores) };
  const npm = process.env.npm_execpath;
  const [program, first] = npm === undefined ? ["npm", []] : [process.execPath, [npm]];
  // A group of its own can be ended as a whole.
  const child = spawn(program, [...first, "run", script, ...(args.length > 0 ? ["--", ...args] : [])], { env, stdio: ["ignore", "inherit", "inherit"], detached: !WINDOWS });
  if (process.platform === "linux" && child.pid !== undefined && nice > 0) void sessionPriority(child.pid, nice);
  return child;
}

/** Notes every few seconds what the script uses, and returns the most that it used when `ended` is settled. */
async function watch(folder, task, ended) {
  let [over, last, before, highest, memoryPeak] = [false, Date.now(), [], 0, 0];
  void ended.then(() => (over = true));
  for (let pause = SAMPLE_MS / 5; ; pause = SAMPLE_MS) {
    await Promise.race([delay(pause, undefined, { ref: false }), ended]);
    if (over) break;
    const [after, now] = [await processesNow(), Date.now()];
    const family = familyOf(after, task.child);
    if (over || family.length === 0) continue;
    task.coresUsed = coresOf(task.child, before, after, (now - last) / 1000);
    task.memoryUsed = sum(family.map((one) => one.memoryBytes));
    // Where the system does not say what ended programs have used, the script counts as one that used all it was given.
    highest = Math.max(highest, family[0].seconds === null ? task.cores : task.coresUsed);
    [last, before, memoryPeak] = [now, after, Math.max(memoryPeak, task.memoryUsed)];
    tryTo(() => writeTask(folder, task));
  }
  return { cores: task.cores, coresUsed: highest, memoryPeak, seconds: (Date.now() - task.startedAt) / 1000 };
}

/** Another task may be at the notes at the same moment, for a very short time. */
async function remember(folder, call, used) {
  let done = false;
  for (let tries = 0; tries < 40 && !done; tries += 1) {
    if (tries > 0) await delay(50);
    tryTo(() => {
      done = true;
      done = withLock(folder, () => saveRun(folder, call, used));
    });
  }
}

async function main(argv) {
  if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) return console.log(USAGE);
  const asked = parseTask(argv);
  if (asked === undefined) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const folder = notesFolder();
  // The same script with other arguments may use something quite different.
  const call = JSON.stringify([asked.script, ...asked.args]);
  const now = Date.now();
  const { coresAllowed } = await measure({ sampleMs: 0 });
  const task = {
    id: `${process.pid}-${now}`,
    pid: process.pid,
    script: asked.script,
    priority: asked.priority,
    since: now,
    ...estimate(asked.script, readRuns(folder, call), coresAllowed),
    cores: null,
    child: null,
    startedAt: null,
    coresUsed: 0,
    memoryUsed: 0,
  };
  let child;
  let over = false;
  let stopped;
  /** Sends the script and all that it has started a signal; false when nothing of it is left. */
  const signalAll = (signal) => {
    try {
      return WINDOWS ? child.kill(signal) : process.kill(-child.pid, signal);
    } catch {
      return false;
    }
  };
  process.on("exit", () => {
    // Also after an error of this command itself: nobody would watch the script any more.
    if (child?.pid !== undefined && !over) signalAll("SIGKILL");
    tryTo(() => removeTask(folder, task.id));
  });
  for (const [signal, number] of Object.entries(SIGNALS)) {
    process.on(signal, () => {
      if (child === undefined) process.exit(128 + number);
      if (stopped === undefined) {
        stopped = { code: 128 + number, at: Date.now(), timer: later(() => signalAll("SIGKILL"), GRACE_MS) };
        signalAll(signal);
      } else if (Date.now() - stopped.at > SAME_SIGNAL_MS) signalAll("SIGKILL");
    });
  }
  try {
    await wait(folder, task);
  } catch (error) {
    if (error.code === undefined) throw error;
    complained = true;
    Object.assign(task, { cores: task.coresWanted, startedAt: Date.now() });
    say(`the notes cannot be kept (${error.message}), so ${task.script} starts without looking at other tasks; NEXORA_TASKS_FOLDER names another folder`);
  }
  child = start({ ...asked, cores: task.cores });
  const ended = new Promise((resolve) => {
    child.on("error", (error) => resolve({ error }));
    child.on("close", (code, signal) => resolve({ code, signal }));
  });
  task.child = child.pid ?? null;
  tryTo(() => writeTask(folder, task));
  const used = await watch(folder, task, ended);
  const { error, code, signal } = await ended;
  if (stopped !== undefined) {
    // npm ends at once, while what the script has started may still be cleaning up. Its cores are free only after that.
    while (!WINDOWS && Date.now() - stopped.at < GRACE_MS && signalAll(0)) await delay(100);
    signalAll("SIGKILL");
    clearTimeout(stopped.timer);
  }
  over = true;
  if (error !== undefined) say(`npm could not be started: ${error.message}`);
  // A run that failed may have ended early, and says nothing about the next one.
  if (code === 0 && stopped === undefined && used.memoryPeak > 0) await remember(folder, call, used);
  process.exitCode = stopped?.code ?? code ?? (signal ? 128 + (os.constants.signals[signal] ?? 0) : 1);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
