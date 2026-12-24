/**
 * Registry tooling of the Graphify findings ledger (Stage I Part I P25; design: docs/roadmap/stage-1/PART-I.md §4;
 * usage: docs/quality/GRAPHIFY-LEDGER.md). Pure functions; no gate file imports this module, so the merge gate does
 * not depend on it.
 *
 *  - recordRegistry: what `graphify:triage --update` adds after recordReview: a `pending` recurrence for a keyed
 *    re-post of a resolved finding, and `state: reopened` with a history item for a reopened entry;
 *  - checkTransitions: which changes between two versions of the ledger are allowed (`check:ledger --since`);
 *  - lookupFindings and ledgerMetrics: read-only reports. They never affect triage: matching stays by key or exact
 *    title in the same file (graphify-ledger.ts), and a lookup result is only a candidate to read.
 */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  LEDGER_STATUSES,
  POSSIBLE_MATCH_THRESHOLD,
  RECURRENCE_OUTCOMES,
  REOPEN_REASON,
  STATES_BY_STATUS,
  type Ledger,
  type LedgerEntry,
  type LedgerState,
  type LedgerStatus,
  type Review,
  normalizeTitle,
  parseLedger,
  reopenedEntries,
  titleSimilarity,
} from "./graphify-ledger.js";

type Recurrence = NonNullable<LedgerEntry["recurrences"]>[number];
type HistoryItem = NonNullable<LedgerEntry["history"]>[number];

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();
const isStatus = (label: string): label is LedgerStatus => (LEDGER_STATUSES as readonly string[]).includes(label);

/** Two spellings of one commit: the ledger accepts a SHA shortened to 7 or more characters. */
const sameCommit = (a: string, b: string): boolean => a.startsWith(b) || b.startsWith(a);

// ---------------------------------------------------------------------------------------------
// Recording (graphify:triage --update)

/**
 * Completes one recordReview call: `before` is the ledger it was given and `after` the one it returned, for the same
 * `review` and `seenAt`. Changes no status, and recording the same review again adds nothing.
 *
 * A recurrence is a finding with a Graphify key whose entry was resolved in `before`, on a commit that the entry's
 * `heads` did not hold. Two dates refine that when the entry has a `resolvedAt`: a review older than it is no
 * recurrence, and a review dated after it is one even on a commit already in `heads` (recorded first from keyless
 * review_status input). Findings without a key add none: the schema identifies a recurrence by key and commit.
 */
export function recordRegistry(before: Ledger, after: Ledger, review: Review, seenAt: string): Ledger {
  const reopened = new Set(reopenedEntries(before, after).map((e) => e.id));
  const priorById = new Map(before.entries.map((e) => [e.id, e]));
  const entries = after.entries.map((entry): LedgerEntry => {
    const prior = priorById.get(entry.id);
    if (!prior || prior.status === "open") return entry;
    const next: LedgerEntry = { ...entry };
    // recordReview gave the entry the key of every finding it matched, and a key belongs to one entry.
    for (const key of new Set(review.findings.flatMap((f) => (f.key && entry.graphifyKeys.includes(f.key) ? [f.key] : [])))) {
      if (!isRecurrence(prior, next, key, review, seenAt)) continue;
      next.recurrences = [...(next.recurrences ?? []), { key, commit: review.headSha, date: seenAt, outcome: "pending" }];
    }
    if (reopened.has(entry.id)) {
      const follows = entry.state === "duplicate"; // reopened with its canonical entry, and still its duplicate
      if (!follows) next.state = "reopened";
      const item: HistoryItem = {
        date: seenAt,
        from: prior.state === "duplicate" && !follows ? "duplicate" : prior.status,
        to: follows ? "open" : "reopened",
        reason: follows ? `reopened with ${entry.duplicateOf}, its canonical entry` : REOPEN_REASON,
      };
      next.history = [...(next.history ?? []), item];
    }
    return next;
  });
  return parseLedger({ ...after, entries });
}

function isRecurrence(prior: LedgerEntry, entry: LedgerEntry, key: string, review: Review, seenAt: string): boolean {
  if (entry.recurrences?.some((r) => r.key === key && sameCommit(r.commit, review.headSha))) return false;
  // The review's own date where the input carries one: an earlier --date must not hide a recurrence (GF-0079).
  if (prior.resolvedAt !== undefined && (review.seenAt ?? seenAt) < prior.resolvedAt) return false;
  if (!prior.heads.some((h) => sameCommit(h, review.headSha))) return true;
  // Only the review's own date counts here: --date or today's date would turn every replay into a recurrence.
  return prior.resolvedAt !== undefined && review.seenAt !== undefined && review.seenAt > prior.resolvedAt;
}

export interface PendingRecurrence {
  entry: LedgerEntry;
  recurrence: Recurrence;
}

/** Recurrences not classified yet, in ledger order. */
export function pendingRecurrences(ledger: Ledger): PendingRecurrence[] {
  return ledger.entries.flatMap((entry) =>
    (entry.recurrences ?? []).filter((r) => r.outcome === "pending").map((recurrence) => ({ entry, recurrence })),
  );
}

/** The part of the triage report that lists the recurrences still to classify; "" when there is none. */
export function renderPendingRecurrences(ledger: Ledger): string {
  const pending = pendingRecurrences(ledger);
  if (pending.length === 0) return "";
  return [
    "Recurrences to classify (outcome pending): re-run the entry's evidence on the commit, then set the outcome with a note.",
    "`regression`: the defect is back, so reopen the entry (status open, state reopened, a history item) and remove its resolvedAt;",
    "`stale`: the fix still holds; `not-actionable`: the dismissal or the accepted risk still stands.",
    ...pending.map(
      ({ entry, recurrence: r }) =>
        `- ${entry.id} (${entry.status}): commit ${r.commit.slice(0, 7)}, ${r.date}, key ${r.key.slice(0, 12)}… — ${oneLine(entry.title)}`,
    ),
    "",
  ].join("\n");
}

// ---------------------------------------------------------------------------------------------
// Transitions (check:ledger --since)

export interface TransitionProblem {
  id: string;
  problem: string;
}

/**
 * Where an entry stands for the transition rules. `stale` and `not-actionable` only refine a resolved status, so
 * they are not stages of their own; a duplicate is handled apart, because its status is its canonical entry's.
 */
type Stage = Exclude<LedgerState, "duplicate" | "stale" | "not-actionable"> | Exclude<LedgerStatus, "open">;
type Target = Stage | "duplicate";

/** Open work moves freely between these states, and from each to a resolution. */
const FROM_OPEN: readonly Target[] = ["investigating", "confirmed", "known-open", "fixed", "duplicate", "false-positive", "user-accepted"];

/** The changes allowed without a history item (PART-I.md §4 "Allowed transitions"). */
const ALLOWED: Record<Stage, readonly Target[]> = {
  new: FROM_OPEN,
  investigating: FROM_OPEN,
  confirmed: FROM_OPEN,
  "known-open": FROM_OPEN,
  reopened: FROM_OPEN,
  fixed: [],
  "false-positive": [],
  "user-accepted": [],
};
/** The changes a history item allows as well, from a resolved entry. */
const ALLOWED_WITH_HISTORY: readonly Target[] = ["reopened", "duplicate"];

const isResolved = (stage: Stage): stage is Exclude<LedgerStatus, "open"> => ALLOWED[stage].length === 0;

type Position =
  | { duplicate: false; stage: Stage }
  | { duplicate: true; /** undefined: whatever its canonical entry's is */ status: LedgerStatus | undefined };

function stageOf(label: Exclude<LedgerStatus | LedgerState, "duplicate" | "open">): Stage {
  if (label === "stale") return "fixed";
  if (label === "not-actionable") return "false-positive";
  return label;
}

function positionOf(entry: Pick<LedgerEntry, "status" | "state">): Position {
  if (entry.state === "duplicate") return { duplicate: true, status: entry.status };
  const stage = entry.state !== undefined ? stageOf(entry.state) : entry.status === "open" ? "new" : entry.status;
  return { duplicate: false, stage };
}

class RefusedTransition extends Error {}

/** Moves to `target` as a change that no history item records; throws RefusedTransition when it needs one or is not allowed. */
function moveSilently(at: Position, target: Target): Position {
  if (at.duplicate) {
    if (target === "duplicate") return at;
    throw new RefusedTransition(`duplicate → ${target} needs a history item duplicate → reopened (the link was refuted)`);
  }
  if (target === at.stage) return at;
  if (ALLOWED[at.stage].includes(target)) {
    return target === "duplicate" ? { duplicate: true, status: undefined } : { duplicate: false, stage: target };
  }
  if (isResolved(at.stage)) {
    throw new RefusedTransition(
      target === "duplicate"
        ? `${at.stage} → duplicate needs a history item`
        : `${at.stage} → ${target === "new" ? "open" : target}: a resolved entry changes only by a reopen, with state reopened and a history item ${at.stage} → reopened`,
    );
  }
  throw new RefusedTransition(`${at.stage} → ${target} is not an allowed transition (allowed: ${ALLOWED[at.stage].join(", ")})`);
}

/** Follows one appended history item. A change just before it that needs no item (open → fixed) may be missing. */
function followItem(at: Position, item: HistoryItem): Position {
  const { from, to } = item;
  const name = `history item ${from} → ${to}`;
  let here = at;
  if (here.duplicate) {
    if (from !== "duplicate" && here.status !== undefined && from !== here.status) {
      throw new RefusedTransition(`${name} does not start where the entry was (duplicate, ${here.status})`);
    }
  } else if (from === "open") {
    if (isResolved(here.stage)) throw new RefusedTransition(`${name} does not start where the entry was (${here.stage})`);
  } else {
    here = moveSilently(here, from === "duplicate" ? from : stageOf(from));
  }
  if (here.duplicate) {
    if (to === "duplicate") return here;
    if (to === "reopened" || (from === "duplicate" && to === "open")) return { duplicate: false, stage: "reopened" };
    if (isStatus(to)) return { duplicate: true, status: to };
    throw new RefusedTransition(`${name}: a duplicate follows its canonical entry's status, or leaves it as reopened`);
  }
  if (to === "open") return isResolved(here.stage) ? { duplicate: false, stage: "reopened" } : here;
  const target: Target = to === "duplicate" ? to : stageOf(to);
  if (isResolved(here.stage) && ALLOWED_WITH_HISTORY.includes(target)) {
    // The link keeps the status: a canonical entry with another one is followed with an item of its own.
    return target === "duplicate" ? { duplicate: true, status: here.stage } : { duplicate: false, stage: "reopened" };
  }
  return moveSilently(here, target);
}

/**
 * Replays the appended history `items` from `start` and passes the position they lead to on to `finish`; throws
 * RefusedTransition when the items or `finish` refuse. An open entry may become a duplicate without an item, so an
 * item open → <resolution> is also read as that duplicate following its canonical entry: `positions` holds every
 * reading that still stands, the plain one first. When none is accepted, the plain reading's refusal is thrown. A loop,
 * not a recursion, because a history has no maximum length (GF-0080).
 */
function replay(start: Position, items: readonly HistoryItem[], finish: (end: Position) => void): void {
  let positions: Position[] = [start];
  let plainStands = true;
  let refusal: RefusedTransition | undefined;
  /** The result of `step`, or undefined when it refuses; the first refusal of the plain reading is kept. */
  const attempt = <T>(plain: boolean, step: () => T): T | undefined => {
    try {
      return step();
    } catch (error) {
      if (!(error instanceof RefusedTransition)) throw error;
      if (plain) refusal ??= error;
      return undefined;
    }
  };
  for (const item of items) {
    const next = new Map<string, Position>();
    const add = (at: Position | undefined) => {
      if (at) next.set(JSON.stringify(at), at);
    };
    positions.forEach((at, index) => {
      const plain = plainStands && index === 0;
      const followed = attempt(plain, () => followItem(at, item));
      if (plain) plainStands = followed !== undefined;
      add(followed);
      if (!at.duplicate && !isResolved(at.stage) && item.from === "open" && item.to !== "open" && isStatus(item.to)) {
        add(attempt(false, () => followItem({ duplicate: true, status: "open" }, item)));
      }
    });
    positions = [...next.values()];
    if (positions.length === 0) break;
  }
  const accepted = positions.some((at, index) => attempt(plainStands && index === 0, () => (finish(at), true)));
  if (!accepted) throw refusal ?? new RefusedTransition("the history items lead nowhere");
}

/** An item that takes a resolved entry, or a duplicate, back to open work; open → open reopens nothing. */
const isReopen = ({ from, to }: HistoryItem): boolean =>
  (to === "reopened" || to === "open") && (from === "duplicate" || (from !== "open" && !(STATES_BY_STATUS.open as readonly string[]).includes(from)));

/** `stale` or `not-actionable`, the states that refine a resolved status. */
type Refinement = Extract<LedgerState, "stale" | "not-actionable">;
const isRefinement = (label: LedgerStatus | LedgerState | undefined): label is Refinement => label === "stale" || label === "not-actionable";
const refinementOf = (entry: LedgerEntry): Refinement | undefined => (isRefinement(entry.state) ? entry.state : undefined);

/**
 * The refinement that the appended history `items` lead to from `was`. "either": the entry was open or a duplicate, or
 * was reopened, and no later item sets or ends one, so its resolution may come with a refinement or without.
 */
function refinementAfter(was: LedgerEntry | undefined, items: readonly HistoryItem[]): Refinement | undefined | "either" {
  let refinement: Refinement | undefined | "either" = !was || was.status === "open" || was.state === "duplicate" ? "either" : refinementOf(was);
  for (const item of items) {
    if (isRefinement(item.to)) refinement = item.to;
    else if (isReopen(item)) refinement = "either";
    else if (isRefinement(item.from)) refinement = undefined;
  }
  return refinement;
}

/**
 * Checks every change from `base` to `head` against PART-I.md §4 and returns what it refuses ([] when all is
 * allowed). An entry that uses none of the optional fields needs none of them for an ordinary change: open → fixed,
 * new entries and appended heads pass. Both ledgers must already be valid (parseLedger).
 */
export function checkTransitions(base: Ledger, head: Ledger): TransitionProblem[] {
  const problems: TransitionProblem[] = [];
  const headById = new Map(head.entries.map((e) => [e.id, e]));
  const baseById = new Map(base.entries.map((e) => [e.id, e]));
  for (const was of base.entries) {
    const now = headById.get(was.id);
    if (!now) problems.push({ id: was.id, problem: "the entry was removed: resolve an entry, never delete it" });
    else problems.push(...lostRecords(was, now).map((problem) => ({ id: was.id, problem })));
  }
  for (const now of head.entries) {
    problems.push(...stateProblems(baseById.get(now.id), now).map((problem) => ({ id: now.id, problem })));
  }
  return problems;
}

/** What `now` no longer holds of the lists that only grow, and a lowered `blocking`. */
function lostRecords(was: LedgerEntry, now: LedgerEntry): string[] {
  const problems: string[] = [];
  const lost = (what: string, gone: string[]) => {
    if (gone.length > 0) problems.push(`${what} removed: ${gone.map((g) => (g.length > 20 ? `${g.slice(0, 12)}…` : g)).join(", ")}`);
  };
  lost("heads", was.heads.filter((h) => !now.heads.some((n) => n.startsWith(h))));
  lost("graphifyKeys", was.graphifyKeys.filter((k) => !now.graphifyKeys.includes(k)));
  if (was.blocking === true && now.blocking !== true) {
    problems.push(`blocking was lowered from true to ${now.blocking}: only the user dismisses a blocking finding (user-decision: evidence)`);
  }
  lost("externalIds", (was.externalIds ?? []).filter((id) => !now.externalIds?.includes(id)));
  const titles = new Set([now.title, ...now.aliases].map(normalizeTitle));
  const sharesKey = was.graphifyKeys.some((k) => now.graphifyKeys.includes(k));
  if (!sharesKey && ![was.title, ...was.aliases].some((t) => titles.has(normalizeTitle(t)))) {
    problems.push("the entry was replaced by another finding: it shares no Graphify key and no title or alias with the old one");
  }
  const before = was.history ?? [];
  if (!isDeepStrictEqual((now.history ?? []).slice(0, before.length), before)) problems.push("history is append-only: an earlier item was changed or removed");
  (was.recurrences ?? []).forEach((r, i) => {
    const current = now.recurrences?.[i];
    const classified = current !== undefined && r.outcome === "pending" && current.key === r.key && current.commit === r.commit && current.date === r.date;
    if (!classified && !isDeepStrictEqual(current, r)) {
      problems.push(`recurrences are append-only: item ${i + 1} was changed or removed (only a pending one may be classified)`);
    }
  });
  return problems;
}

/** The refused changes of status, state, link and recurrences; `was` is undefined for an entry that `base` does not hold. */
function stateProblems(was: LedgerEntry | undefined, now: LedgerEntry): string[] {
  const problems: string[] = [];
  const appended = (now.history ?? []).slice(was?.history?.length ?? 0);
  try {
    replay(was ? positionOf(was) : { duplicate: false, stage: "new" }, appended, (at) => {
      const end = positionOf(now);
      if (!end.duplicate) {
        moveSilently(at, end.stage);
        return;
      }
      const linked = moveSilently(at, "duplicate");
      if (linked.duplicate && linked.status !== undefined && linked.status !== now.status) {
        throw new RefusedTransition(`a duplicate's status changed from ${linked.status} to ${now.status}: it needs a history item ${linked.status} → ${now.status}`);
      }
      if (was?.duplicateOf !== undefined && was.duplicateOf !== now.duplicateOf && !appended.some((h) => h.to === "duplicate")) {
        throw new RefusedTransition(`duplicateOf changed from ${was.duplicateOf} to ${now.duplicateOf}: it needs a history item duplicate → duplicate`);
      }
    });
    // `stale` and `not-actionable` are no stages, so the replay does not see them appear on a resolved entry or
    // disappear from it. (A link to a canonical entry replaces them, and the replay checks that.)
    const [expected, after] = [refinementAfter(was, appended), refinementOf(now)];
    if (now.state !== "duplicate" && expected !== "either" && expected !== after) {
      throw new RefusedTransition(
        after ? `${now.status} → ${after} needs a history item` : `state ${expected} was removed: it needs a history item ${expected} → ${now.status}`,
      );
    }
  } catch (error) {
    if (!(error instanceof RefusedTransition)) throw error;
    problems.push(error.message);
  }
  (now.recurrences ?? []).forEach((r, i) => {
    const what = `recurrence ${i + 1} (commit ${r.commit.slice(0, 7)})`;
    // While the entry is open it is being worked on, and the merge gate refuses it anyway.
    if (r.outcome === "pending" && now.status !== "open") problems.push(`${what} is not classified: set its outcome (regression, stale or not-actionable) and a note`);
    const newlyRegression = r.outcome === "regression" && was?.recurrences?.[i]?.outcome !== "regression";
    // Open in the base when the finding was posted again, or open now: there was or is nothing to reopen.
    const wasOpen = was?.status === "open" && (now.status === "open" || was.recurrences?.[i] !== undefined);
    if (newlyRegression && !wasOpen && !appended.some((h) => isReopen(h) && h.date >= r.date)) {
      problems.push(`${what} is a regression, but the entry was not reopened on or after ${r.date}: set status open, state reopened and add a history item`);
    }
  });
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Lookup (ledger:lookup)

const normalizePath = (path: string): string => path.trim().replace(/\\/g, "/").replace(/^\.\//, "");
const normalizeSymbol = (symbol: string | null | undefined): string => (symbol ?? "").trim().replace(/\(\)$/, "");

/** Candidate identity of a finding: sha256 of its normalised path, symbol and title, 16 hex characters. Never stored. */
export function fingerprint(finding: { file: string; symbol?: string | null; title: string }): string {
  const identity = [normalizePath(finding.file), normalizeSymbol(finding.symbol), normalizeTitle(finding.title)];
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex").slice(0, 16);
}

export interface LookupQuery {
  /** An entry id or an external id. */
  id?: string | undefined;
  /** A Graphify key, or its first 8 or more characters. */
  key?: string | undefined;
  file?: string | undefined;
  symbol?: string | undefined;
  title?: string | undefined;
  /** Words that must all occur somewhere in the entry (id, external ids, title, aliases, file, symbol, resolution, notes, ...). */
  words?: string | undefined;
}

export type LookupBasis = "id" | "key" | "fingerprint" | "title" | "similar-title" | "words" | "symbol" | "file";

export interface LookupResult {
  entry: LedgerEntry;
  /** Why the entry is a candidate, strongest first. */
  bases: LookupBasis[];
  /** Highest title similarity (0..1), when a title was asked for. */
  similarity?: number;
  /** Entries linked to it: canonical, duplicates, relatedTo in either direction, same root cause group. */
  related: string[];
}

const WEIGHT: Record<LookupBasis, number> = { id: 1000, key: 1000, fingerprint: 400, title: 200, "similar-title": 100, words: 50, symbol: 20, file: 10 };
const MIN_KEY_PREFIX = 8;

/** Entries that may record the same or a related finding, in any file and any wording, best first. */
export function lookupFindings(ledger: Ledger, query: LookupQuery): LookupResult[] {
  const given = (value: string | undefined): string | undefined => (value?.trim() ? value.trim() : undefined);
  const [id, key, file, symbol, title, words] = [query.id, query.key, query.file, query.symbol, query.title, query.words].map(given);
  if (key !== undefined && !(key.length >= MIN_KEY_PREFIX && /^[0-9a-f]+$/.test(key))) {
    throw new Error(`a Graphify key is lowercase hex; give at least its first ${MIN_KEY_PREFIX} characters`);
  }
  // An empty normalised value would match entries without the field, or nothing at all, as if it had been searched.
  const searchable = (name: string, value: string | undefined, normalize: (value: string) => string): string | undefined => {
    const normalized = value === undefined ? undefined : normalize(value);
    if (normalized === "") throw new Error(`nothing to search for in the ${name} ${JSON.stringify(value)}`);
    return normalized;
  };
  const path = searchable("file", file, normalizePath);
  const wantedSymbol = searchable("symbol", symbol, normalizeSymbol);
  const wantedTitle = searchable("title", title, normalizeTitle);
  // Between two words "&&" and "||" only join them.
  const terms = searchable("words", words, (text) => normalizeTitle(text.replace(/&&|\|\|/g, " ")))?.split(" ") ?? [];
  const results = ledger.entries.flatMap((entry): (LookupResult & { score: number })[] => {
    const titles = [entry.title, ...entry.aliases];
    const similarity = title ? Math.max(...titles.map((t) => titleSimilarity(t, title))) : undefined;
    const entryPath = normalizePath(entry.file);
    const searched = () =>
      normalizeTitle([entry.id, ...(entry.externalIds ?? []), ...titles, entry.file, entry.symbol, entry.category, entry.rootCauseCategory, entry.rootCauseGroup, entry.resolution, entry.notes].filter(Boolean).join(" "));
    const holds: Record<LookupBasis, boolean> = {
      id: id !== undefined && [entry.id, ...(entry.externalIds ?? [])].some((known) => known.toLowerCase() === id.toLowerCase()),
      key: key !== undefined && entry.graphifyKeys.some((k) => k.startsWith(key)),
      fingerprint:
        path !== undefined && title !== undefined && titles.some((t) => fingerprint({ file: entry.file, symbol: entry.symbol, title: t }) === fingerprint({ file: path, symbol, title })),
      title: wantedTitle !== undefined && titles.some((t) => normalizeTitle(t) === wantedTitle),
      "similar-title": similarity !== undefined && similarity >= POSSIBLE_MATCH_THRESHOLD,
      words: terms.length > 0 && terms.every((term) => searched().includes(term)),
      symbol: wantedSymbol !== undefined && normalizeSymbol(entry.symbol) === wantedSymbol,
      file: path !== undefined && (entryPath === path || entryPath.endsWith(`/${path}`)),
    };
    const bases = (Object.keys(WEIGHT) as LookupBasis[]).filter((basis) => holds[basis]);
    if (bases.length === 0) return [];
    const score = bases.reduce((sum, basis) => sum + WEIGHT[basis], similarity ?? 0);
    return [{ entry, bases, ...(similarity !== undefined ? { similarity } : {}), related: relatedIds(ledger, entry), score }];
  });
  // Array.sort is stable, so equal scores keep the ledger's order.
  return results.sort((a, b) => b.score - a.score).map(({ score: _score, ...result }) => result);
}

function relatedIds(ledger: Ledger, entry: LedgerEntry): string[] {
  return ledger.entries
    .filter((e) => e.id !== entry.id)
    .filter(
      (e) =>
        entry.duplicateOf === e.id ||
        e.duplicateOf === entry.id ||
        (entry.duplicateOf !== undefined && e.duplicateOf === entry.duplicateOf) ||
        entry.relatedTo?.includes(e.id) ||
        e.relatedTo?.includes(entry.id) ||
        (entry.rootCauseGroup !== undefined && e.rootCauseGroup === entry.rootCauseGroup),
    )
    .map((e) => e.id);
}

/** How many evidence items of an entry the lookup prints (--json gives all of them). */
const EVIDENCE_SHOWN = 3;

export function renderLookup(results: readonly LookupResult[], limit = results.length): string {
  if (results.length === 0) return "No ledger entry matches: treat the finding as new.\n";
  const lines = ["Candidates only: read each before you call it the same defect; triage matches by key or exact title alone.", ""];
  for (const { entry: e, bases, similarity, related } of results.slice(0, limit)) {
    const why = bases.map((b) => (b === "similar-title" ? `similar title ${similarity!.toFixed(2)}` : b)).join(", ");
    lines.push(`${e.id} [${e.status}${e.state ? `, ${e.state}` : ""}] ${oneLine(e.title)}`);
    lines.push(`  matched by: ${why}`);
    lines.push(`  where: ${e.file}${e.symbol ? ` (${oneLine(e.symbol)})` : ""}; reported on ${e.heads.length} commit(s), ${e.firstSeenAt} to ${e.lastSeenAt}`);
    if (e.duplicateOf) lines.push(`  duplicate of: ${e.duplicateOf}`);
    if (related.length > 0) lines.push(`  related: ${related.join(", ")}`);
    if (e.resolution) lines.push(`  resolution: ${oneLine(e.resolution)}`);
    for (const evidence of e.evidence.slice(0, EVIDENCE_SHOWN)) lines.push(`  evidence: ${oneLine(evidence)}`);
    if (e.evidence.length > EVIDENCE_SHOWN) lines.push(`  evidence: ${e.evidence.length - EVIDENCE_SHOWN} more in the ledger`);
    for (const r of e.recurrences ?? []) lines.push(`  recurrence: ${r.date}, commit ${r.commit.slice(0, 7)}, ${r.outcome}${r.note ? ` — ${oneLine(r.note)}` : ""}`);
    for (const h of e.history ?? []) lines.push(`  history: ${h.date}, ${h.from} → ${h.to} — ${oneLine(h.reason)}`);
    lines.push("");
  }
  if (results.length > limit) lines.push(`${results.length - limit} more not shown (--limit).`, "");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Metrics (ledger:metrics)

export interface LedgerMetrics {
  entries: number;
  /**
   * Counts by value; "unset" counts the entries without the optional field, except that an absent origin counts as
   * `graphify` and an open entry without a state as `new`.
   */
  byStatus: Record<string, number>;
  byState: Record<string, number>;
  byOrigin: Record<string, number>;
  bySeverity: Record<string, number>;
  bySeverityLevel: Record<string, number>;
  byRootCauseCategory: Record<string, number>;
  byBlocking: Record<string, number>;
  byFile: Record<string, number>;
  /** Root cause groups with more than one entry. */
  rootCauseGroups: Record<string, string[]>;
  open: string[];
  duplicates: string[];
  /** Entries reported on more than one commit. */
  reportedAgain: number;
  recurrences: { total: number; byOutcome: Record<string, number>; pending: string[] };
  /** Entries whose history holds a reopen. */
  reopened: string[];
  /** Days from firstSeenAt to resolvedAt, over the resolved entries that have resolvedAt. */
  daysToResolve: { measured: number; median: number | null; max: number | null };
}

export function ledgerMetrics(ledger: Ledger): LedgerMetrics {
  const { entries } = ledger;
  const ids = (list: readonly LedgerEntry[]) => list.map((e) => e.id);
  const count = (value: (e: LedgerEntry) => string): Record<string, number> => {
    const counts = new Map<string, number>();
    for (const e of entries) {
      const key = value(e);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  };
  const groups = new Map<string, string[]>();
  for (const e of entries) if (e.rootCauseGroup) groups.set(e.rootCauseGroup, [...(groups.get(e.rootCauseGroup) ?? []), e.id]);
  const recurrences = entries.flatMap((e) => e.recurrences ?? []);
  const days = entries
    .flatMap((e) => (e.status !== "open" && e.resolvedAt ? [(Date.parse(e.resolvedAt) - Date.parse(e.firstSeenAt)) / 86_400_000] : []))
    .sort((a, b) => a - b);
  const middle = Math.floor(days.length / 2);
  const median = days.length === 0 ? null : days.length % 2 === 1 ? days[middle]! : (days[middle - 1]! + days[middle]!) / 2;
  return {
    entries: entries.length,
    byStatus: count((e) => e.status),
    byState: count((e) => e.state ?? (e.status === "open" ? "new" : "unset")),
    byOrigin: count((e) => e.origin ?? "graphify"),
    bySeverity: count((e) => e.severity),
    bySeverityLevel: count((e) => e.severityLevel ?? "unset"),
    byRootCauseCategory: count((e) => e.rootCauseCategory ?? "unset"),
    byBlocking: count((e) => String(e.blocking)),
    byFile: count((e) => normalizePath(e.file)),
    rootCauseGroups: Object.fromEntries([...groups].filter(([, members]) => members.length > 1)),
    open: ids(entries.filter((e) => e.status === "open")),
    duplicates: ids(entries.filter((e) => e.state === "duplicate")),
    reportedAgain: entries.filter((e) => e.heads.length > 1).length,
    recurrences: {
      total: recurrences.length,
      byOutcome: Object.fromEntries(RECURRENCE_OUTCOMES.map((o) => [o, recurrences.filter((r) => r.outcome === o).length])),
      pending: [...new Set(pendingRecurrences(ledger).map((p) => p.entry.id))],
    },
    reopened: ids(entries.filter((e) => e.history?.some(isReopen))),
    daysToResolve: { measured: days.length, median, max: days.at(-1) ?? null },
  };
}

/** How many files the metrics report lists. */
const FILES_SHOWN = 10;

export function renderMetrics(metrics: LedgerMetrics): string {
  const counts = (record: Record<string, number>, shown = Infinity) => {
    const all = Object.entries(record);
    const more = all.length > shown ? `, and ${all.length - shown} more` : "";
    return all.length === 0 ? "none" : all.slice(0, shown).map(([k, n]) => `${oneLine(k)} ${n}`).join(", ") + more;
  };
  const list = (ids: readonly string[]) => (ids.length === 0 ? "none" : `${ids.length} (${ids.join(", ")})`);
  const { recurrences: r, daysToResolve: d } = metrics;
  return [
    `Ledger entries: ${metrics.entries}`,
    `Status: ${counts(metrics.byStatus)}`,
    `State: ${counts(metrics.byState)}`,
    `Open: ${list(metrics.open)}`,
    `Origin: ${counts(metrics.byOrigin)}`,
    `Severity as reported: ${counts(metrics.bySeverity)}`,
    `Severity level: ${counts(metrics.bySeverityLevel)}`,
    `Blocking: ${counts(metrics.byBlocking)}`,
    `Root cause category: ${counts(metrics.byRootCauseCategory)}`,
    `Root cause groups with several entries: ${Object.entries(metrics.rootCauseGroups).map(([g, m]) => `${oneLine(g)} (${m.join(", ")})`).join("; ") || "none"}`,
    `Duplicates: ${list(metrics.duplicates)}`,
    `Reported on more than one commit: ${metrics.reportedAgain}`,
    `Recurrences: ${r.total}${r.total > 0 ? ` (${counts(r.byOutcome)})` : ""}; to classify: ${list(r.pending)}`,
    `Reopened at least once: ${list(metrics.reopened)}`,
    `Days from first report to resolution: ${d.measured === 0 ? "not measured (no entry has resolvedAt)" : `median ${d.median}, max ${d.max} (${d.measured} entries with resolvedAt)`}`,
    `Files: ${counts(metrics.byFile, FILES_SHOWN)}`,
    "",
  ].join("\n");
}
