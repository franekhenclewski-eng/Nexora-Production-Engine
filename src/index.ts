/**
 * NEXORA public API. The CLI (src/cli.ts) is a thin layer over these functions.
 */
export * from "./types.js";
export { ProjectBriefSchema, validateBrief } from "./brief/schema.js";
export type { BriefValidationResult, ProjectBrief } from "./brief/schema.js";
export { loadBriefFile, parseBrief } from "./brief/load.js";
export type { BriefFormat } from "./brief/load.js";
export { buildPlan } from "./plan/build.js";
export type { BuildPlanOptions } from "./plan/build.js";
export { renderPlanMarkdown } from "./report/markdown.js";
export { DEFAULT_CATALOG_DIR, loadCatalog, validateCatalog } from "./workflows/catalog.js";
export { planWorkflows } from "./workflows/planner.js";
export {
  DEFAULT_REGISTRY_PATH,
  documentsForWorkflows,
  loadDocumentsRegistry,
} from "./integrations/documents.js";
