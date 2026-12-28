// The gated merge (NEXORA-OP-1 §2.5): readiness conditions, argument parsing and the CLI flow with a
// fake `gh` (no network). Since 2026-12-20 the agent merges every ready PR it opened, permission-core PRs
// included: the protected-paths condition, --user-authorized and the go-ahead comment are gone (tests below
// prove it), and pr-author refuses a PR opened by anyone but the account the gate runs as.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import * as cliModule from "../src/github/merge-pr-cli.js";
import { isDefiniteRefusal, MERGE_OUTCOME_EXIT, parseArgs, repoFromRemoteUrl, runMergePr, USAGE, UsageError, type MergePrIo } from "../src/github/merge-pr-cli.js";
import * as gateModule from "../src/github/merge-readiness.js";
import {
  CONDITION_IDS,
  GATE_FILES,
  GITHUB_ACTIONS_APP_ID,
  GRAPHIFY_APP,
  GRAPHIFY_BOT,
  GRAPHIFY_CHECK,
  GRAPHIFY_INLINE_REVIEW_MARKER,
  GRAPHIFY_SETTLE_MS,
  LEDGER_PATH,
  REQUIRED_RULE_TYPES,
  VERIFY_CHECK,
  evaluateMergeReadiness,
  type BranchRule,
  type CheckRun,
  type CommitRuns,
  type GateFile,
  type MergeReadinessInput,
  type PullRequest,
  type CommitTree,
  type RangeCompare,
  type Review,
  type ReviewComment,
  type SinceReviewed,
  type TreeEntry,
} from "../src/github/merge-readiness.js";
import { parseLedger, parseReviews, recordReview, type Ledger } from "../src/quality/graphify-ledger.js";
import { recordRegistry } from "../src/quality/ledger-registry.js";

const REPO = "owner/repo";
/** The PR under test. */
const N = 2;
/** The account the gate runs as (`gh api user`); the agent opened the PR under test with it. */
const VIEWER = "agent";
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
    user: { login: VIEWER },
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
/** The pull_requests entry GitHub gives a check run that belongs to the PR under test (graphifyRunBelongsTo). */
const ofThisPr = { pull_requests: [{ number: N, base: { repo: { url: `https://api.github.com/repos/${REPO}` } } }] };
/**
 * An independent-review record as the ledger's removed `independentReviews` list held it (until 2026-12-20): the
 * ledger schema now refuses the key, so no record can stand in for Graphify's review of the head (GF-0047).
 */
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
  ({ base: reviewed, head: HEAD, compare: { status: "ahead", ahead_by: 1, behind_by: 0, merge_base_commit: { sha: reviewed }, ...over } }) as RangeCompare;
/** What changed since R: the head's tree is R's with `changes` (by default only the ledger). */
const sinceOf = (reviewed = EARLIER_SHA, changes: Record<string, TreeEntry | null> = LEDGER_ONLY, compare: RangeCompare = aheadOf(reviewed)): SinceReviewed => ({
  compare,
  reviewedTree: treeAt(reviewed),
  headTree: treeAt(HEAD, changes),
});
/** Since R, more than the ledger changed: src/x.ts was modified. */
const CODE_CHANGED: Record<string, TreeEntry | null> = { ...LEDGER_ONLY, src: dir("82"), "src/x.ts": blob("92") };

/**
 * The commits the fixture entries record: those the tests below post a finding on, and a shortened one. The NEXORA-OP-1
 * §11.4 tests at the end of the file post on commits of their own and set `heads` themselves.
 */
const TRIAGED_ON = ["abcdef1", HEAD, OLD_HEAD, EARLIER_SHA, ...["7", "9", "d", "f"].map((c) => c.repeat(64))];

function ledger(withOpen = false): Ledger {
  const base = {
    title: "a finding",
    file: "src/x.ts",
    symbol: null,
    category: "correctness",
    severity: "medium",
    heads: TRIAGED_ON,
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

/** Carried findings (carriedFindingsOfHead): ten distinct finding keys, each posted inline once by Graphify and fixed in the ledger. */
const KEYS = Array.from({ length: 10 }, (_, k) => "f".repeat(63) + k.toString(16));
const postedOn = (commit: string, keys: readonly string[] = KEYS, login = GRAPHIFY_BOT) =>
  keys.map((key) => ({ user: { login }, body: marker(key), commit_id: commit }));
/** When a review completed, minutes before the head's (the head's runs complete at SETTLED): reviews chain in time. */
const minutesBefore = (minutes: number): string => new Date(Date.parse(SETTLED) - minutes * 60_000).toISOString();
/** The PR's first review: 9 bugs and nothing to compare with (no "Since the last review" line). */
const SUMMARY_FIRST = "**Merge confidence: 2/5 · Fix before merging** · High impact\n\n2 P1, 5 P2, 2 P3 bugs";
const carriedLedger = (withOpen = false): Ledger => {
  const l = ledger(withOpen);
  return { ...l, entries: l.entries.map((e) => (e.status === "fixed" ? { ...e, graphifyKeys: [KEY_FIXED, ...KEYS] } : e)) };
};

/**
 * Graphify numbers a PR's reviews: each verdict's summary ends with "… · Review N · last reviewed `<commit>`", the
 * first one's without "Review N" (PR #2: b88500b, then Review 2 to Review 5). numberReviews gives every verdict among
 * the runs listed that line, in order of completion, as Graphify writes it. A summary whose line names a test commit
 * (one repeated character, "aaaaaaa") keeps it: the test numbers it itself; a line copied from PR #2's real
 * summaries (a46cac6, 5fa82a2) is replaced. The same run object listed twice (the latest runs and the superseded
 * ones) gets the same copy.
 */
function numberReviews(entries: readonly { sha: string; runs: readonly CheckRun[] }[]): Map<CheckRun, CheckRun> {
  const seen = new Map<CheckRun, string>();
  for (const { sha, runs } of entries) for (const r of runs) if (r.status === "completed" && gateModule.isGraphifyVerdict(r) && !seen.has(r)) seen.set(r, sha);
  const verdicts = [...seen].sort(([a], [b]) => (Date.parse(a.completed_at ?? "") || 0) - (Date.parse(b.completed_at ?? "") || 0));
  const out = new Map<CheckRun, CheckRun>();
  verdicts.forEach(([r, sha], k) => {
    const original = r.output?.summary ?? "";
    if (/last reviewed `(.)\1+`/.test(original)) return;
    const summary = original
      .split("\n")
      .filter((l) => !/last reviewed `/.test(l))
      .join("\n");
    const line = `${k === 0 ? "" : `Review ${k + 1} · `}last reviewed \`${sha.slice(0, 7)}\``;
    out.set(r, { ...r, output: { title: r.output?.title ?? null, summary: `${summary}\n\n${line}` } });
  });
  return out;
}
/** `summary` with Graphify's numbering line for review `ordinal` of `commit` in place of any it had. */
const withNumber = (summary: string, ordinal: number, commit: string): string =>
  `${summary
    .split("\n")
    .filter((l) => !/last reviewed `/.test(l))
    .join("\n")}\n\n${ordinal === 1 ? "" : `Review ${ordinal} · `}last reviewed \`${commit.slice(0, 7)}\``;
/** A merge-readiness input whose Graphify verdicts carry Graphify's numbering (numberReviews). */
function numbered(input: MergeReadinessInput): MergeReadinessInput {
  const map = numberReviews([
    { sha: HEAD, runs: [...input.checkRuns, ...(input.headGraphifyRuns ?? [])] },
    ...(input.prCommitRuns ?? []).map((c) => ({ sha: c.sha, runs: c.checkRuns })),
  ]);
  const swap = (runs: readonly CheckRun[]): CheckRun[] => runs.map((r) => map.get(r) ?? r);
  return {
    ...input,
    checkRuns: swap(input.checkRuns),
    ...(input.headGraphifyRuns === undefined ? {} : { headGraphifyRuns: swap(input.headGraphifyRuns) }),
    ...(input.prCommitRuns === undefined ? {} : { prCommitRuns: input.prCommitRuns.map((c) => ({ sha: c.sha, checkRuns: swap(c.checkRuns) })) }),
  };
}

/** A ready input. */
function ready(overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput {
  return {
    pr: pr(),
    viewer: VIEWER,
    checkRuns: [run(VERIFY_CHECK), run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success")],
    statuses: [],
    reviews: [inlineReview()],
    reviewComments: [{ body: marker(KEY_FIXED), commit_id: HEAD }],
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
    ["pr-author", { pr: pr({ user: { login: "someone" } }) }],
    ["pr-author", { pr: pr({ user: null }) }],
    ["head-pinned", { expectedHead: "deadbee" }],
    ["gate-integrity", { gateFiles: sameGate().map((f, k) => (k === 0 ? { ...f, local: `${f.local} // weakened` } : f)) }],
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
    expect(triaged?.detail).toContain(`npm run graphify:triage -- <review.json> --head ${HEAD} --update`);
    expect(result.retryable).toBe(false);
    // A finding posted on an older commit (original_commit_id; commit_id may have moved to the head).
    const older: ReviewComment[] = [{ body: marker(KEY_FIXED), commit_id: HEAD }, { body: marker(KEY_UNKNOWN), commit_id: HEAD, original_commit_id: OLD_HEAD }];
    expect(failing(ready({ reviewComments: older }))).toEqual(["graphify-triaged"]);
    expect(detail(ready({ reviewComments: older }), "graphify-triaged")).toContain(`npm run graphify:triage -- <review.json> --head ${OLD_HEAD} --update`);
  });

  it("refuses a Graphify marker without a valid key on the head", () => {
    expect(failing(ready({ reviewComments: [{ body: "<!-- graphify-finding:v1 key=zz -->", commit_id: HEAD }] }))).toEqual(["graphify-triaged"]);
  });

  it.each([
    ["not hexadecimal", "<!-- graphify-finding:v1 key=ZZZZ -->"],
    ["missing", "<!-- graphify-finding:v1 -->"],
    ["not separated from the marker", `<!--graphify-finding:v1key=${KEY_UNKNOWN} -->`],
  ])("refuses a marker whose key is %s next to a resolved finding in the same comment", (_what, unreadable) => {
    const resolved = marker(KEY_FIXED);
    for (const body of [`${resolved}\n\n${unreadable}`, `${unreadable}\n\n${resolved}`]) {
      const input = ready({ reviewComments: [{ body, commit_id: HEAD, html_url: "https://github.com/o/r/pull/2#discussion_r9" }] });
      expect(failing(input)).toEqual(["graphify-triaged"]);
      expect(detail(input, "graphify-triaged")).toContain("markers without a valid key: https://github.com/o/r/pull/2#discussion_r9");
    }
    // Text that only names the marker is not one.
    expect(failing(ready({ reviewComments: [{ body: `The \`graphify-finding:v1\` marker is read here.\n\n${resolved}`, commit_id: HEAD }] }))).toEqual([]);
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
  const reviewedEarlier: CommitRuns[] = [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "neutral", "completed", ofThisPr)] }];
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

  describe("GF-0047: the head counts as reviewed through Graphify's review of R only when the ledger is all that changed since R", () => {
    const [r, h] = [EARLIER.slice(0, 7), HEAD.slice(0, 7)];
    /** The head has no Graphify run (nothing to wait for), and more than the ledger changed since R. */
    const settled = (overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput =>
      earlierInput({ checkRuns: [run(VERIFY_CHECK)], sinceReviewed: sinceOf(EARLIER, CODE_CHANGED), ...overrides });
    const refusal = (input: MergeReadinessInput): string => {
      const result = evaluateMergeReadiness(input);
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(result.ready).toBe(false);
      expect(result.retryable).toBe(false);
      return detail(input, "graphify-reviewed");
    };

    it("refuses (exit 1) when more than the ledger changed since R and Graphify's run on the head is not going: only Graphify's review of the head unlocks the merge", () => {
      const notReviewed = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: review limit reached", summary: "" }, ...ofThisPr });
      for (const input of [settled(), settled({ checkRuns: [run(VERIFY_CHECK), notReviewed] })]) {
        const text = refusal(input);
        expect(text).toContain(`Graphify reviewed ${r}`);
        expect(text).toContain(`paths other than ${LEDGER_PATH} differ between ${r} and the head: src (modified), src/x.ts (modified)`);
        expect(text).toContain("Graphify does not review a merged PR");
        expect(text).not.toMatch(/after the merge|go-ahead|independent review|independentReviews|user-authorized/);
      }
    });

    it("with no Graphify run on the head yet, says to wait for Graphify's review of the head", () => {
      const text = refusal(settled());
      expect(text).toContain(`wait for Graphify's review of the head ${h} (it starts about 30 minutes after the last push)`);
      expect(text).not.toMatch(/push a new commit/);
    });

    it.each([
      ["Not reviewed: review limit reached"],
      ["Not reviewed: a newer commit was pushed"],
    ])("when Graphify's run on the head completed without a review (%s), says a new push gets a new run, not to wait (NEXORA-OP-1 §2.5)", (title) => {
      const completed = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title, summary: "" }, ...ofThisPr });
      for (const input of [settled({ checkRuns: [run(VERIFY_CHECK), completed] }), settled({ headGraphifyRuns: [completed] })]) {
        const text = refusal(input);
        expect(text).toContain(`Graphify's run on the head ${h} completed without a review, and waiting brings none: push a new commit to the PR's branch to get a new Graphify run`);
        expect(text).not.toMatch(/wait for Graphify's review of the head/);
      }
    });

    it("with only the placeholder \"Review started for this commit\" completed on the head, says to wait (the review runs in a newer run), not to push", () => {
      const started = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Review started for this commit", summary: "" }, ...ofThisPr });
      for (const input of [settled({ checkRuns: [run(VERIFY_CHECK), started] }), settled({ headGraphifyRuns: [started] })]) {
        const text = refusal(input);
        expect(text).toContain(`wait for Graphify's review of the head ${h} (its run "Review started for this commit" completed; the review itself runs in a newer Graphify run of the head)`);
        expect(text).not.toMatch(/push a new commit/);
      }
      // A "Not reviewed: …" run beside the placeholder did end without a review: push advice.
      const notReviewed = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: review limit reached", summary: "" }, ...ofThisPr });
      expect(refusal(settled({ headGraphifyRuns: [started, notReviewed] }))).toContain("waiting brings none: push a new commit");
    });

    it("counts the head as reviewed when the ledger is the only path that differs since R", () => {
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
      expect(text).toContain(`paths other than ${LEDGER_PATH} differ between ${r} and the head: `);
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

    it("waits (retryable) while Graphify's run on the head is queued or in progress and more than the ledger changed", () => {
      for (const status of ["queued", "in_progress"]) {
        const input = settled({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, status)] });
        const result = evaluateMergeReadiness(input);
        expect(failing(input)).toEqual(["graphify-reviewed"]);
        expect(result.retryable).toBe(true);
        expect(detail(input, "graphify-reviewed")).toMatch(/the head does not count as reviewed through e{7} \(paths other than .*\): waiting for Graphify's review of the head/);
      }
    });

    it("the head's pinned SHA changes nothing: with more than the ledger changed since R and nothing to wait for, it refuses (exit 1)", () => {
      for (const expectedHead of [undefined, HEAD, HEAD.slice(0, 7)]) expect(refusal(settled({ expectedHead }))).toContain(`wait for Graphify's review of the head ${h}`);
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

describe("merge readiness: a completed Graphify review of the head is never bypassed (review of d06c5ce)", () => {
  const EARLIER = EARLIER_SHA;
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

/**
 * Graphify's real summaries (PR #2), cut to the lines the gate reads and their neighbours: a46cac6 (the final head:
 * nothing new, its code review "reported no issues", no inline-findings review posted), 5fa82a2 (2 new findings,
 * posted inline) and 4b2688a (7 new, with a cleanup suggestion on the findings line).
 */
const SUMMARY_A46 = [
  "**Since the last review:** 1 of 9 fixed, 8 open",
  "",
  "**Merge confidence: 2/5 · Fix before merging** · High impact",
  "",
  "1 P1, 5 P2, 2 P3 bugs",
  "",
  "Fix A PR can invent the independent review that unlocks merging in `src/github/merge-readiness.ts:645` before merging.",
  "",
  "1 of 2 earlier findings resolved · Review 5 · last reviewed `a46cac6`",
].join("\n");
const SUMMARY_5FA = "**Since the last review:** 1 of 8 fixed, 7 open\n\n**Merge confidence: 2/5 · Fix before merging** · High impact\n\n2 P1, 5 P2, 2 P3 bugs\n\n8 not re-checked · Review 4 · last reviewed `5fa82a2`";
/** PR #46's head fcbc074: how Graphify words the findings line of a review with one bug since December 2026. */
const SUMMARY_FCB = "**Since the last review:** 0 of 1 fixed, 1 open\n\n**Merge confidence: 2/5 · Fix before merging** · High impact\n\n1 P1 bug checked against the code\n\n1 not re-checked · Review 6 · last reviewed `fcbc074`";
const SUMMARY_4B2 = "**Since the last review:** 0 of 1 fixed, 1 open\n\n**Merge confidence: 2/5 · Fix before merging** · High impact\n\n2 P1, 4 P2, 2 P3 bugs · 1 cleanup suggestion\n\n0 of 1 earlier findings resolved · Review 2";

describe("graphifyReviewNumber: Graphify's number of a review and the commit it names", () => {
  it("reads PR #2's real lines, the first review's (no number) as 1", () => {
    expect(gateModule.graphifyReviewNumber(run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5", summary: SUMMARY_A46 } }))).toEqual({ ordinal: 5, commit: "a46cac6" });
    expect(gateModule.graphifyReviewNumber(run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5", summary: SUMMARY_5FA } }))).toEqual({ ordinal: 4, commit: "5fa82a2" });
    expect(gateModule.graphifyReviewNumber(run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5", summary: "1 P1 bug\n\nlast reviewed `b88500b`" } }))).toEqual({ ordinal: 1, commit: "b88500b" });
  });

  it("reads none from a summary without the line, with it twice, or naming no commit", () => {
    for (const summary of ["", SUMMARY_4B2, `${SUMMARY_A46}\n${SUMMARY_5FA}`, "Review 3 · last reviewed"])
      expect(gateModule.graphifyReviewNumber(run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5", summary } }))).toBeUndefined();
  });
});

describe("parseGraphifyCounts: the counts of a Graphify review's summary (fail closed)", () => {
  it("reads Graphify's real summaries", () => {
    expect(gateModule.parseGraphifyCounts(SUMMARY_A46)).toEqual({
      ok: true,
      counts: { fixed: 1, previous: 9, open: 8, findings: 8, sinceLine: "**Since the last review:** 1 of 9 fixed, 8 open", findingsLine: "1 P1, 5 P2, 2 P3 bugs" },
    });
    expect(gateModule.parseGraphifyCounts(SUMMARY_5FA)).toMatchObject({ ok: true, counts: { open: 7, findings: 9 } });
    // A cleanup suggestion on the findings line counts as a finding.
    expect(gateModule.parseGraphifyCounts(SUMMARY_4B2)).toMatchObject({ ok: true, counts: { open: 1, findings: 9 } });
    // One bug: Graphify adds that it checked it, which changes no count.
    expect(gateModule.parseGraphifyCounts(SUMMARY_FCB)).toEqual({
      ok: true,
      counts: { fixed: 0, previous: 1, open: 1, findings: 1, sinceLine: "**Since the last review:** 0 of 1 fixed, 1 open", findingsLine: "1 P1 bug checked against the code" },
    });
  });

  it.each([
    ["Since the last review: 0 of 3 fixed, 3 open\n2 P2 bugs", 2],
    ["**Since the last review:** 2 of 3 fixed, 1 open\n1 P1 bug", 1],
    ["**Since the last review:** 0 of 4 fixed, 4 open\n1 P1, 3 P3 bugs", 4],
    ["**Since the last review:** 0 of 2 fixed, 2 open\n1 P2 bug checked against the code · 1 cleanup suggestion", 2],
  ])("reads any subset of priorities (%#)", (summary, findings) => {
    expect(gateModule.parseGraphifyCounts(summary)).toMatchObject({ ok: true, counts: { findings } });
  });

  it.each([
    ["no Since line", "1 P1, 5 P2, 2 P3 bugs", /0 "Since the last review" lines/],
    ["two Since lines", `${SUMMARY_A46}\n**Since the last review:** 0 of 8 fixed, 8 open`, /2 "Since the last review" lines/],
    ["a Since line in another form", "**Since the last review:** 1 of 9 fixed\n1 P1 bug", /is not "Since the last review: X of Y fixed, Z open"/],
    ["counts that do not add up", "**Since the last review:** 1 of 9 fixed, 7 open\n1 P1 bug", /does not add up/],
    ["no findings line", "**Since the last review:** 1 of 9 fixed, 8 open\n\n8 issues found", /0 lines that count findings/],
    ["two findings lines", `${SUMMARY_A46}\n2 P1 bugs`, /2 lines that count findings/],
    ["a findings line in another form", "**Since the last review:** 1 of 9 fixed, 8 open\n1 P1, 5 P2, 2 P3 bugs and more", /is not "N P1, N P2, N P3 bugs"/],
    ["other words behind the bugs", "**Since the last review:** 0 of 1 fixed, 1 open\n1 P1 bug not checked against the code", /is not "N P1, N P2, N P3 bugs"/],
    ["the words of one bug behind several", "**Since the last review:** 0 of 2 fixed, 2 open\n2 P1 bugs checked against the code", /is not "N P1, N P2, N P3 bugs"/],
    ["the words of one bug behind several priorities", "**Since the last review:** 0 of 2 fixed, 2 open\n1 P1, 1 P2 bug checked against the code", /is not "N P1, N P2, N P3 bugs"/],
    ["more words behind the known ones", "**Since the last review:** 0 of 1 fixed, 1 open\n1 P1 bug checked against the code, 2 more to read", /is not "N P1, N P2, N P3 bugs"/],
    ["a priority named twice", "**Since the last review:** 1 of 9 fixed, 8 open\n1 P1, 1 P1 bugs", /names a priority twice/],
    ["no finding counted", "**Since the last review:** 1 of 9 fixed, 8 open\n0 P1 bugs", /counts no finding/],
    ["an empty summary", "", /0 "Since the last review" lines/],
  ])("refuses %s", (_name, summary, reason) => {
    const parsed = gateModule.parseGraphifyCounts(summary);
    expect(parsed.ok).toBe(false);
    expect(parsed.ok ? "" : parsed.detail).toMatch(reason);
  });
});

describe("merge readiness: a head review that reports only findings carried from earlier reviews, all resolved, counts (PR #2's head a46cac6)", () => {
  const EARLIER = EARLIER_SHA;
  const headRun = (summary = SUMMARY_A46, extra: Partial<CheckRun> = {}) =>
    run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5 · Fix before merging · High impact", summary }, ...ofThisPr, ...extra });
  /** A Graphify review of an earlier commit, made for this PR (EARLIER's, an hour before the head's, by default). */
  const earlierRun = (summary = SUMMARY_FIRST, extra: Partial<CheckRun> = {}) =>
    run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5 · Fix before merging", summary }, completed_at: minutesBefore(60), ...ofThisPr, ...extra });
  /** A Graphify review of MID, between EARLIER's and the head's. */
  const midRun = (summary: string, extra: Partial<CheckRun> = {}) => earlierRun(summary, { completed_at: minutesBefore(30), ...extra });
  /** The carried findings were posted inline on EARLIER and resolved in the ledger; no inline review of the head. */
  const carried = (overrides: Partial<MergeReadinessInput> = {}): MergeReadinessInput =>
    numbered(
      ready({
        pr: pr({ mergeable_state: "unstable" }),
        checkRuns: [run(VERIFY_CHECK), headRun()],
        reviews: [inlineReview(EARLIER)],
        reviewComments: postedOn(EARLIER),
        ledger: carriedLedger(),
        prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun()] }],
        ...overrides,
      }),
    );
  /** A commit between EARLIER and the head whose Graphify review reported findings. */
  const MID = "d".repeat(64);

  it("is ready: no finding is new, the findings were posted inline earlier and every one is resolved in the ledger", () => {
    const input = carried();
    expect(failing(input)).toEqual([]);
    const result = evaluateMergeReadiness(input);
    expect(result.ready).toBe(true);
    expect(result.graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
    expect(detail(input, "graphify-reviewed")).toMatch(/the head.*only findings carried from earlier reviews.*1 of 9 fixed, 8 open.*all 8 finding\(s\) carried.*eeeeeee.*graphify-triaged/);
  });

  it("is ready when the one finding carried from a posted review is worded as checked against the code, and refuses when it is new", () => {
    const one = (previous: string) => carried({
      checkRuns: [run(VERIFY_CHECK), headRun(SUMMARY_FCB)],
      prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun(previous)] }],
    });
    expect(failing(one("1 P1 bug checked against the code"))).toEqual([]);
    const fresh = carried({
      checkRuns: [run(VERIFY_CHECK), headRun(SUMMARY_FCB.replace("0 of 1 fixed, 1 open", "1 of 1 fixed, 0 open"))],
      prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun("1 P1 bug checked against the code")] }],
    });
    expect(failing(fresh)).toEqual(["graphify-reviewed"]);
    expect(detail(fresh, "graphify-reviewed")).toMatch(/at least 1 is new/);
  });

  it("refuses when a finding is new: the total exceeds the findings still open (5fa82a2, 4b2688a)", () => {
    for (const [summary, fresh] of [
      [SUMMARY_5FA, 2],
      [SUMMARY_4B2, 8],
    ] as const) {
      const input = carried({ checkRuns: [run(VERIFY_CHECK), headRun(summary)] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: null, headReviewed: false });
      expect(detail(input, "graphify-reviewed")).toMatch(new RegExp(`inline-findings review of this commit is missing.*at least ${fresh} is new.*never bypassed`));
    }
  });

  it("refuses when the counts cannot be read", () => {
    for (const summary of ["", "2 issues found", "**Since the last review:** 1 of 9 fixed, 8 open", "1 P1, 5 P2, 2 P3 bugs"]) {
      const input = carried({ checkRuns: [run(VERIFY_CHECK), headRun(summary)] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(/its counts cannot be read/);
    }
  });

  it("refuses when the first review's findings have no Graphify inline-findings review, or the review the head compares with was not read", () => {
    // An unmarked Graphify review of an earlier commit never stands in for its inline-findings review (by design, fail
    // closed): Graphify submits its investigation review and its "Addressed in" replies while a later run is under way,
    // so such a review would be owned by the earlier verdict and mark findings posted that were never posted.
    const unmarked = ["<!-- graphify-investigation:v1 -->", "", "Addressed in `0fc3106`."].map((body) => [{ ...inlineReview(EARLIER), body }]);
    for (const reviews of [[], [inlineReview(EARLIER, "someone")], ...unmarked]) {
      const input = carried({ reviews });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(/review of eeeeeee .*reports findings, no inline-findings review of eeeeeee belongs to it and its counts cannot be read/);
    }
    // An inline-findings review of a commit that is not among the PR's commits read does not count: the review the
    // head compares with ("1 of 9 fixed") is then not among those read.
    const elsewhere = carried({ prCommitRuns: [] });
    expect(failing(elsewhere)).toEqual(["graphify-reviewed"]);
    expect(detail(elsewhere, "graphify-reviewed")).toMatch(/review of a+ compares with a review of 9 finding\(s\), while the review read before it is none/);
  });

  it("refuses findings carried from an earlier review whose inline-findings review never arrived (never posted or triaged)", () => {
    // EARLIER: 1 finding posted inline, resolved. MID: 3 NEW findings, its inline-findings review never posted.
    // The head carries all 4: "0 of 4 fixed, 4 open". The 3 from MID are in no ledger entry.
    const mid = midRun("**Since the last review:** 0 of 1 fixed, 1 open\n\n1 P1, 3 P2 bugs");
    const input = carried({
      checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 0 of 4 fixed, 4 open\n\n**Merge confidence: 2/5 · Fix before merging**\n\n1 P1, 3 P2 bugs")],
      prCommitRuns: [
        { sha: MID, checkRuns: [mid] },
        { sha: EARLIER, checkRuns: [earlierRun("**Merge confidence: 2/5**\n\n1 P1 bug")] },
      ],
    });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: null, headReviewed: false });
    expect(detail(input, "graphify-reviewed")).toMatch(/review of ddddddd .*reported at least 3 new finding\(s\) and no inline-findings review of ddddddd belongs to it, so they were never posted or triaged/);
    // Control: with MID's inline-findings review (its findings posted, and triaged), the head counts.
    const posted = carried({ ...input, reviews: [inlineReview(EARLIER), inlineReview(MID)] });
    expect(failing(posted)).toEqual([]);
    expect(detail(posted, "graphify-reviewed")).toMatch(/inline-findings reviews of ddddddd, eeeeeee/);
  });

  it("refuses unposted findings even when fewer are open than were posted earlier (no count bound closes it)", () => {
    // EARLIER posted 3 findings, all fixed; MID adds 2 unposted ones; the head: "0 of 2 fixed, 2 open".
    const input = carried({
      checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 0 of 2 fixed, 2 open\n\n1 P1, 1 P2 bugs")],
      prCommitRuns: [
        { sha: MID, checkRuns: [midRun("**Since the last review:** 3 of 3 fixed, 0 open\n\n2 P2 bugs")] },
        { sha: EARLIER, checkRuns: [earlierRun("3 P2 bugs")] },
      ],
    });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/review of ddddddd .*at least 2 new finding\(s\)/);
  });

  it("counts a chain of reviews that only carry findings back to a posted one", () => {
    // EARLIER posted; MID (no inline review) and the head only carry findings: nothing new since EARLIER.
    const input = carried({
      checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 0 of 8 fixed, 8 open\n\n1 P1, 5 P2, 2 P3 bugs")],
      prCommitRuns: [
        { sha: MID, checkRuns: [midRun(SUMMARY_A46)] },
        { sha: EARLIER, checkRuns: [earlierRun()] },
      ],
    });
    expect(failing(input)).toEqual([]);
    expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
  });

  it("refuses when an earlier review without its inline findings cannot be read, or completed after the head's review", () => {
    const unreadable = carried({ prCommitRuns: [{ sha: MID, checkRuns: [midRun("2 issues found")] }, { sha: EARLIER, checkRuns: [earlierRun()] }] });
    expect(failing(unreadable)).toEqual(["graphify-reviewed"]);
    expect(detail(unreadable, "graphify-reviewed")).toMatch(/review of ddddddd .*reports findings, no inline-findings review of ddddddd belongs to it and its counts cannot be read/);
    // MID was re-reviewed after the head (it compares with the head's 8 bugs) and is still settling: that review is
    // Graphify's newest, so the head's is not, and waiting does not change that.
    const settling = carried({
      prCommitRuns: [
        { sha: MID, checkRuns: [midRun("**Since the last review:** 0 of 8 fixed, 8 open\n\n1 P1, 5 P2, 2 P3 bugs", { completed_at: new Date(NOW.getTime() - 10_000).toISOString() })] },
        { sha: EARLIER, checkRuns: [earlierRun()] },
      ],
    });
    expect(failing(settling)).toEqual(["graphify-reviewed"]);
    expect(detail(settling, "graphify-reviewed")).toMatch(/the head's review is not Graphify's newest review of the PR \(review 3\)/);
    expect(evaluateMergeReadiness(settling).retryable).toBe(false);
  });

  it("refuses, retryable, while an earlier commit's Graphify run is queued or in progress (its findings may come later)", () => {
    for (const status of ["queued", "in_progress"]) {
      const input = carried({ prCommitRuns: [{ sha: MID, checkRuns: [run(GRAPHIFY_CHECK, null, status, ofThisPr)] }, { sha: EARLIER, checkRuns: [earlierRun()] }] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(new RegExp(`review of ddddddd has not settled \\(a Graphify run is still ${status}`));
      expect(evaluateMergeReadiness(input).retryable).toBe(true);
    }
    // Control: once that run ended without a review ("Not reviewed: a newer commit was pushed"), nothing is pending.
    const ended = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: a newer commit was pushed", summary: "" }, ...ofThisPr });
    expect(failing(carried({ prCommitRuns: [{ sha: MID, checkRuns: [ended] }, { sha: EARLIER, checkRuns: [earlierRun()] }] }))).toEqual([]);
  });

  it("refuses when more findings are still open than distinct findings were posted on the PR's earlier commits", () => {
    // SUMMARY_A46: 8 open. Posted: 7 distinct keys, or 9 comments that repeat one key, or 10 keys posted on the head only,
    // or 10 keys in comments of which only 2 are Graphify's (8 more copied from the ledger by another account).
    for (const reviewComments of [
      postedOn(EARLIER, KEYS.slice(0, 7)),
      postedOn(EARLIER, Array<string>(9).fill(KEYS[0] ?? "")),
      postedOn(HEAD),
      [...postedOn(EARLIER, KEYS.slice(0, 2)), ...postedOn(EARLIER, KEYS.slice(2), "someone")],
    ]) {
      const input = carried({ reviewComments });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: null, headReviewed: false });
      expect(detail(input, "graphify-reviewed")).toMatch(/Graphify posted only \d distinct finding\(s\) on the PR's earlier commits and in earlier reviews of the head, fewer than the 8 still open, so at least \d cannot be shown to have been posted and triaged/);
    }
    // Control: exactly as many distinct keys posted as are open.
    expect(failing(carried({ reviewComments: postedOn(EARLIER, KEYS.slice(0, 8)) }))).toEqual([]);
  });

  it("reports a refusal that waiting cannot clear before a pending earlier review (exit 1, not 3)", () => {
    // MID's run is queued; OLDER (before EARLIER) reported 2 new findings that were never posted.
    const OLDER = "9".repeat(64);
    const input = carried({
      checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 0 of 2 fixed, 2 open\n\n2 P1 bugs")],
      prCommitRuns: [
        { sha: MID, checkRuns: [run(GRAPHIFY_CHECK, null, "queued", ofThisPr)] },
        { sha: EARLIER, checkRuns: [earlierRun("**Since the last review:** 0 of 0 fixed, 0 open\n\n2 P1 bugs")] },
        { sha: OLDER, checkRuns: [earlierRun("**Merge confidence: 5/5**", { output: { title: "5/5 · Safe to merge", summary: "No findings" }, completed_at: minutesBefore(90) })] },
      ],
      reviews: [inlineReview(OLDER)],
    });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/review of eeeeeee .*reported at least 2 new finding\(s\) and no inline-findings review of eeeeeee belongs to it/);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
  });

  it("refuses, retryable, while an earlier commit shows only Graphify's \"Review started for this commit\" placeholder", () => {
    const placeholder = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Review started for this commit", summary: "" }, ...ofThisPr });
    const input = carried({ prCommitRuns: [{ sha: MID, checkRuns: [placeholder] }, { sha: EARLIER, checkRuns: [earlierRun()] }] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/review of ddddddd has not settled \(its newest Graphify run is "Review started for this commit"\)/);
    expect(evaluateMergeReadiness(input).retryable).toBe(true);
  });

  it("does not hold the merge on a placeholder that a run without a verdict followed (failed, cancelled, a limit): waiting changes nothing", () => {
    const placeholder = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Review started for this commit", summary: "" }, completed_at: minutesBefore(40), ...ofThisPr });
    for (const [conclusion, title] of [
      ["failure", "Review failed"],
      ["cancelled", "Cancelled"],
      ["neutral", "Review limit reached"],
    ] as const) {
      const ended = run(GRAPHIFY_CHECK, conclusion, "completed", { output: { title, summary: "" }, completed_at: minutesBefore(35), ...ofThisPr });
      const input = carried({ prCommitRuns: [{ sha: MID, checkRuns: [placeholder, ended] }, { sha: EARLIER, checkRuns: [earlierRun()] }] });
      expect(failing(input)).toEqual([]);
      expect(evaluateMergeReadiness(input).ready).toBe(true);
    }
  });

  it("refuses, retryable, while a re-run is queued, in progress or only started beside a settled, posted review of an earlier commit", () => {
    for (const extra of [
      run(GRAPHIFY_CHECK, null, "queued", ofThisPr),
      run(GRAPHIFY_CHECK, null, "in_progress", ofThisPr),
      run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Review started for this commit", summary: "" }, completed_at: minutesBefore(5), ...ofThisPr }),
    ]) {
      const input = carried({ prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun(), extra] }] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(/review of eeeeeee has not settled \((a Graphify run is still (queued|in_progress)|its newest Graphify run is "Review started for this commit")\)/);
      expect(evaluateMergeReadiness(input).retryable).toBe(true);
    }
  });

  it("ties each inline-findings review to the verdict it posts: a later re-run's new findings are not posted by an earlier review's inline findings", () => {
    // EARLIER's first review (9 bugs) was posted inline a minute later; its re-run reported 1 more (10 of 9 open: 1 new)
    // and that one was never posted. The head carries 8 of the 10.
    const first = earlierRun(SUMMARY_FIRST);
    const rerun = earlierRun("**Since the last review:** 0 of 9 fixed, 9 open\n\n1 P1, 6 P2, 3 P3 bugs", { completed_at: minutesBefore(40) });
    const firstPosted = { ...inlineReview(EARLIER), submitted_at: minutesBefore(59) };
    const input = carried({
      checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 2 of 10 fixed, 8 open\n\n1 P1, 5 P2, 2 P3 bugs")],
      prCommitRuns: [{ sha: EARLIER, checkRuns: [first, rerun] }],
      reviews: [firstPosted],
    });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/review of eeeeeee .*0 of 9 fixed, 9 open.*reported at least 1 new finding\(s\) and no inline-findings review of eeeeeee belongs to it/);
    // An inline-findings review submitted before every verdict belongs to none of them.
    const early = carried({ reviews: [{ ...inlineReview(EARLIER), submitted_at: minutesBefore(61) }] });
    expect(failing(early)).toEqual(["graphify-reviewed"]);
    expect(detail(early, "graphify-reviewed")).toMatch(/no inline-findings review of eeeeeee belongs to it/);
    // Control: the re-run's own inline-findings review, submitted after it completed, posts its findings.
    const both = carried({ ...input, reviews: [firstPosted, { ...inlineReview(EARLIER), submitted_at: minutesBefore(39) }] });
    expect(failing(both)).toEqual([]);
  });

  it("checks every Graphify verdict run of a commit, not only the newest (an older one reported new findings that were never posted)", () => {
    // The head's first review reported 2 new findings without an inline-findings review; a re-run then carried them.
    const first = headRun("**Since the last review:** 1 of 9 fixed, 8 open\n\n1 P1, 6 P2, 3 P3 bugs", { completed_at: minutesBefore(10) });
    const rerun = headRun("**Since the last review:** 0 of 10 fixed, 10 open\n\n1 P1, 6 P2, 3 P3 bugs");
    const input = carried({ checkRuns: [run(VERIFY_CHECK), rerun], headGraphifyRuns: [first, rerun] });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/review of a+ .*reported at least 2 new finding\(s\) and no inline-findings review of a+ belongs to it/);
  });

  it("refuses when a Graphify review of an earlier commit was not made for this PR or did not conclude success or neutral", () => {
    const unlinked = carried({ prCommitRuns: [{ sha: MID, checkRuns: [midRun(SUMMARY_A46, { pull_requests: [] })] }, { sha: EARLIER, checkRuns: [earlierRun()] }] });
    expect(failing(unlinked)).toEqual(["graphify-reviewed"]);
    expect(detail(unlinked, "graphify-reviewed")).toMatch(/review of ddddddd .*is not linked to PR #2/);
    const failed = carried({
      prCommitRuns: [{ sha: MID, checkRuns: [midRun("**Since the last review:** 9 of 9 fixed, 0 open\n\n2 P1 bugs", { conclusion: "failure" })] }, { sha: EARLIER, checkRuns: [earlierRun()] }],
    });
    expect(failing(failed)).toEqual(["graphify-reviewed"]);
    expect(detail(failed, "graphify-reviewed")).toMatch(/review of ddddddd .*concluded failure, so its findings may never have been posted/);
  });

  it("refuses when the reviews do not chain: the review one compares with is not among those read (a force-push)", () => {
    // The head compares with a review of 9 bugs; the only earlier review read reports 3.
    const lost = carried({ prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun("3 P2 bugs")] }], reviewComments: postedOn(EARLIER) });
    expect(failing(lost)).toEqual(["graphify-reviewed"]);
    expect(detail(lost, "graphify-reviewed")).toMatch(/review of a+ compares with a review of 9 finding\(s\), while the review read before it \(of eeeeeee\) reports 3/);
    // The first review read already compares with one (Y 8): an earlier review is missing.
    const first = carried({ prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun(SUMMARY_5FA)] }] });
    expect(failing(first)).toEqual(["graphify-reviewed"]);
    expect(detail(first, "graphify-reviewed")).toMatch(/review of eeeeeee compares with a review of 8 finding\(s\), while the review read before it is none/);
  });

  it("refuses when Graphify's review numbers have a gap, even when the counts happen to chain (a force-pushed review)", () => {
    // EARLIER: Review 1 (9 bugs). A commit force-pushed away had Review 2 ("1 of 9 fixed, 8 open", 9 bugs: 1 new,
    // never posted). The head, Review 3, compares with its 9 bugs: "0 of 9 fixed, 9 open". The counts chain
    // (EARLIER 9 -> head Y 9) and 10 keys were posted, but review 2 is missing.
    const head = headRun("**Since the last review:** 0 of 9 fixed, 9 open\n\n2 P1, 5 P2, 2 P3 bugs\n\nReview 3 · last reviewed `aaaaaaa`");
    const lost = carried({ checkRuns: [run(VERIFY_CHECK), head] });
    expect(failing(lost)).toEqual(["graphify-reviewed"]);
    expect(detail(lost, "graphify-reviewed")).toMatch(/numbered 1, 3, not 1 to 2: review 2 is not among the PR's commits read \(a force-push, or another PR\)/);
    // Control: the same head numbered 2 counts.
    const kept = carried({ checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 0 of 9 fixed, 9 open\n\n2 P1, 5 P2, 2 P3 bugs\n\nReview 2 · last reviewed `aaaaaaa`")] });
    expect(failing(kept)).toEqual([]);
  });

  it("refuses a review number that is missing, counted twice, names another commit, or is not the head's", () => {
    const twice = carried({ checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 1 of 9 fixed, 8 open\n\n1 P1, 5 P2, 2 P3 bugs\n\nlast reviewed `aaaaaaa`")] });
    expect(detail(twice, "graphify-reviewed")).toMatch(/numbered 1, 1: review 1 is counted twice/);
    const other = carried({ checkRuns: [run(VERIFY_CHECK), headRun("**Since the last review:** 1 of 9 fixed, 8 open\n\n1 P1, 5 P2, 2 P3 bugs\n\nReview 2 · last reviewed `eeeeeee`")] });
    expect(detail(other, "graphify-reviewed")).toMatch(/review on aaaaaaa says it reviewed eeeeeee, another commit/);
    const unreadable = carried({ prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun(`${SUMMARY_FIRST}\n\nReview 1 · last reviewed \`zzzzzzz\``)] }] });
    expect(detail(unreadable, "graphify-reviewed")).toMatch(/review of eeeeeee .*has no readable "Review N · last reviewed `<commit>`" line/);
    // EARLIER re-reviewed after the head (Review 3, carrying all 8): the head's review is not the newest.
    const newer = carried({
      prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun(), earlierRun(`**Since the last review:** 1 of 9 fixed, 8 open\n\n1 P1, 5 P2, 2 P3 bugs\n\nReview 3 · last reviewed \`eeeeeee\``, { completed_at: minutesBefore(-5) })] }],
    });
    expect(failing(newer)).toEqual(["graphify-reviewed"]);
    expect(detail(newer, "graphify-reviewed")).toMatch(/the head's review is not Graphify's newest review of the PR \(review 3\)/);
    for (const input of [twice, other, unreadable]) expect(failing(input)).toEqual(["graphify-reviewed"]);
    // A longer SHA that shares the head's first 7 characters names another commit; the head's SHA in upper case counts.
    const headLine = (named: string): MergeReadinessInput => {
      const input = carried();
      const summary = withNumber(SUMMARY_A46, 2, HEAD).replace("`aaaaaaa`", `\`${named}\``);
      return { ...input, checkRuns: input.checkRuns.map((r) => (r.name === GRAPHIFY_CHECK ? { ...r, output: { title: r.output?.title ?? null, summary } } : r)) };
    };
    expect(failing(headLine("aaaaaaa1"))).toEqual(["graphify-reviewed"]);
    expect(detail(headLine("aaaaaaa1"), "graphify-reviewed")).toMatch(/review on aaaaaaa says it reviewed aaaaaaa, another commit/);
    expect(failing(headLine(HEAD.slice(0, 12).toUpperCase()))).toEqual([]);
  });

  it("refuses, retryable, while a re-run of the head's own review is queued, in progress or only started", () => {
    for (const extra of [
      run(GRAPHIFY_CHECK, null, "queued", { ...ofThisPr, id: 902 }),
      run(GRAPHIFY_CHECK, null, "in_progress", { ...ofThisPr, id: 903 }),
      run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Review started for this commit", summary: "" }, completed_at: new Date(NOW.getTime() - 1000).toISOString(), ...ofThisPr, id: 904 }),
    ]) {
      const verdict = headRun(SUMMARY_A46, { id: 901 });
      const input = carried({ checkRuns: [run(VERIFY_CHECK), verdict], headGraphifyRuns: [verdict, extra] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(/review of a+ has not settled \((a Graphify re-run of the head is still (queued|in_progress)|its newest Graphify run is "Review started for this commit")\)/);
      expect(evaluateMergeReadiness(input).retryable).toBe(true);
    }
  });

  it("waits (retryable) while a re-run follows a head review whose new findings were not posted (queued, in progress or only started)", () => {
    for (const extra of [
      run(GRAPHIFY_CHECK, null, "queued", { ...ofThisPr, id: 912 }),
      run(GRAPHIFY_CHECK, null, "in_progress", { ...ofThisPr, id: 913 }),
      run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Review started for this commit", summary: "" }, completed_at: new Date(NOW.getTime() - 1000).toISOString(), ...ofThisPr, id: 914 }),
    ]) {
      const verdict = headRun(SUMMARY_5FA, { id: 911 });
      const input = carried({ checkRuns: [run(VERIFY_CHECK), verdict], headGraphifyRuns: [verdict, extra] });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(/at least 2 is new/);
      expect(evaluateMergeReadiness(input).retryable).toBe(true);
    }
    // Control: with no re-run, waiting changes nothing (exit 1).
    expect(evaluateMergeReadiness(carried({ checkRuns: [run(VERIFY_CHECK), headRun(SUMMARY_5FA)] })).retryable).toBe(false);
  });

  it("counts a re-review of the head that only carries what an earlier review of the head posted inline, also on a single-commit PR", () => {
    // Review 1 of the head reported 9 findings and posted them inline (review 77); `@graphify review` brought Review 2
    // of the same head: "0 of 9 fixed, 9 open", nothing new, so no inline-findings review of its own.
    const first = headRun(withNumber(SUMMARY_FIRST, 1, HEAD), { id: 701, completed_at: minutesBefore(60) });
    const again = headRun(withNumber("**Since the last review:** 0 of 9 fixed, 9 open\n\n2 P1, 5 P2, 2 P3 bugs", 2, HEAD), { id: 702, started_at: minutesBefore(10) });
    const firstPosted: Review = { ...inlineReview(), id: 77, submitted_at: minutesBefore(59) };
    const tied = postedOn(HEAD).map((c) => ({ ...c, pull_request_review_id: 77 }));
    const input = carried({ checkRuns: [run(VERIFY_CHECK), again], headGraphifyRuns: [first, again], reviews: [firstPosted], reviewComments: tied, prCommitRuns: [] });
    expect(failing(input)).toEqual([]);
    expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
    expect(detail(input, "graphify-reviewed")).toMatch(/inline-findings reviews of aaaaaaa;.*numbered 1 to 2/);
    // With an earlier commit too: its keys and the head's earlier review's keys add up.
    const twoCommits = carried({
      checkRuns: [run(VERIFY_CHECK), headRun(withNumber("**Since the last review:** 0 of 9 fixed, 9 open\n\n2 P1, 5 P2, 2 P3 bugs", 3, HEAD), { id: 702, started_at: minutesBefore(10) })],
      headGraphifyRuns: [
        headRun(withNumber("**Since the last review:** 9 of 9 fixed, 0 open\n\n2 P1, 5 P2, 2 P3 bugs", 2, HEAD), { id: 701, completed_at: minutesBefore(30) }),
        headRun(withNumber("**Since the last review:** 0 of 9 fixed, 9 open\n\n2 P1, 5 P2, 2 P3 bugs", 3, HEAD), { id: 702, started_at: minutesBefore(10) }),
      ],
      reviews: [inlineReview(EARLIER), { ...inlineReview(), id: 77, submitted_at: minutesBefore(29) }],
      reviewComments: [...postedOn(EARLIER, KEYS.slice(0, 1)), ...tied.slice(1)],
      prCommitRuns: [{ sha: EARLIER, checkRuns: [earlierRun(withNumber(SUMMARY_FIRST, 1, EARLIER))] }],
    });
    expect(failing(twoCommits)).toEqual([]);
    // A finding comment not tied to that review (no review id, or another review's) counts nowhere.
    for (const reviewComments of [postedOn(HEAD), postedOn(HEAD).map((c) => ({ ...c, pull_request_review_id: 78 }))]) {
      const unposted = carried({ ...input, reviewComments });
      expect(failing(unposted)).toEqual(["graphify-reviewed"]);
      expect(detail(unposted, "graphify-reviewed")).toMatch(/posted only 0 distinct finding\(s\) on the PR's earlier commits and in earlier reviews of the head/);
      expect(evaluateMergeReadiness(unposted).retryable).toBe(false);
    }
    // No review of the head is read: no verdict owns the tied comments, so none counts (the count check refuses).
    const neverPosted = carried({ ...input, reviews: [] });
    expect(failing(neverPosted)).toEqual(["graphify-reviewed"]);
    expect(detail(neverPosted, "graphify-reviewed")).toMatch(/posted only 0 distinct finding\(s\)/);
  });

  it("counts a head re-review's findings from Graphify's marked and unmarked reviews of the head, by Graphify only, for an earlier verdict that reports findings", () => {
    // PR #2's 4b2688a: Graphify posted 6 new findings in its marked review and 1 in an unmarked one (empty body), both
    // after the verdict completed. Here 7 + 1 keys, then a re-review of the head that carries all 8.
    const first = headRun(withNumber("**Merge confidence: 2/5 · Fix before merging**\n\n2 P1, 4 P2, 2 P3 bugs", 1, HEAD), { id: 701, completed_at: minutesBefore(60) });
    const again = headRun(withNumber("**Since the last review:** 0 of 8 fixed, 8 open\n\n2 P1, 4 P2, 2 P3 bugs", 2, HEAD), { id: 702, started_at: minutesBefore(10) });
    const marked: Review = { ...inlineReview(), id: 77, submitted_at: minutesBefore(59) };
    const unmarked = (over: Partial<Review> = {}): Review => ({ ...inlineReview(), body: "", id: 76, submitted_at: new Date(Date.parse(minutesBefore(59)) - 1000).toISOString(), ...over });
    const tied = (keys: readonly string[], id: number, login = GRAPHIFY_BOT) => postedOn(HEAD, keys, login).map((c) => ({ ...c, pull_request_review_id: id }));
    const comments = [...tied(KEYS.slice(0, 7), 77), ...tied(KEYS.slice(7, 8), 76)];
    const input = carried({ checkRuns: [run(VERIFY_CHECK), again], headGraphifyRuns: [first, again], reviews: [marked, unmarked()], reviewComments: comments, prCommitRuns: [] });
    expect(failing(input)).toEqual([]);
    // An unmarked review with a body (Graphify's investigation review) counts like an empty one.
    expect(failing(carried({ ...input, reviews: [marked, unmarked({ body: "<!-- graphify-investigation:v1 -->\n\n**Fix before merge**" })] }))).toEqual([]);
    // Only reviews submitted before the re-review's run started count: one submitted while it ran or after it completed
    // may be its own (Graphify submits its investigation review before the verdict completes), and a run without a
    // start time counts none.
    for (const submitted_at of [minutesBefore(5), new Date(Date.parse(SETTLED) + 5000).toISOString()]) {
      const late = carried({ ...input, reviews: [marked, unmarked({ submitted_at })] });
      expect(failing(late)).toEqual(["graphify-reviewed"]);
      expect(detail(late, "graphify-reviewed")).toMatch(/posted only 7 distinct finding\(s\)/);
    }
    for (const started_at of [null, new Date(Date.parse(SETTLED) + 1000).toISOString()]) {
      // No start time, or one after the completion (impossible): no review counts.
      const unstarted = { ...again, started_at };
      const noStart = carried({ ...input, checkRuns: [run(VERIFY_CHECK), unstarted], headGraphifyRuns: [first, unstarted] });
      expect(failing(noStart)).toEqual(["graphify-reviewed"]);
      expect(detail(noStart, "graphify-reviewed")).toMatch(/posted only 0 distinct finding\(s\)/);
    }
    // A run of another app with a verdict-like title owns no review: it is not Graphify's.
    const foreign = run("Other", "success", "completed", { output: { title: "5/5 · Safe to merge", summary: "" }, completed_at: new Date(Date.parse(minutesBefore(59)) - 30_000).toISOString(), id: 798 });
    expect(failing(carried({ ...input, checkRuns: [run(VERIFY_CHECK), foreign, again] }))).toEqual([]);
    // A placeholder that completed between the first verdict and its reviews owns nothing: it is not a verdict.
    const placeholder = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Review started for this commit", summary: "" }, completed_at: new Date(Date.parse(minutesBefore(59)) - 30_000).toISOString(), ...ofThisPr, id: 799 });
    expect(failing(carried({ ...input, headGraphifyRuns: [first, placeholder, again] }))).toEqual([]);
    // The unmarked review submitted before any verdict completed, or by another account, posts nothing.
    for (const other of [unmarked({ submitted_at: minutesBefore(61) }), unmarked({ user: { login: "someone" } })]) {
      const refused = carried({ ...input, reviews: [marked, other] });
      expect(failing(refused)).toEqual(["graphify-reviewed"]);
      expect(detail(refused, "graphify-reviewed")).toMatch(/posted only 7 distinct finding\(s\)/);
    }
    // Finding comments by another account, tied to Graphify's review ids, count nowhere.
    const copied = carried({ ...input, reviewComments: [...tied(KEYS.slice(0, 7), 77, "someone"), ...tied(KEYS.slice(7, 8), 76, "someone")] });
    expect(failing(copied)).toEqual(["graphify-reviewed"]);
    expect(detail(copied, "graphify-reviewed")).toMatch(/posted only 0 distinct finding\(s\)/);
    // A key in a review that belongs to a clean verdict of the head (it reports no finding) does not count.
    const clean = headRun(withNumber("No findings", 1, HEAD), { id: 700, completed_at: minutesBefore(90), output: { title: "5/5 · Safe to merge", summary: withNumber("No findings", 1, HEAD) } });
    const reported = headRun(withNumber("2 P2 bugs", 2, HEAD), { id: 701, completed_at: minutesBefore(60) });
    const carriedOnly = headRun(withNumber("**Since the last review:** 0 of 2 fixed, 2 open\n\n2 P2 bugs", 3, HEAD), { id: 702, started_at: minutesBefore(10) });
    const threeVerdicts = (comments2: gateModule.ReviewComment[]) =>
      carried({
        checkRuns: [run(VERIFY_CHECK), carriedOnly],
        headGraphifyRuns: [clean, reported, carriedOnly],
        reviews: [{ ...inlineReview(), id: 75, submitted_at: minutesBefore(89) }, { ...inlineReview(), id: 78, submitted_at: minutesBefore(59) }],
        reviewComments: comments2,
        prCommitRuns: [],
      });
    const split = threeVerdicts([...tied(KEYS.slice(0, 1), 75), ...tied(KEYS.slice(1, 2), 78)]);
    expect(failing(split)).toEqual(["graphify-reviewed"]);
    expect(detail(split, "graphify-reviewed")).toMatch(/posted only 1 distinct finding\(s\)/);
    expect(failing(threeVerdicts(tied(KEYS.slice(0, 2), 78)))).toEqual([]);
  });

  it("waits (retryable) for an earlier commit's review still settling when Graphify numbered it before the head's (defence in depth)", () => {
    // Completion order EARLIER (review 1), the head (review 3), MID (review 2, completed 10 s ago, still settling); the
    // counts chain in completion order (9, then 8, then 8), so only the wait holds the merge.
    const mid = midRun(withNumber("**Since the last review:** 0 of 8 fixed, 8 open\n\n1 P1, 5 P2, 2 P3 bugs", 2, MID), { completed_at: new Date(NOW.getTime() - 10_000).toISOString() });
    const input = carried({
      checkRuns: [run(VERIFY_CHECK), headRun(withNumber(SUMMARY_A46, 3, HEAD))],
      prCommitRuns: [
        { sha: MID, checkRuns: [mid] },
        { sha: EARLIER, checkRuns: [earlierRun(withNumber(SUMMARY_FIRST, 1, EARLIER))] },
      ],
    });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/review of ddddddd has not settled/);
    expect(evaluateMergeReadiness(input).retryable).toBe(true);
  });

  it("refuses when the PR's earlier commits were not read, or GitHub lists only part of them", () => {
    const unread = carried({ prCommitRuns: undefined });
    expect(failing(unread)).toEqual(["graphify-reviewed"]);
    expect(detail(unread, "graphify-reviewed")).toMatch(/earlier commits were not read/);
    const truncated = carried({ pr: pr({ mergeable_state: "unstable", commits: 251 }) });
    expect(failing(truncated)).toEqual(["graphify-reviewed"]);
    expect(detail(truncated, "graphify-reviewed")).toMatch(/only the first 250 of the PR's commits/);
  });

  it("refuses while a ledger entry is open or a finding posted on the PR is not resolved (graphify-triaged)", () => {
    const open = carried({ ledger: carriedLedger(true) });
    expect(failing(open)).toEqual(["graphify-reviewed", "graphify-triaged"]);
    expect(detail(open, "graphify-reviewed")).toMatch(/graphify-triaged does not hold/);
    const unknown = carried({ reviewComments: [...postedOn(EARLIER), { body: marker(KEY_UNKNOWN), commit_id: EARLIER }] });
    expect(failing(unknown)).toEqual(["graphify-reviewed", "graphify-triaged"]);
    expect(detail(unknown, "graphify-reviewed")).toMatch(/graphify-triaged does not hold/);
  });

  it("does not apply while the head review settles, or to a head run not made for this PR", () => {
    const settling = carried({ checkRuns: [run(VERIFY_CHECK), headRun(SUMMARY_A46, { completed_at: new Date(NOW.getTime() - 10_000).toISOString() })] });
    expect(failing(settling)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(settling).retryable).toBe(true);
    const unlinked = carried({ checkRuns: [run(VERIFY_CHECK), headRun(SUMMARY_A46, { pull_requests: [] })] });
    expect(failing(unlinked)).toEqual(["graphify-reviewed"]);
    expect(detail(unlinked, "graphify-reviewed")).toMatch(/not linked to PR #2/);
    expect(detail(unlinked, "graphify-reviewed")).not.toMatch(/carried/);
  });

  it("leaves a head review with its own inline-findings review to the usual path", () => {
    const input = carried({ reviews: [inlineReview(EARLIER), inlineReview()], checkRuns: [run(VERIFY_CHECK), headRun(SUMMARY_5FA)] });
    expect(failing(input)).toEqual([]);
    expect(detail(input, "graphify-reviewed")).toMatch(/inline findings read/);
  });
});

describe("merge readiness: Graphify's \"Review started for this commit\" placeholder is never a review (R-gate-0)", () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
  // Verbatim from the real runs on a8521d3 / d06c5ce: Graphify completes its waiting run as this placeholder
  // (neutral) when the 30-minute wait ends, and reviews the commit in a newer run.
  const STARTED = { title: "Review started for this commit", summary: "The wait for new pushes is over and Graphify started reviewing this commit. The review's result is in the newer Graphify check." };
  const started = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(GRAPHIFY_SETTLE_MS + 60_000), output: STARTED, ...ofThisPr });
  const reviewing = run(GRAPHIFY_CHECK, null, "in_progress", ofThisPr);
  const notReviewed = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(60_000), output: { title: "Not reviewed: review limit reached", summary: "" }, ...ofThisPr });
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
    const input = base({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued", ofThisPr)], prCommitRuns: older, ledger: ledger() });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(evaluateMergeReadiness(input).graphify.reviewedCommit).toBeNull();
  });

  it("counts the real review that follows the placeholder (and its findings then go through triage)", () => {
    const review = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(GRAPHIFY_SETTLE_MS + 1000), ...ofThisPr });
    // Graphify submits the inline-findings review seconds after the verdict run completes.
    const posted = { ...inlineReview(), submitted_at: ago(GRAPHIFY_SETTLE_MS) };
    const input = base({ checkRuns: [run(VERIFY_CHECK), review], headGraphifyRuns: [review, started], reviews: [posted], reviewComments: [{ body: marker(KEY_UNKNOWN), commit_id: HEAD }] });
    expect(failing(input)).toEqual(["graphify-triaged"]);
    expect(evaluateMergeReadiness(input).graphify).toEqual({ reviewedCommit: HEAD, headReviewed: true });
  });

  it("does not let an earlier verdict's inline-findings review post a re-run's new findings on the same commit", () => {
    // v1 posted its findings inline; v2, a re-run, reports 2 more ("0 of 9 fixed, 9 open", 11 bugs) and was never posted.
    const v1 = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(30 * 60_000), ...ofThisPr, id: 811 });
    const v2 = run(GRAPHIFY_CHECK, "neutral", "completed", {
      completed_at: ago(GRAPHIFY_SETTLE_MS + 1000),
      output: { title: "2/5 · Fix before merging", summary: "**Since the last review:** 0 of 9 fixed, 9 open\n\n3 P1, 6 P2, 2 P3 bugs" },
      ...ofThisPr,
      id: 812,
    });
    const v1Posted = { ...inlineReview(), submitted_at: ago(29 * 60_000) };
    const input = base({ checkRuns: [run(VERIFY_CHECK), v2], headGraphifyRuns: [v1, v2], reviews: [v1Posted], ledger: ledger() });
    expect(failing(input)).toEqual(["graphify-reviewed"]);
    expect(detail(input, "graphify-reviewed")).toMatch(/inline-findings review of this commit is missing/);
    // Control: v2's own inline-findings review, submitted after it completed, posts its findings.
    const both = base({ ...input, reviews: [v1Posted, { ...inlineReview(), submitted_at: ago(GRAPHIFY_SETTLE_MS) }] });
    expect(failing(both)).toEqual([]);
  });

  it("waits (retryable) while a re-run of the head's posted review is queued, in progress or only started", () => {
    const review = run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(GRAPHIFY_SETTLE_MS + 1000), ...ofThisPr, id: 801 });
    const posted = { ...inlineReview(), submitted_at: ago(GRAPHIFY_SETTLE_MS) };
    for (const rerun of [
      run(GRAPHIFY_CHECK, null, "queued", { ...ofThisPr, id: 802 }),
      run(GRAPHIFY_CHECK, null, "in_progress", { ...ofThisPr, id: 803 }),
      run(GRAPHIFY_CHECK, "neutral", "completed", { completed_at: ago(60_000), output: STARTED, ...ofThisPr, id: 804 }),
    ]) {
      const input = base({ checkRuns: [run(VERIFY_CHECK), review], headGraphifyRuns: [review, started, rerun], reviews: [posted], ledger: ledger() });
      expect(failing(input)).toEqual(["graphify-reviewed"]);
      expect(detail(input, "graphify-reviewed")).toMatch(/a re-run of the head's review may still post new findings/);
      expect(evaluateMergeReadiness(input).retryable).toBe(true);
    }
    // Control: with nothing after the review, the head counts.
    expect(failing(base({ checkRuns: [run(VERIFY_CHECK), review], headGraphifyRuns: [review, started], reviews: [posted], ledger: ledger() }))).toEqual([]);
  });

  it("counts only a title that carries Graphify's verdict, a score out of 5", () => {
    for (const title of ["Review complete", "Reviewed", "", "15/5 · odd", "5/50"])
      expect(failing(base({ pr: pr(), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success", "completed", { output: { title, summary: "0 open" }, ...ofThisPr })] }))).toEqual(["graphify-reviewed"]);
    for (const title of ["5/5 · Safe to merge", "4/5", "0/5 · Do not merge"])
      expect(failing(base({ pr: pr(), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, "success", "completed", { output: { title, summary: "0 open" }, ...ofThisPr })] }))).toEqual([]);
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

  it.each([["--admin"], ["--force"], ["-f"], ["--auto"], ["--user-authorized"], ["--user-authorized=x"]])("rejects the unknown option %s", (flag) => {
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
    /** The account `gh api user` reports (default VIEWER, the PR's author), or an API error. */
    viewer?: string | "error";
    /** What `gh api user` reports from its second read on (the re-check right before merging); default: `viewer`. */
    viewerOnRecheck?: string | "error";
    /** How main answers for the gate files: the same content (default), 404 (bootstrap) or a network error. */
    mainGate?: "same" | "missing" | "error";
    /** What `git/ref/heads/main` answers (default: main's commit MAIN_SHA). */
    mainRef?: unknown;
    /** Runs on the head that GitHub lists only with `filter=all` (superseded by a later run of the same check). */
    headSuperseded?: CheckRun[];
    /** The PR's commits before the head (oldest first) with their check runs (any app; `app_id` filters like GitHub). */
    commits?: CommitRuns[];
    /** Review comments on the PR. */
    comments?: ReviewComment[];
    /**
     * A commit's tree (git/trees, recursive) when `trees` does not list it: src/x.ts (mode 100644, its object id taken
     * from the commit, so it differs from commit to commit) plus these path → mode entries; "truncated" or "error" for
     * a tree GitHub truncated or a failed read.
     */
    tree?: Record<string, string> | "truncated" | "error";
    /** Full trees per commit (path → entry), answered for git/trees/<commit> in place of `tree`'s. */
    trees?: Record<string, Record<string, TreeEntry>>;
    /** The ledger at the head (default: ledger()); any JSON, to serve a ledger the schema refuses. */
    ledger?: unknown;
    /** What `compare/<T>...<head>` answers per T: the JSON body, or "error" (HTTP 502); a T not listed is unexpected. */
    compares?: Record<string, unknown>;
    /** The clock (default: always NOW). */
    now?: () => Date;
  }

  const GATE = "// the gate";
  /** main's commit as refs/heads/main resolves it; every file "on main" must be read at it. */
  const MAIN_SHA = "d".repeat(40);

  function fake(options: FakeOptions = {}): Fake {
    const calls: string[][] = [];
    const output: string[] = [];
    const prs = options.prs ?? [pr()];
    let prReads = 0;
    let userReads = 0;
    let merged = false;
    let putSent = false;
    const io: MergePrIo = {
      originUrl: () => `https://github.com/${REPO}.git\n`,
      readLocal: () => GATE,
      now: options.now ?? (() => NOW),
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
        // The gate writes nothing but the merge request: no comment, no label, no other method.
        if (args.some((a) => ["POST", "PATCH", "DELETE"].includes(a))) throw new Error(`unexpected write ${args.join(" ")}`);
        if (endpoint === "user") {
          userReads += 1;
          const viewer = userReads > 1 && "viewerOnRecheck" in options ? options.viewerOnRecheck : options.viewer;
          if (viewer === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 401: Bad credentials" });
          return JSON.stringify({ login: viewer ?? VIEWER });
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
        if (endpoint === `repos/${REPO}/git/ref/heads/main`)
          return JSON.stringify(options.mainRef ?? { ref: "refs/heads/main", object: { type: "commit", sha: MAIN_SHA } });
        const treeOfCommit = new RegExp(`^repos/${REPO}/git/trees/([0-9a-f]{40,64})\\?recursive=1$`).exec(endpoint)?.[1];
        if (treeOfCommit !== undefined) {
          const given = options.trees?.[treeOfCommit];
          if (given !== undefined) return JSON.stringify({ sha: treeOfCommit, truncated: false, tree: Object.entries(given).map(([path, e]) => ({ path, ...e })) });
          if (options.tree === "error") throw Object.assign(new Error("Command failed: gh api"), { stderr: "HTTP 502: Bad Gateway" });
          const modes = { "src/x.ts": "100644", ...(typeof options.tree === "object" ? options.tree : {}) };
          // Object ids differ from commit to commit: by default every file changed between two commits.
          const tree = Object.entries(modes).map(([path, mode]) => ({ path, mode, type: mode === "160000" ? "commit" : "blob", sha: treeOfCommit.slice(0, 40) }));
          return JSON.stringify({ sha: treeOfCommit, truncated: options.tree === "truncated", tree });
        }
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
    // Both trees and the comparison, once for the evaluation and once for the re-check right before merging.
    expect(endpoints.filter((e) => e === `repos/${REPO}/compare/${EARLIER}...${HEAD}`)).toHaveLength(2);
    expect(endpoints.filter((e) => e === `repos/${REPO}/git/trees/${EARLIER}?recursive=1`)).toHaveLength(2);
    expect(endpoints.filter((e) => e === `repos/${REPO}/git/trees/${HEAD}?recursive=1`)).toHaveLength(2);
  });

  it("reads no older commit and compares nothing when the head's own review counted", () => {
    const f = fake();
    expect(runMergePr([String(N)], f.io)).toBe(0);
    expect(f.output.join("\n")).not.toMatch(/after (the )?merge/);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes("/commits?"))).toBe(false);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes("/compare/"))).toBe(false);
  });

  describe("an older commit's review: the changes up to the head are covered before the merge (NEXORA-OP-1 §2.5, §11; GF-0047)", () => {
    const EARLIER = EARLIER_SHA;
    const clean = { title: "5/5 · Safe to merge", summary: "0 open" };
    /** compare/EARLIER...HEAD: EARLIER is an ancestor of the head; its trees (the fake's default) differ in src/x.ts. */
    const sinceEarlier = { [`${EARLIER}...${HEAD}`]: { status: "ahead", ahead_by: 3, behind_by: 0, merge_base_commit: { sha: EARLIER }, files: [{ filename: "src/x.ts", status: "modified" }] } };
    /** No Graphify run on the head (nothing to wait for), an earlier commit reviewed for this PR, and code changed since. */
    const olderReviewed = (extra: { ledger?: unknown; compares?: Record<string, unknown>; checkRuns?: CheckRun[] }): Fake =>
      fake({
        checkRuns: [run(VERIFY_CHECK)],
        commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, ...ofThisPr })] }],
        reviews: [],
        ...extra,
        compares: { ...sinceEarlier, ...extra.compares },
      });
    it("refuses (exit 1, no merge) when more than the ledger changed since the reviewed commit, and says to wait for Graphify's review of the head", () => {
      const f = olderReviewed({});
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      const out = f.output.join("\n");
      expect(out).toContain(`✗ graphify-reviewed: Graphify reviewed ${EARLIER.slice(0, 7)}`);
      expect(out).toContain(`paths other than ${LEDGER_PATH} differ between ${EARLIER.slice(0, 7)} and the head: src/x.ts (modified)`);
      expect(out).toContain(`wait for Graphify's review of the head ${HEAD.slice(0, 7)}`);
      expect(out).not.toMatch(/go-ahead|independent review|independentReviews/);
      // Only the reviewed commit is compared with the head: no other range is read.
      const compared = f.calls.map((c) => c.at(-1) ?? "").filter((e) => e.includes("/compare/"));
      expect(new Set(compared)).toEqual(new Set([`repos/${REPO}/compare/${EARLIER}...${HEAD}`]));
    });

    it("refuses (exit 1, no merge) after Graphify's run on the head completed without a review, and says a new push gets a new run", () => {
      const notReviewed = run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "Not reviewed: review limit reached", summary: "" }, ...ofThisPr });
      const f = olderReviewed({ checkRuns: [run(VERIFY_CHECK), notReviewed] });
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      const out = f.output.join("\n");
      expect(out).toContain(`Graphify's run on the head ${HEAD.slice(0, 7)} completed without a review, and waiting brings none: push a new commit to the PR's branch`);
      expect(out).not.toContain("wait for Graphify's review of the head");
    });

    it("GF-0047: the ledger at the head cannot record its way past the review: a ledger with independentReviews stops the gate (exit 2, no merge)", () => {
      // The ledger's schema refuses the key while the gate gathers its input, before any condition is evaluated.
      const f = olderReviewed({ ledger: { ...ledger(), independentReviews: [independentReview()] } });
      expect(runMergePr([String(N)], f.io)).toBe(2);
      expect(puts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/independentReviews/);
      expect(f.output.join("\n")).not.toMatch(/graphify-reviewed/);
    });

    it("merges with only the ledger changed since the reviewed commit", () => {
      const f = fake({
        checkRuns: [run(VERIFY_CHECK)],
        commits: [{ sha: EARLIER, checkRuns: [run(GRAPHIFY_CHECK, "success", "completed", { output: clean, ...ofThisPr })] }],
        reviews: [],
        ...ledgerOnlySince(EARLIER),
      });
      expect(runMergePr([String(N)], f.io)).toBe(0);
      expect(puts(f)).toHaveLength(1);
    });

    it("waits (exit 3, no merge) while Graphify's run on the head is queued and more than the ledger changed", () => {
      for (const args of [[], ["--head", HEAD]]) {
        const f = olderReviewed({ checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")] });
        expect(runMergePr([String(N), ...args], f.io)).toBe(3);
        expect(puts(f)).toEqual([]);
        expect(f.output.join("\n")).toMatch(/waiting for Graphify's review of the head/);
      }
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

  it("reads every file on main at the commit refs/heads/main resolves to, never at the ambiguous ref=main", () => {
    const f = fake();
    expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(0);
    const endpoints = f.calls.map((c) => c[c.length - 1] ?? "");
    expect(endpoints).toContain(`repos/${REPO}/git/ref/heads/main`);
    expect(endpoints.filter((e) => /[?&]ref=main\b/.test(e))).toEqual([]);
    for (const path of GATE_FILES) expect(endpoints).toContain(`repos/${REPO}/contents/${path}?ref=${MAIN_SHA}`);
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

  it("merges a head whose review reports only findings carried from earlier reviews, all resolved (a46cac6), and refuses a new one (exit 1)", () => {
    const linked = ofThisPr;
    const headReview = (summary: string, minutes = 0) =>
      run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5 · Fix before merging · High impact", summary }, completed_at: minutesBefore(minutes), ...linked });
    const MID = "d".repeat(64);
    const options = {
      prs: [pr({ mergeable_state: "unstable" })],
      checkRuns: [run(VERIFY_CHECK), headReview(withNumber(SUMMARY_A46, 3, HEAD))],
      reviews: [inlineReview(EARLIER_SHA)],
      comments: postedOn(EARLIER_SHA),
      ledger: carriedLedger(),
      // Oldest first, as GitHub lists them: EARLIER (posted inline), then MID (its review only carries findings).
      commits: [
        { sha: EARLIER_SHA, checkRuns: [headReview(withNumber(SUMMARY_FIRST, 1, EARLIER_SHA), 60)] },
        { sha: MID, checkRuns: [headReview(withNumber("**Since the last review:** 0 of 9 fixed, 9 open\n\n2 P1, 5 P2, 2 P3 bugs", 2, MID), 30)] },
      ],
    };
    const f = fake(options);
    expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(0);
    expect(f.output.join("\n")).toMatch(/only findings carried from earlier reviews/);
    // Every earlier commit is read, past the settled review of EARLIER; no older review stands in for the head's
    // (nothing is compared).
    // Every run of each earlier commit, superseded ones included.
    expect(f.calls.some((c) => c[c.length - 1] === `repos/${REPO}/commits/${MID}/check-runs?app_id=${GRAPHIFY_APP.id}&filter=all&per_page=100&page=1`)).toBe(true);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes(`/commits/${EARLIER_SHA}/check-runs`))).toBe(true);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes("/compare/"))).toBe(false);
    const fresh = fake({ ...options, checkRuns: [run(VERIFY_CHECK), headReview(SUMMARY_5FA)] });
    expect(runMergePr([String(N)], fresh.io)).toBe(1);
    expect(puts(fresh)).toEqual([]);
    expect(fresh.output.join("\n")).toMatch(/at least 2 is new/);
    // A new finding cannot be carried: no earlier commit is read for it.
    expect(fresh.calls.some((c) => (c[c.length - 1] ?? "").includes(`/commits/${EARLIER_SHA}/check-runs`))).toBe(false);
  });

  it("reads the clock once per gather: a head review settling between reads is judged with the history read for it", () => {
    // The head's carried-only review completed GRAPHIFY_SETTLE_MS - 1 s before NOW: settling at NOW, settled 2 s later.
    // A clock that moves on 2 s per reading would read the history at NOW (head settling: no history) and judge the
    // head settled later, with no history: a false, final chain refusal. One reading judges both alike.
    const headReview = run(GRAPHIFY_CHECK, "neutral", "completed", {
      output: { title: "2/5 · Fix before merging · High impact", summary: SUMMARY_A46 },
      completed_at: new Date(NOW.getTime() - GRAPHIFY_SETTLE_MS + 1000).toISOString(),
      ...ofThisPr,
    });
    let readings = 0;
    const f = fake({
      prs: [pr({ mergeable_state: "unstable" })],
      checkRuns: [run(VERIFY_CHECK), headReview],
      reviews: [inlineReview(EARLIER_SHA)],
      comments: postedOn(EARLIER_SHA),
      ledger: carriedLedger(),
      commits: [{ sha: EARLIER_SHA, checkRuns: [run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5 · Fix before merging", summary: SUMMARY_FIRST }, completed_at: minutesBefore(60), ...ofThisPr })] }],
      now: () => new Date(NOW.getTime() + 2000 * readings++),
    });
    expect(runMergePr([String(N), "--dry-run"], f.io)).toBe(3);
    expect(readings).toBe(1);
    expect(f.output.join("\n")).not.toMatch(/a force-push, or another PR/);
  });

  it("reads every earlier commit for carried findings, past the newest one with a posted review (exit 1 on an older unposted one)", () => {
    // OLDER: review 1, a finding never posted. EARLIER: review 2 ("0 of 1 fixed, 1 open", 2 P1: 1 new), posted
    // inline. The head: review 3, carrying both. Stopping at EARLIER (the newest posted review, as the history does
    // when it looks for an older review to count) would leave OLDER unread.
    const OLDER = "9".repeat(64);
    const review = (summary: string, minutes: number) =>
      run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5 · Fix before merging", summary }, completed_at: minutesBefore(minutes), ...ofThisPr });
    const f = fake({
      prs: [pr({ mergeable_state: "unstable" })],
      checkRuns: [run(VERIFY_CHECK), review(withNumber("**Since the last review:** 0 of 2 fixed, 2 open\n\n2 P1 bugs", 3, HEAD), 0)],
      reviews: [inlineReview(EARLIER_SHA)],
      comments: postedOn(EARLIER_SHA, KEYS.slice(0, 2)),
      ledger: carriedLedger(),
      commits: [
        { sha: OLDER, checkRuns: [review(withNumber("1 P1 bug", 1, OLDER), 90)] },
        { sha: EARLIER_SHA, checkRuns: [review(withNumber("**Since the last review:** 0 of 1 fixed, 1 open\n\n2 P1 bugs", 2, EARLIER_SHA), 60)] },
      ],
    });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
    expect(f.calls.some((c) => (c[c.length - 1] ?? "").includes(`/commits/${OLDER}/check-runs`))).toBe(true);
    expect(f.output.join("\n")).toMatch(/review of 9999999 .*reports findings, no inline-findings review of 9999999 belongs to it and its counts cannot be read/);
  });

  it("refuses a head that carries findings an earlier review reported but never posted inline (exit 1)", () => {
    const linked = ofThisPr;
    const review = (summary: string, minutes = 0) =>
      run(GRAPHIFY_CHECK, "neutral", "completed", { output: { title: "2/5 · Fix before merging", summary }, completed_at: minutesBefore(minutes), ...linked });
    const MID = "d".repeat(64);
    const f = fake({
      prs: [pr({ mergeable_state: "unstable" })],
      checkRuns: [run(VERIFY_CHECK), review("**Since the last review:** 0 of 4 fixed, 4 open\n\n1 P1, 3 P2 bugs")],
      reviews: [inlineReview(EARLIER_SHA)],
      comments: postedOn(EARLIER_SHA),
      ledger: carriedLedger(),
      commits: [
        { sha: EARLIER_SHA, checkRuns: [review("1 P1 bug", 60)] },
        { sha: MID, checkRuns: [review("**Since the last review:** 0 of 1 fixed, 1 open\n\n1 P1, 3 P2 bugs", 30)] },
      ],
    });
    expect(runMergePr([String(N)], f.io)).toBe(1);
    expect(puts(f)).toEqual([]);
    expect(f.output.join("\n")).toMatch(/review of ddddddd .*reported at least 3 new finding\(s\) and no inline-findings review of ddddddd belongs to it/);
  });

  it("reports usage errors with exit 2 and calls nothing", () => {
    const f = fake();
    expect(runMergePr(["1", "--admin"], f.io)).toBe(2);
    expect(f.calls).toEqual([]);
  });

  describe("pr-author: the agent merges only the PRs opened by the account the gate runs as (NEXORA-OP-1 §2.5)", () => {
    it("reads the account with GET user and merges a PR that account opened", () => {
      const f = fake();
      expect(runMergePr([String(N)], f.io)).toBe(0);
      expect(f.calls.some((c) => c.at(-1) === "user")).toBe(true);
      expect(f.output.join("\n")).toContain(`✓ pr-author: opened by ${VIEWER}, the account the gate runs as`);
    });

    it("refuses (exit 1, no merge) a PR opened by another account: the user merges it", () => {
      const f = fake({ prs: [pr({ user: { login: "someone-else" } })] });
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(new RegExp(`✗ pr-author: opened by someone-else, not by ${VIEWER}, the account the gate runs as: .*the user merges this one`));
    });

    it("compares logins exactly: the same name in another case is refused (fail closed)", () => {
      const f = fake({ viewer: VIEWER.toUpperCase() });
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
    });

    it("stops (exit 2, no merge) when the account the gate runs as cannot be read", () => {
      const f = fake({ viewer: "error" });
      expect(runMergePr([String(N)], f.io)).toBe(2);
      expect(puts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/Bad credentials/);
    });

    it("reads GET user on each evaluation: once with --dry-run, twice in a merge (the first read and the pinned re-check)", () => {
      const userReads = (f: Fake) => f.calls.filter((c) => c.at(-1) === "user").length;
      const dry = fake();
      expect(runMergePr([String(N), "--dry-run"], dry.io)).toBe(0);
      expect(userReads(dry)).toBe(1);
      const merge = fake();
      expect(runMergePr([String(N)], merge.io)).toBe(0);
      expect(userReads(merge)).toBe(2);
      // The second read comes after the first evaluation and before the merge request.
      const putAt = merge.calls.findIndex((c) => c.includes("PUT"));
      const reads = merge.calls.flatMap((c, i) => (c.at(-1) === "user" ? [i] : []));
      expect(reads[1]).toBeLessThan(putAt);
      expect(reads[1]).toBeGreaterThan(merge.calls.findIndex((c) => c.at(-1) === `repos/${REPO}/pulls/${N}`));
    });

    it("checks pr-author again in the re-check: an account change just before merging refuses (exit 1, no merge)", () => {
      const f = fake({ viewerOnRecheck: "someone-else" });
      expect(runMergePr([String(N)], f.io)).toBe(1);
      expect(puts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/re-check before merging failed[\s\S]*✗ pr-author/);
    });

    it("stops (exit 2, no merge) when the re-check cannot read the account the gate runs as", () => {
      const f = fake({ viewerOnRecheck: "error" });
      expect(runMergePr([String(N)], f.io)).toBe(2);
      expect(puts(f)).toEqual([]);
      expect(f.output.join("\n")).toMatch(/Bad credentials/);
    });

    it("stops (exit 2, no merge) when GitHub's answer for the account has no login", () => {
      const f = fake({ viewer: "" });
      expect(runMergePr([String(N)], f.io)).toBe(2);
      expect(puts(f)).toEqual([]);
    });
  });

  describe("removed with the rule of 2026-12-20: the go-ahead, the protected paths and the ledger's independent reviews", () => {
    it("--user-authorized is an unknown option: exit 2 and nothing is called", () => {
      for (const argv of [[String(N), "--user-authorized", "Tak, zmerguj"], [String(N), "--user-authorized=Tak"], [String(N), "--head", HEAD, "--user-authorized", "x"]]) {
        const f = fake();
        expect(runMergePr(argv, f.io), argv.join(" ")).toBe(2);
        expect(f.calls).toEqual([]);
        expect(f.output.join("\n")).toMatch(/unknown option --user-authorized/);
      }
    });

    it("a permission-core PR passes when every other condition holds: merged (exit 0) without a go-ahead", () => {
      const f = fake();
      expect(runMergePr([String(N), "--head", HEAD.slice(0, 7)], f.io)).toBe(0);
      expect(puts(f)).toHaveLength(1);
      const out = f.output.join("\n");
      expect(out).not.toMatch(/protected-paths|go-ahead|user-authorized/);
    });

    it("reads neither the PR's changed files, nor package files, nor .claude files, and writes nothing but the merge request", () => {
      const f = fake();
      expect(runMergePr([String(N)], f.io)).toBe(0);
      const endpoints = f.calls.map((c) => c.at(-1) ?? "");
      expect(endpoints.filter((e) => /\/files\?|\/contents\/package(-lock)?\.json|\/contents\/\.claude\/|\/issues\/\d+\/comments/.test(e))).toEqual([]);
      // Without an older reviewed commit no tree is read at all (the head's tree only serves the ledger-only check).
      expect(endpoints.filter((e) => e.includes("/git/trees/"))).toEqual([]);
      expect(f.calls.filter((c) => c.some((a) => ["POST", "PATCH", "DELETE"].includes(a)))).toEqual([]);
    });

    it("refuses (exit 2, no merge) a ledger that still carries independentReviews: the key is not part of the schema", () => {
      for (const independentReviews of [[], [independentReview()]]) {
        const f = fake({ ledger: { ...ledger(), independentReviews } });
        expect(runMergePr([String(N)], f.io)).toBe(2);
        expect(puts(f)).toEqual([]);
        expect(f.output.join("\n")).toMatch(/independentReviews/);
      }
    });
  });
});

describe("merge gate: what the rule of 2026-12-20 removed is gone (NEXORA-OP-1 §2.5)", () => {
  it("the condition list has pr-author and no protected-paths", () => {
    expect([...CONDITION_IDS]).toEqual([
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
    ]);
  });

  it.each([
    "PROTECTED_PATHS",
    "PROTECTED_ANYWHERE",
    "isProtectedPath",
    "SHADOWABLE_BINS",
    "GATE_RUNTIME_PACKAGES",
    "GATE_RUNTIME_MANIFEST_FIELDS",
    "PROTECTED_PACKAGE_SCRIPTS",
    "INSTALL_LIFECYCLE_SCRIPTS",
    "PERMISSION_KEYS",
    "claudeFilePermissionKeys",
    "changedGateRuntimeManifest",
    "changedGateRuntimeLock",
    "changedProtectedScripts",
    "userAuthorizationProblem",
    "USER_AUTHORIZATION_MAX",
    "independentReviewCovers",
    "ChangedFileSchema",
    "ContentsFileSchema",
  ])("the gate exports no %s", (name) => {
    expect(Object.keys(gateModule)).not.toContain(name);
  });

  it.each(["goAheadComment", "goAheadMarker", "recordGoAhead", "findGoAheadComment", "COMMENT_FOOTER", "IssueCommentSchema", "USER_AUTHORIZED_PROTECTED_PRS"])("the CLI exports no %s", (name) => {
    expect(Object.keys(cliModule)).not.toContain(name);
  });

  it("the usage names no --user-authorized, and parseArgs refuses it as unknown", () => {
    expect(USAGE).not.toMatch(/user-authorized/);
    expect(() => parseArgs(["1", "--user-authorized", "x"])).toThrow(/unknown option --user-authorized/);
    expect(() => parseArgs(["1", "--user-authorized=x"])).toThrow(/unknown option --user-authorized/);
  });

  it("a PR that changes the permission core is ready when every other condition holds (the gate never reads its paths)", () => {
    const result = evaluateMergeReadiness(ready());
    expect(result.ready).toBe(true);
    expect(Object.keys(ready())).not.toEqual(expect.arrayContaining(["changedFiles"]));
    for (const removed of ["changedFiles", "packageJson", "packageLock", "claudeFiles", "headTree", "reviewCompares", "userAuthorization"])
      expect(Object.keys(ready()), removed).not.toContain(removed);
  });
});

describe("merge readiness: pr-author", () => {
  it("passes when the PR's author is the account the gate runs as", () => {
    expect(detail(ready(), "pr-author")).toBe(`opened by ${VIEWER}, the account the gate runs as`);
  });

  it("refuses, not retryable, a PR opened by another account", () => {
    const input = ready({ pr: pr({ user: { login: "someone" } }) });
    const result = evaluateMergeReadiness(input);
    expect(failing(input)).toEqual(["pr-author"]);
    expect(result.retryable).toBe(false);
    expect(detail(input, "pr-author")).toMatch(/opened by someone, not by agent, .*the user merges this one \(NEXORA-OP-1 §2\.5\)/);
  });

  it("refuses (fail closed) a PR whose author GitHub does not report, or an empty login", () => {
    for (const user of [null, { login: "" }]) {
      const input = ready({ pr: pr({ user }) });
      expect(failing(input)).toEqual(["pr-author"]);
      expect(detail(input, "pr-author")).toMatch(/GitHub reports no author for PR #2/);
    }
    expect(failing(ready({ pr: pr({ user: { login: "" } }), viewer: "" }))).toEqual(["pr-author"]);
  });

  it("compares the logins exactly", () => {
    expect(failing(ready({ viewer: VIEWER.toUpperCase() }))).toEqual(["pr-author"]);
    expect(failing(ready({ viewer: ` ${VIEWER}` }))).toEqual(["pr-author"]);
  });
});

describe("merge readiness: gate integrity", () => {
  it("refuses when the gate that runs is not main's", () => {
    const changed = sameGate().map((f, k) => (k === 1 ? { ...f, local: `${f.local}\n// changed` } : f));
    const input = ready({ gateFiles: changed });
    expect(failing(input)).toEqual(["gate-integrity"]);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
    expect(detail(input, "gate-integrity")).toContain(GATE_FILES[1] ?? "");
  });

  it("accepts the bootstrap, while main has no gate at all", () => {
    const bootstrap = sameGate().map((f) => ({ ...f, main: null }));
    expect(failing(ready({ gateFiles: bootstrap }))).toEqual([]);
    expect(detail(ready({ gateFiles: bootstrap }), "gate-integrity")).toMatch(/main has no gate yet/);
  });

  it("refuses when main has only part of the gate", () => {
    const partial = sameGate().map((f, k) => (k === 0 ? { ...f, main: null } : f));
    expect(failing(ready({ gateFiles: partial }))).toEqual(["gate-integrity"]);
  });
});

describe("merge readiness: every commit Graphify posted a finding on is in the finding's ledger entry (NEXORA-OP-1 §11.4; NX-AUD-046)", () => {
  const POSTED = "4".repeat(64);
  const LATER = "5".repeat(64);
  /** A ledger whose one entry (KEY_FIXED, resolved) records exactly `heads`. */
  const recordedOn = (...heads: string[]): Ledger => {
    const l = ledger();
    return { ...l, entries: l.entries.map((e) => ({ ...e, heads })) };
  };
  /** An inline comment of Graphify's, with every field the triage reads. */
  const posted = (commit: string, key = KEY_FIXED, over: Record<string, unknown> = {}) => ({
    user: { login: GRAPHIFY_BOT },
    body: marker(key),
    path: "src/x.ts",
    commit_id: commit,
    original_commit_id: commit,
    created_at: "2026-12-20T10:00:00Z",
    html_url: `https://github.com/${REPO}/pull/${N}#discussion_r1`,
    ...over,
  });
  const triaged = (reviewComments: ReviewComment[], l: Ledger): string => {
    const input = ready({ reviewComments, ledger: l });
    const other = failing(input).filter((id) => id !== "graphify-triaged");
    expect(other).toEqual([]);
    return failing(input).length === 0 ? "ok" : detail(input, "graphify-triaged");
  };
  const LACKS = "not in the finding's ledger entry (heads)";

  it("refuses a resolved finding re-posted on a later commit, names the key, the commit and the command, and does not call it retryable", () => {
    const comments = [posted(POSTED), posted(LATER)];
    const problem = triaged(comments, recordedOn(POSTED));
    expect(problem).toContain(LACKS);
    expect(problem).toContain(`GF-0001 lacks ${LATER.slice(0, 7)} (key ${KEY_FIXED})`);
    expect(problem).toContain(`npm run graphify:triage -- <review.json> --head ${LATER} --update`);
    expect(problem).not.toContain(POSTED.slice(0, 7));
    expect(evaluateMergeReadiness(ready({ reviewComments: comments, ledger: recordedOn(POSTED) })).retryable).toBe(false);
    expect(triaged(comments, recordedOn(POSTED, LATER))).toBe("ok");
  });

  it("is satisfied by what the named command records, for a known key, a new key and a finding on several commits", () => {
    const comments = [posted(POSTED), posted(LATER), posted(LATER, KEY_UNKNOWN, { body: marker(KEY_UNKNOWN).replace("something", "another defect") })];
    let recorded = recordedOn("abcdef1");
    expect(triaged(comments, recorded)).toContain(LACKS);
    for (const review of parseReviews(comments)) recorded = recordRegistry(recorded, recordReview(recorded, review, "2026-12-20"), review, "2026-12-20");
    // The new finding is open until it is resolved; no commit is missing any more.
    const open = triaged(comments, recorded);
    expect(open).toContain("ledger entries still open: GF-0002");
    expect(open).not.toContain(LACKS);
    const resolved = parseLedger({
      ...recorded,
      entries: recorded.entries.map((e) => (e.status === "open" ? { ...e, status: "fixed", resolution: "fixed in the code", evidence: ["test:tests/x.test.ts › y"] } : e)),
    });
    expect(triaged(comments, resolved)).toBe("ok");
  });

  it("judges a comment at the commit it was made on: an outdated one, or one on a commit the PR no longer lists, needs that commit only", () => {
    // GitHub moves commit_id along with later pushes, and keeps a comment whose commit was force-pushed away.
    const outdated = [posted(POSTED, KEY_FIXED, { commit_id: HEAD })];
    expect(triaged(outdated, recordedOn(POSTED))).toBe("ok");
    expect(triaged(outdated, recordedOn(HEAD))).toContain(`--head ${POSTED} --update`);
  });

  it("asks nothing for a finding a review only carries in its summary, nor for a head that only records the triage", () => {
    // The head's review reports the finding in its summary; its one comment is on the commit it was first posted on.
    const carriedOver: Review = { user: { login: GRAPHIFY_BOT }, commit_id: HEAD, body: `Still open: ${marker(KEY_FIXED)}`, submitted_at: SETTLED };
    const input = ready({ reviews: [inlineReview(), carriedOver], reviewComments: [posted(POSTED)], ledger: recordedOn(POSTED) });
    expect(failing(input)).toEqual([]);
    // The commit after POSTED changes only the ledger: the head counts as reviewed, and its own SHA is in no entry.
    const ledgerOnly = ready({
      checkRuns: [run(VERIFY_CHECK)],
      prCommitRuns: [{ sha: POSTED, checkRuns: [run(GRAPHIFY_CHECK, "neutral", "completed", ofThisPr)] }],
      reviews: [inlineReview(POSTED)],
      reviewComments: [posted(POSTED)],
      ledger: recordedOn(POSTED),
      sinceReviewed: sinceOf(POSTED),
    });
    expect(failing(ledgerOnly)).toEqual([]);
  });

  it("checks every finding of a comment that carries several, and the triage lists the ones it cannot record", () => {
    const l = carriedLedger();
    const [first, second] = [KEYS[0] ?? "", KEYS[1] ?? ""];
    const twoEntries: Ledger = parseLedger({
      ...l,
      entries: [
        { ...l.entries[0], graphifyKeys: [first], heads: [POSTED] },
        { ...l.entries[0], id: "GF-0002", title: "another finding", graphifyKeys: [second], heads: [LATER] },
      ],
    });
    const both = posted(POSTED, first, { body: `${marker(first)}\n\n${marker(second)}` });
    const problem = triaged([both], twoEntries);
    expect(problem).toContain(`GF-0002 lacks ${POSTED.slice(0, 7)} (key ${second})`);
    expect(problem).not.toContain("GF-0001");
    const [review] = parseReviews([both]);
    expect(review?.findings.map((f) => f.key)).toEqual([first]);
    expect(review?.unparsed).toEqual([expect.stringContaining(second)]);
    // The named command records only the first key, so the refusal also says what to do then, and doing it satisfies the gate.
    if (!review) throw new Error("no review parsed");
    expect(triaged([both], recordReview(twoEntries, review, "2026-12-20"))).toBe(problem);
    expect(problem).toContain("(a comment without an author, a further key in one comment or a title it cannot read), add it to the entry's heads by hand");
    const byHand = twoEntries.entries.map((e) => (e.id === "GF-0002" ? { ...e, heads: [...e.heads, POSTED] } : e));
    expect(triaged([both], { ...twoEntries, entries: byHand })).toBe("ok");
  });

  it("counts only Graphify's comments, whose commits the triage can record; a comment without an author counts too (fail closed)", () => {
    const l = recordedOn(POSTED);
    for (const login of [VIEWER, "someone"]) expect(triaged([posted(POSTED), posted(LATER, KEY_FIXED, { user: { login } })], l)).toBe("ok");
    expect(triaged([posted(LATER, KEY_FIXED, { user: null })], l)).toContain(LACKS);
    expect(triaged([posted(LATER, KEY_FIXED, { user: undefined })], l)).toContain(LACKS);
    // The triage records nothing for it, so its commit is added to `heads` by hand (GRAPHIFY-LEDGER.md, Posted commits).
    expect(parseReviews([posted(LATER, KEY_FIXED, { user: null })])).toEqual([]);
    expect(triaged([posted(LATER, KEY_FIXED, { user: null })], recordedOn(POSTED, LATER))).toBe("ok");
    // The other conditions still read every comment: an unknown key in anyone's comment refuses as before.
    expect(triaged([posted(LATER, KEY_UNKNOWN, { user: { login: "someone" } })], l)).toContain("Graphify findings not in the ledger");
  });

  it("says what to do about a key in no ledger entry that the named command does not record, and doing it satisfies the gate", () => {
    const l = recordedOn(POSTED);
    const further = posted(POSTED, KEY_FIXED, { body: `${marker(KEY_FIXED)}\n\n${marker(KEY_UNKNOWN)}` });
    const unrecordable = [further, posted(POSTED, KEY_UNKNOWN, { user: null }), posted(POSTED, KEY_UNKNOWN, { user: { login: "someone" } })];
    for (const comment of unrecordable) {
      const problem = triaged([comment], l);
      expect(problem).toContain(`Graphify findings not in the ledger: ${KEY_UNKNOWN} (on ${POSTED.slice(0, 7)})`);
      // What the named command records leaves the refusal as it was.
      let recorded = l;
      for (const review of parseReviews([comment])) recorded = recordReview(recorded, review, "2026-12-20");
      expect(triaged([comment], recorded)).toBe(problem);
      expect(problem).toContain(
        "if the triage does not record a key (a comment without an author or from another account, a further key in one comment or a title it cannot read), check the comment and record the key and the commit in the ledger by hand",
      );
      const added = l.entries.map((e) => ({ ...e, id: "GF-0002", title: "another finding", graphifyKeys: [KEY_UNKNOWN], heads: [POSTED] }));
      expect(triaged([comment], parseLedger({ ...l, entries: [...l.entries, ...added] }))).toBe("ok");
    }
  });

  it("names every commit a key in no ledger entry was posted on, each with its triage command", () => {
    const problem = triaged([posted(POSTED, KEY_UNKNOWN), posted(LATER, KEY_UNKNOWN), posted(LATER, KEY_UNKNOWN)], recordedOn(POSTED));
    expect(problem).toContain(`${KEY_UNKNOWN} (on ${POSTED.slice(0, 7)}, ${LATER.slice(0, 7)})`);
    for (const commit of [POSTED, LATER]) expect(problem.split(`--head ${commit} --update`)).toHaveLength(2);
  });

  it("does not take a shortened commit in the entry for the posted one: it could stand for two commits", () => {
    const twin = `${POSTED.slice(0, 7)}${LATER.slice(7)}`;
    const problem = triaged([posted(POSTED), posted(twin)], recordedOn(POSTED.slice(0, 7)));
    for (const commit of [POSTED, twin]) expect(problem).toContain(`--head ${commit} --update`);
    expect(triaged([posted(POSTED), posted(twin)], recordedOn(POSTED, twin))).toBe("ok");
  });

  it("names a pair posted twice once", () => {
    expect(triaged([posted(LATER), posted(LATER)], recordedOn(POSTED)).split("GF-0001 lacks")).toHaveLength(2);
  });

  describe("replayed on the findings Graphify posted on this repository's merged PRs", () => {
    const recorded = z
      .object({ posted: z.record(z.string(), z.record(z.string(), z.array(z.string()))) })
      .parse(JSON.parse(readFileSync(new URL("./fixtures/graphify-posted-findings.json", import.meta.url), "utf8"))).posted;
    const repoLedger = parseLedger(JSON.parse(readFileSync(new URL(`../${LEDGER_PATH}`, import.meta.url), "utf8")));
    const commentsOf = (number: string) => Object.entries(recorded[number] ?? {}).flatMap(([commit, keys]) => keys.map((key) => posted(commit, key)));
    const missing = (number: string, l: Ledger) => detail(ready({ reviewComments: commentsOf(number), ledger: l }), "graphify-triaged");

    it.each([
      ["1", 46],
      ["2", 10],
      ["3", 9],
    ])("accepts PR #%s: each of its %i findings is recorded on the commit it was posted on", (number, count) => {
      expect(commentsOf(number)).toHaveLength(count);
      expect(missing(number, repoLedger)).not.toMatch(/not in the (?:finding's )?ledger/);
    });

    it("would have refused PR #2 had the triage of one of its reviews not been recorded", () => {
      const [lost = ""] = Object.keys(recorded["2"] ?? {});
      const without = { ...repoLedger, entries: repoLedger.entries.map((e) => ({ ...e, heads: e.heads.filter((h) => h !== lost) })) };
      expect(missing("2", without)).toContain(`--head ${lost} --update`);
    });
  });
});
