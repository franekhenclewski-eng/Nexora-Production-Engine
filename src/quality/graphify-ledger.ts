/**
 * Graphify findings ledger (NEXORA-OP-1 §11, docs/quality/GRAPHIFY-LEDGER.md).
 *
 * A persistent history of every Graphify review finding seen on this repository's pull requests.
 * It lets a recurring finding that was already fixed (with evidence) or refuted (with a technical
 * justification) be recognised as *known* instead of being re-investigated on every review, while
 * every genuinely new finding is still surfaced.
 *
 * A finding counts as known ONLY by Graphify's own stable key or by an exact (normalised) title of
 * the same file. A merely similar title is reported as `possible-match` and treated as new: titles
 * that differ by one word ("not", ">=" vs ">") can describe opposite defects, and a false "known"
 * could hide a real one. A false "new" costs one investigation.
 */
import { z } from "zod";

export const LEDGER_STATUSES = ["open", "fixed", "false-positive", "user-accepted"] as const;
export type LedgerStatus = (typeof LEDGER_STATUSES)[number];

// Optional fields of Stage I Part I, schema Phase A (docs/roadmap/stage-1/PART-I.md §4; meaning and rollout:
// docs/quality/GRAPHIFY-LEDGER.md "Optional fields" and "Extending the schema"). All `.optional()`, never
// `.default()`: main's strict schema judges a PR's ledger, so parsing must add no key.

/**
 * Refines `status`, which stays authoritative. An open entry without a state is new, or one that recordReview
 * reopened: reopen() gives no state to an entry that had none (P25 adds `reopened` after it).
 */
export const LEDGER_STATES = ["new", "investigating", "confirmed", "known-open", "reopened", "duplicate", "not-actionable", "stale"] as const;
export type LedgerState = (typeof LEDGER_STATES)[number];

/** The states each status may carry (PART-I.md §4 "State mapping"). A duplicate has its canonical entry's status. */
export const STATES_BY_STATUS: Record<LedgerStatus, readonly LedgerState[]> = {
  open: ["new", "investigating", "confirmed", "known-open", "reopened", "duplicate"],
  fixed: ["stale", "duplicate"],
  "false-positive": ["not-actionable", "duplicate"],
  "user-accepted": ["duplicate"],
};

/** What detected the finding (absent: Graphify). `ci`: CI or a local check (tests, lint, types, policy). */
export const LEDGER_ORIGINS = ["graphify", "agent-review", "pr-review", "ci", "codeql", "dependabot", "npm-audit", "runtime", "user-report"] as const;

export const SEVERITY_LEVELS = ["critical", "high", "medium", "low", "info"] as const;

export const ROOT_CAUSE_CATEGORIES = [
  "functional",
  "architectural",
  "integration",
  "data-contract",
  "type-or-schema",
  "dependency",
  "security",
  "performance",
  "reliability",
  "configuration",
  "documentation",
  "test-infrastructure",
  "tooling-or-ci",
  "policy-violation",
  "permission-guard-bypass",
] as const;

/**
 * Outcome of a re-post of a resolved finding: `pending` until it is classified; `regression`: the defect is
 * back; otherwise a false alarm: `stale` (the fix still holds on that commit) or `not-actionable` (the
 * dismissal, or the risk the user accepted, still stands).
 */
export const RECURRENCE_OUTCOMES = ["pending", "regression", "stale", "not-actionable"] as const;

/**
 * Evidence kinds:
 *  - `test:<path under tests/> › <text>` — <text> (at least 12 characters) must be part of the full name of
 *    a test in that file, and EVERY test whose full name contains it must pass (checked by
 *    `npm run check:ledger`, which runs those tests; graphify-evidence.ts);
 *  - `doc:<path> › <text>` — the file must contain <text>;
 *  - `commit:<sha>` — must be a commit of this repository (checked when history is available);
 *  - `pr-comment:<https://github.com/...>`, `ci-run:<id>`, `user-decision:<where/when>`.
 */
export const EVIDENCE_PATTERN =
  /^(commit:[0-9a-f]{7,64}|test:tests\/\S+( › .+)?|doc:\S+( › .+)?|pr-comment:https:\/\/github\.com\/\S+|ci-run:\d+|user-decision:\S.*)$/;

const text = z.string().trim().min(1);
const headSha = z.string().regex(/^[0-9a-f]{7,64}$/, "head SHA must be 7-64 lowercase hex characters");
const commitSha = z.string().regex(/^[0-9a-f]{7,64}$/, "commit SHA must be 7-64 lowercase hex characters");
const entryId = z.string().regex(/^GF-\d{4,}$/, "id must look like GF-0001");
/** A real calendar date, YYYY-MM-DD. */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "not a real calendar date");
/** Graphify's own stable finding key, from `<!-- graphify-finding:v1 key=... -->` in its PR comments. */
const graphifyKey = z.string().regex(/^[0-9a-f]{16,128}$/, "Graphify key must be lowercase hex");

/** Login of the Graphify GitHub App that posts inline findings. */
export const GRAPHIFY_BOT = "graphify-labs[bot]";

/** Minimum length of the technical justification of a false positive. */
export const MIN_FALSE_POSITIVE_JUSTIFICATION = 40;

const RecurrenceSchema = z
  .strictObject({
    /** The Graphify key of the re-posted finding, and the commit it was posted on. */
    key: graphifyKey,
    commit: commitSha,
    date: isoDate,
    outcome: z.enum(RECURRENCE_OUTCOMES),
    /** Why the outcome was given, with its evidence; required once the recurrence is classified. */
    note: text.optional(),
  })
  .superRefine((recurrence, ctx) => {
    if (recurrence.outcome !== "pending" && recurrence.note === undefined) {
      ctx.addIssue({ code: "custom", message: `recurrence outcome ${recurrence.outcome} needs a note` });
    }
  });

/** Statuses and states share no value, so one value says which of the two changed. */
const statusOrState = z.enum([...LEDGER_STATUSES, ...LEDGER_STATES]);
const HistoryItemSchema = z.strictObject({ date: isoDate, from: statusOrState, to: statusOrState, reason: text });

export const LedgerEntrySchema = z
  .strictObject({
    id: entryId,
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
    /**
     * Seen in a review that Graphify gated as blocking: only the user may dismiss it. `"unknown"`: seen
     * in a review whose gate the input does not carry (PR comments, or review input without
     * blocking_count), so it may have been blocking and is treated like a blocking entry (fail closed).
     * Only ever raised: false < "unknown" < true; an unknown gate leaves an earlier false-positive
     * dismissal standing (see recordReview).
     */
    blocking: z.union([z.boolean(), z.literal("unknown")]).default(false),
    status: z.enum(LEDGER_STATUSES),
    heads: z.array(headSha).min(1),
    firstSeenAt: isoDate,
    lastSeenAt: isoDate,
    resolution: text.optional(),
    evidence: z.array(z.string().regex(EVIDENCE_PATTERN, "unknown or malformed evidence")).default([]),
    notes: text.optional(),
    origin: z.enum(LEDGER_ORIGINS).optional(),
    /** Identities given by other sources (e.g. an independent review's label); each belongs to one entry. */
    externalIds: z.array(text).optional(),
    state: z.enum(LEDGER_STATES).optional(),
    /** The canonical entry of a duplicate (state `duplicate`). */
    duplicateOf: entryId.optional(),
    relatedTo: z.array(entryId).optional(),
    rootCauseGroup: text.optional(),
    rootCauseCategory: z.enum(ROOT_CAUSE_CATEGORIES).optional(),
    severityLevel: z.enum(SEVERITY_LEVELS).optional(),
    /** Re-posts of the finding after it was resolved; append-only. */
    recurrences: z.array(RecurrenceSchema).optional(),
    /** Changes of status or state; append-only. */
    history: z.array(HistoryItemSchema).optional(),
    resolvedAt: isoDate.optional(),
    /** `failsBefore`: a commit on which the regression test fails; `fixedIn`: the commit with the fix. */
    verification: z.strictObject({ failsBefore: commitSha.optional(), fixedIn: commitSha.optional() }).optional(),
  })
  .superRefine((entry, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message: `${entry.id}: ${message}` });
    const has = (prefix: string) => entry.evidence.some((e) => e.startsWith(prefix));
    if (new Set(entry.heads).size !== entry.heads.length) issue("duplicate head SHA");
    if (entry.lastSeenAt < entry.firstSeenAt) issue("lastSeenAt is before firstSeenAt");
    if (entry.state !== undefined && !STATES_BY_STATUS[entry.status].includes(entry.state)) {
      issue(`state ${entry.state} does not belong to status ${entry.status} (allowed: ${STATES_BY_STATUS[entry.status].join(", ")})`);
    }
    if (entry.state === "duplicate" && entry.duplicateOf === undefined) issue("state duplicate needs duplicateOf");
    if (entry.duplicateOf !== undefined && entry.state !== "duplicate") issue("duplicateOf needs state duplicate");
    if (entry.relatedTo?.includes(entry.id)) issue("relatedTo names the entry itself");
    // Also for a duplicate: the user's decision on its canonical entry does not name this finding.
    if ((entry.status === "user-accepted" || (entry.blocking !== false && entry.status === "false-positive")) && !has("user-decision:")) {
      const what =
        entry.status === "user-accepted"
          ? "user-accepted"
          : entry.blocking === "unknown"
            ? "a finding whose blocking state is unknown (read from input that carries no Graphify gate, e.g. PR comments)"
            : "a blocking finding";
      issue(`${what} needs user-decision: evidence (only the user accepts a risk)`);
    }
    // Also for a duplicate: its resolution says why it is the same defect as its canonical entry.
    if (entry.status !== "open" && !entry.resolution) issue(`status ${entry.status} needs a resolution`);
    // None of the rules below holds for a duplicate: it may have no evidence, evidence it does give may be of any kind,
    // and its resolution has no minimum length. Its canonical entry has the same status and meets these rules itself;
    // LedgerSchema checks that link.
    if (entry.state === "duplicate") return;
    if (entry.status !== "open" && entry.evidence.length === 0) issue(`status ${entry.status} needs evidence`);
    if (entry.status === "fixed" && entry.evidence.length > 0 && !has("test:")) {
      issue("status fixed needs a regression test as evidence (test:tests/… › name)");
    }
    if (entry.status === "false-positive") {
      if ((entry.resolution ?? "").length < MIN_FALSE_POSITIVE_JUSTIFICATION) {
        issue(`false-positive needs a technical justification of at least ${MIN_FALSE_POSITIVE_JUSTIFICATION} characters`);
      }
      if (entry.evidence.length > 0 && !(has("test:") || has("doc:") || has("pr-comment:") || has("user-decision:"))) {
        issue("false-positive needs test:, doc:, pr-comment: or user-decision: evidence");
      }
    }
  });

export const LedgerSchema = z
  .strictObject({
    version: z.literal(1),
    repository: text,
    entries: z.array(LedgerEntrySchema),
  })
  .superRefine((ledger, ctx) => {
    // Ids are contiguous from GF-0001: an entry can be resolved, never silently deleted.
    ledger.entries.forEach((entry, index) => {
      const expected = `GF-${String(index + 1).padStart(4, "0")}`;
      if (entry.id !== expected) ctx.addIssue({ code: "custom", message: `ledger ids must be contiguous: found ${entry.id} where ${expected} belongs` });
    });
    const owner = new Map<string, string>();
    for (const entry of ledger.entries) {
      for (const key of entry.graphifyKeys) {
        const other = owner.get(key);
        if (other && other !== entry.id) ctx.addIssue({ code: "custom", message: `Graphify key ${key.slice(0, 12)}… is recorded in ${other} and ${entry.id}` });
        owner.set(key, entry.id);
      }
    }
    const byId = new Map(ledger.entries.map((e) => [e.id, e]));
    const externalOwner = new Map<string, string>();
    for (const entry of ledger.entries) {
      const issue = (message: string) => ctx.addIssue({ code: "custom", message: `${entry.id}: ${message}` });
      for (const externalId of entry.externalIds ?? []) {
        const other = externalOwner.get(externalId);
        if (other) issue(`external id ${externalId} is already recorded in ${other}`);
        externalOwner.set(externalId, entry.id);
      }
      for (const id of entry.relatedTo ?? []) if (!byId.has(id)) issue(`relatedTo names ${id}, which does not exist`);
      if (entry.duplicateOf === undefined) continue;
      const canonical = byId.get(entry.duplicateOf);
      if (entry.duplicateOf === entry.id) {
        issue("duplicateOf names the entry itself");
      } else if (!canonical) {
        issue(`duplicateOf names ${entry.duplicateOf}, which does not exist`);
      } else if (canonical.state === "duplicate" || canonical.duplicateOf !== undefined) {
        // The canonical entry is never a duplicate itself, which rules out chains and cycles.
        issue(`duplicateOf names ${canonical.id}, itself a duplicate: name its canonical entry (no chains or cycles)`);
      } else if (entry.status !== canonical.status) {
        issue(`a duplicate has its canonical entry's status: ${entry.status}, but ${canonical.id} is ${canonical.status}`);
      }
    }
  });

export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;
export type Ledger = z.infer<typeof LedgerSchema>;

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  return isoDate.safeParse(value).success;
}

/**
 * Closed as false-positive without the user's decision. Such a dismissal was valid only for a finding
 * known to be non-blocking: an unknown gate does not overturn it (recordReview keeps it), but the
 * triage report flags it so its gate is read with review_status.
 */
function dismissedWithoutUser(entry: LedgerEntry): boolean {
  return entry.status === "false-positive" && !entry.evidence.some((e) => e.startsWith("user-decision:"));
}

export function parseLedger(input: unknown): Ledger {
  return LedgerSchema.parse(input);
}

// ---------------------------------------------------------------------------------------------
// Review input

/** One finding as Graphify reports it (extra keys are ignored). */
export const ReviewFindingSchema = z.object({
  title: text,
  file: text,
  line: z.number().int().nullable().optional(),
  symbol: z.string().nullable().optional(),
  category: text.optional(),
  severity: text.optional(),
  priority: z.string().optional(),
  note: z.string().optional(),
  key: graphifyKey.optional(),
  url: z.string().optional(),
});
export type ReviewFinding = z.infer<typeof ReviewFindingSchema>;

export interface Review {
  headSha: string;
  findings: ReviewFinding[];
  /** Total findings Graphify reported; may exceed `findings.length` when only some are exposed. */
  findingsTotal: number;
  /**
   * Blocking findings by Graphify's gate; `null` when the input carries no gate (PR comments, or
   * review input without blocking_count): unknown, so the review's findings are treated as possibly
   * blocking (fail closed), never as 0.
   */
  blockingCount: number | null;
  /** Date of the review (YYYY-MM-DD) when the input carries one. */
  seenAt?: string;
  /** Marked Graphify comments whose finding could not be parsed (reported, never dropped silently). */
  unparsed: string[];
}

/** `review_status({ repository, pr_number })` output. */
const ReviewStatusInput = z.object({
  review: z.object({
    head_sha: headSha,
    status: z.string().optional(),
    superseded: z.boolean().optional(),
    coverage_complete: z.boolean().optional(),
    updated_at: z.string().optional(),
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

const dateOf = (timestamp: string | undefined): string | undefined => {
  const day = timestamp?.slice(0, 10);
  return day && isoDate.safeParse(day).success ? day : undefined;
};

export function parseReview(input: unknown): Review {
  const status = ReviewStatusInput.safeParse(input);
  if (status.success) {
    const r = status.data.review;
    if (r.status !== undefined && r.status !== "completed") throw new Error(`Graphify review of ${r.head_sha.slice(0, 7)} is ${r.status}, not completed: wait for it`);
    if (r.superseded) throw new Error(`Graphify review of ${r.head_sha.slice(0, 7)} is superseded by a newer one`);
    const total = Math.max(r.findings_total ?? r.top_findings.length, r.top_findings.length);
    const seenAt = dateOf(r.updated_at);
    return {
      headSha: r.head_sha,
      findings: r.top_findings,
      // An incomplete review exposes an unknown share of its findings: report it as partial.
      findingsTotal: r.coverage_complete === false ? total + 1 : total,
      blockingCount: r.blocking_count ?? null, // no gate in the input: unknown, never 0
      ...(seenAt ? { seenAt } : {}),
      unparsed: [],
    };
  }
  const plain = PlainReviewInput.safeParse(input);
  if (plain.success) {
    const r = plain.data;
    return {
      headSha: r.head_sha,
      findings: r.findings,
      findingsTotal: Math.max(r.findings_total ?? r.findings.length, r.findings.length),
      blockingCount: r.blocking_count ?? null, // no gate in the input: unknown, never 0
      unparsed: [],
    };
  }
  if (typeof input === "object" && input !== null && "reviews" in input) {
    throw new Error("this is a review listing: call review_status with pr_number to get one review");
  }
  throw new Error(`unrecognised Graphify review input: ${plain.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
}

/** One GitHub pull-request review comment (`gh api --paginate repos/{o}/{r}/pulls/{n}/comments`); extra keys ignored. */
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

const FINDING_MARKER = /<!--\s*graphify-finding:v1\s+key=([0-9a-f]+)/g;
/** The start of a finding marker, whether or not its key can be read. */
const MARKER_START = /<!--\s*graphify-finding:v1/g;

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };

/** The text as a reader sees it. Written out, the operators "<" and "<=" would look the same to the comparison of titles. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(lt|gt|amp|quot|apos|nbsp));/gi, (all: string, decimal?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = decimal ? Number(decimal) : Number.parseInt(hex ?? "", 16);
    return code >= 0x20 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/**
 * The label and the title of a finding, in the two forms of the first line a reader sees: "**Risk** · title", with the
 * full title behind "**Finding:**" when it was cut, and since 2026-12-24 a picture of the priority and "**title**".
 * Any other form gives nothing: a guessed title could be the same for two findings of a file, and the second would then be
 * recorded as the first.
 */
function readHeader(body: string): { label: string; title: string } | undefined {
  const lines = body.split(/\r?\n/).map((line) => line.trim());
  const start = lines.find((line) => line !== "" && !(line.startsWith("<!--") && line.endsWith("-->"))) ?? "";
  const labelled = /^\*\*([^*]+)\*\*\s*·\s*(.+)$/.exec(start);
  const pictured = /^<img\b[^>]*\balt="(P\d)"[^>]*>(?:&nbsp;|\s)*\*\*(.+)\*\*$/.exec(start);
  const [, label, short] = labelled ?? pictured ?? [];
  const full = lines.map((line) => /^\*\*Finding:\*\*\s*(.+)$/.exec(line)?.[1]).find((title) => title !== undefined);
  const title = decodeEntities(full ?? short ?? "").trim();
  return label && title ? { label: label.trim().toLowerCase(), title } : undefined;
}

/**
 * Findings Graphify posted as inline PR comments, one review per reviewed commit, oldest first. Graphify posts one
 * finding per comment. If a comment ever carries more markers, nothing says which text describes which finding: the
 * first is read as always, and each further key is listed as unparsed, because the merge gate needs every key. So is
 * each marker whose key cannot be read, which the gate refuses.
 */
function reviewsFromPrComments(comments: z.infer<typeof PrCommentInput>[]): Review[] {
  const byHead = new Map<string, { first: string; findings: ReviewFinding[]; keys: Set<string>; unparsed: string[] }>();
  for (const c of comments) {
    if (c.user?.login !== GRAPHIFY_BOT) continue;
    const markers = c.body.match(MARKER_START)?.length ?? 0;
    if (markers === 0) continue;
    const readable = [...c.body.matchAll(FINDING_MARKER)].map((m) => m[1] ?? "");
    const [rawKey, ...furtherKeys] = new Set(readable);
    const group = byHead.get(c.original_commit_id) ?? { first: c.created_at, findings: [], keys: new Set<string>(), unparsed: [] };
    if (c.created_at < group.first) group.first = c.created_at;
    byHead.set(c.original_commit_id, group);
    group.unparsed.push(...furtherKeys.map((k) => `${k} (a further finding in one comment) ${c.html_url ?? c.path}`));
    for (let k = readable.length; k < markers; k++) group.unparsed.push(`a marker without a readable key ${c.html_url ?? c.path}`);
    if (!rawKey) continue;
    const key = graphifyKey.safeParse(rawKey);
    const header = readHeader(c.body);
    if (!key.success || !header) {
      group.unparsed.push(`${rawKey.slice(0, 12)}… ${c.html_url ?? c.path}`);
      continue;
    }
    if (group.keys.has(key.data)) continue; // the same finding posted twice for one commit
    group.keys.add(key.data);
    group.findings.push({
      title: header.title,
      file: c.path,
      line: c.original_line ?? c.line ?? null,
      symbol: null,
      category: "unknown",
      severity: header.label,
      key: key.data,
      ...(c.html_url ? { url: c.html_url } : {}),
    });
  }
  return [...byHead.entries()]
    .sort((a, b) => a[1].first.localeCompare(b[1].first))
    .map(([headSha, g]) => {
      const seenAt = dateOf(g.first);
      return {
        headSha,
        findings: g.findings,
        findingsTotal: g.findings.length + g.unparsed.length,
        // Inline comments carry a severity label (Bug/Risk/Nit, or P0 to P3) but not Graphify's gate: unknown, never 0.
        blockingCount: null,
        ...(seenAt ? { seenAt } : {}),
        unparsed: g.unparsed,
      };
    });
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

// ---------------------------------------------------------------------------------------------
// Matching

/** Only filler words; negations (not, no, never, without, nie, bez) and operators carry meaning. */
const STOPWORDS = new Set(["the", "and", "for", "with", "that", "this", "are", "was", "when", "its", "from", "but", "into", "a", "an", "of", "or", "is", "in", "on", "as", "by", "to", "it", "be"]);

function normalizePath(path: string): string {
  return path.trim().replace(/^\.\//, "").replace(/\\/g, "/");
}

/** Lower-cased words (any script), digits and comparison operators; everything else is a separator. */
function titleTokens(title: string): string[] {
  return title.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+|[<>]=?|[!=]=/gu) ?? [];
}

/** Normalised title for exact comparison; "" never matches anything. */
export function normalizeTitle(title: string): string {
  return titleTokens(title).join(" ");
}

/** Jaccard similarity of the significant tokens of two titles, 0..1 (used only for `possible-match`). */
export function titleSimilarity(a: string, b: string): number {
  const ta = new Set(titleTokens(a).filter((t) => !STOPWORDS.has(t)));
  const tb = new Set(titleTokens(b).filter((t) => !STOPWORDS.has(t)));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/** Similarity from which a non-matching finding is flagged as a possible duplicate of an entry. */
export const POSSIBLE_MATCH_THRESHOLD = 0.4;

function symbolOf(value: string | null | undefined): string | null {
  const s = value?.trim();
  return s ? s : null;
}

function categoriesCompatible(a: string, b: string): boolean {
  return a === b || a === "unknown" || b === "unknown";
}

export type MatchBasis = "key" | "title";

export interface Match {
  entry: LedgerEntry;
  basis: MatchBasis;
}

/**
 * The ledger entry that records `finding`: by Graphify key, else by exact normalised title (or alias)
 * in the same file with compatible category and symbol. `exclude` holds entries already claimed by
 * another finding of the same review; key matches ignore it (a key names exactly one finding).
 */
export function matchFinding(ledger: Ledger, finding: ReviewFinding, exclude: ReadonlySet<string> = new Set()): Match | undefined {
  if (finding.key) {
    const keyed = ledger.entries.find((e) => e.graphifyKeys.includes(finding.key!));
    if (keyed) return { entry: keyed, basis: "key" };
  }
  const title = normalizeTitle(finding.title);
  if (!title) return undefined;
  const file = normalizePath(finding.file);
  const category = finding.category ?? "unknown";
  const symbol = symbolOf(finding.symbol);
  return ledger.entries
    .filter((entry) => !exclude.has(entry.id))
    .filter((entry) => normalizePath(entry.file) === file && categoriesCompatible(entry.category, category))
    .filter((entry) => symbol === null || symbolOf(entry.symbol) === null || symbolOf(entry.symbol) === symbol)
    .filter((entry) => [entry.title, ...entry.aliases].some((t) => normalizeTitle(t) === title))
    .map((entry): Match => ({ entry, basis: "title" }))[0];
}

/** The most similar entry of the same file, for a finding that matched nothing (never auto-merged). */
export function possibleMatch(ledger: Ledger, finding: ReviewFinding): { entry: LedgerEntry; similarity: number } | undefined {
  const file = normalizePath(finding.file);
  let best: { entry: LedgerEntry; similarity: number } | undefined;
  for (const entry of ledger.entries) {
    if (normalizePath(entry.file) !== file) continue;
    const similarity = Math.max(...[entry.title, ...entry.aliases].map((t) => titleSimilarity(t, finding.title)));
    if (similarity >= POSSIBLE_MATCH_THRESHOLD && (!best || similarity > best.similarity)) best = { entry, similarity };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Triage

export type TriageKind = "new" | "possible-match" | "known-open" | "recurring-resolved";

export interface TriagedFinding {
  finding: ReviewFinding;
  kind: TriageKind;
  match?: Match;
  possible?: { entry: LedgerEntry; similarity: number };
}

export interface Triage {
  review: Review;
  findings: TriagedFinding[];
  /** Open ledger entries not among the visible findings of this review (candidates to re-check). */
  openNotSeen: LedgerEntry[];
  /** Duplicates of the matched entries, whether or not this review reports them: a reopen takes them along. */
  duplicatesOfMatched: LedgerEntry[];
  /** True when Graphify reported more findings than were exposed or parsed, so absence proves nothing. */
  partialCoverage: boolean;
}

/** Match every finding of a review, each ledger entry claimed by at most one finding (keys aside). */
function matchReview(ledger: Ledger, review: Review): (Match | undefined)[] {
  const claimed = new Set<string>();
  return review.findings.map((finding) => {
    const match = matchFinding(ledger, finding, claimed);
    if (match) claimed.add(match.entry.id);
    return match;
  });
}

export function triage(ledger: Ledger, review: Review): Triage {
  const matches = matchReview(ledger, review);
  const findings = review.findings.map((finding, i): TriagedFinding => {
    const match = matches[i];
    if (match) return { finding, kind: match.entry.status === "open" ? "known-open" : "recurring-resolved", match };
    const possible = possibleMatch(ledger, finding);
    return possible ? { finding, kind: "possible-match", possible } : { finding, kind: "new" };
  });
  const seen = new Set(matches.filter((m): m is Match => m !== undefined).map((m) => m.entry.id));
  return {
    review,
    findings,
    openNotSeen: ledger.entries.filter((e) => e.status === "open" && !seen.has(e.id)),
    duplicatesOfMatched: ledger.entries.filter((e) => e.duplicateOf !== undefined && seen.has(e.duplicateOf)),
    partialCoverage: review.findingsTotal > review.findings.length,
  };
}

function nextId(entries: LedgerEntry[]): string {
  return `GF-${String(entries.length + 1).padStart(4, "0")}`;
}

/** Why recordReview reopens an entry (GF-0045); also part of the note it appends. */
export const REOPEN_REASON =
  "a review gated it as blocking; it was dismissed as false-positive without user-decision: evidence, and only the user dismisses a blocking finding";

/**
 * Entries of `before` that were not open and are open in `after` (the ledger recordReview returned): the
 * reopens of GF-0045 and the duplicates that followed one (still `duplicateOf` it), in ledger order. The triage
 * report names them, because a report rendered from `before` still shows them as dismissed.
 */
export function reopenedEntries(before: Ledger, after: Ledger): LedgerEntry[] {
  const was = new Map(before.entries.map((e) => [e.id, e.status]));
  return after.entries.filter((e) => e.status === "open" && was.has(e.id) && was.get(e.id) !== "open");
}

/**
 * Record a review in the ledger: unmatched findings (new and possible matches) become `open`
 * entries; known findings get the head SHA, the date, any new key/source and, for key matches, new
 * wording as an alias; the dates only widen (firstSeenAt earlier, lastSeenAt later), so recording the
 * same review with the same date is idempotent. Resolving a finding needs evidence and is done by hand.
 * The one status change made here is a reopen (GF-0045): an entry closed as false-positive without
 * user-decision: evidence goes back to `open` (blocking) when a review gates it as blocking, with the reason
 * appended to its notes, and its duplicates go back to `open` with it, also one the user dismissed (blocking
 * only if it was, or if the review gates it too); reopenedEntries() lists them all so the report names them.
 * reopen() keeps the optional `state` and `duplicateOf` valid. The input ledger is never changed.
 */
export function recordReview(ledger: Ledger, review: Review, seenAt: string): Ledger {
  isoDate.parse(seenAt);
  // A deep copy, so no list of the input (the optional ones included) is shared with the result.
  const entries: LedgerEntry[] = ledger.entries.map((e) => structuredClone(e));
  const working: Ledger = { ...ledger, entries };
  const blocking: LedgerEntry["blocking"] = review.blockingCount === null ? "unknown" : review.blockingCount > 0;
  const claimed = new Set<string>();
  const toReopen = new Set<LedgerEntry>();
  for (const finding of review.findings) {
    const match = matchFinding(working, finding, claimed);
    if (!match) {
      const id = nextId(entries);
      const possible = possibleMatch(working, finding);
      claimed.add(id);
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
        blocking,
        status: "open",
        heads: [review.headSha],
        firstSeenAt: seenAt,
        lastSeenAt: seenAt,
        evidence: [],
        ...(possible ? { notes: `Possible duplicate of ${possible.entry.id} (title similarity ${possible.similarity.toFixed(2)}): verify before merging.` } : {}),
      });
      continue;
    }
    const entry = match.entry;
    claimed.add(entry.id);
    if (!entry.heads.includes(review.headSha)) entry.heads.push(review.headSha);
    // Also for a head already listed: a re-review of it, or a record that now carries the review's real date.
    if (seenAt > entry.lastSeenAt) entry.lastSeenAt = seenAt;
    if (seenAt < entry.firstSeenAt) entry.firstSeenAt = seenAt;
    // GF-0045: Graphify now gates it as blocking, and only the user dismisses a blocking finding. Reopen it
    // (the gate refuses a merge while it is open) instead of throwing, which would record nothing at all.
    if (blocking === true && dismissedWithoutUser(entry)) toReopen.add(entry);
    // An unknown gate is no evidence that the finding blocks: it does not overturn an earlier dismissal
    // (which would abort recording every other finding of the review); the report flags it instead.
    if (blocking === true || (blocking === "unknown" && entry.blocking === false && !dismissedWithoutUser(entry))) entry.blocking = blocking;
    if (finding.key && !entry.graphifyKeys.includes(finding.key)) entry.graphifyKeys.push(finding.key);
    if (finding.url && !entry.sources.includes(finding.url)) entry.sources.push(finding.url);
    if (entry.category === "unknown" && finding.category && finding.category !== "unknown") entry.category = finding.category;
    if (entry.symbol === null && symbolOf(finding.symbol)) entry.symbol = symbolOf(finding.symbol);
    const wording = finding.title.trim();
    if (match.basis === "key" && ![entry.title, ...entry.aliases].includes(wording)) entry.aliases.push(wording);
  }
  reopen(entries, toReopen, seenAt);
  return LedgerSchema.parse(working);
}

/**
 * Reopens the dismissed entries of `toReopen` in place (GF-0045), with the transitions of PART-I.md §4:
 *  - a `state` becomes `reopened`; an entry without one gets none;
 *  - a duplicate whose canonical entry stays dismissed is detached from it, since the two now differ in status;
 *  - the duplicates of a reopened entry follow its status and stay its duplicates, whether or not the review
 *    reported them too. That is why this runs after every finding is recorded: their order must not matter;
 *  - every entry it opens loses its `resolvedAt`.
 * The history items of these changes are not written here.
 */
function reopen(entries: readonly LedgerEntry[], toReopen: ReadonlySet<LedgerEntry>, seenAt: string): void {
  // An earlier note (e.g. "Possible duplicate of GF-nnnn") is kept.
  const addNote = (entry: LedgerEntry, note: string) => {
    entry.notes = entry.notes ? `${entry.notes} ${note}` : note;
  };
  const reopenedIds = new Set([...toReopen].map((e) => e.id));
  for (const entry of entries) {
    if (entry.duplicateOf !== undefined && reopenedIds.has(entry.duplicateOf)) {
      entry.status = "open";
      delete entry.resolvedAt;
      addNote(entry, `Reopened ${seenAt} with ${entry.duplicateOf}, its canonical entry.`);
    } else if (toReopen.has(entry)) {
      entry.status = "open";
      delete entry.resolvedAt;
      addNote(entry, `Reopened ${seenAt}: ${REOPEN_REASON} (${entry.resolution ?? "no resolution"}).`);
      if (entry.duplicateOf !== undefined) {
        addNote(entry, `No longer recorded as a duplicate of ${entry.duplicateOf}.`);
        delete entry.duplicateOf;
      }
      if (entry.state !== undefined) entry.state = "reopened";
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Report

const ACTION: Record<TriageKind, string> = {
  new: "investigate: fix with a regression test, or record as false-positive with a technical justification",
  "possible-match":
    "investigate as new: only resembles the listed entry (titles can differ by a negation); merge into it by hand only if it is the same defect",
  "known-open": "still open: continue the fix recorded in the ledger",
  "recurring-resolved":
    "known recurring: run the tests in its evidence (npm run check:ledger); do not rework if they pass, reopen if they fail",
};

const REOPENED_ACTION =
  "reopened as blocking (dismissed as false-positive without user-decision: evidence): fix it with a regression test, or get the user's decision (NEXORA-OP-1 §11)";

const DUPLICATE_DISMISSAL = "dismissing a duplicate that is or may be blocking needs user-decision: evidence on the duplicate itself";

const REOPENED_DUPLICATE_ACTION = `reopened with its canonical entry: resolve the two together; ${DUPLICATE_DISMISSAL}`;

export interface RenderOptions {
  /**
   * Entries the recording of this input reopened (reopenedEntries of the ledger before and after --update).
   * The report is rendered from the ledger as it was before, so these are shown as they are now: open and
   * blocking, with the reason, or open (blocking if the entry is) with the canonical entry they follow.
   */
  reopened?: readonly LedgerEntry[];
}

export function renderTriage(result: Triage, options: RenderOptions = {}): string {
  const { review } = result;
  const reopened = new Map((options.reopened ?? []).map((e) => [e.id, e]));
  // A backslash first, so a title's own "\|" cannot turn the escape into a literal backslash and split the cell.
  const cell = (s: string) => s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const lines = [
    `# Graphify triage — head ${review.headSha.slice(0, 7)}`,
    "",
    `Visible findings: ${review.findings.length} of ${review.findingsTotal}` +
      (result.partialCoverage ? " (partial: Graphify exposed or we parsed only part of its findings)" : "") +
      ` · blocking: ${review.blockingCount ?? "unknown (the input carries no Graphify gate)"}`,
    "",
  ];
  // triage() classified each finding against the ledger as it was before --update; an entry this update
  // reopened is open now, so the counts and the Kind column show it as known-open (reopened), as the gate does.
  const isReopened = (t: TriagedFinding) => t.match !== undefined && reopened.has(t.match.entry.id);
  // An entry dismissed without user-decision: evidence that a review Graphify gates as blocking reports is one
  // that recording this review reopens (recordReview, GF-0045). Without --update it has not been reopened yet;
  // the report still shows it as it will be (open, blocking), not as a settled recurrence (NEXORA-OP-1 §11).
  // So it does for a duplicate of such an entry, which follows it: in its row when the review reports it (then it
  // is blocking too), and in the list at the end of the report also when the review does not.
  const gatedBlocking = review.blockingCount !== null && review.blockingCount > 0;
  const toReopen = result.findings.flatMap((t) =>
    gatedBlocking && t.match && dismissedWithoutUser(t.match.entry) && !reopened.has(t.match.entry.id) ? [t.match.entry] : [],
  );
  const toReopenIds = new Set(toReopen.map((e) => e.id));
  const willFollow = (e: LedgerEntry) => e.duplicateOf !== undefined && toReopenIds.has(e.duplicateOf);
  const willReopen = (t: TriagedFinding) => t.match !== undefined && (toReopenIds.has(t.match.entry.id) || willFollow(t.match.entry));
  const openStatus = (blocking: boolean) => (blocking ? "open, blocking" : "open");
  const kindOf = (t: TriagedFinding): TriageKind => (isReopened(t) || willReopen(t) ? "known-open" : t.kind);
  const counts: Record<TriageKind, number> = { new: 0, "possible-match": 0, "known-open": 0, "recurring-resolved": 0 };
  for (const t of result.findings) counts[kindOf(t)]++;
  const reopenedCount = result.findings.filter(isReopened).length;
  const willReopenCount = result.findings.filter(willReopen).length;
  lines.push(
    `New: ${counts.new} · possible match (treat as new): ${counts["possible-match"]} · known open: ${counts["known-open"]}` +
      (reopenedCount > 0 ? ` (reopened by this update: ${reopenedCount})` : "") +
      (willReopenCount > 0 ? ` (to be reopened by --update: ${willReopenCount})` : "") +
      ` · known recurring (resolved): ${counts["recurring-resolved"]}`,
    "",
  );
  if (result.findings.length > 0) {
    lines.push("| Kind | Ledger | Status | File | Title | Action |", "| --- | --- | --- | --- | --- | --- |");
    for (const t of result.findings) {
      const e = t.match?.entry;
      const ledgerCell = e
        ? `${e.id} (${e.heads.length}×, by ${t.match!.basis})`
        : t.possible
          ? `resembles ${t.possible.entry.id} (${t.possible.similarity.toFixed(2)})`
          : "—";
      const now = e && reopened.get(e.id);
      const pending = e !== undefined && willReopen(t);
      // The canonical entry this one is reopened with, if it is a duplicate that follows it.
      const canonical = now ? now.duplicateOf : pending && willFollow(e) ? e.duplicateOf : undefined;
      const status = now
        ? `open (reopened from ${e.status}${canonical ? ` with ${canonical}` : ""}${now.blocking === true ? ", blocking" : ""})`
        : pending
          ? `${e.status} (--update reopens it${canonical ? ` with ${canonical}` : ""}: open, blocking)`
          : (e?.status ?? "—");
      const action = canonical ? REOPENED_DUPLICATE_ACTION : now || pending ? REOPENED_ACTION : ACTION[t.kind];
      const kind = now ? `${kindOf(t)} (reopened)` : pending ? `${kindOf(t)} (to be reopened by --update)` : t.kind;
      lines.push(`| ${kind} | ${ledgerCell} | ${status} | ${cell(t.finding.file)} | ${cell(t.finding.title)} | ${action} |`);
    }
    lines.push("");
  }
  if (reopened.size > 0) {
    lines.push("Reopened by this update (status open, blocking — the merge gate refuses while they are open; fix each, or get the user's decision):");
    const followers = [...reopened.values()].filter((e) => e.duplicateOf !== undefined);
    for (const e of reopened.values()) {
      if (e.duplicateOf === undefined) lines.push(`- ${e.id}: ${cell(e.file)} — ${cell(e.title)}. Reason: ${REOPEN_REASON}.`);
    }
    lines.push("");
    if (followers.length > 0) {
      lines.push(`Duplicates reopened with their canonical entry (resolve each together with that entry; ${DUPLICATE_DISMISSAL}):`);
      for (const e of followers) {
        lines.push(`- ${e.id}: ${cell(e.file)} — ${cell(e.title)}. Status ${openStatus(e.blocking === true)}. Duplicate of ${e.duplicateOf}.`);
      }
      lines.push("");
    }
  }
  const resolved = result.findings.filter((t) => t.match !== undefined && kindOf(t) === "recurring-resolved");
  if (resolved.length > 0) {
    lines.push("Evidence to re-verify:");
    for (const t of resolved) {
      const e = t.match!.entry;
      // Only a duplicate may lack evidence of its own (LedgerEntrySchema).
      const link = e.duplicateOf ? `duplicate of ${e.duplicateOf}, re-verify the evidence of ${e.duplicateOf}` : "";
      lines.push(`- ${e.id} (${e.status}): ${[e.resolution, e.evidence.join(", "), link].filter(Boolean).join(" — ")}`);
    }
    lines.push("");
  }
  if (review.unparsed.length > 0) {
    lines.push("Graphify comments with a finding marker that could not be parsed (read them by hand):");
    for (const u of review.unparsed) lines.push(`- ${u}`);
    lines.push("");
  }
  if (result.openNotSeen.length > 0) {
    lines.push(
      result.partialCoverage
        ? "Open ledger entries not among the visible findings (absence proves nothing — coverage is partial):"
        : "Open ledger entries not reported in this review (absence is not evidence: re-check, mark fixed only with a regression test):",
    );
    for (const e of result.openNotSeen) lines.push(`- ${e.id}: ${e.file} — ${e.title}`);
    lines.push("");
  }
  if (review.blockingCount === null) {
    lines.push(
      "Graphify's gate is not in this input (PR comments never carry it), so these findings may be blocking: none may be closed as false-positive without user-decision: evidence (NEXORA-OP-1 §11). Read the gate with review_status to know.",
      "",
    );
    const dismissed = result.findings.flatMap((t) => (t.match && dismissedWithoutUser(t.match.entry) ? [t.match.entry] : []));
    for (const e of dismissed) {
      lines.push(
        `- ${e.id} is closed as false-positive without user-decision: evidence and is reported again here: read the gate with review_status; if Graphify blocks on it, only the user may keep it dismissed.`,
      );
    }
    if (dismissed.length > 0) lines.push("");
  } else if (review.blockingCount > 0) {
    lines.push(
      `Graphify gates this review as blocking (${review.blockingCount}). Its findings block until fixed or the user decides: none may be closed as false-positive without user-decision: evidence (NEXORA-OP-1 §11).`,
      "",
    );
    for (const e of toReopen) {
      lines.push(`- ${e.id} is closed as false-positive without user-decision: evidence and this review blocks on it: --update reopens it (status open, blocking).`);
    }
    const reported = new Set(result.findings.map((t) => t.match?.entry.id));
    for (const e of result.duplicatesOfMatched) {
      if (!willFollow(e) || toReopenIds.has(e.id)) continue;
      const status = openStatus(e.blocking === true || reported.has(e.id));
      lines.push(`- ${e.id} (${e.status}) is a duplicate of ${e.duplicateOf}: --update reopens it too (status ${status}).`);
    }
    if (toReopen.length > 0) lines.push("");
  }
  return lines.join("\n");
}
