import { createHash } from "node:crypto";
import { RESERVED_FOLDER_NAME } from "../brief/schema.js";
import type { ProjectBrief } from "../brief/schema.js";
import { slugify } from "../knowledge/identifiers.js";
import type { ProjectPlan } from "../types.js";

/**
 * Version of the engine, written into every plan (`engineVersion`). Equal to the version in package.json
 * (checked by tests/plan-provenance.test.ts); a constant, so that planning reads no extra file.
 */
export const ENGINE_VERSION = "0.2.0";

/** Slug of a project whose name has no letter or digit that slugify can keep (e.g. a name in Cyrillic). */
const FALLBACK_PROJECT_SLUG = "project";

/**
 * The project's slug: `project.slug` when the brief sets it, otherwise derived from the project name
 * ("Piekarnia Złoty Kłos" -> "piekarnia-zloty-klos"), with "-project" added to a name that no folder can have
 * ("Con" -> "con-project"). It names the working folder of the brief and the plan (out/projects/<slug>/), the
 * project's own repository (~/nexora-projects/<slug>/) and its Microsoft 365 subfolder (Clients/<slug>/). It is not
 * checked for uniqueness here: when another project already uses the slug, the brief sets `project.slug`.
 */
export function projectSlug(brief: ProjectBrief): string {
  if (brief.project.slug !== undefined) return brief.project.slug;
  const slug = slugify(brief.project.name, FALLBACK_PROJECT_SLUG);
  return RESERVED_FOLDER_NAME.test(slug) ? `${slug}-project` : slug;
}

/** The value with the keys of every object sorted, so that key order does not change its JSON text. */
function withSortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withSortedKeys);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, withSortedKeys(item)]),
  );
}

/** The value as JSON with sorted keys and no whitespace: equal content gives equal text. */
export const canonicalJson = (value: unknown): string => JSON.stringify(withSortedKeys(value)) ?? "undefined";

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/**
 * Digest of a validated brief (as validateBrief returns it, or `plan.brief`): the SHA-256, in lower-case
 * hex, of its canonical JSON (object keys sorted, no whitespace, absent fields left out, UTF-8). Two
 * briefs have the same digest when they differ only in key order, file format or what validation
 * normalizes; an edited value gives another digest.
 */
export function digestBrief(brief: ProjectBrief): string {
  return sha256(canonicalJson(brief));
}

/**
 * Digest of a plan, made like that of a brief: a generated project records which plan it was made from. Compute it on the
 * plan that verifyPlan returns.
 */
export const digestPlan = (plan: ProjectPlan): string => sha256(canonicalJson(plan));
