/**
 * Provenance and identity of a plan (Stage I Part I, plan item P18): the planning date and the engine
 * version (finding 023), the embedded brief and its digest (finding 024) and the project slug (finding
 * 035). Fictional data only.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildPlan,
  digestBrief,
  ENGINE_VERSION,
  loadBriefFile,
  MAX_SLUG_LENGTH,
  MAX_STRING_LENGTH,
  parseBrief,
  ProjectPlanSchema,
  projectSlug,
  renderPlanMarkdown,
  validateBrief,
} from "../src/index.js";
import type { ProjectBrief, ProjectPlan } from "../src/index.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EXAMPLES_DIR = join(ROOT, "examples/briefs");
const EXAMPLE_FILES = readdirSync(EXAMPLES_DIR).filter((file) => /\.(ya?ml|json)$/.test(file)).sort();
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
/** Document text with its line wraps removed. */
const norm = (text: string): string => text.replace(/\s+/g, " ");
const asJson = (plan: ProjectPlan): ProjectPlan => JSON.parse(JSON.stringify(plan)) as ProjectPlan;

/** The type with every optional field, at any level, required. */
type AllFields<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]-?: AllFields<NonNullable<T[K]>> }
    : T;

/** A brief that sets every field (npm run typecheck fails when one is missing). */
const fullBrief: AllFields<ProjectBrief> = {
  project: {
    name: "Piekarnia Złoty Kłos",
    slug: "zloty-klos",
    purpose: "Strona wizytówka piekarni",
    type: "marketing-site",
    locales: ["pl", "en"],
  },
  business: {
    name: "Złoty Kłos",
    industry: "piekarnia",
    brandContext: "Tradycyjne receptury",
    existingWebsite: "https://old.example.com",
    domain: "example.com",
    competitors: ["Inna Piekarnia"],
  },
  goals: { primaryOutcome: "Więcej zamówień", kpis: ["zamówienia na miesiąc"] },
  audience: { primary: "Mieszkańcy okolicy", regions: ["Polska"] },
  features: ["formularz kontaktowy", "galeria wypieków"],
  constraints: {
    budgetTier: "low",
    deadline: "2027-06-01",
    preferredStack: "Astro",
    hosting: "Netlify",
    mustUse: ["Sanity"],
  },
  assets: { logo: true, brandGuidelines: false, content: "partial", images: "none" },
  design: { character: "warm", primaryColor: "#7a1f3d" },
  notes: "Otwarte od 6:00.\nW niedziele nieczynne.",
};

const minimal: ProjectBrief = {
  project: { name: "Test", purpose: "Landing page for a product launch" },
  goals: { primaryOutcome: "Collect leads" },
  audience: { primary: "Developers" },
  features: ["Contact form"],
};
const named = (name: string, slug?: string): ProjectBrief => ({ ...minimal, project: { ...minimal.project, name, slug } });

describe("finding 023: planning date and engine version", () => {
  it("the planning date round-trips through JSON and the schema, and is shown in the report", () => {
    const plan = buildPlan(minimal, { today: "2026-12-01" });
    expect(plan.planningDate).toBe("2026-12-01");
    expect(ProjectPlanSchema.parse(asJson(plan)).planningDate).toBe("2026-12-01");
    expect(renderPlanMarkdown(plan)).toContain(
      `\n**Project slug:** \`test\` · **Planning date:** 2026-12-01 · **Engine version:** ${ENGINE_VERSION}\n`,
    );
  });

  it("is null, and shown as not given, without `today`", () => {
    const plan = buildPlan(minimal);
    expect(asJson(plan)).toHaveProperty("planningDate", null);
    expect(renderPlanMarkdown(plan)).toContain("**Planning date:** not given (deadline not checked) ·");
  });

  it("the same brief and date give the same plan; another date changes only the date when no rule reads it", () => {
    const plan = buildPlan(minimal, { today: "2026-12-01" });
    expect(buildPlan(structuredClone(minimal), { today: "2026-12-01" })).toEqual(plan);
    expect(buildPlan(minimal, { today: "2026-12-02" })).toEqual({ ...plan, planningDate: "2026-12-02" });
  });

  it("the engine version is the one in package.json", () => {
    expect(ENGINE_VERSION).toBe((JSON.parse(read("package.json")) as { version: string }).version);
    expect(buildPlan(minimal).engineVersion).toBe(ENGINE_VERSION);
  });
});

describe("finding 024: the embedded brief and its digest", () => {
  it.each(EXAMPLE_FILES)("%s: plan.brief is the validated brief and the digest is reproducible from the JSON", (file) => {
    const loaded = loadBriefFile(join(EXAMPLES_DIR, file));
    if (!loaded.ok) throw new Error(loaded.pretty);
    const plan = asJson(buildPlan(loaded.brief));
    expect(validateBrief(loaded.brief)).toEqual({ ok: true, brief: plan.brief });
    expect(digestBrief(plan.brief)).toBe(plan.briefDigest);
  });

  it("carries every field of the brief, normalized as validation does, through the plan schema", () => {
    const plan = ProjectPlanSchema.parse(asJson(buildPlan(fullBrief)));
    expect(plan.brief).toStrictEqual(fullBrief);
    expect(digestBrief(plan.brief)).toBe(plan.briefDigest);
    const typed = { ...minimal, business: { existingWebsite: " www.example.com " } };
    expect(buildPlan(typed).brief.business).toEqual({ existingWebsite: "https://www.example.com" });
  });

  it("planning the embedded brief again gives the same plan", () => {
    const plan = buildPlan(fullBrief, { today: "2026-12-01" });
    expect(buildPlan(asJson(plan).brief, { today: "2026-12-01" })).toEqual(plan);
  });

  it("a website address without a scheme at the length limit is planned again too", () => {
    const address = "example.com/".padEnd(MAX_STRING_LENGTH - "https://".length, "a");
    const withAddress = (existingWebsite: string): ProjectBrief => ({ ...minimal, business: { existingWebsite } });
    const plan = buildPlan(withAddress(address));
    expect(buildPlan(asJson(plan).brief)).toEqual(plan);
    // One more would not be valid with its scheme, so it is refused at once, not when planned again.
    expect(validateBrief(withAddress(`${address}a`)).ok).toBe(false);
  });

  it("a locale whose canonical form is longer is kept only when it can be planned again", () => {
    // "sh" becomes "sr-Latn", five characters more.
    const tag = (length: number): string => `sh-x${"-aaaaaaaa".repeat(300)}`.slice(0, length);
    const withLocale = (locale: string): ProjectBrief => ({ ...minimal, project: { ...minimal.project, locales: [locale] } });
    const plan = buildPlan(withLocale(tag(MAX_STRING_LENGTH - 5)));
    expect(plan.brief.project.locales?.[0]).toHaveLength(MAX_STRING_LENGTH);
    expect(buildPlan(asJson(plan).brief)).toEqual(plan);
    const tooLong = validateBrief(withLocale(tag(MAX_STRING_LENGTH - 4)));
    expect(tooLong.ok ? [] : tooLong.errors).toEqual([
      `project.locales.0: must be at most ${MAX_STRING_LENGTH} characters in its canonical form`,
    ]);
  });

  it("a domain whose punycode is longer is kept only when it can be planned again", () => {
    // Each label "ż" becomes "xn--uda", six characters more.
    const domain = (labels: number): string => `${"ż.".repeat(labels)}pl`;
    const withDomain = (name: string): ProjectBrief => ({ ...minimal, business: { domain: name } });
    const plan = buildPlan(withDomain(domain(249)));
    expect(plan.brief.business?.domain).toHaveLength(249 * "xn--uda.".length + "pl".length);
    expect(buildPlan(asJson(plan).brief)).toEqual(plan);
    const tooLong = validateBrief(withDomain(domain(250)));
    expect(tooLong.ok ? [] : tooLong.errors).toEqual([
      `business.domain: must be at most ${MAX_STRING_LENGTH} characters in its canonical form`,
    ]);
  });

  it("the digest is the SHA-256 of the canonical JSON", () => {
    const canonical =
      '{"audience":{"primary":"Developers"},"features":["Contact form"],"goals":{"primaryOutcome":"Collect leads"},' +
      '"project":{"name":"Żółw","purpose":"Landing page for a product launch"}}';
    expect(digestBrief(named("Żółw"))).toBe(createHash("sha256").update(canonical, "utf8").digest("hex"));
  });

  it("key order and file format do not change the digest", () => {
    const reversed = Object.fromEntries(Object.entries(fullBrief).reverse());
    const yaml =
      "features: [Contact form]\naudience: {primary: Developers}\ngoals: {primaryOutcome: Collect leads}\n" +
      "project:\n  purpose: Landing page for a product launch\n  name: Test\n";
    const parsed = parseBrief(yaml, "yaml");
    if (!parsed.ok) throw new Error(parsed.pretty);
    expect(digestBrief(reversed as ProjectBrief)).toBe(digestBrief(fullBrief));
    expect(digestBrief(parsed.brief)).toBe(digestBrief(minimal));
  });

  it.each<[string, ProjectBrief]>([
    ["a field no planning rule reads", { ...fullBrief, assets: { ...fullBrief.assets, images: "ready" } }],
    ["the notes", { ...fullBrief, notes: "Otwarte od 7:00." }],
    ["the order of the features", { ...fullBrief, features: [...fullBrief.features].reverse() }],
    ["a removed field", { ...fullBrief, constraints: undefined }],
  ])("an edited brief is detected: %s", (_label, edited) => {
    expect(digestBrief(edited)).not.toBe(buildPlan(fullBrief).briefDigest);
  });

  it("of the embedded brief the report renders nothing, and says only that it has notes (NX-AUD-091, GF-0113)", () => {
    const md = renderPlanMarkdown(buildPlan({ ...minimal, notes: "UNRENDERED-NOTE", business: { competitors: ["UNRENDERED-RIVAL"] } }));
    expect(md).not.toContain("UNRENDERED");
    expect(md).toContain("## Notes from the brief");
    // Whatever else the embedded brief says, the report is the same.
    const plan = buildPlan(minimal);
    expect(renderPlanMarkdown({ ...plan, brief: { ...fullBrief, notes: undefined } })).toBe(renderPlanMarkdown(plan));
  });
});

describe("finding 035: the project slug", () => {
  it.each([
    ["Piekarnia Złoty Kłos", "piekarnia-zloty-klos"],
    ["  Café & Straße 24/7!  ", "cafe-strasse-24-7"],
    ["../../etc/passwd", "etc-passwd"],
    ["Кондитерская", "project"],
    // Capitals that NFKD gives, and letters it does not decompose.
    ["№ 1 Bakery", "no-1-bakery"],
    ["Пекарня №1", "no1"],
    ["Flowcast™", "flowcast"],
    ["Acme™ Shop℠", "acme-shop"],
    ["Işık Kahve", "isik-kahve"],
    ["Ðavid", "david"],
    ["Ħamrun", "hamrun"],
    ["İstanbul Đorđe Straße Œuvre", "istanbul-dorde-strasse-oeuvre"],
  ])("derives %j to %s", (name, slug) => {
    const plan = buildPlan(named(name));
    expect(plan.project.slug).toBe(slug);
    expect(projectSlug(plan.brief)).toBe(slug);
    // Derived, so not written into the brief.
    expect(plan.brief.project).not.toHaveProperty("slug", slug);
  });

  it("a derived slug keeps to the limit of an explicit one, so it can be written into the brief", () => {
    const slug = projectSlug(named("Bardzo długa nazwa projektu strony internetowej piekarni"));
    expect(slug.length).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
    expect(validateBrief(named("Inna nazwa", slug)).ok).toBe(true);
  });

  it("an explicit slug wins over the name", () => {
    expect(buildPlan(fullBrief).project).toEqual({
      name: "Piekarnia Złoty Kłos",
      slug: "zloty-klos",
      purpose: "Strona wizytówka piekarni",
    });
  });

  it.each(["Zloty-Klos", "złoty-kłos", "zloty klos", "zloty_klos", "-zloty", "zloty-", "a--b", "../x", "a/b", ".", "", "a".repeat(41)])(
    "refuses the explicit slug %j, naming its field",
    (slug) => {
      const result = validateBrief(named("Test", slug));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors[0]).toMatch(/^project\.slug: must be /);
    },
  );
});

/** The names OneDrive and Windows reserve that a slug could otherwise be. */
const RESERVED = ["con", "prn", "aux", "nul", ...[..."0123456789"].flatMap((digit) => [`com${digit}`, `lpt${digit}`])];

describe("finding 035: a slug can name a folder in OneDrive and Windows", () => {
  it.each(RESERVED)("refuses the explicit slug %j and never derives it", (reserved) => {
    const result = validateBrief(named("Test", reserved));
    expect(result.ok ? [] : result.errors).toEqual([
      'project.slug: must be another name: OneDrive and Windows reserve this one, so no folder can have it; add a word, e.g. "-project"',
    ]);
    for (const name of [reserved, reserved.toUpperCase(), ` ${reserved}! `]) {
      const slug = projectSlug(named(name));
      expect(slug).toBe(`${reserved}-project`);
      expect(validateBrief(named(name, slug)).ok).toBe(true);
    }
  });

  it.each(["con-project", "contact", "com10", "auxiliary", "my-con", "com"])("still accepts %j", (slug) => {
    expect(validateBrief(named("Test", slug)).ok).toBe(true);
    expect(projectSlug(named(slug))).toBe(slug);
  });
});

describe("the documents define the slug and keep plans out of Git", () => {
  const OVERVIEW = norm(read("docs/architecture/OVERVIEW.md"));
  const SKILL = norm(read(".claude/skills/nexora-intake/SKILL.md"));
  const M365 = norm(read("docs/integrations/MICROSOFT-365.md"));

  it("the intake Skill, OVERVIEW and MICROSOFT-365 name project.slug as the folder name", () => {
    expect(SKILL).toMatch(/`<slug>` \(and `<project>` in `Clients\/<project>\/`\) is the plan's `project\.slug`/);
    expect(SKILL).toContain("`piekarnia-zloty-klos`");
    expect(OVERVIEW).toMatch(/`<slug>` is the plan's `project\.slug`/);
    expect(M365).toMatch(/`<project>` is the project's slug \(`project\.slug` in the plan\)/);
  });

  it("a plan embeds the brief, so the documents say that a client's plan, in either format, is never committed", () => {
    expect(OVERVIEW).toMatch(/the plan of a real client is client data in either format and is never committed/);
    expect(M365).toMatch(/A plan in JSON \(`--format json`\) contains the whole brief/);
    expect(norm(read("docs/architecture/adr/0003-client-documents-in-microsoft-365.md"))).toMatch(
      /a plan in JSON contains the whole brief/,
    );
  });

  it("the working folder those documents name is git-ignored", () => {
    const path = "out/projects/piekarnia-zloty-klos/plan.json";
    expect(execFileSync("git", ["-C", ROOT, "check-ignore", path], { encoding: "utf8" }).trim()).toBe(path);
  });
});
