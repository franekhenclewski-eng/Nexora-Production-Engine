import { spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { EXIT_BLOCKED, EXIT_ERROR, EXIT_OK, main, summarizeCondition } from "../src/cli.js";
import type { CliIo } from "../src/cli.js";
import type { DocumentsRegistry, ProjectPlan, WorkflowDefinition } from "../src/types.js";
import { WORKFLOW_LIFECYCLE_ORDER } from "../src/workflows/lifecycle.js";

const EXAMPLES_DIR = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const example = (file: string): string => join(EXAMPLES_DIR, file);

interface Captured {
  code: number;
  stdout: string;
  stderr: string;
}

async function run(...argv: string[]): Promise<Captured> {
  let stdout = "";
  let stderr = "";
  const io: CliIo = {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  };
  const code = await main(argv, io);
  return { code, stdout, stderr };
}

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "nexora-cli-"));
  tempDirs.push(dir);
  return dir;
}

describe("nexora plan", () => {
  it("prints a Markdown plan and exits 0 for a ready brief", async () => {
    const result = await run("plan", example("pl-bakery-website.yaml"));
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain("# NEXORA project plan: Piekarnia Pod Kłosem");
    expect(result.stderr).toBe("");
  });

  it("prints the plan but exits 2 for a blocked brief", async () => {
    const result = await run("plan", example("eshop-missing-payment.yaml"));
    expect(result.code).toBe(EXIT_BLOCKED);
    expect(result.stdout).toContain("**BLOCKED**");
    expect(result.stderr).toMatch(/blocked/i);
  });

  it("--format json prints parseable JSON", async () => {
    const result = await run("plan", example("saas-landing-minimal.yaml"), "--format", "json");
    expect(result.code).toBe(EXIT_OK);
    const plan = JSON.parse(result.stdout) as ProjectPlan;
    expect(plan.schemaVersion).toBe(1);
    expect(plan.project.name).toBe("Flowcast");
  });

  it("--format json still parses for a blocked plan (status goes to stderr)", async () => {
    const result = await run("plan", example("eshop-missing-payment.yaml"), "--format=json");
    expect(result.code).toBe(EXIT_BLOCKED);
    expect((JSON.parse(result.stdout) as ProjectPlan).readiness).toBe("blocked");
  });

  it("--out writes the plan to a file", async () => {
    const out = join(tempDir(), "plan.md");
    const result = await run("plan", example("member-portal.yaml"), "--out", out);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain(`Plan written to ${out}`);
    expect(readFileSync(out, "utf8")).toContain("# NEXORA project plan: FitPath member portal");
  });

  it("rejects an unknown format, a missing brief argument and unknown options", async () => {
    expect((await run("plan", example("member-portal.yaml"), "--format", "pdf")).code).toBe(EXIT_ERROR);
    const missing = await run("plan");
    expect(missing.code).toBe(EXIT_ERROR);
    expect(missing.stderr).toContain("Usage:");
    const unknown = await run("plan", example("member-portal.yaml"), "--verbose");
    expect(unknown.code).toBe(EXIT_ERROR);
    expect(unknown.stderr).toMatch(/verbose/);
  });

  it("exits 1 for an invalid brief", async () => {
    const path = join(tempDir(), "brief.json");
    writeFileSync(path, JSON.stringify({ project: { name: "x" } }));
    const result = await run("plan", path);
    expect(result.code).toBe(EXIT_ERROR);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Invalid brief");
  });
});

describe("nexora validate", () => {
  it("exits 0 for a valid brief", async () => {
    const result = await run("validate", example("clinic-modernization.yaml"));
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain("Brief is valid");
    expect((await run("validate", example("pl-bakery-website.yaml"))).stdout).toBe(
      "Brief is valid: Piekarnia Pod Kłosem (project slug: piekarnia-pod-klosem)\n",
    );
  });

  it("exits 1 with errors on stderr for an invalid brief", async () => {
    const path = join(tempDir(), "brief.yaml");
    writeFileSync(path, "project:\n  name: Only a name\n");
    const result = await run("validate", path);
    expect(result.code).toBe(EXIT_ERROR);
    expect(result.stderr).toMatch(/purpose/);
    expect(result.stdout).toBe("");
  });

  it("exits 1 for a missing file", async () => {
    const result = await run("validate", join(tempDir(), "nope.yaml"));
    expect(result.code).toBe(EXIT_ERROR);
    expect(result.stderr).toContain("Cannot read brief file");
  });
});

describe("nexora workflows", () => {
  it("lists the catalog with phases and conditions", async () => {
    const result = await run("workflows");
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toMatch(/site-audit\s+audit\s+applies: existing site/);
    expect(result.stdout).toMatch(/project-intake\s+intake\s+applies: always/);
  });

  it("lists workflows in lifecycle (phase) order, not file-name order", async () => {
    const result = await run("workflows");
    const order = [
      "project-intake",
      "site-audit",
      "architecture-and-stack",
      "core-development",
      "commerce-integration",
      "responsive-implementation",
      "maintenance-plan",
    ];
    const positions = order.map((id) => result.stdout.indexOf(`  ${id} `));
    for (const position of positions) expect(position).toBeGreaterThan(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("lists exactly the one lifecycle order (WORKFLOW_LIFECYCLE_ORDER, finding 026)", async () => {
    const result = await run("workflows");
    const listed = [...result.stdout.matchAll(/^ {2}([a-z0-9-]+) /gm)].map((match) => match[1]);
    expect(listed).toEqual([...WORKFLOW_LIFECYCLE_ORDER]);
  });

  it("--json prints the catalog as JSON", async () => {
    const result = await run("workflows", "--json");
    expect(result.code).toBe(EXIT_OK);
    const catalog = JSON.parse(result.stdout) as WorkflowDefinition[];
    expect(catalog.map((w) => w.id)).toContain("core-development");
  });
});

describe("nexora documents", () => {
  it("shows the Microsoft 365 folder and templates", async () => {
    const result = await run("documents");
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('Microsoft 365 folder "Nexora documents"');
    expect(result.stdout).toContain("Templates (10):");
    expect(result.stdout).toContain("acceptance-protocol");
  });

  it("--json prints the registry as JSON", async () => {
    const result = await run("documents", "--json");
    const registry = JSON.parse(result.stdout) as DocumentsRegistry;
    expect(result.code).toBe(EXIT_OK);
    expect(registry.folder.name).toBe("Nexora documents");
  });
});

describe("help and unknown commands", () => {
  it.each([["help"], ["--help"], ["-h"]])("%s prints usage to stdout and exits 0", async (arg) => {
    const result = await run(arg);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain("Usage:");
  });

  it("unknown command prints usage on stderr and exits 1", async () => {
    const result = await run("deploy");
    expect(result.code).toBe(EXIT_ERROR);
    expect(result.stderr).toContain('Unknown command "deploy"');
    expect(result.stderr).toContain("Usage:");
    expect(result.stdout).toBe("");
  });

  it("no command prints usage on stderr and exits 1", async () => {
    const result = await run();
    expect(result.code).toBe(EXIT_ERROR);
    expect(result.stderr).toContain("Usage:");
  });
});

describe("a reader that closes the pipe early", () => {
  const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));

  it.each([
    { args: ["workflows", "--json"], code: EXIT_OK },
    { args: ["plan", example("pl-bakery-website.yaml")], code: EXIT_OK },
    { args: ["plan", example("eshop-missing-payment.yaml")], code: EXIT_BLOCKED },
  ])("nexora $args keeps its exit code and prints no stack trace", async ({ args, code }) => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.destroy();
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (errors += chunk));
    const [exitCode] = (await once(child, "close")) as [number | null];
    expect(errors).not.toMatch(/EPIPE|node:/);
    expect(exitCode).toBe(code);
  }, 30_000);
});

it("a stderr that cannot be written to, as that of a terminal that is gone, ends no command", async () => {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  // Opened for reading only, so every write to it fails.
  const stderr = openSync(example("eshop-missing-payment.yaml"), "r");
  const child = spawn(process.execPath, ["--import", "tsx", "src/cli.ts", "plan", example("eshop-missing-payment.yaml")], { cwd, stdio: ["ignore", "ignore", stderr] });
  closeSync(stderr);
  expect((await once(child, "close"))[0]).toBe(EXIT_BLOCKED);
}, 30_000);

describe("summarizeCondition", () => {
  it("summarizes absent and combined conditions", () => {
    expect(summarizeCondition(undefined)).toBe("always");
    expect(summarizeCondition({})).toBe("always");
    expect(
      summarizeCondition({ projectTypes: ["e-commerce"], anyCapability: ["payments"], multiLocale: true }),
    ).toBe("type in [e-commerce] and any of [payments] and multiple locales");
  });
});
