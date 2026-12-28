/**
 * NEXORA public API. The CLI (src/cli.ts) is a thin layer over these functions.
 */
export * from "./types.js";
export {
  MAX_LIST_ITEMS,
  MAX_NOTES_LENGTH,
  MAX_STRING_LENGTH,
  ProjectBriefSchema,
  validateBrief,
} from "./brief/schema.js";
export { MAX_SLUG_LENGTH } from "./knowledge/identifiers.js";
export type { BriefValidationResult, ProjectBrief } from "./brief/schema.js";
export { loadBriefFile, MAX_BRIEF_FILE_BYTES, parseBrief } from "./brief/load.js";
export type { BriefFormat, BriefLoadResult } from "./brief/load.js";
export { buildPlan } from "./plan/build.js";
export type { BuildPlanOptions } from "./plan/build.js";
export { digestBrief, digestPlan, ENGINE_VERSION, projectSlug } from "./plan/identity.js";
export { loadPlanFile, MAX_PLAN_FILE_BYTES } from "./plan/load.js";
export type { PlanLoadResult } from "./plan/load.js";
export { readPlan } from "./plan/read.js";
export type { PlanReadResult } from "./plan/read.js";
export { verifyPlan } from "./plan/verify.js";
export { ProjectPlanSchema } from "./plan/schema.js";
export { completenessOf, CompletenessSchema, FoundPagesSchema } from "./plan/completeness.js";
export type { Completeness, FoundPages } from "./plan/completeness.js";
export { generateProject, GenerationResultSchema, METADATA_FILE, ProjectMetadataSchema, renderGenerationReport } from "./generator/index.js";
export type { GenerateOptions, GenerationResult, GenerationStatus, ProjectMetadata } from "./generator/index.js";
export { renderPlanMarkdown } from "./report/markdown.js";
export { DEFAULT_CATALOG_DIR, loadCatalog, validateCatalog } from "./workflows/catalog.js";
export { planWorkflows } from "./workflows/planner.js";
export {
  DEFAULT_REGISTRY_PATH,
  documentsForWorkflows,
  loadDocumentsRegistry,
} from "./integrations/documents.js";
