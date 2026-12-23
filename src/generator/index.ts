/** The generator: a verified plan in, an isolated project out (ADR-0005 to 0007). */
export { generateProject } from "./generate.js";
export type { GenerateOptions } from "./generate.js";
export { METADATA_FILE } from "./project/root.js";
export { ProjectMetadataSchema } from "./metadata.js";
export type { ProjectMetadata } from "./metadata.js";
export { abortOnSignals } from "./project/workspace.js";
export { renderGenerationReport } from "./report.js";
export { GenerationResultSchema } from "./result.js";
export type { GenerationResult, GenerationStatus } from "./result.js";
