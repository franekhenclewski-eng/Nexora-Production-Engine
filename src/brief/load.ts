import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { extname } from "node:path";
import { Lexer, parse as parseYaml, YAMLParseError } from "yaml";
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

/** Drop a leading UTF-8 byte order mark (added by Windows editors and PowerShell). */
export function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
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

/** " at line 3, column 7" of an offset in the text. */
function position(text: string, offset: number): string {
  const before = text.slice(0, offset).split("\n");
  return ` at line ${before.length}, column ${(before.at(-1) ?? "").length + 1}`;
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
  if (error instanceof SyntaxError) {
    const offset = /position (\d+)/.exec(error.message)?.[1];
    if (offset !== undefined) return position(text, Number(offset));
    // Without a position the message quotes the text around the error; it is looked up when it stands there once.
    const quoted = /, (\.\.\.)?"([\s\S]*?)"(?:\.\.\.)? is not valid JSON$/.exec(error.message);
    const start = quoted === null ? -1 : text.indexOf(quoted[2] ?? "");
    if (start !== -1 && start === text.lastIndexOf(quoted?.[2] ?? "")) return ` near${position(text, start).slice(3)}`;
    return /end of JSON/.test(error.message) ? ": the text ends too early" : ": a character that JSON does not allow there";
  }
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

/** Byte order marks of the encodings a brief file must not use (UTF-32 first: its LE mark starts like UTF-16's). */
const FOREIGN_BOMS: ReadonlyArray<{ encoding: string; bytes: readonly number[] }> = [
  { encoding: "UTF-32 BE", bytes: [0x00, 0x00, 0xfe, 0xff] },
  { encoding: "UTF-32 LE", bytes: [0xff, 0xfe, 0x00, 0x00] },
  { encoding: "UTF-16 BE", bytes: [0xfe, 0xff] },
  { encoding: "UTF-16 LE", bytes: [0xff, 0xfe] },
];

/** Decode a brief file as strict UTF-8 (a UTF-8 BOM is dropped); a message when it is not UTF-8 text. */
function decodeBrief(path: string, bytes: Buffer): { text: string } | { error: string } {
  const bom = FOREIGN_BOMS.find(({ bytes: mark }) => mark.every((byte, index) => bytes[index] === byte));
  if (bom !== undefined) {
    return { error: `Brief file ${path} is encoded as ${bom.encoding}: save it as UTF-8` };
  }
  if (bytes.includes(0)) {
    return { error: `Brief file ${path} contains NUL bytes (UTF-16 or UTF-32 without a byte order mark?): save it as UTF-8` };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { error: `Brief file ${path} is not valid UTF-8 (Latin-1 or Windows-1250?): save it as UTF-8` };
  }
}

function tooLarge(path: string, size: number): BriefLoadResult {
  return loadFailure(`Brief file ${path} is too large: ${size} bytes, the limit is ${MAX_BRIEF_FILE_BYTES} bytes (1 MiB)`);
}

/**
 * Read at most MAX_BRIEF_FILE_BYTES + 1 bytes of a regular file. The file is opened without blocking (so a
 * FIFO swapped in for the path cannot hang the open) and checked with fstat on the open descriptor, so a pipe,
 * a device such as /dev/zero or a directory is refused before anything is read; the read itself is bounded,
 * so a file that grows after the size check cannot exhaust memory either.
 */
function readBounded(path: string): { bytes: Buffer } | { failure: BriefLoadResult } {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) {
      return { failure: loadFailure(`Cannot read brief file ${path}: not a regular file (a directory, pipe or device)`) };
    }
    if (stats.size > MAX_BRIEF_FILE_BYTES) return { failure: tooLarge(path, stats.size) };
    const buffer = Buffer.alloc(MAX_BRIEF_FILE_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = readSync(fd, buffer, length, buffer.length - length, null);
      if (read === 0) break;
      length += read;
    }
    // The file grew past the limit after fstat; the length read is a lower bound of its size.
    if (length > MAX_BRIEF_FILE_BYTES) return { failure: tooLarge(path, length) };
    return { bytes: buffer.subarray(0, length) };
  } finally {
    closeSync(fd);
  }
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
  let bytes: Buffer;
  try {
    const read = readBounded(path);
    if ("failure" in read) return read.failure;
    bytes = read.bytes;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return loadFailure(`Cannot read brief file ${path}: ${message}`);
  }
  const decoded = decodeBrief(path, bytes);
  if ("error" in decoded) return loadFailure(decoded.error);
  const result = parseBrief(decoded.text, format);
  if (result.ok) return result;
  return {
    ok: false,
    reason: "invalid",
    errors: result.errors.map((error) => `${path}: ${error}`),
    pretty: `${path}\n${result.pretty}`,
  };
}
