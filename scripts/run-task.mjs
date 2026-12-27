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
 * among the other programs. It needs Node.js and npm, and sends nothing anywhere. When this command or its npm is ended, it ends
 * the script with all that it has started; only after a SIGKILL of the command, which no program notices, the script goes on.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout as later } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { LIMITS, measure, secondsUsed } from "./machine-load.mjs";
import { estimate, notesFolder, place, PRIORITIES, readRuns, readTasks, removeTask, saveRun, SCRIPTS, withLock, writeTask } from "./machine-tasks.mjs";

/** Longer than for `npm run machine`: what other programs do for a moment only should not decide about a run of minutes. */
const LOOK_MS = 2000;
/** So often in a row a task measures again when others start or end meanwhile; then it takes what it has. */
const LOOKS = 4;
/** A look at the running script every second at first, because many runs are short, and then less often. */
const SAMPLE_MS = { first: 1000, later: 5000 };
const FIRST_SAMPLES = 10;
/** A script that was asked to end gets so long for it. */
const GRACE_MS = 10_000;
/** What a script leaves running when it ends by itself has this time to end, too, before it is ended. */
const LEFT_MS = 2000;
/** One Ctrl+C may arrive twice, from the terminal and from npm. Only a later one means that somebody will not wait. */
const SAME_SIGNAL_MS = 1000;
const WINDOWS = process.platform === "win32";
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15, ...(WINDOWS ? { SIGBREAK: 21 } : { SIGQUIT: 3 }) };

const USAGE = `Usage: npm run task -- [--priority high|normal|low] <script> [<arguments>]\nScripts: ${Object.keys(SCRIPTS).join(", ")}`;

/** What the command line asks for; undefined when it is not understood. */
export function parseTask(args) {
  const [flag, value] = args;
  const [priority, script, rest] = flag === "--priority" ? [value, args[2], args.slice(3)] : ["normal", flag, args.slice(1)];
  return Object.hasOwn(PRIORITIES, priority ?? "") && Object.hasOwn(SCRIPTS, script ?? "") ? { priority, script, args: rest } : undefined;
}

/**
 * The processes in the output of `ps -Ao pid=,ppid=,pgid=,stat=,rss=,pcpu=,comm=`. `used` is secondsUsed(), which only Linux knows:
 * there a process has the seconds of its ended children, too. Test runs start hundreds of programs that end between two looks.
 * A process that is `dead` has ended, and keeps its number until its parent has looked.
 */
export const processList = (output, used) =>
  output.split("\n").flatMap((line) => {
    const [, pid, parent, group, state, kib, cpu, name] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([A-Z]\S*)\s+(\d+)\s+(\d+(?:[.,]\d+)?)\s+(.*?)\s*$/.exec(line) ?? [];
    if (pid === undefined) return [];
    const { seconds, ended, session } = used.size === 0 ? { seconds: null, ended: null, session: null } : (used.get(pid) ?? { seconds: 0, ended: 0, session: null });
    return [{ pid, parent, group, session, began: null, dead: state.startsWith("Z"), name, memoryBytes: Number(kib) * 1024, cores: Number(cpu.replace(",", ".")) / 100, seconds, ended }];
  });

const WINDOWS_LIST =
  "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime,Name,@{n='Began';e={if($_.CreationDate){$_.CreationDate.ToFileTimeUtc()}}} | ConvertTo-Json -Compress";

/**
 * The same from the output of WINDOWS_LIST, whose times are in units of 100 ns. Windows has no groups and forgets ended children,
 * and it soon gives the number of an ended program to another one, so there it counts when a program `began`.
 */
export function windowsProcessList(output) {
  try {
    return JSON.parse(output).map((one) => ({
      pid: String(one.ProcessId),
      parent: String(one.ParentProcessId),
      group: null,
      session: null,
      began: Number(one.Began),
      dead: false,
      name: String(one.Name),
      memoryBytes: Number(one.WorkingSetSize),
      cores: 0,
      seconds: (Number(one.KernelModeTime) + Number(one.UserModeTime)) / 1e7,
      ended: null,
    }));
  } catch {
    return [];
  }
}

/**
 * The process `root` and all that came from it. On Windows a program names its parent also after that one has ended, and then
 * another program may have the number; a real child did not begin before its parent.
 */
export function familyOf(processes, root) {
  const family = processes.filter(({ pid }) => pid === String(root));
  const isChild = (one, member) => one.parent === member.pid && (one.began === null || one.began >= member.began);
  for (const member of family) family.push(...processes.filter((one) => isChild(one, member) && !family.some(({ pid }) => pid === one.pid)));
  return family;
}

/**
 * What has to end with `root`: its family, and what is left of the `earlier` members. A program whose parent has ended belongs to
 * nobody any more, but it keeps its group.
 */
export function membersOf(processes, root, earlier) {
  if (processes.length === 0) return earlier;
  const family = familyOf(processes, root);
  const known = (one) => earlier.some(({ pid, began, group }) => (group === null ? pid === one.pid && began === one.began : group === one.group));
  return processes.filter((one) => !one.dead && (family.includes(one) || known(one)));
}

const sum = (numbers) => numbers.reduce((all, one) => all + one, 0);

/** The cores that `root` and all that came from it used between two lists of processes, which are `seconds` apart. */
export function coresOf(root, before, after, seconds) {
  const family = familyOf(after, root);
  if (family.some((one) => one.seconds === null)) return sum(family.map((one) => one.cores));
  if (family.some((one) => one.ended === null)) return sum(family.map((one) => Math.max(0, one.seconds - (before.find(({ pid }) => pid === one.pid)?.seconds ?? 0)))) / seconds;
  // The seconds of a program that ends move to its parent, so the sum goes on. It falls only when one has left the family.
  const total = (list) => sum(list.map((one) => one.seconds + one.ended));
  return Math.max(0, total(family) - total(familyOf(before, root))) / seconds;
}

/** The cores that programs other than the tasks of `npm run task` used meanwhile. `cpu` is the share that was used in all. */
export const coresOfOthers = (cpu, coresAllowed, tasks, before, after, seconds) =>
  Math.max(0, (cpu ?? 0) * coresAllowed - sum(tasks.filter(({ child }) => child !== null).map(({ child }) => coresOf(child, before, after, seconds))));

/**
 * This process, the shell in which npm has started it, and npm. npm does not always pass on that it was ended, and the shell never
 * does. A shell may also have put this process in its own place; then npm is the parent.
 */
export function chainTo(processes, pid) {
  const find = (id) => processes.find((one) => one.pid === id);
  const parent = find(find(String(pid))?.parent);
  if (parent === undefined) return [];
  return [String(pid), parent.pid, ...(/(?:^|[\\/-])(?:(?:ba|da|z|k|a)?sh|cmd\.exe)$/i.test(parent.name) ? [parent.parent] : [])];
}

/** Whether all of a chainTo() is still there. */
export const isWhole = (processes, chain) =>
  processes.length === 0 || chain.every((id, index) => processes.some(({ pid, parent }) => pid === id && (index === chain.length - 1 || parent === chain[index + 1])));

/** What a run used, for the next ones: its highest numbers, and never less than its average, which also holds what no look has seen. */
export const runOf = (cores, samples, average, seconds) => ({
  cores,
  coresUsed: Math.max(average, ...samples.map((one) => one.cores)),
  memoryPeak: Math.max(...samples.map((one) => one.memoryBytes)),
  seconds,
});

/** An empty list where the system does not say. Then nothing is learned, and the numbers of SCRIPTS stay. */
async function processesNow() {
  const run = async (file, args) => (await promisify(execFile)(file, args, { encoding: "utf8", timeout: 10_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })).stdout;
  try {
    if (WINDOWS) return windowsProcessList(await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_LIST]));
    // In this order: what ends in between is then found in the numbers of its parent, and not nowhere.
    const output = await run("ps", ["-Ao", "pid=,ppid=,pgid=,stat=,rss=,pcpu=,comm="]);
    return processList(output, secondsUsed());
  } catch {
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

/** The free memory, the cores that programs other than the tasks of `npm run task` use, and all processes. */
async function look(tasks) {
  const [before, started] = [await processesNow(), Date.now()];
  const { cpu, coresAllowed, memory } = await measure({ sampleMs: LOOK_MS });
  const [processes, seconds] = [await processesNow(), (Date.now() - started) / 1000];
  return {
    processes,
    coresAllowed,
    coresOthers: coresOfOthers(cpu, coresAllowed, tasks, before, processes, seconds),
    freeBytes: memory.freeBytes,
    keepBytes: Math.max(LIMITS.memoryFree.full * memory.totalBytes, LIMITS.memoryFreeBytes.full),
  };
}

/** Waits until it is the turn of `task`, and notes its cores. */
async function wait(folder, task, chain) {
  let told;
  let changes = 0;
  for (;;) {
    writeTask(folder, task);
    const seen = readTasks(folder);
    const machine = await look(seen);
    // npm was ended. Nobody waits for this task any more.
    if (!isWhole(machine.processes, chain)) process.exit(1);
    let ahead;
    withLock(folder, () => {
      const [tasks, now] = [readTasks(folder, { clean: true }), Date.now()];
      // What has started or ended meanwhile is in the measurement in part, as if other programs had done it.
      changes = runningIds(tasks) === runningIds(seen) ? 0 : changes + 1;
      if (changes > 0 && changes < LOOKS) return;
      if (!tasks.some(({ id }) => id === task.id)) tasks.push(task);
      const starts = place(tasks, machine, now);
      // One after the other in their order, or one that looks more often would overtake. The next one looks again in a moment.
      if (starts.keys().next().value === task.id) {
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
 * sets the priority of the session of `pid`; false when it could not. From an ordinary user Linux takes only about ten such
 * changes a second, for the whole machine, so it is tried again for a while. A session that has a lower priority already, such as
 * that of a task within this one, keeps it.
 */
async function sessionPriority(pid, nice) {
  for (let tries = 0; tries < 50; tries += 1) {
    try {
      const now = Number(readFileSync(`/proc/${pid}/autogroup`, "utf8").trim().split(" ").at(-1));
      if (now >= nice) return true;
      writeFileSync(`/proc/${pid}/autogroup`, String(nice));
      return true;
    } catch (error) {
      // A Linux that does not do so, or a program that has ended already.
      if (error.code !== "EAGAIN") return false;
    }
    await delay(100 + Math.random() * 100, undefined, { ref: false });
  }
  return false;
}

function start({ script, args, cores, priority }) {
  const { nice, windows } = PRIORITIES[priority];
  // The script inherits it. Only an administrator may go back to a better one, so it is never made better here.
  os.setPriority(Math.max(os.getPriority(), WINDOWS ? windows : nice));
  const own = Number.parseInt(process.env.VITEST_MAX_WORKERS ?? "", 10);
  const env = { ...process.env, VITEST_MAX_WORKERS: String(own > 0 ? Math.min(own, cores) : cores) };
  // Without npm above this command: on Windows the npm that comes with Node.js, because the one on the PATH needs a shell.
  const beside = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const npm = process.env.npm_execpath ?? (WINDOWS && existsSync(beside) ? beside : undefined);
  const [program, first] = npm === undefined ? ["npm", []] : [process.execPath, [npm]];
  // A group of its own can be ended as a whole.
  return spawn(program, [...first, "run", script, ...(args.length > 0 ? ["--", ...args] : [])], { env, stdio: ["ignore", "inherit", "inherit"], detached: !WINDOWS });
}

/** Notes again and again what the script uses, and shows `see` all processes. Returns what it used when `ended` is settled. */
async function watch(folder, task, ended, see) {
  const samples = [];
  let [over, last, before] = [false, Date.now(), []];
  void ended.then(() => (over = true));
  const spent = () => secondsUsed().get(String(process.pid))?.ended ?? 0;
  const spentBefore = spent();
  for (let round = 1; ; round += 1) {
    await Promise.race([delay(round <= FIRST_SAMPLES ? SAMPLE_MS.first : SAMPLE_MS.later, undefined, { ref: false }), ended]);
    if (over) break;
    const [after, now] = [await processesNow(), Date.now()];
    if (over) break;
    see(after);
    const family = familyOf(after, task.child);
    if (family.length > 0) {
      task.coresUsed = coresOf(task.child, before, after, (now - last) / 1000);
      task.memoryUsed = sum(family.map((one) => one.memoryBytes));
      // Where the system does not say what ended programs have used, the script counts as one that used all it was given.
      samples.push({ cores: family[0].ended === null ? task.cores : task.coresUsed, memoryBytes: task.memoryUsed });
      [last, before] = [now, after];
    }
    // Also when nothing is known about it: a task that says nothing counts as ended.
    tryTo(() => writeTask(folder, task));
  }
  const seconds = (Date.now() - task.startedAt) / 1000;
  return { samples, run: runOf(task.cores, samples, (spent() - spentBefore) / seconds, seconds) };
}

/** Another task may be at the notes at the same moment, for a very short time. */
async function remember(folder, call, run) {
  let done = false;
  for (let tries = 0; tries < 40 && !done; tries += 1) {
    if (tries > 0) await delay(50);
    tryTo(() => {
      done = true;
      done = withLock(folder, () => saveRun(folder, call, run));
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
  const chain = process.env.npm_lifecycle_event === "task" ? chainTo(await processesNow(), process.pid) : [];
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
  let childEnded = false;
  let over = false;
  let stopped;
  let members = [];
  /** Sends a signal to the script and to all that it has started, each group at once; false when nothing of it is left. */
  const send = (signal) => {
    // On Windows a Ctrl+C has reached every program of the console already, and there is no other way to pass it on.
    if (WINDOWS && ![0, "SIGTERM", "SIGKILL"].includes(signal)) return true;
    let found = false;
    // Windows may soon give the number of an ended program to another one.
    for (const id of new Set([...(WINDOWS && childEnded ? [] : [child.pid]), ...members.map(({ pid, group }) => Number(group ?? pid))])) {
      // 0 and 1 are never the script, and would mean this command's own group and every process there is.
      if (!(id > 1) || id === process.pid) continue;
      try {
        process.kill(WINDOWS ? id : -id, signal);
        found = true;
      } catch {
        // It has ended.
      }
    }
    return found;
  };
  /** Looks again who belongs to the script; false when the system says that nothing of it is left. */
  const renew = (processes) => {
    // The number of an npm that has ended may be that of another program by now.
    members = membersOf(processes, childEnded ? null : child.pid, members);
    return processes.length === 0 || members.length > 0;
  };
  /** Waits until nothing of the script is left, for `ms` at the most; false when something still is. */
  const gone = async (ms) => {
    for (const end = Date.now() + ms; send(0) && renew(await processesNow()); await delay(100)) if (Date.now() >= end) return false;
    return true;
  };
  const endAll = async (signal) => {
    renew(await processesNow());
    if (!over) send(signal);
  };
  const stop = (code, signal) => {
    stopped = { code, at: Date.now(), timer: later(() => void endAll("SIGKILL"), GRACE_MS) };
    void endAll(signal);
  };
  process.on("exit", () => {
    // Also after an error of this command itself: nobody would watch the script any more.
    if (child !== undefined && !over) send("SIGKILL");
    tryTo(() => removeTask(folder, task.id));
  });
  for (const [signal, number] of Object.entries(SIGNALS)) {
    process.on(signal, () => {
      if (child === undefined || over) process.exit(128 + number);
      if (stopped === undefined) stop(128 + number, signal);
      else if (stopped.leftovers) {
        // The script itself is over, and this is the first signal. What it has left has been asked to end already.
        Object.assign(stopped, { code: 128 + number, leftovers: false });
        void endAll("SIGKILL");
      } else if (Date.now() - stopped.at > SAME_SIGNAL_MS) void endAll("SIGKILL");
    });
  }
  try {
    await wait(folder, task, chain);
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
  void ended.then(() => (childEnded = true));
  task.child = child.pid ?? null;
  if (!WINDOWS && child.pid !== undefined) members = [{ pid: String(child.pid), group: String(child.pid) }];
  tryTo(() => writeTask(folder, task));
  const { nice } = PRIORITIES[task.priority];
  const sessions = new Set();
  const prefer = async (pid, session) => {
    if (process.platform !== "linux" || nice === 0 || sessions.has(session)) return;
    sessions.add(session);
    if (!(await sessionPriority(pid, nice))) sessions.delete(session);
  };
  if (child.pid !== undefined) void prefer(child.pid, String(child.pid));
  const { samples, run } = await watch(folder, task, ended, (processes) => {
    renew(processes);
    // check:projects starts its programs in sessions of their own.
    for (const { pid, session } of familyOf(processes, child.pid)) if (session !== null) void prefer(pid, session);
    if (stopped !== undefined || isWhole(processes, chain)) return;
    say(`npm was ended, so ${task.script} is ended, too`);
    stop(128 + SIGNALS.SIGTERM, "SIGTERM");
  });
  const { error, code, signal } = await ended;
  const result = code ?? (signal ? 128 + (os.constants.signals[signal] ?? 0) : 1);
  const good = code === 0 && stopped === undefined;
  if (stopped === undefined && child.pid !== undefined && !(await gone(LEFT_MS)) && stopped === undefined) {
    say(`${task.script} has ended, but not all that it has started; that is ended now`);
    stop(result, "SIGTERM");
    stopped.leftovers = true;
  }
  if (stopped !== undefined) {
    // npm ends at once, while what the script has started may still be cleaning up. Its cores are free only after that.
    if (!(await gone(stopped.at + GRACE_MS - Date.now()))) await endAll("SIGKILL");
    clearTimeout(stopped.timer);
  }
  over = true;
  if (error !== undefined) say(`npm could not be started: ${error.message}`);
  // A run that failed may have ended early, and one that was seen only once says little about the next one.
  if (good && samples.length > 1) await remember(folder, call, run);
  process.exitCode = stopped?.code ?? result;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
