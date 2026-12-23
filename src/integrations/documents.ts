import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { stripBom } from "../input/text-file.js";
import { KEBAB_CASE_ID } from "../knowledge/identifiers.js";
import { WORKFLOW_PHASES } from "../types.js";
import type { ClientDocumentTemplate, DocumentsRegistry, PlannedWorkflow } from "../types.js";
import type { AssertAssignable } from "../workflows/schema.js";

/**
 * Absolute path of the bundled registry of the Microsoft 365 "Nexora documents" folder
 * (<repo>/integrations/microsoft365/nexora-documents.json). Resolves identically from
 * src/integrations/documents.ts (tsx/vitest) and dist/integrations/documents.js (compiled build).
 */
export const DEFAULT_REGISTRY_PATH: string = fileURLToPath(
  new URL("../../integrations/microsoft365/nexora-documents.json", import.meta.url),
);

const nonEmptyString = z.string().trim().min(1);

export const ClientDocumentTemplateSchema = z.strictObject({
  id: z.string().regex(KEBAB_CASE_ID, "template id must be kebab-case"),
  title: nonEmptyString,
  purpose: nonEmptyString,
  stage: z.enum(WORKFLOW_PHASES),
  fileName: z.string().regex(/^[^/\\]+\.(docx|dotx)$/i, "fileName must be a Word .docx/.dotx file name"),
  status: z.enum(["pending-template", "available"]),
});

/**
 * Schema of integrations/microsoft365/nexora-documents.json. Holds identifiers only (never
 * credentials). The top-level "$comment" is accepted and dropped from the parsed result.
 */
export const DocumentsRegistrySchema = z
  .strictObject({
    $comment: z.string().optional(),
    provider: z.literal("microsoft-365"),
    folder: z.strictObject({
      name: nonEmptyString,
      driveType: z.enum(["personal", "business"]),
      driveId: nonEmptyString,
      itemId: nonEmptyString,
      uri: nonEmptyString,
      webUrl: z.url(),
      pathFromDriveRoot: nonEmptyString,
      verifiedAt: z.iso.date(),
      contentsAtVerification: nonEmptyString,
    }),
    connector: z.strictObject({
      name: nonEmptyString,
      surface: nonEmptyString,
      requiredScopes: z.array(nonEmptyString),
    }),
    templates: z.array(ClientDocumentTemplateSchema),
  })
  .superRefine((registry, ctx) => {
    const seen = new Set<string>();
    registry.templates.forEach((template, index) => {
      if (seen.has(template.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["templates", index, "id"],
          message: `Duplicate template id "${template.id}"`,
        });
      }
      seen.add(template.id);
    });
  })
  .transform(({ $comment: _comment, ...registry }) => registry);

/**
 * Compile-time guarantee, in both directions, that the schema and the shared contract describe the same
 * registry. Assignability does not see an optional field that only one side has; the exact type equality
 * check in tests/shared-definitions.test.ts does.
 */
export type _DocumentsRegistryContractCheck = AssertAssignable<
  z.output<typeof DocumentsRegistrySchema>,
  DocumentsRegistry
>;
export type _DocumentsRegistryTypeCheck = AssertAssignable<
  DocumentsRegistry,
  z.output<typeof DocumentsRegistrySchema>
>;

/**
 * Load and validate the documents registry. Throws an Error naming the file when it cannot be
 * read, is not valid JSON, or does not match the schema (prettified issues).
 */
export function loadDocumentsRegistry(path: string = DEFAULT_REGISTRY_PATH): DocumentsRegistry {
  let raw: unknown;
  try {
    raw = JSON.parse(stripBom(readFileSync(path, "utf8")));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read documents registry ${path}: ${message}`, { cause: error });
  }
  const result = DocumentsRegistrySchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid documents registry ${path}:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

/**
 * Client-document templates needed by the planned workflows: in workflow order, then in the order
 * each workflow lists them, without duplicates. Throws when a workflow references a template id
 * that is not registered (the catalog and the registry must stay in sync).
 */
export function documentsForWorkflows(
  registry: DocumentsRegistry,
  workflows: PlannedWorkflow[],
): ClientDocumentTemplate[] {
  const byId = new Map(registry.templates.map((template) => [template.id, template]));
  const seen = new Set<string>();
  const result: ClientDocumentTemplate[] = [];
  for (const workflow of workflows) {
    for (const id of workflow.clientDocuments) {
      const template = byId.get(id);
      if (template === undefined) {
        throw new Error(
          `Workflow "${workflow.id}" references unknown client document template "${id}" ` +
            `(not registered in the "${registry.folder.name}" registry)`,
        );
      }
      if (seen.has(id)) continue;
      seen.add(id);
      result.push({ ...template });
    }
  }
  return result;
}
