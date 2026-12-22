import { describe, expect, it } from "vitest";
import { normalizeFeatures } from "../src/analysis/features.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import type { Capability, ProjectProfile, ProjectType } from "../src/types.js";
import { DEFAULT_TESTING, selectStack } from "../src/stack/select.js";
import {
  DEPENDENCY_WORKFLOW_ORDER,
  detectDependencies,
  orderByPlannedWorkflows,
} from "../src/dependencies/detect.js";

function brief(overrides: Partial<ProjectBrief> = {}): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Test site" },
    goals: { primaryOutcome: "Leads" },
    audience: { primary: "Local customers" },
    features: ["contact form"],
    assets: { logo: true },
    ...overrides,
  };
}

function profile(
  type: ProjectType,
  capabilities: Capability[] = [],
  overrides: Partial<ProjectProfile> = {},
): ProjectProfile {
  return {
    type,
    capabilities,
    hasExistingSite: false,
    hasCustomFeatures: false,
    locales: ["en"],
    budgetTier: "medium",
    contentReadiness: "ready",
    ...overrides,
  };
}

function deps(b: ProjectBrief, p: ProjectProfile) {
  return detectDependencies(b, p, selectStack(b, p), normalizeFeatures(b.features));
}

function ids(b: ProjectBrief, p: ProjectProfile): string[] {
  return deps(b, p).map((d) => d.id);
}

function dep(b: ProjectBrief, p: ProjectProfile, id: string) {
  const found = deps(b, p).find((d) => d.id === id);
  expect(found, `dependency ${id}`).toBeDefined();
  return found!;
}

describe("selectStack", () => {
  it.each(["landing-page", "marketing-site", "portfolio", "blog-content"] as const)(
    "uses Astro static stack for %s",
    (type) => {
      const s = selectStack(brief(), profile(type));
      expect(s.framework).toBe("Astro");
      expect(s.language).toBe("TypeScript");
      expect(s.styling).toBe("Tailwind CSS");
      expect(s.hosting).toMatch(/^Static hosting with free tier/);
      expect(s.data).toBeNull();
      expect(s.cms).toBeNull();
      expect(s.overridden).toBe(false);
      expect(s.testing).toEqual([...DEFAULT_TESTING]);
      expect(s.rationale.length).toBeGreaterThan(0);
      expect(s.alternatives.length).toBeGreaterThan(0);
    },
  );

  it("adds a Git-based CMS for content sites with cms or blog capability", () => {
    expect(selectStack(brief(), profile("marketing-site", ["cms"])).cms).toBe(
      "Git-based CMS (Decap CMS / Keystatic) — free",
    );
    expect(selectStack(brief(), profile("blog-content", ["blog"])).cms).toMatch(/Git-based CMS/);
  });

  it("always includes the full testing toolchain", () => {
    for (const type of ["e-commerce", "web-application", "modernization"] as const) {
      expect(selectStack(brief(), profile(type)).testing).toEqual([
        "Vitest",
        "Playwright (e2e + visual regression)",
        "axe-core (accessibility)",
        "Lighthouse CI (performance budgets)",
      ]);
    }
  });

  it("uses Next.js + commerce platform for e-commerce, phrased by budget", () => {
    const low = selectStack(brief(), profile("e-commerce", [], { budgetTier: "low" }));
    const medium = selectStack(brief(), profile("e-commerce", [], { budgetTier: "medium" }));
    const high = selectStack(brief(), profile("e-commerce", [], { budgetTier: "high" }));
    for (const s of [low, medium, high]) {
      expect(s.framework).toBe("Next.js (App Router)");
      expect(s.styling).toBe("Tailwind CSS");
      expect(s.hosting).toBe("Vercel / Netlify (serverless) or Node hosting for Medusa");
      expect(s.data).toMatch(/^Commerce platform: /);
      expect(s.data).toMatch(/Shopify Storefront API/);
      expect(s.data).toMatch(/Medusa/);
      expect(s.cms).toBeNull();
    }
    expect(low.data).toMatch(/managed hosted platform recommended to minimise ops/);
    expect(medium.data).toBe(
      "Commerce platform: Shopify Storefront API (managed) or Medusa (open-source, self-hosted)",
    );
    expect(high.data).toMatch(/headless architecture for flexibility/);
    expect(low.data).not.toBe(high.data);
  });

  it("adds a headless CMS for e-commerce only with cms/blog capability", () => {
    expect(selectStack(brief(), profile("e-commerce", ["blog"])).cms).toBe(
      "Headless CMS for editorial content (Sanity free tier / Payload, open-source)",
    );
  });

  it("uses Next.js + PostgreSQL/Drizzle for web applications and notes auth", () => {
    const s = selectStack(brief(), profile("web-application", ["user-accounts"]));
    expect(s.framework).toBe("Next.js (App Router)");
    expect(s.data).toBe("PostgreSQL (Supabase / Neon free tier) + Drizzle ORM");
    expect(s.hosting).toBe("Vercel / Netlify or container hosting");
    expect(s.rationale.join(" ")).toMatch(/Auth\.js or Supabase Auth/);
  });

  it("bases modernization on the marketing-site stack with audit rationale", () => {
    const s = selectStack(brief(), profile("modernization", [], { hasExistingSite: true }));
    expect(s.framework).toBe("Astro");
    expect(s.rationale).toContain(
      "Final stack confirmed after the audit workflow; content migration from existing site.",
    );
    expect(s.alternatives).toContain(
      "Keep existing platform and modernize theme if audit shows migration is not justified",
    );
  });

  it("bases modernization on the commerce or web-app stack when capabilities require it", () => {
    const shop = selectStack(brief(), profile("modernization", ["e-commerce", "user-accounts"]));
    expect(shop.framework).toBe("Next.js (App Router)");
    expect(shop.data).toMatch(/^Commerce platform/);
    expect(shop.rationale.join(" ")).toMatch(/audit workflow/);

    const app = selectStack(brief(), profile("modernization", ["user-accounts"]));
    expect(app.data).toBe("PostgreSQL (Supabase / Neon free tier) + Drizzle ORM");
    expect(app.alternatives.join(" ")).toMatch(/Keep existing platform/);
  });

  it("mentions i18n routing for multilingual projects, per framework", () => {
    const astro = selectStack(brief(), profile("marketing-site", ["multilingual"]));
    expect(astro.rationale.join(" ")).toMatch(/i18n routing with Astro i18n/);
    const next = selectStack(brief(), profile("web-application", ["multilingual"]));
    expect(next.rationale.join(" ")).toMatch(/i18n routing with next-intl/);
    const byLocales = selectStack(brief(), profile("landing-page", [], { locales: ["pl", "en"] }));
    expect(byLocales.rationale.join(" ")).toMatch(/i18n routing/);
    expect(selectStack(brief(), profile("landing-page")).rationale.join(" ")).not.toMatch(/i18n/);
  });

  it("honours constraints.preferredStack as an override", () => {
    const b = brief({ constraints: { preferredStack: "SvelteKit" } });
    const s = selectStack(b, profile("marketing-site", ["cms"]));
    expect(s.framework).toBe("SvelteKit");
    expect(s.overridden).toBe(true);
    expect(s.rationale.join(" ")).toMatch(/overridden by client preference/);
    expect(s.rationale.join(" ")).toMatch(/validated in the architecture workflow/);
    expect(s.alternatives[0]).toBe("Astro (rule-based recommendation)");
    // Other defaults are kept.
    expect(s.styling).toBe("Tailwind CSS");
    expect(s.cms).toMatch(/Git-based CMS/);
    expect(s.testing).toEqual([...DEFAULT_TESTING]);
  });

  it("honours constraints.hosting", () => {
    const b = brief({ constraints: { hosting: "Client's own VPS (OVH)" } });
    const s = selectStack(b, profile("e-commerce"));
    expect(s.hosting).toBe("Client's own VPS (OVH)");
    expect(s.overridden).toBe(false);
    expect(s.rationale.join(" ")).toMatch(/constraints\.hosting/);
  });

  it("is deterministic and does not share mutable state between calls", () => {
    const p = profile("modernization", ["multilingual", "cms"]);
    const a = selectStack(brief(), p);
    a.testing.push("mutated");
    a.rationale.push("mutated");
    const b = selectStack(brief(), p);
    expect(b.testing).toEqual([...DEFAULT_TESTING]);
    expect(b.rationale).not.toContain("mutated");
    expect(selectStack(brief(), p)).toEqual(b);
  });
});

describe("detectDependencies", () => {
  it("always includes domain, hosting and repository dependencies", () => {
    const b = brief();
    const p = profile("landing-page");
    expect(ids(b, p)).toEqual(["repository-access", "domain-and-dns", "hosting-account"]);

    const domain = dep(b, p, "domain-and-dns");
    expect(domain).toMatchObject({
      kind: "account",
      cost: "varies",
      requiresUser: true,
      policyRef: "NEXORA-OP-1 §4.1",
      neededBy: "deployment-preparation",
    });
    expect(dep(b, p, "hosting-account")).toMatchObject({
      kind: "account",
      cost: "freemium",
      requiresUser: true,
      policyRef: "NEXORA-OP-1 §4.1",
    });
    expect(dep(b, p, "repository-access")).toMatchObject({
      kind: "access",
      cost: "free",
      requiresUser: false,
      neededBy: "project-intake",
    });
  });

  it("reflects the stack hosting in the hosting-account reason", () => {
    const b = brief({ constraints: { hosting: "Netlify" } });
    expect(dep(b, profile("landing-page"), "hosting-account").reason).toMatch(/Netlify/);
  });

  it("contact-form -> form-email-delivery", () => {
    const d = dep(brief(), profile("landing-page", ["contact-form"]), "form-email-delivery");
    expect(d).toMatchObject({ kind: "account", cost: "freemium", requiresUser: true });
    expect(d.reason).toMatch(/Resend|Formspree/);
    expect(d.reason).toMatch(/verif/);
  });

  it("payments -> payment-provider-account", () => {
    expect(dep(brief(), profile("e-commerce", ["payments"]), "payment-provider-account")).toMatchObject({
      kind: "account",
      cost: "paid",
      requiresUser: true,
      policyRef: "NEXORA-OP-1 §4.1",
      neededBy: "commerce-integration",
    });
  });

  it("e-commerce -> commerce-platform-account with cost by budget", () => {
    const low = dep(brief(), profile("e-commerce", [], { budgetTier: "low" }), "commerce-platform-account");
    const high = dep(brief(), profile("e-commerce", [], { budgetTier: "high" }), "commerce-platform-account");
    expect(low).toMatchObject({ kind: "account", cost: "paid", neededBy: "commerce-integration" });
    expect(high.cost).toBe("freemium");
    // Capability on a non-commerce project type also triggers it.
    expect(ids(brief(), profile("marketing-site", ["e-commerce"]))).toContain("commerce-platform-account");
    expect(ids(brief(), profile("marketing-site"))).not.toContain("commerce-platform-account");
  });

  it("newsletter, booking -> freemium provider accounts", () => {
    const p = profile("marketing-site", ["newsletter", "booking"]);
    expect(dep(brief(), p, "newsletter-provider")).toMatchObject({ kind: "account", cost: "freemium" });
    expect(dep(brief(), p, "booking-provider")).toMatchObject({ kind: "account", cost: "freemium" });
  });

  it("user-accounts -> auth-provider + database", () => {
    const p = profile("web-application", ["user-accounts"]);
    expect(dep(brief(), p, "auth-provider")).toMatchObject({ kind: "account", cost: "freemium" });
    const db = dep(brief(), p, "database");
    expect(db).toMatchObject({ kind: "account", cost: "freemium" });
    expect(db.reason).toMatch(/PostgreSQL/);
  });

  it("analytics -> privacy-friendly analytics account noting consent", () => {
    const d = dep(brief(), profile("landing-page", ["analytics"]), "analytics-account");
    expect(d.kind).toBe("account");
    expect(["free", "freemium"]).toContain(d.cost);
    expect(d.reason).toMatch(/Plausible|Umami/);
    expect(d.reason).toMatch(/consent/);
  });

  it("maps -> maps-api-key credential with secrets policy", () => {
    expect(dep(brief(), profile("landing-page", ["maps"]), "maps-api-key")).toMatchObject({
      kind: "credential",
      cost: "freemium",
      requiresUser: true,
      policyRef: "NEXORA-OP-1 §6",
    });
  });

  it("cms -> cms-access, free for Git-based and freemium for headless CMS", () => {
    const git = dep(brief(), profile("marketing-site", ["cms"]), "cms-access");
    expect(git).toMatchObject({ kind: "account", cost: "free", requiresUser: false });
    const headless = dep(brief(), profile("e-commerce", ["cms"]), "cms-access");
    expect(headless).toMatchObject({ kind: "account", cost: "freemium", requiresUser: true });
    expect(ids(brief(), profile("marketing-site"))).not.toContain("cms-access");
  });

  it("existing site -> existing-site-access + existing-content-export", () => {
    const b = brief({ business: { existingWebsite: "https://old.example.com" } });
    const p = profile("modernization", [], { hasExistingSite: true });
    const access = dep(b, p, "existing-site-access");
    expect(access).toMatchObject({ kind: "access", cost: "free", requiresUser: true, neededBy: "site-audit" });
    expect(access.reason).toMatch(/old\.example\.com/);
    expect(dep(b, p, "existing-content-export").kind).toBe("content");
    expect(ids(brief(), profile("modernization"))).not.toContain("existing-site-access");
  });

  it.each(["partial", "none"] as const)("content readiness %s -> client-content", (readiness) => {
    expect(
      dep(brief(), profile("landing-page", [], { contentReadiness: readiness }), "client-content"),
    ).toMatchObject({ kind: "content", requiresUser: true, neededBy: "content-production" });
  });

  it("missing logo -> brand-assets decision", () => {
    for (const b of [brief({ assets: { logo: false } }), brief({ assets: undefined })]) {
      expect(dep(b, profile("landing-page"), "brand-assets")).toMatchObject({
        kind: "decision",
        requiresUser: true,
        neededBy: "design-system",
      });
    }
    expect(ids(brief(), profile("landing-page"))).not.toContain("brand-assets");
  });

  it("personal-data capabilities -> legal-documents referencing Nexora documents", () => {
    for (const cap of ["contact-form", "newsletter", "user-accounts", "analytics", "booking"] as const) {
      const d = dep(brief(), profile("landing-page", [cap]), "legal-documents");
      expect(d).toMatchObject({
        kind: "decision",
        requiresUser: true,
        policyRef: "NEXORA-OP-1 §4.4",
        neededBy: "deployment-preparation",
      });
      expect(d.reason).toMatch(/privacy policy/i);
      expect(d.reason).toMatch(/DPA/);
      expect(d.reason).toMatch(/Nexora documents/);
      expect(d.reason).toMatch(/Microsoft 365/);
    }
    expect(ids(brief(), profile("portfolio", ["gallery", "maps"]))).not.toContain("legal-documents");
  });

  it("orders by workflow lifecycle then id, with no duplicates and valid neededBy", () => {
    const b = brief({ assets: { logo: false } });
    const p = profile(
      "modernization",
      [
        "contact-form",
        "e-commerce",
        "payments",
        "blog",
        "cms",
        "booking",
        "newsletter",
        "multilingual",
        "user-accounts",
        "analytics",
        "maps",
      ],
      { hasExistingSite: true, contentReadiness: "partial", budgetTier: "low" },
    );
    const result = deps(b, p);
    const resultIds = result.map((d) => d.id);
    expect(new Set(resultIds).size).toBe(resultIds.length);

    const order: readonly string[] = DEPENDENCY_WORKFLOW_ORDER;
    for (const d of result) expect(order).toContain(d.neededBy);
    for (let i = 1; i < result.length; i++) {
      const prev = result[i - 1]!;
      const cur = result[i]!;
      const delta = order.indexOf(prev.neededBy) - order.indexOf(cur.neededBy);
      expect(delta < 0 || (delta === 0 && prev.id < cur.id)).toBe(true);
    }
    expect(resultIds[0]).toBe("repository-access");
    expect(resultIds).toEqual([
      "repository-access",
      "existing-site-access",
      "brand-assets",
      "client-content",
      "existing-content-export",
      "auth-provider",
      "database",
      "cms-access",
      "commerce-platform-account",
      "payment-provider-account",
      "booking-provider",
      "form-email-delivery",
      "maps-api-key",
      "newsletter-provider",
      "analytics-account",
      "domain-and-dns",
      "hosting-account",
      "legal-documents",
    ]);
  });

  it("orderByPlannedWorkflows follows the plan, keeps ties stable, and puts unplanned workflows last (finding 026)", () => {
    const dep = (id: string, neededBy: string) =>
      ({ id, kind: "account", title: id, reason: id, cost: "free", requiresUser: false, neededBy }) as const;
    const deps = [
      dep("a", "project-intake"),
      dep("b", "cms-integration"),
      dep("c", "forms-and-integrations"),
      dep("d", "payments-integration"),
      dep("e", "no-such-workflow"),
      dep("f", "site-audit"),
      dep("g", "forms-and-integrations"),
    ];
    const plan = ["project-intake", "payments-integration", "forms-and-integrations", "cms-integration"].map((id) => ({ id }));
    expect(orderByPlannedWorkflows(deps, plan).map((d) => d.id)).toEqual(["a", "d", "c", "g", "b", "f", "e"]);
    expect(orderByPlannedWorkflows([], plan)).toEqual([]);
    expect(deps.map((d) => d.id)).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
  });

  it("is deterministic", () => {
    const p = profile("e-commerce", ["payments", "contact-form", "analytics"]);
    expect(deps(brief(), p)).toEqual(deps(brief(), p));
  });

  it("marks every user-only account with requiresUser", () => {
    const p = profile("web-application", ["user-accounts", "payments", "newsletter"]);
    for (const d of deps(brief(), p)) {
      if (d.policyRef === "NEXORA-OP-1 §4.1") expect(d.requiresUser).toBe(true);
    }
  });
});
