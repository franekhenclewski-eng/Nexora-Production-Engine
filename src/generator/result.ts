import { z } from "zod";
import { jsonSyntaxError } from "../input/text-file.js";
import { CompletenessSchema, FoundPagesSchema, listOf, openIn, PlannedCountsSchema } from "../plan/completeness.js";
import type { Completeness } from "../plan/completeness.js";
import { firstOf } from "../report/markdown.js";
import { DESIGN_CHARACTERS, SITE_RUNTIMES } from "../types.js";

/**
 * The checks of the harness in every project (ADR-0007), in their order. A closed list: a new one raises the schemaVersion of
 * both results below, as a reader of the version before would refuse it.
 */
export const HARNESS_CHECKS = ["project", "types", "lint", "test", "build", "links", "pages", "responsive", "design"] as const;
/** All checks of a generated project: the engine adds the clean install. */
export const PROJECT_CHECKS = ["install", ...HARNESS_CHECKS] as const;

/** Most lines that a check, and a program that failed, have in a result. */
export const MAX_DETAILS = 40;

/** What a finding of the check `project` is about; the closed list of harness/project.ts. */
export const FINDING_KINDS = ["secret", "environment-file", "guard-rail", "repository", "unreadable"] as const;
const FindingsSchema = z.array(z.object({ kind: z.enum(FINDING_KINDS), message: z.string().max(501) })).max(MAX_DETAILS);
/** The unit tests of the project; null when their number is not known, which changes no status. */
const TestsSchema = z
  .object({ total: z.int().nonnegative(), passed: z.int().nonnegative() })
  .refine(({ total, passed }) => passed <= total, { path: ["passed"], message: "is more than there are" })
  .nullable();

/** A point of the content that the client still has to settle. */
const OpenPointSchema = z.object({ id: z.string().max(300), what: z.enum(["text", "draft", "title", "description", "block"]), required: z.boolean() });

const CheckFields = {
  status: z.enum(["passed", "failed", "skipped"]),
  durationMs: z.int().nonnegative(),
  details: z.array(z.string()).max(MAX_DETAILS),
};

const ONCE = `must hold each of these once: ${HARNESS_CHECKS.join(", ")}`;
const eachOnce = (checks: readonly { id: string }[], ids: readonly string[]): boolean =>
  checks.length === ids.length && ids.every((id) => checks.some((check) => check.id === id));

const HARNESS_RESULT_VERSION = 3;
/** .harness/result.json, which `npm run verify` of a project writes. Every check stands in it, also one that did not run. */
export const HarnessResultSchema = z
  .object({
    schemaVersion: z.literal(HARNESS_RESULT_VERSION),
    status: z.enum(["passed", "failed"]),
    startedAt: z.iso.datetime(),
    node: z.string(),
    // Counted first: to judge a long list of wrong entries one by one takes seconds.
    checks: z.array(z.unknown()).length(HARNESS_CHECKS.length, { error: ONCE, abort: true }).pipe(z.array(z.object({ id: z.enum(HARNESS_CHECKS), ...CheckFields }))),
    /** Null exactly when the check `pages` is "skipped" or ended with an error of its own. */
    pages: FoundPagesSchema.nullable(),
    /** The first findings of the check `project`; empty when it passed. */
    findings: FindingsSchema,
    tests: TestsSchema,
    /** The open points of the content; null for a project that does not list them. */
    open: z.object({ required: z.int().nonnegative(), total: z.int().nonnegative(), points: listOf(OpenPointSchema, 2000) }).nullable(),
  })
  .refine(({ checks }) => eachOnce(checks, HARNESS_CHECKS), { path: ["checks"], message: ONCE })
  .refine(({ checks, status }) => (status === "passed") === checks.every((check) => check.status === "passed"), { path: ["status"], message: "does not agree with the checks" })
  .refine(({ checks, pages }) => {
    const status = checks.find(({ id }) => id === "pages")?.status;
    return status === "failed" || (status === "passed") === (pages !== null);
  }, { path: ["pages"], message: 'does not agree with the check "pages"' })
  .refine(({ checks, findings }) => findings.length === 0 || checks.find(({ id }) => id === "project")?.status !== "passed", { path: ["findings"], message: 'do not agree with the check "project"' });
export type HarnessResult = z.infer<typeof HarnessResultSchema>;

/** The result of the harness from the text of its file; refused, with the reasons, also when the exit code contradicts it. */
export function readHarnessResult(text: string, exitCode: number | null): { ok: true; result: HarnessResult } | { ok: false; problems: string[] } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, problems: [`it is not valid JSON${error instanceof SyntaxError ? jsonSyntaxError(error, text) : ""}`] };
  }
  const version = typeof value === "object" && value !== null && "schemaVersion" in value ? value.schemaVersion : undefined;
  if (typeof version === "number" && version !== HARNESS_RESULT_VERSION) return { ok: false, problems: [`it has version ${version} of the format, and this engine reads version ${HARNESS_RESULT_VERSION}`] };
  const result = HarnessResultSchema.safeParse(value);
  if (!result.success) return { ok: false, problems: firstOf(result.error.issues.map(({ path, message }) => `${path.join(".") || "(root)"}: ${message}`), 20) };
  const { status } = result.data;
  return (status === "passed") === (exitCode === 0) ? { ok: true, result: result.data } : { ok: false, problems: [`it says "${status}", but the exit code is ${exitCode}`] };
}

/**
 * - `generated`: the project stands at its place, every check passed, and it has everything that its plan asks for.
 * - `generated-with-warnings`: the same, but there is a warning, or something that the plan asks for is still open.
 * - `would-generate`: a dry run met nothing that stops the generation; nothing was written or checked.
 * - `blocked`: the plan is blocked or its stack is refused; nothing was written.
 * - `failed`: any other problem; no project was made.
 */
export const GENERATION_STATUSES = ["generated", "generated-with-warnings", "would-generate", "blocked", "failed"] as const;
export type GenerationStatus = (typeof GENERATION_STATUSES)[number];

/**
 * - `compatible`: a host the engine knows runs the project as it is built.
 * - `adapter-needed`: it runs the site once the adapter of the framework is exchanged.
 * - `unknown`: the brief gives a text that settles on no host the engine knows; the site needs only a host for static files.
 * - `unconfirmed`: the hosting may not run the server the site needs, the brief does not settle on one for it, or it may be a
 *   platform that only hosts what is built in it.
 * - `not-chosen`: the brief gives none.
 * - `incompatible`: it cannot run the site, so the plan is refused.
 */
const HostingCheckSchema = z.object({
  status: z.enum(["compatible", "adapter-needed", "unknown", "unconfirmed", "not-chosen", "incompatible"]),
  hostingId: z.string().nullable(),
  message: z.string(),
});
export type HostingCheck = z.infer<typeof HostingCheckSchema>;

const CheckResultSchema = z.object({
  id: z.enum(PROJECT_CHECKS),
  ...CheckFields,
  /** Absolute path of the redacted output; null when there is none. */
  log: z.string().nullable(),
});
export type CheckResult = z.infer<typeof CheckResultSchema>;

export const LIMITATION_IDS = [
  "hosting", "texts-missing", "functions-not-built", "functions-bespoke", "entries-missing", "pages-without-link", "pages-closed", "cms-open", "cms-source", "cms-unconnected", "cms-builder",
  "commerce-open", "commerce-unconnected", "interface-words", "must-use-open", "constraint-notes",
] as const;
export type LimitationId = (typeof LIMITATION_IDS)[number];
/** What the project does not have, or what is not settled, and what becomes of it (limitations.ts). */
export const LimitationSchema = z
  .object({
    id: z.enum(LIMITATION_IDS),
    description: z.string(),
    /** What it means for the site. */
    impact: z.string(),
    severity: z.enum(["low", "medium", "high"]),
    disposition: z.enum(["later-part", "later-stage", "needs-client", "needs-decision"]),
    /** "Stage II, Part III" or "Stage III"; null where the client or a decision is waited for. */
    planned: z.string().nullable(),
    /** Ids of the plan that it is about: pages, capabilities, bespoke functions ("feature-<index>"), dependencies, languages. */
    about: z.array(z.string()),
  })
  .refine(({ disposition, planned }) => ["later-part", "later-stage"].includes(disposition) === (planned !== null), { path: ["planned"], message: "does not agree with the disposition" });
export type Limitation = z.infer<typeof LimitationSchema>;

const { pages, capabilities, integrations, assets, content, locales } = CompletenessSchema.shape;
/** What the site has of its plan; null until the comparison has run. */
export function completenessIn({ pages, capabilities, integrations, assets, content, locales }: { [Place in keyof Completeness]: Completeness[Place] | null }): Completeness | null {
  return pages === null || capabilities === null || integrations === null || assets === null || content === null || locales === null ? null : { pages, capabilities, integrations, assets, content, locales };
}

/**
 * The outcome of a run of the generator. A part is null when the run ended before it was known. It holds the project's name,
 * but neither the brief nor its notes nor a secret value; the questions of a refused plan can quote the brief.
 */
export const GenerationResultSchema = z
  .object({
    schemaVersion: z.literal(3),
    generationId: z.string().regex(/^[0-9a-f]{12}$/),
    status: z.enum(GENERATION_STATUSES),
    dryRun: z.boolean(),
    startedAt: z.iso.datetime(),
    durationMs: z.int().nonnegative(),
    engineVersion: z.string(),
    node: z.string(),
    project: z.object({ slug: z.string(), name: z.string() }).nullable(),
    plan: z.object({ schemaVersion: z.int(), digest: z.string(), planningDate: z.string().nullable() }).nullable(),
    stack: z
      .object({
        frameworkId: z.string().nullable(),
        frameworkVersion: z.string().nullable(),
        runtime: z.enum(SITE_RUNTIMES),
        cmsId: z.string().nullable(),
        commerceId: z.string().nullable(),
        hosting: HostingCheckSchema.nullable(),
      })
      .nullable(),
    scaffold: z.object({ id: z.string(), version: z.int() }).nullable(),
    /** Null for the colour: the character's own, which the client has to approve. The notes say what became of the client's. */
    design: z.object({ character: z.enum(DESIGN_CHARACTERS), primaryColor: z.string().regex(/^#[0-9a-f]{6}$/).nullable(), notes: z.array(z.string()).max(2) }).nullable(),
    destination: z.object({ path: z.string(), created: z.boolean() }).nullable(),
    /** Paths in the project; those a dry run or a failed run would have written, too. */
    files: z.array(z.string()),
    commit: z.string().nullable(),
    /** Development secrets: the example file, whether Git ignores .env, and the names of the variables. */
    secrets: z.object({ exampleFile: z.literal(".env.example"), ignored: z.boolean(), variables: z.array(z.string()) }).nullable(),
    /** What the plan asks for; known as soon as it is read, also in a dry run. */
    planned: PlannedCountsSchema.nullable(),
    // What the built site has of it: all six are null until the comparison with the plan has run, and none is after it.
    pages: pages.nullable(),
    capabilities: capabilities.nullable(),
    integrations: integrations.nullable(),
    assets: assets.nullable(),
    content: content.nullable(),
    locales: locales.nullable(),
    checks: z.array(CheckResultSchema),
    tests: TestsSchema,
    /** What the check `project` found, each with its kind. */
    findings: FindingsSchema,
    /** Folder with this result and the logs. */
    results: z.string().nullable(),
    problem: z.object({ code: z.string(), message: z.string(), details: z.array(z.string()) }).nullable(),
    warnings: z.array(z.string()),
    limitations: z.array(LimitationSchema),
  })
  .refine((result) => completenessIn(result) !== null || Object.keys(CompletenessSchema.shape).every((place) => result[place as keyof Completeness] === null), { path: ["pages"], message: "is known together with the functions, connections, files, texts and languages" })
  .refine(
    (result) => {
      const { status, dryRun, problem, stack, scaffold, commit, destination, checks, warnings, planned } = result;
      const completeness = completenessIn(result);
      const checked = eachOnce(checks, PROJECT_CHECKS) && checks.every((check) => check.status === "passed");
      const made = !dryRun && problem === null && commit !== null && destination?.created === true && checked && planned !== null && completeness !== null;
      const isOpen = warnings.length > 0 || (completeness !== null && openIn(completeness).length > 0);
      // A project moves to its place as the last step of a run, so none that failed has one there.
      const none = commit === null && destination?.created !== true;
      // The stack is given together with its scaffold or with the refusal, also of a blocked plan; nothing fails in between.
      const refused = stack !== null && scaffold === null;
      const agrees: Record<GenerationStatus, boolean> = {
        generated: made && !isOpen,
        "generated-with-warnings": made && isOpen,
        "would-generate": none && dryRun && problem === null,
        blocked: none && problem !== null && refused,
        failed: none && problem !== null && !refused,
      };
      return agrees[status];
    },
    { path: ["status"], message: "does not agree with the dry run, the problem, the scaffold, the commit, the destination, the checks, the warnings and what is open of the plan" },
  );
export type GenerationResult = z.infer<typeof GenerationResultSchema>;
