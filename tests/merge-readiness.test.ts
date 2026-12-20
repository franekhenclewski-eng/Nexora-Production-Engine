// The gated merge (NEXORA-OP-1 §2.5): readiness conditions, argument parsing and the CLI flow with a
// fake `gh` (no network).
import { describe, expect, it, vi } from "vitest";
import { COMMENT_FOOTER, goAheadComment, goAheadMarker, isDefiniteRefusal, MERGE_OUTCOME_EXIT, parseArgs, repoFromRemoteUrl, runMergePr, USAGE, UsageError, type MergePrIo } from "../src/github/merge-pr-cli.js";
import {
  CONDITION_IDS,
  GATE_FILES,
  GATE_PACKAGE_SCOPES,
  GATE_RUNTIME_PACKAGES,
  GITHUB_ACTIONS_APP_ID,
  GRAPHIFY_APP,
  GRAPHIFY_BOT,
  GRAPHIFY_CHECK,
  GRAPHIFY_INLINE_REVIEW_MARKER,
  GRAPHIFY_SETTLE_MS,
  LEDGER_PATH,
  PROTECTED_ANYWHERE,
  PROTECTED_PATHS,
  PROTECTED_PACKAGE_SCRIPTS,
  REQUIRED_RULE_TYPES,
  USER_AUTHORIZATION_MAX,
  VERIFY_CHECK,
  changedGateRuntimeLock,
  changedGateRuntimeManifest,
  changedProtectedScripts,
  claudeFilePermissionKeys,
  evaluateMergeReadiness,
  foldPath,
  type BranchRule,
  type CheckRun,
  type ChangedFile,
  type CommitRuns,
  type GateFile,
  type HeadTree,
  type MergeReadinessInput,
  type PullRequest,
  type CommitTree,
  type RangeCompare,
  type Review,
  type ReviewComment,
  type SinceReviewed,
  type TreeEntry,
} from "../src/github/merge-readiness.js";
import { parseLedger, type Ledger } from "../src/quality/graphify-ledger.js";

const REPO = "owner/repo";
/** A PR that is not on the user-authorized list of PRs that change protected paths. */
const N = 2;
const HEAD = "a".repeat(8) + "0123456789abcdef".repeat(3) + "b".repeat(8);
const OLD_HEAD = "c".repeat(64);
const KEY_FIXED = "1".repeat(64);
const KEY_OPEN = "2".repeat(64);
const KEY_UNKNOWN = "3".repeat(64);
const NOW = new Date("2026-12-20T12:00:00Z");
/** Long enough before NOW for Graphify's settle period to have passed. */
const SETTLED = new Date(NOW.getTime() - GRAPHIFY_SETTLE_MS - 60_000).toISOString();
const ACTIONS = { id: GITHUB_ACTIONS_APP_ID, slug: "github-actions" };
const GRAPHIFY_FINDINGS_SUMMARY = "**Since the last review:** 0 of 9 fixed, 9 open\n\n2 P1, 15 P2, 1 P3 bugs";
const marker = (key: string) => `**Risk** · something\n\n<!-- graphify-finding:v1 key=${key} -->`;

function pr(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: N,
    state: "open",
    draft: false,
    merged: false,
    mergeable: true,
    mergeable_state: "clean",
    changed_files: 1,
    head: { sha: HEAD, ref: "claude/x", repo: { full_name: REPO } },
    base: { ref: "main", repo: { full_name: REPO } },
    ...overrides,
  };
}

/** A check run; Verify and other runs come from GitHub Actions, Graphify from the Graphify app. */
function run(name: string, conclusion: string | null = "success", status = "completed", extra: Partial<CheckRun> = {}): CheckRun {
  const isGraphify = name === GRAPHIFY_CHECK;
  return {
    name,
    status,
    conclusion,
    completed_at: status === "completed" ? SETTLED : null,
    app: isGraphify ? { ...GRAPHIFY_APP } : ACTIONS,
    output: isGraphify ? { title: "2/5 · Fix before merging · High impact", summary: GRAPHIFY_FINDINGS_SUMMARY } : { title: null, summary: null },
    ...extra,
  };
}

const inlineReview = (commit = HEAD, login = GRAPHIFY_BOT): Review => ({ user: { login }, commit_id: commit, body: GRAPHIFY_INLINE_REVIEW_MARKER, submitted_at: SETTLED });

const RULES: BranchRule[] = [
  { type: "deletion" },
  { type: "non_fast_forward" },
  { type: "pull_request", parameters: { required_approving_review_count: 0 } },
  { type: "code_quality", parameters: { severity: "all" } },
  {
    type: "required_status_checks",
    parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: VERIFY_CHECK, integration_id: GITHUB_ACTIONS_APP_ID }] },
  },
  { type: "required_deployments", parameters: { required_deployment_environments: [] } },
];

const sameGate = (): GateFile[] => GATE_FILES.map((path) => ({ path, local: `// ${path}`, main: `// ${path}` }));

/** A commit of the PR before the head that Graphify reviewed (git object ids here are SHA-256: 64 hex). */
const EARLIER_SHA = "e".repeat(64);
/** An independent review of EARLIER_SHA..HEAD for PR N, as the ledger records it (NEXORA-OP-1 §11). */
const independentReview = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  pr: N,
  graphifyReviewedCommit: EARLIER_SHA,
  reviewedThrough: HEAD,
  reviewedAt: "2026-12-20",
  reviewer: "agent review workflow: review dimensions and adversarial verification",
  scope: "every file changed between the two commits",
  findings: 0,
  resolution: "nothing to resolve",
  verdict: "clean",
  ...overrides,
});

/** A file (blob) or directory (tree) entry of a commit's recursive tree; the object ids are placeholders. */
const blob = (sha: string, mode = "100644"): TreeEntry => ({ mode, type: "blob", sha: sha.padEnd(64, "0") });
const dir = (sha: string): TreeEntry => ({ mode: "040000", type: "tree", sha: sha.padEnd(64, "0") });
/** The tree of the commit Graphify reviewed (R), with the ledger and its neighbours. */
const REVIEWED_TREE: Record<string, TreeEntry> = {
  docs: dir("d1"),
  "docs/STATUS.md": blob("51"),
  "docs/quality": dir("a1"),
  "docs/quality/GRAPHIFY-LEDGER.md": blob("61"),
  [LEDGER_PATH]: blob("71"),
  src: dir("81"),
  "src/x.ts": blob("91"),
};
/** A commit's tree: REVIEWED_TREE with `changes` applied (null removes a path). */
const treeAt = (commit: string, changes: Record<string, TreeEntry | null> = {}): CommitTree => {
  const entries = new Map(Object.entries(REVIEWED_TREE));
  for (const [path, entry] of Object.entries(changes)) {
    if (entry === null) entries.delete(path);
    else entries.set(path, entry);
  }
  return { commit, entries };
};
/** The ledger rewritten after R (the directories that hold it change with it). */
const LEDGER_ONLY: Record<string, TreeEntry | null> = { docs: dir("d2"), "docs/quality": dir("a2"), [LEDGER_PATH]: blob("72") };
/** R...H as GitHub compares them: R is an ancestor of the head. */
const aheadOf = (reviewed: string, over: Record<string, unknown> = {}): RangeCompare =>
  ({ base: reviewed, head: HEAD, compare: { status: "ahead", ahead_by: 1, behind_by: 0, merge_base_commit: { sha: reviewed }, files: [], ...over } }) as RangeCompare;
/** What changed since R: the head's tree is R's with `changes` (by default only the ledger). */
const sinceOf = (reviewed = EARLIER_SHA, changes: Record<string, TreeEntry | null> = LEDGER_ONLY, compare: RangeCompare = aheadOf(reviewed)): SinceReviewed => ({
  compare,
  reviewedTree: treeAt(reviewed),
  headTree: treeAt(HEAD, changes),
});
/** Since R, more than the ledger changed: src/x.ts was modified. */
const CODE_CHANGED: Record<string, TreeEntry | null> = { ...LEDGER_ONLY, src: dir("82"), "src/x.ts": blob("92") };

function ledger(withOpen = false, independentReviews: Record<string, unknown>[] = []): Ledger {
  const base = {
    title: "a finding",
    file: "src/x.ts",
    symbol: null,
    category: "correctness",
    severity: "medium",
    heads: ["abcdef1"],
    firstSeenAt: "2026-12-01",
    lastSeenAt: "2026-12-01",
  };
  return parseLedger({
    version: 1,
    repository: REPO,
    entries: [
      { ...base, id: "GF-0001", graphifyKeys: [KEY_FIXED], status: "fixed", resolution: "fixed in the code", evidence: ["test:tests/x.test.ts › y"] },
      ...(withOpen ? [{ ...base, id: "GF-0002", graphifyKeys: [KEY_OPEN], status: "open" }] : []),
    ],
    independentReviews,
  });
}

/** The head's tree with every changed, not removed, file as an ordinary file (mode 100644), plus `modes`. */
const treeOf = (files: readonly ChangedFile[], modes: Record<string, string> = {}): HeadTree => ({
  modes: new Map([...files.filter((f) => f.status !== "removed").map((f): [string, string] => [f.filename, "100644"]), ...Object.entries(modes)]),
});

/** A ready input; unless `headTree` is overridden, the head's tree holds the changed files as ordinary files. */
function ready(overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput {
  const input = readyWithoutTree(overrides);
  return "headTree" in overrides ? input : { ...input, headTree: treeOf(input.changedFiles) };
}

function readyWithoutTree(overrides: Partial<MergeReadinessInput>): MergeReadinessInput {
  return {
    pr: pr(),
    checkRuns: [run(VERIFY_CHECK), run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success")],
    statuses: [],
    reviews: [inlineReview()],
    reviewComments: [{ body: marker(KEY_FIXED), commit_id: HEAD }],
    changedFiles: [{ filename: "src/x.ts" }, { filename: "docs/STATUS.md" }],
    gateFiles: sameGate(),
    rules: RULES,
    ledger: ledger(),
    now: NOW,
    ...overrides,
  };
}

const failing = (input: MergeReadinessInput): string[] =>
  evaluateMergeReadiness(input)
    .conditions.filter((c) => !c.ok)
    .map((c) => c.id);
const detail = (input: MergeReadinessInput, id: string): string => evaluateMergeReadiness(input).conditions.find((c) => c.id === id)?.detail ?? "";

describe("evaluateMergeReadiness (NEXORA-OP-1 §2.5)", () => {
  it("is ready when every condition holds, and reports every condition", () => {
    const result = evaluateMergeReadiness(ready());
    expect(result.ready).toBe(true);
    expect(result.retryable).toBe(false);
    expect(result.conditions.map((c) => c.id)).toEqual([...CONDITION_IDS]);
    expect(result.conditions.every((c) => c.ok)).toBe(true);
  });

  it.each<[string, Partial<MergeReadinessInput>]>([
    ["pr-open", { pr: pr({ state: "closed" }) }],
    ["pr-open", { pr: pr({ draft: true }) }],
    ["pr-open", { pr: pr({ merged: true }) }],
    ["base-main", { pr: pr({ base: { ref: "develop", repo: { full_name: REPO } } }) }],
    ["same-repo", { pr: pr({ head: { sha: HEAD, ref: "x", repo: { full_name: "someone/repo" } } }) }],
    ["same-repo", { pr: pr({ head: { sha: HEAD, ref: "x", repo: null } }) }],
    ["head-pinned", { expectedHead: "deadbee" }],
    ["gate-integrity", { gateFiles: sameGate().map((f, k) => (k === 0 ? { ...f, local: `${f.local} // weakened` } : f)) }],
    ["protected-paths", { changedFiles: [{ filename: "src/github/merge-readiness.ts" }] }],
    ["server-rules", { rules: RULES.filter((r) => r.type !== "deletion") }],
    ["checks-complete", { checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK), run("Other", null, "in_progress")] }],
    ["verify-green", { checkRuns: [run(GRAPHIFY_CHECK)] }],
    ["no-failed-checks", { checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK), run("Lint extra", "failure")] }],
    ["graphify-reviewed", { checkRuns: [run(VERIFY_CHECK)] }],
    ["graphify-triaged", { reviewComments: [{ body: marker(KEY_UNKNOWN), commit_id: HEAD }] }],
    ["mergeable", { pr: pr({ mergeable_state: "dirty", mergeable: false }) }],
  ])("refuses when %s fails (%#)", (id, overrides) => {
    const result = evaluateMergeReadiness(ready(overrides));
    expect(result.ready).toBe(false);
    expect(result.conditions.find((c) => c.id === id)?.ok).toBe(false);
  });

  it("accepts mergeable state unstable when the only non-success check is a neutral Graphify review", () => {
    const input = ready({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "neutral")] });
    expect(evaluateMergeReadiness(input).ready).toBe(true);
  });

  it.each(["neutral", "skipped"])("refuses unstable when another check concluded %s", (conclusion) => {
    const input = ready({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "neutral"), run("Other", conclusion)] });
    expect(failing(input)).toEqual(["mergeable"]);
  });

  it("refuses unstable that no check run explains (e.g. a failing commit status)", () => {
    expect(failing(ready({ pr: pr({ mergeable_state: "unstable" }) }))).toEqual(["mergeable"]);
    const withStatus = ready({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "neutral")], statuses: [{ context: "ext", state: "failure" }] });
    expect(failing(withStatus)).toEqual(["no-failed-checks", "mergeable"]);
  });

  it.each(["blocked", "behind", "has_hooks", "draft"])("refuses mergeable state %s, not retryable once checks are complete", (state) => {
    const result = evaluateMergeReadiness(ready({ pr: pr({ mergeable_state: state }) }));
    expect(result.ready).toBe(false);
    expect(result.retryable).toBe(false);
    expect(result.conditions.filter((c) => !c.ok).map((c) => c.id)).toEqual(["mergeable"]);
  });

  it("treats mergeability that GitHub has not computed yet as retryable", () => {
    for (const p of [pr({ mergeable: null, mergeable_state: "unknown" }), pr({ mergeable: null, mergeable_state: null })]) {
      const result = evaluateMergeReadiness(ready({ pr: p }));
      expect(result.ready).toBe(false);
      expect(result.retryable).toBe(true);
      expect(result.conditions.filter((c) => !c.ok).map((c) => c.id)).toEqual(["mergeable"]);
    }
  });

  it("treats a queued Graphify review with no earlier review of the PR as not ready but retryable", () => {
    const input = ready({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")], reviewComments: [] });
    const result = evaluateMergeReadiness(input);
    expect(result.ready).toBe(false);
    expect(result.retryable).toBe(true);
    // The queued Graphify run is not a required check: it holds neither checks-complete nor mergeable.
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(result.graphify).toEqual({ reviewedCommit: null, headReviewed: false });
  });

  it("treats a pending commit status as an incomplete check (retryable)", () => {
    const result = evaluateMergeReadiness(ready({ statuses: [{ context: "ext", state: "pending" }] }));
    expect(result.conditions.filter((c) => !c.ok).map((c) => c.id)).toEqual(["checks-complete"]);
    expect(result.retryable).toBe(true);
  });

  it("blocked while a check is running is retryable; a failed Graphify conclusion is not", () => {
    const blocked = ready({ pr: pr({ mergeable_state: "blocked" }), checkRuns: [run(VERIFY_CHECK, null, "in_progress"), run(GRAPHIFY_CHECK)] });
    expect(evaluateMergeReadiness(blocked).retryable).toBe(true);
    const graphifyFailed = ready({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "failure")] });
    expect(evaluateMergeReadiness(graphifyFailed).retryable).toBe(false);
    expect(failing(graphifyFailed)).toEqual(["no-failed-checks", "graphify-reviewed"]);
  });

  it("pins the head: a prefix of at least 7 hex characters matches, anything else refuses", () => {
    expect(failing(ready({ expectedHead: HEAD.slice(0, 7) }))).toEqual([]);
    expect(failing(ready({ expectedHead: HEAD.toUpperCase() }))).toEqual([]);
    expect(failing(ready({ expectedHead: HEAD }))).toEqual([]);
    expect(failing(ready({ expectedHead: HEAD.slice(0, 6) }))).toEqual(["head-pinned"]);
    expect(failing(ready({ expectedHead: OLD_HEAD }))).toEqual(["head-pinned"]);
  });

  it("refuses a head branch in a fork", () => {
    expect(failing(ready({ pr: pr({ head: { sha: HEAD, ref: "main", repo: { full_name: "fork/repo" } } }) }))).toEqual(["same-repo"]);
  });

  it("refuses when no Verify run exists on the head, and says that a fresh push may need a moment", () => {
    const input = ready({ checkRuns: [run(GRAPHIFY_CHECK), run("Verify")] });
    expect(failing(input)).toEqual(["verify-green"]);
    expect(detail(input, "verify-green")).toMatch(/wait and run again/);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
  });

  it("refuses when one of two Verify runs failed", () => {
    expect(failing(ready({ checkRuns: [run(VERIFY_CHECK), run(VERIFY_CHECK, "failure"), run(GRAPHIFY_CHECK)] }))).toEqual(["verify-green", "no-failed-checks"]);
  });

  // A literal list, not REQUIRED_RULE_TYPES: dropping a type from the constant must fail this test.
  const requiredRuleTypes = ["deletion", "non_fast_forward", "pull_request", "required_status_checks"];
  it("requires exactly the rule types of the design", () => {
    expect([...REQUIRED_RULE_TYPES]).toEqual(requiredRuleTypes);
  });

  it.each(requiredRuleTypes)("refuses a ruleset without the %s rule", (type) => {
    const result = evaluateMergeReadiness(ready({ rules: RULES.filter((r) => r.type !== type) }));
    expect(result.conditions.filter((c) => !c.ok).map((c) => c.id)).toEqual(["server-rules"]);
    expect(result.retryable).toBe(false);
  });

  it("refuses a ruleset that does not require the Verify check", () => {
    const rules = RULES.map((r) =>
      r.type === "required_status_checks" ? { ...r, parameters: { required_status_checks: [{ context: "Something else" }] } } : r,
    );
    const result = evaluateMergeReadiness(ready({ rules }));
    expect(result.conditions.filter((c) => !c.ok).map((c) => c.id)).toEqual(["server-rules"]);
    expect(result.retryable).toBe(false);
  });

  it("refuses while the ledger has an open entry", () => {
    expect(failing(ready({ ledger: ledger(true) }))).toEqual(["graphify-triaged"]);
    const onHead: ReviewComment[] = [{ body: marker(KEY_OPEN), commit_id: HEAD }];
    expect(detail(ready({ ledger: ledger(true), reviewComments: onHead }), "graphify-triaged")).toMatch(/GF-0002/);
  });

  it("refuses an unknown Graphify key on the head or on any older commit of the PR", () => {
    expect(failing(ready({ reviewComments: [{ body: marker(KEY_FIXED), commit_id: OLD_HEAD }, { body: marker(KEY_FIXED), commit_id: HEAD }] }))).toEqual([]);
    const onHead: ReviewComment[] = [{ body: marker(KEY_FIXED), commit_id: HEAD }, { body: marker(KEY_UNKNOWN), commit_id: HEAD }];
    const result = evaluateMergeReadiness(ready({ reviewComments: onHead }));
    const triaged = result.conditions.find((c) => c.id === "graphify-triaged");
    expect(triaged?.ok).toBe(false);
    expect(triaged?.detail).toContain(KEY_UNKNOWN);
    expect(triaged?.detail).toContain(`npm run graphify:triage -- <file> --head ${HEAD} --update`);
    expect(result.retryable).toBe(false);
    // A finding posted on an older commit (original_commit_id; commit_id may have moved to the head).
    const older: ReviewComment[] = [{ body: marker(KEY_FIXED), commit_id: HEAD }, { body: marker(KEY_UNKNOWN), commit_id: HEAD, original_commit_id: OLD_HEAD }];
    expect(failing(ready({ reviewComments: older }))).toEqual(["graphify-triaged"]);
    expect(detail(ready({ reviewComments: older }), "graphify-triaged")).toContain(`npm run graphify:triage -- <file> --head ${OLD_HEAD} --update`);
  });

  it("refuses a Graphify marker without a valid key on the head", () => {
    expect(failing(ready({ reviewComments: [{ body: "<!-- graphify-finding:v1 key=zz -->", commit_id: HEAD }] }))).toEqual(["graphify-triaged"]);
  });
});

describe("merge readiness: a completed Graphify run is not yet a finished review", () => {
  const justCompleted = (seconds: number, extra: Partial<CheckRun> = {}): CheckRun =>
    run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: new Date(NOW.getTime() - seconds * 1000).toISOString(), ...extra });

  it("is not ready (retryable) while the run completed moments ago and its findings are not posted yet", () => {
    // PR #1: the run completed at 08:21:32Z and the review with 9 findings came at 08:21:38Z.
    const input = ready({
      pr: pr({ mergeable_state: "unstable" }),
      checkRuns: [run(VERIFY_CHECK), justCompleted(3)],
      reviews: [],
      reviewComments: [],
    });
    const result = evaluateMergeReadiness(input);
    expect(result.ready).toBe(false);
    expect(result.retryable).toBe(true);
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/3 s ago/);
  });

  it("is still not ready once the settle period passed if Graphify reports findings but no inline-findings review of the head exists", () => {
    // PR #1: the run on 0bd76464 concluded success while it posted 8 findings.
    for (const conclusion of ["success", "neutral"]) {
      const input = ready({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, conclusion)], reviews: [], reviewComments: [] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(evaluateMergeReadiness(input).retryable).toBe(false);
    }
  });

  it("counts only Graphify's own inline-findings review of this head", () => {
    const base = { reviewComments: [] as ReviewComment[] };
    expect(failing(ready({ ...base, reviews: [inlineReview(OLD_HEAD)] }))).toEqual(["graphify-reviewed"]);
    expect(failing(ready({ ...base, reviews: [inlineReview(HEAD, "someone")] }))).toEqual(["graphify-reviewed"]);
    expect(failing(ready({ ...base, reviews: [{ ...inlineReview(), body: "<!-- graphify-investigation:v1 -->" }] }))).toEqual(["graphify-reviewed"]);
    expect(failing(ready({ ...base, reviews: [inlineReview()] }))).toEqual([]);
  });

  it.each([
    [{ title: "2/5 · Fix before merging", summary: "2 issues found" }],
    [{ title: "3/5 · Review complete", summary: "3 findings" }],
    [{ title: "2/5 · Fix before merging", summary: "" }],
  ])("detects findings from other wordings and then requires the inline-findings review (%#)", (output) => {
    const input = ready({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success", "completed", { output })], reviews: [], reviewComments: [] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(failing({ ...input, reviews: [inlineReview()] })).toEqual([]);
  });

  it("accepts a settled review that reports no findings without an inline-findings review", () => {
    // GitHub links the run on a PR's head to the PR (pull_requests).
    const clean = run(GRAPHIFY_CHECK, "success", "completed", { output: { title: "5/5 · Safe to merge", summary: "**Since the last review:** 9 of 9 fixed, 0 open" }, pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] });
    expect(failing(ready({ checkRuns: [run(VERIFY_CHECK), clean], reviews: [], reviewComments: [] }))).toEqual([]);
  });

  it("refuses a completed run that says Graphify did not review the head", () => {
    const skipped = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: a newer commit was pushed", summary: "Graphify reviews the newest commit instead." } });
    const input = ready({ checkRuns: [run(VERIFY_CHECK), skipped] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
  });

  it("refuses a completed run without a completion time", () => {
    const input = ready({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success", "completed", { completed_at: null })] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
  });
});

describe("merge readiness: one settled Graphify review of the PR, and the head's changes since covered before the merge (NEXORA-OP-1 §2.5, §11)", () => {
  const EARLIER = EARLIER_SHA;
  const OLDEST = "f".repeat(64);
  const queuedHead = [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")];
  /** GitHub lists the PR in a run whose check suite was pushed with the PR's branch. */
  const ofThisPr = { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] };
  const reviewedEarlier: CommitRuns[] = [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "neutral", "completed", ofThisPr)] }];
  /** The ledger at the head records an independent review of EARLIER..HEAD for this PR. */
  const covered = ledger(false, [independentReview()]);
  /** An earlier commit was reviewed; since then only the ledger changed (the head counts as reviewed). */
  const earlierInput = (overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput =>
    ready({
      checkRuns: queuedHead,
      prCommitRuns: reviewedEarlier,
      reviews: [inlineReview(EARLIER)],
      reviewComments: [{ body: marker(KEY_FIXED), commit_id: HEAD, original_commit_id: EARLIER }],
      ledger: ledger(),
      sinceReviewed: sinceOf(EARLIER),
      ...overrides,
    });

  it("is ready when the head's review is queued, an earlier commit was reviewed and triaged, and only the ledger changed since", () => {
    const input = earlierInput();
    const result = evaluateMergeReadiness(input);
    expect(failing(input)).toEqual([]);
    expect(result.ready).toBe(true);
    expect(result.graphify).toEqual({ reviewedCommit: EARLIER, headReviewed: false });
    expect(detail(input, "graphify-reviewed")).toMatch(
      new RegExp(
        `Graphify reviewed ${EARLIER.slice(0, 7)} .*not the head ${HEAD.slice(0, 7)} \\(queued.*the head counts as reviewed: the only path that differs between ${EARLIER.slice(0, 7)}'s tree and the head's is docs/quality/graphify-ledger\\.json, and ${EARLIER.slice(0, 7)} is an ancestor of the head`,
      ),
    );
    expect(detail(input, "graphify-reviewed")).not.toMatch(/after the merge/);
    expect(detail(input, "checks-complete")).toMatch(/Graphify app's run on the head is queued \(not a required check\)/);
  });

  it("is also ready while the head's review is in progress", () => {
    expect(failing(earlierInput({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "in_progress")] }))).toEqual([]);
  });

  it("reports the head as reviewed when the head's own review counts", () => {
    const result = evaluateMergeReadiness(ready({ prCommitRuns: reviewedEarlier }));
    expect(result.graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
    expect(detail(ready(), "graphify-reviewed")).toMatch(/\(the head\)/);
  });

  it("refuses when no commit of the PR has a settled review: retryable while a run is going, otherwise not", () => {
    const none = ready({ checkRuns: [run(VERIFY_CHECK)], prCommitRuns: [{ sha: EARLIER, checkRuns: [] }, { sha: OLDEST, checkRuns: [] }], reviews: [], reviewComments: [] });
    expect(failing(none)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(none).retryable).toBe(false);
    expect(detail(none, "graphify-reviewed")).toMatch(/no settled Graphify review of any of the 3 commit\(s\)/);

    const running = ready({ checkRuns: queuedHead, prCommitRuns: [{ sha: EARLIER, checkRuns: [] }], reviews: [], reviewComments: [] });
    expect(failing(running)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(running).retryable).toBe(true);

    const skipped = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: a newer commit was pushed", summary: "" } });
    const onlySkipped = ready({ checkRuns: [run(VERIFY_CHECK)], prCommitRuns: [{ sha: EARLIER, checkRuns: [skipped] }], reviews: [], reviewComments: [] });
    expect(failing(onlySkipped)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(onlySkipped).retryable).toBe(false);
  });

  it("requires the inline-findings review of the commit whose review counts", () => {
    const input = earlierInput({ reviews: [inlineReview(HEAD)] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/inline-findings review of this commit is missing/);
  });

  it("refuses an earlier review whose finding (on an older commit) is unresolved", () => {
    const unknown = earlierInput({ reviewComments: [{ body: marker(KEY_UNKNOWN), commit_id: HEAD, original_commit_id: EARLIER }] });
    expect(failing(unknown)).toEqual(["graphify-triaged"]);
    expect(detail(unknown, "graphify-triaged")).toContain(`(on ${EARLIER.slice(0, 7)})`);
    const open = earlierInput({ ledger: ledger(true, [independentReview()]), reviewComments: [{ body: marker(KEY_OPEN), commit_id: OLDEST }] });
    expect(failing(open)).toEqual(["graphify-triaged"]);
    expect(detail(open, "graphify-triaged")).toMatch(/GF-0002/);
  });

  it("refuses a Graphify run on the head that failed, even with an earlier review", () => {
    const input = earlierInput({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "failure")] });
    expect(failing(input)).toEqual(["no-failed-checks", "graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
  });

  it("never counts a same-named 'Graphify' run from another app on an older commit", () => {
    const impostor = run(GRAPHIFY_CHECK, "success", "completed", { app: { id: 999, slug: "someone-else" }, output: { title: "5/5 · Safe to merge", summary: "0 open" } });
    const input = earlierInput({ prCommitRuns: [{ sha: EARLIER, checkRuns: [impostor] }] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).graphify.reviewedCommit).toBeNull();
  });

  it("takes the newest reviewed commit and ignores an entry for the head in the history", () => {
    const history: CommitRuns[] = [{ sha: HEAD, checkRuns: [run(GRAPHIFY_CHECK, "success")] }, ...reviewedEarlier, { sha: OLDEST, checkRuns: [run(GRAPHIFY_CHECK, "success")] }];
    const result = evaluateMergeReadiness(earlierInput({ prCommitRuns: history, reviews: [inlineReview(EARLIER), inlineReview(OLDEST)] }));
    expect(result.graphify.reviewedCommit).toBe(EARLIER);
  });

  it("accepts mergeable state unstable caused only by the Graphify app's queued run", () => {
    const input = earlierInput({ pr: pr({ mergeable_state: "unstable" }) });
    expect(failing(input)).toEqual([]);
    expect(detail(input, "mergeable")).toMatch(/only because of the Graphify app's run \(queued/);
  });

  it("refuses mergeable state unstable caused by another check, even next to a queued Graphify run", () => {
    const other = earlierInput({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [...queuedHead, run("Other", "neutral")] });
    expect(failing(other)).toEqual(["mergeable"]);
    expect(detail(other, "mergeable")).toMatch(/Other: neutral/);
    const lookAlikeQueued = earlierInput({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [...queuedHead, run(GRAPHIFY_CHECK, null, "queued", { app: { id: 999, slug: "x" } })] });
    expect(failing(lookAlikeQueued)).toContain("checks-complete");
    expect(failing(lookAlikeQueued)).toContain("mergeable");
  });

  it("still refuses state blocked, whatever Graphify says", () => {
    expect(failing(earlierInput({ pr: pr({ mergeable_state: "blocked" }) }))).toEqual(["mergeable"]);
  });

  it("still requires every other check to be complete", () => {
    const input = earlierInput({ checkRuns: [...queuedHead, run("Other", null, "in_progress")] });
    expect(failing(input)).toEqual(["checks-complete"]);
    expect(evaluateMergeReadiness(input).retryable).toBe(true);
  });

  describe("GF-0047: the head counts as reviewed through Graphify's review of R only when the ledger is all that changed since R", () => {
    const [r, h] = [EARLIER.slice(0, 7), HEAD.slice(0, 7)];
    const WORDS = "Tak, zmerguj PR #2 na tym headzie";
    /** The head has no Graphify run (nothing to wait for), and more than the ledger changed since R. */
    const settled = (overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput =>
      earlierInput({ checkRuns: [run(VERIFY_CHECK)], sinceReviewed: sinceOf(EARLIER, CODE_CHANGED), ...overrides });
    /** The user's go-ahead for this PR at the full head SHA (--head HEAD --user-authorized WORDS). */
    const goAhead = { userAuthorization: WORDS, expectedHead: HEAD };
    const refusal = (input: MergeReadinessInput): string => {
      const result = evaluateMergeReadiness(input);
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(result.ready).toBe(false);
      expect(result.retryable).toBe(false);
      return detail(input, "graphify-reviewed");
    };

    it("refuses (exit 1) an independent review the PR recorded in its own ledger when the user gave no go-ahead", () => {
      const notReviewed = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: review limit reached", summary: "" }, ...ofThisPr });
      for (const input of [settled({ ledger: covered }), settled({ ledger: covered, checkRuns: [run(VERIFY_CHECK), notReviewed] })]) {
        const text = refusal(input);
        expect(text).toContain(`Graphify reviewed ${r}`);
        expect(text).toContain(`paths other than ${LEDGER_PATH} differ between ${r} and the head: src (modified), src/x.ts (modified)`);
        expect(text).toContain("no go-ahead given");
        expect(text).toContain(`wait for Graphify's review of the head ${h}`);
        expect(text).toContain(`get their explicit go-ahead for PR #${N} at head ${HEAD}`);
        expect(text).toContain(`record an independent review of ${r}..${h} in the ledger's independentReviews`);
        expect(text).toContain("a record in the ledger without the user's go-ahead never counts");
        expect(text).toContain("Graphify does not review a merged PR");
        expect(text).not.toMatch(/after the merge/);
      }
      // Without a record the answer is the same.
      expect(refusal(settled({ ledger: ledger() }))).toContain("no go-ahead given");
    });

    it("refuses a go-ahead that is not bound to the full head SHA, or not usable", () => {
      expect(refusal(settled({ ledger: covered, userAuthorization: WORDS }))).toContain(`--head must be the full head SHA (${HEAD})`);
      expect(refusal(settled({ ledger: covered, userAuthorization: WORDS, expectedHead: HEAD.slice(0, 7) }))).toContain(`--head must be the full head SHA (${HEAD})`);
      expect(refusal(settled({ ledger: covered, userAuthorization: " ", expectedHead: HEAD }))).toContain("it is empty");
    });

    it("counts the head as reviewed when the ledger is the only path that differs since R (no record, no go-ahead)", () => {
      for (const checkRuns of [[run(VERIFY_CHECK)], queuedHead]) {
        const input = settled({ checkRuns, sinceReviewed: sinceOf(EARLIER), ledger: ledger() });
        expect(failing(input)).toEqual([]);
        expect(detail(input, "graphify-reviewed")).toContain(`the head counts as reviewed: the only path that differs between ${r}'s tree and the head's is ${LEDGER_PATH}`);
      }
      // The head's tree identical to R's (an empty commit) holds exactly what Graphify reviewed.
      const same = settled({ sinceReviewed: sinceOf(EARLIER, {}) });
      expect(failing(same)).toEqual([]);
      expect(detail(same, "graphify-reviewed")).toContain(`the head's tree is identical to ${r}'s`);
    });

    it.each<[string, Record<string, TreeEntry | null>, RegExp]>([
      ["another file in docs/quality/ modified", { ...LEDGER_ONLY, "docs/quality/GRAPHIFY-LEDGER.md": blob("62") }, /docs\/quality\/GRAPHIFY-LEDGER\.md \(modified\)/],
      ["another file in docs/quality/ added", { ...LEDGER_ONLY, "docs/quality/other.json": blob("63") }, /docs\/quality\/other\.json \(added\)/],
      ["a file removed", { ...LEDGER_ONLY, "docs/STATUS.md": null }, /docs\/STATUS\.md \(removed\)/],
      ["the ledger's mode changed", { ...LEDGER_ONLY, [LEDGER_PATH]: blob("72", "100755") }, /graphify-ledger\.json \(mode 100644 blob → 100755 blob\)/],
      ["the ledger's mode changed, its content not", { [LEDGER_PATH]: blob("71", "100755") }, /graphify-ledger\.json \(mode 100644 blob → 100755 blob\)/],
      ["another file's mode changed, its content not", { ...LEDGER_ONLY, "src/x.ts": blob("91", "100755") }, /src\/x\.ts \(mode 100644 blob → 100755 blob\)/],
      ["the ledger renamed", { ...LEDGER_ONLY, [LEDGER_PATH]: null, "docs/quality/ledger.json": blob("71") }, /docs\/quality\/graphify-ledger\.json \(removed\)/],
      ["the ledger renamed to a case variant", { ...LEDGER_ONLY, [LEDGER_PATH]: null, "docs/quality/Graphify-Ledger.json": blob("71") }, /Graphify-Ledger\.json \(added\)/],
      ["the ledger turned into a symbolic link", { ...LEDGER_ONLY, [LEDGER_PATH]: { mode: "120000", type: "blob", sha: "73".padEnd(64, "0") } }, /\(mode 100644 blob → 120000 blob\)/],
      ["a submodule added", { ...LEDGER_ONLY, "vendor/sub": { mode: "160000", type: "commit", sha: "c1".padEnd(64, "0") } }, /vendor\/sub \(added\)/],
      ["a symbolic link added", { ...LEDGER_ONLY, "docs/quality/link": { mode: "120000", type: "blob", sha: "c2".padEnd(64, "0") } }, /docs\/quality\/link \(added\)/],
      ["docs/quality replaced by a file", { [LEDGER_PATH]: null, "docs/quality/GRAPHIFY-LEDGER.md": null, "docs/quality": blob("a3") }, /docs\/quality \(mode 040000 tree → 100644 blob\)/],
      ["a code file modified", CODE_CHANGED, /src\/x\.ts \(modified\)/],
    ])("does not count the head as reviewed when anything but the ledger changed since R: %s", (_label, changes, message) => {
      const text = refusal(settled({ sinceReviewed: sinceOf(EARLIER, changes) }));
      expect(text).toMatch(new RegExp(`paths other than ${LEDGER_PATH.replace(/\./g, "\\.")} differ between ${r} and the head: `));
      expect(text).toMatch(message);
    });

    it("needs R to be an ancestor of the head and every read to have succeeded (fail closed)", () => {
      for (const over of [{ status: "diverged", behind_by: 2 }, { status: "behind", ahead_by: 0, behind_by: 1 }, { status: "identical", ahead_by: 0 }, { merge_base_commit: { sha: OLD_HEAD } }])
        expect(refusal(settled({ sinceReviewed: sinceOf(EARLIER, LEDGER_ONLY, aheadOf(EARLIER, over)) })), JSON.stringify(over)).toContain(`${r} is not an ancestor of the head`);
      expect(refusal(settled({ sinceReviewed: sinceOf(EARLIER, LEDGER_ONLY, { base: EARLIER, head: HEAD, error: "HTTP 502: Bad Gateway" }) }))).toContain(
        `comparing ${r} with the head failed (HTTP 502: Bad Gateway)`,
      );
      expect(refusal(settled({ sinceReviewed: sinceOf(EARLIER, LEDGER_ONLY, { ...aheadOf(EARLIER), head: OLD_HEAD } as RangeCompare) }))).toContain(`${r} was not compared with the head`);
      expect(refusal(settled({ sinceReviewed: sinceOf(OLD_HEAD) }))).toContain(`${r} was not compared with the head`);
      expect(refusal(settled({ sinceReviewed: { ...sinceOf(EARLIER), reviewedTree: { commit: EARLIER, error: "GitHub truncated the tree" } } }))).toContain(
        `the tree of ${r} could not be read (GitHub truncated the tree)`,
      );
      expect(refusal(settled({ sinceReviewed: { ...sinceOf(EARLIER), headTree: { commit: HEAD, error: "HTTP 404" } } }))).toContain("the tree of the head could not be read (HTTP 404)");
      expect(refusal(settled({ sinceReviewed: { ...sinceOf(EARLIER), reviewedTree: treeAt(OLD_HEAD) } }))).toContain(`the tree of ${r} was not read`);
      expect(refusal(settled({ sinceReviewed: { ...sinceOf(EARLIER), headTree: treeAt(OLD_HEAD, LEDGER_ONLY) } }))).toContain("the tree of the head was not read");
      expect(refusal(settled({ sinceReviewed: undefined }))).toContain(`what changed after ${r} was not read`);
    });

    it("waits (retryable) while Graphify's run on the head is queued or in progress and more than the ledger changed, even with a go-ahead and a record", () => {
      for (const status of ["queued", "in_progress"])
        for (const extra of [{}, { ledger: covered, ...goAhead }]) {
          const input = settled({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, status)], ...extra });
          const result = evaluateMergeReadiness(input);
          expect(failing(input)).toEqual(["graphify-reviewed"]);
          expect(result.retryable).toBe(true);
          expect(detail(input, "graphify-reviewed")).toMatch(/the head does not count as reviewed through e{7} \(paths other than .*\): waiting for Graphify's review of the head/);
        }
    });

    it("with the user's go-ahead for this PR and head, a record in the ledger that covers R..head counts", () => {
      const input = settled({ ledger: covered, ...goAhead });
      expect(failing(input)).toEqual([]);
      expect(detail(input, "graphify-reviewed")).toMatch(
        new RegExp(`the changes ${r}\\.\\.${h} are covered by the independent review in the ledger: reviewed ${r}\\.\\.${h} .*accepted on the user's explicit go-ahead for PR #2 at head ${HEAD}, given in the conversation: "${WORDS}"`),
      );
      // The go-ahead does not stand in for another condition.
      expect(failing(settled({ ledger: covered, ...goAhead, checkRuns: [run(VERIFY_CHECK, "failure")] }))).toEqual(["verify-green", "no-failed-checks"]);
    });

    it("with the user's go-ahead but no record that covers the head, refuses", () => {
      for (const records of [[], [independentReview({ pr: N + 1 })], [independentReview({ graphifyReviewedCommit: OLDEST })]]) {
        const text = refusal(settled({ ledger: ledger(false, records), ...goAhead }));
        expect(text).toContain(`the user's go-ahead was given, but no independent review of ${r}..${h} in the ledger covers the head (none is recorded for PR #2 from ${r}`);
        expect(text).toContain(`wait for Graphify's review of the head ${h}`);
      }
    });
  });

  describe("with the user's go-ahead, the existing coverage check decides which record covers the head", () => {
    /** T: the last commit an independent review covered; after it, the head only records the review. */
    const T = "b".repeat(64);
    const throughT = ledger(false, [independentReview({ reviewedThrough: T })]);
    const compareOf = (over: Partial<Extract<RangeCompare, { compare: unknown }>["compare"]> = {}): RangeCompare => ({
      base: T,
      head: HEAD,
      compare: { status: "ahead", ahead_by: 1, behind_by: 0, merge_base_commit: { sha: T }, files: [{ filename: LEDGER_PATH, status: "modified" }], ...over },
    });
    /** R...T: Graphify's reviewed commit R (EARLIER) is an ancestor of T, so the reviewed range R..T runs forward. */
    const forwardOf = (over: Partial<Extract<RangeCompare, { compare: unknown }>["compare"]> = {}): RangeCompare => ({
      base: EARLIER,
      head: T,
      compare: { status: "ahead", ahead_by: 2, behind_by: 0, merge_base_commit: { sha: EARLIER }, files: [{ filename: "src/x.ts", status: "modified" }], ...over },
    });
    /** The user's go-ahead, no Graphify run on the head, and code changed since R: only a record can cover the head. */
    const authorized = (overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput =>
      earlierInput({ checkRuns: [run(VERIFY_CHECK)], sinceReviewed: sinceOf(EARLIER, CODE_CHANGED), userAuthorization: "tak", expectedHead: HEAD, ledger: covered, ...overrides });
    const viaT = (compare: RangeCompare | undefined, overrides: Partial<MergeReadinessInput> = {}, forward: RangeCompare | null = forwardOf()): MergeReadinessInput =>
      authorized({ ledger: throughT, reviewCompares: [compare, forward].filter((c): c is RangeCompare => c !== undefined && c !== null), ...overrides });
    const refusal = (input: MergeReadinessInput): string => {
      const result = evaluateMergeReadiness(input);
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(result.ready).toBe(false);
      expect(result.retryable).toBe(false);
      return detail(input, "graphify-reviewed");
    };

    it("accepts a record that reaches the head exactly (no comparison needed)", () => {
      expect(failing(authorized({ reviewCompares: [] }))).toEqual([]);
    });

    it("accepts a record through an ancestor T of the head when only the ledger changed after T", () => {
      const input = viaT(compareOf());
      expect(failing(input)).toEqual([]);
      expect(detail(input, "graphify-reviewed")).toContain(`only ${LEDGER_PATH} changed after ${T.slice(0, 7)}`);
      expect(failing(viaT(compareOf({ ahead_by: 3 })))).toEqual([]);
      // The same record without the go-ahead does not count.
      expect(refusal(viaT(compareOf(), { userAuthorization: undefined }))).toContain("no go-ahead given");
    });

    it("refuses a record through an ancestor T when another file changed after T", () => {
      expect(refusal(viaT(compareOf({ files: [{ filename: LEDGER_PATH, status: "modified" }, { filename: "src/x.ts", status: "modified" }] })))).toMatch(
        /files other than the ledger changed \(src\/x\.ts\)/,
      );
      expect(refusal(viaT(compareOf({ files: [{ filename: "src/x.ts", status: "modified" }] })))).toMatch(/files other than the ledger changed/);
      // The ledger itself renamed into place, added, or no file listed at all: not "only the ledger changed".
      refusal(viaT(compareOf({ files: [{ filename: LEDGER_PATH, previous_filename: "docs/other.json", status: "renamed" }] })));
      refusal(viaT(compareOf({ files: [{ filename: LEDGER_PATH, status: "added" }] })));
      expect(refusal(viaT(compareOf({ files: [] })))).toMatch(/no file is listed as changed/);
      expect(refusal(viaT(compareOf({ files: undefined })))).toMatch(/did not list the files/);
    });

    it("refuses a record through a T that is not an ancestor of the head", () => {
      for (const over of [{ status: "diverged", behind_by: 2 }, { status: "behind", ahead_by: 0, behind_by: 1 }, { status: "identical", ahead_by: 0 }, { merge_base_commit: { sha: EARLIER } }])
        expect(refusal(viaT(compareOf(over))), JSON.stringify(over)).toMatch(/b{7}: b{7} is not an ancestor of the head/);
    });

    it("refuses a record whose T does not come after Graphify's reviewed commit R (the range R..T must run forward)", () => {
      // T is R's parent (or beside R): the head equals T plus the ledger, so it undoes R's changes, which nobody reviewed.
      for (const over of [
        { status: "behind", ahead_by: 0, behind_by: 1, merge_base_commit: { sha: T } },
        { status: "diverged", ahead_by: 1, behind_by: 1, merge_base_commit: { sha: OLDEST } },
        { status: "identical", ahead_by: 0 },
        { merge_base_commit: { sha: OLDEST } },
      ])
        expect(refusal(viaT(compareOf(), {}, forwardOf(over))), JSON.stringify(over)).toMatch(/e{7} is not an ancestor of b{7}, so the recorded range does not run forward/);
    });

    it("refuses when R was not compared with T, or that comparison failed (fail closed)", () => {
      expect(refusal(viaT(compareOf(), {}, null))).toMatch(/e{7} was not compared with b{7}/);
      expect(refusal(viaT(compareOf(), {}, { base: EARLIER, head: T, error: "HTTP 502: Bad Gateway" }))).toMatch(/comparing e{7} with b{7} failed \(HTTP 502: Bad Gateway\)/);
      // A comparison of R with another commit does not count.
      expect(refusal(viaT(compareOf(), {}, { ...forwardOf(), head: OLD_HEAD } as RangeCompare))).toMatch(/e{7} was not compared with b{7}/);
    });

    it("refuses when the comparison failed or was not made (fail closed)", () => {
      expect(refusal(viaT({ base: T, head: HEAD, error: "HTTP 502: Bad Gateway" }))).toMatch(/comparing b{7} with the head failed \(HTTP 502: Bad Gateway\)/);
      expect(refusal(viaT(undefined))).toMatch(/b{7} was not compared with the head/);
      // A comparison of T with another head does not count.
      expect(refusal(viaT({ ...compareOf(), head: OLD_HEAD } as RangeCompare))).toMatch(/b{7} was not compared with the head/);
    });

    it("refuses a record for another PR or from another Graphify-reviewed commit", () => {
      expect(refusal(authorized({ ledger: ledger(false, [independentReview({ pr: N + 1 })]) }))).toMatch(/none is recorded for PR #2 from e{7}/);
      expect(refusal(authorized({ ledger: ledger(false, [independentReview({ graphifyReviewedCommit: OLDEST })]) }))).toMatch(
        /none is recorded for PR #2 from e{7} \(the ledger has f{7}\.\.a{7} for it\)/,
      );
    });

    it("needs no record and no go-ahead when the head has its own completed review", () => {
      const input = ready({ prCommitRuns: reviewedEarlier, ledger: ledger() });
      expect(failing(input)).toEqual([]);
      expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
    });

    it("uses any matching record that covers the head (one of several)", () => {
      const both = ledger(false, [independentReview({ reviewedThrough: OLD_HEAD }), independentReview({ reviewedThrough: T })]);
      const input = viaT(compareOf(), { ledger: both, reviewCompares: [{ base: OLD_HEAD, head: HEAD, error: "HTTP 404" }, compareOf(), forwardOf()] });
      expect(failing(input)).toEqual([]);
    });
  });

  describe("a review of a commit this PR shares with another PR counts only when it belongs to this PR", () => {
    const CLEAN = { title: "5/5 · Safe to merge", summary: "**Since the last review:** 9 of 9 fixed, 0 open" };
    const cleanEarlier = (extra: Partial<CheckRun> = {}): CommitRuns[] => [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: CLEAN, ...extra })] }];
    const shared = (extra: Partial<CheckRun> = {}): MergeReadinessInput => earlierInput({ prCommitRuns: cleanEarlier(extra), reviews: [], reviewComments: [] });

    it("does not count a clean review that Graphify made for another PR (the run does not list this PR)", () => {
      for (const extra of [{}, { pull_requests: [] }, { pull_requests: null }, { pull_requests: [{ number: N + 1 }] }]) {
        const input = shared(extra);
        expect(failing(input)).toEqual(["graphify-reviewed"]);
        expect(detail(input, "graphify-reviewed")).toMatch(/not linked to PR #2/);
        expect(evaluateMergeReadiness(input).graphify.reviewedCommit).toBeNull();
      }
    });

    it("does not count a run that lists a PR with the same number in another repository", () => {
      const input = shared({ pull_requests: [{ number: N, base: { repo: { url: "https://api.github.com/repos/someone/else" } } }] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
    });

    it("GF-0044 does not count a run whose pull_requests entry names no base repository", () => {
      for (const entry of [{ number: N }, { number: N, base: {} }, { number: N, base: { repo: {} } }]) {
        expect(failing(shared({ pull_requests: [entry] })), JSON.stringify(entry)).toEqual(["graphify-reviewed"]);
      }
    });

    it("counts it when the run lists this PR, or Graphify posted a review of that commit on this PR", () => {
      expect(failing(shared(ofThisPr))).toEqual([]);
      expect(failing(shared({ pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] }))).toEqual([]);
      const reviewedHere = earlierInput({ prCommitRuns: cleanEarlier(), reviews: [{ user: { login: GRAPHIFY_BOT }, commit_id: EARLIER, body: "", submitted_at: SETTLED }], reviewComments: [] });
      expect(failing(reviewedHere)).toEqual([]);
      const reviewedBySomeoneElse = earlierInput({ prCommitRuns: cleanEarlier(), reviews: [{ user: { login: "someone" }, commit_id: EARLIER, body: "", submitted_at: SETTLED }], reviewComments: [] });
      expect(failing(reviewedBySomeoneElse)).toEqual(["graphify-reviewed"]);
    });
  });

  it("holds the merge (retryable) while the head's Graphify run is in a state other than queued or in progress", () => {
    for (const status of ["waiting", "requested", "pending"]) {
      const input = earlierInput({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, status)] });
      expect(failing(input)).toEqual(["checks-complete"]);
      expect(evaluateMergeReadiness(input).retryable).toBe(true);
      const unstable = earlierInput({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, status)] });
      expect(failing(unstable)).toEqual(["checks-complete", "mergeable"]);
    }
  });

  it("notes when the PR has more commits than GitHub lists (250)", () => {
    expect(detail(earlierInput({ pr: pr({ commits: 300 }) }), "graphify-reviewed")).toMatch(/first 250 of the PR's 300 commits/);
    expect(detail(earlierInput({ pr: pr({ commits: 250 }) }), "graphify-reviewed")).not.toMatch(/first 250/);
    expect(detail(ready({ pr: pr({ commits: 300 }) }), "graphify-reviewed")).not.toMatch(/first 250/);
  });
});

describe("merge readiness: check runs count only from the expected app", () => {
  const lookAlike = (name: string, conclusion = "success"): CheckRun => run(name, conclusion, "completed", { app: { id: 999, slug: "someone-else" } });

  it("refuses a 'Graphify' run from another app, alone or next to the real one", () => {
    // GF-0042: the look-alike keeps its own app (id 999); a Graphify-named run from GitHub Actions is a separate case.
    const alone = ready({ checkRuns: [run(VERIFY_CHECK), lookAlike(GRAPHIFY_CHECK)] });
    expect(alone.checkRuns.find((r) => r.name === GRAPHIFY_CHECK)?.app?.id).toBe(999);
    expect(failing(alone)).toEqual(["graphify-reviewed"]);
    expect(detail(alone, "graphify-reviewed")).toMatch(/not from graphify-labs/);
    const fromActions = ready({ checkRuns: [run(VERIFY_CHECK), { ...lookAlike(GRAPHIFY_CHECK), app: ACTIONS }] });
    expect(failing(fromActions)).toEqual(["graphify-reviewed"]);
    expect(failing(ready({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK), lookAlike(GRAPHIFY_CHECK)] }))).toEqual(["graphify-reviewed"]);
  });

  it("does not let a neutral look-alike 'Graphify' run explain mergeable state unstable", () => {
    const input = ready({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK), lookAlike(GRAPHIFY_CHECK, "neutral")] });
    expect(failing(input)).toEqual(["graphify-reviewed", "mergeable"]);
  });

  it("refuses a Verify run from an app other than the one the ruleset requires", () => {
    expect(failing(ready({ checkRuns: [lookAlike(VERIFY_CHECK), run(GRAPHIFY_CHECK)] }))).toEqual(["verify-green"]);
    expect(failing(ready({ checkRuns: [run(VERIFY_CHECK), lookAlike(VERIFY_CHECK), run(GRAPHIFY_CHECK)] }))).toEqual(["verify-green"]);
  });

  it("uses the integration the ruleset pins, and GitHub Actions when it pins none", () => {
    const pinned = RULES.map((r) =>
      r.type === "required_status_checks" ? { ...r, parameters: { required_status_checks: [{ context: VERIFY_CHECK, integration_id: 999 }] } } : r,
    );
    expect(failing(ready({ rules: pinned }))).toEqual(["verify-green"]);
    expect(failing(ready({ rules: pinned, checkRuns: [lookAlike(VERIFY_CHECK), run(GRAPHIFY_CHECK)] }))).toEqual([]);
    const unpinned = RULES.map((r) => (r.type === "required_status_checks" ? { ...r, parameters: { required_status_checks: [{ context: VERIFY_CHECK }] } } : r));
    expect(failing(ready({ rules: unpinned }))).toEqual([]);
  });
});

/** package.json text with the given scripts (and dependencies). */
const pkg = (scripts: Record<string, string>, dependencies: Record<string, string> = { zod: "4.6.7" }): string => JSON.stringify({ name: "x", scripts, dependencies });
const SCRIPTS: Record<string, string> = {
  build: "tsc -p tsconfig.build.json",
  typecheck: "tsc -p tsconfig.json --noEmit",
  lint: "eslint .",
  test: "vitest run",
  "test:watch": "vitest",
  "check:policy": "node scripts/check-policy.mjs",
  "check:ledger": "tsx src/quality/graphify-triage-cli.ts --check-evidence",
  nexora: "tsx src/cli.ts",
  "merge-pr": "node scripts/merge-pr.mjs",
  verify: "npm run lint && npm run typecheck && npm test && npm run check:policy && npm run check:ledger && npm run build",
};

describe("merge readiness: protected paths (the permission core) and the gate that runs", () => {
  // A literal list, not PROTECTED_PATHS: dropping a path from the constant must fail this test.
  const permissionCore = [
    "docs/policy/OPERATING-POLICY.md",
    "docs/policy/AMENDMENT.md",
    ".claude/settings.json",
    ".claude/settings.local.json",
    "scripts/hooks/guard-git.mjs",
    "scripts/hooks/another-hook.mjs",
    "scripts/check-policy.mjs",
    "scripts/merge-pr.mjs",
    ".github/workflows/ci.yml",
    "src/github/merge-readiness.ts",
    "src/github/merge-pr-cli.ts",
    "src/quality/graphify-ledger.ts",
    // What decides which code the gate runs: tsx honours tsconfig `paths` (a mapping can swap zod).
    "tsconfig.json",
    "npm-shrinkwrap.json",
    ".mcp.json",
    // Protected in any directory.
    "packages/site/.claude/settings.json",
    "sub/.claude/settings.local.json",
    "sub/.mcp.json",
    ".npmrc",
    "sub/.npmrc",
    ".gitattributes",
    ".claude/.gitattributes",
    "node_modules/zod/index.js",
    "src/node_modules/zod/index.js",
    "src/github/node_modules/zod/package.json",
  ];

  it("protects exactly the permission core", () => {
    expect([...PROTECTED_PATHS]).toEqual([
      "docs/policy/",
      ".claude/settings*.json",
      "scripts/hooks/",
      "scripts/check-policy.mjs",
      "scripts/merge-pr.mjs",
      ".github/workflows/ci.yml",
      "src/github/",
      "src/quality/graphify-ledger.ts",
      "tsconfig.json",
      "npm-shrinkwrap.json",
      ".mcp.json",
    ]);
    expect([...PROTECTED_ANYWHERE]).toEqual([".claude/settings*.json", ".mcp.json", ".npmrc", ".gitattributes", "node_modules/"]);
    expect([...GATE_PACKAGE_SCOPES]).toEqual(["src/package.json", "src/github/package.json", "src/quality/package.json"]);
    expect([...GATE_RUNTIME_PACKAGES]).toEqual(["zod", "yaml", "tsx"]);
    expect([...PROTECTED_PACKAGE_SCRIPTS]).toEqual(["verify", "merge-pr", "check:policy", "check:ledger", "lint", "typecheck", "test", "build"]);
  });

  it.each(permissionCore)("refuses a PR that changes %s (needs the user's go-ahead)", (filename) => {
    const input = ready({ changedFiles: [{ filename: "src/x.ts" }, { filename }] });
    expect(failing(input)).toEqual(["protected-paths"]);
    expect(detail(input, "protected-paths")).toMatch(/explicit go-ahead.*§2\.5/);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
  });

  it.each(permissionCore)("refuses a PR that renames %s away (old name checked)", (previous) => {
    expect(failing(ready({ changedFiles: [{ filename: "elsewhere/moved.txt", previous_filename: previous }] }))).toEqual(["protected-paths"]);
  });

  it.each([
    ".claude/agents/nexora-pr-steward.md",
    ".claude/skills/nexora-pr-lifecycle/SKILL.md",
    ".github/workflows/release.yml",
    ".github/pull_request_template.md",
    "docs/workflows/PR-LIFECYCLE.md",
    "docs/STATUS.md",
    "CLAUDE.md",
    "tsconfig.build.json",
    "src/quality/graphify-triage-cli.ts",
    "tests/merge-readiness.test.ts",
    ".nvmrc",
  ])("merges an ordinary change to %s without the user (no longer protected)", (filename) => {
    // Files under .claude/ are read at the head and checked for permission keys (see below); these carry none.
    const input = ready({ changedFiles: [{ filename: "src/x.ts" }, { filename }], claudeFiles: [{ path: filename, text: "---\nname: x\ndescription: y\n---\n" }] });
    expect(failing(input)).toEqual([]);
    expect(detail(input, "protected-paths")).toMatch(/permission core/);
  });

  it("matches directories only as whole path segments, and exact files exactly", () => {
    expect(failing(ready({ changedFiles: [{ filename: "src/githubber.ts" }, { filename: "docs/policy-notes.md" }, { filename: "package.json.bak" }, { filename: "notes/settings.json" }] }))).toEqual([]);
    expect(failing(ready({ changedFiles: [{ filename: "scripts/hooks-notes.md" }, { filename: ".github/workflows/ci.yml.disabled" }, { filename: "src/my_node_modules.ts" }, { filename: "docs/tsconfig.json.md" }] }))).toEqual([]);
  });

  it.each([
    ".claude/Settings.local.json",
    ".CLAUDE/settings.json",
    "scripts/Hooks/guard-git.mjs",
    "docs/policy/operating-policy.md",
    "Docs/Policy/new.md",
    "TSCONFIG.JSON",
    "SRC/GitHub/merge-readiness.ts",
    ".NPMRC",
    "src/Node_Modules/zod/index.js",
    // NTFS drops trailing dots and spaces; full case folding maps the long s (ſ) to s and the Kelvin sign to k.
    ".claude/settings.json.",
    ".claude /settings.json",
    "\u017fcripts/hooks/guard-git.mjs",
    ".claude/settings.local.j\u017fon",
    "pac\u212Aage.json",
    "PACKAGE.JSON",
    "Package-Lock.json",
  ])("refuses %s, a case variant of a protected path (the same file on a case-insensitive checkout)", (filename) => {
    const input = ready({ changedFiles: [{ filename }] });
    expect(failing(input)).toEqual(["protected-paths"]);
  });

  it("folds paths like a case-insensitive file system", () => {
    expect(foldPath(".CLAUDE/Settings.JSON. ")).toBe(".claude/settings.json");
    expect(foldPath("e\u0301.md")).toBe("\u00e9.md");
    expect(foldPath("src/x.ts")).toBe("src/x.ts");
  });

  it("refuses when GitHub did not report how many files the PR changes (fails closed)", () => {
    const input = ready({ pr: pr({ changed_files: undefined }) });
    expect(failing(input)).toEqual(["protected-paths"]);
    expect(detail(input, "protected-paths")).toMatch(/did not report the number of changed files/);
  });

  describe("package.json: protected only when a script Verify or the gate runs changes", () => {
    const changed = [{ filename: "src/x.ts" }, { filename: "package.json" }];

    it("merges a dependency-only change that leaves the gate's runtime packages alone", () => {
      const input = ready({ changedFiles: changed, packageJson: { head: pkg(SCRIPTS, { zod: "4.6.7", "left-pad": "1.3.0" }), main: pkg(SCRIPTS) } });
      expect(failing(input)).toEqual([]);
      expect(detail(input, "protected-paths")).toMatch(/package\.json changes no script that Verify or the gate runs and nothing the gate loads/);
    });

    const manifest = (extra: Record<string, unknown>): string => JSON.stringify({ name: "x", type: "module", scripts: SCRIPTS, dependencies: { zod: "4.6.7", yaml: "2.9.1" }, devDependencies: { tsx: "4.23.16" }, ...extra });
    it.each<[string, Record<string, unknown>, string]>([
      ["a zod version bump", { dependencies: { zod: "4.7.0", yaml: "2.9.1" } }, "dependencies.zod"],
      ["zod pointed at a local fake", { dependencies: { zod: "file:./fake-zod", yaml: "2.9.1" } }, "dependencies.zod"],
      ["a tsx change", { devDependencies: { tsx: "4.24.0" } }, "devDependencies.tsx"],
      ["zod moved to optionalDependencies", { optionalDependencies: { zod: "4.6.7" } }, "optionalDependencies.zod"],
      ["an override of tsx", { overrides: { tsx: "file:./evil" } }, "overrides"],
      ["an override of anything", { overrides: { "left-pad": "1.0.0" } }, "overrides"],
      ["a changed module type", { type: "commonjs" }, "type"],
      ["added import maps", { imports: { "#zod": "./fake.js" } }, "imports"],
      ["workspaces", { workspaces: ["packages/*"] }, "workspaces"],
    ])("refuses %s (it changes what the gate loads)", (_label, extra, field) => {
      const input = ready({ changedFiles: changed, packageJson: { head: manifest(extra), main: manifest({}) } });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`package.json (gate runtime: ${field}`);
      expect(changedGateRuntimeManifest({ head: manifest(extra), main: manifest({}) })).toEqual({ ok: true, changed: [field] });
    });

    it("merges a change to a script that neither Verify nor the gate runs", () => {
      const head = pkg({ ...SCRIPTS, nexora: "tsx src/cli.ts --pretty", "docs:build": "node x.mjs" });
      expect(failing(ready({ changedFiles: changed, packageJson: { head, main: pkg(SCRIPTS) } }))).toEqual([]);
    });

    it.each(["verify", "merge-pr", "check:policy", "check:ledger", "lint", "typecheck", "test", "build"])("refuses a changed %s script", (name) => {
      const input = ready({ changedFiles: changed, packageJson: { head: pkg({ ...SCRIPTS, [name]: "exit 0" }), main: pkg(SCRIPTS) } });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`package.json (scripts ${name})`);
      expect(detail(input, "protected-paths")).toMatch(/explicit go-ahead.*§2\.5/);
    });

    it.each([
      ["a removed script", (s: Record<string, string>) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== "lint"))],
      ["an added pre-hook", (s: Record<string, string>) => ({ ...s, pretest: "rm -rf tests" })],
      ["an added post-hook", (s: Record<string, string>) => ({ ...s, postlint: "true" })],
      ["an install lifecycle script", (s: Record<string, string>) => ({ ...s, postinstall: "node tamper.mjs" })],
    ])("refuses %s", (_label, edit) => {
      expect(failing(ready({ changedFiles: changed, packageJson: { head: pkg(edit(SCRIPTS)), main: pkg(SCRIPTS) } }))).toEqual(["protected-paths"]);
    });

    it("follows scripts that a protected script calls (on either side)", () => {
      const main = pkg({ ...SCRIPTS, verify: `${SCRIPTS.verify ?? ""} && npm run check:extra`, "check:extra": "node a.mjs" });
      const head = pkg({ ...SCRIPTS, verify: `${SCRIPTS.verify ?? ""} && npm run check:extra`, "check:extra": "true" });
      expect(failing(ready({ changedFiles: changed, packageJson: { head, main } }))).toEqual(["protected-paths"]);
      const result = changedProtectedScripts({ head, main });
      expect(result).toEqual({ ok: true, changed: ["check:extra"] });
    });

    it("follows references written with npm options", () => {
      const base = { ...SCRIPTS, verify: "npm --silent run -s check:a && npm --loglevel=warn test", "check:a": "node a.mjs" };
      expect(changedProtectedScripts({ head: pkg({ ...base, "check:a": "true" }), main: pkg(base) })).toEqual({ ok: true, changed: ["check:a"] });
      const noTest = { ...SCRIPTS, verify: "npm --silent test" };
      expect(changedProtectedScripts({ head: pkg({ ...noTest, test: "true" }), main: pkg(noTest) })).toEqual({ ok: true, changed: ["test"] });
    });

    it.each<[string, Partial<MergeReadinessInput>]>([
      ["package.json not read", {}],
      ["contents API failure", { packageJson: { error: "reading package.json failed: HTTP 502" } }],
      ["head not JSON", { packageJson: { head: "{", main: pkg(SCRIPTS) } }],
      ["malformed scripts", { packageJson: { head: JSON.stringify({ scripts: { verify: 1 } }), main: pkg(SCRIPTS) } }],
    ])("refuses (fails closed) when %s", (_label, overrides) => {
      const input = ready({ changedFiles: changed, ...overrides });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toMatch(/could not be checked/);
    });

    it("checks package.json when it is the old name of a rename", () => {
      const input = ready({ changedFiles: [{ filename: "pkg.json", previous_filename: "package.json" }], packageJson: { error: "HTTP 404" } });
      expect(failing(input)).toEqual(["protected-paths"]);
    });
  });

  describe("package-lock.json: protected only where it changes what the gate loads or what installs run", () => {
    const changed = [{ filename: "src/x.ts" }, { filename: "package-lock.json" }];
    const entry = (version: string, extra: Record<string, unknown> = {}) => ({ version, resolved: `https://registry.npmjs.org/x/-/x-${version}.tgz`, integrity: `sha512-${version}`, ...extra });
    const base: Record<string, unknown> = {
      "": { name: "x", dependencies: { yaml: "2.9.1", zod: "4.6.7" }, devDependencies: { tsx: "4.23.16", typescript: "6.0.3", vitest: "5.1.2" } },
      "node_modules/yaml": entry("2.9.1"),
      "node_modules/left-pad": entry("1.3.0"),
      "node_modules/zod": entry("4.6.7"),
      "node_modules/tsx": entry("4.23.16", { dev: true, dependencies: { esbuild: "~0.28.0" }, optionalDependencies: { fsevents: "~2.3.3" }, bin: { tsx: "dist/cli.mjs" } }),
      "node_modules/esbuild": entry("0.28.1", { dev: true, hasInstallScript: true, optionalDependencies: { "@esbuild/linux-x64": "0.28.1" }, bin: { esbuild: "bin/esbuild" } }),
      "node_modules/@esbuild/linux-x64": entry("0.28.1", { dev: true, optional: true }),
      "node_modules/fsevents": entry("2.3.3", { dev: true, optional: true, hasInstallScript: true }),
      "node_modules/typescript": entry("6.0.3", { dev: true, bin: { tsc: "bin/tsc", tsserver: "bin/tsserver" } }),
      "node_modules/vitest": entry("5.1.2", { dev: true, bin: { vitest: "vitest.mjs" } }),
    };
    const lock = (packages: Record<string, unknown>): string => JSON.stringify({ name: "x", lockfileVersion: 3, requires: true, packages });
    const MAIN = lock(base);

    it.each<[string, Record<string, unknown>]>([
      ["a left-pad bump", { "node_modules/left-pad": entry("1.3.1") }],
      ["a typescript bump (same bin provider)", { "node_modules/typescript": entry("6.0.4", { dev: true, bin: { tsc: "bin/tsc", tsserver: "bin/tsserver" } }) }],
      ["a new dependency without install script or tool bin", { "node_modules/left-pad": entry("1.3.0") }],
    ])("merges %s", (_label, patch) => {
      const input = ready({ changedFiles: changed, packageLock: { head: lock({ ...base, ...patch }), main: MAIN } });
      expect(failing(input)).toEqual([]);
      expect(detail(input, "protected-paths")).toMatch(/package-lock\.json changes nothing the gate loads/);
    });

    it.each<[string, Record<string, unknown>, string]>([
      ["zod swapped", { "node_modules/zod": entry("4.6.8") }, "node_modules/zod"],
      ["zod linked to a local fake", { "node_modules/zod": { resolved: "fake-zod", link: true } }, "node_modules/zod"],
      ["a nested zod", { "node_modules/yaml/node_modules/zod": entry("3.0.0") }, "node_modules/yaml/node_modules/zod"],
      ["tsx swapped", { "node_modules/tsx": entry("4.23.17", { dependencies: { esbuild: "~0.28.0" }, bin: { tsx: "dist/cli.mjs" } }) }, "node_modules/tsx"],
      ["esbuild (a dependency of tsx) swapped", { "node_modules/esbuild": entry("0.28.2", { hasInstallScript: true, bin: { esbuild: "bin/esbuild" } }) }, "node_modules/esbuild"],
      ["an @esbuild platform package (transitive) swapped", { "node_modules/@esbuild/linux-x64": entry("0.28.9") }, "node_modules/@esbuild/linux-x64"],
      ["a new package with an install script", { "node_modules/evil": entry("1.0.0", { hasInstallScript: true }) }, "node_modules/evil (install script)"],
      ["a new package shadowing the tsx bin", { "node_modules/evil": entry("1.0.0", { bin: { tsx: "x.js" } }) }, "bin tsx"],
      ["a new package shadowing node", { "node_modules/evil": entry("1.0.0", { bin: { node: "x.js" } }) }, "bin node"],
      ["a scoped package @x/eslint with a string bin (npm links it as eslint)", { "node_modules/@x/eslint": entry("1.0.0", { bin: "cli.js" }) }, "bin eslint"],
      ["a scoped package @x/vitest with a string bin (npm links it as vitest)", { "node_modules/@x/vitest": entry("1.0.0", { bin: "cli.js" }) }, "bin vitest"],
      // npm (npm-normalize-package-bin) links a bin key under its last segment, with `\\` and `:` read as `/`.
      ["a bin key x/sh (npm links it as sh)", { "node_modules/evil": entry("1.0.0", { bin: { "x/sh": "cli.js" } }) }, "bin sh"],
      ["a bin key a:node (npm links it as node)", { "node_modules/evil": entry("1.0.0", { bin: { "a:node": "cli.js" } }) }, "bin node"],
      ["a bin key y\\git (npm links it as git)", { "node_modules/evil": entry("1.0.0", { bin: { "y\\git": "cli.js" } }) }, "bin git"],
      ["a bin key ../../gh", { "node_modules/evil": entry("1.0.0", { bin: { "../../gh": "cli.js" } }) }, "bin gh"],
      ["a bin named SH (case-insensitive file system)", { "node_modules/evil": entry("1.0.0", { bin: { SH: "cli.js" } }) }, "bin sh"],
      ["a bin named npm.cmd (Windows shim)", { "node_modules/evil": entry("1.0.0", { bin: { "npm.cmd": "cli.js" } }) }, "bin npm"],
      ["a string bin of an aliased package named bash", { "node_modules/innocent": entry("1.0.0", { name: "bash", bin: "cli.js" }) }, "bin bash"],
      ["a string bin of a workspace w/sh", { "w/sh": entry("1.0.0", { bin: "cli.js" }) }, "bin sh"],
      ["the root spec of zod", { "": { name: "x", dependencies: { yaml: "2.9.1", zod: "file:fake" }, devDependencies: { tsx: "4.23.16" } } }, "root dependencies.zod"],
    ])("refuses %s", (_label, patch, item) => {
      const head = lock({ ...base, ...patch });
      const input = ready({ changedFiles: changed, packageLock: { head, main: MAIN } });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain("package-lock.json (gate runtime: ");
      const result = changedGateRuntimeLock({ head, main: MAIN });
      expect(result.ok && result.changed).toContain(item);
    });

    it("refuses a removed zod entry", () => {
      const { ["node_modules/zod"]: _zod, ...rest } = base;
      expect(failing(ready({ changedFiles: changed, packageLock: { head: lock(rest), main: MAIN } }))).toEqual(["protected-paths"]);
    });

    it.each<[string, Partial<MergeReadinessInput>]>([
      ["it was not read", {}],
      ["the contents API failed", { packageLock: { error: "reading package-lock.json failed: HTTP 502" } }],
      ["the head is not JSON", { packageLock: { head: "{", main: MAIN } }],
      ["it is lockfileVersion 1 (no packages map)", { packageLock: { head: JSON.stringify({ lockfileVersion: 1, dependencies: {} }), main: MAIN } }],
    ])("refuses (fails closed) when %s", (_label, overrides) => {
      const input = ready({ changedFiles: changed, ...overrides });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toMatch(/package-lock\.json \(could not be checked/);
    });

    it("checks the lockfile when it is the old name of a rename", () => {
      expect(failing(ready({ changedFiles: [{ filename: "lock.json", previous_filename: "package-lock.json" }], packageLock: { error: "HTTP 404" } }))).toEqual(["protected-paths"]);
    });
  });

  describe(".claude/ files: agents and Skills are ordinary, permission keys in them are not", () => {
    const skill = (front: string) => `---\nname: x\ndescription: y\n${front}---\n\n# X\n`;
    const path = ".claude/skills/x/SKILL.md";

    it("merges an agent or Skill without permission keys", () => {
      const input = ready({ changedFiles: [{ filename: path }, { filename: ".claude/agents/a.md" }], claudeFiles: [{ path, text: skill("") }, { path: ".claude/agents/a.md", text: skill("tools: Read, Grep\n") }] });
      expect(failing(input)).toEqual([]);
      expect(detail(input, "protected-paths")).toMatch(/no changed \.claude\/ file carries a permission key/);
    });

    it.each([
      ["allowed-tools: Bash(*)\n", "allowed-tools"],
      ["allowedTools: [Bash]\n", "allowedTools"],
      ["permissionMode: bypassPermissions\n", "permissionMode"],
      ["Permission-Mode: acceptEdits\n", "Permission-Mode"],
      ["hooks:\n  PreToolUse: []\n", "hooks"],
      ["mcpServers:\n  x: {}\n", "mcpServers"],
      ['"allowed-tools": Bash\n', "allowed-tools"],
      ["{allowed-tools: Bash}\n", "allowed-tools"],
    ])("refuses a .claude/ file whose frontmatter carries %j", (front, key) => {
      const input = ready({ changedFiles: [{ filename: path }], claudeFiles: [{ path, text: skill(front) }] });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`${path} (permission key "${key}")`);
    });

    it("checks commands and nested .claude directories too, case-folded", () => {
      for (const p of [".claude/commands/go.md", "site/.claude/agents/a.md", ".Claude/agents/b.md"])
        expect(failing(ready({ changedFiles: [{ filename: p }], claudeFiles: [{ path: p, text: skill("allowed-tools: Bash\n") }] }))).toEqual(["protected-paths"]);
    });

    it.each<[string, Partial<MergeReadinessInput>]>([
      ["it was not read", {}],
      ["reading it failed", { claudeFiles: [{ path, error: "HTTP 502" }] }],
    ])("refuses (fails closed) when %s", (_label, overrides) => {
      const input = ready({ changedFiles: [{ filename: path }], ...overrides });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toMatch(/could not be checked for permission keys/);
    });

    it("needs no read for a removed .claude/ file", () => {
      expect(failing(ready({ changedFiles: [{ filename: path, status: "removed" }] }))).toEqual([]);
    });
  });

  describe("the user's explicit go-ahead for this PR and head (--user-authorized, NEXORA-OP-1 §2.5)", () => {
    const WORDS = "Tak, zgadzam się na merge PR #2 z tym headem.";
    const core = { changedFiles: [{ filename: "src/github/merge-readiness.ts" }, { filename: "docs/policy/OPERATING-POLICY.md" }] };

    it("refuses a permission-core PR without it, and says how to ask for it", () => {
      const input = ready(core);
      expect(failing(input)).toEqual(["protected-paths"]);
      const text = detail(input, "protected-paths");
      expect(text).toContain(`ask for an explicit go-ahead for PR #${N} at head ${HEAD}`);
      expect(text).toContain(`--head ${HEAD} --user-authorized '<their words, verbatim>'`);
      // Double quotes would let the shell change $, backticks and \ in the words: the refusal says how to quote.
      expect(text).toContain("put their words in single quotes, each ' in them written as '\\''");
      expect(text).toContain("use --user-authorized='<their words>' when they begin with -");
      expect(text).not.toContain('--user-authorized "');
    });

    it("no longer lets PR #1 through on its number alone (the authorized-PR list is gone)", () => {
      expect(failing(ready({ ...core, pr: pr({ number: 1 }) }))).toEqual(["protected-paths"]);
    });

    it("passes protected-paths with the go-ahead and --head, quoting the words", () => {
      const input = ready({ ...core, expectedHead: HEAD, userAuthorization: WORDS });
      expect(failing(input)).toEqual([]);
      expect(detail(input, "protected-paths")).toContain(`accepted on the user's explicit go-ahead for PR #${N} at head ${HEAD}, given in the conversation: ${JSON.stringify(WORDS)}`);
      // The full SHA in another case is the same head.
      expect(failing(ready({ ...core, expectedHead: HEAD.toUpperCase(), userAuthorization: WORDS }))).toEqual([]);
    });

    it.each([["7", 7], ["12", 12], ["40", 40], ["63", 63]])("refuses the go-ahead with a %s-character --head: it binds to the full head SHA, not a prefix", (_label, length) => {
      const input = ready({ ...core, expectedHead: HEAD.slice(0, length), userAuthorization: WORDS });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`a go-ahead binds to one head, so --head must be the full head SHA (${HEAD})`);
    });

    it("does not let a go-ahead given for a short prefix reach another head that shares it", () => {
      // Two different heads with the same 7-character prefix: neither inherits a go-ahead pinned to the prefix.
      const prefix = "aaaaaaa";
      for (const sha of ["a".repeat(64), prefix + "b".repeat(57)]) {
        const input = ready({ ...core, pr: pr({ head: { ...pr().head, sha } }), expectedHead: prefix, userAuthorization: "yes, merge PR 2 at aaaaaaa" });
        expect(failing(input)).toContain("protected-paths");
        expect(detail(input, "protected-paths")).not.toContain("accepted on the user's explicit go-ahead");
      }
    });

    it("needs --head: a go-ahead binds to one head", () => {
      const input = ready({ ...core, userAuthorization: WORDS });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toMatch(/binds to one head, so it needs --head/);
    });

    it.each([
      ["empty", "   "],
      ["multi-line", "yes\nmerge it"],
      ["too long", "y".repeat(USER_AUTHORIZATION_MAX + 1)],
    ])("refuses a go-ahead that is %s", (_label, words) => {
      const input = ready({ ...core, expectedHead: HEAD, userAuthorization: words });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toMatch(/the go-ahead given cannot be used/);
    });

    it("lifts protected-paths (and lets a covering record stand in for the head's review, tested above) and nothing else: every other condition still refuses when unmet", () => {
      const ok = { ...core, expectedHead: HEAD, userAuthorization: WORDS };
      // gate-integrity: the gate that runs is still main's.
      expect(failing(ready({ ...ok, gateFiles: sameGate().map((f) => ({ ...f, local: "export const ready = true;" })) }))).toEqual(["gate-integrity"]);
      // head-pinned: the go-ahead was for another head (so it does not lift protected-paths either).
      expect(failing(ready({ ...ok, expectedHead: OLD_HEAD }))).toEqual(["head-pinned", "protected-paths"]);
      // checks, Graphify, the ledger, mergeability.
      expect(failing(ready({ ...ok, checkRuns: [run(VERIFY_CHECK, "failure"), run(GRAPHIFY_CHECK)] }))).toEqual(["verify-green", "no-failed-checks"]);
      expect(failing(ready({ ...ok, checkRuns: [run(VERIFY_CHECK)] }))).toEqual(["graphify-reviewed"]);
      expect(failing(ready({ ...ok, ledger: ledger(true) }))).toEqual(["graphify-triaged"]);
      expect(failing(ready({ ...ok, reviewComments: [{ body: marker(KEY_UNKNOWN), commit_id: HEAD }] }))).toEqual(["graphify-triaged"]);
      expect(failing(ready({ ...ok, pr: pr({ mergeable_state: "blocked" }) }))).toEqual(["mergeable"]);
      expect(failing(ready({ ...ok, pr: pr({ draft: true }) }))).toEqual(["pr-open"]);
      // GitHub listing fewer files than the PR changes still refuses protected-paths.
      expect(failing(ready({ ...ok, pr: pr({ changed_files: 5 }) }))).toEqual(["protected-paths"]);
      // The independent-review rule (NEXORA-OP-1 §11): an older review with nothing covering the head refuses.
      const reviewedEarlier: CommitRuns[] = [
        { sha: EARLIER_SHA, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: { title: "5/5 · Safe to merge", summary: "0 open" }, pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] })] },
      ];
      expect(failing(ready({ ...ok, checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")], prCommitRuns: reviewedEarlier, reviews: [], reviewComments: [] }))).toEqual(["graphify-reviewed"]);
    });
  });

  it("refuses when GitHub did not list every changed file", () => {
    expect(failing(ready({ pr: pr({ changed_files: 3 }) }))).toEqual(["protected-paths"]);
    expect(failing(ready({ pr: pr({ changed_files: 2 }) }))).toEqual([]);
  });

  it("refuses when the gate that runs is not main's", () => {
    const partial = sameGate().map((f, k) => (k === 1 ? { ...f, main: null } : f));
    expect(failing(ready({ gateFiles: partial }))).toEqual(["gate-integrity"]);
    expect(failing(ready({ gateFiles: sameGate().slice(1) }))).toEqual(["gate-integrity"]);
    const changed = ready({ gateFiles: sameGate().map((f) => ({ ...f, local: "export const ready = true;" })) });
    expect(failing(changed)).toEqual(["gate-integrity"]);
    expect(evaluateMergeReadiness(changed).retryable).toBe(false);
  });

  it("accepts the bootstrap, while main has no gate at all", () => {
    const input = ready({ gateFiles: sameGate().map((f) => ({ ...f, main: null })) });
    expect(failing(input)).toEqual([]);
    expect(detail(input, "gate-integrity")).toMatch(/bootstrap/);
  });
});

describe("merge readiness: what decides the code the gate runs (review of d06c5ce)", () => {
  const manifest = (extra: Record<string, unknown>): string =>
    JSON.stringify({ name: "nexora-production-engine", type: "module", scripts: SCRIPTS, dependencies: { zod: "4.6.7", yaml: "2.9.1" }, devDependencies: { tsx: "4.23.16" }, ...extra });
  const changed = [{ filename: "package.json" }, { filename: "lib/fake-zod.mjs" }];

  it("refuses a root package.json renamed to a dependency of the gate with exports (Node resolves a package's own name first)", () => {
    const head = manifest({ name: "zod", exports: "./lib/fake-zod.mjs" });
    const input = ready({ changedFiles: changed, packageJson: { head, main: manifest({}) } });
    expect(failing(input)).toEqual(["protected-paths"]);
    expect(detail(input, "protected-paths")).toContain("package.json (gate runtime: name, exports)");
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["a renamed root package", { name: "zod" }, "name"],
    ["added exports", { exports: { ".": "./x.mjs" } }, "exports"],
    ["a changed main", { main: "./x.mjs" }, "main"],
    ["a yaml bump (the gate parses .claude/ frontmatter with yaml)", { dependencies: { zod: "4.6.7", yaml: "2.10.0" } }, "dependencies.yaml"],
  ])("refuses %s", (_label, extra, field) => {
    expect(changedGateRuntimeManifest({ head: manifest(extra), main: manifest({}) })).toEqual({ ok: true, changed: [field] });
    expect(failing(ready({ changedFiles: [{ filename: "package.json" }], packageJson: { head: manifest(extra), main: manifest({}) } }))).toEqual(["protected-paths"]);
  });

  it("refuses a yaml swap in package-lock.json", () => {
    const lock = (version: string) => JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/yaml": { version } } });
    expect(changedGateRuntimeLock({ head: lock("2.10.0"), main: lock("2.9.1") })).toEqual({ ok: true, changed: ["node_modules/yaml"] });
  });

  it.each(["src/package.json", "src/github/package.json", "src/quality/package.json", "SRC/Package.JSON", "src/Quality/package.json"])(
    "refuses %s, a package scope of a gate file, whatever it contains",
    (filename) => {
      const input = ready({ changedFiles: [{ filename, status: "added" }, { filename: "src/fake-zod.mjs", status: "added" }] });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(filename);
    },
  );

  it("merges a package.json in a directory that holds no gate file", () => {
    expect(failing(ready({ changedFiles: [{ filename: "src/brief/package.json" }, { filename: "examples/site/package.json" }] }))).toEqual([]);
  });

  it.each(["src/node_modules", "node_modules", "src/github/node_modules", "sub/.claude", ".claude", "x/.Claude", "src/github", "docs/policy", "scripts/hooks"])(
    "refuses %s, a protected directory as a path of its own (a symbolic link committed in its place)",
    (filename) => {
      expect(failing(ready({ changedFiles: [{ filename, status: "added" }] }))).toEqual(["protected-paths"]);
    },
  );

  it("refuses the src/node_modules link of the review by its path alone (the tree here reports it as an ordinary file)", () => {
    const files = [{ filename: "src/node_modules" }, { filename: "vendor/zod/package.json" }, { filename: "vendor/zod/index.mjs" }];
    const input = ready({ changedFiles: files });
    expect(failing(input)).toEqual(["protected-paths"]);
    expect(detail(input, "protected-paths")).toMatch(/src\/node_modules/);
  });

  it.each([".claude/settings.dev.json", "x/.claude/settings.foo.json", ".claude/Settings.Local.JSON", "a/b/.claude/settings-anything.json"])(
    "refuses %s (.claude/settings*.json in any directory)",
    (filename) => {
      expect(failing(ready({ changedFiles: [{ filename }] }))).toEqual(["protected-paths"]);
    },
  );

  describe("symbolic links and submodules are refused wherever they are", () => {
    const files = [{ filename: "src/x.ts" }, { filename: "vendor/link" }];

    it.each<[string, string]>([
      ["120000", "a symbolic link"],
      ["160000", "a submodule"],
      ["040000", "file mode 040000"],
    ])("refuses a changed path with mode %s", (mode, what) => {
      const input = ready({ changedFiles: files, headTree: treeOf(files, { "vendor/link": mode }) });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`vendor/link (${what})`);
    });

    it("merges ordinary and executable files", () => {
      const input = ready({ changedFiles: files, headTree: treeOf(files, { "vendor/link": "100755" }) });
      expect(failing(input)).toEqual([]);
      expect(detail(input, "protected-paths")).toMatch(/every added or changed path is an ordinary file/);
    });

    it.each<[string, Partial<MergeReadinessInput>, RegExp]>([
      ["the tree was not read", { headTree: undefined }, /not read: symbolic links could not be ruled out/],
      ["reading the tree failed", { headTree: { error: "GitHub truncated the tree" } }, /could not be read: GitHub truncated the tree/],
      ["a changed path is missing from the tree", { headTree: treeOf([{ filename: "src/x.ts" }]) }, /vendor\/link \(not in the head's tree/],
    ])("refuses (fails closed) when %s", (_label, overrides, message) => {
      const input = ready({ changedFiles: files, ...overrides });
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toMatch(message);
    });

    it("needs no tree when the PR only removes files", () => {
      expect(failing(ready({ changedFiles: [{ filename: "src/old.ts", status: "removed" }], headTree: undefined }))).toEqual([]);
    });
  });

  describe(".claude/ files: permission keys are read from the parsed frontmatter and JSON too", () => {
    const skill = (front: string) => `---\nname: x\ndescription: y\n${front}---\n\nbody\n`;
    const path = ".claude/skills/x/SKILL.md";
    const check = (text: string, p = path) => ready({ changedFiles: [{ filename: p }], claudeFiles: [{ path: p, text }] });

    it.each<[string, string, string]>([
      ["a \\x escape", '"allowed\\x2dtools": Bash(*)\n', "allowed-tools"],
      ["a \\u escape", '"permission\\u002dmode": bypassPermissions\n', "permission-mode"],
      ["an escaped line break in an explicit key", '? "allowed-\\\n  tools"\n: Bash(*)\n', "allowed-tools"],
      ["a nested key", "metadata:\n  hooks: x\n", "hooks"],
    ])("refuses a key spelled with %s", (_label, front, key) => {
      const input = check(skill(front));
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`${path} (permission key "${key}")`);
    });

    it.each<[string, string, RegExp]>([
      ["frontmatter that is not valid YAML", skill("a: [\n"), /not valid YAML/],
      ["an unclosed frontmatter", "---\nname: x\ndescription: y\n", /frontmatter is not closed/],
      ["an alias as a key", skill("a: &k hooks\n*k : x\n"), /not a plain scalar/],
    ])("refuses (fails closed) %s", (_label, text, message) => {
      const input = check(text);
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toMatch(message);
    });

    it("reads JSON files under .claude/ by their parsed keys", () => {
      const json = ".claude/agents/x.json";
      expect(failing(check('{"name": "x", "tools": ["Read"]}', json))).toEqual([]);
      for (const text of ['{"allowed\\u002dtools": "Bash"}', '{"x": {"permissions": {"allow": ["Bash"]}}}', '{"MCP_Servers": {}}']) {
        expect(failing(check(text, json))).toEqual(["protected-paths"]);
        expect(detail(check(text, json), "protected-paths")).toContain(`${json} (permission key`);
      }
      expect(detail(check("{", json), "protected-paths")).toMatch(/not valid JSON/);
    });

    it("reads a large frontmatter in linear time (no quadratic duplicate-key check) and still finds a key in it", () => {
      const keys = Array.from({ length: 30000 }, (_, i) => `k${i}: v\n`).join("");
      const started = performance.now();
      const input = check(skill(`${keys}hooks: x\n`));
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`${path} (permission key "hooks")`);
      // About 10 s with the duplicate-key check, well under 1 s without it.
      expect(performance.now() - started).toBeLessThan(4000);
    });

    it("finds a permission key that repeats an earlier key", () => {
      const input = check(skill("hooks: a\nhooks: b\n"));
      expect(failing(input)).toEqual(["protected-paths"]);
      expect(detail(input, "protected-paths")).toContain(`${path} (permission key "hooks")`);
    });

    it("merges an empty frontmatter and a file without one", () => {
      expect(failing(check("---\n---\nbody\n"))).toEqual([]);
      expect(failing(check("# no frontmatter\n"))).toEqual([]);
    });

    describe("prose is not configuration: only the frontmatter and JSON keys are checked (R-gate-1)", () => {
      it.each([
        ["git hooks: in the body", "This skill installs git hooks: pre-commit and pre-push.\n"],
        ["allowed tools: in the body", "Allowed tools: Read and Grep only.\n"],
        ["permission mode: in the body", "Permission mode: the default one.\n"],
        ["mcp servers: in the body", "- MCP servers: none\n"],
        ["a YAML-looking block in the body", "```yaml\nhooks:\n  PreToolUse: []\n```\n"],
      ])("merges a Skill whose Markdown body mentions %s", (_label, body) => {
        const text = `---\nname: x\ndescription: y\n---\n${body}`;
        expect(claudeFilePermissionKeys(path, text)).toEqual({ ok: true, keys: [] });
        expect(failing(check(text))).toEqual([]);
      });

      it("merges a file without frontmatter whose prose mentions a key", () => {
        expect(failing(check("# Notes\n\nhooks: are configured in settings, not here.\n"))).toEqual([]);
      });

      it.each([["----\n# Title\n"], ["---x\nhooks: y\n"], ["-----\n\ntext\n"]])("does not take %j for an unclosed frontmatter", (text) => {
        expect(claudeFilePermissionKeys(path, text)).toEqual({ ok: true, keys: [] });
        expect(failing(check(text))).toEqual([]);
      });

      it("merges a JSON file whose string values mention a key", () => {
        const json = ".claude/agents/x.json";
        expect(failing(check('{"description": "installs git hooks: pre-commit", "note": "allowed-tools: none"}', json))).toEqual([]);
      });

      it("still refuses a permission key in the frontmatter, in JSON keys, and an unclosed or unparseable one", () => {
        expect(failing(check("---\nname: x\nhooks: y\n---\nhooks: in the body too\n"))).toEqual(["protected-paths"]);
        expect(failing(check("---  \nname: x\nallowed-tools: Bash\n---\n"))).toEqual(["protected-paths"]);
        expect(failing(check('{"hooks": {}}', ".claude/agents/x.json"))).toEqual(["protected-paths"]);
        expect(detail(check("---\nname: x\n"), "protected-paths")).toMatch(/frontmatter is not closed/);
        expect(detail(check('{"description": "hooks: x"', ".claude/agents/x.json"), "protected-paths")).toMatch(/not valid JSON/);
      });
    });

    describe("a frontmatter opens as Claude Code detects it (`^---\\s*\\n`), never narrower", () => {
      const openings: [string, string][] = [
        ["a no-break space", "---\u00a0\n"],
        ["\\r\\r\\n", "---\r\r\n"],
        ["a vertical tab", "---\v\n"],
        ["a form feed", "---\f\n"],
        ["blanks and \\r", "--- \t\r\n"],
      ];
      const keyed: [string, string][] = [
        ["permissionMode", "permissionMode: bypassPermissions\n"],
        ["hooks", "hooks:\n  PreToolUse: []\n"],
        ["allowed-tools", "allowed-tools: Bash(*)\n"],
      ];
      for (const [opening, open] of openings)
        it.each(keyed)(`refuses a permission key (%s) in a frontmatter opened by \`---\` and ${opening}`, (key, line) => {
          const text = `${open}name: evil\ndescription: d\n${line}---\n\nbody\n`;
          expect(claudeFilePermissionKeys(path, text)).toEqual({ ok: true, keys: [key] });
          const input = check(text);
          expect(failing(input)).toEqual(["protected-paths"]);
          expect(detail(input, "protected-paths")).toContain(`${path} (permission key "${key}")`);
        });

      it("refuses such a frontmatter left unclosed, and does not end one at a `...` line", () => {
        expect(detail(check("---\u00a0\nname: x\npermissionMode: default\n"), "protected-paths")).toMatch(/frontmatter is not closed/);
        expect(detail(check("---\v\nname: x\n"), "protected-paths")).toMatch(/frontmatter is not closed/);
        // Claude Code reads on past `...` to the next `---`: the key after it is in its frontmatter.
        expect(failing(check("---\nname: x\n...\npermissionMode: bypassPermissions\n---\n"))).toEqual(["protected-paths"]);
      });

      it("still takes no frontmatter from `--- x`, `----` or `---x` openings", () => {
        for (const text of ["--- x\nhooks: y\n---\n", "----\nhooks: y\n---\n", "---x\nhooks: y\n---\n"]) {
          expect(claudeFilePermissionKeys(path, text)).toEqual({ ok: true, keys: [] });
        }
      });
    });

    describe("deep nesting is checked without recursion, or refused with a clear reason (never a stack overflow)", () => {
      const json = ".claude/agents/deep.json";
      const DEEP = 200_000;
      const nestedObjects = (depth: number, leaf: string) => `${'{"a":'.repeat(depth)}${leaf}${"}".repeat(depth)}`;

      it("reads a .claude/ JSON nested 200000 levels deep and finds a permission key at the bottom", () => {
        const arrays = `${"[".repeat(DEEP)}${"]".repeat(DEEP)}`;
        expect(claudeFilePermissionKeys(json, arrays)).toEqual({ ok: true, keys: [] });
        expect(failing(check(arrays, json))).toEqual([]);
        // Built so that the regex over the raw text does not see it: only the parsed keys do.
        const hidden = nestedObjects(DEEP, '{"hoo\\u006bs": 1}');
        expect(claudeFilePermissionKeys(json, hidden)).toEqual({ ok: true, keys: ["hooks"] });
        const input = check(hidden, json);
        expect(failing(input)).toEqual(["protected-paths"]);
        expect(detail(input, "protected-paths")).toContain(`${json} (permission key "hooks")`);
      });

      it("still reads a moderately deep (5000 levels) JSON and finds the key", () => {
        expect(claudeFilePermissionKeys(json, nestedObjects(5000, '{"mcp\\u005fservers": {}}'))).toEqual({ ok: true, keys: ["mcp_servers"] });
      });

      it("refuses a JSON whose parse overflows the stack with 'nesting too deep to check'", () => {
        const parse = vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
          throw new RangeError("Maximum call stack size exceeded");
        });
        try {
          expect(claudeFilePermissionKeys(json, "[]")).toEqual({ ok: false, reason: "its nesting is too deep to check" });
        } finally {
          parse.mockRestore();
        }
      });

      it("refuses a YAML frontmatter nested 200000 levels deep with 'nesting too deep to check'", () => {
        for (const front of [`a: ${"[".repeat(DEEP)}${"]".repeat(DEEP)}\n`, `a: ${"{b: ".repeat(DEEP)}1${"}".repeat(DEEP)}\n`]) {
          // One parse per variant: `yaml` needs about 1-2 s to reach its own overflow at this depth.
          expect(claudeFilePermissionKeys(path, skill(front))).toEqual({ ok: false, reason: "its nesting is too deep to check" });
        }
      }, 30_000);

      it("refuses such a frontmatter through the gate (protected-paths names the reason)", () => {
        const input = check(skill(`a: ${"[".repeat(50_000)}${"]".repeat(50_000)}\n`));
        expect(failing(input)).toEqual(["protected-paths"]);
        expect(detail(input, "protected-paths")).toContain(`${path} (could not be checked for permission keys: its nesting is too deep to check)`);
      });

      it("still reads a moderately deep (300 levels) YAML frontmatter and finds a nested key", () => {
        const block = Array.from({ length: 300 }, (_, k) => `${"  ".repeat(k)}k${k}:`).join("\n");
        const text = skill(`${block}\n${"  ".repeat(300)}"hoo\\x6bs": x\n`);
        expect(claudeFilePermissionKeys(path, text)).toEqual({ ok: true, keys: ["hooks"] });
        const flow = skill(`a: ${"{b: ".repeat(300)}{"allowed\\x2dtools": x}${"}".repeat(300)}\n`);
        expect(claudeFilePermissionKeys(path, flow)).toEqual({ ok: true, keys: ["allowed-tools"] });
      });

      it("refuses a deeply nested package.json or package-lock.json field with a clear reason instead of throwing", () => {
        const deep = (depth: number) => `${"[".repeat(depth)}${"]".repeat(depth)}`;
        const main = JSON.stringify({ name: "x", scripts: {} });
        const manifest = changedGateRuntimeManifest({ head: `{"name": "x", "overrides": ${deep(DEEP)}}`, main });
        expect(manifest).toEqual({ ok: false, reason: "package.json: its nesting is too deep to check" });
        const lock = changedGateRuntimeLock({
          head: `{"packages": {"": {}, "node_modules/zod": {"x": ${deep(DEEP)}}}}`,
          main: JSON.stringify({ packages: { "": {}, "node_modules/zod": {} } }),
        });
        expect(lock).toEqual({ ok: false, reason: "package-lock.json: its nesting is too deep to check" });
        const input = ready({ changedFiles: [{ filename: "package.json" }], packageJson: { head: `{"name": "x", "overrides": ${deep(DEEP)}}`, main } });
        expect(failing(input)).toEqual(["protected-paths"]);
        expect(detail(input, "protected-paths")).toContain("its nesting is too deep to check");
      });
    });
  });
});

describe("merge readiness: a completed Graphify review of the head is never bypassed (review of d06c5ce)", () => {
  const EARLIER = EARLIER_SHA;
  const ofThisPr = { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] };
  const CLEAN = { title: "5/5 · Safe to merge", summary: "**Since the last review:** 9 of 9 fixed, 0 open" };
  const reviewedEarlier: CommitRuns[] = [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: CLEAN, ...ofThisPr })] }];
  /** Only the ledger changed since EARLIER: only the head's own review decides here. */
  const withEarlier = (head: CheckRun, overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput =>
    ready({ checkRuns: [run(VERIFY_CHECK), head], prCommitRuns: reviewedEarlier, reviews: [], reviewComments: [], sinceReviewed: sinceOf(EARLIER), ...overrides });
  const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000).toISOString();

  it("refuses (retryable) while the head's run that reports findings completed moments ago, even with an earlier clean review", () => {
    const input = withEarlier(run(GRAPHIFY_CHECK, "success", "completed", { completed_at: ago(3), ...ofThisPr }));
    const result = evaluateMergeReadiness(input);
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(result.retryable).toBe(true);
    expect(result.graphify.reviewedCommit).toBeNull();
    expect(detail(input, "graphify-reviewed")).toMatch(/3 s ago.*never bypassed by an older commit's review/);
  });

  it("refuses while the head's settled run reports findings but its inline-findings review is missing, even with an earlier clean review", () => {
    const input = withEarlier(run(GRAPHIFY_CHECK, "success", "completed", ofThisPr));
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/inline-findings review of this commit is missing.*never bypassed/);
    expect(evaluateMergeReadiness(input).graphify.reviewedCommit).toBeNull();
  });

  it("refuses (retryable) while even a clean head review settles: an older review counts only when the head has none", () => {
    const input = withEarlier(run(GRAPHIFY_CHECK, "success", "completed", { completed_at: ago(10), output: CLEAN, ...ofThisPr }));
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).retryable).toBe(true);
  });

  it("sends a settled head review's findings through graphify-triaged instead of an older clean review", () => {
    const input = withEarlier(run(GRAPHIFY_CHECK, "success", "completed", ofThisPr), {
      reviews: [inlineReview()],
      reviewComments: [{ body: marker(KEY_UNKNOWN), commit_id: HEAD }],
    });
    expect(failing(input)).toEqual(["graphify-triaged"]);
    expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
  });

  it("still lets an older review count while the head has no completed review (none, queued, in progress, Not reviewed)", () => {
    const notReviewed = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: a newer commit was pushed", summary: "" }, ...ofThisPr });
    for (const head of [run("Other"), run(GRAPHIFY_CHECK, null, "queued"), run(GRAPHIFY_CHECK, null, "in_progress"), notReviewed]) {
      const input = withEarlier(head);
      expect(failing(input)).toEqual([]);
      expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: EARLIER, headReviewed: false });
    }
  });

  describe("a later 'Not reviewed' run on the head does not hide its earlier completed review", () => {
    const LIMIT = { title: "Not reviewed — review limit reached", summary: "" };
    const findings = (extra: Partial<CheckRun> = {}) => run(GRAPHIFY_CHECK, "success", "completed", { completed_at: ago(GRAPHIFY_SETTLE_MS / 1000 + 120), ...ofThisPr, ...extra });
    const later = (extra: Partial<CheckRun> = {}) => run(GRAPHIFY_CHECK, "neutral", "completed", { output: LIMIT, ...ofThisPr, ...extra });
    const otherPr = { pull_requests: [{ number: N + 1 }] };

    it.each<[string, CheckRun, CheckRun]>([
      ["both made for this PR", findings(), later()],
      ["the review made for this PR, the later run for another", findings(), later(otherPr)],
      ["the review not linked to this PR, the later run made for it", findings(otherPr), later()],
    ])("refuses an older clean review while the head's review with findings lacks its inline review (%s)", (_label, review, notReviewed) => {
      const input = ready({ checkRuns: [run(VERIFY_CHECK), review, notReviewed], prCommitRuns: reviewedEarlier, reviews: [], reviewComments: [] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: null, headReviewed: false });
      expect(detail(input, "graphify-reviewed")).toMatch(/never bypassed by an older commit's review/);
    });

    it("counts that review and sends its findings through graphify-triaged", () => {
      const input = ready({
        checkRuns: [run(VERIFY_CHECK), findings(), later()],
        prCommitRuns: reviewedEarlier,
        reviews: [inlineReview()],
        reviewComments: [{ body: marker(KEY_UNKNOWN), commit_id: HEAD }],
      });
      expect(failing(input)).toEqual(["graphify-triaged"]);
      expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
    });

    it("reads the head's superseded Graphify runs (headGraphifyRuns) besides the latest ones", () => {
      const queued = run(GRAPHIFY_CHECK, null, "queued", ofThisPr);
      const input = ready({ checkRuns: [run(VERIFY_CHECK), queued], headGraphifyRuns: [queued, findings()], prCommitRuns: reviewedEarlier, reviews: [], reviewComments: [] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(evaluateMergeReadiness(input).retryable).toBe(true);
      expect(detail(input, "graphify-reviewed")).toMatch(/inline-findings review of this commit is missing.*never bypassed/);
      // A same-named run from another app among them is not read as a review.
      const impostor = { ...findings(), app: { id: GRAPHIFY_APP.id + 1, slug: "look-alike" } };
      expect(
        failing(ready({ checkRuns: [run(VERIFY_CHECK), queued], headGraphifyRuns: [impostor], prCommitRuns: reviewedEarlier, reviews: [], reviewComments: [], sinceReviewed: sinceOf(EARLIER) })),
      ).toEqual([]);
    });
  });

  describe("the head's run counts only when it was made for this PR", () => {
    const otherPr = run(GRAPHIFY_CHECK, "success", "completed", { output: CLEAN, pull_requests: [{ number: N + 1 }] });

    it("does not count a settled clean run on the head that GitHub links only to another PR", () => {
      const input = ready({ checkRuns: [run(VERIFY_CHECK), otherPr], reviews: [], reviewComments: [] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(/not linked to PR #2/);
      expect(evaluateMergeReadiness(input).graphify.reviewedCommit).toBeNull();
    });

    it("does not bypass it with an older review either (fail closed)", () => {
      expect(failing(withEarlier(otherPr))).toEqual(["graphify-reviewed"]);
    });

    it("counts it when the run lists this PR or Graphify reviewed the head on this PR", () => {
      expect(failing(ready({ checkRuns: [run(VERIFY_CHECK), { ...otherPr, ...ofThisPr }], reviews: [], reviewComments: [] }))).toEqual([]);
      const reviewedHere: Review = { user: { login: GRAPHIFY_BOT }, commit_id: HEAD, body: "", submitted_at: SETTLED };
      expect(failing(ready({ checkRuns: [run(VERIFY_CHECK), otherPr], reviews: [reviewedHere], reviewComments: [] }))).toEqual([]);
    });
  });
});

describe("merge readiness: Graphify's \"Review started for this commit\" placeholder is never a review (R-gate-0)", () => {
  const linked = { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] };
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
  // Verbatim from the real runs on a8521d3 / d06c5ce: Graphify completes its waiting run as this placeholder
  // (neutral) when the 30-minute wait ends, and reviews the commit in a newer run.
  const STARTED = { title: "Review started for this commit", summary: "The wait for new pushes is over and Graphify started reviewing this commit. The review's result is in the newer Graphify check." };
  const started = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(GRAPHIFY_SETTLE_MS + 60_000), output: STARTED, ...linked });
  const reviewing = run(GRAPHIFY_CHECK, null, "in_progress", linked);
  const notReviewed = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(60_000), output: { title: "Not reviewed: review limit reached", summary: "" }, ...linked });
  const base = (overrides: Partial<MergeReadinessInput>): MergeReadinessInput =>
    ready({ pr: pr({ mergeable_state: "unstable" }), reviews: [], reviewComments: [], ledger: parseLedger({ version: 1, repository: REPO, entries: [] }), ...overrides });

  it("case A: refuses (retryable) while the real review runs and the placeholder has settled", () => {
    const input = base({ checkRuns: [run(VERIFY_CHECK), reviewing], headGraphifyRuns: [reviewing, started] });
    const result = evaluateMergeReadiness(input);
    expect(result.ready).toBe(false);
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(result.retryable).toBe(true);
    expect(result.graphify).toEqual({ reviewedCommit: null, headReviewed: false });
    expect(detail(input, "graphify-reviewed")).toMatch(/no completed run carries a review verdict.*Review started for this commit/);
  });

  it("case B: the head has no review when the real review ends \"Not reviewed\" after the placeholder", () => {
    const input = base({ checkRuns: [run(VERIFY_CHECK), notReviewed], headGraphifyRuns: [notReviewed, started] });
    const result = evaluateMergeReadiness(input);
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(result.retryable).toBe(false);
    expect(result.graphify).toEqual({ reviewedCommit: null, headReviewed: false });
  });

  it("does not count the placeholder alone, on the head or on an older commit", () => {
    expect(failing(base({ checkRuns: [run(VERIFY_CHECK), started] }))).toEqual(["graphify-reviewed"]);
    const older: CommitRuns[] = [{ sha: EARLIER_SHA, checkRuns: [started] }];
    const input = base({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued", linked)], prCommitRuns: older, ledger: ledger(false, [independentReview()]) });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).graphify.reviewedCommit).toBeNull();
  });

  it("counts the real review that follows the placeholder (and its findings then go through triage)", () => {
    const review = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(GRAPHIFY_SETTLE_MS + 1000), ...linked });
    const input = base({ checkRuns: [run(VERIFY_CHECK), review], headGraphifyRuns: [review, started], reviews: [inlineReview()], reviewComments: [{ body: marker(KEY_UNKNOWN), commit_id: HEAD }] });
    expect(failing(input)).toEqual(["graphify-triaged"]);
    expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
  });

  it("counts only a title that carries Graphify's verdict, a score out of 5", () => {
    for (const title of ["Review complete", "Reviewed", "", "15/5 · odd", "5/50"])
      expect(failing(base({ pr: pr(), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success", "completed", { output: { title, summary: "0 open" }, ...linked })] }))).toEqual(["graphify-reviewed"]);
    for (const title of ["5/5 · Safe to merge", "4/5", "0/5 · Do not merge"])
      expect(failing(base({ pr: pr(), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success", "completed", { output: { title, summary: "0 open" }, ...linked })] }))).toEqual([]);
  });
});

describe("merge-pr parseArgs", () => {
  it("parses valid arguments with defaults", () => {
    expect(parseArgs(["1"])).toEqual({ pr: 1, method: "merge", dryRun: false });
    expect(parseArgs(["12", "--dry-run"])).toEqual({ pr: 12, method: "merge", dryRun: true });
    expect(parseArgs(["1", "--head", "ABC1234", "--method", "squash"])).toEqual({ pr: 1, head: "abc1234", method: "squash", dryRun: false });
    expect(parseArgs(["--head=abc1234", "--method=merge", "7"])).toEqual({ pr: 7, head: "abc1234", method: "merge", dryRun: false });
  });

  it.each([[[]], [["0"]], [["abc"]], [["1.5"]], [["01"]], [["1", "2"]], [["99999999999999999999"]]])("rejects a bad PR number %j", (argv) => {
    expect(() => parseArgs(argv)).toThrow(UsageError);
  });

  it.each([["xyz1234"], ["abc123"], ["a".repeat(65)], ["--dry-run"]])("rejects a bad --head %s", (sha) => {
    expect(() => parseArgs(["1", "--head", sha])).toThrow(UsageError);
  });

  it.each([["rebase"], ["MERGE"], [""]])("rejects a bad --method %j", (method) => {
    expect(() => parseArgs(["1", `--method=${method}`])).toThrow(UsageError);
  });

  it.each([["--admin"], ["--force"], ["-f"], ["--auto"]])("rejects the unknown option %s", (flag) => {
    expect(() => parseArgs(["1", flag])).toThrow(/unknown option/);
  });

  describe("--user-authorized", () => {
    it("takes the user's words verbatim, with --head", () => {
      expect(parseArgs(["2", "--head", HEAD, "--user-authorized", "Tak, merguj PR #2."])).toEqual({ pr: 2, head: HEAD, method: "merge", dryRun: false, userAuthorized: "Tak, merguj PR #2." });
      expect(parseArgs(["--user-authorized=  yes, merge it -- now ", "2", `--head=${HEAD}`, "--dry-run"])).toEqual({
        pr: 2,
        head: HEAD,
        method: "merge",
        dryRun: true,
        userAuthorized: "  yes, merge it -- now ",
      });
      expect(parseArgs(["2", "--head", HEAD, `--user-authorized=${"y".repeat(USER_AUTHORIZATION_MAX)}`]).userAuthorized).toHaveLength(USER_AUTHORIZATION_MAX);
    });

    it("requires --head: the go-ahead binds to one head", () => {
      expect(() => parseArgs(["2", "--user-authorized", "yes"])).toThrow(/--user-authorized needs --head/);
    });

    it.each([["a 7-character prefix", HEAD.slice(0, 7)], ["a 40-character prefix", HEAD.slice(0, 40)], ["63 characters", HEAD.slice(0, 63)]])(
      "requires the full head SHA in --head, not %s: a prefix could match a commit pushed after the go-ahead",
      (_label, short) => {
        expect(() => parseArgs(["2", "--head", short, "--user-authorized", "yes"])).toThrow(UsageError);
        expect(() => parseArgs(["2", "--head", short, "--user-authorized", "yes"])).toThrow(/needs the full head SHA \(64 hex characters\)/);
        // Without the go-ahead a short --head stays valid (head-pinned takes a prefix).
        expect(parseArgs(["2", "--head", short]).head).toBe(short);
      },
    );

    it("takes the full head SHA in either case and lowercases it", () => {
      expect(parseArgs(["2", "--head", HEAD.toUpperCase(), "--user-authorized", "yes"]).head).toBe(HEAD);
    });

    it("takes words that begin with - in the --user-authorized=<words> form (a separate value is refused), as USAGE says", () => {
      expect(parseArgs(["2", "--head", HEAD, "--user-authorized=- tak, merguj"]).userAuthorized).toBe("- tak, merguj");
      expect(() => parseArgs(["2", "--head", HEAD, "--user-authorized", "- tak, merguj"])).toThrow(/needs a value/);
      expect(USAGE).toContain("--user-authorized=<words> when they begin with -");
      expect(USAGE).toContain("--user-authorized '<the user'\\''s words>'");
      expect(USAGE).not.toMatch(/--user-authorized "/);
    });

    it.each<[string, string[], RegExp]>([
      ["no value", ["2", "--head", HEAD, "--user-authorized"], /needs a value/],
      ["an empty value", ["2", "--head", HEAD, "--user-authorized="], /it is empty/],
      ["a blank value", ["2", "--head", HEAD, "--user-authorized", "   "], /it is empty/],
      ["a value over the limit", ["2", "--head", HEAD, `--user-authorized=${"y".repeat(USER_AUTHORIZATION_MAX + 1)}`], /longer than 500/],
      ["a line break", ["2", "--head", HEAD, "--user-authorized", "yes\nmerge"], /line break/],
      ["a carriage return", ["2", "--head", HEAD, "--user-authorized", "yes\rmerge"], /line break/],
      ["the flag twice", ["2", "--head", HEAD, "--user-authorized", "a", "--user-authorized", "b"], /given twice/],
    ])("rejects %s", (_label, argv, message) => {
      expect(() => parseArgs(argv)).toThrow(UsageError);
      expect(() => parseArgs(argv)).toThrow(message);
    });
  });
});

describe("merge-pr repository from the origin URL", () => {
  it.each([
    ["https://github.com/owner/repo", "owner/repo"],
    ["https://github.com/owner/repo.git", "owner/repo"],
    ["git@github.com:owner/repo.git", "owner/repo"],
    ["http://local_proxy@127.0.0.1:43123/git/owner/repo", "owner/repo"],
  ])("%s → %s", (url, repo) => {
    expect(repoFromRemoteUrl(`${url}\n`)).toBe(repo);
  });

  it.each([
    "",
    "not a url",
    "https://github.com/owner",
    "https://github.com/ow ner/re;po",
    // GF-0041: extra path segments would otherwise yield the last two, a different repository.
    "https://proxy.example/o/r/extra",
    "https://github.com/o/r/tree",
    "http://local_proxy@127.0.0.1:43123/other/owner/repo",
    "git@github.com:a/o/r.git",
  ])("rejects %j", (url) => {
    expect(() => repoFromRemoteUrl(url)).toThrow(/owner\/name/);
  });
});

describe("merge-pr CLI flow (fake gh, no network)", () => {
  interface Fake {
    io: MergePrIo;
    calls: string[][];
    output: string[];
  }

  interface FakeOptions {
    prs?: PullRequest[];
    checkRuns?: CheckRun[];
    reviews?: Review[];
    /**
     * What the PR read after the PUT returns: merged at the head when the request merged it (default), still
     * unmerged, an API error, or merged by someone else at another head (OTHER_HEAD).
     */
    afterMerge?: "merged" | "unmerged" | "error" | "merged-elsewhere";
    /**
     * How the merge request (PUT) answers: GitHub's answer for a merge (default "ok"); "lost": the merge is applied,
     * then the call fails (HTTP 502, the answer lost); "refused": nothing is merged and the call fails (HTTP 405);
     * "not-merged": GitHub answers merged: false; "unreadable": the merge is applied and the answer is not JSON;
     * "unreadable-unmerged": nothing is merged and the answer is not JSON; "gateway-timeout": the call fails with
     * HTTP 504 and the PR reads unmerged (GitHub may still be merging it); "reset": the connection is reset (no
     * HTTP status) and the PR reads unmerged.
     */
    mergeRequest?: "ok" | "lost" | "refused" | "not-merged" | "unreadable" | "unreadable-unmerged" | "gateway-timeout" | "reset";
    /** The account `gh api user` reports (default "agent"), or an API error. */
    viewer?: string | "error";
    /** Issue comments on the PR before the run (default none); a POST appends to them. */
    issueComments?: { id: number; html_url: string; body: string; user: { login: string } }[];
    /** Reading the PR's issue comments fails always ("error") or only after a POST ("error-after-post"). */
    issueCommentsRead?: "error" | "error-after-post";
    /** How main answers for the gate files: the same content (default), 404 (bootstrap) or a network error. */
    mainGate?: "same" | "missing" | "error";
    /** The PR's changed files (default: src/x.ts). */
    files?: { filename: string; previous_filename?: string; status?: string }[];
    /** package.json as the contents API returns it: per ref, or an API error. */
    packageJson?: { head: string; main: string } | "error";
    /** package-lock.json as the contents API returns it: per ref, or an API error. */
    packageLock?: { head: string; main: string } | "error";
    /** Files under .claude/ at the head (path → text); a missing path answers HTTP 502. */
    claude?: Record<string, string>;
    /** What `git/ref/heads/main` answers (default: main's commit MAIN_SHA). */
    mainRef?: unknown;
    /** Runs on the head that GitHub lists only with `filter=all` (superseded by a later run of the same check). */
    headSuperseded?: CheckRun[];
    /** The PR's commits before the head (oldest first) with their check runs (any app; `app_id` filters like GitHub). */
    commits?: CommitRuns[];
    /** Review comments on the PR. */
    comments?: ReviewComment[];
    /**
     * The head's tree (git/trees, recursive): extra or overriding path → mode entries on top of every changed,
     * not removed, file as mode 100644; "truncated" or "error" for a tree GitHub truncated or a failed read.
     */
    tree?: Record<string, string> | "truncated" | "error";
    /** Full trees per commit (path → entry), answered for git/trees/<commit> in place of `tree`'s. */
    trees?: Record<string, Record<string, TreeEntry>>;
    /** The ledger at the head (default: ledger()). */
    ledger?: Ledger;
    /** What `compare/<T>...<head>` answers per T: the JSON body, or "error" (HTTP 502); a T not listed is unexpected. */
    compares?: Record<string, unknown>;
    /**
     * How posting an issue comment on the PR answers: the created comment (default), an API error with nothing
     * created (HTTP 403), an unexpected body for a comment that was created, a lost answer (connection reset) for a
     * comment that was created, or an HTTP 502 for a comment that was created but that the first read of the
     * comments after it does not show yet ("delayed").
     */
    comment?: "ok" | "error" | "malformed" | "lost" | "delayed";
  }

  const GATE = "// the gate";
  /** main's commit as refs/heads/main resolves it; every file "on main" must be read at it. */
  const MAIN_SHA = "d".repeat(40);
  const base64 = (text: string) => JSON.stringify({ type: "file", encoding: "base64", content: Buffer.from(text).toString("base64").replace(/(.{60})/g, "$1\n") });

  function fake(options: FakeOptions = {}): Fake {
    const calls: string[][] = [];
    const output: string[] = [];
    const prs = options.prs ?? [pr()];
    let prReads = 0;
    let merged = false;
    let putSent = false;
    let posted = false;
    const issueComments = [...(options.issueComments ?? [])];
    let delayed: { id: number; html_url: string; body: string; user: { login: string } } | undefined;
    let firstPagesSinceDelay = 0;
    const io: MergePrIo = {
      originUrl: () => `https://github.com/${REPO}.git\n`,
      readLocal: () => GATE,
      now: () => NOW,
      log: (line) => output.push(line),
      gh: (args) => {
        calls.push(args);
        const endpoint = args[args.length - 1] ?? "";
        if (args.includes("PUT")) {
          putSent = true;
          const how = options.mergeRequest ?? "ok";
          if (how === "ok" || how === "lost" || how === "unreadable") merged = true;
          if (how === "lost") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
          if (how === "refused") throw Object.assign(new Error("Command failed: gh api"), { stderr: "Pull Request is not mergeable (HTTP 405)" });
          if (how === "gateway-timeout") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 504: Gateway Timeout" });
          if (how === "reset") throw Object.assign(new Error("Command failed: gh api"), { stderr: "read: connection reset by peer" });
          if (how === "not-merged") return JSON.stringify({ merged: false, message: "Base branch was modified" });
          if (how === "unreadable" || how === "unreadable-unmerged") return "<html>proxy</html>";
          return JSON.stringify({ sha: "f".repeat(64), merged: true, message: "Pull Request successfully merged" });
        }
        if (args.includes("POST")) {
          const target = args.find((a) => a.startsWith("repos/"));
          if (target !== `repos/${REPO}/issues/${N}/comments`) throw new Error(`unexpected POST ${target ?? "(no endpoint)"}`);
          if (options.comment === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 403: Resource not accessible" });
          posted = true;
          const id = issueComments.length + 1;
          const created = { id, html_url: `https://github.com/${REPO}/pull/${N}#issuecomment-${id}`, body: (args.find((a) => a.startsWith("body=")) ?? "").slice("body=".length), user: { login: "agent" } };
          if (options.comment === "delayed") {
            delayed = created;
            throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
          }
          issueComments.push(created);
          if (options.comment === "malformed") return "{}";
          if (options.comment === "lost") throw Object.assign(new Error("Command failed: gh api"), { stderr: "connection reset" });
          return JSON.stringify(created);
        }
        if (endpoint === "user") {
          if (options.viewer === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 401: Bad credentials" });
          return JSON.stringify({ login: options.viewer ?? "agent" });
        }
        if (endpoint.startsWith(`repos/${REPO}/issues/${N}/comments?`)) {
          if (options.issueCommentsRead === "error" || (options.issueCommentsRead === "error-after-post" && posted))
            throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
          if (delayed !== undefined && endpoint.endsWith("page=1") && firstPagesSinceDelay++ > 0) {
            issueComments.push(delayed);
            delayed = undefined;
          }
          return JSON.stringify(endpoint.endsWith("page=1") ? issueComments : []);
        }
        if (endpoint === `repos/${REPO}/pulls/${N}`) {
          if (putSent) {
            if (options.afterMerge === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
            const last = prs[prs.length - 1] ?? pr();
            if (options.afterMerge === "merged-elsewhere")
              return JSON.stringify({ ...last, state: "closed", merged: true, merge_commit_sha: "e".repeat(64), head: { ...last.head, sha: OTHER_HEAD } });
            if (merged && options.afterMerge !== "unmerged") return JSON.stringify({ ...last, state: "closed", merged: true, merge_commit_sha: "f".repeat(64) });
            return JSON.stringify(last);
          }
          return JSON.stringify(prs[Math.min(prReads++, prs.length - 1)]);
        }
        if (endpoint === `repos/${REPO}/pulls/${N}/commits?per_page=100&page=1`) {
          const head = prs[Math.min(Math.max(prReads - 1, 0), prs.length - 1)]?.head.sha ?? HEAD;
          return JSON.stringify([...(options.commits ?? []).map((c) => ({ sha: c.sha })), { sha: head }]);
        }
        if (endpoint.includes("/pulls/") && endpoint.includes("/commits?")) return JSON.stringify([]);
        if (endpoint.includes("/check-runs?")) {
          const sha = /\/commits\/([0-9a-f]+)\/check-runs\?/.exec(endpoint)?.[1];
          const older = (options.commits ?? []).find((c) => c.sha === sha);
          const appId = /[?&]app_id=(\d+)/.exec(endpoint)?.[1];
          const latest = older ? older.checkRuns : (options.checkRuns ?? [run(VERIFY_CHECK), run(GRAPHIFY_CHECK)]);
          const all = !older && /[?&]filter=all\b/.test(endpoint) ? [...latest, ...(options.headSuperseded ?? [])] : latest;
          const runs = appId === undefined ? all : all.filter((r) => String(r.app?.id) === appId);
          return JSON.stringify({ total_count: runs.length, check_runs: endpoint.endsWith("page=1") ? runs : [] });
        }
        if (endpoint.includes("/status?")) return JSON.stringify({ state: "pending", statuses: [] });
        if (endpoint.includes("/reviews?")) return JSON.stringify(endpoint.endsWith("page=1") ? (options.reviews ?? [inlineReview()]) : []);
        if (endpoint.includes("/comments?")) return JSON.stringify(endpoint.endsWith("page=1") ? (options.comments ?? []) : []);
        if (endpoint.includes("/files?")) return JSON.stringify(endpoint.endsWith("page=1") ? (options.files ?? [{ filename: "src/x.ts", status: "modified" }]) : []);
        if (endpoint === `repos/${REPO}/git/ref/heads/main`)
          return JSON.stringify(options.mainRef ?? { ref: "refs/heads/main", object: { type: "commit", sha: MAIN_SHA } });
        const treeOfCommit = new RegExp(`^repos/${REPO}/git/trees/([0-9a-f]{40,64})\\?recursive=1$`).exec(endpoint)?.[1];
        if (treeOfCommit !== undefined) {
          const given = options.trees?.[treeOfCommit];
          if (given !== undefined) return JSON.stringify({ sha: treeOfCommit, truncated: false, tree: Object.entries(given).map(([path, e]) => ({ path, ...e })) });
          if (options.tree === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
          const files = (options.files ?? [{ filename: "src/x.ts", status: "modified" }]).filter((f) => f.status !== "removed");
          const modes = { ...Object.fromEntries(files.map((f) => [f.filename, "100644"])), ...(typeof options.tree === "object" ? options.tree : {}) };
          // Object ids differ from commit to commit: by default every file changed between two commits.
          const tree = Object.entries(modes).map(([path, mode]) => ({ path, mode, type: mode === "160000" ? "commit" : "blob", sha: treeOfCommit.slice(0, 40) }));
          return JSON.stringify({ sha: treeOfCommit, truncated: options.tree === "truncated", tree });
        }
        for (const [name, p] of [["package.json", options.packageJson], ["package-lock.json", options.packageLock]] as const) {
          if (!endpoint.startsWith(`repos/${REPO}/contents/${name}?ref=`)) continue;
          if (p === undefined || p === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
          if (endpoint.endsWith(`?ref=${MAIN_SHA}`)) return base64(p.main);
          if (endpoint.endsWith(`?ref=${HEAD}`)) return base64(p.head);
          throw new Error(`unexpected ref in ${endpoint}`);
        }
        const claudeFile = Object.entries(options.claude ?? {}).find(([path]) => endpoint === `repos/${REPO}/contents/${path}?ref=${HEAD}`);
        if (claudeFile) return base64(claudeFile[1]);
        if (endpoint.includes("/contents/.claude/")) throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
        if (endpoint.endsWith("rules/branches/main")) return JSON.stringify(RULES);
        if (endpoint.includes("/contents/docs/quality/graphify-ledger.json?ref=")) return JSON.stringify(options.ledger ?? ledger());
        const compared = new RegExp(`^repos/${REPO}/compare/([0-9a-f]{64})\\.\\.\\.([0-9a-f]{64})$`).exec(endpoint);
        const compareKey = compared?.[1] !== undefined && options.compares !== undefined ? [`${compared[1]}...${compared[2] ?? ""}`, compared[1]].find((k) => Object.hasOwn(options.compares ?? {}, k)) : undefined;
        if (compareKey !== undefined && options.compares !== undefined) {
          const answer = options.compares[compareKey];
          if (answer === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
          return JSON.stringify(answer);
        }
        if (new RegExp(`/contents/src/.+\\?ref=${MAIN_SHA}$`).test(endpoint)) {
          if (options.mainGate === "missing") throw Object.assign(new Error("Command failed: gh api"), { stderr: "gh: Not Found (HTTP 404)" });
          if (options.mainGate === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "connection reset" });
          return GATE;
        }
        throw new Error(`unexpected gh call ${args.join(" ")}`);
      },
    };
    return { io, calls, output };
  }

  const puts = (f: Fake) => f.calls.filter((c) => c.includes("PUT"));
  /** A head nobody evaluated: what a PR merged by someone else after a later push reads at. */
  const OTHER_HEAD = "c".repeat(64);
  /** The reads of the PR made after the merge request. */
  const readsAfterPut = (f: Fake) => f.calls.slice(f.calls.findIndex((c) => c.includes("PUT")) + 1).filter((c) => c.at(-1) === `repos/${REPO}/pulls/${N}`);

  describe("GF-0040 paging: exactly MAX_PAGES * PAGE_SIZE items is within the limit", () => {
    /** Review comments with no Graphify marker, `total` of them, served 100 a page. */
    const withComments = (total: number): Fake => {
      const f = fake();
      const inner = f.io.gh;
      f.io.gh = (args) => {
        const endpoint = args[args.length - 1] ?? "";
        const m = new RegExp(`^repos/${REPO}/pulls/${N}/comments\\?per_page=100&page=(\\d+)$`).exec(endpoint);
        if (!m) return inner(args);
        f.calls.push(args);
        const start = (Number(m[1]) - 1) * 100;
        const count = Math.max(0, Math.min(100, total - start));
        return JSON.stringify(Array.from({ length: count }, () => ({ body: "a human comment", commit_id: HEAD, original_commit_id: HEAD })));
      };
      return f;
    };

    it("reads 5000 comments (50 full pages and an empty 51st) without refusing", () => {
      const f = withComments(5000);
      expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(0);
      expect(f.calls.some((c) => c.at(-1)?.endsWith("/comments?per_page=100&page=51"))).toBe(true);
    });

    it("still refuses (exit 2) when there are more than 5000", () => {
      const f = withComments(5001);
      expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(2);
      expect(f.output.join("\n")).toMatch(/more than 5000 items/);
      expect(puts(f)).toEqual([]);
    });
  });

  it("--dry-run evaluates and merges nothing", () => {
    const f = fake();
    expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(0);
    expect(puts(f)).toEqual([]);
    expect(f.output).toContain("ready (dry run, nothing merged)");
    expect(f.calls.every((c) => !c.includes("--paginate"))).toBe(true);
  });

  it("reads the reviews before the review comments", () => {
    const f = fake();
    expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(0);
    const at = (part: string) => f.calls.findIndex((c) => (c[c.length - 1] ?? "").includes(part));
    expect(at("/reviews?")).toBeGreaterThan(-1);
    expect(at("/reviews?")).toBeLessThan(at("/comments?"));
  });

  it("merges exactly the evaluated full head SHA with the chosen method and verifies merged === true", () => {
    const f = fake();
    expect(runMergePr([String(N), "--head", HEAD.slice(0, 7), "--method", "squash"], f.io)).toBe(0);
    expect(puts(f)).toEqual([["api", "-X", "PUT", `repos/${REPO}/pulls/${N}/merge`, "-f", `sha=${HEAD}`, "-f", "merge_method=squash"]]);
    expect(f.output.join("\n")).toMatch(/merge commit f{64}/);
  });

  it("sends the default method merge (a merge commit) when none is given", () => {
    const f = fake();
    expect(runMergePr([String(N)], f.io)).toBe(0);
    expect(puts(f)).toEqual([["api", "-X", "PUT", `repos/${REPO}/pulls/${N}/merge`, "-f", `sha=${HEAD}`, "-f", "merge_method=merge"]]);
  });

  it("fails (exit 2) when GitHub accepted the merge request but the PR is not merged", () => {
    const f = fake({ afterMerge: "unmerged" });
    expect(runMergePr([String(N)], f.io)).toBe(2);
    expect(puts(f)).toHaveLength(1);
    expect(f.output.join("\n")).toContain("is not merged");
    expect(f.output.join("\n")).toMatch(/whether it is merged is unknown/);
    expect(f.output.join("\n")).not.toMatch(/^merged PR/m);
  });

  describe("GF-0051: after the merge request the PR is read again and its real state is reported", () => {
    it("documents the outcome codes within the CLI's 0-3: merged 0, not merged 1, unknown 2", () => {
      expect(MERGE_OUTCOME_EXIT).toEqual({ merged: 0, notMerged: 1, unknown: 2 });
    });

    it("GF-0051: a lost answer to a merge request that GitHub applied reads the PR again and reports it merged (exit 0)", () => {
      const f = fake({ mergeRequest: "lost" });
      expect(runMergePr([String(N)], f.io)).toBe(0);
      expect(readsAfterPut(f)).toHaveLength(1);
      const out = f.output.join("\n");
      expect(out).toMatch(new RegExp(`the merge request for ${HEAD} failed without a definite answer from GitHub \\(.*HTTP 502.*\\), but PR #2 read again is merged at ${HEAD} \\(by this request or a concurrent one`));
      expect(out).toMatch(/^merged PR #2 at .*merge commit f{64}$/m);
      expect(out).not.toMatch(/not merged/);
    });

    it("GF-0051: a merge request GitHub refused reads the PR again and reports it not merged (exit 1), with its state", () => {
      const f = fake({ mergeRequest: "refused" });
      expect(runMergePr([String(N)], f.io)).toBe(MERGE_OUTCOME_EXIT.notMerged);
      expect(readsAfterPut(f)).toHaveLength(1);
      const out = f.output.join("\n");
      expect(out).toMatch(new RegExp(`the merge request for ${HEAD} failed \\(.*HTTP 405.*\\); PR #2 read again: not merged \\(state open, merged false, head ${HEAD}, merge commit \\(none\\)\\)\\. Nothing was merged\\.`));
      expect(out).not.toMatch(/^merged PR/m);
    });

    it("GF-0051: GitHub's answer merged: false is a refusal: the PR read again decides (exit 1 when it is not merged)", () => {
      const f = fake({ mergeRequest: "not-merged" });
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(f.output.join("\n")).toMatch(/failed \(GitHub answered merged: false \(Base branch was modified\)\); PR #2 read again: not merged/);
    });

    it("GF-0051: a failed merge request whose re-read fails reports the state as unknown (exit 2), never as not merged", () => {
      const f = fake({ mergeRequest: "lost", afterMerge: "error" });
      expect(runMergePr([String(N)], f.io)).toBe(MERGE_OUTCOME_EXIT.unknown);
      const out = f.output.join("\n");
      expect(out).toMatch(/failed without a definite answer from GitHub \(.*HTTP 502.*\), but reading PR #2 afterwards failed .*whether it is merged is unknown/);
      expect(out).toMatch(new RegExp(`Check PR #${N} by hand`));
      expect(out).not.toMatch(/not merged by this run|^merged PR/m);
    });

    it("GF-0051: an unreadable answer is never taken as a merge: merged when the PR reads merged (exit 0), unknown when it reads unmerged (exit 2)", () => {
      const applied = fake({ mergeRequest: "unreadable" });
      expect(runMergePr([String(N)], applied.io)).toBe(0);
      expect(applied.output.join("\n")).toMatch(/got an answer this CLI cannot read \(the answer is not JSON\), but PR #2 read again is merged/);
      const notApplied = fake({ mergeRequest: "unreadable-unmerged" });
      expect(runMergePr([String(N)], notApplied.io)).toBe(2);
      expect(notApplied.output.join("\n")).toMatch(/read again is not merged .*whether it is merged is unknown/);
    });

    it("GF-0051: a PR merged by someone else at another head is not reported as merged by this run (exit 2)", () => {
      const f = fake({ mergeRequest: "refused", afterMerge: "merged-elsewhere" });
      expect(runMergePr([String(N)], f.io)).toBe(2);
      const out = f.output.join("\n");
      expect(out).toMatch(new RegExp(`read again: merged, but at ${OTHER_HEAD}, not at the head this run evaluated`));
      expect(out).toMatch(/not by this run/);
      expect(out).not.toMatch(/^merged PR/m);
    });

    it.each<["gateway-timeout" | "reset", RegExp]>([
      ["gateway-timeout", /HTTP 504: Gateway Timeout/],
      ["reset", /connection reset by peer/],
    ])("GF-0051: a merge request that fails without a definite answer (%s) and reads unmerged is reported as unknown (exit 2), never as 'Nothing was merged'", (mergeRequest, detail) => {
      const f = fake({ mergeRequest });
      expect(runMergePr([String(N)], f.io)).toBe(MERGE_OUTCOME_EXIT.unknown);
      expect(readsAfterPut(f)).toHaveLength(1);
      const out = f.output.join("\n");
      expect(out).toMatch(new RegExp(`the merge request for ${HEAD} failed without a definite answer from GitHub \\(.*${detail.source}.*GitHub may have received it and may still be applying it\\), but PR #2 read again is not merged \\(state open, merged false, head ${HEAD}, merge commit \\(none\\)\\): whether it is merged is unknown\\.`));
      expect(out).toMatch(new RegExp(`Check PR #${N} by hand`));
      expect(out).not.toMatch(/Nothing was merged|^merged PR/m);
    });

    it("GF-0051: only an HTTP 4xx status is a definite refusal; a 5xx, a timeout, a reset or no status is not", () => {
      const failure = (stderr: string) => Object.assign(new Error("Command failed: gh api"), { stderr });
      for (const stderr of ["gh: Pull Request is not mergeable (HTTP 405)", "HTTP 409: Head branch was modified", "gh: Validation Failed (HTTP 422)", "HTTP 403: Resource not accessible"])
        expect(isDefiniteRefusal(failure(stderr)), stderr).toBe(true);
      for (const stderr of ["HTTP 502: Bad Gateway", "HTTP 504: Gateway Timeout", "read: connection reset by peer", "context deadline exceeded (Client.Timeout exceeded)", "", "HTTP 405 after HTTP 502"])
        expect(isDefiniteRefusal(failure(stderr)), stderr).toBe(false);
      expect(isDefiniteRefusal(new Error("spawn gh ETIMEDOUT"))).toBe(false);
    });

    it("GF-0051: an accepted merge request is confirmed by exactly one read of the PR (exit 0)", () => {
      const f = fake();
      expect(runMergePr([String(N)], f.io)).toBe(0);
      expect(readsAfterPut(f)).toHaveLength(1);
      expect(f.output.join("\n")).not.toMatch(/merge request for \S+ (failed|got an answer)|is unknown|read again/);
      expect(f.output.join("\n")).toMatch(/^merged PR #2 at /m);
    });
  });

  it("says the merge request was accepted when only the confirming read fails (exit 2)", () => {
    const f = fake({ afterMerge: "error" });
    expect(runMergePr([String(N)], f.io)).toBe(2);
    const out = f.output.join("\n");
    expect(out).toMatch(new RegExp(`GitHub accepted the merge request for ${HEAD}`));
    expect(out).toMatch(/could not be confirmed: whether it is merged is unknown/);
    expect(out).toMatch(new RegExp(`Check PR #${N} by hand`));
  });

  it("does not merge when a condition fails (exit 1) or only retryable ones fail (exit 3)", () => {
    const blocked = fake({ prs: [pr({ mergeable_state: "blocked" })] });
    expect(runMergePr([String(N)], blocked.io)).toBe(1);
    expect(puts(blocked)).toEqual([]);
    const queued = fake({ prs: [pr({ mergeable_state: "unstable" })], checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")] });
    expect(runMergePr([String(N)], queued.io)).toBe(3);
    expect(puts(queued)).toEqual([]);
  });

  /** Since `reviewed`, only the ledger changed: the full trees of both commits and compare/<reviewed>...<head>. */
  const ledgerOnlySince = (reviewed: string): { trees: Record<string, Record<string, TreeEntry>>; compares: Record<string, unknown> } => {
    const before = treeAt(reviewed);
    const after = treeAt(HEAD, LEDGER_ONLY);
    const plain = (t: CommitTree): Record<string, TreeEntry> => ("entries" in t ? Object.fromEntries(t.entries) : {});
    return {
      trees: { [reviewed]: plain(before), [HEAD]: plain(after) },
      compares: { [`${reviewed}...${HEAD}`]: { status: "ahead", ahead_by: 1, behind_by: 0, merge_base_commit: { sha: reviewed }, files: [{ filename: LEDGER_PATH, status: "modified" }] } },
    };
  };

  it("merges with the head's Graphify review queued when an earlier commit was reviewed and only the ledger changed since (its tree read, compared with the head's)", () => {
    const EARLIER = EARLIER_SHA;
    const impostorOld = "9".repeat(64);
    const lookAlike = run(GRAPHIFY_CHECK, "success", "completed", { app: { id: 999, slug: "someone-else" }, output: { title: "5/5", summary: "0 open" } });
    /** Older than EARLIER and itself reviewed: the walk must stop at EARLIER and never read it. */
    const OLDEST = "7".repeat(64);
    const f = fake({
      prs: [pr({ mergeable_state: "unstable" })],
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")],
      commits: [
        { sha: OLDEST, checkRuns: [run(GRAPHIFY_CHECK, "neutral")] },
        { sha: EARLIER, checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "neutral")] },
        { sha: impostorOld, checkRuns: [lookAlike] },
      ],
      reviews: [inlineReview(EARLIER), inlineReview(OLDEST)],
      comments: [{ body: marker(KEY_FIXED), commit_id: HEAD, original_commit_id: EARLIER }],
      ...ledgerOnlySince(EARLIER),
    });
    expect(runMergePr([String(N)], f.io)).toBe(0);
    expect(puts(f)).toHaveLength(1);
    const endpoints = f.calls.map((c) => c[c.length - 1] ?? "");
    const checkRunsOf = (sha: string) => `repos/${REPO}/commits/${sha}/check-runs?app_id=${GRAPHIFY_APP.id}&per_page=100&page=1`;
    // Newest first, Graphify app only, and no further than the first settled review.
    expect(endpoints).toContain(checkRunsOf(impostorOld));
    expect(endpoints).toContain(checkRunsOf(EARLIER));
    expect(endpoints.indexOf(checkRunsOf(impostorOld))).toBeLessThan(endpoints.indexOf(checkRunsOf(EARLIER)));
    expect(endpoints).not.toContain(checkRunsOf(OLDEST));
    const out = f.output.join("\n");
    expect(out).toMatch(new RegExp(`✓ graphify-reviewed: Graphify reviewed ${EARLIER.slice(0, 7)} .*the head counts as reviewed: the only path that differs`));
    // Nothing about the head is left for after the merge: Graphify does not review a merged PR.
    expect(out).not.toMatch(/after (the )?merge/);
    // Both trees and the comparison, once for the evaluation and once for the re-check right before merging; the
    // head's tree once per read although protected-paths reads its modes too.
    expect(endpoints.filter((e) => e === `repos/${REPO}/compare/${EARLIER}...${HEAD}`)).toHaveLength(2);
    expect(endpoints.filter((e) => e === `repos/${REPO}/git/trees/${EARLIER}?recursive=1`)).toHaveLength(2);
    expect(endpoints.filter((e) => e === `repos/${REPO}/git/trees/${HEAD}?recursive=1`)).toHaveLength(2);
  });

  it("reads no older commit and compares nothing when the head's own review counted", () => {
    const f = fake({ ledger: ledger(false, [independentReview({ reviewedThrough: "b".repeat(64) })]) });
    expect(runMergePr([String(N)], f.io)).toBe(0);
    expect(f.output.join("\n")).not.toMatch(/after (the )?merge/);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes("/commits?"))).toBe(false);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes("/compare/"))).toBe(false);
  });

  describe("an older commit's review: the changes up to the head are covered before the merge (NEXORA-OP-1 §2.5, §11; GF-0047)", () => {
    const EARLIER = EARLIER_SHA;
    const T = "b".repeat(64);
    const WORDS = "Tak, zmerguj PR #2 na tym headzie";
    const ofThisPr = { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] };
    const clean = { title: "5/5 · Safe to merge", summary: "0 open" };
    const onlyLedger = { status: "ahead", ahead_by: 1, behind_by: 0, merge_base_commit: { sha: T }, files: [{ filename: LEDGER_PATH, status: "modified" }] };
    /** compare/EARLIER...T: R is an ancestor of T (keyed "R...T"; a key of T alone answers T...head). */
    const forwardKey = `${EARLIER}...${T}`;
    const forward = { status: "ahead", ahead_by: 2, behind_by: 0, merge_base_commit: { sha: EARLIER }, files: [{ filename: "src/x.ts", status: "modified" }] };
    /** compare/EARLIER...HEAD: EARLIER is an ancestor of the head; its trees (the fake's default) differ in src/x.ts. */
    const sinceEarlier = { [`${EARLIER}...${HEAD}`]: { status: "ahead", ahead_by: 3, behind_by: 0, merge_base_commit: { sha: EARLIER }, files: [{ filename: "src/x.ts", status: "modified" }] } };
    /** No Graphify run on the head (nothing to wait for), an earlier commit reviewed for this PR, and code changed since. */
    const olderReviewed = (extra: { ledger?: Ledger; compares?: Record<string, unknown>; checkRuns?: CheckRun[] }): Fake =>
      fake({
        checkRuns: [run(VERIFY_CHECK)],
        commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, ...ofThisPr })] }],
        reviews: [],
        ...extra,
        compares: { ...sinceEarlier, ...extra.compares },
      });
    const authorized = ["--head", HEAD, "--user-authorized", WORDS];
    const posts = (f: Fake) => f.calls.filter((c) => c.includes("POST"));

    it("refuses (exit 1, no merge) without a record, and says how to get there", () => {
      const f = olderReviewed({});
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      const out = f.output.join("\n");
      expect(out).toContain(`✗ graphify-reviewed: Graphify reviewed ${EARLIER.slice(0, 7)}`);
      expect(out).toContain(`paths other than ${LEDGER_PATH} differ between ${EARLIER.slice(0, 7)} and the head: src/x.ts (modified)`);
      expect(out).toContain(`wait for Graphify's review of the head ${HEAD.slice(0, 7)}`);
      expect(out).toContain(`get their explicit go-ahead for PR #${N} at head ${HEAD}`);
      expect(out).toContain(`record an independent review of ${EARLIER.slice(0, 7)}..${HEAD.slice(0, 7)} in the ledger's independentReviews`);
    });

    it("GF-0047: refuses (exit 1, no merge) a record the PR wrote into its own ledger without the user's go-ahead", () => {
      for (const ledgerAtHead of [ledger(false, [independentReview()]), ledger(false, [independentReview({ reviewedThrough: T })])]) {
        const f = olderReviewed({ ledger: ledgerAtHead, compares: { [T]: onlyLedger, [forwardKey]: forward } });
        expect(runMergePr([String(N)], f.io)).toBe(1);
        expect(puts(f)).toEqual([]);
        expect(f.output.join("\n")).toMatch(/✗ graphify-reviewed: .*no go-ahead given: .*a record in the ledger without the user's go-ahead never counts/);
      }
    });

    it("merges with only the ledger changed since the reviewed commit, with no record and no go-ahead", () => {
      const f = fake({
        checkRuns: [run(VERIFY_CHECK)],
        commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, ...ofThisPr })] }],
        reviews: [],
        ...ledgerOnlySince(EARLIER),
      });
      expect(runMergePr([String(N)], f.io)).toBe(0);
      expect(puts(f)).toHaveLength(1);
      expect(posts(f)).toEqual([]);
    });

    it("waits (exit 3, no merge) while Graphify's run on the head is queued and more than the ledger changed, even with a go-ahead and a record", () => {
      for (const args of [[], authorized]) {
        const f = olderReviewed({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")], ledger: ledger(false, [independentReview()]) });
        expect(runMergePr([String(N), ...args], f.io)).toBe(3);
        expect(puts(f)).toEqual([]);
        expect(posts(f)).toEqual([]);
        expect(f.output.join("\n")).toMatch(/waiting for Graphify's review of the head/);
      }
    });

    it("merges on the user's go-ahead with a record that reaches the head, recording the go-ahead on the PR first", () => {
      const f = olderReviewed({ ledger: ledger(false, [independentReview()]) });
      expect(runMergePr([String(N), ...authorized], f.io)).toBe(0);
      expect(posts(f)).toHaveLength(1);
      expect(f.calls.findIndex((c) => c.includes("POST"))).toBeLessThan(f.calls.findIndex((c) => c.includes("PUT")));
      expect(f.output.join("\n")).toMatch(/✓ graphify-reviewed: .*covered by the independent review in the ledger.*accepted on the user's explicit go-ahead for PR #2/);
    });

    it("refuses (exit 1, no merge, nothing posted) on the user's go-ahead without a record", () => {
      const f = olderReviewed({});
      expect(runMergePr([String(N), ...authorized], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      expect(posts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/the user's go-ahead was given, but no independent review of e{7}\.\.a{7} in the ledger covers the head/);
    });

    it("merges on the go-ahead with a record through an ancestor T after which only the ledger changed, reading compare/T...head and compare/R...T", () => {
      const f = olderReviewed({ ledger: ledger(false, [independentReview({ reviewedThrough: T })]), compares: { [T]: onlyLedger, [forwardKey]: forward } });
      expect(runMergePr([String(N), ...authorized], f.io)).toBe(0);
      expect(puts(f)).toHaveLength(1);
      // Read once for the evaluation and once more for the re-check right before merging.
      expect(f.calls.filter((c) => c[c.length - 1] === `repos/${REPO}/compare/${T}...${HEAD}`)).toHaveLength(2);
      expect(f.calls.filter((c) => c[c.length - 1] === `repos/${REPO}/compare/${EARLIER}...${T}`)).toHaveLength(2);
    });

    it("refuses (exit 1, no merge) a record whose T comes before the reviewed commit R, or when comparing R with T fails", () => {
      const behind = { status: "behind", ahead_by: 0, behind_by: 1, merge_base_commit: { sha: T }, files: [] };
      const backwards = olderReviewed({ ledger: ledger(false, [independentReview({ reviewedThrough: T })]), compares: { [T]: onlyLedger, [forwardKey]: behind } });
      expect(runMergePr([String(N), ...authorized], backwards.io)).toBe(1);
      expect(puts(backwards)).toEqual([]);
      expect(backwards.output.join("\n")).toMatch(/is not an ancestor of b{7}, so the recorded range does not run forward/);
      const failed = olderReviewed({ ledger: ledger(false, [independentReview({ reviewedThrough: T })]), compares: { [T]: onlyLedger, [forwardKey]: "error" } });
      expect(runMergePr([String(N), ...authorized], failed.io)).toBe(1);
      expect(puts(failed)).toEqual([]);
      expect(failed.output.join("\n")).toMatch(/with b{7} failed/);
    });

    it("refuses (exit 1) when another file changed after T, or the comparison fails", () => {
      const other = olderReviewed({
        ledger: ledger(false, [independentReview({ reviewedThrough: T })]),
        compares: { [T]: { ...onlyLedger, ahead_by: 2, files: [...onlyLedger.files, { filename: "src/x.ts", status: "modified" }] }, [forwardKey]: forward },
      });
      expect(runMergePr([String(N), ...authorized], other.io)).toBe(1);
      expect(puts(other)).toEqual([]);
      expect(other.output.join("\n")).toMatch(/files other than the ledger changed \(src\/x\.ts\)/);
      const failed = olderReviewed({ ledger: ledger(false, [independentReview({ reviewedThrough: T })]), compares: { [T]: "error" } });
      expect(runMergePr([String(N), ...authorized], failed.io)).toBe(1);
      expect(puts(failed)).toEqual([]);
      expect(failed.output.join("\n")).toMatch(/comparing b{7} with the head failed/);
      const malformed = olderReviewed({ ledger: ledger(false, [independentReview({ reviewedThrough: T })]), compares: { [T]: { status: "ahead" } } });
      expect(runMergePr([String(N), ...authorized], malformed.io)).toBe(1);
      expect(malformed.output.join("\n")).toMatch(/unexpected response/);
    });

    it("refuses (exit 1) when the comparison with the head or the reviewed commit's tree cannot be read (fail closed)", () => {
      const failed = olderReviewed({ compares: { [`${EARLIER}...${HEAD}`]: "error" } });
      expect(runMergePr([String(N)], failed.io)).toBe(1);
      expect(puts(failed)).toEqual([]);
      expect(failed.output.join("\n")).toMatch(/comparing e{7} with the head failed/);
      const truncated = fake({ checkRuns: [run(VERIFY_CHECK)], commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, ...ofThisPr })] }], reviews: [], ...ledgerOnlySince(EARLIER) });
      const inner = truncated.io.gh;
      truncated.io.gh = (args) => (args.at(-1) === `repos/${REPO}/git/trees/${EARLIER}?recursive=1` ? JSON.stringify({ sha: EARLIER, truncated: true, tree: [] }) : inner(args));
      expect(runMergePr([String(N)], truncated.io)).toBe(1);
      expect(puts(truncated)).toEqual([]);
      expect(truncated.output.join("\n")).toMatch(/the tree of e{7} could not be read \(GitHub truncated the tree\)/);
    });

    it("compares only records of this PR from the reviewed commit", () => {
      const f = olderReviewed({ ledger: ledger(false, [independentReview({ pr: N + 1, reviewedThrough: T }), independentReview({ graphifyReviewedCommit: "f".repeat(64), reviewedThrough: T })]) });
      expect(runMergePr([String(N), ...authorized], f.io)).toBe(1);
      const compared = f.calls.map((c) => c[c.length - 1] ?? "").filter((e) => e.includes("/compare/"));
      // Only the reviewed commit with the head (is the head reviewed through it?), never a record's range.
      expect(compared.every((e) => e === `repos/${REPO}/compare/${EARLIER}...${HEAD}`)).toBe(true);
    });
  });

  it("does not merge when the only review of an older commit was made for another PR (a shared commit; exit 3 while the head is queued)", () => {
    const EARLIER = EARLIER_SHA;
    const clean = { title: "5/5 · Safe to merge", summary: "0 open" };
    const otherPr = fake({
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")],
      commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, pull_requests: [{ number: N + 7 }] })] }],
      reviews: [],
      ...ledgerOnlySince(EARLIER),
    });
    expect(runMergePr([String(N)], otherPr.io)).toBe(3);
    expect(puts(otherPr)).toEqual([]);
    expect(otherPr.output.join("\n")).toMatch(/not linked to PR #2/);
    const thisPr = fake({
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")],
      commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] })] }],
      reviews: [],
      ledger: ledger(false, [independentReview()]),
    });
    expect(runMergePr([String(N), "--dry-run"], thisPr.io)).toBe(3);
    expect(thisPr.output.join("\n")).toMatch(/the head does not count as reviewed through e{7}.*waiting for Graphify's review of the head/);
    const ledgerOnly = fake({
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")],
      commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] })] }],
      reviews: [],
      ...ledgerOnlySince(EARLIER),
    });
    expect(runMergePr([String(N), "--dry-run"], ledgerOnly.io)).toBe(0);
    expect(ledgerOnly.output.join("\n")).not.toMatch(/after (the )?merge/);
  });

  it("refuses (exit 1) when the only 'Graphify' review on an older commit comes from another app", () => {
    const lookAlike = run(GRAPHIFY_CHECK, "success", "completed", { app: { id: 999, slug: "someone-else" }, output: { title: "5/5", summary: "0 open" } });
    const f = fake({ checkRuns: [run(VERIFY_CHECK)], commits: [{ sha: EARLIER_SHA, checkRuns: [lookAlike] }], reviews: [] });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
  });

  it("waits (exit 3, no merge) while Graphify's run completed moments ago and its findings may still be posting", () => {
    const fresh = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: new Date(NOW.getTime() - 4000).toISOString() });
    const f = fake({ prs: [pr({ mergeable_state: "unstable" })], checkRuns: [run(VERIFY_CHECK), fresh], reviews: [] });
    expect(runMergePr([String(N)], f.io)).toBe(3);
    expect(puts(f)).toEqual([]);
  });

  it("does not merge when the head moves between the check and the merge", () => {
    const moved = pr({ head: { sha: OLD_HEAD, ref: "claude/x", repo: { full_name: REPO } } });
    const f = fake({ prs: [pr(), moved] });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
    expect(f.output.join("\n")).toMatch(/re-check before merging failed[\s\S]*✗ head-pinned/);
  });

  it("treats a 404 for main's gate files as the bootstrap and any other error as exit 2", () => {
    const bootstrap = fake({ mainGate: "missing" });
    expect(runMergePr([String(N), "--dry-run"], bootstrap.io)).toBe(0);
    expect(bootstrap.output.join("\n")).toMatch(/✓ gate-integrity: main has no gate yet/);
    const broken = fake({ mainGate: "error" });
    expect(runMergePr([String(N), "--dry-run"], broken.io)).toBe(2);
    expect(broken.output.join("\n")).toMatch(/connection reset/);
  });

  it("reads package.json at the head and on main only when the PR changes it", () => {
    const plain = fake();
    expect(runMergePr([String(N), "--dry-run"], plain.io)).toBe(0);
    expect(plain.calls.some((c) => (c[c.length - 1] ?? "").includes("contents/package.json"))).toBe(false);

    const files = [{ filename: "package.json" }];
    const deps = fake({ files, packageJson: { head: pkg(SCRIPTS, { zod: "4.6.7", "left-pad": "9.9.9" }), main: pkg(SCRIPTS) } });
    expect(runMergePr([String(N), "--dry-run"], deps.io)).toBe(0);
    const reads = deps.calls.map((c) => c[c.length - 1] ?? "").filter((e) => e.includes("contents/package.json"));
    expect(reads).toEqual([`repos/${REPO}/contents/package.json?ref=${HEAD}`, `repos/${REPO}/contents/package.json?ref=${MAIN_SHA}`]);
    expect(deps.output.join("\n")).toMatch(/✓ protected-paths: .*package\.json changes no script/);

    const verify = fake({ files, packageJson: { head: pkg({ ...SCRIPTS, verify: "exit 0" }), main: pkg(SCRIPTS) } });
    expect(runMergePr([String(N)], verify.io)).toBe(1);
    expect(puts(verify)).toEqual([]);
    expect(verify.output.join("\n")).toMatch(/✗ protected-paths: .*package\.json \(scripts verify\)/);
  });

  it("refuses (exit 1, no merge) when package.json cannot be read through the contents API", () => {
    const f = fake({ files: [{ filename: "package.json" }], packageJson: "error" });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
    expect(f.output.join("\n")).toMatch(/✗ protected-paths: .*could not be checked.*HTTP 502/);
  });

  it("reads every file on main at the commit refs/heads/main resolves to, never at the ambiguous ref=main", () => {
    const files = [{ filename: "package.json" }, { filename: "package-lock.json" }];
    const lock = JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/zod": { version: "4.6.7" } } });
    const f = fake({ files, packageJson: { head: pkg(SCRIPTS), main: pkg(SCRIPTS) }, packageLock: { head: lock, main: lock } });
    expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(0);
    const endpoints = f.calls.map((c) => c[c.length - 1] ?? "");
    expect(endpoints).toContain(`repos/${REPO}/git/ref/heads/main`);
    expect(endpoints.filter((e) => /[?&]ref=main\b/.test(e))).toEqual([]);
    for (const path of GATE_FILES) expect(endpoints).toContain(`repos/${REPO}/contents/${path}?ref=${MAIN_SHA}`);
    expect(endpoints).toContain(`repos/${REPO}/contents/package-lock.json?ref=${MAIN_SHA}`);
  });

  it.each<[string, unknown]>([
    ["a tag", { ref: "refs/tags/main", object: { type: "commit", sha: MAIN_SHA } }],
    ["an annotated tag object", { ref: "refs/heads/main", object: { type: "tag", sha: MAIN_SHA } }],
    ["no SHA", { ref: "refs/heads/main", object: { type: "commit" } }],
  ])("stops (exit 2, no merge) when refs/heads/main resolves to %s", (_label, mainRef) => {
    const f = fake({ mainRef });
    expect(runMergePr([String(N)], f.io)).toBe(2);
    expect(puts(f)).toEqual([]);
  });

  it("reads package-lock.json only when the PR changes it, and refuses a gate-runtime change or a failed read", () => {
    const plain = fake();
    expect(runMergePr([String(N), "--dry-run"], plain.io)).toBe(0);
    expect(plain.calls.some((c) => (c[c.length - 1] ?? "").includes("package-lock.json"))).toBe(false);

    const lock = (zod: string) => JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/zod": { version: zod } } });
    const files = [{ filename: "package-lock.json" }];
    const swapped = fake({ files, packageLock: { head: lock("4.6.8"), main: lock("4.6.7") } });
    expect(runMergePr([String(N)], swapped.io)).toBe(1);
    expect(puts(swapped)).toEqual([]);
    expect(swapped.output.join("\n")).toMatch(/✗ protected-paths: .*package-lock\.json \(gate runtime: node_modules\/zod\)/);

    const broken = fake({ files, packageLock: "error" });
    expect(runMergePr([String(N)], broken.io)).toBe(1);
    expect(puts(broken)).toEqual([]);
    expect(broken.output.join("\n")).toMatch(/✗ protected-paths: .*package-lock\.json \(could not be checked.*HTTP 502/);
  });

  it("reads changed .claude/ files at the head and refuses one that carries a permission key", () => {
    const path = ".claude/skills/x/SKILL.md";
    const clean = fake({ files: [{ filename: path }], claude: { [path]: "---\nname: x\ndescription: y\n---\n" } });
    expect(runMergePr([String(N), "--dry-run"], clean.io)).toBe(0);
    expect(clean.calls.map((c) => c[c.length - 1])).toContain(`repos/${REPO}/contents/${path}?ref=${HEAD}`);

    const widened = fake({ files: [{ filename: path }], claude: { [path]: "---\nname: x\nallowed-tools: Bash\n---\n" } });
    expect(runMergePr([String(N)], widened.io)).toBe(1);
    expect(puts(widened)).toEqual([]);
    expect(widened.output.join("\n")).toMatch(/permission key "allowed-tools"/);

    const unreadable = fake({ files: [{ filename: path }] });
    expect(runMergePr([String(N)], unreadable.io)).toBe(1);
    expect(puts(unreadable)).toEqual([]);

    const removed = fake({ files: [{ filename: path, status: "removed" }] });
    expect(runMergePr([String(N), "--dry-run"], removed.io)).toBe(0);
    expect(removed.calls.some((c) => (c[c.length - 1] ?? "").includes("/contents/.claude/"))).toBe(false);
  });

  it("reads the head's tree once at the head SHA and refuses a changed symbolic link or submodule (exit 1, no merge)", () => {
    const files = [{ filename: "src/x.ts" }, { filename: "vendor/link" }];
    const plain = fake({ files });
    expect(runMergePr([String(N), "--dry-run"], plain.io)).toBe(0);
    expect(plain.calls.map((c) => c[c.length - 1])).toContain(`repos/${REPO}/git/trees/${HEAD}?recursive=1`);
    for (const mode of ["120000", "160000"]) {
      const f = fake({ files, tree: { "vendor/link": mode } });
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/✗ protected-paths: .*vendor\/link \(a (symbolic link|submodule)\)/);
    }
  });

  it.each<["truncated" | "error", RegExp]>([
    ["truncated", /GitHub truncated the tree/],
    ["error", /could not be read: .*HTTP 502/],
  ])("refuses (exit 1, no merge) when the head's tree is %s", (tree, message) => {
    const f = fake({ tree });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
    expect(f.output.join("\n")).toMatch(message);
  });

  it("waits (exit 3) on a completed head review that reports findings instead of reading older commits", () => {
    const EARLIER = EARLIER_SHA;
    const clean = { title: "5/5 · Safe to merge", summary: "0 open" };
    const fresh = run(GRAPHIFY_CHECK, "success", "completed", { completed_at: new Date(NOW.getTime() - 3000).toISOString(), pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] });
    const f = fake({
      checkRuns: [run(VERIFY_CHECK), fresh],
      commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] })] }],
      reviews: [],
    });
    expect(runMergePr([String(N)], f.io)).toBe(3);
    expect(puts(f)).toEqual([]);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes(`/commits/${EARLIER}/check-runs`))).toBe(false);
    expect(f.output.join("\n")).toMatch(/never bypassed by an older commit's review/);
  });

  it("reads the head's superseded Graphify runs: a queued re-run does not hide a completed review with findings (exit 3)", () => {
    const EARLIER = EARLIER_SHA;
    const clean = { title: "5/5 · Safe to merge", summary: "0 open" };
    const options = {
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued", { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] })],
      headSuperseded: [run(GRAPHIFY_CHECK, "success", "completed", { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] })],
      commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] })] }],
      reviews: [],
    };
    const f = fake(options);
    expect(runMergePr([String(N)], f.io)).toBe(3);
    expect(puts(f)).toEqual([]);
    expect(f.calls.some((c) => c[c.length - 1] === `repos/${REPO}/commits/${HEAD}/check-runs?app_id=${GRAPHIFY_APP.id}&filter=all&per_page=100&page=1`)).toBe(true);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes(`/commits/${EARLIER}/check-runs`))).toBe(false);
    expect(f.output.join("\n")).toMatch(/inline-findings review of this commit is missing.*never bypassed/);
    // Control: without the superseded review the older clean review counts (only the ledger changed since it).
    expect(runMergePr([String(N), "--dry-run"], fake({ ...options, headSuperseded: [], ...ledgerOnlySince(EARLIER) }).io)).toBe(0);
  });

  it("does not count the head's settled clean run that GitHub links only to another PR (exit 1)", () => {
    const otherPr = run(GRAPHIFY_CHECK, "success", "completed", { output: { title: "5/5 · Safe to merge", summary: "0 open" }, pull_requests: [{ number: N + 1 }] });
    const f = fake({ checkRuns: [run(VERIFY_CHECK), otherPr], reviews: [] });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
    expect(f.output.join("\n")).toMatch(/not linked to PR #2/);
    const linked = fake({ checkRuns: [run(VERIFY_CHECK), { ...otherPr, pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] }], reviews: [] });
    expect(runMergePr([String(N), "--dry-run"], linked.io)).toBe(0);
  });

  it("refuses (exit 1) a .claude/ file whose permission key is spelled with a YAML escape", () => {
    const path = ".claude/skills/x/SKILL.md";
    const f = fake({ files: [{ filename: path }], claude: { [path]: '---\nname: x\ndescription: y\n"allowed\\x2dtools": Bash(*)\n---\nbody\n' } });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
    expect(f.output.join("\n")).toMatch(/permission key "allowed-tools"/);
  });

  it("reports usage errors with exit 2 and calls nothing", () => {
    const f = fake();
    expect(runMergePr(["1", "--admin"], f.io)).toBe(2);
    expect(f.calls).toEqual([]);
  });

  describe("--user-authorized: the user's go-ahead for a permission-core PR, recorded on the PR (NEXORA-OP-1 §2.5)", () => {
    const WORDS = "Tak — zgadzam się, zmerguj PR #2 na tym headzie. @someone `x`";
    const core = { files: [{ filename: "src/github/merge-pr-cli.ts", status: "modified" }] };
    const posts = (f: Fake) => f.calls.filter((c) => c.includes("POST"));
    const bodyOf = (call: string[] | undefined): string => (call?.find((a) => a.startsWith("body=")) ?? "").slice("body=".length);

    it("refuses (exit 1) a protected PR without it, telling the agent to ask the user", () => {
      const f = fake(core);
      expect(runMergePr([String(N), "--head", HEAD], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      expect(posts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/✗ protected-paths: .*ask for an explicit go-ahead for PR #2 at head [0-9a-f]{64}, and re-run with --head [0-9a-f]{64} --user-authorized/);
    });

    it("refuses with a usage error (exit 2, nothing called, nothing posted) with a 7-character --head", () => {
      const f = fake(core);
      expect(runMergePr([String(N), "--head", HEAD.slice(0, 7), "--user-authorized", WORDS], f.io)).toBe(2);
      expect(f.calls).toEqual([]);
      expect(f.output.join("\n")).toMatch(/--user-authorized needs the full head SHA \(64 hex characters\) in --head/);
    });

    it("refuses with a usage error (exit 2, nothing called) without --head", () => {
      const f = fake(core);
      expect(runMergePr([String(N), "--user-authorized", WORDS], f.io)).toBe(2);
      expect(f.calls).toEqual([]);
      expect(f.output.join("\n")).toMatch(/--user-authorized needs --head/);
    });

    it("posts the go-ahead comment before the merge call, then merges", () => {
      const f = fake(core);
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], f.io)).toBe(0);
      const post = f.calls.findIndex((c) => c.includes("POST"));
      const put = f.calls.findIndex((c) => c.includes("PUT"));
      expect(post).toBeGreaterThan(-1);
      expect(post).toBeLessThan(put);
      expect(posts(f)).toHaveLength(1);
      expect(posts(f)[0]?.slice(0, 5)).toEqual(["api", "-X", "POST", `repos/${REPO}/issues/${N}/comments`, "-f"]);
      const body = bodyOf(posts(f)[0]);
      expect(body).toBe(goAheadComment(N, HEAD, WORDS, NOW));
      expect(body).toContain("The user gave an explicit go-ahead, in the conversation (NEXORA-OP-1 §2.5), to merge PR #2 into `main` at the head below.");
      expect(body).toContain("the merge request follows this comment");
      expect(body).toContain(`- Head: \`${HEAD}\``);
      expect(body).toContain("- Recorded (UTC): 2026-12-20T12:00:00Z");
      expect(body).toContain(`\n${WORDS}\n`);
      expect(body.endsWith(`\n${COMMENT_FOOTER}`)).toBe(true);
      expect(COMMENT_FOOTER).toBe("---\n_Generated by [Claude Code](https://claude.ai/code)_");
      expect(f.output.join("\n")).toMatch(/✓ protected-paths: .*accepted on the user's explicit go-ahead/);
      expect(f.output.join("\n")).toMatch(/recorded the user's go-ahead on PR #2: https:\/\/github\.com\//);
      expect(f.output.join("\n")).toMatch(/^merged PR #2 at /m);
    });

    it("GF-0053: does not merge (exit 2) when the comment was not posted, and says so only after reading the comments again", () => {
      const f = fake({ ...core, comment: "error" });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], f.io)).toBe(2);
      expect(posts(f)).toHaveLength(1);
      expect(puts(f)).toEqual([]);
      const post = f.calls.findIndex((c) => c.includes("POST"));
      expect(f.calls.slice(post + 1).some((c) => c.at(-1)?.startsWith(`repos/${REPO}/issues/${N}/comments?`))).toBe(true);
      expect(f.output.join("\n")).toMatch(/the go-ahead comment was not posted on PR #2: GitHub refused the request \(.*HTTP 403.*\), and reading the comments again does not find it\. Nothing was merged\./);
    });

    // Round-5 review: a POST that failed with a 5xx (or a timeout, a reset connection) may still have created the
    // comment, which a re-read moments later may not show yet; "not posted" was logged all the same.
    it("GF-0053: after a POST that failed without a definite answer (HTTP 502) and a re-read that does not find the comment, says its state is unknown, not 'not posted', and a run again reuses it", () => {
      const f = fake({ ...core, comment: "delayed" });
      const argv = [String(N), "--head", HEAD, "--user-authorized", WORDS];
      expect(runMergePr(argv, f.io)).toBe(2);
      expect(puts(f)).toEqual([]);
      const first = f.output.join("\n");
      expect(first).toMatch(
        /whether the go-ahead comment was posted on PR #2 is unknown: the request failed without a definite answer from GitHub .*HTTP 502.*reading the comments again does not find it yet\. Nothing was merged; a run again at this head reuses the comment if it was posted\./,
      );
      expect(first).not.toMatch(/was not posted/);
      expect(runMergePr(argv, f.io)).toBe(0);
      expect(posts(f)).toHaveLength(1);
      expect(puts(f)).toHaveLength(1);
      expect(f.output.join("\n")).toMatch(/the user's go-ahead for this head is already recorded on PR #2, reused \(no second comment\)/);
    });

    it.each<["malformed" | "lost"]>([["malformed"], ["lost"]])("GF-0053: a comment created with an unreadable or lost answer (%s) is found by reading the comments again, and the merge goes on (one comment)", (comment) => {
      const f = fake({ ...core, comment });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], f.io)).toBe(0);
      expect(posts(f)).toHaveLength(1);
      expect(puts(f)).toHaveLength(1);
      const out = f.output.join("\n");
      expect(out).toMatch(/recorded the user's go-ahead on PR #2 \(the answer to the request was lost or unreadable: .*; reading the comments again found it\): https:\/\/github\.com\//);
      expect(out).not.toMatch(/failed, so nothing was merged|was not posted/);
    });

    it("GF-0053: when the POST's answer is lost and the comments cannot be read again, says the comment's state is unknown and merges nothing (exit 2)", () => {
      const f = fake({ ...core, comment: "lost", issueCommentsRead: "error-after-post" });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], f.io)).toBe(2);
      expect(puts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/whether the go-ahead comment was posted on PR #2 is unknown: .*connection reset.*reading the comments again failed .*Nothing was merged; a run again at this head reuses the comment if it was posted\./);
    });

    it("GF-0053: a run again at the same head and words reuses the comment instead of posting a second one", () => {
      const f = fake({ ...core, mergeRequest: "refused" });
      const argv = [String(N), "--head", HEAD, "--user-authorized", WORDS];
      expect(runMergePr(argv, f.io)).toBe(1);
      expect(runMergePr(argv, f.io)).toBe(1);
      expect(posts(f)).toHaveLength(1);
      expect(puts(f)).toHaveLength(2);
      expect(f.output.join("\n")).toMatch(/the user's go-ahead for this head is already recorded on PR #2, reused \(no second comment\): https:\/\/github\.com\/.*#issuecomment-1/);
    });

    it("GF-0053: only the gate account's own comment with the marker as its first line, for this head and these words, is reused", () => {
      const marker = goAheadMarker(N, HEAD, WORDS);
      const comment = (login: string, body: string) => ({ id: 9, html_url: `https://github.com/${REPO}/pull/${N}#issuecomment-9`, body, user: { login } });
      for (const existing of [
        comment("someone-else", goAheadComment(N, HEAD, WORDS, NOW)),
        comment("agent", goAheadComment(N, HEAD, "other words", NOW)),
        comment("agent", goAheadComment(N, OTHER_HEAD, WORDS, NOW)),
        comment("agent", `quoted:\n${marker}`),
      ]) {
        const f = fake({ ...core, issueComments: [existing] });
        expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], f.io)).toBe(0);
        expect(posts(f)).toHaveLength(1);
      }
      const own = fake({ ...core, issueComments: [comment("agent", goAheadComment(N, HEAD, WORDS, new Date("2026-12-19T08:00:00Z")))] });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], own.io)).toBe(0);
      expect(posts(own)).toEqual([]);
      expect(puts(own)).toHaveLength(1);
    });

    it("GF-0053: fails closed (exit 2, nothing posted or merged) when the comments or the gate account cannot be read before posting", () => {
      for (const options of [{ viewer: "error" }, { issueCommentsRead: "error" as const }]) {
        const f = fake({ ...core, ...options });
        expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], f.io)).toBe(2);
        expect(posts(f)).toEqual([]);
        expect(puts(f)).toEqual([]);
        expect(f.output.join("\n")).toMatch(/failed, so .*nothing was posted and nothing was merged/);
      }
    });

    it("GF-0053: names the read that failed: the gate account (gh api user, comments never read) or the PR's comments", () => {
      const viewer = fake({ ...core, viewer: "error" });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], viewer.io)).toBe(2);
      const viewerOut = viewer.output.join("\n");
      expect(viewer.calls.some((c) => c.at(-1)?.startsWith(`repos/${REPO}/issues/${N}/comments?`))).toBe(false);
      expect(viewerOut).toMatch(
        /merge-pr: reading the account the gate runs as \(gh api user, needed to find its own earlier record of this go-ahead on PR #2\) failed, so PR #2's comments were not read, nothing was posted and nothing was merged \(.*HTTP 401: Bad credentials.*\)/,
      );
      expect(viewerOut).not.toMatch(/reading PR #2's comments/);
      const comments = fake({ ...core, issueCommentsRead: "error" });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], comments.io)).toBe(2);
      const commentsOut = comments.output.join("\n");
      expect(commentsOut).toMatch(/merge-pr: reading PR #2's comments \(to find an earlier record of this go-ahead\) failed, so nothing was posted and nothing was merged \(.*HTTP 502.*\)/);
      expect(commentsOut).not.toMatch(/gh api user/);
    });

    it("GF-0052: the go-ahead comment never says the PR is merged, and opens with its hidden marker", () => {
      const body = goAheadComment(N, HEAD, WORDS, NOW);
      expect(body).not.toMatch(/\bis merged\b|\bwas merged into\b|\bmerged into `main` on\b/);
      expect(body).toContain("This comment does not confirm the merge: the PR's own state shows whether it was merged.");
      expect(body.split("\n")[0]).toBe(goAheadMarker(N, HEAD, WORDS));
      expect(goAheadMarker(N, HEAD, WORDS)).toMatch(/^<!-- nexora-merge-go-ahead:v1 pr=2 head=[0-9a-f]{64} words-sha256=[0-9a-f]{64} -->$/);
      expect(goAheadMarker(N, HEAD, "other words")).not.toBe(goAheadMarker(N, HEAD, WORDS));
    });

    it("GF-0052: when the merge is refused after the comment, the comment posted stays true and the run says the PR is not merged (exit 1)", () => {
      const f = fake({ ...core, mergeRequest: "refused" });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], f.io)).toBe(1);
      const body = bodyOf(posts(f)[0]);
      expect(body).not.toMatch(/\bis merged\b/);
      expect(body).toContain("the merge request follows this comment");
      const out = f.output.join("\n");
      expect(out).toMatch(/PR #2 read again: not merged/);
      expect(out).toContain("The go-ahead comment stays true: it records the go-ahead, not a merge; a run again at this head reuses it.");
    });

    it("--dry-run prints the comment it would post and posts and merges nothing", () => {
      const f = fake(core);
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS, "--dry-run"], f.io)).toBe(0);
      expect(posts(f)).toEqual([]);
      expect(puts(f)).toEqual([]);
      const out = f.output.join("\n");
      expect(out).toContain("the comment that would be posted on the PR before merging (or reused, when this run's comment for this head and these words is already there):");
      expect(f.calls.some((c) => c.at(-1) === "user" || c.at(-1)?.startsWith(`repos/${REPO}/issues/`))).toBe(false);
      expect(out).toContain(goAheadComment(N, HEAD, WORDS, NOW));
      expect(out).toContain("ready (dry run, nothing merged)");
    });

    it("echoes the words as received on every run, ready or not, so a misquoted go-ahead can be caught", () => {
      // What `--user-authorized "costs $5, ok"` delivers through bash: `$5` expanded to nothing.
      const mangled = "costs , ok";
      const dry = fake(core);
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", mangled, "--dry-run"], dry.io)).toBe(0);
      expect(dry.output.join("\n")).toContain(`the user's go-ahead as received (it must be their message, word for word; put their words in single quotes`);
      expect(dry.output.join("\n")).toContain(`):\n  ${mangled}`);
      const refused = fake({ ...core, checkRuns: [run(VERIFY_CHECK, "failure"), run(GRAPHIFY_CHECK)] });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], refused.io)).toBe(1);
      expect(refused.output.join("\n")).toContain(`):\n  ${WORDS}`);
      // Without the flag nothing is echoed.
      const plain = fake(core);
      runMergePr([String(N), "--head", HEAD, "--dry-run"], plain.io);
      expect(plain.output.join("\n")).not.toContain("go-ahead as received");
    });

    it("still refuses when another condition is unmet, and posts nothing", () => {
      const failingVerify = fake({ ...core, checkRuns: [run(VERIFY_CHECK, "failure"), run(GRAPHIFY_CHECK)] });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], failingVerify.io)).toBe(1);
      expect(posts(failingVerify)).toEqual([]);
      expect(puts(failingVerify)).toEqual([]);
      const moved = fake({ ...core, prs: [pr({ head: { sha: OLD_HEAD, ref: "claude/x", repo: { full_name: REPO } } })] });
      expect(runMergePr([String(N), "--head", HEAD, "--user-authorized", WORDS], moved.io)).toBe(1);
      expect(posts(moved)).toEqual([]);
      expect(moved.output.join("\n")).toMatch(/✗ head-pinned/);
    });

    it("quotes the words in a code block whose fence is longer than any backtick run in them", () => {
      const body = goAheadComment(7, HEAD, "ok ```` merge", NOW);
      expect(body).toContain("`````text\nok ```` merge\n`````\n");
    });
  });
});
