/** From `design` in a brief to `design` in the plan, and what is asked when the brief leaves it out. */
import { describe, expect, it } from "vitest";
import { parseBrief } from "../src/brief/load.js";
import { validateBrief } from "../src/brief/schema.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import { readPlan } from "../src/plan/read.js";
import { verifyPlan } from "../src/plan/verify.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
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

  it("follows the industry where the kind of site says nothing about the client, and the brief before both", () => {
    const character = (type: ProjectType, industry: string, design?: object): string =>
      buildPlan(brief({ project: { name: "Test", purpose: "A site", type }, business: { industry }, design })).design.character;
    for (const type of ["marketing-site", "modernization"] as const) {
      expect([character(type, "kindergarten"), character(type, "klub nocny"), character(type, "muzeum"), character(type, "hurtownia")]).toEqual(["warm", "bold", "editorial", "practical"]);
      expect([character(type, "funeral home"), character(type, "handel")]).toEqual(["calm", "calm"]);
      expect(character(type, "klub nocny", { character: "practical" })).toBe("practical");
    }
    expect(character("e-commerce", "piekarnia")).toBe("practical");
    expect(character("landing-page", "law firm")).toBe("bold");
    expect(character("portfolio", "hurtownia")).toBe("editorial");
  });

  it("does not read the industry out of a sentence", () => {
    const plan = buildPlan(brief({ project: { name: "Test", purpose: "Website of a night club", type: "marketing-site" }, business: { brandContext: "A loud night club" } }));
    expect(plan.design.character).toBe("calm");
  });

  it("says which character was chosen, why, and that words about the look are not applied", () => {
    const asked = (more: object) => buildPlan(brief(more)).gaps.find(({ id }) => id === "design-character");
    const colour = { primaryColor: "#ff2d95" };
    const OTHERS = "The others are calm (quiet and clear), warm (friendly), editorial (for reading and pictures), practical (compact).";
    expect(asked({ design: colour, business: { industry: "night club", brandContext: "Ciemna strona, czarne tło, neonowy róż" } })).toMatchObject({
      field: "design.character",
      severity: "important",
      question: expect.stringMatching(/^Which character should the design have: calm, warm, editorial, bold, practical\? And what in business\.brandContext/),
      assumption: expect.stringContaining(`design.character is not set: "bold" (large and loud) was chosen for the industry in business.industry, for client approval. ${OTHERS} The words of business.brandContext are not applied by themselves`),
    });
    const plain = asked({ design: colour });
    expect(plain).toMatchObject({ severity: "optional", question: "Which character should the design have: calm, warm, editorial, bold, practical?" });
    expect(plain?.assumption).toMatch(/^design\.character is not set: "calm" \(quiet and clear\) was chosen for the kind of site \(marketing-site\), .*practical \(compact\)\.$/);
    expect(asked({ design: { character: "calm" }, business: { brandContext: "Quiet" } })).toBeUndefined();
  });

  it("asks for the logo and for the colour, each on its own", () => {
    const asked = (more: object): string[] =>
      buildPlan(brief(more)).gaps.filter(({ id }) => id.startsWith("brand-")).map(({ id, field, severity }) => `${id} ${field} ${severity}`);
    const design = { primaryColor: "#1f5a3c" };
    const logo = "brand-assets assets.logo important";
    expect(asked({})).toEqual([logo, "brand-colors design.primaryColor optional"]);
    expect(asked({ design })).toEqual([logo]);
    expect(asked({ assets: { logo: true } })).toEqual(["brand-colors design.primaryColor optional"]);
    expect(asked({ assets: { logo: true, brandGuidelines: true } })).toEqual(["brand-colors design.primaryColor important"]);
    expect(asked({ assets: { brandGuidelines: true } })).toEqual([logo, "brand-colors design.primaryColor important"]);
    expect(asked({ assets: { brandGuidelines: true }, design })).toEqual([logo]);
    expect(asked({ assets: { logo: true, brandGuidelines: true }, design })).toEqual([]);
  });

  it("promises nothing that nobody does", () => {
    const texts = (more: object): Record<string, unknown[]> =>
      Object.fromEntries(buildPlan(brief(more)).gaps.map(({ id, question, assumption }) => [id, [question, assumption]]));
    const NO_LOGO = "No logo is confirmed: the name of the site stands in its place.";
    const NO_COLOR = 'design.primaryColor is not set: the design starts from the default colours of the "calm" character, for client approval. Colours named elsewhere in the brief';
    const NOT_TAKEN = `${NO_COLOR} are not taken over by themselves.`;
    expect(texts({})).toMatchObject({ "brand-assets": ["Do you have a logo?", NO_LOGO], "brand-colors": [expect.any(String), NOT_TAKEN] });
    expect(texts({ business: { brandContext: "Brand colour #7a1f3d, warm" } })["brand-colors"]?.[1]).toBe(NOT_TAKEN);
    expect(texts({ business: { existingWebsite: "https://acme.example" } })).toMatchObject({
      "brand-assets": ["Do you have a logo, and is the one of the current site kept?", NO_LOGO],
      "brand-colors": [expect.any(String), `${NO_COLOR} and those of the current site are not taken over by themselves.`],
    });
  });

  it("asks for brand guidelines until the brief says whether there are any", () => {
    const question = (assets: object): string | undefined => buildPlan(brief({ assets })).gaps.find(({ id }) => id === "brand-colors")?.question;
    const COLOR_ONLY = 'What is the main colour of the brand (as a hex value, e.g. "#1f5a3c")?';
    expect(question({ logo: true })).toBe(COLOR_ONLY.replace("?", ", and are there brand guidelines?"));
    expect(question({ logo: true, brandGuidelines: false })).toBe(COLOR_ONLY);
    expect(question({ logo: true, brandGuidelines: true })).toBe(COLOR_ONLY);
  });

  it("stands in the report", () => {
    const row = (design?: object): string | undefined => renderPlanMarkdown(buildPlan(brief({ design }))).split("\n").find((line) => line.startsWith("| Design |"));
    expect(row()).toBe("| Design | calm, its default colours, fonts of the visitor's system |");
    expect(row({ character: "bold", primaryColor: "#1f5a3c" })).toBe("| Design | bold, the client's main colour #1f5a3c, fonts of the visitor's system |");
  });

  it.each(["#1F5A3C", "#abc", "crimson", ""])("is refused in a plan with the colour %j", (primaryColor) => {
    const plan = buildPlan(brief());
    expect(readPlan({ ...plan, design: { ...plan.design, primaryColor } })).toEqual({ ok: false, problems: [expect.stringContaining("design.primaryColor")] });
  });
});
