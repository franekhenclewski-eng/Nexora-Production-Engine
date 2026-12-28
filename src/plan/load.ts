import { jsonSyntaxError, readTextFile } from "../input/text-file.js";
import { firstOf, PLAN_HEADING, shorten } from "../report/markdown.js";
import type { ProjectPlan } from "../types.js";
import { verifyPlan } from "./verify.js";

/**
 * Largest plan file loadPlanFile reads: 16 MiB. A plan repeats the text of its brief (a file of at most 1 MiB) about
 * six times, and JSON escapes some characters. The list of pages does not grow with that text but with features times
 * languages. Only a site far beyond the limit of `site-size` can pass 16 MiB, such as 200 features in 200 languages that each add
 * a form and a map, or that each give a title where the languages have long private tags: its plan is blocked anyway, and here it is refused as too large (docs/architecture/OVERVIEW.md, "Planning time").
 */
export const MAX_PLAN_FILE_BYTES = 16 * 1024 * 1024;

/** Most problems of one plan that are listed; a file can be wrong in hundreds of thousands of places. */
const MAX_LISTED_PROBLEMS = 20;
/** Longest text of one of them; an id in a file can be as long as the file. */
const MAX_PROBLEM_LENGTH = 500;

/**
 * Result of loadPlanFile. A failure says why: `"load"` when the file could not be read as UTF-8 text, `"invalid"`
 * when its content is not a plan of this engine. A blocked plan is a true one: the caller checks `readiness`.
 */
export type PlanLoadResult = { ok: true; plan: ProjectPlan } | { ok: false; reason: "load" | "invalid"; problems: string[] };

const invalid = (...problems: string[]): PlanLoadResult => ({ ok: false, reason: "invalid", problems });

/**
 * Read a JSON plan file for a program that builds from it, and check it with verifyPlan. Never throws. The plan
 * returned is the one the engine makes of the embedded brief, never the file's, so the file is read once and what
 * happens to it afterwards does not matter. For the same reason a key that occurs twice is harmless: JSON.parse takes
 * the last value, that one is checked, and the other is never used.
 */
export function loadPlanFile(path: string): PlanLoadResult {
  const read = readTextFile(path, { what: "Plan file", maxBytes: MAX_PLAN_FILE_BYTES });
  if (!read.ok) return { ok: false, reason: "load", problems: [read.error] };
  const { text } = read;
  if (text.trim() === "") return invalid(`${path} is empty`);
  if (text.startsWith(PLAN_HEADING)) {
    return invalid(`${path} is the Markdown report of a plan: write the plan with "nexora plan <brief> --format json --out <file>"`);
  }
  if (!/^\s*\{/.test(text)) {
    return invalid(`${path} does not start with a JSON object: write the plan with --out, as "npm run" prints its own lines before the output`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    // The parser's message quotes the text, which holds the client's brief.
    return invalid(`${path} is not valid JSON${error instanceof SyntaxError ? jsonSyntaxError(error, text) : ""}`);
  }
  const result = verifyPlan(value);
  if (result.ok) return result;
  return invalid(...firstOf(result.problems.map((problem) => shorten(problem, MAX_PROBLEM_LENGTH)), MAX_LISTED_PROBLEMS));
}
