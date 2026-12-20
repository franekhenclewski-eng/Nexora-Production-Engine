/**
 * Evidence check for the Graphify findings ledger (NEXORA-OP-1 §11, `npm run check:ledger`).
 *
 * A resolved ledger entry is only as good as its evidence. This check makes the evidence real:
 *  - `test:<file> › <text>`: <text> must be part of the full name of a test that PASSED when the
 *    cited test files were run (a skipped, renamed, deleted or failing test does not count);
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
}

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
  /** Full names of the tests that passed, by repository-relative test file path. */
  passedTests: ReadonlyMap<string, readonly string[]>;
  /** true/false when the commit's existence is known, undefined when it cannot be checked. */
  commitExists: (sha: string) => boolean | undefined;
}

export function checkEvidence(ledger: Ledger, ctx: EvidenceContext): EvidenceProblem[] {
  const problems: EvidenceProblem[] = [];
  for (const entry of ledger.entries) {
    for (const evidence of entry.evidence) {
      const fail = (problem: string) => problems.push({ id: entry.id, evidence, problem });
      const { kind, path, needle } = splitEvidence(evidence);
      if (kind === "test") {
        if (!existsSync(resolve(ctx.root, path))) fail("test file does not exist");
        else if (!needle) fail("names no test (expected `test:<file> › <test name>`)");
        else if (!(ctx.passedTests.get(path) ?? []).some((name) => name.includes(needle))) {
          fail("matches no passing test in that file (skipped, renamed, deleted or failing?)");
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

/** Runs the cited test files with Vitest and returns the full names of the passing tests per file. */
export function runCitedTests(root: string, files: readonly string[]): Map<string, string[]> {
  const passed = new Map<string, string[]>(files.map((f) => [f, []]));
  const existing = files.filter((f) => existsSync(resolve(root, f)));
  if (existing.length === 0) return passed;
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
      passed.set(rel, file.assertionResults.filter((a) => a.status === "passed").map((a) => a.fullName));
    }
    return passed;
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
