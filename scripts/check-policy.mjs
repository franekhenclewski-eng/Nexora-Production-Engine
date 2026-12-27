#!/usr/bin/env node
/**
 * Policy integrity check (NEXORA-OP-1 §9).
 *
 * Fails when:
 *  - the authoritative policy or principle documents are missing or lose their IDs;
 *  - a file that must reference the policy stops referencing NEXORA-OP-1;
 *  - policy sections are duplicated outside the authoritative file;
 *  - a relative Markdown link points to a missing file;
 *  - an agent/Skill lacks valid frontmatter (Skill name must equal its directory);
 *  - the Microsoft 365 registry is malformed;
 *  - client project data is stored in the repository (ADR-0003): a `projects/` folder, or a plan the engine wrote
 *    (JSON or Markdown, under any file name) that is not a golden plan (tests/golden/*.plan.json) or untracked
 *    build output (out/), or a brief that is not an example with its golden plan (examples/briefs/), one of the two
 *    test fixtures, the README's example or part of a test's code, or a golden plan that is no generated plan;
 *  - the guard-rail deny rules or the git guard hook are weakened (NEXORA-OP-1 §3);
 *  - the compatibility-verification rule or the Graphify findings ledger is removed, or a file that must
 *    carry it (CI workflow, PR procedure, PR steward agent, PR lifecycle Skill) is missing (NEXORA-OP-1 §11);
 *  - the gated merge (NEXORA-OP-1 §2.5: the policy section, the merge-pr script, its wrapper that runs main's
 *    gate from a fresh checkout of main, its code and tests) is removed;
 *  - a lockfile package declares, or the local node_modules/.bin holds, a bin named sh, bash, node, npm, npx,
 *    git or gh (npm run starts scripts with the first `sh` on a PATH that begins with node_modules/.bin);
 *  - a lockfile package comes from anything but a registry tarball with an integrity or its parent's bundle
 *    (a link, a local package folder or workspace, a git or directory source): npm ci runs a git, directory or
 *    link target's prepare script even with --ignore-scripts (npm 10, Node 22; npm 11 does not), so it could
 *    plant such a bin between CI's two policy checks. This and the rule on declared bins hold for every lockfile of
 *    the tree (package-lock.json, npm-shrinkwrap.json), a template's in a subfolder included;
 *  - a package.json below the root (a template's) declares a script that npm runs by itself at an install;
 *  - ci.yml's top level or its verify job has a key other than a few plain, allowed ones (no env, defaults,
 *    container or condition), or names defaults, NODE_OPTIONS, NODE_PATH, BASH_ENV or PATH as a key anywhere;
 *  - CI's verify job does not run this check with plain node before anything that could run such a bin: right
 *    after actions/checkout and actions/setup-node, then `npm ci --ignore-scripts`, then this check again, before
 *    any other step (a bin that has run can hide itself, so only a check before it counts). ci.yml is read twice:
 *    line by line (built-ins only) and, once node_modules is installed, parsed by the yaml package in a child
 *    process after every other check, which also requires the job to report the check branch protection
 *    requires ("Verify (lint, types, tests, policy, build)"), each check step to have only a name and a run, no
 *    merge key or alias (GF-0050), and the steps `run: npm run lint`, `run: npm run typecheck`, `run: npm test` and
 *    `run: npm run build`, each with only a name (Part I finding 004), with lint, typecheck, test, build and
 *    `run: npm run check:ledger -- --since origin/main` as one block right after the second policy check, in that
 *    order, no other step before or between them; that reading also requires the workflow's permissions block and
 *    the unfiltered pull_request event, and refuses pull_request_target;
 *  - ci.yml has no job "ledger-evidence", named "Graphify ledger evidence", that starts as the verify job does (the
 *    same keys, setup steps and policy steps, in both readings), checks out the full history and then runs
 *    `run: npm run check:ledger`, with only a name, as its last step and with no other step (§11, GF-0050);
 *  - a package.json script that the Verify check or `npm run verify` runs (lint, typecheck, test, check:policy,
 *    check:ledger, build, verify) is not its exact pinned body, or has a pre<name> or post<name> script;
 *  - package.json's name is not the pinned one (a package named after a tool is what the pinned configs import);
 *  - ci.yml has no job other than verify that audits the dev dependencies too, as its last step after only
 *    checkout and setup-node (Part I finding 010);
 *  - the root holds a project .npmrc (its script-shell or node-options would change how npm runs every pinned
 *    script), the configuration those tools read (vitest.config.ts, eslint.config.js, tsconfig.json,
 *    tsconfig.build.json) is not its exact pinned text, or another config file they would read instead or as
 *    well (vite.config.* or another vitest.config.* at the root, an eslint.config.* anywhere else) exists;
 *  - a job other than ci.yml's verify, in any workflow file, reports or could report that check: by its name
 *    or id, by a name with an expression (`${{ … }}`), or by a matrix that appends " (<values>)";
 *  - a file under a node_modules directory is tracked (committed package code would run in CI's first
 *    policy step, before the install);
 *  - an obvious secret pattern is present in any text file (every file type and dotfile, not only
 *    known extensions — .npmrc, .env.example, .sh, .toml, ... included): every tracked file wherever it sits,
 *    and every untracked file outside build output and other checkouts (see walk());
 *  - root is a git checkout but git cannot list its tracked files (git missing, a refused or broken
 *    repository): the scan would otherwise skip tracked files under build-output names (fails closed).
 *
 * Usage: node scripts/check-policy.mjs [root]   (root defaults to the repository; tests pass a copy)
 * Node built-ins only (node:...): CI runs it before anything is installed. The one exception, the yaml package
 * that parses the workflows, runs in a child process, only once node_modules exists, never from a checkout
 * that tracks a file under node_modules, and only after every other check has read the file system (section 11,
 * parseWorkflow): loading it runs its code.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, posix as posixPath, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TextDecoder } from "node:util";

/** The checkout this file belongs to (its node_modules holds the yaml package that parses ci.yml). */
const SCRIPT_CHECKOUT = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(process.argv[2] ?? SCRIPT_CHECKOUT);
const errors = [];
// Line endings are normalized so a Windows checkout (core.autocrlf=true, CRLF) checks the same.
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const rel = (p) => relative(root, p);

const POLICY = "docs/policy/OPERATING-POLICY.md";
const PRINCIPLE = "docs/principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md";
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "coverage"]);
/** Left out only at the root, as .gitignore does: git would commit a docs/out/ or a templates/x/.claude/worktrees/. */
const SKIP_PATHS = new Set(["out", ".claude/worktrees"]);

const posix = (p) => rel(p).split(sep).join("/");

/** Whether root is, or sits inside, a git checkout: it or one of its ancestors has a .git entry. */
function inCheckout() {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return true;
    if (dirname(dir) === dir) return false;
  }
}

/**
 * The files the repository at root tracks (its index), as root-relative "/" paths, and every directory that
 * holds one; null when root is not a git checkout (a plain copy, as the tests make). `-z` and no pathspec: a
 * name is never quoted or read as pathspec magic (a directory named ":foo" is not the pattern "foo").
 * Fails closed: in a checkout, git that cannot list the index (git missing, a refused repository such as
 * "dubious ownership", a broken index) is an error, not "no checkout", because the walk would then skip
 * tracked files under build-output names again (GF-0043).
 */
function trackedTree() {
  let listing;
  try {
    listing = execFileSync("git", ["-C", root, "ls-files", "-z", "--cached"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
    });
  } catch (error) {
    if (inCheckout()) {
      const detail = String(error?.stderr ?? "").trim() || error?.message || String(error);
      errors.push(`cannot list tracked files (git ls-files failed in a git checkout): ${detail}`);
    }
    return null;
  }
  const files = new Set(listing.split("\0").filter(Boolean));
  const dirs = new Set();
  for (const file of files) {
    for (let i = file.indexOf("/"); i !== -1; i = file.indexOf("/", i + 1)) dirs.add(file.slice(0, i));
  }
  return { files, dirs };
}
const tracked = trackedTree();

/** Whether a "/" path lies in, or is, a node_modules directory (any letter case: case-insensitive file systems). */
const underNodeModules = (path) => /(?:^|\/)node_modules(?:\/|$)/i.test(path);

/**
 * Why this script's own checkout must not run its node_modules code (the yaml package, section 11), or null:
 * when that checkout tracks a file under node_modules, its node_modules may be committed code rather than an
 * install (CI's first policy step, before npm ci, would run it), and when git cannot list its index in a
 * checkout, that is unknown (fails closed). A directory outside any checkout (a copy) tracks nothing.
 */
function scriptCheckoutTracksNodeModules() {
  let files;
  if (tracked && realpathSync(root) === realpathSync(SCRIPT_CHECKOUT)) files = [...tracked.files];
  else {
    try {
      files = execFileSync("git", ["-C", SCRIPT_CHECKOUT, "ls-files", "-z", "--cached"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 256 * 1024 * 1024,
      }).split("\0");
    } catch (error) {
      for (let dir = SCRIPT_CHECKOUT; ; dir = dirname(dir)) {
        if (existsSync(join(dir, ".git"))) {
          return `git cannot list the tracked files of ${SCRIPT_CHECKOUT} (${String(error?.stderr ?? "").trim() || error?.message}), so its node_modules may be committed code`;
        }
        if (dirname(dir) === dir) return null;
      }
    }
  }
  const first = files.filter(Boolean).find(underNodeModules);
  return first === undefined ? null : `${SCRIPT_CHECKOUT} tracks ${first} under node_modules, so its node_modules is committed code, not an install`;
}

/**
 * Every file of the tree that the checks read. Untracked build output and other checkouts are left out:
 * node_modules/, .git/, dist/ and coverage/ at any depth, out/ and the agents' git worktrees under
 * .claude/worktrees/ at the root (all git-ignored), and any directory with its own .git entry (a nested
 * checkout; a worktree's .git is a file). Such a directory is left out only when the repository tracks nothing in it: one that holds
 * tracked files is read in tracked-only mode, so every tracked file is scanned wherever it sits and a .git
 * entry or a directory name cannot hide it from the secret scan and the link checks (GF-0043), while the
 * untracked contents next to it (an installed node_modules, a nested checkout's own files) stay out.
 */
function walk(dir, out = [], trackedOnly = false) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const path = posix(full);
    if (statSync(full).isDirectory()) {
      const holdsTracked = tracked?.dirs.has(path) ?? false;
      if (trackedOnly && !holdsTracked) continue;
      const excluded = SKIP_DIRS.has(name) || SKIP_PATHS.has(path) || existsSync(join(full, ".git"));
      if (excluded && !holdsTracked) continue;
      walk(full, out, trackedOnly || excluded);
    } else if (!trackedOnly || tracked?.files.has(path)) out.push(full);
  }
  return out;
}

const allFiles = walk(root);
const mdFiles = allFiles.filter((f) => f.endsWith(".md"));

// 1. Authoritative documents
for (const [file, id] of [
  [POLICY, "NEXORA-OP-1"],
  [PRINCIPLE, "NEXORA-PR-1"],
]) {
  if (!existsSync(join(root, file))) errors.push(`missing authoritative document ${file}`);
  else if (!read(file).includes(id)) errors.push(`${file} must declare ${id}`);
}

// 2. Required references
const mustReference = [
  "CLAUDE.md",
  "docs/workflows/PR-LIFECYCLE.md",
  "docs/standards/DEVELOPMENT-STANDARDS.md",
  PRINCIPLE,
  "docs/quality/GRAPHIFY-LEDGER.md",
  ...allFiles
    .map(rel)
    .filter((f) => /^\.claude\/agents\/[^/]+\.md$/.test(f) || /^\.claude\/skills\/[^/]+\/SKILL\.md$/.test(f)),
];
for (const file of mustReference) {
  if (!existsSync(join(root, file))) errors.push(`missing ${file}`);
  else if (!read(file).includes("NEXORA-OP-1")) errors.push(`${file} must reference NEXORA-OP-1`);
}

// 3. No duplicated policy sections outside the authoritative file
const policyOnlyHeadings = [/^#{1,4}\s.*Prohibited without explicit authorization/im, /^#{1,4}\s.*Critical-blocker protocol/im];
for (const file of mdFiles.map(rel)) {
  if (file === POLICY) continue;
  const text = read(file);
  for (const re of policyOnlyHeadings) {
    if (re.test(text)) errors.push(`${file} duplicates a policy section (${re.source}); reference ${POLICY} instead`);
  }
}

// 4. Relative Markdown links resolve
const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g;
for (const file of mdFiles) {
  const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n").replace(/```[\s\S]*?```/g, "");
  for (const m of text.matchAll(linkRe)) {
    const target = m[1];
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const path = target.split("#")[0];
    if (!path) continue;
    // Link targets are URLs: "guide%20notes.md" names "guide notes.md". A malformed escape cannot be
    // decoded and is checked literally (and reported when no such file exists).
    let decoded;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      decoded = path;
    }
    if (!existsSync(resolve(dirname(file), decoded)) && !existsSync(resolve(dirname(file), path))) {
      errors.push(`${rel(file)}: broken link ${target}`);
    }
  }
}

// 5. Agent / Skill frontmatter
for (const file of mustReference.filter((f) => f.startsWith(".claude/"))) {
  const fm = /^---\n([\s\S]*?)\n---/.exec(read(file)); // read() normalizes CRLF
  if (!fm) {
    errors.push(`${file}: missing frontmatter`);
    continue;
  }
  // [ \t]* (not \s*): a blank value must not borrow the next line ("description:\ntools: Read").
  const nameMatch = /^name:[ \t]*(?:"([^"]+)"|'([^']+)'|(\S+))/m.exec(fm[1]);
  const name = nameMatch?.[1] ?? nameMatch?.[2] ?? nameMatch?.[3];
  const description = /^description:[ \t]*(\S.*)/m.exec(fm[1])?.[1];
  if (!name || !description) errors.push(`${file}: frontmatter needs name and description`);
  const skillDir = /^\.claude\/skills\/([^/]+)\/SKILL\.md$/.exec(file)?.[1];
  if (skillDir && name !== skillDir) errors.push(`${file}: name "${name}" must equal directory "${skillDir}"`);
  const agentFile = /^\.claude\/agents\/([^/]+)\.md$/.exec(file)?.[1];
  if (agentFile && name !== agentFile) errors.push(`${file}: name "${name}" must equal file name "${agentFile}"`);
}

// 6. Microsoft 365 registry sanity
try {
  const reg = JSON.parse(read("integrations/microsoft365/nexora-documents.json"));
  if (reg.folder?.name !== "Nexora documents") errors.push("registry: folder.name must be 'Nexora documents'");
  if (!reg.folder?.uri?.endsWith(reg.folder?.itemId ?? "\u0000")) errors.push("registry: folder.uri must end with folder.itemId");
} catch (e) {
  errors.push(`registry: ${e.message}`);
}

// 7. No client project data in the repository (ADR-0003): briefs and plans live in git-ignored
//    out/projects/ locally and in the client's Microsoft 365 folder.
if (existsSync(join(root, "projects"))) {
  errors.push("projects/: client briefs and plans must not be stored in the repository (ADR-0003) — use out/projects/");
}
// `nexora plan` writes wherever --out or a shell redirection sends it, and a plan holds the client's brief, so a plan
// is recognized by its content: the Markdown plan by its heading, the JSON plan by the digest of the brief it embeds.
// Either may stand on any line, because npm's banner and the CLI's messages on stderr can surround a redirected plan.
// A file is decoded only when it is text: UTF-8, or UTF-16 with a byte order mark (a PowerShell redirection, Notepad).
/** The text of a file, "" for a binary one. */
function textOf(path) {
  const buffer = readFileSync(join(root, path));
  const mark = buffer.toString("latin1", 0, 2);
  const encoding = { "\xff\xfe": "utf-16le", "\xfe\xff": "utf-16be" }[mark] ?? "utf-8";
  return encoding === "utf-8" && buffer.subarray(0, 8000).includes(0) ? "" : new TextDecoder(encoding).decode(buffer);
}
const isGeneratedPlan = (text) => /^# NEXORA project plan: /m.test(text) || /"briefDigest"\s*:\s*"[0-9a-f]{64}"/.test(text);
// A brief is recognized by its field names (src/brief/schema.ts), whatever its file is called: `primaryOutcome`, the
// engine's own word, with at least five of the seven other names that every brief has, each as a key of YAML or JSON.
// So a draft that lacks up to two of them counts too, and prose or a table that names the fields does not.
/**
 * `name` as a key: after "{" or ",", or at the start of a line (indented, a list item, a comment, a mail quote, a patch).
 * Only the colon of a quoted key may stand on a later line, as JSON allows.
 */
const briefKey = (name) => new RegExp(`(?:^[ \\t>*+#/-]*|[{,]\\s*)(?:(["'])${name}\\1\\s*|${name}[ \\t]*):`, "m");
/** JSON as JSON.stringify writes it, without the escapes and white space that can hide a key; other text as it is. */
function plainJson(text) {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return text;
  }
}
const PRIMARY_OUTCOME = briefKey("primaryOutcome");
const OTHER_BRIEF_KEYS = ["project", "name", "purpose", "goals", "audience", "primary", "features"].map(briefKey);
function isBrief(file) {
  const text = plainJson(file);
  return PRIMARY_OUTCOME.test(text) && OTHER_BRIEF_KEYS.filter((key) => key.test(text)).length >= 5;
}
/**
 * Where a brief may stand: in the code of the tests, in these files (the README's example, two fixtures and the two
 * schemas that name the fields), and as an example whose golden plan exists, so that one saved in examples/briefs/ by
 * mistake is refused too.
 */
const BRIEF_FILES = new Set(["README.md", "tests/fixtures/contradictory-brief.yaml", "tests/fixtures/planning-scenarios.yaml", "src/brief/schema.ts", "src/plan/schema.ts"]);
const GOLDEN_PLAN = /^tests\/golden\/([^/]+)\.plan\.json$/;
const goldenPlans = new Set();
for (const path of allFiles.map(posix).filter((file) => GOLDEN_PLAN.test(file))) {
  if (isGeneratedPlan(textOf(path))) goldenPlans.add(GOLDEN_PLAN.exec(path)[1]);
  else errors.push(`${path}: is not a plan the engine wrote; only the golden plan of an example brief may stand here (ADR-0003)`);
}
function mayHoldBrief(path) {
  const example = /^examples\/briefs\/([^/]+)\.(?:ya?ml|json)$/.exec(path)?.[1];
  return goldenPlans.has(example) || BRIEF_FILES.has(path) || /^tests\/.+\.[cm]?[jt]sx?$/.test(path);
}
for (const path of allFiles.map(posix).filter((file) => !GOLDEN_PLAN.test(file))) {
  const text = textOf(path);
  if (isGeneratedPlan(text)) {
    errors.push(`${path}: a generated project plan holds the client's brief and must not be stored in the repository (ADR-0003) — use out/projects/`);
  } else if (isBrief(text) && !mayHoldBrief(path)) {
    errors.push(`${path}: has the field names of a brief, and a client's brief must not be stored in the repository (ADR-0003) — use out/projects/. A brief written as an example goes to examples/briefs/ together with its golden plan; a fixture or a description of the format is listed in BRIEF_FILES in scripts/check-policy.mjs`);
  }
}

// 8. Guard-rail deny rules (NEXORA-OP-1 §3) stay in .claude/settings.json and are not weakened.
const SETTINGS = ".claude/settings.json";
const REQUIRED_DENY = [
  "Bash(git push --force*)",
  "Bash(git push * --force*)",
  "Bash(git push -f *)",
  "Bash(git push -fu *)",
  "Bash(git push -uf *)",
  "Bash(git push * -f)",
  "Bash(git push * -f *)",
  "Bash(git push * +*)",
  "Bash(git push --mirror*)",
  "Bash(git push * --mirror*)",
  "Bash(git push --delete *)",
  "Bash(git push -d *)",
  "Bash(git push * --delete *)",
  "Bash(git push * -d *)",
  "Bash(git push * main)",
  "Bash(git push * main *)",
  "Bash(git push * *:main)",
  "Bash(git push * *:refs/heads/main)",
  "Bash(git push * refs/heads/main)",
  "Bash(git reset --hard*)",
  "Bash(git reset * --hard*)",
  "Bash(git branch -D *)",
  "Bash(git branch --delete --force *)",
  "Bash(git filter-repo*)",
  "Bash(git filter-branch*)",
  "Bash(git clean -f *)",
  "Bash(git clean -fd*)",
  "Bash(git clean -df*)",
  "Bash(git clean -fdx*)",
  "Bash(git clean -xdf*)",
  "Bash(git clean -xfd*)",
  "Bash(git clean -dfx*)",
  "Bash(gh pr merge*)",
  "Bash(gh api *pulls/*/merge*)",
  "Bash(gh api *pulls/*/auto_merge*)",
  "Bash(gh repo delete*)",
  "mcp__github__merge_pull_request",
  "mcp__github__delete_repository",
];
const GUARD_HOOK = "scripts/hooks/guard-git.mjs";
if (!existsSync(join(root, SETTINGS))) errors.push(`missing ${SETTINGS} (guard-rail deny rules)`);
else {
  try {
    const settings = JSON.parse(read(SETTINGS));
    const deny = new Set(settings.permissions?.deny ?? []);
    for (const rule of REQUIRED_DENY) if (!deny.has(rule)) errors.push(`${SETTINGS}: missing deny rule ${rule}`);
    if (settings.permissions?.defaultMode === "bypassPermissions") errors.push(`${SETTINGS}: must not set bypassPermissions`);
    // Glob rules cannot express refspec deletions or pushes that reach main without naming it:
    // the PreToolUse guard hook covers those and must stay registered for Bash.
    const hookCommands = (settings.hooks?.PreToolUse ?? [])
      .filter((h) => h.matcher === "Bash")
      .flatMap((h) => h.hooks ?? [])
      .map((h) => h.command ?? "");
    if (!hookCommands.some((c) => c.includes(GUARD_HOOK))) errors.push(`${SETTINGS}: PreToolUse Bash hook ${GUARD_HOOK} must be registered`);
    if (!existsSync(join(root, GUARD_HOOK))) errors.push(`missing ${GUARD_HOOK}`);
  } catch (e) {
    errors.push(`${SETTINGS}: ${e.message}`);
  }
}

// 9. Compatibility verification (NEXORA-OP-1 §11): the rule and its Graphify findings ledger stay in place.
//    The ledger's content is validated by tests/graphify-ledger.test.ts (zod schema, evidence paths).
const LEDGER = "docs/quality/graphify-ledger.json";
const LEDGER_DOC = "docs/quality/GRAPHIFY-LEDGER.md";
if (existsSync(join(root, POLICY))) {
  const policy = read(POLICY);
  const s11 = policy.match(/^## 11\. Mandatory compatibility verification[\s\S]*?(?=^## \d+\.|(?![\s\S]))/m)?.[0];
  if (!s11) errors.push(`${POLICY} must keep §11 (mandatory GitHub and Graphify compatibility verification)`);
  else {
    for (const phrase of ["graphify-ledger.json", "graphify:triage", "check:ledger", "VALIDATION IN PROGRESS"]) {
      if (!s11.includes(phrase)) errors.push(`${POLICY} §11 must keep "${phrase}"`);
    }
  }
}
for (const file of [LEDGER_DOC, "tests/graphify-ledger.test.ts", "src/quality/graphify-ledger.ts", "src/quality/graphify-triage-cli.ts"]) {
  if (!existsSync(join(root, file))) errors.push(`missing ${file} (Graphify findings ledger, NEXORA-OP-1 §11)`);
}
if (!existsSync(join(root, LEDGER))) errors.push(`missing ${LEDGER} (Graphify findings ledger, NEXORA-OP-1 §11)`);
else {
  try {
    const ledger = JSON.parse(read(LEDGER));
    if (ledger.version !== 1 || !Array.isArray(ledger.entries)) errors.push(`${LEDGER}: expected { version: 1, entries: [...] }`);
    else {
      ledger.entries.forEach((e, i) => {
        const want = `GF-${String(i + 1).padStart(4, "0")}`;
        if (e?.id !== want) errors.push(`${LEDGER}: entry ${i + 1} has id ${JSON.stringify(e?.id)}, expected ${want} (ids are contiguous, never reused)`);
      });
    }
  } catch (e) {
    errors.push(`${LEDGER}: ${e.message}`);
  }
}
try {
  const scripts = JSON.parse(read("package.json")).scripts ?? {};
  if (!/\bcheck:ledger\b/.test(scripts.verify ?? "")) errors.push(`package.json: "verify" must run check:ledger (NEXORA-OP-1 §11)`);
  if (!scripts["graphify:triage"]) errors.push(`package.json must keep the graphify:triage script (NEXORA-OP-1 §11)`);
} catch (e) {
  errors.push(`package.json: ${e.message}`);
}
// The scripts the required Verify check and `npm run verify` run are pinned to these exact bodies (Part I finding
// 004): an `echo` in place of a tool, `vitest run --passWithNoTests`, or a `verify` that drops `npm test` would keep
// the check green with nothing checked. npm also runs a `pre<name>` and `post<name>` script around `npm run <name>`
// (and `npm test`), which could remove what the step checks first, so none is allowed for these names. The steps
// that run them in ci.yml are required by section 11 (ciWorkflowProblems, VERIFY_BLOCK).
const PINNED_SCRIPTS = new Map([
  ["lint", "eslint ."],
  ["typecheck", "tsc -p tsconfig.json --noEmit"],
  ["test", "vitest run"],
  ["check:policy", "node scripts/check-policy.mjs"],
  ["check:ledger", "tsx src/quality/graphify-triage-cli.ts --check-evidence"],
  ["build", "tsc -p tsconfig.build.json"],
  ["verify", "npm run lint && npm run typecheck && npm test && npm run check:policy && npm run check:ledger && npm run build"],
]);
// The package's name is pinned as well: with an `exports` field, a package's own files import it by its name before
// node_modules is searched (package self-reference), so a package named "typescript-eslint" or "vitest" would hand
// eslint.config.js or vitest.config.ts, pinned below, a file of the repository in place of the tool it imports.
const PACKAGE_NAME = "nexora-production-engine";
try {
  const pkg = JSON.parse(read("package.json"));
  if (pkg.name !== PACKAGE_NAME) {
    errors.push(`package.json: "name" must be exactly ${JSON.stringify(PACKAGE_NAME)}, found ${JSON.stringify(pkg.name ?? null)}: with "exports", a package named after a tool is what the pinned config files import in place of that tool (Part I finding 004; NEXORA-OP-1 §2.5)`);
  }
  const scripts = pkg.scripts ?? {};
  for (const [name, body] of PINNED_SCRIPTS) {
    if (scripts[name] !== body) {
      errors.push(`package.json: "${name}" must be exactly ${JSON.stringify(body)}, found ${JSON.stringify(scripts[name] ?? null)} (the required Verify check or \`npm run verify\` runs it; NEXORA-OP-1 §2.5)`);
    }
    for (const hook of [`pre${name}`, `post${name}`]) {
      if (Object.hasOwn(scripts, hook)) errors.push(`package.json: "${hook}" must not exist: npm runs it around "${name}", which the required Verify check or \`npm run verify\` runs (NEXORA-OP-1 §2.5)`);
    }
  }
} catch (e) {
  errors.push(`package.json: ${e.message}`);
}
// What the pinned scripts check is decided by files beside package.json (review of P19): a project .npmrc with
// `script-shell=/bin/true` makes npm start every pinned script with /bin/true, which exits 0 (`node-options` could
// load code into each); `passWithNoTests` with an `include` that matches nothing in vitest.config.ts, global
// `ignores` in eslint.config.js or a narrower `include` (or `noCheck`) in tsconfig.json is the config-file form of
// a weakened script. So no project .npmrc may sit at the root, tracked or not, and the four config files are pinned
// to their exact text (line endings normalized). These configs are code (TypeScript, JavaScript), so no reading of
// their settings short of their exact text would hold. A config file the tools would read instead of or beside a
// pinned one is refused: vitest takes the first of vitest.config.* and then vite.config.* in the root, and ESLint
// looks a config up from each linted file's directory, so an eslint.config.* in a subdirectory would replace the
// root one for every file under it. Changing one of these files on purpose means changing its pin here, in the
// same PR. Each pin lists the file's lines: the file is those lines, each ended by a newline.
const PINNED_CONFIGS = new Map(
  [
    [
      "vitest.config.ts",
      [
        'import { defineConfig } from "vitest/config";',
        '',
        'export default defineConfig({',
        '  test: {',
        '    include: ["tests/**/*.test.ts"],',
        '    environment: "node",',
        '  },',
        '});',
      ],
    ],
    [
      "eslint.config.js",
      [
        'import js from "@eslint/js";',
        'import tseslint from "typescript-eslint";',
        '',
        'export default tseslint.config(',
        '  { ignores: ["dist/**", "node_modules/**", "coverage/**", "out/**", ".claude/worktrees/**"] },',
        '  js.configs.recommended,',
        '  ...tseslint.configs.recommended,',
        '  {',
        '    files: ["scripts/**/*.mjs"],',
        '    languageOptions: {',
        '      globals: { console: "readonly", process: "readonly", URL: "readonly" },',
        '    },',
        '  },',
        '  {',
        '    rules: {',
        '      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],',
        '      "@typescript-eslint/consistent-type-imports": "error",',
        '    },',
        '  },',
        ');',
      ],
    ],
    [
      "tsconfig.json",
      [
        '{',
        '  "compilerOptions": {',
        '    "target": "ES2023",',
        '    "lib": ["ES2023"],',
        '    "module": "NodeNext",',
        '    "moduleResolution": "NodeNext",',
        '    "types": ["node"],',
        '    "strict": true,',
        '    "noUncheckedIndexedAccess": true,',
        '    "exactOptionalPropertyTypes": false,',
        '    "noImplicitOverride": true,',
        '    "noFallthroughCasesInSwitch": true,',
        '    "forceConsistentCasingInFileNames": true,',
        '    "esModuleInterop": true,',
        '    "skipLibCheck": true,',
        '    "resolveJsonModule": true,',
        '    "isolatedModules": true,',
        '    "verbatimModuleSyntax": true,',
        '    "rootDir": ".",',
        '    "outDir": "dist"',
        '  },',
        '  "include": ["src", "tests", "vitest.config.ts"]',
        '}',
      ],
    ],
    [
      "tsconfig.build.json",
      [
        '{',
        '  "extends": "./tsconfig.json",',
        '  "compilerOptions": {',
        '    "rootDir": "src",',
        '    "outDir": "dist",',
        '    "declaration": true,',
        '    "sourceMap": true',
        '  },',
        '  "include": ["src"]',
        '}',
      ],
    ],
  ].map(([file, lines]) => [file, `${lines.join("\n")}\n`]),
);
if (existsSync(join(root, ".npmrc"))) {
  errors.push(`.npmrc must not exist at the root: npm reads it for every npm run and npm test, and its script-shell (e.g. /bin/true) or node-options would change how every script the required Verify check runs is run, so the check could pass with nothing checked (Part I finding 004; NEXORA-OP-1 §2.5)`);
}
for (const [file, text] of PINNED_CONFIGS) {
  if (!existsSync(join(root, file))) errors.push(`missing ${file}: the required Verify check's tools read it (Part I finding 004)`);
  else if (read(file) !== text) {
    errors.push(`${file} must be exactly the text pinned in scripts/check-policy.mjs (PINNED_CONFIGS): it decides what the required Verify check's tools check, so a weakened one (passWithNoTests, global ignores, a narrower include) would keep the check green with less checked; change its pin in the same PR to change it on purpose (Part I finding 004; NEXORA-OP-1 §2.5)`);
  }
}
const CONFIG_EXTENSIONS = ["js", "mjs", "cjs", "ts", "mts", "cts"];
for (const file of allFiles.map(posix)) {
  const base = file.slice(file.lastIndexOf("/") + 1);
  const atRoot = !file.includes("/");
  const otherVitest = atRoot && /^(?:vitest|vite)\.config\.([a-z]+)$/.test(base) && CONFIG_EXTENSIONS.includes(base.split(".").pop()) && file !== "vitest.config.ts";
  const otherEslint = /^eslint\.config\.([a-z]+)$/.test(base) && CONFIG_EXTENSIONS.includes(base.split(".").pop()) && file !== "eslint.config.js";
  if (otherVitest) errors.push(`${file} must not exist: only the pinned vitest.config.ts may configure vitest, which reads the first vitest.config.* or vite.config.* it finds (Part I finding 004; NEXORA-OP-1 §2.5)`);
  if (otherEslint) errors.push(`${file} must not exist: ESLint would read it instead of the pinned eslint.config.js for the files ${atRoot ? "of the repository" : "under its directory"} (Part I finding 004; NEXORA-OP-1 §2.5)`);
}
// Required, not optional: deleting the file must not silently drop the requirement it carries.
const CI_WORKFLOW = ".github/workflows/ci.yml";
/** The job branch protection requires: its id in ci.yml and the check name it reports (src/github/merge-readiness.ts). */
const VERIFY_JOB = "verify";
const VERIFY_CHECK = "Verify (lint, types, tests, policy, build)";
/**
 * The job that runs the tests the Graphify ledger cites (NEXORA-OP-1 §11): its id in ci.yml, the check name it
 * reports and its last step. It runs beside the verify job, because it repeats most of the test files `npm test` runs.
 */
const LEDGER_JOB = "ledger-evidence";
const LEDGER_CHECK = "Graphify ledger evidence";
const LEDGER_RUN = "npm run check:ledger";
/** The keys these two jobs may set, in both readings: none changes how their steps run or skips the job. */
const POLICY_JOB_KEYS = ["name", "runs-on", "timeout-minutes", "permissions", "steps"];
/**
 * The steps that must come right after the second policy check, in this order, with no other step before or between
 * them, each with only a name and this exact run (no if, continue-on-error, env, shell or working-directory), so the
 * required check fails when they fail (the scripts they run are pinned in PINNED_SCRIPTS). A step allowed anywhere
 * before them could undo what they check once the policy check has passed (rewrite the pinned scripts with `npm pkg
 * set`, delete tests/, or write npm_config_script_shell=/bin/true into $GITHUB_ENV so every later `npm run` exits
 * 0), and could itself carry an if or continue-on-error (Part I finding 004, review of P19). The last one compares
 * the ledger with main's (Part I P25): without it here, a PR could drop the step together with the ledger entries it
 * would refuse. Other steps (the CLI smoke test, the audit) may follow them: a later step cannot turn a failed step
 * green. The evidence the ledger cites is checked in a job of its own (LEDGER_JOB, ciLedgerJobProblems).
 */
const VERIFY_BLOCK = ["npm run lint", "npm run typecheck", "npm test", "npm run build", "npm run check:ledger -- --since origin/main"];
/**
 * The actions a job may run before its first policy check, and the only `with` inputs each may get, as
 * plain values: none of them chooses which tree is checked out or which code runs (actions/checkout's ref,
 * repository, path, token, ssh-key, ... would make the policy steps check another tree while the job still reports
 * the required check for the PR's head). Each is taken at a version tag (vN, vN.N or vN.N.N), not at a commit
 * SHA, which GitHub also resolves to a commit that exists only in a fork of the action.
 */
const SETUP_ACTIONS = new Map([
  ["actions/checkout", ["fetch-depth", "persist-credentials"]],
  ["actions/setup-node", ["node-version-file", "node-version", "cache"]],
]);
/**
 * The setup inputs allowed with one value only, as a test of the value each reading gives: `persist-credentials`
 * only false (Part I finding 009), so actions/checkout does not leave the job token in .git/config for the later
 * steps that run dependency code. actions/checkout must set it (REQUIRED_SETUP_INPUTS): left out, it is true. The
 * line reading sees the text `false`, the yaml package the boolean false; true, an expression (`${{ … }}`) and any
 * other value are refused. A quoted "false" parses as the string "false", but the line reading sees its quotes and
 * refuses it, so only a plain `false` passes both readings.
 */
const SETUP_INPUT_VALUES = new Map([["persist-credentials", (value) => value === false || (typeof value === "string" && value.trim() === "false")]]);
/** The inputs an action must set, because its default is refused. */
const REQUIRED_SETUP_INPUTS = new Map([["actions/checkout", ["persist-credentials"]]]);
const SETUP_ACTION_AT = /^(actions\/(?:checkout|setup-node))@/;
const SETUP_VERSION_TAG = /^actions\/(?:checkout|setup-node)@v\d+(?:\.\d+){0,2}$/;
/**
 * Whether a step is one of the setup steps allowed before a job's first policy check, from its keys
 * (key → value) and its `with` inputs (input → value, or a problem text when they cannot be read as plain inputs):
 * undefined when it is; null when it does not use actions/checkout or actions/setup-node at all; otherwise the
 * problem, as text, that keeps it from being one.
 */
function setupStepProblem(keys, inputs, where) {
  const uses = keys.get("uses");
  const action = typeof uses === "string" ? SETUP_ACTION_AT.exec(uses)?.[1] : undefined;
  if (action === undefined) return null;
  const at = `${where} (uses ${JSON.stringify(uses)})`;
  if (!SETUP_VERSION_TAG.test(uses)) return `${at} does not take ${action} at a version tag vN, vN.N or vN.N.N`;
  const extra = [...keys.keys()].filter((k) => !["name", "uses", "with"].includes(k));
  if (extra.length) return `${at} sets ${extra.join(", ")}, which is not one of name, uses, with`;
  if (typeof inputs === "string") return `${at} ${inputs}`;
  const allowed = SETUP_ACTIONS.get(action);
  for (const [input, value] of inputs) {
    if (!allowed.includes(input)) return `${at} sets with: ${input}, which is not one of ${allowed.join(", ")}, so the policy steps could check another tree or run other code`;
    if (!["string", "number", "boolean"].includes(typeof value)) return `${at} sets with: ${input} to something other than a plain value`;
    const valid = SETUP_INPUT_VALUES.get(input);
    if (valid !== undefined && !valid(value)) return `${at} sets with: ${input} to ${JSON.stringify(value)}; only false is allowed, so actions/checkout does not keep the job token in .git/config`;
  }
  const missing = (REQUIRED_SETUP_INPUTS.get(action) ?? []).find((input) => !inputs.has(input));
  if (missing !== undefined) return `${at} does not set with: ${missing}, which defaults to true; it must be false, so ${action} does not keep the job token in .git/config`;
  return undefined;
}

/**
 * setupStepProblem for a step of a parsed workflow (the yaml package's reading): undefined when it is an allowed
 * setup step; null when it is not a mapping or uses neither action; otherwise the problem, as text.
 */
function parsedSetupStepProblem(step, where) {
  const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isMap(step)) return null;
  const inputs = step.with === undefined ? new Map() : isMap(step.with) ? new Map(Object.entries(step.with)) : "has a with that is not a mapping of inputs";
  return setupStepProblem(new Map(Object.entries(step)), inputs, where);
}

/**
 * What the `permissions` of a parsed workflow or job asks for beyond a read-only token, as problem texts ([] when
 * nothing; leaving it out is allowed here, ciWorkflowProblems requires it for the workflow): at most contents: read,
 * other scopes only "none". write-all, read-all or a write scope is refused (Graphify, PR #2).
 */
function permissionsProblems(permissions, where) {
  if (permissions === undefined) return [];
  if (permissions === null || typeof permissions !== "object" || Array.isArray(permissions))
    return [`${where} sets permissions ${JSON.stringify(permissions)}, not a mapping with at most contents: read`];
  return Object.entries(permissions)
    .filter(([scope, access]) => !(scope === "contents" && access === "read") && access !== "none")
    .map(([scope, access]) => `${where} sets permissions ${scope}: ${JSON.stringify(access)}; only contents: read (and none for other scopes) is allowed`);
}

// Run by the child: YAML 1.2 core schema, no merge keys, unique string keys, no aliases, warnings count as errors.
const PARSE_YAML = `
const { parseAllDocuments } = await import(process.argv[1]);
let text = "";
for await (const chunk of process.stdin) text += chunk;
const docs = parseAllDocuments(text, { version: "1.2", merge: false, uniqueKeys: true, stringKeys: true, strict: true, prettyErrors: false });
const problems = [];
if (!Array.isArray(docs) || docs.length !== 1) problems.push("it holds " + (Array.isArray(docs) ? docs.length : "no") + " documents, expected 1");
let workflow = null;
if (!problems.length) {
  for (const e of [...docs[0].errors, ...docs[0].warnings]) problems.push(e.message);
  // A %YAML directive (even after a byte order mark, which the package skips) changes the version it parses with;
  // a %TAG directive changes what a tag means. The parent refuses both by text already; this catches the rest.
  const { yaml, tags } = docs[0].directives;
  if (yaml.explicit || yaml.version !== "1.2" || Object.keys(tags).some((handle) => handle !== "!!") || tags["!!"] !== "tag:yaml.org,2002:")
    problems.push("it has a %YAML or %TAG directive, which could change how it is parsed");
  if (!problems.length) {
    try {
      workflow = docs[0].toJS({ maxAliasCount: 0 });
    } catch (e) {
      problems.push(String(e?.message ?? e));
    }
  }
}
process.stdout.write(JSON.stringify({ problems, workflow }));
`;

if (!existsSync(join(root, CI_WORKFLOW))) errors.push(`missing ${CI_WORKFLOW} (CI must run npm run check:ledger, NEXORA-OP-1 §11)`);
else if (!read(CI_WORKFLOW).includes("check:ledger")) errors.push(`${CI_WORKFLOW} must run npm run check:ledger (NEXORA-OP-1 §11)`);
// CI runs this check with the runner's node, not through `npm run check:policy`: npm run starts the script with
// the first sh on a PATH that begins with node_modules/.bin, so a dependency linking a bin named sh or node there
// would run in place of the check that refuses it (section 9c) and exit 0 (NEXORA-OP-1 §2.5).
// Where it runs matters as much: a planted bin that has run (npm ci runs dependencies' install scripts with that
// sh, npm run starts every script with it) can delete itself and its lockfile entry, and a later check passes.
// So the verify job must run, in this order: only actions/checkout and actions/setup-node (at a version tag, with
// only the inputs SETUP_ACTIONS allows: no other ref, repository or path); the check; the install
// `npm ci --ignore-scripts` (no preinstall/install/postinstall script runs; a git, directory or link target's
// prepare script would with npm 10, which section 9e refuses in the lockfile); the check again (now over the
// installed node_modules/.bin); only then anything else.
// ci.yml is read twice, and both readings must agree that it does so:
//  - line by line with node: built-ins only (ciJobSteps, ciPolicyOrderProblems), here: the reading the first,
//    pre-install policy step relies on.
//  - parsed by the yaml package (section 11, ciWorkflowProblems, GF-0050), last of all.
// Both readings hold the ledger-evidence job to the same start: it runs dependency code after its own install, on a
// runner of its own, where the verify job's policy steps check nothing.
if (existsSync(join(root, CI_WORKFLOW))) {
  for (const problem of ciPolicyOrderProblems(read(CI_WORKFLOW))) {
    errors.push(`${CI_WORKFLOW}: ${problem} — the verify job must start with actions/checkout and actions/setup-node, then "run: node scripts/check-policy.mjs", "run: npm ci --ignore-scripts" and "run: node scripts/check-policy.mjs" again before any other step, and so must the ${LEDGER_JOB} job, because a dependency bin that has run in an earlier step can hide itself (NEXORA-OP-1 §2.5)`);
  }
}

/**
 * Section 11: what the yaml package's parse of ci.yml and of every other workflow file finds, as error messages
 * ([] when nothing, or when skipped before the install, which it notes). Called last (see there).
 */
function parsedWorkflowProblems() {
  if (!existsSync(join(root, CI_WORKFLOW))) return [];
  const parsed = parseWorkflow(read(CI_WORKFLOW));
  if (parsed.skipped) {
    console.log(`note: ${parsed.skipped}`);
    return [];
  }
  if (parsed.error) return [`${CI_WORKFLOW}: the policy step cannot be checked: ${parsed.error} (NEXORA-OP-1 §2.5)`];
  const problems = [...ciWorkflowProblems(parsed.workflow).map((problem) =>
    problem.verifyBlock
      ? `${CI_WORKFLOW} must run ${VERIFY_BLOCK.map((run) => `"run: ${run}"`).join(", ")} in job ${VERIFY_JOB} (${JSON.stringify(VERIFY_CHECK)}, the check branch protection requires) right after the second policy check, in that order, with no other step before or between them and each with only a name, so no step can rewrite the pinned scripts, delete the tests or change how npm runs them once the policy check has passed: as parsed by the yaml package, ${problem.text} (Part I finding 004, NEXORA-OP-1 §2.5)`
      : `${CI_WORKFLOW} must run the policy check as its own step "run: node scripts/check-policy.mjs" in job ${VERIFY_JOB} (${JSON.stringify(VERIFY_CHECK)}, the check branch protection requires), unconditionally, in the checkout and with the runner's node, before the install and any npm run, not through npm run, whose PATH starts with node_modules/.bin where a planted sh or node would run in its place: as parsed by the yaml package, ${problem.text} (NEXORA-OP-1 §2.5)`,
  ), ...ciLedgerJobProblems(parsed.workflow).map((text) =>
    `${CI_WORKFLOW} must run ${LEDGER_RUN} as its own step "run: ${LEDGER_RUN}" in job ${LEDGER_JOB} (${JSON.stringify(LEDGER_CHECK)}), with only a name, as the last step and the only one after the second policy check, in a job that sets only ${POLICY_JOB_KEYS.join(", ")}, starts as job ${VERIFY_JOB} does and checks out the full history (fetch-depth: 0): as parsed by the yaml package, ${text} (NEXORA-OP-1 §11)`,
  ), ...ciDevAuditProblems(parsed.workflow).map((text) => `${CI_WORKFLOW}: ${text}`)];
  // GitHub runs every workflow file directly in .github/workflows (.yml or .yaml): a job in any of them could
  // report the required check too.
  const dir = posixPath.dirname(CI_WORKFLOW);
  for (const name of readdirSync(join(root, dir)).sort()) {
    const file = `${dir}/${name}`;
    if (file === CI_WORKFLOW || !/\.ya?ml$/i.test(name) || !statSync(join(root, file)).isFile()) continue;
    const other = parseWorkflow(read(file));
    if (other.error) problems.push(`${file}: cannot be checked for a job that reports the required check ${JSON.stringify(VERIFY_CHECK)}: ${other.error} (NEXORA-OP-1 §2.5)`);
    else for (const text of requiredCheckImpostors(other.workflow, null)) problems.push(`${file}: ${text} (NEXORA-OP-1 §2.5)`);
  }
  return problems;
}

/** The dependency audit that includes devDependencies (tsx, a devDependency, runs the merge gate). */
const DEV_AUDIT_RUN = "npm audit --include=dev --audit-level=high";
/**
 * Part I finding 010: the verify job audits production dependencies only, so the parsed ci.yml must also run
 * DEV_AUDIT_RUN in a job other than verify (an advisory published between two runs must not fail the required
 * check) that nothing skips, excuses or redirects. The job sets only DEV_AUDIT_JOB_KEYS: no `if`,
 * `continue-on-error`, `env` (a registry or other npm setting), `container`, `defaults` or anything else. Its
 * permissions, if set, are at most contents: read (permissionsProblems). Its steps are exactly actions/checkout and
 * actions/setup-node steps that setupStepProblem allows (at a version tag, only the inputs SETUP_ACTIONS allows, so
 * no other ref, repository or path, and persist-credentials set to false), then the audit as the last step, with only
 * a name and a run. So no other step runs in the job: none can write npm_config_registry to $GITHUB_ENV, write an
 * .npmrc or replace package-lock.json before the audit. `--include=dev` wins over an `omit=dev` in the environment
 * or an .npmrc. [] when such a job exists.
 */
const DEV_AUDIT_JOB_KEYS = ["name", "runs-on", "timeout-minutes", "permissions", "steps"];
function ciDevAuditProblems(workflow) {
  const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const jobs = isMap(workflow) && isMap(workflow.jobs) ? Object.entries(workflow.jobs) : [];
  const isAudit = (step) => isMap(step) && Object.keys(step).every((k) => k === "name" || k === "run") && step.run === DEV_AUDIT_RUN;
  const runsAudit = ([id, job]) =>
    id !== VERIFY_JOB &&
    isMap(job) &&
    Object.keys(job).every((k) => DEV_AUDIT_JOB_KEYS.includes(k)) &&
    permissionsProblems(job.permissions, `job ${id}`).length === 0 &&
    Array.isArray(job.steps) &&
    job.steps.length > 0 &&
    isAudit(job.steps[job.steps.length - 1]) &&
    job.steps.slice(0, -1).every((step, i) => parsedSetupStepProblem(step, `step ${i + 1}`) === undefined);
  if (jobs.some(runsAudit)) return [];
  return [`as parsed by the yaml package, no job other than ${VERIFY_JOB} runs the dependency audit that includes devDependencies as a step "run: ${DEV_AUDIT_RUN}" with only a name, as its last step, after only actions/checkout and actions/setup-node steps (each at a version tag, with only the inputs SETUP_ACTIONS allows: no ref, repository or path, and checkout's persist-credentials set to false), in a job that sets only ${DEV_AUDIT_JOB_KEYS.join(", ")}, with permissions at most contents: read (no other step may write $GITHUB_ENV, an .npmrc or the lockfile before it; tsx, a devDependency, runs the merge gate; Part I finding 010)`];
}

/**
 * The jobs of a parsed workflow, other than `exceptJob`, that report or could report the required check
 * VERIFY_CHECK, as problem texts: a check is named after the job's `name` (its id when it has none), compared
 * here case-insensitively and trimmed; a name with an expression (`${{ … }}`) is evaluated by GitHub, so it could
 * be that name; and a job with a strategy (a matrix) reports "<name or id> (<matrix values>)", so a name or id
 * that the required check starts with, followed by " (", could be it.
 */
function requiredCheckImpostors(workflow, exceptJob) {
  const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isMap(workflow) || !isMap(workflow.jobs)) return [];
  const wanted = VERIFY_CHECK.toLowerCase();
  const problems = [];
  for (const [id, job] of Object.entries(workflow.jobs)) {
    if (id === exceptJob) continue;
    const named = isMap(job) && job.name !== undefined && job.name !== null;
    const name = String(named ? job.name : id);
    if (named && name.includes("${{")) {
      problems.push(`job ${id} has a name with an expression, ${JSON.stringify(name)}, which GitHub could evaluate to the required check ${JSON.stringify(VERIFY_CHECK)}`);
    } else if (name.trim().toLowerCase() === wanted) {
      problems.push(`job ${id} reports the required check ${JSON.stringify(VERIFY_CHECK)} too`);
    } else if (isMap(job) && job.strategy !== undefined && wanted.startsWith(`${name.trim().toLowerCase()} (`)) {
      problems.push(`job ${id} has a strategy, so it reports ${JSON.stringify(`${name.trim()} (…)`)} with its matrix values, which could be the required check ${JSON.stringify(VERIFY_CHECK)}`);
    }
  }
  return problems;
}

/**
 * A workflow file parsed by the yaml package, in a child process (the node running this file, an argument array,
 * no shell): { workflow } on success, { error } when it does not parse cleanly (an error or warning, a duplicate or
 * non-string key, an alias, a %YAML/%TAG directive, more than one document) or the package fails, { skipped }
 * when there is no node_modules beside this script yet (CI's first, pre-install policy step).
 * The package is taken only from this script's own checkout (node_modules/yaml), never from an ancestor's, and
 * never when that checkout tracks a file under node_modules (scriptCheckoutTracksNodeModules: then its
 * node_modules is committed code, present even in CI's first step, before the install): { error } instead.
 * It runs the package's code: call it only after every other check has read the file system (section 11). The
 * child's environment has no GitHub Actions file-command variables (GITHUB_ENV, GITHUB_PATH, ...) and no RUNNER_*
 * variable (RUNNER_TEMP holds the directory of those files). That only raises the bar; it is no isolation: the
 * child runs as the same user, the runner keeps the files at a predictable path (<temp>/_runner_file_commands/),
 * so code that looks for them can still write them and change every later step's environment and PATH, and the
 * later steps (lint, tests, build) run dependency code anyway. What keeps its code from changing a check's result
 * is the order: it runs last, after every other check has read what it reads, only from the script's own
 * checkout's node_modules (in CI, what npm ci installed from the checked lockfile), and never from a checkout that
 * commits node_modules (CI's first step).
 */
/** GitHub Actions file commands: a step that writes to these files changes every later step's env, PATH or outputs. */
const FILE_COMMAND_VARS = new Set(["GITHUB_ENV", "GITHUB_PATH", "GITHUB_OUTPUT", "GITHUB_STATE", "GITHUB_STEP_SUMMARY"]);
/** Not passed to the yaml child: the file-command variables and every RUNNER_* variable (RUNNER_TEMP among them). */
const hiddenFromYamlChild = (name) => FILE_COMMAND_VARS.has(name.toUpperCase()) || name.toUpperCase().startsWith("RUNNER_");
let committedNodeModules;
function parseWorkflow(text) {
  committedNodeModules ??= { reason: scriptCheckoutTracksNodeModules() };
  if (committedNodeModules.reason) return { error: `the yaml package is not run: ${committedNodeModules.reason}` };
  const own = join(SCRIPT_CHECKOUT, "node_modules", "yaml");
  let entry;
  try {
    entry = fileURLToPath(import.meta.resolve("yaml"));
    if (!realpathSync(entry).startsWith(realpathSync(own) + sep)) entry = undefined;
  } catch {
    entry = undefined;
  }
  if (entry === undefined) {
    if (!existsSync(join(SCRIPT_CHECKOUT, "node_modules"))) {
      return { skipped: `${CI_WORKFLOW} was read line by line only: node_modules is not installed yet, so the yaml package cannot parse it (CI's second policy step, after npm ci --ignore-scripts, does)` };
    }
    return { error: `the yaml package is not installed in ${own} (npm ci), so ci.yml cannot be parsed` };
  }
  // A directive line may follow a byte order mark (U+FEFF), which the yaml package skips (GF-0050, round 5).
  if (/^\uFEFF?%/m.test(text)) return { error: "it has a %YAML or %TAG directive, which could change how it is parsed" };
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", PARSE_YAML, "--", pathToFileURL(entry).href], {
    input: text,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !hiddenFromYamlChild(name))),
  });
  let out;
  try {
    out = JSON.parse(result.stdout);
  } catch {
    return { error: `the yaml parser did not answer (${result.error?.message ?? `exit ${result.status}`}: ${String(result.stderr).trim().split("\n")[0]})` };
  }
  if (result.status !== 0 || !Array.isArray(out?.problems)) return { error: `the yaml parser failed (exit ${result.status})` };
  if (out.problems.length) return { error: `it does not parse cleanly as one YAML 1.2 document: ${out.problems[0]}` };
  return { workflow: out.workflow };
}

/** A step of a parsed workflow with only a name and a run whose command passes `test`. */
function isPlainRun(step, test) {
  return step !== null && typeof step === "object" && !Array.isArray(step) && Object.keys(step).every((k) => k === "name" || k === "run") && typeof step.run === "string" && test(step.run);
}

/** Step `i` (from 0) of a parsed job, as text for a message. */
function describeStep(step, i) {
  const isMap = step !== null && typeof step === "object" && !Array.isArray(step);
  return `step ${i + 1} (${isMap ? Object.keys(step).join(", ") || "empty" : JSON.stringify(step)}${isMap && typeof step.run === "string" ? `: run ${JSON.stringify(step.run)}` : ""})`;
}

/**
 * What the parsed job `id` (a mapping) lacks of the start that the verify job and the ledger-evidence job share:
 * read-only permissions, only the keys of POLICY_JOB_KEYS, then the setup steps, the policy check, the install and
 * the policy check again (see ciWorkflowProblems). `next` is the index of the step after the second policy check,
 * undefined when the policy steps are not in place: that is one of the problems then.
 */
function policyStartProblems(job, id) {
  const problems = permissionsProblems(job.permissions, `job ${id}`);
  for (const k of Object.keys(job)) if (!POLICY_JOB_KEYS.includes(k)) problems.push(`job ${id} sets ${k}, which is not one of ${POLICY_JOB_KEYS.join(", ")}`);
  const steps = Array.isArray(job.steps) ? job.steps : [];
  if (!Array.isArray(job.steps)) problems.push(`job ${id} has no steps sequence`);
  const setupProblem = (step, i) => parsedSetupStepProblem(step, `step ${i + 1}`);
  let k = 0;
  while (k < steps.length && setupProblem(steps[k], k) === undefined) k++;
  const setupFault = k < steps.length ? setupProblem(steps[k], k) : null;
  if (typeof setupFault === "string") problems.push(setupFault);
  const POLICY_RUN = (run) => run === "node scripts/check-policy.mjs";
  const required = [
    [POLICY_RUN, "the first step after actions/checkout and actions/setup-node is not run: node scripts/check-policy.mjs with only a name"],
    [(run) => /^npm ci --ignore-scripts(?: --no-audit| --no-fund)*$/.test(run), "the step after the first policy check is not the install run: npm ci --ignore-scripts with only a name"],
    [POLICY_RUN, "the step after the install is not the second run: node scripts/check-policy.mjs with only a name"],
  ];
  for (const [test, problem] of required) {
    if (k >= steps.length || !isPlainRun(steps[k], test)) {
      problems.push(k < steps.length ? `${problem}: found ${describeStep(steps[k], k)}` : `${problem}: the job has no such step`);
      return { problems, steps, next: undefined };
    }
    k++;
  }
  return { problems, steps, next: k };
}

/**
 * What keeps the parsed ci.yml from checking the evidence the Graphify ledger cites (NEXORA-OP-1 §11, GF-0050's
 * variant: a mention in a comment does not count), as problem texts ([] when nothing): the job LEDGER_JOB, named
 * LEDGER_CHECK, starts as the verify job does (policyStartProblems), checks out the full history, and has one step
 * more, LEDGER_RUN with only a name, so nothing can skip or excuse the command, or change what it runs, once the
 * policy check has passed. A shallow checkout has to be refused here: check:ledger only notes there that it did not
 * check the cited commits, and passes. It holds for every checkout step of the job, because a later one can make the
 * history shallow again. The job is a required check since 2026-12-27: GitHub refuses a head on which it failed or is
 * missing, and the gated merge one on which it failed, was cancelled or has not ended. This rule refuses a ci.yml
 * without it. A skipped job counts as passed on GitHub, and the gate does not refuse a skipped or a missing run by
 * itself, so the keys that could skip the job (if, needs) have to be refused here.
 */
function ciLedgerJobProblems(workflow) {
  const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const job = isMap(workflow) && isMap(workflow.jobs) ? workflow.jobs[LEDGER_JOB] : undefined;
  if (!isMap(job)) return [`the workflow has no job ${LEDGER_JOB}`];
  const { problems, steps, next } = policyStartProblems(job, LEDGER_JOB);
  if (job.name !== LEDGER_CHECK) problems.unshift(`job ${LEDGER_JOB} is named ${JSON.stringify(job.name)}, not ${JSON.stringify(LEDGER_CHECK)}`);
  if (next === undefined) return problems;
  const checkouts = steps.slice(0, next).flatMap((step, i) => (String(step.uses).startsWith("actions/checkout@") ? [[step, i]] : []));
  if (checkouts.length === 0) problems.push(`job ${LEDGER_JOB} has no actions/checkout step`);
  for (const [step, i] of checkouts) {
    if (step.with["fetch-depth"] !== 0) problems.push(`step ${i + 1} (uses ${JSON.stringify(step.uses)}) does not set with: fetch-depth to 0, so the commits the ledger cites would not be checked`);
  }
  if (next >= steps.length) problems.push(`job ${LEDGER_JOB} has no step after the second policy check`);
  else if (!isPlainRun(steps[next], (run) => run === LEDGER_RUN)) problems.push(`the step after the second policy check is not run: ${LEDGER_RUN} with only a name: found ${describeStep(steps[next], next)}`);
  else if (next + 1 < steps.length) problems.push(`run: ${LEDGER_RUN} is not the last step: found ${describeStep(steps[next + 1], next + 1)} after it`);
  return problems;
}

/**
 * What keeps the parsed ci.yml from running the policy check where it counts ([] when nothing), as
 * { text, verifyBlock? }: the required job `verify` (named VERIFY_CHECK; no other job in ci.yml reports or could
 * report that check, requiredCheckImpostors) starts with
 * actions/checkout and actions/setup-node steps (name, uses, with only; each action at a version tag, and only the
 * `with` inputs SETUP_ACTIONS allows, so none checks out another ref or repository), then the step
 * `run: node scripts/check-policy.mjs`, the install `run: npm ci --ignore-scripts` and the check again, each with
 * a name and a run only, so none has an if, continue-on-error, env, shell, working-directory or any other key that
 * could skip, redirect or change it. The workflow and the job may set only keys that change none of their steps
 * (no env, defaults, if, container, strategy, ...); no key anywhere is a merge key. Right after the second policy
 * check the job runs the steps of VERIFY_BLOCK (lint, typecheck, tests, build among them: Part I finding 004) in
 * that order with no other step before or between them, { text, verifyBlock }: the first one that is missing or
 * changed is reported.
 */
function ciWorkflowProblems(workflow) {
  const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const problems = [];
  const say = (text) => problems.push({ text });
  const mergeKeys = (v, at) => {
    if (Array.isArray(v)) v.forEach((x, i) => mergeKeys(x, `${at}[${i}]`));
    else if (isMap(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (k === "<<") say(`${at} has a merge key <<`);
        else mergeKeys(x, `${at}.${k}`);
      }
    }
  };
  mergeKeys(workflow, "the workflow");
  if (!isMap(workflow)) return [...problems, { text: "the workflow is not a mapping" }];
  const keysOutside = (map, allowed, where) => {
    for (const k of Object.keys(map)) if (!allowed.includes(k)) say(`${where} sets ${k}, which is not one of ${allowed.join(", ")}`);
  };
  // The token the Verify run gets: at most contents: read (other scopes only "none"), at the workflow and job level
  // (policyStartProblems).
  // A PR's own ci.yml asking for write-all, read-all or a write scope is refused (Graphify, PR #2).
  for (const text of permissionsProblems(workflow.permissions, "the workflow")) say(text);
  if (workflow.permissions === undefined) say("the workflow sets no permissions, so its jobs get the repository's default token: it must set contents: read");
  // The events, as `on` names them: one, a list or a mapping. A pull_request run checks the PR with a read-only
  // token; a pull_request_target run would have the base repository's token and secrets (NX-AUD-098).
  const events = isMap(workflow.on) ? Object.keys(workflow.on) : [workflow.on].flat();
  if (!events.includes("pull_request")) say("the workflow does not run on pull_request, so Verify does not check a pull request");
  // A filter (types, branches, paths) leaves some pull requests without the required check.
  const filters = isMap(workflow.on) && isMap(workflow.on.pull_request) ? Object.keys(workflow.on.pull_request) : [];
  if (filters.length) say(`the workflow filters pull_request by ${filters.join(", ")}, so Verify does not check every pull request`);
  if (events.includes("pull_request_target")) say("the workflow runs on pull_request_target, which gives a pull request's run the base repository's token and secrets");
  keysOutside(workflow, ["name", "run-name", "on", "permissions", "concurrency", "jobs"], "the workflow");
  if (!isMap(workflow.jobs)) return [...problems, { text: "the workflow has no jobs mapping" }];
  const job = workflow.jobs[VERIFY_JOB];
  if (!isMap(job)) return [...problems, { text: `the workflow has no job ${VERIFY_JOB}` }];
  if (job.name !== VERIFY_CHECK) say(`job ${VERIFY_JOB} is named ${JSON.stringify(job.name)}, not ${JSON.stringify(VERIFY_CHECK)}`);
  for (const text of requiredCheckImpostors(workflow, VERIFY_JOB)) say(text);
  const { problems: startProblems, steps, next } = policyStartProblems(job, VERIFY_JOB);
  for (const text of startProblems) say(text);
  // Right after the second policy check: VERIFY_BLOCK, in that order, no other step before or between them. Read
  // only once the policy steps are in place: when they are not, that is reported above and the check fails already.
  if (next !== undefined) {
    for (const [i, want] of VERIFY_BLOCK.entries()) {
      const k = next + i;
      if (k >= steps.length || !isPlainRun(steps[k], (run) => run === want)) {
        const found = k < steps.length ? `found ${describeStep(steps[k], k)}` : "the job has no such step";
        problems.push({ text: `step ${i + 1} of the block after the second policy check is not run: ${want} with only a name: ${found}`, verifyBlock: true });
        break;
      }
    }
  }
  return problems;
}

/**
 * The steps of the job `id` of a GitHub Actions workflow in block layout, read line by line, in order:
 * { line, keys: Map(key → value), unknown }. A value is the inline text after `key:` plus any more-indented
 * continuation lines (joined with "\n"); a line this reader does not understand (a quoted or repeated key, a
 * flow-style or otherwise unexpected layout) marks the step unknown. null when there is no `jobs:` → `<id>:`
 * → `steps:` sequence in block layout. Unknown structure fails the order check below, so it fails closed.
 */
function ciJobSteps(text, id) {
  const lines = text.split("\n");
  const indentOf = (l) => /^ */.exec(l)[0].length;
  const isContent = (l) => l.trim() !== "" && !/^\s*#/.test(l);
  const isKey = (l, key) => new RegExp(`^\\s*${key}:[ \\t]*(?:#.*)?$`).test(l);
  /** Index of the direct child `key:` of the block whose content lines run from `from` to `to` (exclusive). */
  const childKey = (from, to, key) => {
    let indent = -1;
    for (let i = from; i < to; i++) {
      if (!isContent(lines[i])) continue;
      if (indent === -1) indent = indentOf(lines[i]);
      if (indentOf(lines[i]) < indent) return -1;
      if (indentOf(lines[i]) === indent && isKey(lines[i], key)) return i;
    }
    return -1;
  };
  /** End (exclusive) of the block under the key line at `at`: the next content line not indented past it. */
  const blockEnd = (at) => {
    for (let i = at + 1; i < lines.length; i++) if (isContent(lines[i]) && indentOf(lines[i]) <= indentOf(lines[at])) return i;
    return lines.length;
  };
  const jobsAt = lines.findIndex((l) => /^jobs:[ \t]*(?:#.*)?$/.test(l));
  if (jobsAt === -1) return null;
  const jobAt = childKey(jobsAt + 1, blockEnd(jobsAt), id);
  if (jobAt === -1) return null;
  const jobEnd = blockEnd(jobAt);
  const stepsAt = childKey(jobAt + 1, jobEnd, "steps");
  if (stepsAt === -1) return null;
  // The sequence may sit at the indentation of `steps:` itself, so its end is read from the item indentation.
  let itemIndent = -1;
  const steps = [];
  let step = null;
  let keyIndent = -1;
  let lastKey = null;
  for (let i = stepsAt + 1; i < jobEnd; i++) {
    const l = lines[i];
    if (!isContent(l)) continue;
    const indent = indentOf(l);
    if (itemIndent === -1) {
      if (indent < indentOf(lines[stepsAt]) || !/^\s*-(?:[ \t]|$)/.test(l)) return null;
      itemIndent = indent;
    }
    if (indent < itemIndent || (indent === itemIndent && !/^\s*-(?:[ \t]|$)/.test(l))) break;
    let body = l;
    if (indent === itemIndent) {
      step = { line: i + 1, keys: new Map(), unknown: false };
      steps.push(step);
      const item = /^(\s*-[ \t]+)(\S.*)$/.exec(l);
      if (!item) {
        step.unknown = true; // "-" alone, its mapping on the next lines: not the layout this file uses
        keyIndent = -1;
        continue;
      }
      keyIndent = item[1].length;
      body = " ".repeat(keyIndent) + item[2];
    }
    if (step === null || step.unknown) continue;
    if (indentOf(body) === keyIndent) {
      const kv = /^\s*([A-Za-z][A-Za-z0-9_-]*):(?:[ \t]+(.*?))?[ \t]*$/.exec(body);
      if (!kv || step.keys.has(kv[1])) {
        step.unknown = true;
        continue;
      }
      lastKey = kv[1];
      step.keys.set(lastKey, kv[2] ?? "");
    } else if (indentOf(body) > keyIndent && lastKey !== null) {
      step.keys.set(lastKey, `${step.keys.get(lastKey)}\n${body.trim()}`);
    } else step.unknown = true;
  }
  return steps;
}

/**
 * What in ci.yml's top level or the own keys of the jobs `ids` is not a plain, allowed, unrepeated key in block
 * layout ([] when nothing). Workflow- and job-level `env`, `defaults`, `container`, `if`, `needs`, `strategy`
 * and `continue-on-error` apply to (or skip) every step, the policy check steps included.
 */
function ciLayoutProblems(text, ids) {
  // The keys allowed at the top of ci.yml (POLICY_JOB_KEYS: directly in these jobs): none changes how its steps run.
  const CI_WORKFLOW_KEYS = ["name", "run-name", "on", "permissions", "concurrency", "jobs"];
  const lines = text.split("\n");
  const indentOf = (l) => /^ */.exec(l)[0].length;
  const isContent = (l) => l.trim() !== "" && !/^\s*#/.test(l);
  const plainKey = (l) => /^ *([A-Za-z][A-Za-z0-9_-]*):(?:[ \t]|$)/.exec(l)?.[1];
  const problems = [];
  /** Checks the content lines at `indent` in [from, to): each a plain key from `allowed`, none repeated. */
  const checkKeys = (from, to, indent, allowed, where) => {
    const seen = new Set();
    let last = null;
    for (let i = from; i < to; i++) {
      const l = lines[i];
      if (!isContent(l) || indentOf(l) > indent) continue;
      // The steps sequence may sit at the indentation of `steps:` itself (ciJobSteps reads it).
      if (last === "steps" && indentOf(l) === indent && /^ *-(?:[ \t]|$)/.test(l)) continue;
      const key = plainKey(l);
      last = key ?? null;
      if (indentOf(l) < indent || /^\s*\t/.test(l) || key === undefined) problems.push(`${where} has a line that is not a plain key in block layout at line ${i + 1}`);
      else if (!allowed.includes(key)) problems.push(`${where} sets ${key} at line ${i + 1}, which is not one of ${allowed.join(", ")}`);
      else if (seen.has(key)) problems.push(`${where} repeats ${key} at line ${i + 1}`);
      else seen.add(key);
    }
  };
  checkKeys(0, lines.length, 0, CI_WORKFLOW_KEYS, "the workflow");
  const jobsAt = lines.findIndex((l) => /^jobs:[ \t]*(?:#.*)?$/.test(l));
  if (jobsAt === -1) return problems;
  const end = (at) => {
    for (let i = at + 1; i < lines.length; i++) if (isContent(lines[i]) && indentOf(lines[i]) <= indentOf(lines[at])) return i;
    return lines.length;
  };
  const jobsEnd = end(jobsAt);
  const first = (from, to) => {
    for (let i = from; i < to; i++) if (isContent(lines[i])) return i;
    return -1;
  };
  const firstJob = first(jobsAt + 1, jobsEnd);
  if (firstJob === -1) return problems;
  const jobIndent = indentOf(lines[firstJob]);
  for (const id of ids) {
    const jobAt = lines.findIndex((l, i) => i > jobsAt && i < jobsEnd && indentOf(l) === jobIndent && new RegExp(`^ *${id}:[ \\t]*(?:#.*)?$`).test(l));
    if (jobAt === -1) continue; // ciPolicyOrderProblems reports a job it does not find
    const firstKey = first(jobAt + 1, end(jobAt));
    if (firstKey !== -1) checkKeys(jobAt + 1, end(jobAt), indentOf(lines[firstKey]), POLICY_JOB_KEYS, `the ${id} job`);
  }
  return problems;
}

/**
 * What keeps ci.yml from running the policy check before anything can run a planted bin ([] when nothing), in the
 * verify job and in the ledger-evidence job. What each job runs after its second policy check (VERIFY_BLOCK,
 * LEDGER_RUN) and the ledger-evidence job's name and fetch-depth are the parsed reading's to check: that step runs
 * once the packages are installed.
 */
function ciPolicyOrderProblems(text) {
  const problems = [];
  // Settings that change how every run step runs (its shell, its directory, code node loads, which node runs)
  // would change the check steps too. Named anywhere, in any key spelling this line reader can see: a plain or
  // quoted key, in a block or a flow mapping ({ NODE_OPTIONS: … }).
  for (const [i, l] of text.split("\n").entries()) {
    for (const m of l.matchAll(/(?:^|[\s{,"'])(defaults|NODE_OPTIONS|NODE_PATH|BASH_ENV|PATH)["']?[ \t]*:/g)) {
      problems.push(`sets ${m[1]} at line ${i + 1}, which changes how the policy check steps run`);
    }
  }
  // And fail closed on every other spelling (an escaped key, a merge key, a key this reader cannot see): the
  // workflow and the two jobs may have only the allowed keys, each a plain key in block layout, so none can
  // set env, defaults, a container, a condition or anything else that applies to the check steps.
  problems.push(...ciLayoutProblems(text, [VERIFY_JOB, LEDGER_JOB]));
  problems.push(...ciPolicyStepsProblems(ciJobSteps(text, VERIFY_JOB), VERIFY_JOB));
  problems.push(...ciPolicyStepsProblems(ciJobSteps(text, LEDGER_JOB), LEDGER_JOB).map((problem) => `in job ${LEDGER_JOB}, ${problem}`));
  return problems;
}

/** What in the steps of the job `id`, as ciJobSteps reads them, breaks the order of the policy steps ([] when nothing). */
function ciPolicyStepsProblems(steps, id) {
  if (steps === null) return [`no jobs → ${id} → steps sequence (block layout) was found`];
  const problems = [];
  const only = (step, allowed) => !step.unknown && [...step.keys.keys()].every((k) => allowed.includes(k));
  // A step's `with` as this reader sees it: nothing after `with:` on its line, then one plain `input: value` per
  // line (any nesting or other layout fails closed).
  const withInputs = (value) => {
    if (value === undefined) return new Map();
    const [inline, ...rest] = value.split("\n");
    const bad = (at) => `has a with that is not one plain input per line in block layout (at ${JSON.stringify(at)})`;
    if (inline !== "" || rest.length === 0) return bad(inline);
    const inputs = new Map();
    for (const line of rest) {
      const kv = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]+(\S.*)$/.exec(line);
      if (!kv || inputs.has(kv[1])) return bad(line);
      inputs.set(kv[1], kv[2]);
    }
    return inputs;
  };
  const setupProblem = (step) => (step.unknown ? null : setupStepProblem(step.keys, withInputs(step.keys.get("with")), `the step at line ${step.line}`));
  const isRun = (step, re) => only(step, ["name", "run"]) && re.test(step.keys.get("run") ?? "");
  let k = 0;
  while (k < steps.length && setupProblem(steps[k]) === undefined) k++;
  const setupFault = k < steps.length ? setupProblem(steps[k]) : null;
  if (typeof setupFault === "string") problems.push(setupFault);
  const required = [
    [/^node scripts\/check-policy\.mjs$/, "the first step after actions/checkout and actions/setup-node is not \"run: node scripts/check-policy.mjs\" (with only a name)"],
    [/^npm ci --ignore-scripts(?: --no-audit| --no-fund)*$/, "the step after the first policy check is not the install \"run: npm ci --ignore-scripts\" (with only a name)"],
    [/^node scripts\/check-policy\.mjs$/, "the step after the install is not the second \"run: node scripts/check-policy.mjs\" (with only a name)"],
  ];
  for (const [re, problem] of required) {
    const step = steps[k];
    if (!step || !isRun(step, re)) return [...problems, step ? `${problem}: found the step at line ${step.line}` : `${problem}: the job has no such step`];
    k++;
  }
  return problems;
}
for (const file of ["docs/workflows/PR-LIFECYCLE.md", ".claude/agents/nexora-pr-steward.md", ".claude/skills/nexora-pr-lifecycle/SKILL.md"]) {
  if (!existsSync(join(root, file))) {
    errors.push(`missing ${file} (it must describe the Graphify ledger triage, npm run graphify:triage, NEXORA-OP-1 §11)`);
  } else if (!read(file).includes("graphify:triage")) {
    errors.push(`${file} must describe the Graphify ledger triage (npm run graphify:triage, NEXORA-OP-1 §11)`);
  }
}

// 9b. Stage reports (NEXORA-OP-1 §8a): the recurring rule and its always-on summary stay in place.
if (existsSync(join(root, POLICY)) && !/^### 8a\. A report after every stage/m.test(read(POLICY))) {
  errors.push(`${POLICY} must keep §8a (a report after every stage)`);
}
// Every report is detailed and closes with "To fix" and "Proposals" (user's instruction, 2026-12-20).
if (existsSync(join(root, POLICY))) {
  // §8a ends at the next level-2 or level-3 heading (GF-0039), so a later subsection cannot satisfy it.
  const s8a = (read(POLICY).split(/^### 8a\./m)[1] ?? "").split(/^#{2,3} /m)[0];
  for (const needle of ["**detailed**", "**To fix**", "**Proposals**"]) {
    if (!s8a.includes(needle)) errors.push(`${POLICY} §8a must require ${needle} in every report`);
  }
}
if (existsSync(join(root, "CLAUDE.md"))) {
  const claude = read("CLAUDE.md");
  if (!claude.includes("**To fix**") || !claude.includes("**Proposals**")) {
    errors.push(`CLAUDE.md must keep the closing "To fix" and "Proposals" sections of every report (NEXORA-OP-1 §8a)`);
  }
}
if (existsSync(join(root, "CLAUDE.md")) && !read("CLAUDE.md").includes("§8a")) {
  errors.push(`CLAUDE.md must keep the stage-report rule (NEXORA-OP-1 §8a)`);
}

// 9c. Gated merge (NEXORA-OP-1 §2.5): the agent merges only through `npm run merge-pr`, whose conditions are
//     code and tests; the raw merge deny rules (section 8) keep the gate from being skipped. The script runs the
//     wrapper scripts/merge-pr.mjs, which runs main's gate (src/github/merge-pr-cli.ts) from a fresh checkout of
//     refs/heads/main with main's lockfile, not the local tree and its node_modules. It starts the wrapper
//     with the node that runs npm ($npm_node_execpath), not a `node` from PATH, where `npm run` puts the local
//     node_modules/.bin first.
const MERGE_PR_SCRIPT = '"$npm_node_execpath" scripts/merge-pr.mjs';
const MERGE_PR_WRAPPER = "scripts/merge-pr.mjs";
if (existsSync(join(root, POLICY))) {
  const s25 = read(POLICY).match(/^### 2\.5 Merging into `main`[\s\S]*?(?=^#{2,3} |(?![\s\S]))/m)?.[0];
  if (!s25) errors.push(`${POLICY} must keep §2.5 (### 2.5 Merging into \`main\`, the gated merge)`);
  else if (!s25.includes("npm run merge-pr")) errors.push(`${POLICY} §2.5 must name the gated command npm run merge-pr`);
}
try {
  const scripts = JSON.parse(read("package.json")).scripts ?? {};
  if (scripts["merge-pr"] !== MERGE_PR_SCRIPT) errors.push(`package.json: "merge-pr" must be exactly ${JSON.stringify(MERGE_PR_SCRIPT)} (NEXORA-OP-1 §2.5)`);
} catch (e) {
  errors.push(`package.json: ${e.message}`);
}
for (const file of [MERGE_PR_WRAPPER, "src/github/merge-readiness.ts", "src/github/merge-pr-cli.ts", "tests/merge-readiness.test.ts", "tests/merge-pr-wrapper.test.ts"]) {
  if (!existsSync(join(root, file))) errors.push(`missing ${file} (gated merge, NEXORA-OP-1 §2.5)`);
}
if (existsSync(join(root, MERGE_PR_WRAPPER))) {
  const wrapper = read(MERGE_PR_WRAPPER);
  for (const needle of ['"src/github/merge-pr-cli.ts"', '"refs/heads/main"', '"--ignore-scripts"', '"cat-file"']) {
    if (!wrapper.includes(needle)) {
      errors.push(`${MERGE_PR_WRAPPER} must run main's gate from a fresh checkout of main (it no longer names ${needle}, NEXORA-OP-1 §2.5)`);
    }
  }
}

// 9d. Bins that would stand in for a tool (NEXORA-OP-1 §2.5). `npm run` starts every script line with the `sh`
//     it finds first on the PATH it builds, whose first entries are the local node_modules/.bin, so a dependency
//     that links a bin named `sh` there runs instead of `npm run merge-pr`'s wrapper (and of every other
//     script); one named node, npm, npx, git or gh stands in for that tool in any script that calls it by name.
//     No package in a lockfile (package-lock.json, npm-shrinkwrap.json) may declare such a bin, and the local
//     node_modules/.bin may not hold one. Names are compared case-insensitively and without a Windows shim
//     extension (`SH`, `gh.cmd`), as a case-insensitive file system or PATHEXT would find them.
//     A lockfile's bin names are compared as npm links them, not as written: npm (npm-normalize-package-bin)
//     treats `\` and `:` as `/` and keeps only the last segment, so `x/sh`, `a:gh` and `y\git` link as sh, gh
//     and git. A string bin is linked under the package's name: both its `name` and the last segment of its
//     lockfile key (whatever the prefix: `node_modules/@s/node`, or `w/sh` for a workspace or link target) are
//     checked. An array bin is linked under each entry's basename.
const RESERVED_BINS = ["sh", "bash", "node", "npm", "npx", "git", "gh"];
const reservedBin = (name) => RESERVED_BINS.includes(String(name).toLowerCase().replace(/\.(?:cmd|ps1|exe|bat|com)$/, ""));
const linkedBinName = (raw) => posixPath.join("/", posixPath.basename(String(raw).replace(/[\\:]/g, "/"))).slice(1);
const lockfileBinNames = (key, entry) => {
  const bin = entry?.bin;
  const raw =
    typeof bin === "string" ? [entry.name ?? "", key]
    : Array.isArray(bin) ? bin
    : bin && typeof bin === "object" ? Object.keys(bin)
    : [];
  return [...new Set(raw.map(linkedBinName))].filter(Boolean);
};
// 9e. Where each package comes from (NEXORA-OP-1 §2.5). `--ignore-scripts` does not keep npm ci from running
//     code with npm 10 (Node 22; npm 11 skips the scripts named here, but this rule holds for every npm):
//     npm (pacote) prepares a git dependency (git+…, git:, github:, a host shorthand, an https URL of a
//     hosted repository) and a directory dependency that is packed rather than linked (file:<dir>, install-links)
//     by running its prepare script, whatever ignore-scripts says; and npm ci runs a link target's prepare script
//     (a local package folder linked by file:<dir> or a workspace; npm 10 logs "run <pkg> prepare <folder>", with
//     install-links false or true) too. In CI that runs between the first and the second policy check, so a bin
//     it plants (node_modules/.bin/sh) runs every later npm script and can hide itself first. So every lockfile
//     package must come from where npm runs none of its scripts at install time: an installed package (a key
//     with a node_modules/ segment) whose `resolved` is a registry tarball
//     https://registry.npmjs.org/<name>/-/<file>.tgz with an `integrity`, or that is bundled in its parent's
//     tarball (`inBundle`, no `resolved`, a plain version). Anything else is refused, so it fails closed: a link
//     (`link: true`), a local package folder (a key other than "" with no node_modules/ segment: a link target
//     or a workspace) and an entry with no `resolved` (npm would fetch it by its `version`, which can be any spec).
const REGISTRY_TARBALL = /^https:\/\/registry\.npmjs\.org\/(?:@[A-Za-z0-9][\w.~-]*\/)?[A-Za-z0-9][\w.~-]*\/-\/[\w.~-]+\.tgz$/;
const INTEGRITY = /^sha(?:512|384|256|1)-[A-Za-z0-9+/]+={0,2}(?: sha(?:512|384|256|1)-[A-Za-z0-9+/]+={0,2})*$/;
const PLAIN_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** Why npm 10 could run a lockfile package's code at install time even with --ignore-scripts (null when it cannot). */
function lockfileSourceProblem(key, entry) {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return "is not an object";
  const { resolved } = entry;
  const shown = JSON.stringify(resolved ?? null);
  // npm 10 runs a link target's prepare script even with --ignore-scripts: neither end of a link may be installed.
  if (entry.link === true) return `is a link to ${shown}, whose target's prepare script npm 10 runs`;
  if (!/(?:^|\/)node_modules\//.test(key)) return "is a local package folder (a link target or a workspace), whose prepare script npm 10 runs";
  if (resolved === undefined && entry.inBundle === true) {
    return typeof entry.version === "string" && PLAIN_VERSION.test(entry.version) ? null : `is bundled with a version ${JSON.stringify(entry.version ?? null)} that is not a plain version`;
  }
  if (typeof resolved !== "string" || !REGISTRY_TARBALL.test(resolved)) return `resolves to ${shown}, not a registry tarball`;
  if (typeof entry.integrity !== "string" || !INTEGRITY.test(entry.integrity)) return `has no valid integrity for ${shown}`;
  return null;
}
// Both rules hold for every lockfile of the tree, not only the root's: a template's lockfile (templates/) is copied into
// a generated project and installed there, in CI too. npm-shrinkwrap.json counts wherever it is, because npm reads it in
// place of the package-lock.json beside it, and so does a stored name such as _package-lock.json.
const LOCKFILE = /(?:package-lock|npm-shrinkwrap)\.json$/i;
for (const lockfile of allFiles.map(posix).filter((path) => LOCKFILE.test(path))) {
  let packages;
  try {
    packages = JSON.parse(read(lockfile))?.packages;
  } catch (e) {
    errors.push(`${lockfile}: ${e.message}`);
    continue;
  }
  if (packages === null || typeof packages !== "object" || Array.isArray(packages)) {
    errors.push(`${lockfile} has no "packages" map (lockfileVersion 2 or 3 expected): its bins cannot be checked (NEXORA-OP-1 §2.5)`);
    continue;
  }
  for (const [key, entry] of Object.entries(packages)) {
    for (const name of lockfileBinNames(key, entry).filter(reservedBin)) {
      errors.push(`${lockfile}: ${JSON.stringify(key)} declares a bin named ${JSON.stringify(name)}, which npm links into node_modules/.bin, first on every npm script's PATH, in place of that tool (NEXORA-OP-1 §2.5)`);
    }
    if (key === "") continue;
    const problem = lockfileSourceProblem(key, entry);
    if (problem) {
      errors.push(`${lockfile}: ${JSON.stringify(key)} ${problem}: only registry tarballs (https://registry.npmjs.org/…/-/….tgz with an integrity) and bundled packages may be installed, because npm 10 runs a git, directory or link target's prepare script even with --ignore-scripts, before CI's second policy check (NEXORA-OP-1 §2.5)`);
    }
  }
}
// A package.json below the root is a template's. This repository's npm ci never runs its scripts: it is no workspace (one
// needs links in the root lockfile, refused above, or npm ci stops). The generated project is installed with
// --ignore-scripts (ADR-0006), so a script that npm would run by itself at an install either never runs or runs only
// where that flag was forgotten. Scripts that are started by name (build, test) are the project's own.
// A template may store the file as _package.json; npm reads no other name that ends like it (bad-package.json).
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare", "predependencies", "dependencies", "postdependencies"];
for (const manifest of allFiles.map(posix).filter((path) => path !== "package.json" && /(?:^|\/)_?package\.json$/i.test(path))) {
  try {
    const value = JSON.parse(read(manifest));
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("is not a JSON object");
    const scripts = value.scripts ?? {};
    for (const name of INSTALL_SCRIPTS.filter((script) => Object.hasOwn(scripts, script))) {
      errors.push(`${manifest}: "${name}" must not exist: npm runs it by itself at an install, and a generated project is installed without package scripts (ADR-0006)`);
    }
  } catch (e) {
    errors.push(`${manifest}: ${e.message}`);
  }
}
const localBin = join(root, "node_modules", ".bin");
if (existsSync(localBin) && statSync(localBin).isDirectory()) {
  for (const name of readdirSync(localBin).filter(reservedBin)) {
    errors.push(`node_modules/.bin/${name} stands in for that tool in every npm script (npm run starts scripts with the first sh on a PATH that begins there; NEXORA-OP-1 §2.5): remove it and the dependency that links it`);
  }
}
// 9f. No tracked file under a node_modules directory (at any depth, in any letter case). A fresh checkout then
//     has no node_modules before the install, so CI's first policy step runs node built-ins only: a committed
//     node_modules/yaml would otherwise run its code in that step (section 11), before the install and the
//     second check, where it could plant a fake node or npm for every later step through $GITHUB_PATH.
for (const file of [...(tracked?.files ?? [])].filter(underNodeModules).sort()) {
  errors.push(`${file} is tracked under node_modules: dependencies are installed by npm ci from the lockfile, never committed, because committed package code would run in CI's first policy step, before the install and the second check (NEXORA-OP-1 §2.5)`);
}

// 10. Secret patterns, in every text file whatever its extension (binary files are skipped).
// Two kinds of secret need more than one pattern (NX-AUD-099): a password in a URL and a value under a secret-looking
// name. A pattern finds the place, and the rules below decide on the value. Both are common in code, templates and
// documentation too, so a value counts only when it holds a digit (or is very long) and is no placeholder, mask or reference.
// Accepted misses, listed in GUARD-RAILS.md: a value without a digit, a short one, one with spaces, a value the rules
// take for a placeholder (your-winter-2026), and names or notations not named here. This search is a second line.
/** Words that open a placeholder: your-…, wpisz-…, changeme2026. A longer word (Yourkshire, Replaced) does not. */
const PLACEHOLDER_START =
  /^-?(?:your|twoj[ae]?|example|placeholder|insert|enter|generate|wygeneruj|wstaw|wpisz|zmie[nń]|tutaj|podaj|uzupe[lł]nij|super-secret|at-least|change[-_]?(?:me|it|this)|replace[-_]?(?:me|this|with))(?![a-z])/i;
/** Words that show it anywhere in a value of plain words in one letter case: my-smtp-password-1, losowy-ciag-32. */
const PLACEHOLDER_WORD = /(?:^|[-_])(?:password|passwd|has[lł]o|secret|key|klucz|example|dummy|fake|losowy|random)(?![a-z])/i;
/** A whole value that says "password": password123, TwojeHaslo123, example_secret. */
const PLACEHOLDER_NAME = /^(?:(?:example|your|my|twoj[ae]?|moje)?[-_]?(?:pass(?:word|wd)?|secret|has[lł]o)|example)[-_]?\d{0,4}$/i;
const isPlaceholder = (value) => {
  if (PLACEHOLDER_NAME.test(value)) return true;
  // "Example-prod-77Kq" and "change-Zimowe-2026" are real passwords.
  if (!value.split(/[-_]/).every((word) => /^\p{L}*\d*$/u.test(word))) return false;
  const oneCase = value === value.toLowerCase() || value === value.toUpperCase();
  return PLACEHOLDER_START.test(value) || (oneCase && PLACEHOLDER_WORD.test(value));
};
/** A value of key characters must be long; one with a letter and one of !@#$%^&*? is a password from 8 on. */
const isLongEnough = (value) => value.length >= 16 || (value.length >= 8 && /[A-Za-z]/.test(value) && /[!@#$%^&*?]/.test(value));
/**
 * ***, xxxxxx, sk_live_xxxxxx1, 1234567890. Not a password that holds such a run among enough other characters: a
 * long value, or 8 letters and digits with both letter cases (a mask shows less of what it hides).
 */
const isMasked = (value) => {
  const rest = value.replace(/\*{3,}|(\w)\1{5,}/g, "");
  const isWholePassword = /\d/.test(rest) && (isLongEnough(rest) || (/^[A-Za-z\d]{8,}$/.test(rest) && /[a-z]/.test(rest) && /[A-Z]/.test(rest)));
  return (rest !== value && !isWholePassword) || /^[a-z_-]*1234567890\d*$/i.test(value);
};
/** $NAME, ${NAME}, {{ name }}, %NAME%, $(command), <name>, [name], a path (/run/secrets/x_1), ^a pattern$ or a link. */
const isTemplate = (value) =>
  /^\$\w+$|\$\{|\{\{|^%\w+%$|^\$\(|^<.*>$|^\[.*\]$|^\(.*\)$|^\^.*\$$|^[a-z]+:\/\/[^@]*$/.test(value) || /^\/[a-z\d_./-]*$/.test(value);
/** How much of a value is read. One that goes on so far without a space is no word: its first digit may come later. */
const READ_LENGTH = 400;
const mayBeSecret = (value) => (/\d/.test(value) || (value.length >= READ_LENGTH && /[A-Za-z]/.test(value))) && !isMasked(value) && !isTemplate(value) && !isPlaceholder(value);

/** scheme://user:password@host. The password may hold an @: the host starts after the last one. */
const URL_WITH_PASSWORD =
  /(?<![A-Za-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s:/?#"'`<>]*:([^\s/"'`<>]{8,})@(?![^\s/@]*@)(?=[\p{L}\d_[${/%"'`])(\[[\da-f:.]*\]|[\p{L}\d_.-]*)/giu;
/** A host that is local or only an example. A variable or an empty host (a socket path) counts as a real one. */
const HARMLESS_HOST =
  /^(?:(?:[\w-]+\.)*(?:localhost|test|invalid|example(?:\.[a-z]{2,6})?)|host\.docker\.internal|127\.[\d.]+|0\.0\.0\.0|\[::1\])\.?$/i;
const hasUrlPassword = (text) =>
  [...text.matchAll(URL_WITH_PASSWORD)].some(
    // A port before other text (https://klient.pl:8443,biuro@klient.pl) is no password.
    ([, password, host]) => mayBeSecret(password) && !/^\d{2,5}[,;|)&?#]/.test(password) && !HARMLESS_HOST.test(host),
  );

/**
 * A secret-looking name, alone or with something around it (password, SMTP_PASSWORD, STRIPE_SECRET_KEY, API_KEY_PAYU,
 * smtpPassword, DB_PASS; a token only after an underscore or as an auth, access, API or bot token). The counts are
 * bounded, and the suffix takes one digit at a time, so that a long line takes linear time.
 */
const SECRET_NAME =
  /(?<![\p{L}\d_-])([A-Za-z0-9_-]{0,64}(?:secret|passwords?|passwd|passphrase|pass|pwd|has[lł]o|(?:api|private|encryption)[_-]?key|[A-Za-z0-9]_token|(?:auth|access|api|bot)token)(?:[_-]?(?:access|key|token|base|value|live|prod|production|test|dev|staging|\d)){0,12}(_[A-Z\d_]{1,30})?)(?![\p{L}\d_-])/giu;
/** DB_PASS, dbPass and bypass_password name a secret, bypass and COMPASS do not. */
const OTHER_WORD = /(?:[a-z]p(?:ass|wd)|[A-Z]P(?:ASS|WD))(?![A-Za-z])(?!.*(?:secret|SECRET|passw|PASSW|api|API))/;
/** API_KEY_PAYU and API_KEY_GOOGLE_MAPS name a secret, PASSWORD_MIN_LENGTH does not. */
const OTHER_THING = /_(?:URL|URI|PATH|FILE|NAME|ID|FIELD|LABEL|HINT|TEXT|ERROR|MIN|MAX|LENGTH|LEN|TTL|EXPIRY|EXPIRES|POLICY|REGEX|PATTERN|RESET)$/i;
/**
 * What leads from the name to its value: "=", ":", ":=", "?=", "=>" or "?:", with the type string or a YAML block sign after it,
 * and a quoted value also on the next line, or with a prefix (r"..."); "||" or "??" before a quoted fallback; or a
 * "value" beside the name (- name: SMTP_PASSWORD, value: "..."). The groups hold the opening quote.
 */
const LEADS_TO_VALUE =
  /\\?["'`]?\]?(?:[ \t]*(?:[:?]?=>?|\??:)(?:[ \t]*&?(?:str|[Ss]tring)(?:[ \t]*\|[ \t]*\w+)?[ \t]*=)?(?:[ \t]*[|>][-+]?[ \t]*\r?\n[ \t]*|\s*\(?(?:[bfru]{1,2}|@)?\\?(["'`])|[ \t]*)|!?\s*(?:\|\||\?\?)\s*(["'`])|,?\s*["']?value["']?[ \t]*[:=][ \t]*(["'`]?))/y;
/**
 * A reference written without quotes: config.mail.password, settings?.smtp.password!, PRZELEWY24_API_KEY. Three
 * digits with letters between them belong to a token (a chat bot's has two dots).
 */
const REFERENCE = /^(?!.*\d[A-Za-z]+\d[A-Za-z]+\d)(?:[A-Za-z_$][\w$]{0,31}(?:[?!]?\.[A-Za-z_$][\w$]{0,31})+!?|[A-Z][A-Z\d]*(?:_[A-Z\d]+)+)$/;
const ENV_REFERENCE = /^(?:(?:process|import\.meta)\.)?env\.\w+!?$/;
/** z.string().min(32), os.environ["SMTP_PASSWORD_1"]. */
const CALL = /^[A-Za-z_$][\w$.]*[([].*[)\]]$/;
/** A value without the punctuation of code, short enough to have been read whole. */
const PLAIN_VALUE = /^[\w!@#$%^&*?.+/=~-]{1,399}$/;
/** The rest of a quoted value: a quote after a backslash, or a doubled one, belongs to it. */
const TO_CLOSING_QUOTE = { '"': /^(?:\\.|""|[^"\\])*/s, "'": /^(?:\\.|''|[^'\\])*/s, "`": /^(?:\\.|[^`\\])*/s };
/** Where the value may end: at the first quote ("{\"password\":\"...\"}") or at the closing one ("abc\"def"). */
const quotedValues = (rest, quote) => [
  rest.split(quote, 1)[0].replace(/\\$/, ""),
  TO_CLOSING_QUOTE[quote].exec(rest)[0].replace(/\\(["'`])/g, "$1"),
];
const isSecretLiteral = (value) => !/\s/.test(value) && isLongEnough(value) && mayBeSecret(value);
/** os.getenv("SMTP_PASSWORD", "..."), define('DB_PASSWORD', '...'): the argument after an upper-case name. */
const NEXT_ARGUMENT = /["'`]\s*,\s*(["'`])/y;
/**
 * A value that looks like a password wherever it stands (SMTP_PASSWORD=... node app.js): both letter cases, a
 * digit and a symbol, no sign of an expression, and no e-mail address.
 */
const isStrongPassword = (value) =>
  /^[\w@#%^*$][\w!@#%^*$+~.-]{7,}$/.test(value) && [/[a-z]/, /[A-Z]/, /\d/, /[!@#%^*$]/].every((kind) => kind.test(value)) &&
  !REFERENCE.test(value) && !/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(value) && mayBeSecret(value);
const hasNamedSecret = (text) =>
  [...text.matchAll(SECRET_NAME)].some((match) => {
    const [name, , suffix] = match;
    if (OTHER_WORD.test(name)) return false;
    if (suffix && (name !== name.toUpperCase() || OTHER_THING.test(suffix))) return false;
    const end = match.index + name.length;
    LEADS_TO_VALUE.lastIndex = NEXT_ARGUMENT.lastIndex = end;
    const lead = LEADS_TO_VALUE.exec(text) ?? (name === name.toUpperCase() ? NEXT_ARGUMENT.exec(text) : null);
    if (!lead) return false;
    const quote = lead[1] ?? lead[2] ?? lead[3];
    const rest = text.slice(end + lead[0].length, end + lead[0].length + READ_LENGTH);
    if (quote) return quotedValues(rest, quote).some(isSecretLiteral);
    // ${SMTP_PASSWORD:-value}, the default of a shell or Compose variable.
    const fallback = text.startsWith("${", match.index - 2) && /^[-=]?([^}]*)\}/.exec(rest);
    if (fallback) return isSecretLiteral(fallback[1]);
    const word = /^\S*/.exec(rest)[0];
    if (isStrongPassword(/^[^\s,;"'`<>|)}\\]*/.exec(word)[0])) return true;
    // A line of its own without "," or ";" (.env, YAML) holds a literal; elsewhere the value is code and ends at the punctuation.
    const before = text.slice(Math.max(0, match.index - 20), match.index);
    const ownLine = /(?:^|\n)[ \t\ufeff]*(?:#[ \t]*)?(?:(?:export|ENV|ARG|set)[ \t]+|-[ \t]+)?$/.test(before) && /^[ \t\r]*(?:\n|$|#)/.test(rest.slice(word.length)) && !/[,;]$/.test(word);
    if (ownLine && name === name.toUpperCase()) {
      // "KEY = settings.KEY_2" is code; "KEY=Hunter2.Secret99" is a value.
      const code = ENV_REFERENCE.test(word) || CALL.test(word) || (/[ \t]/.test(lead[0]) && /^[a-z]/.test(word) && REFERENCE.test(word));
      return !code && isLongEnough(word) && mayBeSecret(word);
    }
    if (ownLine && PLAIN_VALUE.test(word) && !REFERENCE.test(word) && isLongEnough(word) && mayBeSecret(word)) return true;
    const value = /^[^,;"'`<>}]*/.exec(word)[0];
    if (/[([]/.test(value) || REFERENCE.test(value) || ENV_REFERENCE.test(value)) return false;
    return /^[\w\-+/=.~]{16}/.test(value) && mayBeSecret(value);
  });

const secretRes = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{50,}\b/,
  /\bnpm_[A-Za-z0-9]{36}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/,
  // Microsoft Entra ID (Azure AD) client secrets: 3 characters, a digit, "Q~", 31-34 more.
  /(?<![A-Za-z0-9_~.-])[A-Za-z0-9_~.-]{3}\dQ~[A-Za-z0-9_~.-]{31,34}(?![A-Za-z0-9_~.-])/,
  // Keys of services a website uses (NX-AUD-099): Stripe, webhook signing (whsec_), Resend, Google. The digit
  // each must hold keeps placeholders (sk_live_xxxx...) and plain names out.
  /\b[sr]k_live_(?=[A-Za-z]*\d)[A-Za-z0-9]{16,}/,
  /\bwhsec_(?=[A-Za-z+/]*\d)[A-Za-z0-9+/]{24,}/,
  /\bre_(?=[A-Za-z_]*\d)[A-Za-z0-9]{6,12}_[A-Za-z0-9]{20,}/,
  /\bAIza(?=[A-Za-z_-]{0,34}\d)[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/,
  // Generic assignments of a long literal value to a secret-looking key (KEY=..., "token": "..."). A reference to an
  // environment variable under such a name (password: process.env.X) is reported too: telling it from one with a
  // literal fallback takes a parser.
  /\b(?:secret|password|passwd|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|_authToken)["']?\s*[:=]\s*["']?[A-Za-z0-9_\-+/=.~]{16,}/i,
];
const isBinary = (buffer) => buffer.subarray(0, 8000).includes(0);
for (const file of allFiles.filter((f) => !f.endsWith("package-lock.json"))) {
  const buffer = readFileSync(file);
  if (isBinary(buffer)) continue;
  const text = buffer.toString("utf8");
  for (const re of secretRes) if (re.test(text)) errors.push(`${rel(file)}: possible secret (${re.source})`);
  if (hasUrlPassword(text)) errors.push(`${rel(file)}: possible secret (a password in a URL)`);
  if (hasNamedSecret(text)) errors.push(`${rel(file)}: possible secret (a value under a secret-looking name)`);
}

// 11. ci.yml and the other workflows as parsed by the yaml package (GF-0050), after every other check.
//     The job that branch protection requires, with every key that could skip, redirect or alter the check step
//     refused at the workflow, job and step level, and no other job in any workflow that could report that check.
//     The yaml package is a dependency, so this reading needs node_modules: CI's first policy step runs before
//     the install and skips it (it says so), the second one, after `npm ci --ignore-scripts`, runs it. A checkout
//     with node_modules but without the yaml package fails closed, and so does one that tracks a file under
//     node_modules (section 9f refuses that too): its node_modules is committed code, there even in the first step.
//     Loading the package runs its code, with this process's access to the file system: a tampered yaml could
//     delete a planted node_modules/.bin/sh or rewrite the lockfile before a check read them, or lie about the
//     parse. So it runs last, in a child process, once every other check (section 9d's node_modules/.bin scan,
//     the lockfiles, the secret scan, ci.yml's line reading) has read what it reads: what it does then cannot
//     change their result, and a lie about the parse still meets the line reading. It is the first dependency
//     code CI's second check lets run, as `npm run` would be: nothing runs before the scan of node_modules/.bin.
errors.push(...parsedWorkflowProblems());

if (errors.length) {
  console.error(`Policy integrity check FAILED (${errors.length}):`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  process.exit(1);
}
console.log(`Policy integrity check passed (${mustReference.length} referencing files, ${mdFiles.length} Markdown files).`);
