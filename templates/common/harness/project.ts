/**
 * Checks that the project keeps its secrets and its guard rails. It uses nothing but Node and Git, so it needs no install.
 *   node harness/project.ts            every file under version control, and the guard rails
 *   node harness/project.ts --staged   the files of the commit being made (.githooks/pre-commit)
 * No message repeats a value that was found.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { devNull } from "node:os";
import { basename, resolve } from "node:path";

/** Known forms only: a secret without one of them is found by its name, or not at all. */
const SECRETS: readonly (readonly [string, RegExp])[] = [
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{50,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b|_authToken\s*=\s*(?!\$\{)\S{8,}/],
  ["an API key", /\bsk-(?=[\w-]{0,200}\d)(?=[\w-]{0,200}[A-Z])[\w-]{20}|(?<![\w+/])sk[A-Za-z0-9]{100,}(?![\w+/=])|\bAKIA[0-9A-Z]{16}\b|\bAIza[A-Za-z0-9_-]{35}/],
  ["a payment key", /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9+/]{24,}/],
  ["a Slack token", /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ["a signed token", /(?<![\w-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["a password in an address", /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/:@"'<>${}]+:[^\s/@"'<>${}]{3,}@/i],
];
/**
 * A name in capitals, as variables of the environment have it, with a value behind ":" or "=": API_TOKEN=…,
 * "API_TOKEN": "…", const API_TOKEN: string = "…". A value without quotes that goes on like an expression is code.
 */
const NAMED_VARIABLE =
  /(?<!\w)[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|(?:API|SECRET|PRIVATE|ACCESS)_?KEY)["'`]?[ \t]*(?::[ \w|]{1,40})?[:=](?:\s*(["'`])(?<quoted>(?:(?!\1)\S){8,})\1|[ \t]*(?!\w*[.([<])(?<plain>[^\s"'`$<>{}()[\],;]{8,}))/g;
/** The same for a name in any case, such as apiKey or db_password. Here only a value in quotes is one: the rest is code. */
const NAMED_LITERAL =
  /(?<![\w-])[\w-]*(?:secret|token|password|(?:api|secret|private|access)[_-]?key)["'`]?[ \t]*(?::[ \w|]{1,40})?[:=]\s*(["'`])(?<quoted>(?:(?!\1)\S){8,})\1/gi;
/** Words and short numbers: the name of a colour, a path or an address, which code also calls a token or a key. */
const SLUG = /^[a-z]*\d{0,4}(?:[-._:/][a-z]*\d{0,4})+$/;
/** A stand-in that says so, a text with a value put into it, or a type such as Uint8Array. */
const HARMLESS = /^(?:your|example|change|replace|[<{])|placeholder|\$\{|^\w+Array$/i;

const ENV_FILES = [".env", ".env.local", ".env.development", ".env.test", ".env.production"];
const DENIED = ["Bash(git push --force*)", "Bash(git push * --force*)", "Bash(git reset --hard*)", ...ENV_FILES.map((file) => `Read(./${file})`)];
const HOOKS = [".githooks/pre-commit", ".githooks/pre-push"];

process.chdir(resolve(import.meta.dirname, ".."));
const staged = process.argv.includes("--staged");
const problems: string[] = [];

/** The files under version control, as the next commit would hold them. */
const files = new Map<string, { mode: string; object: string }>();
if (git(["rev-parse", "--show-prefix"])?.toString().trim() !== "") {
  problems.push("this folder is no Git repository of its own");
} else {
  for (const entry of (git(["ls-files", "--stage", "-z"]) ?? "").toString().split("\0").filter(Boolean)) {
    const [mode = "", object = ""] = entry.split(" ", 2);
    files.set(entry.slice(entry.indexOf("\t") + 1), { mode, object });
  }
}

const changed = staged ? git(["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=d", "-z"])?.toString().split("\0") : [...files.keys()];
if (changed === undefined) problems.push("Git cannot list the files of the commit");
checkFiles((changed ?? []).filter(Boolean));
checkIgnored();
if (!staged) checkGuardRails();

if (problems.length > 0) {
  console.error(`Project check failed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
  process.exit(1);
}
console.log("Project check passed.");

/** Runs Git in the project; undefined when it fails. */
function git(args: string[], input = ""): Buffer | undefined {
  const result = spawnSync("git", args, { input, maxBuffer: Infinity });
  return result.status === 0 ? result.stdout : undefined;
}

function checkFiles(names: string[]): void {
  const readable: string[] = [];
  for (const file of names) {
    const name = basename(file).toLowerCase();
    if (name.startsWith(".env") && name !== ".env.example") problems.push(`${file}: a local environment file must not be committed`);
    // 160000 is another repository inside this one; its files are not part of the commit.
    else if (files.get(file)?.mode !== "160000") readable.push(file);
  }
  for (const [file, content] of readFiles(readable)) {
    if (content) checkText(file, readText(content));
    else problems.push(`${file}: Git cannot show it, so it was not checked`);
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
      if (variable !== undefined && !/^(?:|""|''|#.*)$/.test(value.trim())) problems.push(`${file}: ${variable} has a value; describe it in a comment and leave it empty`);
    }
  }
  // Its hashes look like anything; the addresses in it are written by npm.
  if (name === "package-lock.json") return;
  for (const [what, form] of SECRETS) if (form.test(text)) problems.push(`${file}: seems to hold ${what}`);
  if (holdsNamedSecret(text)) problems.push(`${file}: seems to hold a value under a secret name; begin a made-up one with "example"`);
}

function holdsNamedSecret(text: string): boolean {
  const variables = [...text.matchAll(NAMED_VARIABLE)].map(({ groups }) => groups?.quoted ?? groups?.plain ?? "");
  const literals = [...text.matchAll(NAMED_LITERAL)].map(({ groups }) => groups?.quoted ?? "").filter((value) => !SLUG.test(value));
  // Without a digit it is a label, or a reference to something.
  return [...variables, ...literals].some((value) => /\d/.test(value) && !HARMLESS.test(value));
}

/** The text of a file; empty for a picture or another binary file. */
function readText(content: Buffer): string {
  if (content[0] === 0xff && content[1] === 0xfe) return content.toString("utf16le");
  return content.subarray(0, 8000).includes(0) ? "" : content.toString("utf8");
}

function checkIgnored(): void {
  for (const file of ENV_FILES) {
    // Without the ignore file of this computer's user, which no other clone has.
    if (!git(["-c", `core.excludesFile=${devNull}`, "check-ignore", "--no-index", file])) problems.push(`.gitignore must cover ${file}`);
  }
}

function checkGuardRails(): void {
  if (!files.has("package.json")) problems.push("package.json is not under version control: run `git add .`");
  for (const file of [".env.example", ".github/workflows/ci.yml", ...HOOKS]) {
    if (!files.has(file)) problems.push(`${file} is missing`);
  }
  for (const file of HOOKS) {
    if (files.get(file)?.mode === "100644") problems.push(`${file} is not executable, so Git would skip it: run \`git update-index --chmod=+x ${file}\``);
  }
  const settings = readJson<{ permissions?: { deny?: string[] } }>(".claude/settings.json");
  for (const rule of settings ? DENIED : []) {
    if (!settings?.permissions?.deny?.includes(rule)) problems.push(`.claude/settings.json must deny ${rule}`);
  }
  readJson("nexora.project.json");
  // A clone does not take this setting along. In CI nobody commits.
  if (!process.env.CI && git(["config", "--get", "core.hooksPath"])?.toString().trim() !== ".githooks") {
    problems.push("the Git hooks are off in this clone: run `npm run setup`");
  }
}

function readJson<Content>(file: string): Content | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Content;
  } catch {
    problems.push(`${file} is missing or not JSON`);
    return undefined;
  }
}
