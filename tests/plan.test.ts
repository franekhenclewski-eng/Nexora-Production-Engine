import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { loadBriefFile, parseBrief } from "../src/brief/load.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { loadDocumentsRegistry } from "../src/integrations/documents.js";
import { buildPlan } from "../src/plan/build.js";
import { inline, renderPlanMarkdown } from "../src/report/markdown.js";
import type { ProjectPlan, WorkflowDefinition } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";

const EXAMPLES_DIR = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const EXAMPLE_FILES = [
  "clinic-modernization.yaml",
  "en-blog-cms.json",
  "en-outdoor-shop.yaml",
  "eshop-handmade.yaml",
  "eshop-missing-payment.yaml",
  "member-portal.yaml",
  "pl-architecture-portfolio.yaml",
  "pl-bakery-website.yaml",
  "pl-foundation-donations.yaml",
  "pl-restaurant-booking.yaml",
  "saas-landing-minimal.yaml",
];

function loadExample(file: string): ProjectBrief {
  const result = loadBriefFile(join(EXAMPLES_DIR, file));
  if (!result.ok) throw new Error(`${file} is invalid:\n${result.pretty}`);
  return result.brief;
}

function planFor(file: string): ProjectPlan {
  return buildPlan(loadExample(file));
}

const minimalBrief: ProjectBrief = {
  project: { name: "Test", purpose: "Landing page for a product launch" },
  goals: { primaryOutcome: "Collect leads" },
  audience: { primary: "Developers" },
  features: ["Contact form"],
};

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "nexora-brief-"));
  tempDirs.push(dir);
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

describe("example briefs", () => {
  it("covers every file in examples/briefs", () => {
    const files = readdirSync(EXAMPLES_DIR).filter((f) => /\.(ya?ml|json)$/.test(f)).sort();
    expect(files).toEqual(EXAMPLE_FILES);
  });

  it("CI's CLI smoke test plans every example extension through the built CLI", () => {
    const ci = readFileSync(fileURLToPath(new URL("../.github/workflows/ci.yml", import.meta.url)), "utf8");
    const loop = /^\s*for brief in (.+); do$/m.exec(ci)?.[1] ?? "";
    expect(ci).toMatch(/^\s*shopt -s nullglob$/m);
    const globs = loop.split(/\s+/);
    for (const ext of new Set(EXAMPLE_FILES.map((f) => f.slice(f.lastIndexOf("."))))) {
      expect(globs, ext).toContain(`examples/briefs/*${ext}`);
    }
    for (const ext of [".yaml", ".yml", ".json"]) expect(globs).toContain(`examples/briefs/*${ext}`);
    // The loop's body plans each brief with the built CLI (a commented-out line does not count).
    const body = (/^\s*for brief in .+; do$([\s\S]*?)^\s*done$/m.exec(ci)?.[1] ?? "").split("\n").map((line) => line.trim());
    expect(body).toContain('node dist/cli.js validate "$brief"');
    expect(body.filter((line) => line.startsWith('node dist/cli.js plan "$brief" --format json'))).toHaveLength(1);
  });

  it.each(EXAMPLE_FILES)("%s is a valid brief and produces a consistent plan", (file) => {
    const plan = planFor(file);
    expect(plan.schemaVersion).toBe(1);
    expect(plan.workflows.length).toBeGreaterThan(0);
    expect(plan.workflows[0]?.id).toBe("project-intake");
    expect(new Set(plan.validationPlan).size).toBe(plan.validationPlan.length);
    expect(new Set(plan.clientDocuments.map((d) => d.id)).size).toBe(plan.clientDocuments.length);
    // Readiness must agree with the gaps.
    const blocking = plan.gaps.filter((g) => g.severity === "blocking");
    expect(plan.readiness === "blocked").toBe(blocking.length > 0);
    expect(plan.blockingQuestions).toEqual(blocking.map((g) => g.question));
    // Rendering never throws and is deterministic.
    expect(renderPlanMarkdown(plan)).toBe(renderPlanMarkdown(planFor(file)));
  });

  it("eshop-missing-payment is blocked on the payment provider", () => {
    const plan = planFor("eshop-missing-payment.yaml");
    expect(plan.readiness).toBe("blocked");
    expect(plan.gaps.find((g) => g.id === "payment-provider")?.severity).toBe("blocking");
    expect(plan.blockingQuestions).toHaveLength(1);
    expect(plan.blockingQuestions[0]).toMatch(/payment provider/i);
  });

  it("eshop-handmade is not blocked because Przelewy24 is given and includes commerce work", () => {
    const plan = planFor("eshop-handmade.yaml");
    expect(plan.readiness).not.toBe("blocked");
    expect(plan.classification.type).toBe("e-commerce");
    expect(plan.profile.locales).toEqual(["pl", "en"]);
    expect(plan.workflows.map((w) => w.id)).toContain("commerce-integration");
    expect(plan.dependencies.map((d) => d.id)).toContain("payment-provider-account");
  });

  it("saas-landing-minimal (only required fields) is not blocked and relies on assumptions", () => {
    const plan = planFor("saas-landing-minimal.yaml");
    expect(plan.readiness).toBe("ready-with-assumptions");
    expect(plan.classification.type).toBe("landing-page");
    expect(plan.assumptions.length).toBeGreaterThan(0);
    expect(plan.blockingQuestions).toEqual([]);
  });

  it("clinic-modernization includes the site audit before architecture", () => {
    const plan = planFor("clinic-modernization.yaml");
    const ids = plan.workflows.map((w) => w.id);
    expect(plan.classification.type).toBe("modernization");
    expect(plan.classification.hasExistingSite).toBe(true);
    expect(ids).toContain("site-audit");
    expect(ids.indexOf("site-audit")).toBeLessThan(ids.indexOf("architecture-and-stack"));
    expect(plan.profile.locales.length).toBeGreaterThan(1);
  });

  it("member-portal gets a generated custom workflow for the AI feature", () => {
    const plan = planFor("member-portal.yaml");
    const generated = plan.workflows.filter((w) => w.generated);
    expect(plan.classification.type).toBe("web-application");
    expect(generated.map((w) => w.id)).toEqual(["custom-feature-ai-generated-training-plans"]);
    expect(generated[0]?.mode).toBe("custom");
    expect(plan.features.find((f) => f.custom)?.source).toBe("AI-generated training plans");
  });

  it("pl-restaurant-booking books restaurant tables through an external reservation system", () => {
    const plan = planFor("pl-restaurant-booking.yaml");
    expect(plan.profile.locales).toEqual(["pl"]);
    expect(plan.profile.capabilities).toEqual(expect.arrayContaining(["booking", "gallery", "maps"]));
    expect(plan.dependencies.map((d) => d.id)).toContain("booking-provider");
    expect(plan.gaps.find((g) => g.id === "booking-provider")?.question).toMatch(/table reservation/);
    expect(plan.readiness).toBe("ready-with-assumptions");
  });

  it("pl-foundation-donations takes donations through the payment provider named in the brief", () => {
    const plan = planFor("pl-foundation-donations.yaml");
    expect(plan.profile.capabilities).toContain("payments");
    expect(plan.profile.capabilities).not.toContain("e-commerce");
    expect(plan.workflows.map((w) => w.id)).toContain("payments-integration");
    expect(plan.dependencies.find((d) => d.id === "payment-provider-account")?.reason).toContain("PayU");
    expect(plan.readiness).not.toBe("blocked");
  });

  it("en-blog-cms (a JSON brief) is a blog with an editable CMS", () => {
    const plan = planFor("en-blog-cms.json");
    expect(plan.classification.type).toBe("blog-content");
    expect(plan.profile.capabilities).toEqual(expect.arrayContaining(["blog", "cms", "newsletter", "search"]));
    expect(plan.workflows.map((w) => w.id)).toContain("cms-integration");
    expect(plan.stack.cms).not.toBeNull();
  });

  it("pl-bakery-website detects Polish without explicit locales", () => {
    const plan = planFor("pl-bakery-website.yaml");
    expect(plan.profile.locales).toEqual(["pl"]);
    expect(plan.profile.capabilities).toEqual(expect.arrayContaining(["contact-form", "gallery", "maps"]));
    expect(plan.readiness).toBe("ready-with-assumptions");
  });
});

describe("buildPlan", () => {
  it("formats assumptions as '<gap id>: <assumption>'", () => {
    const plan = buildPlan(minimalBrief);
    const withAssumption = plan.gaps.filter((g) => g.assumption !== undefined);
    expect(plan.assumptions).toEqual(withAssumption.map((g) => `${g.id}: ${g.assumption ?? ""}`));
  });

  it("adds a stack note when the preferred stack overrides the rules", () => {
    const plan = buildPlan({ ...minimalBrief, constraints: { preferredStack: "SvelteKit" } });
    expect(plan.stack.overridden).toBe(true);
    expect(plan.assumptions.at(-1)).toMatch(/^stack: .*SvelteKit/);
  });

  it("validation plan is the ordered, deduplicated union of workflow validation", () => {
    const plan = buildPlan(minimalBrief);
    const expected = [...new Set(plan.workflows.flatMap((w) => w.validation))];
    expect(plan.validationPlan).toEqual(expected);
  });

  it("is ready-to-start when the catalog-independent analysis finds no gaps", () => {
    const fullBrief: ProjectBrief = {
      project: { name: "Studio", purpose: "Portfolio of a studio", type: "portfolio", locales: ["en"] },
      business: { name: "Studio", brandContext: "Minimal", domain: "studio.example" },
      goals: { primaryOutcome: "Win new commissions", kpis: ["Enquiries per month"] },
      audience: { primary: "Property developers", regions: ["United States"] },
      features: ["Project gallery", "About us", "Contact details"],
      constraints: { budgetTier: "medium", deadline: "2027-03-01", hosting: "Netlify" },
      assets: { logo: true, brandGuidelines: true, content: "ready", images: "ready" },
      design: { character: "editorial", primaryColor: "#2f4f4f" },
    };
    const plan = buildPlan(fullBrief);
    expect(plan.gaps).toEqual([]);
    expect(plan.readiness).toBe("ready-to-start");
    expect(plan.assumptions).toEqual([]);
  });

  it("uses injected catalog and registry", () => {
    const catalog: WorkflowDefinition[] = [
      {
        id: "project-intake",
        name: "Intake",
        phase: "intake",
        description: "Intake",
        dependsOn: [],
        steps: ["Collect"],
        outputs: [],
        validation: ["brief valid", "brief valid"],
        agents: [],
        skills: [],
        clientDocuments: ["commercial-offer"],
        adaptation: { configure: [], redesign: [] },
      },
    ];
    const plan = buildPlan(minimalBrief, { catalog, registry: loadDocumentsRegistry() });
    expect(plan.workflows.map((w) => w.id)).toEqual(["project-intake"]);
    expect(plan.validationPlan).toEqual(["brief valid"]);
    expect(plan.clientDocuments.map((d) => d.id)).toEqual(["commercial-offer"]);
  });

  it("throws when the catalog references a template the registry lacks", () => {
    const catalog = loadCatalog().map((def) =>
      def.id === "project-intake" ? { ...def, clientDocuments: ["unknown-template"] } : def,
    );
    expect(() => buildPlan(minimalBrief, { catalog })).toThrow(/unknown-template/);
  });

  it("does not mutate the brief", () => {
    const brief = structuredClone(minimalBrief);
    buildPlan(brief);
    expect(brief).toEqual(minimalBrief);
  });
});

describe("renderPlanMarkdown", () => {
  it("contains all key sections", () => {
    const md = renderPlanMarkdown(planFor("eshop-handmade.yaml"));
    for (const heading of [
      "# NEXORA project plan: Handmade by Ola",
      "## Classification",
      "## Features",
      "## Blocking questions",
      "## Assumptions",
      "## Technology stack",
      "## External dependencies",
      "## Workflow plan",
      "## Validation plan",
      "## Client documents",
    ]) {
      expect(md).toContain(heading);
    }
    expect(md).toContain("READY WITH ASSUMPTIONS");
    expect(md).toContain("NEXORA-OP-1 §4.1");
    expect(md).toContain('"Nexora documents"');
    expect(md).toContain("pending template");
    expect(md).toContain("### 1. Project intake and requirements analysis (`project-intake`)");
    expect(md.endsWith("\n")).toBe(true);
    expect(md).not.toMatch(/\n{3,}/);
  });

  it("shows the blocked banner and the blocking question", () => {
    const plan = planFor("eshop-missing-payment.yaml");
    const md = renderPlanMarkdown(plan);
    expect(md).toContain("**BLOCKED**");
    // Bullets carry inline()-escaped text (P9): parentheses in the question are backslash-escaped.
    expect(md).toContain(`- ${inline(plan.blockingQuestions[0] ?? "")}`);
  });

  it("escapes pipe characters in table cells", () => {
    const plan = buildPlan({ ...minimalBrief, features: ["Contact form | with attachments"] });
    const md = renderPlanMarkdown(plan);
    expect(md).toContain("Contact form \\| with attachments");
    const featureRow = md.split("\n").find((line) => line.includes("with attachments") && line.startsWith("|"));
    // 3 columns -> 4 unescaped pipes -> 5 parts when split.
    expect(featureRow?.replace(/\\\|/g, "").split("|")).toHaveLength(5);
  });

  it("marks custom workflows and the generated flag", () => {
    const md = renderPlanMarkdown(planFor("member-portal.yaml"));
    expect(md).toContain("generated for a custom feature");
    expect(md).toMatch(/\| custom \|/);
  });

  it("lists the agents, Skills and outputs of every workflow, generated ones included (finding 022)", () => {
    const plan = planFor("member-portal.yaml");
    expect(plan.workflows.some((workflow) => workflow.generated)).toBe(true);
    const sections = renderPlanMarkdown(plan).split(/^#{2,3} /m);
    for (const workflow of plan.workflows) {
      const section = sections.find((part) => part.split("\n")[0]?.endsWith(`(\`${workflow.id}\`)`)) ?? "";
      expect(section, workflow.id).toContain(
        `\nAgents: ${workflow.agents.join(", ")} · Skills: ${workflow.skills.join(", ")}\n`,
      );
      const outputs = workflow.outputs.map((output) => `- ${inline(output)}\n`).join("");
      expect(section, workflow.id).toContain(`\nOutputs:\n\n${outputs}\n`);
    }
  });

  it("leaves out the lines a workflow has nothing for, and escapes the names of a custom catalog", () => {
    const [intake] = loadCatalog().filter((def) => def.id === "project-intake");
    const render = (change: Partial<WorkflowDefinition>): string =>
      renderPlanMarkdown(buildPlan(minimalBrief, { catalog: [{ ...(intake as WorkflowDefinition), ...change }] }));
    const bare = render({ agents: [], skills: [], outputs: [] });
    for (const label of ["Agents:", "Skills:", "Outputs:"]) expect(bare).not.toContain(label);
    const named = render({ agents: ["my_agent_x"], skills: [] });
    expect(named).toContain("\nAgents: my\\_agent\\_x\n");
    expect(named).not.toContain("Skills:");
  });
});

describe("parseBrief / loadBriefFile", () => {
  it("parses YAML and JSON", () => {
    expect(parseBrief(JSON.stringify(minimalBrief), "json").ok).toBe(true);
    const yamlText = "project:\n  name: A\n  purpose: B\ngoals:\n  primaryOutcome: C\naudience:\n  primary: D\nfeatures: [E]\n";
    const result = parseBrief(yamlText, "yaml");
    expect(result.ok && result.brief.project.name).toBe("A");
  });

  it("reports syntax errors without throwing", () => {
    const yaml = parseBrief("project: [unclosed", "yaml");
    expect(yaml.ok).toBe(false);
    if (!yaml.ok) expect(yaml.errors[0]).toMatch(/^YAML syntax error/);
    const json = parseBrief("{", "json");
    expect(json.ok).toBe(false);
    if (!json.ok) expect(json.errors[0]).toMatch(/^JSON syntax error/);
  });

  it("reports a missing file", () => {
    const result = loadBriefFile(join(tmpdir(), "nexora-does-not-exist.yaml"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/Cannot read brief file/);
  });

  it("reports bad YAML in a file", () => {
    const result = loadBriefFile(tempFile("bad.yml", "project:\n  name: [x\n"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/bad\.yml: YAML syntax error/);
  });

  it("reports schema errors with field paths", () => {
    const result = loadBriefFile(tempFile("invalid.json", JSON.stringify({ ...minimalBrief, features: [] })));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("features: at least one essential feature is required"))).toBe(true);
      expect(result.pretty).toContain("invalid.json");
    }
  });

  it("rejects unsupported extensions", () => {
    const result = loadBriefFile(tempFile("brief.txt", "x"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/Unsupported brief file extension/);
  });

  it("loads .json briefs", () => {
    const result = loadBriefFile(tempFile("ok.json", JSON.stringify(minimalBrief)));
    expect(result.ok).toBe(true);
  });
});
