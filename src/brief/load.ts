import { extname } from "node:path";
import { Lexer, parse as parseYaml, YAMLParseError } from "yaml";
import { jsonSyntaxError, position, readTextFile, stripBom } from "../input/text-file.js";
import { findCredential, NO_CREDENTIALS } from "./credentials.js";
import { validateBrief } from "./schema.js";
import type { BriefValidationResult, ProjectBrief } from "./schema.js";

export type BriefFormat = "yaml" | "json";

/** Largest brief file loadBriefFile reads: 1 MiB. */
export const MAX_BRIEF_FILE_BYTES = 1024 * 1024;

/**
 * Result of loadBriefFile. A failure says why: `"load"` when the file could not be loaded (unsupported
 * extension, I/O error, too large, not UTF-8 text), `"invalid"` when it was read but is not a valid brief
 * (empty, syntax error, schema error).
 */
export type BriefLoadResult =
  | { ok: true; brief: ProjectBrief }
  | { ok: false; reason: "load" | "invalid"; errors: string[]; pretty: string };

function failure(message: string): { ok: false; errors: string[]; pretty: string } {
  return { ok: false, errors: [message], pretty: `✖ ${message}` };
}

function loadFailure(message: string): BriefLoadResult {
  return { ...failure(message), reason: "load" };
}

/** True when YAML text holds nothing but blank lines, comments and document markers ("---#x" is text, not a marker). */
function yamlHasNoContent(text: string): boolean {
  return text.split(/\r\n|\r|\n/).every((line) => /^\s*(?:#.*)?$/.test(line) || /^(?:---|\.\.\.)(?:\s+#.*|\s*)$/.test(line));
}

/**
 * The comments of YAML text, each in its own line. A line of the brief without one is a "#": a label at the end of a
 * comment does not take a comment further down as its value.
 */
function yamlComments(text: string): string {
  let comments = "";
  // The lexer gives a comment as a token of its own; a scalar follows a marker or starts with its quotation mark.
  for (const token of new Lexer().lex(text)) comments += token.startsWith("#") ? token.slice(1) : token.replace(/[^\n]+/g, "");
  const lines = text.split("\n");
  return comments
    .split("\n")
    .map((comment, index) => (comment.trim() === "" && !/^\s*(?:#.*)?$/.test(lines[index] ?? "") ? "#" : comment))
    .join("\n");
}

/**
 * Where and what a syntax error is, without the piece of the brief that both parsers quote in their messages: it may
 * hold something private, and a message ends up in terminals and logs.
 */
function syntaxError(error: unknown, text: string): string {
  if (error instanceof YAMLParseError) {
    const reason = error.message.split(/ at line \d|\n/)[0] ?? "";
    // A reason with a quotation mark, a colon, a backslash or a tag repeats the text: its code says enough.
    return `${position(text, error.pos[0])}: ${/["':\\!]|version/i.test(reason) ? error.code.toLowerCase().replaceAll("_", " ") : reason}`;
  }
  if (error instanceof SyntaxError) return jsonSyntaxError(error, text);
  if (!(error instanceof ReferenceError)) return ": it cannot be read (nested too deeply?)";
  if (error.message.startsWith("Excessive alias count")) return ': too many aliases ("*name"): write the values out';
  return ': an alias ("*name") without its anchor ("&name"); put a text that starts with "*" in quotation marks';
}

/** Parse brief text in the given format and validate it. Never throws. */
export function parseBrief(text: string, format: BriefFormat): BriefValidationResult {
  let data: unknown;
  const content = stripBom(text);
  if (content.trim() === "" || (format === "yaml" && yamlHasNoContent(content))) {
    return failure(
      format === "yaml"
        ? "The brief is empty: it has no content besides whitespace and comments"
        : "The brief is empty: it has no content besides whitespace",
    );
  }
  try {
    // "error": the parser would print its warnings itself, with the line of the brief they are about.
    data = format === "json" ? JSON.parse(content) : parseYaml(content, { logLevel: "error" });
  } catch (error) {
    return failure(`${format.toUpperCase()} syntax error${syntaxError(error, content)}`);
  }
  const result = validateBrief(data);
  if (!result.ok || format === "json") return result;
  // A comment is in no field, but the file is kept and copied like the plan.
  const found = findCredential(yamlComments(content));
  return found === undefined ? result : failure(`A comment in line ${found.line} looks like it holds ${found.kind}. ${NO_CREDENTIALS}`);
}

/** Map a file extension to a brief format; undefined when unsupported. */
function formatFromPath(path: string): BriefFormat | undefined {
  const ext = extname(path).toLowerCase();
  if (ext === ".yaml" || ext === ".yml") return "yaml";
  if (ext === ".json") return "json";
  return undefined;
}

/**
 * Read and validate a brief file (.yaml, .yml or .json). Never throws: an unsupported extension, an
 * unreadable, non-regular (directory, pipe, device), too large or non-UTF-8 file (`reason: "load"`), an
 * empty file, a syntax error or a schema error (`reason: "invalid"`) yields `ok: false` with a clear message.
 */
export function loadBriefFile(path: string): BriefLoadResult {
  const format = formatFromPath(path);
  if (format === undefined) {
    return loadFailure(`Unsupported brief file extension for ${path}: use .yaml, .yml or .json`);
  }
  const read = readTextFile(path, { what: "Brief file", maxBytes: MAX_BRIEF_FILE_BYTES });
  if (!read.ok) return loadFailure(read.error);
  const result = parseBrief(read.text, format);
  if (result.ok) return result;
  return {
    ok: false,
    reason: "invalid",
    errors: result.errors.map((error) => `${path}: ${error}`),
    pretty: `${path}\n${result.pretty}`,
  };
}
