import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  type Ledger,
  type ReviewFinding,
  matchFinding,
  parseLedger,
  parseReview,
  parseReviews,
  recordReview,
  renderTriage,
  titleSimilarity,
  triage,
} from "../src/quality/graphify-ledger.js";
import { DEFAULT_LEDGER, run } from "../src/quality/graphify-triage-cli.js";

const HEAD_A = "a".repeat(64);
const HEAD_B = "b".repeat(64);

const finding = (overrides: Partial<ReviewFinding> = {}): ReviewFinding => ({
  title: "Features like order tracking are classified as analytics",
  file: "src/analysis/features.ts",
  line: 184,
  symbol: "CAPABILITY_KEYWORDS",
  category: "bug",
  severity: "medium",
  ...overrides,
});

const emptyLedger = (): Ledger => parseLedger({ version: 1, repository: "owner/repo", entries: [] });

describe("the repository's Graphify ledger (NEXORA-OP-1 §11)", () => {
  const ledger = parseLedger(JSON.parse(readFileSync(DEFAULT_LEDGER, "utf8")));

  it("parses and has unique ids", () => {
    expect(ledger.entries.length).toBeGreaterThan(0);
    expect(new Set(ledger.entries.map((e) => e.id)).size).toBe(ledger.entries.length);
  });

  it("every test:/doc: evidence points at an existing file and, after ›, at text it contains", () => {
    for (const entry of ledger.entries) {
      for (const evidence of entry.evidence) {
        const match = /^(test|doc):(.+)$/.exec(evidence);
        if (!match) continue;
        const [path, needle] = match[2]!.split(" › ").map((s) => s.trim());
        expect(existsSync(path!), `${entry.id}: ${path} must exist`).toBe(true);
        if (needle) expect(readFileSync(path!, "utf8"), `${entry.id}: ${path} must contain "${needle}"`).toContain(needle);
      }
    }
  });

  it("every commit: evidence names a commit of this repository's history format", () => {
    for (const entry of ledger.entries) {
      for (const evidence of entry.evidence.filter((e) => e.startsWith("commit:"))) {
        expect(evidence).toMatch(/^commit:[0-9a-f]{7,64}$/);
      }
    }
  });
});

describe("ledger schema", () => {
  const base = {
    id: "GF-0001",
    title: "t",
    file: "f.ts",
    symbol: null,
    category: "bug",
    severity: "medium",
    heads: [HEAD_A],
    firstSeenAt: "2026-12-20",
    lastSeenAt: "2026-12-20",
  };
  const parse = (entry: object) => parseLedger({ version: 1, repository: "r", entries: [entry] });

  it("accepts an open entry without evidence", () => {
    expect(() => parse({ ...base, status: "open" })).not.toThrow();
  });

  it.each(["fixed", "false-positive", "user-accepted"])("rejects %s without resolution and evidence", (status) => {
    expect(() => parse({ ...base, status })).toThrow(/needs a resolution/);
    expect(() => parse({ ...base, status, resolution: "r" })).toThrow(/needs evidence/);
  });

  it("only the user accepts a risk: user-accepted needs user-decision evidence", () => {
    expect(() => parse({ ...base, status: "user-accepted", resolution: "r", evidence: ["commit:abcdef1"] })).toThrow(/user-decision/);
    expect(() =>
      parse({ ...base, status: "user-accepted", resolution: "r", evidence: ["user-decision:chat 2026-12-20"] }),
    ).not.toThrow();
  });

  it("rejects unknown evidence kinds, duplicate ids and inverted dates", () => {
    expect(() => parse({ ...base, status: "fixed", resolution: "r", evidence: ["trust me"] })).toThrow(/evidence kind/);
    expect(() => parseLedger({ version: 1, repository: "r", entries: [{ ...base, status: "open" }, { ...base, status: "open" }] })).toThrow(
      /duplicate ledger id/,
    );
    expect(() => parse({ ...base, status: "open", lastSeenAt: "2026-12-19" })).toThrow(/before firstSeenAt/);
  });
});

describe("review input", () => {
  it("reads review_status output and reports partial coverage", () => {
    const review = parseReview({ review: { head_sha: HEAD_A, findings_total: 22, blocking_count: 0, top_findings: [finding()] }, state: "x" });
    expect(review).toMatchObject({ headSha: HEAD_A, findingsTotal: 22, blockingCount: 0 });
    expect(triage(emptyLedger(), review).partialCoverage).toBe(true);
  });

  it("reads a plain { head_sha, findings } object", () => {
    const review = parseReview({ head_sha: HEAD_A, findings: [finding()] });
    expect(review.findingsTotal).toBe(1);
    expect(triage(emptyLedger(), review).partialCoverage).toBe(false);
  });

  it("rejects anything else", () => {
    expect(() => parseReview({ findings: [] })).toThrow(/unrecognised Graphify review input/);
  });
});

describe("matching is conservative (a false 'known' could hide a defect)", () => {
  const ledger = recordReview(emptyLedger(), parseReview({ head_sha: HEAD_A, findings: [finding()] }), "2026-12-20");

  it("matches the same finding reworded", () => {
    const reworded = finding({ title: "Order tracking features are wrongly classified as analytics", line: 190 });
    expect(matchFinding(ledger, reworded)?.entry.id).toBe("GF-0001");
  });

  it("does not match a different defect in the same symbol", () => {
    const other = finding({ title: "A store locator is tagged as e-commerce and payments" });
    expect(matchFinding(ledger, other)).toBeUndefined();
  });

  it("does not match across files or categories", () => {
    expect(matchFinding(ledger, finding({ file: "src/other.ts" }))).toBeUndefined();
    expect(matchFinding(ledger, finding({ category: "cleanup" }))).toBeUndefined();
  });

  it("needs a closer title when the symbol differs", () => {
    expect(matchFinding(ledger, finding({ symbol: "renamedSymbol" }))?.entry.id).toBe("GF-0001");
    expect(matchFinding(ledger, finding({ symbol: "renamedSymbol", title: "Order tracking wording goes to analytics" }))).toBeUndefined();
  });

  it("title similarity ignores case, punctuation and stopwords", () => {
    expect(titleSimilarity("The CRLF check fails!", "crlf check fails")).toBe(1);
    expect(titleSimilarity("", "x y")).toBe(0);
  });
});

describe("recording reviews", () => {
  it("adds new findings as open entries and is idempotent per head", () => {
    const review = parseReview({ head_sha: HEAD_A, findings: [finding(), finding({ title: "Store locator tagged as e-commerce" })] });
    const once = recordReview(emptyLedger(), review, "2026-12-20");
    expect(once.entries.map((e) => [e.id, e.status, e.heads.length])).toEqual([
      ["GF-0001", "open", 1],
      ["GF-0002", "open", 1],
    ]);
    expect(recordReview(once, review, "2026-12-21")).toEqual(once);
  });

  it("never merges two findings of the same review into one entry", () => {
    const review = parseReview({
      head_sha: HEAD_A,
      findings: [finding(), finding({ title: "Features like package tracking are classified as analytics" })],
    });
    expect(recordReview(emptyLedger(), review, "2026-12-20").entries).toHaveLength(2);
  });

  it("a recurrence on a new head adds the head, date and wording but keeps the status", () => {
    const first = recordReview(emptyLedger(), parseReview({ head_sha: HEAD_A, findings: [finding()] }), "2026-12-20");
    const fixed: Ledger = parseLedger({
      ...first,
      entries: [{ ...first.entries[0]!, status: "fixed", resolution: "fixed", evidence: ["commit:abcdef1"] }],
    });
    const reworded = finding({ title: "Order tracking features are wrongly classified as analytics" });
    const next = recordReview(fixed, parseReview({ head_sha: HEAD_B, findings: [reworded] }), "2026-12-22");
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]).toMatchObject({ status: "fixed", heads: [HEAD_A, HEAD_B], lastSeenAt: "2026-12-22", aliases: [reworded.title] });
    expect(fixed.entries[0]!.heads).toEqual([HEAD_A]); // input not mutated
  });
});

describe("triage", () => {
  const base = recordReview(
    emptyLedger(),
    parseReview({ head_sha: HEAD_A, findings: [finding(), finding({ title: "Stale cache entry is never evicted", file: "src/cache.ts", symbol: null })] }),
    "2026-12-20",
  );
  const ledger = parseLedger({
    ...base,
    entries: [{ ...base.entries[0]!, status: "fixed", resolution: "fixed", evidence: ["test:tests/x.test.ts › y"] }, base.entries[1]],
  });

  it("classifies new, known-open and recurring-resolved findings", () => {
    const result = triage(
      ledger,
      parseReview({
        head_sha: HEAD_B,
        findings_total: 3,
        findings: [finding(), finding({ title: "Stale cache entry never evicted", file: "src/cache.ts", symbol: null }), finding({ title: "New null dereference", symbol: "x" })],
      }),
    );
    expect(result.findings.map((t) => t.kind)).toEqual(["recurring-resolved", "known-open", "new"]);
    expect(result.openNotSeen).toEqual([]);
    const report = renderTriage(result);
    expect(report).toContain("New: 1 · known open: 1 · known recurring (resolved): 1");
    expect(report).toContain("Evidence to re-verify:");
    expect(report).toContain("test:tests/x.test.ts › y");
  });

  it("lists open entries missing from a review, warning when coverage is partial", () => {
    const full = triage(ledger, parseReview({ head_sha: HEAD_B, findings: [] }));
    expect(full.openNotSeen.map((e) => e.id)).toEqual(["GF-0002"]);
    expect(renderTriage(full)).toContain("mark fixed only with evidence");
    const partial = triage(ledger, parseReview({ head_sha: HEAD_B, findings_total: 5, findings: [] }));
    expect(renderTriage(partial)).toContain("absence proves nothing");
  });

  it("flags blocking findings", () => {
    const report = renderTriage(triage(ledger, parseReview({ head_sha: HEAD_B, blocking_count: 1, findings: [finding()] })));
    expect(report).toContain("blocking findings");
  });
});

describe("Graphify inline PR comments", () => {
  const KEY1 = "1".repeat(64);
  const KEY2 = "2".repeat(64);
  const comment = (over: Record<string, unknown>) => ({
    user: { login: "graphify-labs[bot]" },
    path: "src/analysis/gaps.ts",
    original_commit_id: HEAD_A,
    original_line: 457,
    line: 457,
    html_url: "https://github.com/o/r/pull/1#discussion_r1",
    created_at: "2026-12-20T07:39:46Z",
    body: `**Risk** · Short header…\n\n**Finding:** A non-payment tool is treated as the payment provider\n\n<!-- graphify-finding:v1 key=${KEY1} basis=run_finding title=1f10 -->`,
    ...over,
  });

  it("parses one review per reviewed commit, oldest first, skipping replies and other authors", () => {
    const reviews = parseReviews([
      comment({ original_commit_id: HEAD_B, created_at: "2026-12-20T08:00:00Z", body: comment({}).body.replace(KEY1, KEY2) }),
      comment({}),
      comment({ user: { login: "someone" }, body: "Confirmed and fixed" }),
      comment({ body: "**Risk** · no marker here" }),
    ]);
    expect(reviews.map((r) => [r.headSha, r.findings.length])).toEqual([
      [HEAD_A, 1],
      [HEAD_B, 1],
    ]);
    expect(reviews[0]!.findings[0]).toMatchObject({
      title: "A non-payment tool is treated as the payment provider",
      key: KEY1,
      severity: "risk",
      category: "unknown",
      url: "https://github.com/o/r/pull/1#discussion_r1",
    });
  });

  it("matches by Graphify key even when the wording changes completely", () => {
    const first = parseReviews([comment({})]);
    const ledger = recordReview(emptyLedger(), first[0]!, "2026-12-20");
    const renamed = parseReviews([comment({ original_commit_id: HEAD_B, body: comment({}).body.replace("A non-payment tool is treated as the payment provider", "Totally different words") })]);
    const next = recordReview(ledger, renamed[0]!, "2026-12-21");
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]).toMatchObject({ graphifyKeys: [KEY1], heads: [HEAD_A, HEAD_B], aliases: ["Totally different words"] });
  });

  it("a keyed comment and an unkeyed review_status finding of the same defect converge on one entry", () => {
    const fromStatus = parseReview({ head_sha: HEAD_A, findings: [{ title: "A non-payment tool is treated as the payment provider", file: "src/analysis/gaps.ts", category: "bug" }] });
    const ledger = recordReview(emptyLedger(), fromStatus, "2026-12-20");
    const next = recordReview(ledger, parseReviews([comment({ original_commit_id: HEAD_B })])[0]!, "2026-12-21");
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]).toMatchObject({ category: "bug", graphifyKeys: [KEY1] });
  });

  it("rejects a malformed comment list", () => {
    expect(() => parseReviews([{ body: "x" }])).toThrow(/unrecognised PR comment list/);
  });
});

describe("graphify-triage CLI", () => {
  it("prints a triage, and with --update records the review", () => {
    const dir = mkdtempSync(join(tmpdir(), "nexora-graphify-"));
    writeFileSync(join(dir, "ledger.json"), JSON.stringify({ version: 1, repository: "r", entries: [] }));
    writeFileSync(join(dir, "review.json"), JSON.stringify({ review: { head_sha: HEAD_A, findings_total: 1, top_findings: [finding()] } }));

    const dry = run(["review.json", "--ledger", "ledger.json"], dir);
    expect(dry.updated).toBe(false);
    expect(dry.output).toContain("New: 1");
    expect(JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")).entries).toEqual([]);

    const wet = run(["review.json", "--ledger", "ledger.json", "--update", "--date", "2026-12-20"], dir);
    expect(wet.updated).toBe(true);
    const saved = parseLedger(JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")));
    expect(saved.entries.map((e) => e.id)).toEqual(["GF-0001"]);
    expect(run(["review.json", "--ledger", "ledger.json"], dir).output).toContain("known open: 1");
  });

  it("rejects missing arguments and bad dates", () => {
    expect(() => run([])).toThrow(/usage/);
    const dir = mkdtempSync(join(tmpdir(), "nexora-graphify-"));
    writeFileSync(join(dir, "ledger.json"), JSON.stringify({ version: 1, repository: "r", entries: [] }));
    writeFileSync(join(dir, "review.json"), JSON.stringify({ head_sha: HEAD_A, findings: [] }));
    expect(() => run(["review.json", "--ledger", "ledger.json", "--update", "--date", "20-12-2026"], dir)).toThrow();
  });
});

describe("check:policy keeps NEXORA-OP-1 §11 in place", () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  function runPolicyAfter(edit: (root: string) => void): { status: number | null; output: string } {
    dir = mkdtempSync(join(tmpdir(), "nexora-policy-"));
    cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git|dist|coverage|out)$/.test(src) });
    edit(dir);
    const result = spawnSync(process.execPath, [join(ROOT, "scripts/check-policy.mjs"), dir], { encoding: "utf8" });
    return { status: result.status, output: result.stdout + result.stderr };
  }

  it("fails when §11 is removed from the policy", () => {
    const { status, output } = runPolicyAfter((root) => {
      const path = join(root, "docs/policy/OPERATING-POLICY.md");
      writeFileSync(path, readFileSync(path, "utf8").replace("## 11. Mandatory compatibility verification", "## 11. Removed"));
    });
    expect(status).toBe(1);
    expect(output).toContain("must keep §11");
  });

  it("fails when the ledger is missing or malformed", () => {
    expect(runPolicyAfter((root) => rmSync(join(root, DEFAULT_LEDGER))).output).toContain("missing docs/quality/graphify-ledger.json");
    const { status, output } = runPolicyAfter((root) => writeFileSync(join(root, DEFAULT_LEDGER), "{ not json"));
    expect(status).toBe(1);
    expect(output).toContain("graphify-ledger.json:");
  });

  it("fails when the PR procedure stops describing the triage", () => {
    const { status, output } = runPolicyAfter((root) => {
      const path = join(root, ".claude/skills/nexora-pr-lifecycle/SKILL.md");
      writeFileSync(path, readFileSync(path, "utf8").replaceAll("graphify:triage", "graphify triage"));
    });
    expect(status).toBe(1);
    expect(output).toContain("must describe the Graphify ledger triage");
  });
});
