import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// harness/run.ts, with small stand-ins for the checks and for the site.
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
const run = () => spawnSync(process.execPath, ["harness/run.ts"], { cwd: folder, encoding: "utf8" });

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "run-"));
  for (const name of ["harness", ".harness"]) mkdirSync(join(folder, name));
  cpSync("harness/run.ts", join(folder, "harness/run.ts"));
  const scripts = Object.fromEntries(["types", "lint", "test", "build"].map((id) => [id, "node -e 0"]));
  write({
    "package.json": JSON.stringify({ type: "module", scripts }),
    "harness/project.ts": "",
    "harness/site.ts": `export const buildFolders = []; export const startSite = async () => ({ origin: "", pages: ["/"] });`,
    "harness/links.ts": `export const checkLinks = async ({ pages }) => ({ pages, external: [], problems: [] });`,
    "harness/responsive.ts": `export const checkPages = async () => [];`,
    // What an earlier run has left.
    ".harness/result.json": `{ "status": "passed" }`,
  });
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("npm run verify", { timeout: 60_000 }, () => {
  it("passes when every check has passed", () => {
    expect(run().status).toBe(0);
    const checks = readChecks();
    expect(checks.map(({ id }) => id)).toEqual(["project", "types", "lint", "test", "build", "links", "responsive"]);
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

  it("fails the build when site.ts cannot be loaded", () => {
    write({ "harness/site.ts": "export const = 1;" });
    expect(run().status).toBe(1);
    expect(readChecks().map(({ status }) => status).slice(-3)).toEqual(["failed", "skipped", "skipped"]);
  });
});

// Windows ends processes in another way.
describe.skipIf(process.platform === "win32")("npm run verify, when it is stopped", { timeout: 60_000 }, () => {
  /** A command that says when it runs, and what it is asked. It ends by itself only when `obeys`. */
  const waiting = (obeys: boolean) =>
    `import { appendFileSync } from "node:fs"; process.on("SIGTERM", () => { appendFileSync("log", "asked "); ${obeys ? "process.exit()" : ""} });
     appendFileSync("log", process.pid + " "); setInterval(() => {}, 1000);`;
  const log = () => (existsSync(join(folder, "log")) ? readFileSync(join(folder, "log"), "utf8") : "");

  /** Starts the harness, waits until it runs the command in the given file, stops the program and waits for the command's end. */
  async function stopDuring(file: string, obeys: boolean, program: string, args: string[], signal: NodeJS.Signals): Promise<number | null> {
    const scripts = { types: "node -e 0", lint: "node lint.js" };
    write({ [file]: waiting(obeys), "package.json": JSON.stringify({ type: "module", scripts }) });
    const child = spawn(program, args, { cwd: folder, stdio: ["ignore", "pipe", "ignore"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    const ended = new Promise<number | null>((done) => child.on("exit", done));
    while (!/^\d+ /.test(log())) await sleep(50);
    child.kill(signal);
    const code = await ended;
    const command = Number(log().split(" ")[0]);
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

  // As npm does it: a program that starts a shell, which starts the harness.
  it("ends its command when the program that started it is killed", async () => {
    const npm = `require("node:child_process").spawn("sh", ["-c", "node harness/run.ts; exit"], { stdio: "ignore" })`;
    await stopDuring("lint.js", true, process.execPath, ["-e", npm], "SIGKILL");
    expect(log()).toContain("asked");
  });
});
