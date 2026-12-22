import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { type Ledger, parseLedger } from "../src/quality/graphify-ledger.js";
import { DEFAULT_LEDGER, run } from "../src/quality/graphify-triage-cli.js";
import { checkTransitions } from "../src/quality/ledger-registry.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HEAD_A = "a".repeat(40);
const HEAD_B = "b".repeat(40);
const KEY = "1".repeat(64);
const DAY = "2026-12-20";

type Patch = Record<string, unknown>;
const FIXED = { status: "fixed", resolution: "fixed with a test", evidence: ["test:tests/x.test.ts › a regression test"] };
const REFUTED = {
  status: "false-positive",
  resolution: "The reported path is unreachable: the schema rejects that input first.",
  evidence: ["test:tests/x.test.ts › a regression test"],
};
const ACCEPTED = { status: "user-accepted", resolution: "accepted", evidence: ["user-decision:2026-12-20 chat"] };
const OPEN = { status: "open" };

const entry = (n: number, patch: Patch = {}): Patch => ({
  id: `GF-${String(n).padStart(4, "0")}`,
  title: `Finding number ${n}`,
  graphifyKeys: [String(n).repeat(64)],
  file: "src/a.ts",
  symbol: null,
  category: "bug",
  severity: "nit",
  heads: [HEAD_A],
  firstSeenAt: DAY,
  lastSeenAt: DAY,
  ...OPEN,
  ...patch,
});
const ledgerOf = (...entries: Patch[]): Ledger => parseLedger({ version: 1, repository: "r", entries });
const step = (from: string, to: string) => ({ date: DAY, from, to, reason: "why" });
/** Problems of changing the only entry from `was` to `now`. */
const change = (was: Patch, now: Patch) => checkTransitions(ledgerOf(entry(1, was)), ledgerOf(entry(1, now))).map((p) => p.problem);

describe("Part I P25 checkTransitions: ordinary changes need none of the optional fields", () => {
  // Not against an empty ledger: a step that needs no history item leaves no trace, so a valid ledger need not replay
  // from nothing. Real changes are checked in CI (check:ledger -- --since origin/main).
  it("the repository's ledger passes against itself", () => {
    const ledger = parseLedger(JSON.parse(readFileSync(join(ROOT, DEFAULT_LEDGER), "utf8")));
    expect(checkTransitions(ledger, ledger)).toEqual([]);
  });

  it("open to a resolved status with evidence, a new entry and an appended head pass", () => {
    const base = ledgerOf(entry(1), entry(2, FIXED));
    const head = ledgerOf(
      entry(1, { ...FIXED, heads: [HEAD_A, HEAD_B], aliases: ["another wording"] }),
      entry(2, { ...FIXED, heads: [HEAD_A, HEAD_B] }),
      entry(3),
      entry(4, REFUTED),
    );
    expect(checkTransitions(base, head)).toEqual([]);
    for (const resolved of [REFUTED, ACCEPTED]) expect(change(OPEN, resolved)).toEqual([]);
  });

  it("adding a category, a severity level or a root cause group to a resolved entry passes", () => {
    expect(change(FIXED, { ...FIXED, rootCauseCategory: "functional" })).toEqual([]);
    expect(change(REFUTED, { ...REFUTED, severityLevel: "low", rootCauseGroup: "g" })).toEqual([]);
  });
});

describe("Part I P25 checkTransitions: the transitions of PART-I.md §4", () => {
  const state = (s: string) => ({ status: "open", state: s });

  it.each(["new", "investigating", "confirmed", "known-open", "reopened"])("from %s, each allowed step passes without a history item", (from) => {
    for (const now of [state("investigating"), state("confirmed"), state("known-open"), FIXED, REFUTED, ACCEPTED]) {
      expect(change(state(from), now), JSON.stringify(now)).toEqual([]);
    }
  });

  it("refuses steps §4 does not allow", () => {
    const reopened = [expect.stringContaining("new → reopened is not an allowed transition")];
    expect(change(state("confirmed"), OPEN)).toEqual([expect.stringContaining("confirmed → new is not an allowed transition")]);
    expect(change(OPEN, state("reopened"))).toEqual(reopened);
    expect(change(OPEN, { ...state("reopened"), history: [step("open", "reopened")] })).toEqual(reopened);
  });

  it.each([
    ["stale", FIXED],
    ["not-actionable", REFUTED],
  ])("a resolved entry whose status stays becomes %s only with a history item", (refined, was) => {
    const now = { ...was, state: refined };
    expect(change(was, now)).toEqual([`${was.status} → ${refined} needs a history item`]);
    expect(change(was, { ...now, history: [step(was.status, refined)] })).toEqual([]);
    expect(change(now, now)).toEqual([]);
    expect(change(OPEN, now)).toEqual([]); // resolved in this change
    expect(change(was, { ...now, history: [step(was.status, "reopened")] })).toEqual([]); // resolved again in it
    expect(checkTransitions(ledgerOf(), ledgerOf(entry(1, now)))).toEqual([]);
  });

  it.each([
    ["stale", FIXED],
    ["not-actionable", REFUTED],
  ])("a resolved entry whose status stays loses %s only with a history item", (refined, resolved) => {
    const was = { ...resolved, state: refined };
    const { status } = resolved;
    const refused = [`state ${refined} was removed: it needs a history item ${refined} → ${status}`];
    expect(change(was, resolved)).toEqual(refused);
    expect(change(was, { ...resolved, history: [step(status, refined)] })).toEqual(refused); // names another change
    expect(change(was, { ...resolved, history: [step(refined, status)] })).toEqual([]);
    expect(change(was, { ...resolved, history: [step(status, "reopened")] })).toEqual([]); // resolved again
    // The last item says where the state ended.
    const back = [step(refined, status), step(status, refined)];
    expect(change(was, { ...resolved, history: back })).toEqual(refused);
    expect(change(was, { ...was, history: back })).toEqual([]);
    // A link replaces the state, with the item that a link needs anyway.
    const linked = (history: Patch[]) =>
      checkTransitions(ledgerOf(entry(1, resolved), entry(2, was)), ledgerOf(entry(1, resolved), entry(2, { ...resolved, state: "duplicate", duplicateOf: "GF-0001", history })));
    expect(linked([step(refined, "duplicate")])).toEqual([]);
    expect(linked([])).toEqual([{ id: "GF-0002", problem: `${status} → duplicate needs a history item` }]);
  });

  it.each([
    ["stale", FIXED],
    ["not-actionable", REFUTED],
  ])("the new history items decide whether a resolved entry is %s, also when both ends agree", (refined, resolved) => {
    const { status } = resolved;
    const was = { ...resolved, state: refined };
    const [set, cleared] = [step(status, refined), step(refined, status)];
    const missingClear = [`state ${refined} was removed: it needs a history item ${refined} → ${status}`];
    const missingSet = [`${status} → ${refined} needs a history item`];
    expect(change(resolved, { ...resolved, history: [set] })).toEqual(missingClear);
    expect(change(was, { ...was, history: [cleared] })).toEqual(missingSet);
    // Resolved in this change, or reopened and resolved again in it: either is right until a later item sets or ends it.
    const reopen = [step(status, "reopened"), step("reopened", status)];
    for (const [base, steps] of [[OPEN, [step("open", status)]], [resolved, reopen], [was, reopen]] as const) {
      for (const now of [resolved, was]) expect(change(base, { ...now, history: steps })).toEqual([]);
      expect(change(base, { ...resolved, history: [...steps, set] })).toEqual(missingClear);
      expect(change(base, { ...was, history: [...steps, set] })).toEqual([]);
      expect(change(base, { ...resolved, history: [...steps, set, cleared] })).toEqual([]);
      expect(change(base, { ...was, history: [...steps, set, cleared] })).toEqual(missingSet);
    }
    expect(change(resolved, { ...resolved, history: [set, step(refined, "reopened")] })).toEqual([]);
  });

  it("history items carry an entry over several steps made since the base, and each step must be allowed", () => {
    expect(change(state("new"), { ...FIXED, history: [step("new", "confirmed"), step("confirmed", "fixed")] })).toEqual([]);
    expect(change(state("new"), { ...FIXED, history: [step("new", "confirmed")] })).toEqual([]);
    expect(change(state("new"), { ...FIXED, history: [step("new", "fixed")] })).toEqual([]);
    expect(change(state("new"), { ...FIXED, history: [step("confirmed", "new")] })).toEqual([expect.stringContaining("confirmed → new is not an allowed transition")]);
    expect(change(OPEN, { ...FIXED, history: [step("open", "fixed")] })).toEqual([]);
  });

  it.each([
    ["fixed", FIXED],
    ["false-positive", REFUTED],
    ["user-accepted", ACCEPTED],
  ])("%s goes back to open only as reopened, with a history item", (status, was) => {
    const refused = [expect.stringContaining("a resolved entry changes only by a reopen")];
    expect(change(was, OPEN)).toEqual(refused);
    expect(change(was, state("reopened"))).toEqual(refused);
    // The item alone is not enough: the state says that this is a reopened entry, not a new one.
    expect(change(was, { ...OPEN, history: [step(status, "open")] })).toEqual([expect.stringContaining("reopened → new is not an allowed transition")]);
    for (const to of ["open", "reopened"]) expect(change(was, { ...state("reopened"), history: [step(status, to)] })).toEqual([]);
    // Reopened and fixed again in one PR.
    expect(change(was, { ...FIXED, history: [step(status, "reopened")] })).toEqual([]);
  });

  it("follows a history of any length, to an accepted end and to a refused one (GF-0080)", () => {
    const history = Array.from({ length: 10_000 }, (_, i) => (i % 2 === 0 ? step("fixed", "reopened") : step("reopened", "fixed")));
    expect(change(FIXED, { ...FIXED, history })).toEqual([]);
    expect(change(FIXED, { ...REFUTED, history })).toEqual([expect.stringContaining("fixed → false-positive")]);
    // An open entry that became a duplicate without an item: the second reading stands to the end as well.
    const followed = [step("open", "fixed"), ...Array.from({ length: 10_000 }, () => step("duplicate", "duplicate"))];
    const base = ledgerOf(entry(1), entry(2));
    const head = ledgerOf(entry(1, FIXED), entry(2, { ...FIXED, state: "duplicate", duplicateOf: "GF-0001", history: followed }));
    expect(checkTransitions(base, head)).toEqual([]);
  });

  it("one resolution does not turn into another without a reopen, and an item must start where the entry was", () => {
    expect(change(FIXED, REFUTED)).toEqual([expect.stringContaining("fixed → false-positive: a resolved entry changes only by a reopen")]);
    expect(change(FIXED, { ...REFUTED, history: [step("fixed", "false-positive")] })).toHaveLength(1);
    expect(change(FIXED, { ...REFUTED, history: [step("fixed", "reopened")] })).toEqual([]);
    expect(change(FIXED, { ...state("reopened"), history: [step("open", "reopened")] })).toEqual([
      expect.stringContaining("history item open → reopened does not start where the entry was (fixed)"),
    ]);
  });

  it("a duplicate's status changes with its canonical entry's only with a history item, and it stays a duplicate", () => {
    const link = { state: "duplicate", duplicateOf: "GF-0001" };
    const base = ledgerOf(entry(1, REFUTED), entry(2, { ...REFUTED, ...link }));
    const reopened = entry(1, { ...state("reopened"), history: [step("false-positive", "reopened")] });
    expect(checkTransitions(base, ledgerOf(reopened, entry(2, { ...OPEN, ...link })))).toEqual([
      { id: "GF-0002", problem: expect.stringContaining("status changed from false-positive to open: it needs a history item") },
    ]);
    const followed = [step("false-positive", "open")];
    expect(checkTransitions(base, ledgerOf(reopened, entry(2, { ...OPEN, ...link, history: followed })))).toEqual([]);
    // Fixed again together, each with its own record.
    const both = ledgerOf(
      entry(1, { ...FIXED, history: [step("false-positive", "reopened")] }),
      entry(2, { ...FIXED, ...link, history: [...followed, step("open", "fixed")] }),
    );
    expect(checkTransitions(base, both)).toEqual([]);
  });

  it("a refuted duplicate link leaves the entry reopened, with a history item", () => {
    const canonical = entry(1, FIXED);
    const base = ledgerOf(canonical, entry(2, { ...FIXED, state: "duplicate", duplicateOf: "GF-0001" }));
    const after = (patch: Patch) => checkTransitions(base, ledgerOf(canonical, entry(2, patch))).map((p) => p.problem);
    const refused = [expect.stringContaining("needs a history item duplicate → reopened")];
    expect(after(state("reopened"))).toEqual(refused);
    expect(after(FIXED)).toEqual(refused);
    const history = [step("duplicate", "reopened")];
    expect(after({ ...state("reopened"), history })).toEqual([]);
    expect(after({ ...FIXED, history })).toEqual([]);
  });

  it("an open entry becomes a duplicate freely; a resolved one, or a changed link, needs a history item", () => {
    const link = (id: string) => ({ state: "duplicate", duplicateOf: id });
    const from = (was: Patch, now: Patch) =>
      checkTransitions(ledgerOf(entry(1, FIXED), entry(2, FIXED), entry(3, was)), ledgerOf(entry(1, FIXED), entry(2, FIXED), entry(3, now))).map((p) => p.problem);
    expect(from(OPEN, { ...FIXED, ...link("GF-0001") })).toEqual([]);
    expect(from(FIXED, { ...FIXED, ...link("GF-0001") })).toEqual([expect.stringContaining("fixed → duplicate needs a history item")]);
    expect(from(FIXED, { ...FIXED, ...link("GF-0001"), history: [step("fixed", "duplicate")] })).toEqual([]);
    const was = { ...FIXED, ...link("GF-0001") };
    expect(from(was, { ...FIXED, ...link("GF-0002") })).toEqual([expect.stringContaining("duplicateOf changed from GF-0001 to GF-0002")]);
    expect(from(was, { ...FIXED, ...link("GF-0002"), history: [step("duplicate", "duplicate")] })).toEqual([]);
  });

  it("a resolved entry linked as a duplicate keeps its status unless another history item changes it", () => {
    const link = { state: "duplicate", duplicateOf: "GF-0001" };
    const after = (canonical: Patch, now: Patch) =>
      checkTransitions(ledgerOf(entry(1, canonical), entry(2, FIXED)), ledgerOf(entry(1, canonical), entry(2, { ...now, ...link }))).map((p) => p.problem);
    const linked = step("fixed", "duplicate");
    for (const [canonical, status] of [[REFUTED, "false-positive"], [OPEN, "open"]] as const) {
      expect(after(canonical, { ...canonical, history: [linked] })).toEqual([
        `a duplicate's status changed from fixed to ${status}: it needs a history item fixed → ${status}`,
      ]);
      expect(after(canonical, { ...canonical, history: [linked, step("fixed", status)] })).toEqual([]);
    }
    expect(after(FIXED, { ...FIXED, history: [linked, step("confirmed", "fixed")] })).toEqual([
      "history item confirmed → fixed does not start where the entry was (duplicate, fixed)",
    ]);
  });

  it("an entry linked without an item may then follow its canonical entry with one, or leave it", () => {
    const link = { state: "duplicate", duplicateOf: "GF-0001" };
    const after = (canonical: Patch, was: Patch, now: Patch) =>
      checkTransitions(ledgerOf(entry(1), entry(2, was)), ledgerOf(entry(1, canonical), entry(2, now))).map((p) => p.problem);
    const fixed = step("open", "fixed");
    expect(after(FIXED, OPEN, { ...FIXED, ...link, history: [fixed] })).toEqual([]);
    expect(after(FIXED, state("confirmed"), { ...FIXED, ...link, history: [fixed] })).toEqual([]);
    const refuted = [fixed, step("duplicate", "reopened")];
    expect(after(FIXED, OPEN, { ...state("reopened"), history: refuted })).toEqual([]);
    expect(after(FIXED, OPEN, { ...FIXED, history: refuted })).toEqual([]);
    // Its canonical entry was reopened and dismissed after the fix: a duplicate follows, an entry of its own may not.
    const redecided = [fixed, step("fixed", "false-positive")];
    const canonical = { ...REFUTED, history: [fixed, step("fixed", "reopened")] };
    expect(after(canonical, OPEN, { ...REFUTED, ...link, history: redecided })).toEqual([]);
    expect(after(canonical, OPEN, { ...REFUTED, history: redecided })).toEqual([
      expect.stringContaining("fixed → false-positive: a resolved entry changes only by a reopen"),
    ]);
    // Linked only after its own fix, as its first item shows, or resolved in the base: the link needs an item.
    const needsItem = [expect.stringContaining("fixed → duplicate needs a history item")];
    expect(after(FIXED, OPEN, { ...FIXED, ...link, history: [step("open", "confirmed"), step("confirmed", "fixed")] })).toEqual(needsItem);
    expect(after(FIXED, FIXED, { ...FIXED, ...link })).toEqual(needsItem);
  });
});

describe("Part I P25 checkTransitions: nothing recorded is lost", () => {
  it("refuses a removed entry, removed heads, keys and external ids, and an entry replaced by another finding", () => {
    const base = ledgerOf(entry(1, { heads: [HEAD_A, HEAD_B], externalIds: ["R-1"] }), entry(2));
    expect(checkTransitions(base, ledgerOf(entry(1, { heads: [HEAD_A, HEAD_B], externalIds: ["R-1"] })))).toEqual([
      { id: "GF-0002", problem: "the entry was removed: resolve an entry, never delete it" },
    ]);
    const shrunk = checkTransitions(base, ledgerOf(entry(1, { graphifyKeys: [] }), entry(2))).map((p) => p.problem);
    expect(shrunk).toEqual(["heads removed: bbbbbbbbbbbb…", "graphifyKeys removed: 111111111111…", "externalIds removed: R-1"]);
    const keyless = { graphifyKeys: [] };
    expect(change(keyless, { ...keyless, title: "Something else" })).toEqual([expect.stringContaining("replaced by another finding")]);
    expect(change(keyless, { ...keyless, title: "Clearer wording", aliases: ["Finding number 1"] })).toEqual([]);
  });

  it("refuses a blocking flag lowered from true, which would let an agent dismiss a blocking finding", () => {
    const decided = { ...REFUTED, evidence: [...REFUTED.evidence, "user-decision:2026-12-20 chat"] };
    const lowered = (to: string) => [`blocking was lowered from true to ${to}: only the user dismisses a blocking finding (user-decision: evidence)`];
    expect(change({ blocking: true }, { ...REFUTED, blocking: false })).toEqual(lowered("false"));
    expect(change({ blocking: true }, { blocking: "unknown" })).toEqual(lowered("unknown"));
    expect(change({ ...decided, blocking: true }, { ...REFUTED, blocking: false })).toEqual(lowered("false"));
    expect(change({ blocking: true }, { ...decided, blocking: true })).toEqual([]);
    expect(change({ blocking: "unknown" }, { blocking: false })).toEqual([]); // settled by reading the gate
    expect(change({ blocking: false }, { blocking: true })).toEqual([]);
  });

  it("history and recurrences are append-only; only a pending recurrence may change, by its classification", () => {
    const history = [step("fixed", "reopened")];
    expect(change({ status: "open", state: "reopened", history }, { status: "open", state: "reopened", history: [{ ...history[0], reason: "other" }] })).toEqual([
      expect.stringContaining("history is append-only"),
    ]);
    const post = (outcome: string, commit = HEAD_B) => ({ key: KEY, commit, date: DAY, outcome, ...(outcome === "pending" ? {} : { note: "the test passes there" }) });
    const recurrences = (...list: Patch[]) => ({ ...FIXED, recurrences: list });
    expect(change(recurrences(post("pending")), recurrences(post("stale")))).toEqual([]);
    const refused = [expect.stringContaining("recurrences are append-only: item 1 was changed or removed")];
    expect(change(recurrences(post("stale")), recurrences(post("not-actionable")))).toEqual(refused);
    expect(change(recurrences(post("stale")), FIXED)).toEqual(refused);
    expect(change(recurrences(post("pending")), recurrences(post("stale", HEAD_A)))).toEqual(refused);
  });

  it("refuses an unclassified recurrence of a resolved entry, on an existing or a new entry", () => {
    const pending = { recurrences: [{ key: KEY, commit: HEAD_B, date: DAY, outcome: "pending" }] };
    const refused = "recurrence 1 (commit bbbbbbb) is not classified: set its outcome (regression, stale or not-actionable) and a note";
    expect(change(FIXED, { ...FIXED, ...pending })).toEqual([refused]);
    expect(change({ ...FIXED, ...pending }, { ...FIXED, ...pending })).toEqual([refused]);
    expect(checkTransitions(ledgerOf(), ledgerOf(entry(1, { ...FIXED, ...pending })))).toEqual([{ id: "GF-0001", problem: refused }]);
    // A reopened entry is open work, which the merge gate refuses: its recurrence is classified when it is resolved.
    expect(change(FIXED, { ...OPEN, state: "reopened", history: [step("fixed", "reopened")], ...pending })).toEqual([]);
  });

  it("a recurrence classified as a regression needs its evidence in a note and a reopened entry", () => {
    const regression = { key: KEY, commit: HEAD_B, date: DAY, outcome: "regression", note: "tests/x.test.ts fails on that commit" };
    expect(() => ledgerOf(entry(1, { ...FIXED, recurrences: [{ ...regression, note: undefined }] }))).toThrow(/outcome regression needs a note/);
    expect(change(FIXED, { ...FIXED, recurrences: [regression] })).toEqual([expect.stringContaining("is a regression, but the entry was not reopened")]);
    const history = [step("fixed", "reopened")];
    expect(change(FIXED, { ...OPEN, state: "reopened", history, recurrences: [regression] })).toEqual([]);
    expect(change(FIXED, { ...FIXED, history, recurrences: [regression] })).toEqual([]);
    // Once recorded, it needs no second reopen.
    expect(change({ ...FIXED, history, recurrences: [regression] }, { ...FIXED, history, recurrences: [regression] })).toEqual([]);
  });

  it("a regression needs a reopen dated on or after it, from a resolved entry or a duplicate", () => {
    const post = (commit: string, date: string) => ({ key: KEY, commit, date, outcome: "regression", note: "the test fails there" });
    const reopen = (date: string) => ({ ...step("fixed", "reopened"), date });
    const recurrences = [post(HEAD_B, "2026-12-21"), post("c".repeat(40), "2026-12-23")];
    expect(change(FIXED, { ...FIXED, history: [reopen("2026-12-21")], recurrences })).toEqual([
      expect.stringContaining("recurrence 2 (commit ccccccc) is a regression, but the entry was not reopened on or after 2026-12-23"),
    ]);
    expect(change(FIXED, { ...FIXED, history: [reopen("2026-12-21"), reopen("2026-12-23")], recurrences })).toEqual([]);
    expect(change(FIXED, { ...FIXED, history: [reopen("2026-12-23")], recurrences })).toEqual([]);

    const refused = [expect.stringContaining("is a regression, but the entry was not reopened")];
    const one = [post(HEAD_B, DAY)];
    // Items between open states reopen nothing.
    const added = (now: Patch) => checkTransitions(ledgerOf(), ledgerOf(entry(1, now))).map((p) => p.problem);
    expect(added({ ...FIXED, history: [step("open", "open")], recurrences: one })).toEqual(refused);
    expect(added({ ...FIXED, history: [step("confirmed", "open")], recurrences: one })).toEqual(refused);
    // Open in the base, but fixed before the finding was posted again.
    expect(change(OPEN, { ...FIXED, recurrences: one })).toEqual(refused);
    // Already posted again while open in the base: classified when the entry is fixed.
    const pending = { key: KEY, commit: HEAD_B, date: DAY, outcome: "pending" };
    expect(change({ ...OPEN, state: "reopened", recurrences: [pending] }, { ...FIXED, recurrences: one })).toEqual([]);
  });
});

describe("Part I P25 check:ledger --since", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout.trim();
  };
  const save = (...entries: Patch[]) => writeFileSync(join(dir!, "ledger.json"), JSON.stringify(ledgerOf(...entries)));
  const commit = (message: string) => {
    git("add", "ledger.json");
    git("commit", "-q", "-m", message);
  };
  const since = (ref: string) => run(["--check-evidence", "--since", ref, "--ledger", "ledger.json"], dir);

  it("compares the working tree's ledger with the one at the merge base, and runs no evidence", () => {
    dir = mkdtempSync(join(tmpdir(), "nexora-since-"));
    git("init", "-q", "-b", "trunk");
    save(entry(1, FIXED));
    commit("base");
    const base = git("rev-parse", "HEAD");
    git("switch", "-q", "-c", "work");
    save(entry(1, FIXED), entry(2));
    commit("a new entry");
    // trunk moves on with an entry of its own: compared with its tip, that entry would look removed here.
    git("switch", "-q", "trunk");
    save(entry(1, FIXED), entry(2, { title: "Another finding", graphifyKeys: [] }), entry(3));
    commit("trunk moves on");
    git("switch", "-q", "work");
    // The cited tests/x.test.ts does not exist: this check does not run or read the evidence.
    const ok = since("trunk");
    expect(ok).toMatchObject({ ok: true, updated: false });
    expect(ok.output).toContain(`since ${base.slice(0, 7)} (1 → 2 entries) are allowed. The evidence was not re-run`);

    save(entry(1), entry(2)); // an uncommitted hand edit: fixed → open
    const refused = since(base);
    expect(refused.ok).toBe(false);
    expect(refused.output).toContain("✗ GF-0001: fixed → open: a resolved entry changes only by a reopen");
    expect(refused.output).toContain("1 problem(s)");
  });

  it("fails when there is nothing to compare with, and without --check-evidence", () => {
    dir = mkdtempSync(join(tmpdir(), "nexora-since-"));
    git("init", "-q", "-b", "trunk");
    git("commit", "-q", "--allow-empty", "-m", "no ledger yet");
    save(entry(1));
    expect(() => since("missing")).toThrow(/--since missing: not a commit of this repository/);
    expect(() => since("--all")).toThrow(/ambiguous|not a commit of this repository/);
    expect(() => since("trunk")).toThrow(/--since trunk: cannot read the ledger there/);
    expect(() => run(["--since", "trunk", "--ledger", "ledger.json"], dir)).toThrow(/usage:/);
    expect(() => run(["--check-evidence", "--since", " ", "--ledger", "ledger.json"], dir)).toThrow(/usage:/);
  });

  it("CI checks the transitions since main in its own step", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toMatch(/^ {8}run: npm run check:ledger -- --since origin\/main$/m);
  });
});
