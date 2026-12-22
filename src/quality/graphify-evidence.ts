/**
 * Evidence check for the Graphify findings ledger (NEXORA-OP-1 §11, `npm run check:ledger`).
 *
 * A resolved ledger entry is only as good as its evidence. This check makes the evidence real:
 *  - `test:<file> › <text>`: <text> (at least MIN_TEST_NEEDLE characters) must be part of the full name
 *    of a test in that file, and EVERY test whose full name contains it must have PASSED when the cited
 *    test files were run: an ambiguous <text> that also matches a skipped or failing test fails, and so
 *    does one that matches nothing (renamed or deleted); the problem lists every match with its status;
 *  - `doc:<file> › <text>`: the file exists and contains <text>;
 *  - `commit:<sha>`: the commit exists in this repository (skipped, with a note, in a shallow clone).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Ledger } from "./graphify-ledger.js";

export interface EvidenceProblem {
  id: string;
  evidence: string;
  problem: string;
  /** For a `test:` evidence: every test of the cited file whose full name contains the cited text. */
  matches?: TestResult[];
}

/** One test of a run: its full name and Vitest status (passed, skipped, todo, failed, ...). */
export interface TestResult {
  fullName: string;
  status: string;
}

/** Shortest cited test text accepted: a shorter one matches tests by accident (Part I finding 048). */
export const MIN_TEST_NEEDLE = 12;

/** Splits `kind:path › text › more` into the path and the text after it (segments joined by a space). */
export function splitEvidence(evidence: string): { kind: string; path: string; needle?: string } {
  const colon = evidence.indexOf(":");
  const kind = evidence.slice(0, colon);
  const [path, ...rest] = evidence.slice(colon + 1).split(" › ");
  const needle = rest.join(" ").trim();
  return { kind, path: path!.trim(), ...(needle ? { needle } : {}) };
}

/** Test files cited as evidence by any entry. */
export function citedTestFiles(ledger: Ledger): string[] {
  const files = new Set<string>();
  for (const entry of ledger.entries) {
    for (const e of entry.evidence) if (e.startsWith("test:")) files.add(splitEvidence(e).path);
  }
  return [...files].sort();
}

export interface EvidenceContext {
  root: string;
  /** Every test of the run (full name and status), by repository-relative test file path. */
  testResults: ReadonlyMap<string, readonly TestResult[]>;
  /** true/false when the commit's existence is known, undefined when it cannot be checked. */
  commitExists: (sha: string) => boolean | undefined;
}

export function checkEvidence(ledger: Ledger, ctx: EvidenceContext): EvidenceProblem[] {
  const problems: EvidenceProblem[] = [];
  for (const entry of ledger.entries) {
    for (const evidence of entry.evidence) {
      const fail = (problem: string, matches?: TestResult[]) =>
        problems.push({ id: entry.id, evidence, problem, ...(matches ? { matches } : {}) });
      const { kind, path, needle } = splitEvidence(evidence);
      if (kind === "test") {
        if (!existsSync(resolve(ctx.root, path))) fail("test file does not exist");
        else if (!needle) fail("names no test (expected `test:<file> › <test name>`)");
        else if (needle.length < MIN_TEST_NEEDLE) fail(`cited test name is shorter than ${MIN_TEST_NEEDLE} characters (ambiguous)`);
        else {
          const matches = (ctx.testResults.get(path) ?? []).filter((t) => t.fullName.includes(needle)).map((t) => ({ ...t }));
          const notPassed = matches.filter((t) => t.status !== "passed");
          if (matches.length === 0) fail("matches no test in that file (renamed, deleted, or the file did not run?)", matches);
          else if (notPassed.length > 0) {
            const listed = matches.map((t) => `${JSON.stringify(t.fullName)} (${t.status})`).join(", ");
            fail(
              matches.length === 1
                ? `matches a test that did not pass: ${listed}`
                : `ambiguous: matches ${matches.length} tests and ${notPassed.length} did not pass: ${listed}`,
              matches,
            );
          }
        }
      } else if (kind === "doc") {
        if (!existsSync(resolve(ctx.root, path))) fail("file does not exist");
        else if (needle && !readFileSync(resolve(ctx.root, path), "utf8").includes(needle)) fail("file does not contain the cited text");
      } else if (kind === "commit") {
        if (ctx.commitExists(path) === false) fail("commit does not exist in this repository");
      }
    }
  }
  return problems;
}

/** Runs the cited test files with Vitest and returns every test (full name and status) per file. */
export function runCitedTests(root: string, files: readonly string[]): Map<string, TestResult[]> {
  const results = new Map<string, TestResult[]>(files.map((f) => [f, []]));
  const existing = files.filter((f) => existsSync(resolve(root, f)));
  if (existing.length === 0) return results;
  const vitest = join(root, "node_modules", "vitest", "vitest.mjs");
  if (!existsSync(vitest)) throw new Error(`vitest not found at ${vitest}: run npm ci`);
  const dir = mkdtempSync(join(tmpdir(), "nexora-ledger-"));
  const out = join(dir, "results.json");
  try {
    spawnSync(process.execPath, [vitest, "run", ...existing, "--reporter=json", `--outputFile=${out}`], { cwd: root, encoding: "utf8" });
    if (!existsSync(out)) throw new Error("vitest produced no JSON report");
    const report = JSON.parse(readFileSync(out, "utf8")) as {
      testResults: { name: string; assertionResults: { fullName: string; status: string }[] }[];
    };
    for (const file of report.testResults) {
      const rel = existing.find((f) => resolve(root, f) === resolve(file.name));
      if (!rel) continue;
      results.set(rel, file.assertionResults.map((a) => ({ fullName: a.fullName, status: a.status })));
    }
    return results;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Commit lookup with git; undefined (unknown) outside a repository or in a shallow clone. */
export function gitCommitLookup(root: string): (sha: string) => boolean | undefined {
  const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const shallow = git("rev-parse", "--is-shallow-repository");
  if (shallow.status !== 0 || shallow.stdout.trim() !== "false") return () => undefined;
  return (sha) => git("cat-file", "-e", `${sha}^{commit}`).status === 0;
}
