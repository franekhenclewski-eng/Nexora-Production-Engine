// Stage I Part I, P4 (NX-AUD-015, 019, 020): the Microsoft 365 integration documents where client data lives,
// who writes and reads it and how long it is kept; the connector's account-wide scopes are a recorded known
// limitation; the public commit metadata is recorded in STATUS. The Skills that write client data point to it.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { agentNames, agentTools } from "./agent-tools.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const norm = (text: string): string => text.replace(/\s+/g, " ").trim();

const DOC = "docs/integrations/MICROSOFT-365.md";

/** A level-2 section of the doc, from its heading to the next level-2 heading or the end. */
function section(heading: RegExp): string {
  const text = read(DOC);
  const start = text.search(heading);
  if (start < 0) return "";
  const rest = text.slice(start + 1);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The rows of the client-data table, keyed by their first cell. */
function rows(): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of section(/^## 6\. Client data$/m).split("\n")) {
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length === 2 && cells[0] !== "Topic" && !/^-+$/.test(cells[0] ?? "")) map.set(cells[0] ?? "", cells[1] ?? "");
  }
  return map;
}

describe("NX-AUD-015: MICROSOFT-365.md §6 documents client data", () => {
  const table = rows();

  it("has a row for location, contents, writes, access, retention, the local copy and credentials", () => {
    expect([...table.keys()]).toEqual(["Location", "Contents", "Writes", "Access", "Retention", "Local copy", "Passwords and keys"]);
  });

  it("names the per-client subfolder and keeps templates apart", () => {
    expect(table.get("Location")).toMatch(/`Nexora documents\/Clients\/<project>\/`, one subfolder per client project/);
    expect(table.get("Location")).toMatch(/The templates stay at the top level of "Nexora documents"/);
  });

  it("writes only from the main session; the only agent with Microsoft 365 tools reads", () => {
    expect(table.get("Writes")).toMatch(/Only the main Claude Code session writes there/);
    expect(table.get("Writes")).toMatch(/only `nexora-intake-analyst` has Microsoft 365 tools, and they are read-only/);
    // The premise: no other agent has a Microsoft 365 tool, and the intake analyst has only the two read tools.
    const others = agentNames().filter((agent) => agent !== "nexora-intake-analyst");
    expect(others.length).toBeGreaterThan(0);
    for (const agent of others)
      expect(agentTools(agent).filter((t) => t.startsWith("mcp__Microsoft_365")), agent).toEqual([]);
    const m365 = agentTools("nexora-intake-analyst").filter((t) => t.startsWith("mcp__Microsoft_365"));
    expect(m365.sort()).toEqual(["mcp__Microsoft_365__read_resource", "mcp__Microsoft_365__sharepoint_folder_search"]);
  });

  it("ties sharing and deletion to the user's authorization", () => {
    expect(table.get("Access")).toMatch(/never through an "anyone with the link" link/);
    expect(table.get("Access")).toMatch(/needs the user's authorization \(NEXORA-OP-1 §4\.4\)/);
    expect(table.get("Retention")).toMatch(/NEXORA deletes nothing in it on its own: deleting client data needs the user's authorization \(NEXORA-OP-1 §4\.2\)/);
    expect(table.get("Retention")).toMatch(/a contractual decision for the user \(NEXORA-OP-1 §4\.4\)/);
    // The policy sections it cites say what the rows rely on.
    const policy = norm(read("docs/policy/OPERATING-POLICY.md"));
    expect(policy).toMatch(/### 4\.2 Destructive or irreversible operations .*anything that could permanently destroy user data/);
    expect(policy).toMatch(/### 4\.4 Production and external commitments .*accepting legal, licensing or contractual obligations/);
  });

  it("the Skills that write client data point to §6", () => {
    expect(norm(read(".claude/skills/nexora-client-documents/SKILL.md"))).toMatch(
      /Save the filled copy to the client's subfolder `Clients\/<project>\/` in "Nexora documents" — never to Git\. The location, access and retention of client data: docs\/integrations\/MICROSOFT-365\.md §6/,
    );
    expect(norm(read(".claude/skills/nexora-intake/SKILL.md"))).toMatch(
      /location, access and retention: docs\/integrations\/MICROSOFT-365\.md §6/,
    );
  });

  it("the links to §6 resolve to its heading", () => {
    expect(read(DOC)).toMatch(/^## 6\. Client data$/m);
    expect(read(DOC)).toContain("[§6](#6-client-data)");
    expect(read("docs/STATUS.md")).toContain("(integrations/MICROSOFT-365.md#6-client-data)");
  });
});

describe("NX-AUD-019: the connector's scopes are a recorded known limitation", () => {
  it("MICROSOFT-365.md §2 says the scopes are account-wide and confinement is procedural", () => {
    const access = norm(section(/^## 2\. How access works$/m));
    expect(access).toMatch(/Both are \*\*account-wide\*\*: they reach every file of the signed-in OneDrive, not only this folder/);
    expect(access).toMatch(/\*\*Known limitation:\*\* keeping the work inside "Nexora documents" is procedural, not technical/);
  });

  it("the registry annotates requiredScopes with the same limitation and lists the documented scopes", () => {
    const registry = JSON.parse(read("integrations/microsoft365/nexora-documents.json")) as {
      $comment: string;
      connector: { requiredScopes: string[] };
    };
    expect(registry.$comment).toMatch(/connector\.requiredScopes records the connector's scopes at verification; they are account-wide, not limited to this folder \(known limitation\)/);
    expect(registry.connector.requiredScopes).toEqual(["Files.Read.All", "Files.ReadWrite.All"]);
    for (const scope of registry.connector.requiredScopes) expect(read(DOC)).toContain(`\`${scope}\``);
  });

  it("STATUS lists it under Known limitations", () => {
    const status = norm(read("docs/STATUS.md"));
    expect(status).toMatch(/Microsoft 365 connector scopes \(`Files\.Read\.All`, `Files\.ReadWrite\.All`\) are account-wide; keeping the work inside "Nexora documents" is procedural, not technical/);
  });
});

describe("NX-AUD-020: public commit metadata is recorded without a history rewrite", () => {
  it("STATUS records it, names the user's settings and rules out a rewrite", () => {
    const status = norm(read("docs/STATUS.md"));
    expect(status).toMatch(/some commits by the account owner, PR merge commits included, carry a personal e-mail address in their author field\. It stays in the history, since removing it would need a history rewrite \(NEXORA-OP-1 §3\)/);
    expect(status).toMatch(/"Keep my email addresses private" and "Block command line pushes that expose my email"/);
  });

  const ALLOWED_ADDRESS = /^noreply@|@users\.noreply\.github\.com$|@example\.(?:com|org)$/;

  it("no document names an e-mail address outside the no-reply and placeholder forms", () => {
    expect("123+user@users.noreply.github.com").toMatch(ALLOWED_ADDRESS);
    expect("user@users.noreply.github.com.example.net").not.toMatch(ALLOWED_ADDRESS);
    const markdown = [".", "docs", ".claude/agents", ".claude/skills", ".github"].flatMap((dir) =>
      readdirSync(join(ROOT, dir), { recursive: dir !== ".", encoding: "utf8" })
        .filter((file) => file.endsWith(".md"))
        .map((file) => join(dir, file)),
    );
    expect(markdown).toEqual(expect.arrayContaining(["CLAUDE.md", join(DOC), join("docs/policy/OPERATING-POLICY.md")]));
    for (const file of [...markdown, "integrations/microsoft365/nexora-documents.json"]) {
      const addresses = read(file).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
      expect(addresses.filter((a) => !ALLOWED_ADDRESS.test(a)), file).toEqual([]);
    }
  });
});
