#!/usr/bin/env node
/**
 * The gated merge (NEXORA-OP-1 §2.5): the only way the agent merges a pull request into `main`.
 *
 *   npm run merge-pr -- <pr-number> [--head <sha>] [--method merge|squash] [--dry-run]
 *
 * The agent merges every ready PR it opened with this command, a PR that changes the permission core (policy,
 * guard hook, gate, CI, .claude settings, package scripts, ...) included: since 2026-12-20, on the user's explicit
 * instruction, there is no per-PR go-ahead, no `--user-authorized` option (it is an unknown option now) and no
 * comment that records one. A PR opened by anyone but the account the gate runs as is refused (pr-author): the
 * user merges those. The agent acts with the user's account, so the gate cannot tell a PR the user opened by hand
 * from one the agent opened; merging only the agent's own PRs rests on the policy (NEXORA-OP-1 §2.5).
 *
 * It reads the PR, the account the gate runs as (`GET user`), the check runs and commit statuses of its head,
 * the PR's reviews and review comments, the Graphify app's check runs on the PR's earlier commits (newest first,
 * only until one holds a settled review, and only when the head has no completed review made for this PR), the
 * rules active on `main`, main's commit (refs/heads/main, never the ambiguous `main`) and the gate files at that
 * commit, and the Graphify findings ledger as of the head commit, and evaluates every condition of
 * src/github/merge-readiness.ts. Only when all hold (and not with --dry-run) it re-reads everything, re-evaluates
 * with the head pinned to the SHA it evaluated, and asks GitHub to merge exactly that SHA (GitHub refuses if the
 * head moved). When the Graphify review that counts is of an older commit T (the head H has no completed review of
 * its own), it compares T with H (`compare/T...H`) and reads the full trees of T and H: H counts as reviewed when
 * T is an ancestor of H and the ledger is the only path that differs between the two trees (GF-0047). Otherwise
 * the merge waits (exit 3) while Graphify's run on H is queued or in progress, and is refused (exit 1) after that:
 * wait for Graphify's review of the head while H has no Graphify run yet; when its run on H completed without a
 * review ("Not reviewed: …"), waiting brings none: a new push to the PR's branch gets a new run. Graphify does not
 * review a merged PR, so nothing about the head is left for after the merge.
 *
 * A completed head review whose verdict reports findings needs Graphify's inline-findings review of the head
 * (exit 1 without it), unless it reports only findings carried from earlier reviews of the PR (carriedFindingsOfHead:
 * "Since the last review: X of Y fixed, Z open" and "N P1, N P2, N P3 bugs" read, the total at most Z, every earlier
 * Graphify review of the PR that reports findings either with its own inline-findings review or itself only carrying
 * findings, at least one earlier inline-findings review, graphify-triaged holding); then it counts as the head's
 * settled review. For that check it reads the Graphify runs on every earlier commit of the PR.
 *
 * GitHub is called only through `gh api` with an argument array (no shell). There is no admin or
 * bypass option, and none may be added: a PR in mergeable state "blocked" is never merged.
 *
 * Whatever the merge request answers (accepted, an error, an unexpected answer), the CLI reads the PR again and
 * reports the state it reads (MERGE_OUTCOME_EXIT, GF-0051): merged at the evaluated head (by this request or a
 * concurrent one) exits 0; not merged after GitHub definitely refused the request (an HTTP 4xx status, or merged:
 * false) exits 1; anything it cannot vouch for (the read fails; an accepted request, an unreadable answer, or a
 * call that failed without a definite answer, such as a 5xx, a timeout or a reset connection, reads unmerged, since
 * GitHub may still be applying it; or the PR reads merged at another head) exits 2 with "check PR #N by hand".
 *
 * Exit codes: 0 merged (or ready, with --dry-run); 1 not ready, or not merged after GitHub definitely refused the
 * merge request (HTTP 4xx or merged: false; the PR read again says so); 3 not ready only for reasons that clear by
 * waiting (checks running, no finished Graphify review of the PR yet while one is queued, running or settling,
 * mergeability being computed); 2 usage, network or API error (nothing was requested), or, once the merge request
 * was sent, a merge state the CLI cannot vouch for: check the PR by hand before reporting or running again.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { parseLedger, type Ledger } from "../quality/graphify-ledger.js";
import {
  BranchRuleSchema,
  CompareSchema,
  CheckRunsPageSchema,
  CombinedStatusPageSchema,
  GATE_FILES,
  GitTreeSchema,
  GRAPHIFY_APP,
  LEDGER_PATH,
  MainRefSchema,
  PullCommitSchema,
  PullRequestSchema,
  ReviewCommentSchema,
  ReviewSchema,
  ViewerSchema,
  evaluateMergeReadiness,
  graphifyOfHead,
  graphifyReviewOf,
  isGraphifyRun,
  parseGraphifyCounts,
  renderConditions,
  type BranchRule,
  type CheckRun,
  type CommitRuns,
  type CommitStatus,
  type CommitTree,
  type GateFile,
  type MergeReadiness,
  type PullRequest,
  type RangeCompare,
  type Review,
  type ReviewComment,
  type SinceReviewed,
} from "./merge-readiness.js";

export const USAGE = "usage: npm run merge-pr -- <pr-number> [--head <sha>] [--method merge|squash] [--dry-run]";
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
}

/** Parses the CLI arguments; throws UsageError on anything unexpected. */
export function parseArgs(argv: readonly string[]): MergePrArgs {
  let pr: number | undefined;
  let head: string | undefined;
  let method: MergeMethod | undefined;
  let dryRun = false;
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
  return { pr, ...(head !== undefined ? { head } : {}), method: method ?? "merge", dryRun };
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
  viewer: string;
  checkRuns: CheckRun[];
  headGraphifyRuns: CheckRun[];
  prCommitRuns: CommitRuns[];
  statuses: CommitStatus[];
  reviews: Review[];
  reviewComments: ReviewComment[];
  gateFiles: GateFile[];
  rules: BranchRule[];
  ledger: Ledger;
  sinceReviewed: SinceReviewed | undefined;
  /** The one clock reading of this gather: the history and the evaluation judge settling at the same instant. */
  now: Date;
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
 * finished or completed: a completed review of the head is never bypassed. One exception: when the head's settled
 * review made for this PR reports findings without its inline-findings review, and its counts read with none new
 * (so it may count as reporting only carried findings), every earlier commit is read with all its Graphify runs,
 * superseded ones included (`filter=all`), so carriedFindingsOfHead can check that each review that reports findings
 * was posted or only carried them and that the reviews chain. `carried` says so.
 * Runs are filtered to the Graphify app (`app_id`): a same-named run from another app is never read as a review.
 */
function graphifyHistory(
  io: MergePrIo,
  repo: string,
  number: number,
  head: string,
  headRuns: CheckRun[],
  reviews: Review[],
  now: Date,
): { commits: CommitRuns[]; carried: boolean } {
  const { state, olderMayCount } = graphifyOfHead(head, headRuns, reviews, now, { number, repo });
  const counts = !state.reviewed && state.findingsRun !== undefined ? parseGraphifyCounts(state.findingsRun.output?.summary ?? "") : undefined;
  const carriedCandidate = counts?.ok === true && counts.counts.findings <= counts.counts.open;
  if (!olderMayCount && !carriedCandidate) return { commits: [], carried: false };
  // GitHub lists at most 250 commits of a PR, the oldest; the evaluation notes it when the PR has more.
  const commits = paged(io, "commits", (n) => apiJson(io, PullCommitSchema.array(), `repos/${repo}/pulls/${number}/commits?per_page=${PAGE_SIZE}&page=${n}`));
  const history: CommitRuns[] = [];
  for (const { sha } of [...commits].reverse()) {
    if (sha === head) continue;
    const runs = paged(io, "check-runs", (n) =>
      apiJson(io, CheckRunsPageSchema, `repos/${repo}/commits/${sha}/check-runs?app_id=${GRAPHIFY_APP.id}${carriedCandidate ? "&filter=all" : ""}&per_page=${PAGE_SIZE}&page=${n}`).check_runs,
    );
    history.push({ sha, checkRuns: runs });
    // Only a run that belongs to this PR counts (a commit shared with another PR may have been reviewed for it only).
    if (!carriedCandidate && graphifyReviewOf(sha, runs, reviews, now, { number, repo }).reviewed) break;
  }
  return { commits: history, carried: carriedCandidate };
}
function gather(io: MergePrIo, repo: string, number: number): Gathered {
  const pr = apiJson(io, PullRequestSchema, `repos/${repo}/pulls/${number}`);
  const head = pr.head.sha;
  // The account the gate runs as: the agent acts with it, so the PRs it opened are this account's (pr-author).
  const viewer = apiJson(io, ViewerSchema, "user").login;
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
  // One clock reading for the whole gather and its evaluation: were the history read at one instant and the head
  // judged at a later one, a head review settling in between would be judged with a history never read for it.
  const now = io.now();
  const history = graphifyHistory(io, repo, number, head, [...checkRuns, ...headGraphifyRuns.filter(isGraphifyRun)], reviews, now);
  const prCommitRuns = history.commits;
  const main = mainSha(io, repo);
  // T: the PR's latest older commit with a settled Graphify review made for this PR (the history stops there).
  // Only then are T and the head compared, and their full trees read (graphify-reviewed, onlyLedgerChangedSince);
  // not when the history was read for carriedFindingsOfHead: the head's own review decides then.
  const reviewed = history.carried ? undefined : prCommitRuns.find((c) => graphifyReviewOf(c.sha, c.checkRuns, reviews, now, { number, repo }).reviewed)?.sha;
  const sinceReviewed: SinceReviewed | undefined =
    reviewed === undefined
      ? undefined
      : { compare: rangeCompare(io, repo, reviewed, head), reviewedTree: commitTree(io, repo, reviewed), headTree: commitTree(io, repo, head) };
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
  return {
    pr,
    viewer,
    checkRuns,
    headGraphifyRuns,
    prCommitRuns,
    statuses,
    reviews,
    reviewComments,
    gateFiles: gateFiles(io, repo, main),
    rules,
    ledger,
    sinceReviewed,
    now,
  };
}

function evaluate(g: Gathered, expectedHead: string | undefined): MergeReadiness {
  return evaluateMergeReadiness({ ...g, expectedHead });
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
function mergeAndConfirm(io: MergePrIo, repo: string, pr: number, sha: string, method: MergeMethod): number {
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
      io.log(`merge-pr: ${sent}; PR #${pr} read again: not merged (${state}). Nothing was merged.`);
      return MERGE_OUTCOME_EXIT.notMerged;
    }
    io.log(`merge-pr: ${sent}, but PR #${pr} read again is not merged (${state}): whether it is merged is unknown. ${byHand}`);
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
    const first = gather(io, repo, args.pr);
    const result = evaluate(first, args.head);
    io.log(renderConditions(result));
    if (!result.ready) {
      io.log(result.retryable ? "not ready (retryable: wait and run again)" : "not ready");
      return result.retryable ? 3 : 1;
    }
    if (args.dryRun) {
      io.log("ready (dry run, nothing merged)");
      return 0;
    }
    // Re-read everything right before merging, pinned to the head just evaluated: a push in between fails here.
    const sha = first.pr.head.sha;
    const second = evaluate(gather(io, repo, args.pr), sha);
    if (!second.ready) {
      io.log("re-check before merging failed:");
      io.log(renderConditions(second));
      return second.retryable ? 3 : 1;
    }
    return mergeAndConfirm(io, repo, args.pr, sha, args.method);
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
