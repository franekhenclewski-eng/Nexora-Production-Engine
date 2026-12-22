import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_REGISTRY_PATH,
  documentsForWorkflows,
  loadDocumentsRegistry,
} from "../src/integrations/documents.js";
import type { PlannedWorkflow } from "../src/types.js";

const rawRegistry = JSON.parse(readFileSync(DEFAULT_REGISTRY_PATH, "utf8")) as Record<string, unknown> & {
  templates: Array<Record<string, unknown>>;
};

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writeRegistry(content: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "nexora-docs-"));
  tempDirs.push(dir);
  const path = join(dir, "registry.json");
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

function workflow(id: string, clientDocuments: string[]): PlannedWorkflow {
  return {
    id,
    name: id,
    phase: "intake",
    mode: "reuse",
    notes: [],
    steps: ["step"],
    outputs: [],
    validation: [],
    agents: [],
    skills: [],
    dependsOn: [],
    clientDocuments,
    generated: false,
  };
}

describe("loadDocumentsRegistry", () => {
  it("resolves the default path to the repository registry file", () => {
    expect(DEFAULT_REGISTRY_PATH.replace(/\\/g, "/")).toMatch(/integrations\/microsoft365\/nexora-documents\.json$/);
  });

  it("loads the real registry and matches the JSON (without $comment)", () => {
    const registry = loadDocumentsRegistry();
    const { $comment: _comment, ...expected } = rawRegistry;
    expect(registry).toEqual(expected);
    expect(registry).not.toHaveProperty("$comment");
    expect(registry.provider).toBe("microsoft-365");
    expect(registry.folder.name).toBe("Nexora documents");
    expect(registry.templates).toHaveLength(10);
  });

  it("has unique template ids and Word file names", () => {
    const registry = loadDocumentsRegistry();
    const ids = registry.templates.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of registry.templates) expect(template.fileName).toMatch(/\.(docx|dotx)$/);
  });

  it("throws on duplicate template ids", () => {
    const first = rawRegistry.templates[0];
    const path = writeRegistry({ ...rawRegistry, templates: [...rawRegistry.templates, first] });
    expect(() => loadDocumentsRegistry(path)).toThrow(/Duplicate template id "client-brief-questionnaire"/);
  });

  it("throws a prettified error for schema violations", () => {
    const path = writeRegistry({ ...rawRegistry, provider: "google-drive" });
    expect(() => loadDocumentsRegistry(path)).toThrow(/Invalid documents registry[\s\S]*provider/);
  });

  it("rejects an unknown stage and a non-Word file name", () => {
    const badStage = writeRegistry({
      ...rawRegistry,
      templates: [{ ...rawRegistry.templates[0], stage: "sales" }],
    });
    expect(() => loadDocumentsRegistry(badStage)).toThrow(/stage/);
    const badFile = writeRegistry({
      ...rawRegistry,
      templates: [{ ...rawRegistry.templates[0], fileName: "offer.pdf" }],
    });
    expect(() => loadDocumentsRegistry(badFile)).toThrow(/fileName/);
  });

  it("rejects unknown top-level keys (no credentials may sneak in)", () => {
    const path = writeRegistry({ ...rawRegistry, accessToken: "x" });
    expect(() => loadDocumentsRegistry(path)).toThrow(/accessToken/);
  });

  it("throws for invalid JSON and missing files", () => {
    expect(() => loadDocumentsRegistry(writeRegistry("{ not json"))).toThrow(/Cannot read documents registry/);
    expect(() => loadDocumentsRegistry(join(tmpdir(), "nexora-missing-registry.json"))).toThrow(
      /Cannot read documents registry/,
    );
  });
});

describe("documentsForWorkflows", () => {
  const registry = loadDocumentsRegistry();

  it("returns templates in workflow order, deduplicated", () => {
    const docs = documentsForWorkflows(registry, [
      workflow("a", ["service-agreement", "client-brief-questionnaire"]),
      workflow("b", ["design-approval", "service-agreement"]),
    ]);
    expect(docs.map((d) => d.id)).toEqual(["service-agreement", "client-brief-questionnaire", "design-approval"]);
  });

  it("returns an empty list when no workflow needs documents", () => {
    expect(documentsForWorkflows(registry, [])).toEqual([]);
    expect(documentsForWorkflows(registry, [workflow("a", [])])).toEqual([]);
  });

  it("throws when a workflow references an unknown template", () => {
    expect(() => documentsForWorkflows(registry, [workflow("intake", ["nda"])])).toThrow(
      /Workflow "intake" references unknown client document template "nda"/,
    );
  });

  it("returns copies, not the registry's own objects", () => {
    const [doc] = documentsForWorkflows(registry, [workflow("a", ["change-request"])]);
    expect(doc).toEqual(registry.templates.find((t) => t.id === "change-request"));
    expect(doc).not.toBe(registry.templates.find((t) => t.id === "change-request"));
  });
});
