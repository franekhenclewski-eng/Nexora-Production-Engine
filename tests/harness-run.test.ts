import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// templates/common/harness/run.ts, with small stand-ins for the checks and for the site.
let folder = "";
const resultFile = () => join(folder, ".harness/result.json");
const write = (files: Record<string, string>) => {
  for (const [file, text] of Object.entries(files)) writeFileSync(join(folder, file), text);
};
interface Check {
  id: string;
  status: string;
  details: string[];
}
const readChecks = () => (JSON.parse(readFileSync(resultFile(), "utf8")) as { checks: Check[] }).checks;
const scripts = Object.fromEntries(["types", "lint", "test", "build"].map((id) => [id, "node -e 0"]));
const run = () => spawnSync(process.execPath, ["harness/run.ts"], { cwd: folder, encoding: "utf8", timeout: 50_000 });

/** A page that computes; not quite without end, for the case that this test fails. */
const COMPUTING = `import { appendFileSync } from "node:fs";
  export const checkLinks = () => { appendFileSync("log", process.pid + " "); for (const end = Date.now() + 40_000; Date.now() < end; ); };`;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "run-"));
  for (const name of ["harness", ".harness"]) mkdirSync(join(folder, name));
  for (const file of ["harness/run.ts", "harness/watch.ts"]) cpSync(join("templates/common", file), join(folder, file));
  write({
    "package.json": JSON.stringify({ type: "module", scripts }),
    "harness/project.ts": "",
    "harness/site.ts": `export const buildFolders = []; export const startSite = async () => ({ origin: "", pages: ["/"] });`,
    "harness/links.ts": `export const checkLinks = async ({ pages }) => ({ pages, external: [], problems: [] });`,
    "harness/responsive.ts": `export const checkPages = async () => [];`,
    "harness/design.ts": `export const checkDesign = async () => [];`,
    // What an earlier run has left.
    ".harness/result.json": `{ "status": "passed" }`,
  });
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("npm run verify", { timeout: 60_000 }, () => {
  it("passes when every check has passed", () => {
    expect(run().status).toBe(0);
    const checks = readChecks();
    expect(checks.map(({ id }) => id)).toEqual(["project", "types", "lint", "test", "build", "links", "responsive", "design"]);
    expect(checks.every(({ status }) => status === "passed")).toBe(true);
  });

  it("does not pass when the site ends the process", () => {
    write({ "harness/links.ts": "export const checkLinks = async () => process.exit(0);" });
    const { status, stderr } = run();
    expect(status).toBe(1);
    expect(stderr).toContain("before its last check");
    expect(existsSync(resultFile())).toBe(false);
  });

  it("names the check whose module cannot be loaded, and makes the others", () => {
    write({ "harness/links.ts": `import "no-such-package";` });
    expect(run().status).toBe(1);
    const failed = readChecks().filter(({ status }) => status !== "passed");
    expect(failed.map(({ id }) => id)).toEqual(["links"]);
    expect(failed[0]?.details.join()).toContain("no-such-package");
  });

  it("says what is wrong with a link, however long its address is", () => {
    write({ "harness/links.ts": `export const checkLinks = async ({ pages }) => ({ pages, external: [], problems: [{ from: "/", to: "data:" + "x".repeat(900), problem: "runs code" }] });` });
    expect(run().status).toBe(1);
    expect(readChecks().find(({ id }) => id === "links")).toMatchObject({ status: "failed", details: [`/: data:${"x".repeat(195)}… (runs code)`] });
  });

  it("says how a command ended that printed nothing", () => {
    write({ "package.json": JSON.stringify({ type: "module", scripts: { ...scripts, lint: "node -e 'process.exit(3)'" } }) });
    expect(run().status).toBe(1);
    expect(readChecks()[2]).toMatchObject({ id: "lint", status: "failed", details: ["It ended with exit code 3 and printed nothing."] });
  });

  it("does not take a command for good that a signal has killed", () => {
    // As with a shell that gives its place to the last program, bash for example.
    write({ "package.json": JSON.stringify({ type: "module", scripts: { ...scripts, lint: "exec node -e 'process.kill(process.pid, 9); setTimeout(() => {}, 9000)'" } }) });
    expect(run().status).toBe(1);
    expect(readChecks()[2]).toMatchObject({ id: "lint", status: "failed", details: ["It was ended by SIGKILL and printed nothing."] });
  });

  it("fails a check whose script is missing", () => {
    write({ "package.json": JSON.stringify({ type: "module", scripts: { ...scripts, lint: undefined } }) });
    expect(run().status).toBe(1);
    expect(readChecks()[2]).toMatchObject({ id: "lint", status: "failed", details: ['Error: package.json has no script "lint".'] });
  });

  it("starts the site once, and ends although its server still listens", () => {
    write({
      "harness/site.ts": `import { appendFileSync } from "node:fs"; import { createServer } from "node:http"; import { once } from "node:events";
        export const buildFolders = [];
        export const startSite = async () => {
          appendFileSync("log", "started ");
          await once(createServer().listen(0, "127.0.0.1"), "listening");
          return { origin: "", pages: ["/"] };
        };`,
    });
    expect(run().status).toBe(0);
    expect(readFileSync(join(folder, "log"), "utf8")).toBe("started ");
  });

  it("ends when the site has started its server and then fails", () => {
    write({
      "harness/site.ts": `import { createServer } from "node:http"; export const buildFolders = [];
        export const startSite = async () => { createServer().listen(0, "127.0.0.1"); throw new Error("no answer"); };`,
    });
    expect(run().status).toBe(1);
    expect(readChecks().find(({ id }) => id === "links")).toMatchObject({ status: "failed", details: ["Error: no answer"] });
  });

  it("ends when the site never finishes its start", () => {
    write({
      "harness/run.ts": readFileSync(join(folder, "harness/run.ts"), "utf8").replace("START_S = 60", "START_S = 1"),
      "harness/site.ts": `import { createServer } from "node:http"; import { once } from "node:events"; export const buildFolders = [];
        export const startSite = async () => { await once(createServer().listen(0), "listening"); await new Promise(() => {}); };`,
    });
    expect(run().status).toBe(1);
    const failed = readChecks().filter(({ status }) => status !== "passed");
    expect(failed.map(({ id }) => id)).toEqual(["links", "responsive", "design"]);
    expect(failed[0]?.details.join()).toContain("did not start within 1 s");
  });

  it("ends when the site never answers", () => {
    write({ "harness/links.ts": "export const checkLinks = () => new Promise(() => {});" });
    // Node's own code for a program that waits for nothing any more.
    expect(run().status).toBe(13);
    expect(existsSync(resultFile())).toBe(false);
  });

  it("waits for a slow command, but not for a page that computes without end", () => {
    const watch = readFileSync(join(folder, "harness/watch.ts"), "utf8");
    const slowly = { ...scripts, lint: 'node -e "setTimeout(() => {}, 6000)"' };
    write({
      "package.json": JSON.stringify({ type: "module", scripts: slowly }),
      "harness/watch.ts": watch.replace("PATIENCE = 60", "PATIENCE = 4"),
      "harness/links.ts": COMPUTING,
    });
    const { status, stdout, stderr } = run();
    expect(status).not.toBe(0);
    expect(stdout).toContain("passed  build");
    expect(stderr).toContain("blocked for 4 s");
    expect(existsSync(resultFile())).toBe(false);
  });

  it("fails the build when site.ts cannot be loaded", () => {
    write({ "harness/site.ts": "export const = 1;" });
    expect(run().status).toBe(1);
    expect(readChecks().map(({ status }) => status).slice(-4)).toEqual(["failed", "skipped", "skipped", "skipped"]);
  });
});

// Windows ends processes in another way.
describe.skipIf(process.platform === "win32")("npm run verify, when it is stopped", { timeout: 60_000 }, () => {
  /** A command that says when it runs, and what it is asked. It ends by itself only when `obeys`. */
  const waiting = (obeys: boolean) =>
    `import { appendFileSync } from "node:fs"; process.on("SIGTERM", () => { appendFileSync("log", "asked "); ${obeys ? "process.exit()" : ""} });
     appendFileSync("log", process.pid + " "); setInterval(() => {}, 1000);`;
  const log = () => (existsSync(join(folder, "log")) ? readFileSync(join(folder, "log"), "utf8") : "");
  /** The first thing in the log: the process that runs there. */
  async function waitForLog(): Promise<number> {
    while (!/^\d+ /.test(log())) await sleep(50);
    return Number(log().split(" ")[0]);
  }
  const node = (code: string) => [process.execPath, "-e", code];
  /** The code of a program that starts another one, as npm does it, and waits for its end. */
  const starting = ([program, ...args]: string[]) =>
    `require("node:child_process").spawn(${JSON.stringify(program)}, ${JSON.stringify(args)}, { stdio: "inherit" })`;
  const npmEnvironment = { ...process.env, npm_lifecycle_event: "verify" };
  const throughShell = ["sh", "-c", "node harness/run.ts; exit"];
  const start = (command: string[], env: NodeJS.ProcessEnv) =>
    spawn(process.execPath, ["-e", starting(command)], { cwd: folder, stdio: ["ignore", "ignore", "pipe"], env });

  /** Starts the harness, waits until it runs the command in the given file, stops the program and waits for the command's end. */
  async function stopDuring(file: string, obeys: boolean, program: string, args: string[], signal: NodeJS.Signals): Promise<number | null> {
    const scripts = { types: "node -e 0", lint: "node lint.js" };
    write({ [file]: waiting(obeys), "package.json": JSON.stringify({ type: "module", scripts }) });
    const child = spawn(program, args, { cwd: folder, stdio: ["ignore", "pipe", "ignore"], env: npmEnvironment });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    const ended = new Promise<number | null>((done) => child.on("exit", done));
    const command = await waitForLog();
    child.kill(signal);
    const code = await ended;
    while (isRunning(command)) await sleep(50);
    expect(existsSync(resultFile())).toBe(false);
    // Nor has it reported the check, and gone on to the next one.
    expect(output).not.toContain(parse(file).name);
    return code;
  }
  function isRunning(pid: number): boolean {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  }

  it.each([["SIGINT", 130], ["SIGHUP", 129]] as const)("ends its command on %s, and exits with %i", async (signal, code) => {
    expect(await stopDuring("harness/project.ts", true, process.execPath, ["harness/run.ts"], signal)).toBe(code);
    expect(log()).toContain("asked");
  });

  it("forces a command that does not end when SIGTERM asks it to", async () => {
    expect(await stopDuring("lint.js", false, process.execPath, ["harness/run.ts"], "SIGTERM")).toBe(143);
  });

  it("ends its command when npm is killed", async () => {
    await stopDuring("lint.js", true, process.execPath, ["-e", starting(throughShell)], "SIGKILL");
    expect(log()).toContain("asked");
  });

  it("sees that npm is killed as soon as the first command runs, however late its watch starts", async () => {
    // On a busy computer the thread of the watch came after the first commands, and took what npm had left for npm.
    write({ "harness/watch.ts": readFileSync(join(folder, "harness/watch.ts"), "utf8").replace("const parent = ", "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);\nconst parent = ") });
    await stopDuring("harness/project.ts", true, process.execPath, ["-e", starting(throughShell)], "SIGKILL");
    expect(log()).toContain("asked");
  });

  it.each([true, false])("ends itself when npm is killed while a page computes without end; its last message is read: %s", async (read) => {
    write({ "harness/links.ts": COMPUTING });
    const npm = start(throughShell, npmEnvironment);
    const harness = await waitForLog();
    let message = "";
    if (read) npm.stderr.on("data", (chunk) => (message += chunk));
    else npm.stderr.destroy();
    npm.kill("SIGKILL");
    while (isRunning(harness)) await sleep(50);
    if (read) await vi.waitFor(() => expect(message).toContain("The harness stops: the program that waited for it has ended"));
    expect(existsSync(resultFile())).toBe(false);
  });

  // bash replaces itself by the harness, so that npm is the parent; a script has nothing to do with npm.
  it.each([
    ["npm", npmEnvironment, node(starting([process.execPath, "harness/run.ts"]))],
    ["a script", { ...process.env, npm_lifecycle_event: "" }, throughShell],
  ])("goes on when only the program has ended that started %s", async (_, env, command) => {
    const lint = `import { appendFileSync } from "node:fs"; appendFileSync("log", process.pid + " "); setTimeout(() => {}, 3000);`;
    const slowly = { ...scripts, lint: "node lint.js" };
    write({ "lint.js": lint, "package.json": JSON.stringify({ type: "module", scripts: slowly }) });
    const starter = start(command, env);
    await waitForLog();
    starter.kill("SIGKILL");
    while (!existsSync(resultFile())) await sleep(50);
    expect(readChecks().every(({ status }) => status === "passed")).toBe(true);
  });
});
