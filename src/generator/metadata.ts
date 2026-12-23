import { z } from "zod";
import { KEBAB_CASE_ID, MAX_SLUG_LENGTH } from "../knowledge/identifiers.js";
import { ENGINE_VERSION } from "../plan/identity.js";
import { SITE_RUNTIMES } from "../types.js";
import type { ProjectPlan } from "../types.js";
import type { Scaffold } from "./scaffold.js";

const Id = z.string().regex(KEBAB_CASE_ID);
/** An exact version, not a range. */
const Version = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);

/**
 * nexora.project.json, which stands in every generated project and its repository: what the project is and what it was
 * made from. Nothing of the brief is in it but the name and the languages of the site.
 */
export const ProjectMetadataSchema = z.object({
  schemaVersion: z.literal(1),
  slug: Id.max(MAX_SLUG_LENGTH),
  name: z.string().min(1),
  framework: z.object({ id: Id, version: Version }),
  runtime: z.enum(SITE_RUNTIMES),
  hostingId: Id.nullable(),
  cmsId: Id.nullable(),
  commerceId: Id.nullable(),
  locales: z.array(z.string().min(1)).min(1),
  /** `digest` is digestPlan of the plan. */
  plan: z.object({ schemaVersion: z.int().positive(), digest: z.string().regex(/^[0-9a-f]{64}$/) }),
  engineVersion: Version,
  scaffold: z.object({ id: Id, version: z.int().positive() }),
  generatedAt: z.iso.datetime(),
});
export type ProjectMetadata = z.infer<typeof ProjectMetadataSchema>;

export interface MetadataFacts {
  /** digestPlan of the plan. */
  planDigest: string;
  frameworkVersion: string;
  generatedAt: string;
}

export function projectMetadata(plan: ProjectPlan, scaffold: Scaffold, { planDigest, frameworkVersion, generatedAt }: MetadataFacts): ProjectMetadata {
  const { project, profile, stack } = plan;
  return ProjectMetadataSchema.parse({
    schemaVersion: 1,
    slug: project.slug,
    name: project.name,
    framework: { id: scaffold.id, version: frameworkVersion },
    runtime: stack.runtime,
    hostingId: stack.hostingId,
    cmsId: stack.cmsId,
    commerceId: stack.commerceId,
    locales: profile.locales,
    plan: { schemaVersion: plan.schemaVersion, digest: planDigest },
    engineVersion: ENGINE_VERSION,
    scaffold: { id: scaffold.id, version: scaffold.version },
    generatedAt,
  });
}
