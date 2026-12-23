import { randomBytes } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { Dirent } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import { childEnvironment, findProgram, knownSecrets, makeRunFolder, readLog, redact, runChild } from "./child.js";
import type { ChildResult, Env } from "./child.js";
import { assertFree, assertSlug, atFileSystem, entryAt, errnoOf, homeFolder, makeFolder, METADATA_FILE, openProjectsRoot, plainFile, ProjectError, readMetadata, STATE_FOLDER } from "./root.js";

/** Age after which the folders of a run count as left behind when its process cannot be looked up from here. */
const LEFT_BEHIND_MS = 24 * 3_600_000;

/** How much of the end of a log of the project's programs is kept: to redact a MiB of short lines takes seconds. */
const MAX_LOG_BYTES = 256 * 1024;

/**
 * Git by its path, found before any code of a project runs: the folder of programs that a project gets is one it can write
 * to, and what it puts there in the place of Git would vouch for the project.
 */
export function findGit(source: Env): string {
  const git = findProgram("git", source);
  if (git === undefined) throw new ProjectError("GIT_MISSING", "Git is needed to make a project and was not found");
  return git;
}

/** Characters and names that some file system refuses, or reads as another path. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const UNSAFE_NAME = /[\u0000-\u001f\u007f<>:"|?*\\]|[. ]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;

/** The parts of a relative path that stays in the project and means the same on every system; refuses any other. */
function projectPathParts(path: string): string[] {
  const refuse = (why: string): never => {
    throw new ProjectError("PATH_INVALID", `Refusing to write ${JSON.stringify(path)}: ${why}`);
  };
  if (isAbsolute(path)) refuse("it is absolute");
  const parts = path.split("/");
  for (const part of parts) {
    if (part === "" || part === "." || part === "..") refuse("it is not a plain relative path");
    if (UNSAFE_NAME.test(part)) refuse("a part of it is no portable file name");
    if (/^(?:\.git|git~\d+)$/i.test(part)) refuse("Git's own folder is not the scaffold's to write");
  }
  if (parts[0]?.toLowerCase() === "node_modules") refuse("packages are installed, not written");
  const name = parts.at(-1) ?? "";
  if (/^\.env(?:\.|$)/i.test(name) && name !== ".env.example") refuse("a file with development secrets is made by its user, never generated");
  return parts;
}

/**
 * Checks the paths of a project in the order in which they are written, and returns their parts. Besides what
 * projectPathParts refuses, a name can stand in a folder once: on macOS and Windows "Page" and "page" are one name. A dry
 * run asks the same, so it promises no more than the run can do.
 */
export function projectPaths(): (path: string) => string[] {
  /** Every name so far under its key; that of a folder ends in "/". */
  const names = new Map<string, string>();
  return (path) => {
    const parts = projectPathParts(path);
    let key = "";
    for (const [index, part] of parts.entries()) {
      key += `/${part.normalize("NFC").toLowerCase()}`;
      const name = index < parts.length - 1 ? `${part}/` : part;
      const before = names.get(key);
      if (before !== undefined && (before !== name || name === part)) {
        throw new ProjectError("PATH_INVALID", `Refusing to write ${path}: the project has "${before}" already, and on Windows and macOS the case of a name does not count`);
      }
      names.set(key, name);
    }
    return parts;
  };
}

export interface RunOptions {
  timeoutMs: number;
  /** Gives the command the network settings and npm's download cache: only for the install. */
  network?: boolean;
  /** Keeps the output as `<log>.log` in the results of the run. */
  log?: string;
  input?: string;
  /** Variables besides those every command gets. */
  env?: Readonly<Record<string, string>>;
}

/** A project while it is made. */
export interface ProjectWorkspace {
  readonly slug: string;
  /** The project's folder until it is published. */
  readonly path: string;
  /** Relative paths written so far, in order. */
  readonly files: readonly string[];
  /** Writes a new file. Refuses a path that leaves the project, one that exists, and one that differs only in case. */
  write(path: string, content: string | Uint8Array, options?: { executable?: boolean }): void;
  /**
   * Keeps the end of a log that the project's programs wrote, redacted, as `<name>.log` in the results, and returns it; ""
   * when there is none or a link leads to it.
   */
  keepLog(name: string, file: string): string;
  /**
   * Runs a program (npm, node, git or one of the system) in the project's folder with an environment of its own. "git" is
   * the engine's, whatever the project's programs have put into their folders. What still runs when `build` has settled is
   * ended then.
   */
  run(file: string, args: readonly string[], options: RunOptions): Promise<ChildResult>;
}

export interface CreateProjectOptions<T> {
  slug: string;
  /** digestPlan of the plan: tells "already generated" from "slug taken". */
  planDigest: string;
  /** The projects folder the user asked for; `~/nexora-projects` without it. */
  projectsRoot?: string;
  /** Stops the run and the program it runs. */
  signal?: AbortSignal;
  /** Writes, installs, checks and commits the project. Must write METADATA_FILE; throws when the project is not good. */
  build: (workspace: ProjectWorkspace) => Promise<T>;
  /** The engine's own environment and the user's home; tests give others. */
  source?: Env;
  home?: string;
}

export interface CreatedProject<T> {
  path: string;
  warnings: readonly string[];
  /** Folder with the logs of the run; undefined when it wrote none or they could not be kept. */
  results: string | undefined;
  value: T;
}

/** Removes a folder of the engine's own; a link in it is removed, never followed. False when something is left. */
function remove(path: string): boolean {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    return true;
  } catch {
    return false;
  }
}

/** This machine and, on Linux, this container: a process id means something only inside it. */
function processScope(): string {
  try {
    return `${hostname()} ${readlinkSync("/proc/self/ns/pid")}`;
  } catch {
    return hostname();
  }
}

/** What a run writes into its folder first: its process, where that process id holds, and its folder of temporary files. */
const RunRecordSchema = z.object({ pid: z.int().positive(), scope: z.string(), folder: z.string() });
type RunRecord = z.infer<typeof RunRecordSchema>;

/** The record of a run; undefined when it cannot be read or a link stands in its place. */
function recordOf(run: string): RunRecord | undefined {
  try {
    const path = plainFile(run, "run.json");
    return path === undefined ? undefined : RunRecordSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return undefined;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errnoOf(error) === "EPERM";
  }
}

/**
 * Home, temporary files and programs of a run. Outside the projects folder, because the path has to be short: a browser
 * puts a socket into TMPDIR, whose whole path may have about 107 characters. The name follows from the run's id, and
 * the run's record holds the path, so the next run also finds the one of a run that was killed.
 */
const runFolder = (runId: string): string => resolve(tmpdir(), `nx-${runId}`);

/** Removes the folder that a record names. False when it is still there: it cannot be removed, or is no folder of this user with the run's name. */
function removeRunFolder(path: string, runId: string): boolean {
  if (!isAbsolute(path) || basename(path) !== `nx-${runId}`) return false;
  try {
    const entry = entryAt(path);
    return entry === undefined || (entry.isDirectory() && entry.uid === process.getuid?.() && remove(path));
  } catch {
    return false;
  }
}

/** Removes the folders of runs that were killed; those of a run that works stay. */
function removeLeftBehind(runs: string): void {
  for (const name of readdirSync(runs)) {
    const path = join(runs, name);
    const entry = entryAt(path);
    // Only what this module makes: anything else in there is not its to remove.
    if (!/^[0-9a-f]{12}$/.test(name) || entry?.isDirectory() !== true) continue;
    const record = recordOf(path);
    if (record?.scope === processScope() ? isAlive(record.pid) : Date.now() - entry.mtimeMs < LEFT_BEHIND_MS) continue;
    // The record goes last: without it nobody would find the other folder.
    if (removeRunFolder(record?.folder ?? runFolder(name), name)) remove(path);
  }
}

/** Everything below a folder. Its own walk, because Node's recursive one goes through links to folders. */
export function entriesIn(folder: string): Dirent[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [entry, ...entriesIn(join(folder, entry.name))] : [entry]));
}

/**
 * Whether every step of a link stays in the project; the link must lead to something. Step by step, because its end alone
 * proves nothing: a link that leaves the project and comes back leads into another one after the move. The steps are the
 * system's: ".." after a link is the folder above its target.
 */
function staysInside(project: string, link: string): boolean {
  /** Where a link leads; undefined when it leaves the project. */
  const follow = (path: string): string | undefined => {
    const target = readlinkSync(path);
    if (isAbsolute(target)) return undefined;
    let at: string | undefined = dirname(path);
    for (const part of target.split("/").filter((name) => name !== "" && name !== ".")) {
      if (part === ".." && at === project) return undefined;
      at = part === ".." ? dirname(at) : join(at, part);
      if (entryAt(at)?.isSymbolicLink() === true) at = follow(at);
      if (at === undefined) return undefined;
    }
    return at;
  };
  try {
    // Fails for a link to nothing and for a loop, which follow() would not leave.
    realpathSync.native(link);
  } catch {
    return false;
  }
  return follow(link) !== undefined;
}

/** Refuses a project whose folder is not the one the run made: a link in its place would lead every write elsewhere. */
export function assertInPlace(project: string): void {
  if (atFileSystem(`Cannot open ${project}`, () => realpathSync.native(project)) !== project) {
    throw new ProjectError("LINK_LEAVES_PROJECT", "The project's folder was replaced by a link");
  }
}

/** Whether a generated project stands at a path; one that cannot be read counts. */
function isGenerated(path: string): boolean {
  try {
    return readMetadata(path) !== undefined;
  } catch {
    return true;
  }
}

/**
 * Gives the finished project its place in one step. The rename replaces nothing but an empty folder: of two runs one
 * wins, and what someone has put there meanwhile stays.
 */
function publish(root: string, slug: string, planDigest: string, project: string): string {
  assertInPlace(project);
  // Closed to other users again, whatever the checks did to it: the modes of what is in it then do not matter.
  atFileSystem("Cannot set the mode of the project's folder", () => chmodSync(project, 0o700));
  const metadata = readMetadata(project);
  if (metadata?.slug !== slug || metadata.planDigest !== planDigest) {
    throw new ProjectError("NOT_COMPLETE", `The project has no ${METADATA_FILE} of its own`);
  }
  const links = atFileSystem("Cannot look for links in the project", () => entriesIn(project)).filter((entry) => entry.isSymbolicLink());
  const leaving = links.map(({ parentPath, name }) => join(parentPath, name)).find((link) => !staysInside(project, link));
  if (leaving !== undefined) throw new ProjectError("LINK_LEAVES_PROJECT", `${relative(project, leaving)} is a link that leaves the project or leads to nothing`);
  assertFree(root, slug, planDigest);
  const target = join(root, slug);
  try {
    renameSync(project, target);
  } catch (error) {
    if (!["ENOTEMPTY", "EEXIST", "ENOTDIR"].includes(errnoOf(error) ?? "")) {
      throw new ProjectError("FILE_SYSTEM", `Cannot move the project to ${target} (${errnoOf(error)})`, { cause: error });
    }
    throw new ProjectError("PROJECT_EXISTS", `Something was written to ${target} while the project was made; it was left as it is`, { cause: error });
  }
  return target;
}

/**
 * Puts the logs of a run in place of those of the last run of the slug. Those stay when the run has no log, and also when
 * its logs cannot all be written or moved: they are written to a new folder in `own` first, and the earlier ones wait there.
 * When a program of the project has put a link on the way there, nothing is kept. Nor is it for a run that has `made` no
 * project when another one has: the results are and stay those of that run.
 */
function keepResults(logs: ReadonlyMap<string, string>, own: string, root: string, slug: string, made: boolean): string | undefined {
  if (logs.size === 0) return undefined;
  try {
    if (realpathSync.native(own) !== own) return undefined;
    const written = mkdtempSync(join(own, "logs-"));
    for (const [name, text] of logs) writeFileSync(join(written, `${name}.log`), text);
    const target = join(makeFolder(join(root, STATE_FOLDER, "results")), slug);
    // Only now: while the logs were written another run can have made the project.
    if (!made && isGenerated(join(root, slug))) return undefined;
    const earlier = entryAt(target) === undefined ? undefined : join(own, "earlier");
    if (earlier !== undefined) renameSync(target, earlier);
    try {
      renameSync(written, target);
    } catch (error) {
      if (earlier !== undefined) renameSync(earlier, target);
      throw error;
    }
    return target;
  } catch {
    // They only help to find a cause; the outcome of the run is the same without them.
    return undefined;
  }
}

/** Tells a folder from one that was made in its place: a new one can have the inode of the old one, but is changed later. */
function identityOf(folder: string): string | undefined {
  try {
    const { dev, ino, ctimeMs } = lstatSync(folder);
    return `${dev} ${ino} ${ctimeMs}`;
  } catch {
    return undefined;
  }
}

/**
 * Makes a project in a temporary folder next to its place and moves it there in one step, only when `build` has
 * finished. Whatever stands at the place is never changed; an empty folder is used. Rejects with a ProjectError, and then
 * nothing of the project is left, only the redacted logs in `results`.
 */
export async function createProject<T>(options: CreateProjectOptions<T>): Promise<CreatedProject<T>> {
  const { slug, planDigest, signal, source = process.env, home = homeFolder() } = options;
  assertSlug(slug);
  const root = openProjectsRoot(options.projectsRoot, { create: true, home });
  assertFree(root.path, slug, planDigest);
  const git = findGit(source);

  const secrets = knownSecrets(source);
  const state = makeFolder(join(root.path, STATE_FOLDER));
  const runs = makeFolder(join(state, "tmp"));
  const runId = randomBytes(6).toString("hex");
  const own = join(runs, runId);
  const folder = runFolder(runId);
  const project = join(own, "project");
  /**
   * Kept here until the run is over: in a folder the project's programs could change them, or put links in their place, and
   * one that cannot be written would cost the result of its program.
   */
  const logs = new Map<string, string>();
  /** The runs of programs so far; `ended` stops those that `build` leaves behind. */
  const programs: Promise<unknown>[] = [];
  const ended = new AbortController();
  const stop = AbortSignal.any([ended.signal, ...(signal === undefined ? [] : [signal])]);
  const files: string[] = [];
  /** An empty log is none: it leaves those of an earlier run, which may hold a cause. */
  const keep = (name: string, text: string): void => void (text !== "" && logs.set(name, text));
  const partsOf = projectPaths();

  const workspace: ProjectWorkspace = {
    slug,
    path: project,
    files,
    write(path, content, { executable = false } = {}) {
      const parts = partsOf(path);
      assertInPlace(project);
      let at = project;
      for (const [index, part] of parts.entries()) {
        at = join(at, part);
        // Folder by folder, so that a link on the way is met before anything is written behind it.
        if (index < parts.length - 1) makeFolder(at, 0o755);
      }
      // "wx" makes a new file only: it neither replaces one nor follows a link.
      atFileSystem(`Cannot write ${path}`, () => writeFileSync(at, content, { flag: "wx", mode: executable ? 0o755 : 0o644 }));
      files.push(path);
    },
    keepLog(name, file) {
      const at = plainFile(project, file);
      const text = at === undefined ? "" : readLog(at, MAX_LOG_BYTES, secrets);
      keep(name, text);
      return text;
    },
    run(file, args, { timeoutMs, network = false, log, input, env = {} }) {
      const running = (async () => {
        ended.signal.throwIfAborted();
        assertInPlace(project);
        const environment = { ...childEnvironment({ folder, source, home, network }), ...env };
        const result = await runChild(file === "git" ? git : file, args, { cwd: project, env: environment, timeoutMs, signal: stop, secrets, input });
        if (log !== undefined) keep(log, result.output);
        return result;
      })();
      // Whoever waits for it gets its error; when nobody does, it must not end the process.
      running.catch(() => undefined);
      programs.push(running);
      return running;
    },
  };

  let error: unknown;
  let made: { path: string; value: T } | undefined;
  try {
    atFileSystem(`Cannot prepare the run in ${own} and ${folder}`, () => {
      removeLeftBehind(runs);
      mkdirSync(own, { mode: 0o700 });
      const record: RunRecord = { pid: process.pid, scope: processScope(), folder };
      writeFileSync(join(own, "run.json"), JSON.stringify(record));
      makeRunFolder(folder, source);
      mkdirSync(project, { mode: 0o700 });
    });
    signal?.throwIfAborted();
    let value: T;
    try {
      value = await options.build(workspace);
    } finally {
      ended.abort(new Error("the run is over"));
      await Promise.allSettled(programs);
    }
    signal?.throwIfAborted();
    made = { path: publish(root.path, slug, planDigest, project), value };
  } catch (thrown) {
    error = thrown;
  }
  // First, because on a full disk the logs need the space of the project.
  remove(project);
  const kept = keepResults(logs, own, root.path, slug, made !== undefined);
  const identity = kept === undefined ? undefined : identityOf(kept);
  // The record goes last: without it nobody would find the other folder.
  const left = remove(folder) && remove(own) ? [] : [`Not everything of the run could be removed: ${folder}, ${own}`];
  // Removing the folders takes time, in which another run can have put its results there.
  const results = kept !== undefined && identity !== undefined && identityOf(kept) === identity ? kept : undefined;
  if (made !== undefined) return { ...made, warnings: [...root.warnings, ...left], results };

  const stopped = signal?.aborted === true;
  const code = stopped ? "STOPPED" : error instanceof ProjectError ? error.code : "BUILD_FAILED";
  const reason = stopped ? "it was stopped" : error instanceof Error ? error.message : String(error);
  const message = [`The project "${slug}" was not created: ${redact(reason, secrets)}`, ...left].join("\n");
  // Only the text of the error, redacted: whoever prints an error prints its cause, too.
  const cause = error instanceof Error ? redact(error.stack ?? "", secrets) : undefined;
  const details = error instanceof ProjectError ? error.details.map((detail) => redact(detail, secrets)) : [];
  throw new ProjectError(code, message, { cause, details }, results, error);
}

/** Time in which a second signal is taken for the first one again. */
const SAME_SIGNAL_MS = 1000;

/**
 * Turns the first Ctrl-C or termination into an abort, so that the clean-up runs. A later one ends the process at once,
 * but not one that follows within a moment: npm and tsx pass on the Ctrl-C that the terminal has sent to every program.
 */
export function abortOnSignals(): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const names: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
  let first = 0;
  const dispose = (): void => names.forEach((name) => process.removeListener(name, stop));
  function stop(name: NodeJS.Signals): void {
    if (!controller.signal.aborted) {
      first = performance.now();
      controller.abort(new Error(`stopped by ${name}`));
    } else if (performance.now() - first >= SAME_SIGNAL_MS) {
      dispose();
      process.kill(process.pid, name);
    }
  }
  names.forEach((name) => process.on(name, stop));
  return { signal: controller.signal, dispose };
}
