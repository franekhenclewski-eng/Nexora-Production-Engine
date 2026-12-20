#!/usr/bin/env node
/**
 * Graphify triage against the findings ledger (NEXORA-OP-1 §11).
 *
 *   npm run graphify:triage -- <review.json> [--ledger <path>] [--head <sha>] [--update] [--date YYYY-MM-DD]
 *
 * <review.json> holds the Graphify `review_status` output, `{ head_sha, findings }`, or the PR's review
 * comments (`gh api repos/{owner}/{repo}/pulls/{n}/comments?per_page=100`), whose inline Graphify findings
 * carry Graphify's stable keys. A comment list may cover several reviewed commits: the triage shows the
 * latest one (or --head), and --update records all of them, oldest first.
 * Prints a Markdown triage: new findings, known open ones, and known recurring ones that were
 * already resolved. With --update, records the review in the ledger (statuses are never changed).
 */
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parseLedger, parseReviews, recordReview, renderTriage, triage } from "./graphify-ledger.js";

export const DEFAULT_LEDGER = "docs/quality/graphify-ledger.json";

export function run(argv: string[], cwd = process.cwd()): { output: string; updated: boolean } {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      ledger: { type: "string", default: DEFAULT_LEDGER },
      update: { type: "boolean", default: false },
      head: { type: "string" },
      date: { type: "string" },
    },
  });
  const reviewPath = positionals[0];
  if (!reviewPath || positionals.length > 1) {
    throw new Error("usage: graphify-triage <review.json> [--ledger <path>] [--head <sha>] [--update] [--date YYYY-MM-DD]");
  }
  const ledgerPath = resolve(cwd, values.ledger);
  const ledger = parseLedger(JSON.parse(readFileSync(ledgerPath, "utf8")));
  const reviews = parseReviews(JSON.parse(readFileSync(resolve(cwd, reviewPath), "utf8")));
  if (reviews.length === 0) throw new Error("no Graphify findings in the input");
  const head = values.head;
  const review = head ? reviews.find((r) => r.headSha.startsWith(head)) : reviews.at(-1);
  if (!review) throw new Error(`no Graphify review for head ${head} in the input (heads: ${reviews.map((r) => r.headSha.slice(0, 7)).join(", ")})`);
  const output = renderTriage(triage(ledger, review));
  if (!values.update) return { output, updated: false };
  const seenAt = values.date ?? new Date().toISOString().slice(0, 10);
  const next = reviews.reduce((acc, r) => recordReview(acc, r, seenAt), ledger);
  writeFileSync(ledgerPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return { output: `${output}\nLedger updated: ${values.ledger}\n`, updated: true };
}

function invokedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  try {
    process.stdout.write(run(process.argv.slice(2)).output);
  } catch (error) {
    process.stderr.write(`graphify-triage: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
