/**
 * Checks that the project keeps its secrets and its guard rails. It uses nothing but Node and Git, so it needs no install.
 *   node harness/project.ts            every file under version control, and the guard rails
 *   node harness/project.ts --staged   the files of the commit being made (.githooks/pre-commit)
 * The first one also writes its findings to .harness/project.json. No message repeats a value that was found.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { basename, resolve } from "node:path";

/** What a problem is about, for a program that reads it. "unreadable": something could not be looked at. */
export type FindingKind = "secret" | "environment-file" | "guard-rail" | "repository" | "unreadable";
export interface Finding {
  kind: FindingKind;
  message: string;
}

/** Known forms only: a secret without one of them is found by its name, or not at all. */
const SECRETS: readonly (readonly [string, RegExp])[] = [
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{50,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b|(?:_authToken|:_(?:auth|password))\s*=\s*(?!["'\\]*\$)\S{8,}/],
  ["an API key", /(?<![\w/-])sk-(?:or-v1-)?[\da-f]{32}|\bsk-(?=[\w-]{0,200}\d)(?=[\w-]{0,200}[A-Z])[\w-]{20}|(?<![\w+/])sk[A-Za-z0-9]{100,}(?![\w+/=])|\bAKIA[0-9A-Z]{16}\b|\bAIza[A-Za-z0-9_-]{35}/],
  ["a payment key", /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9+/]{24,}/],
  ["a Slack token", /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ["a signed token", /(?<![\w-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  // Google and Apple make them of 16 small letters, often in four groups. Without quotes the value ends its line.
  ["an app password", /(?:PASS|[Pp]ass)(?:WORD|word)?["'`]?[ \t]*[:=][ \t]*(["'`]?)(?![a-z -]*(?:password|example))[a-z]{4}([ -]?)(?:[a-z]{4}\2){2}[a-z]{4}\1(?:(?<=["'`])|[ \t]*$)/m],
  ["a password in an address", /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/:@"'<>${}]*:(?!\$|password@|example(?:[^\d\s/@]|\d(?![a-z]))*@|[\w.-]+@sha256:[\da-f]{64})[^\s/@"'<>{}]{3,}@/i],
];
/**
 * A value in quotes under a name that ends like that of a secret: apiKey: "…", "API_TOKEN": "…", db_password = '…',
 * const contentToken: string = "…".
 */
const QUOTED =
  /(?<![\w-])[\w-]*(?:secret|token|password|(?:api|secret|private|access)[_-]?key)["'`]?[ \t]*(?::[ \w|]{1,40})?[:=]\s*(["'`])(?<value>(?:(?!\1)\S){8,})\1/gi;
/** A value without quotes: only under a name in capitals, as variables of the environment have it, also as ${API_KEY:-value}. A call is code. */
const PLAIN =
  /(?<!\w)[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|(?:API|SECRET|PRIVATE|ACCESS)_?KEY)["'`]?[ \t]*(?::[-=]|[:=])[ \t]*(?!\w*(?:[?!]?\.\w+)*[([<])(?<value>[^\s"'`$<>{}()[\],;]{8,})/g;
/** Code that reads a value from elsewhere, such as process.env.API_KEY1; random text has small letters behind its digits. */
const REFERENCE = /^(?!.*\d[a-z])[a-z]\w*(?:[?!]?\.\w+)+!?$/;
/** A part of a name such as text-2xl, x-csrf-token-v2 or /api/v1/keys: a word with a short number before or behind it. */
const WORD = /^\d{0,4}[a-z]*(?:\d{1,4}[a-z]{0,2})?$/;
/** A stand-in that says so (one with letters behind its digits may be random), a text with a value put into it, or a type such as Uint8Array. */
const HARMLESS = /^(?:your|example|change|replace)(?:\D|\d(?![a-z]))*$|^<[^>]*>|^\{[^}]*\}|placeholder|\$\{|^\w+Array$/i;
/** What code, a shell or CSS puts a value in for, and a colour: "$OTHER_KEY1", "$(read-key 1)", "var(--gray-900)", "#1a2b3c4d". */
const INSERTED = /^\$(?:[A-Z_][A-Z\d_]*$|\()|^[a-z-]+\(.*\)$|^#[\da-f]{8}$/;

const ENV_FILES = [".env", ".env.local", ".env.development", ".env.test", ".env.production"];
const DENIED = ["Bash(git push --force*)", "Bash(git push * --force*)", "Bash(git reset --hard*)", ...ENV_FILES.map((file) => `Read(./${file})`)];
const HOOKS = [".githooks/pre-commit", ".githooks/pre-push"];

process.chdir(resolve(import.meta.dirname, ".."));
const staged = process.argv.includes("--staged");
const findings: Finding[] = [];

/** The files under version control, as the next commit would hold them. */
const files = new Map<string, { mode: string; object: string }>();
if (git(["rev-parse", "--show-prefix"])?.toString().trim() !== "") {
  report("repository", "this folder is no Git repository of its own");
} else {
  for (const entry of (git(["ls-files", "--stage", "-z"]) ?? "").toString().split("\0").filter(Boolean)) {
    const [mode = "", object = ""] = entry.split(" ", 2);
    files.set(entry.slice(entry.indexOf("\t") + 1), { mode, object });
  }
}

const changed = staged ? git(["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=d", "-z"])?.toString().split("\0") : [...files.keys()];
if (changed === undefined) report("repository", "Git cannot list the files of the commit");
checkFiles((changed ?? []).filter(Boolean));
checkIgnored();
if (!staged) checkGuardRails();

if (!staged) {
  mkdirSync(".harness", { recursive: true });
  writeFileSync(".harness/project.json", `${JSON.stringify({ findings }, null, 2)}\n`);
}
if (findings.length > 0) {
  console.error(`Project check failed:\n${findings.map(({ message }) => `  - ${message}`).join("\n")}`);
  process.exit(1);
}
console.log("Project check passed.");

function report(kind: FindingKind, message: string): void {
  findings.push({ kind, message });
}

/** Runs Git in the project; undefined when it fails. */
function git(args: string[], input = ""): Buffer | undefined {
  const result = spawnSync("git", args, { input, maxBuffer: Infinity });
  return result.status === 0 ? result.stdout : undefined;
}

function checkFiles(names: string[]): void {
  const readable: string[] = [];
  for (const file of names) {
    const name = basename(file).toLowerCase();
    if (name.startsWith(".env") && name !== ".env.example") report("environment-file", `${file}: a local environment file must not be committed`);
    // 160000 is another repository inside this one; its files are not part of the commit.
    else if (files.get(file)?.mode !== "160000") readable.push(file);
  }
  for (const [file, content] of readFiles(readable)) {
    if (content) checkText(file, readText(content));
    else report("unreadable", `${file}: Git cannot show it, so it was not checked`);
  }
}

/** Reads the files from the index: that is what the commit holds, also when the file on disk differs. */
function* readFiles(names: string[]): Generator<[string, Buffer | undefined]> {
  // A hundred files for each Git process: one process for each file takes minutes in a large project.
  for (let start = 0; start < names.length; start += 100) {
    const batch = names.slice(start, start + 100);
    const output = git(["cat-file", "--batch"], batch.map((file) => `${files.get(file)?.object}\n`).join("")) ?? Buffer.alloc(0);
    let position = 0;
    for (const file of batch) {
      // For each one: "<object> blob <size>", a line break, the content, a line break. Or "<object> missing".
      const end = output.indexOf("\n", position);
      const [, size] = / blob (\d+)$/.exec(output.toString("latin1", position, end)) ?? [];
      position = end + 1;
      yield [file, size === undefined ? undefined : output.subarray(position, position + Number(size))];
      if (size !== undefined) position += Number(size) + 1;
    }
  }
}

function checkText(file: string, text: string): void {
  const name = basename(file).toLowerCase();
  if (name === ".env.example") {
    for (const line of text.split(/\r?\n/)) {
      const [, variable, value = ""] = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(line) ?? [];
      if (variable !== undefined && !/^(?:|""|''|#.*)$/.test(value.trim())) report("secret", `${file}: ${variable} has a value; describe it in a comment and leave it empty`);
    }
  }
  for (const [what, form] of SECRETS) if (form.test(text)) report("secret", `${file}: seems to hold ${what}`);
  // The packages in it are named like secrets too, next to hashes that look like anything.
  if (name !== "package-lock.json" && holdsNamedSecret(text)) report("secret", `${file}: seems to hold a value under a secret name; write a made-up one like "example-key-1", and rename what is no secret`);
}

function holdsNamedSecret(text: string): boolean {
  const quoted = valuesOf(text, QUOTED).filter((value) => !isName(value) && !INSERTED.test(value));
  const plain = valuesOf(text, PLAIN).filter((value) => !REFERENCE.test(value));
  // Without a digit it is a label, or a reference to something.
  return [...quoted, ...plain].some((value) => /\d/.test(value) && !HARMLESS.test(value));
}

function valuesOf(text: string, form: RegExp): string[] {
  return [...text.matchAll(form)].map(({ groups }) => groups?.value ?? "");
}

/** The name of a colour, a class, a path or an address, which code also calls a token or a key. */
function isName(value: string): boolean {
  const words = value.split(/[-._:/]/);
  return words.length > 1 && words.every((word) => WORD.test(word));
}

/** The text of a file; empty for a picture or another binary file. */
function readText(content: Buffer): string {
  const encoding = encodingOf(content.subarray(0, 8000));
  return encoding === undefined ? "" : new TextDecoder(encoding).decode(content);
}

/** UTF-16, which some programs on Windows write, begins with a mark; or all its zeros are those of Latin letters, on one side of each pair. */
function encodingOf(start: Buffer): "utf-8" | "utf-16le" | "utf-16be" | undefined {
  const mark = start.toString("hex", 0, 2);
  if (mark === "fffe") return "utf-16le";
  if (mark === "feff") return "utf-16be";
  if (!start.includes(0)) return "utf-8";
  const zeros = [0, 1].map((half) => start.filter((byte, index) => byte === 0 && index % 2 === half).length);
  if (zeros[0] === 0 && zeros[1]! > start.length / 4) return "utf-16le";
  if (zeros[1] === 0 && zeros[0]! > start.length / 4) return "utf-16be";
  return undefined;
}

function checkIgnored(): void {
  for (const file of ENV_FILES) {
    // Not the ignore files of this computer's user or of this clone, which no other clone has. A rule with "!" takes a file back.
    const rule = git(["-c", `core.excludesFile=${devNull}`, "check-ignore", "--no-index", "-v", file])?.toString() ?? "";
    if (!/^\.gitignore:\d+:[^!]/.test(rule)) report("guard-rail", `.gitignore must cover ${file}`);
  }
}

function checkGuardRails(): void {
  if (!files.has("package.json")) report("repository", "package.json is not under version control: run `git add .`");
  for (const file of [".env.example", ".gitignore", ".claude/settings.json", ".github/workflows/ci.yml", ...HOOKS, "nexora.project.json"]) {
    if (!files.has(file)) report("guard-rail", `${file} is not under version control: run \`git add -f ${file}\``);
  }
  for (const file of HOOKS) {
    if (files.get(file)?.mode === "100644") report("guard-rail", `${file} is not executable, so Git would skip it: run \`git update-index --chmod=+x ${file}\``);
  }
  const settings = readJson<{ permissions?: { deny?: string[] } }>(".claude/settings.json");
  for (const rule of settings ? DENIED : []) {
    if (!settings?.permissions?.deny?.includes(rule)) report("guard-rail", `.claude/settings.json must deny ${rule}`);
  }
  readJson("nexora.project.json");
  // A clone does not take this setting along. In CI nobody commits.
  if (!process.env.CI && git(["config", "--get", "core.hooksPath"])?.toString().trim() !== ".githooks") {
    report("guard-rail", "the Git hooks are off in this clone: run `npm run setup`");
  }
}

function readJson<Content>(file: string): Content | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Content;
  } catch {
    report("unreadable", `${file} is missing or not JSON`);
    return undefined;
  }
}
