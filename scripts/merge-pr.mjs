#!/usr/bin/env node
/**
 * Entry point of the gated merge (NEXORA-OP-1 §2.5): `npm run merge-pr -- <args>` runs this file.
 *
 * The gate (src/github/merge-pr-cli.ts) judges repository content, but the code and the packages that
 * execute it would otherwise come from the local checkout and its node_modules. This wrapper runs `main`'s
 * gate instead, from a fresh checkout of `main` with `main`'s lockfile:
 *
 *   1. main's commit id as origin advertises it (`git ls-remote origin refs/heads/main`, the one line named exactly
 *      refs/heads/main: a tag or another ref whose name ends in `main` cannot stand in), then `git fetch --no-tags
 *      --no-write-fetch-head origin <that id>` and `git rev-parse --verify <id>^{commit}` with replace refs off,
 *      which must print that same id (a branch tip on origin is a commit; any other answer exits 2). The id is
 *      never read back from state shared by the whole repository: FETCH_HEAD (and a remote-tracking ref) is
 *      rewritten by any other fetch in it, such as an editor's auto-fetch or `git fetch origin <branch>` in another
 *      terminal, so reading it after the fetch could pick up another branch's commit and run that branch's gate
 *      and lockfile as main's; a local refs/replace/<id> (say, to a tag of another commit) would make the peel
 *      print that other commit, so replace refs are off for every object read and the printed id is compared with
 *      the advertised one. The fetch does not write FETCH_HEAD either (git 2.29 or later), so the wrapper does not change
 *      what a concurrent `git fetch ... && git merge FETCH_HEAD` merges. No ref points at the fetched objects
 *      while the run lasts: a `git gc --prune=now` in between makes step 2 fail (exit 2), never read other bytes;
 *   2. a new temporary directory (mkdtemp under the OS temp dir) holding exactly that commit's tree, written
 *      by this file from raw objects (`git cat-file --batch`, replace refs off), each checked against its id
 *      from the commit down. Not `git archive`: that applies the local repository's attributes and
 *      configuration (.git/info/attributes, filter drivers, core.autocrlf, export-ignore), untracked state
 *      that would change or drop main's files. No .git, no local file;
 *   3. `npm ci --include=dev --ignore-scripts --no-audit --no-fund` there (main's package-lock.json; tsx is a
 *      devDependency, and `--include=dev` wins over NODE_ENV=production or an `omit=dev` in the npm config);
 *   4. main's tsx (the `bin` of node_modules/tsx) on src/github/merge-pr-cli.ts with the arguments passed
 *      through unchanged, cwd = that directory, GIT_DIR = this repository's git dir (the CLI reads the
 *      origin URL from it, the only repository context it uses).
 *
 * Steps 3 and 4 get the caller's environment without the variables that load code into node or change how
 * modules and the TypeScript config resolve (CODE_LOADING_ENV: NODE_OPTIONS, NODE_PATH, TSX_TSCONFIG_PATH,
 * ESBUILD_BINARY_PATH, npm's node-options), so they cannot inject local code into main's gate or its install.
 * The wrapper's own process is not covered: `npm run` turns a local .npmrc `node-options` into its
 * NODE_OPTIONS before this file runs (see docs/quality/GUARD-RAILS.md).
 *
 * Executables: `npm run` puts the local node_modules/.bin (and every ancestor directory's, and npm's
 * node-gyp-bin) first on PATH, and a dependency can link a bin named git, gh, npm or node there. So once this
 * file runs, no step looks a program up on that PATH: every child gets the trusted PATH (trustedPathDirs: the
 * caller's PATH without relative entries, entries with a node_modules component and entries inside the local
 * checkout), git and npm are resolved to absolute paths on it, npm's JavaScript entry runs with this process's
 * node (process.execPath, not its `env node` shebang; on Windows the npm-cli.js beside npm's npm.cmd or sh
 * shim, because Node does not start a .cmd without a shell and this file never uses one: npmCommand), the gate
 * runs with process.execPath, and the gh and git that main's gate starts by name are found on the trusted PATH.
 * The package.json script names the node that runs npm (`"$npm_node_execpath"`), not a `node` from PATH.
 *
 * Before this file runs, the local node_modules still decides: `npm run` starts the script line with the `sh`
 * it finds first on that PATH (or with npm's `script-shell` setting), so a bin named `sh` in the local
 * node_modules/.bin runs instead of this file, and nothing here can stop it. check:policy refuses a lockfile
 * whose packages declare a bin npm links as sh, bash, node, npm, npx, git or gh, and a local node_modules/.bin
 * that holds one, but only when it runs with plain node (`node scripts/check-policy.mjs`), not through `npm run`,
 * where a planted sh or node runs in its place, and only when it runs before any step that could run such a bin:
 * a bin installed by an earlier step that runs scripts (npm ci without --ignore-scripts runs install scripts
 * with it, npm run starts every script with it) can hide itself, so a later check passes. CI's verify job
 * therefore runs it with the runner's node before any npm command, installs with `npm ci --ignore-scripts` and
 * runs it again before any `npm run` (check:policy refuses a ci.yml in another order; docs/quality/GUARD-RAILS.md).
 * --ignore-scripts does not stop npm from running a git or packed directory dependency's `prepare` script (npm
 * prepares such a source whatever ignore-scripts says), nor a link target's (a file:<dir> dependency or a
 * workspace folder), in CI's install and in step 3 above alike, so check:policy also refuses every lockfile
 * package that is not a registry tarball with an integrity or part of its parent's bundle, links and local
 * package folders included: with such a lockfile neither install runs a dependency's script. Started directly
 * (`node scripts/merge-pr.mjs <n> ...` from a shell whose PATH has no node_modules/.bin), no shell and no npm
 * run before this file (docs/quality/GUARD-RAILS.md). On Windows, where `npm run merge-pr` may not start (npm
 * runs scripts with cmd.exe, which does not expand `$npm_node_execpath`), start it from PowerShell with an
 * absolute node path, for example `& "$env:ProgramFiles\nodejs\node.exe" scripts\merge-pr.mjs <n>`, never with a
 * bare `node` from cmd.exe in the checkout: cmd.exe looks a bare command up in the current directory (with
 * PATHEXT) before PATH, so a node.cmd, node.bat or node.exe committed at the root of the checked-out branch would
 * run in place of node, before anything in this file runs.
 *
 * Exit code: the CLI's own 0, 1, 2 or 3, unchanged, with the meanings its header gives
 * (src/github/merge-pr-cli.ts): 0 merged at the evaluated head (or ready, with --dry-run); 1 not ready, or not
 * merged after GitHub definitely refused the merge request; 2 a usage, network or API error (nothing was
 * requested), or, once the merge request was sent, a merge state the CLI cannot vouch for (check the PR by hand
 * before reporting or running again: it may have been merged); 3 not ready only for reasons that clear by waiting
 * (retry later). The wrapper itself exits 2 when steps 1-3 fail (before anything is requested from GitHub), when
 * the CLI is killed by a signal or exits with any other code (the merge state is then unknown: check the PR by
 * hand), and when it cannot tell whether it was started directly (startMode "unsure": it says so and runs
 * nothing). It never ends with 0 without the CLI's own 0. The temporary directory is removed in every case
 * (finally; SIGINT, SIGTERM and SIGHUP are forwarded to the running child and then handled like any other failure).
 *
 * Plain Node ESM with node: built-ins only: it must run before any package is installed. Every child
 * process is started with an argument array, never through a shell.
 */
import { spawn } from "node:child_process";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { accessSync, constants as fsConstants, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const MAIN_REF = "refs/heads/main";
export const CLI_PATH = "src/github/merge-pr-cli.ts";
/** `--include=dev`: main's tsx is a devDependency, and the flag wins over NODE_ENV=production and omit=dev. */
export const NPM_CI_ARGS = Object.freeze(["ci", "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
/** Asks origin for its refs/heads/main; the answer is parsed by mainOidFromLsRemote, never read back from local state. */
export const LS_REMOTE_ARGS = Object.freeze(["ls-remote", "--quiet", "origin", MAIN_REF]);
/** Reads raw objects by id from stdin: no filters, no textconv, no end-of-line conversion, no attributes. */
export const CAT_FILE_ARGS = Object.freeze(["cat-file", "--batch"]);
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

/**
 * The id of origin's refs/heads/main from `git ls-remote origin refs/heads/main`: the one line whose ref name is
 * exactly refs/heads/main (ls-remote matches its pattern against the end of a ref name, so
 * refs/heads/x/refs/heads/main matches too). Throws SetupError unless there is exactly one such line.
 */
export function mainOidFromLsRemote(text) {
  const ids = String(text)
    .split("\n")
    .map((line) => line.replace(/\r$/, "").split("\t"))
    .filter((fields) => fields.length === 2 && fields[1] === MAIN_REF)
    .map(([id]) => id);
  if (ids.length !== 1) throw new SetupError(`git ls-remote origin ${MAIN_REF}: expected exactly one ${MAIN_REF}, found ${ids.length}`);
  return parseObjectId(ids[0], "main's commit on origin");
}

/**
 * Fetches main's commit by its id (from mainOidFromLsRemote) without writing FETCH_HEAD: the wrapper neither
 * reads nor writes anything that another fetch in the repository rewrites.
 */
export function fetchArgs(oid) {
  return ["fetch", "--no-tags", "--quiet", "--no-write-fetch-head", "origin", parseObjectId(oid, "main's commit on origin")];
}

/**
 * Checks that the fetched id names a commit in the local object store and prints its id. runWrapper runs it
 * with objectReadEnv (replace refs off) and requires the printed id to be the advertised one.
 */
export function resolveArgs(oid) {
  return ["rev-parse", "--verify", "--end-of-options", `${parseObjectId(oid, "main's commit on origin")}^{commit}`];
}

/**
 * The environment of `git cat-file` and of resolveArgs' `git rev-parse`: the caller's with replace refs (refs/replace/*, local state that would
 * substitute other objects for main's) switched off. Raw objects are never filtered, smudged or converted, so
 * no attribute or configuration of the local repository changes what is read; the hashes are checked anyway.
 */
export function objectReadEnv(env) {
  return { ...env, GIT_NO_REPLACE_OBJECTS: "1" };
}

/** The hash algorithm of a full object id: SHA-256 for 64 hex digits, SHA-1 for 40. */
export function hashAlgorithmOf(oid) {
  return parseObjectId(oid, "object").length === 64 ? "sha256" : "sha1";
}

/** The id git gives an object of `type` with the bytes `data`, with `oid`'s hash algorithm. */
export function objectIdOf(type, data, oid) {
  return createHash(hashAlgorithmOf(oid)).update(`${type} ${data.length}\0`).update(data).digest("hex");
}

/**
 * Parses the output of `git cat-file --batch` for `oids` (in order): each `<oid> <type> <size>\n<bytes>\n`.
 * Throws SetupError for a missing object, an object of another type than requested, a malformed record, or
 * bytes whose hash is not the requested id (a tampered or replaced object in the local object store).
 */
export function parseBatch(buffer, requests) {
  const out = [];
  let pos = 0;
  for (const { oid, type } of requests) {
    const nl = buffer.indexOf(0x0a, pos);
    if (nl < 0) throw new SetupError(`git cat-file: truncated output before ${oid}`);
    const header = buffer.toString("utf8", pos, nl).split(" ");
    if (header[0] !== oid) throw new SetupError(`git cat-file: expected ${oid}, got ${JSON.stringify(header.join(" "))}`);
    if (header[1] === "missing" || header.length !== 3) throw new SetupError(`main's object ${oid} is missing from the local repository`);
    if (header[1] !== type) throw new SetupError(`main's object ${oid} is a ${header[1]}, expected a ${type}`);
    if (!/^(?:0|[1-9][0-9]*)$/.test(header[2])) throw new SetupError(`git cat-file: bad size for ${oid}`);
    const size = Number(header[2]);
    const end = nl + 1 + size;
    if (end >= buffer.length || buffer[end] !== 0x0a) throw new SetupError(`git cat-file: truncated object ${oid}`);
    const data = buffer.subarray(nl + 1, end);
    if (objectIdOf(type, data, oid) !== oid) throw new SetupError(`main's object ${oid} does not match its id in the local repository`);
    out.push(data);
    pos = end + 1;
  }
  if (pos !== buffer.length) throw new SetupError("git cat-file: unexpected trailing output");
  return out;
}

/** The root tree id of a commit object (its first line, `tree <id>`). */
export function commitTree(data, oid) {
  const match = /^tree ([0-9a-f]+)\n/.exec(data.toString("utf8", 0, Math.min(data.length, 200)));
  if (!match || match[1].length !== oid.length) throw new SetupError(`main's commit ${oid} has no tree line`);
  return match[1];
}

/** The entry kinds of a tree, by git mode; any other mode is refused. */
export const TREE_MODES = Object.freeze({ 40000: "tree", 100644: "file", 100755: "executable", 120000: "symlink", 160000: "gitlink" });

/**
 * Parses a tree object: repeated `<mode> <name>\0<raw id>`. Names must be one plain path component
 * (not empty, `.`, `..` or `.git` in any case, no `/` or `\`, valid UTF-8), as git itself requires to check one out.
 */
export function parseTree(data, oid) {
  const idBytes = oid.length / 2;
  const entries = [];
  let pos = 0;
  while (pos < data.length) {
    const sp = data.indexOf(0x20, pos);
    const nul = sp < 0 ? -1 : data.indexOf(0x00, sp + 1);
    if (sp < 0 || nul < 0 || nul + 1 + idBytes > data.length) throw new SetupError(`main's tree ${oid} is malformed`);
    const mode = data.toString("latin1", pos, sp);
    const raw = data.subarray(sp + 1, nul);
    const name = raw.toString("utf8");
    const kind = Object.hasOwn(TREE_MODES, mode) ? TREE_MODES[mode] : undefined;
    if (!kind) throw new SetupError(`main's tree ${oid} has an entry with the unsupported mode ${JSON.stringify(mode)}`);
    if (!Buffer.from(name, "utf8").equals(raw) || name === "" || name === "." || name === ".." || name.toLowerCase() === ".git" || /[/\\]/.test(name)) {
      throw new SetupError(`main's tree ${oid} has an entry with the unsafe name ${JSON.stringify(name)}`);
    }
    entries.push({ kind, name, oid: data.toString("hex", nul + 1, nul + 1 + idBytes) });
    pos = nul + 1 + idBytes;
  }
  return entries;
}

/**
 * Writes exactly the tree of commit `sha` into the empty directory `dir`, reading raw objects with
 * `readObjects(requests)` (an array of { oid, type } -> their verified bytes, in order) one tree level at a
 * time. Every object is checked against its id, from the commit down, so the files written are main's bytes:
 * no filter, smudge, end-of-line conversion, export-ignore or export-subst, and no local object stands in.
 * Files are created exclusively (never through an existing path); a gitlink becomes an empty directory.
 */
export async function writeCommitTree(sha, dir, readObjects) {
  parseObjectId(sha, "main's commit");
  const [commit] = await readObjects([{ oid: sha, type: "commit" }]);
  let level = [{ oid: commitTree(commit, sha), type: "tree", path: dir }];
  while (level.length > 0) {
    const objects = await readObjects(level.map(({ oid, type }) => ({ oid, type })));
    const next = [];
    level.forEach((item, i) => {
      const data = objects[i];
      if (item.type === "blob") {
        if (item.kind === "symlink") symlinkSync(data.toString("utf8"), item.path);
        else writeFileSync(item.path, data, { flag: "wx", mode: item.kind === "executable" ? 0o755 : 0o644 });
        return;
      }
      for (const entry of parseTree(data, item.oid)) {
        const path = join(item.path, entry.name);
        if (entry.kind === "tree") {
          mkdirSync(path);
          next.push({ oid: entry.oid, type: "tree", path });
        } else if (entry.kind === "gitlink") {
          mkdirSync(path);
        } else {
          next.push({ oid: entry.oid, type: "blob", kind: entry.kind, path });
        }
      }
    });
    level = next;
  }
}

/** The node arguments that run main's gate: tsx's cli entry, the CLI file, then the user's arguments unchanged. */
export function gateArgs(tsxEntry, argv) {
  return [tsxEntry, CLI_PATH, ...argv];
}

/**
 * Environment variables that load code into a node process or change how its modules or its TypeScript config
 * resolve: node's preload options and module path, tsx's tsconfig, esbuild's binary, and npm's `node-options`
 * (npm reads `npm_config_*` in any case, with `-` or `_`). Kept out of npm ci and main's gate.
 */
export const CODE_LOADING_ENV = Object.freeze(["NODE_OPTIONS", "NODE_PATH", "TSX_TSCONFIG_PATH", "ESBUILD_BINARY_PATH", "npm_config_node_options"]);

const envKey = (name) => name.toLowerCase().replace(/-/g, "_");
const CODE_LOADING_KEYS = new Set(CODE_LOADING_ENV.map(envKey));

/** The caller's environment without CODE_LOADING_ENV (compared case-insensitively, `-` as `_`); a new object. */
export function childEnv(env) {
  const out = {};
  for (const [name, value] of Object.entries(env)) {
    if (!CODE_LOADING_KEYS.has(envKey(name))) out[name] = value;
  }
  return out;
}

/** The environment of `npm ci` in the fresh checkout: the caller's without the code-loading variables. */
export function installEnv(env) {
  return childEnv(env);
}

/**
 * The environment of the gate: the caller's without the code-loading variables, with GIT_DIR pointing at this
 * repository's git dir and no GIT_WORK_TREE.
 */
export function gateEnv(env, gitDir) {
  const out = { ...childEnv(env), GIT_DIR: gitDir };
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

/** The local checkout this file belongs to (the parent of scripts/). */
export const LOCAL_CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The name of the PATH variable in `env` (on Windows it may be spelled in any case). */
export function pathKey(env, platform = process.platform) {
  if (platform !== "win32") return "PATH";
  return Object.keys(env).find((name) => name.toUpperCase() === "PATH") ?? "Path";
}

/** The real path of `path`, or its resolved form when it does not exist. */
function realOrResolved(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * Whether the absolute `path` cannot be trusted to hold the programs the gated merge runs: it has a
 * node_modules component (a package's bins, npm's node-gyp-bin) or lies in (or is) one of `roots` (the local
 * checkout). A root of `/` makes every path untrusted.
 */
export function isUntrustedLocation(path, roots) {
  return path.split(/[\\/]+/).some((part) => part.toLowerCase() === "node_modules") || isInside(path, roots);
}

/** Whether the absolute `path` is one of `roots` or lies in one. */
export function isInside(path, roots) {
  return roots.some((root) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep));
}

/**
 * The local checkout's directories, as given and as real paths: the current directory and the checkout this
 * file belongs to.
 */
export function localRoots(cwd, checkout = LOCAL_CHECKOUT, real = realOrResolved) {
  return [...new Set([cwd, checkout].flatMap((dir) => [resolve(dir), real(dir)]))];
}

/**
 * The trusted directories of a PATH value, in order and without duplicates: absolute entries only (an empty
 * or relative entry means the current directory), none in an untrusted location, as given or as a real path.
 */
export function trustedPathDirs(pathValue, roots, real = realOrResolved) {
  const out = [];
  for (const entry of String(pathValue ?? "").split(delimiter)) {
    if (entry === "" || !isAbsolute(entry)) continue;
    const dir = resolve(entry);
    if (isUntrustedLocation(dir, roots) || isUntrustedLocation(real(dir), roots)) continue;
    if (!out.includes(dir)) out.push(dir);
  }
  return out;
}

function isExecutableFile(path) {
  try {
    if (!statSync(path).isFile()) return false;
    if (process.platform !== "win32") accessSync(path, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The first executable file `name` in `dirs` whose real path is not in the local checkout (`roots`); undefined
 * when there is none. The real path may have a node_modules component: a globally installed npm links its bin
 * into the prefix's lib/node_modules, and `dirs` (trustedPathDirs) already leaves out every node_modules
 * directory on PATH. Each name in `extensions` is tried in order in each directory (trustedTools passes PATHEXT's on
 * Windows, and only the empty one elsewhere).
 */
export function findExecutable(name, dirs, roots, { isExecutable = isExecutableFile, real = realOrResolved, extensions = [""] } = {}) {
  for (const dir of dirs) {
    for (const extension of extensions) {
      const candidate = join(dir, name + extension);
      if (isExecutable(candidate) && !isInside(real(candidate), roots)) return candidate;
    }
  }
  return undefined;
}

function isFileAt(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Extensions Windows (CreateProcess, libuv) starts without a shell: Node refuses .bat/.cmd then (CVE-2024-27980). */
const WINDOWS_PROGRAM = /\.(?:exe|com)$/i;

/**
 * How to start the npm found at `npmPath` without a shell, as { command, args }:
 *  - its real path is a JavaScript file (a global install links its bin to lib/node_modules/npm/bin/npm-cli.js):
 *    that file run by `execPath`, so its `env node` shebang does not search PATH;
 *  - otherwise, off Windows or for a Windows .exe/.com (Volta's npm.exe): `npmPath` itself;
 *  - on Windows, a shim (npm.cmd, npm.bat, npm.ps1, or the extensionless sh script the Node installer and
 *    `npm i -g npm` put beside them): Node 22 refuses to start a .cmd/.bat with shell:false (spawn EINVAL), libuv
 *    cannot start the sh script (ENOENT), and a shell would reparse the arguments. So the JavaScript entry the shim
 *    itself runs, node_modules/npm/bin/npm-cli.js beside the shim (the Node installer's directory and an npm prefix
 *    lay it out so), is run by `execPath`: it must be a file whose real path is not in the local checkout (`roots`).
 *    When there is none, SetupError with a clear message: the wrapper never falls back to a shell.
 * Unlike npm.cmd in the Node installer's directory, this does not switch to a newer npm installed in the global
 * prefix (npm-prefix.js): it runs the npm that was found on the trusted PATH.
 */
export function npmCommand(npmPath, roots, { execPath = process.execPath, platform = process.platform, real = realOrResolved, isFile = isFileAt } = {}) {
  const entry = real(npmPath);
  if (/\.[cm]?js$/i.test(entry)) return { command: execPath, args: [entry] };
  if (platform !== "win32" || WINDOWS_PROGRAM.test(entry)) return { command: npmPath, args: [] };
  const cli = join(dirname(npmPath), "node_modules", "npm", "bin", "npm-cli.js");
  if (isFile(cli) && !isInside(real(cli), roots)) return { command: execPath, args: [real(cli)] };
  throw new SetupError(
    `npm (${npmPath}) is a Windows shim that Node cannot start without a shell (spawn EINVAL or ENOENT), and ${cli}, the JavaScript entry it runs, was not found outside the local checkout: the gated merge does not start npm through a shell`,
  );
}

/**
 * The programs the wrapper runs and the environment every child gets: `env` with PATH reduced to its trusted
 * directories (the gate's gh and git are looked up there), git's absolute path, and npm as a command line
 * (npmCommand: its JavaScript entry run by `execPath` where there is one, so no shebang or shim searches PATH and
 * no shell starts; otherwise npm's absolute path). On Windows only PATHEXT's extensions are tried, in its order
 * (not the bare name first: that is npm's extensionless sh script), and git only as a .exe or .com, the programs
 * Node starts without a shell. Throws SetupError when git or npm is not on the trusted PATH or cannot be started.
 */
export function trustedTools(env, roots, { execPath = process.execPath, platform = process.platform, isExecutable, isFile, real = realOrResolved } = {}) {
  const key = pathKey(env, platform);
  const dirs = trustedPathDirs(env[key], roots, real);
  const pathext = String(env[Object.keys(env).find((name) => name.toUpperCase() === "PATHEXT") ?? "PATHEXT"] ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const find = (name, extensions) => {
    const found = findExecutable(name, dirs, roots, { isExecutable, real, extensions });
    if (!found) throw new SetupError(`${name} was not found on PATH outside node_modules directories and the local checkout`);
    return found;
  };
  const git = find("git", platform === "win32" ? pathext.filter((ext) => WINDOWS_PROGRAM.test(ext)) : [""]);
  const npm = npmCommand(find("npm", platform === "win32" ? pathext : [""]), roots, { execPath, platform, real, isFile });
  return { git, npm, env: { ...env, [key]: dirs.join(delimiter) } };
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

/**
 * `git cat-file --batch` (`tools.git`, `tools.env`) for `requests` (an array of { oid, type }) in the
 * repository `repo`, replace refs off; resolves with each object's bytes, checked against its id (parseBatch).
 */
function catFileBatch(tools, repo, requests) {
  return new Promise((resolvePromise, reject) => {
    if (live.signal) {
      reject(new SetupError(`interrupted by ${live.signal}`));
      return;
    }
    const child = spawn(tools.git, [...CAT_FILE_ARGS], {
      cwd: repo,
      env: objectReadEnv(tools.env),
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "inherit"],
    });
    live.children.add(child);
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    // A git that exits early closes its stdin; the exit status below reports the failure.
    child.stdin.on("error", () => {});
    child.on("error", (error) => {
      live.children.delete(child);
      reject(new SetupError(`git cat-file: ${messageOf(error)}`));
    });
    child.on("close", (status, signal) => {
      live.children.delete(child);
      try {
        requireSuccess("git cat-file", { status, signal });
        resolvePromise(parseBatch(Buffer.concat(chunks), requests));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(requests.map(({ oid }) => `${parseObjectId(oid, "object")}\n`).join(""));
  });
}

/** Writes exactly main's commit `sha` from the repository `repo` into `dir` (writeCommitTree over cat-file). */
function extractTree(tools, repo, sha, dir) {
  return writeCommitTree(sha, dir, (requests) => catFileBatch(tools, repo, requests));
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
  tools: (env, repo) => trustedTools(env, localRoots(repo)),
  git: (tools, repo, args, capture = false) => spawnChild(tools.git, args, { cwd: repo, env: tools.env, capture, stdout: process.stderr }),
  extract: extractTree,
  // npm's own output goes to stderr: stdout carries only the gate's report.
  install: (tools, dir, env) => spawnChild(tools.npm.command, [...tools.npm.args, ...NPM_CI_ARGS], { cwd: dir, env, stdout: process.stderr }),
  tsxEntry: (dir) => tsxEntry(dir),
  runGate: (command, args, options) => spawnChild(command, args, options),
};

/**
 * Prepares main's gate in a fresh temporary checkout and runs it with `argv`; returns the exit code.
 * Every child runs a program resolved on the trusted PATH and gets that PATH (deps.tools).
 * The temporary directory is removed whatever happens.
 */
export async function runWrapper(argv, deps = defaultDeps) {
  const repo = deps.cwd();
  let dir;
  try {
    let tools;
    let sha;
    let gitDir;
    let entry;
    try {
      tools = deps.tools(deps.env(), repo);
      const advertised = mainOidFromLsRemote(requireSuccess("git ls-remote origin main", await deps.git(tools, repo, [...LS_REMOTE_ARGS], true)).stdout);
      requireSuccess("git fetch origin main", await deps.git(tools, repo, fetchArgs(advertised)));
      // Replace refs off, and the peel must print the advertised id itself: a local refs/replace/<id> naming a tag
      // of another commit would otherwise make that other commit's gate and lockfile run as main's.
      const resolved = await deps.git({ ...tools, env: objectReadEnv(tools.env) }, repo, resolveArgs(advertised), true);
      sha = parseObjectId(requireSuccess("git rev-parse main's fetched commit", resolved).stdout, "main's fetched commit");
      if (sha !== advertised) throw new SetupError(`git rev-parse main's fetched commit printed ${sha}, not the commit origin advertises (${advertised})`);
      gitDir = requireSuccess("git rev-parse --absolute-git-dir", await deps.git(tools, repo, [...GIT_DIR_ARGS], true)).stdout.trim();
      if (gitDir === "") throw new SetupError("git rev-parse --absolute-git-dir printed nothing");
      dir = deps.mkdtemp();
      await deps.extract(tools, repo, sha, dir);
      requireSuccess("npm ci", await deps.install(tools, dir, installEnv(tools.env)));
      entry = deps.tsxEntry(dir);
    } catch (error) {
      deps.log(`merge-pr: could not prepare main's gate from a fresh checkout: ${messageOf(error)}`);
      return SETUP_FAILED;
    }
    deps.log(`merge-pr: running main's gate (${sha}) from a fresh checkout of main`);
    let result;
    try {
      result = await deps.runGate(deps.execPath, gateArgs(entry, argv), { cwd: dir, env: gateEnv(tools.env, gitDir) });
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

/**
 * How this module was loaded: "run" when it is the program that was started, "imported" when another program
 * (a test) imported it, "unsure" when that cannot be told. `moduleUrl` is import.meta.url, `entry` process.argv[1]
 * and `isMain` import.meta.main (undefined before Node 22.18).
 *
 * "run" when Node says it is the main module, or when the real paths of both sides are the same file: with
 * --preserve-symlinks-main (also from NODE_OPTIONS) import.meta.url keeps a symlinked path, so comparing it with
 * the real path of argv[1] alone would miss its own start, and a loader that imports the file it was given
 * (argv[1] = this file) leaves import.meta.main false. "unsure" when neither holds but argv[1] names a file
 * called like this one (a real path that cannot be read, a link the comparison does not see through): then the
 * wrapper says so and exits 2 instead of ending with a silent 0, the code callers read as "merged".
 */
export function startMode(moduleUrl, entry, isMain, real = realpathSync) {
  if (isMain === true) return "run";
  if (!entry) return "imported";
  const own = fileURLToPath(moduleUrl);
  try {
    if (real(own) === real(entry)) return "run";
  } catch {
    // An unreadable path: decided by the name below.
  }
  return basename(entry) === basename(own) ? "unsure" : "imported";
}

const START_MODE = startMode(import.meta.url, process.argv[1], import.meta.main);

if (START_MODE === "unsure") {
  process.stderr.write(
    `merge-pr: could not tell whether ${process.argv[1]} is this file (${fileURLToPath(import.meta.url)}) started directly, so nothing was run and nothing was requested; start it again as \`npm run merge-pr -- <n>\`, or directly with node from a shell whose PATH has no node_modules/.bin; on Windows, where \`npm run merge-pr\` may not start, start it from PowerShell with an absolute path to node.exe, never with a bare \`node\` from cmd.exe in the checkout (this file's header and docs/quality/GUARD-RAILS.md say why)\n`,
  );
  process.exitCode = SETUP_FAILED;
} else if (START_MODE === "run") {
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
