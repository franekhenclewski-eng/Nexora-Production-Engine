#!/usr/bin/env node
/**
 * Read-only reports on the Graphify findings ledger (docs/quality/GRAPHIFY-LEDGER.md "Lookup and metrics").
 *
 *   npm run ledger:lookup -- [<words>] [--title <t>] [--file <path>] [--symbol <s>] [--key <hex>] [--id <id>]
 *                            [--limit <n>] [--json] [--ledger <path>]
 *   npm run ledger:metrics -- [--json] [--ledger <path>]
 *
 * lookup prints the first 10 results, and with --json all of them; --limit sets the number for both.
 * Look a defect up before you investigate it: lookup searches every file and any wording, and proposes candidates.
 * Neither command writes anything or changes how graphify:triage matches a finding.
 */
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_LEDGER, readLedger } from "./graphify-triage-cli.js";
import { fingerprint, ledgerMetrics, lookupFindings, renderLookup, renderMetrics } from "./ledger-registry.js";

const USAGE =
  "usage: ledger:lookup -- [<words>] [--title <t>] [--file <path>] [--symbol <s>] [--key <hex>] [--id <GF-nnnn or external id>] [--limit <n>] [--json] [--ledger <path>]\n" +
  "       ledger:metrics -- [--json] [--ledger <path>]";
/** Results printed as text without --limit; --json then gives every result. */
const DEFAULT_LIMIT = 10;

/** Runs `lookup` or `metrics` (the first argument) and returns its output. */
export function runRegistry(argv: readonly string[], cwd = process.cwd()): string {
  const [command, ...args] = argv;
  const common = { json: { type: "boolean", default: false }, ledger: { type: "string", default: DEFAULT_LEDGER } } as const;
  if (command === "metrics") {
    const { values } = parseArgs({ args, options: common });
    const metrics = ledgerMetrics(readLedger(resolve(cwd, values.ledger)));
    return values.json ? `${JSON.stringify(metrics, null, 2)}\n` : renderMetrics(metrics);
  }
  if (command !== "lookup") throw new Error(USAGE);
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...common,
      title: { type: "string" },
      file: { type: "string" },
      symbol: { type: "string" },
      key: { type: "string" },
      id: { type: "string" },
      limit: { type: "string" },
    },
  });
  const { title, file, symbol, key, id } = values;
  const query = { title, file, symbol, key, id, words: positionals.join(" ") };
  if (!Object.values(query).some((v) => v?.trim())) throw new Error(`give something to look up\n${USAGE}`);
  if (values.limit !== undefined && !/^[1-9]\d*$/.test(values.limit)) throw new Error(`--limit must be a positive whole number, got ${JSON.stringify(values.limit)}`);
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  const results = lookupFindings(readLedger(resolve(cwd, values.ledger)), query);
  if (!values.json) return renderLookup(results, limit ?? DEFAULT_LIMIT);
  const shown = results.slice(0, limit).map((r) => ({ ...r, fingerprint: fingerprint(r.entry) }));
  return `${JSON.stringify({ total: results.length, results: shown }, null, 2)}\n`;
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
    process.stdout.write(runRegistry(process.argv.slice(2)));
  } catch (error) {
    process.stderr.write(`ledger: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
