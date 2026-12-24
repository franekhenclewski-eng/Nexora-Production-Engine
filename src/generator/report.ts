import { bullets, inline, table } from "../report/markdown.js";
import type { GenerationResult, GenerationStatus } from "./result.js";

const BANNERS: Record<GenerationStatus, string> = {
  generated: "**GENERATED** — the project is in its place, and its installation and every check passed.",
  "generated-with-warnings": "**GENERATED WITH WARNINGS** — the project is in its place, and its installation and every check passed. Read the warnings below.",
  "would-generate": "**DRY RUN** — nothing stops the generation so far. Nothing was written, installed or checked.",
  blocked: "**BLOCKED** — the plan or its stack does not allow a project. Nothing was written.",
  failed: "**FAILED** — no project was made.",
};

/** A path or an id as code; one that would end the code early is shown as plain text. */
const code = (value: string): string => (/[`\r\n]/.test(value) ? inline(value) : `\`${value}\``);

/** The result of a run as Markdown, for people. Everything that is not the engine's own text is escaped. */
export function renderGenerationReport(result: GenerationResult): string {
  const { project, plan, stack, scaffold, design, destination, secrets, checks, problem } = result;
  const lines = [`# NEXORA project generation${project === null ? "" : `: ${inline(project.name)}`}`, "", `> ${BANNERS[result.status]}`, ""];

  if (project !== null) lines.push(`- Project: ${code(project.slug)}`);
  if (destination !== null) lines.push(`- ${destination.created ? "Place" : "Place it would have"}: ${code(destination.path)}`);
  if (scaffold !== null) lines.push(`- Scaffold: ${code(scaffold.id)}, version ${scaffold.version}${stack?.frameworkVersion ? ` (framework ${code(stack.frameworkVersion)}, ${stack.runtime})` : ""}`);
  if (stack?.hosting) lines.push(`- Hosting: ${stack.hosting.status} — ${inline(stack.hosting.message)}`);
  if (design !== null) {
    const colors = design.primaryColor === null ? "with its default colours, as the brief gives none; the client has to approve them" : `with the client's main colour ${code(design.primaryColor)}`;
    lines.push(`- Design: ${code(design.character)}, ${colors}`, ...design.notes.map((note) => `  - ${inline(note)}`));
  }
  if (result.commit !== null) lines.push(`- Files: ${result.files.length}, in the first commit ${code(result.commit)}`);
  else if (result.status === "would-generate") lines.push(`- Files it would write: ${result.files.length}`);
  if (secrets !== null) {
    const names = secrets.variables.length === 0 ? "it needs none yet" : `it needs ${secrets.variables.map(code).join(", ")}`;
    lines.push(`- Development secrets: in \`.env\`, which Git ${secrets.ignored ? "ignores" : "does **not** ignore"}; ${names} (${code(secrets.exampleFile)})`);
  }
  if (plan !== null) lines.push(`- Plan: ${code(plan.digest)}, contract version ${plan.schemaVersion}, planned ${plan.planningDate === null ? "without a date" : `on ${plan.planningDate}`}`);
  lines.push(`- Run: ${code(result.generationId)}, engine ${result.engineVersion}, Node.js ${code(result.node)}, ${(result.durationMs / 1000).toFixed(1)} s`);
  if (result.results !== null) lines.push(`- Result and logs: ${code(result.results)}`);
  lines.push("");

  if (problem !== null) lines.push("## Problem", "", `${inline(problem.message)} (${code(problem.code)})`, "", ...(problem.details.length > 0 ? [...bullets(problem.details, ""), ""] : []));
  if (checks.length > 0) {
    lines.push("## Checks", "", ...table(["Check", "Result", "Time"], checks.map(({ id, status, durationMs }) => [id, status, `${(durationMs / 1000).toFixed(1)} s`])), "");
    for (const { id, status, details } of checks) if (status !== "passed" && details.length > 0) lines.push(`${id}:`, "", ...bullets(details, ""), "");
  }
  if (result.warnings.length > 0) lines.push("## Warnings", "", ...bullets(result.warnings, ""), "");
  if (result.limitations.length > 0) lines.push("## Limitations", "", ...bullets(result.limitations, ""), "");
  return `${lines.join("\n").trimEnd()}\n`;
}
