// The tools a Claude Code subagent file (.claude/agents/<name>.md) grants. Shared by the tests that check which agent
// may use which MCP server. A file without `tools:` inherits every tool, Microsoft 365 writes included, so a missing
// or empty list is an error here and never "no tools".
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** The tool names in an agent file's front matter, given as a comma-separated string or as a YAML list. */
export function toolsOf(source: string, label: string): string[] {
  const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source)?.[1];
  if (frontMatter === undefined) throw new Error(`${label}: no front matter`);
  const value: unknown = (parse(frontMatter) as Record<string, unknown> | null)?.["tools"];
  const names = (Array.isArray(value) ? value.map(String) : typeof value === "string" ? value.split(",") : [])
    .map((name) => name.trim())
    .filter((name) => name !== "");
  if (names.length === 0) throw new Error(`${label}: no tools listed, so the agent would inherit every tool`);
  return names;
}

export const agentTools = (agent: string): string[] =>
  toolsOf(readFileSync(fileURLToPath(new URL(`../.claude/agents/${agent}.md`, import.meta.url)), "utf8"), agent);
