// The tools a Claude Code subagent file (.claude/agents/<name>.md) grants. Shared by the tests that check which agent
// may use which MCP server. A file without `tools:` inherits every tool, Microsoft 365 writes included, so a missing
// or empty list is an error here and never "no tools".
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** The YAML front matter of a Markdown file, with LF or CRLF line ends, or undefined when it has none. */
export function frontMatterOf(source: string): Record<string, unknown> | undefined {
  const text = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source)?.[1];
  return text === undefined ? undefined : ((parse(text) as Record<string, unknown> | null) ?? {});
}

/** The tool names in an agent file's front matter, given as a comma-separated string or as a YAML list. */
export function toolsOf(source: string, label: string): string[] {
  const frontMatter = frontMatterOf(source);
  if (frontMatter === undefined) throw new Error(`${label}: no front matter`);
  const value = frontMatter["tools"];
  if (Array.isArray(value) && value.some((name) => typeof name !== "string"))
    throw new Error(`${label}: a tools item is not a tool name: ${JSON.stringify(value)}`);
  const names = (Array.isArray(value) ? (value as string[]) : typeof value === "string" ? value.split(",") : [])
    .map((name) => name.trim())
    .filter((name) => name !== "");
  if (names.length === 0) throw new Error(`${label}: no tools listed, so the agent would inherit every tool`);
  return names;
}

/** The name of every agent in .claude/agents/. */
export const agentNames = (): string[] =>
  readdirSync(fileURLToPath(new URL("../.claude/agents/", import.meta.url)))
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.slice(0, -".md".length))
    .sort();

export const agentTools = (agent: string): string[] =>
  toolsOf(readFileSync(fileURLToPath(new URL(`../.claude/agents/${agent}.md`, import.meta.url)), "utf8"), agent);
