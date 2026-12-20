#!/usr/bin/env node
// PreToolUse guard for Bash (NEXORA-OP-1 §3). Complements the permissions.deny rules in
// .claude/settings.json: glob rules cannot express refspec deletions (`git push origin :x`), pushes
// that reach `main` without naming it (bare `git push` while `main` is checked out), combined short
// flags or `git -C <dir>` / `git -c k=v` wrappers. This hook parses each command token by token.
// It only denies; it never allows anything the permission rules would ask about.
//
// Input: the PreToolUse JSON on stdin. Output: a deny decision as JSON, or nothing (no opinion).
// Exported helpers are unit-tested in tests/guard-rails.test.ts.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PROTECTED = new Set(["main"]);

/** Split a shell command into simple commands on ;, &&, ||, | and newlines (quotes respected). */
export function splitCommands(command) {
  const parts = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < command.length) cur += command[++i];
      else cur += c;
      continue;
    }
    // Redirections such as 2>&1, >&2 and &> are not command separators.
    if (c === "&" && (command[i - 1] === ">" || command[i + 1] === ">")) {
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      continue;
    }
    if (c === "\\" && i + 1 < command.length) {
      cur += command[++i];
      continue;
    }
    if (c === ";" || c === "\n" || c === "|" || c === "&") {
      if ((c === "&" || c === "|") && command[i + 1] === c) i++;
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

const tokenize = (simple) => simple.split(/\s+/).filter(Boolean);

/** Drop leading env assignments, `env`, `command`, `sudo`, `time`, then git's global options. */
function stripPrefixes(tokens) {
  let t = [...tokens];
  while (t.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0]) || ["env", "command", "sudo", "time", "nohup"].includes(t[0]))) t = t.slice(1);
  if (t[0] !== "git" && !/\/git$/.test(t[0] ?? "")) return t;
  const out = ["git"];
  let i = 1;
  while (i < t.length && t[i].startsWith("-")) {
    // git -C <dir>, -c <k=v>, --git-dir <d>, --work-tree <d>, --namespace <n> take a value.
    if (["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(t[i])) i += 2;
    else i += 1;
  }
  return out.concat(t.slice(i));
}

const shortFlags = (tok) => (/^-[A-Za-z]+$/.test(tok) ? tok.slice(1).split("") : []);

function currentBranch(cwd) {
  try {
    return execFileSync("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

/** Returns a reason string when the simple command is prohibited, else null. */
export function checkSimpleCommand(simple, { branch = null } = {}) {
  const t = stripPrefixes(tokenize(simple));
  if (t[0] === "gh") {
    if (t[1] === "pr" && t[2] === "merge") return "merging a pull request needs the user's explicit authorization";
    if (t[1] === "repo" && t[2] === "delete") return "deleting a repository needs the user's explicit authorization";
    if (t[1] === "api" && (t.some((x) => /pulls\/\d+\/merge\b/.test(x) && !/[?&]/.test(x)) || /mergePullRequest/.test(simple))) {
      const method = t.findIndex((x) => x === "-X" || x === "--method");
      const isRead = method === -1 ? !/mergePullRequest/.test(simple) && !t.some((x) => /^-[fF]$|^--(raw-)?field$|^--input$/.test(x)) : /^get$/i.test(t[method + 1] ?? "");
      if (!isRead) return "merging a pull request needs the user's explicit authorization";
    }
    return null;
  }
  if (t[0] !== "git") return null;
  const sub = t[1];
  const args = t.slice(2);
  const flags = args.filter((a) => a.startsWith("-"));
  const shorts = flags.flatMap(shortFlags);

  if (sub === "push") {
    if (flags.some((f) => /^--force(-with-lease|-if-includes)?(=|$)/.test(f)) || shorts.includes("f"))
      return "force-push needs the user's explicit authorization";
    if (flags.includes("--mirror")) return "mirror push rewrites the remote and needs explicit authorization";
    if (flags.includes("--delete") || shorts.includes("d")) return "deleting a remote branch needs explicit authorization";
    if (flags.includes("--all") || flags.includes("--prune")) return "pushing all branches or pruning remote refs needs explicit authorization";
    // Positional arguments after the remote are refspecs. Value-taking options are skipped.
    const positional = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (["--repo", "--receive-pack", "--exec", "-o", "--push-option", "--recurse-submodules"].includes(a)) {
        i++;
        continue;
      }
      if (!a.startsWith("-")) positional.push(a);
    }
    const refspecs = positional.slice(1);
    for (const r of refspecs) {
      if (r.startsWith("+")) return "force-push (+refspec) needs the user's explicit authorization";
      if (r.startsWith(":")) return "deleting a remote branch (:refspec) needs explicit authorization";
      const dst = (r.includes(":") ? r.slice(r.indexOf(":") + 1) : r).replace(/^refs\/heads\//, "");
      if (PROTECTED.has(dst)) return `pushing to ${dst} needs the user's explicit authorization (merge through a pull request)`;
      if (!r.includes(":") && (r === "HEAD" || r === "@") && branch && PROTECTED.has(branch))
        return `pushing HEAD while ${branch} is checked out needs the user's explicit authorization`;
    }
    if (refspecs.length === 0 && branch && PROTECTED.has(branch))
      return `pushing while ${branch} is checked out needs the user's explicit authorization`;
    return null;
  }
  if (sub === "reset" && flags.includes("--hard")) return "git reset --hard discards work and needs explicit authorization";
  if (sub === "clean" && (shorts.includes("f") || flags.includes("--force"))) return "git clean -f deletes untracked files and needs explicit authorization";
  if (sub === "branch" && (shorts.includes("D") || (flags.includes("--delete") && (flags.includes("--force") || shorts.includes("f")))))
    return "force-deleting a branch needs explicit authorization";
  if (sub === "filter-branch" || sub === "filter-repo") return "rewriting history needs explicit authorization";
  if (sub === "update-ref" && (flags.includes("-d") || /refs\/heads\/main\b/.test(simple))) return "changing refs directly needs explicit authorization";
  return null;
}

/** Returns the first prohibition reason for a full Bash command, else null. */
export function checkCommand(command, opts = {}) {
  for (const simple of splitCommands(command)) {
    const reason = checkSimpleCommand(simple, opts);
    if (reason) return reason;
  }
  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return; // No opinion on unreadable input: the permission rules still apply.
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") return;
  const needsBranch = /\bgit\b[^\n;&|]*\bpush\b/.test(command);
  const reason = checkCommand(command, { branch: needsBranch ? currentBranch(input.cwd || process.cwd()) : null });
  if (!reason) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `NEXORA-OP-1 §3: ${reason}. Do not work around this guard; ask the user.`,
      },
    }),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
