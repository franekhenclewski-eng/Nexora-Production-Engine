#!/usr/bin/env node
/**
 * Graphify findings ledger CLI (NEXORA-OP-1 §11, docs/quality/GRAPHIFY-LEDGER.md).
 *
 *   npm run graphify:triage -- <review.json> [--head <sha>] [--update] [--date YYYY-MM-DD] [--ledger <path>]
 *   npm run check:ledger                       (= --check-evidence)
 *   npm run check:ledger -- --since <commit>   (= --check-evidence --since <commit>)
 *
 * <review.json> holds the PR's review comments
 * (`gh api --paginate "repos/{o}/{r}/pulls/{n}/comments?per_page=100"`: every page is needed;
 * preferred: complete and keyed), the Graphify `review_status({ repository, pr_number })` output, or
 * `{ head_sha, findings }`. The triage is for the review of the CURRENT head (`git rev-parse HEAD`) unless
 * --head names another commit; without a review of that head it fails, because an older review proves
 * nothing about the current code (report Graphify as pending). --update records every review in the
 * input, oldest first, in the ledger. The tool changes one status only: an entry closed as false-positive
 * without user-decision: evidence is reopened (open, blocking, reason appended to its notes) when a review
 * gates it as blocking (GF-0045), and its duplicates are reopened with it, also one the user dismissed. The
 * report lists them under "Reopened by this update" and "Duplicates reopened with their canonical entry"
 * (without --update the report already shows such an entry as known-open, to be reopened by --update, not as a
 * resolved recurrence, and names its duplicates). Resolving a finding is done by hand, with evidence. Each
 * review is dated by its own date (the comments' or review_status's); --date (a real calendar date, YYYY-MM-DD) is
 * only the fallback for a review that carries none, and today's date is the last resort.
 *
 * --check-evidence runs the tests cited as evidence and fails unless every test:, doc: and commit:
 * evidence holds.
 *
 * With --since <commit> it checks something else instead, and runs no test: the changes between the ledger at the
 * merge base of <commit> and HEAD and the ledger in the working tree (checkTransitions in ledger-registry.ts): no
 * entry, head, key or history item removed, a resolved entry's status or state changed only with a history item (a
 * reopen, a duplicate link, stale or not-actionable set or removed), and no recurrence of a resolved entry left
 * unclassified.
 *
 * --update also records, after each review, what ledger-registry.ts adds (recordRegistry): a pending recurrence
 * for a keyed re-post of a resolved finding on a new commit, and state reopened with a history item for a
 * reopened entry. The report ends with the recurrences still to classify.
 *
 * --update never loses a concurrent update: it holds an exclusive lock file (`<ledger>.lock`) while it
 * reads, updates and writes the ledger, and before writing it checks that the ledger bytes are still
 * the ones it read (a writer that ignores the lock, e.g. a hand edit or a checkout). If they changed,
 * it writes nothing and asks to re-run; otherwise it writes a temporary file in the same directory
 * and renames it over the ledger, so readers never see a half-written file. A lock left by a crashed
 * run (dead pid on this host, or older than STALE_LOCK_MS) is taken over atomically, and a run only
 * ever removes its own lock (pid + random token). The lock, a stale lock moved aside and the
 * temporary file of the default ledger are gitignored.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, linkSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { checkEvidence, citedTestFiles, gitCommitLookup, runCitedTests } from "./graphify-evidence.js";
import { type Ledger, isIsoDate, parseLedger, parseReviews, recordReview, renderTriage, reopenedEntries, triage } from "./graphify-ledger.js";
import { checkTransitions, recordRegistry, renderPendingRecurrences } from "./ledger-registry.js";

export const DEFAULT_LEDGER = "docs/quality/graphify-ledger.json";

const USAGE =
  "usage: graphify-triage <review.json> [--head <sha>] [--update] [--date YYYY-MM-DD] [--ledger <path>] | graphify-triage --check-evidence [--since <commit>] [--ledger <path>]";

export interface RunResult {
  output: string;
  updated: boolean;
  ok: boolean;
}

export interface RunOptions {
  /** Called with --update after the new ledger is computed, just before the write (tests simulate a concurrent writer here). */
  beforeWrite?: () => void;
  /** Hooks of the ledger lock (tests simulate a concurrent stale-lock takeover with them). */
  lock?: LockHooks;
}

export interface LockHooks {
  /** Called after a lock was judged stale and before it is moved aside for the takeover. */
  beforeTakeover?: () => void;
}

/** A lock older than this is left over from a crashed run and may be taken over. */
export const STALE_LOCK_MS = 10 * 60 * 1000;

/** The lock file of a ledger (gitignored for the default ledger). */
export const lockFileFor = (ledgerPath: string): string => `${ledgerPath}.lock`;

/** Unique name a stale lock is moved to while one contender takes it over (gitignored). */
export const staleLockAsideFor = (lockPath: string, token: string): string => `${lockPath}.${process.pid}.${token}.stale`;

/** Unique temporary file, in the ledger's directory, that is renamed over the ledger (gitignored). */
export const tempFileFor = (ledgerPath: string): string =>
  join(dirname(ledgerPath), `.${basename(ledgerPath)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : undefined;
}

/** Owner recorded in a lock file. */
interface LockOwner {
  pid?: unknown;
  host?: unknown;
  token?: unknown;
}

function readLockOwner(lockPath: string): LockOwner | undefined {
  try {
    const owner: unknown = JSON.parse(readFileSync(lockPath, "utf8"));
    return typeof owner === "object" && owner !== null ? (owner as LockOwner) : undefined;
  } catch {
    return undefined; // missing, unreadable or half-written
  }
}

/** True when the lock's owner is gone: a dead process on this host, or older than STALE_LOCK_MS. */
function lockIsStale(lockPath: string): boolean {
  let ageMs: number;
  try {
    ageMs = Date.now() - statSync(lockPath).mtimeMs;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return true; // released meanwhile
    throw error;
  }
  if (ageMs > STALE_LOCK_MS) return true;
  // An unreadable or half-written lock is judged by its age alone.
  const owner = readLockOwner(lockPath);
  if (owner?.host === hostname() && typeof owner.pid === "number" && Number.isInteger(owner.pid) && owner.pid > 0) {
    try {
      process.kill(owner.pid, 0);
    } catch (error) {
      return errorCode(error) === "ESRCH";
    }
  }
  return false;
}

/**
 * Take a stale lock over atomically. Two contenders may both judge the same lock stale; removing it
 * and creating a new one would let the slower contender delete the lock the faster one has just
 * created, and both would hold it. Instead the lock is renamed to a name unique to this contender
 * (only one rename of a given file succeeds) and its staleness is checked again on the moved file:
 * if another contender had already replaced it with a live lock, that lock is put back with link()
 * (atomic, never replacing a lock created meanwhile) and the takeover fails. Returns true when the
 * lock path is free to be created with O_EXCL (which still decides between contenders).
 */
function takeOverStaleLock(lockPath: string, token: string, hooks: LockHooks): boolean {
  if (!lockIsStale(lockPath)) return false;
  hooks.beforeTakeover?.();
  const aside = staleLockAsideFor(lockPath, token);
  try {
    renameSync(lockPath, aside);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return true; // released or moved aside by another contender
    throw error;
  }
  try {
    if (lockIsStale(aside)) return true;
    // Another contender's live lock was moved: restore it unless a third one has created a lock since.
    try {
      linkSync(aside, lockPath);
    } catch (error) {
      if (errorCode(error) !== "EEXIST") renameSync(aside, lockPath); // no hard links on this file system
    }
    return false;
  } finally {
    rmSync(aside, { force: true });
  }
}

/**
 * Take the exclusive ledger lock (O_EXCL, holding this process's pid and a random token); returns its
 * release function, which removes the lock only while it still holds that pid and token, so a run
 * whose lock was taken over as stale never deletes the lock of the run that holds it now.
 */
export function acquireLedgerLock(lockPath: string, hooks: LockHooks = {}): () => void {
  const token = randomBytes(16).toString("hex");
  const host = hostname();
  for (let attempt = 0; ; attempt++) {
    try {
      const fd = openSync(lockPath, "wx");
      try {
        writeFileSync(fd, JSON.stringify({ pid: process.pid, host, token, createdAt: new Date().toISOString() }));
      } finally {
        closeSync(fd);
      }
      return () => {
        const owner = readLockOwner(lockPath);
        if (owner?.pid === process.pid && owner.host === host && owner.token === token) rmSync(lockPath, { force: true });
      };
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
      if (attempt === 0 && takeOverStaleLock(lockPath, token, hooks)) continue;
      throw new Error(
        `the ledger is locked by another graphify-triage --update (${lockPath}): re-run when it has finished ` +
          "(remove the lock file only if no other triage is running)",
        { cause: error },
      );
    }
  }
}

/**
 * Replace the ledger with `content` only if it still holds the bytes hashed as `expectedHash`:
 * write a temporary file in the same directory, then rename it atomically over the ledger.
 */
function writeIfUnchanged(ledgerPath: string, expectedHash: string, content: string, displayPath: string): void {
  let current: Buffer | undefined;
  try {
    current = readFileSync(ledgerPath);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
  if (!current || sha256(current) !== expectedHash) {
    throw new Error(
      `${displayPath} changed while this triage was running (another update was saved meanwhile): nothing was written; re-run graphify-triage --update`,
    );
  }
  const temp = tempFileFor(ledgerPath);
  try {
    writeFileSync(temp, content, { encoding: "utf8", flag: "wx" });
    renameSync(temp, ledgerPath);
  } finally {
    rmSync(temp, { force: true });
  }
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Parse the bytes of a JSON input file. A leading UTF-8 BOM (as some Windows editors write) is
 * dropped. Bytes that are not valid UTF-8 are refused: decoding them to U+FFFD would let --update
 * write the damage over the original. Every error names what the file is and its path, with the
 * original error, where there is one, as `cause`.
 */
export function parseJsonBytes(bytes: Buffer, path: string, what: string): unknown {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const utf32le = utf16 && bytes[0] === 0xff && bytes[2] === 0 && bytes[3] === 0;
  if (utf32le) throw new Error(`the ${what} ${path} is encoded as UTF-32: save it as UTF-8`);
  if (utf16) throw new Error(`the ${what} ${path} is encoded as UTF-16: save it as UTF-8`);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    throw new Error(`the ${what} ${path} is not valid UTF-8: save it as UTF-8`, { cause: error });
  }
  try {
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (error) {
    throw new Error(`the ${what} ${path} is not valid JSON: ${messageOf(error)}`, { cause: error });
  }
}

/** Read an input file; a read error names what the file is and its path, with the original error as `cause`. */
function readInput(path: string, what: string): Buffer {
  try {
    return readFileSync(path);
  } catch (error) {
    throw new Error(`cannot read the ${what} ${path}: ${messageOf(error)}`, { cause: error });
  }
}

/** Read and parse a JSON input file (see parseJsonBytes); errors name what the file is and its path. */
export function readJson(path: string, what: string): unknown {
  return parseJsonBytes(readInput(path, what), path, what);
}

/** Validate a parsed input file; a validation error names what the file is and its path, with the original error as `cause`. */
function validated<T>(path: string, what: string, value: unknown, parse: (value: unknown) => T): T {
  try {
    return parse(value);
  } catch (error) {
    throw new Error(`the ${what} ${path} is invalid: ${messageOf(error)}`, { cause: error });
  }
}

/** Read and validate a ledger file; errors name the file. */
export function readLedger(path: string): Ledger {
  return validated(path, "ledger", readJson(path, "ledger"), parseLedger);
}

/** The ledger at the merge base of `since` and HEAD, with that commit; every failure throws (fail closed). */
function ledgerAtMergeBase(cwd: string, since: string, ledgerPath: string): { commit: string; ledger: Ledger } {
  const git = (what: string, ...args: string[]): Buffer => {
    const r = spawnSync("git", args, { cwd, maxBuffer: 256 * 1024 * 1024 });
    if (r.error || r.status !== 0) {
      const detail = r.error?.message ?? r.stderr.toString("utf8").trim();
      throw new Error(`--since ${since}: ${what}${detail ? `: ${detail}` : ""}`, { cause: r.error });
    }
    return r.stdout;
  };
  const line = (bytes: Buffer) => bytes.toString("utf8").trim();
  const commit = line(git("not a commit of this repository", "rev-parse", "--verify", "--end-of-options", `${since}^{commit}`));
  const base = line(git("no common commit with HEAD (a shallow clone has too little history)", "merge-base", commit, "HEAD"));
  // `<commit>:./<path>` is read relative to the working directory of git.
  const spec = `${base}:./${relative(cwd, ledgerPath).split(sep).join("/")}`;
  const bytes = git("cannot read the ledger there", "show", spec);
  return { commit: base, ledger: validated(spec, "ledger", parseJsonBytes(bytes, spec, "ledger"), parseLedger) };
}

/** `--check-evidence --since <commit>`: the changes of the ledger since the merge base, without re-running evidence. */
function runTransitionCheck(cwd: string, since: string, ledgerPath: string): RunResult {
  const ledger = readLedger(ledgerPath);
  const base = ledgerAtMergeBase(cwd, since, ledgerPath);
  const problems = checkTransitions(base.ledger, ledger);
  const lines = problems.map((p) => `✗ ${p.id}: ${p.problem}`);
  const compared = `since ${base.commit.slice(0, 7)} (${base.ledger.entries.length} → ${ledger.entries.length} entries)`;
  lines.push(
    problems.length === 0
      ? `Graphify ledger changes ${compared} are allowed. The evidence was not re-run: npm run check:ledger does that.`
      : `Graphify ledger transition check failed ${compared}: ${problems.length} problem(s) (docs/quality/GRAPHIFY-LEDGER.md "Transitions").`,
  );
  return { output: `${lines.join("\n")}\n`, updated: false, ok: problems.length === 0 };
}

function currentHead(cwd: string): string | undefined {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

function withPendingRecurrences(report: string, ledger: Ledger): string {
  const pending = renderPendingRecurrences(ledger);
  return pending ? `${report}\n${pending}` : report;
}

export function run(argv: string[], cwd = process.cwd(), options: RunOptions = {}): RunResult {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      ledger: { type: "string", default: DEFAULT_LEDGER },
      update: { type: "boolean", default: false },
      head: { type: "string" },
      date: { type: "string" },
      "check-evidence": { type: "boolean", default: false },
      since: { type: "string" },
    },
  });
  const ledgerPath = resolve(cwd, values.ledger);
  if (values.date !== undefined && !isIsoDate(values.date)) {
    throw new Error(`--date must be a real calendar date YYYY-MM-DD, got ${JSON.stringify(values.date)}\n${USAGE}`);
  }

  if (values.since !== undefined && !(values["check-evidence"] && values.since.trim())) throw new Error(USAGE);
  if (values["check-evidence"]) {
    if (positionals.length > 0) throw new Error(USAGE);
    if (values.since !== undefined) return runTransitionCheck(cwd, values.since, ledgerPath);
    const ledger = readLedger(ledgerPath);
    const lookup = gitCommitLookup(cwd);
    let commitsUnchecked = 0;
    const problems = checkEvidence(ledger, {
      root: cwd,
      testResults: runCitedTests(cwd, citedTestFiles(ledger)),
      commitExists: (sha) => {
        const exists = lookup(sha);
        if (exists === undefined) commitsUnchecked++;
        return exists;
      },
    });
    const resolved = ledger.entries.filter((e) => e.status !== "open").length;
    const lines = problems.map((p) => `✗ ${p.id}: ${p.evidence} — ${p.problem}`);
    lines.push(
      problems.length === 0
        ? `Graphify ledger evidence holds: ${ledger.entries.length} entries, ${resolved} resolved, ${ledger.entries.length - resolved} open.`
        : `Graphify ledger evidence check failed: ${problems.length} problem(s).`,
    );
    if (commitsUnchecked > 0) lines.push(`Note: ${commitsUnchecked} commit: evidence not checked (no full git history here).`);
    return { output: `${lines.join("\n")}\n`, updated: false, ok: problems.length === 0 };
  }

  const reviewPath = positionals[0];
  if (!reviewPath || positionals.length > 1) throw new Error(USAGE);
  const reviewFile = resolve(cwd, reviewPath);
  const reviews = validated(reviewFile, "review", readJson(reviewFile, "review"), parseReviews);
  if (reviews.length === 0) throw new Error("no Graphify findings in the input");
  const wanted = values.head ?? currentHead(cwd);
  if (!wanted) throw new Error("cannot determine the current head (not a git checkout): pass --head <sha>");
  const review = reviews.find((r) => r.headSha.startsWith(wanted) || wanted.startsWith(r.headSha));
  if (!review) {
    throw new Error(
      `no Graphify review of ${wanted.slice(0, 7)} in the input (reviewed: ${reviews.map((r) => r.headSha.slice(0, 7)).join(", ")}). ` +
        "An older review proves nothing about this head: report Graphify as pending, or pass --head to triage an older review.",
    );
  }
  if (!values.update) {
    const ledger = readLedger(ledgerPath);
    return { output: withPendingRecurrences(renderTriage(triage(ledger, review)), ledger), updated: false, ok: true };
  }
  // A missing ledger is reported as such, not as a lock file that cannot be created; the read that
  // counts is the one under the lock.
  readInput(ledgerPath, "ledger");
  const release = acquireLedgerLock(lockFileFor(ledgerPath), options.lock);
  try {
    const original = readInput(ledgerPath, "ledger");
    const ledger = validated(ledgerPath, "ledger", parseJsonBytes(original, ledgerPath, "ledger"), parseLedger);
    const today = new Date().toISOString().slice(0, 10);
    // A review's own date wins: --date must not re-date every review in the input to one day.
    const next = reviews.reduce((acc, r) => {
      const seenAt = r.seenAt ?? values.date ?? today;
      return recordRegistry(acc, recordReview(acc, r, seenAt), r, seenAt);
    }, ledger);
    // Rendered from the ledger before the update (a finding recorded now still reads as new), with the
    // entries the update reopened (GF-0045) shown as they are now: open, blocking, and why.
    const output = withPendingRecurrences(renderTriage(triage(ledger, review), { reopened: reopenedEntries(ledger, next) }), next);
    options.beforeWrite?.();
    writeIfUnchanged(ledgerPath, sha256(original), `${JSON.stringify(next, null, 2)}\n`, values.ledger);
    return { output: `${output}\nLedger updated: ${values.ledger}\n`, updated: true, ok: true };
  } finally {
    release();
  }
}

function invokedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  try {
    const result = run(process.argv.slice(2));
    process.stdout.write(result.output);
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`graphify-triage: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
