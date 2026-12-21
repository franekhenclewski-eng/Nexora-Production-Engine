import { z } from "zod";
import { PROJECT_TYPES } from "../types.js";

/**
 * Website address of the client's current site. People usually write it without a scheme
 * ("www.example.com"), so "https://" is added when no "scheme://" is present; afterwards only
 * http(s) URLs with a dotted host name (or localhost) and no credentials are accepted — never
 * javascript:, mailto:, file: or similar values.
 */
const WebsiteUrlSchema = z.preprocess(
  (value) =>
    typeof value === "string" && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim()) ? `https://${value.trim()}` : value,
  z
    .string()
    .trim()
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          (url.protocol === "http:" || url.protocol === "https:") &&
          url.username === "" &&
          url.password === "" &&
          (url.hostname === "localhost" || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname))
        );
      } catch {
        return false;
      }
    }, "must be a website address (http or https), e.g. https://example.com or www.example.com"),
);

/** BCP 47 language tag, canonicalized ("EN" -> "en", "en-gb" -> "en-GB"); invalid tags are rejected. */
const LocaleSchema = z
  .string()
  .trim()
  .min(2)
  .transform((tag, ctx) => {
    try {
      const [canonical] = Intl.getCanonicalLocales(tag);
      if (canonical !== undefined) return canonical;
    } catch {
      // reported below
    }
    ctx.addIssue({ code: "custom", message: `"${tag}" is not a valid BCP 47 language tag (e.g. "pl", "en-GB")` });
    return z.NEVER;
  });

/**
 * The minimal project brief (NEXORA principle: minimal project intake).
 *
 * Only five things are required: project name, purpose, primary outcome, primary audience and at
 * least one essential feature. Everything else is optional — NEXORA analyses the gaps and documents
 * assumptions instead of asking repeated questions.
 */
export const ProjectBriefSchema = z
  .object({
    project: z
      .object({
        name: z.string().trim().min(1, "project.name is required"),
        purpose: z.string().trim().min(1, "project.purpose is required"),
        type: z.enum(PROJECT_TYPES).optional(),
        /** BCP 47 language tags, e.g. ["pl", "en"]. First entry is the primary locale. */
        locales: z.array(LocaleSchema).min(1).optional(),
      })
      .strict(),
    business: z
      .object({
        name: z.string().trim().min(1).optional(),
        industry: z.string().trim().min(1).optional(),
        brandContext: z.string().trim().min(1).optional(),
        existingWebsite: WebsiteUrlSchema.optional(),
        /** Informational only: validated, but no planning rule reads it, so it does not change the plan. */
        competitors: z.array(z.string().trim().min(1)).optional(),
      })
      .strict()
      .optional(),
    goals: z
      .object({
        primaryOutcome: z.string().trim().min(1, "goals.primaryOutcome is required"),
        kpis: z.array(z.string().trim().min(1)).optional(),
      })
      .strict(),
    audience: z
      .object({
        primary: z.string().trim().min(1, "audience.primary is required"),
        regions: z.array(z.string().trim().min(1)).optional(),
      })
      .strict(),
    features: z.array(z.string().trim().min(1)).min(1, "at least one essential feature is required"),
    constraints: z
      .object({
        budgetTier: z.enum(["low", "medium", "high"]).optional(),
        /** ISO date (YYYY-MM-DD). */
        deadline: z.iso.date().optional(),
        preferredStack: z.string().trim().min(1).optional(),
        hosting: z.string().trim().min(1).optional(),
        mustUse: z.array(z.string().trim().min(1)).optional(),
      })
      .strict()
      .optional(),
    assets: z
      .object({
        logo: z.boolean().optional(),
        brandGuidelines: z.boolean().optional(),
        content: z.enum(["ready", "partial", "none"]).optional(),
        /**
         * Informational only: validated, but no planning rule reads it (content readiness comes from
         * `content`), so it does not change the plan.
         */
        images: z.enum(["ready", "partial", "none"]).optional(),
      })
      .strict()
      .optional(),
    notes: z.string().optional(),
  })
  .strict();

export type ProjectBrief = z.infer<typeof ProjectBriefSchema>;

export type BriefValidationResult =
  | { ok: true; brief: ProjectBrief }
  | { ok: false; errors: string[]; pretty: string };

/** Validate unknown input (parsed YAML/JSON) as a ProjectBrief. Never throws. */
export function validateBrief(input: unknown): BriefValidationResult {
  const result = ProjectBriefSchema.safeParse(input);
  if (result.success) return { ok: true, brief: result.data };
  const errors = result.error.issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  return { ok: false, errors, pretty: z.prettifyError(result.error) };
}
