import { bullets, firstOf, inline, table } from "../report/markdown.js";
import { completenessIn, MAX_DETAILS } from "./result.js";
import type { Completeness } from "../plan/completeness.js";
import type { GenerationResult, GenerationStatus, Limitation } from "./result.js";

const BANNERS: Record<GenerationStatus, string> = {
  generated: "**GENERATED** — the project is in its place, and its installation and every check passed.",
  "generated-with-warnings": "**GENERATED WITH WARNINGS** — the project is in its place, and its installation and every check passed. Read what is still open below.",
  "would-generate": "**DRY RUN** — nothing stops the generation so far. Nothing was written, installed or checked.",
  blocked: "**BLOCKED** — the plan or its stack does not allow a project. Nothing was written.",
  failed: "**FAILED** — no project was made.",
};

/** A path or an id as code; one that would end the code early is shown as plain text. */
const code = (value: string): string => (/[`\r\n]/.test(value) ? inline(value) : `\`${value}\``);

const NEXT: Record<Limitation["disposition"], string> = { "later-part": "built in", "later-stage": "built in", "needs-client": "the client gives it", "needs-decision": "somebody has to decide" };
const REASONS = { "not-built": "not built yet", "needs-content": "its content is missing" } as const;
const stateIn = ({ state, reason }: { state: string; reason: keyof typeof REASONS | null }): string => (reason === null ? state : `${state}: ${REASONS[reason]}`);
/** The first rows of a table, and how many more there are. */
const shortTable = (headers: string[], rows: string[][]): string[] => [...table(headers, rows.slice(0, MAX_DETAILS)), ...(rows.length > MAX_DETAILS ? ["", `and ${rows.length - MAX_DETAILS} more`] : []), ""];
const list = (ids: readonly string[]): string => firstOf(ids, 10).join(", ");

/** What the site has of its plan; a part of which there is nothing to say is left out. */
function completenessLines({ pages, capabilities, integrations, assets, content, locales }: Completeness): string[] {
  const { planned, complete, needsConfiguration, incomplete, unsupported, missing } = pages;
  const lines = ["## Pages", "", `${planned.pages} pages in ${planned.versions} versions, with ${planned.forms} forms: ${complete} complete, ${needsConfiguration} to be configured, ${incomplete} incomplete, ${unsupported} with a part that a plan alone cannot build, ${missing} missing.`, ""];
  const openPages = pages.versions.filter(({ state }) => state !== "complete");
  if (openPages.length > 0) {
    lines.push(...shortTable(["Page", "Language", "Address", "State", "Open parts"], openPages.map((version) => {
      const { page, locale, address, missingBlocks, missingForms, open, linked, entries } = version;
      const parts = [
        ...[...missingBlocks, ...missingForms].map((id) => `${id} (missing)`),
        ...open.map(({ block, state }) => `${block} (${state})`),
        ...(entries?.found === 0 ? ["it has no entry yet"] : []),
        ...(linked === false ? ["no link leads to it"] : []),
      ];
      return [page, locale, address, stateIn(version), list(parts)];
    })));
  }
  if (capabilities.length > 0) {
    lines.push("## Functions", "", ...shortTable(["Function", "State", "Pages", "Tried"], capabilities.map((one) => [one.id, stateIn(one), list(one.pages), one.evidence === "not-tried" ? "no" : `${one.evidence === "in-this-project" ? "in this project" : "in trials of the engine"} (${one.by.join(", ")})`])));
  }
  if (integrations.length > 0) lines.push("## Connections", "", ...shortTable(["Connection", "Provider", "State", "Variables", "Pages"], integrations.map((one) => [one.id, one.providerId ?? "—", stateIn(one), one.variables.join(", ") || "—", list(one.pages)])));

  const texts = [...content.drafts.map((text) => ({ ...text, what: "draft" })), ...content.missing.map((text) => ({ ...text, what: `${text.what} missing` }))];
  const files = assets.needed.map(({ page, block, kind }) => `${page}, ${block}: ${kind}`);
  const languages = locales.filter(({ state }) => state !== "complete");
  if (texts.length + files.length + languages.length > 0) {
    const missingTitles = content.missing.filter(({ what }) => what === "title").length;
    lines.push(
      "## Texts, files and languages",
      "",
      ...bullets([
        `Texts: ${content.missing.length - missingTitles} missing, ${content.drafts.length} drafts; titles: ${missingTitles} missing`,
        `Files: ${assets.needed.length} places, ${assets.placed} filled${files.length > 0 ? ` (${list(files)})` : ""}`,
        ...languages.map(({ locale, state, openTexts, openTitles, interfaceWords }) => `${locale}: ${state}, ${openTexts} open texts, ${openTitles} open titles${interfaceWords ? "" : ", no words of the interface"}`),
      ], ""),
      "",
    );
    if (texts.length > 0) lines.push(...shortTable(["Page", "Part", "Language", "Open"], texts.map(({ page, block, locale, what }) => [page, block ?? "—", locale, what])));
  }
  return lines;
}

/** The result of a run as Markdown, for people. Everything that is not the engine's own text is escaped. */
export function renderGenerationReport(result: GenerationResult): string {
  const { project, plan, stack, scaffold, design, destination, secrets, checks, tests, problem } = result;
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
    const names = secrets.variables.length === 0 ? "it needs none yet" : `its variables are ${secrets.variables.map(code).join(", ")}`;
    lines.push(`- Development secrets: in \`.env\`, which Git ${secrets.ignored ? "ignores" : "does **not** ignore"}; ${names} (${code(secrets.exampleFile)})`);
  }
  if (tests !== null) lines.push(`- Unit tests of the project: ${tests.passed} of ${tests.total} passed`);
  if (result.planned !== null && completenessIn(result) === null) lines.push(`- Planned: ${result.planned.pages} pages in ${result.planned.versions} versions, with ${result.planned.forms} forms`);
  if (plan !== null) lines.push(`- Plan: ${code(plan.digest)}, contract version ${plan.schemaVersion}, planned ${plan.planningDate === null ? "without a date" : `on ${plan.planningDate}`}`);
  lines.push(`- Run: ${code(result.generationId)}, engine ${result.engineVersion}, Node.js ${code(result.node)}, ${(result.durationMs / 1000).toFixed(1)} s`);
  if (result.results !== null) lines.push(`- Result and logs: ${code(result.results)}`);
  lines.push("");

  if (problem !== null) lines.push("## Problem", "", `${inline(problem.message)} (${code(problem.code)})`, "", ...(problem.details.length > 0 ? [...bullets(problem.details, ""), ""] : []));
  if (checks.length > 0) {
    lines.push("## Checks", "", ...table(["Check", "Result", "Time"], checks.map(({ id, status, durationMs }) => [id, status, `${(durationMs / 1000).toFixed(1)} s`])), "");
    for (const { id, status, details } of checks) if (status !== "passed" && details.length > 0) lines.push(`${id}:`, "", ...bullets(details, ""), "");
  }
  const completeness = completenessIn(result);
  if (completeness !== null) lines.push(...completenessLines(completeness));
  if (result.warnings.length > 0) lines.push("## Warnings", "", ...bullets(result.warnings, ""), "");
  if (result.limitations.length > 0) lines.push("## Limitations", "", ...table(["What", "Effect", "Severity", "What happens next"], result.limitations.map(({ description, impact, severity, disposition, planned }) => [description, impact, severity, [NEXT[disposition], planned].filter(Boolean).join(" ")])), "");
  return `${lines.join("\n").trimEnd()}\n`;
}
