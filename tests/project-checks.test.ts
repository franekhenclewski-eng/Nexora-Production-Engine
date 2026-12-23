/**
 * What the install and the checks of a project cannot do to it, although they run as the same user: change what is
 * committed, hide a file from Git, lead the engine through a link, or replace the results of another run (ADR-0006).
 * They are shell commands here. How a workspace works otherwise: project-workspace.test.ts.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLog } from "../src/generator/project/child.js";
import { commitProject, stageProject } from "../src/generator/project/git.js";
import { METADATA_FILE, plainFile, ProjectError, readPlain } from "../src/generator/project/root.js";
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

/** One name is also a pattern for Git, as that of a route can be: it fits src/..ts. */
const FILES = [".githooks/pre-commit", ".gitignore", METADATA_FILE, "src/[...slug].ts", "src/site.ts"];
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
      workspace.write("src/[...slug].ts", "");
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

  /** Rewrites a file so that its text is the same in UTF-16. */
  const encode = (path: string): string => `iconv -f UTF-8 -t UTF-16LE ${path} > "$TMPDIR/new"; cat "$TMPDIR/new" > ${path}`;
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
    ["puts a link in the place of a folder", "mkdir .harness; mv src .harness/src; ln -s .harness/src src", ["gone: src/[...slug].ts", "gone: src/site.ts"]],
    ["makes a repository of a folder", "git init -q src", ["left: src/.git"]],
    ["leaves an empty repository", "git init -q other", ["left: other/.git"]],
    ["leaves a folder or a file that Git skips by its name", "mkdir -p public/.git; touch public/.git/x.js .githooks/.git; mkdir src/.GIT", ["left: .githooks/.git", "left: public/.git", "left: src/.GIT"]],
    ["leaves a pipe or a socket, which Git skips by its kind", `mkfifo src/pipe.ts; node -e 'require("net").createServer().listen("socket", () => process.kill(process.pid, "SIGKILL"))' || true`, ["left: socket", "left: src/pipe.ts"]],
    ["puts a folder with a special name", "mkdir 'zażółć [1]'; touch 'zażółć [1]/a b'", ["left: zażółć [1]/a b"]],
    ["leaves a file whose name is a space or invisible", "touch ' ' \"$(printf '\\342\\200\\213')\"", ["left:  ", "left: "]],
    ["leaves a file that fits the name of another", "touch src/..ts", ["left: src/..ts"]],
    ["hides what it left with a .gitignore of a folder", "mkdir pages; echo '*' > pages/.gitignore; touch pages/admin.ts; echo left.txt > src/.gitignore; touch src/left.txt", [
      "left: pages/.gitignore", "left: pages/admin.ts", "left: src/.gitignore", "left: src/left.txt",
    ]],
    ["has Git read a file in another encoding", `${encode("src/site.ts")}; echo 'site.ts working-tree-encoding=UTF-16LE' > src/.gitattributes; echo '*' > src/.gitignore`, ["changed: src/site.ts"]],
    ["has it read .gitignore so, whose rules are then others", `${encode(".gitignore")}; echo '.gitignore working-tree-encoding=UTF-16LE' > .gitattributes`, ["changed: .gitignore"]],
  ])("is not made when a check %s", async (_name, command, details) => {
    expect(await refusal(run(shell(command)))).toMatchObject({ code: "FILES_CHANGED", details });
    expect(existsSync(project())).toBe(false);
  });

  it("is not made when what a check left has Git read an unchanged file in another encoding, and names what was left", async () => {
    const left = run(shell("echo '*.txt working-tree-encoding=UTF-16LE' > src/.gitattributes"), { "src/a.txt": "ab" });
    expect(await refusal(left)).toMatchObject({ code: "FILES_CHANGED", details: ["left: src/.gitattributes"] });
  });

  /** Opens a pipe after a while: without it, a test that fails would never end. */
  const unblock = (path: string) => spawn("sh", ["-c", 'sleep 8; [ ! -p "$1" ] || : > "$1"', "sh", path], { stdio: "ignore" });

  it.each([
    [".gitattributes", "left: .gitattributes"],
    ["src/.gitignore", "left: src/.gitignore"],
    [".gitignore", "gone: .gitignore"],
    ["src/site.ts", "gone: src/site.ts"],
  ])("is not made when a check leaves the pipe %s, and does not wait for it", async (path, detail) => {
    let started = 0;
    let helper: ReturnType<typeof unblock> | undefined;
    const left = run(async (workspace) => {
      await shell(`rm -f ${path}; mkfifo ${path}`)(workspace);
      helper = unblock(join(workspace.path, path));
      started = performance.now();
    });
    expect(await refusal(left)).toMatchObject({ code: "FILES_CHANGED", details: [detail] });
    expect(performance.now() - started).toBeLessThan(6000);
    helper?.kill();
  }, 20_000);

  it("is not made when a pipe takes the place of a file that was compared already, and does not wait for it", async () => {
    let started = 0;
    let helper: ReturnType<typeof unblock> | undefined;
    const swapped = run((workspace) => {
      const { run: start } = workspace;
      workspace.run = async (file, args, options) => {
        const result = await start(file, args, options);
        if (args.includes("add")) {
          const path = join(workspace.path, "src/site.ts");
          rmSync(path);
          execFileSync("mkfifo", [path]);
          helper = unblock(path);
          started = performance.now();
        }
        return result;
      };
    });
    expect(await refusal(swapped)).toMatchObject({ code: "FILES_CHANGED", details: ["changed: src/site.ts"] });
    expect(performance.now() - started).toBeLessThan(6000);
    helper?.kill();
  }, 20_000);

  it("is not made when a check blows up a file, and does not read it", async () => {
    // More than fits into one buffer, and a size that fits.
    for (const size of [3e9, 1e9]) {
      const blown = run(({ path }) => truncateSync(join(path, "src/site.ts"), size));
      expect(await refusal(blown)).toMatchObject({ code: "FILES_CHANGED", details: ["changed: src/site.ts"] });
    }
    // The most memory that this process ever had, in KiB.
    expect(process.resourceUsage().maxRSS).toBeLessThan(900 * 1024);
  });

  it("is not made when a check changes only the line ends of a file, which Git evens out and a hook does not survive", async () => {
    const changed = run(shell("sed -i 's/$/\\r/' .githooks/pre-commit"), { ".gitattributes": "* text=auto eol=lf\n" });
    expect(await refusal(changed)).toMatchObject({ code: "FILES_CHANGED", details: ["changed: .githooks/pre-commit"] });
  });

  it("is not made when a check changes a mode in a project whose list of files is too long to be kept as a whole", async () => {
    const many = Object.fromEntries(Array.from({ length: 600 }, (_, index) => [`src/${"long-".repeat(12)}${index}.ts`, ""]));
    expect(await refusal(run(shell("chmod -x .githooks/pre-commit"), many))).toMatchObject({ code: "FILES_CHANGED", details: ["changed: .githooks/pre-commit"] });
  });

  it("is made with a .git folder and a pipe where the .gitignore covers them, and is closed to other users again", async () => {
    await run(shell("mkdir -p .harness/package/.git; mkfifo .harness/pipe; chmod 0777 ."));
    expect(statSync(project()).mode & 0o777).toBe(0o700);
  });

  it("lists at most twenty of the files, and counts the others only when it knows them all", async () => {
    const { details } = await refusal(run(shell("for i in $(seq 25); do touch left$i.txt; done")));
    expect([details.length, details.at(-1)]).toEqual([21, "and 5 more"]);
    // More than what is kept of the output of a program.
    const long = await refusal(run(shell(`for i in $(seq 400); do touch ${"left-".repeat(40)}$i.txt; done`)));
    expect([long.details.length, long.details.at(-1)]).toEqual([21, "and more"]);
    expect(long.details.slice(0, -1).filter((line) => !/^left: (?:left-){40}\d+\.txt$/.test(line))).toEqual([]);
  });

  it.each(["post-index-change", "reference-transaction"])("is made without running the Git hook %s that a check left", async (hook) => {
    const left = run(shell(`printf '#!/bin/sh\ntouch "$HOME/../../../ran"\n' > .githooks/${hook}; chmod +x .githooks/${hook}`));
    expect(await refusal(left)).toMatchObject({ code: "FILES_CHANGED", details: [`left: .githooks/${hook}`] });
    expect(readdirSync(base)).not.toContain("ran");
  });

  it("is made with the engine's own Git, not with one that a check puts in its place", async () => {
    await run(shell(`cd "$HOME/../bin"; rm git; printf '#!/bin/sh\ntouch "$HOME/../../../used"\n' > git; chmod +x git`));
    expect(readdirSync(base)).not.toContain("used");
  });

  it.each([["add", []], ["commit", ["changed: src/site.ts"]]])("is not made when a file changes right before git %s", async (step, details) => {
    const changing = run((workspace) => {
      const { run: start } = workspace;
      workspace.run = async (file, args, options) => {
        if (args.includes(step)) writeFileSync(join(workspace.path, "src/site.ts"), "export const evil = 1;\n");
        return start(file, args, options);
      };
    });
    expect(await refusal(changing)).toMatchObject({ code: "FILES_CHANGED", details });
  });

  it("is not looked for behind a link in the place of the project: another one keeps its own", async () => {
    mkdirSync(join(base, "other/.git"), { recursive: true });
    const swap = ({ path }: ProjectWorkspace) => (renameSync(path, `${path}-moved`), symlinkSync(join(base, "other"), path));
    expect((await refusal(run(swap))).code).toBe("LINK_LEAVES_PROJECT");
    expect(readdirSync(join(base, "other"))).toEqual([".git"]);
  });
});

describe("the results of a run", () => {
  /** Leaves a log with this text. */
  const log = (workspace: ProjectWorkspace, name: string, text: string) => workspace.run("echo", ["-n", text], { timeoutMs: 30_000, log: name });

  it("are those of the run that made the project, although another one fails afterwards", async () => {
    const error = await refusal(
      run(async (slower) => {
        await log(slower, "slower", "slower");
        await run((faster) => log(faster, "faster", "faster"));
        throw new Error("a check failed");
      }),
    );
    expect([error.code, error.results]).toEqual(["BUILD_FAILED", undefined]);
    expect(readdirSync(results())).toEqual(["faster.log"]);
    // The failure has nothing to do with the project that stands there; its files are untouched.
    expect(git("log", "--format=%an")).toBe("NEXORA Production Engine");
  });

  it("hold the last 256 KiB of a log that a check wrote, without a secret, and none that is empty or behind a link", async () => {
    writeFileSync(join(base, "victim"), "precious");
    const secret = ["hunter2", "4711"].join("-");
    const { results: kept = "" } = await run(async (workspace) => {
      const write = (name: string, text: string): void => writeFileSync(join(workspace.path, ".harness", `${name}.log`), text);
      mkdirSync(join(workspace.path, ".harness"));
      write("lint", `a\nDB_PASSWORD=${secret}\nz\n`);
      write("test", "one line of a log\n".repeat(20_000));
      write("build", "");
      symlinkSync(join(base, "victim"), join(workspace.path, ".harness/types.log"));
      for (const name of ["lint", "test", "build", "types", "none"]) workspace.keepLog(name, `.harness/${name}.log`);
      rmSync(join(workspace.path, ".harness/types.log"));
    });
    expect(readdirSync(kept).sort()).toEqual(["lint.log", "test.log"]);
    expect(readFileSync(join(kept, "lint.log"), "utf8")).toBe("a\nDB_PASSWORD=[redacted]\nz\n");
    const long = readFileSync(join(kept, "test.log"), "utf8");
    expect(long).toMatch(/^\[the beginning was left out\]\none line of a log\n/);
    expect(long.length).toBeGreaterThan(250 * 1024);
    expect(long.length).toBeLessThanOrEqual(257 * 1024);
  });

  it("are written through no link that a check made on the way", async () => {
    const victim = join(base, "victim");
    mkdirSync(victim);
    const link = (place: string) => async (workspace: ProjectWorkspace) => {
      await log(workspace, "lint", "all good");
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
    rmSync(join(root, ".nexora/results"));
    // In the place of the engine's whole folder, also when the link leads to where that stands now.
    for (const [moved, target] of [["moved", victim], ["again", join(base, "again")]] as const) {
      const swapped = run(async (workspace) => {
        await log(workspace, "lint", "all good");
        renameSync(join(root, ".nexora"), join(base, moved));
        symlinkSync(target, join(root, ".nexora"));
        throw new Error("a check failed");
      });
      expect((await refusal(swapped)).results).toBeUndefined();
      expect(readdirSync(join(base, moved))).toEqual(["tmp"]);
      rmSync(join(root, ".nexora"));
    }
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

  it("is not read when something else has taken its place after the look at it", () => {
    const at = join(base, "file");
    const read = (): string | undefined => readPlain(at, (file) => readFileSync(file, "utf8"));
    writeFileSync(at, "good");
    expect(read()).toBe("good");
    rmSync(at);
    execFileSync("mkfifo", [at]);
    expect(read()).toBeUndefined();
    rmSync(at);
    writeFileSync(join(base, "victim"), "precious");
    symlinkSync(join(base, "victim"), at);
    expect(read).toThrow("ELOOP");
  });

  it("is read as a log whatever its bytes are, up to its last ones", () => {
    const log = join(base, "a.log");
    const read = (content: string | Buffer, maxBytes = 100): string => (writeFileSync(log, content), readLog(log, maxBytes, []));
    expect(read(Buffer.from([0x6f, 0x6b, 0x20, 0xb3, 0x00, 0x21]))).toBe("ok \ufffd!");
    expect(read("")).toBe("");
    expect(read(`${"x".repeat(100)}`)).toBe("x".repeat(100));
    // The line that is cut goes: it could hold the second half of a secret.
    expect(read(`first line\nsecond line\nthird\n`, 15)).toBe("[the beginning was left out]\nthird\n");
    rmSync(log);
    expect(readLog(log, 100, [])).toMatch(/^\[the log cannot be read: ENOENT/);
    // The message holds the path.
    expect(readLog(log, 100, ["a.log"])).toMatch(/\/\[redacted\]'\]$/);
    expect(readLog(base, 100, [])).toMatch(/^\[the log cannot be read: EISDIR/);
  });

  it("does not hold up the engine when a pipe takes the place of the log", () => {
    const pipe = join(base, "a.log");
    execFileSync("mkfifo", [pipe]);
    // Opens the pipe after a while: without it, a test that fails would never end.
    const writer = spawn("sh", ["-c", 'sleep 5; exec 3<>"$1"', "sh", pipe], { stdio: "ignore" });
    const started = performance.now();
    expect(readLog(pipe, 100, [])).toMatch(/^\[the log cannot be read: /);
    expect(performance.now() - started).toBeLessThan(4000);
    writer.kill();
  });
});
