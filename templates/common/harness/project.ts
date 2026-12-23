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

/** Known forms only: a secret without one of them is not recognized. */
const SECRETS: readonly (readonly [string, RegExp])[] = [
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{50,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b|_authToken\s*=\s*(?!\$\{)\S{8,}/],
  ["an API key", /\bsk-[A-Za-z0-9_-]{20,}|(?<![\w+/])sk[A-Za-z0-9]{100,}(?![\w+/=])|\bAKIA[0-9A-Z]{16}\b|\bAIza[A-Za-z0-9_-]{35}/],
  ["a payment key", /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9+/]{24,}/],
  ["a Slack token", /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ["a signed token", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["a password in an address", /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/:@"'<>${}]+:[^\s/@"'<>${}]{3,}@/i],
  [
    "a value under a secret name",
    /\b[A-Z][A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|(?:API|SECRET|PRIVATE|ACCESS)_?KEY)[ \t]*=[ \t]*["']?(?=\S{0,200}\d)(?!your|example|change|replace)[A-Za-z0-9+/_=~-]{8,}(?![\w.([])/,
  ],
];
const DENIED = ["Bash(git push --force*)", "Bash(git push * --force*)", "Bash(git reset --hard*)", "Read(./.env)"];
const HOOKS = [".githooks/pre-commit", ".githooks/pre-push"];

process.chdir(resolve(import.meta.dirname, ".."));
const staged = process.argv.includes("--staged");
const problems: string[] = [];

/** The files under version control, as the next commit would hold them, with their Git mode. */
const files = new Map<string, string>();
if (git("rev-parse", "--show-prefix")?.toString().trim() !== "") {
  problems.push("this folder is no Git repository of its own");
} else {
  for (const entry of (git("ls-files", "--stage", "-z") ?? "").toString().split("\0").filter(Boolean)) {
    files.set(entry.slice(entry.indexOf("\t") + 1), entry.slice(0, 6));
  }
}

const changed = staged ? git("diff", "--cached", "--name-only", "--no-renames", "--diff-filter=d", "-z")?.toString().split("\0") : [...files.keys()];
if (changed === undefined) problems.push("Git cannot list the files of the commit");
for (const file of (changed ?? []).filter(Boolean)) checkFile(file);
checkIgnored();
if (!staged) checkGuardRails();

if (problems.length > 0) {
  console.error(`Project check failed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
  process.exit(1);
}
console.log("Project check passed.");

/** Runs Git in the project; undefined when it fails. */
function git(...args: string[]): Buffer | undefined {
  const result = spawnSync("git", args, { maxBuffer: 256 * 1024 * 1024 });
  return result.status === 0 ? result.stdout : undefined;
}

function checkFile(file: string): void {
  const name = basename(file).toLowerCase();
  if (name.startsWith(".env") && name !== ".env.example") {
    problems.push(`${file}: a local environment file must not be committed`);
    return;
  }
  // Another repository inside this one; its files are not part of the commit.
  if (files.get(file) === "160000") return;
  // From the index: that is what the commit holds, also when the file on disk differs.
  const content = git("show", `:./${file}`);
  if (content === undefined) {
    problems.push(`${file}: Git cannot show it, so it was not checked`);
    return;
  }
  const text = readText(content);
  if (name === ".env.example") {
    for (const line of text.split(/\r?\n/)) {
      const [, variable, value = ""] = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(line) ?? [];
      if (variable !== undefined && !/^(?:|""|''|#.*)$/.test(value.trim())) problems.push(`${file}: ${variable} has a value; describe it in a comment and leave it empty`);
    }
  }
  // Its hashes look like anything; the addresses in it are written by npm.
  if (name === "package-lock.json") return;
  for (const [what, form] of SECRETS) if (form.test(text)) problems.push(`${file}: seems to hold ${what}`);
}

/** The text of a file; empty for a picture or another binary file. */
function readText(content: Buffer): string {
  if (content[0] === 0xff && content[1] === 0xfe) return content.toString("utf16le");
  return content.subarray(0, 8000).includes(0) ? "" : content.toString("utf8");
}

function checkIgnored(): void {
  for (const file of [".env", ".env.local", ".env.production"]) {
    // Without the ignore file of this computer's user, which no other clone has.
    if (!git("-c", `core.excludesFile=${devNull}`, "check-ignore", "--no-index", file)) problems.push(`.gitignore must cover ${file}`);
  }
}

function checkGuardRails(): void {
  if (!files.has("package.json")) problems.push("package.json is not under version control: run `git add .`");
  for (const file of [".env.example", ".github/workflows/ci.yml", ...HOOKS]) {
    if (!files.has(file)) problems.push(`${file} is missing`);
  }
  for (const file of HOOKS) {
    if (files.get(file) === "100644") problems.push(`${file} is not executable, so Git would skip it: run \`git update-index --chmod=+x ${file}\``);
  }
  const settings = readJson<{ permissions?: { deny?: string[] } }>(".claude/settings.json");
  for (const rule of settings ? DENIED : []) {
    if (!settings?.permissions?.deny?.includes(rule)) problems.push(`.claude/settings.json must deny ${rule}`);
  }
  readJson("nexora.project.json");
  // A clone does not take this setting along. In CI nobody commits.
  if (!process.env.CI && git("config", "--get", "core.hooksPath")?.toString().trim() !== ".githooks") {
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
