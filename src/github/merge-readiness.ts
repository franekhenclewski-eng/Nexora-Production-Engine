/**
 * Merge readiness of a pull request into `main` (NEXORA-OP-1 §2.5).
 *
 * A PURE function of what GitHub reports about the PR, its head commit (and the Graphify app's runs on its
 * other commits), the active rules for `main` and the Graphify findings ledger. The gated command `npm run merge-pr` (src/github/merge-pr-cli.ts)
 * merges only when every condition here holds; nothing else in this repository merges.
 *
 * The gate never proceeds on mergeable state "blocked": that is exactly the state in which only an
 * administrator's bypass of the ruleset could merge.
 */
import { posix } from "node:path";
import { isCollection, isPair, isScalar, parseDocument } from "yaml";
import { z } from "zod";
import type { Ledger } from "../quality/graphify-ledger.js";

/** The CI job that the `main` ruleset requires. */
export const VERIFY_CHECK = "Verify (lint, types, tests, policy, build)";
/** The GitHub App that runs the Verify job when the ruleset names no integration (GitHub Actions). */
export const GITHUB_ACTIONS_APP_ID = 15368;
/** The check run Graphify posts for its review of a commit. */
export const GRAPHIFY_CHECK = "Graphify";
/** The GitHub App that posts the Graphify check run and review; a "Graphify" run from any other app is a look-alike. */
export const GRAPHIFY_APP = { id: 4356270, slug: "graphify-labs" } as const;
/** The account Graphify's reviews are posted as. */
export const GRAPHIFY_BOT = "graphify-labs[bot]";
/** The body marker of the review that carries Graphify's inline findings. */
export const GRAPHIFY_INLINE_REVIEW_MARKER = "<!-- graphify-inline-findings:v1 -->";
/**
 * Graphify completes its check run a few seconds before it posts the review with the inline findings
 * (PR #1: 4-6 s). The review of a commit counts only once its run completed at least this long ago.
 */
export const GRAPHIFY_SETTLE_MS = 5 * 60 * 1000;
/**
 * The permission core: paths whose change takes a PR out of the agent's own merging (NEXORA-OP-1 §2.5).
 * They are the policy that defines the permissions (all of docs/policy/), the Claude Code permission
 * settings, the guard hook, check:policy, the workflow that defines the required Verify check, the gate
 * itself (src/github/ and the ledger code it imports: gate-integrity only proves that the gate which RUNS
 * is main's, so a PR that changes the gate must be refused here) and what decides which code the gate
 * runs: tsconfig.json (tsx honours its `paths`, which can redirect `zod`), npm-shrinkwrap.json (it
 * replaces package-lock.json) and .mcp.json (project MCP servers). Ordinary changes (dependencies, other
 * workflows, agents, skills, docs, code) are merged by the agent. A directory prefix ends in "/" (the
 * directory's own path, e.g. a symbolic link committed in its place, matches too); a `*` in the last segment
 * matches any characters but "/". Paths are compared case-folded (isProtectedPath), as a case-insensitive
 * checkout would see them.
 */
export const PROTECTED_PATHS = [
  "docs/policy/",
  ".claude/settings*.json",
  "scripts/hooks/",
  "scripts/check-policy.mjs",
  "scripts/merge-pr.mjs",
  ".github/workflows/ci.yml",
  "src/github/",
  "src/quality/graphify-ledger.ts",
  "tsconfig.json",
  "npm-shrinkwrap.json",
  ".mcp.json",
] as const;
/**
 * Protected in ANY directory: Claude Code settings (`.claude/settings*.json`) and .mcp.json (a session started
 * in a subdirectory reads them there), .npmrc (`node-options`/`script-shell` run code before any npm script,
 * the gate included), .gitattributes (`working-tree-encoding`/filters change a core file's checked-out bytes
 * without changing its blob) and anything inside node_modules/ (Node resolves `zod` from src/node_modules/
 * before the root). The directory of an entry is protected as a path of its own too (`src/node_modules`,
 * `sub/.claude`): a symbolic link committed there would put another directory's files in its place.
 */
export const PROTECTED_ANYWHERE = [".claude/settings*.json", ".mcp.json", ".npmrc", ".gitattributes", "node_modules/"] as const;
/**
 * Case-folds a repository path the way case-insensitive file systems (APFS, NTFS) treat it: Unicode NFC,
 * full case folding (upper then lower, so `ſ` and the Kelvin sign fold too) and, per segment, no trailing
 * dots or spaces (NTFS drops them). Two paths that fold alike can be the same file on such a checkout.
 */
export function foldPath(path: string): string {
  return path
    .normalize("NFC")
    .toUpperCase()
    .toLowerCase()
    .split("/")
    .map((segment) => segment.replace(/[. ]+$/, ""))
    .join("/");
}
/** A case-folded path pattern as a regular expression body: `*` matches any characters but "/". */
function patternBody(folded: string): string {
  return folded
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]*");
}
/** True when the folded path `p` matches the entry `q` of PROTECTED_PATHS (`anywhere` false) or PROTECTED_ANYWHERE. */
function matchesEntry(p: string, q: string, anywhere: boolean): boolean {
  const lead = anywhere ? "(?:^|/)" : "^";
  const f = foldPath(q.endsWith("/") ? q.slice(0, -1) : q);
  // A directory: the directory's own path (a file or symbolic link in its place) or anything inside it.
  if (q.endsWith("/")) return new RegExp(`${lead}${patternBody(f)}(?:/|$)`).test(p);
  if (new RegExp(`${lead}${patternBody(f)}$`).test(p)) return true;
  // The directory of an entry protected anywhere (`.claude` of `.claude/settings*.json`) as a path of its own.
  const dir = f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "";
  return anywhere && dir !== "" && new RegExp(`${lead}${patternBody(dir)}$`).test(p);
}
/**
 * True when `path` (as GitHub lists it) is in the permission core: PROTECTED_PATHS, PROTECTED_ANYWHERE or a
 * package.json in GATE_PACKAGE_SCOPES, case-folded.
 */
export function isProtectedPath(path: string): boolean {
  const p = foldPath(path);
  return (
    PROTECTED_PATHS.some((q) => matchesEntry(p, q, false)) ||
    PROTECTED_ANYWHERE.some((q) => matchesEntry(p, q, true)) ||
    GATE_PACKAGE_SCOPES.some((q) => p === foldPath(q))
  );
}
/**
 * package.json: protected when a script in PROTECTED_PACKAGE_SCRIPTS or a field in
 * GATE_RUNTIME_MANIFEST_FIELDS / a dependency in GATE_RUNTIME_PACKAGES differs between the PR head and main.
 */
export const PACKAGE_JSON = "package.json";
/** package-lock.json: protected when an entry of the gate's runtime packages (or an install-script/bin-shadowing entry) differs. */
export const PACKAGE_LOCK = "package-lock.json";
/**
 * The packages the gate loads at run time (`tsx src/github/merge-pr-cli.ts`, which imports zod). A change to
 * their dependency entries in package.json, to their lockfile entries or to those of anything they depend on
 * changes the code that judges every later PR, so it is protected like the gate itself.
 */
export const GATE_RUNTIME_PACKAGES = ["zod", "yaml", "tsx"] as const;
/**
 * package.json fields that change how every package (the gate's included) resolves or installs: the fields
 * Node's resolver reads (`name` + `exports` let a package import ITSELF by name, before node_modules, so a
 * root package renamed to "zod" would hand the gate its own "zod"; `main`, `type`, `imports`) and npm's.
 */
export const GATE_RUNTIME_MANIFEST_FIELDS = [
  "name",
  "exports",
  "main",
  "type",
  "imports",
  "overrides",
  "resolutions",
  "workspaces",
  "bundleDependencies",
  "bundledDependencies",
  "packageManager",
] as const;
/** Commands the protected scripts and the gate run: a lockfile change in which package provides one of these bins is protected. */
export const SHADOWABLE_BINS = ["tsx", "node", "npm", "npx", "tsc", "eslint", "vitest", "sh", "bash", "git", "gh"] as const;
/**
 * Frontmatter keys through which a file under .claude/ (an agent, a Skill, a command) widens permissions or
 * runs code: pre-approved tools, a permission mode, hooks, MCP servers. Agents and Skills are ordinary
 * changes; one that carries such a key is refused (case-insensitive, `-`/`_`/space variants included).
 */
export const PERMISSION_FRONTMATTER_KEY = /(^|[\s{,])["']?(allowed[-_ ]?tools|permission[-_ ]?mode|hooks|mcp[-_ ]?servers)["']?\s*:/im;
/**
 * The same keys (and `permissions`, the settings key) case- and separator-folded (foldKey): a .claude/ file's
 * YAML frontmatter and a JSON file under .claude/ are parsed, and every decoded key, at any depth, is folded and
 * compared with these. A key spelled with escapes (`"allowed\x2dtools"`) is caught here, not by the regex.
 */
export const PERMISSION_KEYS: ReadonlySet<string> = new Set(["allowedtools", "permissionmode", "hooks", "mcpservers", "permissions"]);
/** A key folded for comparison with PERMISSION_KEYS: NFKC, lower case, and no characters but letters and digits. */
export function foldKey(key: string): string {
  return key.normalize("NFKC").toUpperCase().toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}
/** Why a .claude/ file whose nesting overflows the parser could not be checked (it is then refused). */
const TOO_DEEP = "its nesting is too deep to check";
/**
 * The opening of a YAML frontmatter as Claude Code detects it (its own pattern is `^---\s*\n`): `---` at the very
 * start (after an optional byte-order mark), then any whitespace but a line feed (blanks, tabs, `\r`, a no-break
 * space, `\v`, `\f`, ...), then a line feed. A first line such as `----` (a Markdown rule) or `---x` opens no
 * frontmatter. It must never be narrower than Claude Code's: a file Claude Code reads a frontmatter from but the
 * gate does not would have its keys skipped.
 */
const FRONTMATTER_OPEN = /^\uFEFF?---[^\S\n]*\n/;
/**
 * YAML frontmatter: that opening, then everything up to the first line that is `---` (trailing whitespace but a
 * line feed allowed). Claude Code ends a frontmatter at the first `---` anywhere, so what it reads is never longer
 * than what this matches: the gate checks at least its keys. A `...` line does not end it (Claude Code reads on).
 */
const FRONTMATTER = /^\uFEFF?---[^\S\n]*\n(?:([\s\S]*?)\n)?---[^\S\n]*(?:\n|$)/;

/**
 * The permission keys a changed file under .claude/ carries, or why it could not be checked (the PR is then
 * refused: fail closed). Only what Claude Code reads as configuration is checked, never prose:
 *  - a `.json` file is parsed and every key, at any depth, is compared (foldKey);
 *  - a file that opens a YAML frontmatter (FRONTMATTER_OPEN) has the frontmatter parsed with `yaml`, every key
 *    decoded and compared, and PERMISSION_FRONTMATTER_KEY run over the frontmatter text (not the body after it);
 *  - any other file (a Markdown body, a script) carries no permission key.
 * A frontmatter or JSON that does not parse, an unclosed frontmatter and a non-scalar YAML key are refused.
 * The keys are walked with an explicit stack (any depth the parser accepts is checked); nesting too deep for the
 * parser itself (a RangeError, or `yaml`'s RESOURCE_EXHAUSTION) is refused as "its nesting is too deep to check".
 */
export function claudeFilePermissionKeys(path: string, text: string): { ok: true; keys: string[] } | { ok: false; reason: string } {
  const keys = new Set<string>();
  const check = (key: string): void => {
    if (PERMISSION_KEYS.has(foldKey(key))) keys.add(key);
  };
  // A file that cannot be parsed is refused; when it already shows a permission key, that key is the reason.
  const fail = (reason: string): { ok: true; keys: string[] } | { ok: false; reason: string } => (keys.size > 0 ? { ok: true, keys: [...keys] } : { ok: false, reason });
  if (foldPath(path).endsWith(".json")) {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      return fail(error instanceof RangeError ? TOO_DEEP : "it is not valid JSON");
    }
    // An explicit stack, not recursion: a deeply nested value must not overflow the gate's call stack.
    const stack: unknown[] = [value];
    while (stack.length > 0) {
      const v = stack.pop();
      if (Array.isArray(v)) for (const inner of v) stack.push(inner);
      else if (v !== null && typeof v === "object")
        for (const [k, inner] of Object.entries(v)) {
          check(k);
          stack.push(inner);
        }
    }
  } else if (FRONTMATTER_OPEN.test(text)) {
    const front = FRONTMATTER.exec(text);
    if (front === null) return fail("its frontmatter is not closed");
    // The literal spelling of a key, over the frontmatter only: the Markdown body is prose, not configuration.
    const literal = PERMISSION_FRONTMATTER_KEY.exec(front[0])?.[2];
    if (literal !== undefined) keys.add(literal);
    // uniqueKeys: false: the duplicate-key check is quadratic in the number of keys (a large frontmatter would
    // stall the gate), and the walk below reads every key, duplicates included.
    let doc: ReturnType<typeof parseDocument>;
    try {
      doc = parseDocument(front[1] ?? "", { prettyErrors: false, uniqueKeys: false });
    } catch (error) {
      if (error instanceof RangeError) return fail(TOO_DEEP);
      throw error;
    }
    // `yaml` reports its own stack overflow on deep nesting as RESOURCE_EXHAUSTION.
    if (doc.errors.some((e) => e.code === "RESOURCE_EXHAUSTION")) return fail(TOO_DEEP);
    if (doc.errors.length > 0) return fail(`its frontmatter is not valid YAML (${doc.errors[0]?.message.split("\n")[0] ?? "parse error"})`);
    let complexKey = false;
    // An explicit stack over the nodes (yaml's `visit` recurses): every pair's key, at any depth.
    const nodes: unknown[] = [doc.contents];
    while (nodes.length > 0) {
      const node = nodes.pop();
      if (isPair(node)) {
        const key: unknown = node.key;
        if (isScalar(key)) check(String(key.value));
        else if (key !== null) {
          complexKey = true;
          nodes.push(key);
        }
        nodes.push(node.value);
      } else if (isCollection(node)) for (const item of node.items) nodes.push(item);
    }
    if (complexKey) return fail("its frontmatter has a key that is not a plain scalar (an alias or a collection)");
  }
  return { ok: true, keys: [...keys] };
}
/**
 * The package.json scripts that the required Verify job or the gate runs. Their `pre`/`post` variants
 * (npm runs them around the script), the install lifecycle scripts (`npm ci` in the Verify job runs
 * them) and every script one of these calls through `npm run`/`npm test` are protected as well.
 */
export const PROTECTED_PACKAGE_SCRIPTS = ["verify", "merge-pr", "check:policy", "check:ledger", "lint", "typecheck", "test", "build"] as const;
/** Scripts `npm ci` runs for the root project (the Verify job installs with it). */
const INSTALL_LIFECYCLE_SCRIPTS = ["preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare"] as const;
/** The longest go-ahead (`--user-authorized`) the gate takes, in characters. */
export const USER_AUTHORIZATION_MAX = 500;
/**
 * How the user's words are passed on the command line so that they reach the gate verbatim: in single quotes (in
 * double quotes the shell would expand `$`, backticks and `\`), each `'` in them written `'\''`; words that begin
 * with `-` go in the `--user-authorized=<words>` form (a separate value starting with `-` is refused as missing).
 */
export const USER_AUTHORIZATION_QUOTING =
  "put their words in single quotes, each ' in them written as '\\'' (double quotes would let the shell change $, ` and \\), and use --user-authorized='<their words>' when they begin with -";
/**
 * Why `text` cannot be the user's go-ahead for a PR that changes the permission core (`--user-authorized`), or
 * null when it can: the user's words, quoted verbatim, on one line (no line break or other control character),
 * not blank, at most USER_AUTHORIZATION_MAX characters.
 */
export function userAuthorizationProblem(text: string): string | null {
  if (text.trim() === "") return "it is empty";
  if ([...text].length > USER_AUTHORIZATION_MAX) return `it is longer than ${USER_AUTHORIZATION_MAX} characters`;
  if (/[\p{Cc}\u2028\u2029]/u.test(text)) return "it contains a line break or another control character (quote the user's words on one line)";
  return null;
}
/** The files that make up the gate; the copy that runs must equal main's (gate-integrity). */
export const GATE_FILES = ["src/github/merge-readiness.ts", "src/github/merge-pr-cli.ts", "src/quality/graphify-ledger.ts"] as const;
/**
 * The package.json files in the directories of the gate files (src/, src/github/, src/quality/): for a gate
 * file the nearest one is its package scope, so it decides the module `type` and, through a self-referencing
 * `name` + `exports` or through `imports`, which code `zod` is. They are protected whatever they contain; the
 * root package.json is checked field by field (GATE_RUNTIME_MANIFEST_FIELDS).
 */
export const GATE_PACKAGE_SCOPES: readonly string[] = [
  ...new Set(
    GATE_FILES.flatMap((file) => {
      const dirs = file.split("/").slice(0, -1);
      return dirs.map((_, k) => `${dirs.slice(0, k + 1).join("/")}/package.json`);
    }),
  ),
];
/** Rule types that must be active on `main` before the agent merges. */
export const REQUIRED_RULE_TYPES = ["deletion", "non_fast_forward", "pull_request", "required_status_checks"] as const;
/** Check-run conclusions that mean a failed check. */
export const FAILED_CONCLUSIONS = new Set(["failure", "cancelled", "timed_out", "action_required", "stale", "startup_failure"]);
/** Commit-status states that mean a failed status. */
const FAILED_STATUS_STATES = new Set(["failure", "error"]);

const sha = z.string().regex(/^[0-9a-f]{40,64}$/, "commit SHA must be 40-64 lowercase hex characters");

// ---------------------------------------------------------------------------------------------
// GitHub shapes (only the fields read here; extra keys are ignored).

/** `GET repos/{r}/pulls/{n}`. */
export const PullRequestSchema = z.object({
  number: z.number().int().positive(),
  state: z.string(),
  draft: z.boolean(),
  merged: z.boolean(),
  mergeable: z.boolean().nullable(),
  mergeable_state: z.string().nullable(),
  merge_commit_sha: z.string().nullable().optional(),
  /** Number of changed files (GitHub lists at most 3000 of them). */
  changed_files: z.number().int().nonnegative().optional(),
  /** Number of commits (GitHub's list of a PR's commits stops at 250). */
  commits: z.number().int().nonnegative().optional(),
  head: z.object({ sha, ref: z.string(), repo: z.object({ full_name: z.string() }).nullable() }),
  base: z.object({ ref: z.string(), repo: z.object({ full_name: z.string() }) }),
});
export type PullRequest = z.infer<typeof PullRequestSchema>;

/** One entry of `GET repos/{r}/commits/{sha}/check-runs`. */
export const CheckRunSchema = z.object({
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  completed_at: z.string().nullable().optional(),
  /** The GitHub App that created the run: a run is identified by name AND app. */
  app: z.object({ id: z.number().int(), slug: z.string() }).nullable(),
  output: z.object({ title: z.string().nullable().optional(), summary: z.string().nullable().optional() }).nullable().optional(),
  /**
   * The open PRs whose head SHA or head branch matches the run's check suite (GitHub computes this). A run
   * on a commit that only another PR's branch was pushed with does not list this PR.
   */
  pull_requests: z
    .array(z.object({ number: z.number().int(), base: z.object({ repo: z.object({ url: z.string() }).partial().optional() }).partial().optional() }))
    .nullable()
    .optional(),
});
export type CheckRun = z.infer<typeof CheckRunSchema>;

/** One entry of `GET repos/{r}/pulls/{n}/reviews`. */
export const ReviewSchema = z.object({
  user: z.object({ login: z.string() }).nullable(),
  commit_id: z.string().nullable(),
  body: z.string().nullable(),
  submitted_at: z.string().nullable().optional(),
});
export type Review = z.infer<typeof ReviewSchema>;

/** One entry of `GET repos/{r}/pulls/{n}/files`. */
export const ChangedFileSchema = z.object({ filename: z.string(), previous_filename: z.string().optional(), status: z.string().optional() });
export type ChangedFile = z.infer<typeof ChangedFileSchema>;

/** `GET repos/{r}/contents/{path}?ref=<ref>` for a file (JSON, base64 content; files over 1 MB have none). */
export const ContentsFileSchema = z.object({ type: z.literal("file"), encoding: z.literal("base64"), content: z.string() });

/**
 * `GET repos/{r}/git/ref/heads/main`: main's commit, read once per evaluation. Files "on main" are read at
 * this SHA, never at `ref=main`, which a tag named `main` could make ambiguous.
 */
export const MainRefSchema = z.object({ ref: z.literal("refs/heads/main"), object: z.object({ type: z.literal("commit"), sha }) });

/**
 * A file as of the PR head and as of main (text), read only when the PR changes it; `error` when either
 * could not be read (the PR is then refused: fail closed).
 */
export type FilePair = { head: string; main: string } | { error: string };
/** package.json at the head and on main (see FilePair). */
export type PackageJsonPair = FilePair;
/**
 * `GET repos/{r}/git/trees/{head}?recursive=1`: every entry of the head's tree with its git file mode. A
 * truncated tree is refused (fail closed).
 */
export const GitTreeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), mode: z.string(), type: z.string(), sha: z.string() })),
});
/** The git file modes of the head's tree (path → mode), or why they could not be read (the PR is then refused). */
export type HeadTree = { modes: ReadonlyMap<string, string> } | { error: string };
/** One entry of a commit's recursive tree: git file mode, object type (blob, tree, commit) and object id. */
export interface TreeEntry {
  mode: string;
  type: string;
  sha: string;
}
/** A commit's full recursive tree (path → entry), or why it could not be read (fail closed). */
export type CommitTree = { commit: string; entries: ReadonlyMap<string, TreeEntry> } | { commit: string; error: string };
/**
 * What changed between T, the PR's latest commit with a settled Graphify review made for this PR, and the head H,
 * read only when T is not H: GitHub's compare T...H (is T an ancestor of H?) and the full trees of both commits
 * (which paths differ). The head counts as reviewed when the ledger is the only path that differs
 * (onlyLedgerChangedSince).
 */
export interface SinceReviewed {
  compare: RangeCompare;
  reviewedTree: CommitTree;
  headTree: CommitTree;
}
/** Git file modes of ordinary files; any other mode on a changed path (120000 symlink, 160000 submodule) is refused. */
export const REGULAR_FILE_MODES: ReadonlySet<string> = new Set(["100644", "100755"]);
/** A changed file under .claude/ as of the PR head, or why it could not be read (the PR is then refused). */
export type ClaudeFile = { path: string; text: string } | { path: string; error: string };

/** One gate file: the copy that runs (`local`) and main's copy (`main`, null when main has no such file). */
export interface GateFile {
  path: string;
  local: string;
  main: string | null;
}
export const CheckRunsPageSchema = z.object({ total_count: z.number().int().nonnegative(), check_runs: z.array(CheckRunSchema) });

/** One entry of `GET repos/{r}/commits/{sha}/status` (`statuses`, the latest status per context). */
export const CommitStatusSchema = z.object({ context: z.string(), state: z.string() });
export type CommitStatus = z.infer<typeof CommitStatusSchema>;
export const CombinedStatusPageSchema = z.object({ statuses: z.array(CommitStatusSchema) });

/** One entry of `GET repos/{r}/pulls/{n}/comments` (review comments). */
export const ReviewCommentSchema = z.object({
  body: z.string(),
  commit_id: z.string(),
  /** The commit the comment was made on (commit_id moves along with later pushes). */
  original_commit_id: z.string().optional(),
  html_url: z.string().optional(),
});
export type ReviewComment = z.infer<typeof ReviewCommentSchema>;

/** One entry of `GET repos/{r}/pulls/{n}/commits` (oldest first; GitHub lists at most 250). */
export const PullCommitSchema = z.object({ sha });
export type PullCommit = z.infer<typeof PullCommitSchema>;

/** The Graphify app's check runs on one commit of the PR. */
export interface CommitRuns {
  sha: string;
  checkRuns: CheckRun[];
}

/** The Graphify findings ledger in the repository; the gate reads it as of the PR's head. */
export const LEDGER_PATH = "docs/quality/graphify-ledger.json";

/**
 * `GET repos/{r}/compare/{A}...{B}` (only the fields read): whether A is an ancestor of B (status "ahead",
 * behind_by 0, merge base A) and which files changed between them (GitHub lists up to 300). The gate reads
 * T...H (an independent review's last commit T with the head H) and R...T (Graphify's reviewed commit R with T).
 */
export const CompareSchema = z.object({
  status: z.string(),
  ahead_by: z.number().int().nonnegative(),
  behind_by: z.number().int().nonnegative(),
  merge_base_commit: z.object({ sha }),
  files: z.array(ChangedFileSchema).optional(),
});
export type Compare = z.infer<typeof CompareSchema>;
/**
 * A comparison `base`...`head`, or why it failed: an independent review's last commit T with the head H
 * (T...H), or Graphify's reviewed commit R with T (R...T, so that the reviewed range R..T runs forward).
 */
export type RangeCompare = { base: string; head: string; compare: Compare } | { base: string; head: string; error: string };

/** One entry of `GET repos/{r}/rules/branches/main` (the rules active on the branch). */
export const BranchRuleSchema = z.object({ type: z.string(), parameters: z.unknown().optional() });
export type BranchRule = z.infer<typeof BranchRuleSchema>;
const RequiredStatusChecksParameters = z.object({
  required_status_checks: z.array(z.object({ context: z.string(), integration_id: z.number().int().nullable().optional() })),
});

// ---------------------------------------------------------------------------------------------
// Evaluation

export interface MergeReadinessInput {
  pr: PullRequest;
  /** The head SHA (or a prefix of at least 7 hex characters) the caller expects to merge. */
  expectedHead?: string | undefined;
  /** Every check run on the PR's head SHA (the latest run per check, as GitHub lists them by default). */
  checkRuns: CheckRun[];
  /**
   * Every run of the Graphify app on the head, superseded ones included (`filter=all`): a re-run that is
   * queued or says "Not reviewed" must not hide an earlier completed review of the head. Joined with the
   * Graphify runs of `checkRuns` for the head's review (graphifyOfHead) only.
   */
  headGraphifyRuns?: CheckRun[] | undefined;
  /**
   * The Graphify app's check runs on the PR's other commits, newest first (the head's come from
   * `checkRuns`; an entry for the head is ignored). The CLI reads them only until one holds a settled review.
   */
  prCommitRuns?: CommitRuns[] | undefined;
  /** The latest commit status per context on the head SHA (none when the repository uses only check runs). */
  statuses?: CommitStatus[];
  /** Every review on the PR (read BEFORE the review comments, so a review seen has its comments seen). */
  reviews: Review[];
  /** Every review comment on the PR. */
  reviewComments: ReviewComment[];
  /** Every file the PR changes. */
  changedFiles: ChangedFile[];
  /** The gate files as they run and as they are on main. */
  gateFiles: GateFile[];
  /** package.json at the head and on main; needed only when the PR changes package.json (missing → refused). */
  packageJson?: PackageJsonPair | undefined;
  /** package-lock.json at the head and on main; needed only when the PR changes it (missing → refused). */
  packageLock?: FilePair | undefined;
  /** Every changed (not removed) file under a .claude/ directory, as of the head (missing → refused). */
  claudeFiles?: ClaudeFile[] | undefined;
  /** The git file modes of the head's tree; needed when the PR adds or changes any file (missing → refused). */
  headTree?: HeadTree | undefined;
  /** The rules active on `main`. */
  rules: BranchRule[];
  /** The Graphify findings ledger as of the PR's head. */
  ledger: Ledger;
  /**
   * What changed between the PR's latest commit with a settled Graphify review made for this PR (T) and the head;
   * needed only when T is not the head (missing → the head does not count as reviewed through T).
   */
  sinceReviewed?: SinceReviewed | undefined;
  /**
   * For each independent review in the ledger for this PR whose last commit is not the head: that commit compared
   * with the head and Graphify's reviewed commit compared with it; used only with the user's go-ahead
   * (`userAuthorization`), when Graphify's counted review is of an older commit; a missing one refuses.
   */
  reviewCompares?: RangeCompare[] | undefined;
  /**
   * The user's explicit go-ahead for this PR and this head, given in the conversation and quoted verbatim
   * (`--user-authorized`, NEXORA-OP-1 §2.5), valid only with `expectedHead` equal to the full head SHA (not a
   * prefix). It lifts exactly two refusals: protected-paths (a PR that changes the permission core) and, in
   * graphify-reviewed, the head without a Graphify review of its own, which an independent review recorded in the
   * ledger then covers (a record never counts without it: the PR writes the ledger itself, GF-0047). Every other
   * condition is unchanged. GitHub cannot tell the agent from the user (the agent acts with the user's account),
   * so the go-ahead lives in the conversation; the CLI records it on the PR.
   */
  userAuthorization?: string | undefined;
  /** The time of the evaluation (Graphify's settle period is measured against it). */
  now: Date;
}

export interface MergeCondition {
  id: string;
  ok: boolean;
  detail: string;
}

export interface MergeReadiness {
  ready: boolean;
  conditions: MergeCondition[];
  /** Not ready, but only for reasons that can clear by waiting (checks or GitHub still computing). */
  retryable: boolean;
  /**
   * Which commit's Graphify review counted (null: none) and whether it is the head's. When it is not, the PR is
   * ready only when the ledger is the only path changed since that commit, or on the user's explicit go-ahead
   * with an independent review of the changes since recorded in the ledger (NEXORA-OP-1 §2.5, §11): Graphify does
   * not review a merged PR, so its review of the head can no longer come after the merge.
   */
  graphify: { reviewedCommit: string | null; headReviewed: boolean };
}

/** True for the check run that the Graphify app itself posts (a same-named run from another app is a look-alike). */
export function isGraphifyRun(r: CheckRun): boolean {
  return r.name === GRAPHIFY_CHECK && r.app?.id === GRAPHIFY_APP.id;
}

/** The states of the Graphify app's run on the head that do not hold the merge (it is not a required check). */
export const GRAPHIFY_WAITING_STATES: ReadonlySet<string> = new Set(["queued", "in_progress"]);

/** The PR a review of an older commit must belong to (see graphifyReviewOf). */
export interface ReviewedPr {
  number: number;
  /** "owner/repo" of the PR's base repository. */
  repo: string;
}

/**
 * True when a Graphify run on `commit` belongs to `pr`: GitHub lists the PR in the run's pull_requests (its
 * check suite was pushed with the PR's branch or the commit is the PR's head), or Graphify posted a review
 * of `commit` on this PR. A commit the PR shares with another PR, reviewed only while Graphify reviewed that
 * other PR, does not qualify: Graphify never reviewed this PR's changes there.
 */
export function graphifyRunBelongsTo(pr: ReviewedPr, commit: string, run: CheckRun, reviews: readonly Review[]): boolean {
  const repoUrl = `/repos/${pr.repo}`.toLowerCase();
  // The entry must name this repository: GitHub always gives base.repo.url, so an entry without it is not
  // trusted as a link to this PR (a same-numbered PR elsewhere would otherwise count; GF-0044).
  const listed = (run.pull_requests ?? []).some((p) => p.number === pr.number && p.base?.repo?.url !== undefined && p.base.repo.url.toLowerCase().endsWith(repoUrl));
  return listed || reviews.some((r) => r.user?.login === GRAPHIFY_BOT && r.commit_id === commit);
}

/** A positive finding count in a Graphify run's title or summary ("9 open", "2 P1", "2 issues found", "Fix before merging"). */
const FINDING_COUNT = /\b[1-9]\d*\s+(?:open|P\d|issues?|findings?|bugs?|problems?)\b/i;
const FIX_VERDICT = /\bfix before merg/i;
/** The title of a Graphify run that did not review the commit ("Not reviewed: a newer commit was pushed"). */
const NOT_REVIEWED = /^not reviewed\b/i;
/**
 * The title of a completed Graphify run that carries its review verdict, a merge-confidence score out of 5
 * ("2/5 · Fix before merging · High impact", "5/5 · Safe to merge"). Only such a run is a finished review. Every
 * other completed run is not: "Not reviewed: …", and the placeholder "Review started for this commit" that
 * Graphify completes (neutral) when its 30-minute wait ends, while the review itself runs in a newer run of the
 * same commit (its summary: "The review's result is in the newer Graphify check").
 */
const REVIEW_VERDICT = /^\s*[0-5]\s*\/\s*5(?![\d/])/;
/** True when a completed Graphify run is a finished review: its title carries Graphify's verdict (REVIEW_VERDICT). */
export function isGraphifyVerdict(run: CheckRun): boolean {
  return REVIEW_VERDICT.test(run.output?.title ?? "");
}

/** The state of Graphify's review of one commit. */
export type GraphifyReviewState =
  | { reviewed: true; run: CheckRun; inline: boolean; detail: string }
  | {
      reviewed: false;
      detail: string;
      retryable: boolean;
      /**
       * A completed Graphify run that is an actual review of the commit exists, unfinished only because it is
       * settling or its inline-findings review is missing. On the head, such a review is never bypassed by
       * an older commit's review: its findings must be read and triaged.
       */
      completedReview: boolean;
    };

/**
 * Whether Graphify finished reviewing `commit`. A completed run alone is not a finished review: the run must
 * come from the Graphify app, conclude success or neutral, be an actual review whose title carries Graphify's
 * verdict (isGraphifyVerdict; not "Not reviewed: a newer commit was pushed" nor the placeholder "Review started
 * for this commit"), have completed at least GRAPHIFY_SETTLE_MS ago (Graphify posts its inline findings
 * seconds AFTER the run completes) and, when it reports findings, Graphify's inline-findings review of this
 * commit must exist. `retryable`: the review can still arrive by waiting (a run is queued, running or settling).
 * With `pr`, only runs that belong to that PR count (graphifyRunBelongsTo): the gate passes it for every
 * commit, the head included (a review made only for another PR that shares the commit does not count).
 */
export function graphifyReviewOf(commit: string, runs: readonly CheckRun[], reviews: readonly Review[], now: Date, pr?: ReviewedPr): GraphifyReviewState {
  const appRuns = runs.filter(isGraphifyRun);
  const graphifyRuns = pr === undefined ? appRuns : appRuns.filter((r) => graphifyRunBelongsTo(pr, commit, r, reviews));
  if (graphifyRuns.length === 0 && appRuns.length > 0)
    return { reviewed: false, detail: `Graphify run(s) not linked to PR #${pr?.number ?? "?"} (a review made for another PR does not count)`, retryable: false, completedReview: false };
  const running = graphifyRuns.filter((r) => r.status !== "completed");
  const runningNote = running.length ? `; ${running.map((r) => r.status).join(", ")} (it starts once pushes stop for 30 minutes)` : "";
  if (graphifyRuns.length === 0) return { reviewed: false, detail: "no Graphify run", retryable: false, completedReview: false };
  const completedMs = (r: CheckRun): number => (r.completed_at ? Date.parse(r.completed_at) : NaN);
  // The newest completed run that carries a review verdict; a run without one ("Not reviewed", the "Review
  // started for this commit" placeholder) only when there is none, and then it is never a review. A later run
  // without a verdict (a re-run that hit a limit) does not undo a review of the same commit: its findings stand.
  const finished = graphifyRuns
    .filter((r) => r.status === "completed" && (r.conclusion === "success" || r.conclusion === "neutral"))
    .sort((a, b) => (completedMs(b) || 0) - (completedMs(a) || 0));
  const latest = finished.find(isGraphifyVerdict) ?? finished[0];
  if (latest === undefined) {
    if (running.length > 0)
      return { reviewed: false, detail: running.map((r) => r.status).join(", ") + " (it starts once pushes stop for 30 minutes)", retryable: true, completedReview: false };
    const concluded = graphifyRuns.map((r) => r.conclusion ?? "none").join(", ");
    return { reviewed: false, detail: `concluded ${concluded}`, retryable: false, completedReview: false };
  }
  const title = latest.output?.title ?? "";
  const summary = latest.output?.summary ?? "";
  const age = now.getTime() - completedMs(latest);
  const reportsFindings = FINDING_COUNT.test(summary) || FINDING_COUNT.test(title) || FIX_VERDICT.test(title) || FIX_VERDICT.test(summary);
  const inline = reviews.some((r) => r.user?.login === GRAPHIFY_BOT && r.commit_id === commit && (r.body ?? "").includes(GRAPHIFY_INLINE_REVIEW_MARKER));
  if (!isGraphifyVerdict(latest))
    return {
      reviewed: false,
      detail: `${NOT_REVIEWED.test(title) ? "not reviewed" : "no completed run carries a review verdict (a score out of 5), so it is not a finished review"}: "${title}"${runningNote}`,
      retryable: running.length > 0,
      completedReview: false,
    };
  if (!(age >= GRAPHIFY_SETTLE_MS))
    return {
      reviewed: false,
      detail: `completed ${Number.isNaN(age) ? "at an unknown time" : `${Math.max(0, Math.round(age / 1000))} s ago`}; its findings are posted after the run, so the review counts ${GRAPHIFY_SETTLE_MS / 60000} minutes after completion${runningNote}`,
      retryable: !Number.isNaN(age) || running.length > 0,
      completedReview: true,
    };
  if (reportsFindings && !inline)
    return {
      reviewed: false,
      detail: `reports findings ("${title}") but its inline-findings review of this commit is missing: read the PR${runningNote}`,
      retryable: running.length > 0,
      completedReview: true,
    };
  return { reviewed: true, run: latest, inline, detail: `${latest.conclusion}: "${title}"${inline ? "; inline findings read" : ""}` };
}

/**
 * Graphify's review of the PR's head, made for `pr` (`state`), and whether an older commit's review may count
 * instead (`olderMayCount`): only while the head has no completed review at all, i.e. no Graphify run, a
 * queued or in-progress one, or completed ones without a review verdict ("Not reviewed", "Review started for this
 * commit"). A completed review of the head, which may report
 * findings, is never bypassed: not while it settles or lacks its inline-findings review, and not when GitHub
 * does not link it to this PR (fail closed). `retryable`: waiting can change the outcome.
 */
export function graphifyOfHead(
  head: string,
  runs: readonly CheckRun[],
  reviews: readonly Review[],
  now: Date,
  pr: ReviewedPr,
): { state: GraphifyReviewState; olderMayCount: boolean; retryable: boolean } {
  const own = graphifyReviewOf(head, runs, reviews, now, pr);
  if (own.reviewed) return { state: own, olderMayCount: false, retryable: false };
  const any = graphifyReviewOf(head, runs, reviews, now);
  const appRuns = runs.filter(isGraphifyRun);
  const unlinked = appRuns.length > 0 && !appRuns.some((r) => graphifyRunBelongsTo(pr, head, r, reviews));
  // Runs GitHub does not link to this PR: what they are (queued, settling, …) still decides whether waiting helps.
  const state: GraphifyReviewState = unlinked && !any.reviewed ? { ...any, detail: `${any.detail}; ${own.detail}` } : own;
  const completed = own.completedReview || any.reviewed || any.completedReview;
  return { state, olderMayCount: !completed, retryable: state.reviewed ? false : state.retryable };
}

/** The directories that hold the ledger (`docs`, `docs/quality`): their tree objects change with it. */
const LEDGER_DIRS: readonly string[] = LEDGER_PATH.split("/")
  .slice(0, -1)
  .map((_, k, parts) => parts.slice(0, k + 1).join("/"));

/**
 * Whether the head H counts as reviewed through T, the PR's latest commit with a settled Graphify review made for
 * this PR (NEXORA-OP-1 §2.5, §11): T is an ancestor of H (compare T...H: status "ahead", behind_by 0, ahead_by > 0,
 * merge base T) and the ONLY path that differs between T's tree and H's tree is the ledger (recording the triage of
 * T's review changes the head). The trees are compared, not commit messages or GitHub's file list: every path of
 * either tree must be the same entry (mode, type, object id) on both sides, except the ledger, which must be an
 * ordinary file of the same mode on both sides, and the directories that hold it, which must stay directories
 * (their object ids change with the ledger). Any other added, removed, modified or mode-changed path, a rename
 * (the ledger's included), a symbolic link or a submodule breaks it. A tree that could not be read, a comparison
 * that failed or was made for other commits refuses (fail closed).
 */
export function onlyLedgerChangedSince(reviewed: string, head: string, since: SinceReviewed | undefined): { ok: boolean; detail: string } {
  const r = reviewed.slice(0, 7);
  if (since === undefined) return { ok: false, detail: `what changed after ${r} was not read` };
  const c = since.compare;
  if (c.base !== reviewed || c.head !== head) return { ok: false, detail: `${r} was not compared with the head` };
  if ("error" in c) return { ok: false, detail: `comparing ${r} with the head failed (${c.error})` };
  const { compare } = c;
  if (compare.status !== "ahead" || compare.behind_by !== 0 || compare.ahead_by === 0 || compare.merge_base_commit.sha !== reviewed)
    return { ok: false, detail: `${r} is not an ancestor of the head (compare status ${compare.status}, ahead ${compare.ahead_by}, behind ${compare.behind_by})` };
  const trees: ReadonlyMap<string, TreeEntry>[] = [];
  for (const [tree, commit, name] of [
    [since.reviewedTree, reviewed, r],
    [since.headTree, head, "the head"],
  ] as const) {
    if (tree.commit !== commit) return { ok: false, detail: `the tree of ${name} was not read` };
    if ("error" in tree) return { ok: false, detail: `the tree of ${name} could not be read (${tree.error})` };
    trees.push(tree.entries);
  }
  const [before = new Map<string, TreeEntry>(), after = new Map<string, TreeEntry>()] = trees;
  const differing: string[] = [];
  let ledgerChanged = false;
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(path);
    const b = after.get(path);
    if (a !== undefined && b !== undefined && a.mode === b.mode && a.type === b.type && a.sha === b.sha) continue;
    if (a === undefined || b === undefined) {
      differing.push(`${path} (${a === undefined ? "added" : "removed"})`);
      continue;
    }
    if (a.mode !== b.mode || a.type !== b.type) {
      differing.push(`${path} (mode ${a.mode} ${a.type} → ${b.mode} ${b.type})`);
      continue;
    }
    if (path === LEDGER_PATH && a.type === "blob" && REGULAR_FILE_MODES.has(a.mode)) {
      ledgerChanged = true;
      continue;
    }
    if (LEDGER_DIRS.includes(path) && a.type === "tree") continue;
    differing.push(`${path} (modified)`);
  }
  if (differing.length > 0)
    return {
      ok: false,
      detail: `paths other than ${LEDGER_PATH} differ between ${r} and the head: ${differing.slice(0, 5).join(", ")}${differing.length > 5 ? `, … (${differing.length})` : ""}`,
    };
  return {
    ok: true,
    detail: ledgerChanged ? `the only path that differs between ${r}'s tree and the head's is ${LEDGER_PATH}` : `the head's tree is identical to ${r}'s`,
  };
}

/**
 * Whether the ledger at the head records an independent review that covers the changes Graphify did not
 * review (NEXORA-OP-1 §11). Such a record is written by the PR itself, so on its own it proves nothing (GF-0047):
 * the gate consults it only on the user's explicit go-ahead for the PR and its head (`--user-authorized`).
 * Graphify's counted review is of `reviewed` (R), the head `head` (H) has none of
 * its own. It needs a record for this PR with graphifyReviewedCommit R (verdict clean, by the schema) and
 * reviewedThrough T, where T is H, or T is an ancestor of H (GitHub's compare T...H: status "ahead",
 * behind_by 0, merge base T) and the only file changed between T and H is the ledger itself (recording the
 * review changes the head; nothing else may change after T), and R is an ancestor of T (compare R...T: status
 * "ahead", behind_by 0, merge base R), so that the reviewed range R..T is a real forward range: a record whose
 * T comes before R (or beside it) would leave R..H, e.g. a revert of R's changes, reviewed by nobody.
 * (When T is H, R is a commit of the PR and so an ancestor of H.) A missing or failed comparison refuses.
 */
export function independentReviewCovers(
  pr: number,
  reviewed: string,
  head: string,
  ledger: Ledger,
  compares: readonly RangeCompare[],
): { ok: true; detail: string } | { ok: false; detail: string } {
  const forPr = ledger.independentReviews.filter((r) => r.pr === pr);
  const records = forPr.filter((r) => r.graphifyReviewedCommit === reviewed);
  const short = (s: string): string => s.slice(0, 7);
  if (records.length === 0) {
    const others = forPr.map((r) => `${short(r.graphifyReviewedCommit)}..${short(r.reviewedThrough)}`);
    return { ok: false, detail: `none is recorded for PR #${pr} from ${short(reviewed)}${others.length ? ` (the ledger has ${others.join(", ")} for it)` : ""}` };
  }
  const exact = records.find((r) => r.reviewedThrough === head);
  if (exact !== undefined) return { ok: true, detail: `reviewed ${short(reviewed)}..${short(head)} (${exact.reviewedAt}, ${exact.findings} finding(s) resolved)` };
  const problems: string[] = [];
  for (const record of records) {
    const through = record.reviewedThrough;
    const range = `${short(reviewed)}..${short(through)}`;
    const c = compares.find((x) => x.base === through && x.head === head);
    if (c === undefined) {
      problems.push(`${range}: ${short(through)} was not compared with the head`);
      continue;
    }
    if ("error" in c) {
      problems.push(`${range}: comparing ${short(through)} with the head failed (${c.error})`);
      continue;
    }
    const { compare } = c;
    if (compare.status !== "ahead" || compare.behind_by !== 0 || compare.ahead_by === 0 || compare.merge_base_commit.sha !== through) {
      problems.push(`${range}: ${short(through)} is not an ancestor of the head (compare status ${compare.status}, ahead ${compare.ahead_by}, behind ${compare.behind_by})`);
      continue;
    }
    const files = compare.files;
    if (files === undefined) {
      problems.push(`${range}: GitHub did not list the files changed after ${short(through)}`);
      continue;
    }
    const others = files.filter((f) => f.filename !== LEDGER_PATH || f.previous_filename !== undefined || f.status !== "modified");
    if (files.length !== 1 || others.length > 0) {
      const listed = (others.length ? others : files).map((f) => f.filename);
      problems.push(`${range}: after ${short(through)} ${files.length === 0 ? "no file is listed as changed" : `files other than the ledger changed (${listed.slice(0, 5).join(", ")}${listed.length > 5 ? ", …" : ""})`}`);
      continue;
    }
    const forward = compares.find((x) => x.base === reviewed && x.head === through);
    if (forward === undefined) {
      problems.push(`${range}: ${short(reviewed)} was not compared with ${short(through)}`);
      continue;
    }
    if ("error" in forward) {
      problems.push(`${range}: comparing ${short(reviewed)} with ${short(through)} failed (${forward.error})`);
      continue;
    }
    const f = forward.compare;
    if (f.status !== "ahead" || f.behind_by !== 0 || f.ahead_by === 0 || f.merge_base_commit.sha !== reviewed) {
      problems.push(
        `${range}: ${short(reviewed)} is not an ancestor of ${short(through)}, so the recorded range does not run forward from Graphify's review (compare status ${f.status}, ahead ${f.ahead_by}, behind ${f.behind_by})`,
      );
      continue;
    }
    return { ok: true, detail: `reviewed ${range} (${record.reviewedAt}, ${record.findings} finding(s) resolved); only ${LEDGER_PATH} changed after ${short(through)}` };
  }
  return { ok: false, detail: problems.join("; ") };
}

/** The condition ids, in evaluation order. */
export const CONDITION_IDS = [
  "pr-open",
  "base-main",
  "same-repo",
  "head-pinned",
  "gate-integrity",
  "protected-paths",
  "server-rules",
  "checks-complete",
  "verify-green",
  "no-failed-checks",
  "graphify-reviewed",
  "graphify-triaged",
  "mergeable",
] as const;

const FINDING_MARKER = "graphify-finding:v1";
const FINDING_KEY = /<!--\s*graphify-finding:v1\s+key=([0-9a-f]+)/g;
const GRAPHIFY_KEY = /^[0-9a-f]{16,128}$/;

export function evaluateMergeReadiness(input: MergeReadinessInput): MergeReadiness {
  const { pr, checkRuns, reviewComments, rules, ledger } = input;
  const statuses = input.statuses ?? [];
  const head = pr.head.sha;
  const conditions: (MergeCondition & { retryable: boolean })[] = [];
  const add = (id: (typeof CONDITION_IDS)[number], ok: boolean, detail: string, retryable = false): void => {
    conditions.push({ id, ok, detail, retryable: !ok && retryable });
  };

  // pr-open
  if (pr.merged) add("pr-open", false, `PR #${pr.number} is already merged`);
  else if (pr.state !== "open") add("pr-open", false, `PR #${pr.number} is ${pr.state}`);
  else if (pr.draft) add("pr-open", false, `PR #${pr.number} is a draft`);
  else add("pr-open", true, `PR #${pr.number} is open and not a draft`);

  // base-main
  add("base-main", pr.base.ref === "main", pr.base.ref === "main" ? "base is main" : `base is ${pr.base.ref}, not main`);

  // same-repo
  const headRepo = pr.head.repo?.full_name;
  const baseRepo = pr.base.repo.full_name;
  add(
    "same-repo",
    headRepo !== undefined && headRepo === baseRepo,
    headRepo === undefined ? "the head repository no longer exists" : headRepo === baseRepo ? `head is in ${baseRepo}` : `head is in ${headRepo}, a fork of ${baseRepo}: fork PRs are not merged`,
  );

  // head-pinned
  const expected = input.expectedHead?.toLowerCase();
  if (expected === undefined) add("head-pinned", true, `no expected head given; merging exactly ${head}`);
  else if (!/^[0-9a-f]{7,64}$/.test(expected)) add("head-pinned", false, `expected head "${input.expectedHead}" is not 7-64 hex characters`);
  else if (head.startsWith(expected)) add("head-pinned", true, `head ${head} matches ${expected}`);
  else add("head-pinned", false, `head is ${head}, not the expected ${expected}: the branch moved`);

  // gate-integrity: the gate that judges a PR is main's, not one the PR (or the working tree) changed.
  const { gateFiles } = input;
  const onMain = gateFiles.filter((f) => f.main !== null);
  const differing = onMain.filter((f) => f.main !== f.local).map((f) => f.path);
  const missingLocal = GATE_FILES.filter((p) => !gateFiles.some((f) => f.path === p));
  if (missingLocal.length > 0) add("gate-integrity", false, `gate files not checked: ${missingLocal.join(", ")}`);
  else if (onMain.length === 0) add("gate-integrity", true, "main has no gate yet (bootstrap): this run's gate is the one being introduced");
  else if (onMain.length < gateFiles.length || differing.length > 0)
    add(
      "gate-integrity",
      false,
      `the gate that runs differs from main's (${[...differing, ...gateFiles.filter((f) => f.main === null).map((f) => `${f.path} not on main`)].join(", ")}): run it from an up-to-date, unmodified checkout of main`,
    );
  else add("gate-integrity", true, `the gate that runs is main's (${gateFiles.length} files identical)`);

  // protected-paths: PRs that change the permission core (the policy, the permission settings, the guard
  // hook, check:policy, the Verify workflow, the gate and what decides which code it runs, the scripts Verify
  // and the gate run, permission keys in .claude/ files) need the user's explicit go-ahead for the PR and its
  // head (userAuthorization with expectedHead). It lifts this condition and, in graphify-reviewed, lets an
  // independent review recorded in the ledger cover a head Graphify did not review (a record alone never counts,
  // GF-0047); nothing else.
  const paths = [...new Set(input.changedFiles.flatMap((f) => [f.filename, ...(f.previous_filename ? [f.previous_filename] : [])]))];
  const touched = paths.filter(isProtectedPath);
  const notes: string[] = [];
  /** A path that folds to `name` but is not exactly `name` would replace it on a case-insensitive checkout. */
  const variants = (name: string): string[] => paths.filter((p) => p !== name && foldPath(p) === name);
  for (const name of [PACKAGE_JSON, PACKAGE_LOCK]) for (const v of variants(name)) touched.push(`${v} (a case variant of ${name})`);
  if (paths.includes(PACKAGE_JSON)) {
    const scripts = changedProtectedScripts(input.packageJson);
    const runtime = changedGateRuntimeManifest(input.packageJson);
    if (!scripts.ok) touched.push(`${PACKAGE_JSON} (its scripts could not be checked: ${scripts.reason})`);
    else if (!runtime.ok) touched.push(`${PACKAGE_JSON} (could not be checked: ${runtime.reason})`);
    else {
      if (scripts.changed.length > 0) touched.push(`${PACKAGE_JSON} (scripts ${scripts.changed.join(", ")})`);
      if (runtime.changed.length > 0) touched.push(`${PACKAGE_JSON} (gate runtime: ${runtime.changed.join(", ")})`);
      if (scripts.changed.length + runtime.changed.length === 0) notes.push(`${PACKAGE_JSON} changes no script that Verify or the gate runs and nothing the gate loads`);
    }
  }
  if (paths.includes(PACKAGE_LOCK)) {
    const lock = changedGateRuntimeLock(input.packageLock);
    if (!lock.ok) touched.push(`${PACKAGE_LOCK} (could not be checked: ${lock.reason})`);
    else if (lock.changed.length > 0) touched.push(`${PACKAGE_LOCK} (gate runtime: ${lock.changed.join(", ")})`);
    else notes.push(`${PACKAGE_LOCK} changes nothing the gate loads, no install script and no tool's bin`);
  }
  const claudePaths = input.changedFiles.filter((f) => f.status !== "removed" && isClaudeFile(f.filename)).map((f) => f.filename);
  for (const path of [...new Set(claudePaths)]) {
    if (isProtectedPath(path)) continue;
    const file = (input.claudeFiles ?? []).find((f) => f.path === path);
    if (file === undefined) touched.push(`${path} (not read: it could not be checked for permission keys)`);
    else if ("error" in file) touched.push(`${path} (could not be checked for permission keys: ${file.error})`);
    else {
      const result = claudeFilePermissionKeys(path, file.text);
      if (!result.ok) touched.push(`${path} (could not be checked for permission keys: ${result.reason})`);
      else if (result.keys.length > 0) touched.push(`${path} (permission key ${result.keys.map((k) => `"${k}"`).join(", ")})`);
    }
  }
  if (claudePaths.length > 0 && touched.length === 0) notes.push(`no changed .claude/ file carries a permission key`);
  // Symbolic links and submodules: a link checked out in place of a directory (src/node_modules → vendor/,
  // sub/.claude → elsewhere/) puts files that no protected path names where Node or Claude Code reads them.
  // Every added or changed path must be an ordinary file in the head's tree.
  const present = [...new Set(input.changedFiles.filter((f) => f.status !== "removed").map((f) => f.filename))];
  if (present.length > 0) {
    const tree = input.headTree;
    if (tree === undefined) touched.push(`the head's file modes (not read: symbolic links could not be ruled out)`);
    else if ("error" in tree) touched.push(`the head's file modes (could not be read: ${tree.error})`);
    else {
      const odd = present.flatMap((path) => {
        const mode = tree.modes.get(path);
        if (mode === undefined) return [`${path} (not in the head's tree: its file mode could not be checked)`];
        if (REGULAR_FILE_MODES.has(mode)) return [];
        return [`${path} (${mode === "120000" ? "a symbolic link" : mode === "160000" ? "a submodule" : `file mode ${mode}`})`];
      });
      touched.push(...odd);
      if (odd.length === 0) notes.push("every added or changed path is an ordinary file (no symbolic link or submodule)");
    }
  }
  const packageNote = notes.length ? `; ${notes.join("; ")}` : "";
  const expectedFiles = pr.changed_files;
  if (expectedFiles === undefined)
    add("protected-paths", false, "GitHub did not report the number of changed files: the PR cannot be checked for protected paths");
  else if (input.changedFiles.length < expectedFiles)
    add("protected-paths", false, `GitHub listed ${input.changedFiles.length} of ${expectedFiles} changed files: the PR cannot be checked for protected paths`);
  else if (touched.length === 0) add("protected-paths", true, `none of the ${input.changedFiles.length} changed file(s) is in the permission core${packageNote}`);
  else {
    const goAhead = input.userAuthorization;
    const problem = goAhead === undefined ? null : userAuthorizationProblem(goAhead);
    const ask = `report the final head to the user, ask for an explicit go-ahead for PR #${pr.number} at head ${head}, and re-run with --head ${head} --user-authorized '<their words, verbatim>' (${USER_AUTHORIZATION_QUOTING}; NEXORA-OP-1 §2.5)`;
    if (goAhead === undefined) add("protected-paths", false, `changes protected paths (${touched.join(", ")}): needs the user's explicit go-ahead for this PR and this head: ${ask}`);
    else if (problem !== null) add("protected-paths", false, `changes protected paths (${touched.join(", ")}); the go-ahead given cannot be used (${problem}): ${ask}`);
    else if (expected === undefined)
      add("protected-paths", false, `changes protected paths (${touched.join(", ")}); a go-ahead binds to one head, so it needs --head: ${ask}`);
    else if (expected !== head)
      // A prefix (head-pinned accepts one) is not one head: a commit pushed after the go-ahead could share it.
      add(
        "protected-paths",
        false,
        `changes protected paths (${touched.join(", ")}); a go-ahead binds to one head, so --head must be the full head SHA (${head}), not "${expected}": ${ask}`,
      );
    else
      add(
        "protected-paths",
        true,
        `changes protected paths (${touched.join(", ")}); accepted on the user's explicit go-ahead for PR #${pr.number} at head ${head}, given in the conversation: ${JSON.stringify(goAhead)} (NEXORA-OP-1 §2.5)`,
      );
  }

  // server-rules
  const types = new Set(rules.map((r) => r.type));
  const missingTypes = REQUIRED_RULE_TYPES.filter((t) => !types.has(t));
  const requiredChecks = rules
    .filter((r) => r.type === "required_status_checks")
    .flatMap((r) => {
      const p = RequiredStatusChecksParameters.safeParse(r.parameters);
      return p.success ? p.data.required_status_checks : [];
    });
  const verifyRule = requiredChecks.find((c) => c.context === VERIFY_CHECK);
  const verifyRequired = verifyRule !== undefined;
  // The app whose Verify run counts: the one the ruleset pins, else GitHub Actions.
  const verifyAppId = verifyRule?.integration_id ?? GITHUB_ACTIONS_APP_ID;
  const ruleProblems = [...(missingTypes.length ? [`missing rules: ${missingTypes.join(", ")}`] : []), ...(verifyRequired ? [] : [`"${VERIFY_CHECK}" is not a required status check`])];
  add(
    "server-rules",
    ruleProblems.length === 0,
    ruleProblems.length === 0 ? `main is protected (${REQUIRED_RULE_TYPES.join(", ")}; "${VERIFY_CHECK}" required)` : `server-side protection of main is incomplete: ${ruleProblems.join("; ")}`,
  );

  // checks-complete: every check except the Graphify app's own run, which is not a required check (a
  // queued/in-progress Graphify review of the head does not hold the merge; graphify-reviewed decides).
  const graphifyWaiting = (r: CheckRun): boolean => isGraphifyRun(r) && GRAPHIFY_WAITING_STATES.has(r.status);
  const pendingRuns = checkRuns.filter((r) => r.status !== "completed" && !graphifyWaiting(r));
  const graphifyRunningOnHead = checkRuns.filter(graphifyWaiting);
  const pendingStatuses = statuses.filter((s) => s.state === "pending");
  const pendingCount = pendingRuns.length + pendingStatuses.length;
  const graphifyRunningNote = graphifyRunningOnHead.length ? `; the Graphify app's run on the head is ${graphifyRunningOnHead.map((r) => r.status).join(", ")} (not a required check)` : "";
  add(
    "checks-complete",
    pendingCount === 0,
    pendingCount === 0
      ? `all ${checkRuns.length - graphifyRunningOnHead.length} check run(s)${statuses.length ? ` and ${statuses.length} status(es)` : ""} completed${graphifyRunningNote}`
      : `still running: ${[...pendingRuns.map((r) => `${r.name} (${r.status})`), ...pendingStatuses.map((s) => `${s.context} (status pending)`)].join(", ")}`,
    true,
  );

  // verify-green: only runs from the app the ruleset requires count; a same-named run from another app fails.
  const appOf = (r: CheckRun): string => (r.app ? `${r.app.slug} (${r.app.id})` : "no app");
  const verifyNamed = checkRuns.filter((r) => r.name === VERIFY_CHECK);
  const verifyRuns = verifyNamed.filter((r) => r.app?.id === verifyAppId);
  const verifyImpostors = verifyNamed.filter((r) => r.app?.id !== verifyAppId);
  const verifyBad = verifyRuns.filter((r) => r.status === "completed" && r.conclusion !== "success");
  const verifyPending = verifyRuns.filter((r) => r.status !== "completed");
  const notYet = "if the head was pushed moments ago, GitHub may not have created the run yet: wait and run again";
  if (verifyImpostors.length > 0)
    add("verify-green", false, `"${VERIFY_CHECK}" run(s) from an app other than the required one (${verifyAppId}): ${verifyImpostors.map(appOf).join(", ")}`);
  else if (verifyRuns.length === 0) add("verify-green", false, `no "${VERIFY_CHECK}" run on ${head.slice(0, 7)} (${notYet})`);
  else if (verifyBad.length > 0) add("verify-green", false, `${verifyBad.length} of ${verifyRuns.length} "${VERIFY_CHECK}" run(s) did not succeed (${verifyBad.map((r) => r.conclusion ?? "none").join(", ")})`);
  else if (verifyPending.length > 0) add("verify-green", false, `${verifyPending.length} of ${verifyRuns.length} "${VERIFY_CHECK}" run(s) still running`, true);
  else add("verify-green", true, `${verifyRuns.length} "${VERIFY_CHECK}" run(s), all success`);

  // no-failed-checks
  const failedRuns = checkRuns.filter((r) => r.status === "completed" && r.conclusion !== null && FAILED_CONCLUSIONS.has(r.conclusion));
  const failedStatuses = statuses.filter((s) => FAILED_STATUS_STATES.has(s.state));
  add(
    "no-failed-checks",
    failedRuns.length + failedStatuses.length === 0,
    failedRuns.length + failedStatuses.length === 0
      ? "no failed check runs or statuses"
      : `failed: ${[...failedRuns.map((r) => `${r.name} (${r.conclusion})`), ...failedStatuses.map((s) => `${s.context} (status ${s.state})`)].join(", ")}`,
  );

  // graphify-reviewed (NEXORA-OP-1 §2.5, §11): at least ONE settled Graphify review of a commit of this PR,
  // newest first, made for this PR. An older commit's review (R) counts only while the head (H) has no
  // completed review (no run, queued or in progress, or completed without a review verdict: "Not reviewed", the
  // "Review started for this commit" placeholder): a completed review of the head —
  // clean or with findings, made for this PR or only for another one — is never bypassed. It holds the merge
  // as retryable while it settles; after that, missing inline findings or a review made only for another PR
  // refuse. When R is not H, the changes R..H must be covered BEFORE the merge: Graphify does not review a
  // merged PR ("Not reviewed: the pull request was merged first"), so a head merged without its own review
  // never gets one. The head counts as reviewed through R when the ledger is the only path changed since R
  // (onlyLedgerChangedSince); otherwise wait for Graphify's review of the head (retryable while it is queued or
  // in progress), or, only on the user's explicit go-ahead for this PR and head, an independent review of R..H
  // recorded in the ledger covers it (independentReviewCovers; GF-0047). A "Graphify" run from another app
  // never counts (and one on the head refuses); a Graphify run on the head that concluded anything but
  // success/neutral refuses.
  const graphifyImpostors = checkRuns.filter((r) => r.name === GRAPHIFY_CHECK && !isGraphifyRun(r));
  const graphifyBad = checkRuns.filter((r) => isGraphifyRun(r) && r.status === "completed" && r.conclusion !== "success" && r.conclusion !== "neutral");
  const reviewedPr: ReviewedPr = { number: pr.number, repo: pr.base.repo.full_name };
  // Every commit, the head included, counts only through a run that belongs to this PR (a commit shared with
  // another PR may have been reviewed for that PR's changes only).
  const headRuns = [...checkRuns, ...(input.headGraphifyRuns ?? []).filter(isGraphifyRun)];
  const { state: headOwn, olderMayCount, retryable: headRetryable } = graphifyOfHead(head, headRuns, input.reviews, input.now, reviewedPr);
  const headBlocks = !olderMayCount && !headOwn.reviewed;
  const commits: CommitRuns[] = [{ sha: head, checkRuns: headRuns }, ...(headBlocks ? [] : (input.prCommitRuns ?? []).filter((c) => c.sha !== head))];
  const states = [
    { sha: head, state: headOwn },
    ...commits.slice(1).map((c) => ({ sha: c.sha, state: graphifyReviewOf(c.sha, c.checkRuns, input.reviews, input.now, reviewedPr) })),
  ];
  const reviewedAt = states.find((s) => s.state.reviewed);
  // GitHub lists at most 250 of a PR's commits (the oldest): beyond that a newer review may be unseen (the
  // commits read are still the PR's, so this only means an older review may count).
  const truncatedNote =
    pr.commits !== undefined && pr.commits > 250 && reviewedAt?.sha !== head
      ? `; GitHub lists only the first 250 of the PR's ${pr.commits} commits, so a newer reviewed commit may not have been seen`
      : "";
  const headState = states[0]?.state;
  const headReviewed = reviewedAt?.sha === head;
  if (graphifyImpostors.length > 0)
    add("graphify-reviewed", false, `"${GRAPHIFY_CHECK}" check run(s) not from ${GRAPHIFY_APP.slug} (${GRAPHIFY_APP.id}) on the head: ${graphifyImpostors.map(appOf).join(", ")}`);
  else if (graphifyBad.length > 0) add("graphify-reviewed", false, `Graphify concluded ${graphifyBad.map((r) => r.conclusion ?? "none").join(", ")} on the head ${head.slice(0, 7)}`);
  else if (headBlocks)
    add(
      "graphify-reviewed",
      false,
      `Graphify completed a review of the head ${head.slice(0, 7)}, but it does not count yet (${headOwn.detail}): a completed review of the head is never bypassed by an older commit's review (NEXORA-OP-1 §2.5)`,
      headRetryable,
    );
  else if (reviewedAt !== undefined && headReviewed)
    add("graphify-reviewed", true, `Graphify reviewed ${reviewedAt.sha.slice(0, 7)} (the head) (${reviewedAt.state.detail})${truncatedNote}`);
  else if (reviewedAt !== undefined) {
    // The head has no review of its own; T (reviewedAt) is the PR's latest commit with one (NEXORA-OP-1 §2.5, §11):
    //  1. the ledger is the only path changed since T: the head counts as reviewed;
    //  2. otherwise, while Graphify's run on the head is queued or in progress: wait (retryable);
    //  3. otherwise refuse, unless the user gave an explicit go-ahead for this PR and head and the ledger records
    //     an independent review covering T..head. A record alone never counts: the PR writes the ledger (GF-0047).
    const r = reviewedAt.sha.slice(0, 7);
    const h = head.slice(0, 7);
    const what = `Graphify reviewed ${r} (${reviewedAt.state.detail}), not the head ${h} (${headState?.detail ?? "unknown"})`;
    const ledgerOnly = onlyLedgerChangedSince(reviewedAt.sha, head, input.sinceReviewed);
    const goAhead = input.userAuthorization;
    const goAheadProblem =
      goAhead === undefined
        ? "no go-ahead given"
        : (userAuthorizationProblem(goAhead) ?? (expected !== head ? `a go-ahead binds to one head, so --head must be the full head SHA (${head})` : null));
    const ask = `Graphify does not review a merged PR, so before merging wait for Graphify's review of the head ${h} (about 30 minutes after the last push), or report the head to the user, get their explicit go-ahead for PR #${pr.number} at head ${head}, record an independent review of ${r}..${h} in the ledger's independentReviews and re-run with --head ${head} --user-authorized '<their words, verbatim>' (${USER_AUTHORIZATION_QUOTING}); a record in the ledger without the user's go-ahead never counts (NEXORA-OP-1 §2.5, §11)`;
    if (ledgerOnly.ok)
      add("graphify-reviewed", true, `${what}; the head counts as reviewed: ${ledgerOnly.detail}, and ${r} is an ancestor of the head (NEXORA-OP-1 §2.5, §11)${truncatedNote}`);
    else if (headRetryable)
      add("graphify-reviewed", false, `${what}; the head does not count as reviewed through ${r} (${ledgerOnly.detail}): waiting for Graphify's review of the head${truncatedNote}`, true);
    else if (goAheadProblem !== null)
      add("graphify-reviewed", false, `${what}; the head does not count as reviewed through ${r} (${ledgerOnly.detail}); ${goAheadProblem}: ${ask}${truncatedNote}`);
    else {
      const covered = independentReviewCovers(pr.number, reviewedAt.sha, head, ledger, input.reviewCompares ?? []);
      if (covered.ok)
        add(
          "graphify-reviewed",
          true,
          `${what}; the changes ${r}..${h} are covered by the independent review in the ledger: ${covered.detail}; accepted on the user's explicit go-ahead for PR #${pr.number} at head ${head}, given in the conversation: ${JSON.stringify(goAhead)} (NEXORA-OP-1 §2.5, §11)${truncatedNote}`,
        );
      else
        add(
          "graphify-reviewed",
          false,
          `${what}; the head does not count as reviewed through ${r} (${ledgerOnly.detail}); the user's go-ahead was given, but no independent review of ${r}..${h} in the ledger covers the head (${covered.detail}): ${ask}${truncatedNote}`,
        );
    }
  } else
    add(
      "graphify-reviewed",
      false,
      `no settled Graphify review of any of the ${commits.length} commit(s) checked: ${states
        .filter((s, k) => k === 0 || s.state.detail !== "no Graphify run")
        .map((s) => `${s.sha.slice(0, 7)}${s.sha === head ? " (head)" : ""}: ${s.state.detail}`)
        .join("; ")}${headState?.detail === "no Graphify run" ? ` (${notYet})` : ""}${truncatedNote}`,
      states.some((s) => !s.state.reviewed && s.state.retryable),
    );

  // graphify-triaged: every Graphify finding posted on the PR, on ANY of its commits, is in the ledger and
  // not open, and the ledger has no open entries.
  const unknownKeys = new Map<string, string>();
  const openKeys = new Set<string>();
  const malformed: string[] = [];
  const findingCommits = new Set<string>();
  let findingCount = 0;
  for (const c of reviewComments) {
    if (!c.body.includes(FINDING_MARKER)) continue;
    const commit = c.original_commit_id ?? c.commit_id;
    const keys = [...c.body.matchAll(FINDING_KEY)].map((m) => m[1] ?? "");
    if (keys.length === 0 || keys.some((k) => !GRAPHIFY_KEY.test(k))) {
      malformed.push(c.html_url ?? c.body.slice(0, 60));
      continue;
    }
    findingCommits.add(commit);
    for (const key of keys) {
      findingCount++;
      const entry = ledger.entries.find((e) => e.graphifyKeys.includes(key));
      if (!entry) unknownKeys.set(key, commit);
      else if (entry.status === "open") openKeys.add(`${entry.id} (${key.slice(0, 12)}… on ${commit.slice(0, 7)})`);
    }
  }
  const unknownCommits = [...new Set(unknownKeys.values())];
  const openEntries = ledger.entries.filter((e) => e.status === "open");
  const triageProblems = [
    ...(unknownKeys.size
      ? [
          `Graphify findings not in the ledger: ${[...unknownKeys].map(([k, c]) => `${k} (on ${c.slice(0, 7)})`).join(", ")} — run ${unknownCommits
            .map((c) => `\`npm run graphify:triage -- <file> --head ${c} --update\``)
            .join(", ")} and resolve them`,
        ]
      : []),
    ...(openKeys.size ? [`findings still open in the ledger: ${[...openKeys].join(", ")}`] : []),
    ...(malformed.length ? [`Graphify finding markers without a valid key: ${malformed.join(", ")}`] : []),
    ...(openEntries.length ? [`ledger entries still open: ${openEntries.map((e) => e.id).join(", ")}`] : []),
  ];
  add(
    "graphify-triaged",
    triageProblems.length === 0,
    triageProblems.length === 0
      ? `every Graphify finding on the PR's commits (${findingCount} on ${findingCommits.size} commit(s)) is resolved in the ledger; no open entries`
      : triageProblems.join("; "),
  );

  // mergeable
  const checksPending = pendingCount > 0;
  const state = pr.mergeable_state;
  if (pr.mergeable === null || state === null || state === "unknown") {
    add("mergeable", false, `GitHub has not computed mergeability yet (mergeable ${String(pr.mergeable)}, state ${state ?? "null"})`, true);
  } else if (pr.mergeable !== true) {
    add("mergeable", false, `GitHub reports the PR as not mergeable (state ${state})`);
  } else if (state === "clean") {
    add("mergeable", true, "mergeable, state clean");
  } else if (state === "unstable") {
    // Accepted only when the instability is fully explained by the Graphify app's own run (queued,
    // in progress or neutral): it is not a required check. Any other non-green check refuses.
    const nonGreen = checkRuns.filter((r) => !(r.status === "completed" && r.conclusion === "success"));
    const graphifyOnly = (r: CheckRun): boolean => isGraphifyRun(r) && (GRAPHIFY_WAITING_STATES.has(r.status) || (r.status === "completed" && r.conclusion === "neutral"));
    const explained = !checksPending && failedStatuses.length === 0 && nonGreen.length > 0 && nonGreen.every(graphifyOnly);
    const others = nonGreen.filter((r) => !graphifyOnly(r));
    add(
      "mergeable",
      explained,
      explained
        ? `mergeable, state unstable only because of the Graphify app's run (${nonGreen.map((r) => (r.status === "completed" ? r.conclusion : r.status)).join(", ")}; not a required check)`
        : checksPending
          ? "state unstable while checks are still running"
          : `state unstable for a reason other than the Graphify app's run${others.length ? ` (${others.map((r) => `${r.name}: ${r.status === "completed" ? r.conclusion : r.status}`).join(", ")})` : ""}`,
      checksPending,
    );
  } else if (state === "blocked") {
    add("mergeable", false, "state blocked: the rules for main are not met (only an admin bypass could merge, and the gate never uses one)", checksPending);
  } else {
    add("mergeable", false, `state ${state}: ${state === "behind" ? "the branch is behind main (update it)" : state === "dirty" ? "merge conflicts" : "not mergeable by the gate"}`);
  }

  const ready = conditions.every((c) => c.ok);
  const failing = conditions.filter((c) => !c.ok);
  return {
    ready,
    retryable: !ready && failing.every((c) => c.retryable),
    conditions: conditions.map(({ id, ok, detail }) => ({ id, ok, detail })),
    graphify: { reviewedCommit: reviewedAt?.sha ?? null, headReviewed },
  };
}

const PackageJsonScriptsSchema = z.object({ scripts: z.record(z.string(), z.string()).optional() });
/** npm options between `npm`, the subcommand and the script name (`npm --silent run -s lint`). */
const NPM_FLAGS = String.raw`(?:-{1,2}[\w-]+(?:=\S+)?\s+)*`;
/** `npm run <name>`, `npm run-script <name>` (and npm's aliases rum/urn) inside a script. */
const NPM_RUN_REF = new RegExp(String.raw`\bnpm\s+${NPM_FLAGS}(?:run-script|run|rum|urn)\s+${NPM_FLAGS}([^\s;&|<>()'"\x60-][^\s;&|<>()'"\x60]*)`, "g");
/** `npm test` / `npm t` / `npm tst` inside a script. */
const NPM_TEST_REF = new RegExp(String.raw`\bnpm\s+${NPM_FLAGS}(?:test|tst|t)(?![\w:-])`);

/**
 * The protected scripts (PROTECTED_PACKAGE_SCRIPTS, their pre/post variants, the install lifecycle
 * scripts and, transitively, every script they call) whose text differs between the head and main.
 */
export function changedProtectedScripts(pair: PackageJsonPair | undefined): { ok: true; changed: string[] } | { ok: false; reason: string } {
  if (pair === undefined) return { ok: false, reason: "package.json was not read" };
  if ("error" in pair) return { ok: false, reason: pair.error };
  const parse = (text: string, side: string): Record<string, string> | string => {
    try {
      const result = PackageJsonScriptsSchema.safeParse(JSON.parse(text));
      return result.success ? (result.data.scripts ?? {}) : `package.json at ${side} has malformed scripts`;
    } catch {
      return `package.json at ${side} is not JSON`;
    }
  };
  const head = parse(pair.head, "the head");
  const main = parse(pair.main, "main");
  if (typeof head === "string") return { ok: false, reason: head };
  if (typeof main === "string") return { ok: false, reason: main };
  const own = (scripts: Record<string, string>, name: string): string | undefined => (Object.hasOwn(scripts, name) ? scripts[name] : undefined);
  const names = new Set<string>();
  const queue: string[] = [...PROTECTED_PACKAGE_SCRIPTS, ...INSTALL_LIFECYCLE_SCRIPTS];
  for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
    for (const n of [name, `pre${name}`, `post${name}`]) {
      if (names.has(n)) continue;
      names.add(n);
      for (const body of [own(head, n), own(main, n)]) {
        if (body === undefined) continue;
        for (const m of body.matchAll(NPM_RUN_REF)) if (m[1] && !names.has(m[1])) queue.push(m[1]);
        if (NPM_TEST_REF.test(body) && !names.has("test")) queue.push("test");
      }
    }
  }
  return { ok: true, changed: [...names].filter((n) => own(head, n) !== own(main, n)).sort() };
}

/** True when `path` lies in a .claude/ directory (any depth, case-folded). */
export function isClaudeFile(path: string): boolean {
  const p = foldPath(path);
  return p.startsWith(".claude/") || p.includes("/.claude/");
}

/** JSON text with object keys sorted, so that two equal values compare equal whatever their key order. */
function canonical(value: unknown): string {
  const sortKeys = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sortKeys) : v !== null && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(sortKeys(value)) ?? "undefined";
}

type Changed = { ok: true; changed: string[] } | { ok: false; reason: string };
/**
 * Runs a comparison of parsed JSON (canonical() and JSON.stringify recurse): a value nested too deeply for
 * the call stack is refused with a clear reason instead of throwing (fail closed).
 */
function refuseTooDeep(name: string, compare: () => Changed): Changed {
  try {
    return compare();
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, reason: `${name}: ${TOO_DEEP}` };
    throw error;
  }
}
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;
const JsonObject = z.record(z.string(), z.unknown());

/** Parses both sides of a pair as JSON objects; a string is the reason they could not be. */
function parsePair(pair: FilePair | undefined, name: string): [Record<string, unknown>, Record<string, unknown>] | string {
  if (pair === undefined) return `${name} was not read`;
  if ("error" in pair) return pair.error;
  const parse = (text: string, side: string): Record<string, unknown> | string => {
    try {
      const result = JsonObject.safeParse(JSON.parse(text));
      return result.success ? result.data : `${name} at ${side} is not a JSON object`;
    } catch {
      return `${name} at ${side} is not JSON`;
    }
  };
  const head = parse(pair.head, "the head");
  const main = parse(pair.main, "main");
  if (typeof head === "string") return head;
  if (typeof main === "string") return main;
  return [head, main];
}

/**
 * package.json: the GATE_RUNTIME_MANIFEST_FIELDS and the dependency entries of GATE_RUNTIME_PACKAGES that
 * differ between the head and main (e.g. `devDependencies.tsx`, `overrides`).
 */
export function changedGateRuntimeManifest(pair: PackageJsonPair | undefined): Changed {
  return refuseTooDeep(PACKAGE_JSON, () => gateRuntimeManifest(pair));
}
function gateRuntimeManifest(pair: PackageJsonPair | undefined): Changed {
  const parsed = parsePair(pair, PACKAGE_JSON);
  if (typeof parsed === "string") return { ok: false, reason: parsed };
  const [head, main] = parsed;
  const own = (o: unknown, k: string): unknown => (o !== null && typeof o === "object" && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined);
  const changed: string[] = GATE_RUNTIME_MANIFEST_FIELDS.filter((f) => canonical(own(head, f)) !== canonical(own(main, f)));
  for (const field of DEPENDENCY_FIELDS)
    for (const name of GATE_RUNTIME_PACKAGES)
      if (canonical(own(own(head, field), name)) !== canonical(own(own(main, field), name))) changed.push(`${field}.${name}`);
  return { ok: true, changed };
}

const LockEntrySchema = z.looseObject({
  name: z.string().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  optionalDependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
  bin: z.union([z.string(), z.record(z.string(), z.string())]).optional(),
  hasInstallScript: z.boolean().optional(),
});
type LockEntry = z.infer<typeof LockEntrySchema>;
const LockfileSchema = z.object({ packages: z.record(z.string(), LockEntrySchema) });

/** The package name of a lockfile key (`node_modules/a/node_modules/@s/b` → `@s/b`; the root "" → ""). */
function lockName(key: string, entry: LockEntry | undefined): string {
  const at = key.lastIndexOf("node_modules/");
  return at === -1 ? (entry?.name ?? key) : key.slice(at + "node_modules/".length);
}

/**
 * The names under which npm links a lockfile entry's bins into node_modules/.bin, as a lookup finds them: npm
 * (npm-normalize-package-bin) treats `\\` and `:` in a bin key as `/` and keeps only the last segment, so `x/sh`,
 * `a:node` and `y\\git` link as sh, node and git; a string bin is linked under the package's name, so both its
 * `name` and the last segment of its key are taken. Lower-cased and without a Windows shim extension (`SH`,
 * `gh.cmd`), as a case-insensitive file system or PATHEXT would find them. Mirrors scripts/check-policy.mjs.
 */
export function linkedBinNames(key: string, entry: { name?: string | undefined; bin?: string | Record<string, string> | undefined }): string[] {
  const bin = entry.bin;
  const raw = typeof bin === "string" ? [entry.name ?? "", key] : bin === undefined ? [] : Object.keys(bin);
  const linked = raw.map((k) => posix.join("/", posix.basename(k.replace(/[\\:]/g, "/"))).slice(1));
  return [...new Set(linked.map((name) => name.toLowerCase().replace(/\.(?:cmd|ps1|exe|bat|com)$/, "")))].filter(Boolean);
}

/**
 * package-lock.json (lockfileVersion 2/3 `packages`): what differs between the head and main among
 *  - the entries of GATE_RUNTIME_PACKAGES and, transitively, of everything they depend on (by name, on
 *    either side, at any nesting: over-approximating fails closed), and the root's specs for them;
 *  - entries with an install script (`npm ci` runs it and it can rewrite node_modules, the gate's included);
 *  - which entries provide one of SHADOWABLE_BINS, by the name npm links it under (linkedBinNames; node_modules/.bin
 *    comes first on an npm script's PATH).
 */
export function changedGateRuntimeLock(pair: FilePair | undefined): Changed {
  return refuseTooDeep(PACKAGE_LOCK, () => gateRuntimeLock(pair));
}
function gateRuntimeLock(pair: FilePair | undefined): Changed {
  const parsed = parsePair(pair, PACKAGE_LOCK);
  if (typeof parsed === "string") return { ok: false, reason: parsed };
  const sides: Record<string, LockEntry>[] = [];
  for (const [side, value] of [["the head", parsed[0]], ["main", parsed[1]]] as const) {
    const result = LockfileSchema.safeParse(value);
    if (!result.success) return { ok: false, reason: `${PACKAGE_LOCK} at ${side} has no valid "packages" map (lockfileVersion 2 or 3 expected)` };
    sides.push(result.data.packages);
  }
  const [head = {}, main = {}] = sides;
  const keys = [...new Set([...Object.keys(head), ...Object.keys(main)])].sort();
  const closure = new Set<string>(GATE_RUNTIME_PACKAGES);
  for (let size = -1; size !== closure.size; ) {
    size = closure.size;
    for (const packages of [head, main])
      for (const [key, entry] of Object.entries(packages))
        if (key !== "" && closure.has(lockName(key, entry)))
          for (const deps of [entry.dependencies, entry.optionalDependencies, entry.peerDependencies]) for (const dep of Object.keys(deps ?? {})) closure.add(dep);
  }
  const changed = new Set<string>();
  const differs = (key: string): boolean => canonical(head[key]) !== canonical(main[key]);
  for (const key of keys) {
    if (key === "") continue;
    const name = lockName(key, head[key] ?? main[key]);
    if (closure.has(name) && differs(key)) changed.add(key);
    if (head[key]?.hasInstallScript === true && differs(key)) changed.add(`${key} (install script)`);
  }
  const root = (packages: Record<string, LockEntry>): Record<string, unknown> => (packages[""] ?? {}) as Record<string, unknown>;
  for (const field of DEPENDENCY_FIELDS)
    for (const name of closure) {
      const spec = (o: Record<string, unknown>): string => canonical((o[field] as Record<string, unknown> | undefined)?.[name]);
      if (spec(root(head)) !== spec(root(main))) changed.add(`root ${field}.${name}`);
    }
  const providers = (packages: Record<string, LockEntry>, bin: string): string =>
    Object.entries(packages)
      .filter(([key, e]) => linkedBinNames(key, e).includes(bin))
      .map(([key]) => key)
      .sort()
      .join(",");
  for (const bin of SHADOWABLE_BINS) if (providers(head, bin) !== providers(main, bin)) changed.add(`bin ${bin}`);
  return { ok: true, changed: [...changed] };
}

/** One line per condition, ✓/✗ and detail. */
export function renderConditions(result: MergeReadiness): string {
  return result.conditions.map((c) => `${c.ok ? "✓" : "✗"} ${c.id}: ${c.detail}`).join("\n");
}
