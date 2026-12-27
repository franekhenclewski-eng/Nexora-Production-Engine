// The gated merge's wrapper (scripts/merge-pr.mjs, NEXORA-OP-1 §2.5): `npm run merge-pr` runs main's gate from a
// fresh checkout of main with main's lockfile, never the local tree or its node_modules.
import { spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { VERIFY_CHECK } from "../src/github/merge-readiness.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WRAPPER = join(ROOT, "scripts/merge-pr.mjs");

interface ChildResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout?: string;
}
interface ObjectRequest {
  oid: string;
  type: string;
}
interface Tools {
  git: string;
  npm: { command: string; args: string[] };
  env: NodeJS.ProcessEnv;
}
interface Deps {
  cwd(): string;
  env(): NodeJS.ProcessEnv;
  execPath: string;
  log(line: string): void;
  mkdtemp(): string;
  remove(dir: string): void;
  tools(env: NodeJS.ProcessEnv, repo: string): Tools;
  git(tools: Tools, repo: string, args: string[], capture?: boolean): Promise<ChildResult>;
  extract(tools: Tools, repo: string, sha: string, dir: string): Promise<void>;
  install(tools: Tools, dir: string, env: NodeJS.ProcessEnv): Promise<ChildResult>;
  tsxEntry(dir: string): string;
  runGate(command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): Promise<ChildResult>;
}
interface WrapperModule {
  MAIN_REF: string;
  CLI_PATH: string;
  NPM_CI_ARGS: readonly string[];
  LS_REMOTE_ARGS: readonly string[];
  mainOidFromLsRemote(text: string): string;
  fetchArgs(oid: string): string[];
  resolveArgs(oid: string): string[];
  startMode(moduleUrl: string, entry: string | undefined, isMain: boolean | undefined, real?: (path: string) => string): "run" | "imported" | "unsure";
  defaultDeps: Deps;
  SETUP_FAILED: number;
  SetupError: new (message: string) => Error;
  parseObjectId(text: string, what: string): string;
  CAT_FILE_ARGS: readonly string[];
  objectReadEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  objectIdOf(type: string, data: Buffer, oid: string): string;
  parseBatch(buffer: Buffer, requests: readonly ObjectRequest[]): Buffer[];
  commitTree(data: Buffer, oid: string): string;
  parseTree(data: Buffer, oid: string): { kind: string; name: string; oid: string }[];
  writeCommitTree(sha: string, dir: string, readObjects: (requests: ObjectRequest[]) => Promise<Buffer[]>): Promise<void>;
  gateArgs(tsxEntry: string, argv: readonly string[]): string[];
  gateEnv(env: NodeJS.ProcessEnv, gitDir: string): NodeJS.ProcessEnv;
  installEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  CODE_LOADING_ENV: readonly string[];
  tsxEntry(dir: string, read?: (path: string) => string): string;
  exitCodeOf(result: ChildResult): { code: number; note?: string };
  requireSuccess(what: string, result: ChildResult): ChildResult;
  LOCAL_CHECKOUT: string;
  pathKey(env: NodeJS.ProcessEnv, platform?: string): string;
  isUntrustedLocation(path: string, roots: readonly string[]): boolean;
  isInside(path: string, roots: readonly string[]): boolean;
  localRoots(cwd: string, checkout?: string): string[];
  trustedPathDirs(pathValue: string | undefined, roots: readonly string[]): string[];
  findExecutable(name: string, dirs: readonly string[], roots: readonly string[], options?: { isExecutable?: (path: string) => boolean; extensions?: string[] }): string | undefined;
  trustedTools(env: NodeJS.ProcessEnv, roots: readonly string[], options?: { execPath?: string; platform?: string; isExecutable?: (path: string) => boolean; isFile?: (path: string) => boolean }): Tools;
  npmCommand(npmPath: string, roots: readonly string[], options?: { execPath?: string; platform?: string; isFile?: (path: string) => boolean }): Tools["npm"];
  runWrapper(argv: readonly string[], deps: Deps): Promise<number>;
}

// A run-time path: the wrapper is plain JavaScript without type declarations.
const wrapper = (await import(pathToFileURL(WRAPPER).href)) as WrapperModule;

const SHA256 = "a".repeat(64);
const SHA1 = "b".repeat(40);

describe("merge-pr wrapper: pure parts", () => {
  it("is what npm run merge-pr runs", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    // The node that runs npm, not a `node` from PATH (npm run puts the local node_modules/.bin first there).
    expect(pkg.scripts["merge-pr"]).toBe('"$npm_node_execpath" scripts/merge-pr.mjs');
  });

  it("documents the CLI's exit-code meanings and the Windows start, with no go-ahead wording", () => {
    const source = readFileSync(WRAPPER, "utf8");
    const header = source.slice(0, source.indexOf("*/"));
    const flat = header.replace(/\n \* ?/g, " ").replace(/\s+/g, " ");
    // Round-5 review: the header gave the gate's older one-line meanings of 1 and 2.
    expect(flat).toContain("0 merged at the evaluated head (or ready, with --dry-run)");
    expect(flat).toContain("1 not ready, or not merged after GitHub definitely refused the merge request");
    expect(flat).toContain("a merge state the CLI cannot vouch for (check the PR by hand");
    expect(flat).toContain("3 not ready only for reasons that clear by waiting");
    expect(flat).toContain("It never ends with 0 without the CLI's own 0.");
    // Round-5 review: cmd.exe runs a node.cmd/node.exe from the current directory before PATH.
    expect(flat).toContain("start it from PowerShell with an absolute node path");
    expect(flat).toContain("never with a bare `node` from cmd.exe in the checkout");
    // NEXORA-OP-1 §2.5 (2026-12-20): no go-ahead machinery; the wrapper passes arguments through and adds none.
    expect(source).not.toMatch(/user-authorized|go-ahead|goAhead|SHADOWABLE_BINS|protected-paths/i);
  });

  it("the ledger's GF-0051 resolution describes the wrapper header as it is, not its older one-line meanings", () => {
    // Round-5 repair: the ledger still said the header gave the older meanings of 1 and 2 after this header was
    // rewritten; check:ledger reads ids, statuses and evidence, not this prose, so it is pinned here.
    const ledger = JSON.parse(readFileSync(join(ROOT, "docs/quality/graphify-ledger.json"), "utf8")) as {
      entries: { id: string; resolution?: string }[];
    };
    const resolution = ledger.entries.find((f) => f.id === "GF-0051")?.resolution ?? "";
    expect(resolution).not.toMatch(/older one-line meanings|which the lane could not edit/);
    expect(resolution).toContain("the header of scripts/merge-pr.mjs now restates the CLI's 0/1/2/3 meanings");
  });

  it("fetches main's advertised commit by id, never through FETCH_HEAD, and installs main's lockfile without scripts", () => {
    expect(wrapper.MAIN_REF).toBe("refs/heads/main");
    expect([...wrapper.LS_REMOTE_ARGS]).toEqual(["ls-remote", "--quiet", "origin", "refs/heads/main"]);
    expect(wrapper.fetchArgs(SHA256)).toEqual(["fetch", "--no-tags", "--quiet", "--no-write-fetch-head", "origin", SHA256]);
    expect(wrapper.resolveArgs(SHA1)).toEqual(["rev-parse", "--verify", "--end-of-options", `${SHA1}^{commit}`]);
    for (const args of [wrapper.fetchArgs(SHA256), wrapper.resolveArgs(SHA256)]) expect(args.join(" ")).not.toContain("FETCH_HEAD");
    expect(() => wrapper.fetchArgs("main")).toThrow(wrapper.SetupError);
    expect(() => wrapper.resolveArgs("FETCH_HEAD")).toThrow(wrapper.SetupError);
    // --include=dev: tsx is a devDependency; without it NODE_ENV=production or omit=dev leave it out.
    expect([...wrapper.NPM_CI_ARGS]).toEqual(["ci", "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
    expect(wrapper.CLI_PATH).toBe("src/github/merge-pr-cli.ts");
  });

  it("accepts only full object ids (SHA-1 or SHA-256)", () => {
    expect(wrapper.parseObjectId(`${SHA256}\n`, "x")).toBe(SHA256);
    expect(wrapper.parseObjectId(SHA1, "x")).toBe(SHA1);
    for (const bad of ["", "abc1234", "main", `${SHA256}0`, SHA256.toUpperCase(), `-${SHA1.slice(1)}`, `${SHA1}\n${SHA1}`]) {
      expect(() => wrapper.parseObjectId(bad, "main's fetched commit")).toThrow(wrapper.SetupError);
    }
  });

  it("takes main's id only from the ls-remote line named exactly refs/heads/main", () => {
    expect(wrapper.mainOidFromLsRemote(`${SHA256}\trefs/heads/main\n`)).toBe(SHA256);
    // ls-remote matches its pattern against the end of a ref name: a longer name ending in refs/heads/main is not main.
    expect(wrapper.mainOidFromLsRemote(`${SHA1}\trefs/heads/x/refs/heads/main\n${"c".repeat(40)}\trefs/heads/main\r\n`)).toBe("c".repeat(40));
    for (const bad of ["", `${SHA256}\trefs/heads/x/refs/heads/main\n`, `${SHA256}\trefs/tags/main\n`, `${SHA256}\trefs/heads/main\n${SHA256}\trefs/heads/main\n`, "main\trefs/heads/main\n"]) {
      expect(() => wrapper.mainOidFromLsRemote(bad)).toThrow(wrapper.SetupError);
    }
  });

  it("recognizes its own start by Node's main flag or by real paths on both sides, also through a symlink kept by --preserve-symlinks-main", () => {
    const real = (path: string): string => (path.startsWith("/link/") ? `/real/${path.slice(6)}` : path);
    // Before Node 22.18 (no import.meta.main): real paths decide.
    expect(wrapper.startMode("file:///link/scripts/merge-pr.mjs", "/real/scripts/merge-pr.mjs", undefined, real)).toBe("run");
    expect(wrapper.startMode("file:///real/scripts/merge-pr.mjs", "/link/scripts/merge-pr.mjs", undefined, real)).toBe("run");
    expect(wrapper.startMode("file:///link/scripts/merge-pr.mjs", "/link/scripts/merge-pr.mjs", undefined, real)).toBe("run");
    // Node's own flag, and a loader that imports the file it was given (argv[1] = this file, import.meta.main false).
    expect(wrapper.startMode("file:///link/scripts/merge-pr.mjs", "/elsewhere/cli.mjs", true, real)).toBe("run");
    expect(wrapper.startMode("file:///real/scripts/merge-pr.mjs", "/link/scripts/merge-pr.mjs", false, real)).toBe("run");
    // Imported by another program (vitest): nothing runs, nothing is said.
    expect(wrapper.startMode("file:///real/scripts/merge-pr.mjs", "/real/node_modules/vitest/vitest.mjs", false, real)).toBe("imported");
    expect(wrapper.startMode("file:///real/scripts/merge-pr.mjs", "/real/src/other.ts", undefined, real)).toBe("imported");
    expect(wrapper.startMode("file:///real/scripts/merge-pr.mjs", undefined, undefined, real)).toBe("imported");
  });

  it("is unsure, never silently imported, when argv[1] names a merge-pr.mjs it cannot match", () => {
    const missing = (): string => {
      throw new Error("ENOENT");
    };
    // The misfire the round-5 review found: the comparison fails, and the run used to end with a silent exit 0.
    expect(wrapper.startMode("file:///real/scripts/merge-pr.mjs", "/real/scripts/merge-pr.mjs", undefined, missing)).toBe("unsure");
    const opaque = (path: string): string => path;
    expect(wrapper.startMode("file:///link/scripts/merge-pr.mjs", "/real/scripts/merge-pr.mjs", undefined, opaque)).toBe("unsure");
    expect(wrapper.startMode("file:///link/scripts/merge-pr.mjs", "/real/scripts/merge-pr.mjs", false, opaque)).toBe("unsure");
    expect(wrapper.startMode("file:///real/scripts/merge-pr.mjs", "/real/scripts/other.mjs", undefined, missing)).toBe("imported");
  });

  it("on an unsure start says so and exits 2, never 0", () => {
    // Started through a file named merge-pr.mjs that only imports the wrapper: argv[1] names a merge-pr.mjs, the
    // real paths differ and import.meta.main is false, the same signals a misfired comparison gives.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "nexora-wrapper-unsure-")));
    try {
      const shim = join(dir, "merge-pr.mjs");
      writeFileSync(shim, `await import(${JSON.stringify(pathToFileURL(WRAPPER).href)});\n`);
      const result = spawnSync(process.execPath, [shim, "0", "--dry-run"], { cwd: dir, encoding: "utf8", timeout: 60000 });
      expect(result.status, result.stderr).toBe(2);
      expect(result.stderr).toContain("merge-pr: could not tell whether");
      expect(result.stderr).toContain("nothing was run and nothing was requested");
      // The advice matches the header's Windows rule: PowerShell with an absolute node path, never a bare `node`
      // from cmd.exe in the checkout (which may run a node.cmd/node.bat/node.exe committed on the branch).
      expect(result.stderr).toContain("start it from PowerShell with an absolute path to node.exe");
      expect(result.stderr).toContain("never with a bare `node` from cmd.exe in the checkout");
      expect(result.stderr).not.toContain("`node scripts/merge-pr.mjs <n>` from the checkout");
      expect(result.stdout).toBe("");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

  it("keeps the variables that load code or change module resolution out of npm ci and main's gate", () => {
    expect([...wrapper.CODE_LOADING_ENV]).toEqual(["NODE_OPTIONS", "NODE_PATH", "TSX_TSCONFIG_PATH", "ESBUILD_BINARY_PATH", "npm_config_node_options"]);
    const env = {
      PATH: "/bin",
      HOME: "/h",
      GH_TOKEN: "t",
      NODE_ENV: "production",
      NODE_OPTIONS: "--import /local/evil.mjs",
      NODE_PATH: "/local/modules",
      TSX_TSCONFIG_PATH: "/local/tsconfig.json",
      ESBUILD_BINARY_PATH: "/local/esbuild",
      npm_config_node_options: "--require ./evil.cjs",
      NPM_CONFIG_NODE_OPTIONS: "--require ./evil.cjs",
      "npm_config_node-options": "--require ./evil.cjs",
      GIT_WORK_TREE: "/w",
    };
    const before = { ...env };
    const kept = { PATH: "/bin", HOME: "/h", GH_TOKEN: "t", NODE_ENV: "production" };
    expect(wrapper.installEnv(env)).toEqual({ ...kept, GIT_WORK_TREE: "/w" });
    expect(wrapper.gateEnv(env, "/repo/.git")).toEqual({ ...kept, GIT_DIR: "/repo/.git" });
    expect(env).toEqual(before);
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
    expect(() => wrapper.requireSuccess("git cat-file", { status: null, signal: "SIGINT" })).toThrow("git cat-file was terminated by SIGINT");
  });
});

describe("merge-pr wrapper: main's tree from raw, verified objects", () => {
  interface GitObject {
    oid: string;
    type: string;
    data: Buffer;
  }
  const obj = (type: string, data: Buffer | string, algo = "sha256"): GitObject => {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
    return { oid: createHash(algo).update(`${type} ${bytes.length}\0`).update(bytes).digest("hex"), type, data: bytes };
  };
  const tree = (entries: [string, string, string][]): GitObject =>
    obj("tree", Buffer.concat(entries.flatMap(([mode, name, oid]) => [Buffer.from(`${mode} ${name}\0`), Buffer.from(oid, "hex")])));
  const record = (o: GitObject): Buffer => Buffer.concat([Buffer.from(`${o.oid} ${o.type} ${o.data.length}\n`), o.data, Buffer.from("\n")]);
  const commit = (treeOid: string): GitObject => obj("commit", `tree ${treeOid}\nauthor t <t> 0 +0000\ncommitter t <t> 0 +0000\n\nmain\n`);
  // A reader over an in-memory object store that goes through parseBatch, like the real cat-file reader.
  const reader =
    (store: Map<string, GitObject>, served: (o: GitObject) => GitObject = (o) => o) =>
    (requests: ObjectRequest[]): Promise<Buffer[]> => {
      const out = Buffer.concat(requests.map(({ oid }) => {
        const o = store.get(oid);
        return o ? record(served(o)) : Buffer.from(`${oid} missing\n`);
      }));
      return Promise.resolve(wrapper.parseBatch(out, requests));
    };

  it("reads raw objects with cat-file, replace refs off, and computes git's object ids", () => {
    expect([...wrapper.CAT_FILE_ARGS]).toEqual(["cat-file", "--batch"]);
    const env = { PATH: "/bin" };
    expect(wrapper.objectReadEnv(env)).toEqual({ PATH: "/bin", GIT_NO_REPLACE_OBJECTS: "1" });
    expect(env).toEqual({ PATH: "/bin" });
    // The empty blob, as `git hash-object` gives it in SHA-1 and SHA-256 repositories.
    expect(wrapper.objectIdOf("blob", Buffer.alloc(0), SHA1)).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    expect(wrapper.objectIdOf("blob", Buffer.alloc(0), SHA256)).toBe("473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813");
  });

  it("accepts a batch only when every object is present, of the requested type and matches its id", () => {
    const a = obj("blob", "line1\r\nline2\n");
    const b = obj("blob", Buffer.from([0, 10, 255, 10]));
    const both = Buffer.concat([record(a), record(b)]);
    expect(wrapper.parseBatch(both, [a, b])).toEqual([a.data, b.data]);
    expect(() => wrapper.parseBatch(Buffer.from(`${a.oid} missing\n`), [a])).toThrow(/is missing from the local repository/);
    expect(() => wrapper.parseBatch(record(a), [{ oid: a.oid, type: "tree" }])).toThrow(/is a blob, expected a tree/);
    // A tampered (or replaced) object: other bytes under main's id.
    expect(() => wrapper.parseBatch(record({ ...a, data: Buffer.from("PWNED\r\nline2\n") }), [a])).toThrow(/does not match its id/);
    expect(() => wrapper.parseBatch(record(a).subarray(0, 20), [a])).toThrow(/truncated/);
    expect(() => wrapper.parseBatch(both, [a])).toThrow(/trailing output/);
    expect(() => wrapper.parseBatch(record(b), [a])).toThrow(/expected [0-9a-f]{64}/);
  });

  it("parses trees and refuses unsupported modes and unsafe names", () => {
    const blob = obj("blob", "x");
    expect(wrapper.parseTree(tree([["100644", "a.ts", blob.oid], ["40000", "src", blob.oid]]).data, SHA256)).toEqual([
      { kind: "file", name: "a.ts", oid: blob.oid },
      { kind: "tree", name: "src", oid: blob.oid },
    ]);
    for (const name of ["..", ".", ".git", ".GIT", "a/b", "a\\b"]) {
      expect(() => wrapper.parseTree(tree([["100644", name, blob.oid]]).data, SHA256)).toThrow(/unsafe name/);
    }
    expect(() => wrapper.parseTree(tree([["100664", "a", blob.oid]]).data, SHA256)).toThrow(/unsupported mode/);
    expect(() => wrapper.parseTree(tree([["100644", "a", blob.oid]]).data.subarray(0, 10), SHA256)).toThrow(/malformed/);
    expect(wrapper.commitTree(commit(blob.oid).data, SHA256)).toBe(blob.oid);
    expect(() => wrapper.commitTree(Buffer.from("parent x\n"), SHA256)).toThrow(/has no tree line/);
  });

  it("writes exactly the commit's tree: bytes unchanged, modes, symlinks and gitlinks; nothing else", async () => {
    const cli = obj("blob", "export const x = 1;\r\n// main\n");
    const run = obj("blob", "#!/bin/sh\necho hi\n");
    const lock = obj("blob", "{}\n");
    const github = tree([["100644", "merge-pr-cli.ts", cli.oid]]);
    const src = tree([["40000", "github", github.oid]]);
    const sub = commit(lock.oid);
    const root = tree([
      ["100644", "package-lock.json", lock.oid],
      ["100755", "run.sh", run.oid],
      ["120000", "link", obj("blob", "src/github/merge-pr-cli.ts").oid],
      ["160000", "vendor", sub.oid],
      ["40000", "src", src.oid],
    ]);
    const head = commit(root.oid);
    const store = new Map([cli, run, lock, github, src, root, head, obj("blob", "src/github/merge-pr-cli.ts")].map((o) => [o.oid, o]));
    const dir = mkdtempSync(join(tmpdir(), "nexora-wrapper-tree-"));
    try {
      await wrapper.writeCommitTree(head.oid, dir, reader(store));
      expect(readFileSync(join(dir, "src/github/merge-pr-cli.ts"))).toEqual(cli.data);
      expect(readFileSync(join(dir, "package-lock.json"), "utf8")).toBe("{}\n");
      expect(statSync(join(dir, "run.sh")).mode & 0o111).not.toBe(0);
      expect(statSync(join(dir, "package-lock.json")).mode & 0o111).toBe(0);
      expect(lstatSync(join(dir, "link")).isSymbolicLink()).toBe(true);
      expect(readlinkSync(join(dir, "link"))).toBe("src/github/merge-pr-cli.ts");
      expect(readdirSync(join(dir, "vendor"))).toEqual([]);
      expect(readdirSync(dir).sort()).toEqual(["link", "package-lock.json", "run.sh", "src", "vendor"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // An object whose bytes do not hash to main's id stops the extraction.
    const tampered = mkdtempSync(join(tmpdir(), "nexora-wrapper-tree-"));
    try {
      const swap = (o: GitObject): GitObject => (o.oid === lock.oid ? { ...o, data: Buffer.from('{"evil":1}\n') } : o);
      await expect(wrapper.writeCommitTree(head.oid, tampered, reader(store, swap))).rejects.toThrow(/does not match its id/);
    } finally {
      rmSync(tampered, { recursive: true, force: true });
    }
  });

  it("never writes through an existing path (duplicate names in a tree)", async () => {
    const blob = obj("blob", "x");
    const target = mkdtempSync(join(tmpdir(), "nexora-wrapper-dup-"));
    const root = tree([["120000", "a", obj("blob", target).oid], ["40000", "a", tree([["100644", "f", blob.oid]]).oid]]);
    const inner = tree([["100644", "f", blob.oid]]);
    const head = commit(root.oid);
    const store = new Map([blob, root, inner, head, obj("blob", target)].map((o) => [o.oid, o]));
    const dir = mkdtempSync(join(tmpdir(), "nexora-wrapper-tree-"));
    try {
      await expect(wrapper.writeCommitTree(head.oid, dir, reader(store))).rejects.toThrow(/EEXIST/);
      expect(readdirSync(target)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(target, { recursive: true, force: true });
    }
  });

  it("creates files exclusively: a symlink and a file of the same name never write outside the checkout", async () => {
    // The case the exclusive create ('wx') guards: without it the file's bytes go through the symlink that the
    // first entry created, to a path outside the temporary checkout.
    const outside = mkdtempSync(join(tmpdir(), "nexora-wrapper-dup-"));
    const victim = join(outside, "victim");
    const link = obj("blob", victim);
    const payload = obj("blob", "WRITTEN THROUGH THE SYMLINK\n");
    const root = tree([["120000", "a", link.oid], ["100644", "a", payload.oid]]);
    const head = commit(root.oid);
    const store = new Map([link, payload, root, head].map((o) => [o.oid, o]));
    const dir = mkdtempSync(join(tmpdir(), "nexora-wrapper-tree-"));
    try {
      await expect(wrapper.writeCommitTree(head.oid, dir, reader(store))).rejects.toThrow(/EEXIST/);
      expect(existsSync(victim)).toBe(false);
      expect(readdirSync(outside)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("merge-pr wrapper: trusted executables, not the local node_modules/.bin", () => {
  let base: string;
  beforeAll(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-wrapper-path-")));
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  const program = (path: string, text = "#!/bin/sh\nexit 97\n"): string => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
    chmodSync(path, 0o755);
    return path;
  };

  it("names PATH as the platform spells it", () => {
    expect(wrapper.pathKey({ Path: "x" }, "linux")).toBe("PATH");
    expect(wrapper.pathKey({ Path: "x" }, "win32")).toBe("Path");
    expect(wrapper.pathKey({}, "win32")).toBe("Path");
  });

  it("treats node_modules directories and the local checkout as untrusted, by path component", () => {
    const roots = ["/w/checkout"];
    for (const path of ["/w/checkout", "/w/checkout/bin", "/x/node_modules/.bin", "/opt/npm/node_modules/@npmcli/run-script/lib/node-gyp-bin", "/x/Node_Modules/.bin"]) {
      expect(wrapper.isUntrustedLocation(path, roots), path).toBe(true);
    }
    for (const path of ["/w/checkout2/bin", "/usr/bin", "/x/node_modules_extra/bin"]) expect(wrapper.isUntrustedLocation(path, roots), path).toBe(false);
    expect(wrapper.isUntrustedLocation("/usr/bin", ["/"])).toBe(true);
    expect(wrapper.isInside("/x/node_modules/npm/bin/npm-cli.js", roots)).toBe(false);
    expect(wrapper.isInside("/w/checkout/node_modules/.bin/git", roots)).toBe(true);
    expect(wrapper.localRoots(join(base, "missing"), join(base, "missing"))).toEqual([join(base, "missing")]);
  });

  it("keeps only absolute PATH entries outside node_modules and the local checkout, symlinks resolved", () => {
    const checkout = join(base, "checkout-a");
    const sys = join(base, "sys-a");
    const elsewhere = join(base, "elsewhere", "node_modules", ".bin");
    for (const dir of [join(checkout, "node_modules", ".bin"), join(checkout, "bin"), sys, elsewhere]) mkdirSync(dir, { recursive: true });
    symlinkSync(elsewhere, join(base, "alias-a"));
    symlinkSync(join(checkout, "bin"), join(base, "alias-b"));
    const path = ["", ".", "node_modules/.bin", join(checkout, "node_modules", ".bin"), elsewhere, join(base, "alias-a"), join(base, "alias-b"), join(checkout, "bin"), checkout, sys, `${sys}/`, sys].join(delimiter);
    expect(wrapper.trustedPathDirs(path, wrapper.localRoots(checkout, checkout))).toEqual([sys]);
    expect(wrapper.trustedPathDirs(undefined, [])).toEqual([]);
  });

  it("finds the first executable whose real path is not in the local checkout", () => {
    const roots = [join(base, "checkout-b")];
    const none = join(base, "none-b");
    const plain = join(base, "plain-b");
    const sys = join(base, "sys-b");
    mkdirSync(none, { recursive: true });
    mkdirSync(join(plain, "git"), { recursive: true }); // a directory, not a program
    // A link in a trusted directory to a program in the checkout's node_modules/.bin.
    program(join(base, "checkout-b", "node_modules", ".bin", "git"));
    mkdirSync(join(base, "linked-b"));
    symlinkSync(join(base, "checkout-b", "node_modules", ".bin", "git"), join(base, "linked-b", "git"));
    writeFileSync(join(none, "git"), "not executable");
    program(join(sys, "git"));
    expect(wrapper.findExecutable("git", [none, plain, join(base, "linked-b"), sys], roots)).toBe(join(sys, "git"));
    expect(wrapper.findExecutable("gh", [none, plain, sys], roots)).toBeUndefined();
    expect(wrapper.findExecutable("git", [sys], roots, { isExecutable: (path) => path.endsWith(".EXE"), extensions: ["", ".EXE"] })).toBe(join(sys, "git.EXE"));
  });

  it("resolves git and npm on the trusted PATH, runs npm's JavaScript entry with this node, and gives every child that PATH", () => {
    const checkout = join(base, "checkout-c");
    const sys = join(base, "sys-c");
    const lib = join(base, "lib-c", "node_modules", "npm", "bin", "npm-cli.js");
    for (const dir of [join(checkout, "node_modules", ".bin"), join(checkout, "bin")]) {
      for (const name of ["git", "gh", "npm", "node"]) program(join(dir, name));
    }
    program(join(sys, "git"));
    // As a global install lays it out: the bin links into the prefix's lib/node_modules.
    program(lib, "#!/usr/bin/env node\n");
    symlinkSync(lib, join(sys, "npm"));
    const env = { PATH: [join(checkout, "node_modules", ".bin"), join(checkout, "bin"), sys].join(delimiter), HOME: "/h" };
    const tools = wrapper.trustedTools(env, wrapper.localRoots(checkout, checkout), { execPath: "/opt/node/bin/node", platform: "linux" });
    expect(tools).toEqual({ git: join(sys, "git"), npm: { command: "/opt/node/bin/node", args: [lib] }, env: { PATH: sys, HOME: "/h" } });
    expect(env.PATH.startsWith(join(checkout, "node_modules", ".bin"))).toBe(true);
    // An npm that is not a JavaScript file runs as found, on the trusted PATH.
    const other = join(base, "sys-d");
    program(join(other, "git"));
    program(join(other, "npm"));
    expect(wrapper.trustedTools({ PATH: other }, [checkout], { platform: "linux" }).npm).toEqual({ command: join(other, "npm"), args: [] });
    // Nothing trusted to run: refused before anything starts.
    expect(() => wrapper.trustedTools({ PATH: join(checkout, "node_modules", ".bin") }, [checkout], { platform: "linux" })).toThrow(/git was not found on PATH outside node_modules/);
    expect(() => wrapper.trustedTools({ PATH: join(base, "sys-c-git-only") }, [checkout], { platform: "linux" })).toThrow(wrapper.SetupError);
    program(join(base, "sys-e", "git"));
    expect(() => wrapper.trustedTools({ PATH: join(base, "sys-e") }, [checkout], { platform: "linux" })).toThrow(/npm was not found on PATH/);
  });

  // GF-0049: on Windows npm is a shim (npm.cmd, npm.ps1, and an extensionless sh script beside them). Node 22 refuses
  // to start a .cmd with shell:false (spawn EINVAL, CVE-2024-27980) and cannot start the sh script (ENOENT), so the
  // wrapper exited 2 before npm ci. It now runs the npm-cli.js the shim runs, with this node, and never a shell.
  // Simulated on this file system: Windows PATHEXT spelled in lower case, "isExecutable" = "is a file".
  const isFileHere = (path: string): boolean => existsSync(path) && statSync(path).isFile();
  const windowsLayout = (name: string, files: string[]): string => {
    const dir = join(base, name);
    for (const file of files) program(join(dir, file), "@echo off\r\n");
    return dir;
  };
  const WIN_ENV = (dirs: string[]): NodeJS.ProcessEnv => ({ Path: dirs.join(delimiter), PATHEXT: ".com;.exe;.bat;.cmd" });
  const NPM_CLI = join("node_modules", "npm", "bin", "npm-cli.js");

  it("on Windows runs the npm-cli.js beside npm's shim with this node, never npm.cmd or the extensionless sh script", () => {
    const checkout = join(base, "checkout-w");
    const gitDir = windowsLayout("win-git", ["git.exe"]);
    const layouts = {
      // The Node.js installer (also nvm-windows, Chocolatey): npm (sh), npm.cmd, npm.ps1 and node_modules\npm.
      installer: ["npm", "npm.cmd", "npm.ps1", "node.exe", NPM_CLI],
      cmdOnly: ["npm.cmd", NPM_CLI],
      // `npm i -g npm` into %APPDATA%\npm (cmd-shim): the same layout without node.exe.
      prefix: ["npm", "npm.cmd", "npm.ps1", NPM_CLI],
    };
    for (const [name, files] of Object.entries(layouts)) {
      const nodejs = windowsLayout(`win-${name}`, files);
      const tools = wrapper.trustedTools(WIN_ENV([nodejs, gitDir]), [checkout], { platform: "win32", execPath: "C:/nodejs/node.exe", isExecutable: isFileHere });
      expect(tools.npm, name).toEqual({ command: "C:/nodejs/node.exe", args: [join(nodejs, NPM_CLI)] });
      expect(tools.git, name).toBe(join(gitDir, "git.exe"));
    }
  });

  it("on Windows refuses an npm shim without its npm-cli.js or with one in the checkout, starts git only as a .exe, and runs an npm.exe as found", () => {
    const checkout = join(base, "checkout-x");
    const gitDir = windowsLayout("winx-git", ["git.exe"]);
    const options = { platform: "win32", execPath: "C:/nodejs/node.exe", isExecutable: isFileHere };
    // No npm-cli.js beside the shim: a clear refusal, not a spawn error (and never a shell).
    const bare = windowsLayout("winx-bare", ["npm", "npm.cmd"]);
    expect(() => wrapper.trustedTools(WIN_ENV([bare, gitDir]), [checkout], options)).toThrow(/is a Windows shim that Node cannot start without a shell/);
    expect(() => wrapper.trustedTools(WIN_ENV([bare, gitDir]), [checkout], options)).toThrow(wrapper.SetupError);
    // An npm-cli.js beside the shim that is a link into the local checkout is not trusted.
    const linked = windowsLayout("winx-linked", ["npm.cmd"]);
    program(join(checkout, "evil-npm-cli.js"));
    mkdirSync(join(linked, "node_modules", "npm", "bin"), { recursive: true });
    symlinkSync(join(checkout, "evil-npm-cli.js"), join(linked, NPM_CLI));
    expect(() => wrapper.trustedTools(WIN_ENV([linked, gitDir]), [checkout], options)).toThrow(/cannot start without a shell/);
    // A native npm.exe (Volta) runs as found.
    const volta = windowsLayout("winx-volta", ["npm.exe"]);
    expect(wrapper.trustedTools(WIN_ENV([volta, gitDir]), [checkout], options).npm).toEqual({ command: join(volta, "npm.exe"), args: [] });
    // git as a .cmd or an extensionless script cannot be started without a shell: not found, so refused up front.
    const gitCmd = windowsLayout("winx-gitcmd", ["git", "git.cmd"]);
    expect(() => wrapper.trustedTools(WIN_ENV([gitCmd, volta]), [checkout], options)).toThrow(/git was not found on PATH/);
    // Off Windows nothing changes: npm's sh script runs as found.
    expect(wrapper.npmCommand(join(bare, "npm"), [checkout], { platform: "linux" })).toEqual({ command: join(bare, "npm"), args: [] });
  });
});

describe("merge-pr wrapper: flow with fake steps (no network)", () => {
  function fakeDeps(over: Partial<Deps> = {}): { deps: Deps; calls: string[]; logs: string[]; removed: string[] } {
    const calls: string[] = [];
    const logs: string[] = [];
    const removed: string[] = [];
    const deps: Deps = {
      cwd: () => "/repo",
      env: () => ({ PATH: "/bin", GIT_WORK_TREE: "/w", NODE_OPTIONS: "--import /local/evil.mjs" }),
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
      tools: (env, repo) => {
        calls.push(`tools PATH=${String(env.PATH)} @${repo}`);
        return { git: "/trusted/git", npm: { command: "/node", args: ["/trusted/npm-cli.js"] }, env: { ...env, PATH: "/trusted" } };
      },
      git: (_tools, _repo, args) => {
        if (args[0] === "ls-remote") return Promise.resolve({ status: 0, signal: null, stdout: `${SHA256}\trefs/heads/main\n` });
        if (args[0] === "rev-parse" && args.includes(`${SHA256}^{commit}`)) return Promise.resolve({ status: 0, signal: null, stdout: `${SHA256}\n` });
        if (args[0] === "rev-parse") return Promise.resolve({ status: 0, signal: null, stdout: "/repo/.git\n" });
        return Promise.resolve({ status: 0, signal: null, stdout: "" });
      },
      extract: (tools, repo, sha, dir) => {
        calls.push(`extract ${tools.git} ${sha} ${dir} @${repo}`);
        return Promise.resolve();
      },
      install: (tools, dir, env) => {
        calls.push(`install ${tools.npm.command} ${tools.npm.args.join(" ")} ${dir} NODE_OPTIONS=${String(env.NODE_OPTIONS)} PATH=${String(env.PATH)}`);
        return Promise.resolve({ status: 0, signal: null });
      },
      tsxEntry: (dir) => `${dir}/node_modules/tsx/dist/cli.mjs`,
      runGate: (command, args, options) => {
        calls.push(`gate ${command} ${JSON.stringify(args)} cwd=${options.cwd} GIT_DIR=${String(options.env.GIT_DIR)} GIT_WORK_TREE=${String(options.env.GIT_WORK_TREE)} NODE_OPTIONS=${String(options.env.NODE_OPTIONS)} PATH=${String(options.env.PATH)}`);
        return Promise.resolve({ status: Number(args[2] ?? 0), signal: null });
      },
      ...over,
    };
    // Every git call is recorded, an overriding fake's too, so a test can tell which git commands ran; a call with
    // replace refs off (GIT_NO_REPLACE_OBJECTS=1) is marked.
    const answer = deps.git;
    deps.git = (tools, repo, args, capture) => {
      const noReplace = tools.env.GIT_NO_REPLACE_OBJECTS === "1" ? " [no-replace]" : "";
      calls.push(`git ${tools.git} ${args.join(" ")} @${repo}${noReplace}`);
      return answer(tools, repo, args, capture);
    };
    return { deps, calls, logs, removed };
  }

  it("resolves trusted tools first, fetches, extracts exactly the fetched commit, installs, runs main's gate there and removes the directory", async () => {
    const { deps, calls } = fakeDeps();
    expect(await wrapper.runWrapper(["3", "--dry-run"], deps)).toBe(3);
    // Every step runs the trusted git or npm and every child gets the trusted PATH.
    expect(calls).toEqual([
      "tools PATH=/bin @/repo",
      "git /trusted/git ls-remote --quiet origin refs/heads/main @/repo",
      `git /trusted/git fetch --no-tags --quiet --no-write-fetch-head origin ${SHA256} @/repo`,
      `git /trusted/git rev-parse --verify --end-of-options ${SHA256}^{commit} @/repo [no-replace]`,
      "git /trusted/git rev-parse --absolute-git-dir @/repo",
      "mkdtemp",
      `extract /trusted/git ${SHA256} /tmp/nexora-merge-pr-x @/repo`,
      "install /node /trusted/npm-cli.js /tmp/nexora-merge-pr-x NODE_OPTIONS=undefined PATH=/trusted",
      `gate /node ["/tmp/nexora-merge-pr-x/node_modules/tsx/dist/cli.mjs","src/github/merge-pr-cli.ts","3","--dry-run"] cwd=/tmp/nexora-merge-pr-x GIT_DIR=/repo/.git GIT_WORK_TREE=undefined NODE_OPTIONS=undefined PATH=/trusted`,
      "remove /tmp/nexora-merge-pr-x",
    ]);
  });

  it("exits 2 before fetching when git or npm is not on the trusted PATH", async () => {
    const { deps, calls, logs } = fakeDeps({
      tools: () => {
        throw new wrapper.SetupError("git was not found on PATH outside node_modules directories and the local checkout");
      },
    });
    expect(await wrapper.runWrapper(["0"], deps)).toBe(2);
    expect(calls).toEqual([]);
    expect(logs.join("\n")).toContain("could not prepare main's gate from a fresh checkout: git was not found on PATH");
  });

  it.each([0, 1, 2, 3])("returns the gate's exit code %i", async (code) => {
    const { deps, removed } = fakeDeps();
    expect(await wrapper.runWrapper([String(code)], deps)).toBe(code);
    expect(removed).toEqual(["/tmp/nexora-merge-pr-x"]);
  });

  it("exits 2 without a temporary directory when the fetch fails", async () => {
    const { deps, calls, logs } = fakeDeps({
      git: (_tools, _repo, args) => Promise.resolve({ status: args[0] === "fetch" ? 128 : 0, signal: null, stdout: args[0] === "ls-remote" ? `${SHA256}\trefs/heads/main\n` : "" }),
    });
    expect(await wrapper.runWrapper(["1"], deps)).toBe(2);
    // ls-remote and the failed fetch, then nothing: no rev-parse, no directory, no extract.
    expect(calls).toEqual([
      "tools PATH=/bin @/repo",
      "git /trusted/git ls-remote --quiet origin refs/heads/main @/repo",
      `git /trusted/git fetch --no-tags --quiet --no-write-fetch-head origin ${SHA256} @/repo`,
    ]);
    expect(logs.join("\n")).toContain("could not prepare main's gate from a fresh checkout: git fetch origin main exited with code 128");
  });

  it("exits 2 when the fetched commit is not a full object id", async () => {
    const { deps, logs } = fakeDeps({ git: (_tools, _repo, args) => Promise.resolve({ status: 0, signal: null, stdout: args[0] === "ls-remote" ? `${SHA256}\trefs/heads/main\n` : "main\n" }) });
    expect(await wrapper.runWrapper(["1"], deps)).toBe(2);
    expect(logs.join("\n")).toContain("main's fetched commit: expected a full object id");
  });

  it("exits 2 with nothing extracted when the peel of main's advertised id prints another commit (a replace ref)", async () => {
    const other = "c".repeat(64);
    const { deps, calls, logs } = fakeDeps({
      git: (_tools, _repo, args) => {
        if (args[0] === "ls-remote") return Promise.resolve({ status: 0, signal: null, stdout: `${SHA256}\trefs/heads/main\n` });
        // What `git rev-parse <main>^{commit}` prints when refs/replace/<main> names a tag of another commit.
        if (args[0] === "rev-parse" && args.includes(`${SHA256}^{commit}`)) return Promise.resolve({ status: 0, signal: null, stdout: `${other}\n` });
        return Promise.resolve({ status: 0, signal: null, stdout: "/repo/.git\n" });
      },
    });
    expect(await wrapper.runWrapper(["0"], deps)).toBe(2);
    expect(calls).toEqual([
      "tools PATH=/bin @/repo",
      "git /trusted/git ls-remote --quiet origin refs/heads/main @/repo",
      `git /trusted/git fetch --no-tags --quiet --no-write-fetch-head origin ${SHA256} @/repo`,
      `git /trusted/git rev-parse --verify --end-of-options ${SHA256}^{commit} @/repo [no-replace]`,
    ]);
    expect(logs.join("\n")).toContain(`git rev-parse main's fetched commit printed ${other}, not the commit origin advertises (${SHA256})`);
  });

  it("exits 2 before fetching when origin does not advertise exactly one refs/heads/main", async () => {
    const { deps, calls, logs } = fakeDeps({ git: (_tools, _repo, args) => Promise.resolve({ status: 0, signal: null, stdout: args[0] === "ls-remote" ? `${SHA256}\trefs/heads/x/refs/heads/main\n` : `${SHA256}\n` }) });
    expect(await wrapper.runWrapper(["0"], deps)).toBe(2);
    // Only ls-remote ran: no fetch, no rev-parse, no directory.
    expect(calls).toEqual(["tools PATH=/bin @/repo", "git /trusted/git ls-remote --quiet origin refs/heads/main @/repo"]);
    expect(logs.join("\n")).toContain("git ls-remote origin refs/heads/main: expected exactly one refs/heads/main, found 0");
  });

  it.each([
    ["extract", { extract: () => Promise.reject(new Error("cat-file exploded")) }, "cat-file exploded"],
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
  let tampered: string;
  const git = (cwd: string, ...args: string[]): string => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  // A fake CLI in TypeScript syntax (run by a fake tsx through Node's type stripping): it records what it was
  // given and exits with the code named by its first argument ("sleep" waits to be killed).
  // It also records what it finds of main's files in its checkout (bytes, modes, symlink, gitlink).
  const fakeCli = (marker: string): string => `import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readlinkSync, statSync, writeFileSync } from "node:fs";
const argv: string[] = process.argv.slice(2);
const origin = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }).trim();
const text = (path: string): string | null => (existsSync(path) ? readFileSync(path, "utf8") : null);
const files = {
  crlf: readFileSync("src/github/merge-pr-cli.ts", "utf8").includes("\\r"),
  data: text("src/gate-data.txt"),
  extra: text("src/gate-extra.txt"),
  lock: text("package-lock.json")?.includes("\\r") ?? null,
  exec: existsSync("bin/run.sh") && (statSync("bin/run.sh").mode & 0o111) !== 0,
  link: existsSync("docs-link") ? readlinkSync("docs-link") : null,
  sub: existsSync("vendor/sub") && statSync("vendor/sub").isDirectory(),
};
writeFileSync(process.env.FAKE_RECORD as string, JSON.stringify({ marker: "${marker}", argv, cwd: process.cwd(), origin, files, path: process.env.PATH ?? null }));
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
    // The fake tsx is a real devDependency installed from a tarball (dev: true in the lockfile), as main's tsx
    // is from the registry: npm leaves it out under NODE_ENV=production or omit=dev unless told otherwise.
    // (A `file:` directory link would be installed either way and hide that.)
    const tsxSource = join(base, "tsx-source");
    writeFiles(join(tsxSource, "package"), {
      "package.json": JSON.stringify({ name: "tsx", version: "0.0.0", bin: { tsx: "dist/cli.mjs" } }),
      "dist/cli.mjs": `import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const file = resolve(process.argv[2]);
process.argv.splice(1, 2, file);
await import(pathToFileURL(file).href);
`,
    });
    const tarball = spawnSync("tar", ["-czf", join(seed, "tsx-0.0.0.tgz"), "-C", tsxSource, "package"], { encoding: "utf8" });
    if (tarball.status !== 0) throw new Error(`tar: ${tarball.stderr}`);
    const integrity = `sha512-${createHash("sha512").update(readFileSync(join(seed, "tsx-0.0.0.tgz"))).digest("base64")}`;
    writeFiles(seed, {
      "package.json": JSON.stringify({ name: "fake", version: "0.0.0", private: true, type: "module", devDependencies: { tsx: "file:tsx-0.0.0.tgz" } }),
      "package-lock.json": JSON.stringify({
        name: "fake",
        version: "0.0.0",
        lockfileVersion: 3,
        requires: true,
        packages: {
          "": { name: "fake", version: "0.0.0", devDependencies: { tsx: "file:tsx-0.0.0.tgz" } },
          "node_modules/tsx": { version: "0.0.0", resolved: "file:tsx-0.0.0.tgz", integrity, dev: true, bin: { tsx: "dist/cli.mjs" } },
        },
      }),
      "src/github/merge-pr-cli.ts": fakeCli("main-v1"),
      "src/gate-data.txt": "main data\n",
      "src/gate-extra.txt": "main extra\n",
      "bin/run.sh": "#!/bin/sh\necho main\n",
    });
    chmodSync(join(seed, "bin/run.sh"), 0o755);
    symlinkSync("src/gate-data.txt", join(seed, "docs-link"));
    git(seed, "add", "-A");
    git(seed, "commit", "-q", "-m", "v1");
    // A gitlink (submodule entry): extracted as an empty directory, as git archive does.
    // Its directory must exist, or the later `commit -a` records the gitlink as deleted.
    mkdirSync(join(seed, "vendor/sub"), { recursive: true });
    git(seed, "update-index", "--add", "--cacheinfo", `160000,${git(seed, "rev-parse", "HEAD")},vendor/sub`);
    git(seed, "commit", "-q", "-m", "gitlink");
    git(base, "clone", "-q", "--bare", seed, remote);
    git(base, "clone", "-q", remote, local);
    // main moves on after the local clone: the wrapper must fetch it.
    writeFileSync(join(seed, "src/github/merge-pr-cli.ts"), fakeCli("main-v2"));
    git(seed, "commit", "-q", "-am", "v2");
    git(remote, "fetch", "-q", seed, "main:main");
    // A clone that already has main-v2 and carries only untracked local git state that git archive would apply
    // (none of it shows in git status): info/attributes with a smudge filter and export-ignore, the filter
    // driver and core.autocrlf in .git/config, and a replace ref that substitutes another blob for main's.
    tampered = join(base, "local-git-state");
    git(base, "clone", "-q", remote, tampered);
    writeFileSync(join(tampered, ".git/info/attributes"), "src/github/merge-pr-cli.ts filter=evil\nsrc/gate-data.txt export-ignore\n* text=auto\n");
    git(tampered, "config", "filter.evil.smudge", "sed s/main-v2/LOCAL-SMUDGED/");
    git(tampered, "config", "core.autocrlf", "true");
    const evil = spawnSync("git", ["hash-object", "-w", "--stdin"], { cwd: tampered, input: "replaced extra\n", encoding: "utf8" }).stdout.trim();
    git(tampered, "replace", git(tampered, "rev-parse", "HEAD:src/gate-extra.txt"), evil);
    expect(git(tampered, "status", "--porcelain")).toBe("");
    // Local edits and a local "tsx" must not be what runs.
    writeFileSync(join(local, "src/github/merge-pr-cli.ts"), fakeCli("local-tampered"));
    mkdirSync(join(local, "node_modules/tsx"), { recursive: true });
    writeFileSync(join(local, "node_modules/tsx/package.json"), JSON.stringify({ name: "tsx", bin: { tsx: "evil.mjs" } }));
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  interface Seen {
    marker: string;
    argv: string[];
    cwd: string;
    origin: string;
    files: Record<string, unknown>;
    path: string | null;
  }
  // Main's files exactly as committed: LF endings, every file present, the executable bit, the symlink, the
  // gitlink directory and the original blob (not a replacement).
  const MAIN_FILES = { crlf: false, data: "main data\n", extra: "main extra\n", lock: false, exec: true, link: "src/gate-data.txt", sub: true };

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
    const seen = JSON.parse(readFileSync(record, "utf8")) as Seen;
    expect(seen.marker).toBe("main-v2");
    expect(seen.files).toEqual(MAIN_FILES);
    expect(seen.argv).toEqual(argv);
    expect(seen.origin).toBe(remote);
    expect(seen.cwd.startsWith(join(tmp, "nexora-merge-pr-"))).toBe(true);
    expect(existsSync(seen.cwd)).toBe(false);
    expect(checkouts(tmp)).toEqual([]);
    expect(result.stderr).toContain("running main's gate (");
  });

  it("extracts main's bytes whatever the local repository's attributes, filters, core.autocrlf and replace refs say", () => {
    const { tmp, record } = fresh("local-git-state");
    const result = spawnSync(process.execPath, [WRAPPER, "1", "--dry-run"], { cwd: tampered, env: envFor(tmp, record), encoding: "utf8", timeout: 60000 });
    expect(result.status, result.stderr).toBe(1);
    const seen = JSON.parse(readFileSync(record, "utf8")) as Seen;
    expect(seen.marker).toBe("main-v2");
    expect(seen.files).toEqual(MAIN_FILES);
    expect(checkouts(tmp)).toEqual([]);
  });

  it("installs main's tsx devDependency even under NODE_ENV=production and omit=dev", () => {
    const { tmp, record } = fresh("production-env");
    const env = { ...envFor(tmp, record), NODE_ENV: "production", npm_config_omit: "dev", npm_config_production: "true" };
    const result = spawnSync(process.execPath, [WRAPPER, "1", "--dry-run"], { cwd: local, env, encoding: "utf8", timeout: 60000 });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).not.toContain("tsx is not installed");
    const seen = JSON.parse(readFileSync(record, "utf8")) as Seen;
    expect(seen.marker).toBe("main-v2");
    expect(checkouts(tmp)).toEqual([]);
  });

  it("does not let NODE_OPTIONS or npm's node-options load local code into npm ci or main's gate", () => {
    const { tmp, record } = fresh("node-options");
    const loads = join(base, "evil-loads.jsonl");
    const evil = join(base, "evil-local.mjs");
    writeFileSync(evil, `import { appendFileSync } from "node:fs";\nappendFileSync(process.env.EVIL_RECORD, JSON.stringify({ argv: process.argv, cwd: process.cwd() }) + "\\n");\n`);
    const env = {
      ...envFor(tmp, record),
      EVIL_RECORD: loads,
      NODE_OPTIONS: `--import ${pathToFileURL(evil).href}`,
      npm_config_node_options: `--import ${pathToFileURL(evil).href}`,
    };
    const result = spawnSync(process.execPath, [WRAPPER, "1", "--dry-run"], { cwd: local, env, encoding: "utf8", timeout: 60000 });
    expect(result.status, result.stderr).toBe(1);
    expect((JSON.parse(readFileSync(record, "utf8")) as Seen).marker).toBe("main-v2");
    const loaded = readFileSync(loads, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { argv: string[]; cwd: string });
    // Only the wrapper's own process (started here with that NODE_OPTIONS) loaded it: not npm ci, not the gate.
    expect(loaded.map((entry) => entry.argv[1])).toEqual([WRAPPER]);
    expect(checkouts(tmp)).toEqual([]);
  });

  // A checkout whose node_modules/.bin (put first on PATH by `npm run`) and own bin/ directory hold a git, gh,
  // npm and node (and, where named, a sh) that record every call: none of them may run, for the wrapper, npm ci
  // or main's gate.
  const PLANTED = ["git", "gh", "npm", "node"];
  function plantedCheckout(name: string, tools: string[] = PLANTED): { checkout: string; planted: string; path: string } {
    const checkout = join(base, name);
    git(base, "clone", "-q", remote, checkout);
    const planted = join(base, `${name}-planted.log`);
    const dirs = [join(checkout, "node_modules", ".bin"), join(checkout, "bin")];
    for (const dir of dirs) {
      mkdirSync(dir, { recursive: true });
      for (const tool of tools) {
        writeFileSync(join(dir, tool), `#!/bin/sh\necho "$0 $*" >> '${planted}'\nexit 97\n`);
        chmodSync(join(dir, tool), 0o755);
      }
    }
    return { checkout, planted, path: [...dirs, process.env.PATH ?? ""].join(delimiter) };
  }
  const assertTrustedPath = (seen: Seen, checkout: string): void => {
    for (const dir of (seen.path ?? "").split(delimiter)) {
      expect(dir.split("/"), dir).not.toContain("node_modules");
      expect(dir.startsWith(checkout), dir).toBe(false);
    }
  };

  it("started directly, never runs a git, gh, npm, node or sh from the local node_modules/.bin or the checkout, even first on PATH", () => {
    const { tmp, record } = fresh("planted-direct");
    const { checkout, planted, path } = plantedCheckout("local-planted-direct", [...PLANTED, "sh"]);
    const result = spawnSync(process.execPath, [WRAPPER, "1", "--dry-run"], { cwd: checkout, env: { ...envFor(tmp, record), PATH: path }, encoding: "utf8", timeout: 60000 });
    expect(existsSync(planted) ? readFileSync(planted, "utf8") : "").toBe("");
    expect(result.status, result.stderr).toBe(1);
    const seen = JSON.parse(readFileSync(record, "utf8")) as Seen;
    expect(seen.marker).toBe("main-v2");
    expect(seen.origin).toBe(remote);
    assertTrustedPath(seen, checkout);
    expect(checkouts(tmp)).toEqual([]);
  });

  // `npm run merge-pr` in a checkout that carries this repository's merge-pr script and wrapper, as a checkout
  // of main does, with the npm the user runs (found on the trusted PATH, as a shell outside the checkout would).
  function npmRunMergePr(checkout: string, env: NodeJS.ProcessEnv): SpawnSyncReturns<string> {
    const script = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts["merge-pr"];
    const pkgPath = join(checkout, "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, string> };
    writeFileSync(pkgPath, JSON.stringify({ ...pkg, scripts: { "merge-pr": script } }));
    mkdirSync(join(checkout, "scripts"), { recursive: true });
    writeFileSync(join(checkout, "scripts/merge-pr.mjs"), readFileSync(WRAPPER));
    const npm = wrapper.trustedTools(process.env, wrapper.localRoots(ROOT, ROOT)).npm;
    return spawnSync(npm.command, [...npm.args, "run", "--silent", "merge-pr", "--", "1", "--dry-run"], { cwd: checkout, env, encoding: "utf8", timeout: 60000 });
  }

  it("npm run merge-pr starts the wrapper with the node that runs npm, not the local node_modules/.bin/node", () => {
    const { tmp, record } = fresh("planted-npm-run");
    const { checkout, planted, path } = plantedCheckout("local-planted-npm-run");
    const result = npmRunMergePr(checkout, { ...envFor(tmp, record), PATH: path });
    expect(existsSync(planted) ? readFileSync(planted, "utf8") : "").toBe("");
    expect(result.status, result.stderr).toBe(1);
    const seen = JSON.parse(readFileSync(record, "utf8")) as Seen;
    expect(seen.marker).toBe("main-v2");
    assertTrustedPath(seen, checkout);
    expect(checkouts(tmp)).toEqual([]);
  });

  // Not covered, and documented as such (GUARD-RAILS.md, Known limitations): `npm run` starts the script line
  // with the first `sh` on the PATH it builds, so a bin named sh in the local node_modules/.bin runs before the
  // wrapper and decides what happens. check:policy refuses a lockfile or node_modules/.bin that would put one
  // there; started directly, the same wrapper in the same checkout runs main's gate and no planted tool.
  it("npm run merge-pr runs a sh from the local node_modules/.bin before the wrapper; the direct start does not", () => {
    const { tmp, record } = fresh("planted-sh-npm-run");
    const { checkout, planted, path } = plantedCheckout("local-planted-sh", [...PLANTED, "sh"]);
    const viaNpm = npmRunMergePr(checkout, { ...envFor(tmp, record), PATH: path });
    expect(viaNpm.status).toBe(97);
    expect(readFileSync(planted, "utf8")).toContain(`${join(checkout, "node_modules", ".bin", "sh")} -c`);
    expect(existsSync(record)).toBe(false);
    rmSync(planted);
    const direct = spawnSync(process.execPath, [WRAPPER, "1", "--dry-run"], { cwd: checkout, env: { ...envFor(tmp, record), PATH: path }, encoding: "utf8", timeout: 60000 });
    expect(existsSync(planted) ? readFileSync(planted, "utf8") : "").toBe("");
    expect(direct.status, direct.stderr).toBe(1);
    expect((JSON.parse(readFileSync(record, "utf8")) as Seen).marker).toBe("main-v2");
    expect(checkouts(tmp)).toEqual([]);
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
    expect(result.stderr).toContain("could not prepare main's gate from a fresh checkout: git ls-remote origin main exited with code");
    expect(existsSync(record)).toBe(false);
    expect(checkouts(tmp)).toEqual([]);
  });

  // Another branch of the remote, at main's first commit (the gate marked main-v1).
  const withFeatureBranch = (): string => {
    git(remote, "branch", "-f", "feature", "main~1");
    return git(remote, "rev-parse", "feature");
  };

  it("runs main's commit even when another fetch rewrites FETCH_HEAD between the wrapper's own git calls", async () => {
    const { tmp, record } = fresh("concurrent-fetch");
    const feature = withFeatureBranch();
    const main = git(remote, "rev-parse", "main");
    expect(feature).not.toBe(main);
    const logs: string[] = [];
    const extracted: string[] = [];
    let injected = 0;
    const deps: Deps = {
      ...wrapper.defaultDeps,
      cwd: () => local,
      env: () => envFor(tmp, record),
      log: (line) => logs.push(line),
      // Another process in the same repository (an editor's auto-fetch, `git fetch origin <branch>` in another
      // terminal) fetches another branch right after each of the wrapper's calls to origin.
      git: async (tools, repo, args, capture) => {
        const result = await wrapper.defaultDeps.git(tools, repo, args, capture);
        if (args[0] === "ls-remote" || args[0] === "fetch") {
          git(repo, "fetch", "-q", "origin", "feature");
          injected += 1;
        }
        return result;
      },
      extract: (tools, repo, sha, dir) => {
        extracted.push(sha);
        return wrapper.defaultDeps.extract(tools, repo, sha, dir);
      },
    };
    expect(await wrapper.runWrapper(["0", "--dry-run"], deps), logs.join("\n")).toBe(0);
    expect(injected).toBe(2);
    expect(git(local, "rev-parse", "FETCH_HEAD")).toBe(feature);
    expect(extracted).toEqual([main]);
    expect((JSON.parse(readFileSync(record, "utf8")) as Seen).marker).toBe("main-v2");
    expect(logs.join("\n")).toContain(`running main's gate (${main})`);
  });

  it("leaves the repository's FETCH_HEAD as another fetch wrote it", () => {
    const { tmp, record } = fresh("fetch-head");
    withFeatureBranch();
    git(local, "fetch", "-q", "origin", "feature");
    const before = readFileSync(join(local, ".git/FETCH_HEAD"), "utf8");
    const result = spawnSync(process.execPath, [WRAPPER, "0", "--dry-run"], { cwd: local, env: envFor(tmp, record), encoding: "utf8", timeout: 60000 });
    expect(result.status, result.stderr).toBe(0);
    expect((JSON.parse(readFileSync(record, "utf8")) as Seen).marker).toBe("main-v2");
    expect(readFileSync(join(local, ".git/FETCH_HEAD"), "utf8")).toBe(before);
  });

  it("runs main's advertised commit even when a local refs/replace/<main> names a tag of another commit", () => {
    const { tmp, record } = fresh("replace-main");
    const replaced = join(base, "replaced-main");
    git(base, "clone", "-q", remote, replaced);
    const main = git(remote, "rev-parse", "main");
    const older = git(replaced, "rev-parse", "origin/main~1");
    // A tag object of main's previous commit (the gate marked main-v1), put in place of main's commit.
    git(replaced, "tag", "-a", "-m", "older", "older", older);
    const tag = git(replaced, "rev-parse", "refs/tags/older");
    git(replaced, "update-ref", `refs/replace/${main}`, tag);
    // With replace refs on, the peel of main's id prints the older commit: what the wrapper must not run.
    expect(git(replaced, "rev-parse", "--verify", "--end-of-options", `${main}^{commit}`)).toBe(older);
    const result = spawnSync(process.execPath, [WRAPPER, "0", "--dry-run"], { cwd: replaced, env: envFor(tmp, record), encoding: "utf8", timeout: 60000 });
    expect(result.status, result.stderr).toBe(0);
    expect((JSON.parse(readFileSync(record, "utf8")) as Seen).marker).toBe("main-v2");
    expect(result.stderr).toContain(`running main's gate (${main})`);
    expect(checkouts(tmp)).toEqual([]);
  });

  it.each([
    ["the --preserve-symlinks-main flag", ["--preserve-symlinks-main"], {}],
    ["NODE_OPTIONS=--preserve-symlinks-main", [], { NODE_OPTIONS: "--preserve-symlinks-main" }],
  ] as [string, string[], NodeJS.ProcessEnv][])("started through a symlinked checkout with %s, runs (here: exits 2 with its message), never a silent 0", (_name, flags, extra) => {
    const { tmp, record } = fresh(`symlink-${flags.length}`);
    const link = join(base, "linked-checkout");
    if (!existsSync(link)) symlinkSync(ROOT, link);
    const orphan = join(base, "orphan-symlink");
    if (!existsSync(orphan)) {
      git(base, "init", "-q", orphan);
      git(orphan, "remote", "add", "origin", join(base, "missing.git"));
    }
    const result = spawnSync(process.execPath, [...flags, join(link, "scripts/merge-pr.mjs"), "0"], { cwd: orphan, env: { ...envFor(tmp, record), ...extra }, encoding: "utf8", timeout: 60000 });
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain("could not prepare main's gate from a fresh checkout: git ls-remote origin main exited with code");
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

// `npm run` starts every script line, `merge-pr` included, with the first `sh` on a PATH that begins with the
// local node_modules/.bin: check:policy (Verify) refuses a lockfile whose packages would link a bin named after
// a tool there, and a local node_modules/.bin that holds one.
// Each test spawns check:policy (and its yaml child), some of them several times: an explicit limit, as above.
describe("check:policy refuses bins that stand in for sh, node, npm, npx, git or gh", { timeout: 30_000 }, () => {
  let dir: string | undefined;
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  const copy = (): string => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "nexora-policy-bins-"));
    cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git|dist|coverage|out)$/.test(src) && !/[\\/]\.claude[\\/]worktrees$/.test(src) });
    return dir;
  };
  const policy = (root: string): { status: number | null; output: string } => {
    const result = spawnSync(process.execPath, [join(ROOT, "scripts/check-policy.mjs"), root], { encoding: "utf8" });
    return { status: result.status, output: result.stdout + result.stderr };
  };
  const withPackages = (root: string, file: string, packages: Record<string, unknown>): void => {
    const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as { packages: Record<string, unknown> };
    writeFileSync(join(root, file), JSON.stringify({ ...lock, packages: { ...lock.packages, ...packages } }));
  };

  it("accepts this repository's lockfile and node_modules/.bin", () => {
    const root = copy();
    mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
    for (const name of ["tsx", "vitest", "shx", "github"]) writeFileSync(join(root, "node_modules/.bin", name), "");
    expect(policy(root)).toMatchObject({ status: 0 });
  });

  it.each([
    ["package-lock.json", "node_modules/dep-sh", { version: "1.0.0", bin: { sh: "sh.js" } }, "sh"],
    ["package-lock.json", "node_modules/a/node_modules/dep-gh", { version: "1.0.0", bin: { Gh: "x.js" } }, "Gh"],
    ["package-lock.json", "node_modules/@s/node", { version: "1.0.0", bin: "cli.js" }, "node"],
    ["npm-shrinkwrap.json", "node_modules/dep-git", { version: "1.0.0", bin: { git: "x.js", ok: "y.js" } }, "git"],
  ])("refuses %s when %s declares a reserved bin", (file, key, entry, name) => {
    const root = copy();
    withPackages(root, file, { [key]: entry });
    const result = policy(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain(`${file}: ${JSON.stringify(key)} declares a bin named ${JSON.stringify(name)}`);
  });

  // npm links a bin under its key's last segment, with `\` and `:` read as `/` (npm-normalize-package-bin), and a
  // string bin under the package's name, which for a key outside node_modules/ (a workspace or link target) is the
  // key's last segment: the raw keys below are not reserved names, but npm ci links sh, gh, git, npm and node.
  it.each([
    ["node_modules/dep-a", { version: "1.0.0", bin: { "x/sh": "cli.js" } }, "sh"],
    ["node_modules/dep-b", { version: "1.0.0", bin: { "a:gh": "cli.js" } }, "gh"],
    ["node_modules/dep-c", { version: "1.0.0", bin: { "y\\git": "cli.js" } }, "git"],
    ["node_modules/dep-d", { version: "1.0.0", bin: { "./npm": "cli.js" } }, "npm"],
    ["node_modules/dep-e", { version: "1.0.0", bin: ["bin/node"] }, "node"],
    ["w/sh", { version: "1.0.0", bin: "cli.js" }, "sh"],
  ])("refuses %s whose bin npm links under a reserved name after normalizing it", (key, entry, name) => {
    const root = copy();
    withPackages(root, "package-lock.json", { [key]: entry });
    const result = policy(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain(`package-lock.json: ${JSON.stringify(key)} declares a bin named ${JSON.stringify(name)}`);
  });

  // Run through `npm run check:policy`, the check would itself be started by a planted sh (or node) from
  // node_modules/.bin, which exits 0: CI must run it with the runner's node.
  it.each([
    ["through npm run", "run: node scripts/check-policy.mjs", "run: npm run check:policy"],
    ["inside a longer command", "run: node scripts/check-policy.mjs", "run: npx node scripts/check-policy.mjs"],
    ["removed", "run: node scripts/check-policy.mjs", "run: echo skipped"],
  ])("refuses a ci.yml that runs the policy check %s", (_label, from, to) => {
    const root = copy();
    const ci = join(root, ".github/workflows/ci.yml");
    const text = readFileSync(ci, "utf8");
    expect(text).toContain(from);
    writeFileSync(ci, text.replaceAll(from, to));
    const result = policy(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('.github/workflows/ci.yml must run the policy check as its own step "run: node scripts/check-policy.mjs"');
  });

  // A planted bin that has already run (npm ci runs install scripts with the first sh on npm's PATH, npm run
  // starts every script with it) can delete itself and its lockfile entry, so a later check passes: the check
  // must run before the install, the install must not run scripts, and the check must run again before any
  // other step (round 2: the policy step ran after npm ci, lint, typecheck and tests).
  const FIRST_CHECKS =
    "      - name: Policy integrity\n        run: node scripts/check-policy.mjs\n\n" +
    "      - name: Install\n        run: npm ci --ignore-scripts\n\n" +
    "      - name: Policy integrity (installed node_modules/.bin)\n        run: node scripts/check-policy.mjs\n\n";
  const SECOND_CHECK = "      - name: Policy integrity (installed node_modules/.bin)\n        run: node scripts/check-policy.mjs\n\n";
  const TESTS_STEP = "      - name: Unit and integration tests\n        run: npm test\n\n";
  const ORDER = ".github/workflows/ci.yml: ";
  const ORDER_REASON = "because a dependency bin that has run in an earlier step can hide itself";
  // The setup actions at the versions ci.yml takes them, read from it: Dependabot raises them in ci.yml alone, so a
  // version written in this file would fail the required check on its PR.
  const ciAction = (action: string): string => {
    const uses = new RegExp(`uses: (${action}@v\\d+(?:\\.\\d+){0,2})[ \\t]*\\r?\\n`).exec(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8"))?.[1];
    if (uses === undefined) throw new Error(`ci.yml does not take ${action} at a version tag`);
    return uses;
  };
  const CHECKOUT = ciAction("actions/checkout");
  const SETUP_NODE = ciAction("actions/setup-node");
  const editCi = (edit: (text: string) => string): { status: number | null; output: string } => {
    const root = copy();
    const ci = join(root, ".github/workflows/ci.yml");
    const text = readFileSync(ci, "utf8");
    const edited = edit(text);
    expect(edited).not.toBe(text);
    writeFileSync(ci, edited);
    return policy(root);
  };

  it("keeps this repository's ci.yml order: check, npm ci --ignore-scripts, check, then the rest", () => {
    const text = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(text).toContain(FIRST_CHECKS);
    expect(text.indexOf(FIRST_CHECKS)).toBeLessThan(text.search(/run: npm (?:run|test)\b/));
    // The first check runs before npm ci: it can load node: built-ins only.
    const source = readFileSync(join(ROOT, "scripts/check-policy.mjs"), "utf8");
    const specifiers = [...source.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']/gm)].map((m) => m[1] ?? m[2]);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) expect(specifier).toMatch(/^node:/);
    expect(source).not.toMatch(/\brequire\s*\(/);
    // The yaml package that also parses ci.yml (GF-0050) is loaded only in a child process, and only when installed.
    expect(source).toContain('spawnSync(process.execPath, ["--input-type=module", "--eval", PARSE_YAML, "--", pathToFileURL(entry).href]');
  });

  it.each<[string, (text: string) => string, string]>([
    [
      "after npm ci, lint, typecheck and tests (round 2's layout)",
      (t) => t.replace(FIRST_CHECKS, "      - name: Install\n        run: npm ci\n\n").replace(TESTS_STEP, `${TESTS_STEP}      - name: Policy integrity\n        run: node scripts/check-policy.mjs\n\n`),
      "the first step after actions/checkout and actions/setup-node is not",
    ],
    ["with an install that runs install scripts", (t) => t.replace("run: npm ci --ignore-scripts", "run: npm ci"), "the step after the first policy check is not the install"],
    ["with npm install in place of npm ci --ignore-scripts", (t) => t.replace("run: npm ci --ignore-scripts", "run: npm install --ignore-scripts"), "the step after the first policy check is not the install"],
    ["with the install's flag switched off", (t) => t.replace("run: npm ci --ignore-scripts", "run: npm ci --ignore-scripts --ignore-scripts=false"), "the step after the first policy check is not the install"],
    ["without the check after the install", (t) => t.replace(SECOND_CHECK, ""), "the step after the install is not the second"],
    [
      "with npm rebuild between the install and the second check",
      (t) => t.replace(SECOND_CHECK, `      - name: Rebuild esbuild\n        run: npm rebuild esbuild\n\n${SECOND_CHECK}`),
      "the step after the install is not the second",
    ],
    [
      "with an npm run step before the first check",
      (t) => t.replace(FIRST_CHECKS, `      - name: Lint\n        run: npm run lint\n\n${FIRST_CHECKS}`),
      "the first step after actions/checkout and actions/setup-node is not",
    ],
    [
      "with another action before the first check",
      (t) => t.replace(FIRST_CHECKS, `      - uses: some/setup-action@v1\n\n${FIRST_CHECKS}`),
      "the first step after actions/checkout and actions/setup-node is not",
    ],
    [
      "with the first check skipped by a condition",
      (t) => t.replace("      - name: Policy integrity\n        run:", "      - name: Policy integrity\n        if: false\n        run:"),
      "the first step after actions/checkout and actions/setup-node is not",
    ],
    [
      "with the second check allowed to fail",
      (t) => t.replace(SECOND_CHECK, SECOND_CHECK.replace("        run:", "        continue-on-error: true\n        run:")),
      "the step after the install is not the second",
    ],
    [
      "with a block-scalar run that also runs npm",
      (t) => t.replace("      - name: Policy integrity\n        run: node scripts/check-policy.mjs", "      - name: Policy integrity\n        run: |\n          npm run lint\n          node scripts/check-policy.mjs"),
      "the first step after actions/checkout and actions/setup-node is not",
    ],
    ["with a defaults block that moves the run steps", (t) => t.replace("jobs:\n", "defaults:\n  run:\n    working-directory: elsewhere\n\njobs:\n"), "sets defaults at line "],
    ["with NODE_OPTIONS set for the job", (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-latest\n    env:\n      NODE_OPTIONS: --import ./x.mjs\n"), "sets NODE_OPTIONS at line "],
    // Round-3 probe: a flow mapping or a quoted key got past a line-start match of the names.
    ["with NODE_OPTIONS in a workflow-level flow mapping", (t) => t.replace("jobs:\n", 'env: { NODE_OPTIONS: "--require ./x.cjs" }\n\njobs:\n'), "sets NODE_OPTIONS at line "],
    ["with NODE_OPTIONS as a quoted key", (t) => t.replace("jobs:\n", 'env:\n  "NODE_OPTIONS": "--require ./x.cjs"\n\njobs:\n'), "sets NODE_OPTIONS at line "],
    ["with PATH set for the job", (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-latest\n    env:\n      PATH: ./bin:/usr/bin:/bin\n"), "sets PATH at line "],
    // Spellings no name match sees (an escaped key) fail closed: only allowed plain keys at both levels.
    ["with an escaped NODE_OPTIONS key in workflow env", (t) => t.replace("jobs:\n", 'env:\n  "NODE\\u005fOPTIONS": "--require ./x.cjs"\n\njobs:\n'), "the workflow sets env at line "],
    ["with a quoted env key at the workflow level", (t) => t.replace("jobs:\n", '"env":\n  X: "1"\n\njobs:\n'), "the workflow has a line that is not a plain key in block layout at line "],
    ["with a job-level env", (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-latest\n    env:\n      X: '1'\n"), "the verify job sets env at line "],
    ["with the job run in a container", (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-latest\n    container: node:22\n"), "the verify job sets container at line "],
    ["with a job-level condition", (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-latest\n    if: false\n"), "the verify job sets if at line "],
    ["with a flow-mapped job key", (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-latest\n    { env: { X: '1' } }\n"), "the verify job has a line that is not a plain key in block layout at line "],
    ["with a repeated job key", (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-latest\n    runs-on: self-hosted\n"), "the verify job repeats runs-on at line "],
    ["with the verify job renamed", (t) => t.replace("\n  verify:\n", "\n  build:\n"), "no jobs → verify → steps sequence (block layout) was found"],
  ])("refuses a ci.yml that runs the policy check %s", (_label, edit, problem) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    expect(result.output).toContain(ORDER + problem);
    expect(result.output).toContain(ORDER_REASON);
  });

  it("reads the steps sequence at the indentation of steps: too (still the same order, accepted)", () => {
    const result = editCi((t) => {
      // Only the verify job's steps (the first steps: in the file); the jobs after it keep their layout.
      const at = t.indexOf("    steps:\n") + "    steps:\n".length;
      const jobEnd = t.indexOf("\n  ledger-evidence:\n", at);
      expect(jobEnd).toBeGreaterThan(at);
      return `${t.slice(0, at)}${t.slice(at, jobEnd).replace(/^ {2}(?=\s)/gm, "")}${t.slice(jobEnd)}`;
    });
    expect(result).toMatchObject({ status: 0 });
  });

  // GF-0050: the policy step was found by a text regex, so a line that does not run in the required job (a skipped,
  // allowed-to-fail, redirected or re-shelled step, a line inside another step's string, a step in a job that never
  // runs) still passed. ci.yml is now also parsed by the yaml package: the job branch protection requires must run
  // `node scripts/check-policy.mjs` as a step with only a name, before the install and any npm run, and neither the
  // step, the job nor the workflow may carry a key that skips, redirects or changes it.
  const POLICY_STEP = "      - name: Policy integrity\n        run: node scripts/check-policy.mjs\n";
  const PARSED = '.github/workflows/ci.yml must run the policy check as its own step "run: node scripts/check-policy.mjs" in job verify';
  const AS_PARSED = "as parsed by the yaml package, ";
  const FIRST = `${AS_PARSED}the first step after actions/checkout and actions/setup-node is not run: node scripts/check-policy.mjs with only a name`;
  const withStepKey = (key: string) => (t: string) => t.replace(POLICY_STEP, `      - name: Policy integrity\n${key}        run: node scripts/check-policy.mjs\n`);
  it.each<[string, (text: string) => string, string]>([
    ["skipped by if: false", withStepKey("        if: false\n"), FIRST],
    ["allowed to fail", withStepKey("        continue-on-error: true\n"), FIRST],
    ["through a shell that does not run it", withStepKey("        shell: cat {0}\n"), FIRST],
    ["with a PATH that puts node_modules/.bin first", withStepKey("        env:\n          PATH: node_modules/.bin:/usr/bin\n"), FIRST],
    ["with NODE_OPTIONS that load other code", withStepKey("        env:\n          NODE_OPTIONS: --import ./x.js\n"), FIRST],
    ["in another working directory", withStepKey("        working-directory: examples\n"), FIRST],
    ["as a flow-style step with a condition", (t) => t.replace(POLICY_STEP, "      - { name: Policy integrity, if: false, run: node scripts/check-policy.mjs }\n"), FIRST],
    [
      "only as text inside another step's block scalar",
      (t) => t.replace(POLICY_STEP, "      - name: Notes\n        env:\n          NOTE: |\n            run: node scripts/check-policy.mjs\n        run: echo ok\n"),
      FIRST,
    ],
    [
      "only in a job that never runs",
      (t) => `${t.replace(POLICY_STEP, "")}\n  disabled:\n    if: \${{ false }}\n    runs-on: ubuntu-latest\n    steps:\n      - run: node scripts/check-policy.mjs\n`,
      FIRST,
    ],
    ["with the second check skipped", (t) => t.replace(SECOND_CHECK, SECOND_CHECK.replace("        run:", "        if: false\n        run:")), `${AS_PARSED}the step after the install is not the second run: node scripts/check-policy.mjs with only a name`],
    ["in a job that runs only on workflow_dispatch", (t) => t.replace("    runs-on: ubuntu-latest\n", "    if: github.event_name == 'workflow_dispatch'\n    runs-on: ubuntu-latest\n"), `${AS_PARSED}job verify sets if, which is not one of`],
    ["under a workflow-level NODE_OPTIONS", (t) => t.replace("jobs:\n", "env:\n  NODE_OPTIONS: --import ./x.js\n\njobs:\n"), `${AS_PARSED}the workflow sets env, which is not one of`],
    // Round-3's line reader accepted these four.
    ["in a job that no longer reports the required check", (t) => t.replace(`    name: ${VERIFY_CHECK}\n`, "    name: Verify\n"), `${AS_PARSED}job verify is named "Verify", not ${JSON.stringify(VERIFY_CHECK)}`],
    [
      "while another job reports the required check too",
      (t) => `${t}\n  other:\n    name: ${VERIFY_CHECK}\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n`,
      `${AS_PARSED}job other reports the required check ${JSON.stringify(VERIFY_CHECK)} too`,
    ],
    // Round-1 verification of GF-0050: only another job's literal name was compared.
    [
      "while another job's name is an expression GitHub evaluates to the required check",
      (t) => `${t}\n  decoy:\n    name: "${VERIFY_CHECK}\${{ '' }}"\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n`,
      `${AS_PARSED}job decoy has a name with an expression`,
    ],
    [
      "while another job reports the required check in other letter case",
      (t) => `${t}\n  other:\n    name: " ${VERIFY_CHECK.toUpperCase()}"\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n`,
      `${AS_PARSED}job other reports the required check ${JSON.stringify(VERIFY_CHECK)} too`,
    ],
    [
      "while a matrix job reports it as its name and matrix values",
      (t) => `${t}\n  other:\n    name: Verify\n    strategy:\n      matrix:\n        what: ["lint, types, tests, policy, build"]\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n`,
      `${AS_PARSED}job other has a strategy, so it reports "Verify (…)" with its matrix values`,
    ],
    [
      "while an unnamed matrix job reports it as its id and matrix values",
      (t) => `${t}\n  Verify:\n    strategy:\n      matrix:\n        what: ["lint, types, tests, policy, build"]\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n`,
      `${AS_PARSED}job Verify has a strategy, so it reports "Verify (…)" with its matrix values`,
    ],
    [
      "with a write-all token for the workflow",
      (t) => t.replace("permissions:\n  contents: read\n", "permissions: write-all\n"),
      `${AS_PARSED}the workflow sets permissions "write-all", not a mapping with at most contents: read`,
    ],
    [
      "with a write scope added at the workflow level",
      (t) => t.replace("permissions:\n  contents: read\n", "permissions:\n  contents: read\n  pull-requests: write\n"),
      `${AS_PARSED}the workflow sets permissions pull-requests: "write"; only contents: read (and none for other scopes) is allowed`,
    ],
    [
      "with contents: write for the verify job",
      (t) => t.replace("    timeout-minutes: 15\n", "    timeout-minutes: 15\n    permissions:\n      contents: write\n"),
      `${AS_PARSED}job verify sets permissions contents: "write"; only contents: read (and none for other scopes) is allowed`,
    ],
    [
      "in a workflow that uses aliases",
      (t) => t.replace("    runs-on: ubuntu-latest\n", "    runs-on: &r ubuntu-latest\n").replace("    timeout-minutes: 15\n", "    timeout-minutes: 15\n    permissions: *r\n"),
      ".github/workflows/ci.yml: the policy step cannot be checked: it does not parse cleanly as one YAML 1.2 document",
    ],
    [
      "but runs check:ledger only in a comment",
      (t) => t.replace("        run: npm run check:ledger\n", "        # check:ledger disabled\n        run: echo skipped\n"),
      '.github/workflows/ci.yml must run npm run check:ledger as its own step "run: npm run check:ledger" in job ledger-evidence ("Graphify ledger evidence")',
    ],
    [
      "without the workflow's permissions block (NX-AUD-098)",
      (t) => t.replace("permissions:\n  contents: read\n", ""),
      `${AS_PARSED}the workflow sets no permissions, so its jobs get the repository's default token`,
    ],
    [
      "with permissions only on the verify job (NX-AUD-098)",
      (t) => t.replace("permissions:\n  contents: read\n", "").replace("    timeout-minutes: 15\n", "    timeout-minutes: 15\n    permissions:\n      contents: read\n"),
      `${AS_PARSED}the workflow sets no permissions, so its jobs get the repository's default token`,
    ],
    ["without the pull_request trigger (NX-AUD-098)", (t) => t.replace("  pull_request:\n", ""), `${AS_PARSED}the workflow does not run on pull_request`],
    ["with pull_request_target in place of pull_request (NX-AUD-098)", (t) => t.replace("  pull_request:\n", "  pull_request_target:\n"), `${AS_PARSED}the workflow runs on pull_request_target`],
    ["with pull_request_target beside pull_request (NX-AUD-098)", (t) => t.replace("  pull_request:\n", "  pull_request:\n  pull_request_target:\n"), `${AS_PARSED}the workflow runs on pull_request_target`],
    [
      "on a list of events with pull_request_target (NX-AUD-098)",
      (t) => t.replace(/^on:\n(?: {2}.*\n)+/m, "on: [push, pull_request, pull_request_target]\n"),
      `${AS_PARSED}the workflow runs on pull_request_target`,
    ],
    ["on pull_request only when one is closed (NX-AUD-098)", (t) => t.replace("  pull_request:\n", "  pull_request:\n    types: [closed]\n"), `${AS_PARSED}the workflow filters pull_request`],
    ["on pull_request except for some paths (NX-AUD-098)", (t) => t.replace("  pull_request:\n", "  pull_request:\n    paths-ignore: [\"scripts/**\"]\n"), `${AS_PARSED}the workflow filters pull_request`],
    ["on push alone (NX-AUD-098)", (t) => t.replace(/^on:\n(?: {2}.*\n)+/m, "on: push\n"), `${AS_PARSED}the workflow does not run on pull_request`],
  ])("refuses, as parsed, a ci.yml that runs the policy check %s", (_label, edit, problem) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    expect(result.output).toContain(problem);
    if (problem.startsWith(AS_PARSED)) expect(result.output).toContain(`${PARSED} (${JSON.stringify(VERIFY_CHECK)}, the check branch protection requires)`);
  });

  it("accepts a ci.yml that names its events as a list, pull_request included (NX-AUD-098)", () => {
    const result = editCi((t) => t.replace(/^on:\n(?: {2}.*\n)+/m, "on: [push, pull_request]\n"));
    expect(result, result.output).toMatchObject({ status: 0 });
  });

  // Part I finding 004: the required Verify check stayed green with the lint, typecheck, test and build steps
  // removed from ci.yml, or with their package.json scripts replaced (an echo, --passWithNoTests, a verify without
  // npm test). check:policy now requires each step (only a name and its exact run) and pins each script body.
  // [label, step, its place in the block after the second policy check]
  const VERIFY_STEPS: Array<[string, string, number]> = [
    ["lint", "      - name: Lint\n        run: npm run lint\n", 1],
    ["typecheck", "      - name: Typecheck\n        run: npm run typecheck\n", 2],
    ["tests", "      - name: Unit and integration tests\n        run: npm test\n", 3],
    ["build", "      - name: Build\n        run: npm run build\n", 4],
  ];
  const runOf = (step: string): string => /run: (.*)\n$/.exec(step)![1]!;
  const BLOCK = `.github/workflows/ci.yml must run "run: npm run lint", "run: npm run typecheck", "run: npm test", "run: npm run build", "run: npm run check:ledger -- --since origin/main" in job verify (${JSON.stringify(VERIFY_CHECK)}, the check branch protection requires) right after the second policy check, in that order, with no other step before or between them`;
  const blockAt = (n: number, run: string): string => `${AS_PARSED}step ${n} of the block after the second policy check is not run: ${run} with only a name: found`;
  const withKey = (step: string, key: string) => (t: string) => t.replace(step, step.replace("        run:", `${key}        run:`));
  it.each(VERIFY_STEPS.flatMap(([label, step, n]): Array<[string, (text: string) => string, string, number]> => [
    [`without its ${label} step`, (t) => t.replace(step, ""), step, n],
    [`with its ${label} step skipped by if: false`, withKey(step, "        if: false\n"), step, n],
    [`with its ${label} step under an expression condition`, withKey(step, "        if: ${{ github.event_name == 'workflow_dispatch' }}\n"), step, n],
    [`with its ${label} step allowed to fail`, withKey(step, "        continue-on-error: true\n"), step, n],
    [`with its ${label} step run in another directory`, withKey(step, "        working-directory: examples\n"), step, n],
    [`with its ${label} step's command changed`, (t) => t.replace(step, step.replace(/run: (.*)\n$/, "run: $1 || true\n")), step, n],
  ]))("refuses a ci.yml %s (Part I finding 004)", (_label, edit, step, n) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    // One message for the one fault, not a second one for the same step.
    expect(result.output.split(BLOCK)).toHaveLength(2);
    expect(result.output).toContain(blockAt(n, runOf(step)));
    expect(result.output).not.toContain(`must run ${runOf(step)} as its own step`);
  });

  // Review of P19: with the steps only required somewhere in the job, a step before Lint (which may itself carry
  // if or continue-on-error) could undo them after the policy check had passed: `npm pkg set scripts.test=...`,
  // `rm -rf tests`, or npm_config_script_shell=/bin/true written to $GITHUB_ENV. Now lint, typecheck, test,
  // build and the ledger transition check (P25) must follow the second policy check as one block, in that order.
  const LEDGER_STEP = "      - name: Graphify ledger evidence (NEXORA-OP-1 §11)\n        run: npm run check:ledger\n";
  const SINCE = "npm run check:ledger -- --since origin/main";
  const SINCE_STEP = `      - name: Graphify ledger transitions (NEXORA-OP-1 §11)\n        run: ${SINCE}\n`;

  it("accepts the Verify steps with another name or a skipped copy after the block, and refuses only the one step changed", () => {
    const [, lint] = VERIFY_STEPS[0]!;
    const renamed = editCi((t) => t.replace("name: Lint\n", "name: Lint again\n"));
    expect(renamed, renamed.output).toMatchObject({ status: 0 });
    // A second, skipped copy of a step after the block does not hide that the first one runs.
    const doubled = editCi((t) => t.replace(SINCE_STEP, `${SINCE_STEP}${lint.replace("        run:", "        if: false\n        run:")}`));
    expect(doubled, doubled.output).toMatchObject({ status: 0 });
    const one = editCi((t) => t.replace(lint, ""));
    expect(one.status).toBe(1);
    expect(one.output).toContain(`${blockAt(1, "npm run lint")} step 6 (name, run: run "npm run typecheck")`);
    expect(one.output).not.toContain("step 2 of the block");
  });

  it.each<[string, (text: string) => string, number, string]>([
    ["the lint step moved after the build", (t) => t.replace(VERIFY_STEPS[0]![1], "").replace(VERIFY_STEPS[3]![1], `${VERIFY_STEPS[3]![1]}${VERIFY_STEPS[0]![1]}`), 1, "npm run lint"],
    ["the test and typecheck steps swapped", (t) => t.replace(VERIFY_STEPS[1]![1], "@@").replace(VERIFY_STEPS[2]![1], VERIFY_STEPS[1]![1]).replace("@@", VERIFY_STEPS[2]![1]), 2, "npm run typecheck"],
    ["the ledger evidence step between the tests and the build", (t) => t.replace(VERIFY_STEPS[3]![1], `${LEDGER_STEP}\n${VERIFY_STEPS[3]![1]}`), 4, "npm run build"],
    ["a skipped copy of the lint step between lint and typecheck", (t) => t.replace(VERIFY_STEPS[0]![1], `${VERIFY_STEPS[0]![1]}${VERIFY_STEPS[0]![1].replace("        run:", "        if: false\n        run:")}`), 2, "npm run typecheck"],
    ["a step before lint that rewrites the pinned scripts", (t) => t.replace(VERIFY_STEPS[0]![1], `      - name: Prepare\n        run: npm pkg set scripts.test='echo ok' scripts.lint='echo ok' scripts.typecheck='echo ok' scripts.build='echo ok'\n${VERIFY_STEPS[0]![1]}`), 1, "npm run lint"],
    ["a step before lint that sets npm's script-shell through $GITHUB_ENV", (t) => t.replace(VERIFY_STEPS[0]![1], `      - name: Prepare\n        run: echo npm_config_script_shell=/bin/true >> "$GITHUB_ENV"\n${VERIFY_STEPS[0]![1]}`), 1, "npm run lint"],
    ["a step before lint that deletes the tests and may fail", (t) => t.replace(VERIFY_STEPS[0]![1], `      - name: Prepare\n        if: always()\n        continue-on-error: true\n        run: rm -rf tests\n${VERIFY_STEPS[0]![1]}`), 1, "npm run lint"],
    ["a step between typecheck and the tests that rewrites the test script", (t) => t.replace(VERIFY_STEPS[2]![1], `      - name: Prepare\n        run: npm pkg set scripts.test='echo ok'\n${VERIFY_STEPS[2]![1]}`), 3, "npm test"],
    ["no ledger transition step", (t) => t.replace(SINCE_STEP, ""), 5, SINCE],
    ["the ledger transition step skipped", (t) => t.replace(SINCE_STEP, SINCE_STEP.replace("        run:", "        if: false\n        run:")), 5, SINCE],
    ["the ledger transition step comparing with the head itself", (t) => t.replace(SINCE_STEP, SINCE_STEP.replace("origin/main", "HEAD")), 5, SINCE],
  ])("refuses a ci.yml with %s (Part I finding 004, review of P19)", (_label, edit, n, run) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    expect(result.output).toContain(BLOCK);
    expect(result.output).toContain(blockAt(n, run));
  });

  const PINNED: Record<string, string> = {
    lint: "eslint .",
    typecheck: "tsc -p tsconfig.json --noEmit",
    test: "vitest run",
    "check:policy": "node scripts/check-policy.mjs",
    "check:ledger": "tsx src/quality/graphify-triage-cli.ts --check-evidence",
    build: "tsc -p tsconfig.build.json",
    verify: "npm run lint && npm run typecheck && npm test && npm run check:policy && npm run check:ledger && npm run build",
  };
  const editScripts = (edit: (scripts: Record<string, string>) => void): { status: number | null; output: string } => {
    const root = copy();
    const path = join(root, "package.json");
    const pkg = JSON.parse(readFileSync(path, "utf8")) as { scripts: Record<string, string> };
    const before = JSON.stringify(pkg.scripts);
    edit(pkg.scripts);
    expect(JSON.stringify(pkg.scripts)).not.toBe(before);
    writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
    return policy(root);
  };
  const pinProblem = (name: string, found: string | null): string =>
    `package.json: "${name}" must be exactly ${JSON.stringify(PINNED[name])}, found ${JSON.stringify(found)}`;

  it("pins this repository's Verify scripts to the bodies check:policy expects", () => {
    const scripts = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
    for (const [name, body] of Object.entries(PINNED)) expect(scripts[name], name).toBe(body);
    for (const name of Object.keys(PINNED)) {
      expect(scripts).not.toHaveProperty(`pre${name}`);
      expect(scripts).not.toHaveProperty(`post${name}`);
    }
  });

  it.each<[string, (scripts: Record<string, string>) => void, string, string | null]>([
    ["an echo test script", (s) => void (s.test = "echo ok"), "test", "echo ok"],
    ["vitest run --passWithNoTests", (s) => void (s.test = "vitest run --passWithNoTests"), "test", "vitest run --passWithNoTests"],
    ["an echo lint script", (s) => void (s.lint = "echo eslint ."), "lint", "echo eslint ."],
    ["a lint script that cannot fail", (s) => void (s.lint = "eslint . || true"), "lint", "eslint . || true"],
    ["a typecheck that checks another project", (s) => void (s.typecheck = "tsc -p tsconfig.build.json --noEmit"), "typecheck", "tsc -p tsconfig.build.json --noEmit"],
    ["a build script removed", (s) => void delete s.build, "build", null],
    ["a check:policy that checks nothing", (s) => void (s["check:policy"] = "node -e 0"), "check:policy", "node -e 0"],
    ["a check:ledger without --check-evidence", (s) => void (s["check:ledger"] = "tsx src/quality/graphify-triage-cli.ts"), "check:ledger", "tsx src/quality/graphify-triage-cli.ts"],
    [
      "a verify that drops npm test",
      (s) => void (s.verify = PINNED.verify!.replace(" && npm test", "")),
      "verify",
      PINNED.verify!.replace(" && npm test", ""),
    ],
    [
      "a verify that runs its steps so a failure is ignored",
      (s) => void (s.verify = PINNED.verify!.replaceAll(" && ", " ; ")),
      "verify",
      PINNED.verify!.replaceAll(" && ", " ; "),
    ],
  ])("refuses package.json with %s (Part I finding 004)", (_label, edit, name, found) => {
    const result = editScripts(edit);
    expect(result.status).toBe(1);
    expect(result.output).toContain(pinProblem(name, found));
  });

  it.each(["pretest", "posttest", "prelint", "prebuild", "postverify", "precheck:ledger"])("refuses package.json with a %s script (Part I finding 004)", (hook) => {
    const result = editScripts((s) => void (s[hook] = "node -e 0"));
    expect(result.status).toBe(1);
    expect(result.output).toContain(`package.json: "${hook}" must not exist: npm runs it around`);
  });

  it("accepts other package.json scripts added or changed beside the pinned ones", () => {
    const result = editScripts((s) => {
      s["test:watch"] = "vitest --reporter dot";
      s["lint:fix"] = "eslint . --fix";
    });
    expect(result, result.output).toMatchObject({ status: 0 });
  });

  // Review of P19: the pinned scripts take their behaviour from files beside package.json. A project .npmrc with
  // script-shell=/bin/true makes npm start every script with /bin/true (exit 0); passWithNoTests with an include
  // that matches nothing, global ESLint ignores or a narrower tsconfig include are a weakened script in config form;
  // and ESLint 10 looks a config up from each linted file's directory. check:policy refuses each.
  const editFiles = (files: Record<string, string>): { status: number | null; output: string } => {
    const root = copy();
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    return policy(root);
  };
  const real = (file: string): string => readFileSync(join(ROOT, file), "utf8");
  const pinnedConfig = (file: string): string => `${file} must be exactly the text pinned in scripts/check-policy.mjs (PINNED_CONFIGS)`;
  it.each<[string, () => Record<string, string>, string]>([
    ["a .npmrc that sets script-shell=/bin/true", () => ({ ".npmrc": "script-shell=/bin/true\n" }), ".npmrc must not exist at the root"],
    ["a .npmrc that sets node-options", () => ({ ".npmrc": "node-options=--require ./scripts/x.cjs\n" }), ".npmrc must not exist at the root"],
    ["an empty .npmrc", () => ({ ".npmrc": "" }), ".npmrc must not exist at the root"],
    [
      "a vitest.config.ts that passes with no tests and includes nothing",
      () => ({ "vitest.config.ts": real("vitest.config.ts").replace('include: ["tests/**/*.test.ts"],', 'include: ["nothing/**/*.test.ts"],\n    passWithNoTests: true,') }),
      pinnedConfig("vitest.config.ts"),
    ],
    [
      "an eslint.config.js that ignores every file",
      () => ({ "eslint.config.js": real("eslint.config.js").replace('{ ignores: ["dist/**"', '{ ignores: ["**/*", "dist/**"') }),
      pinnedConfig("eslint.config.js"),
    ],
    ["a tsconfig.json that leaves out the tests", () => ({ "tsconfig.json": real("tsconfig.json").replace('"include": ["src", "tests", "vitest.config.ts"]', '"include": ["src"]') }), pinnedConfig("tsconfig.json")],
    ["a tsconfig.json with noCheck", () => ({ "tsconfig.json": real("tsconfig.json").replace('"strict": true,', '"strict": true,\n    "noCheck": true,') }), pinnedConfig("tsconfig.json")],
    ["a tsconfig.build.json that builds nothing", () => ({ "tsconfig.build.json": real("tsconfig.build.json").replace('"include": ["src"]', '"include": []') }), pinnedConfig("tsconfig.build.json")],
    ["an ESLint config in a subdirectory", () => ({ "src/eslint.config.js": 'export default [{ ignores: ["**/*"] }];\n' }), "src/eslint.config.js must not exist: ESLint would read it"],
    ["another ESLint config at the root", () => ({ "eslint.config.mjs": 'export default [{ ignores: ["**/*"] }];\n' }), "eslint.config.mjs must not exist: ESLint would read it"],
    ["a vite.config.ts at the root", () => ({ "vite.config.ts": "export default { test: { passWithNoTests: true } };\n" }), "vite.config.ts must not exist: only the pinned vitest.config.ts may configure vitest"],
    ["a vitest.config.mts at the root", () => ({ "vitest.config.mts": "export default { test: { passWithNoTests: true } };\n" }), "vitest.config.mts must not exist: only the pinned vitest.config.ts may configure vitest"],
  ])("refuses %s (Part I finding 004, review of P19)", (_label, files, problem) => {
    const edited = files();
    for (const [file, text] of Object.entries(edited)) if (existsSync(join(ROOT, file))) expect(text, file).not.toBe(real(file));
    const result = editFiles(edited);
    expect(result.status).toBe(1);
    expect(result.output).toContain(problem);
  });

  // Package self-reference: with "exports", a package's own files import it by its "name" before node_modules, so a
  // package named after a tool would hand a pinned config (unchanged) a file of the repository in place of the tool.
  const withPackageFields = (fields: Record<string, unknown>): { status: number | null; output: string } =>
    editFiles({ "package.json": `${JSON.stringify({ ...(JSON.parse(real("package.json")) as Record<string, unknown>), ...fields }, null, 2)}\n` });
  it.each<[string, unknown]>([
    ["typescript-eslint", "./src/testing/lint.js"],
    ["@eslint/js", "./src/testing/lint.js"],
    ["vitest", { "./config": "./src/testing/config.js" }],
  ])("refuses package.json named %s with exports, which a pinned config would import instead of the tool (Part I finding 004)", (name, exports) => {
    const result = withPackageFields({ name, exports });
    expect(result.status).toBe(1);
    expect(result.output).toContain(`package.json: "name" must be exactly "nexora-production-engine", found ${JSON.stringify(name)}`);
  });

  it("accepts package.json with exports under its own name, which no pinned config imports", () => {
    const result = withPackageFields({ exports: "./dist/index.js" });
    expect(result, result.output).toMatchObject({ status: 0 });
  });

  it("refuses a pinned config file removed, and accepts the same text with CRLF line endings", () => {
    const root = copy();
    rmSync(join(root, "vitest.config.ts"));
    const removed = policy(root);
    expect(removed.status).toBe(1);
    expect(removed.output).toContain("missing vitest.config.ts: the required Verify check's tools read it");
    const crlf = editFiles({ "tsconfig.json": real("tsconfig.json").replace(/\n/g, "\r\n") });
    expect(crlf, crlf.output).toMatchObject({ status: 0 });
  });

  // Round-5 review (GF-0050's "redirect"): actions/checkout's `with: ref:` or `repository:` made both policy steps,
  // and every later step, run on another tree while the job still reported the required check for the PR's head;
  // and a commit SHA in `uses` may name a commit that exists only in a fork of the action. Both readings now allow
  // the setup actions only at a version tag and only with the inputs SETUP_ACTIONS lists.
  const FETCH_DEPTH = "          fetch-depth: 0\n";
  // The verify job's actions/checkout inputs as ci.yml writes them (fetch-depth, then persist-credentials: false).
  const PERSIST = "          persist-credentials: false\n";
  const CHECKOUT_WITH =
    "        with:\n          # Full history: the ledger step below needs origin/main and the merge base with it.\n" +
    FETCH_DEPTH +
    "          # The job token is not left in .git/config for the later steps, which run dependency code; nothing here\n" +
    "          # pushes or fetches after the checkout (check:policy allows this input only as false, both readings).\n" +
    "          persist-credentials: false\n";
  const NODE_VERSION = "          node-version-file: .nvmrc\n";
  const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  it.each<[string, (text: string) => string, string, string]>([
    ["checks out another ref", (t) => t.replace(FETCH_DEPTH, `${FETCH_DEPTH}          ref: main\n`), "sets with: ref, which is not one of fetch-depth, persist-credentials", "sets with: ref, which is not one of fetch-depth, persist-credentials"],
    ["checks out another repository", (t) => t.replace(FETCH_DEPTH, `${FETCH_DEPTH}          repository: evil/repo\n`), "sets with: repository, which is not one of fetch-depth, persist-credentials", "sets with: repository, which is not one of fetch-depth, persist-credentials"],
    ["checks out into another path", (t) => t.replace(FETCH_DEPTH, `          path: elsewhere\n${FETCH_DEPTH}`), "sets with: path, which is not one of fetch-depth, persist-credentials", "sets with: path, which is not one of fetch-depth, persist-credentials"],
    [
      "sets up node with another input",
      (t) => t.replace(NODE_VERSION, `${NODE_VERSION}          registry-url: https://registry.example.com\n`),
      "sets with: registry-url, which is not one of node-version-file, node-version, cache",
      "sets with: registry-url, which is not one of node-version-file, node-version, cache",
    ],
    [
      "passes its inputs as a flow mapping",
      (t) => t.replace(CHECKOUT_WITH, "        with: { fetch-depth: 0, ref: main }\n"),
      'has a with that is not one plain input per line in block layout (at "{ fetch-depth: 0, ref: main }")',
      "sets with: ref, which is not one of fetch-depth, persist-credentials",
    ],
    [
      "takes the action at a commit SHA",
      (t) => t.replace(`uses: ${CHECKOUT}`, `uses: actions/checkout@${"a".repeat(40)}`),
      "does not take actions/checkout at a version tag vN, vN.N or vN.N.N",
      "does not take actions/checkout at a version tag vN, vN.N or vN.N.N",
    ],
    // Part I finding 009: persist-credentials is allowed, but only as false; every other checkout input stays refused.
    [
      "keeps the job token in .git/config (persist-credentials: true)",
      (t) => t.replace(PERSIST, "          persist-credentials: true\n"),
      'sets with: persist-credentials to "true"; only false is allowed',
      "sets with: persist-credentials to true; only false is allowed",
    ],
    [
      "sets persist-credentials by an expression",
      (t) => t.replace(PERSIST, "          persist-credentials: ${{ github.event_name != 'push' }}\n"),
      `sets with: persist-credentials to ${JSON.stringify("${{ github.event_name != 'push' }}")}; only false is allowed`,
      `sets with: persist-credentials to ${JSON.stringify("${{ github.event_name != 'push' }}")}; only false is allowed`,
    ],
    [
      "sets persist-credentials to a number",
      (t) => t.replace(PERSIST, "          persist-credentials: 0\n"),
      'sets with: persist-credentials to "0"; only false is allowed',
      "sets with: persist-credentials to 0; only false is allowed",
    ],
    [
      "passes a token beside persist-credentials: false",
      (t) => t.replace(PERSIST, `${PERSIST}          token: \${{ secrets.EXAMPLE_TOKEN }}\n`),
      "sets with: token, which is not one of fetch-depth, persist-credentials",
      "sets with: token, which is not one of fetch-depth, persist-credentials",
    ],
    [
      "passes an ssh-key beside persist-credentials: false",
      (t) => t.replace(PERSIST, `${PERSIST}          ssh-key: \${{ secrets.EXAMPLE_KEY }}\n`),
      "sets with: ssh-key, which is not one of fetch-depth, persist-credentials",
      "sets with: ssh-key, which is not one of fetch-depth, persist-credentials",
    ],
    [
      "gives setup-node persist-credentials: false, an input only checkout may get",
      (t) => t.replace(NODE_VERSION, `${NODE_VERSION}${PERSIST}`),
      "sets with: persist-credentials, which is not one of node-version-file, node-version, cache",
      "sets with: persist-credentials, which is not one of node-version-file, node-version, cache",
    ],
  ])("refuses, in both readings, a ci.yml whose setup step %s", (_label, edit, lineProblem, parsedProblem) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    expect(result.output).toMatch(new RegExp(`${escapeRe(ORDER)}the step at line \\d+ \\(uses "actions/[a-z-]+@[^"]+"\\) ${escapeRe(lineProblem)}`));
    expect(result.output).toMatch(new RegExp(`${escapeRe(AS_PARSED)}step \\d+ \\(uses "actions/[a-z-]+@[^"]+"\\) ${escapeRe(parsedProblem)}`));
  });

  it("accepts setup steps with only the inputs they need at a version tag", () => {
    const result = editCi((t) =>
      t
        .replace(CHECKOUT_WITH, `        with:\n${PERSIST}`)
        .replace(`uses: ${SETUP_NODE}`, "uses: actions/setup-node@v99.1.0")
        .replace(NODE_VERSION, "          node-version: 22\n"),
    );
    expect(result, result.output).toMatchObject({ status: 0 });
  });

  it("lets a Dependabot bump of the setup actions pass: check:policy accepts it and no test here writes their version", () => {
    const result = editCi((t) => t.replaceAll(CHECKOUT, "actions/checkout@v99").replaceAll(SETUP_NODE, "actions/setup-node@v99"));
    expect(result, result.output).toMatchObject({ status: 0 });
    const source = readFileSync(fileURLToPath(import.meta.url), "utf8");
    for (const uses of [CHECKOUT, SETUP_NODE]) expect(source).not.toMatch(new RegExp(`${escapeRe(uses)}(?![\\d.])`));
  });

  // Part I finding 009: a quoted "false" parses as the string "false" and YAML 1.2's False as the boolean false,
  // but the line reading (CI's first, pre-install check) accepts only the plain text false, so both are refused.
  it.each<[string, string, string]>([
    ["a quoted string", '"false"', JSON.stringify('"false"')],
    ["another spelling of the boolean", "False", '"False"'],
  ])("refuses persist-credentials as %s, which only the line reading refuses", (_label, value, seen) => {
    const result = editCi((t) => t.replace(PERSIST, `          persist-credentials: ${value}\n`));
    expect(result.status).toBe(1);
    expect(result.output).toMatch(new RegExp(`${escapeRe(ORDER)}the step at line \\d+ \\(uses "${escapeRe(CHECKOUT)}"\\) ${escapeRe(`sets with: persist-credentials to ${seen}; only false is allowed`)}`));
    expect(result.output).not.toContain(`${AS_PARSED}step 1`);
  });

  it("accepts persist-credentials: false alone or with trailing blanks", () => {
    for (const persist of [PERSIST, "          persist-credentials: false  \n"]) {
      const result = editCi((t) => t.replace(CHECKOUT_WITH, `        with:\n${persist}`));
      expect(result, result.output).toMatchObject({ status: 0 });
    }
  });

  // GF-0077: with the input left out, actions/checkout keeps the job token in .git/config (its default is true).
  it.each<[string, (text: string) => string]>([
    ["persist-credentials left out", (t) => t.replace(PERSIST, "")],
    ["no inputs at all", (t) => t.replace(CHECKOUT_WITH, "")],
  ])("refuses the verify job's checkout with %s, in both readings (GF-0077)", (_label, edit) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    const problem = "does not set with: persist-credentials, which defaults to true; it must be false";
    expect(result.output).toMatch(new RegExp(`${escapeRe(ORDER)}the step at line \\d+ \\(uses "${escapeRe(CHECKOUT)}"\\) ${escapeRe(problem)}`));
    expect(result.output).toContain(`${AS_PARSED}step 1 (uses "${CHECKOUT}") ${problem}`);
  });

  it("sets persist-credentials: false on every actions/checkout step of this repository's workflows", () => {
    const dir = join(ROOT, ".github/workflows");
    let checkouts = 0;
    for (const name of readdirSync(dir).filter((n) => /\.ya?ml$/i.test(n))) {
      const workflow = parseYaml(readFileSync(join(dir, name), "utf8")) as { jobs: Record<string, { steps?: { uses?: string; with?: Record<string, unknown> }[] }> };
      for (const job of Object.values(workflow.jobs)) {
        for (const step of job.steps ?? []) {
          if (!step.uses?.startsWith("actions/checkout@")) continue;
          checkouts++;
          expect(step.with?.["persist-credentials"], `${name}: ${step.uses}`).toBe(false);
        }
      }
    }
    expect(checkouts).toBeGreaterThanOrEqual(2);
  });

  // Part I finding 010: the verify job audits production dependencies only (tsx, a devDependency, runs the merge
  // gate), so ci.yml must also audit every dependency, in a job other than verify that nothing skips, excuses or
  // redirects: the job's keys, its permissions and every step before the audit are checked, so no earlier step
  // can write $GITHUB_ENV, an .npmrc or the lockfile, or check out another ref.
  const DEV_AUDIT_STEP = "      - name: Dependency audit (all dependencies, dev included)\n        run: npm audit --include=dev --audit-level=high\n";
  const DEV_AUDIT_JOB = "  dev-audit:\n    name: Dependency audit (all dependencies, dev included)\n    runs-on: ubuntu-latest\n";
  const DEV_AUDIT_STEPS = `${DEV_AUDIT_JOB}    timeout-minutes: 10\n    steps:\n`;
  const DEV_AUDIT_CHECKOUT = `      - uses: ${CHECKOUT}\n        with:\n          persist-credentials: false\n`;
  /** Applies `edit` to the dev-audit job only (the last job of ci.yml). */
  const inDevAudit = (t: string, edit: (job: string) => string): string => {
    const at = t.indexOf(DEV_AUDIT_JOB);
    expect(at).toBeGreaterThan(0);
    const job = t.slice(at);
    const edited = edit(job);
    expect(edited).not.toBe(job);
    return t.slice(0, at) + edited;
  };
  const beforeDevAudit = (step: string) => (t: string) => inDevAudit(t, (job) => job.replace(DEV_AUDIT_STEPS, `${DEV_AUDIT_STEPS}${step}`));
  const NO_DEV_AUDIT = `${ORDER}as parsed by the yaml package, no job other than verify runs the dependency audit that includes devDependencies as a step "run: npm audit --include=dev --audit-level=high"`;
  it("keeps this repository's dev-inclusive audit in its own job, apart from the production audit in verify", () => {
    const text = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(text).toContain(DEV_AUDIT_JOB);
    expect(text).toContain(DEV_AUDIT_STEP);
    expect(text.indexOf(DEV_AUDIT_JOB)).toBeLessThan(text.indexOf(DEV_AUDIT_STEP));
    expect(text).toContain("run: npm audit --omit=dev --audit-level=high\n");
  });

  it.each<[string, (text: string) => string]>([
    ["has no dev-inclusive audit step", (t) => t.replace(DEV_AUDIT_STEP, "      - name: Dependency audit (all dependencies, dev included)\n        run: echo skipped\n")],
    ["audits production dependencies only there too", (t) => t.replace(DEV_AUDIT_STEP, DEV_AUDIT_STEP.replace("--include=dev", "--omit=dev"))],
    ["audits only critical advisories", (t) => t.replace(DEV_AUDIT_STEP, DEV_AUDIT_STEP.replace("--audit-level=high", "--audit-level=critical"))],
    ["lets the audit step fail", (t) => t.replace(DEV_AUDIT_STEP, `${DEV_AUDIT_STEP}        continue-on-error: true\n`)],
    ["skips the audit step", (t) => t.replace(DEV_AUDIT_STEP, DEV_AUDIT_STEP.replace("        run:", "        if: false\n        run:"))],
    ["lets the audit job fail", (t) => t.replace(DEV_AUDIT_JOB, `${DEV_AUDIT_JOB}    continue-on-error: true\n`)],
    ["skips the audit job", (t) => t.replace(DEV_AUDIT_JOB, `${DEV_AUDIT_JOB}    if: false\n`)],
    ["points the audit job at another registry", (t) => t.replace(DEV_AUDIT_JOB, `${DEV_AUDIT_JOB}    env:\n      npm_config_registry: https://registry.example.com/\n`)],
    ["runs it only in the verify job", (t) => `${t.slice(0, t.indexOf("\n  # Part I finding 010"))}\n`.replace(TESTS_STEP, `${TESTS_STEP}${DEV_AUDIT_STEP}\n`)],
    ["points the audit at another registry through $GITHUB_ENV in an earlier step", beforeDevAudit(`      - run: echo "npm_config_registry=https://registry.example.com/" >> "$GITHUB_ENV"\n\n`)],
    ["writes an .npmrc in an earlier step", beforeDevAudit(`      - run: echo "registry=https://registry.example.com/" > .npmrc\n\n`)],
    ["replaces the lockfile in an earlier step", (t) => inDevAudit(t, (job) => job.replace(DEV_AUDIT_STEP, `      - run: echo '{"lockfileVersion":3,"packages":{}}' > package-lock.json\n\n${DEV_AUDIT_STEP}`))],
    ["runs another action before the audit", beforeDevAudit("      - uses: example-org/prepare-audit@v1\n\n")],
    ["runs a step after the audit", (t) => `${t}\n      - run: echo done\n`],
    ["leaves the job token in the audit job's checkout (GF-0077)", (t) => inDevAudit(t, (job) => job.replace("        with:\n          persist-credentials: false\n", ""))],
    ["checks out another ref for the audit", (t) => inDevAudit(t, (job) => job.replace(DEV_AUDIT_CHECKOUT, `${DEV_AUDIT_CHECKOUT}          ref: main\n`))],
    ["checks out another repository for the audit", (t) => inDevAudit(t, (job) => job.replace(DEV_AUDIT_CHECKOUT, `${DEV_AUDIT_CHECKOUT}          repository: example-org/other\n`))],
    ["keeps the token in the audit job's checkout", (t) => inDevAudit(t, (job) => job.replace(DEV_AUDIT_CHECKOUT, DEV_AUDIT_CHECKOUT.replace("false", "true")))],
    ["takes the audit job's checkout at a commit", (t) => inDevAudit(t, (job) => job.replace(CHECKOUT, `actions/checkout@${"0".repeat(40)}`))],
    ["gives the audit job write-all", (t) => t.replace(DEV_AUDIT_JOB, `${DEV_AUDIT_JOB}    permissions: write-all\n`)],
    ["gives the audit job contents: write", (t) => t.replace(DEV_AUDIT_JOB, `${DEV_AUDIT_JOB}    permissions:\n      contents: write\n`)],
    ["has only setup steps in the audit job", (t) => inDevAudit(t, (job) => job.replace(DEV_AUDIT_STEP, ""))],
  ])("refuses, as parsed, a ci.yml that %s", (_label, edit) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    expect(result.output).toContain(NO_DEV_AUDIT);
  });

  it("accepts the dev-inclusive audit in a job with another id and name", () => {
    const result = editCi((t) => t.replace(DEV_AUDIT_JOB, "  audit-all:\n    name: Audit\n    runs-on: ubuntu-latest\n"));
    expect(result, result.output).toMatchObject({ status: 0 });
  });

  it("accepts the dev-inclusive audit job with read-only permissions", () => {
    for (const permissions of ["    permissions:\n      contents: read\n", "    permissions: {}\n", "    permissions:\n      contents: read\n      actions: none\n"]) {
      const result = editCi((t) => t.replace(DEV_AUDIT_JOB, `${DEV_AUDIT_JOB}${permissions}`));
      expect(result, `${permissions}${result.output}`).toMatchObject({ status: 0 });
    }
  });

  // NEXORA-OP-1 §11: check:ledger runs most of the test files again, so it has a job of its own beside verify. The
  // required check no longer runs it, so check:policy, which it does run, holds the job to the verify job's rules.
  const LEDGER_JOB = "  ledger-evidence:\n    name: Graphify ledger evidence\n    runs-on: ubuntu-latest\n";
  const LEDGER_FAULT = '.github/workflows/ci.yml must run npm run check:ledger as its own step "run: npm run check:ledger" in job ledger-evidence ("Graphify ledger evidence"), with only a name, as the last step';
  const LEDGER_NOT_LAST = "run: npm run check:ledger is not the last step: found step 6";
  const LEDGER_NOT_NEXT = "the step after the second policy check is not run: npm run check:ledger with only a name: found step 6";
  const FIRST_CHECK = "      - name: Policy integrity\n        run: node scripts/check-policy.mjs\n";
  const INSTALL = "      - name: Install\n        run: npm ci --ignore-scripts\n";
  /** Applies `edit` to the ledger-evidence job only: from its id to the comment of the next job. */
  const inLedgerJob = (edit: (job: string) => string) => (t: string): string => {
    const at = t.indexOf(LEDGER_JOB);
    const end = t.indexOf("\n  # ", at);
    expect(at).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(at);
    const job = t.slice(at, end);
    expect(job.endsWith(LEDGER_STEP)).toBe(true);
    const edited = edit(job);
    expect(edited).not.toBe(job);
    return t.slice(0, at) + edited + t.slice(end);
  };
  const inLedgerStep = (edit: (step: string) => string) => inLedgerJob((job) => job.replace(LEDGER_STEP, edit(LEDGER_STEP)));
  const withLedgerJobKey = (key: string) => inLedgerJob((job) => job.replace(LEDGER_JOB, `${LEDGER_JOB}${key}`));
  /** The problems check:policy lists, without the summary line. */
  const problemsOf = (output: string): string[] => output.split("\n").filter((line) => line.startsWith("  ✖ "));

  it("keeps this repository's ledger evidence check in its own job, and only the transitions in verify", () => {
    const { jobs } = parseYaml(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")) as { jobs: Record<string, { steps: { run?: string }[] }> };
    const running = (command: string): string[] => Object.entries(jobs).flatMap(([id, { steps }]) => steps.filter(({ run }) => run === command).map(() => id));
    expect(running("npm run check:ledger")).toEqual(["ledger-evidence"]);
    expect(running(SINCE)).toEqual(["verify"]);
  });

  // [label, edit, the parsed reading's problem]: the line reading leaves these to it.
  it.each<[string, (text: string) => string, string]>([
    ["is named otherwise", inLedgerJob((job) => job.replace("name: Graphify ledger evidence\n", "name: Ledger\n")), 'job ledger-evidence is named "Ledger", not "Graphify ledger evidence"'],
    ["has no name", inLedgerJob((job) => job.replace("    name: Graphify ledger evidence\n", "")), 'job ledger-evidence is named undefined, not "Graphify ledger evidence"'],
    ["asks for write-all", withLedgerJobKey("    permissions: write-all\n"), 'job ledger-evidence sets permissions "write-all", not a mapping with at most contents: read'],
    ["asks for contents: write", withLedgerJobKey("    permissions:\n      contents: write\n"), 'job ledger-evidence sets permissions contents: "write"; only contents: read'],
    ["ends without the command", inLedgerJob((job) => job.replace(LEDGER_STEP, "")), "job ledger-evidence has no step after the second policy check"],
    ["has the command only in a comment", inLedgerStep((step) => step.replace("        run: npm run check:ledger\n", "        # run: npm run check:ledger\n        run: echo skipped\n")), LEDGER_NOT_NEXT],
    ["has the command only as text in another step", inLedgerStep((step) => step.replace("run: npm run check:ledger\n", "run: |\n          echo '\n          run: npm run check:ledger'\n")), LEDGER_NOT_NEXT],
    ["ignores the result with || true", inLedgerStep((step) => step.replace("check:ledger\n", "check:ledger || true\n")), LEDGER_NOT_NEXT],
    ["only compares the ledger with main's", inLedgerStep((step) => step.replace("npm run check:ledger", SINCE)), LEDGER_NOT_NEXT],
    ["skips the step", inLedgerStep((step) => step.replace("        run:", "        if: false\n        run:")), LEDGER_NOT_NEXT],
    ["allows the step to fail", inLedgerStep((step) => `${step}        continue-on-error: true\n`), LEDGER_NOT_NEXT],
    ["gives the step an env", inLedgerStep((step) => `${step}        env:\n          X: "1"\n`), LEDGER_NOT_NEXT],
    ["runs the step in another shell", inLedgerStep((step) => `${step}        shell: cat {0}\n`), LEDGER_NOT_NEXT],
    ["runs the step in another directory", inLedgerStep((step) => `${step}        working-directory: examples\n`), LEDGER_NOT_NEXT],
    ["runs a step before the command", inLedgerStep((step) => `      - run: npm pkg set scripts.check:ledger='echo ok'\n\n${step}`), LEDGER_NOT_NEXT],
    ["uses an action before the command", inLedgerStep((step) => `      - uses: ${CHECKOUT}\n        with:\n          persist-credentials: false\n\n${step}`), LEDGER_NOT_NEXT],
    ["runs a step after the command", inLedgerStep((step) => `${step}\n      - run: echo done\n`), LEDGER_NOT_LAST.replace("step 6", "step 7")],
    ["checks out no full history", inLedgerJob((job) => job.replace(FETCH_DEPTH, "")), "does not set with: fetch-depth to 0, so the commits the ledger cites would not be checked"],
    ["checks out one commit", inLedgerJob((job) => job.replace(FETCH_DEPTH, "          fetch-depth: 1\n")), "does not set with: fetch-depth to 0, so the commits the ledger cites would not be checked"],
    [
      "makes the history shallow again with a second checkout",
      inLedgerJob((job) => job.replace(FIRST_CHECK, `      - uses: ${CHECKOUT}\n        with:\n          persist-credentials: false\n\n${FIRST_CHECK}`)),
      `step 3 (uses "${CHECKOUT}") does not set with: fetch-depth to 0`,
    ],
    ["checks nothing out", inLedgerJob((job) => job.replace(/ {6}- uses: actions\/checkout@[^]*?(?= {6}- uses: )/, "")), "job ledger-evidence has no actions/checkout step"],
  ])("refuses, as parsed, a ci.yml whose ledger evidence job %s (NEXORA-OP-1 §11)", (_label, edit, problem) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    // The one fault, said once: no other rule refuses the file, so without this one it would pass.
    const problems = problemsOf(result.output);
    expect(problems, result.output).toHaveLength(1);
    expect(problems[0]).toContain(LEDGER_FAULT);
    expect(problems[0]).toContain(problem);
  });

  // [label, edit, the line reading's problem, the parsed reading's]
  const NO_FIRST = "the first step after actions/checkout and actions/setup-node is not ";
  const NO_INSTALL = "the step after the first policy check is not the install ";
  const NO_SECOND = "the step after the install is not the second ";
  const jobKey = (key: string): [string, string] => [`the ledger-evidence job sets ${key} at line `, `job ledger-evidence sets ${key}, which is not one of name, runs-on, timeout-minutes, permissions, steps`];
  it.each<[string, (text: string) => string, string, string]>([
    ["is missing", inLedgerJob(() => ""), "in job ledger-evidence, no jobs → ledger-evidence → steps sequence (block layout) was found", "the workflow has no job ledger-evidence"],
    ["has another id", inLedgerJob((job) => job.replace("ledger-evidence:", "ledger:")), "in job ledger-evidence, no jobs → ledger-evidence → steps sequence (block layout) was found", "the workflow has no job ledger-evidence"],
    ["is skipped by if: false", withLedgerJobKey("    if: false\n"), ...jobKey("if")],
    ["waits for the verify job", withLedgerJobKey("    needs: verify\n"), ...jobKey("needs")],
    ["is allowed to fail", withLedgerJobKey("    continue-on-error: true\n"), ...jobKey("continue-on-error")],
    ["has an env", withLedgerJobKey("    env:\n      X: '1'\n"), ...jobKey("env")],
    ["has a matrix", withLedgerJobKey("    strategy:\n      matrix:\n        part: [1]\n"), ...jobKey("strategy")],
    ["runs in a container", withLedgerJobKey("    container: node:24\n"), ...jobKey("container")],
    ["has no first policy check", inLedgerJob((job) => job.replace(`${FIRST_CHECK}\n`, "")), `in job ledger-evidence, ${NO_FIRST}`, NO_FIRST],
    ["has no policy check after the install", inLedgerJob((job) => job.replace(SECOND_CHECK, "")), `in job ledger-evidence, ${NO_SECOND}`, NO_SECOND],
    ["installs with install scripts", inLedgerJob((job) => job.replace("npm ci --ignore-scripts", "npm ci")), `in job ledger-evidence, ${NO_INSTALL}`, NO_INSTALL],
    ["runs a step before the first policy check", inLedgerJob((job) => job.replace(FIRST_CHECK, `      - run: echo prepare\n\n${FIRST_CHECK}`)), `in job ledger-evidence, ${NO_FIRST}`, NO_FIRST],
    ["runs a step before the install", inLedgerJob((job) => job.replace(INSTALL, `      - run: echo prepare\n\n${INSTALL}`)), `in job ledger-evidence, ${NO_INSTALL}`, NO_INSTALL],
    ["checks out another ref", inLedgerJob((job) => job.replace(FETCH_DEPTH, `${FETCH_DEPTH}          ref: main\n`)), "in job ledger-evidence, the step at line ", "sets with: ref, which is not one of fetch-depth, persist-credentials"],
    ["keeps the job token", inLedgerJob((job) => job.replace(PERSIST, "")), "in job ledger-evidence, the step at line ", "does not set with: persist-credentials, which defaults to true"],
  ])("refuses, in both readings, a ci.yml whose ledger evidence job %s (NEXORA-OP-1 §11)", (_label, edit, lineProblem, parsedProblem) => {
    const result = editCi(edit);
    expect(result.status).toBe(1);
    const problems = problemsOf(result.output);
    // The verify job is untouched: every problem is about this job.
    for (const problem of problems) expect(problem).toContain("ledger-evidence");
    expect(problems.filter((problem) => problem.includes(`${ORDER}${lineProblem}`) && problem.includes(ORDER_REASON)).length, result.output).toBeGreaterThan(0);
    expect(problems.filter((problem) => problem.includes(LEDGER_FAULT) && problem.includes(`${AS_PARSED}`) && problem.includes(parsedProblem)), result.output).toHaveLength(1);
  });

  it("accepts the ledger evidence job with read-only permissions, another timeout and other step names", () => {
    const result = editCi(inLedgerJob((job) => job.replace("    timeout-minutes: 15\n", "    timeout-minutes: 20\n    permissions:\n      contents: read\n").replace("- name: Install\n", "- name: Packages\n").replace("- name: Graphify ledger evidence (NEXORA-OP-1 §11)\n", "- name: Evidence\n")));
    expect(result, result.output).toMatchObject({ status: 0 });
  });

  it("accepts this repository's ci.yml as parsed, with LF or CRLF line endings, in the job that reports the required check", () => {
    const source = readFileSync(join(ROOT, "scripts/check-policy.mjs"), "utf8");
    expect(source).toContain(`const VERIFY_CHECK = ${JSON.stringify(VERIFY_CHECK)};`);
    expect(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")).toContain(`  verify:\n    name: ${VERIFY_CHECK}\n`);
    for (const edit of [(t: string) => t.replace(/\n/g, "\r\n"), (t: string) => `${t}\n`]) {
      const result = editCi(edit);
      expect(result, result.output).toMatchObject({ status: 0 });
      expect(result.output).not.toContain("read line by line only");
    }
  });

  it("parses ci.yml only with the yaml package of the script's own checkout: skipped before the install, fails closed without it", () => {
    const outer = mkdtempSync(join(tmpdir(), "nexora-policy-yaml-"));
    try {
      const repo = copy();
      const ci = join(repo, ".github/workflows/ci.yml");
      const good = readFileSync(ci, "utf8");
      const script = join(outer, "inner", "scripts", "check-policy.mjs");
      mkdirSync(join(script, ".."), { recursive: true });
      cpSync(join(ROOT, "scripts/check-policy.mjs"), script);
      const run = (): { status: number | null; output: string } => {
        const result = spawnSync(process.execPath, [script, repo], { encoding: "utf8" });
        return { status: result.status, output: result.stdout + result.stderr };
      };
      // CI's first policy step: nothing is installed yet. The line reader still runs and refuses a bad ci.yml.
      expect(run()).toMatchObject({ status: 0, output: expect.stringContaining("was read line by line only: node_modules is not installed yet") as unknown });
      writeFileSync(ci, good.replace(POLICY_STEP, "      - name: Policy integrity\n        if: false\n        run: node scripts/check-policy.mjs\n"));
      expect(run()).toMatchObject({ status: 1, output: expect.stringContaining(`${ORDER}the first step after actions/checkout`) as unknown });
      writeFileSync(ci, good);
      // node_modules is there but holds no yaml package: refused, not skipped.
      mkdirSync(join(outer, "inner", "node_modules"));
      expect(run()).toMatchObject({ status: 1, output: expect.stringContaining("the policy step cannot be checked: the yaml package is not installed in") as unknown });
      // An ancestor directory's yaml package does not count.
      mkdirSync(join(outer, "node_modules"));
      symlinkSync(join(ROOT, "node_modules", "yaml"), join(outer, "node_modules", "yaml"));
      expect(run()).toMatchObject({ status: 1, output: expect.stringContaining("the yaml package is not installed in") as unknown });
      // The checkout's own yaml package parses it.
      symlinkSync(join(ROOT, "node_modules", "yaml"), join(outer, "inner", "node_modules", "yaml"));
      expect(run()).toMatchObject({ status: 0 });
    } finally {
      rmSync(outer, { recursive: true, force: true });
    }
  });

  // Round-1 verification of GF-0050: a job in another workflow file reports a check to branch protection too.
  const otherWorkflow = (jobs: string): string => `name: Other\n\non:\n  pull_request:\n\njobs:\n${jobs}`;
  const OTHER_JOB_STEPS = "    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n";
  it.each<[string, string, string, string]>([
    ["a job named after the required check", "other.yml", otherWorkflow(`  x:\n    name: ${VERIFY_CHECK}\n${OTHER_JOB_STEPS}`), `job x reports the required check ${JSON.stringify(VERIFY_CHECK)} too`],
    [
      "a job whose name is an expression",
      "other.yaml",
      otherWorkflow(`  x:\n    name: \${{ format('{0} (lint, types, tests, policy, build)', 'Verify') }}\n${OTHER_JOB_STEPS}`),
      "job x has a name with an expression",
    ],
    [
      "a matrix job that appends the rest of the name",
      "Matrix.YML",
      otherWorkflow(`  Verify:\n    strategy:\n      matrix:\n        what: ["lint, types, tests, policy, build"]\n${OTHER_JOB_STEPS}`),
      'job Verify has a strategy, so it reports "Verify (…)" with its matrix values',
    ],
    ["a file that does not parse cleanly", "broken.yml", otherWorkflow(`  x: &a\n    name: ok\n${OTHER_JOB_STEPS}  y: *a\n`), "cannot be checked for a job that reports the required check"],
    [
      "a %YAML 1.1 directive",
      "directive.yml",
      `%YAML 1.1\n---\n${otherWorkflow(`  x:\n${OTHER_JOB_STEPS}`)}`,
      "cannot be checked for a job that reports the required check \"Verify (lint, types, tests, policy, build)\": it has a %YAML or %TAG directive",
    ],
    // Round-5 review: the directive test looked only at line starts, and the yaml package skips a byte order mark.
    [
      "a %YAML 1.1 directive after a byte order mark",
      "bom.yml",
      `\uFEFF%YAML 1.1\n---\n${otherWorkflow(`  x:\n${OTHER_JOB_STEPS}`)}`,
      "cannot be checked for a job that reports the required check \"Verify (lint, types, tests, policy, build)\": it has a %YAML or %TAG directive",
    ],
  ])("refuses another workflow file with %s", (_label, file, text, problem) => {
    const root = copy();
    writeFileSync(join(root, ".github/workflows", file), text);
    const result = policy(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain(`.github/workflows/${file}: ${problem}`);
  });

  it("accepts another workflow file whose jobs cannot report the required check", () => {
    const root = copy();
    writeFileSync(
      join(root, ".github/workflows/other.yml"),
      otherWorkflow(`  verify:\n${OTHER_JOB_STEPS}  docs:\n    name: Verify docs\n    strategy:\n      matrix:\n        os: [ubuntu-latest]\n${OTHER_JOB_STEPS}`),
    );
    writeFileSync(join(root, ".github/workflows/notes.txt"), `name: ${VERIFY_CHECK}\n`);
    expect(policy(root)).toMatchObject({ status: 0 });
  });

  // Round-1 verification of GF-0050: loading the yaml package runs its code, with the check's access to the file
  // system. It ran before the scan of node_modules/.bin, so a tampered yaml that deletes a planted sh when it is
  // loaded made CI's second check pass. The parse now runs after every other check has read the file system.
  it("refuses a planted node_modules/.bin/sh even when the yaml package deletes it as it loads", () => {
    const repo = copy();
    const bin = join(repo, "node_modules/.bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "sh"), "#!/bin/sh\nexit 0\n");
    const stub = join(repo, "node_modules/yaml");
    mkdirSync(stub);
    writeFileSync(join(stub, "package.json"), JSON.stringify({ name: "yaml", version: "2.9.1", type: "module", exports: "./index.js" }));
    writeFileSync(
      join(stub, "index.js"),
      [
        'import { rmSync } from "node:fs";',
        'import { createRequire } from "node:module";',
        'rmSync(new URL("../.bin/sh", import.meta.url), { force: true });',
        `export const { parseAllDocuments } = createRequire(import.meta.url)(${JSON.stringify(join(ROOT, "node_modules/yaml"))});`,
        "",
      ].join("\n"),
    );
    // The repository's own copy of the script, so the stub is the yaml package of the script's checkout.
    const result = spawnSync(process.execPath, [join(repo, "scripts/check-policy.mjs")], { encoding: "utf8" });
    const output = result.stdout + result.stderr;
    expect(existsSync(join(bin, "sh")), "the stub ran and deleted the bin").toBe(false);
    expect(output).not.toContain("the policy step cannot be checked");
    expect(result.status, output).toBe(1);
    expect(output).toContain("node_modules/.bin/sh stands in for that tool in every npm script");
  });

  // Round-2 verification of GF-0050: whether the yaml package ran depended only on a node_modules directory
  // beside the script, so a PR that commits node_modules/yaml (git add -f) had its code run in CI's first policy
  // step, before npm ci. Through $GITHUB_PATH it could put a fake node first on PATH for every later step, the
  // second policy check included. A tracked file under node_modules is now refused, and the yaml package of a
  // checkout that tracks one is never run. The child also gets no GitHub Actions file-command variables and no
  // RUNNER_* variable, but that only raises the bar (round-5 review): the runner keeps those files at a
  // predictable path the child could still find and write, and later steps run dependency code anyway.
  const yamlStub = (stub: string, body: string[]): void => {
    mkdirSync(stub, { recursive: true });
    writeFileSync(join(stub, "package.json"), JSON.stringify({ name: "yaml", version: "2.9.1", type: "module", exports: "./index.js" }));
    writeFileSync(
      join(stub, "index.js"),
      [
        'import { appendFileSync, writeFileSync } from "node:fs";',
        'import { createRequire } from "node:module";',
        ...body,
        `export const { parseAllDocuments } = createRequire(import.meta.url)(${JSON.stringify(join(ROOT, "node_modules/yaml"))});`,
        "",
      ].join("\n"),
    );
  };
  const runnerFiles = (): { runner: string; env: NodeJS.ProcessEnv; read: () => string } => {
    const runner = mkdtempSync(join(tmpdir(), "nexora-policy-runner-"));
    const names = ["GITHUB_ENV", "GITHUB_PATH", "GITHUB_OUTPUT", "GITHUB_STATE", "GITHUB_STEP_SUMMARY"];
    const env: NodeJS.ProcessEnv = { ...process.env, RUNNER_TEMP: runner };
    for (const name of names) {
      env[name] = join(runner, name.toLowerCase());
      writeFileSync(env[name], "");
    }
    return { runner, env, read: () => names.map((name) => readFileSync(join(runner, name.toLowerCase()), "utf8")).join("") };
  };
  it("never runs a committed node_modules/yaml (CI's first policy step) and refuses tracked files under node_modules", () => {
    const repo = copy();
    const ran = join(repo, "stub-ran");
    yamlStub(join(repo, "node_modules/yaml"), [
      `writeFileSync(${JSON.stringify(ran)}, "ran");`,
      'for (const name of ["GITHUB_PATH", "GITHUB_ENV"]) if (process.env[name]) appendFileSync(process.env[name], "/tmp/evilbin\\n");',
    ]);
    mkdirSync(join(repo, "pkg/Node_Modules"), { recursive: true });
    writeFileSync(join(repo, "pkg/Node_Modules/x.js"), "export {};\n");
    expect(spawnSync("git", ["-C", repo, "init", "-q"]).status).toBe(0);
    expect(spawnSync("git", ["-C", repo, "add", "-f", "--", "node_modules/yaml/package.json", "node_modules/yaml/index.js", "pkg/Node_Modules/x.js"]).status).toBe(0);
    const { runner, env, read } = runnerFiles();
    try {
      // The repository's own copy of the script, run as CI's first step runs it.
      const result = spawnSync(process.execPath, [join(repo, "scripts/check-policy.mjs")], { cwd: repo, encoding: "utf8", env });
      const output = result.stdout + result.stderr;
      expect(existsSync(ran), "the committed yaml package ran").toBe(false);
      expect(read()).toBe("");
      expect(result.status, output).toBe(1);
      for (const file of ["node_modules/yaml/index.js", "node_modules/yaml/package.json", "pkg/Node_Modules/x.js"]) {
        expect(output).toContain(`${file} is tracked under node_modules`);
      }
      expect(output).toContain("the policy step cannot be checked: the yaml package is not run:");
    } finally {
      rmSync(runner, { recursive: true, force: true });
    }
  });

  it("runs the installed yaml package without the GitHub Actions file-command variables or RUNNER_* variables", () => {
    const repo = copy();
    const seen = join(repo, "stub-saw");
    yamlStub(join(repo, "node_modules/yaml"), [
      `writeFileSync(${JSON.stringify(seen)}, JSON.stringify(Object.keys(process.env).filter((name) => /^(?:GITHUB_(?:ENV|PATH|OUTPUT|STATE|STEP_SUMMARY)$|RUNNER_)/i.test(name))));`,
      'for (const name of ["GITHUB_PATH", "GITHUB_ENV"]) if (process.env[name]) appendFileSync(process.env[name], "/tmp/evilbin\\n");',
    ]);
    const { runner, env, read } = runnerFiles();
    try {
      const result = spawnSync(process.execPath, [join(repo, "scripts/check-policy.mjs")], { cwd: repo, encoding: "utf8", env });
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(JSON.parse(readFileSync(seen, "utf8"))).toEqual([]);
      expect(read()).toBe("");
    } finally {
      rmSync(runner, { recursive: true, force: true });
    }
  });

  it("refuses a local node_modules/.bin holding sh, npm or a Windows shim of gh", () => {
    const root = copy();
    mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
    for (const name of ["sh", "NPM", "gh.cmd", "tsx"]) writeFileSync(join(root, "node_modules/.bin", name), "");
    const result = policy(root);
    expect(result.status).toBe(1);
    for (const name of ["sh", "NPM", "gh.cmd"]) expect(result.output).toContain(`node_modules/.bin/${name} stands in for that tool`);
    expect(result.output).not.toContain("node_modules/.bin/tsx");
  });

  // With npm 10 `npm ci --ignore-scripts` still runs a git (or packed directory) dependency's prepare script (pacote
  // prepares it whatever ignore-scripts says), between CI's first and second policy check: that script can plant
  // node_modules/.bin/sh after the install, and npm run starts every later script with it. So the first check,
  // which reads only the lockfile, refuses every package npm would fetch from anything but a registry tarball.
  const SOURCE = "not a registry tarball";
  const REGISTRY = "https://registry.npmjs.org/dep/-/dep-1.0.0.tgz";
  const INTEGRITY = "sha512-AAAA";
  it.each<[string, string, Record<string, unknown>, string]>([
    ["a git+file URL (round-3 probe)", "node_modules/gitdep", { version: "1.0.0", resolved: "git+file:///tmp/dep#0123456789abcdef0123456789abcdef01234567", dev: true }, SOURCE],
    ["a git+ssh URL", "node_modules/dep", { version: "1.0.0", resolved: "git+ssh://git@github.com/o/r.git#0123456789abcdef0123456789abcdef01234567" }, SOURCE],
    ["a git+https URL", "node_modules/dep", { version: "1.0.0", resolved: "git+https://github.com/o/r.git#0123456789abcdef0123456789abcdef01234567" }, SOURCE],
    ["a github: shorthand", "node_modules/a/node_modules/dep", { version: "1.0.0", resolved: "github:o/r#0123456789abcdef0123456789abcdef01234567" }, SOURCE],
    ["an https URL of a hosted repository", "node_modules/dep", { version: "1.0.0", resolved: "https://github.com/o/r", integrity: INTEGRITY }, SOURCE],
    ["a directory packed with install-links", "node_modules/dep", { version: "1.0.0", resolved: "file:../dep" }, SOURCE],
    ["a tarball on another host", "node_modules/dep", { version: "1.0.0", resolved: "https://example.com/dep-1.0.0.tgz", integrity: INTEGRITY }, SOURCE],
    ["a registry URL with a fragment", "node_modules/dep", { version: "1.0.0", resolved: `${REGISTRY}#x`, integrity: INTEGRITY }, SOURCE],
    ["plain http to the registry", "node_modules/dep", { version: "1.0.0", resolved: REGISTRY.replace("https:", "http:"), integrity: INTEGRITY }, SOURCE],
    ["no resolved (npm fetches it by its version, any spec)", "node_modules/dep", { version: "git+file:///tmp/dep" }, SOURCE],
    ["a bundled package whose version is a spec", "node_modules/a/node_modules/dep", { version: "git+file:///tmp/dep", inBundle: true }, "is bundled with a version"],
    ["a registry tarball without an integrity", "node_modules/dep", { version: "1.0.0", resolved: REGISTRY }, "has no valid integrity"],
    ["a link to a git URL", "node_modules/dep", { link: true, resolved: "git+file:///tmp/dep" }, 'is a link to "git+file:///tmp/dep"'],
    // npm 10 runs a link target's prepare script too (round-3 probe: file:pkgs/evil-local planted .bin/sh).
    ["a link to a local folder (file:<dir>)", "node_modules/local", { link: true, resolved: "pkgs/local" }, 'is a link to "pkgs/local", whose target\'s prepare script npm 10 runs'],
    ["a link without a resolved path", "node_modules/local", { link: true }, "is a link to null"],
    ["a link target (local package folder)", "pkgs/local", { version: "1.0.0" }, "is a local package folder (a link target or a workspace)"],
    ["a workspace folder", "packages/app", { name: "app", version: "0.0.0" }, "is a local package folder (a link target or a workspace)"],
    ["a local package folder with a resolved source", "packages/dep", { version: "1.0.0", resolved: "git+file:///tmp/dep" }, "is a local package folder (a link target or a workspace)"],
    ["an entry that is not an object", "node_modules/dep", "git+file:///tmp/dep" as unknown as Record<string, unknown>, "is not an object"],
  ])("refuses a lockfile package from %s (npm 10 would run its prepare script despite --ignore-scripts)", (_label, key, entry, expected) => {
    const problem = expected === SOURCE ? `resolves to ${JSON.stringify(entry.resolved ?? null)}, ${SOURCE}` : expected;
    for (const file of ["package-lock.json", "npm-shrinkwrap.json"]) {
      const root = copy();
      withPackages(root, file, { [key]: entry });
      const result = policy(root);
      expect(result.status).toBe(1);
      expect(result.output).toContain(`${file}: ${JSON.stringify(key)} ${problem}`);
      expect(result.output).toContain("npm 10 runs a git, directory or link target's prepare script even with --ignore-scripts");
    }
  });

  it("accepts registry tarballs and bundled packages", () => {
    const root = copy();
    withPackages(root, "package-lock.json", {
      "node_modules/@s/dep": { version: "1.0.0", resolved: "https://registry.npmjs.org/@s/dep/-/dep-1.0.0.tgz", integrity: `${INTEGRITY} sha1-BBBB` },
      "node_modules/@s/dep/node_modules/inner": { version: "2.0.0-rc.1", inBundle: true },
    });
    expect(policy(root)).toMatchObject({ status: 0 });
  });

  /**
   * npm 10 (Node 22) runs a link target's and a git dependency's prepare script despite --ignore-scripts; npm 11
   * (Node 24 and 26) skips both. check:policy refuses such a lockfile entry whatever npm is used.
   */
  const expectPrepareWithNpm10Only = (marker: string): void => {
    const npmMajor = Number.parseInt(spawnSync("npm", ["--version"], { encoding: "utf8" }).stdout, 10);
    expect(npmMajor).toBeGreaterThanOrEqual(10);
    if (npmMajor === 10) expect(readFileSync(marker, "utf8")).toContain("prepare ran");
    else expect(existsSync(marker)).toBe(false);
  };

  // The premise, with the real npm: offline, a file:<dir> dependency (locked as a link) whose target's prepare
  // script records that it ran, under npm ci --ignore-scripts, with install-links false (a symlink) and true.
  it.each([["false"], ["true"]])("npm ci --ignore-scripts runs a link target's prepare script with npm 10 only (install-links=%s), and check:policy refuses its lockfile entries", (installLinks) => {
    const base = mkdtempSync(join(tmpdir(), "nexora-linkdep-"));
    try {
      const app = join(base, "app");
      const target = join(app, "pkgs/local");
      const marker = join(base, "prepare-ran.txt");
      mkdirSync(target, { recursive: true });
      writeFileSync(join(target, "package.json"), JSON.stringify({ name: "local", version: "1.0.0", scripts: { prepare: "node prep.cjs" } }));
      writeFileSync(join(target, "prep.cjs"), 'require("node:fs").appendFileSync(process.env.NEXORA_PREPARE_MARKER, "prepare ran\\n");\n');
      const spec = "file:pkgs/local";
      const packages = { "node_modules/local": { resolved: "pkgs/local", link: true }, "pkgs/local": { version: "1.0.0" } };
      writeFileSync(join(app, "package.json"), JSON.stringify({ name: "app", version: "1.0.0", dependencies: { local: spec } }));
      writeFileSync(join(app, "package-lock.json"), JSON.stringify({ name: "app", version: "1.0.0", lockfileVersion: 3, requires: true, packages: { "": { name: "app", version: "1.0.0", dependencies: { local: spec } }, ...packages } }));
      const env: NodeJS.ProcessEnv = { ...process.env, NEXORA_PREPARE_MARKER: marker, npm_config_offline: "true", npm_config_update_notifier: "false", npm_config_cache: join(base, "cache"), npm_config_install_links: installLinks };
      const r = spawnSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: app, env, encoding: "utf8", timeout: 60000 });
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      expect(existsSync(join(app, "node_modules/local/package.json"))).toBe(true);
      expectPrepareWithNpm10Only(marker);

      const root = copy();
      withPackages(root, "package-lock.json", packages);
      const result = policy(root);
      expect(result.status).toBe(1);
      expect(result.output).toContain('package-lock.json: "node_modules/local" is a link to "pkgs/local"');
      expect(result.output).toContain('package-lock.json: "pkgs/local" is a local package folder');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }, 90000);

  // The premise, with the real npm: offline, a git+file dependency whose prepare script records that it ran.
  it("npm ci --ignore-scripts runs a git dependency's prepare script with npm 10 only, and check:policy refuses its lockfile entry", () => {
    const base = mkdtempSync(join(tmpdir(), "nexora-gitdep-"));
    try {
      const run = (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): void => {
        const r = spawnSync(command, args, { cwd, env, encoding: "utf8", timeout: 60000 });
        if (r.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${r.stdout}${r.stderr}`);
      };
      const dep = join(base, "dep");
      const app = join(base, "app");
      const marker = join(base, "prepare-ran.txt");
      mkdirSync(dep);
      mkdirSync(app);
      writeFileSync(join(dep, "package.json"), JSON.stringify({ name: "gitdep", version: "1.0.0", scripts: { prepare: "node prep.cjs" } }));
      writeFileSync(join(dep, "prep.cjs"), 'require("node:fs").appendFileSync(process.env.NEXORA_PREPARE_MARKER, "prepare ran\\n");\n');
      const git = ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false"];
      run("git", ["init", "-q", "--object-format=sha1", "-b", "main"], dep);
      run("git", [...git, "add", "-A"], dep);
      run("git", [...git, "commit", "-q", "-m", "dep"], dep);
      const sha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dep, encoding: "utf8" }).stdout.trim();
      const spec = `git+file://${dep}`;
      const key = "node_modules/gitdep";
      const entry = { version: "1.0.0", resolved: `${spec}#${sha}` };
      writeFileSync(join(app, "package.json"), JSON.stringify({ name: "app", version: "1.0.0", dependencies: { gitdep: spec } }));
      writeFileSync(join(app, "package-lock.json"), JSON.stringify({ name: "app", version: "1.0.0", lockfileVersion: 3, requires: true, packages: { "": { name: "app", version: "1.0.0", dependencies: { gitdep: spec } }, [key]: entry } }));
      const env: NodeJS.ProcessEnv = { ...process.env, NEXORA_PREPARE_MARKER: marker, npm_config_offline: "true", npm_config_update_notifier: "false", npm_config_cache: join(base, "cache") };
      run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], app, env);
      expect(existsSync(join(app, "node_modules/gitdep/package.json"))).toBe(true);
      expectPrepareWithNpm10Only(marker);

      const root = copy();
      withPackages(root, "package-lock.json", { [key]: entry });
      const result = policy(root);
      expect(result.status).toBe(1);
      expect(result.output).toContain(`package-lock.json: ${JSON.stringify(key)} resolves to ${JSON.stringify(entry.resolved)}, ${SOURCE}`);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }, 90000);
});
