// Every restatement of the NEXORA-OP-1 §8a report ending agrees with the policy, and the report ending is defined one
// way: a report ends with "To fix" and "Proposals" and nothing follows them. The §7 status goes in the report's body,
// before them, so no restatement says a report "ends with" a status. Since the full-merge-autonomy amendment
// (2026-12-20) there is no go-ahead request after the closing sections either: a merge needs none (§2.5).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const RESTATEMENTS = [
  "docs/policy/OPERATING-POLICY.md",
  "CLAUDE.md",
  "docs/workflows/PR-LIFECYCLE.md",
  ".claude/agents/nexora-pr-steward.md",
  ".claude/skills/nexora-pr-lifecycle/SKILL.md",
];

/** The file's text as sentences: whitespace collapsed, split after a full stop that ends a sentence. */
function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.:])\s+(?=[A-Z*`(_\d-])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** The policy's rules without its header table, whose Amended rows keep the history of the removed go-ahead rule. */
const withoutHistory = (file: string, text: string): string =>
  file === "docs/policy/OPERATING-POLICY.md" ? text.slice(text.indexOf("\n## 1. ")) : text;

const ENDS_WITH_CLOSING = /\b(?:ends?|ending|closed by|closes with)\b[^.]{0,80}\*\*To fix\*\*.{0,80}\*\*Proposals\*\*/;
const NOTHING_FOLLOWS = /nothing follows them/;
/** The policy's own §8a wording: the two closing sections as a numbered list, nothing after them. */
const POLICY_CLOSING_LIST = /\*\*ends with two closing sections\*\*, in this order, and nothing follows them: 1\. \*\*To fix\*\*.{0,400}2\. \*\*Proposals\*\*/;

/** The text says a report ends with To fix and Proposals: in one sentence, or as the policy's numbered list. */
const endsWithClosing = (text: string): boolean =>
  sentences(text).some((s) => ENDS_WITH_CLOSING.test(s)) || POLICY_CLOSING_LIST.test(text.replace(/\s+/g, " "));

/** A request for the user's go-ahead placed in or after a report (the rule removed on 2026-12-20). */
const GO_AHEAD_REQUEST = [
  /followed only by the go-ahead/,
  /separate last paragraph/,
  /asks? for (?:the |their )?go-ahead/,
  /asking for it \(PR number/,
  /go-ahead request/,
];

/** A sentence that makes the §7 status the end of a report (the second, contradicting definition of the ending). */
const ENDS_WITH_STATUS = /\b(?:ends?|ending)\b(?:(?!\*\*To fix\*\*)[^.]){0,40}\b(?:a|one|exactly one)\s+(?:§7\s+)?status\b/i;

function goAheadRequests(text: string): string[] {
  return sentences(text).filter((s) => GO_AHEAD_REQUEST.some((re) => re.test(s)));
}

function endsWithStatus(text: string): string[] {
  return sentences(text).filter((s) => ENDS_WITH_STATUS.test(s));
}

describe("the §8a report ending is defined one way (To fix, Proposals, nothing after them)", () => {
  it.each(RESTATEMENTS)("%s: a report ends with To fix and Proposals, nothing follows, and no go-ahead request", (file) => {
    const text = withoutHistory(file, readFileSync(join(ROOT, file), "utf8"));
    expect(endsWithClosing(text), file).toBe(true);
    expect(text.replace(/\s+/g, " "), file).toMatch(NOTHING_FOLLOWS);
    expect(goAheadRequests(text), file).toEqual([]);
  });

  it.each(RESTATEMENTS)("%s: no sentence makes the §7 status the end of a report", (file) => {
    expect(endsWithStatus(readFileSync(join(ROOT, file), "utf8")), file).toEqual([]);
  });

  it("§7 puts the status in the report's body, before the closing sections", () => {
    const policy = readFileSync(join(ROOT, "docs/policy/OPERATING-POLICY.md"), "utf8").replace(/\s+/g, " ");
    expect(policy).toMatch(
      /Every PR report gives exactly one status, in its body: the report itself always ends with the §8a closing sections \(To fix, then Proposals\), never with the status\./,
    );
    expect(policy).toMatch(/gives the §8 fields and one §7 status, in the report's body before the two closing sections/);
  });

  it("every restatement mentions the closing sections at all", () => {
    for (const file of RESTATEMENTS) expect(readFileSync(join(ROOT, file), "utf8")).toMatch(/\*\*To fix\*\*/);
  });

  it("flags the old and contradicting wordings (the detectors themselves)", () => {
    // The removed go-ahead request after the closing sections.
    expect(goAheadRequests("Every report ends with **To fix** and **Proposals**, followed only by the go-ahead request.")).toHaveLength(1);
    expect(goAheadRequests("always closed by **To fix** and **Proposals**. When a PR needs the user's go-ahead, a separate last paragraph after those asks for it.")).toHaveLength(1);
    expect(goAheadRequests("end the stage report, after **To fix** and **Proposals**, with a separate last paragraph asking for it (PR number, head commit)")).toHaveLength(1);
    expect(goAheadRequests("Every report ends with **To fix** and **Proposals**; nothing follows them.")).toEqual([]);
    expect(goAheadRequests("The agent merges it with no go-ahead from the user.")).toEqual([]);
    // The §7 status as the end of a report.
    expect(endsWithStatus("Every PR report ends with exactly one status:")).toHaveLength(1);
    expect(endsWithStatus("End PR reports with a status from NEXORA-OP-1 §7.")).toHaveLength(1);
    expect(endsWithStatus("End with one status from NEXORA-OP-1 §7 and the report fields of §8.")).toHaveLength(1);
    expect(endsWithStatus("Every PR report gives exactly one status, in its body: the report itself always ends with the §8a closing sections (To fix, then Proposals), never with the status.")).toEqual([]);
    expect(endsWithStatus("Give every PR report one status from NEXORA-OP-1 §7, in its body, before the closing sections.")).toEqual([]);
    expect(endsWithStatus("a detailed report with the §8 fields and one §7 status in its body, ending with **To fix** and **Proposals**; nothing follows them.")).toEqual([]);
    expect(endsWithClosing("It always **ends with two closing sections**, in this order, and nothing follows them:\n\n1. **To fix** — a\n2. **Proposals** — b")).toBe(true);
    expect(endsWithClosing("It always **ends with two closing sections**, in this order:\n\n1. **To fix** — a\n2. **Proposals** — b")).toBe(false);
    expect(endsWithClosing("Every report ends with **To fix** and **Proposals**; nothing follows them.")).toBe(true);
    // The policy's history rows are not rules.
    expect(withoutHistory("docs/policy/OPERATING-POLICY.md", "| Amended | x go-ahead request |\n\n## 1. Rules\nbody")).toBe("\n## 1. Rules\nbody");
  });
});
