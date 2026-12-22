/**
 * Regression tests for adversarially confirmed review findings. Each case documents a brief that
 * used to produce a wrong or self-contradictory plan (or a robustness defect) and the expected result.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parseBrief, loadBriefFile } from "../src/brief/load.js";
import { validateBrief } from "../src/brief/schema.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { EXIT_ERROR, main } from "../src/cli.js";
import type { CliIo } from "../src/cli.js";
import { DEFAULT_REGISTRY_PATH, loadDocumentsRegistry } from "../src/integrations/documents.js";
import { buildPlan } from "../src/plan/build.js";
import { inline, renderPlanMarkdown } from "../src/report/markdown.js";
import type { Capability, ProjectPlan } from "../src/types.js";

const POLICY_SCRIPT = fileURLToPath(new URL("../scripts/check-policy.mjs", import.meta.url));

function brief(features: string[], overrides: Partial<ProjectBrief> = {}): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features,
    ...overrides,
  };
}

const capsOf = (plan: ProjectPlan, source: string): Capability[] =>
  plan.features.find((feature) => feature.source === source)?.capabilities ?? [];
const gap = (plan: ProjectPlan, id: string) => plan.gaps.find((entry) => entry.id === id);
const gapIds = (plan: ProjectPlan): string[] => plan.gaps.map((entry) => entry.id);
const depIds = (plan: ProjectPlan): string[] => plan.dependencies.map((dep) => dep.id);
const workflow = (plan: ProjectPlan, id: string) => plan.workflows.find((entry) => entry.id === id);

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "nexora-regression-"));
  tempDirs.push(dir);
  return dir;
}

describe("engine logic regressions", () => {
  it("a shop migration (type modernization) gets the data-migration audit and dynamic performance budgets", () => {
    const plan = buildPlan(
      brief(["Product catalog with 800 products", "Cart and checkout", "Customer accounts with order history"], {
        project: {
          name: "Shop",
          purpose: "Migrate our existing WooCommerce store to a modern platform and redesign the storefront",
        },
        business: { existingWebsite: "https://shop.example.com" },
      }),
    );
    expect(plan.classification.type).toBe("modernization");
    expect(workflow(plan, "site-audit")?.mode).toBe("custom");
    expect(workflow(plan, "site-audit")?.notes.join(" ")).toMatch(/migrat/);
    expect(workflow(plan, "performance-optimization")?.mode).toBe("configure");
    // The stated product count replaces the ~100 products default, and the catalog is not a custom feature.
    expect(gap(plan, "product-catalog")?.assumption).toMatch(/About 800 products/);
    expect(gap(plan, "product-catalog")?.assumption).not.toMatch(/~100/);
    expect(plan.features.find((feature) => feature.source.startsWith("Product catalog"))?.custom).toBe(false);
    expect(plan.workflows.some((entry) => entry.generated)).toBe(false);
  });

  it("a volunteer sign-up form is a form, not user accounts", () => {
    const plan = buildPlan(brief(["Volunteer sign-up form", "Project updates"]));
    expect(capsOf(plan, "Volunteer sign-up form")).toEqual(["contact-form"]);
    expect(plan.classification.type).not.toBe("web-application");
    expect(depIds(plan)).not.toContain("auth-provider");
    expect(depIds(plan)).not.toContain("database");
    expect(capsOf(plan, "Project updates")).toEqual(["blog"]);
  });

  it.each([
    ["Membership application form", ["contact-form"]],
    ["Customer sign-up", ["user-accounts"]],
    ["Membership portal", ["user-accounts"]],
  ])("sign-up/membership wording: %s", (feature, expected) => {
    expect(capsOf(buildPlan(brief([feature])), feature)).toEqual(expected);
  });

  it("a barber shop is a physical shop: no e-commerce, no payments, not blocked", () => {
    const plan = buildPlan(brief(["Barber shop opening hours and prices", "Photo gallery of haircuts"]));
    expect(capsOf(plan, "Barber shop opening hours and prices")).toEqual([]);
    expect(plan.profile.capabilities).toEqual(["gallery"]);
    expect(plan.classification.type).toBe("marketing-site");
    expect(plan.readiness).not.toBe("blocked");
    expect(depIds(plan)).not.toContain("payment-provider-account");
  });

  it.each<[string, Capability[]]>([
    ["Shop", ["e-commerce", "payments"]],
    ["Sklep z płatnościami Przelewy24", ["e-commerce", "payments"]],
    ["Jewellery shop with 50 products", ["e-commerce", "payments"]],
    ["Coffee shop menu", []],
    ["Store hours", []],
    ["Store locator", ["maps"]],
    ["Lokalizator sklepów", ["maps"]],
    ["Online shop with a store locator map", ["e-commerce", "payments", "maps"]],
  ])("shop/store wording: %s", (feature, expected) => {
    expect(capsOf(buildPlan(brief([feature])), feature)).toEqual(expected);
  });

  it("donations and generic forms are recognised, so privacy and payment checks run (PL)", () => {
    const plan = buildPlan(
      brief(["Darowizny online (jednorazowe i cykliczne)", "Formularz adopcyjny", "Wolontariat - zgłoszenia", "Aktualności"], {
        audience: { primary: "Miłośnicy zwierząt", regions: ["Polska"] },
      }),
    );
    expect(capsOf(plan, "Darowizny online (jednorazowe i cykliczne)")).toEqual(["payments"]);
    expect(capsOf(plan, "Formularz adopcyjny")).toEqual(["contact-form"]);
    expect(capsOf(plan, "Wolontariat - zgłoszenia")).toEqual(["contact-form"]);
    expect(gapIds(plan)).toEqual(expect.arrayContaining(["privacy-compliance", "payment-provider"]));
    expect(depIds(plan)).toEqual(expect.arrayContaining(["payment-provider-account", "legal-documents"]));
    expect(plan.clientDocuments.map((doc) => doc.id)).toContain("data-processing-agreement");
    expect(plan.workflows.some((entry) => entry.generated)).toBe(false);
  });

  it("a consultation request form is a contact form (EN)", () => {
    const plan = buildPlan(
      brief(["Consultation request form", "Online donations with recurring monthly giving"], {
        audience: { primary: "Businesses", regions: ["United Kingdom"] },
      }),
    );
    expect(capsOf(plan, "Consultation request form")).toEqual(["contact-form"]);
    expect(capsOf(plan, "Online donations with recurring monthly giving")).toEqual(["payments"]);
    expect(depIds(plan)).toContain("form-email-delivery");
    expect(workflow(plan, "forms-and-integrations")).toBeDefined();
    expect(gapIds(plan)).toContain("privacy-compliance");
  });

  it("a payment provider unknown to NEXORA in mustUse does not block the plan", () => {
    const plan = buildPlan(brief(["Course checkout with card payments"], { constraints: { mustUse: ["Paddle"] } }));
    expect(plan.readiness).not.toBe("blocked");
    expect(plan.dependencies.find((dep) => dep.id === "payment-provider-account")?.reason).toContain("Paddle");

    const unknown = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Acme Hub"] } }));
    expect(unknown.readiness).not.toBe("blocked");
    expect(gap(unknown, "payment-provider")).toMatchObject({ severity: "important" });
    expect(gap(unknown, "payment-provider")?.assumption).toContain("Acme Hub");

    // Tools that are certainly not payment providers, and payment methods, still leave the decision open.
    for (const mustUse of [["WordPress"], ["BLIK"], ["Card payments"]]) {
      expect(buildPlan(brief(["Pay online"], { constraints: { mustUse } })).readiness).toBe("blocked");
    }
  });

  it("a booking engine named in mustUse settles the booking provider", () => {
    const plan = buildPlan(brief(["Room booking"], { constraints: { mustUse: ["Booking engine from Profitroom"] } }));
    expect(gapIds(plan)).not.toContain("booking-provider");
    expect(plan.dependencies.find((dep) => dep.id === "booking-provider")?.reason).toContain("Profitroom");
  });

  it("a worldwide audience gets the GDPR gap, consistent with the legal-documents dependency", () => {
    for (const region of ["Worldwide", "Global", "International", "Cały świat"]) {
      const plan = buildPlan(brief(["Newsletter sign-up"], { audience: { primary: "Devs", regions: [region] } }));
      expect(gapIds(plan), region).toContain("privacy-compliance");
      expect(depIds(plan), region).toContain("legal-documents");
    }
  });

  it("content types with accounts or payments get a server-capable stack matching the hosting gap", () => {
    const members = buildPlan(
      brief(["Members area with login", "Contact form"], {
        project: { name: "Club", purpose: "Club website", type: "marketing-site" },
      }),
    );
    expect(members.stack.framework).toBe("Next.js (App Router)");
    expect(members.stack.data).not.toBeNull();
    expect(gap(members, "hosting")?.assumption).toMatch(/serverless/);

    const hotel = buildPlan(brief(["Room booking", "Pay deposit online"], { constraints: { mustUse: ["Stripe"] } }));
    expect(hotel.profile.capabilities).toContain("payments");
    expect(hotel.stack.hosting).toMatch(/Serverless/);
    expect(hotel.stack.hosting).not.toMatch(/^Static hosting/);
    expect(gap(hotel, "hosting")?.assumption).toMatch(/serverless/);
    expect(workflow(hotel, "performance-optimization")?.mode).toBe("configure");

    const brochure = buildPlan(brief(["Contact form"]));
    expect(brochure.stack.hosting).toMatch(/^Static hosting/);
    expect(gap(brochure, "hosting")?.assumption).toMatch(/static hosting/);
  });

  it("a language school's course offer is not a multilingual site", () => {
    const plan = buildPlan(
      brief(["Oferta kursów języka angielskiego i niemieckiego", "Formularz kontaktowy"], {
        project: { name: "Szkoła", purpose: "Strona szkoły językowej" },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("multilingual");
    expect(plan.profile.locales).toEqual(["pl"]);
    expect(workflow(plan, "seo-accessibility")?.mode).toBe("reuse");
  });

  it("the second locale comes from the languages a multilingual feature names", () => {
    const plan = buildPlan(
      brief(["Multilingual site in English, French and German"], {
        audience: { primary: "Businesses", regions: ["United Kingdom"] },
      }),
    );
    expect(plan.profile.locales).toEqual(["en", "fr", "de"]);
    expect(gap(plan, "locales")?.assumption).not.toMatch(/\bpl\b/);

    const unnamed = buildPlan(brief(["Multilingual website"], { audience: { primary: "x", regions: ["United Kingdom"] } }));
    expect(unnamed.profile.locales).toEqual(["en"]);
    expect(gap(unnamed, "locales")).toMatchObject({ severity: "important" });
  });

  it("a brief describing a rebuild of the current site without a URL is a modernization with an audit", () => {
    const plan = buildPlan(
      brief(["Formularz kontaktowy"], {
        project: {
          name: "Kancelaria",
          purpose: "Odświeżenie i przebudowa obecnej strony kancelarii, migracja treści ze starego WordPressa.",
        },
      }),
    );
    expect(plan.classification.type).toBe("modernization");
    expect(plan.classification.hasExistingSite).toBe(true);
    expect(workflow(plan, "site-audit")).toBeDefined();
    expect(gapIds(plan)).toEqual(expect.arrayContaining(["existing-site-url", "existing-site-access"]));
    expect(depIds(plan)).toContain("existing-content-export");

    // Migration wording without any reference to a current site is not an existing site.
    const tool = buildPlan(brief(["Contact form"], { project: { name: "M", purpose: "Landing page for our data migration tool" } }));
    expect(tool.classification.hasExistingSite).toBe(false);
  });

  it.each<[string, Capability[]]>([
    ["Order tracking for customers", []],
    ["Student accounts with progress tracking", ["user-accounts"]],
    ["Conversion tracking", ["analytics"]],
    ["Analytics and tracking", ["analytics"]],
  ])("tracking wording: %s", (feature, expected) => {
    expect(capsOf(buildPlan(brief([feature])), feature)).toEqual(expected);
  });

  it("duplicate features (case/whitespace variants) produce one workflow and are listed once", () => {
    const plan = buildPlan(brief(["3D configurator", "3D Configurator", "3D  configurator "]));
    expect(plan.features).toHaveLength(1);
    expect(plan.workflows.filter((entry) => entry.generated).map((entry) => entry.id)).toEqual([
      "custom-feature-3d-configurator",
    ]);
    expect(gap(plan, "custom-features")?.question.match(/3D configurator/gi)).toHaveLength(1);
  });
});

describe("standard pages", () => {
  const PAGES = [
    "Cennik usług",
    "O nas",
    "Zespół",
    "Oferta",
    "FAQ",
    "Pricing page",
    "About us",
    "Team",
    "Services list",
    "Doctor profiles",
    "Agenda",
    "Speaker profiles",
    "Product pages",
    "Testimonials",
    "Opinie klientów",
    "Realizacje",
    "Case studies",
    "Kariera",
    "Careers",
    "Regulamin",
    "Dane kontaktowe",
    "Contact details",
  ];

  it.each(PAGES)("%s is a standard page, not a custom feature", (source) => {
    const [feature] = buildPlan(brief([source])).features;
    expect(feature).toEqual({ source, capabilities: [], standardPage: true, custom: false });
  });

  it("contact details with form wording stay a contact form", () => {
    for (const source of ["Contact details and a message form", "Dane kontaktowe i formularz zapytania"]) {
      const [feature] = buildPlan(brief([source])).features;
      expect(feature?.capabilities, source).toEqual(["contact-form"]);
      expect(feature?.standardPage, source).toBe(false);
    }
  });

  it("capabilities take precedence and bespoke functionality stays custom", () => {
    const plan = buildPlan(brief(["Product search", "Price calculator", "AI-generated team schedule"]));
    expect(plan.features.map((feature) => [feature.standardPage, feature.custom])).toEqual([
      [false, false],
      [false, true],
      [false, true],
    ]);
  });

  it("standard pages get no generated workflow and are listed on core-development", () => {
    const plan = buildPlan(brief(["Cennik usług", "O nas", "FAQ", "Contact form"]));
    expect(plan.workflows.some((entry) => entry.generated)).toBe(false);
    expect(gapIds(plan)).not.toContain("custom-features");
    expect(plan.profile.hasCustomFeatures).toBe(false);
    const core = workflow(plan, "core-development");
    expect(core?.mode).toBe("configure");
    expect(core?.notes.join(" ")).toContain('Standard pages: "Cennik usług", "O nas", "FAQ"');
    const md = renderPlanMarkdown(plan);
    expect(md).toContain("| Cennik usług | — | standard page (core-development) |");
    expect(md).toContain("| Contact form | contact-form | catalog workflows |");
  });
});

describe("robustness regressions", () => {
  it("brief text cannot inject Markdown blocks or HTML into the report", () => {
    const plan = buildPlan(
      brief(["Konfigurator | 3D\n### fake heading <script>alert(1)</script>"], {
        project: { name: "Shop\n\n## Blocking questions\n\n- None", purpose: "Line one\n# heading here\n- list item" },
      }),
    );
    const md = renderPlanMarkdown(plan);
    const lines = md.split("\n");
    expect(lines[0]).toBe("# NEXORA project plan: Shop ## Blocking questions - None");
    expect(lines.filter((line) => line === "## Blocking questions")).toHaveLength(1);
    expect(lines.some((line) => /^#{1,6} (fake heading|heading here)/.test(line))).toBe(false);
    expect(lines.some((line) => line === "- list item")).toBe(false);
    expect(md).not.toContain("<script>");
    expect(md).toContain("&lt;script>");
  });

  it("inline() flattens every line terminator and escapes leading block markers", () => {
    expect(inline("a\r\nb\rc\nd\u2028e")).toBe("a b c d e");
    expect(inline("# title")).toBe("\\# title");
    expect(inline("> quote")).toBe("\\> quote");
    expect(inline("- item")).toBe("\\- item");
    expect(inline("1. item")).toBe("1\\. item");
    expect(inline("<b>bold</b>")).toBe("&lt;b>bold&lt;/b>");
  });

  it("a lone carriage return cannot split a table row", () => {
    // The brief schema rejects a carriage return since Part I P8 (finding 017), so the text is put
    // into an already built plan: the renderer must still flatten it on its own.
    const rejected = validateBrief(brief(["Widget A\r| injected | cell |"]));
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.errors[0]).toMatch(/^features\.0: .*U\+000D/);
    const built = buildPlan(brief(["Widget A"]));
    const plan = <ProjectPlan>JSON.parse(JSON.stringify(built).replaceAll("Widget A", "Widget A\\r| injected | cell |"));
    const md = renderPlanMarkdown(plan);
    expect(md).not.toContain("\r");
    expect(md).toContain("| Widget A \\| injected \\| cell \\| |");
  });

  it("a UTF-8 BOM does not break JSON briefs or the documents registry", () => {
    const dir = tempDir();
    const json = JSON.stringify(brief(["Contact form"]));
    const file = join(dir, "bom.json");
    writeFileSync(file, `\uFEFF${json}`, "utf8");
    expect(loadBriefFile(file).ok).toBe(true);
    expect(parseBrief(`\uFEFF${json}`, "json").ok).toBe(true);

    const registry = join(dir, "registry.json");
    writeFileSync(registry, `\uFEFF${readFileSync(DEFAULT_REGISTRY_PATH, "utf8")}`, "utf8");
    expect(loadDocumentsRegistry(registry).folder.name).toBe("Nexora documents");
  });

  it("existingWebsite accepts addresses without a scheme and rejects non-web URLs", () => {
    const withSite = (existingWebsite: string) =>
      validateBrief({ ...brief(["Contact form"]), business: { existingWebsite } });
    for (const [input, normalized] of <Array<[string, string]>>[
      ["www.example.com", "https://www.example.com"],
      ["example.com", "https://example.com"],
      ["example.com:8080", "https://example.com:8080"],
      ["http://example.com/path", "http://example.com/path"],
    ]) {
      const result = withSite(input);
      expect(result.ok, input).toBe(true);
      if (result.ok) expect(result.brief.business?.existingWebsite).toBe(normalized);
    }
    for (const input of ["javascript:alert(1)", "mailto:a@b.c", "file:///etc/passwd", "ftp://example.com", "https://user:pw@example.com", "not a url"]) {
      expect(withSite(input).ok, input).toBe(false);
    }
  });

  it("locales are canonical BCP 47 tags: case variants collapse and invalid tags are rejected", () => {
    const result = validateBrief({ ...brief(["Contact form"]), project: { name: "A", purpose: "B", locales: ["en", "EN", "en-gb"] } });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.brief.project.locales).toEqual(["en", "en", "en-GB"]);
    if (result.ok) expect(buildPlan(result.brief).profile.locales).toEqual(["en", "en-GB"]);

    const single = validateBrief({ ...brief(["Contact form"]), project: { name: "A", purpose: "B", locales: ["en", "EN"] } });
    expect(single.ok).toBe(true);
    if (single.ok) {
      const plan = buildPlan(single.brief);
      expect(plan.profile.locales).toEqual(["en"]);
      expect(workflow(plan, "seo-accessibility")?.mode).toBe("reuse");
    }
    expect(validateBrief({ ...brief(["Contact form"]), project: { name: "A", purpose: "B", locales: ["xx-!!"] } }).ok).toBe(false);
  });

  it("plan --out refuses to overwrite the input brief", async () => {
    const dir = tempDir();
    const file = join(dir, "self.yaml");
    const original = "project:\n  name: A\n  purpose: B\ngoals:\n  primaryOutcome: C\naudience:\n  primary: D\nfeatures: [Contact form]\n";
    writeFileSync(file, original, "utf8");
    let stderr = "";
    const io: CliIo = { stdout: () => undefined, stderr: (text) => (stderr += text) };
    expect(await main(["plan", file, "--out", join(dir, ".", "self.yaml")], io)).toBe(EXIT_ERROR);
    expect(stderr).toMatch(/Refusing to write/);
    expect(readFileSync(file, "utf8")).toBe(original);
  });
});

describe("policy check regressions", () => {
  function runPolicy(root: string): { status: number | null; stderr: string } {
    const result = spawnSync(process.execPath, [POLICY_SCRIPT, root], { encoding: "utf8" });
    return { status: result.status, stderr: result.stderr };
  }
  function put(root: string, path: string, content: string): void {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content, "utf8");
  }

  it("scans every text file type, including dotfiles, for secrets", () => {
    const root = tempDir();
    // Built at runtime so this test file itself never contains a secret-shaped literal.
    const npmToken = `npm_${"a1B2c3D4e5".repeat(3)}abcdef`;
    const githubPat = `github_pat_${"11ABCDEFG0".repeat(6)}`;
    const awsKey = `AKIA${"ABCDEFGHIJKLMNOP"}`;
    put(root, ".npmrc", `//registry.npmjs.org/:_authToken=${npmToken}\n`);
    put(root, "src/leak.ts", `export const token = "${githubPat}";\n`);
    put(root, "deploy.sh", `export AWS=${awsKey}\n`);
    put(root, "config.toml", `key = "${awsKey}"\n`);
    put(root, ".env.example", `CLIENT_SECRET=${"x9Y8z7W6v5U4t3S2r1Q0"}\n`);
    const { status, stderr } = runPolicy(root);
    expect(status).toBe(1);
    for (const file of [".npmrc", "src/leak.ts", "deploy.sh", "config.toml", ".env.example"]) {
      expect(stderr, file).toContain(`${file}: possible secret`);
    }
  });

  // Values are built at runtime, as above: no literal here has the shape of a secret.
  const RANDOM = "x9Y8z7W6v5U4t3S2r1Q0";
  const LIVE = "live";
  /** 400 letters of both cases, without a digit. */
  const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(8).slice(0, 400);
  // An environment reference under an unprefixed name is a finding in this file too, so it is built the same way.
  const ENV = "process.env";
  const leakFiles = (lines: string[]): string[] => {
    const root = tempDir();
    lines.forEach((line, i) => put(root, `leak-${i}.txt`, `${line}\n`));
    const { stderr } = runPolicy(root);
    return lines.filter((_line, i) => stderr.includes(`leak-${i}.txt: possible secret`));
  };

  it("NX-AUD-099: finds prefixed variable names, website service keys and credentials in URLs", () => {
    const leaks = [
      `STRIPE_SECRET_KEY=sk_${LIVE}_${RANDOM}`,
      `STRIPE_WEBHOOK_SECRET=whsec_${RANDOM}abcd`,
      `RESEND_API_KEY=re_${RANDOM}`,
      `SMTP_PASSWORD=${RANDOM}`,
      `NEXTAUTH_SECRET=${RANDOM}`,
      `AWS_SECRET_ACCESS_KEY=${RANDOM}/${RANDOM}`,
      `MAPS=AIza${"SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6q"}`,
      `DATABASE_URL=postgres://app:${RANDOM}@db.klient.pl:5432/app`,
      // The key formats alone, whatever the name around them.
      `const stripe = new Stripe("rk_${LIVE}_${RANDOM}");`,
      `Klucz webhooka: whsec_${RANDOM}abcd`,
      `new Resend("re_c1D2e3F4_${RANDOM}abcd")`,
      // The names in other spellings and file types.
      `export SMTP_PASSWORD="${RANDOM}"`,
      `  smtpPassword: "${RANDOM}",`,
      `"payu_client_secret": "${RANDOM}"`,
      `API_KEY_PROD: ${RANDOM}`,
      `SLACK_BOT_TOKEN=${RANDOM}`,
      `REDIS=rediss://:${RANDOM}@cache.klient.pl:6379`,
      `repo: https://deploy:${RANDOM}@git.klient.pl/strona.git`,
      // A real password that only starts like a placeholder (GF-0103).
      `DATABASE_URL=postgres://app:${"Passw0rd-prod-2026"}@db.klient.pl:5432/app`,
      `DATABASE_URL=postgres://app:${"SecretGarden77"}@db.klient.pl:5432/app`,
      `DATABASE_URL=postgres://app:${"haslo-Zimowe-2026"}@db.klient.pl:5432/app`,
      `DATABASE_URL=postgres://app:${"change-Zimowe-2026"}@db.klient.pl:5432/app`,
      // Characters a password may hold, and hosts that only look like an example (GF-0105).
      `DATABASE_URL=postgres://app:${"Abcd1234$xyz"}@db.klient.pl/app`,
      `DATABASE_URL=postgres://app:${"Abcd*1234*xyz"}@db.klient.pl/app`,
      `DATABASE_URL=postgres://app:${"$Abcd1234-xyz"}@db.klient.pl/app`,
      `DATABASE_URL=postgres://app:${"Abcd:1234:xyz"}@db.klient.pl/app`,
      `REDIS_URL=redis://:${"Abcd1234xyz"}@cache.klient.pl:6379`,
      `DATABASE_URL=postgres://app:${"Abcd1234xyz"}@example-firma.pl/app`,
      `DATABASE_URL=postgres://app:${"Abcd1234xyz"}@localhost-db.klient.pl/app`,
      `DATABASE_URL=postgres://app:${"Yourkshire2026x"}@db.klient.pl:5432/app`,
      `DATABASE_URL=postgres://app:${"Example-prod-77Kq"}@db.klient.pl:5432/app`,
      `DATABASE_URL=postgres://app:${"Replaced-9xKq2w"}@db.klient.pl:5432/app`,
      `DATABASE_URL=postgres://app:${"TwojDom77kq"}@db.klient.pl:5432/app`,
      // The examples of GF-0106, which the search already found.
      `DATABASE_URL=postgres://app:${"Xk29dLq71"}@db.internal`,
      `postgres://user:${"Xk29dLq7"}@host`,
      // A literal fallback after an environment reference.
      `password: ${ENV}.SMTP_PASSWORD || "${RANDOM}"`,
      `secret: ${ENV}.AUTH_SALT ?? '${RANDOM}',`,
      `const smtpPassword = process.env.SMTP_PASSWORD ?? "${RANDOM}";`,
      // The value on the next line, in backticks, or beside the name in a configuration file.
      `const smtpPassword =\n  "${RANDOM}";`,
      `const smtpPassword = \`${RANDOM}\`;`,
      `const p = ${ENV}.SMTP_PASSWORD ||\n  "${RANDOM}";`,
      `const p = ${ENV}.SMTP_PASSWORD\n  || "${RANDOM}";`,
      `${ENV}["SMTP_PASSWORD"] = "${RANDOM}";`,
      `const p = ${ENV}["SMTP_PASSWORD"] || "${RANDOM}";`,
      `- name: SMTP_PASSWORD\n  value: "${RANDOM}"`,
      `<add key="SmtpPassword" value="${RANDOM}" />`,
      // A real password that only starts like a placeholder, or holds dots, under such a name.
      `SMTP_PASSWORD=${"TwojDom77kqZima2026"}`,
      `SMTP_PASSWORD="${"Change-Winter-2026-kq"}"`,
      `SMTP_PASSWORD="${"Zima2026.Firma.Smtp"}"`,
      // A password in a URL beside a variable, without a host, or with an @ in the password or the user.
      `postgres://\${DB_USER}:${"Abcd1234xyz"}@db.klient.pl/app`,
      `postgres://app:${"Abcd1234xyz"}@\${DB_HOST}:5432/app`,
      `postgres://app:${"Abcd1234xyz"}@/app?host=/cloudsql/p:r:i`,
      `postgres://app:${"P@ssw0rd2026x"}@db.klient.pl/app`,
      `smtps://biuro@klient.pl:${"Abcd1234xyz"}@smtp.klient.pl:465`,
      // Values with other characters or dots, quoted or on a line of their own (GF-0108, GF-0109).
      `SMTP_PASSWORD="${"P@ssw0rd-Prod-2026"}"`,
      `password: "${"P@ssw0rd-Prod-2026"}"`,
      `SMTP_PASSWORD=${"P@ssw0rd!"}`,
      `SMTP_PASSWORD: ${"Zima#2026kq"}`,
      `SMTP_PASSWORD=${"Hunter2.Secret99"}`,
      `export SMTP_PASSWORD=${"Zima2026.Firma.Smtp"}`,
      `TELEGRAM_BOT_TOKEN=${"7234567891:AAx9Y8z7W6v5U4t3S2r1Q0"}`,
      `SMTP_PASSWORD=${"Example-prod-77Kq-9xw"}`,
      `smtp_password: ${"P@ssw0rd!"}`,
      `# SMTP_PASSWORD=${"P@ssw0rd!"}`,
      `ENV SMTP_PASSWORD=${"P@ssw0rd!"}`,
      `\ufeffSMTP_PASSWORD=${"P@ssw0rd!"}`,
      `  - SMTP_PASSWORD=${"Hunter2.Secret99"}`,
      `SMTP_PASSWORD=${"Hunter2.Secret99"} # panel`,
      `discord_bot_token: ${"Abcd1234efgh"}.${"Cl2FMQ"}.${RANDOM}`,
      // Other names and notations.
      `API_KEY_GOOGLE_MAPS=${RANDOM}`,
      `SMTP_PASSWORDS=${RANDOM}`,
      `DB_PWD=${RANDOM}`,
      `botToken: "${RANDOM}"`,
      `let smtpPassword: string | undefined = "${RANDOM}";`,
      `smtp_password: str = "${RANDOM}"`,
      `smtpPassword = ("${RANDOM}")`,
      `smtp_password: >-\n  ${RANDOM}`,
      `postgres://app:${"Abcd1234xyz"}@[2001:db8::1]:5432/app`,
      `postgres://app:${"Abcd1234xyz"}@[::ffff:10.0.0.5]/app`,
      `API_KEY_PAYU=${RANDOM}`,
      `DB_PASS=${RANDOM}`,
      `githubAuthToken: "${RANDOM}"`,
      `'smtp_password' => '${RANDOM}',`,
      `smtpPassword := "${RANDOM}"`,
      `private smtpPassword: string = "${RANDOM}";`,
      `smtp_password: |\n  ${RANDOM}`,
      `"{\\"SMTP_PASSWORD\\":\\"${RANDOM}\\"}"`,
      `postgres://app:${"Abcd1234#xyz"}@db.klient.pl/app`,
      `postgres://app:${"Abcd1234xyz"}@żółw.pl/app`,
      // A value longer than the part of it the search reads.
      `SMTP_PASSWORD=${RANDOM.repeat(23)}`,
      // A quote inside the value (GF-0111), a run of equal characters inside it, and the default of a variable.
      `const smtpPassword = "abc\\"${"defghijklmnop9"}";`,
      `smtp_password: '${"Zima"}''${"2026-Prod!"}'`,
      `{\\"smtpPassword\\":\\"${RANDOM}\\"}`,
      `SMTP_PASSWORD="${"P@ssw0rd!"}""`,
      `SMTP_PASSWORD=${RANDOM}aaaaaa`,
      `SMTP_PASSWORD="${"P@ss***w0rd!"}"`,
      `SMTP_PASSWORD: \${SMTP_PASSWORD:-${"P@ssw0rd-Prod-2026"}}`,
      `echo "\${SMTP_PASSWORD:=${"P@ssw0rd!"}}"`,
      // Unquoted before more text, a quote with a prefix, the next argument, and further names.
      `SMTP_PASSWORD=${"P@ssw0rd-1"} node app.js`,
      `docker run -e "SMTP_PASSWORD=${"P@ssw0rd-1"}" app`,
      `login: admin, password: ${"P@ssw0rd-1"}`,
      `- name: SMTP_PASSWORD\n  value: ${"P@ssw0rd-1"}`,
      `\`spring.mail.password=${"P@ssw0rd-1"}\``,
      `smtp_password = r"${RANDOM}"`,
      `let smtp_password: &str = "${RANDOM}";`,
      `const smtpPassword = ${ENV}.SMTP_PASSWORD! || "${RANDOM}";`,
      `os.getenv("SMTP_PASSWORD", "${RANDOM}")`,
      `define('DB_PASSWORD', '${"P@ssw0rd!"}');`,
      `auth: { user: "biuro", pass: "${RANDOM}" }`,
      `dbPass: "${RANDOM}"`,
      `Hasło: ${"P@ssw0rd-1"}`,
      `passphrase: "${RANDOM}"`,
      `bypass_password: "${RANDOM}"`,
      // A run of equal characters after a whole password is no mask.
      `SMTP_PASSWORD=${"Abcd1234"}******`,
      `ENCRYPTION_KEY=${RANDOM}`,
      // The first digit comes after the part of the value that is read (GF-0110).
      `SMTP_PASSWORD=${LETTERS}1`,
      `smtp_password: ${LETTERS}1`,
      `smtpPassword: "${LETTERS}1"`,
    ];
    expect(leakFiles(leaks)).toEqual(leaks);
  });

  it("NX-AUD-099: still finds every environment reference under an unprefixed name, whatever follows it", () => {
    const leaks = [
      `secret: ${ENV}.STRIPE_SECRET_KEY,`,
      `const mail = {\n  password: ${ENV}.SMTP_PASSWORD\n};`,
      `connect({ host, password: ${ENV}.SMTP_PASSWORD });`,
      `apiKey: ${"import.meta"}.env.VITE_MAPS_API_KEY_2, // "${RANDOM}"`,
      `password: ${ENV}.SMTP_PASSWORD! || "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD ?? ${ENV}.MAIL_PASSWORD ?? "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD || "Zima2026haslo",`,
      `password: ${ENV}.SMTP_PASSWORD ?? ("${RANDOM}"),`,
      `password: ${ENV}.SMTP_PASSWORD ? ${ENV}.SMTP_PASSWORD : "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD as string || "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD || "" || "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD /* panel */ || "${RANDOM}",`,
      `login((password = ${ENV}.SMTP_PASSWORD) || "${RANDOM}");`,
      `String(password = ${ENV}.SMTP_PASSWORD).trim() || "${RANDOM}";`,
      `apiKey: ${"import.meta"}.env.VITE_MAPS_KEY! || "${RANDOM}",`,
      // The value goes on in the next line.
      `password: ${ENV}.SMTP_PASSWORD\n    || "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD\r\n    ?? ${ENV}.MAIL_PASSWORD ?? "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD\n    // only for tests\n    ?? "${RANDOM}",`,
      `password: ${ENV}.SMTP_PASSWORD\n    ?.trim() ?? "${RANDOM}",`,
    ];
    expect(leakFiles(leaks)).toEqual(leaks);
  });

  it("NX-AUD-099: passes placeholders, empty entries, references under a prefixed name and ordinary text", () => {
    expect(
      leakFiles([
        "STRIPE_SECRET_KEY=your-key-here",
        "STRIPE_SECRET_KEY=",
        "SMTP_PASSWORD=\nNEXT_PUBLIC_SITE_URL2=https://example.com/pl/2026",
        "STRIPE_SECRET_KEY=process.env.STRIPE_SECRET_KEY",
        "const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);",
        "SMTP_PASSWORD=your-smtp-password-from-2026",
        "SMTP_PASSWORD=my-smtp-password-1",
        "SMTP_PASSWORD=zmień-to-hasło-1",
        "SMTP_PASSWORD=uzupełnij-z-panelu-ovh-1",
        "SMTP_PASSWORD=%SMTP_PASSWORD_1%",
        "SMTP_PASSWORD=<haslo-smtp-2026-ovh>",
        "  JWT_SECRET: z.string().min(32),",
        "  JWT_SECRET: z.string().min(32)",
        "  P24_API_KEY: PRZELEWY24_API_KEY,",
        "  SMTP_PASSWORD: config.mail2.password,",
        "SMTP_PASSWORD = settings.SMTP_PASSWORD_2",
        'SMTP_PASSWORD = os.environ["SMTP_PASSWORD_1"]',
        "PASSWORD_MIN_LENGTH=1234567890123457",
        'password: "^(?=.*[A-Za-z])(?=.*[0-9]).{8,}$"',
        'resetPassword: "https://klient.pl/konto/reset?v=2",',
        "Use postgres://app:Abcd1234xyz@example.com.",
        "[db](postgres://app:Abcd1234xyz@localhost)",
        "postgres://app:Abcd1234xyz@127.0.0.1, then",
        "postgres://app:Abcd1234xyz@0.0.0.0/app",
        "postgres://app:Abcd1234xyz@[::1]:5432/app",
        "SMTP_PASSWORD=haslo-do-skrzynki-1",
        "AUTH_SECRET=losowy-ciag-32-znakow",
        "NEXTAUTH_SECRET=at-least-32-characters-long-string",
        "API_KEY_PROD=xxxxxxxxxxxxxxxx1",
        "STRIPE_SECRET_KEY=sk_test_1234567890",
        "SMTP_PASSWORD=${SMTP_PASSWORD:-change-me-2026-now}",
        "SMTP_PASSWORD=$(openssl rand -base64 32)",
        "SMTP_PASSWORD: /run/secrets/smtp_password_1",
        "SMTP_PASSWORD: '{{ smtp_password_1 }}'",
        "p24ApiKey: PRZELEWY24_API_KEY,",
        "p24ApiKey: config.przelewy24.productionMerchantApiKeyValue,",
        "smtpPassword: settings2?.smtp.password!,",
        "PASSWORD_LENGTH=1234567890123457",
        "PASSWORD_PATTERN=^[A-Za-z0-9!@]{12,64}$",
        'passwordHint: "min12znakow!"',
        'smtpPassword: "Minimum 12 characters!"',
        "DATABASE_URL=postgres://app:Abcd1234xyz@db.test/app",
        "DATABASE_URL=postgres://user:[HASLO-2026]@db.klient.pl/app",
        // The example of GF-0107, which the search already passed, and its neighbours.
        "const SMTP_PASSWORD = process.env.SMTP_PASSWORD1;",
        "SMTP_PASSWORD=import.meta.env.SMTP_PASSWORD_2026_PRODUCTION",
        "smtpPassword: config.mail2.smtp.password2,",
        "NEXTAUTH_SECRET=change-me-in-production-1",
        "NEXTAUTH_SECRET=${NEXTAUTH_SECRET_2026_PRODUCTION}",
        "STRIPE_SECRET_KEY: ${{ secrets.STRIPE_SECRET_KEY_2026 }}",
        `STRIPE_SECRET_KEY=sk_${LIVE}_${"x".repeat(24)}`,
        `SMTP_PASSWORD=${"x".repeat(400)}1`,
        "SMTP_PASSWORD=sm***@ovh1",
        "STRIPE_SECRET_KEY=sk_live_51Hx******",
        "SMTP_PASSWORD=Abcd12******",
        'os.getenv("SMTP_PASSWORD", "change-me-2026-now")',
        'const names = ["password", "new-password-field-2"];',
        "login: admin, password: Jan.Kowalski1@firma.pl",
        "const ok = { password: !Form2.isValid, next };",
        "{ smtpPassword: Form2.values.password!, next }",
        "bypass: compass-north-2026-map",
        "COMPASS=north-map-2026-version",
        "Hasło: Twoje-haslo-2026",
        'pass: "tests/regressions-2026.test.ts › reads a value",',
        "SMTP_PASSWORD: ${SMTP_PASSWORD:-change-me-2026-now}",
        "SMTP_PASSWORD: ${SMTP_PASSWORD:-${SMTP_PASSWORD_2026}}",
        "SMTP_PASSWORD: ${SMTP_PASSWORD:?set SMTP_PASSWORD_2026 first}",
        'smtpPassword = ""; const user = "client-2026-a";',
        `STRIPE_WEBHOOK_SECRET=whsec_${"x".repeat(32)}`,
        "RESEND_API_KEY=re_xxxxxxxxxxxxxxxxxxxxxxxx",
        "resetPassword: generateResetPasswordLinkV2(user),",
        "smtpPassword: settings.mail2.smtp.password,",
        "PASSWORD_RESET_URL=/konto/reset-hasla/krok-1/formularz",
        "MAX_TOKENS=1000000000000000000",
        "Hasło (password): co najmniej 12 znaków, w tym cyfra i znak specjalny.",
        "The API key: ask the client for it before stage 2 starts, never by e-mail.",
        "nextPageToken: CAUQAA1234567890abcd",
        "DATABASE_URL=postgres://postgres:postgres1234@localhost:5432/app",
        "DATABASE_URL=postgres://user:password@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:password123@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:secret2026@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:password_2026@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://$DB_USER:$DB_PASSWORD_1@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://${DB_USER}:${DB_PASSWORD_1}@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://app:ab12******@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://app:Abcd1234xyz@db.example.com:5432/app",
        "DATABASE_URL=postgres://app:Abcd1234xyz@localhost:5432/app",
        "See http://klient.pl:8080/a, then write to 2026@klient.pl",
        "DATABASE_URL=postgres://user:TwojeHaslo123@db.klient.pl/app",
        "DATABASE_URL=postgres://user:YourPassword123@db.klient.pl/app",
        "DATABASE_URL=postgres://app:Abcd1234xyz@host.docker.internal/app",
        "DATABASE_URL=postgres://app:Abcd1234xyz@[::1]/app",
        "https://klient.pl:8443,biuro@klient.pl",
        "[www](https://klient.pl:8443),[mail](mailto:biuro@klient.pl)",
        "JWT_SECRET=super-secret-jwt-token-with-at-least-32-characters-long",
        "SMTP_PASSWORD=tutaj-wklej-haslo-z-panelu-1",
        "SMTP_PASSWORD=enter-your-password-here-1",
        "password: ${SMTP_PASSWORD:-change-me-2026-now}",
        "p24ApiKey: env.PRZELEWY24_PRODUCTION_API_KEY,",
        `MAPS=AIzaSy${"X".repeat(33)}`,
        "DATABASE_URL=postgres://user:your-password-1@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:twoje_haslo_1@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:changeme2026@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:change-me-1@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:replace_with_password_1@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:example-password1@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:${DB_PASSWORD_2026}@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:<password-2026>@db.klient.pl:5432/app",
        "https://user:pass1234word@example.com/path",
        "http://localhost:3000/@klient/strona-2026",
        "https://maps.google.com/maps?q=52.2297,21.0122&ll=@52.2297000,21.0122",
        "Zobacz https://klient.pl:8443/kontakt lub napisz na biuro2026@klient.pl",
        "re_index_pages_after_import_2026_01",
        "NEXTAUTH_SECRET=generate-with-openssl-rand-base64-32",
        "AUTH_SECRET=wygeneruj-openssl-rand-base64-32",
        "SMTP_PASSWORD=twoje-haslo-smtp-2026",
        "STRIPE_SECRET_KEY=wstaw-tutaj-klucz-1",
        "SMTP_PASSWORD=wpisz-haslo-z-panelu-ovh-24",
        "NEXTAUTH_SECRET=zmien-mnie-przed-wdrozeniem-1",
        "DATABASE_URL=postgres://uzytkownik:haslo1234@db.klient.pl:5432/app",
        "DATABASE_URL=postgres://user:twoje-haslo-1@db.klient.pl:5432/app",
        "if (hasPassword || isValidPasswordResetV2) return;",
      ]),
    ).toEqual([]);
  });

  // Each text is a file of its own: a match ends the search of a file early. The first took exponential time with
  // \d+ inside the repeated suffix. The next four long lines took quadratic time (12 s or more each) with unbounded parts.
  it.each([
    ["a secret-looking name with a long number", `password${"1".repeat(60)}\nx_token_${"20261222".repeat(8)}\n`, false],
    ["a long line of names", "1_token1".repeat(50_000), false],
    ["a long line of names and equals signs", "password=".repeat(44_444), true],
    ["a long line of assignments that ends as a call", `${"password=1".repeat(40_000)}(`, true],
    ["a long line of token assignments that end as calls", `${"a_token=".repeat(45)}1(`.repeat(1_100), false],
    ["a long line of addresses with a colon", "a://b:1$*:".repeat(40_000), false],
    ["a long password without a host", `a://b:${"1:$**x".repeat(60_000)}`, false],
    ["a long line of passwords", `a://b:${"12345678@".repeat(45_000)}`, false],
    ["a long run of line breaks after a name", `x_password${"\n".repeat(400_000)}`, false],
    ["a long line of names and values", "password value".repeat(28_000), false],
    ["a long line of values", "x_password=1 ".repeat(30_000), false],
    ["a long run of open quotes", 'password="'.repeat(40_000), false],
    ["a long run of doubled quotes", `password=${'"'.repeat(400_000)}`, false],
    ["a long line of escaped quotes", 'x_password="a\\"'.repeat(28_000), false],
    ["a long line of defaults", "${x_password:-a".repeat(28_000), false],
    ["a long host name", `a://b:${"Abcd1234"}@${"a.".repeat(150_000)}/`, true],
  ])("NX-AUD-099: reads %s in linear time", (_label, text, found) => {
    const root = tempDir();
    put(root, "numer.txt", text);
    const result = spawnSync(process.execPath, [POLICY_SCRIPT, root], { encoding: "utf8", timeout: 8_000 });
    expect(result.signal).toBeNull();
    expect(result.stderr.includes("numer.txt: possible secret")).toBe(found);
  }, 30_000);

  it("accepts CRLF frontmatter and rejects a projects/ folder with client data", () => {
    const root = tempDir();
    put(
      root,
      ".claude/agents/nexora-test.md",
      "---\r\nname: nexora-test\r\ndescription: Test agent.\r\n---\r\n\r\nFollows NEXORA-OP-1.\r\n",
    );
    put(root, "projects/acme/brief.yaml", "project:\n  name: Acme\n");
    const { stderr } = runPolicy(root);
    expect(stderr).not.toContain("nexora-test.md: missing frontmatter");
    expect(stderr).not.toContain("nexora-test.md: frontmatter needs");
    expect(stderr).toContain("projects/: client briefs and plans must not be stored in the repository");
  });

  it("rejects a generated plan in the repository, under any file name; golden plans, out/ and texts about plans pass", () => {
    const root = tempDir();
    const loaded = validateBrief(brief(["Contact form"]));
    if (!loaded.ok) throw new Error(loaded.pretty);
    const plan = buildPlan(loaded.brief);
    const json = JSON.stringify(plan, null, 2);
    const markdown = renderPlanMarkdown(plan);
    // What `npm run nexora -- plan ... > file 2>&1` puts around the plan.
    const banner = "\n> nexora-production-engine@0.1.0 nexora\n> tsx src/cli.ts plan acme.yaml\n\n";
    const rejected = [
      "PLAN.md",
      "docs/acme.txt",
      "acme/plan.json",
      "examples/briefs/acme.plan",
      "docs/npm.md",
      "docs/npm.json",
      "docs/utf16.md",
      "tests/golden/PLAN.md",
    ];
    put(root, "docs/npm.md", `${banner}${markdown}`);
    put(root, "docs/npm.json", `${banner}${json}\nPlan is blocked — answer the blocking questions:\n`);
    writeFileSync(join(root, "docs/utf16.md"), Buffer.from(`\uFEFF${markdown}`, "utf16le"));
    put(root, "tests/golden/PLAN.md", markdown);
    put(root, "PLAN.md", markdown);
    put(root, "docs/acme.txt", `\uFEFF${markdown}`);
    put(root, "acme/plan.json", json);
    put(root, "examples/briefs/acme.plan", JSON.stringify(plan));
    const accepted = ["tests/golden/acme.plan.json", "out/projects/acme/PLAN.md", "docs/about.md", "docs/shape.json", "docs/image.bin"];
    put(root, "tests/golden/acme.plan.json", json);
    put(root, "out/projects/acme/PLAN.md", markdown);
    put(root, "docs/about.md", "# Plans\n\nA plan starts with `# NEXORA project plan: ` and has a `briefDigest`.\n");
    put(root, "docs/shape.json", '{ "briefDigest": { "type": "string" } }\n');
    put(root, "docs/image.bin", `\0${markdown}`);
    const { status, stderr } = runPolicy(root);
    expect(status).toBe(1);
    for (const file of rejected) expect(stderr, file).toContain(`${file}: a generated project plan holds the client's brief`);
    for (const file of accepted) expect(stderr, file).not.toContain(`${file}: a generated project plan`);
  });

  it("passes on the repository itself", () => {
    expect(runPolicy(fileURLToPath(new URL("..", import.meta.url))).status).toBe(0);
  });
});

/** Findings from the Graphify review of PR #1, each reproduced before the fix. */
describe("Graphify review regressions (PR #1)", () => {
  it("quoted agent/Skill names in frontmatter are accepted when they match", () => {
    const root = tempDir();
    const put = (path: string, content: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content, "utf8");
    };
    put(".claude/skills/nexora-quoted/SKILL.md", '---\nname: "nexora-quoted"\ndescription: x\n---\nNEXORA-OP-1\n');
    put(".claude/agents/nexora-single.md", "---\nname: 'nexora-single'\ndescription: x\n---\nNEXORA-OP-1\n");
    const result = spawnSync(process.execPath, [POLICY_SCRIPT, root], { encoding: "utf8" });
    expect(result.stderr).not.toMatch(/nexora-quoted.*must equal/);
    expect(result.stderr).not.toMatch(/nexora-single.*must equal/);
  });

  it.each([
    ["Store locator", ["maps"]],
    ["App store links", []],
    ["Order tracking for customers", []],
    ["Package tracking", []],
    ["Location of our office in the footer", []],
    ["Multiple store locations", []],
    ["Store locations with opening hours", []],
    ["Interactive location map", ["maps"]],
  ])("feature %j is not misread (capabilities %j)", (feature, expected) => {
    const plan = buildPlan(brief([feature, "Contact form"]));
    expect(capsOf(plan, feature)).toEqual(expected);
    expect(plan.profile.capabilities).not.toContain("e-commerce");
  });

  it("the multilingual rationale names the i18n library of the final (overridden) framework", () => {
    const plan = buildPlan(
      brief(["Online shop", "Multilingual site in Polish and English"], {
        project: { name: "Shop", purpose: "Online shop", locales: ["pl", "en"] },
        constraints: { preferredStack: "Astro", budgetTier: "medium", mustUse: ["Stripe"] },
      }),
    );
    expect(plan.stack.framework).toBe("Astro");
    const i18nLine = plan.stack.rationale.find((line) => line.startsWith("Multilingual"));
    expect(i18nLine).toContain("Astro i18n");
    expect(i18nLine).not.toContain("next-intl");
  });

  it.each([
    "No migration needed, we keep the current platform.",
    "We do not plan a redesign, only new pages.",
    "Przebudowa nie jest potrzebna.",
  ])("a negated modernization note (%j) does not make the project a modernization", (notes) => {
    const plan = buildPlan(
      brief(["Online shop with cart and checkout"], {
        business: { existingWebsite: "https://example.com" },
        constraints: { mustUse: ["Stripe"] },
        notes,
      }),
    );
    expect(plan.classification.type).toBe("e-commerce");
  });

  it("a real modernization note still classifies as modernization", () => {
    const plan = buildPlan(
      brief(["Contact form"], { business: { existingWebsite: "https://example.com" }, notes: "Full redesign of the site." }),
    );
    expect(plan.classification.type).toBe("modernization");
  });

  it("buildPlan rejects unvalidated runtime input instead of returning undefined stack fields", () => {
    const invalid = { ...brief(["Contact form"]), project: { name: "X", purpose: "Y", type: "spaceship" } };
    expect(() => buildPlan(invalid as unknown as ProjectBrief)).toThrow(/Invalid project brief/);
    const badBudget = { ...brief(["Online shop"]), constraints: { budgetTier: "huge" } };
    expect(() => buildPlan(badBudget as unknown as ProjectBrief)).toThrow(/Invalid project brief/);
  });

  it("every non-blocking gap carries an assumption", () => {
    const plan = buildPlan(brief(["Online shop", "Booking", "Newsletter", "Something bespoke"]));
    for (const entry of plan.gaps) {
      if (entry.severity !== "blocking") expect(entry.assumption, entry.id).toMatch(/\S/);
    }
  });
});
