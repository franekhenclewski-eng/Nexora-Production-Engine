// The gated merge (NEXORA-OP-1 §2.5): readiness conditions, argument parsing and the CLI flow with a
// fake `gh` (no network).
import { describe, expect, it } from "vitest";
import { parseArgs, repoFromRemoteUrl, runMergePr, UsageError, type MergePrIo } from "../src/github/merge-pr-cli.js";
import {
  CONDITION_IDS,
  GATE_FILES,
  GITHUB_ACTIONS_APP_ID,
  GRAPHIFY_APP,
  GRAPHIFY_BOT,
  GRAPHIFY_CHECK,
  GRAPHIFY_INLINE_REVIEW_MARKER,
  GRAPHIFY_SETTLE_MS,
  PROTECTED_ANYWHERE,
  PROTECTED_PATHS,
  PROTECTED_PACKAGE_SCRIPTS,
  REQUIRED_RULE_TYPES,
  VERIFY_CHECK,
  changedGateRuntimeLock,
  changedGateRuntimeManifest,
  changedProtectedScripts,
  evaluateMergeReadiness,
  foldPath,
  type BranchRule,
  type CheckRun,
  type CommitRuns,
  type GateFile,
  type MergeReadinessInput,
  type PullRequest,
  type Review,
  type ReviewComment,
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

function ledger(withOpen = false): Ledger {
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
  });
}

function ready(overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput {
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
    [{ title: "Review complete", summary: "3 findings" }],
    [{ title: "2/5 · Fix before merging", summary: "" }],
  ])("detects findings from other wordings and then requires the inline-findings review (%#)", (output) => {
    const input = ready({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success", "completed", { output })], reviews: [], reviewComments: [] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(failing({ ...input, reviews: [inlineReview()] })).toEqual([]);
  });

  it("accepts a settled review that reports no findings without an inline-findings review", () => {
    const clean = run(GRAPHIFY_CHECK, "success", "completed", { output: { title: "5/5 · Safe to merge", summary: "**Since the last review:** 9 of 9 fixed, 0 open" } });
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

describe("merge readiness: one settled Graphify review of the PR suffices; the head's may be pending (NEXORA-OP-1 §2.5, §11)", () => {
  const EARLIER = "e".repeat(40);
  const OLDEST = "f".repeat(40);
  const queuedHead = [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")];
  /** GitHub lists the PR in a run whose check suite was pushed with the PR's branch. */
  const ofThisPr = { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] };
  const reviewedEarlier: CommitRuns[] = [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "neutral", "completed", ofThisPr)] }];
  const earlierInput = (overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput =>
    ready({
      checkRuns: queuedHead,
      prCommitRuns: reviewedEarlier,
      reviews: [inlineReview(EARLIER)],
      reviewComments: [{ body: marker(KEY_FIXED), commit_id: HEAD, original_commit_id: EARLIER }],
      ...overrides,
    });

  it("is ready when the head's review is queued but an earlier commit was reviewed and its findings triaged", () => {
    const input = earlierInput();
    const result = evaluateMergeReadiness(input);
    expect(failing(input)).toEqual([]);
    expect(result.ready).toBe(true);
    expect(result.graphify).toEqual({ reviewedCommit: EARLIER, headReviewed: false });
    expect(detail(input, "graphify-reviewed")).toMatch(new RegExp(`Graphify reviewed ${EARLIER.slice(0, 7)} .*review of the head ${HEAD.slice(0, 7)} is pending \\(queued.*triage it after the merge`));
    expect(detail(input, "checks-complete")).toMatch(/Graphify app's run on the head is queued \(not a required check\)/);
  });

  it("is also ready while the head's review is in progress, or completed moments ago", () => {
    expect(failing(earlierInput({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "in_progress")] }))).toEqual([]);
    const fresh = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: new Date(NOW.getTime() - 3000).toISOString() });
    expect(failing(earlierInput({ checkRuns: [run(VERIFY_CHECK), fresh] }))).toEqual([]);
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
    const open = earlierInput({ ledger: ledger(true), reviewComments: [{ body: marker(KEY_OPEN), commit_id: OLDEST }] });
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

    it("counts it when the run lists this PR, or Graphify posted a review of that commit on this PR", () => {
      expect(failing(shared(ofThisPr))).toEqual([]);
      expect(failing(shared({ pull_requests: [{ number: N }] }))).toEqual([]);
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
  "merge-pr": "tsx src/github/merge-pr-cli.ts",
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
      ".claude/settings.json",
      ".claude/settings.local.json",
      "scripts/hooks/",
      "scripts/check-policy.mjs",
      ".github/workflows/ci.yml",
      "src/github/",
      "src/quality/graphify-ledger.ts",
      "tsconfig.json",
      "npm-shrinkwrap.json",
      ".mcp.json",
    ]);
    expect([...PROTECTED_ANYWHERE]).toEqual([".claude/settings.json", ".claude/settings.local.json", ".mcp.json", ".npmrc", ".gitattributes", "node_modules/"]);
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
      const input = ready({ changedFiles: changed, packageJson: { head: pkg(SCRIPTS, { zod: "4.6.7", yaml: "2.10.0", "left-pad": "1.3.0" }), main: pkg(SCRIPTS) } });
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
      ["a yaml bump", { "node_modules/yaml": entry("2.10.0") }],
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
      ["a package named vitest-like with a string bin", { "node_modules/@x/eslint": entry("1.0.0", { bin: "cli.js" }) }, "bin eslint"],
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

  it("lets PR #1, which the user explicitly authorized, change protected paths", () => {
    const input = ready({ pr: pr({ number: 1 }), changedFiles: [{ filename: "src/github/merge-readiness.ts" }] });
    expect(failing(input)).toEqual([]);
    expect(detail(input, "protected-paths")).toMatch(/authorized by the user/);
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
    /** What the PR read after the PUT returns: merged (default), still unmerged, or an API error. */
    afterMerge?: "merged" | "unmerged" | "error";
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
    /** The PR's commits before the head (oldest first) with their check runs (any app; `app_id` filters like GitHub). */
    commits?: CommitRuns[];
    /** Review comments on the PR. */
    comments?: ReviewComment[];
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
    const io: MergePrIo = {
      originUrl: () => `https://github.com/${REPO}.git\n`,
      readLocal: () => GATE,
      now: () => NOW,
      log: (line) => output.push(line),
      gh: (args) => {
        calls.push(args);
        const endpoint = args[args.length - 1] ?? "";
        if (args.includes("PUT")) {
          merged = true;
          return "{}";
        }
        if (endpoint === `repos/${REPO}/pulls/${N}`) {
          if (merged) {
            if (options.afterMerge === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
            if (options.afterMerge === "unmerged") return JSON.stringify(prs[prs.length - 1]);
            return JSON.stringify({ ...prs[prs.length - 1], merged: true, merge_commit_sha: "f".repeat(64) });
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
          const all = older ? older.checkRuns : (options.checkRuns ?? [run(VERIFY_CHECK), run(GRAPHIFY_CHECK)]);
          const runs = appId === undefined ? all : all.filter((r) => String(r.app?.id) === appId);
          return JSON.stringify({ total_count: runs.length, check_runs: endpoint.endsWith("page=1") ? runs : [] });
        }
        if (endpoint.includes("/status?")) return JSON.stringify({ state: "pending", statuses: [] });
        if (endpoint.includes("/reviews?")) return JSON.stringify(endpoint.endsWith("page=1") ? (options.reviews ?? [inlineReview()]) : []);
        if (endpoint.includes("/comments?")) return JSON.stringify(endpoint.endsWith("page=1") ? (options.comments ?? []) : []);
        if (endpoint.includes("/files?")) return JSON.stringify(endpoint.endsWith("page=1") ? (options.files ?? [{ filename: "src/x.ts", status: "modified" }]) : []);
        if (endpoint === `repos/${REPO}/git/ref/heads/main`)
          return JSON.stringify(options.mainRef ?? { ref: "refs/heads/main", object: { type: "commit", sha: MAIN_SHA } });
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
        if (endpoint.includes("/contents/docs/quality/graphify-ledger.json?ref=")) return JSON.stringify(ledger());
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
    expect(f.output.join("\n")).not.toMatch(/^merged PR/m);
  });

  it("says the merge request was accepted when only the confirming read fails (exit 2)", () => {
    const f = fake({ afterMerge: "error" });
    expect(runMergePr([String(N)], f.io)).toBe(2);
    const out = f.output.join("\n");
    expect(out).toMatch(new RegExp(`GitHub accepted the merge request for ${HEAD}`));
    expect(out).toMatch(/could not be confirmed/);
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

  it("merges with the head's Graphify review queued when an earlier commit was reviewed, and reminds to triage the head after the merge", () => {
    const EARLIER = "e".repeat(40);
    const impostorOld = "9".repeat(40);
    const lookAlike = run(GRAPHIFY_CHECK, "success", "completed", { app: { id: 999, slug: "someone-else" }, output: { title: "5/5", summary: "0 open" } });
    const f = fake({
      prs: [pr({ mergeable_state: "unstable" })],
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")],
      commits: [{ sha: EARLIER, checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "neutral")] }, { sha: impostorOld, checkRuns: [lookAlike] }],
      reviews: [inlineReview(EARLIER)],
      comments: [{ body: marker(KEY_FIXED), commit_id: HEAD, original_commit_id: EARLIER }],
    });
    expect(runMergePr([String(N)], f.io)).toBe(0);
    expect(puts(f)).toHaveLength(1);
    const endpoints = f.calls.map((c) => c[c.length - 1] ?? "");
    // Newest first, Graphify app only, and no further than the first settled review.
    expect(endpoints).toContain(`repos/${REPO}/commits/${impostorOld}/check-runs?app_id=${GRAPHIFY_APP.id}&per_page=100&page=1`);
    expect(endpoints).toContain(`repos/${REPO}/commits/${EARLIER}/check-runs?app_id=${GRAPHIFY_APP.id}&per_page=100&page=1`);
    const out = f.output.join("\n");
    expect(out).toMatch(new RegExp(`✓ graphify-reviewed: Graphify reviewed ${EARLIER.slice(0, 7)}`));
    expect(out).toContain(`Graphify review of ${HEAD} pending: triage it after merge (NEXORA-OP-1 §11)`);
  });

  it("prints no post-merge reminder when the head's own review counted, and reads no older commit", () => {
    const f = fake();
    expect(runMergePr([String(N)], f.io)).toBe(0);
    expect(f.output.join("\n")).not.toMatch(/pending: triage it after merge/);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes("/commits?"))).toBe(false);
  });

  it("does not merge when the only review of an older commit was made for another PR (a shared commit; exit 3 while the head is queued)", () => {
    const EARLIER = "e".repeat(40);
    const clean = { title: "5/5 · Safe to merge", summary: "0 open" };
    const otherPr = fake({
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")],
      commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, pull_requests: [{ number: N + 7 }] })] }],
      reviews: [],
    });
    expect(runMergePr([String(N)], otherPr.io)).toBe(3);
    expect(puts(otherPr)).toEqual([]);
    expect(otherPr.output.join("\n")).toMatch(/not linked to PR #2/);
    const thisPr = fake({
      checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")],
      commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, pull_requests: [{ number: N }] })] }],
      reviews: [],
    });
    expect(runMergePr([String(N), "--dry-run"], thisPr.io)).toBe(0);
    expect(thisPr.output.join("\n")).toContain(`Graphify review of ${HEAD} pending: triage it after merge (NEXORA-OP-1 §11)`);
  });

  it("refuses (exit 1) when the only 'Graphify' review on an older commit comes from another app", () => {
    const lookAlike = run(GRAPHIFY_CHECK, "success", "completed", { app: { id: 999, slug: "someone-else" }, output: { title: "5/5", summary: "0 open" } });
    const f = fake({ checkRuns: [run(VERIFY_CHECK)], commits: [{ sha: "e".repeat(40), checkRuns: [lookAlike] }], reviews: [] });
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
    const deps = fake({ files, packageJson: { head: pkg(SCRIPTS, { zod: "4.6.7", yaml: "9.9.9" }), main: pkg(SCRIPTS) } });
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

  it("reports usage errors with exit 2 and calls nothing", () => {
    const f = fake();
    expect(runMergePr(["1", "--admin"], f.io)).toBe(2);
    expect(f.calls).toEqual([]);
  });
});
