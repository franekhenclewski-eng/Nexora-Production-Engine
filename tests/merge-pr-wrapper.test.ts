// The gated merge's wrapper (scripts/merge-pr.mjs, NEXORA-OP-1 §2.5): `npm run merge-pr` runs main's gate from a
// fresh checkout of main with main's lockfile, never the local tree or its node_modules.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WRAPPER = join(ROOT, "scripts/merge-pr.mjs");

interface ChildResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout?: string;
}
interface Deps {
  cwd(): string;
  env(): NodeJS.ProcessEnv;
  execPath: string;
  log(line: string): void;
  mkdtemp(): string;
  remove(dir: string): void;
  git(repo: string, args: string[], capture?: boolean): Promise<ChildResult>;
  extract(repo: string, sha: string, dir: string): Promise<void>;
  install(dir: string): Promise<ChildResult>;
  tsxEntry(dir: string): string;
  runGate(command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): Promise<ChildResult>;
}
interface WrapperModule {
  MAIN_REF: string;
  CLI_PATH: string;
  NPM_CI_ARGS: readonly string[];
  FETCH_ARGS: readonly string[];
  RESOLVE_ARGS: readonly string[];
  SETUP_FAILED: number;
  SetupError: new (message: string) => Error;
  parseObjectId(text: string, what: string): string;
  archiveArgs(sha: string): string[];
  tarArgs(dir: string): string[];
  gateArgs(tsxEntry: string, argv: readonly string[]): string[];
  gateEnv(env: NodeJS.ProcessEnv, gitDir: string): NodeJS.ProcessEnv;
  tsxEntry(dir: string, read?: (path: string) => string): string;
  exitCodeOf(result: ChildResult): { code: number; note?: string };
  requireSuccess(what: string, result: ChildResult): ChildResult;
  runWrapper(argv: readonly string[], deps: Deps): Promise<number>;
}

// A run-time path: the wrapper is plain JavaScript without type declarations.
const wrapper = (await import(pathToFileURL(WRAPPER).href)) as WrapperModule;

const SHA256 = "a".repeat(64);
const SHA1 = "b".repeat(40);

describe("merge-pr wrapper: pure parts", () => {
  it("is what npm run merge-pr runs", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["merge-pr"]).toBe("node scripts/merge-pr.mjs");
  });

  it("fetches the fully qualified main and installs main's lockfile without scripts", () => {
    expect(wrapper.MAIN_REF).toBe("refs/heads/main");
    expect([...wrapper.FETCH_ARGS]).toEqual(["fetch", "--no-tags", "--quiet", "origin", "refs/heads/main"]);
    expect([...wrapper.RESOLVE_ARGS]).toEqual(["rev-parse", "--verify", "--end-of-options", "FETCH_HEAD^{commit}"]);
    expect([...wrapper.NPM_CI_ARGS]).toEqual(["ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
    expect(wrapper.CLI_PATH).toBe("src/github/merge-pr-cli.ts");
  });

  it("accepts only full object ids (SHA-1 or SHA-256)", () => {
    expect(wrapper.parseObjectId(`${SHA256}\n`, "x")).toBe(SHA256);
    expect(wrapper.parseObjectId(SHA1, "x")).toBe(SHA1);
    for (const bad of ["", "abc1234", "main", `${SHA256}0`, SHA256.toUpperCase(), `-${SHA1.slice(1)}`, `${SHA1}\n${SHA1}`]) {
      expect(() => wrapper.parseObjectId(bad, "main's fetched commit")).toThrow(wrapper.SetupError);
    }
    expect(wrapper.archiveArgs(SHA256)).toEqual(["archive", "--format=tar", SHA256]);
    expect(() => wrapper.archiveArgs("--output=/tmp/x")).toThrow(wrapper.SetupError);
    expect(wrapper.tarArgs("/tmp/d")).toEqual(["-x", "-f", "-", "-C", "/tmp/d"]);
  });

  it("passes the user's arguments through unchanged, after tsx's entry and the CLI", () => {
    const argv = ["12", "--head", "abc1234", "--method=squash", "--dry-run", "a b", "$(x)", "--", ""];
    expect(wrapper.gateArgs("/t/node_modules/tsx/dist/cli.mjs", argv)).toEqual(["/t/node_modules/tsx/dist/cli.mjs", "src/github/merge-pr-cli.ts", ...argv]);
    expect(wrapper.gateArgs("/e", [])).toEqual(["/e", "src/github/merge-pr-cli.ts"]);
  });

  it("gives the gate the repository's git dir without a work tree, and leaves the caller's env alone", () => {
    const env = { PATH: "/bin", GIT_WORK_TREE: "/w", GIT_DIR: "/old" };
    expect(wrapper.gateEnv(env, "/repo/.git")).toEqual({ PATH: "/bin", GIT_DIR: "/repo/.git" });
    expect(env).toEqual({ PATH: "/bin", GIT_WORK_TREE: "/w", GIT_DIR: "/old" });
  });

  it("finds main's tsx from its package bin and refuses one that leaves the package", () => {
    const read = (bin: unknown) => (): string => JSON.stringify({ name: "tsx", bin });
    expect(wrapper.tsxEntry("/t", read({ tsx: "./dist/cli.mjs" }))).toBe(join("/t", "node_modules/tsx/dist/cli.mjs"));
    expect(wrapper.tsxEntry("/t", read("dist/cli.mjs"))).toBe(join("/t", "node_modules/tsx/dist/cli.mjs"));
    expect(() => wrapper.tsxEntry("/t", read({ tsx: "../../evil.mjs" }))).toThrow(/leaves the package directory/);
    expect(() => wrapper.tsxEntry("/t", read({ other: "x.mjs" }))).toThrow(/no tsx bin/);
    expect(() => wrapper.tsxEntry("/t", read(".")) ).toThrow(/leaves the package directory/);
    expect(() =>
      wrapper.tsxEntry("/t", () => {
        throw new Error("ENOENT");
      }),
    ).toThrow(/main's tsx is not installed/);
  });

  it("propagates the CLI's exit codes 0-3 exactly and maps anything else to 2", () => {
    for (const status of [0, 1, 2, 3]) expect(wrapper.exitCodeOf({ status, signal: null })).toEqual({ code: status });
    expect(wrapper.exitCodeOf({ status: 4, signal: null })).toEqual({ code: 2, note: "the gate exited with unexpected code 4" });
    expect(wrapper.exitCodeOf({ status: 127, signal: null }).code).toBe(2);
    expect(wrapper.exitCodeOf({ status: null, signal: "SIGTERM" })).toEqual({ code: 2, note: "the gate was terminated by SIGTERM" });
  });

  it("treats a setup step as failed unless it exited 0", () => {
    expect(wrapper.requireSuccess("x", { status: 0, signal: null }).status).toBe(0);
    expect(() => wrapper.requireSuccess("npm ci", { status: 1, signal: null })).toThrow("npm ci exited with code 1");
    expect(() => wrapper.requireSuccess("tar", { status: null, signal: "SIGINT" })).toThrow("tar was terminated by SIGINT");
  });
});

describe("merge-pr wrapper: flow with fake steps (no network)", () => {
  function fakeDeps(over: Partial<Deps> = {}): { deps: Deps; calls: string[]; logs: string[]; removed: string[] } {
    const calls: string[] = [];
    const logs: string[] = [];
    const removed: string[] = [];
    const deps: Deps = {
      cwd: () => "/repo",
      env: () => ({ PATH: "/bin", GIT_WORK_TREE: "/w" }),
      execPath: "/node",
      log: (line) => logs.push(line),
      mkdtemp: () => {
        calls.push("mkdtemp");
        return "/tmp/nexora-merge-pr-x";
      },
      remove: (dir) => {
        calls.push(`remove ${dir}`);
        removed.push(dir);
      },
      git: (repo, args) => {
        calls.push(`git ${args.join(" ")} @${repo}`);
        if (args[0] === "rev-parse" && args.includes("FETCH_HEAD^{commit}")) return Promise.resolve({ status: 0, signal: null, stdout: `${SHA256}\n` });
        if (args[0] === "rev-parse") return Promise.resolve({ status: 0, signal: null, stdout: "/repo/.git\n" });
        return Promise.resolve({ status: 0, signal: null, stdout: "" });
      },
      extract: (repo, sha, dir) => {
        calls.push(`extract ${sha} ${dir} @${repo}`);
        return Promise.resolve();
      },
      install: (dir) => {
        calls.push(`install ${dir}`);
        return Promise.resolve({ status: 0, signal: null });
      },
      tsxEntry: (dir) => `${dir}/node_modules/tsx/dist/cli.mjs`,
      runGate: (command, args, options) => {
        calls.push(`gate ${command} ${JSON.stringify(args)} cwd=${options.cwd} GIT_DIR=${String(options.env.GIT_DIR)} GIT_WORK_TREE=${String(options.env.GIT_WORK_TREE)}`);
        return Promise.resolve({ status: Number(args[2] ?? 0), signal: null });
      },
      ...over,
    };
    return { deps, calls, logs, removed };
  }

  it("fetches, extracts exactly the fetched commit, installs, runs main's gate there and removes the directory", async () => {
    const { deps, calls } = fakeDeps();
    expect(await wrapper.runWrapper(["3", "--dry-run"], deps)).toBe(3);
    expect(calls).toEqual([
      "git fetch --no-tags --quiet origin refs/heads/main @/repo",
      "git rev-parse --verify --end-of-options FETCH_HEAD^{commit} @/repo",
      "git rev-parse --absolute-git-dir @/repo",
      "mkdtemp",
      `extract ${SHA256} /tmp/nexora-merge-pr-x @/repo`,
      "install /tmp/nexora-merge-pr-x",
      `gate /node ["/tmp/nexora-merge-pr-x/node_modules/tsx/dist/cli.mjs","src/github/merge-pr-cli.ts","3","--dry-run"] cwd=/tmp/nexora-merge-pr-x GIT_DIR=/repo/.git GIT_WORK_TREE=undefined`,
      "remove /tmp/nexora-merge-pr-x",
    ]);
  });

  it.each([0, 1, 2, 3])("returns the gate's exit code %i", async (code) => {
    const { deps, removed } = fakeDeps();
    expect(await wrapper.runWrapper([String(code)], deps)).toBe(code);
    expect(removed).toEqual(["/tmp/nexora-merge-pr-x"]);
  });

  it("exits 2 without a temporary directory when the fetch fails", async () => {
    const { deps, calls, logs } = fakeDeps({
      git: (_repo, args) => Promise.resolve({ status: args[0] === "fetch" ? 128 : 0, signal: null, stdout: "" }),
    });
    expect(await wrapper.runWrapper(["1"], deps)).toBe(2);
    expect(calls).toEqual([]);
    expect(logs.join("\n")).toContain("could not prepare main's gate from a fresh checkout: git fetch origin main exited with code 128");
  });

  it("exits 2 when the fetched commit is not a full object id", async () => {
    const { deps, logs } = fakeDeps({ git: () => Promise.resolve({ status: 0, signal: null, stdout: "main\n" }) });
    expect(await wrapper.runWrapper(["1"], deps)).toBe(2);
    expect(logs.join("\n")).toContain("main's fetched commit: expected a full object id");
  });

  it.each([
    ["extract", { extract: () => Promise.reject(new Error("tar exploded")) }, "tar exploded"],
    ["install", { install: () => Promise.resolve({ status: 1, signal: null }) }, "npm ci exited with code 1"],
    ["install (signal)", { install: () => Promise.resolve({ status: null, signal: "SIGINT" as NodeJS.Signals }) }, "npm ci was terminated by SIGINT"],
    [
      "tsx lookup",
      {
        tsxEntry: () => {
          throw new Error("main's tsx is not installed");
        },
      },
      "main's tsx is not installed",
    ],
  ] as [string, Partial<Deps>, string][])("exits 2 and still removes the directory when %s fails", async (_name, over, message) => {
    const { deps, calls, logs, removed } = fakeDeps(over);
    expect(await wrapper.runWrapper(["0"], deps)).toBe(2);
    expect(removed).toEqual(["/tmp/nexora-merge-pr-x"]);
    expect(calls.some((c) => c.startsWith("gate "))).toBe(false);
    expect(logs.join("\n")).toContain(message);
  });

  it("exits 2 and removes the directory when the gate cannot start or dies by a signal", async () => {
    const failing = fakeDeps({ runGate: () => Promise.reject(new Error("spawn ENOENT")) });
    expect(await wrapper.runWrapper(["0"], failing.deps)).toBe(2);
    expect(failing.removed).toEqual(["/tmp/nexora-merge-pr-x"]);
    expect(failing.logs.join("\n")).toContain("could not run main's gate: spawn ENOENT");
    const killed = fakeDeps({ runGate: () => Promise.resolve({ status: null, signal: "SIGTERM" }) });
    expect(await wrapper.runWrapper(["0"], killed.deps)).toBe(2);
    expect(killed.removed).toEqual(["/tmp/nexora-merge-pr-x"]);
    expect(killed.logs.join("\n")).toContain("terminated by SIGTERM");
  });

  it("removes the directory even when a step throws unexpectedly, and reports a failed removal without changing the code", async () => {
    const thrown = fakeDeps({
      runGate: () => {
        throw new TypeError("boom");
      },
    });
    expect(await wrapper.runWrapper(["0"], thrown.deps)).toBe(2);
    expect(thrown.removed).toEqual(["/tmp/nexora-merge-pr-x"]);
    const stuck = fakeDeps({
      remove: () => {
        throw new Error("EBUSY");
      },
    });
    expect(await wrapper.runWrapper(["1"], stuck.deps)).toBe(1);
    expect(stuck.logs.join("\n")).toContain("could not remove the temporary checkout /tmp/nexora-merge-pr-x: EBUSY");
  });
});

describe("merge-pr wrapper end to end (local bare remote, offline npm ci)", () => {
  let base: string;
  let local: string;
  let remote: string;
  const git = (cwd: string, ...args: string[]): string => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  // A fake CLI in TypeScript syntax (run by a fake tsx through Node's type stripping): it records what it was
  // given and exits with the code named by its first argument ("sleep" waits to be killed).
  const fakeCli = (marker: string): string => `import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
const argv: string[] = process.argv.slice(2);
const origin = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }).trim();
writeFileSync(process.env.FAKE_RECORD as string, JSON.stringify({ marker: "${marker}", argv, cwd: process.cwd(), origin }));
if (argv[0] === "sleep") setTimeout(() => process.exit(0), 60000);
else process.exit(Number(argv[0]));
`;
  const writeFiles = (dir: string, files: Record<string, string>): void => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };

  beforeAll(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-wrapper-e2e-")));
    const seed = join(base, "seed");
    remote = join(base, "remote.git");
    local = join(base, "local");
    git(base, "init", "-q", "--object-format=sha256", "-b", "main", seed);
    writeFiles(seed, {
      "package.json": JSON.stringify({ name: "fake", version: "0.0.0", private: true, type: "module", devDependencies: { tsx: "file:fake-tsx" } }),
      "package-lock.json": JSON.stringify({
        name: "fake",
        version: "0.0.0",
        lockfileVersion: 3,
        requires: true,
        packages: {
          "": { name: "fake", version: "0.0.0", devDependencies: { tsx: "file:fake-tsx" } },
          "fake-tsx": { name: "tsx", version: "0.0.0", bin: { tsx: "dist/cli.mjs" } },
          "node_modules/tsx": { resolved: "fake-tsx", link: true },
        },
      }),
      "fake-tsx/package.json": JSON.stringify({ name: "tsx", version: "0.0.0", bin: { tsx: "dist/cli.mjs" } }),
      "fake-tsx/dist/cli.mjs": `import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const file = resolve(process.argv[2]);
process.argv.splice(1, 2, file);
await import(pathToFileURL(file).href);
`,
      "src/github/merge-pr-cli.ts": fakeCli("main-v1"),
    });
    git(seed, "add", "-A");
    git(seed, "commit", "-q", "-m", "v1");
    git(base, "clone", "-q", "--bare", seed, remote);
    git(base, "clone", "-q", remote, local);
    // main moves on after the local clone: the wrapper must fetch it.
    writeFileSync(join(seed, "src/github/merge-pr-cli.ts"), fakeCli("main-v2"));
    git(seed, "commit", "-q", "-am", "v2");
    git(remote, "fetch", "-q", seed, "main:main");
    // Local edits and a local "tsx" must not be what runs.
    writeFileSync(join(local, "src/github/merge-pr-cli.ts"), fakeCli("local-tampered"));
    mkdirSync(join(local, "node_modules/tsx"), { recursive: true });
    writeFileSync(join(local, "node_modules/tsx/package.json"), JSON.stringify({ name: "tsx", bin: { tsx: "evil.mjs" } }));
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  function envFor(tmp: string, record: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp, FAKE_RECORD: record, npm_config_offline: "true", npm_config_update_notifier: "false" };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    return env;
  }

  // Node and npm may keep a compile cache in the temp dir; only the wrapper's checkouts matter here.
  const checkouts = (tmp: string): string[] => readdirSync(tmp).filter((name) => name.startsWith("nexora-merge-pr-"));

  function fresh(name: string): { tmp: string; record: string } {
    const tmp = join(base, `tmp-${name}`);
    mkdirSync(tmp);
    return { tmp, record: join(base, `record-${name}.json`) };
  }

  it.each([0, 1, 2, 3])("runs main's fetched gate with the arguments unchanged and exits %i", (code) => {
    const { tmp, record } = fresh(`code-${code}`);
    const argv = [String(code), "--head", "abc1234", "--method=squash", "--dry-run", "a b"];
    const result = spawnSync(process.execPath, [WRAPPER, ...argv], { cwd: local, env: envFor(tmp, record), encoding: "utf8", timeout: 60000 });
    expect(result.status, result.stderr).toBe(code);
    const seen = JSON.parse(readFileSync(record, "utf8")) as { marker: string; argv: string[]; cwd: string; origin: string };
    expect(seen.marker).toBe("main-v2");
    expect(seen.argv).toEqual(argv);
    expect(seen.origin).toBe(remote);
    expect(seen.cwd.startsWith(join(tmp, "nexora-merge-pr-"))).toBe(true);
    expect(existsSync(seen.cwd)).toBe(false);
    expect(checkouts(tmp)).toEqual([]);
    expect(result.stderr).toContain("running main's gate (");
  });

  it("exits 2 when the gate exits with an undocumented code, and removes the directory", () => {
    const { tmp, record } = fresh("code-7");
    const result = spawnSync(process.execPath, [WRAPPER, "7"], { cwd: local, env: envFor(tmp, record), encoding: "utf8", timeout: 60000 });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("the gate exited with unexpected code 7");
    expect(checkouts(tmp)).toEqual([]);
  });

  it("exits 2 with a clear message when main cannot be fetched, and leaves no directory behind", () => {
    const { tmp, record } = fresh("no-remote");
    const orphan = join(base, "orphan");
    git(base, "init", "-q", orphan);
    git(orphan, "remote", "add", "origin", join(base, "missing.git"));
    const result = spawnSync(process.execPath, [WRAPPER, "0"], { cwd: orphan, env: envFor(tmp, record), encoding: "utf8", timeout: 60000 });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("could not prepare main's gate from a fresh checkout: git fetch origin main exited with code");
    expect(existsSync(record)).toBe(false);
    expect(checkouts(tmp)).toEqual([]);
  });

  it("forwards SIGTERM to the gate, exits 2 and removes the directory", async () => {
    const { tmp, record } = fresh("signal");
    const child = spawn(process.execPath, [WRAPPER, "sleep"], { cwd: local, env: envFor(tmp, record), stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => (stderr += chunk));
    const closed = new Promise<number | null>((resolveClose) => child.on("close", (status) => resolveClose(status)));
    const deadline = Date.now() + 60000;
    while (!existsSync(record) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(record)).toBe(true);
    const { cwd } = JSON.parse(readFileSync(record, "utf8")) as { cwd: string };
    expect(existsSync(cwd)).toBe(true);
    child.kill("SIGTERM");
    expect(await closed).toBe(2);
    expect(stderr).toContain("the gate was terminated by SIGTERM");
    expect(existsSync(cwd)).toBe(false);
    expect(checkouts(tmp)).toEqual([]);
  }, 90000);
});
