import { z } from "zod";
import { KEBAB_CASE_ID, MAX_SLUG_LENGTH } from "../knowledge/identifiers.js";
import { ENGINE_VERSION } from "../plan/identity.js";
import { PAGE_ACCESS, PAGE_TYPES, SITE_RUNTIMES } from "../types.js";
import type { ProjectPlan } from "../types.js";
import type { Scaffold } from "./scaffold.js";
import { projectPages } from "./structure.js";

const Id = z.string().regex(KEBAB_CASE_ID);
/** An exact version, not a range. */
const Version = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);

/**
 * nexora.project.json, which stands in every generated project and its repository: what the project is and what it was
 * made from. Nothing of the brief is in it but the name, the languages and the pages of the site; a page only by its ids and
 * addresses, which can hold words of its title. The files stay the property of the project: a later look at it reads here
 * which pages it should have.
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
  pages: z.array(z.object({
    id: Id,
    type: z.enum(PAGE_TYPES),
    /** Who may open it, as the plan says. */
    access: z.enum(PAGE_ACCESS),
    /** ":entry" in the address of the page of an entry stands for the id of one. */
    versions: z.array(z.object({ locale: z.string().min(1), address: z.string().regex(/^\/(?:[^\s/]+\/)*$/) })).min(1),
    /** Ids of its blocks, which are their ids in the HTML, and of its forms. */
    blocks: z.array(Id),
    forms: z.array(Id),
  })).min(1),
  /** Ids of the blocks that stand on every page. */
  everywhere: z.array(Id),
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
    ...projectPages(plan),
    plan: { schemaVersion: plan.schemaVersion, digest: planDigest },
    engineVersion: ENGINE_VERSION,
    scaffold: { id: scaffold.id, version: scaffold.version },
    generatedAt,
  });
}
