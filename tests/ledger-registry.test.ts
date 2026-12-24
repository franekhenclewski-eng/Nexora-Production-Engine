import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { type Ledger, type Review, REOPEN_REASON, parseLedger, parseReview, recordReview } from "../src/quality/graphify-ledger.js";
import { DEFAULT_LEDGER, run } from "../src/quality/graphify-triage-cli.js";
import { runRegistry } from "../src/quality/ledger-registry-cli.js";
import {
  checkTransitions,
  fingerprint,
  ledgerMetrics,
  lookupFindings,
  pendingRecurrences,
  recordRegistry,
  renderPendingRecurrences,
} from "../src/quality/ledger-registry.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const HEAD_A = "a".repeat(40);
const HEAD_B = "b".repeat(40);
const HEAD_C = "c".repeat(40);
const KEY1 = "1".repeat(64);
const KEY2 = "2".repeat(64);
const DAY = "2026-12-20";

type Patch = Record<string, unknown>;
const FIXED = { status: "fixed", resolution: "fixed with a test", evidence: ["test:tests/x.test.ts › a regression test"] };
const REFUTED = {
  status: "false-positive",
  resolution: "The reported path is unreachable: the schema rejects that input first.",
  evidence: ["test:tests/x.test.ts › a regression test"],
};
const entry = (n: number, patch: Patch = {}): Patch => ({
  id: `GF-${String(n).padStart(4, "0")}`,
  title: `Finding number ${n}`,
  graphifyKeys: [String(n).repeat(64)],
  file: "src/a.ts",
  symbol: null,
  category: "bug",
  severity: "nit",
  status: "open",
  heads: [HEAD_A],
  firstSeenAt: DAY,
  lastSeenAt: DAY,
  ...patch,
});
const ledgerOf = (...entries: Patch[]): Ledger => parseLedger({ version: 1, repository: "r", entries });
const posted = (n: number, key: string | undefined = String(n).repeat(64)) => ({ title: `Finding number ${n}`, file: "src/a.ts", ...(key ? { key } : {}) });
const review = (findings: Patch[], head = HEAD_B, extra: Patch = {}): Review => parseReview({ head_sha: head, findings, ...extra });
/** One review as `--update` records it: the gate file's recordReview, then the registry's step. */
const record = (ledger: Ledger, r: Review, seenAt = "2026-12-21") => recordRegistry(ledger, recordReview(ledger, r, seenAt), r, seenAt);

describe("Part I P25 recordRegistry: recurrences of resolved findings", () => {
  it("a keyed re-post on a new head appends one pending recurrence, and recording it again adds nothing", () => {
    const base = ledgerOf(entry(1, FIXED));
    const once = record(base, review([posted(1)]));
    expect(once.entries[0]!.recurrences).toEqual([{ key: KEY1, commit: HEAD_B, date: "2026-12-21", outcome: "pending" }]);
    expect(once.entries[0]!.status).toBe("fixed"); // nothing changes status automatically
    expect(once.entries[0]!.history).toBeUndefined();
    expect(record(once, review([posted(1)]))).toEqual(once);
    expect(record(once, review([posted(1)], HEAD_C)).entries[0]!.recurrences).toHaveLength(2);
    expect(base.entries[0]).not.toHaveProperty("recurrences");
  });

  it("no recurrence for a keyless finding, an open or new entry, or a commit already recorded", () => {
    expect(record(ledgerOf(entry(1, FIXED)), review([{ title: "Finding number 1", file: "src/a.ts" }])).entries[0]).not.toHaveProperty("recurrences");
    const after = record(ledgerOf(entry(1)), review([posted(1), posted(2)]));
    expect(after.entries).toHaveLength(2);
    for (const e of after.entries) expect(e).not.toHaveProperty("recurrences");
    expect(record(ledgerOf(entry(1, FIXED)), review([posted(1)], HEAD_A)).entries[0]).not.toHaveProperty("recurrences");
    expect(record(ledgerOf(entry(1, { ...FIXED, heads: [HEAD_B.slice(0, 7)] })), review([posted(1)])).entries[0]).not.toHaveProperty("recurrences");
  });

  it("a finding matched by title brings its new key, and that key is the one recorded", () => {
    const after = record(ledgerOf(entry(1, FIXED)), review([posted(1, KEY2)]));
    expect(after.entries[0]).toMatchObject({ graphifyKeys: [KEY1, KEY2], recurrences: [{ key: KEY2, outcome: "pending" }] });
  });

  it("resolvedAt separates a review from before the resolution, and one after it on a head recorded without keys", () => {
    const resolved = { ...FIXED, resolvedAt: "2026-12-20" };
    expect(record(ledgerOf(entry(1, resolved)), review([posted(1)]), "2026-12-19").entries[0]).not.toHaveProperty("recurrences");
    const keyless = record(ledgerOf(entry(1, resolved)), review([{ title: "Finding number 1", file: "src/a.ts" }]));
    expect(keyless.entries[0]!.heads).toEqual([HEAD_A, HEAD_B]);
    const dated: Review = { ...review([posted(1)]), seenAt: "2026-12-21" };
    expect(record(keyless, dated).entries[0]!.recurrences).toHaveLength(1);
    // Dates have no time of day: a review from the day of the resolution may be older than it.
    expect(record(keyless, { ...dated, seenAt: "2026-12-20" }).entries[0]).not.toHaveProperty("recurrences");
    // Without a date of its own the review could be a replay of an old one.
    expect(record(keyless, review([posted(1)])).entries[0]).not.toHaveProperty("recurrences");
  });

  it("the review's own date decides whether it is older than the resolution, not an earlier --date (GF-0079)", () => {
    const resolved = ledgerOf(entry(1, { ...FIXED, resolvedAt: "2026-12-10" }));
    const later: Review = { ...review([posted(1)]), seenAt: "2026-12-15" };
    expect(record(resolved, later, "2026-12-01").entries[0]!.recurrences).toHaveLength(1);
    // A later --date does not turn a review from before the resolution into a recurrence either.
    const earlier: Review = { ...review([posted(1)]), seenAt: "2026-12-05" };
    expect(record(resolved, earlier, "2026-12-15").entries[0]).not.toHaveProperty("recurrences");
  });

  it("the report names each pending recurrence and what to do with it, and is empty when none is pending", () => {
    const after = record(ledgerOf(entry(1, FIXED), entry(2, FIXED)), review([posted(2)]));
    expect(pendingRecurrences(after).map((p) => p.entry.id)).toEqual(["GF-0002"]);
    const report = renderPendingRecurrences(after);
    expect(report).toContain("- GF-0002 (fixed): commit bbbbbbb, 2026-12-21, key 222222222222… — Finding number 2");
    expect(report).toContain("reopen the entry (status open, state reopened, a history item) and remove its resolvedAt");
    expect(renderPendingRecurrences(ledgerOf(entry(1, FIXED)))).toBe("");
  });
});

describe("Part I P25 recordRegistry: the GF-0045 reopen", () => {
  const blocking = review([posted(1)], HEAD_B, { blocking_count: 1 });

  it("a reopened entry gets state reopened, one history item and a pending recurrence, and its transition is allowed", () => {
    const base = ledgerOf(entry(1, REFUTED));
    const after = record(base, blocking);
    expect(after.entries[0]).toMatchObject({
      status: "open",
      blocking: true,
      state: "reopened",
      history: [{ date: "2026-12-21", from: "false-positive", to: "reopened", reason: REOPEN_REASON }],
      recurrences: [{ key: KEY1, commit: HEAD_B, outcome: "pending" }],
    });
    expect(checkTransitions(base, after)).toEqual([]);
    expect(record(after, blocking)).toEqual(after);
    // Fixed later in the same PR, its recurrence has to be classified.
    const fixed = ledgerOf({ ...after.entries[0], ...FIXED, state: undefined });
    expect(checkTransitions(base, fixed).map((p) => p.problem)).toEqual([expect.stringContaining("is not classified")]);
  });

  it("a reopened entry loses its resolvedAt, so a review recorded while it was open is no recurrence after the next fix", () => {
    const after = record(ledgerOf(entry(1, { ...REFUTED, resolvedAt: "2026-12-20" })), blocking);
    expect(after.entries[0]).toMatchObject({ status: "open", state: "reopened" });
    expect(after.entries[0]).not.toHaveProperty("resolvedAt");
    const whileOpen: Review = { ...review([posted(1)], HEAD_C), seenAt: "2026-12-22" };
    const reposted = record(after, whileOpen, "2026-12-22");
    const fixed = ledgerOf({ ...reposted.entries[0], ...FIXED, state: undefined });
    expect(fixed.entries[0]!.recurrences?.map((r) => r.commit)).toEqual([HEAD_B]);
    // --update is normally given the PR's whole comment list, so it replays that review.
    expect(record(fixed, whileOpen, "2026-12-22").entries[0]!.recurrences).toEqual(fixed.entries[0]!.recurrences);
    expect(ledgerMetrics(fixed).daysToResolve.measured).toBe(0);
  });

  // The ledgers a recordReview that keeps state and duplicateOf valid returns, built by hand: the registry step must
  // complete them whether or not the reopen has already set the state.
  const link = { state: "duplicate", duplicateOf: "GF-0001" };
  const reopenedNow = { status: "open", blocking: true, heads: [HEAD_A, HEAD_B], lastSeenAt: "2026-12-21" };

  it("keeps a state the reopen has already set, and records the item once", () => {
    const base = ledgerOf(entry(1, { ...REFUTED, state: "not-actionable" }));
    const after = recordRegistry(base, ledgerOf(entry(1, { ...reopenedNow, state: "reopened" })), blocking, "2026-12-21");
    expect(after.entries[0]).toMatchObject({ state: "reopened", history: [{ from: "false-positive", to: "reopened" }] });
    expect(after.entries[0]!.history).toHaveLength(1);
    expect(checkTransitions(base, after)).toEqual([]);
  });

  it("a duplicate that follows its canonical entry stays a duplicate and names it in its history", () => {
    const base = ledgerOf(entry(1, REFUTED), entry(2, { ...REFUTED, ...link }));
    const after = recordRegistry(base, ledgerOf(entry(1, reopenedNow), entry(2, { status: "open", ...link })), blocking, "2026-12-21");
    expect(after.entries[1]).toMatchObject({
      ...link,
      history: [{ date: "2026-12-21", from: "false-positive", to: "open", reason: "reopened with GF-0001, its canonical entry" }],
    });
    expect(after.entries[1]).not.toHaveProperty("recurrences");
    expect(checkTransitions(base, after)).toEqual([]);
  });

  it("a duplicate reopened on its own leaves its link with a duplicate → reopened item", () => {
    const own = review([posted(2)], HEAD_B, { blocking_count: 1 });
    const base = ledgerOf(entry(1, REFUTED), entry(2, { ...REFUTED, ...link }));
    const after = recordRegistry(base, ledgerOf(entry(1, REFUTED), entry(2, { ...reopenedNow, state: "reopened" })), own, "2026-12-21");
    expect(after.entries[1]).toMatchObject({ state: "reopened", history: [{ from: "duplicate", to: "reopened" }], recurrences: [{ key: KEY2 }] });
    expect(after.entries[0]).toEqual(base.entries[0]);
    expect(checkTransitions(base, after)).toEqual([]);
  });
});

describe("Part I P25 graphify:triage with the registry step", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });
  const setup = (ledger: Ledger, reviewJson: unknown) => {
    dir = mkdtempSync(join(tmpdir(), "nexora-registry-"));
    writeFileSync(join(dir, "ledger.json"), JSON.stringify(ledger));
    writeFileSync(join(dir, "review.json"), JSON.stringify(reviewJson));
    return dir;
  };
  const saved = (cwd: string) => parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")));
  const comment = (commit: string, day: string) => ({
    user: { login: "graphify-labs[bot]" },
    body: `<!-- graphify-finding:v1 key=${KEY1} -->\n**Bug** · Finding number 1`,
    path: "src/a.ts",
    original_commit_id: commit,
    created_at: `${day}T10:00:00Z`,
  });

  it("--update records a recurrence per new commit with the review's own date, and the report lists it until it is classified", () => {
    const cwd = setup(ledgerOf(entry(1, FIXED)), [comment(HEAD_A, "2026-12-20"), comment(HEAD_B, "2026-12-21"), comment(HEAD_C, "2026-12-22")]);
    const args = ["review.json", "--ledger", "ledger.json", "--head", HEAD_C];
    expect(run(args, cwd).output).not.toContain("Recurrences to classify");
    const wet = run([...args, "--update"], cwd);
    expect(wet.output).toMatch(/Recurrences to classify[\s\S]*GF-0001 \(fixed\): commit bbbbbbb, 2026-12-21[\s\S]*commit ccccccc, 2026-12-22[\s\S]*Ledger updated/);
    const entries = saved(cwd).entries;
    expect(entries[0]!.recurrences?.map((r) => [r.commit, r.date])).toEqual([
      [HEAD_B, "2026-12-21"],
      [HEAD_C, "2026-12-22"],
    ]);
    run([...args, "--update"], cwd);
    expect(saved(cwd).entries).toEqual(entries);
    expect(run(args, cwd).output).toContain("Recurrences to classify");
    const classified = entries[0]!.recurrences!.map((r) => ({ ...r, outcome: "stale", note: "the test passes there" }));
    writeFileSync(join(cwd, "ledger.json"), JSON.stringify(ledgerOf({ ...entries[0], recurrences: classified })));
    expect(run(args, cwd).output).not.toContain("Recurrences to classify");
  });

  it("--update writes none of the optional fields when nothing recurs or reopens", () => {
    const cwd = setup(ledgerOf(entry(1), entry(2, FIXED)), { head_sha: HEAD_B, findings: [posted(1), posted(3)] });
    run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B, "--update", "--date", "2026-12-21"], cwd);
    const text = readFileSync(join(cwd, "ledger.json"), "utf8");
    expect(saved(cwd).entries).toHaveLength(3);
    expect(text).not.toMatch(/"(?:recurrences|history|state|resolvedAt|origin)"/);
  });
});

describe("Part I P25 ledger:lookup", () => {
  const ledger = ledgerOf(
    entry(1, { ...FIXED, title: "Order tracking is classified as analytics", file: "src/analysis/features.ts", symbol: "KEYWORDS", rootCauseGroup: "keywords" }),
    entry(2, { ...REFUTED, title: "Order tracking classified as an analytics feature", file: "src/plan/build.ts", externalIds: ["R-guard-1"] }),
    entry(3, { title: "A pipe splits the table row", file: "src/report/markdown.ts", symbol: "cell()", relatedTo: ["GF-0001"] }),
    entry(4, { ...FIXED, title: "Unrelated", aliases: ["Voucher shops get payments"], file: "src/analysis/features.ts", rootCauseGroup: "keywords" }),
  );
  const ids = (query: Parameters<typeof lookupFindings>[1]) => lookupFindings(ledger, query).map((r) => r.entry.id);

  it("finds an entry by id, external id, key prefix or exact title in any file", () => {
    expect(ids({ id: "gf-0003" })).toEqual(["GF-0003"]);
    expect(ids({ id: "R-guard-1" })).toEqual(["GF-0002"]);
    expect(ids({ id: "r-guard-1" })).toEqual(["GF-0002"]);
    expect(ids({ words: "R-guard-1" })).toEqual(["GF-0002"]);
    expect(ids({ key: "44444444" })).toEqual(["GF-0004"]);
    expect(lookupFindings(ledger, { title: "a PIPE splits the table row!" })[0]).toMatchObject({ entry: { id: "GF-0003" }, bases: ["title", "similar-title"] });
    expect(() => ids({ key: "123" })).toThrow(/at least its first 8 characters/);
  });

  it("correlates other files and other wordings, best first, and says why", () => {
    const results = lookupFindings(ledger, { title: "Order tracking is classified as analytics", file: "src/analysis/features.ts", symbol: "KEYWORDS" });
    expect(results.map((r) => [r.entry.id, r.bases])).toEqual([
      ["GF-0001", ["fingerprint", "title", "similar-title", "symbol", "file"]],
      ["GF-0002", ["similar-title"]],
      ["GF-0004", ["file"]],
    ]);
    expect(results[1]!.similarity).toBeGreaterThan(0.4);
  });

  it("finds words in aliases and resolutions, a file by its last segments, a symbol, and linked entries", () => {
    expect(ids({ words: "voucher payments" })).toEqual(["GF-0004"]);
    expect(ids({ words: "unreachable schema" })).toEqual(["GF-0002"]);
    expect(ids({ words: "voucher unreachable" })).toEqual([]);
    expect(ids({ words: "unreachable && schema || schema" })).toEqual(["GF-0002"]);
    expect(ids({ file: "build.ts" })).toEqual(["GF-0002"]);
    expect(ids({ symbol: "cell" })).toEqual(["GF-0003"]);
    expect(lookupFindings(ledger, { id: "GF-0001" })[0]!.related).toEqual(["GF-0003", "GF-0004"]);
    expect(ids({})).toEqual([]);
  });

  it.each([
    ["file", "./"],
    ["symbol", "()"],
    ["title", "???"],
    ["words", "!!!"],
    ["words", "&& ||"],
  ])("refuses a %s that leaves nothing to search for, instead of a wrong answer", (field, value) => {
    expect(() => ids({ [field]: value })).toThrow(`nothing to search for in the ${field} ${JSON.stringify(value)}`);
    expect(() => ids({ id: "GF-0001", [field]: value })).toThrow(/nothing to search for/);
    expect(ids({ id: "GF-0001", [field]: " " })).toEqual(["GF-0001"]); // blank counts as not given
  });

  it("a fingerprint ignores case, punctuation and path style, but not a negation", () => {
    const one = fingerprint({ file: "./src/a.ts", symbol: "cell()", title: "The gate waits." });
    expect(one).toMatch(/^[0-9a-f]{16}$/);
    expect(fingerprint({ file: "src\\a.ts", symbol: "cell", title: "the GATE waits" })).toBe(one);
    expect(fingerprint({ file: "src/a.ts", symbol: "cell", title: "The gate not waits" })).not.toBe(one);
    expect(fingerprint({ file: "src/a.ts", title: "The gate waits" })).not.toBe(one);
  });
});

describe("Part I P25 ledger:metrics", () => {
  it("counts statuses, states, recurrences, reopens, groups and the days to a resolution", () => {
    const ledger = ledgerOf(
      entry(1, { ...FIXED, resolvedAt: "2026-12-21", heads: [HEAD_A, HEAD_B], rootCauseGroup: "g", severityLevel: "low", recurrences: [{ key: KEY1, commit: HEAD_B, date: DAY, outcome: "pending" }] }),
      entry(2, { ...FIXED, resolvedAt: "2026-12-24", rootCauseGroup: "g", origin: "ci" }),
      entry(3, { state: "reopened", history: [{ date: DAY, from: "fixed", to: "reopened", reason: "why" }] }),
      entry(4, { ...FIXED, state: "duplicate", duplicateOf: "GF-0001", rootCauseGroup: "alone" }),
      entry(5),
    );
    expect(ledgerMetrics(ledger)).toMatchObject({
      entries: 5,
      byStatus: { fixed: 3, open: 2 },
      byState: { unset: 2, reopened: 1, duplicate: 1, new: 1 },
      byOrigin: { graphify: 4, ci: 1 },
      bySeverityLevel: { unset: 4, low: 1 },
      rootCauseGroups: { g: ["GF-0001", "GF-0002"] },
      open: ["GF-0003", "GF-0005"],
      duplicates: ["GF-0004"],
      reportedAgain: 1,
      recurrences: { total: 1, byOutcome: { pending: 1, regression: 0, stale: 0, "not-actionable": 0 }, pending: ["GF-0001"] },
      reopened: ["GF-0003"],
      daysToResolve: { measured: 2, median: 2.5, max: 4 },
    });
    expect(ledgerMetrics(ledgerOf()).daysToResolve).toEqual({ measured: 0, median: null, max: null });
  });
});

describe("Part I P25 the registry commands only read", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("lookup and metrics print text or JSON, refuse bad arguments and leave the ledger as it is", () => {
    dir = mkdtempSync(join(tmpdir(), "nexora-registry-"));
    const path = join(dir, "ledger.json");
    writeFileSync(path, JSON.stringify(ledgerOf(entry(1, FIXED), entry(2))));
    const before = readFileSync(path, "utf8");
    const at = ["--ledger", "ledger.json"];
    expect(runRegistry(["lookup", "number", "1", ...at], dir)).toMatch(/GF-0001 \[fixed\] Finding number 1\n {2}matched by: words\n[\s\S]*evidence: test:tests\/x\.test\.ts/);
    expect(runRegistry(["lookup", "--file", "src/a.ts", "--limit", "1", ...at], dir)).toContain("1 more not shown (--limit).");
    expect(JSON.parse(runRegistry(["lookup", "--id", "GF-0002", "--json", ...at], dir))).toMatchObject({ total: 1, results: [{ entry: { id: "GF-0002" }, bases: ["id"] }] });
    expect(runRegistry(["lookup", "nothing", "like", "this", ...at], dir)).toContain("No ledger entry matches");
    expect(runRegistry(["metrics", ...at], dir)).toContain("Status: fixed 1, open 1");
    expect(JSON.parse(runRegistry(["metrics", "--json", ...at], dir))).toMatchObject({ entries: 2, open: ["GF-0002"] });
    expect(() => runRegistry(["lookup", ...at], dir)).toThrow(/give something to look up/);
    expect(() => runRegistry(["lookup", "x", "--limit", "0", ...at], dir)).toThrow(/--limit must be a positive whole number/);
    expect(() => runRegistry(["other"], dir)).toThrow(/usage:/);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("lookup prints 10 results as text and gives every one with --json, unless --limit sets the number", () => {
    dir = mkdtempSync(join(tmpdir(), "nexora-registry-"));
    const entries = Array.from({ length: 12 }, (_, i) => entry(i + 1, { graphifyKeys: [] }));
    writeFileSync(join(dir, "ledger.json"), JSON.stringify(ledgerOf(...entries)));
    const lookup = (...args: string[]) => runRegistry(["lookup", "finding", "--ledger", "ledger.json", ...args], dir);
    expect(lookup().match(/^GF-/gm)).toHaveLength(10);
    expect(lookup()).toContain("2 more not shown (--limit).");
    const json = (...args: string[]) => JSON.parse(lookup("--json", ...args)) as { total: number; results: unknown[] };
    expect(json()).toMatchObject({ total: 12 });
    expect(json().results).toHaveLength(12);
    expect(json("--limit", "3")).toMatchObject({ total: 12 });
    expect(json("--limit", "3").results).toHaveLength(3);
  });
});

describe("Part I P26 the back-fill of the repository's ledger (NX-AUD-049, NX-AUD-050)", () => {
  const ledger = parseLedger(JSON.parse(readFileSync(join(ROOT, DEFAULT_LEDGER), "utf8")));
  // Only the entries P26 filled: a later `--update` adds open entries that nobody has classified yet.
  // The review's 11 entries start at its first label; every entry before them is Graphify's.
  const first = ledger.entries.findIndex((e) => e.externalIds?.includes("R-guard-0"));
  const fromGraphify = ledger.entries.slice(0, first);
  const fromReview = ledger.entries.slice(first, first + 11);
  const backfilled = [...fromGraphify, ...fromReview];
  const LABELS = ["R-guard-0", "R-guard-1", "R-guard-2", "R-guard-3", "R-guard-4", "R-gate-0", "R-gate-1", "R-other-0", "R-other-1", "R-other-2", "R-other-3"];

  it("each of the 11 independent-review defects has its own entry, found by its label", () => {
    expect(fromReview.map((e) => e.externalIds)).toEqual(LABELS.map((label) => [label]));
    for (const label of LABELS) expect(lookupFindings(ledger, { id: label }).map((r) => r.entry.externalIds), label).toEqual([[label]]);
    for (const e of fromReview) {
      expect(e.origin, e.id).toBe("agent-review");
      // The review is not in the repository: what it said about severity and category is stated as unknown.
      expect([e.graphifyKeys, e.sources, e.category, e.severity, e.severityLevel], e.id).toEqual([[], [], "unknown", "unknown", undefined]);
      expect(e.notes, e.id).toContain("The repository keeps no copy of that review");
      // The commit with the fix is cited as evidence, so check:ledger verifies that it exists.
      const fixedIn = e.verification?.fixedIn ?? "";
      expect(e.evidence.some((x) => x.startsWith("commit:") && fixedIn.startsWith(x.slice("commit:".length))), `${e.id}: ${fixedIn}`).toBe(true);
    }
    expect(fromGraphify.filter((e) => (e.origin ?? "graphify") !== "graphify")).toEqual([]);
    // The documents name the same ids as the ledger.
    const ids = `${fromReview[0]?.id}–${fromReview.at(-1)?.id}`;
    for (const doc of ["docs/STATUS.md", "docs/quality/GRAPHIFY-LEDGER.md", "docs/roadmap/stage-1/PART-I.md"]) expect(readFileSync(join(ROOT, doc), "utf8"), doc).toContain(ids);
  });

  it("severityLevel follows the reported severity; a fixed entry has a root cause category, a refuted one has none", () => {
    const LEVEL: Record<string, string | undefined> = { bug: "high", risk: "medium", nit: "low", medium: "medium", low: "low", unknown: undefined };
    for (const e of backfilled) {
      expect(Object.keys(LEVEL), e.id).toContain(e.severity);
      expect(e.severityLevel, `${e.id}: ${e.severity}`).toBe(LEVEL[e.severity]);
      if (e.status === "fixed") expect(e.rootCauseCategory, e.id).toBeDefined();
      if (e.status === "false-positive") expect(e.rootCauseCategory, e.id).toBeUndefined();
    }
  });

  it("relatedTo holds every entry that an entry's text names, and each root cause group has several entries", () => {
    const byLabel = new Map(ledger.entries.flatMap((e) => (e.externalIds ?? []).map((label) => [label, e.id] as const)));
    for (const e of backfilled) {
      const text = [e.title, ...e.aliases, e.resolution, ...e.evidence, e.notes].join(" ");
      const labels = (text.match(/\bR-(?:guard|gate|other)-\d\b/g) ?? []).map((label) => byLabel.get(label) ?? label);
      const named = [...(text.match(/\bGF-\d{4}\b/g) ?? []), ...labels].filter((id) => id !== e.id);
      expect(named.filter((id) => !e.relatedTo?.includes(id)), e.id).toEqual([]);
    }
    const groups = new Set(backfilled.flatMap((e) => e.rootCauseGroup ?? []));
    expect(groups.size).toBeGreaterThan(0);
    for (const group of groups) expect(ledgerMetrics(ledger).rootCauseGroups[group]?.length, group).toBeGreaterThan(1);
  });
});
