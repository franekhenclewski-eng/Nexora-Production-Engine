#!/usr/bin/env node
import { existsSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { loadBriefFile } from "./brief/load.js";
import { abortOnSignals, generateProject, renderGenerationReport } from "./generator/index.js";
import { loadDocumentsRegistry } from "./integrations/documents.js";
import { buildPlan } from "./plan/build.js";
import { projectSlug } from "./plan/identity.js";
import { isPlanFile, writePlanFile } from "./plan/file.js";
import { renderPlanMarkdown } from "./report/markdown.js";
import type { WorkflowCondition } from "./types.js";
import { loadCatalog } from "./workflows/catalog.js";
import { lifecycleOrder } from "./workflows/lifecycle.js";

export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
}

/** Exit codes: 0 success / ready plan / project made or a dry run without a problem, 1 any error, 2 the plan is blocked or its stack is refused. */
export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_BLOCKED = 2;

export const USAGE = `NEXORA — autonomous website production engine

Usage:
  nexora plan <brief.yaml|brief.json> [--format md|json] [--out <file>] [--today YYYY-MM-DD]
      Analyse a brief and print the project plan (default: Markdown to stdout).
      The deadline is checked against --today (default: the current date, UTC).
      Exit code 0 when ready, 2 when blocked (the plan is still printed), 1 on errors.
  nexora generate <plan.json> [--projects-root <dir>] [--dry-run] [--format md|json]
      Make a website project from a plan written with "plan --format json --out": install it, check it, commit it.
      It gets the folder <slug> in ~/nexora-projects or --projects-root; nothing that exists is replaced.
      --dry-run checks the plan, the stack and the folder and writes nothing. The report goes to stdout.
      Exit code 0 when made or when a dry run finds no problem, 2 when the plan is blocked or its stack is refused, 1 on any other problem.
  nexora validate <brief>
      Validate a brief and print its project slug. Exit code 0 when valid, 1 when invalid (errors on stderr).
  nexora workflows [--json]
      List the adaptive workflow catalog.
  nexora documents [--json]
      Show the Microsoft 365 "Nexora documents" folder and its client-document templates.
  nexora help
      Show this help.
`;

const defaultIo: CliIo = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

function withNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

/** "Cannot load brief" when the file could not be read or decoded, "Invalid brief" when its content is wrong. */
function briefFailureHeading(failure: { reason: "load" | "invalid" }): string {
  return failure.reason === "load" ? "Cannot load brief" : "Invalid brief";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One-line human summary of a workflow condition ("always" when absent). */
export function summarizeCondition(cond: WorkflowCondition | undefined): string {
  if (cond === undefined) return "always";
  const parts: string[] = [];
  if (cond.projectTypes) parts.push(`type in [${cond.projectTypes.join(", ")}]`);
  if (cond.anyCapability) parts.push(`any of [${cond.anyCapability.join(", ")}]`);
  if (cond.allCapabilities) parts.push(`all of [${cond.allCapabilities.join(", ")}]`);
  if (cond.noneOfCapabilities) parts.push(`none of [${cond.noneOfCapabilities.join(", ")}]`);
  if (cond.existingSite !== undefined) parts.push(cond.existingSite ? "existing site" : "no existing site");
  if (cond.customFeatures !== undefined) parts.push(cond.customFeatures ? "custom features" : "no custom features");
  if (cond.multiLocale !== undefined) parts.push(cond.multiLocale ? "multiple locales" : "single locale");
  if (cond.budgetTiers) parts.push(`budget in [${cond.budgetTiers.join(", ")}]`);
  if (cond.contentReadiness) parts.push(`content in [${cond.contentReadiness.join(", ")}]`);
  if (cond.dynamic !== undefined) parts.push(cond.dynamic ? "dynamic (server runtime)" : "static");
  return parts.length > 0 ? parts.join(" and ") : "always";
}

/**
 * True when two paths name the same file: the same resolved path, or — when both exist — the same
 * file identity (device + inode), which also catches symlinks and hard links to one file.
 */
function samePath(a: string, b: string): boolean {
  if (resolve(a) === resolve(b)) return true;
  if (!existsSync(a) || !existsSync(b)) return false;
  try {
    if (realpathSync.native(a) === realpathSync.native(b)) return true;
    const statA = statSync(a, { bigint: true });
    const statB = statSync(b, { bigint: true });
    // Inode 0 means the platform reports no file identity: fall back to the path comparison above.
    return statA.ino !== 0n && statA.dev === statB.dev && statA.ino === statB.ino;
  } catch {
    return false;
  }
}

function runPlan(args: string[], io: CliIo): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { format: { type: "string", default: "md" }, out: { type: "string" }, today: { type: "string" } },
  });
  const [briefPath, ...extra] = positionals;
  if (briefPath === undefined || extra.length > 0) {
    io.stderr(`plan expects exactly one brief file.\n\n${USAGE}`);
    return EXIT_ERROR;
  }
  if (values.format !== "md" && values.format !== "json") {
    io.stderr(`Unknown --format "${values.format}" (use md or json).\n`);
    return EXIT_ERROR;
  }
  if (values.out !== undefined && samePath(values.out, briefPath)) {
    io.stderr(`Refusing to write the plan to ${values.out}: it is the input brief and would be overwritten.\n`);
    return EXIT_ERROR;
  }
  const loaded = loadBriefFile(briefPath);
  if (!loaded.ok) {
    io.stderr(`${briefFailureHeading(loaded)}:\n${withNewline(loaded.pretty)}`);
    if (values.out !== undefined && isPlanFile(values.out)) {
      io.stderr(`${values.out} was not changed: it is still from an earlier brief${loaded.reason === "invalid" ? " and may hold what was refused now" : ""}.\n`);
    }
    return EXIT_ERROR;
  }
  // The planning date makes the deadline check reproducible: buildPlan itself never reads the clock.
  const plan = buildPlan(loaded.brief, { today: values.today ?? new Date().toISOString().slice(0, 10) });
  const output = values.format === "json" ? `${JSON.stringify(plan, null, 2)}\n` : renderPlanMarkdown(plan);
  if (values.out !== undefined) {
    writePlanFile(values.out, output, plan);
    io.stdout(`Plan written to ${values.out} (readiness: ${plan.readiness})\n`);
  } else {
    io.stdout(output);
  }
  if (plan.readiness === "blocked") {
    io.stderr(`Plan is blocked — answer the blocking questions:\n${plan.blockingQuestions.map((q) => `  - ${q}`).join("\n")}\n`);
    return EXIT_BLOCKED;
  }
  return EXIT_OK;
}

async function runGenerate(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { format: { type: "string", default: "md" }, "projects-root": { type: "string" }, "dry-run": { type: "boolean", default: false } },
  });
  const [planPath, ...extra] = positionals;
  if (planPath === undefined || extra.length > 0) {
    io.stderr(`generate expects exactly one plan file.\n\n${USAGE}`);
    return EXIT_ERROR;
  }
  if (values.format !== "md" && values.format !== "json") {
    io.stderr(`Unknown --format "${values.format}" (use md or json).\n`);
    return EXIT_ERROR;
  }
  const { signal, dispose } = abortOnSignals();
  try {
    const result = await generateProject(planPath, {
      projectsRoot: values["projects-root"],
      dryRun: values["dry-run"],
      signal,
      onProgress: (step) => io.stderr(`${step} ...\n`),
    });
    io.stdout(values.format === "json" ? `${JSON.stringify(result, null, 2)}\n` : renderGenerationReport(result));
    const { status, problem } = result;
    if (problem !== null) io.stderr([problem.message, ...problem.details.map((detail) => `  - ${detail}`), ""].join("\n"));
    return status === "blocked" ? EXIT_BLOCKED : status === "failed" ? EXIT_ERROR : EXIT_OK;
  } finally {
    dispose();
  }
}

function runValidate(args: string[], io: CliIo): number {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const [briefPath, ...extra] = positionals;
  if (briefPath === undefined || extra.length > 0) {
    io.stderr(`validate expects exactly one brief file.\n\n${USAGE}`);
    return EXIT_ERROR;
  }
  const loaded = loadBriefFile(briefPath);
  if (!loaded.ok) {
    io.stderr(`${briefFailureHeading(loaded)}:\n${withNewline(loaded.pretty)}`);
    return EXIT_ERROR;
  }
  io.stdout(`Brief is valid: ${loaded.brief.project.name} (project slug: ${projectSlug(loaded.brief)})\n`);
  return EXIT_OK;
}

function runWorkflows(args: string[], io: CliIo): number {
  const { values } = parseArgs({ args, options: { json: { type: "boolean", default: false } } });
  const catalog = loadCatalog();
  if (values.json) {
    io.stdout(`${JSON.stringify(catalog, null, 2)}\n`);
    return EXIT_OK;
  }
  const lines = [`Workflow catalog (${catalog.length} workflows, in lifecycle order):`, ""];
  for (const def of lifecycleOrder(catalog)) {
    lines.push(`  ${def.id.padEnd(28)} ${def.phase.padEnd(18)} applies: ${summarizeCondition(def.appliesWhen)}`);
  }
  io.stdout(`${lines.join("\n")}\n`);
  return EXIT_OK;
}

function runDocuments(args: string[], io: CliIo): number {
  const { values } = parseArgs({ args, options: { json: { type: "boolean", default: false } } });
  const registry = loadDocumentsRegistry();
  if (values.json) {
    io.stdout(`${JSON.stringify(registry, null, 2)}\n`);
    return EXIT_OK;
  }
  const { folder } = registry;
  const lines = [
    `Microsoft 365 folder "${folder.name}" (${folder.driveType} OneDrive, ${folder.pathFromDriveRoot})`,
    `  Web URL:  ${folder.webUrl}`,
    `  Verified: ${folder.verifiedAt} (contents: ${folder.contentsAtVerification})`,
    `  Access:   ${registry.connector.name}`,
    "",
    `Templates (${registry.templates.length}):`,
  ];
  for (const template of registry.templates) {
    lines.push(`  ${template.id.padEnd(30)} ${template.stage.padEnd(14)} ${template.status.padEnd(17)} ${template.fileName}`);
  }
  io.stdout(`${lines.join("\n")}\n`);
  return EXIT_OK;
}

/**
 * CLI entry point. `argv` excludes the node binary and script path (process.argv.slice(2)).
 * Returns the exit code instead of exiting, so it can be tested in-process.
 */
export async function main(argv: string[], io: CliIo = defaultIo): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "plan":
        return runPlan(rest, io);
      case "generate":
        return await runGenerate(rest, io);
      case "validate":
        return runValidate(rest, io);
      case "workflows":
        return runWorkflows(rest, io);
      case "documents":
        return runDocuments(rest, io);
      case "help":
      case "--help":
      case "-h":
        io.stdout(USAGE);
        return EXIT_OK;
      case undefined:
        io.stderr(USAGE);
        return EXIT_ERROR;
      default:
        io.stderr(`Unknown command "${command}".\n\n${USAGE}`);
        return EXIT_ERROR;
    }
  } catch (error) {
    io.stderr(`Error: ${errorMessage(error)}\n`);
    return EXIT_ERROR;
  }
}

/** True when this module is the process entry point (also through an npm bin symlink). */
function isEntryModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

/** A reader that closes the pipe early ("nexora workflows | head") is not an error: the command keeps its exit code. */
function ignoreClosedPipe(error: NodeJS.ErrnoException): void {
  if (error.code !== "EPIPE") throw error;
}

if (isEntryModule()) {
  process.stdout.on("error", ignoreClosedPipe);
  // Nothing can be said there any more, for example when its terminal is gone: the command goes on and cleans up.
  process.stderr.on("error", () => undefined);
  process.exitCode = await main(process.argv.slice(2));
}
