import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { extname } from "node:path";
import { parse as parseYaml } from "yaml";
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
