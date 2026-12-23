import { z } from "zod";
import { jsonSyntaxError } from "../input/text-file.js";
import { SITE_RUNTIMES } from "../types.js";

/** The checks of the harness in every project (ADR-0007), in their order. */
export const HARNESS_CHECKS = ["project", "types", "lint", "test", "build", "links", "responsive"] as const;
/** All checks of a generated project: the engine adds the clean install. */
export const PROJECT_CHECKS = ["install", ...HARNESS_CHECKS] as const;

const CheckFields = {
  status: z.enum(["passed", "failed", "skipped"]),
  durationMs: z.int().nonnegative(),
  details: z.array(z.string()).max(40),
};

const eachOnce = (checks: readonly { id: string }[], ids: readonly string[]): boolean =>
  checks.length === ids.length && ids.every((id) => checks.some((check) => check.id === id));

/** .harness/result.json, which `npm run verify` of a project writes. Every check stands in it, also one that did not run. */
export const HarnessResultSchema = z
  .object({
    schemaVersion: z.literal(1),
    status: z.enum(["passed", "failed"]),
    startedAt: z.iso.datetime(),
    node: z.string(),
    checks: z.array(z.object({ id: z.enum(HARNESS_CHECKS), ...CheckFields })),
  })
  .refine(({ checks }) => eachOnce(checks, HARNESS_CHECKS), { path: ["checks"], message: `must hold each of these once: ${HARNESS_CHECKS.join(", ")}` })
  .refine(({ checks, status }) => (status === "passed") === checks.every((check) => check.status === "passed"), { path: ["status"], message: "does not agree with the checks" });
export type HarnessResult = z.infer<typeof HarnessResultSchema>;

/** The result of the harness from the text of its file; refused, with the reasons, also when the exit code contradicts it. */
export function readHarnessResult(text: string, exitCode: number | null): { ok: true; checks: HarnessResult["checks"] } | { ok: false; problems: string[] } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, problems: [`it is not valid JSON${error instanceof SyntaxError ? jsonSyntaxError(error, text) : ""}`] };
  }
  const result = HarnessResultSchema.safeParse(value);
  if (!result.success) return { ok: false, problems: result.error.issues.slice(0, 20).map(({ path, message }) => `${path.join(".") || "(root)"}: ${message}`) };
  const { status, checks } = result.data;
  return (status === "passed") === (exitCode === 0) ? { ok: true, checks } : { ok: false, problems: [`it says "${status}", but the exit code is ${exitCode}`] };
}

/**
 * - `generated`, `generated-with-warnings`: the project stands at its place and every check passed.
 * - `would-generate`: a dry run met nothing that stops the generation; nothing was written or checked.
 * - `blocked`: the plan is blocked or its stack is refused; nothing was written.
 * - `failed`: any other problem; no project was made.
 */
export const GENERATION_STATUSES = ["generated", "generated-with-warnings", "would-generate", "blocked", "failed"] as const;
export type GenerationStatus = (typeof GENERATION_STATUSES)[number];

const HostingCheckSchema = z.object({
  status: z.enum(["compatible", "unconfirmed", "not-chosen", "incompatible"]),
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

/**
 * The outcome of a run of the generator. A part is null when the run ended before it was known. It holds the project's name,
 * but neither the brief nor its notes nor a secret value.
 */
export const GenerationResultSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Also the name of the run's folder while it works. */
    generationId: z.string().regex(/^[0-9a-f]{12}$/),
    status: z.enum(GENERATION_STATUSES),
    dryRun: z.boolean(),
    startedAt: z.iso.datetime(),
    durationMs: z.int().nonnegative(),
    engineVersion: z.string(),
    node: z.string(),
    project: z.object({ slug: z.string(), name: z.string() }).nullable(),
    plan: z.object({ schemaVersion: z.int(), digest: z.string(), engineVersion: z.string(), planningDate: z.string().nullable() }).nullable(),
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
    destination: z.object({ path: z.string(), created: z.boolean() }).nullable(),
    /** Paths in the project; those a dry run or a failed run would have written, too. */
    files: z.array(z.string()),
    commit: z.string().nullable(),
    /** Development secrets: the example file, whether Git ignores .env, and the names of the variables. */
    secrets: z.object({ exampleFile: z.literal(".env.example"), ignored: z.boolean(), variables: z.array(z.string()) }).nullable(),
    checks: z.array(CheckResultSchema),
    /** Folder with this result and the logs. */
    results: z.string().nullable(),
    problem: z.object({ code: z.string(), message: z.string(), details: z.array(z.string()) }).nullable(),
    warnings: z.array(z.string()),
    limitations: z.array(z.string()),
  })
  .refine(
    ({ status, problem, commit, destination, checks }) => {
      const made = problem === null && commit !== null && destination?.created === true && eachOnce(checks, PROJECT_CHECKS) && checks.every((check) => check.status === "passed");
      return made === (status === "generated" || status === "generated-with-warnings");
    },
    { path: ["status"], message: "does not agree with the problem, the commit, the destination and the checks" },
  );
export type GenerationResult = z.infer<typeof GenerationResultSchema>;
