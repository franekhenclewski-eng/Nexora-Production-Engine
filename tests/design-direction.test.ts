/** From `design` in a brief to `design` in the plan, and what is asked when the brief leaves it out. */
import { describe, expect, it } from "vitest";
import { parseBrief } from "../src/brief/load.js";
import { validateBrief } from "../src/brief/schema.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import { verifyPlan } from "../src/plan/verify.js";
import { PROJECT_TYPES } from "../src/types.js";
import type { ProjectType } from "../src/types.js";

const brief = (more: object = {}): ProjectBrief => {
  const result = validateBrief({
    project: { name: "Test", purpose: "A site", type: "marketing-site" },
    goals: { primaryOutcome: "Enquiries" },
    audience: { primary: "Everyone" },
    features: ["Contact form"],
    ...more,
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.brief;
};
const errors = (design: unknown): string[] => {
  const result = validateBrief({ ...brief(), design });
  return result.ok ? [] : result.errors;
};
const COLOR = 'must be a colour as "#rrggbb" or "#rgb", in quotes (in YAML an unquoted # starts a comment)';

describe("design in the brief", () => {
  it.each([["#7A1F3D", "#7a1f3d"], ["#abc", "#aabbcc"], [" #fff ", "#ffffff"]])("keeps %j as %s, and the plan stays valid", (given, kept) => {
    const plan = buildPlan(brief({ design: { primaryColor: given } }));
    expect(plan.brief.design?.primaryColor).toBe(kept);
    expect(plan.design).toEqual({ character: "calm", primaryColor: kept });
    expect(verifyPlan(JSON.parse(JSON.stringify(plan)))).toEqual({ ok: true, plan });
  });

  it.each(["7a1f3d", "#7a1f3", "#7a1f3d80", "#abcd", "rgb(122, 31, 61)", "crimson", "PANTONE 7421 C", "#ggg", "", null, 112233])("refuses %j as a colour", (given) => {
    expect(errors({ primaryColor: given })).toEqual([`design.primaryColor: ${COLOR}`]);
  });

  it("says why an unquoted colour in YAML is empty", () => {
    const result = parseBrief("project: {name: Test, purpose: A site}\ngoals: {primaryOutcome: Enquiries}\naudience: {primary: All}\nfeatures: [Contact form]\ndesign:\n  primaryColor: #7a1f3d\n", "yaml");
    expect(result).toMatchObject({ ok: false, errors: [`design.primaryColor: ${COLOR}`] });
  });

  it("refuses an unknown character and an unknown field", () => {
    expect(errors({ character: "luxury" })).toHaveLength(1);
    expect(errors({ font: "Lato" })).toHaveLength(1);
    expect(errors({})).toEqual([]);
  });
});

describe("design in the plan", () => {
  it("follows the kind of site, and the brief first", () => {
    const character = (type: ProjectType, design?: object): string => buildPlan(brief({ project: { name: "Test", purpose: "A site", type }, design })).design.character;
    expect(Object.fromEntries(PROJECT_TYPES.map((type) => [type, character(type)]))).toEqual({
      "landing-page": "bold",
      "marketing-site": "calm",
      portfolio: "editorial",
      "blog-content": "editorial",
      "e-commerce": "practical",
      "web-application": "practical",
      modernization: "calm",
    });
    expect(character("marketing-site", { character: "warm" })).toBe("warm");
  });

  it("asks for what is missing, once", () => {
    const asked = (more: object): string[] =>
      buildPlan(brief(more)).gaps.filter(({ id }) => id.startsWith("brand-")).map(({ id, field, severity }) => `${id} ${field} ${severity}`);
    const design = { primaryColor: "#1f5a3c" };
    expect(asked({})).toEqual(["brand-assets assets.logo important"]);
    expect(asked({ design })).toEqual(["brand-assets assets.logo important"]);
    expect(asked({ assets: { logo: true } })).toEqual(["brand-guidelines design.primaryColor optional"]);
    expect(asked({ assets: { logo: true, brandGuidelines: true } })).toEqual(["brand-colors design.primaryColor important"]);
    expect(asked({ assets: { brandGuidelines: true } })).toEqual(["brand-colors design.primaryColor important"]);
    expect(asked({ assets: { logo: true }, design })).toEqual([]);
    expect(asked({ assets: { logo: true, brandGuidelines: true }, design })).toEqual([]);
  });
});
