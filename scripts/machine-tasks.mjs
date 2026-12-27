/**
 * How `npm run task` shares the machine between heavy tasks: which waiting task starts next, and with how many cores. Each task
 * keeps a note of itself in one folder of the user, so tasks of several checkouts and sessions know of each other without a
 * program that runs all the time. The decision (place) is made from these notes alone and is the same whoever makes it.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const GIB = 1024 ** 3;

/**
 * `nice` is the priority that the operating system knows. Where two tasks want the same core, one with 0 gets about three
 * times the time of one with 5 and nine times that of one with 10; a core that nobody else wants is free for each of them. So
 * the system itself moves the power, at every moment, and a low task still goes on, or its tests would run into their limits.
 * Windows knows a few classes only (`windows`): there the more important task has the core, and the other one what is left.
 */
export const PRIORITIES = {
  high: { rank: 2, nice: 0, windows: os.constants.priority.PRIORITY_NORMAL },
  normal: { rank: 1, nice: 5, windows: os.constants.priority.PRIORITY_BELOW_NORMAL },
  low: { rank: 0, nice: 10, windows: os.constants.priority.PRIORITY_LOW },
};

/**
 * The npm scripts that `npm run task` starts, with the cores that each can use and the memory it takes with all of them. Only the
 * first run goes by these numbers; the later ones go by what the runs before really used. The list is closed: this is no way to
 * start any other program, least of all one that the guard hook would refuse.
 */
export const SCRIPTS = {
  lint: { cores: 2, memoryBytes: 1.5 * GIB },
  typecheck: { cores: 2, memoryBytes: GIB },
  test: { cores: Infinity, memoryBytes: 3 * GIB },
  build: { cores: 2, memoryBytes: GIB },
  "check:policy": { cores: 1, memoryBytes: GIB / 2 },
  "check:ledger": { cores: 1, memoryBytes: GIB / 2 },
  "check:projects": { cores: 2, memoryBytes: 3 * GIB },
  verify: { cores: Infinity, memoryBytes: 3 * GIB },
};

/**
 * In this time a waiting task moves up by one priority in the order, up to the highest. There the time of waiting decides, so
 * that a low task has its turn at some point however many others come.
 */
const AGING_MS = 10 * 60_000;
/** After this time a task starts though the memory is short, when no other task runs whose end could change that. */
const PATIENCE_MS = 5 * 60_000;
/** A task that has said nothing for so long has ended without a word. It says something every few seconds. */
const SILENT_MS = 60_000;
/** How many runs of a script are remembered, and of how many different calls. */
const RUNS_KEPT = 5;
const CALLS_KEPT = 100;

const sum = (numbers) => numbers.reduce((all, one) => all + one, 0);

/** The memory a task takes with `cores` of the cores it can use: a part for itself, and one for each core. */
const memoryWith = ({ coresWanted, memoryBytes }, cores) => (memoryBytes * (cores + 1)) / (coresWanted + 1);

/** What a script can use, from the last runs of the same call where there are any. */
export function estimate(script, runs, coresAllowed) {
  const most = Math.max(1, Math.min(SCRIPTS[script].cores, Math.ceil(coresAllowed)));
  if (runs.length === 0) return { coresWanted: most, memoryBytes: SCRIPTS[script].memoryBytes, seconds: null };
  // The numbers of a run are its highest ones, because the steps of a script follow each other and the largest one counts. A run
  // that used nearly all it was given could have used more. What a script uses also depends on the workers it was given, so a run
  // with fewer cores counts as it would have been with all of them; else each run would teach the next one to want less.
  const withAll = ({ cores, coresUsed }) => (coresUsed * Math.max(most, cores)) / cores;
  const coresWanted = runs.some(({ cores, coresUsed }) => coresUsed >= 0.8 * cores) ? most : Math.min(most, Math.max(1, Math.ceil(Math.max(...runs.map(withAll)))));
  return {
    coresWanted,
    memoryBytes: Math.round(1.1 * Math.max(...runs.map(({ cores, memoryPeak }) => (memoryPeak * (coresWanted + 1)) / (Math.min(cores, coresWanted) + 1)))),
    seconds: Math.round(sum(runs.map((run) => run.seconds)) / runs.length),
  };
}

/**
 * The waiting tasks that start now, by id and in their order, with their cores. The order is priority, then the time of waiting.
 * - Cores: a task shares only with those of its own priority and above. What lower ones hold counts as free, because the
 *   operating system gives a core to the more important task as soon as it wants it. Tasks of one priority that wait together
 *   share evenly.
 * - Memory: nobody can take it back, so it has to be there for every task, with what the running ones will still take. With
 *   fewer cores a task needs less. When there is too little, no task behind it overtakes, or a large one would wait for ever.
 * The time of waiting changes the order only, and not what a task shares: the operating system knows nothing of it.
 */
export function place(tasks, { coresAllowed, coresOthers, freeBytes, keepBytes }, now) {
  const rank = ({ priority }) => PRIORITIES[priority].rank;
  const running = tasks.filter(({ cores }) => cores !== null);
  const started = running.map((task) => ({ task, cores: task.cores }));
  let memory = freeBytes - keepBytes - sum(running.map((task) => Math.max(0, memoryWith(task, task.cores) - task.memoryUsed)));
  const waiting = tasks
    .filter(({ cores }) => cores === null)
    .map((task) => ({ task, turn: Math.min(PRIORITIES.high.rank, rank(task) + Math.floor((now - task.since) / AGING_MS)), cores: 0 }))
    .sort((a, b) => b.turn - a.turn || a.task.since - b.task.since || (a.task.id < b.task.id ? -1 : 1));
  // Other programs never take all of it: a task whose turn it is goes on with one core.
  const cores = Math.max(1, Math.round(coresAllowed - coresOthers));
  const free = ({ task }) => cores - sum(started.filter((one) => rank(one.task) >= rank(task)).map((one) => one.cores));
  const moreMemory = ({ task, cores: has }) => memoryWith(task, has + 1) - (has === 0 ? 0 : memoryWith(task, has));
  const give = (one) => {
    memory -= moreMemory(one);
    if (one.cores === 0) started.push(one);
    one.cores += 1;
  };
  let short = false;
  for (const turn of new Set(waiting.map((one) => one.turn))) {
    const equals = waiting.filter((one) => one.turn === turn);
    for (const one of equals) {
      if (short || free(one) < 1) continue;
      const alone = started.length === 0 && now - one.task.since >= PATIENCE_MS;
      if (moreMemory(one) <= memory || alone) give(one);
      else short = true;
    }
    for (let given = true; given; ) {
      given = false;
      for (const one of equals) {
        if (one.cores === 0 || one.cores >= one.task.coresWanted || free(one) < 1 || moreMemory(one) > memory) continue;
        give(one);
        given = true;
      }
    }
  }
  return new Map(waiting.filter((one) => one.cores > 0).map((one) => [one.task.id, one.cores]));
}

/** One folder for each user and computer: a home folder may be shared by several computers. */
export const notesFolder = () => process.env.NEXORA_TASKS_FOLDER ?? path.join(os.homedir(), ".cache", "nexora", `tasks-${os.hostname().replace(/[^\w.-]/g, "_")}`);

function jsonOf(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** A reader sees the old text or the new one, never a half. */
function writeJson(file, value) {
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, JSON.stringify(value), { mode: 0o600 });
  for (let tries = 1; ; tries += 1) {
    try {
      return renameSync(part, file);
    } catch (error) {
      // Windows does not replace a file in the moment in which another task reads it.
      if (process.platform === "win32" && tries < 10) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        continue;
      }
      rmSync(part, { force: true });
      throw error;
    }
  }
}

const numbers = (value, names) => names.every((name) => Number.isFinite(value?.[name]));
const isTask = (task) =>
  numbers(task, ["pid", "since", "seen", "coresWanted", "coresUsed", "memoryBytes", "memoryUsed"]) &&
  task.coresWanted >= 1 &&
  typeof task.id === "string" &&
  Object.hasOwn(SCRIPTS, task.script) &&
  Object.hasOwn(PRIORITIES, task.priority) &&
  [task.cores, task.startedAt, task.seconds, task.child].every((value) => value === null || Number.isFinite(value));

function runs(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // The program of another user is there, too.
    return error.code === "EPERM";
  }
}

const taskFile = (folder, id) => path.join(folder, `${id}.task.json`);

/** The tasks that wait or run; a note that its task left behind is passed over, and removed with `clean`. */
export function readTasks(folder, { clean = false } = {}) {
  let names = [];
  try {
    names = readdirSync(folder).filter((name) => name.endsWith(".task.json"));
  } catch {
    // No task has ever been started here.
  }
  return names.flatMap((name) => {
    const file = path.join(folder, name);
    const task = jsonOf(file);
    if (isTask(task) && taskFile(folder, task.id) === file && Date.now() - task.seen < SILENT_MS && runs(task.pid)) return [task];
    if (clean) rmSync(file, { force: true });
    return [];
  });
}

export function writeTask(folder, task) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeJson(taskFile(folder, task.id), { ...task, seen: Date.now() });
}

export const removeTask = (folder, id) => rmSync(taskFile(folder, id), { force: true });

/** Removes a lock when it is still that of `owner`: another one has a file of another name in it, and a folder with a file stays. */
export function dropLock(folder, owner) {
  const lock = path.join(folder, "lock");
  try {
    if (owner !== "") rmSync(path.join(lock, owner), { force: true });
    rmdirSync(lock);
  } catch {
    // It is gone, or it is the lock of another task by now.
  }
}

/** The name in the lock when its owner was ended in the middle, or else null. The name is read first, so it is not that of a later owner. */
function lostOwner(folder) {
  const lock = path.join(folder, "lock");
  try {
    const [owner = ""] = readdirSync(lock);
    return Date.now() - statSync(lock).mtimeMs > SILENT_MS ? owner : null;
  } catch {
    // Its owner has removed it meanwhile.
    return null;
  }
}

/**
 * Runs `work`, which does not wait for anything, while no other task does the same; false when another one is at it. So two
 * tasks never take the same cores and the same memory. `work` reads and writes notes, which takes milliseconds; no task has the
 * lock while its script runs. The lock is a folder with the name of its owner in it. It gets its place with that name, and only
 * where there is no other one. A lock whose owner was ended in the middle is removed after a while.
 */
export function withLock(folder, work) {
  const owner = randomUUID();
  const own = path.join(folder, `lock-${owner}`);
  mkdirSync(own);
  try {
    writeFileSync(path.join(own, owner), "");
    renameSync(own, path.join(folder, "lock"));
  } catch (error) {
    rmSync(own, { recursive: true, force: true });
    // Windows says EPERM where there is another folder.
    if (!["EEXIST", "ENOTEMPTY"].includes(error.code) && !(process.platform === "win32" && error.code === "EPERM")) throw error;
    const lost = lostOwner(folder);
    if (lost !== null) dropLock(folder, lost);
    return false;
  }
  try {
    work();
  } finally {
    dropLock(folder, owner);
  }
  return true;
}

const runsFile = (folder) => path.join(folder, "runs.json");
const isRun = (run) => numbers(run, ["cores", "coresUsed", "memoryPeak", "seconds"]) && run.cores >= 1 && run.memoryPeak > 0;

/** What the last runs of a call used, the newest last. */
export function readRuns(folder, call) {
  const known = jsonOf(runsFile(folder));
  const found = Array.isArray(known) ? known.find((one) => one?.call === call)?.runs : undefined;
  return Array.isArray(found) ? found.filter(isRun) : [];
}

export function saveRun(folder, call, run) {
  const known = jsonOf(runsFile(folder));
  const others = Array.isArray(known) ? known.filter((one) => typeof one?.call === "string" && one.call !== call) : [];
  writeJson(runsFile(folder), [...others, { call, runs: [...readRuns(folder, call), run].slice(-RUNS_KEPT) }].slice(-CALLS_KEPT));
}

const duration = (ms) => (ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

/** One line for each task, those that run first. */
export function describeTasks(tasks, now) {
  return [...tasks]
    .sort((a, b) => Number(a.cores === null) - Number(b.cores === null) || PRIORITIES[b.priority].rank - PRIORITIES[a.priority].rank || a.since - b.since)
    .map(({ script, priority, cores, coresUsed, memoryUsed, since, startedAt, seconds }) =>
      cores === null
        ? `  ${script} (${priority}) waits for ${duration(now - since)}`
        : `  ${script} (${priority}) runs for ${duration(now - startedAt)}${seconds === null ? "" : `, usually ${duration(seconds * 1000)}`}; ${cores} ${cores === 1 ? "core" : "cores"} given, ${coresUsed.toFixed(1)} and ${(memoryUsed / GIB).toFixed(1)} GiB used`,
    );
}
