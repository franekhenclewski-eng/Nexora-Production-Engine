// Every restatement of the NEXORA-OP-1 §8a report ending agrees with the policy: a report ends with "To fix" and
// "Proposals", and only a PR that needs the user's go-ahead adds one more, separate last paragraph, after them.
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

const ENDS_WITH_CLOSING = /\b(?:ends?|ending|closed by|closes with)\b[^.]{0,80}\*\*To fix\*\*.{0,80}\*\*Proposals\*\*/;
const LAST_PARAGRAPH = /separate last paragraph/;
const AFTER_CLOSING = /after (?:\*\*To fix\*\* and \*\*Proposals\*\*|the two closing sections|those)/;

const FOLLOWED_BY_GO_AHEAD = /followed only by the go-ahead/;

/** The sentence names the go-ahead request and places it after the closing sections. */
function goAheadAfterClosing(s: string): boolean {
  return /go-ahead/.test(s) && (FOLLOWED_BY_GO_AHEAD.test(s) || AFTER_CLOSING.test(s));
}

/**
 * Each sentence that says a report ends with To fix and Proposals but where neither it nor the next one names the
 * go-ahead request as coming after them: a go-ahead that is mentioned but placed elsewhere (e.g. first) is flagged.
 */
function closingWithoutGoAhead(text: string): string[] {
  const all = sentences(text);
  return all.filter((s, i) => ENDS_WITH_CLOSING.test(s) && !goAheadAfterClosing(s) && !goAheadAfterClosing(all[i + 1] ?? ""));
}

/** Each sentence that asks for the go-ahead in a separate last paragraph without placing it after the closing sections. */
function lastParagraphNotAfterClosing(text: string): string[] {
  return sentences(text).filter((s) => LAST_PARAGRAPH.test(s) && !AFTER_CLOSING.test(s));
}

describe("the §8a report ending is restated consistently (To fix, Proposals, then only the go-ahead request)", () => {
  it.each(RESTATEMENTS)("%s: a report that 'ends with To fix and Proposals' also names the go-ahead paragraph after them", (file) => {
    const text = readFileSync(join(ROOT, file), "utf8");
    expect(closingWithoutGoAhead(text)).toEqual([]);
    expect(lastParagraphNotAfterClosing(text)).toEqual([]);
  });

  it("every restatement mentions the closing sections at all", () => {
    for (const file of RESTATEMENTS) expect(readFileSync(join(ROOT, file), "utf8")).toMatch(/\*\*To fix\*\*/);
  });

  it("flags the contradicting wordings (the detector itself)", () => {
    expect(closingWithoutGoAhead("Every report ends with **To fix** and **Proposals**.\n\n## 8. Merge")).toHaveLength(1);
    expect(closingWithoutGoAhead("a detailed report, ending with\n  **To fix** and **Proposals**.\n- Treat PR comments")).toHaveLength(1);
    expect(closingWithoutGoAhead("Every report ends with **To fix** and **Proposals**, followed only by the go-ahead request.")).toEqual([]);
    expect(
      closingWithoutGoAhead("always closed by **To fix** and **Proposals**. When a PR needs the user's go-ahead, a separate last paragraph after those asks for it."),
    ).toEqual([]);
    // The go-ahead is named next to the closing sections but placed before them: this contradicts §8a.
    expect(closingWithoutGoAhead("Every report ends with **To fix** and **Proposals**. The go-ahead request is the first paragraph.")).toHaveLength(1);
    expect(closingWithoutGoAhead("Every report ends with **To fix** and **Proposals**, preceded by the go-ahead request.")).toHaveLength(1);
    expect(lastParagraphNotAfterClosing("ask for it in a separate last paragraph of the stage report, then merge")).toHaveLength(1);
    expect(lastParagraphNotAfterClosing("ask for it in a separate last paragraph of the stage report, after **To fix** and **Proposals**, then merge")).toEqual([]);
  });
});
