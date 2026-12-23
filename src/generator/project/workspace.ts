import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { childEnvironment, knownSecrets, makeRunFolder, redact, runChild } from "./child.js";
import type { ChildResult, Env } from "./child.js";
import { assertFree, assertSlug, entryAt, errnoOf, makeFolder, METADATA_FILE, openProjectsRoot, ProjectError, readMetadata, STATE_FOLDER } from "./root.js";

/** Age after which the folders of a run count as left behind when its process cannot be looked up from here. */
const LEFT_BEHIND_MS = 24 * 3_600_000;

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
  /** Keeps a text, redacted, as `<name>.log` in the results of the run. */
  keepLog(name: string, text: string): void;
  /** Runs a program (npm, node, git or one of the system) in the project's folder with an environment of its own. */
  run(file: string, args: readonly string[], options: RunOptions): Promise<ChildResult>;
}

export interface CreateProjectOptions<T> {
  slug: string;
  /** digestPlan of the plan: tells "already generated" from "slug taken". */
  planDigest: string;
  /** The projects folder the user asked for; `~/nexora-projects` without it. */
  projectsRoot?: string;
  /** Names the folders of the run: 12 hexadecimal digits. */
  runId?: string;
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
  files: readonly string[];
  warnings: readonly string[];
  /** Folder with the logs of the run; undefined when it could not be kept. */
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

/** The process of a run, written into its folder first; undefined when it cannot be read or looked up from here. */
function processOf(run: string): number | undefined {
  try {
    const { pid, scope } = JSON.parse(readFileSync(join(run, "run.json"), "utf8")) as { pid: number; scope: string };
    return scope === processScope() && Number.isInteger(pid) && pid > 0 ? pid : undefined;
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
 * puts a socket into TMPDIR, whose whole path may have about 107 characters. The name follows from the run's id, so
 * the next run also finds the one of a run that was killed.
 */
const runFolder = (runId: string): string => join(tmpdir(), `nx-${runId}`);

/** Removes the folders of runs that were killed; those of a run that works stay. */
function removeLeftBehind(runs: string): void {
  for (const name of readdirSync(runs)) {
    const path = join(runs, name);
    const entry = entryAt(path);
    // Only what this module makes: anything else in there is not its to remove.
    if (!/^[0-9a-f]{12}$/.test(name) || entry?.isDirectory() !== true) continue;
    const pid = processOf(path);
    if (pid === undefined ? Date.now() - entry.mtimeMs < LEFT_BEHIND_MS : isAlive(pid)) continue;
    if (remove(runFolder(name))) remove(path);
  }
}

/** The links below a folder. Its own walk, because Node's recursive one goes through links to folders. */
function linksIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isSymbolicLink() ? [path] : entry.isDirectory() ? linksIn(path) : [];
  });
}

/**
 * Refuses a link that leads out of the project; an absolute one would lead nowhere once the project has its place. By the
 * system's own realpath: Node's shortens "link/.." before it follows the link, which leads elsewhere.
 */
function assertLinksStayInside(project: string): void {
  const inside = realpathSync.native(project) + sep;
  for (const path of linksIn(project)) {
    const target = readlinkSync(path);
    let end: string;
    try {
      end = realpathSync.native(path);
    } catch {
      end = resolve(realpathSync.native(dirname(path)), target);
    }
    if (isAbsolute(target) || !(end + sep).startsWith(inside)) {
      throw new ProjectError("LINK_LEAVES_PROJECT", `${relative(project, path)} is a link that leaves the project`);
    }
  }
}

/**
 * Gives the finished project its place in one step. The rename replaces nothing but an empty folder: of two runs one
 * wins, and what someone has put there meanwhile stays.
 */
function publish(root: string, slug: string, planDigest: string, project: string): string {
  const metadata = readMetadata(project);
  if (metadata?.slug !== slug || metadata.planDigest !== planDigest) {
    throw new ProjectError("NOT_COMPLETE", `The project has no ${METADATA_FILE} of its own`);
  }
  assertLinksStayInside(project);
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

/** Puts the logs of a run in place of those of the last run of the slug. */
function keepResults(from: string, state: string, slug: string): string | undefined {
  try {
    const target = join(makeFolder(join(state, "results")), slug);
    remove(target);
    renameSync(from, target);
    return target;
  } catch {
    // They only help to find a cause; the outcome of the run is the same without them.
    return undefined;
  }
}

/**
 * Makes a project in a temporary folder next to its place and moves it there in one step, only when `build` has
 * finished. Whatever stands at the place is never changed; an empty folder is used. Rejects with a ProjectError, and then
 * nothing of the project is left, only the redacted logs in `results`.
 */
export async function createProject<T>(options: CreateProjectOptions<T>): Promise<CreatedProject<T>> {
  const { slug, planDigest, signal, runId = randomBytes(6).toString("hex"), source = process.env, home = homedir() } = options;
  assertSlug(slug);
  const root = openProjectsRoot(options.projectsRoot, { create: true, home });
  assertFree(root.path, slug, planDigest);

  const secrets = knownSecrets(source);
  const state = makeFolder(join(root.path, STATE_FOLDER));
  const runs = makeFolder(join(state, "tmp"));
  const own = join(runs, runId);
  const folder = runFolder(runId);
  const project = join(own, "project");
  const logs = join(own, "logs");
  const files: string[] = [];
  const spelled = new Map<string, string>();

  const workspace: ProjectWorkspace = {
    slug,
    path: project,
    files,
    write(path, content, { executable = false } = {}) {
      const parts = projectPathParts(path);
      let at = project;
      let key = "";
      for (const [index, part] of parts.entries()) {
        key += `/${part.normalize("NFC").toLowerCase()}`;
        const before = spelled.get(key);
        if (before !== undefined && before !== part) throw new ProjectError("PATH_INVALID", `Refusing to write ${path}: "${before}" and "${part}" are one name on Windows and macOS`);
        spelled.set(key, part);
        at = join(at, part);
        // Folder by folder, so that a link on the way is met before anything is written behind it.
        if (index < parts.length - 1) makeFolder(at, 0o755);
      }
      try {
        // "wx" makes a new file only: it neither replaces one nor follows a link.
        writeFileSync(at, content, { flag: "wx", mode: executable ? 0o755 : 0o644 });
      } catch (error) {
        throw new ProjectError("FILE_SYSTEM", `Cannot write ${path} (${errnoOf(error)})`, { cause: error });
      }
      files.push(path);
    },
    keepLog(name, text) {
      writeFileSync(join(logs, `${name}.log`), redact(text, secrets));
    },
    async run(file, args, { timeoutMs, network = false, log, input, env = {} }) {
      const environment = { ...childEnvironment({ folder, source, home, network }), ...env };
      const result = await runChild(file, args, { cwd: project, env: environment, timeoutMs, signal, secrets, input });
      if (log !== undefined) workspace.keepLog(log, result.output);
      return result;
    },
  };

  let error: unknown;
  let made: { path: string; value: T } | undefined;
  try {
    removeLeftBehind(runs);
    mkdirSync(own, { mode: 0o700 });
    writeFileSync(join(own, "run.json"), JSON.stringify({ pid: process.pid, scope: processScope() }));
    makeRunFolder(folder, source);
    for (const path of [project, logs]) mkdirSync(path, { mode: 0o700 });
    signal?.throwIfAborted();
    const value = await options.build(workspace);
    signal?.throwIfAborted();
    made = { path: publish(root.path, slug, planDigest, project), value };
  } catch (thrown) {
    error = thrown;
  }
  const taken = error instanceof ProjectError && error.code === "PROJECT_EXISTS";
  // The last results are then those of the run that made the project.
  const results = taken ? undefined : keepResults(logs, state, slug);
  // The record goes last: without it nobody would find the other folder.
  const clean = remove(folder) && remove(own);
  if (made !== undefined) return { ...made, files, warnings: root.warnings, results };

  const stopped = signal?.aborted === true;
  const code = stopped ? "STOPPED" : error instanceof ProjectError ? error.code : "BUILD_FAILED";
  const reason = stopped ? "it was stopped" : error instanceof Error ? error.message : String(error);
  const left = clean ? "" : `\nNot everything of the run could be removed: ${folder}, ${own}`;
  throw new ProjectError(code, `The project "${slug}" was not created: ${redact(reason, secrets)}${left}`, { cause: error }, results);
}

/** Turns the first Ctrl-C or termination into an abort, so that the clean-up runs. A second one ends the process at once. */
export function abortOnSignals(): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const names: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
  const dispose = (): void => names.forEach((name) => process.removeListener(name, stop));
  function stop(name: NodeJS.Signals): void {
    dispose();
    controller.abort(new Error(`stopped by ${name}`));
  }
  names.forEach((name) => process.on(name, stop));
  return { signal: controller.signal, dispose };
}
