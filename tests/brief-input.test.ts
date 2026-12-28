/**
 * Brief input hardening (Stage I Part I, plan item P8): text content (finding 017), size limits
 * (finding 018) and file encoding (finding 041). Fictional data only.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadBriefFile, MAX_BRIEF_FILE_BYTES, parseBrief } from "../src/brief/load.js";
import { readTextFile } from "../src/input/text-file.js";
import { MAX_LIST_ITEMS, MAX_NOTES_LENGTH, MAX_STRING_LENGTH, validateBrief } from "../src/brief/schema.js";
import { EXIT_ERROR, main } from "../src/cli.js";

const minimal = {
  project: { name: "Piekarnia Testowa", purpose: "Strona wizytówka" },
  goals: { primaryOutcome: "Więcej zamówień" },
  audience: { primary: "Mieszkańcy okolicy" },
  features: ["formularz kontaktowy"],
};
type Brief = Record<string, unknown>;

/** A brief with one value replaced at a dotted path (array indexes as numbers). */
function withValue(path: string, value: unknown): Brief {
  const copy = <Brief>structuredClone(minimal);
  const keys = path.split(".");
  let node: Record<string, unknown> = copy;
  for (const [index, key] of keys.entries()) {
    if (index === keys.length - 1) {
      node[key] = value;
    } else {
      const nextIsIndex = /^\d+$/.test(keys[index + 1] ?? "");
      node[key] ??= nextIsIndex ? [] : {};
      node = <Record<string, unknown>>node[key];
    }
  }
  return copy;
}

function errorsOf(input: unknown): string[] {
  const result = validateBrief(input);
  return result.ok ? [] : result.errors;
}

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempFile(name: string, content: string | Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), "nexora-brief-input-"));
  tempDirs.push(dir);
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

async function cli(...argv: string[]): Promise<{ code: number; stderr: string }> {
  let stderr = "";
  const code = await main(argv, { stdout: () => undefined, stderr: (text) => (stderr += text) });
  return { code, stderr };
}

const codePoint = (ch: string): string => `U+${ch.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}`;

describe("brief text content (finding 017)", () => {
  const forbidden = [
    "\u0000",
    "\u0001",
    "\u0008",
    "\u000B",
    "\u000C",
    "\r",
    "\u001B",
    "\u001F",
    "\u007F",
    "\u0080",
    "\u0085",
    "\u009B",
    "\u009F",
    "\u061C",
    "\u200B",
    "\u200C",
    "\u200D",
    "\u200E",
    "\u200F",
    "\u202A",
    "\u202B",
    "\u202C",
    "\u202D",
    "\u202E",
    "\u2060",
    "\u2066",
    "\u2067",
    "\u2068",
    "\u2069",
    "\uFEFF",
  ];

  it.each(forbidden.map((ch) => [codePoint(ch), ch]))("rejects %s inside a feature with its path", (name, ch) => {
    const errors = errorsOf(withValue("features.0", `Galeria${ch}wypieków`));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBe(
      `features.0: must not contain control, zero-width or bidirectional formatting characters (found ${name})`,
    );
  });

  it.each([
    "project.name",
    "project.purpose",
    "business.name",
    "business.industry",
    "business.brandContext",
    "business.competitors.0",
    "goals.primaryOutcome",
    "goals.kpis.0",
    "audience.primary",
    "audience.regions.0",
    "features.1",
    "constraints.preferredStack",
    "constraints.hosting",
    "constraints.mustUse.0",
    "notes",
  ])("rejects a NUL, a bidi override and a zero-width space in %s with its path", (path) => {
    for (const ch of ["\u0000", "\u202E", "\u200B"]) {
      const errors = errorsOf(withValue(path, `Tekst${ch}testowy`));
      expect(errors, codePoint(ch)).toEqual([
        `${path}: must not contain control, zero-width or bidirectional formatting characters (found ${codePoint(ch)})`,
      ]);
    }
  });

  it.each([["https://exa\nmple.com"], ["https://example.com/a\tb"], ["https://a.example.com\nhttps://b.example.com"], ["example.com/a b"]])(
    "rejects whitespace inside the website address, which the URL parser would drop or encode (%j)",
    (address) => {
      expect(errorsOf(withValue("business.existingWebsite", address))).toEqual([
        "business.existingWebsite: must be the public address of a website (http or https), e.g. https://example.com or www.example.com, and no IP address or name inside a network",
      ]);
    },
  );

  it("refuses a website address the URL parser would repair, and adds the scheme to one that starts with //", () => {
    for (const address of ["\\\\example.com", "https:\\\\example.com", "https:////example.com", "///example.com"])
      expect(errorsOf(withValue("business.existingWebsite", address)), address).toEqual([
        "business.existingWebsite: must be the public address of a website (http or https), e.g. https://example.com or www.example.com, and no IP address or name inside a network",
      ]);
    const relative = validateBrief(withValue("business.existingWebsite", "//example.com/a"));
    expect(relative.ok && relative.brief.business?.existingWebsite).toBe("https://example.com/a");
    expect(errorsOf(withValue("business.existingWebsite", "https://example.com/a///b"))).toEqual([]);
  });

  it("reads a Windows line end as a newline in every text, and refuses a carriage return alone (GF-0075)", () => {
    const crlf = JSON.stringify({ ...minimal, notes: "Pierwsza\r\nDruga\r\n", business: { brandContext: "Ciepły ton\r\nbez żargonu" } });
    const result = parseBrief(crlf, "json");
    if (!result.ok) throw new Error(result.pretty);
    expect(result.brief.notes).toBe("Pierwsza\nDruga\n");
    expect(result.brief.business?.brandContext).toBe("Ciepły ton\nbez żargonu");
    expect(errorsOf(withValue("notes", "a\rb"))).toEqual([
      "notes: must not contain control, zero-width or bidirectional formatting characters (found U+000D)",
    ]);
    // A CRLF counts as one character of the length limit.
    expect(errorsOf(withValue("notes", "\r\n".repeat(MAX_NOTES_LENGTH)))).toEqual([]);
  });

  it("trims free text but not notes, with the forbidden characters that count as whitespace", () => {
    const trimmed = validateBrief(withValue("project.name", "\u000B\uFEFFNazwa\u000C\r"));
    expect(trimmed.ok && trimmed.brief.project.name).toBe("Nazwa");
    expect(errorsOf(withValue("notes", "tekst\uFEFF"))[0]).toMatch(/^notes: must not contain .*U\+FEFF/);
  });

  it("rejects forbidden characters in the website address and the locales", () => {
    expect(errorsOf(withValue("business.existingWebsite", "https://exa\u200Bmple.com"))).toEqual([
      "business.existingWebsite: must not contain control, zero-width or bidirectional formatting characters (found U+200B)",
    ]);
    expect(errorsOf(withValue("project.locales", ["pl", "en\u202E"]))[0]).toMatch(/^project\.locales\.1: must not contain/);
  });

  it.each([["---"], ["🎂"], ["!!!"], ["— • —"], ["🎂 🍰"]])(
    "rejects text without a letter or digit (%s) with its path",
    (text) => {
      expect(errorsOf(withValue("features.0", text))).toEqual(["features.0: must contain at least one letter or digit"]);
      expect(errorsOf(withValue("goals.kpis.0", text))).toEqual(["goals.kpis.0: must contain at least one letter or digit"]);
      expect(errorsOf(withValue("project.purpose", text))).toEqual([
        "project.purpose: must contain at least one letter or digit",
      ]);
    },
  );

  it("an empty or blank required field keeps its single 'required' message", () => {
    expect(errorsOf(withValue("project.name", "   "))).toEqual(["project.name: project.name is required"]);
    expect(errorsOf(withValue("features.0", ""))).toHaveLength(1);
  });

  it.each([
    "Zażółć gęślą jaźń",
    "ZAŻÓŁĆ GĘŚLĄ JAŹŃ",
    "Zamówienia tortów 🎂",
    "Praca zdalna 👩‍💻",
    "Zespół 👨‍👩‍👧‍👦 rodzinny",
    "Programistka 👩🏽‍💻",
    "Tęczowa flaga 🏳️‍🌈",
    "Polska 🇵🇱",
    "1️⃣ krok",
    "24/7",
    "日本語のサイト",
    "Kolumna\tz tabulatorem",
    "Pierwsza linia\ndruga linia",
  ])("accepts %j", (text) => {
    for (const path of ["features.0", "project.purpose", "business.brandContext", "notes"]) {
      expect(errorsOf(withValue(path, text)), path).toEqual([]);
    }
  });

  it("trims a leading or trailing BOM or space, but not one inside the text", () => {
    const result = validateBrief(withValue("features.0", "\uFEFF Galeria wypieków \uFEFF"));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.brief.features).toEqual(["Galeria wypieków"]);
  });

  it.each([
    ["\u200BGaleria", "U+200B"],
    ["Galeria\u200B", "U+200B"],
    ["Galeria\u200C", "U+200C"],
    ["\u2060Galeria", "U+2060"],
  ])("rejects a leading or trailing %j (%s) instead of trimming it: only a BOM is trimmed", (text, name) => {
    expect(errorsOf(withValue("features.0", text))).toEqual([
      `features.0: must not contain control, zero-width or bidirectional formatting characters (found ${name})`,
    ]);
  });

  /** Words that are spelled with a joiner, by script. */
  const JOINED = [
    ["Persian", "کتاب\u200Cخانه"],
    ["Persian, twice", "می\u200Cخواهم نمی\u200Cخواهم"],
    ["Kurdish", "دە\u200Cچم"],
    ["Hindi, U+200D", "क्\u200Dष"],
    ["Hindi, U+200C", "क्\u200Cष"],
    ["Bengali", "র\u200D্যাব"],
    ["Bengali, before the virama", "\u09B0\u200D\u09CD\u09AF\u09BE\u09AE"],
    ["Persian, behind a vowel mark", "\u0627\u064B\u200C\u0628"],
    ["Kannada", "ರಾಜ್\u200Cಕುಮಾರ್"],
    ["Malayalam", "ക്\u200Cഷ"],
    ["Malayalam, a final consonant of older texts", "അവന്\u200D വന്നു"],
    ["Sinhala", "ශ්\u200Dරී ලංකා"],
  ] as const;
  it.each(JOINED)("keeps the joiner of a word: %s", (_, text) => {
    for (const path of ["project.name", "features.0", "notes"]) expect(errorsOf(withValue(path, text)), path).toEqual([]);
    const result = validateBrief(withValue("project.name", text));
    expect(result.ok && result.brief.project.name).toBe(text);
  });

  it.each([
    ["at the end of a Persian word", "کتاب\u200C", "U+200C"],
    ["at its start", "\u200Cکتاب", "U+200C"],
    ["before a space", "کتاب\u200C خانه", "U+200C"],
    ["twice in a row", "کتاب\u200C\u200Cخانه", "U+200C"],
    ["U+200D at the end of a Persian word", "کتاب\u200D", "U+200D"],
    ["beside a digit", "کتاب\u200C5", "U+200C"],
    ["in a Latin word", "pay\u200Dment", "U+200D"],
    ["in a Polish word", "zł\u200Cote", "U+200C"],
    ["in a Cyrillic word", "со\u200Cюз", "U+200C"],
    ["in a Hebrew word", "של\u200Cום", "U+200C"],
    ["between two scripts", "کتاب\u200Cshop", "U+200C"],
    ["between an emoji and a letter", "👩\u200Dکتاب", "U+200D"],
    ["between Latin letters with marks of another script", "pay\u0951\u200D\u0951ment", "U+200D"],
    ["between Latin letters with invisible marks", "a\u180B\u200C\u180Bb", "U+200C"],
    ["behind a Latin letter with an Arabic mark", "a\u064B\u200C\u064Bb", "U+200C"],
    ["behind a Latin letter with a Malayalam virama", "ab\u0D4D\u200Dcd", "U+200D"],
    ["next to another invisible character", "کتاب\u200B\u200Cخانه", "U+200B"],
  ])("refuses a joiner %s", (_, text, name) => {
    expect(errorsOf(withValue("features.0", text))).toEqual([
      `features.0: must not contain control, zero-width or bidirectional formatting characters (found ${name})`,
    ]);
  });

  it("notes may still be empty or whitespace (free-form)", () => {
    expect(errorsOf(withValue("notes", ""))).toEqual([]);
    expect(errorsOf(withValue("notes", "\n\t\n"))).toEqual([]);
  });

  it("a YAML file with CRLF line endings still loads: line breaks are normalized, not kept as CR", () => {
    const yaml =
      "project:\r\n  name: Piekarnia\r\n  purpose: Strona\r\ngoals:\r\n  primaryOutcome: Zamówienia\r\naudience:\r\n" +
      "  primary: Klienci\r\nfeatures:\r\n  - galeria\r\nnotes: |\r\n  Pierwsza linia\r\n  druga linia\r\n";
    const result = loadBriefFile(tempFile("crlf.yaml", yaml));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.brief.notes).toBe("Pierwsza linia\ndruga linia\n");
  });
});

describe("brief size limits (finding 018)", () => {
  it("exports the limits", () => {
    expect([MAX_LIST_ITEMS, MAX_STRING_LENGTH, MAX_NOTES_LENGTH, MAX_BRIEF_FILE_BYTES]).toEqual([
      200,
      2000,
      20000,
      1024 * 1024,
    ]);
  });

  it("accepts exactly MAX_LIST_ITEMS features and rejects one more with its path", () => {
    const features = Array.from({ length: MAX_LIST_ITEMS }, (_, index) => `Funkcja ${index + 1}`);
    expect(errorsOf({ ...minimal, features })).toEqual([]);
    expect(errorsOf({ ...minimal, features: [...features, "Funkcja nadmiarowa"] })).toEqual([
      `features: must have at most ${MAX_LIST_ITEMS} items`,
    ]);
  });

  it.each(["project.locales", "business.competitors", "goals.kpis", "audience.regions", "constraints.mustUse"])(
    "caps the %s list at MAX_LIST_ITEMS",
    (path) => {
      const item = path === "project.locales" ? "pl" : "Pozycja";
      const atLimit = Array.from({ length: MAX_LIST_ITEMS }, () => item);
      expect(errorsOf(withValue(path, atLimit))).toEqual([]);
      expect(errorsOf(withValue(path, [...atLimit, item]))).toEqual([`${path}: must have at most ${MAX_LIST_ITEMS} items`]);
    },
  );

  it.each([
    "project.name",
    "project.purpose",
    "business.brandContext",
    "goals.primaryOutcome",
    "audience.primary",
    "features.0",
    "constraints.hosting",
  ])("accepts %s at MAX_STRING_LENGTH characters and rejects one more with its path", (path) => {
    expect(errorsOf(withValue(path, "a".repeat(MAX_STRING_LENGTH)))).toEqual([]);
    expect(errorsOf(withValue(path, "a".repeat(MAX_STRING_LENGTH + 1)))).toEqual([
      `${path}: must be at most ${MAX_STRING_LENGTH} characters`,
    ]);
  });

  it("counts characters as code points and after trimming", () => {
    expect(errorsOf(withValue("features.0", `a${"🎂".repeat(MAX_STRING_LENGTH - 1)}`))).toEqual([]);
    expect(errorsOf(withValue("features.0", `a${"🎂".repeat(MAX_STRING_LENGTH)}`))).toEqual([
      `features.0: must be at most ${MAX_STRING_LENGTH} characters`,
    ]);
    expect(errorsOf(withValue("features.0", `  ${"ż".repeat(MAX_STRING_LENGTH)}  `))).toEqual([]);
  });

  it("caps the website address and the locales at MAX_STRING_LENGTH", () => {
    const url = (length: number) => `https://example.com/${"a".repeat(length - "https://example.com/".length)}`;
    expect(errorsOf(withValue("business.existingWebsite", url(MAX_STRING_LENGTH)))).toEqual([]);
    expect(errorsOf(withValue("business.existingWebsite", url(MAX_STRING_LENGTH + 1)))).toEqual([
      `business.existingWebsite: must be at most ${MAX_STRING_LENGTH} characters`,
    ]);
    // Without a scheme the limit applies to the address with "https://" added, which is what the brief keeps.
    const bare = (length: number) => `${"a".repeat(length - ".example".length)}.example`;
    const longest = MAX_STRING_LENGTH - "https://".length;
    const atLimit = validateBrief(withValue("business.existingWebsite", `  ${bare(longest)}  `));
    expect(atLimit.ok).toBe(true);
    if (atLimit.ok) expect(atLimit.brief.business?.existingWebsite).toBe(`https://${bare(longest)}`);
    for (const length of [longest + 1, MAX_STRING_LENGTH]) {
      expect(errorsOf(withValue("business.existingWebsite", bare(length)))).toEqual([
        `business.existingWebsite: must be at most ${MAX_STRING_LENGTH} characters, including https://`,
      ]);
    }
    expect(errorsOf(withValue("business.existingWebsite", bare(MAX_STRING_LENGTH + 1)))).toEqual([
      `business.existingWebsite: must be at most ${MAX_STRING_LENGTH} characters`,
    ]);
    expect(errorsOf(withValue("project.locales", [`en-${"a".repeat(MAX_STRING_LENGTH)}`]))).toEqual([
      `project.locales.0: must be at most ${MAX_STRING_LENGTH} characters`,
    ]);
  });

  it("accepts notes at MAX_NOTES_LENGTH characters and rejects one more with its path", () => {
    expect(errorsOf(withValue("notes", "n".repeat(MAX_NOTES_LENGTH)))).toEqual([]);
    expect(errorsOf(withValue("notes", "n".repeat(MAX_NOTES_LENGTH + 1)))).toEqual([
      `notes: must be at most ${MAX_NOTES_LENGTH} characters`,
    ]);
  });

  it("loads a file of exactly MAX_BRIEF_FILE_BYTES and rejects one byte more before parsing", async () => {
    const json = JSON.stringify(minimal);
    const atLimit = tempFile("limit.json", json + " ".repeat(MAX_BRIEF_FILE_BYTES - Buffer.byteLength(json)));
    expect(loadBriefFile(atLimit).ok).toBe(true);

    const overLimit = tempFile("over.json", json + " ".repeat(MAX_BRIEF_FILE_BYTES + 1 - Buffer.byteLength(json)));
    const result = loadBriefFile(overLimit);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("load");
      expect(result.errors).toEqual([
        `Brief file ${overLimit} is too large: ${MAX_BRIEF_FILE_BYTES + 1} bytes, the limit is ${MAX_BRIEF_FILE_BYTES} bytes (1 MiB)`,
      ]);
    }
    const run = await cli("validate", overLimit);
    expect(run.code).toBe(EXIT_ERROR);
    expect(run.stderr).toMatch(/^Cannot load brief:\n.*too large/);
  });

  it("a small file takes no memory for the whole limit", () => {
    const alloc = vi.spyOn(Buffer, "alloc");
    const result = readTextFile(tempFile("small.json", "{}"), { what: "Plan file", maxBytes: 16 * 1024 * 1024 });
    const sizes = alloc.mock.calls.map(([size]) => size);
    alloc.mockRestore();
    expect(result).toEqual({ ok: true, text: "{}" });
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(64 * 1024);
  });

  // The size of a file of /proc is 0, as if everything had been written after it was asked for.
  it.runIf(process.platform === "linux")("a file that outgrows the limit while it is read is refused, without a size it does not know", () => {
    const what = "Brief file";
    expect(readTextFile("/proc/self/status", { what, maxBytes: 100 })).toEqual({
      ok: false,
      error: expect.stringMatching(/ is too large: more than 100 bytes, the limit is 100 bytes /),
    });
    expect(readTextFile("/proc/self/status", { what, maxBytes: 1024 * 1024 })).toMatchObject({ ok: true });
  });
});

describe("brief file encoding (finding 041)", () => {
  const yaml =
    "project:\n  name: Piekarnia Złoty Kłos\n  purpose: Strona wizytówka\ngoals:\n  primaryOutcome: Zamówienia tortów\n" +
    "audience:\n  primary: Mieszkańcy\nfeatures:\n  - galeria wypieków\n";

  function loadFailure(path: string): { reason: string; errors: string[] } {
    const result = loadBriefFile(path);
    if (result.ok) throw new Error(`${path} loaded`);
    return result;
  }

  it("a UTF-8 file with or without a BOM loads, diacritics intact", () => {
    for (const content of [yaml, `\uFEFF${yaml}`]) {
      const result = loadBriefFile(tempFile("brief.yaml", content));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.brief.project.name).toBe("Piekarnia Złoty Kłos");
    }
  });

  it("rejects Latin-1 bytes instead of turning them into U+FFFD", () => {
    const path = tempFile("latin1.yaml", Buffer.from(yaml.replaceAll("ł", "l"), "latin1"));
    const failure = loadFailure(path);
    expect(failure.reason).toBe("load");
    expect(failure.errors).toEqual([`Brief file ${path} is not valid UTF-8 (Latin-1 or Windows-1250?): save it as UTF-8`]);
  });

  it.each([
    ["UTF-16 LE", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(yaml, "utf16le")])],
    ["UTF-16 BE", Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(yaml, "utf16le").swap16()])],
    ["UTF-32 LE", Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x70, 0x00, 0x00, 0x00])],
    ["UTF-32 BE", Buffer.from([0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0x00, 0x70])],
  ])("rejects a %s file by its byte order mark", (encoding, bytes) => {
    const path = tempFile("brief.yaml", bytes);
    const failure = loadFailure(path);
    expect(failure.reason).toBe("load");
    expect(failure.errors).toEqual([`Brief file ${path} is encoded as ${encoding}: save it as UTF-8`]);
  });

  it("rejects UTF-16 without a byte order mark by its NUL bytes", () => {
    const path = tempFile("brief.yaml", Buffer.from(yaml, "utf16le"));
    expect(loadFailure(path).errors[0]).toMatch(/contains NUL bytes \(UTF-16 or UTF-32 without a byte order mark\?\)/);
  });

  it.each([
    ["empty.yaml", "", "whitespace and comments"],
    ["empty.json", "", "whitespace"],
    ["blank.json", " \n\t\n", "whitespace"],
    ["blank.yml", "\n   \n", "whitespace and comments"],
    ["comments.yaml", "# Brief do uzupełnienia\n  # później\n", "whitespace and comments"],
    ["markers.yaml", "---\n# tylko komentarz\n...\n", "whitespace and comments"],
    ["bom.yaml", "\uFEFF\n", "whitespace and comments"],
  ])("reports %s as an empty brief", (name, content, what) => {
    const path = tempFile(name, content);
    const failure = loadFailure(path);
    expect(failure.reason).toBe("invalid");
    expect(failure.errors).toEqual([`${path}: The brief is empty: it has no content besides ${what}`]);
  });

  it.each(["---#x\n", "...#x\n"])("does not call text that only looks like a document marker empty (%j)", (text) => {
    const result = parseBrief(text, "yaml");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).not.toMatch(/The brief is empty/);
    const marker = parseBrief(text.replace("#", " #"), "yaml");
    expect(!marker.ok && marker.errors[0]).toMatch(/^The brief is empty/);
  });

  it("parseBrief reports empty text too, and a YAML document that is only null is not 'empty'", () => {
    const json = parseBrief("", "json");
    expect(json.ok).toBe(false);
    if (!json.ok) expect(json.errors[0]).toMatch(/^The brief is empty/);
    const yamlNull = parseBrief("~\n", "yaml");
    expect(yamlNull.ok).toBe(false);
    if (!yamlNull.ok) expect(yamlNull.errors[0]).not.toMatch(/empty/);
  });

  it("I/O errors are load failures: a missing file and a directory", () => {
    const missing = join(tmpdir(), "nexora-brief-input-does-not-exist.yaml");
    const failure = loadFailure(missing);
    expect(failure.reason).toBe("load");
    expect(failure.errors[0]).toMatch(/^Cannot read brief file .*ENOENT/);

    const dir = join(mkdtempSync(join(tmpdir(), "nexora-brief-input-")), "folder.yaml");
    tempDirs.push(join(dir, ".."));
    mkdirSync(dir);
    const directory = loadFailure(dir);
    expect(directory.reason).toBe("load");
    expect(directory.errors[0]).toMatch(/^Cannot read brief file .*(?:not a regular file|EISDIR)/);
  });

  it.runIf(process.platform !== "win32")(
    "refuses a device or a FIFO without reading it (a .yaml symlink to /dev/zero, a named pipe with no writer)",
    () => {
      const zero = join(mkdtempSync(join(tmpdir(), "nexora-brief-input-")), "zero.yaml");
      tempDirs.push(join(zero, ".."));
      symlinkSync("/dev/zero", zero);
      const device = loadFailure(zero);
      expect(device.reason).toBe("load");
      expect(device.errors).toEqual([`Cannot read brief file ${zero}: not a regular file (a directory, pipe or device)`]);

      const fifo = join(mkdtempSync(join(tmpdir(), "nexora-brief-input-")), "pipe.yaml");
      tempDirs.push(join(fifo, ".."));
      execFileSync("mkfifo", [fifo]);
      expect(loadFailure(fifo).errors).toEqual([
        `Cannot read brief file ${fifo}: not a regular file (a directory, pipe or device)`,
      ]);
    },
  );

  it("the CLI heads load failures 'Cannot load brief' and content errors 'Invalid brief'", async () => {
    const missing = await cli("plan", join(tmpdir(), "nexora-brief-input-does-not-exist.yaml"));
    expect(missing.code).toBe(EXIT_ERROR);
    expect(missing.stderr).toMatch(/^Cannot load brief:\n✖ Cannot read brief file/);
    expect(missing.stderr).not.toContain("Invalid brief");

    const latin1 = await cli("validate", tempFile("latin1.yaml", Buffer.from("features: [caf\u00E9]\n", "latin1")));
    expect(latin1.stderr).toMatch(/^Cannot load brief:\n✖ Brief file .* is not valid UTF-8/);

    const extension = await cli("validate", tempFile("brief.txt", yaml));
    expect(extension.stderr).toMatch(/^Cannot load brief:\n✖ Unsupported brief file extension/);

    const empty = await cli("validate", tempFile("empty.yaml", "# nic\n"));
    expect(empty.code).toBe(EXIT_ERROR);
    expect(empty.stderr).toMatch(/^Invalid brief:\n.*empty\.yaml\n✖ The brief is empty/);

    const invalid = await cli("plan", tempFile("bad.json", JSON.stringify({ ...minimal, features: ["🎂"] })));
    expect(invalid.stderr).toMatch(/^Invalid brief:\n/);
    expect(invalid.stderr).toContain("must contain at least one letter or digit");
  });
});
