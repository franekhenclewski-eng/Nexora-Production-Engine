/**
 * Merge readiness of a pull request into `main` (NEXORA-OP-1 §2.5).
 *
 * A PURE function of what GitHub reports about the PR, its head commit, the active rules for `main`
 * and the Graphify findings ledger. The gated command `npm run merge-pr` (src/github/merge-pr-cli.ts)
 * merges only when every condition here holds; nothing else in this repository merges.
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
 * (PR #1: 4-6 s). The review of a head counts only once its run completed at least this long ago.
 */
export const GRAPHIFY_SETTLE_MS = 5 * 60 * 1000;
/**
 * Paths whose change takes a PR out of the agent's own merging (NEXORA-OP-1 §2.5): the policy, the
 * guard rails (Claude Code settings, agents and skills, the hook, check:policy, CI) and the gate itself.
 * A directory prefix ends in "/".
 */
export const PROTECTED_PATHS = [
  "docs/policy/",
  ".claude/",
  "scripts/hooks/",
  "scripts/check-policy.mjs",
  ".github/workflows/",
  "src/github/",
  "src/quality/graphify-ledger.ts",
  "package.json",
] as const;
/**
 * PRs that change protected paths and that the user explicitly authorized the agent to merge
 * (NEXORA-OP-1 §2.5: PR #1, which introduces this gate, on 2026-12-20). The list cannot be extended by
 * the PR it would let through: the gate-integrity condition requires the gate that runs to be main's.
 */
export const USER_AUTHORIZED_PROTECTED_PRS: ReadonlySet<number> = new Set([1]);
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
  /** Number of changed files (GitHub lists at most 3000 of them). */
  changed_files: z.number().int().nonnegative().optional(),
  head: z.object({ sha, ref: z.string(), repo: z.object({ full_name: z.string() }).nullable() }),
  base: z.object({ ref: z.string(), repo: z.object({ full_name: z.string() }) }),
});
export type PullRequest = z.infer<typeof PullRequestSchema>;

/** One entry of `GET repos/{r}/commits/{sha}/check-runs`. */
export const CheckRunSchema = z.object({
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  completed_at: z.string().nullable().optional(),
  /** The GitHub App that created the run: a run is identified by name AND app. */
  app: z.object({ id: z.number().int(), slug: z.string() }).nullable(),
  output: z.object({ title: z.string().nullable().optional(), summary: z.string().nullable().optional() }).nullable().optional(),
});
export type CheckRun = z.infer<typeof CheckRunSchema>;

/** One entry of `GET repos/{r}/pulls/{n}/reviews`. */
export const ReviewSchema = z.object({
  user: z.object({ login: z.string() }).nullable(),
  commit_id: z.string().nullable(),
  body: z.string().nullable(),
  submitted_at: z.string().nullable().optional(),
});
export type Review = z.infer<typeof ReviewSchema>;

/** One entry of `GET repos/{r}/pulls/{n}/files`. */
export const ChangedFileSchema = z.object({ filename: z.string(), previous_filename: z.string().optional() });
export type ChangedFile = z.infer<typeof ChangedFileSchema>;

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
  body: z.string(),
  commit_id: z.string(),
  html_url: z.string().optional(),
});
export type ReviewComment = z.infer<typeof ReviewCommentSchema>;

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
  /** The head SHA (or a prefix of at least 7 hex characters) the caller expects to merge. */
  expectedHead?: string | undefined;
  /** Every check run on the PR's head SHA. */
  checkRuns: CheckRun[];
  /** The latest commit status per context on the head SHA (none when the repository uses only check runs). */
  statuses?: CommitStatus[];
  /** Every review on the PR (read BEFORE the review comments, so a review seen has its comments seen). */
  reviews: Review[];
  /** Every review comment on the PR. */
  reviewComments: ReviewComment[];
  /** Every file the PR changes. */
  changedFiles: ChangedFile[];
  /** The gate files as they run and as they are on main. */
  gateFiles: GateFile[];
  /** The rules active on `main`. */
  rules: BranchRule[];
  /** The Graphify findings ledger as of the PR's head. */
  ledger: Ledger;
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
}

/** The condition ids, in evaluation order. */
export const CONDITION_IDS = [
  "pr-open",
  "base-main",
  "same-repo",
  "head-pinned",
  "gate-integrity",
  "protected-paths",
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

  // protected-paths: PRs that change the policy, the guard rails or the gate need the user's go-ahead.
  const isProtected = (path: string): boolean => PROTECTED_PATHS.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p));
  const touched = [...new Set(input.changedFiles.flatMap((f) => [f.filename, ...(f.previous_filename ? [f.previous_filename] : [])]).filter(isProtected))];
  const expectedFiles = pr.changed_files;
  if (expectedFiles !== undefined && input.changedFiles.length < expectedFiles)
    add("protected-paths", false, `GitHub listed ${input.changedFiles.length} of ${expectedFiles} changed files: the PR cannot be checked for protected paths`);
  else if (touched.length === 0) add("protected-paths", true, `none of the ${input.changedFiles.length} changed file(s) is protected`);
  else if (USER_AUTHORIZED_PROTECTED_PRS.has(pr.number))
    add("protected-paths", true, `changes protected paths (${touched.length}), but PR #${pr.number} is explicitly authorized by the user (NEXORA-OP-1 §2.5)`);
  else
    add(
      "protected-paths",
      false,
      `changes protected paths (${touched.join(", ")}): needs the user's explicit go-ahead (NEXORA-OP-1 §2.5)`,
    );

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

  // checks-complete
  const pendingRuns = checkRuns.filter((r) => r.status !== "completed");
  const pendingStatuses = statuses.filter((s) => s.state === "pending");
  const pendingCount = pendingRuns.length + pendingStatuses.length;
  add(
    "checks-complete",
    pendingCount === 0,
    pendingCount === 0
      ? `all ${checkRuns.length} check run(s)${statuses.length ? ` and ${statuses.length} status(es)` : ""} completed`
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

  // graphify-reviewed: a completed run alone is not a finished review. The run must come from the
  // Graphify app, must be an actual review (not "Not reviewed: a newer commit was pushed"), must have
  // completed at least GRAPHIFY_SETTLE_MS ago (Graphify posts its inline findings seconds AFTER the run
  // completes) and, when it reports findings, Graphify's inline-findings review of this head must exist.
  const isGraphifyRun = (r: CheckRun): boolean => r.name === GRAPHIFY_CHECK && r.app?.id === GRAPHIFY_APP.id;
  const graphifyRuns = checkRuns.filter(isGraphifyRun);
  const graphifyImpostors = checkRuns.filter((r) => r.name === GRAPHIFY_CHECK && !isGraphifyRun(r));
  const graphifyPending = graphifyRuns.filter((r) => r.status !== "completed");
  const graphifyBad = graphifyRuns.filter((r) => r.status === "completed" && r.conclusion !== "success" && r.conclusion !== "neutral");
  const completedMs = (r: CheckRun): number => (r.completed_at ? Date.parse(r.completed_at) : NaN);
  const latest = graphifyRuns
    .filter((r) => r.status === "completed")
    .sort((a, b) => (completedMs(b) || 0) - (completedMs(a) || 0))[0];
  const inlineReview = input.reviews.some(
    (r) => r.user?.login === GRAPHIFY_BOT && r.commit_id === head && (r.body ?? "").includes(GRAPHIFY_INLINE_REVIEW_MARKER),
  );
  if (graphifyImpostors.length > 0)
    add("graphify-reviewed", false, `"${GRAPHIFY_CHECK}" check run(s) not from ${GRAPHIFY_APP.slug} (${GRAPHIFY_APP.id}): ${graphifyImpostors.map(appOf).join(", ")}`);
  else if (graphifyRuns.length === 0) add("graphify-reviewed", false, `no "${GRAPHIFY_CHECK}" check run from ${GRAPHIFY_APP.slug} on ${head.slice(0, 7)} (${notYet})`);
  else if (graphifyBad.length > 0) add("graphify-reviewed", false, `Graphify concluded ${graphifyBad.map((r) => r.conclusion ?? "none").join(", ")} on ${head.slice(0, 7)}`);
  else if (graphifyPending.length > 0 || latest === undefined)
    add("graphify-reviewed", false, `Graphify review of ${head.slice(0, 7)} is ${graphifyPending.map((r) => r.status).join(", ")} (it starts once pushes stop for 30 minutes)`, true);
  else {
    const title = latest.output?.title ?? "";
    const summary = latest.output?.summary ?? "";
    const age = input.now.getTime() - completedMs(latest);
    const reportsFindings = /\b[1-9]\d*\s+open\b/.test(summary) || /\b[1-9]\d*\s+P\d\b/.test(summary);
    if (/^not reviewed\b/i.test(title)) add("graphify-reviewed", false, `Graphify did not review ${head.slice(0, 7)}: "${title}"`);
    else if (!(age >= GRAPHIFY_SETTLE_MS))
      add(
        "graphify-reviewed",
        false,
        `Graphify completed ${Number.isNaN(age) ? "at an unknown time" : `${Math.max(0, Math.round(age / 1000))} s ago`}; its findings are posted after the run, so the review counts ${GRAPHIFY_SETTLE_MS / 60000} minutes after completion`,
        !Number.isNaN(age),
      );
    else if (reportsFindings && !inlineReview)
      add("graphify-reviewed", false, `Graphify reports findings on ${head.slice(0, 7)} ("${title}") but its inline-findings review of this head is missing: read the PR before merging`);
    else add("graphify-reviewed", true, `Graphify reviewed ${head.slice(0, 7)} (${latest.conclusion}: "${title}")${inlineReview ? "; inline findings read" : ""}`);
  }

  // graphify-triaged
  const unknownKeys = new Set<string>();
  const openKeys = new Set<string>();
  const malformed: string[] = [];
  for (const c of reviewComments) {
    if (c.commit_id !== head || !c.body.includes(FINDING_MARKER)) continue;
    const keys = [...c.body.matchAll(FINDING_KEY)].map((m) => m[1] ?? "");
    if (keys.length === 0 || keys.some((k) => !GRAPHIFY_KEY.test(k))) {
      malformed.push(c.html_url ?? c.body.slice(0, 60));
      continue;
    }
    for (const key of keys) {
      const entry = ledger.entries.find((e) => e.graphifyKeys.includes(key));
      if (!entry) unknownKeys.add(key);
      else if (entry.status === "open") openKeys.add(`${entry.id} (${key.slice(0, 12)}…)`);
    }
  }
  const openEntries = ledger.entries.filter((e) => e.status === "open");
  const triageProblems = [
    ...(unknownKeys.size
      ? [`Graphify findings on ${head.slice(0, 7)} not in the ledger: ${[...unknownKeys].join(", ")} — run \`npm run graphify:triage -- <file> --head ${head} --update\` and resolve them`]
      : []),
    ...(openKeys.size ? [`findings on ${head.slice(0, 7)} still open in the ledger: ${[...openKeys].join(", ")}`] : []),
    ...(malformed.length ? [`Graphify finding markers without a valid key: ${malformed.join(", ")}`] : []),
    ...(openEntries.length ? [`ledger entries still open: ${openEntries.map((e) => e.id).join(", ")}`] : []),
  ];
  add(
    "graphify-triaged",
    triageProblems.length === 0,
    triageProblems.length === 0 ? `every Graphify finding on ${head.slice(0, 7)} is resolved in the ledger; no open entries` : triageProblems.join("; "),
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
    // Accepted only when the instability is fully explained by a neutral Graphify review.
    const nonSuccess = checkRuns.filter((r) => r.status === "completed" && r.conclusion !== "success");
    const explained =
      !checksPending &&
      failedStatuses.length === 0 &&
      nonSuccess.length > 0 &&
      nonSuccess.every((r) => isGraphifyRun(r) && r.conclusion === "neutral");
    add(
      "mergeable",
      explained,
      explained
        ? "mergeable, state unstable only because the Graphify review is neutral"
        : checksPending
          ? "state unstable while checks are still running"
          : `state unstable for a reason other than a neutral Graphify review${nonSuccess.length ? ` (${nonSuccess.map((r) => `${r.name}: ${r.conclusion}`).join(", ")})` : ""}`,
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
  };
}

/** One line per condition, ✓/✗ and detail. */
export function renderConditions(result: MergeReadiness): string {
  return result.conditions.map((c) => `${c.ok ? "✓" : "✗"} ${c.id}: ${c.detail}`).join("\n");
}
