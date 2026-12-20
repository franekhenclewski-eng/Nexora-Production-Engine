// NEXORA-OP-1 §2.5 step 4 describes the gate's go-ahead comment, and a change to what it says about that comment is
// recorded as an amendment of the policy. The merge outcomes and their exit codes are the CLI's to document (its
// header, PR-LIFECYCLE §8 and the nexora-pr-lifecycle Skill), not the policy's: a lane that may only touch the
// policy's wording about the comment must not add a rule there (review of lane GATE4, round 1).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POLICY = readFileSync(join(ROOT, "docs/policy/OPERATING-POLICY.md"), "utf8");

/** Step 4 of §2.5's go-ahead procedure: from "4. Before the merge call" to the paragraph after it. */
function goAheadStep4(text: string): string {
  const start = text.indexOf("\n4. Before the merge call the gate posts a comment on the PR");
  if (start < 0) throw new Error("NEXORA-OP-1 §2.5 step 4 not found");
  const end = text.indexOf("\n\n", start + 1);
  return text.slice(start, end < 0 ? undefined : end).replace(/\s+/g, " ").trim();
}

/** The header table's "Amended" rows. */
function amendedRows(text: string): string[] {
  return text.split("\n").filter((line) => /^\|\s*Amended\s*\|/.test(line));
}

describe("NEXORA-OP-1 §2.5 step 4: the go-ahead comment, as the gate posts it", () => {
  it("describes the comment only: it records the go-ahead, never states a merge and is reused; no outcome or exit-code rule", () => {
    const step = goAheadStep4(POLICY);
    expect(step).toMatch(/records the user's explicit go-ahead/);
    expect(step).toMatch(/never states that the PR is merged/);
    expect(step).toMatch(/reuses it instead of posting a second one/);
    expect(step).toMatch(/nothing is merged/);
    // The outcomes after the merge request and their exit codes live in the CLI header, PR-LIFECYCLE §8 and the Skill.
    expect(step).not.toMatch(/\bexit\b/i);
    expect(step).not.toMatch(/reads the PR again/);
  });

  it("an Amended row records the change to the go-ahead comment (GF-0052, GF-0053)", () => {
    const rows = amendedRows(POLICY).filter((row) => /§2\.5 step 4/.test(row) && /GF-0052/.test(row) && /GF-0053/.test(row));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/never states that the PR is merged/);
    expect(rows[0]).toMatch(/reuses it instead of posting a second one/);
  });

  it("the detectors find step 4 and the Amended rows (the helpers themselves)", () => {
    const sample = "| Amended   | 2026-12-20 — x |\n| Field | y |\n\n4. Before the merge call the gate posts a comment on the PR that\n   says z.\n\nThe user may also merge";
    expect(amendedRows(sample)).toEqual(["| Amended   | 2026-12-20 — x |"]);
    expect(goAheadStep4(sample)).toBe("4. Before the merge call the gate posts a comment on the PR that says z.");
    expect(() => goAheadStep4("no step here")).toThrow(/step 4 not found/);
  });
});
