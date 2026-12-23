import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";

/** What a program reads from a path a user names: the words for its messages and the most bytes it takes. */
export interface TextFileKind {
  /** Starts the messages, e.g. "Brief file". */
  what: string;
  maxBytes: number;
}

export type TextFileResult = { ok: true; text: string } | { ok: false; error: string };

/** Drop a leading UTF-8 byte order mark (added by Windows editors and PowerShell). */
export function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/** Read at a time, so that a small file takes little memory whatever the limit is. */
const CHUNK_BYTES = 64 * 1024;

/** Byte order marks of the encodings an input file must not use (UTF-32 first: its LE mark starts like UTF-16's). */
const FOREIGN_BOMS: ReadonlyArray<{ encoding: string; bytes: readonly number[] }> = [
  { encoding: "UTF-32 BE", bytes: [0x00, 0x00, 0xfe, 0xff] },
  { encoding: "UTF-32 LE", bytes: [0xff, 0xfe, 0x00, 0x00] },
  { encoding: "UTF-16 BE", bytes: [0xfe, 0xff] },
  { encoding: "UTF-16 LE", bytes: [0xff, 0xfe] },
];

/** Decode a file as strict UTF-8 (a UTF-8 BOM is dropped); a message when it is not UTF-8 text. */
function decode(at: string, bytes: Buffer): TextFileResult {
  const bom = FOREIGN_BOMS.find(({ bytes: mark }) => mark.every((byte, index) => bytes[index] === byte));
  if (bom !== undefined) return { ok: false, error: `${at} is encoded as ${bom.encoding}: save it as UTF-8` };
  if (bytes.includes(0)) {
    return { ok: false, error: `${at} contains NUL bytes (UTF-16 or UTF-32 without a byte order mark?): save it as UTF-8` };
  }
  try {
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, error: `${at} is not valid UTF-8 (Latin-1 or Windows-1250?): save it as UTF-8` };
  }
}

/**
 * Read at most `maxBytes` of a regular file as UTF-8 text. Never throws. The file is opened without blocking (so a
 * FIFO swapped in for the path cannot hang the open) and checked with fstat on the open descriptor, so a pipe,
 * a device such as /dev/zero or a directory is refused before anything is read; the read itself is bounded,
 * so a file that grows after the size check cannot exhaust memory either. A link is followed: what counts is the
 * file it leads to.
 */
export function readTextFile(path: string, { what, maxBytes }: TextFileKind): TextFileResult {
  const at = `${what} ${path}`;
  const cannotRead = (reason: string): TextFileResult => ({ ok: false, error: `Cannot read ${what.toLowerCase()} ${path}: ${reason}` });
  const tooLarge = (size: string): TextFileResult => ({
    ok: false,
    error: `${at} is too large: ${size} bytes, the limit is ${maxBytes} bytes (${maxBytes / 1024 / 1024} MiB)`,
  });
  let bytes: Buffer;
  try {
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      const stats = fstatSync(fd);
      if (!stats.isFile()) return cannotRead("not a regular file (a directory, pipe or device)");
      if (stats.size > maxBytes) return tooLarge(`${stats.size}`);
      const chunks: Buffer[] = [];
      let length = 0;
      while (length <= maxBytes) {
        const chunk = Buffer.alloc(Math.min(CHUNK_BYTES, maxBytes + 1 - length));
        const read = readSync(fd, chunk);
        if (read === 0) break;
        chunks.push(chunk.subarray(0, read));
        length += read;
      }
      // The file grew past the limit after fstat, or its size is not known before it is read (/proc).
      if (length > maxBytes) return tooLarge(`more than ${maxBytes}`);
      bytes = Buffer.concat(chunks);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    return cannotRead(error instanceof Error ? error.message : String(error));
  }
  return decode(at, bytes);
}

/** " at line 3, column 7" of an offset in the text. */
export function position(text: string, offset: number): string {
  const before = text.slice(0, offset).split("\n");
  return ` at line ${before.length}, column ${(before.at(-1) ?? "").length + 1}`;
}

/**
 * Where a JSON syntax error is, without the piece of the text that the parser quotes in its message: it may hold
 * something private, and a message ends up in terminals and logs.
 */
export function jsonSyntaxError(error: SyntaxError, text: string): string {
  const offset = /position (\d+)/.exec(error.message)?.[1];
  if (offset !== undefined) return position(text, Number(offset));
  // Without a position the message quotes the text around the error; it is looked up when it stands there once.
  const quoted = /, (\.\.\.)?"([\s\S]*?)"(?:\.\.\.)? is not valid JSON$/.exec(error.message);
  const start = quoted === null ? -1 : text.indexOf(quoted[2] ?? "");
  if (start !== -1 && start === text.lastIndexOf(quoted?.[2] ?? "")) return ` near${position(text, start).slice(3)}`;
  return /end of JSON/.test(error.message) ? ": the text ends too early" : ": a character that JSON does not allow there";
}
