// Test helpers for the PreToolUse guard (scripts/hooks/guard-git.mjs). Most guard tests run the hook's own
// decision function in this process (fastDecision, the stage that decides nearly every command in the real
// hook) instead of spawning a hook process per case; a decision that stage hands to the worker is made by
// spawning the real hook. End-to-end tests (stdin/stdout protocol, worker, watchdog, environment) spawn it.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect } from "vitest";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const HOOK = join(ROOT, "scripts/hooks/guard-git.mjs");

interface GuardModule {
  fastDecision(command: string, cwd: string, opts?: { budgetMs?: number; fastMs?: number }): { reason: string | null } | null;
  denyMessage(reason: string): string;
  withHardLimit<T>(fn: () => T, ms: number): { done: true; value: T } | { done: false };
}

const hookUrl: string = pathToFileURL(HOOK).href;
const guard = (await import(hookUrl)) as GuardModule;

/** Decisions the in-process stage handed to the spawned hook (it could not decide within its limits). */
export const escalations: string[] = [];

/**
 * Spawns the hook with the PreToolUse JSON for `command` run in `cwd`; returns the deny message or null.
 * Checks the hook's output protocol (exit status 0, a deny decision as JSON, or nothing).
 */
export function spawnHook(command: string, cwd: string, env: Record<string, string | undefined> = process.env): string | null {
  const input = JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd });
  const result = spawnSync(process.execPath, [HOOK], { input, encoding: "utf8", env });
  expect(result.status).toBe(0);
  if (!result.stdout.trim()) return null;
  const out = JSON.parse(result.stdout) as {
    hookSpecificOutput: { hookEventName: string; permissionDecision: string; permissionDecisionReason: string };
  };
  expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
  expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
  return out.hookSpecificOutput.permissionDecisionReason;
}

/** The hook's decision for `command` run in `cwd`, made in this process (deny message or null). */
export function decideInProcess(command: string, cwd: string): string | null {
  const first = guard.fastDecision(command, cwd);
  if (first === null) {
    escalations.push(command);
    return spawnHook(command, cwd);
  }
  return first.reason === null ? null : guard.denyMessage(first.reason);
}

/** The in-process stage alone: { reason } or null when it hands the decision on. */
export function fastDecision(command: string, cwd: string, opts?: { budgetMs?: number; fastMs?: number }): { reason: string | null } | null {
  return guard.fastDecision(command, cwd, opts);
}

/** Runs `fn` under the hard time limit the hook's in-thread stage uses. */
export function withHardLimit<T>(fn: () => T, ms: number): { done: true; value: T } | { done: false } {
  return guard.withHardLimit(fn, ms);
}

const repos = new Map<string, string>();

/**
 * An empty repository with `branch` checked out, shared by the tests of this process (the guard only
 * reads it). removeRepos() deletes them.
 */
export function repoOn(branch: string): string {
  let repo = repos.get(branch);
  if (!repo) {
    repo = mkdtempSync(join(tmpdir(), "nexora-guard-"));
    spawnSync("git", ["init", "-q", "-b", branch, repo]);
    repos.set(branch, repo);
  }
  return repo;
}

export function removeRepos(): void {
  for (const repo of repos.values()) rmSync(repo, { recursive: true, force: true });
  repos.clear();
}
