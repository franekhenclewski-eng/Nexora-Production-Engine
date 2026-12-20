/**
 * Graphify findings ledger (NEXORA-OP-1 §11, docs/quality/GRAPHIFY-LEDGER.md).
 *
 * A persistent history of every Graphify review finding seen on this repository's pull requests.
 * It lets a recurring finding that was already fixed (with evidence) or refuted (with a technical
 * justification) be recognised as *known* instead of being re-investigated on every review, while
 * every genuinely new finding is still surfaced.
 *
 * Matching is deliberately conservative: when in doubt a finding is classified as NEW, never as
 * known. A false "new" costs one investigation; a false "known" could hide a real defect.
 */
import { z } from "zod";

export const LEDGER_STATUSES = ["open", "fixed", "false-positive", "user-accepted"] as const;
export type LedgerStatus = (typeof LEDGER_STATUSES)[number];

/** Evidence kinds. `test:` and `doc:` paths are checked to exist by the ledger test. */
export const EVIDENCE_PATTERN = /^(commit:[0-9a-f]{7,64}|test:\S.*|doc:\S.*|pr-comment:\S+|ci-run:\d+|user-decision:\S.*)$/;

const text = z.string().trim().min(1);
const headSha = z.string().regex(/^[0-9a-f]{7,64}$/, "head SHA must be 7-64 lowercase hex characters");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");
/** Graphify's own stable finding key, from `<!-- graphify-finding:v1 key=... -->` in its PR comments. */
const graphifyKey = z.string().regex(/^[0-9a-f]{16,128}$/, "Graphify key must be lowercase hex");

/** Login of the Graphify GitHub App that posts inline findings. */
export const GRAPHIFY_BOT = "graphify-labs[bot]";

export const LedgerEntrySchema = z
  .strictObject({
    id: z.string().regex(/^GF-\d{4,}$/, "id must look like GF-0001"),
    title: text,
    aliases: z.array(text).default([]),
    /** Graphify's stable keys for this finding (one finding may be re-keyed by Graphify over time). */
    graphifyKeys: z.array(graphifyKey).default([]),
    /** Where Graphify reported it (PR comment URLs). */
    sources: z.array(text).default([]),
    file: text,
    symbol: text.nullable(),
    category: text,
    severity: text,
    status: z.enum(LEDGER_STATUSES),
    heads: z.array(headSha).min(1),
    firstSeenAt: isoDate,
    lastSeenAt: isoDate,
    resolution: text.optional(),
    evidence: z.array(z.string().regex(EVIDENCE_PATTERN, "unknown evidence kind")).default([]),
    notes: text.optional(),
  })
  .superRefine((entry, ctx) => {
    if (entry.status !== "open") {
      if (!entry.resolution) ctx.addIssue({ code: "custom", message: `${entry.id}: status ${entry.status} needs a resolution` });
      if (entry.evidence.length === 0) ctx.addIssue({ code: "custom", message: `${entry.id}: status ${entry.status} needs evidence` });
    }
    if (entry.status === "user-accepted" && !entry.evidence.some((e) => e.startsWith("user-decision:"))) {
      ctx.addIssue({ code: "custom", message: `${entry.id}: user-accepted needs user-decision: evidence (only the user accepts a risk)` });
    }
    if (new Set(entry.heads).size !== entry.heads.length) {
      ctx.addIssue({ code: "custom", message: `${entry.id}: duplicate head SHA` });
    }
    if (entry.lastSeenAt < entry.firstSeenAt) {
      ctx.addIssue({ code: "custom", message: `${entry.id}: lastSeenAt is before firstSeenAt` });
    }
  });

export const LedgerSchema = z
  .strictObject({
    version: z.literal(1),
    repository: text,
    entries: z.array(LedgerEntrySchema),
  })
  .superRefine((ledger, ctx) => {
    const ids = new Set<string>();
    for (const entry of ledger.entries) {
      if (ids.has(entry.id)) ctx.addIssue({ code: "custom", message: `duplicate ledger id ${entry.id}` });
      ids.add(entry.id);
    }
  });

export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;
export type Ledger = z.infer<typeof LedgerSchema>;

/** One finding as Graphify reports it (extra keys are ignored). */
export const ReviewFindingSchema = z.object({
  title: text,
  file: text,
  line: z.number().int().nullable().optional(),
  symbol: z.string().nullable().optional(),
  category: text.optional(),
  severity: text.optional(),
  note: z.string().optional(),
  key: graphifyKey.optional(),
  url: z.string().optional(),
});
export type ReviewFinding = z.infer<typeof ReviewFindingSchema>;

/** Accepted input: the `review_status` tool output, or a plain `{ head_sha, findings }` object. */
const ReviewStatusInput = z.object({
  review: z.object({
    head_sha: headSha,
    findings_total: z.number().int().nonnegative().optional(),
    blocking_count: z.number().int().nonnegative().optional(),
    top_findings: z.array(ReviewFindingSchema),
  }),
});
const PlainReviewInput = z.object({
  head_sha: headSha,
  findings_total: z.number().int().nonnegative().optional(),
  blocking_count: z.number().int().nonnegative().optional(),
  findings: z.array(ReviewFindingSchema),
});

export interface Review {
  headSha: string;
  findings: ReviewFinding[];
  /** Total findings Graphify reported; may exceed `findings.length` when only top findings are exposed. */
  findingsTotal: number;
  blockingCount: number;
}

export function parseReview(input: unknown): Review {
  const status = ReviewStatusInput.safeParse(input);
  if (status.success) {
    const r = status.data.review;
    return {
      headSha: r.head_sha,
      findings: r.top_findings,
      findingsTotal: Math.max(r.findings_total ?? r.top_findings.length, r.top_findings.length),
      blockingCount: r.blocking_count ?? 0,
    };
  }
  const plain = PlainReviewInput.safeParse(input);
  if (plain.success) {
    const r = plain.data;
    return {
      headSha: r.head_sha,
      findings: r.findings,
      findingsTotal: Math.max(r.findings_total ?? r.findings.length, r.findings.length),
      blockingCount: r.blocking_count ?? 0,
    };
  }
  throw new Error(`unrecognised Graphify review input: ${plain.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
}

/** One GitHub pull-request review comment (`gh api repos/{o}/{r}/pulls/{n}/comments`); extra keys ignored. */
const PrCommentInput = z.object({
  user: z.object({ login: z.string() }).nullable(),
  body: z.string(),
  path: z.string(),
  original_commit_id: headSha,
  line: z.number().int().nullable().optional(),
  original_line: z.number().int().nullable().optional(),
  html_url: z.string().optional(),
  created_at: z.string(),
});

const FINDING_MARKER = /<!--\s*graphify-finding:v1\s+key=([0-9a-f]+)/;

/** Findings Graphify posted as inline PR comments, one review per reviewed commit, oldest first. */
function reviewsFromPrComments(comments: z.infer<typeof PrCommentInput>[]): Review[] {
  const byHead = new Map<string, { first: string; findings: ReviewFinding[] }>();
  for (const c of comments) {
    if (c.user?.login !== GRAPHIFY_BOT) continue;
    const key = FINDING_MARKER.exec(c.body)?.[1];
    if (!key) continue;
    const header = /^\*\*([A-Za-z]+)\*\*\s*·\s*(.+)$/m.exec(c.body);
    const title = /^\*\*Finding:\*\*\s*(.+)$/m.exec(c.body)?.[1]?.trim() ?? header?.[2]?.trim();
    if (!title) continue;
    const finding: ReviewFinding = {
      title,
      file: c.path,
      line: c.original_line ?? c.line ?? null,
      symbol: null,
      category: "unknown",
      severity: header?.[1]?.toLowerCase() ?? "unknown",
      key: graphifyKey.parse(key),
      ...(c.html_url ? { url: c.html_url } : {}),
    };
    const group = byHead.get(c.original_commit_id) ?? { first: c.created_at, findings: [] };
    if (c.created_at < group.first) group.first = c.created_at;
    group.findings.push(finding);
    byHead.set(c.original_commit_id, group);
  }
  return [...byHead.entries()]
    .sort((a, b) => a[1].first.localeCompare(b[1].first))
    .map(([headSha, g]) => ({ headSha, findings: g.findings, findingsTotal: g.findings.length, blockingCount: 0 }));
}

/**
 * Every review in the input, oldest first: one for `review_status` output or `{ head_sha, findings }`,
 * one per reviewed commit for a GitHub PR review-comment list.
 */
export function parseReviews(input: unknown): Review[] {
  if (Array.isArray(input)) {
    const comments = z.array(PrCommentInput).safeParse(input);
    if (!comments.success) {
      throw new Error(`unrecognised PR comment list: ${comments.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    }
    return reviewsFromPrComments(comments.data);
  }
  return [parseReview(input)];
}

export function parseLedger(input: unknown): Ledger {
  return LedgerSchema.parse(input);
}

// ---------------------------------------------------------------------------------------------
// Matching

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "are", "was", "when", "even", "its", "from", "not",
  "but", "into", "than", "then", "a", "an", "of", "or", "is", "in", "on", "as", "by", "to", "it", "be",
]);

function normalizePath(path: string): string {
  return path.trim().replace(/^\.\//, "").replace(/\\/g, "/");
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function tokens(title: string): Set<string> {
  return new Set(normalizeTitle(title).split(" ").filter((t) => t.length >= 2 && !STOPWORDS.has(t)));
}

/** Jaccard similarity of the significant words of two titles, 0..1. */
export function titleSimilarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/** Minimum title similarity when file, category and symbol agree. */
export const SAME_SYMBOL_THRESHOLD = 0.4;
/** Minimum title similarity when only file and category agree (symbol renamed or missing). */
export const OTHER_SYMBOL_THRESHOLD = 0.6;

function symbolOf(value: string | null | undefined): string | null {
  const s = value?.trim();
  return s ? s : null;
}

export interface Match {
  entry: LedgerEntry;
  similarity: number;
}

/** Find the ledger entry that records `finding`, or undefined when it is new. */
function categoriesCompatible(a: string, b: string): boolean {
  return a === b || a === "unknown" || b === "unknown";
}

export function matchFinding(ledger: Ledger, finding: ReviewFinding, exclude: ReadonlySet<string> = new Set()): Match | undefined {
  // Graphify's own key is authoritative when it has been recorded.
  if (finding.key) {
    const keyed = ledger.entries.find((e) => !exclude.has(e.id) && e.graphifyKeys.includes(finding.key!));
    if (keyed) return { entry: keyed, similarity: 1 };
  }
  const file = normalizePath(finding.file);
  const category = finding.category ?? "unknown";
  const symbol = symbolOf(finding.symbol);
  const exactTitle = normalizeTitle(finding.title);
  let best: Match | undefined;
  for (const entry of ledger.entries) {
    if (exclude.has(entry.id)) continue;
    if (normalizePath(entry.file) !== file || !categoriesCompatible(entry.category, category)) continue;
    const titles = [entry.title, ...entry.aliases];
    if (titles.some((t) => normalizeTitle(t) === exactTitle)) return { entry, similarity: 1 };
    const similarity = Math.max(...titles.map((t) => titleSimilarity(t, finding.title)));
    const threshold = symbolOf(entry.symbol) === symbol ? SAME_SYMBOL_THRESHOLD : OTHER_SYMBOL_THRESHOLD;
    if (similarity >= threshold && (!best || similarity > best.similarity)) best = { entry, similarity };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Triage

export type TriageKind = "new" | "known-open" | "recurring-resolved";

export interface TriagedFinding {
  finding: ReviewFinding;
  kind: TriageKind;
  match?: Match;
}

export interface Triage {
  review: Review;
  findings: TriagedFinding[];
  /** Open ledger entries not among the visible findings of this review (candidates to re-check). */
  openNotSeen: LedgerEntry[];
  /** True when Graphify reported more findings than it exposed, so absence proves nothing. */
  partialCoverage: boolean;
}

export function triage(ledger: Ledger, review: Review): Triage {
  const matchedIds = new Set<string>();
  const findings = review.findings.map((finding): TriagedFinding => {
    const match = matchFinding(ledger, finding);
    if (!match) return { finding, kind: "new" };
    matchedIds.add(match.entry.id);
    return { finding, kind: match.entry.status === "open" ? "known-open" : "recurring-resolved", match };
  });
  return {
    review,
    findings,
    openNotSeen: ledger.entries.filter((e) => e.status === "open" && !matchedIds.has(e.id)),
    partialCoverage: review.findingsTotal > review.findings.length,
  };
}

function nextId(entries: LedgerEntry[]): string {
  const max = entries.reduce((m, e) => Math.max(m, Number(e.id.slice(3))), 0);
  return `GF-${String(max + 1).padStart(4, "0")}`;
}

/**
 * Record a review in the ledger: new findings become `open` entries; known findings get the head
 * SHA, the date and any new title wording (as an alias). Pure and idempotent per head SHA.
 * Statuses are never changed here — resolving a finding needs evidence and is done by hand.
 */
export function recordReview(ledger: Ledger, review: Review, seenAt: string): Ledger {
  isoDate.parse(seenAt);
  const entries = ledger.entries.map((e) => ({
    ...e,
    aliases: [...e.aliases],
    graphifyKeys: [...e.graphifyKeys],
    sources: [...e.sources],
    heads: [...e.heads],
    evidence: [...e.evidence],
  }));
  const working: Ledger = { ...ledger, entries };
  // Findings of one review are distinct by definition: never merge one into an entry created for another.
  const createdNow = new Set<string>();
  for (const finding of review.findings) {
    const match = matchFinding(working, finding, createdNow);
    if (!match) {
      const id = nextId(entries);
      createdNow.add(id);
      entries.push({
        id,
        title: finding.title.trim(),
        aliases: [],
        graphifyKeys: finding.key ? [finding.key] : [],
        sources: finding.url ? [finding.url] : [],
        file: normalizePath(finding.file),
        symbol: symbolOf(finding.symbol),
        category: finding.category ?? "unknown",
        severity: finding.severity ?? "unknown",
        status: "open",
        heads: [review.headSha],
        firstSeenAt: seenAt,
        lastSeenAt: seenAt,
        evidence: [],
      });
      continue;
    }
    const entry = match.entry;
    if (!entry.heads.includes(review.headSha)) {
      entry.heads.push(review.headSha);
      if (seenAt > entry.lastSeenAt) entry.lastSeenAt = seenAt;
    }
    if (finding.key && !entry.graphifyKeys.includes(finding.key)) entry.graphifyKeys.push(finding.key);
    if (finding.url && !entry.sources.includes(finding.url)) entry.sources.push(finding.url);
    if (entry.category === "unknown" && finding.category && finding.category !== "unknown") entry.category = finding.category;
    const wording = finding.title.trim();
    const known = [entry.title, ...entry.aliases].map(normalizeTitle);
    if (!known.includes(normalizeTitle(wording))) entry.aliases.push(wording);
  }
  return LedgerSchema.parse(working);
}

// ---------------------------------------------------------------------------------------------
// Report

const ACTION: Record<TriageKind, string> = {
  new: "investigate: fix with a regression test, or record as false-positive with a technical justification",
  "known-open": "still open: continue the fix recorded in the ledger",
  "recurring-resolved":
    "known recurring: re-verify the recorded evidence (run the listed tests); do not rework if it holds, reopen if it fails",
};

export function renderTriage(result: Triage): string {
  const { review } = result;
  const lines = [
    `# Graphify triage — head ${review.headSha.slice(0, 7)}`,
    "",
    `Visible findings: ${review.findings.length} of ${review.findingsTotal}` +
      (result.partialCoverage ? " (partial: Graphify exposed only its top findings)" : "") +
      ` · blocking: ${review.blockingCount}`,
    "",
  ];
  const counts = { new: 0, "known-open": 0, "recurring-resolved": 0 };
  for (const t of result.findings) counts[t.kind]++;
  lines.push(`New: ${counts.new} · known open: ${counts["known-open"]} · known recurring (resolved): ${counts["recurring-resolved"]}`, "");
  if (result.findings.length > 0) {
    lines.push("| Kind | Ledger | Status | File | Title | Action |", "| --- | --- | --- | --- | --- | --- |");
    for (const t of result.findings) {
      const e = t.match?.entry;
      const cell = (s: string) => s.replace(/\|/g, "\\|");
      lines.push(
        `| ${t.kind} | ${e ? `${e.id} (${e.heads.length}×)` : "—"} | ${e?.status ?? "—"} | ${cell(t.finding.file)} | ${cell(t.finding.title)} | ${ACTION[t.kind]} |`,
      );
    }
    lines.push("");
  }
  const resolvedEvidence = result.findings.filter((t) => t.kind === "recurring-resolved" && t.match);
  if (resolvedEvidence.length > 0) {
    lines.push("Evidence to re-verify:");
    for (const t of resolvedEvidence) {
      const e = t.match!.entry;
      lines.push(`- ${e.id} (${e.status}): ${e.resolution ?? ""} — ${e.evidence.join(", ")}`);
    }
    lines.push("");
  }
  if (result.openNotSeen.length > 0) {
    lines.push(
      result.partialCoverage
        ? "Open ledger entries not among the visible findings (absence proves nothing — coverage is partial):"
        : "Open ledger entries not reported in this review (re-check; mark fixed only with evidence):",
    );
    for (const e of result.openNotSeen) lines.push(`- ${e.id}: ${e.file} — ${e.title}`);
    lines.push("");
  }
  if (review.blockingCount > 0) {
    lines.push("Graphify reports blocking findings: they block until fixed or the user decides (NEXORA-OP-1 §11).", "");
  }
  return lines.join("\n");
}
