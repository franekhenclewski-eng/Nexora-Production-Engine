import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { MIN_TEST_NEEDLE, checkEvidence, citedTestFiles, runCitedTests, splitEvidence } from "../src/quality/graphify-evidence.js";
import {
  LEDGER_ORIGINS,
  LEDGER_STATES,
  LEDGER_STATUSES,
  LedgerEntrySchema,
  RECURRENCE_OUTCOMES,
  REOPEN_REASON,
  ROOT_CAUSE_CATEGORIES,
  SEVERITY_LEVELS,
  STATES_BY_STATUS,
  type Ledger,
  type ReviewFinding,
  matchFinding,
  normalizeTitle,
  parseLedger,
  parseReview,
  parseReviews,
  recordReview,
  renderTriage,
  reopenedEntries,
  titleSimilarity,
  triage,
} from "../src/quality/graphify-ledger.js";
import {
  DEFAULT_LEDGER,
  STALE_LOCK_MS,
  acquireLedgerLock,
  lockFileFor,
  run,
  staleLockAsideFor,
  tempFileFor,
} from "../src/quality/graphify-triage-cli.js";
import { mergeApprovals } from "./merge-approval.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HEAD_A = "a".repeat(64);
const HEAD_B = "b".repeat(64);
const KEY1 = "1".repeat(64);
const KEY2 = "2".repeat(64);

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
const review = (findings: ReviewFinding[], head = HEAD_A, extra: Record<string, unknown> = {}) =>
  parseReview({ head_sha: head, findings, ...extra });
const ledgerOf = (findings: ReviewFinding[]) => recordReview(emptyLedger(), review(findings), "2026-12-20");
const resolveEntry = (ledger: Ledger, id: string, patch: Record<string, unknown>): Ledger =>
  parseLedger({ ...ledger, entries: ledger.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
const FIXED = { status: "fixed", resolution: "fixed", evidence: ["test:tests/x.test.ts › y"] };
const WHY = "The reported path is unreachable: the schema rejects that input first.";

describe("the repository's Graphify ledger (NEXORA-OP-1 §11)", () => {
  const ledger = parseLedger(JSON.parse(readFileSync(join(ROOT, DEFAULT_LEDGER), "utf8")));

  it("parses: contiguous ids, unique keys, evidence rules", () => {
    expect(ledger.entries.length).toBeGreaterThan(0);
  });

  it("every test:/doc: evidence names an existing file (npm run check:ledger runs the cited tests)", () => {
    for (const entry of ledger.entries) {
      for (const evidence of entry.evidence) {
        const { kind, path } = splitEvidence(evidence);
        if (kind === "test" || kind === "doc") expect(existsSync(join(ROOT, path)), `${entry.id}: ${path} must exist`).toBe(true);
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
  const parse = (...entries: object[]) => parseLedger({ version: 1, repository: "r", entries });

  it("accepts an open entry without evidence", () => {
    expect(() => parse({ ...base, status: "open" })).not.toThrow();
  });

  it.each(["fixed", "false-positive", "user-accepted"])("rejects %s without resolution and evidence", (status) => {
    expect(() => parse({ ...base, status })).toThrow(/needs a resolution/);
    expect(() => parse({ ...base, status, resolution: "r" })).toThrow(/needs evidence/);
  });

  it("fixed needs a regression test; a commit or CI run alone is not enough", () => {
    expect(() => parse({ ...base, status: "fixed", resolution: "r", evidence: ["commit:abcdef1"] })).toThrow(/regression test/);
    expect(() => parse({ ...base, status: "fixed", resolution: "r", evidence: ["ci-run:123"] })).toThrow(/regression test/);
    expect(() => parse({ ...base, ...FIXED })).not.toThrow();
  });

  it("false-positive needs a real justification and supporting evidence", () => {
    expect(() => parse({ ...base, status: "false-positive", resolution: "nope", evidence: ["doc:README.md"] })).toThrow(/justification/);
    expect(() => parse({ ...base, status: "false-positive", resolution: WHY, evidence: ["ci-run:1"] })).toThrow(/false-positive needs/);
    expect(() => parse({ ...base, status: "false-positive", resolution: WHY, evidence: ["test:tests/x.test.ts › y"] })).not.toThrow();
  });

  it("only the user accepts a risk or dismisses a blocking finding", () => {
    expect(() => parse({ ...base, status: "user-accepted", resolution: "r", evidence: ["commit:abcdef1"] })).toThrow(/user-decision/);
    expect(() => parse({ ...base, status: "user-accepted", resolution: "r", evidence: ["user-decision:chat 2026-12-20"] })).not.toThrow();
    expect(() => parse({ ...base, blocking: true, status: "false-positive", resolution: WHY, evidence: ["test:tests/x.test.ts › y"] })).toThrow(
      /blocking finding needs user-decision/,
    );
  });

  it("rejects malformed evidence: unknown kinds, non-GitHub PR comments, tests outside tests/", () => {
    for (const evidence of ["trust me", "pr-comment:x", "test:package.json", "ci-run:abc"]) {
      expect(() => parse({ ...base, ...FIXED, evidence: ["test:tests/x.test.ts › y", evidence] }), evidence).toThrow(/evidence/);
    }
  });

  it("rejects gaps or duplicates in ids, keys shared by two entries, impossible or inverted dates", () => {
    expect(() => parse({ ...base, status: "open" }, { ...base, status: "open" })).toThrow(/contiguous/);
    expect(() => parse({ ...base, id: "GF-0002", status: "open" })).toThrow(/contiguous/);
    expect(() =>
      parse({ ...base, status: "open", graphifyKeys: [KEY1] }, { ...base, id: "GF-0002", status: "open", graphifyKeys: [KEY1] }),
    ).toThrow(/recorded in GF-0001 and GF-0002/);
    expect(() => parse({ ...base, status: "open", firstSeenAt: "2026-02-31", lastSeenAt: "2026-02-31" })).toThrow(/calendar date/);
    expect(() => parse({ ...base, status: "open", lastSeenAt: "2026-12-19" })).toThrow(/before firstSeenAt/);
  });

  describe("Part I P24 optional fields (schema Phase A)", () => {
    const open = { ...base, status: "open" };
    const fixed = { ...base, ...FIXED };
    const dismissed = { ...base, status: "false-positive", resolution: WHY, evidence: ["test:tests/x.test.ts › y"] };
    const accepted = { ...base, status: "user-accepted", resolution: "r", evidence: ["user-decision:chat 2026-12-20"] };
    const byStatus: Record<string, object> = { open, fixed, "false-positive": dismissed, "user-accepted": accepted };
    const second = { id: "GF-0002" };
    const recurrence = { key: KEY1, commit: HEAD_B, date: "2026-12-21", outcome: "pending" };
    const item = { date: "2026-12-21", from: "fixed", to: "reopened", reason: "the test fails again" };

    it("the repository's ledger parses to the same data: parsing adds no key", () => {
      // Compared as data, not as text: the order of an entry's keys is free, so a hand edit may put a field anywhere.
      const data: unknown = JSON.parse(readFileSync(join(ROOT, DEFAULT_LEDGER), "utf8"));
      expect(parseLedger(data)).toStrictEqual(data);
    });

    it.each<[string, unknown]>([
      ...LEDGER_ORIGINS.map((v): [string, unknown] => ["origin", v]),
      ...ROOT_CAUSE_CATEGORIES.map((v): [string, unknown] => ["rootCauseCategory", v]),
      ...SEVERITY_LEVELS.map((v): [string, unknown] => ["severityLevel", v]),
      ["externalIds", ["review-1", "review-2"]],
      ["rootCauseGroup", "input parsing"],
      ["recurrences", [recurrence]],
      ...RECURRENCE_OUTCOMES.map((outcome): [string, unknown] => ["recurrences", [{ ...recurrence, outcome, note: "why" }]]),
      ["history", [item, { ...item, from: "new", to: "confirmed" }]],
      ["resolvedAt", "2026-12-21"],
      ["verification", { failsBefore: "abcdef1", fixedIn: HEAD_B }],
      ["verification", { fixedIn: "abcdef1" }],
    ])("accepts %s %j and keeps it unchanged", (field, value) => {
      const parsed = parse({ ...fixed, [field]: value }).entries[0]!;
      expect(parsed[field as keyof typeof parsed]).toEqual(value);
    });

    it.each<[string, unknown]>([
      ["origin", "rumour"],
      ["origin", null],
      ["externalIds", [""]],
      ["externalIds", "review-1"],
      ["state", "done"],
      ["duplicateOf", "GF-1"],
      ["relatedTo", ["0002"]],
      ["rootCauseGroup", " "],
      ["rootCauseCategory", "bug"],
      ["severityLevel", "nit"],
      ["recurrences", [{ ...recurrence, key: "xyz" }]],
      ["recurrences", [{ ...recurrence, commit: "abc" }]],
      ["recurrences", [{ ...recurrence, date: "2026-02-31" }]],
      ["recurrences", [{ ...recurrence, outcome: "unsure", note: "why" }]],
      ["recurrences", [{ ...recurrence, extra: 1 }]],
      ["recurrences", [{ key: KEY1, commit: HEAD_B, date: "2026-12-21" }]],
      ["history", [{ ...item, date: "21.12.2026" }]],
      ["history", [{ ...item, from: "broken" }]],
      ["history", [{ ...item, to: "broken" }]],
      ["history", [{ ...item, reason: "" }]],
      ["history", [{ date: "2026-12-21", from: "fixed", to: "open" }]],
      ["history", [{ ...item, extra: 1 }]],
      ["resolvedAt", "2026-02-31"],
      ["verification", { failsBefore: "HEAD" }],
      ["verification", { fixedIn: "main" }],
      ["verification", { extra: "abcdef1" }],
    ])("refuses %s %j", (field, value) => {
      const result = LedgerEntrySchema.safeParse({ ...fixed, [field]: value });
      expect(result.success).toBe(false);
      // Refused for its value: an unknown key would be refused without a path.
      expect(result.error!.issues.map((i) => i.path[0])).toContain(field);
    });

    it("a classified recurrence needs a note; a pending one does not", () => {
      for (const outcome of RECURRENCE_OUTCOMES.filter((o) => o !== "pending")) {
        expect(() => parse({ ...fixed, recurrences: [{ ...recurrence, outcome }] }), outcome).toThrow(/needs a note/);
      }
      expect(() => parse({ ...fixed, recurrences: [recurrence] })).not.toThrow();
    });

    it("allows exactly the states of PART-I.md §4 for each status, and no state at all", () => {
      const allowed: Record<string, string[]> = {
        open: ["new", "investigating", "confirmed", "known-open", "reopened"],
        fixed: ["stale"],
        "false-positive": ["not-actionable"],
        "user-accepted": [],
      };
      for (const status of LEDGER_STATUSES) {
        expect(() => parse(byStatus[status]!), status).not.toThrow();
        for (const state of LEDGER_STATES.filter((s) => s !== "duplicate")) {
          const attempt = () => parse({ ...byStatus[status], state });
          if (allowed[status]!.includes(state)) expect(attempt, `${status}/${state}`).not.toThrow();
          else expect(attempt, `${status}/${state}`).toThrow(new RegExp(`state ${state} does not belong to status ${status}`));
        }
        // A duplicate has its canonical entry's status, whichever it is.
        expect(() => parse(byStatus[status]!, { ...byStatus[status], ...second, state: "duplicate", duplicateOf: "GF-0001" }), status).not.toThrow();
      }
    });

    it("PART-I.md §4 lists the transitions that a merged ledger, which has no open entry, can show (P25 enforces the list)", () => {
      const part = readFileSync(join(ROOT, "docs/roadmap/stage-1/PART-I.md"), "utf8");
      const bullets = (part.split("**Allowed transitions:**\n")[1]?.split("\n\n")[0] ?? "").split("\n");
      const sameStatus = bullets.find((line) => line.startsWith("- resolved, status unchanged")) ?? "";
      for (const status of LEDGER_STATUSES.filter((s) => s !== "open")) {
        for (const state of STATES_BY_STATUS[status]) {
          expect(sameStatus).toContain(`${state === "duplicate" ? "any resolved entry" : status} → ${state}`);
        }
      }
      expect(bullets.some((line) => line.startsWith("- duplicate → duplicate of another canonical entry"))).toBe(true);
      const net = bullets.find((line) => line.includes("checkTransitions(base, head)")) ?? "";
      expect(net).toContain("An entry the base does not have counts as new.");
      expect(net).toMatch(/new `history` items must form a chain of allowed transitions/);
    });

    it("state duplicate and duplicateOf need each other", () => {
      expect(() => parse(fixed, { ...fixed, ...second, state: "duplicate" })).toThrow(/state duplicate needs duplicateOf/);
      expect(() => parse(fixed, { ...fixed, ...second, duplicateOf: "GF-0001" })).toThrow(/duplicateOf needs state duplicate/);
      expect(() => parse(fixed, { ...fixed, ...second, state: "stale", duplicateOf: "GF-0001" })).toThrow(/duplicateOf needs state duplicate/);
    });

    it("duplicateOf names an existing, other entry that is no duplicate itself: no chains, no cycles", () => {
      const duplicate = (id: string, duplicateOf: string) => ({ ...fixed, id, state: "duplicate", duplicateOf });
      expect(() => parse(duplicate("GF-0001", "GF-0009"))).toThrow(/names GF-0009, which does not exist/);
      expect(() => parse(duplicate("GF-0001", "GF-0001"))).toThrow(/duplicateOf names the entry itself/);
      expect(() => parse(fixed, duplicate("GF-0002", "GF-0001"), duplicate("GF-0003", "GF-0002"))).toThrow(/GF-0003: duplicateOf names GF-0002, itself a duplicate/);
      expect(() => parse(duplicate("GF-0001", "GF-0002"), duplicate("GF-0002", "GF-0001"))).toThrow(/no chains or cycles/);
      // Two duplicates of one entry, one of them recorded before it.
      expect(() => parse(duplicate("GF-0001", "GF-0002"), { ...fixed, ...second }, duplicate("GF-0003", "GF-0002"))).not.toThrow();
    });

    it("a duplicate has its canonical entry's status", () => {
      const link = { ...second, state: "duplicate", duplicateOf: "GF-0001" };
      expect(() => parse(open, { ...fixed, ...link })).toThrow(/GF-0002: a duplicate has its canonical entry's status: fixed, but GF-0001 is open/);
      expect(() => parse(fixed, { ...open, ...link })).toThrow(/open, but GF-0001 is fixed/);
    });

    it("a duplicate may leave its evidence to its canonical entry", () => {
      const link = { ...base, ...second, state: "duplicate", duplicateOf: "GF-0001", resolution: "Same defect as GF-0001." };
      expect(() => parse(fixed, { ...link, status: "fixed" })).not.toThrow();
      expect(() => parse(dismissed, { ...link, status: "false-positive" })).not.toThrow();
      // The canonical entry still has to meet the rules.
      expect(() => parse({ ...base, status: "fixed" }, { ...link, status: "fixed" })).toThrow(/GF-0001: status fixed needs a resolution/);
      expect(() => parse({ ...base, status: "fixed", resolution: "r" }, { ...link, status: "fixed" })).toThrow(/GF-0001: status fixed needs evidence/);
    });

    it("a resolved duplicate needs a resolution that says why it is the same defect; an open one does not", () => {
      const link = { ...base, ...second, state: "duplicate", duplicateOf: "GF-0001" };
      const decided = { evidence: ["user-decision:chat 2026-12-20"] };
      for (const blocking of [false, "unknown", true]) {
        for (const status of LEDGER_STATUSES.filter((s) => s !== "open")) {
          const duplicate = { ...link, ...decided, status, blocking };
          expect(() => parse(byStatus[status]!, duplicate), `${status} ${blocking}`).toThrow(new RegExp(`GF-0002: status ${status} needs a resolution`));
          expect(() => parse(byStatus[status]!, { ...duplicate, resolution: "Same defect as GF-0001." }), `${status} ${blocking}`).not.toThrow();
        }
        expect(() => parse(open, { ...link, status: "open", blocking }), String(blocking)).not.toThrow();
      }
    });

    it("a duplicate needs its own user-decision: evidence: the one on its canonical entry does not cover it", () => {
      const link = { ...base, ...second, state: "duplicate", duplicateOf: "GF-0001" };
      const decided = { evidence: ["user-decision:chat 2026-12-20"] };
      for (const blocking of [false, "unknown", true]) {
        const duplicate = { ...link, status: "user-accepted", resolution: "See GF-0001.", blocking };
        expect(() => parse(accepted, duplicate), String(blocking)).toThrow(/GF-0002: user-accepted needs user-decision/);
        expect(() => parse(accepted, { ...duplicate, ...decided }), String(blocking)).not.toThrow();
      }
      for (const blocking of ["unknown", true]) {
        const duplicate = { ...link, status: "false-positive", resolution: "Same defect as GF-0001.", blocking };
        for (const canonical of [dismissed, { ...dismissed, ...decided }]) {
          expect(() => parse(canonical, duplicate), String(blocking)).toThrow(/GF-0002: a .*blocking.* needs user-decision/);
          expect(() => parse(canonical, { ...duplicate, ...decided }), String(blocking)).not.toThrow();
        }
      }
    });

    it("the report names the canonical entry whose evidence a re-posted duplicate relies on", () => {
      const keyed = { graphifyKeys: [KEY2], state: "duplicate", duplicateOf: "GF-0001" };
      const report = (duplicate: object) =>
        renderTriage(triage(parse(fixed, { ...base, ...second, ...keyed, ...duplicate }), review([finding({ key: KEY2 })], HEAD_B)));
      expect(report({ status: "fixed", resolution: "Same defect." })).toContain(
        "Evidence to re-verify:\n- GF-0002 (fixed): Same defect. — duplicate of GF-0001, re-verify the evidence of GF-0001\n",
      );
      expect(report(FIXED)).toContain(
        "- GF-0002 (fixed): fixed — test:tests/x.test.ts › y — duplicate of GF-0001, re-verify the evidence of GF-0001\n",
      );
      const alone = renderTriage(triage(parse({ ...fixed, graphifyKeys: [KEY1] }), review([finding({ key: KEY1 })], HEAD_B)));
      expect(alone).toContain("- GF-0001 (fixed): fixed — test:tests/x.test.ts › y\n");
    });

    it("relatedTo names existing, other entries", () => {
      expect(() => parse({ ...open, relatedTo: ["GF-0002"] }, { ...fixed, ...second, relatedTo: ["GF-0001"] })).not.toThrow();
      expect(() => parse({ ...open, relatedTo: ["GF-0001"] })).toThrow(/relatedTo names the entry itself/);
      expect(() => parse({ ...open, relatedTo: ["GF-0002"] })).toThrow(/relatedTo names GF-0002, which does not exist/);
    });

    it("an external id is recorded once in the whole ledger", () => {
      expect(() => parse({ ...open, externalIds: ["review-1"] }, { ...open, ...second, externalIds: ["review-2"] })).not.toThrow();
      expect(() => parse({ ...open, externalIds: ["review-1"] }, { ...open, ...second, externalIds: ["review-1"] })).toThrow(
        /GF-0002: external id review-1 is already recorded in GF-0001/,
      );
      expect(() => parse({ ...open, externalIds: ["review-1", "review-1"] })).toThrow(/already recorded/);
    });

    describe("the GF-0045 reopen keeps the optional fields valid", () => {
      const DAY = "2026-12-21";
      const blockingReview = (...keys: string[]) =>
        review(keys.map((key) => finding({ title: `Finding ${key[0]}`, key })), HEAD_B, { blocking_count: 1 });
      const first = { ...dismissed, graphifyKeys: [KEY1] };
      const duplicate = { ...dismissed, ...second, graphifyKeys: [KEY2], state: "duplicate", duplicateOf: "GF-0001" };
      const decided = { evidence: ["user-decision:chat 2026-12-20"] };

      it("an entry without optional fields is reopened as before, with no new key", () => {
        const before = parse(first);
        const after = recordReview(before, blockingReview(KEY1), DAY).entries[0]!;
        expect(JSON.stringify(after)).toBe(
          JSON.stringify({
            ...before.entries[0],
            aliases: ["Finding 1"],
            symbol: finding().symbol,
            blocking: true,
            status: "open",
            heads: [HEAD_A, HEAD_B],
            lastSeenAt: DAY,
            notes: `Reopened ${DAY}: ${REOPEN_REASON} (${WHY}).`,
          }),
        );
      });

      it("a reopened entry that has a state gets state reopened and keeps its other optional fields", () => {
        const optional = { origin: "pr-review", externalIds: ["review-1"], relatedTo: ["GF-0002"] };
        const before = parse({ ...first, ...optional, state: "not-actionable" }, { ...open, ...second });
        const after = recordReview(before, blockingReview(KEY1), DAY);
        expect(after.entries[0]).toMatchObject({ ...optional, status: "open", state: "reopened", blocking: true });
        expect(reopenedEntries(before, after).map((e) => e.id)).toEqual(["GF-0001"]);
      });

      it("a reopened entry loses its resolvedAt, and so do its duplicates and a detached one (GF-0078)", () => {
        const resolvedAt = "2026-12-20";
        const before = parse({ ...first, resolvedAt }, { ...duplicate, resolvedAt });
        const both = recordReview(before, blockingReview(KEY1), DAY);
        expect(both.entries.map((e) => [e.status, e.resolvedAt])).toEqual([["open", undefined], ["open", undefined]]);
        const detached = recordReview(before, blockingReview(KEY2), DAY);
        expect(detached.entries.map((e) => [e.status, e.resolvedAt])).toEqual([["false-positive", resolvedAt], ["open", undefined]]);
      });

      it("a reopened duplicate is detached from its canonical entry, which stays dismissed", () => {
        for (const canonical of [first, { ...first, ...decided }]) {
          const before = parse(canonical, duplicate);
          const after = recordReview(before, blockingReview(KEY2), DAY);
          expect(after.entries[0]).toEqual(before.entries[0]);
          expect(after.entries[1]).toMatchObject({ status: "open", state: "reopened", blocking: true });
          expect(after.entries[1]).not.toHaveProperty("duplicateOf");
          expect(after.entries[1]!.notes).toMatch(/^Reopened 2026-12-21: a review gated it as blocking.* No longer recorded as a duplicate of GF-0001\.$/);
          expect(reopenedEntries(before, after).map((e) => e.id)).toEqual(["GF-0002"]);
        }
      });

      it("the duplicates of a reopened entry follow its status and stay its duplicates, also one the user dismissed", () => {
        const third = { ...duplicate, ...decided, id: "GF-0003", graphifyKeys: [] };
        const unrelated = { ...first, id: "GF-0004", graphifyKeys: [], state: "not-actionable" };
        const before = parse(first, duplicate, third, unrelated);
        const after = recordReview(before, blockingReview(KEY1), DAY);
        expect(after.entries.map((e) => [e.id, e.status, e.state, e.duplicateOf, e.blocking])).toEqual([
          ["GF-0001", "open", undefined, undefined, true],
          ["GF-0002", "open", "duplicate", "GF-0001", false],
          ["GF-0003", "open", "duplicate", "GF-0001", false],
          ["GF-0004", "false-positive", "not-actionable", undefined, false],
        ]);
        expect(after.entries[1]).toMatchObject({ heads: [HEAD_A], notes: "Reopened 2026-12-21 with GF-0001, its canonical entry." });
        expect(reopenedEntries(before, after).map((e) => e.id)).toEqual(["GF-0001", "GF-0002", "GF-0003"]);
        // Recording the same review again changes nothing.
        expect(recordReview(after, blockingReview(KEY1), DAY)).toEqual(after);
      });

      it("a review that blocks on an entry and on its duplicate reopens both and keeps the link, in either order", () => {
        const before = parse(first, duplicate);
        const after = recordReview(before, blockingReview(KEY1, KEY2), DAY);
        expect(after.entries.map((e) => [e.status, e.state, e.duplicateOf, e.blocking])).toEqual([
          ["open", undefined, undefined, true],
          ["open", "duplicate", "GF-0001", true],
        ]);
        expect(recordReview(before, blockingReview(KEY2, KEY1), DAY)).toEqual(after);
      });

      it("the history items of the reopen can be added to its result (P25)", () => {
        const before = parse({ ...first, state: "not-actionable", history: [item] }, duplicate);
        const after = recordReview(before, blockingReview(KEY1), DAY);
        expect(after.entries.map((e) => e.history)).toEqual([[item], undefined]);
        const was = new Map(before.entries.map((e) => [e.id, e]));
        for (const e of reopenedEntries(before, after)) {
          const old = was.get(e.id)!;
          const change = e.state === "reopened" ? { from: old.state ?? old.status, to: e.state } : { from: old.status, to: e.status };
          e.history = [...(e.history ?? []), { date: DAY, ...change, reason: REOPEN_REASON }];
        }
        expect(parseLedger(after).entries.map((e) => e.history?.map((h) => [h.from, h.to]))).toEqual([
          [["fixed", "reopened"], ["not-actionable", "reopened"]],
          [["false-positive", "open"]],
        ]);
      });

      it("the input ledger is not changed, and the result shares no list or object with it", () => {
        const before = parse(
          { ...first, state: "not-actionable", externalIds: ["review-1"], relatedTo: ["GF-0002"], recurrences: [recurrence], history: [item], verification: { fixedIn: HEAD_A } },
          duplicate,
        );
        const copy = structuredClone(before);
        const after = recordReview(before, blockingReview(KEY1), DAY);
        expect(before).toEqual(copy);
        const [was, is] = [before.entries[0]!, after.entries[0]!];
        for (const field of ["externalIds", "relatedTo", "recurrences", "history", "verification"] as const) {
          expect(is[field], field).toEqual(was[field]);
          expect(is[field], field).not.toBe(was[field]);
        }
        expect(is.history![0]).not.toBe(was.history![0]);
      });

      it("the report names a reopened duplicate with its canonical entry, before and after --update", () => {
        const before = parse(first, { ...duplicate, ...decided });
        const both = blockingReview(KEY1, KEY2);
        const dry = renderTriage(triage(before, both));
        expect(dry).toMatch(/\| known-open \(to be reopened by --update\) \| GF-0001 [^|]*\| false-positive \(--update reopens it: open, blocking\) \|/);
        expect(dry).toMatch(
          /\| known-open \(to be reopened by --update\) \| GF-0002 [^|]*\| false-positive \(--update reopens it with GF-0001: open, blocking\) \|[^\n]*resolve the two together; [^\n]*user-decision: evidence on the duplicate itself/,
        );
        expect(dry).toContain("known open: 2 (to be reopened by --update: 2) · known recurring (resolved): 0");
        const wet = renderTriage(triage(before, both), { reopened: reopenedEntries(before, recordReview(before, both, DAY)) });
        expect(wet).toMatch(/\| known-open \(reopened\) \| GF-0001 [^|]*\| open \(reopened from false-positive, blocking\) \|/);
        expect(wet).toMatch(/\| known-open \(reopened\) \| GF-0002 [^|]*\| open \(reopened from false-positive with GF-0001, blocking\) \|[^\n]*resolve the two together; [^\n]*user-decision: evidence on the duplicate itself/);
        expect(wet).toMatch(/\n- GF-0002: [^\n]*Status open, blocking\. Duplicate of GF-0001\.\n/);
        expect(wet).toContain("known open: 2 (reopened by this update: 2) · known recurring (resolved): 0");

        // A duplicate the review does not report is still listed, with its own reason.
        const one = blockingReview(KEY1);
        const listed = renderTriage(triage(before, one), { reopened: reopenedEntries(before, recordReview(before, one, DAY)) });
        expect(listed).toMatch(/Reopened by this update[^\n]*\n- GF-0001: [^\n]*Reason: a review gated it as blocking[^\n]*\n\n/);
        expect(listed).toMatch(/Duplicates reopened with their canonical entry[^\n]*\n- GF-0002: [^\n]*Status open\. Duplicate of GF-0001\.\n/);

        // A detached duplicate is reported as any reopened entry.
        const linked = parse(first, duplicate);
        const alone = blockingReview(KEY2);
        const detached = renderTriage(triage(linked, alone), { reopened: reopenedEntries(linked, recordReview(linked, alone, DAY)) });
        expect(detached).toMatch(/\| GF-0002 [^|]*\| open \(reopened from false-positive, blocking\) \|/);
        expect(detached).not.toContain("Duplicates reopened");
      });

      it("the report without --update names every duplicate that --update reopens, with the status it will have", () => {
        const third = { ...duplicate, ...decided, id: "GF-0003", graphifyKeys: [], blocking: true };
        const unrelated = { ...duplicate, id: "GF-0005", graphifyKeys: [], duplicateOf: "GF-0004" };
        const before = parse(first, { ...duplicate, ...decided }, third, { ...first, id: "GF-0004", graphifyKeys: [] }, unrelated);
        const listed = (...keys: string[]) => {
          const reviewed = blockingReview(...keys);
          const statuses = new Map(recordReview(before, reviewed, DAY).entries.map((e) => [e.id, `${e.status}${e.blocking === true ? ", blocking" : ""}`]));
          const lines = renderTriage(triage(before, reviewed)).split("\n").filter((l) => l.includes("is a duplicate of"));
          for (const line of lines) expect(line).toContain(`(status ${statuses.get(line.slice(2, 9))})`);
          return lines;
        };
        const followsBlocking = "- GF-0003 (false-positive) is a duplicate of GF-0001: --update reopens it too (status open, blocking).";
        expect(listed(KEY1)).toEqual(["- GF-0002 (false-positive) is a duplicate of GF-0001: --update reopens it too (status open).", followsBlocking]);
        // Reported by the blocking review as well, so it becomes blocking too.
        expect(listed(KEY1, KEY2)).toEqual([
          "- GF-0002 (false-positive) is a duplicate of GF-0001: --update reopens it too (status open, blocking).",
          followsBlocking,
        ]);
        // Nothing is reopened: the review does not report the canonical entry, or does not block.
        expect(listed(KEY2)).toEqual([]);
        expect(renderTriage(triage(before, review([finding({ key: KEY1 })], HEAD_B, { blocking_count: 0 })))).not.toContain("is a duplicate of");
      });
    });
  });
});

describe("ledger schema: independentReviews was removed on 2026-12-20 with the rule that merges need Graphify's review (NEXORA-OP-1 §2.5, §11)", () => {
  const record = {
    pr: 2,
    graphifyReviewedCommit: HEAD_A,
    reviewedThrough: HEAD_B,
    reviewedAt: "2026-12-20",
    reviewer: "agent review workflow",
    scope: "every file changed between the two commits",
    findings: 0,
    resolution: "nothing to resolve",
    verdict: "clean",
  };

  it("refuses a ledger that still carries independentReviews, empty or not (an unknown key)", () => {
    expect(Object.keys(parseLedger({ version: 1, repository: "r", entries: [] }))).toEqual(["version", "repository", "entries"]);
    for (const independentReviews of [[], [record]]) expect(() => parseLedger({ version: 1, repository: "r", entries: [], independentReviews })).toThrow(/independentReviews/);
  });

  it("check:ledger refuses a ledger file that still carries independentReviews", () => {
    const cwd = mkdtempSync(join(tmpdir(), "nexora-ledger-ir-"));
    try {
      writeFileSync(join(cwd, "ledger.json"), JSON.stringify({ version: 1, repository: "r", entries: [], independentReviews: [] }));
      expect(() => run(["--check-evidence", "--ledger", "ledger.json"], cwd)).toThrow(/independentReviews/);
      writeFileSync(join(cwd, "ledger.json"), JSON.stringify({ version: 1, repository: "r", entries: [] }));
      expect(run(["--check-evidence", "--ledger", "ledger.json"], cwd).ok).toBe(true);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("the repository's ledger carries no independentReviews", () => {
    expect(Object.keys(JSON.parse(readFileSync(join(ROOT, "docs/quality/graphify-ledger.json"), "utf8")) as object)).not.toContain("independentReviews");
  });

  it("every resolution in the repository's ledger that names a piece removed on 2026-12-20 says it was removed", () => {
    // The go-ahead machinery, the lockfile/bin refusal and independentReviews were removed with the rule (NEXORA-OP-1 §2.5);
    // a resolution that names them must not describe them as current.
    const REMOVED = /go-ahead|goAhead|recordGoAhead|user-authorized|SHADOWABLE_BINS|changedGateRuntimeLock|independentReviews|§2\.5 step 4/;
    const { entries } = JSON.parse(readFileSync(join(ROOT, "docs/quality/graphify-ledger.json"), "utf8")) as { entries: { id: string; resolution: string | null }[] };
    const stale = entries.filter((e) => e.resolution !== null && REMOVED.test(e.resolution) && !/removed on 2026-12-20/.test(e.resolution)).map((e) => e.id);
    expect(stale).toEqual([]);
  });
});

describe("review input", () => {
  const status = (extra: Record<string, unknown>) => ({
    review: { head_sha: HEAD_A, status: "completed", findings_total: 22, blocking_count: 0, top_findings: [finding()], ...extra },
    state: "x",
  });

  it("reads review_status output and reports partial coverage", () => {
    const r = parseReview(status({ updated_at: "2026-12-20T06:46:43Z" }));
    expect(r).toMatchObject({ headSha: HEAD_A, findingsTotal: 22, blockingCount: 0, seenAt: "2026-12-20" });
    expect(triage(emptyLedger(), r).partialCoverage).toBe(true);
  });

  it("rejects unfinished or superseded reviews and explains a review listing", () => {
    expect(() => parseReview(status({ status: "running" }))).toThrow(/not completed/);
    expect(() => parseReview(status({ superseded: true }))).toThrow(/superseded/);
    expect(() => parseReview({ reviews: [] })).toThrow(/pr_number/);
    expect(() => parseReview({ findings: [] })).toThrow(/unrecognised Graphify review input/);
  });

  it("an incomplete review is always partial", () => {
    const r = parseReview(status({ findings_total: 1, coverage_complete: false }));
    expect(triage(emptyLedger(), r).partialCoverage).toBe(true);
  });

  it("reads a plain { head_sha, findings } object", () => {
    expect(triage(emptyLedger(), review([finding()])).partialCoverage).toBe(false);
  });

  it("GF-0033 a review_status or plain input without blocking_count has an unknown gate, never 0", () => {
    const withoutGate = status({});
    delete (withoutGate.review as Record<string, unknown>).blocking_count;
    const fromStatus = parseReview(withoutGate);
    const plain = review([finding()]);
    for (const r of [fromStatus, plain]) {
      expect(r.blockingCount).toBeNull();
      const ledger = recordReview(emptyLedger(), r, "2026-12-20");
      expect(ledger.entries[0]!.blocking).toBe("unknown");
      expect(() => resolveEntry(ledger, "GF-0001", { status: "false-positive", resolution: WHY, evidence: ["test:tests/x.test.ts › y"] })).toThrow(
        /blocking state is unknown.*needs user-decision/,
      );
      expect(renderTriage(triage(emptyLedger(), r))).toContain("blocking: unknown");
    }
    // An explicit gate is still read as given.
    expect(parseReview(status({})).blockingCount).toBe(0);
    expect(review([finding()], HEAD_A, { blocking_count: 0 }).blockingCount).toBe(0);
    expect(recordReview(emptyLedger(), review([finding()], HEAD_A, { blocking_count: 0 }), "2026-12-20").entries[0]!.blocking).toBe(false);
  });
});

describe("matching: only a Graphify key or an exact title makes a finding known", () => {
  const ledger = ledgerOf([finding()]);

  it("matches the identical title, regardless of line number, case and punctuation", () => {
    expect(matchFinding(ledger, finding({ line: 190, title: "features like ORDER tracking are classified as analytics!" }))?.entry.id).toBe("GF-0001");
  });

  it.each([
    ["a reworded title", "Order tracking features are wrongly classified as analytics"],
    ["the opposite defect", "Features like order tracking are not classified as analytics"],
    ["a different defect in the same symbol", "A store locator is tagged as e-commerce and payments"],
  ])("does not treat %s as known", (_label, title) => {
    expect(matchFinding(ledger, finding({ title }))).toBeUndefined();
  });

  it("keeps operators, digits and non-Latin words in titles", () => {
    expect(normalizeTitle("Uses >= instead of >")).not.toBe(normalizeTitle("Uses > instead of >="));
    expect(normalizeTitle("Returns 1 instead of 0")).not.toBe(normalizeTitle("Returns 0 instead of 1"));
    expect(normalizeTitle("Утечка памяти")).not.toBe(normalizeTitle("Ошибка в разборе даты"));
    expect(normalizeTitle("!!!")).toBe("");
    const nonLatin = ledgerOf([finding({ title: "Ошибка в разборе даты" })]);
    expect(matchFinding(nonLatin, finding({ title: "Утечка памяти" }))).toBeUndefined();
    expect(matchFinding(ledgerOf([finding({ title: "!!!" })]), finding({ title: "???" }))).toBeUndefined();
  });

  it("does not match across files, categories or different known symbols", () => {
    expect(matchFinding(ledger, finding({ file: "src/other.ts" }))).toBeUndefined();
    expect(matchFinding(ledger, finding({ category: "cleanup" }))).toBeUndefined();
    expect(matchFinding(ledger, finding({ symbol: "otherSymbol" }))).toBeUndefined();
    expect(matchFinding(ledger, finding({ symbol: null }))?.entry.id).toBe("GF-0001");
  });

  it("similar titles are only a possible match, reported as new work", () => {
    const fixed = resolveEntry(ledger, "GF-0001", FIXED);
    const result = triage(fixed, review([finding({ title: "Features like order tracking are not classified as analytics" })], HEAD_B));
    expect(result.findings[0]).toMatchObject({ kind: "possible-match", possible: { entry: { id: "GF-0001" } } });
    expect(renderTriage(result)).toContain("investigate as new");
  });

  it("two different findings with null symbols in the same file and category stay distinct (GF-0023)", () => {
    const user = finding({ title: "Missing null check for user", file: "src/a.ts", symbol: null, category: "bug" });
    const order = finding({ title: "Missing null check for order", file: "src/a.ts", symbol: null, category: "bug" });
    const ledger = ledgerOf([user]);
    expect(ledger.entries[0]).toMatchObject({ id: "GF-0001", file: "src/a.ts", symbol: null, category: "bug" });
    expect(matchFinding(ledger, order)).toBeUndefined();
    const result = triage(ledger, review([order], HEAD_B));
    expect(result.findings[0]!.kind).toBe("possible-match");
    expect(result.findings[0]!.match).toBeUndefined();
    expect(result.openNotSeen.map((e) => e.id)).toEqual(["GF-0001"]);
    const next = recordReview(ledger, review([order], HEAD_B), "2026-12-21");
    expect(next.entries.map((e) => [e.id, e.title, e.heads])).toEqual([
      ["GF-0001", "Missing null check for user", [HEAD_A]],
      ["GF-0002", "Missing null check for order", [HEAD_B]],
    ]);
    expect(next.entries[0]!.aliases).toEqual([]);
  });

  it("title similarity keeps negations", () => {
    expect(titleSimilarity("The check fails", "check fails")).toBe(1);
    expect(titleSimilarity("check fails", "check does not fail")).toBeLessThan(1);
    expect(titleSimilarity("", "x y")).toBe(0);
  });
});

describe("recording reviews", () => {
  it("adds new findings as open entries and is idempotent per head", () => {
    const r = review([finding(), finding({ title: "Store locator tagged as e-commerce" })]);
    const once = recordReview(emptyLedger(), r, "2026-12-20");
    expect(once.entries.map((e) => [e.id, e.status, e.heads.length])).toEqual([
      ["GF-0001", "open", 1],
      ["GF-0002", "open", 1],
    ]);
    expect(recordReview(once, r, "2026-12-20")).toEqual(once);
  });

  it("GF-0034 re-recording a known head with another date still widens firstSeenAt/lastSeenAt", () => {
    const once = recordReview(emptyLedger(), review([finding()]), "2026-12-20");
    const later = recordReview(once, review([finding()]), "2026-12-22");
    expect(later.entries[0]).toMatchObject({ heads: [HEAD_A], firstSeenAt: "2026-12-20", lastSeenAt: "2026-12-22" });
    const earlier = recordReview(later, review([finding()]), "2026-12-18");
    expect(earlier.entries[0]).toMatchObject({ heads: [HEAD_A], firstSeenAt: "2026-12-18", lastSeenAt: "2026-12-22" });
    expect(recordReview(earlier, review([finding()]), "2026-12-21")).toEqual(earlier); // a date inside the range changes nothing
  });

  it("a possible match becomes its own entry with a note, never an alias", () => {
    const ledger = resolveEntry(ledgerOf([finding()]), "GF-0001", FIXED);
    const opposite = finding({ title: "Features like order tracking are not classified as analytics" });
    const next = recordReview(ledger, review([opposite], HEAD_B), "2026-12-21");
    expect(next.entries).toHaveLength(2);
    expect(next.entries[0]!.aliases).toEqual([]);
    expect(next.entries[1]).toMatchObject({ status: "open", notes: expect.stringContaining("Possible duplicate of GF-0001") });
  });

  it("two findings of one review never collapse into one entry, even with identical titles", () => {
    const ledger = recordReview(emptyLedger(), review([finding({ line: 10 }), finding({ line: 99 })]), "2026-12-20");
    expect(ledger.entries).toHaveLength(2);
    const next = recordReview(ledger, review([finding({ line: 10 }), finding({ line: 99 })], HEAD_B), "2026-12-21");
    expect(next.entries.map((e) => e.heads.length)).toEqual([2, 2]);
    expect(triage(ledger, review([finding(), finding()], HEAD_B)).openNotSeen).toEqual([]);
  });

  it("a recurrence on a new head adds head and date but keeps the status", () => {
    const fixed = resolveEntry(ledgerOf([finding()]), "GF-0001", FIXED);
    const next = recordReview(fixed, review([finding({ line: 200 })], HEAD_B), "2026-12-22");
    expect(next.entries[0]).toMatchObject({ status: "fixed", heads: [HEAD_A, HEAD_B], lastSeenAt: "2026-12-22" });
    expect(fixed.entries[0]!.heads).toEqual([HEAD_A]); // input not mutated
  });

  it("findings of a blocking review are marked blocking", () => {
    const next = recordReview(emptyLedger(), review([finding()], HEAD_A, { blocking_count: 1 }), "2026-12-20");
    expect(next.entries[0]!.blocking).toBe(true);
  });
});

describe("Graphify inline PR comments", () => {
  const body = (title: string, key = KEY1) =>
    `**Risk** · ${title.slice(0, 5)}…\n\n**Finding:** ${title}\n\n<!-- graphify-finding:v1 key=${key} basis=run_finding title=1f10 -->`;
  const comment = (over: Record<string, unknown> = {}) => ({
    user: { login: "graphify-labs[bot]" },
    path: "src/analysis/gaps.ts",
    original_commit_id: HEAD_A,
    original_line: 457,
    line: 457,
    html_url: "https://github.com/o/r/pull/1#discussion_r1",
    created_at: "2026-12-19T23:39:46Z",
    body: body("A non-payment tool is treated as the payment provider"),
    ...over,
  });

  it("parses one review per reviewed commit, oldest first, dated by the comments, skipping replies", () => {
    const reviews = parseReviews([
      comment({ original_commit_id: HEAD_B, created_at: "2026-12-20T08:00:00Z", body: body("x", KEY2) }),
      comment(),
      comment({ user: { login: "someone" }, body: "Confirmed and fixed" }),
      comment({ body: "**Risk** · no marker here" }),
    ]);
    expect(reviews.map((r) => [r.headSha, r.findings.length, r.seenAt])).toEqual([
      [HEAD_A, 1, "2026-12-19"],
      [HEAD_B, 1, "2026-12-20"],
    ]);
    expect(reviews[0]!.findings[0]).toMatchObject({
      title: "A non-payment tool is treated as the payment provider",
      key: KEY1,
      severity: "risk",
      category: "unknown",
    });
  });

  describe("the first line of a comment", () => {
    const picture = '<img alt="P2" src="https://app.graphify.com/github/badges/p2.svg?v=1" height="20" align="top">&nbsp; ';
    const read = (start: string) =>
      parseReviews([comment({ body: `${start}\n\nText.\n\n**Evidence** · checked against the code\n\n<!-- graphify-finding:v1 key=${KEY1} -->` })])[0]!;

    it.each([
      [`${picture}**The logo is never asked for**`, "p2", "The logo is never asked for"],
      ['<img src="x.svg" alt="P0">**`a` is *not* read**', "p0", "`a` is *not* read"],
      ["**Bug** · A lockfile is exempt\r", "bug", "A lockfile is exempt"],
      ["\n**Nit** · a &lt;= b", "nit", "a &lt;= b"],
      ["**Risk** · The whole…\n\n**Finding:** The whole title", "risk", "The whole title"],
      ["**Risk** · The whole\n\n**Finding:** The whole title", "risk", "The whole title"],
      [`${picture}**The whole...**\n\n**Finding:** The whole title`, "p2", "The whole title"],
      ["**Bug** · The defect\n\n    **Finding:** A quoted line", "bug", "The defect"],
      [`<!-- a note of the reviewer -->\n${picture}**A title below a comment**`, "p2", "A title below a comment"],
      ["**Risk** · Reads `<!--` as text", "risk", "Reads `<!--` as text"],
    ])("reads %j", (start, severity, title) => {
      expect(read(start)).toMatchObject({ findings: [{ severity, title }], unparsed: [] });
    });

    it("reads the header below a hidden note of several lines", () => {
      const review = read("<!-- a note\nin two lines -->\n<!-- and one more -->\n**Risk** · A title");
      expect(review).toMatchObject({ findings: [{ severity: "risk", title: "A title" }], unparsed: [] });
    });

    it.each([
      ["&lt; and &lt;=", "a &lt; b", "a &lt;= b"],
      ["&lt;= and &lt;==", "a &lt;= b", "a &lt;== b"],
      ["an entity in code and its sign", "The `&lt;` is read", "The `<` is read"],
      ["&amp;&amp; and ||", "Checks a &amp;&amp; b", "Checks a || b"],
      ["&& and ||", "Checks a && b", "Checks a || b"],
      ["two numeric entities", "Reads &#43;", "Reads &#45;"],
    ])("keeps two findings apart that differ only in %s", (_, first, second) => {
      const recorded = recordReview(emptyLedger(), read(`**Bug** · ${first}`), "2026-12-24");
      const [other] = parseReviews([comment({ body: `**Bug** · ${second}\n\n<!-- graphify-finding:v1 key=${KEY2} -->` })]);
      expect(recordReview(recorded, other!, "2026-12-24").entries.map((e) => e.title)).toEqual([first, second]);
    });

    it.each([
      "Potential issue",
      `${picture}\n\n**Bug** · A title`,
      "**A title**",
      '<img alt="High">**A title**',
      "**Evidence** · checked against the code",
      "<!-- a --> **A title** <!-- b -->",
      "**Risk** · A cut title…",
      "**Risk** · A cut title\n\n**Finding:**\nA cut title in full",
      "**Risk** · A title\n\n**Finding:** The title of another finding",
    ])("guesses no title for %j: the ledger gets nothing", (start) => {
      const review = read(start);
      expect(review).toMatchObject({ findings: [], findingsTotal: 1, unparsed: [expect.stringContaining(KEY1.slice(0, 12))] });
      expect(recordReview(emptyLedger(), review, "2026-12-24").entries).toEqual([]);
    });
  });

  it("a finding title with a backslash or a pipe stays in its own table cell", () => {
    const [r] = parseReviews([comment({ body: body("Splits on a\\|b and c|d") })]);
    const row = renderTriage(triage(emptyLedger(), r!)).split("\n").find((line) => line.includes("Splits on"));
    expect(row).toContain("Splits on a\\\\\\|b and c\\|d");
    // Every pipe left unescaped is a cell border.
    expect(row!.replace(/\\./g, "").split("|").some((part) => part.includes("Splits on a") && part.includes("c"))).toBe(true);
  });

  it("a marked comment that cannot be parsed is reported and makes coverage partial", () => {
    const [r] = parseReviews([comment(), comment({ body: `<!-- graphify-finding:v1 key=${KEY2} -->`, html_url: "https://github.com/o/r/pull/1#x" })]);
    expect(r!.unparsed).toHaveLength(1);
    const report = renderTriage(triage(emptyLedger(), r!));
    expect(report).toContain("could not be parsed");
    expect(report).toContain("partial");
  });

  it("a marker whose key cannot be read is reported, alone or next to a readable one", () => {
    const unreadable = "<!-- graphify-finding:v1 key=ZZZZ -->";
    const listed = [expect.stringMatching(/^a marker without a readable key https:/)];
    const [beside] = parseReviews([comment({ body: `${body("x")}\n\n${unreadable}` })]);
    expect(beside!.findings.map((f) => f.key)).toEqual([KEY1]);
    expect(beside!.unparsed).toEqual(listed);
    const [alone] = parseReviews([comment({ body: unreadable })]);
    expect(alone).toMatchObject({ headSha: HEAD_A, findings: [], findingsTotal: 1 });
    expect(alone!.unparsed).toEqual(listed);
    expect(renderTriage(triage(emptyLedger(), alone!))).toContain("could not be parsed");
  });

  it("the same key posted twice for one commit is one finding; recording stays idempotent", () => {
    const [r] = parseReviews([comment(), comment({ html_url: "https://github.com/o/r/pull/1#discussion_r2" })]);
    expect(r!.findings).toHaveLength(1);
    const once = recordReview(emptyLedger(), r!, "2026-12-20");
    expect(recordReview(once, r!, "2026-12-20")).toEqual(once);
  });

  describe("GF-0033 PR comments carry no blocking gate: fail closed", () => {
    it("GF-0033 a review read from PR comments has an unknown blocking state and its entries need user-decision to be dismissed", () => {
      const [r] = parseReviews([comment()]);
      expect(r!.blockingCount).toBeNull();
      const ledger = recordReview(emptyLedger(), r!, "2026-12-20");
      expect(ledger.entries[0]!.blocking).toBe("unknown");
      expect(() => resolveEntry(ledger, "GF-0001", { status: "false-positive", resolution: WHY, evidence: ["test:tests/x.test.ts › y"] })).toThrow(
        /blocking state is unknown.*needs user-decision/,
      );
      expect(() =>
        resolveEntry(ledger, "GF-0001", { status: "false-positive", resolution: WHY, evidence: ["test:tests/x.test.ts › y", "user-decision:chat 2026-12-20"] }),
      ).not.toThrow();
      expect(() => resolveEntry(ledger, "GF-0001", FIXED)).not.toThrow(); // a fix with a regression test needs no user
      const report = renderTriage(triage(emptyLedger(), r!));
      expect(report).toContain("blocking: unknown");
      expect(report).toContain("user-decision");
    });

    it("GF-0033 an unknown gate upgrades a non-blocking entry, never downgrades a blocking one, and a known gate keeps unknown", () => {
      const fromStatus = (blocking_count: number, head: string) =>
        review([{ title: "A non-payment tool is treated as the payment provider", file: "src/analysis/gaps.ts", category: "bug" }], head, { blocking_count });
      const nonBlocking = recordReview(emptyLedger(), fromStatus(0, HEAD_A), "2026-12-20");
      expect(nonBlocking.entries[0]!.blocking).toBe(false);
      const unknown = recordReview(nonBlocking, parseReviews([comment({ original_commit_id: HEAD_B })])[0]!, "2026-12-21");
      expect(unknown.entries[0]!.blocking).toBe("unknown");
      expect(recordReview(unknown, fromStatus(0, "c".repeat(64)), "2026-12-22").entries[0]!.blocking).toBe("unknown");
      const blocking = recordReview(emptyLedger(), fromStatus(1, HEAD_A), "2026-12-20");
      expect(recordReview(blocking, parseReviews([comment({ original_commit_id: HEAD_B })])[0]!, "2026-12-21").entries[0]!.blocking).toBe(true);
    });

    it("GF-0033 a re-posted finding already dismissed as false-positive with test evidence does not abort recording: it keeps its state, new findings are recorded and the report flags it", () => {
      const fromStatus = review([{ title: "A non-payment tool is treated as the payment provider", file: "src/analysis/gaps.ts", category: "bug", key: KEY1 }], HEAD_A, {
        blocking_count: 0,
      });
      const dismissed = resolveEntry(recordReview(emptyLedger(), fromStatus, "2026-12-20"), "GF-0001", {
        status: "false-positive",
        resolution: WHY,
        evidence: ["test:tests/x.test.ts › y"],
      });
      const [again] = parseReviews([
        comment({ original_commit_id: HEAD_B }),
        comment({ original_commit_id: HEAD_B, body: body("A brand new finding", KEY2), html_url: "https://github.com/o/r/pull/1#discussion_r2" }),
      ]);
      const next = recordReview(dismissed, again!, "2026-12-21");
      expect(next.entries.map((e) => [e.id, e.status, e.blocking, e.heads.length])).toEqual([
        ["GF-0001", "false-positive", false, 2],
        ["GF-0002", "open", "unknown", 1],
      ]);
      const report = renderTriage(triage(dismissed, again!));
      expect(report).toContain("GF-0001 is closed as false-positive without user-decision: evidence");
      expect(report).toContain("review_status");
      // A dismissal the user already decided is raised to unknown like any other entry: nothing to flag.
      const decided = resolveEntry(dismissed, "GF-0001", { evidence: ["test:tests/x.test.ts › y", "user-decision:chat 2026-12-20"] });
      expect(recordReview(decided, again!, "2026-12-21").entries[0]!.blocking).toBe("unknown");
      expect(renderTriage(triage(decided, again!))).not.toContain("GF-0001 is closed as false-positive without user-decision");
    });

    it("GF-0045 a blocking re-review of a finding dismissed without user decision reopens it instead of aborting the recording", () => {
      const gated = (blocking_count: number, head: string, extra: Parameters<typeof review>[0] = []) =>
        review([{ title: "A non-payment tool is treated as the payment provider", file: "src/analysis/gaps.ts", category: "bug", key: KEY1 }, ...extra], head, { blocking_count });
      const dismissed = resolveEntry(recordReview(emptyLedger(), gated(0, HEAD_A), "2026-12-20"), "GF-0001", {
        status: "false-positive",
        resolution: WHY,
        evidence: ["test:tests/x.test.ts › y"],
      });
      const next = recordReview(dismissed, gated(1, HEAD_B, [{ title: "A brand new finding", file: "src/x.ts", category: "bug", key: KEY2 }]), "2026-12-21");
      expect(next.entries.map((e) => [e.id, e.status, e.blocking])).toEqual([
        ["GF-0001", "open", true],
        ["GF-0002", "open", true],
      ]);
      expect(next.entries[0]!.notes).toMatch(/Reopened 2026-12-21/);
      // A dismissal the user decided stands.
      const decided = resolveEntry(dismissed, "GF-0001", { evidence: ["test:tests/x.test.ts › y", "user-decision:chat 2026-12-20"] });
      expect(recordReview(decided, gated(1, HEAD_B), "2026-12-21").entries[0]!.status).toBe("false-positive");
    });
  });

  it("matches by Graphify key even when the wording changes completely, keeping the new wording as an alias", () => {
    const ledger = recordReview(emptyLedger(), parseReviews([comment()])[0]!, "2026-12-20");
    const renamed = parseReviews([comment({ original_commit_id: HEAD_B, body: body("Totally different words") })])[0]!;
    const next = recordReview(ledger, renamed, "2026-12-21");
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]).toMatchObject({ graphifyKeys: [KEY1], heads: [HEAD_A, HEAD_B], aliases: ["Totally different words"] });
  });

  it("a keyed comment and an unkeyed review_status finding with the same title converge on one entry", () => {
    const fromStatus = review([{ title: "A non-payment tool is treated as the payment provider", file: "src/analysis/gaps.ts", category: "bug" }]);
    const ledger = recordReview(emptyLedger(), fromStatus, "2026-12-20");
    const next = recordReview(ledger, parseReviews([comment({ original_commit_id: HEAD_B })])[0]!, "2026-12-21");
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]).toMatchObject({ category: "bug", graphifyKeys: [KEY1] });
  });

  it("rejects a malformed comment list", () => {
    expect(() => parseReviews([{ body: "x" }])).toThrow(/unrecognised PR comment list/);
  });
});

describe("triage report", () => {
  const base = ledgerOf([finding(), finding({ title: "Stale cache entry is never evicted", file: "src/cache.ts", symbol: null })]);
  const ledger = resolveEntry(base, "GF-0001", FIXED);

  it("classifies new, known-open and recurring-resolved findings", () => {
    const result = triage(
      ledger,
      review(
        [finding(), finding({ title: "Stale cache entry is never evicted", file: "src/cache.ts", symbol: null }), finding({ title: "New null dereference", symbol: "x" })],
        HEAD_B,
        { findings_total: 3 },
      ),
    );
    expect(result.findings.map((t) => t.kind)).toEqual(["recurring-resolved", "known-open", "new"]);
    const report = renderTriage(result);
    expect(report).toContain("New: 1 · possible match (treat as new): 0 · known open: 1 · known recurring (resolved): 1");
    expect(report).toContain("test:tests/x.test.ts › y");
  });

  it("lists open entries missing from a review without treating absence as a fix", () => {
    expect(renderTriage(triage(ledger, review([], HEAD_B)))).toContain("absence is not evidence");
    expect(renderTriage(triage(ledger, review([], HEAD_B, { findings_total: 5 })))).toContain("absence proves nothing");
  });

  it("a blocking review forbids closing its findings as false positives without the user", () => {
    expect(renderTriage(triage(ledger, review([finding()], HEAD_B, { blocking_count: 1 })))).toContain("user-decision");
  });
});

describe("evidence check", () => {
  const ledger = (evidence: string[]) =>
    parseLedger({
      version: 1,
      repository: "r",
      entries: [
        { id: "GF-0001", title: "t", file: "f", symbol: null, category: "bug", severity: "m", status: "fixed", resolution: "r", evidence, heads: [HEAD_A], firstSeenAt: "2026-12-20", lastSeenAt: "2026-12-20" },
      ],
    });
  /** Tests given as a name (passed) or as [name, status]. */
  const ctx = (tests: Record<string, (string | [string, string])[]>, commits: Record<string, boolean | undefined> = {}) => ({
    root: ROOT,
    testResults: new Map(
      Object.entries(tests).map(([file, list]) => [
        file,
        list.map((t) => (typeof t === "string" ? { fullName: t, status: "passed" } : { fullName: t[0], status: t[1] })),
      ]),
    ),
    commitExists: (sha: string) => commits[sha],
  });

  it("splits evidence into path and the whole cited name", () => {
    expect(splitEvidence("test:tests/a.test.ts › suite › it works")).toEqual({ kind: "test", path: "tests/a.test.ts", needle: "suite it works" });
    expect(citedTestFiles(ledger(["test:tests/a.test.ts › x", "test:tests/b.test.ts › y", "test:tests/a.test.ts › z"]))).toEqual([
      "tests/a.test.ts",
      "tests/b.test.ts",
    ]);
  });

  it("accepts a cited name that is part of a passing test's full name", () => {
    const l = ledger(['test:tests/regressions.test.ts › "App store links" is not misread', "commit:abcdef1"]);
    const passed = { "tests/regressions.test.ts": ['Graphify review regressions (PR #1) feature "App store links" is not misread (capabilities [])'] };
    expect(checkEvidence(l, ctx(passed, { abcdef1: true }))).toEqual([]);
  });

  it("rejects a template name, a missing test file, missing doc text and a missing commit", () => {
    const l = ledger([
      "test:tests/regressions.test.ts › feature %j is not misread (capabilities %j)",
      "test:tests/missing.test.ts › x",
      "doc:README.md › this text is nowhere",
      "commit:0000000",
    ]);
    const passed = { "tests/regressions.test.ts": ['feature "App store links" is not misread (capabilities [])'] };
    expect(checkEvidence(l, ctx(passed, { "0000000": false })).map((p) => p.problem)).toEqual([
      "matches no test in that file (renamed, deleted, or the file did not run?)",
      "test file does not exist",
      "file does not contain the cited text",
      "commit does not exist in this repository",
    ]);
  });

  it("an unknown commit (shallow clone) is not reported as missing", () => {
    const l = ledger(["test:tests/regressions.test.ts › the cited test", "commit:abcdef1"]);
    expect(checkEvidence(l, ctx({ "tests/regressions.test.ts": ["the cited test"] }, {}))).toEqual([]);
  });

  const FILE = "tests/regressions.test.ts";
  const cite = (needle: string) => ledger([`test:${FILE} › ${needle}`]);

  it("an ambiguous cited name fails when one match passed and another was skipped, listing both (finding 048)", () => {
    const tests = { [FILE]: [["suite A rejects an empty brief", "passed"], ["suite B rejects an empty brief", "skipped"], "suite C unrelated test"] as [string, string][] };
    const problems = checkEvidence(cite("rejects an empty brief"), ctx(tests));
    expect(problems).toHaveLength(1);
    expect(problems[0]!.problem).toBe(
      'ambiguous: matches 2 tests and 1 did not pass: "suite A rejects an empty brief" (passed), "suite B rejects an empty brief" (skipped)',
    );
    expect(problems[0]!.matches).toEqual([
      { fullName: "suite A rejects an empty brief", status: "passed" },
      { fullName: "suite B rejects an empty brief", status: "skipped" },
    ]);
  });

  it("an ambiguous cited name fails when a second match failed or is todo", () => {
    for (const status of ["failed", "todo", "pending"]) {
      const tests = { [FILE]: [["suite A rejects an empty brief", "passed"], ["suite B rejects an empty brief", status]] as [string, string][] };
      expect(checkEvidence(cite("rejects an empty brief"), ctx(tests)).map((p) => p.matches?.map((m) => m.status))).toEqual([["passed", status]]);
    }
  });

  it("an ambiguous cited name holds when every match passed", () => {
    const tests = { [FILE]: ["suite A rejects an empty brief", "suite B rejects an empty brief"] };
    expect(checkEvidence(cite("rejects an empty brief"), ctx(tests))).toEqual([]);
  });

  it("a single skipped match fails and is listed with its status", () => {
    const problems = checkEvidence(cite("rejects an empty brief"), ctx({ [FILE]: [["suite rejects an empty brief", "skipped"]] }));
    expect(problems.map((p) => [p.problem, p.matches])).toEqual([
      ['matches a test that did not pass: "suite rejects an empty brief" (skipped)', [{ fullName: "suite rejects an empty brief", status: "skipped" }]],
    ]);
  });

  it("a cited name that matches nothing is reported with no matches", () => {
    const problems = checkEvidence(cite("rejects an empty brief"), ctx({ [FILE]: ["suite accepts a full brief"] }));
    expect(problems.map((p) => [p.problem, p.matches])).toEqual([["matches no test in that file (renamed, deleted, or the file did not run?)", []]]);
    expect(checkEvidence(cite("rejects an empty brief"), ctx({})).map((p) => p.problem)).toEqual([
      "matches no test in that file (renamed, deleted, or the file did not run?)",
    ]);
  });

  it(`a cited name shorter than MIN_TEST_NEEDLE (${MIN_TEST_NEEDLE}) characters is rejected even when it matches a passing test`, () => {
    const tests = { [FILE]: ["x marks the spot here"] };
    const short = "x".padEnd(MIN_TEST_NEEDLE - 1, "x");
    expect(checkEvidence(cite("x"), ctx(tests)).map((p) => p.problem)).toEqual([`cited test name is shorter than ${MIN_TEST_NEEDLE} characters (ambiguous)`]);
    expect(checkEvidence(cite(short), ctx({ [FILE]: [short] })).map((p) => p.problem)).toEqual([
      `cited test name is shorter than ${MIN_TEST_NEEDLE} characters (ambiguous)`,
    ]);
    const exact = "y".padEnd(MIN_TEST_NEEDLE, "y");
    expect(checkEvidence(cite(exact), ctx({ [FILE]: [exact] }))).toEqual([]);
  });
});

describe("graphify-triage CLI", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });
  const setup = (reviewJson: unknown) => {
    dir = mkdtempSync(join(tmpdir(), "nexora-graphify-"));
    writeFileSync(join(dir, "ledger.json"), JSON.stringify({ version: 1, repository: "r", entries: [] }));
    writeFileSync(join(dir, "review.json"), JSON.stringify(reviewJson));
    return dir;
  };

  it("prints a triage of the requested head, and with --update records the review", () => {
    const cwd = setup({ review: { head_sha: HEAD_A, status: "completed", findings_total: 1, top_findings: [finding()], updated_at: "2026-12-19T10:00:00Z" } });
    const dry = run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd);
    expect(dry).toMatchObject({ updated: false, ok: true });
    expect(dry.output).toContain("New: 1");
    expect(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")).entries).toEqual([]);

    const wet = run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A.slice(0, 7), "--update"], cwd);
    expect(wet.updated).toBe(true);
    const saved = parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")));
    expect(saved.entries.map((e) => [e.id, e.firstSeenAt])).toEqual([["GF-0001", "2026-12-19"]]);
    expect(run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd).output).toContain("known open: 1");
  });

  it("Part I P24 --update keeps every optional field of the entries it updates and of those it does not", () => {
    const cwd = setup({ head_sha: HEAD_B, findings: [finding({ key: KEY1 })] });
    const entry = { title: "t", aliases: [], sources: [], file: "f.ts", symbol: "s", category: "bug", severity: "nit", blocking: false, ...FIXED, heads: [HEAD_A], firstSeenAt: "2026-12-20", lastSeenAt: "2026-12-20" };
    const optional = {
      origin: "agent-review",
      externalIds: ["review-1"],
      state: "stale",
      relatedTo: ["GF-0002"],
      rootCauseGroup: "input parsing",
      rootCauseCategory: "data-contract",
      severityLevel: "low",
      recurrences: [
        { key: KEY1, commit: HEAD_A, date: "2026-12-20", outcome: "stale", note: "the test passes on that commit" },
        { key: KEY1, commit: HEAD_B, date: "2026-12-20", outcome: "pending" },
      ],
      history: [{ date: "2026-12-20", from: "open", to: "fixed", reason: "fixed with a test" }],
      resolvedAt: "2026-12-20",
      verification: { failsBefore: "abcdef1", fixedIn: "abcdef2" },
    };
    const link = { state: "duplicate", duplicateOf: "GF-0001" };
    const entries = [
      { id: "GF-0001", graphifyKeys: [KEY1], ...entry, ...optional },
      { id: "GF-0002", graphifyKeys: [KEY2], ...entry, ...link },
    ];
    writeFileSync(join(cwd, "ledger.json"), JSON.stringify({ version: 1, repository: "r", entries }));
    expect(run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B, "--update", "--date", "2026-12-21"], cwd).updated).toBe(true);
    const saved = JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")).entries;
    expect(saved).toEqual([{ ...entries[0], aliases: [finding().title], heads: [HEAD_A, HEAD_B], lastSeenAt: "2026-12-21", blocking: "unknown" }, entries[1]]);
  });

  it("R-other-2 a reopen by --update is reported as open and blocking with its reason, and keeps an earlier note", () => {
    const title = "A non-payment tool is treated as the payment provider";
    const cwd = setup({ head_sha: HEAD_B, blocking_count: 1, findings: [finding({ title, file: "src/analysis/gaps.ts", key: KEY1 })] });
    const earlier = "Possible duplicate of GF-0009 (title similarity 0.80): verify before merging.";
    writeFileSync(
      join(cwd, "ledger.json"),
      JSON.stringify({
        version: 1,
        repository: "r",
        entries: [
          { id: "GF-0001", title, aliases: [], graphifyKeys: [KEY1], sources: [], file: "src/analysis/gaps.ts", symbol: null, category: "bug", severity: "m", blocking: false, status: "false-positive", resolution: WHY, evidence: ["test:tests/x.test.ts › y"], heads: [HEAD_A], firstSeenAt: "2026-12-20", lastSeenAt: "2026-12-20", notes: earlier },
        ],
      }),
    );
    // Without --update the report says that recording this review reopens the entry.
    const dry = run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B], cwd);
    expect(dry.output).toContain("GF-0001 is closed as false-positive without user-decision: evidence and this review blocks on it: --update reopens it");
    // The dry report's row, counts and evidence list agree with that footer: the entry is about to be reopened as
    // blocking, so it is not a settled recurrence to leave alone if its tests pass (NEXORA-OP-1 §11).
    expect(dry.output).toMatch(
      /\| known-open \(to be reopened by --update\) \| GF-0001 [^|]*\| false-positive \(--update reopens it: open, blocking\) \|[^\n]*reopened as blocking/,
    );
    expect(dry.output).toContain("known open: 1 (to be reopened by --update: 1) · known recurring (resolved): 0");
    expect(dry.output).not.toContain("| recurring-resolved |");
    expect(dry.output).not.toContain("do not rework if they pass");
    expect(dry.output).not.toContain("Evidence to re-verify");
    expect(dry.output).not.toContain("Reopened by this update");
    // Without --update the ledger is not written.
    expect(parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8"))).entries[0]!.status).toBe("false-positive");
    const wet = run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B, "--update", "--date", "2026-12-21"], cwd);
    expect(wet.output).toMatch(/\| known-open \(reopened\) \| GF-0001 [^|]*\| open \(reopened from false-positive, blocking\) \|[^\n]*reopened as blocking/);
    // The summary counts the reopened entry as open, not as a resolved recurrence.
    expect(wet.output).toContain("known open: 1 (reopened by this update: 1) · known recurring (resolved): 0");
    expect(wet.output).not.toContain("| recurring-resolved |");
    expect(wet.output).not.toContain("do not rework if they pass");
    expect(wet.output).toContain("Reopened by this update");
    expect(wet.output).toMatch(/- GF-0001: src\/analysis\/gaps\.ts — A non-payment tool[^\n]*Reason: a review gated it as blocking/);
    expect(wet.output).not.toMatch(/Evidence to re-verify:\n- GF-0001/);
    const saved = parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8"))).entries[0]!;
    expect(saved).toMatchObject({ status: "open", blocking: true });
    expect(saved.notes).toContain(earlier);
    expect(saved.notes).toMatch(/Reopened 2026-12-21: a review gated it as blocking/);
    // Recording the same review again reopens nothing and reports no reopen.
    const again = run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B, "--update", "--date", "2026-12-21"], cwd);
    expect(again.output).not.toContain("Reopened by this update");
    expect(again.output).toContain("known open: 1 · known recurring (resolved): 0");
    expect(parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8"))).entries[0]!.notes).toBe(saved.notes);
  });

  it("refuses a review of another head: an older review proves nothing about the current code", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [] });
    expect(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B], cwd)).toThrow(/report Graphify as pending/);
    // Without --head the current git HEAD is expected; a temp dir is no checkout.
    expect(() => run(["review.json", "--ledger", "ledger.json"], cwd)).toThrow(/pass --head/);
  });

  it("rejects missing arguments and impossible dates", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [finding()] });
    expect(() => run(["--ledger", "ledger.json"], cwd)).toThrow(/usage/);
    expect(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update", "--date", "2026-02-30"], cwd)).toThrow();
  });

  /** The error `fn` throws (fails the test when it does not throw). */
  const thrown = (fn: () => unknown): Error & { cause?: unknown } => {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      return error as Error & { cause?: unknown };
    }
    throw new Error("expected an error");
  };
  const BOM = "\uFEFF";

  it("Part I 042 a corrupt ledger names its path in every mode, with the parse error as cause", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [finding()] });
    const ledgerPath = join(cwd, "ledger.json");
    writeFileSync(ledgerPath, '{ "version": 1, "entries": [');
    for (const args of [
      ["review.json", "--ledger", "ledger.json", "--head", HEAD_A],
      ["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"],
      ["--check-evidence", "--ledger", "ledger.json"],
    ]) {
      const error = thrown(() => run(args, cwd));
      expect(error.message, args.join(" ")).toBe(`the ledger ${ledgerPath} is not valid JSON: ${(error.cause as Error).message}`);
      expect(error.cause, args.join(" ")).toBeInstanceOf(SyntaxError);
    }
    // --update wrote nothing and released its lock.
    expect(readFileSync(ledgerPath, "utf8")).toBe('{ "version": 1, "entries": [');
    expect(existsSync(lockFileFor(ledgerPath))).toBe(false);
  });

  it("Part I 042 a corrupt or missing review names its path, with the original error as cause", () => {
    const cwd = setup({});
    const reviewPath = join(cwd, "review.json");
    writeFileSync(reviewPath, "not json");
    const corrupt = thrown(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd));
    expect(corrupt.message).toBe(`the review ${reviewPath} is not valid JSON: ${(corrupt.cause as Error).message}`);
    expect(corrupt.cause).toBeInstanceOf(SyntaxError);

    const missing = thrown(() => run(["missing.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd));
    expect(missing.message).toBe(`cannot read the review ${join(cwd, "missing.json")}: ${(missing.cause as Error).message}`);
    expect((missing.cause as { code?: string }).code).toBe("ENOENT");
  });

  it("Part I 042 a ledger or review that fails validation names its path and keeps the validation error", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [finding()] });
    const ledgerPath = join(cwd, "ledger.json");
    writeFileSync(ledgerPath, JSON.stringify({ version: 2, repository: "r", entries: [] }));
    const ledgerError = thrown(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd));
    expect(ledgerError.message).toContain(`the ledger ${ledgerPath} is invalid: `);
    expect(ledgerError.message).toContain((ledgerError.cause as Error).message);
    expect(ledgerError.message).toMatch(/version/);

    writeFileSync(join(cwd, "review.json"), JSON.stringify({ findings: [] }));
    const reviewError = thrown(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd));
    expect(reviewError.message).toBe(`the review ${join(cwd, "review.json")} is invalid: ${(reviewError.cause as Error).message}`);
    expect(reviewError.message).toMatch(/unrecognised Graphify review input/);
  });

  it("Part I 042 a BOM-prefixed review and ledger load (triage, --update and --check-evidence)", () => {
    const cwd = setup({});
    const ledgerPath = join(cwd, "ledger.json");
    const review = { review: { head_sha: HEAD_A, status: "completed", findings_total: 1, top_findings: [finding()], updated_at: "2026-12-19T10:00:00Z" } };
    writeFileSync(join(cwd, "review.json"), `${BOM}${JSON.stringify(review)}`);
    writeFileSync(ledgerPath, `${BOM}${JSON.stringify({ version: 1, repository: "r", entries: [] })}`);
    expect(run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd).output).toContain("New: 1");
    expect(run(["--check-evidence", "--ledger", "ledger.json"], cwd).ok).toBe(true);
    expect(run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd).updated).toBe(true);
    // The ledger is written as before (plain JSON, no BOM) and reads back with the recorded finding.
    const saved = readFileSync(ledgerPath, "utf8");
    expect(saved.startsWith("{")).toBe(true);
    expect(parseLedger(JSON.parse(saved)).entries.map((e) => e.id)).toEqual(["GF-0001"]);
  });

  it("Part I 042 only one leading BOM is dropped: a BOM-only file or a second BOM is still invalid JSON, naming the path", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [finding()] });
    const ledgerPath = join(cwd, "ledger.json");
    for (const content of [BOM, `${BOM}${BOM}{}`, ""]) {
      writeFileSync(ledgerPath, content);
      const error = thrown(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd));
      expect(error.message, JSON.stringify(content)).toContain(`the ledger ${ledgerPath} is not valid JSON: `);
      expect(error.cause).toBeInstanceOf(SyntaxError);
    }
  });

  it("Part I 042 a ledger or review that is not UTF-8 is refused by name, and --update leaves its bytes alone", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [finding()] });
    const ledgerPath = join(cwd, "ledger.json");
    const json = JSON.stringify({ version: 1, repository: "zażółć", entries: [] });
    const cases: [Buffer, string][] = [
      [Buffer.from('{ "version": 1, "repository": "caf\u00e9", "entries": [] }', "latin1"), "is not valid UTF-8: save it as UTF-8"],
      [Buffer.from(`${BOM}${json}`, "utf16le"), "is encoded as UTF-16: save it as UTF-8"],
      [Buffer.from(`${BOM}${json}`, "utf16le").swap16(), "is encoded as UTF-16: save it as UTF-8"],
      [Buffer.from([0xff, 0xfe, 0, 0, 0x7b, 0, 0, 0]), "is encoded as UTF-32: save it as UTF-8"],
    ];
    for (const [bytes, problem] of cases) {
      writeFileSync(ledgerPath, bytes);
      const error = thrown(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd));
      expect(error.message).toBe(`the ledger ${ledgerPath} ${problem}`);
      expect(readFileSync(ledgerPath).equals(bytes)).toBe(true);
      expect(existsSync(lockFileFor(ledgerPath))).toBe(false);
    }
    writeFileSync(join(cwd, "review.json"), cases[0]![0]);
    expect(thrown(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A], cwd)).message).toBe(
      `the review ${join(cwd, "review.json")} is not valid UTF-8: save it as UTF-8`,
    );
  });

  it("Part I 042 a missing ledger is reported as the ledger in every mode, not as its lock file", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [finding()] });
    for (const name of ["absent.json", "absent-dir/ledger.json"]) {
      for (const args of [
        ["review.json", "--ledger", name, "--head", HEAD_A],
        ["review.json", "--ledger", name, "--head", HEAD_A, "--update"],
        ["--check-evidence", "--ledger", name],
      ]) {
        const error = thrown(() => run(args, cwd));
        expect(error.message, args.join(" ")).toMatch(new RegExp(`^cannot read the ledger .*${name.replace("/", ".")}: ENOENT`));
        expect(existsSync(lockFileFor(join(cwd, name)))).toBe(false);
      }
    }
  });

  it("GF-0035 --date must be a real YYYY-MM-DD date (usage error, also without --update) and never overrides a review's own date", () => {
    const comment = (head: string, createdAt: string, key: string) => ({
      user: { login: "graphify-labs[bot]" },
      path: "src/a.ts",
      original_commit_id: head,
      line: 1,
      created_at: createdAt,
      body: `**Risk** · Finding…\n\n**Finding:** Finding ${key.slice(0, 1)}\n\n<!-- graphify-finding:v1 key=${key} -->`,
    });
    const cwd = setup([comment(HEAD_A, "2026-12-18T10:00:00Z", KEY1), comment(HEAD_B, "2026-12-19T10:00:00Z", KEY2)]);
    for (const bad of ["2026-02-30", "20261220", "2026-12-20T00:00:00Z", "yesterday"]) {
      for (const extra of [[], ["--update"]]) {
        expect(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B, "--date", bad, ...extra], cwd), bad).toThrow(
          /--date must be a real calendar date YYYY-MM-DD[\s\S]*usage/,
        );
      }
    }
    expect(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")).entries).toEqual([]);
    run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B, "--update", "--date", "2026-12-25"], cwd);
    const saved = parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")));
    expect(saved.entries.map((e) => [e.id, e.firstSeenAt, e.lastSeenAt])).toEqual([
      ["GF-0001", "2026-12-18", "2026-12-18"],
      ["GF-0002", "2026-12-19", "2026-12-19"],
    ]);
  });

  it("GF-0033 --update with PR comments that re-post a finding dismissed with test evidence still records the new findings", () => {
    const prComment = (key: string, title: string) => ({
      user: { login: "graphify-labs[bot]" },
      path: "src/a.ts",
      original_commit_id: HEAD_B,
      line: 1,
      created_at: "2026-12-21T10:00:00Z",
      body: `**Risk** · ${title.slice(0, 5)}…\n\n**Finding:** ${title}\n\n<!-- graphify-finding:v1 key=${key} -->`,
    });
    const cwd = setup([prComment(KEY1, "Dismissed earlier"), prComment(KEY2, "Brand new")]);
    const dismissed = {
      id: "GF-0001",
      title: "Dismissed earlier",
      graphifyKeys: [KEY1],
      file: "src/a.ts",
      symbol: null,
      category: "bug",
      severity: "risk",
      blocking: false,
      status: "false-positive",
      heads: [HEAD_A],
      firstSeenAt: "2026-12-20",
      lastSeenAt: "2026-12-20",
      resolution: WHY,
      evidence: ["test:tests/x.test.ts › y"],
    };
    writeFileSync(join(cwd, "ledger.json"), JSON.stringify({ version: 1, repository: "r", entries: [dismissed] }));
    const result = run(["review.json", "--ledger", "ledger.json", "--head", HEAD_B, "--update"], cwd);
    expect(result.updated).toBe(true);
    expect(result.output).toContain("GF-0001 is closed as false-positive without user-decision: evidence");
    const saved = parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")));
    expect(saved.entries.map((e) => [e.id, e.status, e.blocking, e.heads.length])).toEqual([
      ["GF-0001", "false-positive", false, 2],
      ["GF-0002", "open", "unknown", 1],
    ]);
  });

  it("GF-0035 --date is the fallback for a review that carries no date of its own", () => {
    const cwd = setup({ head_sha: HEAD_A, findings: [finding()] });
    run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update", "--date", "2026-12-15"], cwd);
    const saved = parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8")));
    expect(saved.entries.map((e) => [e.firstSeenAt, e.lastSeenAt])).toEqual([["2026-12-15", "2026-12-15"]]);
  });

  describe("concurrent --update (GF-0028)", () => {
    const reviewOf = (head: string, title: string) => ({ head_sha: head, findings: [finding({ title })] });
    const savedTitles = (cwd: string) => parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8"))).entries.map((e) => e.title);
    const leftovers = (cwd: string) => readdirSync(cwd).filter((f) => /\.(lock|tmp|stale)$/.test(f));

    it("an update saved by another process between read and write is not overwritten; a re-run keeps both", () => {
      const cwd = setup(reviewOf(HEAD_A, "Finding seen by process A"));
      writeFileSync(join(cwd, "other.json"), JSON.stringify(reviewOf(HEAD_B, "Finding seen by process B")));
      let concurrent = "";
      const ours = () =>
        run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update", "--date", "2026-12-20"], cwd, {
          beforeWrite: () => {
            // Process B records its own review while A is between reading and writing the ledger.
            const b = recordReview(parseLedger(JSON.parse(readFileSync(join(cwd, "ledger.json"), "utf8"))), parseReview(reviewOf(HEAD_B, "Finding seen by process B")), "2026-12-20");
            concurrent = `${JSON.stringify(b, null, 2)}\n`;
            writeFileSync(join(cwd, "ledger.json"), concurrent);
          },
        });
      expect(ours).toThrow(/changed while this triage was running.*nothing was written; re-run/);
      expect(readFileSync(join(cwd, "ledger.json"), "utf8")).toBe(concurrent);
      expect(savedTitles(cwd)).toEqual(["Finding seen by process B"]);
      expect(leftovers(cwd)).toEqual([]);

      const rerun = run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update", "--date", "2026-12-20"], cwd);
      expect(rerun.updated).toBe(true);
      expect(savedTitles(cwd)).toEqual(["Finding seen by process B", "Finding seen by process A"]);
      expect(leftovers(cwd)).toEqual([]);
    });

    it("a ledger deleted between read and write is not recreated from the stale copy", () => {
      const cwd = setup(reviewOf(HEAD_A, "Finding seen by process A"));
      const ours = () =>
        run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd, { beforeWrite: () => rmSync(join(cwd, "ledger.json")) });
      expect(ours).toThrow(/changed while this triage was running/);
      expect(existsSync(join(cwd, "ledger.json"))).toBe(false);
      expect(leftovers(cwd)).toEqual([]);
    });

    it("a second --update waits for the lock: it fails while another triage holds it and writes nothing", () => {
      const cwd = setup(reviewOf(HEAD_A, "Finding seen by process A"));
      const before = readFileSync(join(cwd, "ledger.json"), "utf8");
      let inner: unknown;
      run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd, {
        beforeWrite: () => {
          expect(existsSync(join(cwd, "ledger.json.lock"))).toBe(true);
          try {
            run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd);
          } catch (error) {
            inner = error;
          }
          expect(readFileSync(join(cwd, "ledger.json"), "utf8")).toBe(before);
        },
      });
      expect(String(inner)).toMatch(/ledger is locked by another graphify-triage --update/);
      expect(savedTitles(cwd)).toEqual(["Finding seen by process A"]);
      expect(leftovers(cwd)).toEqual([]);
    });

    it("a lock held by a live process blocks the update and is left in place", () => {
      const cwd = setup(reviewOf(HEAD_A, "Finding seen by process A"));
      const lock = JSON.stringify({ pid: process.pid, host: hostname(), createdAt: new Date().toISOString() });
      writeFileSync(join(cwd, "ledger.json.lock"), lock);
      expect(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd)).toThrow(/locked/);
      expect(readFileSync(join(cwd, "ledger.json.lock"), "utf8")).toBe(lock);
      expect(savedTitles(cwd)).toEqual([]);
    });

    it("a stale lock (older than STALE_LOCK_MS) left by a crashed run is taken over and removed", () => {
      const cwd = setup(reviewOf(HEAD_A, "Finding seen by process A"));
      writeFileSync(join(cwd, "ledger.json.lock"), JSON.stringify({ pid: process.pid, host: hostname(), createdAt: "2026-01-01T00:00:00Z" }));
      const old = new Date(Date.now() - STALE_LOCK_MS - 60_000);
      utimesSync(join(cwd, "ledger.json.lock"), old, old);
      expect(run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd).updated).toBe(true);
      expect(savedTitles(cwd)).toEqual(["Finding seen by process A"]);
      expect(leftovers(cwd)).toEqual([]);
    });

    describe("lock ownership and stale takeover (GF-0028 residuals)", () => {
      const lockOf = (cwd: string) => join(cwd, "ledger.json.lock");
      const holder = (cwd: string) => JSON.parse(readFileSync(lockOf(cwd), "utf8")) as { pid: number; token: string };
      const makeStale = (cwd: string) => {
        writeFileSync(lockOf(cwd), JSON.stringify({ pid: process.pid, host: hostname(), token: "crashed", createdAt: "2026-01-01T00:00:00Z" }));
        const old = new Date(Date.now() - STALE_LOCK_MS - 60_000);
        utimesSync(lockOf(cwd), old, old);
      };

      it("release does not delete a lock another process holds", () => {
        const cwd = setup({});
        const release = acquireLedgerLock(lockOf(cwd));
        // Our lock was judged stale and another process took it over and now holds it.
        const theirs = JSON.stringify({ pid: process.pid + 1, host: hostname(), token: "theirs", createdAt: new Date().toISOString() });
        writeFileSync(lockOf(cwd), theirs);
        release();
        expect(readFileSync(lockOf(cwd), "utf8")).toBe(theirs);
      });

      it("release does not delete a lock with the same pid but another token", () => {
        const cwd = setup({});
        const release = acquireLedgerLock(lockOf(cwd));
        const ours = holder(cwd);
        const other = JSON.stringify({ ...ours, token: "another-run-of-this-pid" });
        writeFileSync(lockOf(cwd), other);
        release();
        expect(readFileSync(lockOf(cwd), "utf8")).toBe(other);
      });

      it("must not regress: release removes the lock this run holds, once", () => {
        const cwd = setup({});
        const release = acquireLedgerLock(lockOf(cwd));
        expect(holder(cwd).pid).toBe(process.pid);
        release();
        expect(existsSync(lockOf(cwd))).toBe(false);
        release();
        expect(leftovers(cwd)).toEqual([]);
      });

      it("a stale lock taken over by two contenders results in exactly one holder (the other judged it stale first)", () => {
        const cwd = setup({});
        makeStale(cwd);
        let releaseB: (() => void) | undefined;
        // A judges the lock stale; before A moves it aside, B judges it stale too, takes it over and holds it.
        const contenderA = () =>
          acquireLedgerLock(lockOf(cwd), {
            beforeTakeover: () => {
              releaseB = acquireLedgerLock(lockOf(cwd));
            },
          });
        expect(contenderA).toThrow(/ledger is locked by another graphify-triage --update/);
        expect(releaseB).toBeDefined();
        const held = holder(cwd);
        expect(held.token).not.toBe("crashed");
        expect(leftovers(cwd)).toEqual(["ledger.json.lock"]);
        releaseB?.();
        expect(leftovers(cwd)).toEqual([]);
      });

      it("a stale lock taken over by two contenders that both judged it stale results in exactly one holder", () => {
        const cwd = setup({});
        makeStale(cwd);
        const outcomes: string[] = [];
        let releaseB: (() => void) | undefined;
        let releaseA: (() => void) | undefined;
        try {
          releaseA = acquireLedgerLock(lockOf(cwd), {
            beforeTakeover: () => {
              // B also judged the lock stale; its takeover finishes while A waits to move the lock aside.
              try {
                releaseB = acquireLedgerLock(lockOf(cwd), { beforeTakeover: () => outcomes.push("B judged stale") });
                outcomes.push("B holds");
              } catch {
                outcomes.push("B refused");
              }
            },
          });
          outcomes.push("A holds");
        } catch {
          outcomes.push("A refused");
        }
        expect(outcomes).toEqual(["B judged stale", "B holds", "A refused"]);
        expect(releaseA).toBeUndefined();
        expect(leftovers(cwd)).toEqual(["ledger.json.lock"]);
        releaseB?.();
        expect(leftovers(cwd)).toEqual([]);
      });

      it("an update whose stale-lock takeover lost the race writes nothing and leaves the winner's lock", () => {
        const cwd = setup(reviewOf(HEAD_A, "Finding seen by process A"));
        makeStale(cwd);
        let releaseB: (() => void) | undefined;
        const ours = () =>
          run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd, {
            lock: { beforeTakeover: () => (releaseB = acquireLedgerLock(lockOf(cwd))) },
          });
        expect(ours).toThrow(/locked/);
        expect(savedTitles(cwd)).toEqual([]);
        expect(holder(cwd).token).not.toBe("crashed");
        releaseB?.();
        expect(run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd).updated).toBe(true);
        expect(leftovers(cwd)).toEqual([]);
      });

      // Needs git and a checkout of this repository (not an exported source tree).
      it.skipIf(spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: ROOT }).status !== 0)(
        "the lock, a stale lock moved aside and the temporary file of the default ledger are gitignored",
        () => {
          const ledger = join(ROOT, DEFAULT_LEDGER);
          const lock = lockFileFor(ledger);
          const paths = [lock, staleLockAsideFor(lock, "0123456789abcdef0123456789abcdef"), tempFileFor(ledger)];
          for (const path of paths) {
            const r = spawnSync("git", ["check-ignore", "--no-index", "-q", path.slice(ROOT.length + 1)], { cwd: ROOT });
            expect({ path: path.slice(ROOT.length + 1), ignored: r.status === 0 }).toEqual({ path: path.slice(ROOT.length + 1), ignored: true });
          }
          const ledgerCheck = spawnSync("git", ["check-ignore", "--no-index", "-q", DEFAULT_LEDGER], { cwd: ROOT });
          expect(ledgerCheck.status).toBe(1);
        },
      );
    });

    it("the lock is released when the update fails", () => {
      const cwd = setup(reviewOf(HEAD_A, "Finding seen by process A"));
      expect(() => run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update", "--date", "2026-02-30"], cwd)).toThrow();
      expect(leftovers(cwd)).toEqual([]);
      expect(run(["review.json", "--ledger", "ledger.json", "--head", HEAD_A, "--update"], cwd).updated).toBe(true);
    });
  });

  it("--check-evidence reports evidence that no passing test supports", () => {
    const cwd = setup({});
    mkdirSync(join(cwd, "tests"));
    writeFileSync(
      join(cwd, "ledger.json"),
      JSON.stringify({
        version: 1,
        repository: "r",
        entries: [
          { id: "GF-0001", title: "t", file: "f", symbol: null, category: "bug", severity: "m", status: "fixed", resolution: "r", evidence: ["test:tests/gone.test.ts › x"], heads: [HEAD_A], firstSeenAt: "2026-12-20", lastSeenAt: "2026-12-20" },
        ],
      }),
    );
    const result = run(["--check-evidence", "--ledger", "ledger.json"], cwd);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("GF-0001: test:tests/gone.test.ts › x — test file does not exist");
  });

  // End to end (finding 048): a real Vitest run must hand skipped tests to the check, not only passing ones.
  // Without this, filtering runCitedTests' results to "passed" would let an ambiguous citation pass again.
  it("--check-evidence runs the cited file with Vitest and fails an ambiguous name whose second match was skipped", { timeout: 60_000 }, () => {
    const cwd = realpathSync(setup({}));
    symlinkSync(realpathSync(join(ROOT, "node_modules")), join(cwd, "node_modules"), "dir");
    mkdirSync(join(cwd, "tests"));
    const file = "tests/cited.test.ts";
    writeFileSync(
      join(cwd, file),
      [
        'import { it } from "vitest";',
        'it("suite A rejects an empty brief", () => {});',
        'it.skip("suite B rejects an empty brief", () => {});',
        'it("suite C accepts a full brief", () => {});',
        "",
      ].join("\n"),
    );
    expect(runCitedTests(cwd, [file]).get(file)).toEqual([
      { fullName: "suite A rejects an empty brief", status: "passed" },
      { fullName: "suite B rejects an empty brief", status: "skipped" },
      { fullName: "suite C accepts a full brief", status: "passed" },
    ]);
    const entry = (id: string, needle: string) => ({
      id, title: "t", file: "f", symbol: null, category: "bug", severity: "m", status: "fixed", resolution: "r",
      evidence: [`test:${file} › ${needle}`], heads: [HEAD_A], firstSeenAt: "2026-12-20", lastSeenAt: "2026-12-20",
    });
    writeFileSync(
      join(cwd, "ledger.json"),
      JSON.stringify({ version: 1, repository: "r", entries: [entry("GF-0001", "rejects an empty brief"), entry("GF-0002", "suite C accepts a full brief")] }),
    );
    const result = run(["--check-evidence", "--ledger", "ledger.json"], cwd);
    expect(result.ok).toBe(false);
    expect(result.output).toContain(
      `GF-0001: test:${file} › rejects an empty brief — ambiguous: matches 2 tests and 1 did not pass: "suite A rejects an empty brief" (passed), "suite B rejects an empty brief" (skipped)`,
    );
    expect(result.output).not.toContain("GF-0002");
  });
});

// Each test spawns check:policy (and its yaml child) several times: under the full parallel suite that took
// longer than the default 5 s once, so this suite gets an explicit limit.
describe("check:policy keeps NEXORA-OP-1 §11 in place", { timeout: 30_000 }, () => {
  /** Each run removes its own copy: a test makes several, and all of them at its end took longer than a hook may on a busy disk. */
  function runPolicyAfter(
    edit: (root: string) => void,
    env: NodeJS.ProcessEnv = process.env,
  ): { status: number | null; output: string } {
    const dir = mkdtempSync(join(tmpdir(), "nexora-policy-"));
    try {
      cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git|dist|coverage|out)$/.test(src) && !/[\\/]\.claude[\\/]worktrees$/.test(src) });
      edit(dir);
      const result = spawnSync(process.execPath, [join(ROOT, "scripts/check-policy.mjs"), dir], { encoding: "utf8", env });
      return { status: result.status, output: result.stdout + result.stderr };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("ignores nested checkouts (.claude/worktrees/, or a directory with its own .git), but not a plain copy", () => {
    const copyPolicy = (root: string, at: string, withGit: boolean): void => {
      const wt = join(root, at);
      mkdirSync(join(wt, "docs/policy"), { recursive: true });
      writeFileSync(join(wt, "docs/policy/OPERATING-POLICY.md"), readFileSync(join(root, "docs/policy/OPERATING-POLICY.md"), "utf8"));
      if (withGit) writeFileSync(join(wt, ".git"), "gitdir: /elsewhere/.git/worktrees/wf_x\n");
    };
    expect(runPolicyAfter((root) => copyPolicy(root, ".claude/worktrees/wf_x", false)).status).toBe(0);
    expect(runPolicyAfter((root) => copyPolicy(root, "elsewhere/wf_x", true)).status).toBe(0);
    const plain = runPolicyAfter((root) => copyPolicy(root, "elsewhere/wf_x", false));
    expect(plain.status).toBe(1);
    expect(plain.output).toContain("elsewhere/wf_x/docs/policy/OPERATING-POLICY.md duplicates a policy section");
  });

  it("GF-0043 a .git entry next to tracked files does not hide them from the secret scan", () => {
    // Built at run time so this test file does not itself hold a secret-looking literal.
    const fake = `api_${"key"} = "${"A".repeat(24)}"\n`;
    const plant = (root: string, tracked: boolean): void => {
      const at = join(root, "elsewhere/wf_x");
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, "creds.txt"), fake);
      expect(spawnSync("git", ["-C", root, "init", "-q"]).status).toBe(0);
      if (tracked) expect(spawnSync("git", ["-C", root, "add", "elsewhere/wf_x/creds.txt"]).status).toBe(0);
      writeFileSync(join(at, ".git"), "gitdir: /elsewhere/.git/worktrees/wf_x\n");
    };
    const tracked = runPolicyAfter((root) => plant(root, true));
    expect(tracked.status).toBe(1);
    expect(tracked.output).toContain("elsewhere/wf_x/creds.txt: possible secret");
    // An untracked nested checkout is still another tree, not this repository's files.
    expect(runPolicyAfter((root) => plant(root, false)).status).toBe(0);
  });

  // A test of its own for each directory: 14 runs of check:policy in one test came near its limit on a busy machine.
  describe("secrets in directories that usually hold no source", () => {
    const fake = `api_${"key"} = "${"A".repeat(24)}"\n`;
    const plant = (root: string, at: string, mode: "tracked" | "untracked", withGit = false): void => {
      mkdirSync(join(root, at), { recursive: true });
      writeFileSync(join(root, at, "creds.txt"), fake);
      expect(spawnSync("git", ["-C", root, "init", "-q"]).status).toBe(0);
      if (mode === "tracked") {
        // --literal-pathspecs: ":foo" names the directory, not pathspec magic; -f: .claude/worktrees/ is ignored.
        expect(spawnSync("git", ["-C", root, "--literal-pathspecs", "add", "-f", "--", `${at}/creds.txt`]).status).toBe(0);
      }
      if (withGit) writeFileSync(join(root, at, ".git"), "gitdir: /elsewhere/.git/worktrees/wf_x\n");
    };

    it.each(["src/out", "docs/dist", "lib/coverage", "pkg/node_modules/x", "out", ".claude/worktrees/x"])("scans every tracked file, also under out/, dist/, coverage/, node_modules/, .claude/worktrees/ or a ':'-named directory: %s", (at) => {
      const result = runPolicyAfter((root) => plant(root, at, "tracked"));
      expect(result.status).toBe(1);
      expect(result.output).toContain(`${at}/creds.txt: possible secret`);
      // Untracked build output stays out of the scan; a nested out/ is none, because git ignores only the root's.
      expect(runPolicyAfter((root) => plant(root, at, "untracked")).status).toBe(at === "src/out" ? 1 : 0);
    });

    // R-other-3: a directory whose name starts with ':' is not read as pathspec magic, so a .git entry in it
    // cannot hide its tracked files (GF-0043).
    it("scans every tracked file, also under out/, dist/, coverage/, node_modules/, .claude/worktrees/ or a ':'-named directory: :foo with a .git entry", () => {
      const colon = runPolicyAfter((root) => plant(root, ":foo", "tracked", true));
      expect(colon.status).toBe(1);
      expect(colon.output).toContain(":foo/creds.txt: possible secret");
    });

    it("scans every tracked file, also under out/, dist/, coverage/, node_modules/, .claude/worktrees/ or a ':'-named directory: only the tracked files of a skipped directory", () => {
      const mixed = runPolicyAfter((root) => {
        plant(root, "pkg/node_modules/x", "tracked");
        mkdirSync(join(root, "pkg/node_modules/y"), { recursive: true });
        writeFileSync(join(root, "pkg/node_modules/y/creds.txt"), fake);
      });
      expect(mixed.status).toBe(1);
      expect(mixed.output).toContain("pkg/node_modules/x/creds.txt: possible secret");
      expect(mixed.output).not.toContain("pkg/node_modules/y/creds.txt");
    });
  });

  it("fails closed when git cannot list the tracked files of a checkout (git refused, missing or broken)", () => {
    const fake = `api_${"key"} = "${"A".repeat(24)}"\n`;
    const plant = (root: string): void => {
      mkdirSync(join(root, "src/out"), { recursive: true });
      writeFileSync(join(root, "src/out/creds.txt"), fake);
      expect(spawnSync("git", ["-C", root, "init", "-q"]).status).toBe(0);
      expect(spawnSync("git", ["-C", root, "add", "--", "src/out/creds.txt"]).status).toBe(0);
    };
    const cannotList = /cannot list tracked files \(git ls-files failed in a git checkout\)/;
    // A broken index: git refuses the repository, as it does for "dubious ownership".
    const broken = runPolicyAfter((root) => {
      plant(root);
      writeFileSync(join(root, ".git/index"), "not an index");
    });
    expect(broken.status).toBe(1);
    expect(broken.output).toMatch(cannotList);
    // GIT_DIR naming a non-repository for the spawned check.
    const gitDir = runPolicyAfter(plant, { ...process.env, GIT_DIR: join(tmpdir(), "nexora-no-such-repository") });
    expect(gitDir.status).toBe(1);
    expect(gitDir.output).toMatch(cannotList);
    // git missing from PATH (node is spawned by its absolute path).
    const noGit = runPolicyAfter(plant, { ...process.env, PATH: "" });
    expect(noGit.status).toBe(1);
    expect(noGit.output).toMatch(cannotList);
    // A plain copy that is not a checkout is not an error: there is no index to list.
    const plain = runPolicyAfter(() => undefined, { ...process.env, PATH: "" });
    expect(plain.output).not.toMatch(cannotList);
    // The script's own checkout is one, though, and without git whether it commits its node_modules (the yaml
    // package that parses ci.yml) is unknown: that package is not run, and the check fails closed (GF-0050).
    expect(plain.status, plain.output).toBe(1);
    expect(plain.output).toMatch(/the yaml package is not run: git cannot list the tracked files of .*, so its node_modules may be committed code/);
    expect(plain.output.match(/✖/g)).toHaveLength(1);
  });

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

  it("fails when §11 loses the ledger, triage, evidence check or pending rule", () => {
    const { status, output } = runPolicyAfter((root) => {
      const path = join(root, "docs/policy/OPERATING-POLICY.md");
      writeFileSync(path, readFileSync(path, "utf8").replaceAll("check:ledger", "check ledger"));
    });
    expect(status).toBe(1);
    expect(output).toContain('§11 must keep "check:ledger"');
  });

  it("fails when the ledger tests or the ledger guide are removed", () => {
    expect(runPolicyAfter((root) => rmSync(join(root, "tests/graphify-ledger.test.ts"))).output).toContain(
      "missing tests/graphify-ledger.test.ts",
    );
    expect(runPolicyAfter((root) => rmSync(join(root, "docs/quality/GRAPHIFY-LEDGER.md"))).output).toContain(
      "missing docs/quality/GRAPHIFY-LEDGER.md",
    );
  });

  it("fails when ledger ids are not contiguous", () => {
    const { status, output } = runPolicyAfter((root) => {
      const path = join(root, DEFAULT_LEDGER);
      const ledger = JSON.parse(readFileSync(path, "utf8"));
      ledger.entries.splice(1, 1);
      writeFileSync(path, JSON.stringify(ledger));
    });
    expect(status).toBe(1);
    expect(output).toContain("expected GF-0002");
  });

  it("fails when the stage-report rule (§8a) is removed from the policy or CLAUDE.md", () => {
    const policy = runPolicyAfter((root) => {
      const path = join(root, "docs/policy/OPERATING-POLICY.md");
      writeFileSync(path, readFileSync(path, "utf8").replace("### 8a. A report after every stage", "### 8a. Removed"));
    });
    expect(policy.status).toBe(1);
    expect(policy.output).toContain("must keep §8a");
    const claude = runPolicyAfter((root) => {
      const path = join(root, "CLAUDE.md");
      writeFileSync(path, readFileSync(path, "utf8").replaceAll("§8a", "§8"));
    });
    expect(claude.status).toBe(1);
    expect(claude.output).toContain("CLAUDE.md must keep the stage-report rule");
  });

  it("GF-0039 a later subsection cannot satisfy the §8a report requirements", () => {
    const result = runPolicyAfter((root) => {
      const path = join(root, "docs/policy/OPERATING-POLICY.md");
      const text = readFileSync(path, "utf8")
        .replace("**Proposals**", "proposals")
        .replace("## 9. Persistence", "### 8b. Later subsection\n\nIt mentions **Proposals**.\n\n## 9. Persistence");
      writeFileSync(path, text);
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("§8a must require **Proposals**");
  });

  it("fails when reports stop being detailed or lose their closing To fix / Proposals sections", () => {
    for (const needle of ["**detailed**", "**To fix**", "**Proposals**"]) {
      const policy = runPolicyAfter((root) => {
        const path = join(root, "docs/policy/OPERATING-POLICY.md");
        writeFileSync(path, readFileSync(path, "utf8").replace(needle, "removed"));
      });
      expect(policy.status).toBe(1);
      expect(policy.output).toContain(`§8a must require ${needle}`);
    }
    const claude = runPolicyAfter((root) => {
      const path = join(root, "CLAUDE.md");
      writeFileSync(path, readFileSync(path, "utf8").replace("**Proposals**", "proposals"));
    });
    expect(claude.status).toBe(1);
    expect(claude.output).toContain('CLAUDE.md must keep the closing "To fix" and "Proposals"');
  });

  it("fails when verify or CI stop running the evidence check", () => {
    const pkg = runPolicyAfter((root) => {
      const path = join(root, "package.json");
      writeFileSync(path, readFileSync(path, "utf8").replace(" && npm run check:ledger", ""));
    });
    expect(pkg.status).toBe(1);
    expect(pkg.output).toContain('"verify" must run check:ledger');
    const ci = runPolicyAfter((root) => {
      const path = join(root, ".github/workflows/ci.yml");
      writeFileSync(path, readFileSync(path, "utf8").replaceAll("check:ledger", "check-ledger"));
    });
    expect(ci.status).toBe(1);
    expect(ci.output).toContain("ci.yml must run npm run check:ledger");
  });

  it("GF-0032 fails when the CI workflow that must run check:ledger is deleted", () => {
    const { status, output } = runPolicyAfter((root) => rmSync(join(root, ".github/workflows/ci.yml")));
    expect(status).toBe(1);
    expect(output).toContain("missing .github/workflows/ci.yml (CI must run npm run check:ledger, NEXORA-OP-1 §11)");
  });

  it.each(["docs/workflows/PR-LIFECYCLE.md", ".claude/agents/nexora-pr-steward.md", ".claude/skills/nexora-pr-lifecycle/SKILL.md"])(
    "GF-0032 fails when %s, which must describe the ledger triage, is deleted",
    (file) => {
      const { status, output } = runPolicyAfter((root) => rmSync(join(root, file)));
      expect(status).toBe(1);
      expect(output).toContain(`missing ${file} (it must describe the Graphify ledger triage, npm run graphify:triage, NEXORA-OP-1 §11)`);
    },
  );

  it("fails when §2.5 (the gated merge) is removed or stops naming npm run merge-pr", () => {
    const removed = runPolicyAfter((root) => {
      const path = join(root, "docs/policy/OPERATING-POLICY.md");
      writeFileSync(path, readFileSync(path, "utf8").replace("### 2.5 Merging into `main`", "### 2.5 Removed"));
    });
    expect(removed.status).toBe(1);
    expect(removed.output).toContain("must keep §2.5");
    const unnamed = runPolicyAfter((root) => {
      const path = join(root, "docs/policy/OPERATING-POLICY.md");
      writeFileSync(path, readFileSync(path, "utf8").replaceAll("npm run merge-pr", "the merge script"));
    });
    expect(unnamed.status).toBe(1);
    expect(unnamed.output).toContain("§2.5 must name the gated command npm run merge-pr");
  });

  // The script as package.json spells it: the wrapper started by the node that runs npm.
  const MERGE_PR_JSON = JSON.stringify('"$npm_node_execpath" scripts/merge-pr.mjs');

  it("fails when the merge-pr script is missing or changed", () => {
    const changed = runPolicyAfter((root) => {
      const path = join(root, "package.json");
      writeFileSync(path, readFileSync(path, "utf8").replace(MERGE_PR_JSON, MERGE_PR_JSON.replace(".mjs", ".mjs --no-gate")));
    });
    expect(changed.status).toBe(1);
    expect(changed.output).toContain(`"merge-pr" must be exactly ${MERGE_PR_JSON}`);
    // The old values ran the gate from the local tree and its node_modules, or the wrapper with a `node` from
    // PATH (where `npm run` puts the local node_modules/.bin first): no longer accepted.
    const local = runPolicyAfter((root) => {
      const path = join(root, "package.json");
      writeFileSync(path, readFileSync(path, "utf8").replace(MERGE_PR_JSON, '"tsx src/github/merge-pr-cli.ts"'));
    });
    expect(local.status).toBe(1);
    expect(local.output).toContain(`"merge-pr" must be exactly ${MERGE_PR_JSON}`);
    const pathNode = runPolicyAfter((root) => {
      const path = join(root, "package.json");
      writeFileSync(path, readFileSync(path, "utf8").replace(MERGE_PR_JSON, '"node scripts/merge-pr.mjs"'));
    });
    expect(pathNode.status).toBe(1);
    expect(pathNode.output).toContain(`"merge-pr" must be exactly ${MERGE_PR_JSON}`);
    const missing = runPolicyAfter((root) => {
      const path = join(root, "package.json");
      const pkg = JSON.parse(readFileSync(path, "utf8"));
      delete pkg.scripts["merge-pr"];
      writeFileSync(path, JSON.stringify(pkg, null, 2));
    });
    expect(missing.status).toBe(1);
    expect(missing.output).toContain('"merge-pr" must be exactly');
  });

  it.each(["scripts/merge-pr.mjs", "src/github/merge-readiness.ts", "src/github/merge-pr-cli.ts", "tests/merge-readiness.test.ts", "tests/merge-pr-wrapper.test.ts"])(
    "fails when the gated-merge file %s is removed",
    (file) => {
      const { status, output } = runPolicyAfter((root) => rmSync(join(root, file)));
      expect(status).toBe(1);
      expect(output).toContain(`missing ${file} (gated merge, NEXORA-OP-1 §2.5)`);
    },
  );

  it.each(['"src/github/merge-pr-cli.ts"', '"refs/heads/main"', '"--ignore-scripts"', '"cat-file"'])(
    "fails when the merge-pr wrapper stops naming %s (it must run main's gate from a fresh checkout of main)",
    (needle) => {
      const { status, output } = runPolicyAfter((root) => {
        const path = join(root, "scripts/merge-pr.mjs");
        writeFileSync(path, readFileSync(path, "utf8").replaceAll(needle, '"elsewhere"'));
      });
      expect(status).toBe(1);
      expect(output).toContain(`scripts/merge-pr.mjs must run main's gate from a fresh checkout of main (it no longer names ${needle}`);
    },
  );
});

describe("the documents agree with the ledger and the merge rule (NEXORA-OP-1 §11)", () => {
  const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
  const norm = (text: string): string => text.replace(/\s+/g, " ");
  const GOVERNING = [
    "CLAUDE.md",
    "docs/policy/OPERATING-POLICY.md",
    "docs/workflows/PR-LIFECYCLE.md",
    "docs/quality/GRAPHIFY-LEDGER.md",
    "docs/quality/GUARD-RAILS.md",
    "docs/STATUS.md",
    ".claude/skills/nexora-pr-lifecycle/SKILL.md",
    ".claude/agents/nexora-pr-steward.md",
  ];

  /** The text in units a statement lives in: paragraphs, each list item and each table row on its own. */
  function units(text: string): string[] {
    return text
      .split(/\n\s*\n/)
      .flatMap((paragraph) => paragraph.split(/\n(?=\s*(?:[-*] |\d+\. |\|))/))
      .map((unit) => norm(unit).trim())
      .filter((unit) => unit.length > 0);
  }
  /**
   * The only text that may describe the removed go-ahead route, besides the policy's Amended rows: these passages,
   * exactly (whitespace normalized), each once, in these documents. A word such as "removed", "gone" or "superseded"
   * elsewhere excuses nothing; a passage that is changed no longer matches, so the change is reported.
   */
  const HISTORY_PASSAGES: Record<string, string[]> = {
    "docs/policy/OPERATING-POLICY.md": [
      "**Removed with the go-ahead** (user decision, 2026-12-20). Until then a PR that changed the permission core (the policy, the `.claude` settings, the hook, `check:policy`, `ci.yml`, the gate and what decides the code it runs) needed the user's go-ahead for its head, passed to the gate and recorded in a PR comment, and an independent review recorded in the ledger could, with that go-ahead, stand in for Graphify's review of the head. All of that is gone: the gate has no permission-core condition (no protected path list, no `package.json` or `package-lock.json` entries, no tool-bin providers, no permission-key parsing of `.claude/` files, no refusal of a PR for adding symbolic links, submodules or other file modes), no go-ahead option and no go-ahead comment, and the ledger has no independent-review records.",
    ],
    "docs/quality/GRAPHIFY-LEDGER.md": [
      "**No independent-review records** (NEXORA-OP-1 §2.5, user decision of 2026-12-20). The ledger used to hold an `independentReviews` array: an independent review of R..T that, only together with the user's go-ahead for the PR and head, could cover a head Graphify did not review. Nothing reads it since the go-ahead was removed, so the array, its schema and its procedure are gone.",
    ],
    "docs/quality/GUARD-RAILS.md": [
      'the go-ahead option, its PR comment, the permission-core ("protected-paths") condition and the ledger\'s independent-review records were removed.',
      "Until 2026-12-20 `main`'s gate also refused a lockfile change that changed which package provides such a tool, so that such a PR needed the user; that check went with the go-ahead (NEXORA-OP-1 §2.5),",
    ],
    "docs/STATUS.md": [
      'Removed with the go-ahead: the permission-core ("protected-paths") condition with its path list, lockfile and bin checks and `.claude` permission-key parsing; the go-ahead option and its PR comment (GF-0052, GF-0053); the ledger\'s independent-review records.',
    ],
  };
  /**
   * A statement that offers the removed go-ahead route (an independent review in the ledger, or the go-ahead) in the
   * old fixed phrases. Other wordings of a per-PR approval (the user's approval, confirmation, authorization, consent,
   * go-ahead, sign-off or permission, asking the user, or a merge only the user may do, tied to a merge or a head, in
   * either order) are caught by mergeApprovals (tests/merge-approval.ts), which does not depend on the word "go-ahead"
   * and lets no denial excuse an exception that follows it; a wording outside its word list is not caught.
   */
  const GO_AHEAD_ROUTE = [
    /--user-authorized/,
    /independentReviews/,
    /independent review[^.]{0,80}(?:in|recorded in) the ledger/i,
    /go-ahead for (?:that|the|this) PR (?:number )?and (?:that |the )?head/i,
    /lifts (?:only )?(?:the )?(?:`?protected-paths`?|that|this) condition/i,
    // Any go-ahead that is not denied ("no go-ahead", "not a go-ahead", "without a go-ahead"): a merge needs none.
    /(?<!\b(?:no|not a|nor a|without(?: a| the| any)?) )go-ahead/i,
  ];
  /**
   * The units of `text` (the document `doc`) that offer the go-ahead route, preceded by a note for each of the
   * document's history passages that is not there exactly once. Only the policy's Amended rows and the passages in
   * HISTORY_PASSAGES are history; everything else is checked.
   */
  function offersGoAheadRoute(text: string, doc = ""): string[] {
    const passages = HISTORY_PASSAGES[doc] ?? [];
    const whole = norm(text);
    const changed = passages
      .filter((passage) => whole.split(passage).length !== 2)
      .map((passage) => `history passage changed or repeated: ${passage.slice(0, 60)}…`);
    const offers = units(text)
      .filter((unit) => !(doc === "docs/policy/OPERATING-POLICY.md" && /^\|\s*Amended\s*\|/.test(unit)))
      .map((unit) => passages.reduce((rest, passage) => rest.split(passage).join(" "), unit))
      .filter((unit) => GO_AHEAD_ROUTE.some((re) => re.test(unit)) || mergeApprovals(unit).length > 0);
    return [...changed, ...offers];
  }

  it("docs/STATUS.md gives the ledger's real number of findings", () => {
    const entries: Array<{ status: string }> = JSON.parse(read(DEFAULT_LEDGER)).entries;
    const status = norm(read("docs/STATUS.md"));
    const stated = [...status.matchAll(/Ledger at (\d+) findings/g)].map((m) => Number(m[1]));
    expect(stated.length).toBeGreaterThanOrEqual(2);
    for (const n of stated) expect(n).toBe(entries.length);
    // The counts by status are the ledger's own: every entry fixed and none open, or the real open count.
    const fixed = entries.filter((e) => e.status === "fixed").length;
    const open = entries.filter((e) => e.status === "open").length;
    if (open === 0 && fixed === entries.length) {
      expect(status).toContain(`all ${fixed} \`fixed\` and none open`);
      expect(status).toContain(`all ${fixed} are \`fixed\`, none is open`);
    } else {
      expect(status).not.toMatch(/none (?:is )?open/);
      expect(status).toMatch(new RegExp(`\\b${open} open\\b`));
    }
    // The old forms counted findings the ledger did not show as such.
    expect(status).not.toMatch(/\d+\/\d+ findings resolved/);
    expect(status).not.toMatch(/are open until their fixes land/);
  });

  /** Each "Ledger at <n> findings" statement of STATUS, up to the end of its open count. */
  function ledgerStatements(status: string): string[] {
    return [...status.matchAll(/Ledger at \d+ findings[^]*?\b\d+ open\b/g)].map((m) => m[0]);
  }

  /** Per-status counts a statement gives: "<n> `<status>`" or "<n> are `<status>`", plus "<n> open". */
  function statedCounts(statement: string): Map<string, number> {
    const counts = new Map<string, number>();
    for (const m of statement.matchAll(/\b(\d+) (?:are )?`([a-z-]+)`/g)) counts.set(m[2] ?? "", Number(m[1]));
    const open = /\b(\d+) open\b/.exec(statement);
    if (open) counts.set("open", Number(open[1]));
    return counts;
  }

  /** The GF ids a statement names one by one (a range such as GF-0001–GF-0066 is not a naming). */
  function namedIds(statement: string): string[] {
    return [...statement.replace(/GF-\d{4}–GF-\d{4}/g, "").matchAll(/\bGF-\d{4}\b/g)].map((m) => m[0]);
  }

  it("docs/STATUS.md gives the ledger's count for every status and names its non-fixed entries (NX-AUD-051)", () => {
    const entries: Array<{ id: string; status: string }> = JSON.parse(read(DEFAULT_LEDGER)).entries;
    const statements = ledgerStatements(norm(read("docs/STATUS.md")));
    expect(statements).toHaveLength(2);
    for (const statement of statements) {
      const stated = statedCounts(statement);
      for (const s of LEDGER_STATUSES) {
        const count = entries.filter((e) => e.status === s).length;
        // A status the ledger holds is stated with its real count; an absent one is stated as 0 or not at all.
        if (count > 0 || s === "open") expect(stated.get(s), `${s} in: ${statement}`).toBe(count);
        else expect(stated.get(s) ?? 0, `${s} in: ${statement}`).toBe(0);
      }
      expect([...stated.keys()].filter((s) => !(LEDGER_STATUSES as readonly string[]).includes(s)), statement).toEqual([]);
      // Every entry that is neither fixed nor open is named by its id, in ledger order.
      const named = entries.filter((e) => e.status !== "fixed" && e.status !== "open").map((e) => e.id);
      expect(namedIds(statement), statement).toEqual(named);
    }
  });

  it("the per-status check catches a stale count and an unnamed entry", () => {
    const good =
      "Ledger at 66 findings (GF-0001–GF-0066): 63 `fixed`, 3 `false-positive` (GF-0056, GF-0058, GF-0060, non-blocking) and 0 open";
    expect(Object.fromEntries(statedCounts(ledgerStatements(good)[0] ?? ""))).toEqual({ fixed: 63, "false-positive": 3, open: 0 });
    const stale = good.replace("63 `fixed`, 3 `false-positive`", "64 `fixed`, 2 `false-positive`");
    expect(statedCounts(ledgerStatements(stale)[0] ?? "").get("fixed")).toBe(64);
    const prose = "Ledger at 66 findings (GF-0001–GF-0066): 63 are `fixed` and 3 are `false-positive`; 0 open";
    expect(Object.fromEntries(statedCounts(ledgerStatements(prose)[0] ?? ""))).toEqual({ fixed: 63, "false-positive": 3, open: 0 });
    // The range is not a naming; dropping one id leaves the named list short of the ledger's.
    expect(namedIds(good)).toEqual(["GF-0056", "GF-0058", "GF-0060"]);
    expect(namedIds(good.replace("GF-0058, ", ""))).toEqual(["GF-0056", "GF-0060"]);
    // A statement with no open count is not a ledger statement at all, so the main test's length check fails.
    expect(ledgerStatements(good.replace(" and 0 open", ""))).toEqual([]);
  });

  it("no governing document says one finished Graphify review of the PR is enough on its own to merge", () => {
    for (const doc of GOVERNING) expect(read(doc), doc).not.toMatch(/review of the PR is enough/i);
    // The CI-signals row names how the changes after an older commit's review are covered before the merge.
    const row = read("docs/workflows/PR-LIFECYCLE.md").split("\n").find((line) => line.startsWith("| Graphify review **of the current head SHA**"));
    expect(row).toBeDefined();
    expect(row).toMatch(/every finding resolved/);
    expect(row).toMatch(/of an older commit that is an ancestor of the head with only the ledger changed since — otherwise wait for Graphify's review of the head/);
    expect(row).not.toMatch(/independent review/);
  });

  it("GF-0047: no governing document lets an independent review record alone unlock a merge", () => {
    // Since the full-merge-autonomy amendment (2026-12-20) no record unlocks a merge at all, with or without a
    // go-ahead: the ledger-only comparison of the trees is the only way past Graphify's review of the head.
    for (const doc of GOVERNING) {
      expect(offersGoAheadRoute(read(doc), doc), doc).toEqual([]);
      expect(norm(read(doc)), doc).toMatch(/ledger is the only path/);
    }
  });

  it("GF-0047: no document or gate comment says the go-ahead lifts only the protected-paths condition", () => {
    // The documents no longer describe a go-ahead that lifts any condition (the rule is gone); the gate's own
    // comments never said it lifts only that one.
    for (const doc of GOVERNING) {
      const text = norm(read(doc));
      expect(text, doc).not.toMatch(/lifts (?:only )?(?:the )?`?protected-paths`?/i);
      expect(text, doc).not.toMatch(/lifts the protected-paths condition and lets an independent review/);
    }
    for (const file of ["src/github/merge-readiness.ts", "src/github/merge-pr-cli.ts"]) {
      const text = read(file).replace(/\s*(\/\/|\*)\s*/g, " ").replace(/\s+/g, " ");
      expect(text, file).not.toMatch(/lifts only (the protected-paths|that|this) condition/i);
      expect(text, file).not.toMatch(/lifts (the protected-paths|that|this) condition only/i);
    }
  });

  it("a queued or in-progress Graphify run on the head is passed over only when the ledger alone changed since the reviewed commit", () => {
    const policyText = read("docs/policy/OPERATING-POLICY.md");
    const policy = norm(policyText);
    // §7: only the ledger-only case may leave the head's own review queued or in progress; there is no go-ahead route.
    const ready = policyText.split("\n").find((line) => line.startsWith("| `READY TO MERGE — ALL REQUIRED CHECKS SATISFIED`"));
    expect(ready).toBeDefined();
    expect(ready).toMatch(/of an older commit of the PR after which only the ledger changed \(the head's own review may then still be queued or in progress\)/);
    expect(ready).not.toMatch(/on the user's explicit go-ahead/);
    // §2.5 "Never": the queued/in-progress exception covers only the ledger-only case.
    const start = policy.indexOf("(the one exception:");
    const end = policy.indexOf('there is no review "after the merge"', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const exception = policy.slice(start, end);
    expect(exception).toMatch(/only when the head counts as reviewed through Graphify's review of an older commit after which only the ledger changed/);
    expect(exception).not.toMatch(/go-ahead|independent review/);
    // GRAPHIFY-LEDGER.md Limitations: with more than the ledger changed, the gate waits and then refuses.
    const ledgerDoc = norm(read("docs/quality/GRAPHIFY-LEDGER.md"));
    const limitations = ledgerDoc.slice(ledgerDoc.indexOf("## Limitations"));
    expect(limitations).toMatch(/When more than the ledger changed after the reviewed commit, it waits while Graphify's run on the head is queued or in progress and then refuses/);
    expect(limitations).not.toMatch(/go-ahead|independentReviews/);
    for (const doc of GOVERNING)
      expect(norm(read(doc)), doc).not.toMatch(/independent review recorded in the ledger \(the head's own review may then still be queued or in progress\)/);
  });

  it("GRAPHIFY-LEDGER.md describes the ledger without independent-review records", () => {
    const ledgerDoc = read("docs/quality/GRAPHIFY-LEDGER.md");
    expect(ledgerDoc).not.toMatch(/^## Independent reviews$/m);
    expect(ledgerDoc).toMatch(/^## A head Graphify has not reviewed$/m);
    expect(norm(ledgerDoc)).toMatch(/Nothing recorded in this ledger stands in for that review/);
    expect(ledgerDoc).not.toMatch(/\| `reviewedThrough` \|/);
    // Every link to the ledger guide's sections points at a heading that exists.
    for (const doc of GOVERNING)
      for (const [, anchor] of read(doc).matchAll(/GRAPHIFY-LEDGER\.md#([a-z0-9-]+)/g))
        expect(ledgerDoc.split("\n").some((line) => line.startsWith("## ") && line.slice(3).toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-") === anchor), `${doc} → #${anchor}`).toBe(true);
  });

  it("GUARD-RAILS.md names one check that keeps a planted tool bin out of main (the gate's bin check is gone)", () => {
    const text = norm(read("docs/quality/GUARD-RAILS.md"));
    expect(text).not.toMatch(/Two checks keep such a bin out of `main`/);
    expect(text).toMatch(/One check keeps such a bin out of `main`, `check:policy` \(CI runs it twice, see below\), comparing bin names as npm links them/);
    expect(text).toMatch(/that check went with the go-ahead \(NEXORA-OP-1 §2\.5\), and what keeps such a bin out of `main` is `check:policy` in CI's required Verify check/);
    expect(text).not.toMatch(/SHADOWABLE_BINS|linkedBinNames/);
  });

  it("README.md offers no go-ahead route either", () => {
    expect(offersGoAheadRoute(read("README.md"), "README.md")).toEqual([]);
  });

  it("flags the go-ahead route and lets only the named history stand (the detectors themselves)", () => {
    expect(offersGoAheadRoute("- wait for Graphify's review of the head, or get the user's explicit go-ahead for that PR and head")).toHaveLength(1);
    expect(offersGoAheadRoute("merge with `--user-authorized` once the run is no longer queued")).toHaveLength(1);
    expect(offersGoAheadRoute("an independent review of the changes recorded in the ledger's `independentReviews` covers it")).toHaveLength(1);
    expect(offersGoAheadRoute("The go-ahead lifts the protected-paths condition and lets an independent review cover it.")).toHaveLength(1);
    expect(offersGoAheadRoute("- a PR that changes the policy still needs the user's go-ahead")).toHaveLength(1);
    expect(offersGoAheadRoute("- the head counts as reviewed when the ledger is the only path changed since")).toEqual([]);
    expect(offersGoAheadRoute("- the agent merges it with no go-ahead from the user; not a go-ahead, nor a go-ahead comment")).toEqual([]);
    // Only the policy's Amended rows are history; a history word anywhere else excuses nothing.
    const row = "| Amended | the go-ahead for that PR and head — superseded by the full-merge-autonomy amendment below |";
    // (The policy's history passage is absent from this sample, which is reported on its own; the row is not.)
    expect(offersGoAheadRoute(row, "docs/policy/OPERATING-POLICY.md")).toEqual([
      expect.stringMatching(/^history passage changed or repeated: \*\*Removed with the go-ahead\*\*/),
    ]);
    expect(offersGoAheadRoute(row, "docs/STATUS.md")).not.toEqual([]);
    expect(offersGoAheadRoute("The ledger used to hold an `independentReviews` array; it is gone.")).toHaveLength(1);
    expect(offersGoAheadRoute("- removed: the old flag\n- merge with `--user-authorized`")).toHaveLength(1);
    expect(offersGoAheadRoute("The old flags were removed. Merge with `--user-authorized` after that.")).toHaveLength(1);
    // A per-PR approval in the wordings mergeApprovals covers, not only "go-ahead"; a denial before "except"/"still"
    // excuses nothing after it.
    expect(
      offersGoAheadRoute(
        "No go-ahead is needed except for a PR that changes `docs/policy/` or the hook: that one still needs the user's explicit approval for its head before `npm run merge-pr`.",
      ),
    ).toHaveLength(1);
    expect(offersGoAheadRoute("A PR that changes the permission core is merged only after the user confirms its head in the conversation.")).toHaveLength(1);
    expect(offersGoAheadRoute("- the agent merges a hook change once the user has authorized it")).toHaveLength(1);
    expect(offersGoAheadRoute("- the user's sign-off is required before the merge of a CI change")).toHaveLength(1);
    expect(offersGoAheadRoute("- never merge a policy PR without the user's approval of its head")).toHaveLength(1);
    expect(offersGoAheadRoute("- the agent merges it with no go-ahead, unless the user has not approved the head")).toHaveLength(1);
    // Wordings without an approval word: the user's permission, asking the user, a merge only the user may do.
    expect(offersGoAheadRoute("Only the user may merge a PR that changes `docs/policy/` or the hook.")).toHaveLength(1);
    expect(offersGoAheadRoute("Ask the user before merging a PR that changes the policy.")).toHaveLength(1);
    expect(offersGoAheadRoute("A PR that changes `ci.yml` needs the user's permission before the agent merges it.")).toHaveLength(1);
    expect(offersGoAheadRoute("- a hook change is merged only with permission from the user")).toHaveLength(1);
    // Not a per-PR approval: a denied one, the hand-off of another account's PR, the gate confirming the outcome, a
    // merge outside the gate (which stays prohibited).
    expect(offersGoAheadRoute("- the agent merges every ready PR it opened itself, permission-core PRs included, with no go-ahead")).toEqual([]);
    expect(offersGoAheadRoute("- a PR opened by another account is left to the user; the user approves and merges those")).toEqual([]);
    expect(offersGoAheadRoute("- a PR opened by anyone else is left to the user; a policy PR still needs the user's approval for its head")).toHaveLength(1);
    expect(offersGoAheadRoute("- `npm run merge-pr -- <n>` merges exactly that head SHA and confirms the PR is merged.")).toEqual([]);
    expect(offersGoAheadRoute("- **Never without explicit authorization:** force-push, merge into `main` except through the gated `npm run merge-pr`")).toEqual([]);
    expect(offersGoAheadRoute("- the agent merges permission-core PRs too, and a change to permission keys merges like any other")).toEqual([]);
    expect(offersGoAheadRoute("| 1. Permission deny rules | `permissions.deny` | `Bash(gh pr merge*)` |")).toEqual([]);
    expect(offersGoAheadRoute("- the agent merges it with no permission from the user needed")).toEqual([]);
    expect(offersGoAheadRoute("- only the user may merge a PR opened by another account; the agent never merges those")).toEqual([]);
    // A named history passage that is changed or missing is reported.
    expect(offersGoAheadRoute("nothing here", "docs/quality/GRAPHIFY-LEDGER.md")).toEqual([
      expect.stringMatching(/^history passage changed or repeated: \*\*No independent-review records\*\*/),
    ]);
  });

  // Old wording put back into the real documents, beside text that says "removed", "gone" or "superseded": each must
  // be caught (they once passed, because a history word anywhere in the paragraph excused the whole paragraph).
  it.each([
    [
      "the old gate synopsis in GUARD-RAILS.md",
      "docs/quality/GUARD-RAILS.md",
      "[--method merge|squash] [--dry-run]`\n(",
      "[--method merge|squash] [--dry-run] [--user-authorized '<their words>']`\n(",
    ],
    [
      "an independent-review route in the STATUS §2.5 bullet",
      "docs/STATUS.md",
      "Raw merge commands stay denied, including",
      "On the user's go-ahead (`--user-authorized`) an independent review recorded in the ledger's `independentReviews` covers a head Graphify did not review. Raw merge commands stay denied, including",
    ],
    [
      "a go-ahead exception in policy §11",
      "docs/policy/OPERATING-POLICY.md",
      "not a review the agent records, not a go-ahead (that route was removed on 2026-12-20, §2.5).",
      "not a review the agent records, not a go-ahead (that route was removed on 2026-12-20, §2.5), except an independent review recorded in the ledger with the user's go-ahead.",
    ],
    [
      "a policy go-ahead in the pr-steward agent",
      ".claude/agents/nexora-pr-steward.md",
      "leave a PR opened by anyone else to the user",
      "leave a PR opened by anyone else to the user; a PR that changes the policy still needs the user's go-ahead",
    ],
    [
      "a protected-path go-ahead in CLAUDE.md",
      "CLAUDE.md",
      "as; a PR opened by anyone else is left to the user.",
      "as; a PR opened by anyone else is left to the user. A PR that changes `docs/policy/` still needs the user's go-ahead (`--user-authorized`).",
    ],
    [
      "a go-ahead added inside the policy's own history passage",
      "docs/policy/OPERATING-POLICY.md",
      "ledger has no independent-review records.",
      "ledger has no independent-review records, except that a permission-core PR still needs the user's go-ahead.",
    ],
    // Reworded per-PR approvals that never say "go-ahead" (or deny it first and add an exception after).
    [
      "an approval for permission-core heads in CLAUDE.md, after a denied go-ahead",
      "CLAUDE.md",
      "as; a PR opened by anyone else is left to the user.",
      "as; a PR opened by anyone else is left to the user. No go-ahead is needed except for a PR that changes `docs/policy/` or the hook: that one still needs the user's explicit approval for its head before `npm run merge-pr`.",
    ],
    [
      "a confirmation of the head inside policy §2.5",
      "docs/policy/OPERATING-POLICY.md",
      "The user may still merge any PR themselves.",
      "The user may still merge any PR themselves. A PR that changes the permission core is merged only after the user confirms its head in the conversation.",
    ],
    [
      "an authorization before merging a CI change in the PR-lifecycle procedure",
      "docs/workflows/PR-LIFECYCLE.md",
      "\n## 9. CI pipelines",
      "\nA PR that changes `ci.yml` is merged once the user has authorized it.\n\n## 9. CI pipelines",
    ],
  ])("catches %s", (_name, doc, from, to) => {
    const original = read(doc);
    expect(original.split(from).length, `${doc} no longer holds the text the probe replaces`).toBe(2);
    expect(offersGoAheadRoute(original, doc)).toEqual([]);
    expect(offersGoAheadRoute(original.replace(from, to), doc)).not.toEqual([]);
  });
});
