import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";
import { KEBAB_CASE_ID } from "../knowledge/identifiers.js";
import { WORKFLOW_PHASES } from "../types.js";
import type { WorkflowDefinition } from "../types.js";
import { WorkflowDefinitionSchema } from "./schema.js";

/**
 * Absolute path of the bundled catalog (<repo>/workflows/catalog). Resolves identically from
 * src/workflows/catalog.ts (tsx/vitest) and dist/workflows/catalog.js (compiled build).
 */
export const DEFAULT_CATALOG_DIR: string = fileURLToPath(new URL("../../workflows/catalog/", import.meta.url));

const CATALOG_EXTENSIONS = new Set([".yaml", ".yml"]);

/**
 * Load, validate and cross-check every workflow in `dir`.
 *
 * One workflow per *.yaml/*.yml file, processed in file-name order (the "catalog order").
 * The workflow id must equal the file stem. Throws an Error naming the offending file on schema
 * problems, and an Error listing all problems found by {@link validateCatalog}.
 */
export function loadCatalog(dir: string = DEFAULT_CATALOG_DIR): WorkflowDefinition[] {
  const files = readdirSync(dir)
    .filter((name) => CATALOG_EXTENSIONS.has(extname(name).toLowerCase()))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const defs: WorkflowDefinition[] = [];
  for (const file of files) {
    const path = join(dir, file);
    let raw: unknown;
    try {
      raw = parse(readFileSync(path, "utf8"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid workflow file ${file}: YAML parse error: ${message}`, { cause: error });
    }
    const result = WorkflowDefinitionSchema.safeParse(raw);
    if (!result.success) {
      throw new Error(`Invalid workflow file ${file}:\n${z.prettifyError(result.error)}`);
    }
    const stem = basename(file, extname(file));
    if (result.data.id !== stem) {
      throw new Error(`Invalid workflow file ${file}: id "${result.data.id}" must equal the file name stem "${stem}"`);
    }
    defs.push(result.data);
  }

  const errors = validateCatalog(defs);
  if (errors.length > 0) {
    throw new Error(`Invalid workflow catalog in ${dir}:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  }
  return defs;
}

/**
 * Cross-workflow consistency checks. Returns human-readable errors (empty when valid):
 * non-kebab-case ids, duplicate ids, unknown or self dependencies, dependencies on a workflow in a
 * LATER phase (phases follow WORKFLOW_PHASES order; same phase is allowed) and dependency cycles.
 */
export function validateCatalog(defs: WorkflowDefinition[]): string[] {
  const errors: string[] = [];
  const byId = new Map<string, WorkflowDefinition>();

  for (const def of defs) {
    if (!KEBAB_CASE_ID.test(def.id)) errors.push(`Workflow id "${def.id}" must be kebab-case`);
    if (byId.has(def.id)) errors.push(`Duplicate workflow id "${def.id}"`);
    else byId.set(def.id, def);
  }

  for (const def of defs) {
    for (const dep of def.dependsOn) {
      const target = byId.get(dep);
      if (dep === def.id) {
        errors.push(`Workflow "${def.id}" depends on itself`);
      } else if (target === undefined) {
        errors.push(`Workflow "${def.id}" depends on unknown workflow "${dep}"`);
      } else if (phaseIndex(target.phase) > phaseIndex(def.phase)) {
        errors.push(
          `Workflow "${def.id}" (phase ${def.phase}) depends on "${dep}" in later phase ${target.phase}`,
        );
      }
    }
  }

  for (const cycle of findCycles(byId)) {
    errors.push(`Dependency cycle: ${cycle.join(" -> ")}`);
  }
  return errors;
}

function phaseIndex(phase: WorkflowDefinition["phase"]): number {
  return WORKFLOW_PHASES.indexOf(phase);
}

/**
 * Depth-first search for cycles among known workflows (self-dependencies are reported separately).
 * Each cycle is reported once, as the path from its first visited node back to itself.
 */
function findCycles(byId: Map<string, WorkflowDefinition>): string[][] {
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const visit = (id: string): void => {
    state.set(id, "visiting");
    stack.push(id);
    for (const dep of byId.get(id)?.dependsOn ?? []) {
      if (dep === id || !byId.has(dep)) continue;
      const depState = state.get(dep);
      if (depState === "visiting") {
        cycles.push([...stack.slice(stack.indexOf(dep)), dep]);
      } else if (depState === undefined) {
        visit(dep);
      }
    }
    stack.pop();
    state.set(id, "done");
  };

  for (const id of byId.keys()) {
    if (!state.has(id)) visit(id);
  }
  return cycles;
}
