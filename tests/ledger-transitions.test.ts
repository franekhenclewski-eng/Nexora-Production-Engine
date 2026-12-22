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
  it("the repository's ledger passes against itself and against an empty ledger", () => {
    const ledger = parseLedger(JSON.parse(readFileSync(join(ROOT, DEFAULT_LEDGER), "utf8")));
    expect(checkTransitions(ledger, ledger)).toEqual([]);
    expect(checkTransitions(ledgerOf(), ledger)).toEqual([]);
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

  it("adding a state that refines the status, a category or a relation to a resolved entry passes", () => {
    expect(change(FIXED, { ...FIXED, state: "stale", rootCauseCategory: "functional" })).toEqual([]);
    expect(change(REFUTED, { ...REFUTED, state: "not-actionable", severityLevel: "low" })).toEqual([]);
  });
});

describe("Part I P25 checkTransitions: the transitions of PART-I.md §4", () => {
  const state = (s: string) => ({ status: "open", state: s });

  it.each([
    ["new", state("new"), [state("investigating"), state("confirmed"), state("known-open"), REFUTED, ACCEPTED]],
    ["investigating", state("investigating"), [state("confirmed"), state("known-open"), FIXED, REFUTED, ACCEPTED]],
    ["confirmed", state("confirmed"), [state("known-open"), FIXED, REFUTED, ACCEPTED]],
    ["known-open", state("known-open"), [FIXED, REFUTED, ACCEPTED]],
    ["reopened", state("reopened"), [state("investigating"), state("confirmed"), state("known-open"), FIXED, REFUTED, ACCEPTED]],
  ])("from %s, each allowed step passes without a history item", (_name, was, allowed) => {
    for (const now of allowed) expect(change(was, now), JSON.stringify(now)).toEqual([]);
  });

  it("refuses steps §4 does not allow", () => {
    expect(change(state("new"), FIXED)).toEqual([expect.stringContaining("new → fixed is not an allowed transition")]);
    expect(change(state("confirmed"), OPEN)).toEqual([expect.stringContaining("confirmed → new is not an allowed transition")]);
    expect(change(OPEN, state("reopened"))).toEqual([expect.stringContaining("new → reopened is not an allowed transition")]);
  });

  it("history items carry an entry over several steps made since the base, and each step must be allowed", () => {
    expect(change(state("new"), { ...FIXED, history: [step("new", "confirmed"), step("confirmed", "fixed")] })).toEqual([]);
    expect(change(state("new"), { ...FIXED, history: [step("new", "confirmed")] })).toEqual([]);
    expect(change(state("new"), { ...FIXED, history: [step("new", "fixed")] })).toEqual([expect.stringContaining("new → fixed is not an allowed transition")]);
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
