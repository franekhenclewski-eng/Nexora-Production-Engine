import type {
  ClientDocumentTemplate,
  ExternalDependency,
  NormalizedFeature,
  PlannedWorkflow,
  ProjectPlan,
  Readiness,
} from "../types.js";

/** Policy clause that governs spending money and opening accounts on the user's behalf. */
const AUTHORIZATION_POLICY = "NEXORA-OP-1 §4.1";

const READINESS_BANNERS: Record<Readiness, string> = {
  "ready-to-start": "**READY TO START** — no open requirement gaps; NEXORA can begin work immediately.",
  "ready-with-assumptions":
    "**READY WITH ASSUMPTIONS** — work starts now on the documented assumptions below; " +
    "the user may correct any of them at any time.",
  blocked:
    "**BLOCKED** — at least one decision only the user can make is missing. NEXORA continues with " +
    "the unaffected preparation, but the blocked work starts only after the blocking questions are answered.",
};

/** Runs of line terminators CommonMark (CR, LF, CRLF) or JavaScript (U+2028/2029) recognises. */
const LINE_BREAKS = /(?:\r\n|[\r\n\u2028\u2029])+/g;

/** Block-level Markdown markers that take effect at the start of a line (or of a list item). */
const LEADING_BLOCK_MARKER = /^(\s*)([#>+*=~`-]|\d+[.)])/;

/**
 * Escape brief-derived text for inline use outside tables (headings, bullets, the title and the
 * purpose line): line breaks are flattened so the text cannot start new blocks, a leading block
 * marker (#, >, -, +, *, 1.) is backslash-escaped, and "<" is HTML-encoded so raw HTML is shown,
 * not rendered.
 */
export function inline(value: string): string {
  return value
    .replace(LINE_BREAKS, " ")
    .replace(/</g, "&lt;")
    .trim()
    .replace(LEADING_BLOCK_MARKER, (_match, space: string, marker: string) =>
      /^\d/.test(marker) ? `${space}${marker.slice(0, -1)}\\${marker.slice(-1)}` : `${space}\\${marker}`,
    );
}

/** Escape a value for a Markdown table cell: pipes are escaped, line breaks flattened, "<" encoded. */
function cell(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(LINE_BREAKS, " ")
    .replace(/</g, "&lt;")
    .trim();
}

function table(headers: string[], rows: string[][]): string[] {
  return [
    `| ${headers.map(cell).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
  ];
}

function bullets(items: string[], empty: string): string[] {
  return items.length > 0 ? items.map((item) => `- ${inline(item)}`) : [`_${empty}_`];
}

/** How a feature is delivered: catalog workflows (capabilities), a standard page, custom, or not at all. */
function featureHandling(feature: NormalizedFeature): string {
  if (feature.excluded) return "excluded (negated in the brief)";
  if (feature.custom) return "**custom** (bespoke workflow)";
  if (feature.standardPage) return "standard page (core-development)";
  return "catalog workflows";
}

function percent(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

function dependencyNotes(dep: ExternalDependency): string {
  const notes: string[] = [];
  if (dep.cost === "paid" || dep.cost === "freemium") notes.push(`${dep.cost}: user authorization required`);
  if (dep.policyRef !== undefined) notes.push(dep.policyRef);
  return notes.join("; ");
}

function renderDependencies(dependencies: ExternalDependency[]): string[] {
  if (dependencies.length === 0) return ["_No external dependencies identified._"];
  const needsAuthorization = dependencies.some(
    (dep) => dep.requiresUser || dep.cost === "paid" || dep.cost === "freemium",
  );
  const lines = table(
    ["Dependency", "Kind", "Cost", "Requires user", "Needed by", "Reason", "Policy / notes"],
    dependencies.map((dep) => [
      `${dep.title} (\`${dep.id}\`)`,
      dep.kind,
      dep.cost,
      dep.requiresUser ? "**yes**" : "no",
      dep.neededBy,
      dep.reason,
      dependencyNotes(dep),
    ]),
  );
  if (needsAuthorization) {
    lines.push(
      "",
      `> Accounts, paid or potentially paid services, credentials and legal items marked above need the ` +
        `user's explicit authorization before NEXORA creates, buys or uses them (${AUTHORIZATION_POLICY}). ` +
        "Secure them early so they do not block the workflows that need them.",
    );
  }
  return lines;
}

/**
 * Ids the planner gives its generated workflows (src/workflows/planner.ts): "custom-feature-<slug>"
 * for a custom feature, and "standard-pages" for the standard pages when the catalog selected no
 * core-development; uniqueId appends "-2", "-3", ... when a catalog workflow already has the id.
 */
const GENERATED_CUSTOM_FEATURE_ID = /^custom-feature-/;
const GENERATED_STANDARD_PAGES_ID = /^standard-pages(?:-\d+)?$/;

/** What a generated workflow was generated for, by its id (see GENERATED_*_ID). */
function generatedLabel(workflow: PlannedWorkflow): string {
  if (GENERATED_CUSTOM_FEATURE_ID.test(workflow.id)) return "generated for a custom feature";
  if (GENERATED_STANDARD_PAGES_ID.test(workflow.id)) return "generated for the standard pages";
  return "generated by NEXORA (not from the catalog)";
}

function renderWorkflowSteps(workflow: PlannedWorkflow, index: number): string[] {
  const lines = [`### ${index + 1}. ${inline(workflow.name)} (\`${workflow.id}\`)`, ""];
  const meta = [`Phase: ${workflow.phase}`, `Mode: ${workflow.mode}`];
  if (workflow.generated) meta.push(generatedLabel(workflow));
  if (workflow.dependsOn.length > 0) meta.push(`Depends on: ${workflow.dependsOn.join(", ")}`);
  lines.push(`_${meta.join(" · ")}_`, "");
  if (workflow.notes.length > 0) {
    lines.push("Adaptation notes:", "", ...bullets(workflow.notes, ""), "");
  }
  lines.push("Steps:", "", ...workflow.steps.map((step, i) => `${i + 1}. ${inline(step)}`), "");
  if (workflow.validation.length > 0) {
    lines.push("Validation:", "", ...bullets(workflow.validation, ""), "");
  }
  if (workflow.clientDocuments.length > 0) {
    lines.push(`Client documents: ${workflow.clientDocuments.map((id) => `\`${id}\``).join(", ")}`, "");
  }
  return lines;
}

function renderDocuments(documents: ClientDocumentTemplate[]): string[] {
  if (documents.length === 0) return ["_No client documents required by the planned workflows._"];
  const lines = [
    `Templates from the Microsoft 365 OneDrive folder **"Nexora documents"** ` +
      "(registry: `integrations/microsoft365/nexora-documents.json`). Sending any document to a client " +
      "is an external communication and needs the user's authorization (NEXORA-OP-1 §4.4).",
    "",
    ...table(
      ["Document", "Stage", "File", "Status", "Purpose"],
      documents.map((doc) => [
        `${doc.title} (\`${doc.id}\`)`,
        doc.stage,
        doc.fileName,
        doc.status === "available" ? "available" : "pending template",
        doc.purpose,
      ]),
    ),
  ];
  if (documents.some((doc) => doc.status === "pending-template")) {
    lines.push("", "> Templates marked _pending template_ have not been uploaded to the folder yet.");
  }
  return lines;
}

/**
 * Render a project plan as a Markdown document for the user and the delivery team.
 * Output is a pure function of the plan (no timestamps), so it is safe to diff and snapshot.
 */
export function renderPlanMarkdown(plan: ProjectPlan): string {
  const { classification, profile, stack } = plan;
  const lines: string[] = [];

  lines.push(`# NEXORA project plan: ${inline(plan.project.name)}`, "");
  lines.push(`> ${READINESS_BANNERS[plan.readiness]}`, "");
  lines.push(`**Purpose:** ${inline(plan.project.purpose)}`, "");

  lines.push("## Classification", "");
  lines.push(
    `- Project type: **${classification.type}** (confidence ${percent(classification.confidence)})`,
    `- Existing website: ${classification.hasExistingSite ? "yes" : "no"}`,
    `- Locales: ${profile.locales.join(", ")}`,
    `- Budget tier: ${profile.budgetTier}`,
    `- Content readiness: ${profile.contentReadiness}`,
    `- Capabilities: ${profile.capabilities.length > 0 ? profile.capabilities.join(", ") : "none"}`,
    "",
    "Reasons:",
    "",
    ...bullets(classification.reasons, "No reasons recorded."),
    "",
  );

  lines.push("## Features", "");
  lines.push(
    ...table(
      ["Feature (from brief)", "Capabilities", "Built as"],
      plan.features.map((feature) => [
        feature.source,
        feature.capabilities.length > 0 ? feature.capabilities.join(", ") : "—",
        featureHandling(feature),
      ]),
    ),
    "",
  );

  lines.push("## Blocking questions", "");
  lines.push(...bullets(plan.blockingQuestions, "None — nothing blocks the start of work."), "");

  lines.push("## Assumptions", "");
  lines.push(...bullets(plan.assumptions, "None."), "");

  if (plan.gaps.length > 0) {
    lines.push("### Requirement gaps", "");
    lines.push(
      ...table(
        ["Gap", "Field", "Severity", "Question"],
        plan.gaps.map((gap) => [gap.id, gap.field, gap.severity, gap.question]),
      ),
      "",
    );
  }

  lines.push("## Technology stack", "");
  lines.push(
    ...table(
      ["Layer", "Choice"],
      [
        ["Framework", stack.overridden ? `${stack.framework} (client preference)` : stack.framework],
        ["Language", stack.language],
        ["Styling", stack.styling],
        ["CMS", stack.cms ?? "none"],
        ["Data", stack.data ?? "none"],
        ["Hosting", stack.hosting],
        ["Testing", stack.testing.join(", ")],
      ],
    ),
    "",
    "Rationale:",
    "",
    ...bullets(stack.rationale, "No rationale recorded."),
    "",
    "Alternatives:",
    "",
    ...bullets(stack.alternatives, "None."),
    "",
  );

  lines.push("## External dependencies", "");
  lines.push(...renderDependencies(plan.dependencies), "");

  lines.push("## Workflow plan", "");
  lines.push(
    ...table(
      ["#", "Phase", "Workflow", "Mode", "Notes"],
      plan.workflows.map((workflow, index) => [
        String(index + 1),
        workflow.phase,
        `${workflow.name} (\`${workflow.id}\`)`,
        workflow.mode,
        workflow.notes.join(" "),
      ]),
    ),
    "",
    "Modes: _reuse_ = catalog workflow as is · _configure_ = reused with project-specific configuration · " +
      "_custom_ = substantially redesigned or built for this project.",
    "",
  );
  plan.workflows.forEach((workflow, index) => lines.push(...renderWorkflowSteps(workflow, index)));

  lines.push("## Validation plan", "");
  lines.push(...bullets(plan.validationPlan, "No validation checks planned."), "");

  lines.push("## Client documents", "");
  lines.push(...renderDocuments(plan.clientDocuments), "");

  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}
