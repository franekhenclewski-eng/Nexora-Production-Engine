// `npm run task` (scripts/run-task.mjs) as people start it, with small scripts in a folder of their own for each test.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { getPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, type TestContext } from "vitest";
import { readRuns, readTasks, removeTask, type Run, running, saveRun, script, type Task, waiting, withLock, writeTask } from "./machine-task-modules.js";

const until = async (found: () => boolean): Promise<void> => {
  while (!found()) await new Promise((resolve) => setTimeout(resolve, 50));
};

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

/** A folder for notes and one for a repository, and what starts the command there. Nothing of it is left after the test. */
function bench(onTestFinished: TestContext["onTestFinished"]) {
  const base = mkdtempSync(join(tmpdir(), "nexora-task-"));
  const folder = join(base, "notes");
  mkdirSync(folder);
  const started: ChildProcess[] = [];
  onTestFinished(async () => {
    for (const child of started) child.kill();
    await Promise.all(started.map((child) => until(() => child.exitCode !== null || child.signalCode !== null)));
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  });
  const environment = (): NodeJS.ProcessEnv => {
    const env: NodeJS.ProcessEnv = { ...process.env, NEXORA_TASKS_FOLDER: folder };
    delete env["VITEST_MAX_WORKERS"];
    delete env["npm_lifecycle_event"];
    return env;
  };
  const start = (home: string, args: string[], env = environment()) => {
    const child = spawn(process.execPath, [script("run-task.mjs"), ...args], { cwd: home, env, stdio: ["ignore", "pipe", "pipe"] });
    started.push(child);
    const texts = { out: "", err: "" };
    child.stdout.setEncoding("utf8").on("data", (text: string) => (texts.out += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (texts.err += text));
    const ended = new Promise<number | null>((resolve) => child.on("close", resolve));
    return { child, texts, ended };
  };
  return {
    folder,
    environment,
    start,
    /** A repository whose scripts do what a test needs. */
    project: (scripts: Record<string, string>): string => {
      const home = join(base, "project");
      mkdirSync(home);
      for (const [name, code] of Object.entries(scripts)) writeFileSync(join(home, `${name}.mjs`), code);
      writeFileSync(join(home, "package.json"), JSON.stringify({ scripts: Object.fromEntries(Object.keys(scripts).map((name) => [name, `node ${name}.mjs`])) }));
      return home;
    },
    /** So a script starts also on a machine that has little memory left at the moment. */
    small: (...call: string[]): void => saveRun(folder, JSON.stringify(call), { cores: 1, coresUsed: 0.5, memoryPeak: 1024, seconds: 1 }),
    /** As if another task were at the notes. */
    lock: (): void => {
      mkdirSync(join(folder, "lock"));
      writeFileSync(join(folder, "lock", "another"), "");
    },
    notes: (): string[] => readdirSync(folder).filter((name) => name !== "runs.json"),
    /** The note of the task that `child` runs, once it says that the script runs. */
    noteOf: async (child: ChildProcess): Promise<Task> => {
      const find = (): Task | undefined => readTasks(folder).find(({ pid, child: running }) => pid === child.pid && running !== null);
      await until(() => find() !== undefined);
      return find() as Task;
    },
    /** The command below npm, as people start it. */
    startNpm: (home: string) => {
      writeFileSync(join(home, "package.json"), JSON.stringify({ scripts: { task: `node "${script("run-task.mjs")}"`, build: "node build.mjs" } }));
      const npm = spawn("npm", ["run", "task", "--", "build"], { cwd: home, env: environment(), stdio: ["ignore", "pipe", "pipe"] });
      started.push(npm);
      const texts = { all: "" };
      for (const stream of [npm.stdout, npm.stderr]) stream.setEncoding("utf8").on("data", (text: string) => (texts.all += text));
      return { npm, texts };
    },
  };
}

// They mostly wait, so they need not wait for each other.
describe.concurrent("the command", () => {
  it("runs a script with its share, its priority and its arguments, and ends as the script does", async ({ onTestFinished }) => {
    const { folder, project, small, notes, start } = bench(onTestFinished);
    const home = project({
      lint: 'import { spawn } from "node:child_process"; import { getPriority } from "node:os"; import { setTimeout as delay } from "node:timers/promises"; import { readFileSync, existsSync } from "node:fs"; const group = "/proc/self/autogroup"; const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { detached: true, stdio: "ignore" }); await delay(4000); if (existsSync(group)) console.log("detached:" + readFileSync("/proc/" + other.pid + "/autogroup", "utf8").trim()); other.kill(); console.log(JSON.stringify({ workers: process.env.VITEST_MAX_WORKERS, nice: getPriority(), group: existsSync(group) ? readFileSync(group, "utf8").trim() : "", args: process.argv.slice(2) })); process.exitCode = 3;',
    });
    small("lint", "--fix", "a b");
    const { ended, texts } = start(home, ["--priority", "low", "lint", "--fix", "a b"]);
    expect(await ended).toBe(3);
    const told = JSON.parse(texts.out.split("\n").find((line) => line.startsWith("{")) ?? "{}") as { workers: string; nice: number; group: string; args: string[] };
    expect(told.workers).toBe(/lint starts with (\d+)/.exec(texts.err)?.[1]);
    expect(told.args).toEqual(["--fix", "a b"]);
    if (process.platform !== "win32") expect(told.nice).toBe(Math.max(10, getPriority()));
    // Where Linux shares the processor between sessions first, the session of the script has the priority.
    if (told.group !== "") expect(told.group).toMatch(/ nice 10$/);
    // Also for what the script starts in a session of its own.
    if (told.group !== "") expect(texts.out).toMatch(/^detached:.* nice 10$/m);
    expect(texts.err).toMatch(/^task: lint starts with \d+ cores? of [\d.]+, priority low$/m);
    // It leaves nothing behind, and a run that failed teaches nothing.
    expect(notes()).toEqual([]);
    expect(readRuns(folder, '["lint","--fix","a b"]')).toHaveLength(1);
  }, 60_000);

  it("leaves a session alone that has a lower priority already, such as that of a task within a task", async ({ onTestFinished }) => {
    const { project, small, start } = bench(onTestFinished);
    const lower = 'const { readFileSync, writeFileSync } = require("node:fs"); setInterval(() => { try { if (!readFileSync("/proc/self/autogroup", "utf8").endsWith("nice 12\\n") && !globalThis.done) { writeFileSync("/proc/self/autogroup", "12"); globalThis.done = true; } } catch {} }, 20);';
    const home = project({
      lint: `import { spawn } from "node:child_process"; import { setTimeout as delay } from "node:timers/promises"; import { readFileSync, existsSync } from "node:fs"; const other = spawn(process.execPath, ["-e", ${JSON.stringify(lower)}], { detached: true, stdio: "ignore" }); await delay(4000); if (existsSync("/proc/self/autogroup")) console.log("other:" + readFileSync("/proc/" + other.pid + "/autogroup", "utf8").trim()); other.kill();`,
    });
    small("lint");
    const { ended, texts } = start(home, ["lint"]);
    expect(await ended).toBe(0);
    if (existsSync("/proc/self/autogroup")) expect(texts.out).toMatch(/^other:.* nice 12$/m);
  }, 60_000);

  it("does not take more workers than it was told", async ({ onTestFinished }) => {
    const { project, environment, small, start } = bench(onTestFinished);
    small("lint");
    const { ended, texts } = start(project({ lint: 'console.log("workers " + process.env.VITEST_MAX_WORKERS);' }), ["lint"], { ...environment(), VITEST_MAX_WORKERS: "1" });
    expect(await ended).toBe(0);
    expect(texts.out).toContain("workers 1\n");
  }, 60_000);

  it("does not decide while another task does", async ({ onTestFinished }) => {
    const { folder, project, small, start, lock } = bench(onTestFinished);
    small("lint");
    const home = project({ lint: 'console.log("runs");' });
    lock();
    const { ended, texts } = start(home, ["lint"]);
    await new Promise((resolve) => setTimeout(resolve, 6000));
    expect(texts).toEqual({ out: "", err: "" });
    rmSync(join(folder, "lock"), { recursive: true });
    expect(await ended).toBe(0);
    expect(texts.out).toContain("runs");
  }, 60_000);

  it("GF-0221 has no lock while its script runs", async ({ onTestFinished }) => {
    const { folder, project, small, start, noteOf } = bench(onTestFinished);
    small("lint");
    const { child, ended } = start(project({ lint: "setTimeout(() => {}, 3000);" }), ["lint"]);
    await noteOf(child);
    expect(readdirSync(folder)).not.toContain("lock");
    // Any other task can take it at once.
    expect(withLock(folder, () => undefined)).toBe(true);
    expect(await ended).toBe(0);
  }, 60_000);

  for (const [where, hasPs] of [["", true], [", also where the system has no ps", false]] as const) {
    it.runIf(process.platform !== "win32")(`keeps its note alive${where}`, async ({ onTestFinished }) => {
      const { folder, project, environment, small, start, noteOf } = bench(onTestFinished);
      small("lint");
      const home = project({ lint: "setTimeout(() => {}, 5000);" });
      const few = join(home, "few");
      mkdirSync(few);
      for (const name of ["npm", "sh"]) symlinkSync(spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim(), join(few, name));
      symlinkSync(process.execPath, join(few, "node"));
      const { child, ended } = start(home, ["lint"], { ...environment(), ...(hasPs ? {} : { PATH: few }) });
      const { seen = 0, id } = await noteOf(child);
      await until(() => (readTasks(folder).find((one) => one.id === id)?.seen ?? 0) > seen + 2000);
      const { memoryUsed } = await noteOf(child);
      if (hasPs) expect(memoryUsed).toBeGreaterThan(0);
      else expect(memoryUsed).toBe(0);
      expect(await ended).toBe(0);
    }, 60_000);
  }

  it("lets the more important task go first, and learns from a run", async ({ onTestFinished }) => {
    const { folder, project, small, start } = bench(onTestFinished);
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
    if (process.platform === "win32") return;
    expect(readRuns(folder, '["test","high"]')).toHaveLength(2);
    // It has slept nearly all the time. Only Linux knows that no ended program has used more.
    const { cores, coresUsed, memoryPeak, seconds } = readRuns(folder, '["test","high"]')[1] as Run;
    if (process.platform === "linux") expect(coresUsed).toBeLessThan(cores);
    expect(memoryPeak).toBeGreaterThan(1024);
    expect(seconds).toBeGreaterThan(3);
  }, 120_000);

  it("does not overtake a task that comes before it and has not looked yet", async ({ onTestFinished }) => {
    const { folder, project, small, start } = bench(onTestFinished);
    small("lint");
    const first = waiting("first", { priority: "low", since: Date.now() - 60 * 60_000, coresWanted: 1, memoryBytes: 1024 });
    writeTask(folder, first);
    const { ended, texts } = start(project({ lint: "" }), ["--priority", "high", "lint"]);
    await until(() => texts.err.includes("waits for its turn, priority high; 1 other task"));
    removeTask(folder, "first");
    expect(await ended).toBe(0);
  }, 60_000);

  it.runIf(process.platform !== "win32")("gives a script time to clean up when it is ended, and then leaves nothing of it", async ({ onTestFinished }) => {
    const { project, small, notes, start } = bench(onTestFinished);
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

  it.runIf(process.platform !== "win32")("ends a script that does not listen, when it is asked again", async ({ onTestFinished }) => {
    const { project, small, start } = bench(onTestFinished);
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

  it.runIf(process.platform !== "win32")("ends all of a script that does not listen, also what has left its group, after a while", async ({ onTestFinished }) => {
    const { project, small, start } = bench(onTestFinished);
    small("build");
    // The child is in a group of its own, and what has started it ends before the script is ended.
    const home = project({
      build: 'import { spawn } from "node:child_process"; spawn(process.execPath, ["between.mjs"], { stdio: "inherit" }).on("exit", () => console.log("alone")); process.on("SIGINT", () => {}); setInterval(() => {}, 1000);',
      between: PARENT.replace('{ stdio: "inherit" }', '{ stdio: "inherit", detached: true }').replace("setInterval(() => {}, 1000)", "setTimeout(() => process.exit(), 4000)"),
      child: 'process.on("SIGINT", () => console.log("asked")); setInterval(() => {}, 1000);',
    });
    const { child, ended, texts } = start(home, ["build"]);
    await until(() => texts.out.includes("alone"));
    const pid = Number(readFileSync(join(home, "pid"), "utf8"));
    child.kill("SIGINT");
    await until(() => texts.out.includes("asked"));
    expect(isAlive(pid)).toBe(true);
    expect(await ended).toBe(130);
    await until(() => !isAlive(pid));
  }, 60_000);

  it.runIf(process.platform !== "win32")("GF-0220 leaves nothing running of a script that ended by itself", async ({ onTestFinished }) => {
    const { folder, project, small, notes, start } = bench(onTestFinished);
    small("build");
    small("lint");
    // One stays in the group of the script, and one leaves it and does not listen. The script itself does well.
    const home = project({
      build: 'import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs"; const pids = [[], ["deaf"]].map((args) => { const child = spawn(process.execPath, ["child.mjs", ...args], { detached: args.length > 0, stdio: "ignore" }); child.unref(); return child.pid; }); writeFileSync("pids", JSON.stringify(pids)); setTimeout(() => console.log("done"), 4000);',
      child: 'if (process.argv[2] === "deaf") process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);',
      // What ends a moment later by itself is no reason to say anything.
      lint: 'import { spawn } from "node:child_process"; spawn(process.execPath, ["-e", "setTimeout(() => {}, 300)"], { stdio: "ignore" }).unref();',
    });
    const { ended, texts } = start(home, ["build"]);
    expect(await ended).toBe(0);
    expect(texts.out).toContain("done");
    expect(texts.err).toContain("build has ended, but not all that it has started");
    const pids = JSON.parse(readFileSync(join(home, "pids"), "utf8")) as number[];
    expect(pids).toHaveLength(2);
    await until(() => !pids.some(isAlive));
    expect(notes()).toEqual([]);
    expect(readRuns(folder, '["build"]')).toHaveLength(2);
    const quiet = start(home, ["lint"]);
    expect(await quiet.ended).toBe(0);
    expect(quiet.texts.err).not.toContain("has ended");
  }, 60_000);

  it.runIf(process.platform !== "win32")("says that it was interrupted, also when only leftovers of the script run", async ({ onTestFinished }) => {
    const { project, small, start } = bench(onTestFinished);
    small("build");
    const home = project({
      build: 'import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs"; const child = spawn(process.execPath, ["child.mjs"], { stdio: "ignore" }); child.unref(); writeFileSync("pid", String(child.pid)); setTimeout(() => {}, 1000);',
      child: 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);',
    });
    const { child, ended, texts } = start(home, ["build"]);
    await until(() => texts.err.includes("build has ended, but not all"));
    const asked = Date.now();
    child.kill("SIGINT");
    expect(await ended).toBe(130);
    expect(Date.now() - asked).toBeLessThan(5000);
    await until(() => !isAlive(Number(readFileSync(join(home, "pid"), "utf8"))));
  }, 60_000);

  it.runIf(process.platform !== "win32")("ends a script whose npm was ended", async ({ onTestFinished }) => {
    const { project, small, notes, startNpm } = bench(onTestFinished);
    small("build");
    const home = project({ build: PARENT });
    writeFileSync(join(home, "child.mjs"), 'setInterval(() => {}, 1000); console.log("runs");');
    const { npm, texts } = startNpm(home);
    await until(() => texts.all.includes("runs"));
    const pid = Number(readFileSync(join(home, "pid"), "utf8"));
    npm.kill("SIGTERM");
    await until(() => !isAlive(pid) && notes().length === 0);
    expect(texts.all).toContain("npm was ended, so build is ended, too");
  }, 60_000);

  it.runIf(process.platform !== "win32")("does not start a script whose npm was ended without a word", async ({ onTestFinished }) => {
    const { folder, project, small, notes, startNpm } = bench(onTestFinished);
    small("build");
    const home = project({ build: "" });
    const all = running("all", 1e6, { priority: "high" });
    writeTask(folder, all);
    const { npm, texts } = startNpm(home);
    await until(() => texts.all.includes("waits for its turn"));
    npm.kill("SIGKILL");
    await until(() => notes().join() === "all.task.json");
    expect(texts.all).not.toContain("starts");
  }, 60_000);

  it.runIf(process.platform !== "win32")("does not start a script for which nobody waits any more", async ({ onTestFinished }) => {
    const { folder, project, environment, small, notes } = bench(onTestFinished);
    small("build");
    const home = project({ build: "" });
    const all = running("all", 1e6, { priority: "high" });
    writeTask(folder, all);
    // npm starts the command through a shell. That one is ended here, as npm does it, and tells the command nothing.
    const env = { ...environment(), npm_lifecycle_event: "task", NODE: process.execPath, COMMAND: script("run-task.mjs") };
    const shell = spawn("sh", ["-c", '"$NODE" "$COMMAND" build; true'], { cwd: home, env, stdio: ["ignore", "ignore", "pipe"] });
    onTestFinished(() => void shell.kill());
    let errors = "";
    shell.stderr.setEncoding("utf8").on("data", (text: string) => (errors += text));
    await until(() => errors.includes("waits for its turn"));
    shell.kill();
    await until(() => notes().join() === "all.task.json");
    expect(errors).not.toContain("starts");
  }, 60_000);

  it("runs a script, and tells how it ended, also where the notes cannot be kept", async ({ onTestFinished }) => {
    const { project, environment, start } = bench(onTestFinished);
    const home = project({ lint: 'console.log("ran");' });
    writeFileSync(join(home, "file"), "");
    const { ended, texts } = start(home, ["lint"], { ...environment(), NEXORA_TASKS_FOLDER: join(home, "file", "notes") });
    expect(await ended).toBe(0);
    expect(texts.out).toContain("ran");
    expect(texts.err).toContain("the notes cannot be kept");
    expect(texts.err).toContain("lint starts without looking at other tasks");
  }, 60_000);

  it("does not change how a script ends when the notes are lost while it runs", async ({ onTestFinished }) => {
    const { folder, project, small, start } = bench(onTestFinished);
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

  it.runIf(process.platform !== "win32")("ends at once when the script has ended already", async ({ onTestFinished }) => {
    const { project, small, start, lock } = bench(onTestFinished);
    small("lint");
    const { child, ended, texts } = start(project({ lint: 'setTimeout(() => console.log("done"), 3000);' }), ["lint"]);
    await until(() => texts.err.includes("starts"));
    // Another task is at the notes, so the command waits before it can note what the run used.
    lock();
    await until(() => texts.out.includes("done"));
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const asked = Date.now();
    child.kill("SIGINT");
    expect(await ended).toBe(130);
    expect(Date.now() - asked).toBeLessThan(5000);
  }, 60_000);

  it("explains itself when it is not understood", () => {
    const { status, stderr } = spawnSync(process.execPath, [script("run-task.mjs"), "merge-pr", "1"], { encoding: "utf8", env: process.env });
    expect({ status, stderr: stderr.split("\n")[0] }).toEqual({ status: 2, stderr: "Usage: npm run task -- [--priority high|normal|low] <script> [<arguments>]" });
  }, 60_000);
});
