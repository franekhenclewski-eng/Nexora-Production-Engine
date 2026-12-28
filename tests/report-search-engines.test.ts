/** What the report says beside a wish about the search engines: only a question that the plan has may be announced as one. */
import { describe, expect, it } from "vitest";
import { buildPlan, renderPlanMarkdown } from "../src/index.js";
import type { ProjectPlan } from "../src/types.js";

const COMPLAINT = "Our website is invisible on Google";
const planOf = (features: string[], notes?: string): ProjectPlan =>
  buildPlan({
    project: { name: "Studio", purpose: "Company website" },
    goals: { primaryOutcome: "People find what they need" },
    audience: { primary: "Everybody who is concerned" },
    features,
    ...(notes === undefined ? {} : { notes }),
  });
const rowOf = (plan: ProjectPlan): string | undefined => renderPlanMarkdown(plan).split("\n").find((line) => line.startsWith(`| ${COMPLAINT} |`));

describe("a wish that may only say how it is today", () => {
  it.each<[string, string[], string?]>([
    ["another wish", ["The site must not be indexed by search engines"]],
    ["the notes", [], "Please do not list the site in Google."],
    ["a door for the whole site", ["Members only"]],
  ])("is not announced as a question where %s has settled it", (_name, more, notes) => {
    const plan = planOf([COMPLAINT, ...more], notes);
    expect(plan.profile.indexing).toBe("refused");
    expect(plan.gaps.map(({ question }) => question).filter((question) => question.includes("search engines"))).toEqual([]);
    expect(rowOf(plan)).toBe(`| ${COMPLAINT} | — | not listed by search engines |`);
  });

  it("is announced as a question only where the plan has it", () => {
    const plan = planOf([COMPLAINT, "News"]);
    expect(plan.gaps.find(({ id }) => id === "site-access")?.question).toContain(COMPLAINT);
    expect(rowOf(plan)).toBe(`| ${COMPLAINT} | — | asked about: may search engines list the site |`);
    expect(rowOf({ ...plan, gaps: [] })).toBe(`| ${COMPLAINT} | — | search engines may list the site |`);
  });
});
