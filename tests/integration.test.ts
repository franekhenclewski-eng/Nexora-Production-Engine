/**
 * End-to-end consistency and regression tests across the whole intake pipeline
 * (analysis → stack → dependencies → workflow plan → client documents).
 *
 * The regressions come from a product-owner review of generated plans: each case documents a
 * plan that used to be wrong and what a sensible plan looks like.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { analyzeGaps, sortGaps } from "../src/analysis/gaps.js";
import { sitePageGaps } from "../src/analysis/pages.js";
import { PERSONAL_DATA_CAPABILITIES } from "../src/knowledge/capabilities.js";
import { loadBriefFile } from "../src/brief/load.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import { CAPABILITIES, PROJECT_TYPES } from "../src/types.js";
import type { Capability, ProjectPlan, ProjectType } from "../src/types.js";

const EXAMPLES_DIR = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const EXAMPLE_FILES = readdirSync(EXAMPLES_DIR).filter((file) => /\.(ya?ml|json)$/.test(file)).sort();

function example(file: string): ProjectBrief {
  const result = loadBriefFile(join(EXAMPLES_DIR, file));
  if (!result.ok) throw new Error(`${file} is invalid:\n${result.pretty}`);
  return result.brief;
}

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
const gapIds = (plan: ProjectPlan): string[] => plan.gaps.map((gap) => gap.id);
const depIds = (plan: ProjectPlan): string[] => plan.dependencies.map((dep) => dep.id);
const workflowIds = (plan: ProjectPlan): string[] => plan.workflows.map((workflow) => workflow.id);
const docIds = (plan: ProjectPlan): string[] => plan.clientDocuments.map((doc) => doc.id);

/** Structural invariants every plan must satisfy, whatever the brief. */
function expectConsistentPlan(plan: ProjectPlan): void {
  const planned = workflowIds(plan);
  // Every external dependency is first needed by a workflow that is actually in the plan.
  for (const dep of plan.dependencies) expect(planned, `${dep.id} → ${dep.neededBy}`).toContain(dep.neededBy);
  // The dependencies follow the workflow order: their neededBy positions never decrease (finding 026).
  const neededAt = plan.dependencies.map((dep) => planned.indexOf(dep.neededBy));
  expect(neededAt, "dependency order follows the workflow order").toEqual([...neededAt].sort((a, b) => a - b));
  // Workflows only depend on workflows planned before them.
  plan.workflows.forEach((workflow, index) => {
    for (const dependency of workflow.dependsOn) {
      expect(planned.slice(0, index), `${workflow.id} depends on ${dependency}`).toContain(dependency);
    }
  });
  // Profile capabilities cover every capability found in the features.
  for (const feature of plan.features) expect(plan.profile.capabilities).toEqual(expect.arrayContaining(feature.capabilities));
  // Custom features always produce both a generated workflow and a custom-features gap.
  const customCount = plan.features.filter((feature) => feature.custom).length;
  expect(plan.workflows.filter((workflow) => workflow.generated)).toHaveLength(customCount);
  expect(gapIds(plan).includes("custom-features")).toBe(customCount > 0);
  // A feature is exactly one of: capability-backed, standard page, custom, refused by the brief (excluded).
  for (const feature of plan.features) {
    const kinds = [feature.capabilities.length > 0, feature.standardPage, feature.custom, feature.excluded].filter(Boolean);
    expect(kinds, feature.source).toHaveLength(1);
  }
  // Standard pages are built by core-development (listed in its notes), never by a generated workflow.
  const standardPages = plan.features.filter((feature) => feature.standardPage);
  const coreNotes = plan.workflows.find((workflow) => workflow.id === "core-development")?.notes.join(" ") ?? "";
  for (const page of standardPages) expect(coreNotes).toContain(`"${page.source}"`);
  // Privacy: the DPA document is listed exactly when the legal-documents dependency is.
  expect(docIds(plan).includes("data-processing-agreement")).toBe(depIds(plan).includes("legal-documents"));
  // A shop always brings the commerce workflow; payments without a shop bring the payments workflow.
  if (plan.profile.capabilities.includes("e-commerce")) {
    expect(planned).toContain("commerce-integration");
  } else if (plan.profile.capabilities.includes("payments")) {
    expect(planned).toContain("payments-integration");
  }
}

describe("example briefs", () => {
  it("covers every example file", () => {
    expect(EXAMPLE_FILES.length).toBeGreaterThanOrEqual(11);
  });

  it.each(EXAMPLE_FILES)("%s produces a structurally consistent plan", (file) => {
    expectConsistentPlan(buildPlan(example(file)));
  });

  it("a bespoke feature that collects personal data brings the agreement and the dependency together", () => {
    const plan = buildPlan(brief(["Zamów bukiet z dostawą", "Cennik"], { project: { name: "Fictional Florist", purpose: "Strona kwiaciarni" } }));
    expect(depIds(plan)).toContain("legal-documents");
    expectConsistentPlan(plan);
  });

  it("eshop plus CMS: the dependencies' neededBy order is a subsequence of the workflow order (finding 026)", () => {
    const plan = buildPlan(
      brief(["Online shop with cart", "Blog managed in a CMS", "Contact form", "Newsletter sign-up"], {
        project: { name: "Fictional Shop", purpose: "Online shop with a blog", type: "e-commerce" },
      }),
    );
    const planned = workflowIds(plan);
    expect(planned).toEqual(expect.arrayContaining(["cms-integration", "commerce-integration", "forms-and-integrations"]));
    const needed = plan.dependencies.map((dep) => dep.neededBy).filter((id, i, all) => all.indexOf(id) === i);
    expect(needed).toEqual(planned.filter((id) => needed.includes(id)));
    // The catalog places cms-integration before commerce-integration; so do the dependencies now.
    expect(depIds(plan).indexOf("cms-access")).toBeLessThan(depIds(plan).indexOf("commerce-platform-account"));
    expectConsistentPlan(plan);
  });

  it("saas-landing-minimal: a waitlist sign-up form is a mailing list, not user accounts", () => {
    const plan = buildPlan(example("saas-landing-minimal.yaml"));
    expect(capsOf(plan, "Waitlist sign-up form")).toEqual(["newsletter"]);
    expect(plan.classification.type).toBe("landing-page");
    expect(depIds(plan)).not.toContain("auth-provider");
    expect(depIds(plan)).not.toContain("database");
    expect(plan.stack.framework).toBe("Astro");
  });

  it("eshop-handmade: the payment dependency names the provider from the brief", () => {
    const plan = buildPlan(example("eshop-handmade.yaml"));
    const payment = plan.dependencies.find((dep) => dep.id === "payment-provider-account");
    expect(payment?.reason).toContain("Przelewy24");
    expect(plan.gaps.find((gap) => gap.id === "hosting")?.assumption).toMatch(/serverless/);
  });

  it("member-portal: UK audience gets the privacy gap and the AI feature gets a scope gap", () => {
    const plan = buildPlan(example("member-portal.yaml"));
    expect(gapIds(plan)).toContain("privacy-compliance");
    const custom = plan.gaps.find((gap) => gap.id === "custom-features");
    expect(custom?.severity).toBe("important");
    expect(custom?.question).toContain("AI-generated training plans");
    expect(custom?.assumption).toMatch(/authorization/);
  });

  it("third-party services are needed by the forms-and-integrations workflow", () => {
    const plan = buildPlan(example("pl-bakery-website.yaml"));
    for (const id of ["form-email-delivery", "maps-api-key"]) {
      expect(plan.dependencies.find((dep) => dep.id === id)?.neededBy).toBe("forms-and-integrations");
    }
  });

  it("legal-documents only references templates that exist in the registry", () => {
    const plan = buildPlan(example("pl-bakery-website.yaml"));
    const legal = plan.dependencies.find((dep) => dep.id === "legal-documents");
    expect(legal?.reason).toContain("data-processing-agreement");
    expect(legal?.reason).not.toMatch(/privacy policy and DPA templates/);
  });
});

describe("Polish feature normalization (regressions)", () => {
  it.each<[string, Capability[]]>([
    ["Rejestracja wizyt online", ["booking"]],
    ["Umów wizytę przez internet", ["booking"]],
    ["Zapisy na zajęcia", ["booking"]],
    ["Zapisy na listę oczekujących", ["newsletter"]],
    ["Zapisz się do newslettera", ["newsletter"]],
    ["Wersja angielska strony", ["multilingual"]],
    ["Rejestracja konta klienta", ["user-accounts"]],
    ["Rejestracja na szkolenie", ["contact-form"]],
    ["Strefa członków", ["user-accounts"]],
  ])("maps %s", (feature, expected) => {
    const plan = buildPlan(brief([feature]));
    expect(capsOf(plan, feature)).toEqual(expected);
  });

  it("does not treat a business-card website (wizytówka) as booking", () => {
    const plan = buildPlan(brief(["Strona wizytówka z formularzem kontaktowym"]));
    expect(plan.profile.capabilities).toEqual(["contact-form"]);
  });

  it("plans a Polish dental clinic with online visits as a booking site, not a web application", () => {
    const plan = buildPlan(
      brief(["Rejestracja wizyt online", "Formularz kontaktowy"], {
        project: { name: "Gabinet", purpose: "Strona gabinetu stomatologicznego" },
        audience: { primary: "Pacjenci", regions: ["Polska"] },
      }),
    );
    expect(plan.classification.type).toBe("marketing-site");
    expect(plan.profile.locales).toEqual(["pl"]);
    expect(depIds(plan)).toContain("booking-provider");
    expect(depIds(plan)).not.toContain("auth-provider");
    expectConsistentPlan(plan);
  });
});

describe("English feature normalization (regressions)", () => {
  it.each<[string, Capability[]]>([
    ["Waitlist signup form", ["newsletter"]],
    ["Early access sign-up", ["newsletter"]],
    ["Event registration form", ["contact-form"]],
    ["Customer account area", ["user-accounts"]],
    ["Member login", ["user-accounts"]],
    ["Membership portal", ["user-accounts"]],
  ])("maps %s", (feature, expected) => {
    expect(capsOf(buildPlan(brief([feature])), feature)).toEqual(expected);
  });

  it.each(["Accounting services overview", "Meet our team members"])(
    "does not read %s as user accounts",
    (feature) => {
      const plan = buildPlan(brief([feature, "Contact form"]));
      expect(plan.profile.capabilities).not.toContain("user-accounts");
      expect(plan.classification.type).toBe("marketing-site");
    },
  );
});

describe("cross-module consistency", () => {
  it("the privacy gap and the legal-documents dependency follow the same personal-data capabilities", () => {
    expect(PERSONAL_DATA_CAPABILITIES).toEqual(expect.arrayContaining(["payments", "live-chat"]));
    for (const feature of ["Contact form", "Online payments", "Live chat", "Newsletter signup", "Photo gallery", "Location map"]) {
      const plan = buildPlan(brief([feature]));
      const personal = plan.profile.capabilities.some((capability) => PERSONAL_DATA_CAPABILITIES.includes(capability));
      expect(personal, feature).toBe(!["Photo gallery", "Location map"].includes(feature));
      expect(gapIds(plan).includes("privacy-compliance"), feature).toBe(personal);
      expect(depIds(plan).includes("legal-documents"), feature).toBe(personal);
    }
  });

  it("an explicit e-commerce type always plans commerce work and asks for the payment provider", () => {
    const plan = buildPlan(brief(["Product pages"], { project: { name: "Shop", purpose: "Coffee", type: "e-commerce" } }));
    expect(plan.profile.capabilities).toEqual(expect.arrayContaining(["e-commerce", "payments"]));
    expect(workflowIds(plan)).toContain("commerce-integration");
    expect(plan.readiness).toBe("blocked");
    expectConsistentPlan(plan);
  });

  it("a payment provider named in a payment feature settles the provider decision", () => {
    const plan = buildPlan(brief(["Online shop", "Card payments via Stripe"]));
    expect(plan.readiness).not.toBe("blocked");
    expect(plan.dependencies.find((dep) => dep.id === "payment-provider-account")?.reason).toContain("Stripe");
  });

  it("a payment method (BLIK) alone does not settle the provider decision", () => {
    const plan = buildPlan(brief(["Sklep internetowy", "Płatności BLIK"], { constraints: { mustUse: ["BLIK"] } }));
    expect(plan.readiness).toBe("blocked");
  });

  it("a booking provider named in a booking feature removes the booking-provider gap", () => {
    const plan = buildPlan(brief(["Online booking via Booksy"]));
    expect(gapIds(plan)).not.toContain("booking-provider");
    expect(plan.dependencies.find((dep) => dep.id === "booking-provider")?.reason).toContain("Booksy");
  });

  it("live chat brings a chat provider account", () => {
    const plan = buildPlan(brief(["Live chat"]));
    const chat = plan.dependencies.find((dep) => dep.id === "live-chat-provider");
    expect(chat).toMatchObject({ requiresUser: true, neededBy: "forms-and-integrations", policyRef: "NEXORA-OP-1 §4.1" });
  });

  it("omits the DPA document when no personal data is processed", () => {
    const withoutData = buildPlan(brief(["Photo gallery"]));
    expect(docIds(withoutData)).not.toContain("data-processing-agreement");
    expect(docIds(withoutData)).toContain("service-agreement");
    expect(docIds(buildPlan(brief(["Contact form"])))).toContain("data-processing-agreement");
  });

  it("raises the privacy gap for UK and Swiss audiences but not for the US", () => {
    const regions = (list: string[]): ProjectBrief => brief(["Contact form"], { audience: { primary: "x", regions: list } });
    expect(gapIds(buildPlan(regions(["United Kingdom"])))).toContain("privacy-compliance");
    expect(gapIds(buildPlan(regions(["Switzerland"])))).toContain("privacy-compliance");
    expect(gapIds(buildPlan(regions(["United States"])))).not.toContain("privacy-compliance");
  });

  it("uses dynamic-hosting wording only for projects with a server runtime", () => {
    const hosting = (plan: ProjectPlan): string => plan.gaps.find((gap) => gap.id === "hosting")?.assumption ?? "";
    expect(hosting(buildPlan(brief(["Contact form"])))).toMatch(/static hosting/);
    expect(hosting(buildPlan(brief(["Member login"])))).toMatch(/serverless/);
  });

  it("plan gaps are exactly the gap analysis of the plan's own profile", () => {
    const input = brief(["Contact form", "Agenda"]);
    const plan = buildPlan(input);
    const { profile, features } = plan;
    expect(sortGaps([...analyzeGaps(input, profile, plan.classification, features), ...sitePageGaps(plan.site, profile, features)])).toEqual(plan.gaps);
  });
});

describe("capability × project-type matrix", () => {
  const cases: Array<[ProjectType, Capability]> = PROJECT_TYPES.flatMap((type) =>
    CAPABILITIES.map((capability): [ProjectType, Capability] => [type, capability]),
  );
  const FEATURE_FOR: Record<Capability, string> = {
    "contact-form": "Contact form",
    "e-commerce": "Online shop",
    payments: "Online payments",
    blog: "Blog",
    cms: "Editable content (CMS)",
    booking: "Appointment booking",
    newsletter: "Newsletter",
    multilingual: "Multilingual site",
    "user-accounts": "Member login",
    search: "Site search",
    analytics: "Analytics",
    gallery: "Photo gallery",
    maps: "Google Maps",
    "live-chat": "Live chat",
    "file-downloads": "Downloads",
  };

  it.each(cases)("type %s with %s yields a consistent plan", (type, capability) => {
    const existing = type === "modernization" ? { business: { name: "X", existingWebsite: "https://x.example" } } : {};
    const plan = buildPlan(
      brief([FEATURE_FOR[capability]], { project: { name: "T", purpose: "Website", type }, ...existing }),
    );
    expect(plan.profile.capabilities).toContain(capability);
    expectConsistentPlan(plan);
  });
});

describe("privacy assumptions for health data", () => {
  it("clinic-modernization flags special-category health data", () => {
    const plan = buildPlan(example("clinic-modernization.yaml"));
    expect(plan.gaps.find((gap) => gap.id === "privacy-compliance")?.assumption).toMatch(/Art\. 9/);
  });

  it("detects Polish healthcare wording but not a bakery", () => {
    const dental = buildPlan(
      brief(["Rejestracja wizyt online"], {
        project: { name: "G", purpose: "Strona gabinetu stomatologicznego" },
        audience: { primary: "Pacjenci", regions: ["Polska"] },
      }),
    );
    expect(dental.gaps.find((gap) => gap.id === "privacy-compliance")?.assumption).toMatch(/Art\. 9/);
    const bakery = buildPlan(example("pl-bakery-website.yaml"));
    expect(bakery.gaps.find((gap) => gap.id === "privacy-compliance")?.assumption).not.toMatch(/Art\. 9/);
  });
});
