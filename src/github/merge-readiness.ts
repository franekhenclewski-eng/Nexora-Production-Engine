/**
 * Merge readiness of a pull request into `main` (NEXORA-OP-1 §2.5).
 *
 * A PURE function of what GitHub reports about the PR, its head commit (and the Graphify app's runs on its
 * other commits), the account the gate runs as, the active rules for `main` and the Graphify findings ledger. The
 * gated command `npm run merge-pr` (src/github/merge-pr-cli.ts) merges only when every condition here holds;
 * nothing else in this repository merges.
 *
 * Since 2026-12-20 (NEXORA-OP-1 §2.5, on the user's explicit instruction) the agent merges every ready PR it
 * opened, a PR that changes the permission core (policy, guard hook, gate, CI, .claude settings, package
 * scripts, ...) included: there is no per-PR go-ahead, no `--user-authorized` and no protected-paths condition
 * any more. What stays are conditions of quality, not of permission: the PR is open, from this repository and
 * opened by the account the gate runs as (pr-author: a PR opened by anyone else is the user's to merge); main's
 * server rules are in place; every check completed, Verify green, nothing failed; Graphify reviewed the head (or
 * only the ledger changed since its last review of the PR; a head review that reports only findings carried from
 * earlier reviews, each of them posted on an earlier commit, needs no inline-findings review of the head,
 * carriedFindingsOfHead) with every finding resolved in the ledger and every commit Graphify posted it on in its
 * entry's `heads` (NEXORA-OP-1 §11.4); GitHub reports the PR mergeable; and the gate that runs is main's (gate-integrity).
 *
 * The gate never proceeds on mergeable state "blocked": that is exactly the state in which only an
 * administrator's bypass of the ruleset could merge.
 */
import { z } from "zod";
import type { Ledger } from "../quality/graphify-ledger.js";

/** The CI job that the `main` ruleset requires. */
export const VERIFY_CHECK = "Verify (lint, types, tests, policy, build)";
/** The GitHub App that runs the Verify job when the ruleset names no integration (GitHub Actions). */
export const GITHUB_ACTIONS_APP_ID = 15368;
/** The check run Graphify posts for its review of a commit. */
export const GRAPHIFY_CHECK = "Graphify";
/** The GitHub App that posts the Graphify check run and review; a "Graphify" run from any other app is a look-alike. */
export const GRAPHIFY_APP = { id: 4356270, slug: "graphify-labs" } as const;
/** The account Graphify's reviews are posted as. */
export const GRAPHIFY_BOT = "graphify-labs[bot]";
/** The body marker of the review that carries Graphify's inline findings. */
export const GRAPHIFY_INLINE_REVIEW_MARKER = "<!-- graphify-inline-findings:v1 -->";
/**
 * Graphify completes its check run a few seconds before it posts the review with the inline findings
 * (PR #1: 4-6 s). The review of a commit counts only once its run completed at least this long ago.
 */
export const GRAPHIFY_SETTLE_MS = 5 * 60 * 1000;
/** The files that make up the gate; the copy that runs must equal main's (gate-integrity). */
export const GATE_FILES = ["src/github/merge-readiness.ts", "src/github/merge-pr-cli.ts", "src/quality/graphify-ledger.ts"] as const;
/** Rule types that must be active on `main` before the agent merges. */
export const REQUIRED_RULE_TYPES = ["deletion", "non_fast_forward", "pull_request", "required_status_checks"] as const;
/** Check-run conclusions that mean a failed check. */
export const FAILED_CONCLUSIONS = new Set(["failure", "cancelled", "timed_out", "action_required", "stale", "startup_failure"]);
/** Commit-status states that mean a failed status. */
const FAILED_STATUS_STATES = new Set(["failure", "error"]);

const sha = z.string().regex(/^[0-9a-f]{40,64}$/, "commit SHA must be 40-64 lowercase hex characters");

// ---------------------------------------------------------------------------------------------
// GitHub shapes (only the fields read here; extra keys are ignored).

/** `GET repos/{r}/pulls/{n}`. */
export const PullRequestSchema = z.object({
  number: z.number().int().positive(),
  state: z.string(),
  draft: z.boolean(),
  merged: z.boolean(),
  mergeable: z.boolean().nullable(),
  mergeable_state: z.string().nullable(),
  merge_commit_sha: z.string().nullable().optional(),
  /** The account that opened the PR (null when GitHub no longer knows it: refused, fail closed). */
  user: z.object({ login: z.string() }).nullable(),
  /** Number of commits (GitHub's list of a PR's commits stops at 250). */
  commits: z.number().int().nonnegative().optional(),
  head: z.object({ sha, ref: z.string(), repo: z.object({ full_name: z.string() }).nullable() }),
  base: z.object({ ref: z.string(), repo: z.object({ full_name: z.string() }) }),
});
export type PullRequest = z.infer<typeof PullRequestSchema>;

/** One entry of `GET repos/{r}/commits/{sha}/check-runs`. */
export const CheckRunSchema = z.object({
  /** GitHub's id of the run (a run listed by two reads, e.g. the latest runs and all runs, is one run). */
  id: z.number().int().optional(),
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  completed_at: z.string().nullable().optional(),
  /** When the run started: on a re-review of the head, only reviews submitted before the checked verdict started count. */
  started_at: z.string().nullable().optional(),
  /** The GitHub App that created the run: a run is identified by name AND app. */
  app: z.object({ id: z.number().int(), slug: z.string() }).nullable(),
  output: z.object({ title: z.string().nullable().optional(), summary: z.string().nullable().optional() }).nullable().optional(),
  /**
   * The open PRs whose head SHA or head branch matches the run's check suite (GitHub computes this). A run
   * on a commit that only another PR's branch was pushed with does not list this PR.
   */
  pull_requests: z
    .array(z.object({ number: z.number().int(), base: z.object({ repo: z.object({ url: z.string() }).partial().optional() }).partial().optional() }))
    .nullable()
    .optional(),
});
export type CheckRun = z.infer<typeof CheckRunSchema>;

/** One entry of `GET repos/{r}/pulls/{n}/reviews`. */
export const ReviewSchema = z.object({
  /** The review's id: Graphify's finding comments name it (`pull_request_review_id`), tying each to its review. */
  id: z.number().int().optional(),
  user: z.object({ login: z.string() }).nullable(),
  commit_id: z.string().nullable(),
  body: z.string().nullable(),
  submitted_at: z.string().nullable().optional(),
});
export type Review = z.infer<typeof ReviewSchema>;

/** `GET user`: the account the gate runs as (the agent acts with it; pr-author compares the PR's author with it). */
export const ViewerSchema = z.object({ login: z.string().min(1) });

/**
 * `GET repos/{r}/git/ref/heads/main`: main's commit, read once per evaluation. Files "on main" are read at
 * this SHA, never at `ref=main`, which a tag named `main` could make ambiguous.
 */
export const MainRefSchema = z.object({ ref: z.literal("refs/heads/main"), object: z.object({ type: z.literal("commit"), sha }) });

/**
 * `GET repos/{r}/git/trees/{commit}?recursive=1`: every entry of a commit's tree with its git file mode, object
 * type and id (read for onlyLedgerChangedSince). A truncated tree is refused (fail closed).
 */
export const GitTreeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), mode: z.string(), type: z.string(), sha: z.string() })),
});
/** One entry of a commit's recursive tree: git file mode, object type (blob, tree, commit) and object id. */
export interface TreeEntry {
  mode: string;
  type: string;
  sha: string;
}
/** A commit's full recursive tree (path → entry), or why it could not be read (fail closed). */
export type CommitTree = { commit: string; entries: ReadonlyMap<string, TreeEntry> } | { commit: string; error: string };
/**
 * What changed between T, the PR's latest commit with a settled Graphify review made for this PR, and the head H,
 * read only when T is not H: GitHub's compare T...H (is T an ancestor of H?) and the full trees of both commits
 * (which paths differ). The head counts as reviewed when the ledger is the only path that differs
 * (onlyLedgerChangedSince).
 */
export interface SinceReviewed {
  compare: RangeCompare;
  reviewedTree: CommitTree;
  headTree: CommitTree;
}
/**
 * Git file modes of ordinary files: since Graphify's last review the ledger may change only as an ordinary file
 * (onlyLedgerChangedSince; a symbolic link, 120000, or a submodule, 160000, in its place breaks it).
 */
export const REGULAR_FILE_MODES: ReadonlySet<string> = new Set(["100644", "100755"]);

/** One gate file: the copy that runs (`local`) and main's copy (`main`, null when main has no such file). */
export interface GateFile {
  path: string;
  local: string;
  main: string | null;
}
export const CheckRunsPageSchema = z.object({ total_count: z.number().int().nonnegative(), check_runs: z.array(CheckRunSchema) });

/** One entry of `GET repos/{r}/commits/{sha}/status` (`statuses`, the latest status per context). */
export const CommitStatusSchema = z.object({ context: z.string(), state: z.string() });
export type CommitStatus = z.infer<typeof CommitStatusSchema>;
export const CombinedStatusPageSchema = z.object({ statuses: z.array(CommitStatusSchema) });

/** One entry of `GET repos/{r}/pulls/{n}/comments` (review comments). */
export const ReviewCommentSchema = z.object({
  /** The comment's author: only Graphify's own comments count as findings it posted (carriedFindingsOfHead). */
  user: z.object({ login: z.string() }).nullable().optional(),
  body: z.string(),
  commit_id: z.string(),
  /** The commit the comment was made on (commit_id moves along with later pushes). */
  original_commit_id: z.string().optional(),
  /** The review the comment belongs to: ties a finding Graphify posted on the head to the verdict that posted it. */
  pull_request_review_id: z.number().int().nullable().optional(),
  html_url: z.string().optional(),
});
export type ReviewComment = z.infer<typeof ReviewCommentSchema>;

/** One entry of `GET repos/{r}/pulls/{n}/commits` (oldest first; GitHub lists at most 250). */
export const PullCommitSchema = z.object({ sha });
export type PullCommit = z.infer<typeof PullCommitSchema>;

/** The Graphify app's check runs on one commit of the PR. */
export interface CommitRuns {
  sha: string;
  checkRuns: CheckRun[];
}

/** The Graphify findings ledger in the repository; the gate reads it as of the PR's head. */
export const LEDGER_PATH = "docs/quality/graphify-ledger.json";

/**
 * `GET repos/{r}/compare/{A}...{B}` (only the fields read): whether A is an ancestor of B (status "ahead",
 * behind_by 0, merge base A). The gate reads T...H: T, the PR's latest commit with a settled Graphify review
 * made for this PR, with the head H (which paths differ comes from the two trees, not from GitHub's file list).
 */
export const CompareSchema = z.object({
  status: z.string(),
  ahead_by: z.number().int().nonnegative(),
  behind_by: z.number().int().nonnegative(),
  merge_base_commit: z.object({ sha }),
});
export type Compare = z.infer<typeof CompareSchema>;
/** A comparison `base`...`head` (T...H, see CompareSchema), or why it failed (the head then does not count as reviewed through T). */
export type RangeCompare = { base: string; head: string; compare: Compare } | { base: string; head: string; error: string };

/** One entry of `GET repos/{r}/rules/branches/main` (the rules active on the branch). */
export const BranchRuleSchema = z.object({ type: z.string(), parameters: z.unknown().optional() });
export type BranchRule = z.infer<typeof BranchRuleSchema>;
const RequiredStatusChecksParameters = z.object({
  required_status_checks: z.array(z.object({ context: z.string(), integration_id: z.number().int().nullable().optional() })),
});

// ---------------------------------------------------------------------------------------------
// Evaluation

export interface MergeReadinessInput {
  pr: PullRequest;
  /**
   * The login of the account the gate runs as (`GET user`). pr-author refuses a PR opened by any other account; it
   * cannot tell the agent's PRs from ones the user opened by hand with the same account, so merging only the
   * agent's own PRs rests on the policy (NEXORA-OP-1 §2.5).
   */
  viewer: string;
  /** The head SHA (or a prefix of at least 7 hex characters) the caller expects to merge. */
  expectedHead?: string | undefined;
  /** Every check run on the PR's head SHA (the latest run per check, as GitHub lists them by default). */
  checkRuns: CheckRun[];
  /**
   * Every run of the Graphify app on the head, superseded ones included (`filter=all`): a re-run that is
   * queued or says "Not reviewed" must not hide an earlier completed review of the head. Joined with the
   * Graphify runs of `checkRuns` for the head's review (graphifyOfHead) only.
   */
  headGraphifyRuns?: CheckRun[] | undefined;
  /**
   * The Graphify app's check runs on the PR's other commits, newest first (the head's come from
   * `checkRuns`; an entry for the head is ignored). The CLI reads them only until one holds a settled review,
   * except when the head's review reports findings without its inline-findings review: then it reads every one
   * (carriedFindingsOfHead checks every earlier review). Undefined: not read.
   */
  prCommitRuns?: CommitRuns[] | undefined;
  /** The latest commit status per context on the head SHA (none when the repository uses only check runs). */
  statuses?: CommitStatus[];
  /** Every review on the PR (read BEFORE the review comments, so a review seen has its comments seen). */
  reviews: Review[];
  /** Every review comment on the PR. */
  reviewComments: ReviewComment[];
  /** The gate files as they run and as they are on main. */
  gateFiles: GateFile[];
  /** The rules active on `main`. */
  rules: BranchRule[];
  /** The Graphify findings ledger as of the PR's head. */
  ledger: Ledger;
  /**
   * What changed between the PR's latest commit with a settled Graphify review made for this PR (T) and the head;
   * needed only when T is not the head (missing → the head does not count as reviewed through T).
   */
  sinceReviewed?: SinceReviewed | undefined;
  /** The time of the evaluation (Graphify's settle period is measured against it). */
  now: Date;
}

export interface MergeCondition {
  id: string;
  ok: boolean;
  detail: string;
}

export interface MergeReadiness {
  ready: boolean;
  conditions: MergeCondition[];
  /** Not ready, but only for reasons that can clear by waiting (checks or GitHub still computing). */
  retryable: boolean;
  /**
   * Which commit's Graphify review counted (null: none) and whether it is the head's. When it is not, the PR is
   * ready only when that commit is an ancestor of the head and the ledger is the only path changed since it
   * (NEXORA-OP-1 §2.5, §11): Graphify does not review a merged PR, so its review of the head can no longer come
   * after the merge.
   */
  graphify: { reviewedCommit: string | null; headReviewed: boolean };
}

/** True for the check run that the Graphify app itself posts (a same-named run from another app is a look-alike). */
export function isGraphifyRun(r: CheckRun): boolean {
  return r.name === GRAPHIFY_CHECK && r.app?.id === GRAPHIFY_APP.id;
}

/** The states of the Graphify app's run on the head that do not hold the merge (it is not a required check). */
export const GRAPHIFY_WAITING_STATES: ReadonlySet<string> = new Set(["queued", "in_progress"]);

/** The PR a review of an older commit must belong to (see graphifyReviewOf). */
export interface ReviewedPr {
  number: number;
  /** "owner/repo" of the PR's base repository. */
  repo: string;
}

/**
 * True when a Graphify run on `commit` belongs to `pr`: GitHub lists the PR in the run's pull_requests (its
 * check suite was pushed with the PR's branch or the commit is the PR's head), or Graphify posted a review
 * of `commit` on this PR. A commit the PR shares with another PR, reviewed only while Graphify reviewed that
 * other PR, does not qualify: Graphify never reviewed this PR's changes there.
 */
export function graphifyRunBelongsTo(pr: ReviewedPr, commit: string, run: CheckRun, reviews: readonly Review[]): boolean {
  const repoUrl = `/repos/${pr.repo}`.toLowerCase();
  // The entry must name this repository: GitHub always gives base.repo.url, so an entry without it is not
  // trusted as a link to this PR (a same-numbered PR elsewhere would otherwise count; GF-0044).
  const listed = (run.pull_requests ?? []).some((p) => p.number === pr.number && p.base?.repo?.url !== undefined && p.base.repo.url.toLowerCase().endsWith(repoUrl));
  return listed || reviews.some((r) => r.user?.login === GRAPHIFY_BOT && r.commit_id === commit);
}

/** A positive finding count in a Graphify run's title or summary ("9 open", "2 P1", "2 issues found", "Fix before merging"). */
const FINDING_COUNT = /\b[1-9]\d*\s+(?:open|P\d|issues?|findings?|bugs?|problems?)\b/i;
const FIX_VERDICT = /\bfix before merg/i;
/** The title of a Graphify run that did not review the commit ("Not reviewed: a newer commit was pushed"). */
const NOT_REVIEWED = /^not reviewed\b/i;
/** The title of the placeholder Graphify completes when its wait ends; the review runs in a newer run of the commit. */
const REVIEW_STARTED = /^\s*review started for this commit\b/i;
/**
 * The title of a completed Graphify run that carries its review verdict, a merge-confidence score out of 5
 * ("2/5 · Fix before merging · High impact", "5/5 · Safe to merge"). Only such a run is a finished review. Every
 * other completed run is not: "Not reviewed: …", and the placeholder "Review started for this commit" that
 * Graphify completes (neutral) when its 30-minute wait ends, while the review itself runs in a newer run of the
 * same commit (its summary: "The review's result is in the newer Graphify check").
 */
const REVIEW_VERDICT = /^\s*[0-5]\s*\/\s*5(?![\d/])/;
/** True when a completed Graphify run is a finished review: its title carries Graphify's verdict (REVIEW_VERDICT). */
export function isGraphifyVerdict(run: CheckRun): boolean {
  return REVIEW_VERDICT.test(run.output?.title ?? "");
}

/** True when a Graphify run's title or summary reports findings (a positive count, or the "Fix before merging" verdict). */
export function reportsGraphifyFindings(run: CheckRun): boolean {
  const title = run.output?.title ?? "";
  const summary = run.output?.summary ?? "";
  return FINDING_COUNT.test(summary) || FINDING_COUNT.test(title) || FIX_VERDICT.test(title) || FIX_VERDICT.test(summary);
}

/**
 * The verdicts of `commit` that Graphify posted inline: each inline-findings review of the commit by Graphify
 * belongs to the newest verdict on it completed no later than the review was submitted (Graphify completes the run,
 * then submits the review: seconds apart on PR #2). A review with no submission time, or submitted before every
 * verdict, belongs to none (fails closed). So an earlier verdict's inline findings never cover a re-run's new ones.
 */
export function inlineReviewOwners(commit: string, verdicts: readonly CheckRun[], reviews: readonly Review[]): Set<CheckRun> {
  return new Set(inlineReviewOwnership(commit, verdicts, reviews).values());
}

/**
 * Each inline-findings review of `commit` by Graphify with the verdict it belongs to (inlineReviewOwners). With
 * `anyGraphifyReview`, every review of the commit by Graphify, marked or not: Graphify posts a verdict's new findings
 * in more than one review at times (PR #2's 4b2688a: 6 in the marked review, 1 in an unmarked one submitted 1 s
 * earlier, both after the verdict completed), so counting the findings a verdict posted reads all of them. Graphify
 * submits some reviews while a run is still going (b88500b's investigation review, 28 s before its verdict completed):
 * the head's count takes only reviews submitted before the checked verdict's run started.
 */
export function inlineReviewOwnership(commit: string, verdicts: readonly CheckRun[], reviews: readonly Review[], anyGraphifyReview = false): Map<Review, CheckRun> {
  const completedMs = (r: CheckRun): number => (r.completed_at ? Date.parse(r.completed_at) : NaN);
  const out = new Map<Review, CheckRun>();
  for (const review of reviews) {
    if (review.user?.login !== GRAPHIFY_BOT || review.commit_id !== commit) continue;
    if (!anyGraphifyReview && !(review.body ?? "").includes(GRAPHIFY_INLINE_REVIEW_MARKER)) continue;
    const submitted = review.submitted_at ? Date.parse(review.submitted_at) : NaN;
    if (!Number.isFinite(submitted)) continue;
    let owner: CheckRun | undefined;
    for (const r of verdicts) {
      const done = completedMs(r);
      if (Number.isFinite(done) && done <= submitted && (owner === undefined || done > completedMs(owner))) owner = r;
    }
    if (owner !== undefined) out.set(review, owner);
  }
  return out;
}

/** The same check run: the same object, or the same GitHub id (a run listed twice, e.g. latest and superseded). */
export function sameCheckRun(a: CheckRun, b: CheckRun): boolean {
  return a === b || (a.id !== undefined && a.id === b.id);
}

const LAST_REVIEWED = /\blast reviewed `([0-9a-f]{7,64})`/i;
const REVIEW_ORDINAL = /\bReview (\d{1,6})\b/;

/**
 * Graphify's number for a verdict and the commit it names: its summary's line "… · Review N · last reviewed `<sha>`"
 * (Graphify numbers the reviews of a PR; the first one's line has no "Review N", so it is 1). Undefined when the
 * line is missing or names no commit (fail closed).
 */
export function graphifyReviewNumber(run: CheckRun): { ordinal: number; commit: string } | undefined {
  const lines = (run.output?.summary ?? "").split("\n").filter((line) => LAST_REVIEWED.test(line));
  if (lines.length !== 1) return undefined;
  const line = lines[0] ?? "";
  const commit = LAST_REVIEWED.exec(line)?.[1];
  if (commit === undefined) return undefined;
  const ordinal = REVIEW_ORDINAL.exec(line)?.[1];
  return { ordinal: ordinal === undefined ? 1 : Number(ordinal), commit: commit.toLowerCase() };
}

/** The state of Graphify's review of one commit. */
export type GraphifyReviewState =
  | { reviewed: true; run: CheckRun; inline: boolean; detail: string }
  | {
      reviewed: false;
      detail: string;
      retryable: boolean;
      /**
       * A completed Graphify run that is an actual review of the commit exists, unfinished only because it is
       * settling or its inline-findings review is missing. On the head, such a review is never bypassed by
       * an older commit's review: its findings must be read and triaged.
       */
      completedReview: boolean;
      /**
       * Set only when the commit's settled run reports findings and its inline-findings review is missing: that run.
       * On the head the gate then checks whether every finding it reports was carried from earlier reviews of the
       * PR (carriedFindingsOfHead); the state itself stays "not reviewed".
       */
      findingsRun?: CheckRun;
    };

/**
 * Whether Graphify finished reviewing `commit`. A completed run alone is not a finished review: the run must
 * come from the Graphify app, conclude success or neutral, be an actual review whose title carries Graphify's
 * verdict (isGraphifyVerdict; not "Not reviewed: a newer commit was pushed" nor the placeholder "Review started
 * for this commit"), have completed at least GRAPHIFY_SETTLE_MS ago (Graphify posts its inline findings
 * seconds AFTER the run completes) and, when it reports findings, an inline-findings review of this commit by
 * Graphify that belongs to that verdict must exist (inlineReviewOwners: submitted no earlier than the verdict
 * completed and before any newer verdict of the commit completed). `retryable`: the review can still arrive by waiting (a run is queued, running or settling).
 * With `pr`, only runs that belong to that PR count (graphifyRunBelongsTo): the gate passes it for every
 * commit, the head included (a review made only for another PR that shares the commit does not count).
 */
export function graphifyReviewOf(commit: string, runs: readonly CheckRun[], reviews: readonly Review[], now: Date, pr?: ReviewedPr): GraphifyReviewState {
  const appRuns = runs.filter(isGraphifyRun);
  const graphifyRuns = pr === undefined ? appRuns : appRuns.filter((r) => graphifyRunBelongsTo(pr, commit, r, reviews));
  if (graphifyRuns.length === 0 && appRuns.length > 0)
    return { reviewed: false, detail: `Graphify run(s) not linked to PR #${pr?.number ?? "?"} (a review made for another PR does not count)`, retryable: false, completedReview: false };
  const running = graphifyRuns.filter((r) => r.status !== "completed");
  const runningNote = running.length ? `; ${running.map((r) => r.status).join(", ")} (it starts once pushes stop for 30 minutes)` : "";
  if (graphifyRuns.length === 0) return { reviewed: false, detail: "no Graphify run", retryable: false, completedReview: false };
  const completedMs = (r: CheckRun): number => (r.completed_at ? Date.parse(r.completed_at) : NaN);
  // The newest completed run that carries a review verdict; a run without one ("Not reviewed", the "Review
  // started for this commit" placeholder) only when there is none, and then it is never a review. A later run
  // without a verdict (a re-run that hit a limit) does not undo a review of the same commit: its findings stand.
  const finished = graphifyRuns
    .filter((r) => r.status === "completed" && (r.conclusion === "success" || r.conclusion === "neutral"))
    .sort((a, b) => (completedMs(b) || 0) - (completedMs(a) || 0));
  const latest = finished.find(isGraphifyVerdict) ?? finished[0];
  if (latest === undefined) {
    if (running.length > 0)
      return { reviewed: false, detail: running.map((r) => r.status).join(", ") + " (it starts once pushes stop for 30 minutes)", retryable: true, completedReview: false };
    const concluded = graphifyRuns.map((r) => r.conclusion ?? "none").join(", ");
    return { reviewed: false, detail: `concluded ${concluded}`, retryable: false, completedReview: false };
  }
  const title = latest.output?.title ?? "";
  const age = now.getTime() - completedMs(latest);
  const reportsFindings = reportsGraphifyFindings(latest);
  // Only an inline-findings review that belongs to `latest` posts its findings (inlineReviewOwners): one an earlier
  // verdict of the commit posted does not cover a re-run's new findings.
  const inline = inlineReviewOwners(commit, finished.filter(isGraphifyVerdict), reviews).has(latest);
  if (!isGraphifyVerdict(latest))
    return {
      reviewed: false,
      detail: `${NOT_REVIEWED.test(title) ? "not reviewed" : "no completed run carries a review verdict (a score out of 5), so it is not a finished review"}: "${title}"${runningNote}`,
      retryable: running.length > 0,
      completedReview: false,
    };
  if (!(age >= GRAPHIFY_SETTLE_MS))
    return {
      reviewed: false,
      detail: `completed ${Number.isNaN(age) ? "at an unknown time" : `${Math.max(0, Math.round(age / 1000))} s ago`}; its findings are posted after the run, so the review counts ${GRAPHIFY_SETTLE_MS / 60000} minutes after completion${runningNote}`,
      retryable: !Number.isNaN(age) || running.length > 0,
      completedReview: true,
    };
  if (reportsFindings && !inline)
    return {
      reviewed: false,
      detail: `reports findings ("${title}") but its inline-findings review of this commit is missing: read the PR${runningNote}`,
      retryable: running.length > 0,
      completedReview: true,
      findingsRun: latest,
    };
  return { reviewed: true, run: latest, inline, detail: `${latest.conclusion}: "${title}"${inline ? "; inline findings read" : ""}` };
}

/**
 * Graphify's review of the PR's head, made for `pr` (`state`), and whether an older commit's review may count
 * instead (`olderMayCount`): only while the head has no completed review at all, i.e. no Graphify run, a
 * queued or in-progress one, or completed ones without a review verdict ("Not reviewed", "Review started for this
 * commit"). A completed review of the head, which may report
 * findings, is never bypassed: not while it settles or lacks its inline-findings review, and not when GitHub
 * does not link it to this PR (fail closed). `retryable`: waiting can change the outcome.
 */
export function graphifyOfHead(
  head: string,
  runs: readonly CheckRun[],
  reviews: readonly Review[],
  now: Date,
  pr: ReviewedPr,
): { state: GraphifyReviewState; olderMayCount: boolean; retryable: boolean } {
  const own = graphifyReviewOf(head, runs, reviews, now, pr);
  if (own.reviewed) return { state: own, olderMayCount: false, retryable: false };
  const any = graphifyReviewOf(head, runs, reviews, now);
  const appRuns = runs.filter(isGraphifyRun);
  const unlinked = appRuns.length > 0 && !appRuns.some((r) => graphifyRunBelongsTo(pr, head, r, reviews));
  // Runs GitHub does not link to this PR: what they are (queued, settling, …) still decides whether waiting helps.
  // A composite of runs not linked to this PR never carries a findings run (carriedFindingsOfHead reads only this PR's).
  const state: GraphifyReviewState =
    unlinked && !any.reviewed ? { reviewed: false, detail: `${any.detail}; ${own.detail}`, retryable: any.retryable, completedReview: any.completedReview } : own;
  const completed = own.completedReview || any.reviewed || any.completedReview;
  return { state, olderMayCount: !completed, retryable: state.reviewed ? false : state.retryable };
}

/**
 * The counts in a Graphify review's summary: "**Since the last review:** X of Y fixed, Z open" (`fixed` X, `previous`
 * Y, `open` Z) and the findings line "N P1, N P2, N P3 bugs" (any subset of priorities, each at most once), whose
 * total is `findings`. For a review with one bug Graphify writes "1 P1 bug checked against the code" (PR #46's head
 * fcbc074): these words, and no others, may follow a single bug; they change no count. Items after the bugs on that
 * line (" · 1 cleanup suggestion") are added to `findings`: what cannot be told apart from a finding counts as one
 * (fail closed).
 */
export interface GraphifyCounts {
  fixed: number;
  previous: number;
  open: number;
  findings: number;
  /** The two lines as Graphify wrote them, for the gate's detail. */
  sinceLine: string;
  findingsLine: string;
}

const SINCE_MENTION = /since the last review/i;
const SINCE_LINE = /^\s*(?:\*\*)?Since the last review:(?:\*\*)?\s*(\d{1,6}) of (\d{1,6}) fixed, (\d{1,6}) open\s*$/;
/** A line that starts with a priority count ("1 P1, …"): the findings line, or one the gate cannot read. */
const FINDINGS_MENTION = /^\s*\d+\s+P\d\b/;
const FINDINGS_LINE = /^\s*(\d{1,6} P\d(?:, \d{1,6} P\d)*) bugs?(?:(?<=^\s*1 P\d bug) checked against the code)?((?: · \d{1,6} [a-z][a-z -]*[a-z])*)\s*$/;

const BUG_TOTAL = /^\s*(\d{1,6} P\d(?:, \d{1,6} P\d)*) bugs?\b/;

/**
 * The bugs a Graphify verdict reports: the sum of its priority counts ("2 P1, 5 P2, 2 P3 bugs" is 9; items after
 * them, such as " · 1 cleanup suggestion", are not bugs and Graphify does not carry them into the next review's
 * "X of Y fixed"); 0 for a verdict that reports no finding; undefined when it cannot be read (fail closed).
 * PR #2's reviews chain this way: b88500b 1 bug → 4b2688a "0 of 1 fixed" (8 bugs) → 4887396 "0 of 8" (8) →
 * 5fa82a2 "1 of 8" (9) → a46cac6 "1 of 9".
 */
export function graphifyBugTotal(run: CheckRun): number | undefined {
  const counted = (run.output?.summary ?? "").split(/\r?\n/).filter((l) => FINDINGS_MENTION.test(l));
  if (counted.length === 0) return reportsGraphifyFindings(run) ? undefined : 0;
  if (counted.length !== 1) return undefined;
  const m = BUG_TOTAL.exec(counted[0] ?? "");
  if (m === null) return undefined;
  const parts = (m[1] ?? "").split(", ").map((part) => part.split(" ") as [string, string]);
  if (new Set(parts.map(([, p]) => p)).size !== parts.length) return undefined;
  return parts.reduce((total, [n]) => total + Number(n), 0);
}

/**
 * The Y of a Graphify verdict's "Since the last review: X of Y fixed, Z open" line: the findings of the review it
 * compares with. null: the summary has no such line (the PR's first review); undefined: it cannot be read.
 */
export function graphifySincePrevious(run: CheckRun): number | null | undefined {
  const since = readSinceLine((run.output?.summary ?? "").split(/\r?\n/));
  if (since.ok) return since.previous;
  return since.lines === 0 ? null : undefined;
}

/**
 * The one "Since the last review: X of Y fixed, Z open" line among `lines`, in the exact form and with X + Z = Y, or
 * why it cannot be read (`lines`: how many lines mention it). The one parser of that line (fail closed).
 */
function readSinceLine(
  lines: string[],
): { ok: true; fixed: number; previous: number; open: number; sinceLine: string } | { ok: false; lines: number; detail: string } {
  const since = lines.filter((l) => SINCE_MENTION.test(l));
  if (since.length !== 1) return { ok: false, lines: since.length, detail: `the summary has ${since.length} "Since the last review" lines, not exactly one` };
  const sinceLine = (since[0] ?? "").trim();
  const s = SINCE_LINE.exec(sinceLine);
  if (s === null) return { ok: false, lines: 1, detail: `the line "${sinceLine}" is not "Since the last review: X of Y fixed, Z open"` };
  const [fixed, previous, open] = [s[1], s[2], s[3]].map(Number) as [number, number, number];
  if (fixed + open !== previous) return { ok: false, lines: 1, detail: `"${sinceLine}" does not add up (${fixed} fixed + ${open} open is not ${previous})` };
  return { ok: true, fixed, previous, open, sinceLine };
}

/**
 * Reads GraphifyCounts from a Graphify run's summary, or says why it cannot (fail closed): exactly one "Since the
 * last review" line, in the exact form, with X + Z = Y; exactly one line that starts with a priority count, in the
 * exact form, each priority at most once and a total of at least one.
 */
export function parseGraphifyCounts(summary: string): { ok: true; counts: GraphifyCounts } | { ok: false; detail: string } {
  const lines = summary.split(/\r?\n/);
  const since = readSinceLine(lines);
  if (!since.ok) return { ok: false, detail: since.detail };
  const { fixed, previous, open, sinceLine } = since;
  const counted = lines.filter((l) => FINDINGS_MENTION.test(l));
  if (counted.length !== 1) return { ok: false, detail: `the summary has ${counted.length} lines that count findings by priority ("N P1, N P2 bugs"), not exactly one` };
  const findingsLine = (counted[0] ?? "").trim();
  const f = FINDINGS_LINE.exec(findingsLine);
  if (f === null) return { ok: false, detail: `the line "${findingsLine}" is not "N P1, N P2, N P3 bugs"` };
  const priorities = (f[1] ?? "").split(", ").map((part) => part.split(" ") as [string, string]);
  const seen = new Set(priorities.map(([, p]) => p));
  if (seen.size !== priorities.length) return { ok: false, detail: `the line "${findingsLine}" names a priority twice` };
  const extras = [...(f[2] ?? "").matchAll(/ · (\d+) /g)].map((m) => Number(m[1]));
  const findings = [...priorities.map(([n]) => Number(n)), ...extras].reduce((a, b) => a + b, 0);
  if (findings < 1) return { ok: false, detail: `the line "${findingsLine}" counts no finding although the verdict reports findings` };
  return { ok: true, counts: { fixed, previous, open, findings, sinceLine, findingsLine } };
}

/**
 * Whether the head's settled Graphify review whose verdict reports findings, but whose inline-findings review of
 * the head is missing, counts as a settled review of the head because every finding it reports was carried from
 * earlier reviews of this PR (PR #2's head a46cac6: "Since the last review: 1 of 9 fixed, 8 open" and "1 P1, 5 P2,
 * 2 P3 bugs", while its code review "reported no issues": Graphify posts an inline-findings review only for new
 * findings). It counts only when ALL hold, and fails closed on anything it cannot read:
 *  1. the summary carries "Since the last review: X of Y fixed, Z open" and the findings line (parseGraphifyCounts);
 *  2. the findings total is at most Z, the findings still open from earlier reviews: none is new;
 *  3. the PR's commits were read in full (`history.commits`, not truncated, with every Graphify run of each, superseded
 *     ones included) and EVERY Graphify verdict run on them, the head's included, is made for this PR, concluded
 *     success or neutral, and was posted: an inline-findings review of its commit by Graphify belongs to it (the
 *     newest verdict on that commit completed no later than the review was submitted is the one it posts), or the run
 *     reports no finding, or it reports only findings carried from the reviews before it (its counts read, its total
 *     at most its Z). So a finding Graphify reported whose inline-findings review never arrived refuses, also when it
 *     is carried to the head, and also when an earlier verdict of the same commit has one;
 *  4. no review is missing: every verdict read names its own commit in Graphify's "Review N · last reviewed
 *     `<commit>`" line, the numbers are exactly 1..N with none twice, and the head's review is N (so no review of a
 *     commit the PR no longer lists, after a force-push, or of another PR is skipped); and the verdicts chain:
 *     ordered by completion, each verdict's "Since the last review" Y equals the bugs the verdict before it reports
 *     (graphifyBugTotal), and the first one read has none to compare with (no such line, or Y 0);
 *  5. Z is at most the distinct finding keys Graphify itself posted on the PR's earlier commits and, on the head,
 *     in its reviews of the head that belong to the head's earlier verdicts reporting findings (a re-review of the
 *     head: `history.postedFindings`, comments by Graphify only, each tied to its review by the review's id; marked or
 *     unmarked reviews alike, by time as in inlineReviewOwners, submitted before the checked verdict's run started). A count bound only: it assumes each verdict's reviews
 *     posted all of its new findings, as Graphify did on PR #2 (a verdict that posted only some of them, while keys
 *     of findings fixed since make up the difference, is not caught here: a known limitation, GRAPHIFY-LEDGER.md). (That some earlier verdict was posted inline follows from 3 and 4: the first verdict of the chain has
 *     nothing to carry, so its findings were posted; it is checked again below only as a backstop.)
 *  6. graphify-triaged holds (`triaged`, that condition's result): every finding posted on the PR is resolved in the
 *     ledger, with every commit it was posted on, and the ledger has no open entries. Conditions 3 to 5 make "posted" cover every carried finding, so
 *     "resolved in the ledger" does too;
 *  7. no Graphify run on any commit of the PR, the head included, is queued or running, no earlier commit's newest
 *     verdict is settling, and no commit's newest completed Graphify run is the "Review started for this commit"
 *     placeholder: findings may still come (refused last, as retryable, so a refusal that waiting cannot clear is
 *     reported first). A placeholder followed by a run that ended without a verdict (failed, cancelled, a limit)
 *     does not hold the merge. An earlier commit's verdict still settling completed after the head's (which has
 *     settled), so Graphify normally numbers it after the head's and 4 refuses first (exit 1: re-run the head's
 *     review or push); the wait holds only when Graphify's numbers do not follow completion (defence in depth).
 * `detail` says which case applied.
 */
export function carriedFindingsOfHead(
  head: string,
  run: CheckRun,
  reviews: readonly Review[],
  triaged: { ok: boolean },
  history: CarriedHistory,
): { ok: boolean; detail: string; retryable?: boolean } {
  const parsed = parseGraphifyCounts(run.output?.summary ?? "");
  if (!parsed.ok) return { ok: false, detail: `its counts cannot be read: ${parsed.detail}` };
  const { counts } = parsed;
  const read = `"${counts.sinceLine}", "${counts.findingsLine}"`;
  const refuse = (why: string) => ({ ok: false, detail: `${read}: ${why}` });
  if (counts.findings > counts.open)
    return {
      ok: false,
      detail: `${read}: ${counts.findings} finding(s) reported but only ${counts.open} open from earlier reviews, so at least ${counts.findings - counts.open} is new and posted nowhere yet`,
    };
  if (history.commits === undefined) return refuse("but the PR's earlier commits were not read, so it cannot be shown that the open findings were posted");
  if (history.truncated) return refuse("but GitHub lists only the first 250 of the PR's commits, so an earlier review whose findings were never posted may not have been seen");
  // Every finding still open was posted by Graphify on an earlier commit, each with its own key: more open findings
  // than distinct keys Graphify posted means one was never posted (and never triaged).
  if (counts.open > history.postedFindings)
    return refuse(
      `but Graphify posted only ${history.postedFindings} distinct finding(s) on the PR's earlier commits and in earlier reviews of the head, fewer than the ${counts.open} still open, so at least ${counts.open - history.postedFindings} cannot be shown to have been posted and triaged`,
    );
  const completedMs = (r: CheckRun): number => (r.completed_at ? Date.parse(r.completed_at) : NaN);
  const verdicts: { at: string; sha: string; run: CheckRun }[] = [];
  const posted: string[] = [];
  let pending: { at: string; detail: string } | undefined;
  const seen = new Set<string>();
  const all: CommitRuns[] = [{ sha: head, checkRuns: [...history.headRuns] }, ...history.commits.filter((c) => c.sha !== head)];
  for (const c of all) {
    const at = c.sha.slice(0, 7);
    const appRuns = c.checkRuns.filter(isGraphifyRun).filter((r) => {
      const key = r.id !== undefined ? `id:${r.id}` : `${c.sha}|${r.status}|${r.completed_at ?? ""}|${r.output?.title ?? ""}|${r.output?.summary ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const commitVerdicts = appRuns.filter((r) => r.status === "completed" && isGraphifyVerdict(r));
    const postedHere = inlineReviewOwners(c.sha, commitVerdicts, reviews);
    for (const r of commitVerdicts) {
      if (!graphifyRunBelongsTo(history.pr, c.sha, r, reviews))
        return refuse(`but a Graphify review of ${at} ("${r.output?.title ?? ""}") is not linked to PR #${history.pr.number}, so the findings it compared with may come from another PR`);
      if (r.conclusion !== "success" && r.conclusion !== "neutral")
        return refuse(`but a Graphify review of ${at} ("${r.output?.title ?? ""}") concluded ${r.conclusion ?? "none"}, so its findings may never have been posted`);
      verdicts.push({ at, sha: c.sha, run: r });
      if (!reportsGraphifyFindings(r) || postedHere.has(r)) continue;
      const own = parseGraphifyCounts(r.output?.summary ?? "");
      if (!own.ok)
        return refuse(
          `but Graphify's review of ${at} ("${r.output?.title ?? ""}") reports findings, no inline-findings review of ${at} belongs to it and its counts cannot be read (${own.detail}), so its findings may never have been posted or triaged`,
        );
      if (own.counts.findings > own.counts.open)
        return refuse(
          `but Graphify's review of ${at} ("${own.counts.sinceLine}", "${own.counts.findingsLine}") reported at least ${own.counts.findings - own.counts.open} new finding(s) and no inline-findings review of ${at} belongs to it, so they were never posted or triaged`,
        );
    }
    // Still queued or running (also beside a settled, posted verdict: a re-run's findings may still come), settling,
    // or the newest completed run is the placeholder (its review runs in a run not listed yet). A placeholder that a
    // run without a verdict followed (failed, cancelled, a limit) holds nothing: waiting would not change it. The
    // head too: a re-run of the head's review may still post new findings.
    const unfinished = appRuns.filter((r) => r.status !== "completed");
    const newestCompleted = appRuns
      .filter((r) => r.status === "completed")
      .sort((a, b) => (completedMs(b) || 0) - (completedMs(a) || 0))[0];
    const placeholderNewest = newestCompleted !== undefined && REVIEW_STARTED.test(newestCompleted.output?.title ?? "");
    if (c.sha === head) {
      // A re-review of the head: an earlier verdict of the head posted its findings inline (the head's own `run` never
      // has an inline-findings review on this path).
      if ([...postedHere].some((r) => !sameCheckRun(r, run) && reportsGraphifyFindings(r))) posted.push(at);
      if (pending === undefined && (unfinished.length > 0 || placeholderNewest))
        pending = {
          at,
          detail: unfinished.length > 0 ? `a Graphify re-run of the head is still ${unfinished.map((r) => r.status).join(", ")}` : `its newest Graphify run is "Review started for this commit"`,
        };
      continue;
    }
    if ([...postedHere].some(reportsGraphifyFindings)) posted.push(at);
    const state = graphifyReviewOf(c.sha, c.checkRuns, reviews, history.now, history.pr);
    // A carried-only review (findingsRun, checked above) is settled; a settling one has no findingsRun yet.
    const waiting = !state.reviewed && (state.retryable || (state.completedReview && state.findingsRun === undefined));
    if (pending === undefined && (unfinished.length > 0 || waiting || placeholderNewest))
      pending = {
        at,
        detail:
          unfinished.length > 0
            ? `a Graphify run is still ${unfinished.map((r) => r.status).join(", ")}`
            : waiting
              ? state.detail
              : `its newest Graphify run is "Review started for this commit"`,
      };
  }
  // 4a: Graphify's numbers. Every verdict read names its own commit and carries its number; the numbers are exactly
  // 1..N with none twice, and the head's review is N. A review Graphify made of a commit the PR no longer lists (a
  // force-push) or of another PR leaves a gap, whatever its counts.
  const numbered: { at: string; ordinal: number }[] = [];
  for (const v of verdicts) {
    const n = graphifyReviewNumber(v.run);
    if (n === undefined) return refuse(`but Graphify's review of ${v.at} ("${v.run.output?.title ?? ""}") has no readable "Review N · last reviewed \`<commit>\`" line, so it cannot be shown that no review is missing`);
    if (!v.sha.toLowerCase().startsWith(n.commit))
      return refuse(`but Graphify's review on ${v.at} says it reviewed ${n.commit.slice(0, 7)}, another commit, so its findings may belong elsewhere`);
    numbered.push({ at: v.at, ordinal: n.ordinal });
  }
  const ordinals = numbered.map((n) => n.ordinal).sort((a, b) => a - b);
  const last = ordinals.length;
  const twice = ordinals.find((o, k) => k > 0 && ordinals[k - 1] === o);
  if (twice !== undefined)
    return refuse(`but Graphify's reviews read are numbered ${ordinals.join(", ")}: review ${twice} is counted twice, so the reviews read are not Graphify's reviews of this PR one by one`);
  const missing = ordinals.findIndex((o, k) => o !== k + 1);
  if (missing !== -1)
    return refuse(
      `but Graphify's reviews read are numbered ${ordinals.join(", ")}, not 1 to ${last}: review ${missing + 1} is not among the PR's commits read (a force-push, or another PR), so its findings may never have been posted here`,
    );
  if (graphifyReviewNumber(run)?.ordinal !== last) return refuse(`but the head's review is not Graphify's newest review of the PR (review ${last}), so a review completed after it may carry findings not read here: re-run Graphify's review of the head or push`);
  // 4b: the chain of counts over every verdict read, oldest first.
  const ordered = [...verdicts].sort((a, b) => (completedMs(a.run) || 0) - (completedMs(b.run) || 0));
  for (let k = 0; k < ordered.length; k++) {
    const v = ordered[k];
    if (v === undefined) continue;
    const previous = graphifySincePrevious(v.run);
    if (previous === undefined) return refuse(`but the "Since the last review" line of Graphify's review of ${v.at} cannot be read`);
    if (previous === null) continue;
    const before = k > 0 ? ordered[k - 1] : undefined;
    const expected = before === undefined ? 0 : graphifyBugTotal(before.run);
    if (expected === undefined) return refuse(`but the bugs Graphify's review of ${before?.at ?? "?"} reports cannot be read, so the reviews cannot be shown to chain`);
    if (previous !== expected)
      return refuse(
        `but Graphify's review of ${v.at} compares with a review of ${previous} finding(s), while the review read before it${before === undefined ? " is none" : ` (of ${before.at}) reports ${expected}`}: a review it compared with is not among the PR's commits read (a force-push, or another PR), so its findings may never have been posted here`,
      );
  }
  if (!triaged.ok) return refuse("but graphify-triaged does not hold (a finding posted on the PR or a ledger entry is still unresolved)");
  if (pending !== undefined) return { ...refuse(`but Graphify's review of ${pending.at} has not settled (${pending.detail}), so its findings may not be posted yet`), retryable: true };
  // Backstop: 3 and 4 already imply it (the chain's first verdict carries nothing, so its findings were posted).
  if (posted.length === 0)
    return refuse("but no earlier commit of the PR, nor an earlier review of the head, has a Graphify inline-findings review made for this PR, so the open findings were never posted");
  return {
    ok: true,
    detail: `${read}: all ${counts.findings} finding(s) carried from earlier reviews of this PR (inline-findings reviews of ${posted.join(", ")}; every Graphify review of the PR's commits was posted or only carried findings, and the ${ordered.length} review(s), numbered 1 to ${last}, chain), none new, and every finding posted on the PR is resolved in the ledger (graphify-triaged)`,
  };
}

/** What carriedFindingsOfHead reads of the PR's commits. */
export interface CarriedHistory {
  /** The Graphify app's runs on the PR's other commits (every run, superseded ones included), newest first; undefined when they were not read. */
  commits: readonly CommitRuns[] | undefined;
  /** Every run on the head (the latest per check and the Graphify app's superseded ones). */
  headRuns: readonly CheckRun[];
  now: Date;
  pr: ReviewedPr;
  /** GitHub listed only part of the PR's commits (it lists at most 250). */
  truncated: boolean;
  /**
   * The number of distinct finding keys Graphify itself posted on the PR's commits other than the head, and on the
   * head in Graphify's reviews of the head (marked or not) that belong, by time, to the head's earlier verdicts that
   * report findings and were submitted before the checked verdict's run started (a re-review of the head; comments by
   * Graphify only, each tied to its review by id).
   */
  postedFindings: number;
}

/** The directories that hold the ledger (`docs`, `docs/quality`): their tree objects change with it. */
const LEDGER_DIRS: readonly string[] = LEDGER_PATH.split("/")
  .slice(0, -1)
  .map((_, k, parts) => parts.slice(0, k + 1).join("/"));

/**
 * Whether the head H counts as reviewed through T, the PR's latest commit with a settled Graphify review made for
 * this PR (NEXORA-OP-1 §2.5, §11): T is an ancestor of H (compare T...H: status "ahead", behind_by 0, ahead_by > 0,
 * merge base T) and the ONLY path that differs between T's tree and H's tree is the ledger (recording the triage of
 * T's review changes the head). The trees are compared, not commit messages or GitHub's file list: every path of
 * either tree must be the same entry (mode, type, object id) on both sides, except the ledger, which must be an
 * ordinary file of the same mode on both sides, and the directories that hold it, which must stay directories
 * (their object ids change with the ledger). Any other added, removed, modified or mode-changed path, a rename
 * (the ledger's included), a symbolic link or a submodule breaks it. A tree that could not be read, a comparison
 * that failed or was made for other commits refuses (fail closed).
 */
export function onlyLedgerChangedSince(reviewed: string, head: string, since: SinceReviewed | undefined): { ok: boolean; detail: string } {
  const r = reviewed.slice(0, 7);
  if (since === undefined) return { ok: false, detail: `what changed after ${r} was not read` };
  const c = since.compare;
  if (c.base !== reviewed || c.head !== head) return { ok: false, detail: `${r} was not compared with the head` };
  if ("error" in c) return { ok: false, detail: `comparing ${r} with the head failed (${c.error})` };
  const { compare } = c;
  if (compare.status !== "ahead" || compare.behind_by !== 0 || compare.ahead_by === 0 || compare.merge_base_commit.sha !== reviewed)
    return { ok: false, detail: `${r} is not an ancestor of the head (compare status ${compare.status}, ahead ${compare.ahead_by}, behind ${compare.behind_by})` };
  const trees: ReadonlyMap<string, TreeEntry>[] = [];
  for (const [tree, commit, name] of [
    [since.reviewedTree, reviewed, r],
    [since.headTree, head, "the head"],
  ] as const) {
    if (tree.commit !== commit) return { ok: false, detail: `the tree of ${name} was not read` };
    if ("error" in tree) return { ok: false, detail: `the tree of ${name} could not be read (${tree.error})` };
    trees.push(tree.entries);
  }
  const [before = new Map<string, TreeEntry>(), after = new Map<string, TreeEntry>()] = trees;
  const differing: string[] = [];
  let ledgerChanged = false;
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(path);
    const b = after.get(path);
    if (a !== undefined && b !== undefined && a.mode === b.mode && a.type === b.type && a.sha === b.sha) continue;
    if (a === undefined || b === undefined) {
      differing.push(`${path} (${a === undefined ? "added" : "removed"})`);
      continue;
    }
    if (a.mode !== b.mode || a.type !== b.type) {
      differing.push(`${path} (mode ${a.mode} ${a.type} → ${b.mode} ${b.type})`);
      continue;
    }
    if (path === LEDGER_PATH && a.type === "blob" && REGULAR_FILE_MODES.has(a.mode)) {
      ledgerChanged = true;
      continue;
    }
    if (LEDGER_DIRS.includes(path) && a.type === "tree") continue;
    differing.push(`${path} (modified)`);
  }
  if (differing.length > 0)
    return {
      ok: false,
      detail: `paths other than ${LEDGER_PATH} differ between ${r} and the head: ${differing.slice(0, 5).join(", ")}${differing.length > 5 ? `, … (${differing.length})` : ""}`,
    };
  return {
    ok: true,
    detail: ledgerChanged ? `the only path that differs between ${r}'s tree and the head's is ${LEDGER_PATH}` : `the head's tree is identical to ${r}'s`,
  };
}

/** The condition ids, in evaluation order. */
export const CONDITION_IDS = [
  "pr-open",
  "base-main",
  "same-repo",
  "pr-author",
  "head-pinned",
  "gate-integrity",
  "server-rules",
  "checks-complete",
  "verify-green",
  "no-failed-checks",
  "graphify-reviewed",
  "graphify-triaged",
  "mergeable",
] as const;

const FINDING_MARKER = "graphify-finding:v1";
const FINDING_KEY = /<!--\s*graphify-finding:v1\s+key=([0-9a-f]+)/g;
/** The start of a finding marker, whether or not its key can be read. */
const MARKER_START = /<!--\s*graphify-finding:v1/g;
const GRAPHIFY_KEY = /^[0-9a-f]{16,128}$/;

export function evaluateMergeReadiness(input: MergeReadinessInput): MergeReadiness {
  const { pr, checkRuns, reviewComments, rules, ledger } = input;
  const statuses = input.statuses ?? [];
  const head = pr.head.sha;
  const conditions: (MergeCondition & { retryable: boolean })[] = [];
  const add = (id: (typeof CONDITION_IDS)[number], ok: boolean, detail: string, retryable = false): void => {
    conditions.push({ id, ok, detail, retryable: !ok && retryable });
  };

  // pr-open
  if (pr.merged) add("pr-open", false, `PR #${pr.number} is already merged`);
  else if (pr.state !== "open") add("pr-open", false, `PR #${pr.number} is ${pr.state}`);
  else if (pr.draft) add("pr-open", false, `PR #${pr.number} is a draft`);
  else add("pr-open", true, `PR #${pr.number} is open and not a draft`);

  // base-main
  add("base-main", pr.base.ref === "main", pr.base.ref === "main" ? "base is main" : `base is ${pr.base.ref}, not main`);

  // same-repo
  const headRepo = pr.head.repo?.full_name;
  const baseRepo = pr.base.repo.full_name;
  add(
    "same-repo",
    headRepo !== undefined && headRepo === baseRepo,
    headRepo === undefined ? "the head repository no longer exists" : headRepo === baseRepo ? `head is in ${baseRepo}` : `head is in ${headRepo}, a fork of ${baseRepo}: fork PRs are not merged`,
  );

  // pr-author: refuses a PR opened by any account other than the one the gate runs as; such a PR is the user's to
  // merge (NEXORA-OP-1 §2.5), which keeps third-party code out of main through the agent. The agent acts with the
  // user's account, so this cannot tell the agent's PRs from ones the user opened by hand with it: merging only the
  // PRs the agent opened rests on the policy, not on this condition. Compared exactly; an unknown author refuses
  // (fail closed).
  const author = pr.user?.login;
  if (author === undefined || author === "") add("pr-author", false, `GitHub reports no author for PR #${pr.number}: the agent merges only the PRs opened by ${input.viewer}, the account the gate runs as`);
  else if (author === input.viewer) add("pr-author", true, `opened by ${author}, the account the gate runs as`);
  else
    add(
      "pr-author",
      false,
      `opened by ${author}, not by ${input.viewer}, the account the gate runs as: the agent merges only the PRs it opened; the user merges this one (NEXORA-OP-1 §2.5)`,
    );

  // head-pinned
  const expected = input.expectedHead?.toLowerCase();
  if (expected === undefined) add("head-pinned", true, `no expected head given; merging exactly ${head}`);
  else if (!/^[0-9a-f]{7,64}$/.test(expected)) add("head-pinned", false, `expected head "${input.expectedHead}" is not 7-64 hex characters`);
  else if (head.startsWith(expected)) add("head-pinned", true, `head ${head} matches ${expected}`);
  else add("head-pinned", false, `head is ${head}, not the expected ${expected}: the branch moved`);

  // gate-integrity: the gate that judges a PR is main's, not one the PR (or the working tree) changed.
  const { gateFiles } = input;
  const onMain = gateFiles.filter((f) => f.main !== null);
  const differing = onMain.filter((f) => f.main !== f.local).map((f) => f.path);
  const missingLocal = GATE_FILES.filter((p) => !gateFiles.some((f) => f.path === p));
  if (missingLocal.length > 0) add("gate-integrity", false, `gate files not checked: ${missingLocal.join(", ")}`);
  else if (onMain.length === 0) add("gate-integrity", true, "main has no gate yet (bootstrap): this run's gate is the one being introduced");
  else if (onMain.length < gateFiles.length || differing.length > 0)
    add(
      "gate-integrity",
      false,
      `the gate that runs differs from main's (${[...differing, ...gateFiles.filter((f) => f.main === null).map((f) => `${f.path} not on main`)].join(", ")}): run it from an up-to-date, unmodified checkout of main`,
    );
  else add("gate-integrity", true, `the gate that runs is main's (${gateFiles.length} files identical)`);

  // server-rules
  const types = new Set(rules.map((r) => r.type));
  const missingTypes = REQUIRED_RULE_TYPES.filter((t) => !types.has(t));
  const requiredChecks = rules
    .filter((r) => r.type === "required_status_checks")
    .flatMap((r) => {
      const p = RequiredStatusChecksParameters.safeParse(r.parameters);
      return p.success ? p.data.required_status_checks : [];
    });
  const verifyRule = requiredChecks.find((c) => c.context === VERIFY_CHECK);
  const verifyRequired = verifyRule !== undefined;
  // The app whose Verify run counts: the one the ruleset pins, else GitHub Actions.
  const verifyAppId = verifyRule?.integration_id ?? GITHUB_ACTIONS_APP_ID;
  const ruleProblems = [...(missingTypes.length ? [`missing rules: ${missingTypes.join(", ")}`] : []), ...(verifyRequired ? [] : [`"${VERIFY_CHECK}" is not a required status check`])];
  add(
    "server-rules",
    ruleProblems.length === 0,
    ruleProblems.length === 0 ? `main is protected (${REQUIRED_RULE_TYPES.join(", ")}; "${VERIFY_CHECK}" required)` : `server-side protection of main is incomplete: ${ruleProblems.join("; ")}`,
  );

  // checks-complete: every check except the Graphify app's own run, which is not a required check (a
  // queued/in-progress Graphify review of the head does not hold the merge; graphify-reviewed decides).
  const graphifyWaiting = (r: CheckRun): boolean => isGraphifyRun(r) && GRAPHIFY_WAITING_STATES.has(r.status);
  const pendingRuns = checkRuns.filter((r) => r.status !== "completed" && !graphifyWaiting(r));
  const graphifyRunningOnHead = checkRuns.filter(graphifyWaiting);
  const pendingStatuses = statuses.filter((s) => s.state === "pending");
  const pendingCount = pendingRuns.length + pendingStatuses.length;
  const graphifyRunningNote = graphifyRunningOnHead.length ? `; the Graphify app's run on the head is ${graphifyRunningOnHead.map((r) => r.status).join(", ")} (not a required check)` : "";
  add(
    "checks-complete",
    pendingCount === 0,
    pendingCount === 0
      ? `all ${checkRuns.length - graphifyRunningOnHead.length} check run(s)${statuses.length ? ` and ${statuses.length} status(es)` : ""} completed${graphifyRunningNote}`
      : `still running: ${[...pendingRuns.map((r) => `${r.name} (${r.status})`), ...pendingStatuses.map((s) => `${s.context} (status pending)`)].join(", ")}`,
    true,
  );

  // verify-green: only runs from the app the ruleset requires count; a same-named run from another app fails.
  const appOf = (r: CheckRun): string => (r.app ? `${r.app.slug} (${r.app.id})` : "no app");
  const verifyNamed = checkRuns.filter((r) => r.name === VERIFY_CHECK);
  const verifyRuns = verifyNamed.filter((r) => r.app?.id === verifyAppId);
  const verifyImpostors = verifyNamed.filter((r) => r.app?.id !== verifyAppId);
  const verifyBad = verifyRuns.filter((r) => r.status === "completed" && r.conclusion !== "success");
  const verifyPending = verifyRuns.filter((r) => r.status !== "completed");
  const notYet = "if the head was pushed moments ago, GitHub may not have created the run yet: wait and run again";
  if (verifyImpostors.length > 0)
    add("verify-green", false, `"${VERIFY_CHECK}" run(s) from an app other than the required one (${verifyAppId}): ${verifyImpostors.map(appOf).join(", ")}`);
  else if (verifyRuns.length === 0) add("verify-green", false, `no "${VERIFY_CHECK}" run on ${head.slice(0, 7)} (${notYet})`);
  else if (verifyBad.length > 0) add("verify-green", false, `${verifyBad.length} of ${verifyRuns.length} "${VERIFY_CHECK}" run(s) did not succeed (${verifyBad.map((r) => r.conclusion ?? "none").join(", ")})`);
  else if (verifyPending.length > 0) add("verify-green", false, `${verifyPending.length} of ${verifyRuns.length} "${VERIFY_CHECK}" run(s) still running`, true);
  else add("verify-green", true, `${verifyRuns.length} "${VERIFY_CHECK}" run(s), all success`);

  // no-failed-checks
  const failedRuns = checkRuns.filter((r) => r.status === "completed" && r.conclusion !== null && FAILED_CONCLUSIONS.has(r.conclusion));
  const failedStatuses = statuses.filter((s) => FAILED_STATUS_STATES.has(s.state));
  add(
    "no-failed-checks",
    failedRuns.length + failedStatuses.length === 0,
    failedRuns.length + failedStatuses.length === 0
      ? "no failed check runs or statuses"
      : `failed: ${[...failedRuns.map((r) => `${r.name} (${r.conclusion})`), ...failedStatuses.map((s) => `${s.context} (status ${s.state})`)].join(", ")}`,
  );

  // graphify-triaged: every Graphify finding posted on the PR, on ANY of its commits, is in the ledger and
  // not open, every (finding key, commit) pair Graphify posted is in the finding's entry (`heads`, NEXORA-OP-1 §11.4:
  // a re-post on a later commit must have been triaged too), and the ledger has no open entries.
  // The pairs are the ones of the comments `graphify:triage` reads (reviewsFromPrComments in graphify-ledger.ts): Graphify's
  // inline comments, each at the commit it was made on, also when the comment is resolved or outdated or the PR no
  // longer lists the commit. A finding that a review only carries in its summary has no comment, so it makes no pair.
  // Nor does a marker quoted in another account's comment, which the triage never records; its key must still be in the
  // ledger, because a key that no entry holds is refused whoever's comment it is in (fail closed). A comment without an
  // author counts as Graphify's (fail closed). Three kinds of pair required here are not recorded by the triage, so
  // their commit is added to `heads` by hand: those of a comment without an author, those of the further keys of a comment
  // that carries several, and those of a comment whose title cannot be read (the triage lists the last two as unparsed).
  const unknownKeys = new Map<string, Set<string>>();
  const openKeys = new Set<string>();
  const unrecorded = new Map<string, { id: string; key: string; commit: string }>();
  const malformed: string[] = [];
  const findingCommits = new Set<string>();
  const earlierFindingKeys = new Set<string>();
  // Graphify's finding keys on the head, by the review that posted them (pull_request_review_id).
  const headKeysByReview = new Map<number, Set<string>>();
  let findingCount = 0;
  for (const c of reviewComments) {
    if (!c.body.includes(FINDING_MARKER)) continue;
    const commit = c.original_commit_id ?? c.commit_id;
    const keys = [...c.body.matchAll(FINDING_KEY)].map((m) => m[1] ?? "");
    // A marker whose key cannot be read is a finding nobody can look up, also next to readable ones (fail closed).
    const markers = c.body.match(MARKER_START)?.length ?? 0;
    if (keys.length === 0 || keys.length !== markers || keys.some((k) => !GRAPHIFY_KEY.test(k))) {
      malformed.push(c.html_url ?? c.body.slice(0, 60));
      continue;
    }
    findingCommits.add(commit);
    for (const key of keys) {
      findingCount++;
      if (commit !== head && c.user?.login === GRAPHIFY_BOT) earlierFindingKeys.add(key);
      if (commit === head && c.user?.login === GRAPHIFY_BOT && typeof c.pull_request_review_id === "number") {
        const byReview = headKeysByReview.get(c.pull_request_review_id) ?? new Set<string>();
        byReview.add(key);
        headKeysByReview.set(c.pull_request_review_id, byReview);
      }
      const entry = ledger.entries.find((e) => e.graphifyKeys.includes(key));
      if (!entry) {
        unknownKeys.set(key, (unknownKeys.get(key) ?? new Set<string>()).add(commit));
        continue;
      }
      if (entry.status === "open") openKeys.add(`${entry.id} (${key.slice(0, 12)}… on ${commit.slice(0, 7)})`);
      const byGraphify = (c.user?.login ?? GRAPHIFY_BOT) === GRAPHIFY_BOT;
      // The full commit id, as the triage records it: a shortened one, which the ledger accepts, could stand for two commits.
      if (byGraphify && !entry.heads.includes(commit)) unrecorded.set(`${key} ${commit}`, { id: entry.id, key, commit });
    }
  }
  const triageCommands = (commits: Iterable<string>): string =>
    [...new Set(commits)].map((c) => `\`npm run graphify:triage -- <review.json> --head ${c} --update\``).join(", ");
  const openEntries = ledger.entries.filter((e) => e.status === "open");
  const triageProblems = [
    ...(unknownKeys.size
      ? [
          `Graphify findings not in the ledger: ${[...unknownKeys].map(([k, c]) => `${k} (on ${[...c].map((sha) => sha.slice(0, 7)).join(", ")})`).join(", ")} — run ${triageCommands([...unknownKeys.values()].flatMap((c) => [...c]))} and resolve them; if the triage does not record a key (a comment without an author or from another account, a further key in one comment or a title it cannot read), check the comment and record the key and the commit in the ledger by hand`,
        ]
      : []),
    ...(unrecorded.size
      ? [
          `commits Graphify posted a finding on that are not in the finding's ledger entry (heads): ${[...unrecorded.values()]
            .map((u) => `${u.id} lacks ${u.commit.slice(0, 7)} (key ${u.key})`)
            .join(", ")} — run ${triageCommands([...unrecorded.values()].map((u) => u.commit))}, classify the recurrences it lists and commit the ledger (NEXORA-OP-1 §11.4); if the triage does not record a commit (a comment without an author, a further key in one comment or a title it cannot read), add it to the entry's heads by hand`,
        ]
      : []),
    ...(openKeys.size ? [`findings still open in the ledger: ${[...openKeys].join(", ")}`] : []),
    ...(malformed.length ? [`Graphify finding markers without a valid key: ${malformed.join(", ")}`] : []),
    ...(openEntries.length ? [`ledger entries still open: ${openEntries.map((e) => e.id).join(", ")}`] : []),
  ];

  // graphify-reviewed (NEXORA-OP-1 §2.5, §11): at least ONE settled Graphify review of a commit of this PR,
  // newest first, made for this PR. An older commit's review (R) counts only while the head (H) has no
  // completed review (no run, queued or in progress, or completed without a review verdict: "Not reviewed", the
  // "Review started for this commit" placeholder): a completed review of the head —
  // clean or with findings, made for this PR or only for another one — is never bypassed. It holds the merge
  // as retryable while it settles; after that, missing inline findings or a review made only for another PR
  // refuse — except a head review that reports only findings carried from earlier reviews of this PR, each of them
  // posted on an earlier commit, all resolved (carriedFindingsOfHead: Graphify posts an inline-findings review only
  // for new findings; every earlier review that reports findings must have its own or only carry them). When R is not H, the changes R..H must be covered BEFORE the merge: Graphify does not review a
  // merged PR ("Not reviewed: the pull request was merged first"), so a head merged without its own review
  // never gets one. The head counts as reviewed through R when R is an ancestor of the head and the ledger is the
  // only path changed since R (onlyLedgerChangedSince; GF-0047); otherwise the merge waits for Graphify's review of
  // the head (retryable while it is queued or in progress, refused after that). A "Graphify" run from another app
  // never counts (and one on the head refuses); a Graphify run on the head that concluded anything but
  // success/neutral refuses.
  const graphifyImpostors = checkRuns.filter((r) => r.name === GRAPHIFY_CHECK && !isGraphifyRun(r));
  const graphifyBad = checkRuns.filter((r) => isGraphifyRun(r) && r.status === "completed" && r.conclusion !== "success" && r.conclusion !== "neutral");
  const reviewedPr: ReviewedPr = { number: pr.number, repo: pr.base.repo.full_name };
  // Every commit, the head included, counts only through a run that belongs to this PR (a commit shared with
  // another PR may have been reviewed for that PR's changes only).
  const headRuns = [...checkRuns, ...(input.headGraphifyRuns ?? []).filter(isGraphifyRun)];
  const { state: headOwn, olderMayCount, retryable: headRetryable } = graphifyOfHead(head, headRuns, input.reviews, input.now, reviewedPr);
  const headBlocks = !olderMayCount && !headOwn.reviewed;
  const commits: CommitRuns[] = [{ sha: head, checkRuns: headRuns }, ...(headBlocks ? [] : (input.prCommitRuns ?? []).filter((c) => c.sha !== head))];
  const states = [
    { sha: head, state: headOwn },
    ...commits.slice(1).map((c) => ({ sha: c.sha, state: graphifyReviewOf(c.sha, c.checkRuns, input.reviews, input.now, reviewedPr) })),
  ];
  const reviewedAt = states.find((s) => s.state.reviewed);
  // GitHub lists at most 250 of a PR's commits (the oldest): beyond that a newer review may be unseen (the
  // commits read are still the PR's, so this only means an older review may count).
  const truncatedNote =
    pr.commits !== undefined && pr.commits > 250 && reviewedAt?.sha !== head
      ? `; GitHub lists only the first 250 of the PR's ${pr.commits} commits, so a newer reviewed commit may not have been seen`
      : "";
  const headState = states[0]?.state;
  // The head's settled review reports findings but has no inline-findings review of the head: it counts only when
  // every finding it reports was carried from earlier reviews of this PR and graphify-triaged holds
  // (carriedFindingsOfHead; PR #2's head a46cac6). The run is set only for this PR's own run on the head.
  const findingsRun = headOwn.reviewed ? undefined : headOwn.findingsRun;
  // A re-review of the head: the findings an earlier verdict of the head that reports findings posted count as posted,
  // each comment tied to its review by id and the review to that verdict by time, in any of Graphify's reviews of the
  // head, marked or not (a comment without one counts nowhere: fail closed). Only reviews submitted before the checked
  // verdict's run STARTED count: Graphify submits some reviews while a run is still going (PR #2's b88500b: its
  // investigation review 28 s before the verdict completed), so a review submitted after the start may be the checked
  // verdict's own. A run without a start time counts none.
  const postedKeys = new Set(earlierFindingKeys);
  if (findingsRun !== undefined) {
    const headVerdicts = headRuns.filter((r) => isGraphifyRun(r) && r.status === "completed" && isGraphifyVerdict(r));
    // A start after the completion is impossible: count none then (fail closed).
    const checkedStart = findingsRun.started_at ? Date.parse(findingsRun.started_at) : NaN;
    const checkedEnd = findingsRun.completed_at ? Date.parse(findingsRun.completed_at) : NaN;
    for (const [review, owner] of inlineReviewOwnership(head, headVerdicts, input.reviews, true))
      if (
        !sameCheckRun(owner, findingsRun) &&
        reportsGraphifyFindings(owner) &&
        review.id !== undefined &&
        Number.isFinite(checkedStart) &&
        checkedStart <= checkedEnd &&
        Date.parse(review.submitted_at ?? "") < checkedStart
      )
        for (const key of headKeysByReview.get(review.id) ?? []) postedKeys.add(key);
  }
  const carried =
    headBlocks && findingsRun !== undefined
      ? carriedFindingsOfHead(
          head,
          findingsRun,
          input.reviews,
          { ok: triageProblems.length === 0 },
          {
            commits: input.prCommitRuns,
            headRuns,
            now: input.now,
            pr: reviewedPr,
            truncated: pr.commits !== undefined && pr.commits > 250,
            postedFindings: postedKeys.size,
          },
        )
      : undefined;
  // A Graphify run of the head still queued or running, or a newest completed run that is the "Review started for
  // this commit" placeholder, beside the head's settled review: a re-run whose findings may still come.
  const headAppRuns = headRuns.filter((run) => isGraphifyRun(run));
  const headUnfinished = headAppRuns.filter((run) => run.status !== "completed");
  const headNewestDone = headAppRuns
    .filter((run) => run.status === "completed")
    .sort((a, b) => (Date.parse(b.completed_at ?? "") || 0) - (Date.parse(a.completed_at ?? "") || 0))[0];
  const headRerun =
    headUnfinished.length > 0
      ? `a Graphify run of the head is still ${headUnfinished.map((run) => run.status).join(", ")}`
      : headNewestDone !== undefined && REVIEW_STARTED.test(headNewestDone.output?.title ?? "")
        ? `the head's newest Graphify run is "Review started for this commit"`
        : undefined;
  const headCarried = carried?.ok === true;
  const headReviewed = headCarried || reviewedAt?.sha === head;
  if (graphifyImpostors.length > 0)
    add("graphify-reviewed", false, `"${GRAPHIFY_CHECK}" check run(s) not from ${GRAPHIFY_APP.slug} (${GRAPHIFY_APP.id}) on the head: ${graphifyImpostors.map(appOf).join(", ")}`);
  else if (graphifyBad.length > 0) add("graphify-reviewed", false, `Graphify concluded ${graphifyBad.map((r) => r.conclusion ?? "none").join(", ")} on the head ${head.slice(0, 7)}`);
  else if (headBlocks && carried?.ok === true)
    add(
      "graphify-reviewed",
      true,
      `Graphify reviewed ${head.slice(0, 7)} (the head) ("${findingsRun?.output?.title ?? ""}"); its verdict reports findings and no inline-findings review of the head exists, but it reports only findings carried from earlier reviews: ${carried.detail} (NEXORA-OP-1 §2.5)`,
    );
  else if (headBlocks)
    add(
      "graphify-reviewed",
      false,
      `Graphify completed a review of the head ${head.slice(0, 7)}, but it does not count yet (${headOwn.detail}${carried === undefined ? "" : `; it does not count as reporting only findings carried from earlier reviews: ${carried.detail}`}): a completed review of the head is never bypassed by an older commit's review (NEXORA-OP-1 §2.5)`,
      // A re-run of the head (queued, running or only started) brings a new verdict that replaces this one.
      headRetryable || carried?.retryable === true || headRerun !== undefined,
    );
  else if (reviewedAt?.sha === head && headRerun !== undefined)
    add(
      "graphify-reviewed",
      false,
      `Graphify reviewed ${head.slice(0, 7)} (the head) (${reviewedAt.state.detail}), but ${headRerun}: a re-run of the head's review may still post new findings, so wait for it (NEXORA-OP-1 §2.5)`,
      true,
    );
  else if (reviewedAt !== undefined && headReviewed)
    add("graphify-reviewed", true, `Graphify reviewed ${reviewedAt.sha.slice(0, 7)} (the head) (${reviewedAt.state.detail})${truncatedNote}`);
  else if (reviewedAt !== undefined) {
    // The head has no review of its own; T (reviewedAt) is the PR's latest commit with one (NEXORA-OP-1 §2.5, §11):
    //  1. the ledger is the only path changed since T: the head counts as reviewed;
    //  2. otherwise, while Graphify's run on the head is queued or in progress: wait (retryable);
    //  3. otherwise refuse: wait for Graphify's review of the head while it has no Graphify run yet; when its run on
    //     the head completed without a review ("Not reviewed: …"), waiting brings none: a new push to the PR's branch
    //     gets a new run (NEXORA-OP-1 §2.5). Nothing in the ledger stands in for it (the PR writes the ledger itself,
    //     GF-0047).
    const r = reviewedAt.sha.slice(0, 7);
    const h = head.slice(0, 7);
    const what = `Graphify reviewed ${r} (${reviewedAt.state.detail}), not the head ${h} (${headState?.detail ?? "unknown"})`;
    const ledgerOnly = onlyLedgerChangedSince(reviewedAt.sha, head, input.sinceReviewed);
    if (ledgerOnly.ok)
      add("graphify-reviewed", true, `${what}; the head counts as reviewed: ${ledgerOnly.detail}, and ${r} is an ancestor of the head (NEXORA-OP-1 §2.5, §11)${truncatedNote}`);
    else if (headRetryable)
      add("graphify-reviewed", false, `${what}; the head does not count as reviewed through ${r} (${ledgerOnly.detail}): waiting for Graphify's review of the head${truncatedNote}`, true);
    else {
      // headRetryable is false, so nothing on the head is queued or in progress. A completed Graphify run there
      // other than the placeholder ended without a review, and only a new push starts another (NEXORA-OP-1 §2.5).
      // The placeholder "Review started for this commit" alone is no such end: the review runs in a newer run of
      // the same commit that is not listed yet, and a push would only restart Graphify's wait.
      const headGraphifyDone = headRuns.filter((run) => isGraphifyRun(run) && run.status === "completed");
      const headRunEnded = headGraphifyDone.some((run) => !REVIEW_STARTED.test(run.output?.title ?? ""));
      const next = headRunEnded
        ? `Graphify's run on the head ${h} completed without a review, and waiting brings none: push a new commit to the PR's branch to get a new Graphify run, and merge after Graphify's review of that head (it starts about 30 minutes after the last push)`
        : headGraphifyDone.length > 0
          ? `wait for Graphify's review of the head ${h} (its run "Review started for this commit" completed; the review itself runs in a newer Graphify run of the head)`
          : `wait for Graphify's review of the head ${h} (it starts about 30 minutes after the last push)`;
      add(
        "graphify-reviewed",
        false,
        `${what}; the head does not count as reviewed through ${r} (${ledgerOnly.detail}): Graphify does not review a merged PR, so before merging ${next} (NEXORA-OP-1 §2.5, §11)${truncatedNote}`,
      );
    }
  } else
    add(
      "graphify-reviewed",
      false,
      `no settled Graphify review of any of the ${commits.length} commit(s) checked: ${states
        .filter((s, k) => k === 0 || s.state.detail !== "no Graphify run")
        .map((s) => `${s.sha.slice(0, 7)}${s.sha === head ? " (head)" : ""}: ${s.state.detail}`)
        .join("; ")}${headState?.detail === "no Graphify run" ? ` (${notYet})` : ""}${truncatedNote}`,
      states.some((s) => !s.state.reviewed && s.state.retryable),
    );

  add(
    "graphify-triaged",
    triageProblems.length === 0,
    triageProblems.length === 0
      ? `every Graphify finding on the PR's commits (${findingCount} on ${findingCommits.size} commit(s)) is resolved in the ledger, with every commit it was posted on; no open entries`
      : triageProblems.join("; "),
  );

  // mergeable
  const checksPending = pendingCount > 0;
  const state = pr.mergeable_state;
  if (pr.mergeable === null || state === null || state === "unknown") {
    add("mergeable", false, `GitHub has not computed mergeability yet (mergeable ${String(pr.mergeable)}, state ${state ?? "null"})`, true);
  } else if (pr.mergeable !== true) {
    add("mergeable", false, `GitHub reports the PR as not mergeable (state ${state})`);
  } else if (state === "clean") {
    add("mergeable", true, "mergeable, state clean");
  } else if (state === "unstable") {
    // Accepted only when the instability is fully explained by the Graphify app's own run (queued,
    // in progress or neutral): it is not a required check. Any other non-green check refuses.
    const nonGreen = checkRuns.filter((r) => !(r.status === "completed" && r.conclusion === "success"));
    const graphifyOnly = (r: CheckRun): boolean => isGraphifyRun(r) && (GRAPHIFY_WAITING_STATES.has(r.status) || (r.status === "completed" && r.conclusion === "neutral"));
    const explained = !checksPending && failedStatuses.length === 0 && nonGreen.length > 0 && nonGreen.every(graphifyOnly);
    const others = nonGreen.filter((r) => !graphifyOnly(r));
    add(
      "mergeable",
      explained,
      explained
        ? `mergeable, state unstable only because of the Graphify app's run (${nonGreen.map((r) => (r.status === "completed" ? r.conclusion : r.status)).join(", ")}; not a required check)`
        : checksPending
          ? "state unstable while checks are still running"
          : `state unstable for a reason other than the Graphify app's run${others.length ? ` (${others.map((r) => `${r.name}: ${r.status === "completed" ? r.conclusion : r.status}`).join(", ")})` : ""}`,
      checksPending,
    );
  } else if (state === "blocked") {
    add("mergeable", false, "state blocked: the rules for main are not met (only an admin bypass could merge, and the gate never uses one)", checksPending);
  } else {
    add("mergeable", false, `state ${state}: ${state === "behind" ? "the branch is behind main (update it)" : state === "dirty" ? "merge conflicts" : "not mergeable by the gate"}`);
  }

  const ready = conditions.every((c) => c.ok);
  const failing = conditions.filter((c) => !c.ok);
  return {
    ready,
    retryable: !ready && failing.every((c) => c.retryable),
    conditions: conditions.map(({ id, ok, detail }) => ({ id, ok, detail })),
    graphify: { reviewedCommit: headCarried ? head : (reviewedAt?.sha ?? null), headReviewed },
  };
}


/** One line per condition, ✓/✗ and detail. */
export function renderConditions(result: MergeReadiness): string {
  return result.conditions.map((c) => `${c.ok ? "✓" : "✗"} ${c.id}: ${c.detail}`).join("\n");
}
