/** The programs of a project: their environment, their output and their end (ADR-0006). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { childEnvironment, knownSecrets, makeRunFolder, redact, runChild } from "../src/generator/project/child.js";
import type { ChildOptions } from "../src/generator/project/child.js";

let base = "";
let folder = "";
let project = "";
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "nexora-child-"));
  folder = join(base, "run");
  project = join(base, "project");
  mkdirSync(project);
  makeRunFolder(folder, process.env);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

/** Made-up values, put together here so that no scanner takes this file for a leak. */
const TOKEN = ["gh", "p_", "a1B2".repeat(9)].join("");
const PROXY = ["http://worker:p%40ss-word", "proxy.example:3128"].join("@");
const HOSTILE = {
  PATH: `/x/engine/node_modules/.bin:relative::${process.env["PATH"] ?? ""}`,
  LANG: "pl_PL.UTF-8",
  HOME: "/home/someone",
  HARNESS_BROWSER: "/opt/browser",
  PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers",
  GITHUB_TOKEN: TOKEN,
  NPM_TOKEN: "made-up-npm-value",
  DATABASE_URL: ["postgres://u:hunter22", "db/x"].join("@"),
  NODE_OPTIONS: "--require /tmp/evil.js",
  NODE_PATH: "/x/engine/node_modules",
  GIT_DIR: "/x/engine/.git",
  GIT_WORK_TREE: "/x/engine",
  GIT_INDEX_FILE: "/x/engine/.git/index",
  GIT_CONFIG_COUNT: "1",
  BASH_ENV: "/tmp/evil.sh",
  LD_PRELOAD: "/tmp/evil.so",
  INIT_CWD: "/x/engine",
  npm_config__authToken: "made-up-value",
  npm_config_script_shell: "/tmp/evil.sh",
  npm_config_prefix: "/x/engine",
  npm_config_registry: "https://mirror.example/npm/",
  npm_package_name: "nexora-production-engine",
  HTTPS_PROXY: PROXY,
  NO_PROXY: "internal.example",
  NODE_EXTRA_CA_CERTS: "/etc/ca.pem",
};
const environment = (network: boolean, source: Record<string, string | undefined> = HOSTILE) => childEnvironment({ folder, source, home: "/home/someone", network });

describe("the environment of a project's programs", () => {
  it("is built from nothing: exactly these names, and no value of the engine's", () => {
    const env = environment(false);
    expect(Object.keys(env).sort()).toEqual([
      "ASTRO_TELEMETRY_DISABLED", "CI", "HARNESS_BROWSER", "HOME", "LANG", "NEXT_TELEMETRY_DISABLED", "NO_COLOR", "PATH", "PLAYWRIGHT_BROWSERS_PATH", "TMPDIR",
      "npm_config_audit", "npm_config_fund", "npm_config_globalconfig", "npm_config_ignore_scripts", "npm_config_logs_max", "npm_config_update_notifier",
    ]);
    expect(env).toMatchObject({ HOME: join(folder, "home"), TMPDIR: join(folder, "tmp"), HARNESS_BROWSER: "/opt/browser", PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers" });
    expect(JSON.stringify(env)).not.toMatch(/engine|evil|made-up|hunter22|word|someone|example/);
  });

  it("gives the proxy, the certificates, the mirror and the download cache to the install only", () => {
    const env = environment(true);
    expect(env).toMatchObject({
      HTTPS_PROXY: PROXY,
      NO_PROXY: "internal.example",
      NODE_EXTRA_CA_CERTS: "/etc/ca.pem",
      npm_config_registry: "https://mirror.example/npm/",
      npm_config_cache: "/home/someone/.npm",
    });
    expect(JSON.stringify(env)).not.toMatch(/engine|evil|made-up|hunter22/);
  });

  it("does not pass on a mirror whose address holds a user", () => {
    const mirror = ["https://me:made-up", "mirror.example/"].join("@");
    expect(environment(true, { npm_config_registry: mirror })).not.toHaveProperty("npm_config_registry");
  });

  it("finds node, npm, npx and git, but no tool that is installed next to node or in the engine", async () => {
    const bin = join(base, "x/node_modules/.bin");
    const global = join(base, "global");
    for (const path of [bin, global]) {
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "nx-tool"), "#!/bin/sh\n", { mode: 0o755 });
    }
    // Where npm puts the programs of the engine's packages: none of them stands in for the real one.
    for (const name of ["npm", "npx", "git"]) writeFileSync(join(bin, name), "#!/bin/sh\necho engine\n", { mode: 0o755 });
    const own = join(base, "own");
    makeRunFolder(own, { PATH: `${bin}:${global}:${process.env["PATH"] ?? ""}` });
    const script = 'for name in node npm npx git; do $name --version || exit 9; done; nx-tool 2>/dev/null && exit 8; exit 0';
    const env = childEnvironment({ folder: own, source: {}, home: base, network: false });
    const result = await runChild("/bin/sh", ["-c", script], { cwd: project, env, timeoutMs: 60_000 });
    expect(result).toMatchObject({ ok: true, output: expect.stringMatching(/^v\d+\.\d+\.\d+\n\d+\.\d+\.\d+\n\d+\.\d+\.\d+\ngit version .+\n$/) as string });
  }, 60_000);
});

describe("redaction", () => {
  it("knows the values of the engine's environment and the user of an address, but no path and no short word", () => {
    const secrets = knownSecrets({ ...HOSTILE, SSH_AUTH_SOCK: "/tmp/agent", TOKEN_LIMIT: "42", BAD_PROXY: ["http://user:100%zz-odd", "proxy"].join("@") });
    expect(secrets).toEqual(expect.arrayContaining([TOKEN, "made-up-npm-value", "p%40ss-word", "p@ss-word", "worker", "hunter22", "100%zz-odd"]));
    expect(secrets).not.toContain("/tmp/agent");
    expect(secrets).not.toContain("42");
    expect(redact("a made-up-npm-value b p@ss-word", secrets)).toBe("a [redacted] b [redacted]");
  });

  it.each([
    TOKEN,
    `Authorization: Bearer ${"x1".repeat(9)}`,
    ["https://user:made-up", "registry.example/x"].join("@"),
    `//registry.npmjs.org/:_auth${"Token"}=made-up-value`,
    `STRIPE_SECRET_${"KEY"}="made-up-value"`,
    ["password", "made-up-value"].join(": "),
    `${["glp", "at-"].join("")}${"a1B2".repeat(5)}`,
    ["eyJhbGciOiJIUzI1NiJ9", "ab1".repeat(5), "cd2".repeat(5)].join("."),
    `-----BEGIN ${"PRIVATE"} KEY-----\n${"QUJD".repeat(16)}\n-----END ${"PRIVATE"} KEY-----`,
    `\n${"QUJD".repeat(16)}\n${"QUJD".repeat(16)}`,
  ])("takes the secret out of %j", (text) => {
    const clean = redact(`before ${text}\nafter`, []);
    expect(clean).toContain("[redacted]");
    expect(clean).not.toMatch(/made-up|x1x1|ab1ab1|cd2cd2|QUJDQUJD|a1B2a1B2/);
    expect(clean).toMatch(/^before[\s\S]*after$/);
  });

  it("takes no long time for a line without an end", () => {
    const started = performance.now();
    for (const part of ["a", "a.", "token", "A_", "https://", `-----BEGIN A ${"PRIVATE"} KEY-----`, "\u001b[1", "\u001b]", "password= ", "sk-a", "eyJ", "bearer "]) {
      redact(part.repeat(131_072 / part.length), []);
    }
    // All of them take a tenth of a second; one that grew with the square of the length would take many seconds.
    expect(performance.now() - started).toBeLessThan(8000);
  }, 120_000);

  it("leaves an ordinary error readable, and takes out colours and control characters", () => {
    const text = "\u001b[31mError\u001b[0m: Cannot find module './token-list.js' at src/pages/index.astro:12:3\u0007\r\nexit 1";
    expect(redact(text, [])).toBe("Error: Cannot find module './token-list.js' at src/pages/index.astro:12:3\nexit 1");
  });
});

describe("running a program", { timeout: 60_000 }, () => {
  const run = (file: string, args: string[], options: Partial<ChildOptions> = {}) =>
    runChild(file, args, { cwd: project, env: childEnvironment({ folder, source: {}, home: base, network: false }), timeoutMs: 50_000, ...options });
  const sh = (script: string, options: Partial<ChildOptions> = {}) => run("/bin/sh", ["-c", script], options);
  /** False for a zombie, too: it is dead, only nobody has asked for its exit code. */
  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return !existsSync("/proc/self") || !/^State:\s+[ZX]/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
    } catch {
      return false;
    }
  };
  const gone = async (): Promise<boolean> => {
    const pids = readFileSync(join(project, "pids"), "utf8").trim().split(/\s+/).map(Number);
    expect(pids.every((pid) => pid > 0)).toBe(true);
    for (let i = 0; i < 1000 && pids.some(alive); i += 1) await delay(10);
    return !pids.some(alive);
  };
  /** Starts another program, and both do not listen to SIGTERM. */
  const DEAF = `trap '' TERM; (trap '' TERM; exec sleep 600) & echo $$ $! > pids.tmp; mv pids.tmp pids; wait`;

  it("reports the exit code and both streams, and gives it its input", async () => {
    expect(await sh("cat; echo err >&2; exit 3", { input: "in\n" })).toMatchObject({ ok: false, reason: "exit", exitCode: 3, output: "in\nerr\n" });
    expect(await sh("exit 0", { input: "x".repeat(1_000_000) })).toMatchObject({ ok: true, exitCode: 0, output: "" });
  });

  it("keeps the end of a long output", async () => {
    const { output } = await run("node", ["-e", 'for (let i = 0; i < 2e5; i++) console.log("line " + i); console.log("the end")'], { maxOutputBytes: 2000 });
    expect(output.length).toBeLessThan(2100);
    expect(output).toMatch(/^\[the beginning was left out\]\nline \d+\n[\s\S]*\nthe end\n$/);
  });

  it.each(["\n", " "])("does not show half a secret where the output was cut, before %j", async (end) => {
    const text = `${"x".repeat(500)}key=${TOKEN}${end}${"y".repeat(985)}`;
    const { output } = await run("node", ["-e", `process.stdout.write(${JSON.stringify(text)})`], { maxOutputBytes: 1000 });
    expect(output).not.toContain("B2a1");
  });

  it("ends a program that does not listen, and what it started, after the time limit", async () => {
    const result = await sh(DEAF, { timeoutMs: 1500, graceMs: 200 });
    expect(result).toMatchObject({ ok: false, reason: "timeout" });
    expect(result.durationMs).toBeLessThan(40_000);
    expect(await gone()).toBe(true);
  });

  it("does the same when it is stopped, and at once when it already is", async () => {
    const controller = new AbortController();
    const running = sh(DEAF, { signal: controller.signal, graceMs: 200 });
    while (!existsSync(join(project, "pids"))) await delay(10);
    controller.abort();
    expect(await running).toMatchObject({ ok: false, reason: "stopped" });
    expect(await gone()).toBe(true);
    expect(await sh("sleep 600", { signal: AbortSignal.abort() })).toMatchObject({ ok: false, reason: "stopped" });
  });

  it("ends a server that the finished program left running", async () => {
    expect(await sh("sleep 600 & echo $! > pids")).toMatchObject({ ok: true });
    expect(await gone()).toBe(true);
  });

  it("does not wait for a program that left the group and holds the output open", async () => {
    const script = 'const c = require("node:child_process").spawn("sleep", ["600"], { stdio: "inherit", detached: true }); require("node:fs").writeFileSync("pids", String(c.pid)); c.unref()';
    const result = await run("node", ["-e", script]);
    process.kill(Number(readFileSync(join(project, "pids"), "utf8")), "SIGKILL");
    expect(result).toMatchObject({ ok: true });
    expect(result.durationMs).toBeLessThan(40_000);
  });

  it("says that a program could not be started", async () => {
    expect(await run("no-such-program", [])).toMatchObject({ ok: false, reason: "not-started", output: "no-such-program could not be started (ENOENT)" });
  });
});
