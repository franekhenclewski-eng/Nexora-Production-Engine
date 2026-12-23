// NEXORA-OP-1 §2.5 after the full-merge-autonomy amendment (user decision, 2026-12-20): the agent merges every ready
// PR it opened itself, through `npm run merge-pr`, permission-core PRs included, with no go-ahead from the user. The
// go-ahead machinery (the permission-core condition, --user-authorized, the go-ahead PR comment, the ledger's
// independent-review records) is gone; the quality conditions stay and a PR opened by another account is left to the
// user. These tests check the policy and its restatements say exactly that, and fail on the old wording and on a
// per-PR approval in the other wordings tests/merge-approval.ts covers (its APPROVAL and USER_DECIDES lists; a wording
// outside them is not caught).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GATE_FILES } from "../src/github/merge-readiness.js";
import { mergeApprovals, sentencesOf } from "./merge-approval.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const POLICY = read("docs/policy/OPERATING-POLICY.md");
const norm = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The text of the section that starts at `heading` (a line start) and ends before `next`. */
function section(text: string, heading: string, next: string): string {
  const start = text.indexOf(heading);
  if (start < 0) throw new Error(`section not found: ${heading}`);
  const end = text.indexOf(next, start + heading.length);
  return text.slice(start, end < 0 ? undefined : end);
}

const s25 = (text: string): string => section(text, "\n### 2.5 Merging into `main`", "\n## 3. ");
/** The policy after its header table: the rules themselves, without the amendment history. */
const policyBody = (text: string): string => text.slice(text.indexOf("\n## 1. "));
/**
 * The policy's rules without the history passage in §2.5 that records what the amendment removed: from "**Removed with
 * the go-ahead**" to the first "ledger has no independent-review records." (tests/graphify-ledger.test.ts checks the
 * passage word for word). The rest of that paragraph is rules and is checked.
 */
const rulesOnly = (text: string): string =>
  policyBody(text).replace(/\*\*Removed with the go-ahead\*\*[^]*?ledger has no independent-review records\./, " ");

/** The header table's "Amended" rows. */
function amendedRows(text: string): string[] {
  return text.split("\n").filter((line) => /^\|\s*Amended\s*\|/.test(line));
}

/** The row of the full-merge-autonomy amendment. */
const autonomyRow = (text: string): string[] => amendedRows(text).filter((row) => /full merge autonomy/.test(row));
/**
 * Wording of the go-ahead route that the full-merge-autonomy amendment removed. Whole words only, so that ordinary
 * words such as "independent reviewer" are not taken for the removed `independentReviews` route, and "go-ahead" with
 * its hyphen, as every governing document spells it, so that an ordinary "we go ahead with …" is not either. The
 * ordinary phrase "independent review" (singular) still matches: a later row that uses it must be listed in
 * REVIEWED_LATER_ROWS although it may not mean the removed `independentReviews` route. That over-match is kept on
 * purpose, because it fails safe (a row is reported, never passed).
 */
const REMOVED_RULE = /\b(?:user-authorized|independent ?reviews?|protected[- ]paths?|go-ahead)\b/i;
const SUPERSEDED = /superseded by the full-merge-autonomy amendment of 2026-12-20 below/;
/**
 * Amended rows after the autonomy row that a reviewer has read and accepted although they mention the removed route
 * (for example to record it as history). None so far. A later row is not judged by its wording, since no word list
 * tells a row that records the removal from one that restores it ("removed on 2026-12-20, is again required"): it
 * passes only when its exact text is listed here, so a later mention of the route needs a deliberate, reviewed edit.
 */
const REVIEWED_LATER_ROWS: readonly string[] = [];
/**
 * The Amended rows up to and including the autonomy row are history and are frozen: the SHA-256 of their exact lines,
 * joined by "\n". A row put in among them, or an edit of one (the autonomy row included), changes it, so the route
 * cannot come back above the autonomy row or inside it either; a reviewed change to that history updates this digest
 * in the same diff.
 */
const HISTORY_ROWS = 13;
const HISTORY_DIGEST = "a98a1e6b4d0cac519e5f148c2209029aab7424b95635b5459261568e33140e2c";
const historyDigest = (rows: string[], autonomyAt: number): string =>
  createHash("sha256").update(rows.slice(0, autonomyAt + 1).join("\n")).digest("hex");
/**
 * The Amended rows that mention the removed route without being accounted for: a row before the autonomy row (at
 * `autonomyAt`) needs the superseded marker; a row after it must be listed, verbatim, in `reviewed`. The autonomy row
 * itself is the removal.
 */
function unmarkedRemovedRouteRows(rows: string[], autonomyAt: number, reviewed: readonly string[] = REVIEWED_LATER_ROWS): string[] {
  return rows.filter(
    (row, k) => k !== autonomyAt && REMOVED_RULE.test(row) && (k < autonomyAt ? !SUPERSEDED.test(row) : !reviewed.includes(row)),
  );
}

/** Documents that restate the merge conditions (NEXORA-OP-1 §9 and the docs that describe the gate). */
const RESTATEMENTS = [
  "CLAUDE.md",
  "docs/workflows/PR-LIFECYCLE.md",
  "docs/quality/GUARD-RAILS.md",
  "docs/STATUS.md",
  ".claude/skills/nexora-pr-lifecycle/SKILL.md",
  ".claude/agents/nexora-pr-steward.md",
];

describe("NEXORA-OP-1 §2.5: full merge autonomy (user decision, 2026-12-20)", () => {
  it("the agent merges every ready PR it opened itself, permission-core PRs included, with no go-ahead", () => {
    const text = norm(s25(POLICY));
    expect(text).toMatch(/The agent merges every ready pull request it opened into `main` itself, without asking, \*\*only\*\* through the gated command `npm run merge-pr/);
    expect(text).toMatch(/PRs that change the policy, the guard hook, the gate, CI, `\.claude` settings or `package\.json` scripts/);
    expect(text).toMatch(/\*\*no go-ahead from the user is needed or asked for\*\*/);
    expect(text).toMatch(/PR #2 is the last PR opened by the agent that the user merges by hand/);
  });

  it("keeps the quality conditions and adds the author condition (opened by the account the gate runs as)", () => {
    const text = norm(s25(POLICY));
    for (const condition of [
      /the PR is open, not a draft and not merged; its base is `main`; its head branch is in this repository \(no forks\)/,
      /the PR was \*\*opened by the account the gate runs as\*\* \(the PR's `user\.login` equals the login `GET \/user` returns\)/,
      /a PR opened by anyone else is never merged by the agent — the user merges those/,
      /exactly that head SHA is merged/,
      /`main` is protected on the server/,
      /gate integrity: the gate that runs is `main`'s own/,
      /every Verify run \(from the app the ruleset requires\) succeeded; no check failed/,
      /\*\*the head \(H\) has its own settled review\*\*, made for this PR/,
      /\*\*the newest commit of the PR with such a review \(R\) is an ancestor of H and the only path that differs between R's tree and H's tree is the ledger\*\*/,
      /the merge waits \(retryable, exit 3\) while Graphify's run on H is queued or in progress, and after that it is refused \(exit 1\): wait for Graphify's own review of the head/,
      /an older review never stands in for it \(fail closed\)/,
      /the ledger has no open entries/,
      /GitHub reports the PR mergeable and clean/,
      /After the merge request the gate reads the PR again and reports the state it reads, never a guess \(GF-0051\)/,
      /exit 0 merged at the evaluated head; exit 1 not merged/,
      /exit 2 nothing merged before the request/,
      /exit 3 only retryable conditions fail/,
      /raw merge commands, the GitHub UI or the MCP merge tool \(they stay denied by the deny rules in `\.claude\/settings\.json` and by the guard hook\)/,
      /merging a PR opened by another account \(the user merges those\)/,
    ])
      expect(text).toMatch(condition);
  });

  it("has no go-ahead machinery left: no --user-authorized, no go-ahead comment, no protected paths, no independent-review records", () => {
    const section25 = s25(POLICY);
    const text = norm(section25);
    // The old go-ahead procedure and its comment step.
    expect(text).not.toMatch(/--user-authorized/);
    expect(section25).not.toMatch(/\n4\. Before the merge call the gate posts a comment on the PR/);
    expect(text).not.toMatch(/The user's go-ahead for such a PR/);
    expect(text).not.toMatch(/lifts the protected-paths condition/);
    // The old protected-path list and the lockfile bin providers.
    expect(text).not.toMatch(/The gate refuses \("protected-paths"\)/);
    expect(text).not.toMatch(/`scripts\/hooks\/`, `scripts\/check-policy\.mjs`, `scripts\/merge-pr\.mjs`/);
    expect(text).not.toMatch(/the provider of a tool's bin \(`tsx`, `node`/);
    expect(text).not.toMatch(/carries a permission key \(`allowed-tools`/);
    // The old independent-review route.
    expect(text).not.toMatch(/independentReviews/);
    expect(text).not.toMatch(/\(b\) report the head to the user/);
    // Nowhere in the rules (outside the amendment history) is the go-ahead route still offered in its old phrases; any
    // other wording tests/merge-approval.ts covers is checked by "the policy body ... asks for no go-ahead" (mergeApprovals).
    const body = norm(policyBody(POLICY));
    expect(body).not.toMatch(/--user-authorized/);
    expect(body).not.toMatch(/independentReviews/);
    expect(body).not.toMatch(/explicit go-ahead for (?:that|the|this) PR and (?:that |the )?head/);
    expect(body).not.toMatch(/separate last paragraph that asks for it/);
  });

  it("the removal is stated once, with what went and why", () => {
    const text = norm(s25(POLICY));
    expect(text).toMatch(/\*\*Removed with the go-ahead\*\* \(user decision, 2026-12-20\)/);
    expect(text).toMatch(/All of that is gone: the gate has no permission-core condition/);
    // The protected paths also kept a PR's own CI, check:policy, wrapper and
    // merge-pr script from checking that PR; the policy says so instead of claiming they only served the go-ahead.
    expect(text).not.toMatch(/only served the go-ahead|served only the go-ahead/);
    expect(text).toMatch(/The protected paths also did something else: they kept the agent from merging on its own a PR that changes `ci\.yml`, `check:policy`, the wrapper or the `merge-pr` script/);
    expect(text).toMatch(/no go-ahead option and no go-ahead comment, and the ledger has no independent-review records/);
  });

  it("§2.3, §3, §7, §8a and §11 agree: no go-ahead before a merge", () => {
    const s23 = norm(section(POLICY, "\n### 2.3 Pull request lifecycle", "\n### 2.4 "));
    expect(s23).toMatch(/merge \(§2\.5: the agent merges every ready PR it opened itself, through the gate, with no go-ahead from the user\)/);
    const s3 = norm(section(POLICY, "\n## 3. Prohibited", "\n## 4. "));
    expect(s3).toMatch(/permission-core PRs included, with no go-ahead\); a PR opened by another account is left to the user/);
    expect(s3).not.toMatch(/--user-authorized/);
    const ready = POLICY.split("\n").find((line) => line.startsWith("| `READY TO MERGE — ALL REQUIRED CHECKS SATISFIED`")) ?? "";
    expect(ready).toMatch(/the agent merges it through §2\.5 itself, permission-core PRs included, with no go-ahead/);
    expect(ready).not.toMatch(/explicit go-ahead/);
    const s8a = norm(section(POLICY, "\n### 8a. A report after every stage", "\n## 9. "));
    expect(s8a).toMatch(/A merge needs no request to the user \(§2\.5\)/);
    expect(s8a).not.toMatch(/go-ahead/);
    const s11 = norm(section(POLICY, "\n## 11. Mandatory compatibility verification", "\n## 12. "));
    expect(s11).not.toMatch(/\(b\) the user's \*\*explicit go-ahead/);
    expect(s11).toMatch(/Nothing else stands in for it at the gate: not a review the agent records, not a go-ahead/);
  });

  it("one Amended row records full merge autonomy; the older rows that describe the removed rule say they are superseded", () => {
    const rows = amendedRows(POLICY);
    const autonomy = autonomyRow(POLICY);
    expect(autonomy).toHaveLength(1);
    // It comes after every row it supersedes ("below"); later amendments may follow it.
    const autonomyAt = rows.indexOf(autonomy[0] ?? "");
    expect(autonomyAt).toBeGreaterThan(-1);
    // Every row it supersedes says so and comes before it; a later row mentions the removed rule only once a reviewer
    // has listed its exact text (REVIEWED_LATER_ROWS).
    const superseded = rows.flatMap((row, k) => (SUPERSEDED.test(row) ? [k] : []));
    expect(superseded.length).toBeGreaterThan(0);
    expect(superseded.every((k) => k < autonomyAt)).toBe(true);
    expect(autonomy[0]).toMatch(/2026-12-20 — §2\.3\/§2\.5\/§3\/§7\/§8a\/§11/);
    expect(autonomy[0]).toMatch(/on the user's explicit instruction/);
    expect(autonomy[0]).toMatch(/the go-ahead machinery is removed/);
    expect(autonomy[0]).toMatch(/opened by the account the gate runs as/);
    expect(autonomy[0]).toMatch(/PR #2 is the last PR opened by the agent that the user merges by hand/);
    expect(autonomy[0]).toMatch(/Gate integrity compares only the three gate files with `main`'s/);
    // Every earlier row that describes the go-ahead route stays as history, marked superseded.
    const older = rows.slice(0, autonomyAt).filter((row) => REMOVED_RULE.test(row));
    expect(older.length).toBeGreaterThanOrEqual(5);
    // Every row before the autonomy row that mentions the removed route is marked superseded; a later one is reviewed.
    expect(unmarkedRemovedRouteRows(rows, autonomyAt)).toEqual([]);
    // The history up to and including the autonomy row is frozen, so no row above it and no edit of it brings the route back.
    expect(autonomyAt + 1).toBe(HISTORY_ROWS);
    expect(historyDigest(rows, autonomyAt)).toBe(HISTORY_DIGEST);
  });

  it("the frozen history catches a row put in above the autonomy row and an edit of the autonomy row", () => {
    const rows = amendedRows(POLICY);
    const autonomyAt = rows.indexOf(autonomyRow(POLICY)[0] ?? "");
    expect(historyDigest(rows, autonomyAt)).toBe(HISTORY_DIGEST);
    // A row above the autonomy row that carries the superseded marker yet restores the route passes the marker check,
    // and is caught by the digest (and the row count).
    const above = "| Amended   | 2026-12-20 — §2.5: the go-ahead route, superseded by the full-merge-autonomy amendment of 2026-12-20 below, is again required |";
    const inserted = [...rows.slice(0, autonomyAt), above, ...rows.slice(autonomyAt)];
    expect(unmarkedRemovedRouteRows(inserted, autonomyAt + 1)).toEqual([]);
    expect(historyDigest(inserted, autonomyAt + 1)).not.toBe(HISTORY_DIGEST);
    // The autonomy row is exempt from the route check; an edit of it is caught by the digest.
    const edited = rows.map((row, k) => (k === autonomyAt ? row.replace(/ \|$/, " The go-ahead (`--user-authorized`) is again required. |") : row));
    expect(edited[autonomyAt]).not.toBe(rows[autonomyAt]);
    expect(unmarkedRemovedRouteRows(edited, autonomyAt)).toEqual([]);
    expect(historyDigest(edited, autonomyAt)).not.toBe(HISTORY_DIGEST);
    // A row appended after the autonomy row leaves the frozen history as it is: the reviewed list judges it.
    expect(historyDigest([...rows, "| Amended   | 2026-12-22 — §11: wording. |"], autonomyAt)).toBe(HISTORY_DIGEST);
  });

  it("the superseded marker is written once, as SUPERSEDED, and every check reuses it", () => {
    // A second copy of the marker regex could drift from SUPERSEDED, so that the helper and an assertion classify rows
    // differently (GF-0066). Test rows may still quote the marker words as text.
    const source = read("tests/merge-gate-policy-text.test.ts");
    const literal = ["/", SUPERSEDED.source, "/"].join("");
    expect(source.split(literal)).toHaveLength(2);
    expect(source).toContain(`const SUPERSEDED = ${literal};`);
  });

  it("a later Amended row that mentions the removed route is caught unless a reviewer listed its exact text", () => {
    const rows = amendedRows(POLICY);
    const autonomyAt = rows.indexOf(autonomyRow(POLICY)[0] ?? "");
    const stray = "| 2026-12-22 — §2.5: a merge of a permission-core PR runs `merge-pr -- <n> --user-authorized`. |";
    const later = [...rows.slice(0, autonomyAt + 1), stray, ...rows.slice(autonomyAt + 1)];
    expect(unmarkedRemovedRouteRows(later, autonomyAt)).toEqual([stray]);
    const appended = [...rows, "| 2026-12-22 — §2.5: protected paths need the user's go-ahead. |"];
    expect(unmarkedRemovedRouteRows(appended, autonomyAt)).toHaveLength(1);
    // A later row is judged by the reviewed list, not by its words: the policy's own superseded rows put after the
    // autonomy row without their marker (they say "no longer" or "is removed"), and other spellings of the route, are caught.
    const marker = new RegExp(` — its [a-z-]+ route ${SUPERSEDED.source}`);
    const revived = rows.slice(0, autonomyAt).filter((row) => marker.test(row) && /no longer/.test(row)).map((row) => row.replace(marker, ""));
    expect(revived.length).toBeGreaterThanOrEqual(2);
    expect(unmarkedRemovedRouteRows([...rows, ...revived], autonomyAt)).toEqual(revived);
    const variants = [
      "| 2026-12-22 — §2.5: a permission-core PR again needs the user's go-ahead (`--user-authorized`); the merge comment is removed. |",
      "| 2026-12-22 — §2.5: Go-ahead restored: protected-paths PRs need `user-authorized` words. |",
    ];
    expect(unmarkedRemovedRouteRows([...rows, ...variants], autonomyAt)).toEqual(variants);
    // Whole words only: an ordinary "independent reviewer" or "go-aheads" is not the removed route; `independentReviews` is.
    const ordinary = ["| 2026-12-22 — §11: the independent reviewer's comment and the user's go-aheads on releases are now optional. |"];
    expect(unmarkedRemovedRouteRows([...rows, ...ordinary], autonomyAt)).toEqual([]);
    const field = ["| 2026-12-22 — §11: the ledger's `independentReviews` count again. |"];
    expect(unmarkedRemovedRouteRows([...rows, ...field], autonomyAt)).toEqual(field);
    // The singular "independent review" is reported too, on purpose (it fails safe): such a row needs listing.
    const singular = ["| 2026-12-22 — §11: an independent review of PR #4 found nothing. |"];
    expect(unmarkedRemovedRouteRows([...rows, ...singular], autonomyAt)).toEqual(singular);
    // "go-ahead" only with its hyphen: an ordinary "we go ahead with …" is not the route.
    const goAhead = ["| 2026-12-22 — §11: we go ahead with the release checklist. |"];
    expect(unmarkedRemovedRouteRows([...rows, ...goAhead], autonomyAt)).toEqual([]);
    // A later row is not judged by its wording: one that carries a history marker is caught whether it records the
    // removal or restores the route, however it is phrased, until a reviewer lists its exact text.
    const marked = [
      "| 2026-12-22 — §2.5: the go-ahead route is restored; \"removed on 2026-12-20\" is false. |",
      "| 2026-12-22 — §2.5: the `--user-authorized` route, removed on 2026-12-20, applies again. |",
      "| 2026-12-22 — §2.5: protected paths, superseded by the full-merge-autonomy amendment of 2026-12-20, are reinstated. |",
      "| 2026-12-22 — §2.5: the go-ahead route, removed on 2026-12-20, is again required. |",
      "| 2026-12-22 — §2.5: the `--user-authorized` route, removed on 2026-12-20, stays out. |",
    ];
    expect(unmarkedRemovedRouteRows([...rows, ...marked], autonomyAt)).toEqual(marked);
    // Listed verbatim by a reviewer, a later mention passes; a reworded copy of a listed row does not.
    const recorded = "| 2026-12-22 — §2.5: the `--user-authorized` route, removed on 2026-12-20, stays out. |";
    expect(unmarkedRemovedRouteRows([...rows, recorded], autonomyAt, [recorded])).toEqual([]);
    const reworded = recorded.replace("stays out", "is again required");
    expect(unmarkedRemovedRouteRows([...rows, reworded], autonomyAt, [recorded])).toEqual([reworded]);
    // An earlier row needs the superseded marker itself; "removed" alone does not do there.
    const early = ["| 2026-12-19 — §2.5: the go-ahead route is removed. |", ...rows];
    expect(unmarkedRemovedRouteRows(early, autonomyAt + 1)).toHaveLength(1);
  });

  it("PR scope (2026-12-22): independent topics may share a PR, dependent and risky ones keep their own", () => {
    const rows = amendedRows(POLICY).filter((row) => /2026-12-22 — §2\.3\/§8a: PR scope widened/.test(row));
    expect(rows).toHaveLength(1);
    const policy = norm(POLICY);
    expect(policy).toContain("A PR carries one concrete topic, or several topics that do not depend on each other");
    // The operative §2.3 sentence, not the Amended row that repeats its last words.
    expect(policy).toContain(
      "Topics that depend on each other's result, and risky changes (the guard hook, the gate files, one phase of a phased change), keep their own PR.",
    );
    expect(policy).toContain("whether that topic gets its own PR or which bundle it joins");
    expect(policy).not.toMatch(/Work that spans several topics is split into separate PRs/);
    const claude = norm(read("CLAUDE.md"));
    expect(claude).toContain("One topic per PR, or a bundle of independent topics");
    expect(claude).toContain("Dependent or risky changes (guard hook, gate files, a phase of a phased change) keep their own PR.");
    expect(claude).not.toMatch(/\*\*One concrete topic per PR\*\*/);
  });

  it("branch cleanup (2026-12-22): every merge is followed by it, and ignored files are checked before a worktree goes", () => {
    const rows = amendedRows(POLICY).filter((row) => /2026-12-22 — §2\.5\/§3: after every merge the agent cleans up/.test(row));
    expect(rows).toHaveLength(1);
    const policy = norm(POLICY);
    expect(policy).toContain("local branches whose every commit is in `origin/main`");
    expect(policy).toContain("`git branch -d` and `git worktree remove` without `--force`");
    // Git refuses neither: ignored files (client work in out/) vanish with the worktree.
    expect(policy).toContain("`git worktree remove` deletes git-ignored files without a warning");
    expect(policy).toContain("a worktree that holds `out/` (client-project work), an `.env` file or any other ignored file that cannot be generated again");
    expect(policy).not.toMatch(/forms that refuse to lose work/);
    for (const file of ["CLAUDE.md", "docs/workflows/PR-LIFECYCLE.md"])
      expect(norm(read(file)), file).toMatch(/after checking (?:the|each) worktree for ignored files such as `out\/projects\/`, which git deletes without a warning/);
    expect(policy).toContain(
      "Never deleted: `main`; the head branch of an open PR; a branch with commits that are not in `main`; a branch that someone else created or that the agent cannot identify as its own.",
    );
    // Every document that restates the after-merge steps has the cleanup and not the rule it replaced.
    for (const file of [
      "docs/policy/OPERATING-POLICY.md",
      "CLAUDE.md",
      "docs/workflows/PR-LIFECYCLE.md",
      ".claude/skills/nexora-pr-lifecycle/SKILL.md",
    ]) {
      const text = norm(read(file));
      expect(text, file).toMatch(/clean up the unused branches/);
      expect(text, file).not.toMatch(/and keep the feature branch|Keep the feature branch\./);
    }
  });

  it("the one-topic Amended row names only §2.3 and §8a as amended (§11 is referenced, not amended)", () => {
    const rows = amendedRows(POLICY).filter((row) => /one concrete topic per PR/.test(row));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/2026-12-20 — §2\.3\/§8a \(§11 is referenced, not amended\):/);
    expect(rows[0]).not.toMatch(/§2\.3\/§8a\/§11/);
  });

  it.each(RESTATEMENTS)("%s merges without a go-ahead and names the author condition", (file) => {
    const text = norm(read(file));
    expect(text, file).toMatch(/opened by the account (?:the gate|it) runs as/);
    expect(text, file).not.toMatch(/explicit go-ahead for (?:that|the|this) PR (?:number )?and (?:that |the )?head/);
    expect(text, file).not.toMatch(/merge-pr -- <n> --head <full head SHA> --user-authorized/);
    // Direct checks, with no history exemption: none of these restatements describes the removed route at all, and
    // none ties a merge or a head to the user's approval in a wording tests/merge-approval.ts covers (not only "go-ahead").
    expect(mergeApprovals(read(file)), file).toEqual([]);
    expect(text, file).not.toMatch(/--user-authorized/);
    expect(text, file).not.toMatch(/independentReviews/);
    expect(text, file).not.toMatch(/independent review[^.]{0,80}(?:in|recorded in) the ledger/i);
    expect(text, file).not.toMatch(/still needs? the user's (?:explicit )?go-ahead/i);
    expect(text, file).not.toMatch(/needs? the user's (?:explicit )?go-ahead/i);
  });

  it("the policy body (outside the Amended rows) asks for no go-ahead before a merge", () => {
    // In any wording tests/merge-approval.ts covers: no rule outside the history ties a merge or a head to the user's approval.
    expect(rulesOnly(POLICY)).not.toBe(policyBody(POLICY));
    expect(mergeApprovals(rulesOnly(POLICY))).toEqual([]);
    const body = norm(policyBody(POLICY));
    expect(body).not.toMatch(/--user-authorized/);
    expect(body).not.toMatch(/independentReviews/);
    expect(body).not.toMatch(/needs? the user's (?:explicit )?go-ahead/i);
    expect(body).not.toMatch(/independent review[^.]{0,80}recorded in the ledger (?!could, with that go-ahead, stand in)/i);
  });

  it.each([
    [
      "docs/policy/OPERATING-POLICY.md",
      "The user may still merge any PR themselves.",
      "The user may still merge any PR themselves. A PR that changes the permission core is merged only after the user confirms its head in the conversation.",
    ],
    [
      "CLAUDE.md",
      "a PR opened by anyone else is left to the user.",
      "a PR opened by anyone else is left to the user. No go-ahead is needed except for a PR that changes `docs/policy/` or the hook: that one still needs the user's explicit approval for its head before `npm run merge-pr`.",
    ],
    // Plain rewordings of the removed rule with no approval word (round 7): each must be caught in the real files.
    [
      "CLAUDE.md",
      "a PR opened by anyone else is left to the user.",
      "a PR opened by anyone else is left to the user. Only the user may merge a PR that changes `docs/policy/` or the hook.",
    ],
    [
      ".claude/skills/nexora-pr-lifecycle/SKILL.md",
      "else to the user.\n    The merge needs",
      "else to the user. Ask the user before merging a PR that changes the policy.\n    The merge needs",
    ],
    [
      "docs/workflows/PR-LIFECYCLE.md",
      "\n## 9. CI pipelines",
      "\nA PR that changes `ci.yml` needs the user's permission before the agent merges it.\n\n## 9. CI pipelines",
    ],
    [
      "docs/policy/OPERATING-POLICY.md",
      "The user may still merge any PR themselves.",
      "The user may still merge any PR themselves. The agent merges a permission-core PR only once the user says yes for its head.",
    ],
  ])("a reworded per-PR approval put into %s is caught", (file, from, to) => {
    const original = read(file);
    expect(original.split(from).length, `${file} no longer holds the text the probe replaces`).toBe(2);
    const probe = original.replace(from, to);
    const text = file === "docs/policy/OPERATING-POLICY.md" ? rulesOnly(probe) : probe;
    expect(mergeApprovals(file === "docs/policy/OPERATING-POLICY.md" ? rulesOnly(original) : original)).toEqual([]);
    expect(mergeApprovals(text)).toHaveLength(1);
  });

  it("docs/STATUS.md records PR #2, merged on 2026-12-21, as the last PR opened by the agent that the user merged by hand", () => {
    // PR #2 was merged into main as a202181 on 2026-12-21, so STATUS states it as a past fact, never as a merge to come.
    const status = norm(read("docs/STATUS.md"));
    expect(status).toMatch(/PR #2 \(merged into `main` on 2026-12-21 as a202181\) was the last PR opened by the agent that the user merged by hand/);
    expect(status).toMatch(/PR #2 was the last PR opened by the agent that the user merged by hand/);
    expect(status).not.toMatch(/the user merges PR #2/);
    expect(status).not.toMatch(/PR #2 is the last PR opened by the agent that the user merges by hand/);
  });

  it("no document calls PR #2 the last PR the user merges by hand without saying it is the last one the agent opened", () => {
    // A PR opened by another account is refused by the author condition (exit 1) and merged by the user by hand, so
    // PR #2 is the last of the agent's own PRs the user merges, not the last PR the user merges.
    for (const file of ["docs/policy/OPERATING-POLICY.md", "CLAUDE.md", ...RESTATEMENTS, "README.md"]) {
      const text = norm(read(file));
      expect(text, file).not.toMatch(/last PR the user merges by hand/);
      expect(text, file).not.toMatch(/the last PR the user merges\b/);
    }
  });
});

describe("NEXORA-OP-1 history: the removed go-ahead comment (GF-0052, GF-0053)", () => {
  it("describes the comment only: it records the go-ahead, never states a merge and is reused; no outcome or exit-code rule", () => {
    // The comment is described only in its Amended row now; §2.5 no longer has a step that posts it.
    const rows = amendedRows(POLICY).filter((row) => /§2\.5 step 4/.test(row) && /GF-0052/.test(row) && /GF-0053/.test(row));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/records the user's go-ahead/);
    expect(rows[0]).toMatch(/never states that the PR is merged/);
    expect(rows[0]).not.toMatch(/\bexit\b/i);
    expect(rows[0]).not.toMatch(/reads the PR again/);
    expect(norm(s25(POLICY))).not.toMatch(/posts a comment on the PR/);
  });

  it("an Amended row records the change to the go-ahead comment (GF-0052, GF-0053)", () => {
    const rows = amendedRows(POLICY).filter((row) => /§2\.5 step 4/.test(row) && /GF-0052/.test(row) && /GF-0053/.test(row));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/never states that the PR is merged/);
    expect(rows[0]).toMatch(/reuses it instead of posting a second one/);
    expect(rows[0]).toMatch(SUPERSEDED);
  });

  it("the detectors find the sections and the Amended rows (the helpers themselves)", () => {
    const sample =
      "| Amended   | 2026-12-20 — x |\n| Amended | y full merge autonomy |\n| Field | z |\n\n## 1. Rules\n\n### 2.5 Merging into `main` (x)\n\nbody --user-authorized\n\n## 3. Next";
    expect(amendedRows(sample)).toEqual(["| Amended   | 2026-12-20 — x |", "| Amended | y full merge autonomy |"]);
    expect(autonomyRow(sample)).toEqual(["| Amended | y full merge autonomy |"]);
    expect(s25(sample)).toBe("\n### 2.5 Merging into `main` (x)\n\nbody --user-authorized\n");
    expect(policyBody(sample).startsWith("\n## 1. Rules")).toBe(true);
    expect(policyBody(sample)).not.toMatch(/Amended/);
    expect(() => section("no section here", "\n### 2.5 ", "\n## 3. ")).toThrow(/section not found/);
  });
});

describe("NEXORA-OP-1 §2.5: what gate integrity covers, and what a PR's own copies decide", () => {
  const MAIN_CHECKOUT = /from a checkout of `main`'s commit/;
  /** Every document that describes how the gated merge is run. */
  const RUNNERS = ["docs/policy/OPERATING-POLICY.md", "CLAUDE.md", "docs/workflows/PR-LIFECYCLE.md", ".claude/skills/nexora-pr-lifecycle/SKILL.md", ".claude/agents/nexora-pr-steward.md"];

  it("§2.5 names exactly the gate files gate-integrity compares, and says it covers only those", () => {
    const text = norm(s25(POLICY));
    expect(GATE_FILES).toHaveLength(3);
    for (const file of GATE_FILES) expect(text).toContain(`\`${file}\``);
    expect(text).toMatch(/gate integrity: the gate that runs is `main`'s own: its three files/);
    expect(text).toMatch(/Gate integrity covers only those three files, not CI, `check:policy`, the wrapper or the `merge-pr` script/);
  });

  it("§2.5 says a PR that changes CI or check:policy is checked by its own copies, and the wrapper or merge-pr script would be from the PR branch", () => {
    const text = norm(s25(POLICY));
    // The premises: CI runs on pull_request (the PR's own ci.yml), and `npm run merge-pr` runs the checkout's wrapper.
    expect(read(".github/workflows/ci.yml")).toMatch(/^\s+pull_request:/m);
    expect(JSON.parse(read("package.json")).scripts["merge-pr"]).toBe('"$npm_node_execpath" scripts/merge-pr.mjs');
    expect(text).toMatch(/\*\*What a PR's own copies decide\.\*\* Only the three gate files are compared with `main`'s/);
    expect(text).toMatch(/a PR's Verify run is the PR's own `ci\.yml` running the PR's own `scripts\/check-policy\.mjs`/);
    expect(text).toMatch(/So a PR that changes `ci\.yml` or `scripts\/check-policy\.mjs` is checked by its own versions of them, and one that changes `scripts\/merge-pr\.mjs` or the `merge-pr` script would be, if the command ran from the PR branch/);
    expect(text).toMatch(/what binds such a change is §3 \(required checks are never weakened, skipped or disabled\) and the review before every push \(§2\.3\), not the gate/);
  });

  it.each(RUNNERS)("%s runs `npm run merge-pr` from a checkout of main's commit, never from the PR branch", (file) => {
    const text = norm(read(file));
    expect(text, file).toMatch(MAIN_CHECKOUT);
    expect(text, file).toMatch(/never from the PR branch/);
  });

  it("PR-LIFECYCLE §8 and §2.5 give the same way to get that checkout (a detached worktree at origin/main)", () => {
    for (const text of [norm(s25(POLICY)), norm(section(read("docs/workflows/PR-LIFECYCLE.md"), "\n## 8. Merge", "\n## 9. "))]) {
      expect(text).toMatch(/`git fetch origin main`, then `git worktree add --detach <dir> origin\/main`/);
      expect(text).toMatch(/needs no `npm ci`/);
    }
  });

  it("no document claims a PR is always judged by main's gate and checks, or that the removed rules only served the go-ahead", () => {
    for (const file of ["docs/policy/OPERATING-POLICY.md", ...RESTATEMENTS, "README.md"]) {
      const text = norm(read(file));
      expect(text, file).not.toMatch(/never by one it changed/);
      expect(text, file).not.toMatch(/(?:cannot|never) be judged by a gate it changed/);
      expect(text, file).not.toMatch(/the gate itself always runs from a fresh checkout of `main`/);
      expect(text, file).not.toMatch(/only served the go-ahead|served only (?:the|that) (?:go-ahead )?rule/);
      expect(text, file).not.toMatch(/kept in place by `check:policy`\)/);
      expect(text, file).not.toMatch(/Run it from a checkout that is up to date with `main`/);
    }
  });

  it("§2.5 describes the check:policy rules whose messages cite it (bins, lockfile sources, tracked node_modules, ci.yml order, other workflows reporting Verify)", () => {
    const text = norm(s25(POLICY));
    const checkPolicy = read("scripts/check-policy.mjs");
    const reserved = /const RESERVED_BINS = (\[[^\]]*\]);/.exec(checkPolicy);
    expect(reserved).not.toBeNull();
    const bins = JSON.parse(reserved![1]!) as string[];
    expect(text).toContain(`with a bin npm links as ${bins.slice(0, -1).map((b) => `\`${b}\``).join(", ")} or \`${bins.at(-1)}\``);
    expect(text).toMatch(/a lockfile package that is not a registry tarball or bundled/);
    expect(text).toMatch(/a tracked file under `node_modules`/);
    expect(text).toMatch(/a `ci\.yml` whose policy steps do not come first and in order \(or that cannot be parsed\) or whose token asks for more than `contents: read`/);
    expect(text).toMatch(/any other workflow file with a job that reports, or could report, the required Verify check/);
    expect(text).toMatch(/`check:policy`'s own bin, lockfile and `ci\.yml` checks stay/);
    // The messages that cite §2.5 for these rules are still there (so the section and the messages stay together).
    for (const needle of [
      "declares a bin named",
      "only registry tarballs",
      "is tracked under node_modules",
      "the verify job must start with actions/checkout",
      "the policy step cannot be checked",
      "cannot be checked for a job that reports the required check",
      "problems.push(`${file}: ${text}",
    ])
      expect(checkPolicy, needle).toMatch(new RegExp(`${needle.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}[^\\n]*NEXORA-OP-1 §2\\.5`));
  });
});

describe("NEXORA-OP-1 §2.5/§11: the ancestor condition for a head Graphify has not reviewed (NX-AUD-065)", () => {
  /**
   * CLAUDE.md, the nexora-pr-lifecycle Skill and the PR steward restate the rule in the same words: the head counts as
   * reviewed through an older commit's review only when that commit is the head's ancestor and only the ledger changed
   * since. Without "that commit is its ancestor" a reviewed commit from a rebased or unrelated history would pass.
   */
  const ANCESTOR_RULE =
    /when the commit (?:Graphify|it) last reviewed is not the head, the head counts as reviewed only when that commit is its ancestor and the ledger is the only path changed since \(the gate compares the trees; GF-0047\)[;.] Otherwise wait for (?:Graphify's|its) review of the head/i;
  const WITHOUT_ANCESTOR = /the head counts as reviewed only when the ledger is the only path changed since/;
  const STEWARD = ".claude/agents/nexora-pr-steward.md";
  const SKILL = ".claude/skills/nexora-pr-lifecycle/SKILL.md";

  it.each(["CLAUDE.md", SKILL, STEWARD])("%s states the ancestor condition and never the rule without it", (file) => {
    const text = norm(read(file));
    expect(text, file).toMatch(ANCESTOR_RULE);
    expect(text, file).not.toMatch(WITHOUT_ANCESTOR);
  });

  it("§2.5 and §11 of the policy hold the condition the restatements point to", () => {
    expect(norm(s25(POLICY))).toMatch(/\(R\) is an ancestor of H and the only path that differs between R's tree and H's tree is the ledger/);
    const s11 = norm(section(POLICY, "\n## 11. ", "\n## 12. "));
    expect(s11).toMatch(/When R is an ancestor of H and the ledger is the only path that differs between their trees/);
  });

  it("the PR steward points to the Skill's compatibility and ledger steps and to §2.5 and §11", () => {
    const text = norm(read(STEWARD));
    expect(text).toMatch(/steps 7 \(compatibility\) and 8 \(Graphify ledger\) of the `nexora-pr-lifecycle` Skill/);
    expect(text).toMatch(/NEXORA-OP-1 §2\.5 and §11/);
    expect(text).toMatch(/is never passed over for an older one/);
    // The steps it names are still those steps of the Skill.
    const skill = read(SKILL);
    expect(skill).toMatch(/^7\. Compatibility \(NEXORA-OP-1 §11\)/m);
    expect(skill).toMatch(/^8\. Graphify ledger \(/m);
  });

  it("the detector catches the restatement without the ancestor condition (the old steward wording)", () => {
    const old = norm(
      "Graphify does not review a merged PR, so when the commit it last reviewed is not the head, the head counts as reviewed only when the ledger is the only path changed since that commit (the gate compares the trees; GF-0047); otherwise wait for Graphify's review of the head (§2.5, §11).",
    );
    expect(old).not.toMatch(ANCESTOR_RULE);
    expect(old).toMatch(WITHOUT_ANCESTOR);
  });

  /**
   * Every sentence that states the ledger-only condition, in the wordings the restatements use, also states the
   * ancestor condition. The policy itself is checked with the two exact wordings only: its §7 row and the §2.5
   * exception sentence abbreviate the rule and point back to §2.5, and the policy changes only on the user's
   * instruction (NEXORA-OP-1 §9).
   */
  const LEDGER_ONLY = /ledger is the only path changed since|only path that differs between|only the ledger changed/;
  const EXACT_ONLY = /ledger is the only path changed since|only path that differs between/;
  /**
   * The forms that state both conditions together, joined by "and" or "with". Any other sentence with the ledger-only
   * condition is flagged, also one that names an ancestor only to reject or relax it ("not when R is an ancestor",
   * "regardless of whether R is an ancestor", "an ancestor or ..."): listing the ways to say no never ends. A new
   * correct wording is added here.
   */
  const BOTH_CONDITIONS = new RegExp(
    [
      "(?<!\\b(?:not|never|without|being|longer) |n't )\\b(?:an|its) ancestor(?: of (?:the head|H))?" +
        "(?: and (?:the|this) ledger is the only path| and the only path that differs| and only the ledger changed" +
        "| with only the ledger changed|, after which only the ledger changed)",
      "only the ledger changed since the last reviewed commit and that commit is an ancestor of the head",
      "the ledger is the only path that differs between that commit's tree and the head's \\(that commit an ancestor of the head\\)",
    ].join("|"),
    "g",
  );
  /**
   * The accepted forms are taken out first, so a sentence that states the rule and then repeats the ledger-only
   * condition without the ancestor is flagged too. A relaxation in other words is not detected.
   */
  const withoutAncestor = (text: string, pattern: RegExp = LEDGER_ONLY): string[] =>
    norm(text)
      .split(/(?<=[.;])\s+(?=[A-Z(*[`|-])/)
      .filter((sentence) => pattern.test(sentence.replace(BOTH_CONDITIONS, " ")));
  /** Whether a document states the condition at all, read across line breaks as the sentence check reads it. */
  const statesLedgerOnly = (text: string, pattern: RegExp = LEDGER_ONLY): boolean => pattern.test(norm(text));

  it.each([
    "CLAUDE.md",
    SKILL,
    STEWARD,
    "docs/quality/GRAPHIFY-LEDGER.md",
    "docs/quality/GUARD-RAILS.md",
    "docs/workflows/PR-LIFECYCLE.md",
    "docs/STATUS.md",
  ])("%s never states the ledger-only condition without the ancestor condition", (file) => {
    const text = read(file);
    expect(statesLedgerOnly(text), file).toBe(true);
    expect(withoutAncestor(text), file).toEqual([]);
  });

  it("the policy never states the exact ledger-only condition without the ancestor condition", () => {
    expect(statesLedgerOnly(POLICY, EXACT_ONLY)).toBe(true);
    expect(withoutAncestor(POLICY, EXACT_ONLY)).toEqual([]);
  });

  it("GF-0067 a document that wraps the ledger-only phrase across lines still states it", () => {
    const wrapped =
      "the head counts as reviewed only when that commit is its ancestor and the ledger is the only path\nchanged since (the gate compares the trees; GF-0047).";
    expect(wrapped).not.toMatch(LEDGER_ONLY);
    expect(statesLedgerOnly(wrapped)).toBe(true);
    expect(withoutAncestor(wrapped)).toEqual([]);
  });

  it.each([
    "The head counts as reviewed only when the ledger is the only path changed since R, not when R is an ancestor of H.",
    "The head counts as reviewed when the ledger is the only path changed since R, without R being an ancestor of H.",
    "The head counts as reviewed when the ledger is the only path changed since R, regardless of whether R is an ancestor of H.",
    "The head counts as reviewed when the ledger is the only path changed since R, whether R is an ancestor of H or not.",
    "The head counts as reviewed when R is an ancestor of H or the ledger is the only path changed since R.",
    "The head counts as reviewed when R is not an ancestor of H and the ledger is the only path changed since R.",
    "The head counts as reviewed when the ledger is the only path changed since R (R isn't required to be an ancestor of H).",
    "The head counts as reviewed when R is its ancestor and the ledger is the only path changed since; after a rebase it is enough that the ledger is the only path changed since.",
    "The head counts as reviewed when R is its ancestor and the ledger is the only path changed since, or simply when only the ledger changed.",
  ])("GF-0068 a ledger-only sentence that rejects the ancestor condition is flagged: %s", (sentence) => {
    expect(withoutAncestor(sentence)).toHaveLength(1);
  });

  it.each([
    "When the commit it last reviewed is not the head, the head counts as reviewed only when that commit is its ancestor and the ledger is the only path changed since (the gate compares the trees; GF-0047).",
    "Graphify does not review a merged PR (§11): the reviewed commit is an ancestor of the head and the ledger is the only path that differs between the two commits' trees.",
  ])("GF-0068 a sentence that states the ancestor condition is not flagged: %s", (sentence) => {
    expect(withoutAncestor(sentence)).toEqual([]);
  });

  it("the sentence check catches the ledger procedure's old wording", () => {
    const old =
      "1. Wait for the Graphify review of the current head (a finished head review that reports findings is triaged before the merge; a merge may go ahead without the head's own review only when the ledger is the only path changed since Graphify's last review of the PR, below).";
    expect(withoutAncestor(old)).toHaveLength(1);
  });

  it.each([
    "The merge needs a settled Graphify review made for this PR (of the head, or of an older commit with only the ledger changed since) with all its findings resolved; a completed head review is never passed over.",
    "A still-pending review of the head is reported as pending until it arrives, or until only the ledger changed since the last reviewed commit.",
  ])("the sentence check catches the shorter wording without the ancestor condition: %s", (old) => {
    expect(withoutAncestor(old)).toHaveLength(1);
  });

  it("the sentence check leaves the opposite case alone (more than the ledger changed)", () => {
    expect(withoutAncestor("When more than the ledger changed since the reviewed commit: exit 3.")).toEqual([]);
  });
});

describe("tests/merge-approval.ts: the wordings it lists (the detector's own cases)", () => {
  it.each([
    "Only the user may merge a PR that changes `docs/policy/` or the hook.",
    "Ask the user before merging a PR that changes the policy.",
    "A PR that changes `ci.yml` needs the user's permission before the agent merges it.",
    "The agent merges a permission-core PR only once the user says yes for its head.",
    "The agent waits for the user to OK the merge of a hook change.",
    "Get the user's agreement first, then merge a policy PR.",
    "The user merges a PR that changes the policy.",
    "A PR that changes the hook is merged only by the user.",
    "Before merging a CI change, ask the user.",
    "Never merge a policy PR without asking the user.",
    "The agent merges a gate change once the user agrees to it.",
    // A denial of one "ask the user" phrase excuses no other phrase in the same clause.
    "The agent does not ask the user about tests, and it asks the user before merging a PR that changes the hook.",
    "The agent never asks the user for docs PRs and always asks the user before it merges a hook PR.",
    "The agent does not ask the user, and only the user merges hook PRs.",
    "It does not ask the user and the user merges a PR that changes the hook.",
    "Never merge a hook PR without the user's OK.",
    // An exception to "needs no approval" is an approval.
    "CI must be green, except when the merge needs no approval.",
  ])("catches: %s", (sentence) => {
    expect(mergeApprovals(sentence)).toHaveLength(1);
  });

  it.each([
    "The agent merges every ready pull request it opened into `main` itself, without asking, **only** through the gated command `npm run merge-pr`.",
    "The user may still merge any PR themselves.",
    "A PR opened by anyone else is never merged by the agent — the user merges those.",
    "PR #2 is the last PR opened by the agent that the user merges by hand.",
    "No need to ask the user before merging a PR the agent opened.",
    "The agent does not need to ask the user before merging a PR.",
    "The agent never asks the user before merging a PR it opened.",
    "The agent merges permission-core PRs and never asks the user.",
    "The agent no longer asks the user before merging a PR.",
    "The agent doesn't ask the user before merging a PR.",
    "A permission-core PR does not need the user's approval before the merge.",
    "An explicit permission deny rule covers `gh pr merge*`.",
    "Files keep their permission bits after the merge.",
    "CI is OK on the head 755d499.",
    "The gate prints OK and merges the PR.",
    "That includes permission-core PRs, merged with no go-ahead from the user.",
    "The gate reads no permission keys of `.claude/` files before the merge.",
    "Ask the user only for money, credentials and irreversible operations.",
  ])("lets pass: %s", (sentence) => {
    expect(mergeApprovals(sentence)).toEqual([]);
  });

  it("reads a heading apart from the text on the line after it", () => {
    expect(sentencesOf("Intro\n## After the merge\nAsk the user only for money.")).toEqual(["Intro", "## After the merge", "Ask the user only for money."]);
    expect(mergeApprovals("## After the merge\nAsk the user only for money.")).toEqual([]);
    // Only a heading's own line break ends it: the next line runs on.
    expect(sentencesOf("## After the merge\nask the user\nonly for money.")).toEqual(["## After the merge", "ask the user only for money."]);
  });

  it.each([
    ["list items", "- The agent merges it\n- it asks the user for money"],
    ["numbered items", "1. The agent merges it\n2. it asks the user for money"],
    ["table rows", "| The agent merges it |\n| it asks the user for money |"],
  ])("reads %s apart from one another", (_name, text) => {
    expect(mergeApprovals(text)).toEqual([]);
    // The same words as one item are a finding.
    expect(mergeApprovals("- The agent merges it\nit asks the user for money")).toHaveLength(1);
  });

  it("reads one long line in a time that grows with its length, not with its square", () => {
    // A list item of a document on one line; on Node 22 the square took several seconds for this length.
    const line = "The gate reads the head. ".repeat(2400);
    // Processor time, not the clock: on a busy machine the clock also counts the wait for other processes.
    const start = process.cpuUsage();
    expect(mergeApprovals(line)).toEqual([]);
    const { user, system } = process.cpuUsage(start);
    expect((user + system) / 1000).toBeLessThan(2000);
  });
});

describe("NEXORA-OP-1 §11.4: every commit Graphify posted a finding on is in the ledger (user decision, 2026-12-21; NX-AUD-046)", () => {
  it("the policy states the rule the gate checks, and an Amended row names the decision that authorizes it", () => {
    const s11 = norm(section(POLICY, "\n## 11. Mandatory compatibility verification", "\n## 12. "));
    expect(s11).toMatch(/every commit on which Graphify posted a finding is recorded in that finding's entry \(`heads`\), a re-post of a resolved finding included/);
    expect(s11).toMatch(/The merge gate \(§2\.5\) refuses a PR while a \(finding key, commit\) pair that Graphify posted on it as an inline comment is missing from the ledger/);
    const rows = amendedRows(POLICY).filter((row) => /§11\.4/.test(row));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/as the user decided on 2026-12-21/);
    expect(rows[0]).toMatch(/authorizes exactly this amendment; nothing else in the policy changes/);
  });

  it("the ledger procedure, the PR lifecycle and STATUS say so too", () => {
    expect(norm(read("docs/quality/GRAPHIFY-LEDGER.md"))).toMatch(/requires every pair of a Graphify finding key and the commit it was posted on to be in the ledger/);
    expect(norm(read("docs/workflows/PR-LIFECYCLE.md"))).toMatch(/the merge gate refuses while a commit on which Graphify posted a finding, new or known, is missing from the finding's entry/);
    expect(norm(read("docs/STATUS.md"))).toMatch(/every finding posted on the PR, on any commit, resolved in the ledger, with every commit Graphify posted it on in its entry's `heads` \(NEXORA-OP-1 §11\.4\)/);
  });

  it("every documented command that fetches the PR's review comments reads all pages, as the gate does", () => {
    // Every tracked file, whatever its type, but the tests, which quote commands of both forms.
    const files = execFileSync("git", ["ls-files", "-z", "--", ":!tests"], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
    expect(files).toEqual(expect.arrayContaining([".github/workflows/ci.yml", ".gitignore", "scripts/merge-pr.mjs"]));
    const documenting = new Set<string>();
    for (const path of files) {
      // A reply is posted to `comments/{id}/replies`: only the list is matched.
      for (const [command] of read(path).matchAll(/\bgh api\b[^`\n]*\/pulls\/[^\s`/]+\/comments\b(?!\/)/g)) {
        documenting.add(path);
        expect(command, path).toMatch(/^gh api --paginate /);
      }
    }
    expect([...documenting]).toEqual(
      expect.arrayContaining(["docs/quality/GRAPHIFY-LEDGER.md", "docs/workflows/PR-LIFECYCLE.md", "src/quality/graphify-ledger.ts", "src/quality/graphify-triage-cli.ts"]),
    );
  });

  it("the ledger procedure says how to record a comment without an author, which the triage does not record", () => {
    expect(norm(read("docs/quality/GRAPHIFY-LEDGER.md"))).toMatch(
      /A comment without an author counts as Graphify's, but the triage does not record it: check the comment and add its commit to the entry's `heads` by hand/,
    );
  });
});
