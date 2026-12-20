import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { parse as parseYaml } from "yaml";
import { validateBrief } from "./schema.js";
import type { BriefValidationResult } from "./schema.js";

export type BriefFormat = "yaml" | "json";

function failure(message: string): BriefValidationResult {
  return { ok: false, errors: [message], pretty: `✖ ${message}` };
}

/** Drop a leading UTF-8 byte order mark (added by Windows editors and PowerShell). */
export function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/** Parse brief text in the given format and validate it. Never throws. */
export function parseBrief(text: string, format: BriefFormat): BriefValidationResult {
  let data: unknown;
  const content = stripBom(text);
  try {
    data = format === "json" ? JSON.parse(content) : parseYaml(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failure(`${format.toUpperCase()} syntax error: ${message}`);
  }
  return validateBrief(data);
}

/** Map a file extension to a brief format; undefined when unsupported. */
function formatFromPath(path: string): BriefFormat | undefined {
  const ext = extname(path).toLowerCase();
  if (ext === ".yaml" || ext === ".yml") return "yaml";
  if (ext === ".json") return "json";
  return undefined;
}

/**
 * Read and validate a brief file (.yaml, .yml or .json). Never throws: an unsupported
 * extension, an unreadable file or a syntax error yields `ok: false` with a clear message.
 */
export function loadBriefFile(path: string): BriefValidationResult {
  const format = formatFromPath(path);
  if (format === undefined) {
    return failure(`Unsupported brief file extension for ${path}: use .yaml, .yml or .json`);
  }
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failure(`Cannot read brief file ${path}: ${message}`);
  }
  const result = parseBrief(text, format);
  if (result.ok) return result;
  return {
    ok: false,
    errors: result.errors.map((error) => `${path}: ${error}`),
    pretty: `${path}\n${result.pretty}`,
  };
}
