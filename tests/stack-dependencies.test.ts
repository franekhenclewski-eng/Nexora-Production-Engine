import { describe, expect, it } from "vitest";
import { normalizeFeatures } from "../src/analysis/features.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import type { Capability, ProjectProfile, ProjectType } from "../src/types.js";
import { DEFAULT_TESTING, selectStack } from "../src/stack/select.js";
import {
  DEPENDENCY_WORKFLOW_ORDER,
  detectDependencies,
  orderByPlannedWorkflows,
} from "../src/dependencies/detect.js";
import { worked } from "./worked.js";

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
    access: "public",
    indexing: "allowed",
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
      ({ id, kind: "account", title: id, reason: id, cost: "free", requiresUser: false, neededBy, providerId: null }) as const;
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

describe("NX-AUD-092: the services the brief names appear in the dependencies", () => {
  const planned = (features: string[], constraints: ProjectBrief["constraints"] = {}) =>
    buildPlan(brief({ features, constraints }));
  const reason = (id: string, features: string[], constraints: ProjectBrief["constraints"] = {}): string =>
    planned(features, constraints).dependencies.find((entry) => entry.id === id)?.reason ?? "";
  const access = (features: string[]) =>
    planned(features).dependencies.filter((entry) => entry.id.startsWith("external-system-"));

  it.each([
    ["newsletter-provider", "Newsletter via Mailchimp", /Buttondown/],
    ["newsletter-provider", "Newsletter przez MailerLite", /Buttondown/],
    ["newsletter-provider", "Newsletter w GetResponse", /Buttondown/],
    ["live-chat-provider", "Live chat with Intercom", /Tawk\.to/],
    ["live-chat-provider", "Czat na żywo przez Tidio", /Tawk\.to/],
    ["live-chat-provider", "Czat Crisp", /Tawk\.to/],
    ["analytics-account", "Google Analytics 4", /Plausible/],
    ["analytics-account", "Analityka w Matomo", /Plausible/],
    ["form-email-delivery", "Contact form that sends leads to HubSpot", /Formspree/],
    ["form-email-delivery", "Formularz kontaktowy z wysyłką do Pipedrive", /Formspree/],
    // "Without" refuses its own thing, not the service named after it.
    ["analytics-account", "Analytics without cookies using Plausible", /e\.g\. Plausible/],
    ["live-chat-provider", "Live chat without a bot via Tidio", /Tawk\.to/],
    ["form-email-delivery", "Contact form without captcha via Formspree", /e\.g\. Formspree/],
    ["newsletter-provider", "Newsletter bez spamu przez MailerLite", /Buttondown/],
  ])("%s names the service of %j instead of suggestions", (id, feature, suggestions) => {
    expect(reason(id, [feature])).toContain(`named in the brief (${feature})`);
    expect(reason(id, [feature])).not.toMatch(suggestions);
  });

  it("analytics keep the consent sentence, and the title no longer claims a privacy-friendly tool", () => {
    const entry = planned(["Google Analytics 4"]).dependencies.find((dep) => dep.id === "analytics-account");
    expect(entry?.reason).toMatch(/cookie-based analytics requires a consent banner/);
    expect(entry?.title).toBe("Analytics account");
  });

  it("a service required in constraints.mustUse is named too", () => {
    expect(reason("newsletter-provider", ["Newsletter"], { mustUse: ["Mailchimp"] })).toContain("(Mailchimp)");
    // A suite may be meant for the form, the chat or the CRM: it is not presented as one of them.
    expect(reason("newsletter-provider", ["Newsletter"], { mustUse: ["HubSpot"] })).toMatch(/Buttondown/);
    expect(reason("newsletter-provider", ["Newsletter", "Contact form"], { mustUse: ["SendGrid"] })).toMatch(/Buttondown/);
    expect(reason("form-email-delivery", ["Newsletter", "Contact form"], { mustUse: ["SendGrid"] })).toContain("(SendGrid)");
  });

  it("a service named in a feature of its own is not contradicted by suggestions", () => {
    for (const own of ["Integracja z Mailchimp", "Mailchimp", "Mailchimp integration"])
      expect(reason("newsletter-provider", ["Newsletter", own]), own).toContain(`(${own})`);
    for (const other of ["Mailchimp training calculator", "Integracja z BaseLinker"])
      expect(reason("newsletter-provider", ["Newsletter", other]), other).toMatch(/Buttondown/);
  });

  it.each([
    ["newsletter-provider", "Newsletter", /Buttondown/],
    ["newsletter-provider", "Newsletter, no Mailchimp", /Buttondown/],
    ["newsletter-provider", "Newsletter instead of Mailchimp", /Buttondown/],
    ["newsletter-provider", "Newsletter (nie Mailchimp)", /Buttondown/],
    ["newsletter-provider", "Newsletter zamiast Mailchimpa", /Buttondown/],
    ["newsletter-provider", "Newsletter, moving away from MailerLite", /Buttondown/],
    ["newsletter-provider", "Newsletter; Mailchimp is no longer used", /Buttondown/],
    // The apostrophe a word processor writes, and the other contractions.
    ["newsletter-provider", "Newsletter, we don’t want Mailchimp", /Buttondown/],
    ["newsletter-provider", "Newsletter; Mailchimp isn't needed", /Buttondown/],
    ["newsletter-provider", "Newsletter, Mailchimp isn’t needed", /Buttondown/],
    ["newsletter-provider", "Newsletter, Mailchimp won't be used", /Buttondown/],
    ["live-chat-provider", "Live chat, don’t use Intercom", /Tawk\.to/],
    ["newsletter-provider", "Newsletter bez wysyłki przez Mailchimp", /Buttondown/],
    ["newsletter-provider", "Newsletter without sending via Mailchimp", /Buttondown/],
    ["newsletter-provider", "Newsletter without using Mailchimp", /Buttondown/],
    ["newsletter-provider", "Newsletter without going through Mailchimp", /Buttondown/],
    ["form-email-delivery", "Contact form without storing leads via HubSpot", /e\.g\. Resend/],
    ["form-email-delivery", "Formularz kontaktowy bez przekazywania danych przez HubSpot", /e\.g\. Resend/],
    ["live-chat-provider", "Live chat with crisp design", /Tawk\.to/],
    ["live-chat-provider", "Czat na żywo", /Tawk\.to/],
    ["analytics-account", "Privacy-friendly analytics without Google Analytics", /Plausible/],
    ["analytics-account", "Analityka odwiedzin bez Google Analytics", /Plausible/],
    ["form-email-delivery", "Contact form", /Formspree/],
    ["form-email-delivery", "Formularz kontaktowy dla klientów", /Formspree/],
  ])("%s keeps its suggestions for %j", (id, feature, suggestions) => {
    expect(reason(id, [feature])).toMatch(suggestions);
  });

  it.each([
    "Newsletter sign-up, moving from Mailchimp to MailerLite",
    "Newsletter (switching from Mailchimp to Brevo)",
    "Newsletter, moving away from Mailchimp to Brevo",
    "Newsletter, replacing Mailchimp with Brevo",
    "Newsletter, leaving Mailchimp for Brevo",
    "Newsletter, odchodzimy od Mailchimp na rzecz Brevo",
    "Newsletter, rezygnujemy z Mailchimp na rzecz Brevo",
    "Newsletter, migration from Mailchimp to Brevo",
    "Newsletter, migracja z Mailchimp do Brevo",
    "Newsletter, przenosimy się z Mailchimpa do Brevo",
  ])("engine-6: %j names the provider the client moves to", (feature) => {
    expect(reason("newsletter-provider", [feature])).toContain(`named in the brief (${feature})`);
  });

  it.each([
    "Newsletter, moving away from Mailchimp",
    "Newsletter, no need to use Mailchimp",
    "Newsletter, not switching from Buttondown to Mailchimp",
    "Newsletter, moving from Mailchimp to a cheaper tool",
    "Newsletter, replaces Mailchimp",
    "Newsletter, odchodzimy od Mailchimp do końca roku",
    "Newsletter (migration from Mailchimp)",
    "Newsletter, migracja z Mailchimp",
    "Newsletter, przenosimy się z Mailchimpa",
  ])("engine-6: %j names no provider to use", (feature) => {
    expect(reason("newsletter-provider", [feature])).toMatch(/Buttondown/);
  });

  it.each(["Klaviyo", "GetResponse", "FreshMail", "SendGrid", "Tidio", "Matomo", "Google Tag Manager", "WhatsApp"])(
    "contract-2: %s in constraints.mustUse is a known service, not a payment or booking provider",
    (name) => {
      const shop = planned(["Online shop", "Newsletter"], { mustUse: [name] });
      const payment = shop.gaps.find((gap) => gap.id === "payment-provider");
      expect(payment?.severity).toBe("blocking");
      expect(payment?.question).not.toContain(name);
      expect(shop.readiness).toBe("blocked");
      const booking = planned(["Online booking"], { mustUse: [name] }).gaps.find((gap) => gap.id === "booking-provider");
      expect(booking?.question).toBeTruthy();
      expect(booking?.question).not.toContain(name);
    },
  );

  it.each(["Acme Pay", "WhatsApp Pay", "Klaviyo Checkout"])(
    "contract-2: %s stays a candidate for the payment provider",
    (name) => {
      const plan = planned(["Online shop"], { mustUse: [name] });
      expect(plan.gaps.find((gap) => gap.id === "payment-provider")).toMatchObject({ severity: "important" });
      expect(plan.gaps.find((gap) => gap.id === "payment-provider")?.question).toContain(name);
    },
  );

  it.each([
    "Integracja z BaseLinker",
    "Integracja BaseLinker",
    "BaseLinker integration",
    "Integration with Salesforce",
    "Synchronizacja stanów z systemem ERP",
    "Quote calculator integrated with our CRM",
    "Podgląd salda czynszu z systemu księgowego",
    "Paczkomaty InPost",
    "Faktury z Fakturowni",
    "Konfigurator zsynchronizowany z Subiektem",
    "Order tracking from our ERP",
    "Quote calculator that sends leads to HubSpot",
    "Integracja Allegro",
    "Slack integration",
    "Orders exported to our ERP",
    "Zamówienia trafiają do naszego ERP",
    "Eksport zamówień do systemu ERP",
    "Połączenie z systemem CRM",
  ])("%j needs access to the system, before its own workflow", (feature) => {
    const plan = planned([feature]);
    const [entry, ...others] = plan.dependencies.filter((dep) => dep.id.startsWith("external-system-"));
    expect(others).toEqual([]);
    expect(entry).toMatchObject({ kind: "access", requiresUser: true, policyRef: "NEXORA-OP-1 §6" });
    expect(entry?.reason).toContain(feature);
    expect(plan.workflows.find((wf) => wf.id === entry?.neededBy)?.name).toBe(`Custom feature: ${feature}`);
  });

  it.each([
    "AI-generated training plans",
    "AI integration",
    "Quiz o integracji społecznej",
    "Integracja z naturą, plan warsztatów w aplikacji",
    "Integration with the local community, interactive guide",
    "Interactive calculator integrated with the shop",
    "Kalkulator zintegrowany z koszykiem",
    "Price calculator without CRM integration",
    "Konfigurator mebli, bez integracji z ERP",
    "Heat pump calculator for homes integrated with a solar system",
    "Kalkulator pompy zintegrowanej z magazynem energii",
    "Loyalty points",
    "Konfigurator mebli 3D",
    "Quiz: which CRM fits your company?",
    "Integrations page",
    "Salesforce training quiz",
    "Test wiedzy z HubSpot",
    "Quiz about migration from Salesforce",
    "Kalkulator kosztów migracji do HubSpot",
    "Kalkulator oszczędności po migracji do systemu ERP",
    "ERP implementation cost calculator",
    "Sales quiz with our ERP experts",
    "Kalkulator oszczędności z naszym systemem ERP",
    "Interactive wizard to choose our CRM package",
    "Program integracji z Ukraińcami, aplikacja",
    "Interactive timeline of European integration with Poland",
    "Integracja sensoryczna z Anną Nowak, quiz",
    "Sensory integration quiz",
    "Kalkulator wysyłki kurierskiej",
    "SaaS integration dashboard",
    "Fully Integrated Calculator",
    "Wyjazdy integracyjne - konfigurator",
    "Integracja z mediami społecznościowymi",
    "Product configurator",
    "Contact form",
  ])("%j needs no such access", (feature) => {
    expect(access([feature])).toEqual([]);
  });

  it.each([
    ["Sklep internetowy zintegrowany z BaseLinkerem", "commerce-integration"],
    ["Online shop integrated with our ERP", "commerce-integration"],
    ["Online shop synced with SAP", "commerce-integration"],
    ["Sklep internetowy, integracja z Subiektem", "commerce-integration"],
    ["Online shop with customer accounts, integrated with our ERP", "commerce-integration"],
    ["Online shop integrated with Stripe and BaseLinker", "commerce-integration"],
    ["Online shop integrated with Stripe and SAP", "commerce-integration"],
    ["Contact form integrated with our CRM", "forms-and-integrations"],
    ["Rezerwacja online zintegrowana z naszym CRM", "forms-and-integrations"],
    ["Online donations integrated with our accounting system", "payments-integration"],
    ["Customer accounts synced with our CRM", "core-development"],
  ])("the capability-backed %j needs access to the system, for %s", (feature, neededBy) => {
    const plan = planned([feature]);
    expect(plan.features[0]?.custom).toBe(false);
    const [entry, ...others] = plan.dependencies.filter((dep) => dep.id.startsWith("external-system-"));
    expect(others).toEqual([]);
    expect(entry).toMatchObject({ kind: "access", requiresUser: true, policyRef: "NEXORA-OP-1 §6", neededBy });
    expect(entry?.reason).toContain(feature);
    expect(plan.workflows.map((wf) => wf.id)).toContain(neededBy);
  });

  it.each([
    "Online shop",
    "Online shop without ERP integration",
    "Sklep internetowy, bez integracji z BaseLinkerem",
    "Online shop with ERP books",
    "Online shop integrated with our blog",
    "Blog with CMS integration",
    // Another dependency or the stack already covers the service.
    "Contact form that sends leads to HubSpot",
    "Newsletter integrated with Mailchimp",
    "Newsletter zintegrowany z Mailchimpem",
    "Live chat integrated with Intercom",
    "Google Analytics integration",
    "Online shop integrated with Stripe",
    "Online payments integration with PayU",
    "Stripe API integration for online payments",
    "Płatności online zintegrowane z BLIK",
    "Online booking integrated with Booksy",
    "Online booking integrated with Google Calendar",
    "Rezerwacja online zintegrowana z systemem rezerwacji",
    "Google Maps API integration",
    "Online shop integrated with Shopify",
    "Blog integrated with WordPress",
    "Login integrated with Google",
  ])("the capability-backed %j needs no further access", (feature) => {
    const plan = planned([feature]);
    expect(plan.features[0]?.capabilities).not.toEqual([]);
    expect(access([feature])).toEqual([]);
  });

  it.each([
    "Online booking synced with January and February schedule",
    "Online booking synchronised with our March calendar",
    "Online booking synced with Monday to Friday opening hours",
    "Online booking synced with Monday morning",
    "Online shop synced with Christmas campaign",
    "Online shop with integration to Black Friday campaign",
    "Online shop integrated with Germany and Austria delivery",
    "Sklep internetowy zintegrowany z Niemcami i Czechami",
    "Contact form integrated with the Contact page",
    "Newsletter integrated with our Shop",
    "Newsletter zintegrowany ze Sklepem",
    "Online shop integrated with Customer Accounts",
    "Online shop integrated with Social Media",
    "Online booking integrated with Calendar",
    "Contact form with CAPTCHA integration",
    "Newsletter integration with RODO consent",
    "Contact form integrated with SMTP",
    "Blog with RSS integration",
    "Online shop with FAQ integration",
    "Online payments integrated with Visa and Mastercard",
    "Mapa dojazdu zintegrowana z Google",
    "Rezerwacje online zintegrowane z kalendarzem Google",
    "Newsletter zintegrowany z Kalendarzem wydarzeń",
    "Online shop integrated with United Kingdom delivery",
    "Sklep internetowy zintegrowany z Wielką Brytanią",
  ])("review: the ordinary words of %j are no system to give access to", (feature) => {
    expect(planned([feature]).features[0]?.capabilities).not.toEqual([]);
    expect(access([feature])).toEqual([]);
  });

  it.each([
    "Contact form integrated with Customer.io",
    "Contact form integrated with Monday.com",
    "Contact form integrated with Monday",
    "Online shop integrated with Ceneo",
    "Online shop integrated with Allegro",
    "Online shop integrated with Google Sheets",
    "Gallery integrated with Instagram",
    "Online shop synced with SAP to Germany",
    "Online shop integrated with Media Expert",
    "Online payments integrated with Swedbank",
    "Integracja z Kalendarzem Google",
    "Integracja z kalendarzem Google",
    "Formularz kontaktowy zintegrowany z Kalendarzem Google",
    "Sklep internetowy zintegrowany z kalendarzem Outlook",
    "Integracja ze Sklepem Allegro",
    "Integration with Swiss Post",
    "Online shop integrated with American Express",
  ])("review: %j still needs access", (feature) => {
    expect(access([feature])).toHaveLength(1);
  });

  it.each([
    "Price list synced with our ERP",
    "Cennik zsynchronizowany z naszym ERP",
    "Events calendar integrated with Google Calendar",
    "Cennik, integracja z Subiektem",
    "Product catalogue synced with SAP",
    "Katalog produktów zintegrowany z BaseLinkerem",
    "Prices from our ERP",
    "Oferta zsynchronizowana z naszym ERP",
    "Job offers synced with our CRM",
    "Reviews integrated with Google",
  ])("the standard page %j needs access to the system, for core-development", (feature) => {
    const plan = planned([feature]);
    expect(plan.features[0]?.standardPage).toBe(true);
    const entries = plan.dependencies.filter((dep) => dep.id.startsWith("external-system-"));
    expect(entries).toMatchObject([{ kind: "access", requiresUser: true, policyRef: "NEXORA-OP-1 §6", neededBy: "core-development" }]);
    expect(entries[0]?.reason).toContain(feature);
    expect(plan.workflows.map((wf) => wf.id)).toContain("core-development");
  });

  it.each([
    "Price list",
    "Price list, not synced with our ERP",
    "Cennik bez integracji z ERP",
    "About our products integrated with SAP",
    "O firmie: produkty zintegrowane z SAP",
    "Case studies: products integrated with Salesforce",
    "Regulamin integracji z Allegro",
    "Usługi: integracja z Allegro, wdrożenia CRM",
    "Oferta (integracje z ERP)",
    "Realizacje - integracja SAP z Allegro",
    "FAQ: how our products are synced with SAP",
    "Informacje o dostawie (InPost, kurier)",
    "Shipping information: InPost lockers",
    "Zwroty przez Paczkomaty",
    "Menu integrated with WordPress",
    "Harmonogram integracji z Ukraińcami",
  ])("the standard page %j needs no such access", (feature) => {
    expect(planned([feature]).features[0]?.standardPage).toBe(true);
    expect(access([feature])).toEqual([]);
  });

  it("a page is not asked twice about a service that another dependency names", () => {
    expect(access(["Newsletter via Mailchimp", "Events calendar integrated with Mailchimp"])).toEqual([]);
  });

  it("review: a service that another dependency of the plan names gets no second entry", () => {
    for (const [others, feature, id] of [
      [["Newsletter"], "Online shop integrated with Mailchimp", "newsletter-provider"],
      [["Newsletter via Klaviyo"], "Contact form integrated with Klaviyo", "newsletter-provider"],
      [["Contact form that sends leads to HubSpot"], "Online shop integrated with HubSpot", "form-email-delivery"],
      [["Online booking via Booksy"], "Contact form integrated with Booksy", "booking-provider"],
    ] as const) {
      expect(access([...others, feature]), feature).toEqual([]);
      expect(reason(id, [...others, feature]), feature).toContain("named in the brief");
    }
    // Alone, or next to a dependency that names another service, the system needs its access.
    expect(access(["Online shop integrated with Mailchimp"])).toHaveLength(1);
    expect(access(["Contact form", "Online shop integrated with HubSpot"])).toHaveLength(1);
    expect(access(["Google Analytics", "Online shop integrated with Google"])).toHaveLength(1);
    expect(access(["Newsletter via Klaviyo", "Online shop integrated with Klaviyo and SAP"])).toHaveLength(1);
  });

  it("review: a move between systems is still no exchange of data", () => {
    for (const feature of ["Guide to switching from Salesforce to HubSpot", "Kalkulator: odchodzimy od Salesforce do HubSpot"])
      expect(access([feature]), feature).toEqual([]);
  });

  it("features that share the start of their name keep an entry each", () => {
    const start = "Online shop with a large product catalogue";
    const entries = access([`${start} integrated with our ERP`, `${start} integrated with our CRM`, `${start} planner integrated with SAP`]);
    expect(entries).toHaveLength(3);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(3);
  });

  it("each feature has an entry of its own, and the dependencies follow the plan's workflow order", () => {
    const plan = planned(["Integracja z BaseLinker", "Paczkomaty InPost", "Contact form"]);
    expect(plan.dependencies.filter((dep) => dep.id.startsWith("external-system-")).map((dep) => dep.id)).toEqual([
      "external-system-integracja-z-baselinker",
      "external-system-paczkomaty-inpost",
    ]);
    const positions = plan.dependencies.map((dep) => plan.workflows.findIndex((wf) => wf.id === dep.neededBy));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe("sweep: systems and services the features name", () => {
  const planned = (features: string[]) => buildPlan(brief({ features }));
  const access = (feature: string): string[] =>
    planned([feature]).dependencies.map((entry) => entry.id).filter((id) => id.startsWith("external-system-"));

  it.each([
    "Sklep internetowy połączony z Allegro",
    "Sklep internetowy połączony z naszym ERP",
    "Online shop connected to Subiekt",
    "Online shop connected with SAP",
    "Contact form connected to Slack",
    "Connection to SAP",
    "Contact Form Integrated with EmailLabs",
    "Online shop integrated with Order.co",
    "Price list connected to Booking Factory",
  ])("%j needs access to one system", (feature) => {
    expect(access(feature)).toHaveLength(1);
  });

  it.each([
    "Online shop, we don’t need ERP integration",
    "Quote calculator, doesn't need CRM integration",
    "Contact Form Integrated with Email",
    "Online Shop Integrated with Payment Gateway",
    "Newsletter Integration with Website",
    "Online Shop Synced with Stock",
    "Customer Accounts Integrated with Orders",
    "Blog Integrated with Comments",
    "Sklep zintegrowany z Płatnościami online",
    "Mapa połączeń z Berlinem",
    "Kalkulator połączeń kolejowych z Krakowem",
    "Connection to Berlin timetable quiz",
    // Parts of the site itself, and people.
    "Calendar connected to booking",
    "Gallery connected to the booking form",
    "Online payments connected to the booking calendar",
    "Online Shop Connected to Accounts",
    "Contact Form Connected to Inbox",
    "Stay connected with Facebook and Instagram links",
    "Połącz się z Anną, quiz",
    "HubSpot",
  ])("%j needs no access to a system", (feature) => {
    expect(access(feature)).toEqual([]);
  });

  it.each(["Migration from WordPress with Mailchimp newsletter", "Migracja z WordPressa z newsletterem w Mailchimp"])(
    "%j names the newsletter service that stays",
    (feature) => {
      expect(planned([feature]).dependencies.find((entry) => entry.id === "newsletter-provider")?.reason).toContain(`(${feature})`);
    },
  );

  it.each(["Integration with Booksy", "Integracja z Booksy", "Booksy"])("%j next to the booking names its provider", (feature) => {
    const plan = planned(["Online booking", feature]);
    expect(plan.dependencies.find((entry) => entry.id === "booking-provider")?.reason).toContain(`(${feature})`);
    expect(plan.gaps.map((entry) => entry.id)).not.toContain("booking-provider");
  });

  it("the external system of a feature listed twice needs access once", () => {
    const twice = ["Warehouse tool synced with our ERP", "warehouse tool synced with our ERP", "Warehouse tool synced with our ERP."];
    expect(planned(twice).dependencies.filter((entry) => entry.id.startsWith("external-system-"))).toHaveLength(1);
  });

  it("a quiz about a provider does not name it", () => {
    expect(planned(["Online booking", "Booksy training quiz"]).gaps.map((entry) => entry.id)).toContain("booking-provider");
  });

  it("many features that name a service are planned in linear time", () => {
    const started = worked();
    planned(Array.from({ length: 200 }, (_, index) => `Newsletter ${index} via Mailchimp`));
    expect(worked() - started).toBeLessThan(3000);
  });
});
