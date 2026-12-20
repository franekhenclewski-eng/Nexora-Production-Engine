#!/usr/bin/env node
/**
 * The gated merge (NEXORA-OP-1 §2.5): the only way the agent merges a pull request into `main`.
 *
 *   npm run merge-pr -- <pr-number> [--head <sha>] [--method merge|squash] [--dry-run]
 *   npm run merge-pr -- <pr-number> --head <full-sha> --user-authorized '<their words, verbatim>' [--method …] [--dry-run]
 *
 * It reads the PR, the check runs and commit statuses of its head, the PR's reviews, review comments
 * and changed files, the Graphify app's check runs on the PR's earlier commits (newest first, only until
 * one holds a settled review, and only when the head has no completed review made for this PR), the rules active on `main`, main's commit (refs/heads/main, never the ambiguous
 * `main`) and the gate files at that commit, the Graphify findings ledger as of the head commit, only
 * when the PR changes them package.json and package-lock.json at the head and at main's commit,
 * every changed file under .claude/ at the head and the head's tree (git file modes: a changed symbolic link
 * or submodule is refused), and evaluates every condition of src/github/merge-readiness.ts. Only when all hold (and not with --dry-run) it re-reads
 * everything, re-evaluates with the head pinned to the SHA it evaluated, and asks GitHub to merge
 * exactly that SHA (GitHub refuses if the head moved). It then reads the PR again and requires
 * `merged: true`. When the Graphify review that counts is of an older commit T (the head H has no completed
 * review of its own), it compares T with H (`compare/T...H`) and reads the full trees of T and H: H counts as
 * reviewed when T is an ancestor of H and the ledger is the only path that differs between the two trees.
 * Otherwise the merge waits (exit 3) while Graphify's run on H is queued or in progress, and is refused (exit 1)
 * after that, unless the user gave an explicit go-ahead for this PR and head (`--user-authorized`) and the ledger
 * at the head records an independent review that covers the changes (for this PR from T: through H, or through
 * an ancestor T' of H with only the ledger changed after it and that T is an ancestor of; the CLI reads
 * `compare/T'...H` and `compare/T...T'`). A record without the go-ahead never counts: the PR writes the ledger
 * itself (GF-0047; NEXORA-OP-1 §2.5, §11). Graphify does not review a merged PR, so nothing about the head is
 * left for after the merge.
 *
 * A PR that changes the permission core is refused ("protected-paths") unless the user gave an explicit go-ahead
 * for this PR and this head in the conversation: `--user-authorized '<their words>'`, verbatim (single quotes keep
 * them as typed: USER_AUTHORIZATION_QUOTING), one line, at most 500 characters, and only with `--head` set to the
 * full head SHA (64 hex characters; a prefix could match a commit pushed after the go-ahead)
 * (NEXORA-OP-1 §2.5). Every run echoes the words as received, to be compared with the user's message. It lifts
 * protected-paths and lets an independent review in the ledger cover a head without a Graphify review of its own
 * (above); every other condition, gate-integrity included, still holds. GitHub cannot tell the agent from the user, so before the merge
 * call the CLI records the go-ahead in a comment on the PR (the words, the full head SHA, the UTC time, and that
 * the merge request follows; it never says the PR is merged, so it stays true whatever the merge's outcome). The
 * comment opens with a hidden marker (goAheadMarker: PR, full head SHA, SHA-256 of the words): a run that finds
 * its own comment with that marker reuses it instead of posting a second one, and a POST whose answer is lost or
 * unreadable is followed by a re-read of the comments. Without a confirmed comment nothing is merged (exit 2).
 * `--dry-run` prints the comment instead.
 *
 * GitHub is called only through `gh api` with an argument array (no shell). There is no admin or
 * bypass option, and none may be added: a PR in mergeable state "blocked" is never merged.
 *
 * Whatever the merge request answers (accepted, an error, an unexpected answer), the CLI reads the PR again and
 * reports the state it reads (MERGE_OUTCOME_EXIT): merged at the evaluated head (by this request or a concurrent
 * one) exits 0; not merged after GitHub definitely refused the request (an HTTP 4xx status, or merged: false)
 * exits 1; anything it cannot vouch for (the read fails; an accepted request, an unreadable answer, or a call that
 * failed without a definite answer, such as a 5xx, a timeout or a reset connection, reads unmerged, since GitHub
 * may still be applying it; or the PR reads merged at another head) exits 2 with "check PR #N by hand".
 *
 * Exit codes: 0 merged (or ready, with --dry-run); 1 not ready, or not merged after GitHub definitely refused the
 * merge request (HTTP 4xx or merged: false; the PR read again says so); 3 not ready only for reasons that clear by waiting (checks running,
 * no finished Graphify review of the PR yet while one is queued, running or settling, mergeability being
 * computed); 2 usage, network or API error (nothing was requested), or, once the merge request was sent, a merge
 * state the CLI cannot vouch for: check the PR by hand before reporting or running again.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { parseLedger, type Ledger } from "../quality/graphify-ledger.js";
import {
  BranchRuleSchema,
  ChangedFileSchema,
  CompareSchema,
  CheckRunsPageSchema,
  CombinedStatusPageSchema,
  ContentsFileSchema,
  GATE_FILES,
  GitTreeSchema,
  GRAPHIFY_APP,
  LEDGER_PATH,
  MainRefSchema,
  PACKAGE_JSON,
  PACKAGE_LOCK,
  PullCommitSchema,
  PullRequestSchema,
  ReviewCommentSchema,
  ReviewSchema,
  evaluateMergeReadiness,
  foldPath,
  graphifyOfHead,
  graphifyReviewOf,
  isClaudeFile,
  isGraphifyRun,
  renderConditions,
  USER_AUTHORIZATION_QUOTING,
  userAuthorizationProblem,
  type BranchRule,
  type ChangedFile,
  type CheckRun,
  type ClaudeFile,
  type CommitRuns,
  type CommitStatus,
  type CommitTree,
  type FilePair,
  type GateFile,
  type HeadTree,
  type MergeReadiness,
  type PackageJsonPair,
  type PullRequest,
  type RangeCompare,
  type Review,
  type ReviewComment,
  type SinceReviewed,
} from "./merge-readiness.js";

export const USAGE = 'usage: npm run merge-pr -- <pr-number> [--head <sha>] [--method merge|squash] [--dry-run] [--user-authorized \'<the user\'\\\'\'s words>\' (needs --head with the full head SHA; single quotes, each \' written \'\\\'\', or --user-authorized=<words> when they begin with -)]';
export const MERGE_METHODS = ["merge", "squash"] as const;
export type MergeMethod = (typeof MERGE_METHODS)[number];
/** The ledger path in the repository; it is read from the PR's head commit. */
export { LEDGER_PATH };
const PAGE_SIZE = 100;
const MAX_PAGES = 50;

export class UsageError extends Error {}

export interface MergePrArgs {
  pr: number;
  head?: string;
  method: MergeMethod;
  dryRun: boolean;
  /** The user's explicit go-ahead for this PR and head, quoted verbatim (`--user-authorized`; needs `--head`). */
  userAuthorized?: string;
}

/** A full head commit id (the repository's object format is SHA-256): what `--head` must be with `--user-authorized`. */
export const FULL_HEAD_SHA = /^[0-9a-f]{64}$/;

/** Parses the CLI arguments; throws UsageError on anything unexpected. */
export function parseArgs(argv: readonly string[]): MergePrArgs {
  let pr: number | undefined;
  let head: string | undefined;
  let method: MergeMethod | undefined;
  let dryRun = false;
  let userAuthorized: string | undefined;
  const valueOf = (flag: string, k: number): [string, number] => {
    const arg = argv[k] ?? "";
    if (arg.startsWith(`${flag}=`)) return [arg.slice(flag.length + 1), k];
    const next = argv[k + 1];
    if (next === undefined || next.startsWith("-")) throw new UsageError(`${flag} needs a value\n${USAGE}`);
    return [next, k + 1];
  };
  for (let k = 0; k < argv.length; k++) {
    const arg = argv[k] ?? "";
    if (arg === "--head" || arg.startsWith("--head=")) {
      if (head !== undefined) throw new UsageError(`--head given twice\n${USAGE}`);
      const [value, next] = valueOf("--head", k);
      if (!/^[0-9a-fA-F]{7,64}$/.test(value)) throw new UsageError(`--head must be 7-64 hex characters, got "${value}"\n${USAGE}`);
      head = value.toLowerCase();
      k = next;
    } else if (arg === "--method" || arg.startsWith("--method=")) {
      if (method !== undefined) throw new UsageError(`--method given twice\n${USAGE}`);
      const [value, next] = valueOf("--method", k);
      if (!(MERGE_METHODS as readonly string[]).includes(value)) throw new UsageError(`--method must be merge or squash, got "${value}"\n${USAGE}`);
      method = value as MergeMethod;
      k = next;
    } else if (arg === "--user-authorized" || arg.startsWith("--user-authorized=")) {
      if (userAuthorized !== undefined) throw new UsageError(`--user-authorized given twice\n${USAGE}`);
      const [value, next] = valueOf("--user-authorized", k);
      const problem = userAuthorizationProblem(value);
      if (problem !== null) throw new UsageError(`--user-authorized must quote the user's go-ahead verbatim, but ${problem}\n${USAGE}`);
      userAuthorized = value;
      k = next;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg.startsWith("-")) {
      throw new UsageError(`unknown option ${arg}\n${USAGE}`);
    } else {
      if (pr !== undefined) throw new UsageError(`unexpected argument ${arg}\n${USAGE}`);
      if (!/^[1-9][0-9]*$/.test(arg) || !Number.isSafeInteger(Number(arg))) throw new UsageError(`the PR number must be a positive integer, got "${arg}"\n${USAGE}`);
      pr = Number(arg);
    }
  }
  if (pr === undefined) throw new UsageError(`missing PR number\n${USAGE}`);
  if (userAuthorized !== undefined && head === undefined)
    throw new UsageError(`--user-authorized needs --head: the user's go-ahead is for one head, the one reported to them\n${USAGE}`);
  // A short --head is a prefix that a later commit could share: the go-ahead binds to the full object id.
  if (userAuthorized !== undefined && head !== undefined && !FULL_HEAD_SHA.test(head))
    throw new UsageError(`--user-authorized needs the full head SHA (64 hex characters) in --head, got "${head}": the user's go-ahead is for that one head\n${USAGE}`);
  return { pr, ...(head !== undefined ? { head } : {}), method: method ?? "merge", dryRun, ...(userAuthorized !== undefined ? { userAuthorized } : {}) };
}

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * owner/name from the origin URL: https://github.com/o/r(.git), git@github.com:o/r.git or a proxy
 * URL whose path ends in /o/r. Throws when the result is not a plain owner/name.
 */
export function repoFromRemoteUrl(url: string): string {
  const trimmed = url.trim();
  const path = /^[^/@\s]+@[^:/\s]+:(.+)$/.exec(trimmed)?.[1] ?? (() => {
    try {
      return new URL(trimmed).pathname;
    } catch {
      return "";
    }
  })();
  const parts = path.replace(/\.git\/?$/, "").replace(/\/+$/, "").split("/").filter(Boolean);
  // Exactly owner/name, or the session proxy's /git/owner/name: any other segment count could name a
  // different repository than the one meant (GF-0041).
  const exact = parts.length === 2 || (parts.length === 3 && parts[0] === "git");
  const repo = parts.slice(-2).join("/");
  if (!exact || !REPO.test(repo) || repo.split("/").some((p) => p === "." || p === "..")) {
    throw new Error(`cannot derive owner/name from the origin URL ${JSON.stringify(trimmed)}`);
  }
  return repo;
}

/** What the CLI needs from the outside world; tests pass fakes. */
export interface MergePrIo {
  /** Runs `gh <args>` and returns its stdout; throws on failure. */
  gh(args: string[]): string;
  /** `git remote get-url origin`. */
  originUrl(): string;
  /** Reads a gate file (repository-relative path) as this run has it. */
  readLocal(path: string): string;
  /** The current time. */
  now(): Date;
  log(line: string): void;
}

export const defaultIo: MergePrIo = {
  gh: (args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }),
  originUrl: () => execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
  // This file is src/github/merge-pr-cli.ts: the repository root is two levels up.
  readLocal: (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"),
  now: () => new Date(),
  log: (line) => process.stdout.write(`${line}\n`),
};

/** True when a failed `gh api` call was GitHub answering 404 (not a network or other API error). */
function isNotFound(error: unknown): boolean {
  const text = `${error instanceof Error ? error.message : String(error)} ${typeof error === "object" && error !== null && "stderr" in error ? String((error as { stderr: unknown }).stderr ?? "") : ""}`;
  return /\bHTTP 404\b|\bNot Found\b/.test(text);
}

/** Parses a `gh api` answer against its schema; throws a one-line error that names the request (`what`). */
function parseAnswer<T>(schema: z.ZodType<T>, raw: string, what: string): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${what}: the response is not JSON`);
  }
  const result = schema.safeParse(parsed);
  if (!result.success) throw new Error(`${what}: unexpected response (${result.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")})`);
  return result.data;
}

function apiJson<T>(io: MergePrIo, schema: z.ZodType<T>, endpoint: string, extra: string[] = []): T {
  return parseAnswer(schema, io.gh(["api", ...extra, endpoint]), `GET ${endpoint}`);
}

/** Pages explicitly (no --paginate) until a page holds fewer than PAGE_SIZE items. */
function paged<T>(io: MergePrIo, endpoint: string, page: (n: number) => T[]): T[] {
  const all: T[] = [];
  for (let n = 1; n <= MAX_PAGES; n++) {
    const items = page(n);
    all.push(...items);
    if (items.length < PAGE_SIZE) return all;
  }
  // Every page so far was full: exactly MAX_PAGES * PAGE_SIZE items is within the limit, so look at one
  // more page and refuse only when it holds something (GF-0040).
  if (page(MAX_PAGES + 1).length === 0) return all;
  throw new Error(`${endpoint}: more than ${MAX_PAGES * PAGE_SIZE} items`);
}

interface Gathered {
  pr: PullRequest;
  checkRuns: CheckRun[];
  headGraphifyRuns: CheckRun[];
  prCommitRuns: CommitRuns[];
  statuses: CommitStatus[];
  reviews: Review[];
  reviewComments: ReviewComment[];
  changedFiles: ChangedFile[];
  gateFiles: GateFile[];
  packageJson: PackageJsonPair | undefined;
  packageLock: FilePair | undefined;
  claudeFiles: ClaudeFile[];
  headTree: HeadTree;
  rules: BranchRule[];
  ledger: Ledger;
  sinceReviewed: SinceReviewed | undefined;
  reviewCompares: RangeCompare[];
}

/** main's commit, through the fully qualified refs/heads/main (a tag named `main` cannot stand in for it). */
function mainSha(io: MergePrIo, repo: string): string {
  return apiJson(io, MainRefSchema, `repos/${repo}/git/ref/heads/main`).object.sha;
}

/** Each gate file as this run has it and as main's commit has it (null when main has no such file). */
function gateFiles(io: MergePrIo, repo: string, main: string): GateFile[] {
  return GATE_FILES.map((path) => {
    let onMain: string | null;
    try {
      onMain = io.gh(["api", "-H", "Accept: application/vnd.github.raw+json", `repos/${repo}/contents/${path}?ref=${main}`]);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      onMain = null;
    }
    return { path, local: io.readLocal(path), main: onMain };
  });
}

const describeError = (error: unknown): string => {
  const stderr = typeof error === "object" && error !== null && "stderr" in error ? String((error as { stderr: unknown }).stderr ?? "").trim() : "";
  return `${error instanceof Error ? error.message : String(error)}${stderr ? ` (${stderr})` : ""}`;
};

/** A file's text at a commit, through the contents API (base64; files over 1 MB come without content and fail the schema). */
function readAt(io: MergePrIo, repo: string, path: string, ref: string): string {
  const file = apiJson(io, ContentsFileSchema, `repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${ref}`);
  return Buffer.from(file.content.replace(/\s+/g, ""), "base64").toString("utf8");
}

/**
 * A file at the head and at main's commit. Any failure (network, 404 because the PR deletes or renames
 * it, a file too large for the API) is returned as `error`, and the evaluation then refuses the PR: fail closed.
 */
function filePair(io: MergePrIo, repo: string, path: string, head: string, main: string): FilePair {
  try {
    return { head: readAt(io, repo, path, head), main: readAt(io, repo, path, main) };
  } catch (error) {
    return { error: `reading ${path} failed: ${describeError(error)}` };
  }
}

/** Every changed, not removed, file under .claude/ at the head (checked for permission keys; a failed read refuses). */
function claudeFiles(io: MergePrIo, repo: string, changed: ChangedFile[], head: string): ClaudeFile[] {
  const paths = [...new Set(changed.filter((f) => f.status !== "removed" && isClaudeFile(f.filename)).map((f) => f.filename))];
  return paths.map((path) => {
    try {
      return { path, text: readAt(io, repo, path, head) };
    } catch (error) {
      return { path, error: describeError(error) };
    }
  });
}

/**
 * A commit's full tree (one recursive read): every path with its git file mode, object type and object id. Any
 * failure, or a tree GitHub truncated, is returned as `error`, and the evaluation then refuses: fail closed.
 */
function commitTree(io: MergePrIo, repo: string, commit: string): CommitTree {
  try {
    const tree = apiJson(io, GitTreeSchema, `repos/${repo}/git/trees/${commit}?recursive=1`);
    if (tree.truncated) return { commit, error: "GitHub truncated the tree" };
    return { commit, entries: new Map(tree.tree.map((e) => [e.path, { mode: e.mode, type: e.type, sha: e.sha }])) };
  } catch (error) {
    return { commit, error: describeError(error) };
  }
}

/** The git file modes of the head's tree (see commitTree; an error refuses the PR). */
function modesOf(tree: CommitTree): HeadTree {
  return "error" in tree ? { error: tree.error } : { modes: new Map([...tree.entries].map(([path, e]) => [path, e.mode])) };
}

/** `compare/<base>...<head>`, or why it failed (the evaluation then refuses: fail closed). */
function rangeCompare(io: MergePrIo, repo: string, base: string, head: string): RangeCompare {
  try {
    return { base, head, compare: apiJson(io, CompareSchema, `repos/${repo}/compare/${base}...${head}`) };
  } catch (error) {
    return { base, head, error: describeError(error) };
  }
}

/**
 * The Graphify app's check runs on the PR's commits other than the head, newest first, read only until one
 * holds a settled review (graphifyReviewOf) and not at all when the head's own review (made for this PR) is
 * finished or completed: a completed review of the head is never bypassed. Runs are filtered to the Graphify
 * app (`app_id`): a same-named run from another app is never read as a review.
 */
function graphifyHistory(io: MergePrIo, repo: string, number: number, head: string, headRuns: CheckRun[], reviews: Review[]): CommitRuns[] {
  const now = io.now();
  if (!graphifyOfHead(head, headRuns, reviews, now, { number, repo }).olderMayCount) return [];
  // GitHub lists at most 250 commits of a PR, the oldest; the evaluation notes it when the PR has more.
  const commits = paged(io, "commits", (n) => apiJson(io, PullCommitSchema.array(), `repos/${repo}/pulls/${number}/commits?per_page=${PAGE_SIZE}&page=${n}`));
  const history: CommitRuns[] = [];
  for (const { sha } of [...commits].reverse()) {
    if (sha === head) continue;
    const runs = paged(io, "check-runs", (n) =>
      apiJson(io, CheckRunsPageSchema, `repos/${repo}/commits/${sha}/check-runs?app_id=${GRAPHIFY_APP.id}&per_page=${PAGE_SIZE}&page=${n}`).check_runs,
    );
    history.push({ sha, checkRuns: runs });
    // Only a run that belongs to this PR counts (a commit shared with another PR may have been reviewed for it only).
    if (graphifyReviewOf(sha, runs, reviews, now, { number, repo }).reviewed) break;
  }
  return history;
}

/**
 * For each independent review that the ledger (at the head) records for this PR from one of the PR's older
 * commits read for Graphify's review (`history`), and that ends before the head: its last commit T compared
 * with the head (`compare/T...H`), and its Graphify-reviewed commit R compared with T (`compare/R...T`, so
 * that the reviewed range runs forward). Read only when an older commit's review may count (the history is
 * read only then). A failed read is returned as `error`, and the evaluation then refuses: fail closed.
 */
function independentReviewCompares(io: MergePrIo, repo: string, number: number, head: string, history: CommitRuns[], ledger: Ledger): RangeCompare[] {
  const older = new Set(history.map((c) => c.sha));
  const records = ledger.independentReviews.filter((r) => r.pr === number && older.has(r.graphifyReviewedCommit) && r.reviewedThrough !== head);
  const pairs = new Map<string, { base: string; head: string }>();
  for (const r of records) {
    pairs.set(`${r.reviewedThrough}...${head}`, { base: r.reviewedThrough, head });
    pairs.set(`${r.graphifyReviewedCommit}...${r.reviewedThrough}`, { base: r.graphifyReviewedCommit, head: r.reviewedThrough });
  }
  return [...pairs.values()].map(({ base, head: to }) => rangeCompare(io, repo, base, to));
}

function gather(io: MergePrIo, repo: string, number: number): Gathered {
  const pr = apiJson(io, PullRequestSchema, `repos/${repo}/pulls/${number}`);
  const head = pr.head.sha;
  const checkRuns = paged(io, "check-runs", (n) => apiJson(io, CheckRunsPageSchema, `repos/${repo}/commits/${head}/check-runs?per_page=${PAGE_SIZE}&page=${n}`).check_runs);
  // The Graphify app's runs on the head, superseded ones included: GitHub's default (`filter=latest`) may list
  // only a re-run (queued, or "Not reviewed") and hide an earlier completed review of the head.
  const headGraphifyRuns = paged(io, "check-runs", (n) =>
    apiJson(io, CheckRunsPageSchema, `repos/${repo}/commits/${head}/check-runs?app_id=${GRAPHIFY_APP.id}&filter=all&per_page=${PAGE_SIZE}&page=${n}`).check_runs,
  );
  const statuses = paged(io, "status", (n) => apiJson(io, CombinedStatusPageSchema, `repos/${repo}/commits/${head}/status?per_page=${PAGE_SIZE}&page=${n}`).statuses);
  // Reviews before their comments: a review that is seen has its inline comments in the later read.
  const reviews = paged(io, "reviews", (n) => apiJson(io, ReviewSchema.array(), `repos/${repo}/pulls/${number}/reviews?per_page=${PAGE_SIZE}&page=${n}`));
  const reviewComments = paged(io, "comments", (n) => apiJson(io, ReviewCommentSchema.array(), `repos/${repo}/pulls/${number}/comments?per_page=${PAGE_SIZE}&page=${n}`));
  const prCommitRuns = graphifyHistory(io, repo, number, head, [...checkRuns, ...headGraphifyRuns.filter(isGraphifyRun)], reviews);
  const changedFiles = paged(io, "files", (n) => apiJson(io, ChangedFileSchema.array(), `repos/${repo}/pulls/${number}/files?per_page=${PAGE_SIZE}&page=${n}`));
  const main = mainSha(io, repo);
  const touches = (name: string): boolean => changedFiles.some((f) => [f.filename, f.previous_filename].some((p) => p !== undefined && foldPath(p) === name));
  const packageJson = touches(PACKAGE_JSON) ? filePair(io, repo, PACKAGE_JSON, head, main) : undefined;
  const packageLock = touches(PACKAGE_LOCK) ? filePair(io, repo, PACKAGE_LOCK, head, main) : undefined;
  const claude = claudeFiles(io, repo, changedFiles, head);
  // The head's full tree, read at most once: its file modes (protected-paths) and its paths since T (graphify-reviewed).
  let headFull: CommitTree | undefined;
  const headFullTree = (): CommitTree => (headFull ??= commitTree(io, repo, head));
  const tree: HeadTree = changedFiles.some((f) => f.status !== "removed") ? modesOf(headFullTree()) : { modes: new Map<string, string>() };
  // T: the PR's latest older commit with a settled Graphify review made for this PR (the history stops there).
  const reviewed = prCommitRuns.find((c) => graphifyReviewOf(c.sha, c.checkRuns, reviews, io.now(), { number, repo }).reviewed)?.sha;
  const sinceReviewed: SinceReviewed | undefined =
    reviewed === undefined ? undefined : { compare: rangeCompare(io, repo, reviewed, head), reviewedTree: commitTree(io, repo, reviewed), headTree: headFullTree() };
  const rules = apiJson(io, BranchRuleSchema.array(), `repos/${repo}/rules/branches/main`);
  // The ledger as of the head commit: that is the ledger the merge brings into main.
  const ledgerEndpoint = `repos/${repo}/contents/${LEDGER_PATH}?ref=${head}`;
  const ledgerText = io.gh(["api", "-H", "Accept: application/vnd.github.raw+json", ledgerEndpoint]);
  let ledger: Ledger;
  try {
    ledger = parseLedger(JSON.parse(ledgerText));
  } catch (error) {
    throw new Error(`${LEDGER_PATH} at ${head.slice(0, 7)} is not a valid ledger: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const reviewCompares = independentReviewCompares(io, repo, number, head, prCommitRuns, ledger);
  return {
    pr,
    checkRuns,
    headGraphifyRuns,
    prCommitRuns,
    statuses,
    reviews,
    reviewComments,
    changedFiles,
    gateFiles: gateFiles(io, repo, main),
    packageJson,
    packageLock,
    claudeFiles: claude,
    headTree: tree,
    rules,
    ledger,
    sinceReviewed,
    reviewCompares,
  };
}

function evaluate(io: MergePrIo, g: Gathered, expectedHead: string | undefined, userAuthorization: string | undefined): MergeReadiness {
  return evaluateMergeReadiness({ ...g, expectedHead, userAuthorization, now: io.now() });
}

/** The footer of every comment the agent posts on GitHub. */
export const COMMENT_FOOTER = "---\n_Generated by [Claude Code](https://claude.ai/code)_";

/**
 * The first line of every go-ahead comment, hidden when GitHub renders it: it binds the comment to the PR, the full
 * head SHA and the user's words (their SHA-256), so that a later run for the same go-ahead finds the comment
 * (findGoAheadComment) and reuses it instead of posting a second one. A new push changes the head, and with it the
 * marker: a new go-ahead gets a new record.
 */
export function goAheadMarker(pr: number, head: string, words: string): string {
  return `<!-- nexora-merge-go-ahead:v1 pr=${pr} head=${head} words-sha256=${createHash("sha256").update(words, "utf8").digest("hex")} -->`;
}

/**
 * The PR comment that records the user's go-ahead (NEXORA-OP-1 §2.5): the marker, the words verbatim in a code
 * block (no Markdown is rendered and no @-mention notifies anyone), the full head SHA and the UTC time. It is
 * posted before the merge request and says only what is true then, and stays true whatever the merge's outcome:
 * the go-ahead was given and the merge request follows. It never says that the PR is merged; the PR's own state
 * (and the CLI's exit code and log) say whether it was.
 */
export function goAheadComment(pr: number, head: string, words: string, at: Date): string {
  const longest = Math.max(0, ...[...words.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return [
    goAheadMarker(pr, head, words),
    `The user gave an explicit go-ahead, in the conversation (NEXORA-OP-1 §2.5), to merge PR #${pr} into \`main\` at the head below. The gated \`npm run merge-pr\` records it here; the merge request follows this comment. This comment does not confirm the merge: the PR's own state shows whether it was merged.`,
    "",
    `- Head: \`${head}\``,
    `- Recorded (UTC): ${at.toISOString().replace(/\.\d{3}Z$/, "Z")}`,
    "",
    "The user's words, quoted verbatim:",
    "",
    `${fence}text`,
    words,
    fence,
    "",
    COMMENT_FOOTER,
  ].join("\n");
}

const IssueCommentSchema = z.object({
  id: z.number().int(),
  html_url: z.string(),
  body: z.string().nullable().optional(),
  user: z.object({ login: z.string() }).nullable().optional(),
});
type IssueComment = z.infer<typeof IssueCommentSchema>;
const ViewerSchema = z.object({ login: z.string() });

/**
 * The go-ahead comment with this marker that the account running the gate already posted on the PR, if any. Only
 * that account's own comments count, and only with the marker as their first line: someone else's look-alike, or
 * the marker quoted further down a comment, never stands in for the record. `login` is that account (`gh api
 * user`, read once by recordGoAhead). Throws when reading the comments fails.
 */
function findGoAheadComment(io: MergePrIo, repo: string, pr: number, marker: string, login: string): IssueComment | undefined {
  const comments = paged(io, "issue comments", (n) => apiJson(io, IssueCommentSchema.array(), `repos/${repo}/issues/${pr}/comments?per_page=${PAGE_SIZE}&page=${n}`));
  return comments.find((c) => c.user?.login === login && (c.body ?? "").split(/\r?\n/, 1)[0] === marker);
}

/**
 * Records the user's go-ahead on the PR before the merge request: reuses this run's kind of comment for this PR,
 * head and words when it is already there, posts it otherwise, and confirms a POST whose answer is lost or
 * unreadable by reading the comments again. Returns true when the comment is confirmed on the PR; otherwise it
 * logs what is known and returns false, and nothing is merged: "not posted" only when GitHub definitely refused the
 * POST (an HTTP 4xx, isDefiniteRefusal) and reading the comments again does not find it; "unknown" when the POST
 * failed without a definite answer (a 5xx, a timeout, a reset connection) or its answer was unreadable, and the
 * re-read does not find it (GitHub may still create or show it), or when the re-read fails.
 */
function recordGoAhead(io: MergePrIo, repo: string, pr: number, head: string, words: string): boolean {
  const marker = goAheadMarker(pr, head, words);
  let login: string;
  try {
    login = apiJson(io, ViewerSchema, "user").login;
  } catch (error) {
    io.log(
      `merge-pr: reading the account the gate runs as (gh api user, needed to find its own earlier record of this go-ahead on PR #${pr}) failed, so PR #${pr}'s comments were not read, nothing was posted and nothing was merged (${describeError(error)})`,
    );
    return false;
  }
  let existing: IssueComment | undefined;
  try {
    existing = findGoAheadComment(io, repo, pr, marker, login);
  } catch (error) {
    io.log(`merge-pr: reading PR #${pr}'s comments (to find an earlier record of this go-ahead) failed, so nothing was posted and nothing was merged (${describeError(error)})`);
    return false;
  }
  if (existing !== undefined) {
    io.log(`the user's go-ahead for this head is already recorded on PR #${pr}, reused (no second comment): ${existing.html_url}`);
    return true;
  }
  const body = goAheadComment(pr, head, words, io.now());
  let postError: unknown;
  try {
    const endpoint = `repos/${repo}/issues/${pr}/comments`;
    const posted = parseAnswer(IssueCommentSchema, io.gh(["api", "-X", "POST", endpoint, "-f", `body=${body}`]), `POST ${endpoint}`);
    io.log(`recorded the user's go-ahead on PR #${pr}: ${posted.html_url}`);
    return true;
  } catch (error) {
    postError = error;
  }
  // The request failed or its answer is unreadable: GitHub may have created the comment all the same. Look.
  let found: IssueComment | undefined;
  try {
    found = findGoAheadComment(io, repo, pr, marker, login);
  } catch (error) {
    io.log(
      `merge-pr: whether the go-ahead comment was posted on PR #${pr} is unknown: the request failed or its answer was unreadable (${describeError(postError)}), and reading the comments again failed (${describeError(error)}). Nothing was merged; a run again at this head reuses the comment if it was posted.`,
    );
    return false;
  }
  if (found === undefined) {
    io.log(
      isDefiniteRefusal(postError)
        ? `merge-pr: the go-ahead comment was not posted on PR #${pr}: GitHub refused the request (${describeError(postError)}), and reading the comments again does not find it. Nothing was merged.`
        : `merge-pr: whether the go-ahead comment was posted on PR #${pr} is unknown: the request failed without a definite answer from GitHub or its answer was unreadable (${describeError(postError)}), and reading the comments again does not find it yet. Nothing was merged; a run again at this head reuses the comment if it was posted.`,
    );
    return false;
  }
  io.log(`recorded the user's go-ahead on PR #${pr} (the answer to the request was lost or unreadable: ${describeError(postError)}; reading the comments again found it): ${found.html_url}`);
  return true;
}

/**
 * The exit code for the PR's state read after the merge request (documented in the header): merged at the evaluated
 * head 0; not merged after GitHub definitely refused the request (HTTP 4xx or merged: false) 1; a state this run
 * cannot vouch for 2.
 */
export const MERGE_OUTCOME_EXIT = Object.freeze({ merged: 0, notMerged: 1, unknown: 2 });

/** GitHub's answer to a merge request (PUT pulls/N/merge). */
const MergeAnswerSchema = z.object({ merged: z.boolean(), sha: z.string().optional(), message: z.string().optional() });

/**
 * What the merge request answered: GitHub accepted it; GitHub definitely refused it (an HTTP 4xx status, or
 * merged: false); the call failed without a definite answer from GitHub (a 5xx such as 502/504, a timeout, a reset
 * connection, or any failure with no HTTP status: GitHub may have received the request and may still be applying
 * it); or an answer this CLI cannot read.
 */
type MergeRequest =
  | { kind: "accepted" }
  | { kind: "refused"; detail: string }
  | { kind: "unanswered"; detail: string }
  | { kind: "unexpected"; detail: string };

/**
 * True when a failed `gh api` call carries a definite refusal from GitHub: an HTTP 4xx status (gh prints it as
 * "(HTTP 405)" or "HTTP 422: ..."), and no other status. GitHub applies nothing it answers with a 4xx. A 5xx, a
 * timeout, a reset connection or a failure with no HTTP status is no such answer.
 */
export function isDefiniteRefusal(error: unknown): boolean {
  const text = `${error instanceof Error ? error.message : String(error)} ${typeof error === "object" && error !== null && "stderr" in error ? String((error as { stderr: unknown }).stderr ?? "") : ""}`;
  const statuses = [...text.matchAll(/\bHTTP (\d{3})\b/g)].map((m) => Number(m[1]));
  return statuses.length > 0 && statuses.every((status) => status >= 400 && status < 500);
}

function requestMerge(io: MergePrIo, repo: string, pr: number, sha: string, method: MergeMethod): MergeRequest {
  let raw: string;
  try {
    raw = io.gh(["api", "-X", "PUT", `repos/${repo}/pulls/${pr}/merge`, "-f", `sha=${sha}`, "-f", `merge_method=${method}`]);
  } catch (error) {
    return isDefiniteRefusal(error) ? { kind: "refused", detail: describeError(error) } : { kind: "unanswered", detail: describeError(error) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: "unexpected", detail: "the answer is not JSON" };
  }
  const answer = MergeAnswerSchema.safeParse(parsed);
  if (!answer.success) return { kind: "unexpected", detail: `unexpected answer (${answer.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")})` };
  if (!answer.data.merged) return { kind: "refused", detail: `GitHub answered merged: false${answer.data.message ? ` (${answer.data.message})` : ""}` };
  return { kind: "accepted" };
}

/**
 * Sends the merge request for exactly `sha`, then reads the PR again and reports the state it reads, whatever the
 * request answered (MERGE_OUTCOME_EXIT). A request that fails may still have merged the PR (a lost answer), and
 * one that is accepted may read unmerged: only the PR's state is reported, never a guess. "Not merged" (exit 1)
 * follows only a definite refusal (HTTP 4xx or merged: false); after a 5xx, a timeout or a reset connection an
 * unmerged PR may still be merging, so its state is unknown (exit 2).
 */
function mergeAndConfirm(io: MergePrIo, repo: string, pr: number, sha: string, method: MergeMethod, authorized: boolean): number {
  const request = requestMerge(io, repo, pr, sha, method);
  const sent =
    request.kind === "accepted"
      ? `GitHub accepted the merge request for ${sha}`
      : request.kind === "refused"
        ? `the merge request for ${sha} failed (${request.detail})`
        : request.kind === "unanswered"
          ? `the merge request for ${sha} failed without a definite answer from GitHub (${request.detail}; GitHub may have received it and may still be applying it)`
          : `the merge request for ${sha} got an answer this CLI cannot read (${request.detail})`;
  const byHand = `Check PR #${pr} by hand (gh api repos/${repo}/pulls/${pr}) before reporting it merged or not merged, or running again.`;
  const comment = authorized ? " The go-ahead comment stays true: it records the go-ahead, not a merge; a run again at this head reuses it." : "";
  let after: PullRequest;
  try {
    after = apiJson(io, PullRequestSchema, `repos/${repo}/pulls/${pr}`);
  } catch (error) {
    io.log(`merge-pr: ${sent}, but reading PR #${pr} afterwards failed (${describeError(error)}), so its state could not be confirmed: whether it is merged is unknown. ${byHand}`);
    return MERGE_OUTCOME_EXIT.unknown;
  }
  const state = `state ${after.state}, merged ${String(after.merged)}, head ${after.head.sha}, merge commit ${after.merge_commit_sha ?? "(none)"}`;
  if (after.merged && after.head.sha !== sha) {
    // GitHub merges only the SHA it is sent, so this request did not merge it: someone merged another head.
    io.log(`merge-pr: ${sent}; PR #${pr} read again: merged, but at ${after.head.sha}, not at the head this run evaluated (${state}): not by this run, and that head was not evaluated. ${byHand}`);
    return MERGE_OUTCOME_EXIT.unknown;
  }
  if (!after.merged) {
    if (request.kind === "refused") {
      io.log(`merge-pr: ${sent}; PR #${pr} read again: not merged (${state}). Nothing was merged.${comment}`);
      return MERGE_OUTCOME_EXIT.notMerged;
    }
    io.log(`merge-pr: ${sent}, but PR #${pr} read again is not merged (${state}): whether it is merged is unknown.${comment} ${byHand}`);
    return MERGE_OUTCOME_EXIT.unknown;
  }
  if (request.kind !== "accepted") io.log(`merge-pr: ${sent}, but PR #${pr} read again is merged at ${sha} (by this request or a concurrent one: GitHub does not say which)`);
  io.log(`merged PR #${pr} at ${sha} into main; merge commit ${after.merge_commit_sha ?? "(not reported)"}`);
  io.log("next: verify CI on main for the merge commit and report the stage (NEXORA-OP-1 §2.5, §8a)");
  return MERGE_OUTCOME_EXIT.merged;
}

/** Runs the gated merge; returns the exit code. */
export function runMergePr(argv: readonly string[], io: MergePrIo = defaultIo): number {
  let args: MergePrArgs;
  try {
    args = parseArgs(argv);
  } catch (error) {
    io.log(`merge-pr: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  try {
    const repo = repoFromRemoteUrl(io.originUrl());
    io.log(`merge-pr: ${repo} PR #${args.pr} (method ${args.method}${args.dryRun ? ", dry run" : ""})`);
    // The words as the shell delivered them: a misquoted go-ahead ($, backticks, \ in double quotes) shows here.
    if (args.userAuthorized !== undefined)
      io.log(`the user's go-ahead as received (it must be their message, word for word; ${USER_AUTHORIZATION_QUOTING}):\n  ${args.userAuthorized}`);
    const first = gather(io, repo, args.pr);
    const result = evaluate(io, first, args.head, args.userAuthorized);
    io.log(renderConditions(result));
    if (!result.ready) {
      io.log(result.retryable ? "not ready (retryable: wait and run again)" : "not ready");
      return result.retryable ? 3 : 1;
    }
    if (args.dryRun) {
      if (args.userAuthorized !== undefined) {
        io.log("the comment that would be posted on the PR before merging (or reused, when this run's comment for this head and these words is already there):");
        io.log(goAheadComment(args.pr, first.pr.head.sha, args.userAuthorized, io.now()));
      }
      io.log("ready (dry run, nothing merged)");
      return 0;
    }
    // Re-read everything right before merging, pinned to the head just evaluated: a push in between fails here.
    const sha = first.pr.head.sha;
    const second = evaluate(io, gather(io, repo, args.pr), sha, args.userAuthorized);
    if (!second.ready) {
      io.log("re-check before merging failed:");
      io.log(renderConditions(second));
      return second.retryable ? 3 : 1;
    }
    // Record the go-ahead on the PR before merging; without a confirmed record, nothing is merged.
    if (args.userAuthorized !== undefined && !recordGoAhead(io, repo, args.pr, sha, args.userAuthorized)) return 2;
    return mergeAndConfirm(io, repo, args.pr, sha, args.method, args.userAuthorized !== undefined);
  } catch (error) {
    const stderr = typeof error === "object" && error !== null && "stderr" in error ? String((error as { stderr: unknown }).stderr ?? "").trim() : "";
    io.log(`merge-pr: ${error instanceof Error ? error.message : String(error)}${stderr ? `\n${stderr}` : ""}`);
    return 2;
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

if (invokedDirectly()) process.exitCode = runMergePr(process.argv.slice(2));
