// Guard rails for NEXORA-OP-1 §3: the PreToolUse hook (scripts/hooks/guard-git.mjs) and the
// check:policy rule that keeps the deny rules and the hook registered in .claude/settings.json.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const HOOK = join(ROOT, "scripts/hooks/guard-git.mjs");
const POLICY_SCRIPT = join(ROOT, "scripts/check-policy.mjs");

/** Runs the hook in a temp git repo on `branch`; returns the deny reason or null. */
function hookDecision(command: string, branch = "claude/feature"): string | null {
  const repo = mkdtempSync(join(tmpdir(), "nexora-guard-"));
  try {
    spawnSync("git", ["init", "-q", "-b", branch, repo]);
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: repo });
    const result = spawnSync(process.execPath, [HOOK], { input, encoding: "utf8" });
    expect(result.status).toBe(0);
    if (!result.stdout.trim()) return null;
    const out = JSON.parse(result.stdout) as {
      hookSpecificOutput: { hookEventName: string; permissionDecision: string; permissionDecisionReason: string };
    };
    expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
    return out.hookSpecificOutput.permissionDecisionReason;
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

describe("guard-git PreToolUse hook", () => {
  it.each([
    "git push origin :feature-x",
    "git push -d origin feature-x",
    "git push --delete origin feature-x",
    "git push origin --delete feature-x",
    "git push --force origin x",
    "git push --force-with-lease origin x",
    "git push -fu origin x",
    "git -C . push --force origin x",
    "git -c core.x=y push -f origin x",
    "git push origin +HEAD:x",
    "git push --mirror origin",
    "git push origin main",
    "git push origin main --no-verify",
    "git push origin HEAD:main",
    "git push origin HEAD:refs/heads/main",
    "git push origin refs/heads/main",
    "git reset --hard",
    "git reset HEAD~1 --hard",
    "git -c x=y reset --hard",
    "git clean -xdf",
    "git clean -fd",
    "git branch -D old",
    "git branch --delete --force old",
    "git filter-repo --path secret",
    "git filter-branch --tree-filter x",
    "gh pr merge 1 --squash",
    "gh api -X PUT repos/o/r/pulls/1/merge",
    "gh repo delete o/r --yes",
    "cd /tmp && git push origin main",
    "npm test; git push --force origin x",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "git push -u origin claude/blissful-goldberg-keaxoi",
    "git push origin claude/fix-main",
    "git push -u origin feature-flags",
    "git push -u origin claude/x 2>&1 | tail -3",
    "git fetch origin main",
    "git diff main...HEAD",
    "git log origin/main",
    "git merge --no-edit FETCH_HEAD",
    "git reset --soft HEAD~1",
    "git clean -n",
    "git branch -d merged-branch",
    "gh api repos/o/r/pulls/1",
    "gh api repos/o/r/pulls/1/merge",
    'echo "git push --force"',
    "npm run verify",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it("denies a push that names no refspec while main is checked out, and allows it on a feature branch", () => {
    expect(hookDecision("git push", "main")).toMatch(/main is checked out/);
    expect(hookDecision("git push -u origin HEAD", "main")).toMatch(/main is checked out/);
    expect(hookDecision("git push")).toBeNull();
    expect(hookDecision("git push -u origin HEAD")).toBeNull();
  });

  it("gives no opinion on unreadable input", () => {
    const result = spawnSync(process.execPath, [HOOK], { input: "not json", encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
  });
});

describe("check:policy guard-rail section", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  /** Copies the repository (without dependencies and history) and edits its settings. */
  function runPolicyWith(edit: (settings: Record<string, unknown>) => void): { status: number | null; output: string } {
    dir = mkdtempSync(join(tmpdir(), "nexora-policy-"));
    cpSync(ROOT, dir, {
      recursive: true,
      filter: (src) => !/[\\/](node_modules|\.git|dist|coverage|out)$/.test(src),
    });
    const settingsPath = join(dir, ".claude/settings.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
    edit(settings);
    writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    const result = spawnSync(process.execPath, [POLICY_SCRIPT, dir], { encoding: "utf8" });
    return { status: result.status, output: result.stdout + result.stderr };
  }

  it("passes on an unmodified copy", () => {
    expect(runPolicyWith(() => undefined).status).toBe(0);
  });

  it("fails when any deny rule is removed", () => {
    const { status, output } = runPolicyWith((s) => {
      const permissions = s.permissions as { deny: string[] };
      permissions.deny = permissions.deny.filter((r) => r !== "mcp__github__merge_pull_request");
    });
    expect(status).toBe(1);
    expect(output).toContain("missing deny rule mcp__github__merge_pull_request");
  });

  it("fails when the guard hook is unregistered", () => {
    const { status, output } = runPolicyWith((s) => {
      delete s.hooks;
    });
    expect(status).toBe(1);
    expect(output).toContain("guard-git.mjs must be registered");
  });

  it("fails when bypassPermissions is set", () => {
    const { status, output } = runPolicyWith((s) => {
      (s.permissions as Record<string, unknown>).defaultMode = "bypassPermissions";
    });
    expect(status).toBe(1);
    expect(output).toContain("must not set bypassPermissions");
  });
});
