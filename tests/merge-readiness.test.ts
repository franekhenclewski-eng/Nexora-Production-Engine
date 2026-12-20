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
  REQUIRED_RULE_TYPES,
  VERIFY_CHECK,
  evaluateMergeReadiness,
  type BranchRule,
  type CheckRun,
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

  it("treats a queued Graphify review as not ready but retryable", () => {
    const input = ready({ pr: pr({ mergeable_state: "unstable" }), checkRuns: [run(VERIFY_CHECK), run(GRAPHIFY_CHECK, null, "queued")], reviewComments: [] });
    const result = evaluateMergeReadiness(input);
    expect(result.ready).toBe(false);
    expect(result.retryable).toBe(true);
    expect(failing(input)).toEqual(["checks-complete", "graphify-reviewed", "mergeable"]);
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

  it("refuses an unknown Graphify key on the head and ignores one on an older commit", () => {
    const older: ReviewComment[] = [{ body: marker(KEY_UNKNOWN), commit_id: OLD_HEAD }, { body: marker(KEY_FIXED), commit_id: HEAD }];
    expect(failing(ready({ reviewComments: older }))).toEqual([]);
    const onHead: ReviewComment[] = [...older, { body: marker(KEY_UNKNOWN), commit_id: HEAD }];
    const result = evaluateMergeReadiness(ready({ reviewComments: onHead }));
    const triaged = result.conditions.find((c) => c.id === "graphify-triaged");
    expect(triaged?.ok).toBe(false);
    expect(triaged?.detail).toContain(KEY_UNKNOWN);
    expect(triaged?.detail).toContain(`npm run graphify:triage -- <file> --head ${HEAD} --update`);
    expect(result.retryable).toBe(false);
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

describe("merge readiness: check runs count only from the expected app", () => {
  const lookAlike = (name: string, conclusion = "success"): CheckRun => run(name, conclusion, "completed", { app: { id: 999, slug: "someone-else" } });

  it("refuses a 'Graphify' run from another app, alone or next to the real one", () => {
    const alone = ready({ checkRuns: [run(VERIFY_CHECK), { ...lookAlike(GRAPHIFY_CHECK), app: ACTIONS }] });
    expect(failing(alone)).toEqual(["graphify-reviewed"]);
    expect(detail(alone, "graphify-reviewed")).toMatch(/not from graphify-labs/);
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

describe("merge readiness: protected paths and the gate that runs", () => {
  it.each([
    ".claude/settings.json",
    ".claude/skills/nexora-pr-lifecycle/SKILL.md",
    "scripts/hooks/guard-git.mjs",
    "scripts/check-policy.mjs",
    ".github/workflows/ci.yml",
    "src/github/merge-readiness.ts",
    "src/quality/graphify-ledger.ts",
    "docs/policy/OPERATING-POLICY.md",
    "package.json",
  ])("refuses a PR that changes %s (needs the user's go-ahead)", (filename) => {
    const input = ready({ changedFiles: [{ filename: "src/x.ts" }, { filename }] });
    expect(failing(input)).toEqual(["protected-paths"]);
    expect(detail(input, "protected-paths")).toMatch(/explicit go-ahead.*§2\.5/);
    expect(evaluateMergeReadiness(input).retryable).toBe(false);
  });

  it("checks the old name of a renamed file, and matches directories only as whole path segments", () => {
    expect(failing(ready({ changedFiles: [{ filename: "scripts/old-hook.mjs", previous_filename: "scripts/hooks/guard-git.mjs" }] }))).toEqual(["protected-paths"]);
    expect(failing(ready({ changedFiles: [{ filename: "src/githubber.ts" }, { filename: "docs/policy-notes.md" }, { filename: "package.json.bak" }] }))).toEqual([]);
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

  it.each(["", "not a url", "https://github.com/owner", "https://github.com/ow ner/re;po"])("rejects %j", (url) => {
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
  }

  const GATE = "// the gate";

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
        if (endpoint.includes("/check-runs?")) {
          const runs = options.checkRuns ?? [run(VERIFY_CHECK), run(GRAPHIFY_CHECK)];
          return JSON.stringify({ total_count: runs.length, check_runs: endpoint.endsWith("page=1") ? runs : [] });
        }
        if (endpoint.includes("/status?")) return JSON.stringify({ state: "pending", statuses: [] });
        if (endpoint.includes("/reviews?")) return JSON.stringify(endpoint.endsWith("page=1") ? (options.reviews ?? [inlineReview()]) : []);
        if (endpoint.includes("/comments?")) return JSON.stringify([]);
        if (endpoint.includes("/files?")) return JSON.stringify(endpoint.endsWith("page=1") ? [{ filename: "src/x.ts", status: "modified" }] : []);
        if (endpoint.endsWith("rules/branches/main")) return JSON.stringify(RULES);
        if (endpoint.includes("/contents/docs/quality/graphify-ledger.json?ref=")) return JSON.stringify(ledger());
        if (/\/contents\/src\/.+\?ref=main$/.test(endpoint)) {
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

  it("reports usage errors with exit 2 and calls nothing", () => {
    const f = fake();
    expect(runMergePr(["1", "--admin"], f.io)).toBe(2);
    expect(f.calls).toEqual([]);
  });
});
