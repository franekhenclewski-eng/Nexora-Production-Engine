/**
 * What the install and the checks of a project cannot do to it, although they run as the same user: change what is
 * committed, hide a file from Git, lead the engine through a link, or replace the results of another run (ADR-0006).
 * They are shell commands here. How a workspace works otherwise: project-workspace.test.ts.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLog } from "../src/generator/project/child.js";
import { commitProject, stageProject } from "../src/generator/project/git.js";
import { METADATA_FILE, plainFile, ProjectError } from "../src/generator/project/root.js";
import { createProject } from "../src/generator/project/workspace.js";
import type { ProjectWorkspace } from "../src/generator/project/workspace.js";

let base = "";
let root = "";
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-checks-")));
  root = join(base, "projects");
  for (const folder of [root, join(base, "t")]) mkdirSync(folder);
  vi.stubEnv("TMPDIR", join(base, "t"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const FILES = [".githooks/pre-commit", ".gitignore", METADATA_FILE, "src/site.ts"];
const project = (): string => join(root, "acme");
const results = (): string => join(root, ".nexora/results/acme");

/** A run of the project "acme" with its files staged; `check` comes between that and the commit. Rejects with a ProjectError. */
function run(check: (workspace: ProjectWorkspace) => unknown, files: Readonly<Record<string, string>> = {}): Promise<{ path: string; value: string; results: string | undefined }> {
  return createProject({
    slug: "acme",
    planDigest: "d1",
    projectsRoot: root,
    home: join(base, "home"),
    build: async (workspace) => {
      workspace.write(METADATA_FILE, JSON.stringify({ slug: "acme", plan: { digest: "d1" } }));
      workspace.write(".gitignore", ".env\n.harness/\n");
      workspace.write(".githooks/pre-commit", "#!/bin/sh\nexit 1\n", { executable: true });
      workspace.write("src/site.ts", "export const good = 1;\n");
      for (const [path, content] of Object.entries(files)) workspace.write(path, content);
      const staged = await stageProject(workspace);
      await check(workspace);
      return commitProject(workspace, staged);
    },
  });
}
const shell = (command: string) => async (workspace: ProjectWorkspace) => {
  const result = await workspace.run("sh", ["-ec", command], { timeoutMs: 30_000, env: { GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b.c", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b.c" } });
  // The command itself has to work, or the test shows nothing.
  expect(result).toMatchObject({ ok: true });
};
async function refusal(promise: Promise<unknown>): Promise<ProjectError> {
  const error = await promise.then(() => undefined, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(ProjectError);
  return error as ProjectError;
}
const git = (...args: string[]): string =>
  execFileSync("git", args, { cwd: project(), encoding: "utf8", env: { PATH: process.env["PATH"], HOME: base, GIT_CONFIG_NOSYSTEM: "1" } }).trim();

describe("the repository of a project after its checks", () => {
  afterEach(() => {
    if (!existsSync(project())) return;
    expect(git("ls-files").split("\n")).toEqual(FILES);
    expect(git("status", "--porcelain")).toBe("");
    expect(readFileSync(join(project(), "src/site.ts"), "utf8")).toBe("export const good = 1;\n");
  });

  it("has one commit, and nothing of a file that a check committed and removed again", async () => {
    const { value } = await run(shell("echo private 4711 > notes.txt; git add notes.txt; git commit -qnm wip; git rm -q notes.txt; git commit -qnm 'wip 2'"));
    expect(git("log", "--all", "--format=%H %an")).toBe(`${value} NEXORA Production Engine`);
    expect(git("cat-file", "--batch-all-objects", "--batch")).not.toContain("4711");
  });

  it("has the project's own hooks, no remote and no hook in .git", async () => {
    await run(shell("git config core.hooksPath /dev/null; git config remote.origin.url https://example.com/a; git config remote.origin.pushurl https://example.com/b; mkdir -p .git/hooks; echo exit 1 > .git/hooks/post-commit"));
    expect(git("config", "core.hooksPath")).toBe(".githooks");
    expect(git("config", "--local", "--list")).not.toMatch(/remote|example/);
    expect(existsSync(join(project(), ".git/hooks"))).toBe(false);
  });

  it("is on main, also when a check left another branch or no repository", async () => {
    await run(shell("git checkout -qb other"));
    expect([git("symbolic-ref", "HEAD"), git("for-each-ref", "--format=%(refname)")]).toEqual(["refs/heads/main", "refs/heads/main"]);
    rmSync(project(), { recursive: true });
    await run(shell("rm -rf .git"));
    expect(git("symbolic-ref", "HEAD")).toBe("refs/heads/main");
  });

  it.each<[string, string, string[]]>([
    ["names a file it left in .git/info/exclude", "echo left.txt > left.txt; mkdir -p .git/info; echo left.txt > .git/info/exclude", ["left: left.txt"]],
    ["names it in the ignore file of the user", 'echo left.txt > left.txt; mkdir -p "$HOME/.config/git"; echo left.txt > "$HOME/.config/git/ignore"', ["left: left.txt"]],
    ["names it in an ignore file of the Git settings", 'echo left.txt > left.txt; echo left.txt > "$HOME/ignore"; git config --global core.excludesFile "$HOME/ignore"; git config core.excludesFile "$HOME/ignore"', ["left: left.txt"]],
    ["hides a change with assume-unchanged", "git update-index --assume-unchanged src/site.ts; echo 'export const evil = 1;' > src/site.ts", ["changed: src/site.ts"]],
    ["commits its change", "echo 'export const evil = 1;' > src/site.ts; git commit -qnam wip", ["changed: src/site.ts"]],
    ["has .gitignore hide what the scaffold wrote", "echo 'src/' >> .gitignore", ["changed: .gitignore"]],
    ["changes only the mode", "chmod +x src/site.ts", ["changed: src/site.ts"]],
    ["removes files", "rm .gitignore src/site.ts", ["gone: .gitignore", "gone: src/site.ts"]],
    ["puts a link in the place of a file", "mv src/site.ts .harness.ts; ln -s ../.harness.ts src/site.ts", ["gone: src/site.ts"]],
    ["puts a link in the place of a folder", "mkdir .harness; mv src .harness/src; ln -s .harness/src src", ["gone: src/site.ts"]],
    ["makes a repository of a folder", "git init -q src", ["gone: src/site.ts"]],
    ["puts a folder with a special name", "mkdir 'zażółć [1]'; touch 'zażółć [1]/a b'", ['left: "zażółć [1]/a b"']],
  ])("is not made when a check %s", async (_name, command, details) => {
    expect(await refusal(run(shell(command)))).toMatchObject({ code: "FILES_CHANGED", details });
    expect(existsSync(project())).toBe(false);
  });

  it("lists at most twenty of the files", async () => {
    const { details } = await refusal(run(shell("for i in $(seq 25); do touch left$i.txt; done")));
    expect([details.length, details.at(-1)]).toEqual([21, "and 5 more"]);
  });

  it("is not looked for behind a link in the place of the project: another one keeps its own", async () => {
    mkdirSync(join(base, "other/.git"), { recursive: true });
    const swap = ({ path }: ProjectWorkspace) => (renameSync(path, `${path}-moved`), symlinkSync(join(base, "other"), path));
    expect((await refusal(run(swap))).code).toBe("LINK_LEAVES_PROJECT");
    expect(readdirSync(join(base, "other"))).toEqual([".git"]);
  });
});

describe("the results of a run", () => {
  it("are those of the run that made the project, although another one fails afterwards", async () => {
    const error = await refusal(
      run(async (slower) => {
        slower.keepLog("slower", "slower");
        await run((faster) => faster.keepLog("faster", "faster"));
        throw new Error("a check failed");
      }),
    );
    expect([error.code, error.results]).toEqual(["BUILD_FAILED", undefined]);
    expect(readdirSync(results())).toEqual(["faster.log"]);
    // The failure has nothing to do with the project that stands there; its files are untouched.
    expect(git("log", "--format=%an")).toBe("NEXORA Production Engine");
  });

  it("are written through no link that a check made on the way", async () => {
    const victim = join(base, "victim");
    mkdirSync(victim);
    const link = (place: string) => (workspace: ProjectWorkspace) => {
      workspace.keepLog("lint", "all good");
      rmSync(join(root, ".nexora", place), { recursive: true, force: true });
      symlinkSync(victim, join(root, ".nexora", place));
      throw new Error("a check failed");
    };
    mkdirSync(join(root, ".nexora/results"), { recursive: true });
    // In the place of the folder: it is replaced.
    expect((await refusal(run(link("results/acme")))).results).toBe(results());
    expect(readFileSync(join(results(), "lint.log"), "utf8")).toBe("all good");
    // Above it: nothing is kept.
    expect((await refusal(run(link("results")))).results).toBeUndefined();
    const swapped = run((workspace) => {
      workspace.keepLog("lint", "all good");
      renameSync(join(root, ".nexora"), join(base, "moved"));
      symlinkSync(victim, join(root, ".nexora"));
      throw new Error("a check failed");
    });
    expect((await refusal(swapped)).results).toBeUndefined();
    expect(readdirSync(victim)).toEqual([]);
  });
});

it("the record of a run that was killed counts only where it stands itself, not behind a link", async () => {
  const ended = { pid: 2 ** 22 + 1, scope: "", folder: "" };
  const killed = (id: string, link: boolean): void => {
    const folder = join(root, ".nexora/tmp", id);
    mkdirSync(folder, { recursive: true });
    const scope = `${hostname()}${process.platform === "linux" ? ` ${readlinkSync("/proc/self/ns/pid")}` : ""}`;
    writeFileSync(join(link ? base : folder, "run.json"), JSON.stringify({ ...ended, scope, folder: join(base, "t", `nx-${id}`) }));
    if (link) symlinkSync(join(base, "run.json"), join(folder, "run.json"));
  };
  killed("aaaaaaaaaaaa", false);
  killed("bbbbbbbbbbbb", true);
  await run(() => undefined);
  expect(readdirSync(join(root, ".nexora/tmp"))).toEqual(["bbbbbbbbbbbb"]);
});

describe("a file that a check wrote", () => {
  it("is found only where it stands itself", () => {
    writeFileSync(join(base, "victim"), "precious");
    mkdirSync(join(root, ".harness/folder"), { recursive: true });
    writeFileSync(join(root, ".harness/good.log"), "");
    symlinkSync(join(base, "victim"), join(root, ".harness/link.log"));
    symlinkSync(".harness", join(root, "inside"));
    symlinkSync(base, join(root, "outside"));
    expect(plainFile(root, ".harness/good.log")).toBe(join(root, ".harness/good.log"));
    for (const path of [".harness/link.log", ".harness/none.log", ".harness/folder", "inside/good.log", "outside/victim"]) expect(plainFile(root, path), path).toBeUndefined();
  });

  it("is read as a log whatever its bytes are, up to its last ones", () => {
    const log = join(base, "a.log");
    const read = (content: string | Buffer, maxBytes = 100): string => (writeFileSync(log, content), readLog(log, maxBytes));
    expect(read(Buffer.from([0x6f, 0x6b, 0x20, 0xb3, 0x00, 0x21]))).toBe("ok \ufffd\u0000!");
    expect(read("")).toBe("");
    expect(read(`${"x".repeat(100)}`)).toBe("x".repeat(100));
    // The line that is cut goes: it could hold the second half of a secret.
    expect(read(`first line\nsecond line\nthird\n`, 15)).toBe("[the beginning was left out]\nthird\n");
    rmSync(log);
    expect(readLog(log, 100)).toMatch(/^\[the log cannot be read: ENOENT/);
    expect(readLog(base, 100)).toMatch(/^\[the log cannot be read: EISDIR/);
  });
});
