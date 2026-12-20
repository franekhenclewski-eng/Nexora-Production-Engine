#!/usr/bin/env node
/**
 * Entry point of the gated merge (NEXORA-OP-1 §2.5): `npm run merge-pr -- <args>` runs this file.
 *
 * The gate (src/github/merge-pr-cli.ts) judges repository content, but the code and the packages that
 * execute it would otherwise come from the local checkout and its node_modules. This wrapper runs `main`'s
 * gate instead, from a fresh checkout of `main` with `main`'s lockfile:
 *
 *   1. `git fetch --no-tags origin refs/heads/main` (fully qualified: a tag named `main` cannot stand in) and
 *      the full id of the fetched commit (FETCH_HEAD);
 *   2. a new temporary directory (mkdtemp under the OS temp dir) holding exactly that commit's tree
 *      (`git archive <id>` piped into `tar -x`; no .git, no local file);
 *   3. `npm ci --ignore-scripts --no-audit --no-fund` there (main's package-lock.json);
 *   4. main's tsx (the `bin` of node_modules/tsx) on src/github/merge-pr-cli.ts with the arguments passed
 *      through unchanged, cwd = that directory, GIT_DIR = this repository's git dir (the CLI reads the
 *      origin URL from it, the only repository context it uses).
 *
 * Exit code: the CLI's own 0, 1, 2 or 3 (0 merged or ready with --dry-run, 1 not ready, 2 usage or API
 * error, 3 retryable); 2 when steps 1-3 fail, when the CLI is killed by a signal or exits with any other
 * code. The temporary directory is removed in every case (finally; SIGINT, SIGTERM and SIGHUP are forwarded
 * to the running child and then handled like any other failure).
 *
 * Plain Node ESM with node: built-ins only: it must run before any package is installed. Every child
 * process is started with an argument array, never through a shell.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const MAIN_REF = "refs/heads/main";
export const CLI_PATH = "src/github/merge-pr-cli.ts";
export const NPM_CI_ARGS = Object.freeze(["ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
export const FETCH_ARGS = Object.freeze(["fetch", "--no-tags", "--quiet", "origin", MAIN_REF]);
export const RESOLVE_ARGS = Object.freeze(["rev-parse", "--verify", "--end-of-options", "FETCH_HEAD^{commit}"]);
export const GIT_DIR_ARGS = Object.freeze(["rev-parse", "--absolute-git-dir"]);
/** The CLI's documented exit codes, propagated unchanged. */
export const CLI_EXIT_CODES = Object.freeze([0, 1, 2, 3]);
/** Exit code for a failure of the wrapper itself (fetch, checkout, install) or an abnormal CLI exit. */
export const SETUP_FAILED = 2;
export const FORWARDED_SIGNALS = Object.freeze(["SIGINT", "SIGTERM", "SIGHUP"]);

/** A failure of steps 1-3. */
export class SetupError extends Error {}

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** A full git object id (SHA-1 or SHA-256) from command output; throws SetupError otherwise. */
export function parseObjectId(text, what) {
  const id = String(text).trim();
  if (!OBJECT_ID.test(id)) throw new SetupError(`${what}: expected a full object id, got ${JSON.stringify(id)}`);
  return id;
}

/** `git archive` of exactly `sha` as a tar stream. */
export function archiveArgs(sha) {
  return ["archive", "--format=tar", parseObjectId(sha, "archive")];
}

/** `tar` extracting a tar stream from stdin into `dir`. */
export function tarArgs(dir) {
  return ["-x", "-f", "-", "-C", dir];
}

/** The node arguments that run main's gate: tsx's cli entry, the CLI file, then the user's arguments unchanged. */
export function gateArgs(tsxEntry, argv) {
  return [tsxEntry, CLI_PATH, ...argv];
}

/** The environment of the gate: the caller's, with GIT_DIR pointing at this repository's git dir. */
export function gateEnv(env, gitDir) {
  const out = { ...env, GIT_DIR: gitDir };
  delete out.GIT_WORK_TREE;
  return out;
}

/**
 * The absolute path of tsx's cli entry in the checkout `dir`, from the `bin` of node_modules/tsx/package.json.
 * Refuses a bin that leaves the package directory.
 */
export function tsxEntry(dir, read = (path) => readFileSync(path, "utf8")) {
  const pkgDir = join(dir, "node_modules", "tsx");
  let pkg;
  try {
    pkg = JSON.parse(read(join(pkgDir, "package.json")));
  } catch (error) {
    throw new SetupError(`main's tsx is not installed (node_modules/tsx/package.json: ${messageOf(error)})`);
  }
  const bin = typeof pkg?.bin === "string" ? pkg.bin : pkg?.bin?.tsx;
  if (typeof bin !== "string" || bin === "") throw new SetupError("node_modules/tsx/package.json has no tsx bin");
  const entry = resolve(pkgDir, bin);
  if (!entry.startsWith(pkgDir + sep)) throw new SetupError(`the tsx bin ${JSON.stringify(bin)} leaves the package directory`);
  return entry;
}

/**
 * The wrapper's exit code for the CLI's result: its own 0-3 unchanged; 2 for a death by signal or any other
 * code (with the reason in `note`).
 */
export function exitCodeOf(result) {
  const { status, signal } = result;
  if (typeof status === "number" && CLI_EXIT_CODES.includes(status)) return { code: status };
  if (signal) return { code: SETUP_FAILED, note: `the gate was terminated by ${signal}` };
  return { code: SETUP_FAILED, note: `the gate exited with unexpected code ${String(status)}` };
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

/** Checks a finished setup child; throws SetupError unless it exited 0. */
export function requireSuccess(what, result) {
  if (result.status === 0) return result;
  const how = result.signal ? `was terminated by ${result.signal}` : `exited with code ${String(result.status)}`;
  throw new SetupError(`${what} ${how}`);
}

/**
 * Children started by this process, the temporary directories it still holds and the first forwarded signal;
 * used by the default dependencies.
 */
const live = { children: new Set(), dirs: new Set(), signal: undefined };

/**
 * Starts `command` with an argument array (never a shell) and resolves with { status, signal, stdout }
 * (stdout only when `capture`). stdin may be another child's stdout stream.
 */
function spawnChild(command, args, { cwd, env, capture = false, stdin = "ignore", stdout } = {}) {
  return new Promise((resolvePromise, reject) => {
    if (live.signal) {
      reject(new SetupError(`interrupted by ${live.signal}`));
      return;
    }
    const child = spawn(command, args, {
      cwd,
      env: env ?? process.env,
      shell: false,
      windowsHide: true,
      stdio: [stdin, capture ? "pipe" : (stdout ?? "inherit"), "inherit"],
    });
    live.children.add(child);
    let out = "";
    if (capture) {
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        out += chunk;
      });
    }
    child.on("error", (error) => {
      live.children.delete(child);
      reject(new SetupError(`${command}: ${messageOf(error)}`));
    });
    child.on("close", (status, signal) => {
      live.children.delete(child);
      resolvePromise({ status, signal, stdout: out });
    });
  });
}

/** `git archive <sha> | tar -x -C <dir>`, both started with argument arrays. */
async function extractTree(repo, sha, dir) {
  if (live.signal) throw new SetupError(`interrupted by ${live.signal}`);
  const git = spawn("git", archiveArgs(sha), { cwd: repo, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  live.children.add(git);
  const gitDone = new Promise((resolvePromise, reject) => {
    git.on("error", (error) => reject(new SetupError(`git archive: ${messageOf(error)}`)));
    git.on("close", (status, signal) => {
      live.children.delete(git);
      resolvePromise({ status, signal });
    });
  });
  const tarDone = spawnChild("tar", tarArgs(dir), { stdin: git.stdout, stdout: "ignore" });
  // tar holds its own copy of the pipe now. Closing this process's copy lets git's "close" fire and lets git
  // fail (EPIPE) instead of blocking when tar stops reading.
  git.stdout.destroy();
  const [g, t] = await Promise.all([gitDone, tarDone]);
  requireSuccess("git archive", g);
  requireSuccess("tar", t);
}

export const defaultDeps = {
  cwd: () => process.cwd(),
  env: () => process.env,
  execPath: process.execPath,
  log: (line) => process.stderr.write(`${line}\n`),
  mkdtemp: () => {
    const dir = mkdtempSync(join(tmpdir(), "nexora-merge-pr-"));
    live.dirs.add(dir);
    return dir;
  },
  remove: (dir) => {
    rmSync(dir, { recursive: true, force: true });
    live.dirs.delete(dir);
  },
  git: (repo, args, capture = false) => spawnChild("git", args, { cwd: repo, capture, stdout: process.stderr }),
  extract: extractTree,
  // npm's own output goes to stderr: stdout carries only the gate's report.
  install: (dir) => spawnChild("npm", NPM_CI_ARGS, { cwd: dir, stdout: process.stderr }),
  tsxEntry: (dir) => tsxEntry(dir),
  runGate: (command, args, options) => spawnChild(command, args, options),
};

/**
 * Prepares main's gate in a fresh temporary checkout and runs it with `argv`; returns the exit code.
 * The temporary directory is removed whatever happens.
 */
export async function runWrapper(argv, deps = defaultDeps) {
  const repo = deps.cwd();
  let dir;
  try {
    let sha;
    let gitDir;
    let entry;
    try {
      requireSuccess("git fetch origin main", await deps.git(repo, [...FETCH_ARGS]));
      sha = parseObjectId(requireSuccess("git rev-parse FETCH_HEAD", await deps.git(repo, [...RESOLVE_ARGS], true)).stdout, "main's fetched commit");
      gitDir = requireSuccess("git rev-parse --absolute-git-dir", await deps.git(repo, [...GIT_DIR_ARGS], true)).stdout.trim();
      if (gitDir === "") throw new SetupError("git rev-parse --absolute-git-dir printed nothing");
      dir = deps.mkdtemp();
      await deps.extract(repo, sha, dir);
      requireSuccess("npm ci", await deps.install(dir));
      entry = deps.tsxEntry(dir);
    } catch (error) {
      deps.log(`merge-pr: could not prepare main's gate from a fresh checkout: ${messageOf(error)}`);
      return SETUP_FAILED;
    }
    deps.log(`merge-pr: running main's gate (${sha}) from a fresh checkout of main`);
    let result;
    try {
      result = await deps.runGate(deps.execPath, gateArgs(entry, argv), { cwd: dir, env: gateEnv(deps.env(), gitDir) });
    } catch (error) {
      deps.log(`merge-pr: could not run main's gate: ${messageOf(error)}`);
      return SETUP_FAILED;
    }
    const { code, note } = exitCodeOf(result);
    if (note) deps.log(`merge-pr: ${note}`);
    return code;
  } finally {
    if (dir !== undefined) {
      try {
        deps.remove(dir);
      } catch (error) {
        deps.log(`merge-pr: could not remove the temporary checkout ${dir}: ${messageOf(error)}`);
      }
    }
  }
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  // Any way out that is not the normal end below (an exception, an event loop that empties with a step still
  // pending) exits 2, never 0, and still removes the temporary checkout.
  process.exitCode = SETUP_FAILED;
  process.on("exit", () => {
    for (const dir of live.dirs) rmSync(dir, { recursive: true, force: true });
  });
  for (const name of FORWARDED_SIGNALS) {
    process.on(name, () => {
      live.signal ??= name;
      for (const child of live.children) child.kill(name);
    });
  }
  runWrapper(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`merge-pr: ${messageOf(error)}\n`);
      process.exit(SETUP_FAILED);
    },
  );
}
