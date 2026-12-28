import type {
  ClientDocumentTemplate,
  ExternalDependency,
  FormPurpose,
  NavigationPlace,
  PageAccess,
  NormalizedFeature,
  PageType,
  PlannedBlock,
  PlannedPage,
  PlannedWorkflow,
  ProjectPlan,
  Readiness,
  SiteSource,
  StackRecommendation,
} from "../types.js";
import { closesSiteOnly, statesIndexing, surelyClosed } from "../analysis/access.js";
import { unreadTopics } from "../analysis/gaps.js";
import { isRefused, statesLanguage } from "../analysis/pages.js";
import { MAX_HEADER_ENTRIES } from "../knowledge/pages.js";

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
 * Characters that open inline Markdown anywhere in a line: links and images ([ ] ( ) !), code spans
 * (`), emphasis (* _), GFM strikethrough (~, single or double, as GitHub renders both), and the
 * backslash itself, so a backslash from the brief cannot cancel the escape of the character after it.
 */
const INLINE_ACTIVE = /[\\[\]()!`*_~]/g;

/** An "&" that starts an HTML entity ("&copy;", "&#x202E;"), which Markdown would decode; a lone "&" stays as typed. */
const ENTITY_AMPERSAND = /&(?=(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]*);)/gi;

/**
 * Escape brief-derived text so it renders literally within a line: line breaks are flattened so the
 * text cannot start new blocks, the INLINE_ACTIVE characters are backslash-escaped so links, images,
 * emphasis, strikethrough and code spans show as typed, and "<" and entity-shaped "&" are
 * HTML-encoded so raw HTML, <autolinks> and entities are shown, not rendered. Web addresses are shown
 * as typed but are not links: GitHub autolinks a bare "https://" or "www." and would take the
 * backslashes of the other escapes into the link's text and target, so the ":" before "//" and the dot
 * after "www" are escaped. Letters (diacritics included), digits, hyphens and other dots are left
 * unchanged.
 */
function text(value: string): string {
  return value
    .replace(LINE_BREAKS, " ")
    .replace(ENTITY_AMPERSAND, "&amp;")
    .replace(INLINE_ACTIVE, "\\$&")
    .replace(/:(?=\/\/)/g, "\\:")
    .replace(/(www)\./gi, "$1\\.")
    .replace(/</g, "&lt;");
}

/**
 * Escape brief-derived text for inline use outside tables (headings, bullets, the title and the
 * purpose line): text() escaping, then a leading block marker (#, >, -, +, 1.) is backslash-escaped,
 * and so is a final run of "#" after a space, which would close a heading and disappear.
 */
export function inline(value: string): string {
  return text(value)
    .trim()
    .replace(LEADING_BLOCK_MARKER, (_match, space: string, marker: string) =>
      /^\d/.test(marker) ? `${space}${marker.slice(0, -1)}\\${marker.slice(-1)}` : `${space}\\${marker}`,
    )
    .replace(/(\s)(#+)$/, "$1\\$2");
}

/**
 * A table cell the engine composes on purpose, such as "Title (`id`)" or "**yes**": its Markdown
 * stays live, so every brief-derived part of it must already be escaped with text().
 */
interface MarkdownCell {
  markdown: string;
}

type Cell = string | MarkdownCell;

const markdown = (value: string): MarkdownCell => ({ markdown: value });

/** A backslash escape, kept as it is, or a pipe that no backslash escapes yet. */
const ESCAPED_OR_PIPE = /\\[\s\S]|\|/g;

/**
 * Render a Markdown table cell: a plain string gets text() escaping; in every cell pipes are escaped
 * and line breaks flattened so the value stays in its column.
 */
function cell(value: Cell): string {
  const rendered = typeof value === "string" ? text(value) : value.markdown;
  return rendered
    .replace(ESCAPED_OR_PIPE, (match) => (match === "|" ? "\\|" : match))
    .replace(LINE_BREAKS, " ")
    .trim();
}

/** A Markdown table; the headers are the engine's own text, so they are not escaped beyond pipes. */
export function table(headers: string[], rows: Cell[][]): string[] {
  return [
    `| ${headers.map((header) => cell(markdown(header))).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
  ];
}

/** The first lines of a list and, when there are more, how many. */
export function firstOf(lines: readonly string[], max: number): string[] {
  return [...lines.slice(0, max), ...(lines.length > max ? [`and ${lines.length - max} more`] : [])];
}

/** A text, cut after `max` characters with "…"; half a character, as such a cut can leave one, becomes the replacement character. */
export const shorten = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text).replace(/\p{Surrogate}/gu, "\ufffd");

export function bullets(items: string[], empty: string): string[] {
  return items.length > 0 ? items.map((item) => `- ${inline(item)}`) : [`_${empty}_`];
}

/** Framework cell: the framework, with the brief field that chose it when it overrode the rules. */
function frameworkLabel(stack: StackRecommendation): Cell {
  if (!stack.overridden) return stack.framework;
  return stack.frameworkSource === "mustUse"
    ? markdown(`${text(stack.framework)} (required by constraints.mustUse)`)
    : markdown(`${text(stack.framework)} (client preference)`);
}

/** What the site needs from its hosting; static files are no promise for a framework the engine does not know. */
function siteRuntime({ runtime, frameworkId }: StackRecommendation): string {
  if (runtime === "server") return "server or serverless functions";
  return frameworkId === null ? "static files, unless the framework needs a server" : "static files";
}

/** What the plan does with a wish about the search engines. The wording alone does not tell: another wish can have settled it. */
function indexingHandling({ profile, gaps }: ProjectPlan): string {
  if (profile.indexing === "refused") return "not listed by search engines";
  const isAsked = gaps.some(({ id, question }) => id === "site-access" && question.includes("are search engines to leave out the site"));
  return isAsked ? "asked about: may search engines list the site" : "search engines may list the site";
}

/** How a feature is delivered: catalog workflows (capabilities), a standard page, the site's language, custom, or not at all. */
function featureHandling(feature: NormalizedFeature, plan: ProjectPlan): string {
  if (isRefused(feature)) return "excluded (negated in the brief)";
  if (feature.custom) return "**custom** (bespoke workflow)";
  if (feature.standardPage) {
    if (statesLanguage(feature)) return "site language (see Locales)";
    if (statesIndexing(feature)) return indexingHandling(plan);
    if (closesSiteOnly(feature)) return "decides who may see the pages";
    return `standard page (core-development)${surelyClosed(feature) ? ", not open to everybody" : ""}`;
  }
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
      markdown(`${text(dep.title)} (\`${dep.id}\`)`),
      dep.kind,
      dep.cost,
      dep.requiresUser ? markdown("**yes**") : "no",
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
  const executedWith: string[] = [];
  if (workflow.agents.length > 0) executedWith.push(`Agents: ${workflow.agents.map(text).join(", ")}`);
  if (workflow.skills.length > 0) executedWith.push(`Skills: ${workflow.skills.map(text).join(", ")}`);
  if (executedWith.length > 0) lines.push(executedWith.join(" · "), "");
  if (workflow.notes.length > 0) {
    lines.push("Adaptation notes:", "", ...bullets(workflow.notes, ""), "");
  }
  lines.push("Steps:", "", ...workflow.steps.map((step, i) => `${i + 1}. ${inline(step)}`), "");
  if (workflow.outputs.length > 0) {
    lines.push("Outputs:", "", ...bullets(workflow.outputs, ""), "");
  }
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
        markdown(`${text(doc.title)} (\`${doc.id}\`)`),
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
 * Says that the brief has notes and what they are read for, but not what they say: the report is passed on, and notes
 * are where a client writes a password or a private remark, which no rule finds reliably (GF-0113).
 */
function renderNotes(notes: string | undefined): string[] {
  if ((notes ?? "").trim() === "") return [];
  return [
    "## Notes from the brief",
    "",
    "The brief has notes. They are not repeated here, because they may hold something private; they are in the brief itself. The notes are read only for a redesign or migration, the platform being left and the language the brief is written in; any other requirement there gives at most a question and is planned only when the features, the constraints or the locales of the brief list it.",
    "",
  ];
}

/** How the client reads the types and the purposes of `site`. */
const PAGE_TYPE_NAMES: Readonly<Record<PageType, string>> = {
  home: "start page",
  content: "content",
  collection: "list with a page for each entry",
  entry: "page of one entry",
  function: "function",
  legal: "legal text, a draft until the client approves it",
};
const NAVIGATION_NAMES: Readonly<Record<NavigationPlace, string>> = { primary: "menu", footer: "footer", none: "none" };
const ACCESS_NAMES: Readonly<Record<PageAccess, string>> = { public: "everybody", guests: "guests with the password", accounts: "people with an account" };
const FORM_PURPOSE_NAMES: Readonly<Record<FormPurpose, string>> = {
  enquiry: "a message that the client answers",
  application: "an application, such as for a job, a place or a course",
  "sign-up": "an address for a mailing or waiting list",
  order: "an order",
  quote: "a request for a price",
  reservation: "a request to keep or book something, confirmed by the client",
  reply: "an answer to an invitation or a question of the client",
  contribution: "a text that the client reads before it is published",
  report: "a notice to the client that is not published",
};

/** Addresses shown of one page; a site can have many languages. */
const MAX_SHOWN_ADDRESSES = 4;

/** The address of a page as visitors see it: "/" for the first language, "/de/" before the others. */
const siteAddress = (locale: string, path: string, locales: readonly string[]): string =>
  `/${[...(locale === locales[0] ? [] : [locale.toLowerCase()]), ...(path === "" ? [] : [path])].map((part) => `${part}/`).join("")}`;

function renderSite({ site, features, profile }: ProjectPlan): string[] {
  const { locales } = profile;
  const reason = (source: SiteSource): string =>
    source.from === "feature" ? `"${text(features[source.feature]?.source ?? "")}"` : source.from === "legal" ? "personal data (privacy policy)" : source.from === "capability" ? `the capability ${source.capability}` : "the site itself";
  const title = (page: PlannedPage): string => {
    const known = page.versions.find((version) => version.title !== null)?.title;
    return `${known === undefined || known === null ? (page.type === "entry" ? "_title of the entry_" : "_title open_") : text(known)} (\`${page.id}\`)`;
  };
  const name = ({ id, kind }: PlannedBlock): string => (id === kind ? kind : `${kind} \`${id}\``);
  const needed = ({ needs }: PlannedBlock): string => (needs.length > 0 ? ` (needs ${needs.map((need) => `\`${need}\``).join(", ")})` : "");
  const block = (one: PlannedBlock): string => `${name(one)}${needed(one)}`;
  /** With its title: on a site of one page the menu leads to the sections, so the client has to see what they are called. */
  const section = (one: PlannedBlock): string => {
    const known = one.titles.find((version) => version.title !== null)?.title;
    return `${name(one)}${known === undefined || known === null ? (isSection(one) ? " _title open_" : "") : ` "${text(known)}"`}${needed(one)}`;
  };
  /** The introduction, and what has no heading, is no section that a menu can name. */
  const isSection = ({ id, titles }: PlannedBlock): boolean => id !== "introduction" && titles.length > 0;
  const onePage = profile.type === "landing-page";
  const restricted = site.pages.some(({ access }) => access !== "public");
  const lines = [
    "## Pages",
    "",
    "The whole list: a page that is not here is not built. The project also has a page for an address that does not exist.",
    "",
    ...table(
      ["Page", "Type", "Navigation", ...(restricted ? ["Open to"] : []), "Addresses", "Built for", "Holds"],
      site.pages.map((page) => [
        markdown(title(page)),
        PAGE_TYPE_NAMES[page.type],
        NAVIGATION_NAMES[page.navigation],
        ...(restricted ? [ACCESS_NAMES[page.access]] : []),
        markdown(firstOf(page.versions.map(({ locale, path }) => `\`${siteAddress(locale, path, locales)}\``), MAX_SHOWN_ADDRESSES).join(", ")),
        markdown(page.sources.map(reason).join("; ")),
        markdown(page.blocks.map(onePage && page.type === "home" ? section : block).join(", ")),
      ]),
    ),
    "",
  ];
  const notes: string[] = [];
  const names = (pages: readonly PlannedPage[]): string => pages.map(title).join(", ");
  if (site.everywhere.length > 0) notes.push(`On every page: ${site.everywhere.map(block).join(", ")}.`);
  if (profile.indexing === "refused") notes.push("Search engines: the site is not to be listed (`noindex`, no sitemap).");
  else if (restricted) notes.push("Search engines: the pages that are not open to everybody are not listed.");
  const beyond = site.pages.filter(({ navigation }) => navigation === "primary").slice(MAX_HEADER_ENTRIES);
  if (beyond.length > 0) notes.push(`The header has room for ${MAX_HEADER_ENTRIES} entries, so these stand in the footer only: ${names(beyond)}.`);
  const sections = onePage ? site.pages.filter(({ type }) => type === "home").flatMap(({ blocks }) => blocks.filter(isSection)).length : 0;
  const entries = sections + site.pages.filter(({ navigation }) => navigation === "primary").length;
  if (sections > 0 && entries > MAX_HEADER_ENTRIES) notes.push(`The header has room for ${MAX_HEADER_ENTRIES} entries, and the site has ${entries} sections and pages for it: not all of them can stand there.`);
  const isOpen = (versions: readonly { title: string | null }[]): boolean => versions.some((version) => version.title === null);
  const open = site.pages.flatMap((page) => {
    const itself = page.type !== "entry" && isOpen(page.versions);
    // A block that is called as its page is named with it.
    const same = ({ titles }: PlannedBlock): boolean => itself && titles.every(({ title: said }, at) => said === page.versions[at]?.title);
    const blocks = page.blocks.filter((one) => isSection(one) && isOpen(one.titles) && !same(one));
    return [...(itself ? [title(page)] : []), ...blocks.map((one) => `${name(one)} on ${title(page)}`)];
  });
  if (open.length > 0) notes.push(`The client gives the title, which is not known in every language, of ${open.join(", ")}.`);
  const worded = site.pages.filter(({ topic }) => topic === null);
  if (worded.length > 0) notes.push(`The address comes from the words of the feature and changes with them: ${names(worded)}.`);
  if (notes.length > 0) lines.push(...notes.map((note) => `- ${note}`), "");
  if (site.forms.length > 0) {
    lines.push(
      "Forms, with everything that they ask visitors for (* has to be filled in):",
      "",
      ...table(["Form", "Purpose", "Fields"], site.forms.map(({ id, purpose, fields }) => [markdown(`\`${id}\``), FORM_PURPOSE_NAMES[purpose], fields.map((field) => `${field.id}${field.required ? "*" : ""}`).join(", ")])),
      "",
    );
  }
  return lines;
}

/** How the first line of every report starts. */
export const PLAN_HEADING = "# NEXORA project plan: ";

/**
 * Render a project plan as a Markdown document for the user and the delivery team.
 * Output is a pure function of the plan (it never reads the clock: every date in it comes from the plan),
 * so it can be compared between runs. The embedded brief is not rendered, only that it has notes.
 */
export function renderPlanMarkdown(plan: ProjectPlan): string {
  const { classification, design, profile, stack } = plan;
  const lines: string[] = [];

  lines.push(`${PLAN_HEADING}${inline(plan.project.name)}`, "");
  lines.push(`> ${READINESS_BANNERS[plan.readiness]}`, "");
  lines.push(`**Purpose:** ${inline(plan.project.purpose)}`, "");
  const planningDate = plan.planningDate === null ? "not given (deadline not checked)" : text(plan.planningDate);
  lines.push(
    `**Project slug:** \`${plan.project.slug}\` · **Planning date:** ${planningDate} · ` +
      `**Engine version:** ${text(plan.engineVersion)}`,
    "",
  );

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
        markdown(featureHandling(feature, plan)),
      ]),
    ),
    "",
  );

  lines.push(...renderSite(plan));

  lines.push(...renderNotes(plan.brief.notes));

  lines.push("## Blocking questions", "");
  lines.push(...bullets(plan.blockingQuestions, "None — nothing blocks the start of work."), "");

  lines.push("## Assumptions", "");
  lines.push(...bullets(plan.assumptions, "None."), "");
  const unread = unreadTopics(plan.gaps);
  if (unread.length > 0) {
    lines.push(
      `**The plan asks nothing about:** ${unread.join("; ")}. It takes it that none of these applies. If one does, it has to be settled ` +
        "with the client first, because it changes what the website may publish, sell and collect.",
      "",
    );
  }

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
        ["Framework", frameworkLabel(stack)],
        ["Language", stack.language],
        ["Styling", stack.styling],
        ["Design", `${design.character}, ${design.primaryColor === null ? "its default colours" : `the client's main colour ${design.primaryColor}`}, fonts of the visitor's system`],
        ["CMS", stack.cms ?? "none"],
        ["Data", stack.data ?? "none"],
        ["Hosting", stack.hosting],
        ["Site runtime", siteRuntime(stack)],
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
        markdown(`${text(workflow.name)} (\`${workflow.id}\`)`),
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
