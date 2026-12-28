/**
 * Regression tests for the plan-quality review findings (plans#0, #2–#7, #9–#12): briefs that used
 * to produce a wrong or self-contradictory plan, each with the counter-cases that must not regress.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { EXIT_ERROR, EXIT_OK, main, summarizeCondition } from "../src/cli.js";
import type { CliIo } from "../src/cli.js";
import { buildPlan } from "../src/plan/build.js";
import type { NormalizedFeature, ProjectPlan, ProjectProfile } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";
import { matchesCondition } from "../src/workflows/conditions.js";
import { planWorkflows } from "../src/workflows/planner.js";
import { WorkflowConditionSchema } from "../src/workflows/schema.js";

function brief(features: string[], overrides: Partial<ProjectBrief> = {}): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features,
    ...overrides,
  };
}

const gap = (plan: ProjectPlan, id: string) => plan.gaps.find((entry) => entry.id === id);
const gapIds = (plan: ProjectPlan): string[] => plan.gaps.map((entry) => entry.id);
const dep = (plan: ProjectPlan, id: string) => plan.dependencies.find((entry) => entry.id === id);
const workflowIds = (plan: ProjectPlan): string[] => plan.workflows.map((entry) => entry.id);
const workflow = (plan: ProjectPlan, id: string) => plan.workflows.find((entry) => entry.id === id);
const assumption = (plan: ProjectPlan, id: string): string =>
  plan.assumptions.find((entry) => entry.startsWith(`${id}:`)) ?? "";

describe("plans#0: hospitality is not healthcare", () => {
  const privacy = (industry: string, purpose = "Company website"): string =>
    assumption(
      buildPlan(brief(["Room booking", "Contact form"], { project: { name: "T", purpose }, business: { industry } })),
      "privacy-compliance",
    );

  it("a hotel (industry hospitality) gets no GDPR Art. 9 health-data note", () => {
    expect(privacy("hospitality")).toMatch(/GDPR/);
    expect(privacy("hospitality")).not.toMatch(/Art\. 9/);
    expect(privacy("Hospitality and tourism", "Hotel website with direct booking")).not.toMatch(/Art\. 9/);
  });

  it("hospitals, clinics and hospitalization still get the health-data note", () => {
    expect(privacy("hospital")).toMatch(/Art\. 9/);
    expect(privacy("private hospitals")).toMatch(/Art\. 9/);
    expect(privacy("services", "Aftercare after hospitalization")).toMatch(/Art\. 9/);
    expect(privacy("dental clinic")).toMatch(/Art\. 9/);
    expect(privacy("szpital")).toMatch(/Art\. 9/);
  });
});

describe("plans#2: constraints.mustUse platforms are applied to the stack", () => {
  it("mustUse WordPress sets the CMS, plans the CMS work and records the requirement", () => {
    const plan = buildPlan(
      brief(["Practice areas", "Contact form", "Legal insights blog"], {
        project: { name: "Law", purpose: "Modernize our outdated WordPress website" },
        business: { existingWebsite: "www.example.com" },
        constraints: { mustUse: ["WordPress"] },
      }),
    );
    expect(plan.stack.cms).toMatch(/^WordPress \(required by constraints\.mustUse/);
    expect(plan.stack.framework).toBe("Astro"); // never silently switched to a CMS name
    expect(plan.stack.rationale.join(" ")).toMatch(/WordPress is required by constraints\.mustUse/);
    expect(plan.assumptions.some((entry) => entry.startsWith("stack: WordPress"))).toBe(true);
    expect(plan.stack.alternatives[0]).toMatch(/Git-based CMS .*rule-based recommendation/);
    expect(dep(plan, "cms-access")?.reason).toMatch(/WordPress/);
  });

  it("a required CMS adds the cms capability and workflow even without a CMS feature", () => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse: ["WordPress"] } }));
    expect(plan.profile.capabilities).toContain("cms");
    expect(workflowIds(plan)).toContain("cms-integration");
    expect(dep(plan, "cms-access")?.neededBy).toBe("cms-integration");
  });

  it("a required framework replaces the rule-based one unless preferredStack names one", () => {
    const next = buildPlan(brief(["Blog"], { constraints: { mustUse: ["Next.js"] } }));
    expect(next.stack.framework).toBe("Next.js");
    // Part I P12 (finding 001): a required framework is an override from constraints.mustUse.
    expect(next.stack.overridden).toBe(true);
    expect(next.stack.frameworkSource).toBe("mustUse");
    expect(next.assumptions.some((entry) => /^stack: Next\.js is required/.test(entry))).toBe(true);
    const preferred = buildPlan(brief(["Blog"], { constraints: { mustUse: ["Next.js"], preferredStack: "SvelteKit" } }));
    expect(preferred.stack.framework).toBe("SvelteKit");
    expect(preferred.stack.constraintNotes).toEqual([]);
  });

  it("a required commerce platform replaces the rule-based one in a shop", () => {
    const plan = buildPlan(brief(["Online shop"], { constraints: { mustUse: ["WooCommerce", "PayU"] } }));
    expect(plan.stack.data).toBe("Commerce platform: WooCommerce (required by constraints.mustUse)");
    expect(dep(plan, "commerce-platform-account")?.reason).toMatch(/^WooCommerce account/);
  });

  it("a hosted site builder is recorded without switching the framework", () => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse: ["Wix"] } }));
    expect(plan.stack.cms).toMatch(/^Wix \(hosted site builder/);
    expect(plan.stack.framework).toBe("Astro");
    expect(plan.stack.constraintNotes.join(" ")).toMatch(/decided in the architecture workflow/);
  });

  it("must not regress: no or unrelated mustUse entries leave the rule-based stack alone", () => {
    for (const mustUse of [undefined, ["Mailchimp"], ["Przelewy24"]]) {
      const plan = buildPlan(brief(["Blog"], mustUse ? { constraints: { mustUse } } : {}));
      expect(plan.stack.cms).toBe("Git-based CMS (Decap CMS / Keystatic) — free");
      expect(plan.stack.framework).toBe("Astro");
      expect(plan.stack.constraintNotes).toEqual([]);
    }
    const astro = buildPlan(brief(["Blog"], { constraints: { mustUse: ["Astro"] } }));
    expect(astro.stack.constraintNotes).toEqual([]);
  });
});

describe("plans#3: a payment or booking provider in mustUse is never dropped", () => {
  it("mustUse Stripe without a payment feature plans payments and asks about their scope", () => {
    const plan = buildPlan(
      brief(["Pricing page with three plans", "Blog"], {
        project: { name: "Taskly", purpose: "Marketing website for a SaaS" },
        constraints: { mustUse: ["Stripe"] },
      }),
    );
    expect(plan.profile.capabilities).toContain("payments");
    expect(dep(plan, "payment-provider-account")?.reason).toContain("Stripe");
    expect(workflowIds(plan)).toContain("payments-integration");
    expect(gap(plan, "payments-scope")).toMatchObject({ severity: "important", field: "constraints.mustUse" });
    expect(gap(plan, "payments-scope")?.question).toContain('"Stripe"');
    expect(gapIds(plan)).not.toContain("payment-provider");
    expect(plan.readiness).toBe("ready-with-assumptions");
  });

  it("mustUse Calendly without a booking feature plans the booking integration", () => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse: ["Calendly"] } }));
    expect(plan.profile.capabilities).toContain("booking");
    expect(dep(plan, "booking-provider")?.reason).toContain("Calendly");
  });

  it("must not regress: payment features need no scope gap; methods, calendars and OTAs imply nothing", () => {
    const donations = buildPlan(brief(["Online donations"], { constraints: { mustUse: ["Stripe"] } }));
    expect(gapIds(donations)).not.toContain("payments-scope");
    const shop = buildPlan(brief(["Online shop"], { constraints: { mustUse: ["Stripe"] } }));
    expect(gapIds(shop)).not.toContain("payments-scope");
    const typed = buildPlan(
      brief(["Product pages"], { project: { name: "S", purpose: "Coffee", type: "e-commerce" }, constraints: { mustUse: ["Stripe"] } }),
    );
    expect(gapIds(typed)).not.toContain("payments-scope");
    for (const mustUse of [["BLIK"], ["Google Calendar"], ["Booking.com"], ["Payments via Acme Pay"]]) {
      const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse } }));
      expect(plan.profile.capabilities, mustUse[0]).toEqual(["contact-form"]);
    }
  });
});

describe("plans#4: a shop migrating away from a platform is not recommended that platform", () => {
  const migration = brief(["Sklep internetowy z 2000 produktów", "Płatności BLIK i kartą", "Konta klientów"], {
    project: { name: "Sklep", purpose: "Migracja naszego sklepu z Shopify na nową platformę, bo Shopify jest za drogi." },
    business: { existingWebsite: "ogrodnik.example.pl" },
    constraints: { budgetTier: "medium" },
  });

  it("drops Shopify from the stack, alternatives and account, and names it as the migration source", () => {
    const plan = buildPlan(migration);
    expect(plan.stack.data).toBe("Commerce platform: BigCommerce (managed, headless API) or Medusa (open-source, self-hosted)");
    expect(plan.stack.alternatives.join(" ")).not.toMatch(/Shopify/);
    expect(dep(plan, "commerce-platform-account")?.reason).not.toMatch(/Shopify/);
    expect(dep(plan, "commerce-platform-account")?.reason).toMatch(/BigCommerce/);
    expect(dep(plan, "existing-content-export")?.reason).toMatch(/current platform: Shopify/);
    expect(gap(plan, "product-catalog")?.assumption).toMatch(/existing store \(Shopify\)/);
    expect(plan.assumptions.some((entry) => /^stack: Shopify is the current platform/.test(entry))).toBe(true);
  });

  it("must not regress: new shops keep Shopify, and a platform required by mustUse is kept", () => {
    const fresh = buildPlan(brief(["Online shop"], { constraints: { budgetTier: "medium" } }));
    expect(fresh.stack.data).toBe("Commerce platform: Shopify Storefront API (managed) or Medusa (open-source, self-hosted)");
    expect(dep(fresh, "commerce-platform-account")?.reason).toMatch(/e\.g\. Shopify/);
    const keep = buildPlan({ ...migration, constraints: { budgetTier: "medium", mustUse: ["Shopify"] } });
    expect(keep.stack.data).toMatch(/Shopify \(required by constraints\.mustUse\)/);
    expect(keep.assumptions.join(" ")).not.toMatch(/current platform/);
  });
});

describe("plans#5: the database dependency names a database", () => {
  it("a shop with customer accounts does not call the commerce platform a database", () => {
    const plan = buildPlan(brief(["Online shop", "Customer accounts"]));
    expect(plan.stack.data).toMatch(/^Commerce platform:/);
    expect(dep(plan, "database")?.reason).not.toMatch(/Commerce platform/);
    expect(dep(plan, "database")?.reason).toMatch(/PostgreSQL/);
    expect(dep(plan, "auth-provider")?.reason).toMatch(/come with the commerce platform/);
  });

  it("must not regress: an application still names its own data layer", () => {
    const plan = buildPlan(brief(["Member portal"], { project: { name: "A", purpose: "App", type: "web-application" } }));
    expect(dep(plan, "database")?.reason).toBe("User data needs a database: PostgreSQL (Supabase / Neon free tier) + Drizzle ORM.");
    expect(dep(plan, "auth-provider")?.reason).toBe("User accounts need an auth provider (Auth.js with OAuth apps, or Supabase Auth).");
  });
});

describe("plans#6: workflow client documents follow the personal-data rule", () => {
  it("a gallery-only portfolio lists no DPA anywhere", () => {
    const plan = buildPlan(brief(["Photo gallery"]));
    expect(plan.workflows.flatMap((entry) => entry.clientDocuments)).not.toContain("data-processing-agreement");
    expect(workflow(plan, "project-intake")?.clientDocuments).toEqual([
      "client-brief-questionnaire",
      "commercial-offer",
      "service-agreement",
    ]);
  });

  it("must not regress: personal data keeps the DPA in the intake workflow and the table", () => {
    const plan = buildPlan(brief(["Contact form"]));
    expect(workflow(plan, "project-intake")?.clientDocuments).toContain("data-processing-agreement");
    expect(plan.clientDocuments.map((doc) => doc.id)).toContain("data-processing-agreement");
  });
});

describe("plans#7: payments without a shop get the payments workflow", () => {
  it("donations get payments-integration (checkout, webhooks, refunds), not the shop workflow", () => {
    const plan = buildPlan(brief(["Darowizny online", "Aktualności"]));
    expect(workflowIds(plan)).toContain("payments-integration");
    expect(workflowIds(plan)).not.toContain("commerce-integration");
    const steps = workflow(plan, "payments-integration")?.steps.join(" ") ?? "";
    expect(steps).toMatch(/webhooks/);
    expect(steps).toMatch(/[Rr]efund/);
    expect(steps).not.toMatch(/cart|shipping|product listing/);
    expect(dep(plan, "payment-provider-account")?.neededBy).toBe("payments-integration");
    expect(workflow(plan, "responsive-implementation")?.dependsOn).toContain("payments-integration");
  });

  it("booking with payment configures the payments workflow for deposits", () => {
    const plan = buildPlan(brief(["Room booking with deposit payment"]));
    expect(workflow(plan, "payments-integration")?.mode).toBe("configure");
    expect(workflow(plan, "payments-integration")?.notes.join(" ")).toMatch(/deposit/);
  });

  it("must not regress: a shop keeps the commerce workflow only", () => {
    const plan = buildPlan(brief(["Online shop"], { constraints: { mustUse: ["Stripe"] } }));
    expect(workflowIds(plan)).toContain("commerce-integration");
    expect(workflowIds(plan)).not.toContain("payments-integration");
    expect(dep(plan, "payment-provider-account")?.neededBy).toBe("commerce-integration");
  });

  it("the noneOfCapabilities condition is validated, evaluated and summarized", () => {
    expect(WorkflowConditionSchema.safeParse({ noneOfCapabilities: [] }).success).toBe(false);
    expect(WorkflowConditionSchema.safeParse({ noneOfCapabilities: ["nope"] }).success).toBe(false);
    const cond = { anyCapability: ["payments" as const], noneOfCapabilities: ["e-commerce" as const] };
    expect(WorkflowConditionSchema.parse(cond)).toEqual(cond);
    const profile = (capabilities: ProjectProfile["capabilities"]): ProjectProfile => ({
      type: "marketing-site",
      capabilities,
      hasExistingSite: false,
      hasCustomFeatures: false,
      locales: ["en"],
      budgetTier: "medium",
      contentReadiness: "ready",
      access: "public",
      indexing: "allowed",
    });
    expect(matchesCondition(cond, profile(["payments"]))).toBe(true);
    expect(matchesCondition(cond, profile(["e-commerce", "payments"]))).toBe(false);
    expect(summarizeCondition(cond)).toBe("any of [payments] and none of [e-commerce]");
  });
});

describe("plans#9: the deadline is checked against a planning date", () => {
  const withDeadline = (deadline: string) => brief(["Contact form"], { constraints: { deadline } });

  it("a past deadline and one closer than the minimum lead time get an important gap", () => {
    const past = gap(buildPlan(withDeadline("2020-01-01"), { today: "2026-12-20" }), "deadline-feasibility");
    expect(past).toMatchObject({ severity: "important", field: "constraints.deadline" });
    expect(past?.question).toMatch(/not after the planning date 2026-12-20/);
    const sameDay = gap(buildPlan(withDeadline("2026-12-20"), { today: "2026-12-20" }), "deadline-feasibility");
    expect(sameDay?.assumption).toMatch(/already passed/);
    const near = gap(buildPlan(withDeadline("2026-12-24"), { today: "2026-12-20" }), "deadline-feasibility");
    expect(near?.question).toMatch(/only 4 days after/);
    expect(near?.assumption).toMatch(/phased launch/);
  });

  it("must not regress: a distant deadline, no deadline or no planning date add no gap", () => {
    expect(gapIds(buildPlan(withDeadline("2027-01-17"), { today: "2026-12-20" }))).not.toContain("deadline-feasibility");
    expect(gapIds(buildPlan(brief(["Contact form"]), { today: "2026-12-20" }))).toContain("deadline");
    // Deterministic without a planning date: buildPlan never reads the clock.
    const plain = buildPlan(withDeadline("2020-01-01"));
    expect(gapIds(plain)).not.toContain("deadline-feasibility");
    expect(buildPlan(withDeadline("2020-01-01"))).toEqual(plain);
  });

  it("rejects an invalid planning date", () => {
    expect(() => buildPlan(withDeadline("2027-01-01"), { today: "2026-02-30" })).toThrow(/Invalid planning date/);
    expect(() => buildPlan(withDeadline("2027-01-01"), { today: "20.12.2026" })).toThrow(/Invalid planning date/);
  });

  it("the CLI passes the planning date (--today, or the current date)", async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "nexora-plans-"));
    try {
      const file = join(dir, "brief.json");
      writeFileSync(file, JSON.stringify(withDeadline("2020-01-01")));
      let out = "";
      let err = "";
      const io: CliIo = { stdout: (text) => void (out += text), stderr: (text) => void (err += text) };
      // Seven months before the deadline: --today is used instead of the clock, so no gap.
      expect(await main(["plan", file, "--format", "json", "--today", "2019-06-01"], io)).toBe(EXIT_OK);
      expect((JSON.parse(out) as ProjectPlan).gaps.map((entry) => entry.id)).not.toContain("deadline-feasibility");
      out = "";
      expect(await main(["plan", file, "--format", "json"], io)).toBe(EXIT_OK);
      expect((JSON.parse(out) as ProjectPlan).gaps.map((entry) => entry.id)).toContain("deadline-feasibility");
      expect(await main(["plan", file, "--today", "tomorrow"], io)).toBe(EXIT_ERROR);
      expect(err).toMatch(/Invalid planning date/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("plans#10: booking examples match what is booked", () => {
  const booking = (features: string[], overrides: Partial<ProjectBrief> = {}) => {
    const plan = buildPlan(brief(features, overrides));
    return { question: gap(plan, "booking-provider")?.question ?? "", reason: dep(plan, "booking-provider")?.reason ?? "" };
  };

  it("hotel rooms get hotel booking engines, restaurant tables get table reservation systems", () => {
    const hotel = booking(["Room booking engine with online payment"], { business: { industry: "hospitality" } });
    expect(hotel.question).toMatch(/Profitroom, Hotres, Cloudbeds/);
    expect(hotel.reason).toMatch(/Profitroom \/ Hotres \/ Cloudbeds/);
    expect(hotel.question + hotel.reason).not.toMatch(/Calendly/);
    expect(
      gap(buildPlan(brief(["Room booking engine"], { business: { industry: "hospitality" } })), "booking-provider")?.assumption,
    ).toBe("An external hotel booking engine with a channel manager is integrated; the provider is chosen during architecture.");
    const restaurant = booking(["Rezerwacja stolików online"]);
    expect(restaurant.question).toMatch(/TheFork, OpenTable/);
    expect(restaurant.reason).toMatch(/TheFork \/ OpenTable/);
    // The industry decides when the booking feature itself does not say what is booked.
    expect(booking(["Online reservations"], { business: { industry: "hotel" } }).question).toMatch(/Profitroom/);
  });

  it("must not regress: appointments (and escape or meeting rooms) keep appointment schedulers", () => {
    for (const feature of ["Physiotherapy appointment booking", "Escape room booking", "Meeting room booking"]) {
      const result = booking([feature]);
      expect(result.question, feature).toMatch(/^Do you already use a booking\/scheduling system \(e\.g\. Calendly, Booksy, Cal\.com\)\? Online booking is planned for /);
      expect(result.reason, feature).toBe(
        "Online booking needs a scheduling service (e.g. Cal.com / Calendly) connected to the client's calendar.",
      );
    }
  });
});

describe("plans#11: payments KPI", () => {
  it("a donation site measures completed payments/donations", () => {
    const plan = buildPlan(brief(["Online donations", "Contact form"]));
    expect(gap(plan, "kpis")?.assumption).toMatch(/completed online payments\/donations \(count and value\)/);
    expect(gap(plan, "kpis")?.assumption).toMatch(/contact-form leads/);
  });

  it("must not regress: a shop measures orders, a booking deposit site bookings, each only once", () => {
    const kpis = gap(buildPlan(brief(["Online shop"])), "kpis")?.assumption ?? "";
    expect(kpis).toMatch(/orders and checkout conversion rate/);
    expect(kpis).not.toMatch(/payments\/donations/);
    const deposits = gap(buildPlan(brief(["Room booking with deposit payment"])), "kpis")?.assumption ?? "";
    expect(deposits).toMatch(/completed bookings/);
    expect(deposits).not.toMatch(/payments\/donations/);
  });
});

describe("plans#12: generated workflows come right after core-development", () => {
  const catalog = loadCatalog();
  const feature = (source: string, custom = true): NormalizedFeature => ({
    source,
    capabilities: [],
    standardPage: false,
    custom,
  });
  const profile = (capabilities: ProjectProfile["capabilities"]): ProjectProfile => ({
    type: "marketing-site",
    capabilities,
    hasExistingSite: false,
    hasCustomFeatures: true,
    locales: ["en"],
    budgetTier: "medium",
    contentReadiness: "ready",
    access: "public",
    indexing: "allowed",
  });

  it("precede the cms and forms integrations that sort before core-development", () => {
    const order = planWorkflows(catalog, profile(["blog", "contact-form"]), [
      feature("Loyalty points"),
    ]).map((entry) => entry.id);
    const core = order.indexOf("core-development");
    expect(order[core + 1]).toBe("custom-feature-loyalty-points");
    for (const id of ["cms-integration", "forms-and-integrations"]) {
      expect(order.indexOf(id), id).toBeGreaterThan(core + 1);
    }
  });

  it("NX-AUD-094: but come right after the shop they may extend, before the forms", () => {
    const order = planWorkflows(catalog, profile(["blog", "e-commerce", "payments", "contact-form"]), [
      feature("Loyalty points"),
    ]).map((entry) => entry.id);
    const shop = order.indexOf("commerce-integration");
    expect(shop).toBeGreaterThan(order.indexOf("core-development"));
    expect(order.slice(shop, shop + 3)).toEqual(["commerce-integration", "custom-feature-loyalty-points", "forms-and-integrations"]);
  });

  it("must not regress: without core-development they follow the catalog workflows", () => {
    const only = catalog.filter((entry) => entry.id === "project-intake");
    expect(planWorkflows(only, profile([]), [feature("Widget")]).map((entry) => entry.id)).toEqual([
      "project-intake",
      "custom-feature-widget",
    ]);
  });
});

describe("review round 2 (r2#5): only Next.js wording requires Next.js", () => {
  it("a mustUse entry about next-day delivery keeps the rule-based framework", () => {
    const plan = buildPlan(brief(["Photo gallery"], { constraints: { mustUse: ["Courier with next-day delivery"] } }));
    expect(plan.stack.framework).toBe("Astro");
    expect(plan.stack.rationale.join(" ")).not.toMatch(/Next\.js is required/);
    expect(plan.assumptions.some((entry) => /^stack: Next\.js/.test(entry))).toBe(false);
  });

  it.each(["Next.js", "NextJS", "Next JS"])("must not regress: mustUse %s requires Next.js", (entry) => {
    expect(buildPlan(brief(["Blog"], { constraints: { mustUse: [entry] } })).stack.framework).toBe("Next.js");
  });
});

describe("review round 2 (r2#7): a hospitality industry does not turn restaurant tables into hotel rooms", () => {
  it("a restaurant in the hospitality industry gets table reservation examples", () => {
    const plan = buildPlan(
      brief(["Online reservations"], {
        project: { name: "R", purpose: "Restaurant website" },
        business: { industry: "Hospitality" },
      }),
    );
    expect(gap(plan, "booking-provider")?.question).toMatch(/TheFork, OpenTable/);
    expect(gap(plan, "booking-provider")?.question).not.toMatch(/Profitroom|channel manager/);
    expect(dep(plan, "booking-provider")?.reason).not.toMatch(/room inventory/);
  });

  it("must not regress: a hotel in the hospitality industry still gets hotel booking engines", () => {
    const plan = buildPlan(
      brief(["Online reservations"], {
        project: { name: "H", purpose: "Hotel website with direct booking" },
        business: { industry: "Hospitality" },
      }),
    );
    expect(gap(plan, "booking-provider")?.question).toMatch(/Profitroom/);
  });
});

describe("NX-AUD-088: an explicit modernization without a URL plans the audit it promises", () => {
  const planOf = (type: "modernization" | "marketing-site") =>
    buildPlan(brief(["Contact form"], { project: { name: "Test", purpose: "Present the company and win customers", type } }));

  it("the audit, the dependencies and the question for the address are in the plan", () => {
    const plan = planOf("modernization");
    const ids = workflowIds(plan);
    expect(plan.classification).toMatchObject({ type: "modernization", confidence: 1, hasExistingSite: true });
    expect(ids).toContain("site-audit");
    expect(ids.indexOf("site-audit")).toBeLessThan(ids.indexOf("architecture-and-stack"));
    expect(gapIds(plan)).toEqual(expect.arrayContaining(["existing-site-url", "existing-site-access"]));
    expect(plan.dependencies.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(["existing-site-access", "existing-content-export"]),
    );
  });

  it("another explicit type without a URL has no audit", () => {
    const plan = planOf("marketing-site");
    expect(plan.classification.hasExistingSite).toBe(false);
    expect(workflowIds(plan)).not.toContain("site-audit");
    expect(gapIds(plan)).not.toContain("existing-site-url");
  });
});

describe("a Polish purpose that names the rebuild of the site is a modernization", () => {
  const planOf = (purpose: string, notes?: string): ProjectPlan =>
    buildPlan(brief(["O nas", "Migracja treści"], { project: { name: "Test", purpose }, ...(notes === undefined ? {} : { notes }) }));

  it.each([
    "Przebudowa strony hotelu",
    "Przebudowa strony internetowej kancelarii",
    "Odświeżenie strony firmy",
    "Nowa wersja strony gabinetu",
    "Stworzenie nowej wersji strony",
    "Modernizacja serwisu",
    "Przebudowa serwisu autorskiego",
    "Przebudowa serwisu autohandel.pl",
    "Modernizacja serwisu autyzm.pl",
    "Modernizacja serwisu internetowego gminy",
    "Migracja strony na nowy system",
    "Redesign strony hotelu",
    "Kompleksowa przebudowa naszej strony www",
    "Odświeżenie i przebudowa strony fundacji",
    "Hotel Morski - przebudowa strony internetowej",
    "Chcemy odświeżyć stronę firmy",
    "Planujemy przebudowę strony hotelu.",
    "Celem jest przebudowa strony hotelu",
    "Przebudowa sklepu internetowego",
    "Potrzebna jest przebudowa strony hotelu",
    "Przeprojektowanie strony internetowej",
    "Unowocześnienie strony hotelu",
    "Modernizacja i rozbudowa strony internetowej",
  ])("%s", (purpose) => {
    const plan = planOf(purpose);
    expect(plan.classification).toMatchObject({ type: "modernization", hasExistingSite: true });
    expect(workflowIds(plan)).toContain("site-audit");
    expect(gapIds(plan)).toContain("existing-site-url");
  });

  it.each([
    "Strona firmy zajmującej się przebudową domów",
    "Przebudowa mieszkań",
    "Modernizacja kotłowni",
    "Strona firmy: przebudowa domów i modernizacja kotłowni",
    "Strona agencji, która wykonuje przebudowę stron internetowych",
    "Agencja interaktywna: pozycjonowanie, przebudowa strony, hosting",
    "Przebudowa stron internetowych dla firm",
    "Modernizacja serwisu samochodowego",
    "Przebudowa serwisu autoryzowanego",
    "Przebudowa serwisu automatyki przemysłowej",
    "Przebudowa serwisu aut dostawczych",
    "Modernizacja serwisu rowerowego w Gdyni",
    "Przebudowa sklepu w Krakowie",
    "Odświeżenie witryny sklepowej",
    "Nowa strona hotelu po przebudowie",
    "Nowa wersja kalkulatora",
    "Strona hotelu. Przebudowa strony nie jest potrzebna.",
    "Strona hotelu, bez przebudowy strony",
    "Nie planujemy przebudowy strony",
    "Nie mamy jeszcze strony. Chcemy odświeżyć markę.",
  ])("%s is a new site", (purpose) => {
    const plan = planOf(purpose);
    expect(plan.classification).toMatchObject({ type: "marketing-site", hasExistingSite: false });
    expect(workflowIds(plan)).not.toContain("site-audit");
  });

  it.each([
    "Migracja strony: nie dotyczy",
    "Migracja strony - nie dotyczy",
    "Migracja strony internetowej - nie dotyczy",
    "Migracja strony: nie",
    "Migracja strony: brak",
    "Przebudowa strony nie jest konieczna.",
    "Przebudowa strony internetowej hotelu nie jest potrzebna.",
    "Migracja strony nie jest wymagana.",
    "Przebudowa strony nie jest planowana.",
    "Przeprojektowanie strony nie jest potrzebne.",
  ])("the note %j refuses one", (notes) => {
    expect(planOf("Strona hotelu", notes).classification).toMatchObject({ type: "marketing-site", hasExistingSite: false });
  });

  it.each([
    "Przebudowa strony hotelu, nowe zdjęcia nie są potrzebne.",
    "Przebudowa strony, zdjęcia nie są potrzebne.",
    "Przebudowa strony, termin: brak",
    "Migracja strony - sklep nie jest planowany",
  ])("the note %j refuses something else", (notes) => {
    expect(planOf("Strona hotelu", notes).classification.type).toBe("modernization");
  });

  it.each([
    "Hotel website redesign",
    "Hotel website redesign next year",
    "Hotel website redesign in spring",
    "Website redesign later",
    "Website redesign by the end of March",
    "Hotel website redesign in March 2027",
    "Hotel website redesign by the end of March 2027",
    "Hotel website redesign by 31 March 2027",
    "Hotel website redesign by March 31, 2027",
    "Hotel website redesign in Q2 2027",
    "Hotel website redesign within three months",
    "Hotel website redesign at the end of the year",
    "Redesign of the hotel website next year",
    "Redesign the hotel website next year",
    "Website migration in Q2",
    "Hotel website redesign in 2027",
    "Website redesign in the future",
    "Website redesign this year for our hotel",
    "Website redesign",
    "Website redesign for a hotel",
    "Redesign of the hotel website",
    "Complete rebuild of the Harbour Hotel website",
    "Harbour Hotel - website refresh",
    "Company website redesign with a new blog",
    "Migration of the website to a new CMS",
    "Website redesign for Harbour Hotel",
    "Website migration from Wix to WordPress",
    "Rebuild of the website from 2015",
    "We need a website redesign for our hotel",
    "Redesign the hotel website",
    "Rebuild our online shop",
    "Hotel site redesign",
    "Website redesign to attract more guests",
    "Website redesign for a construction company",
    "Yoga studio - website redesign and new photos",
    "Website redesign and a new services page",
    "Website redesign with a price list",
    "Website redesign as it was built in 2012",
    "Website redesign because the old one is not readable on phones",
  ])("%s, in English", (purpose) => {
    const plan = planOf(purpose);
    expect(plan.classification).toMatchObject({ type: "modernization", hasExistingSite: true });
    expect(gapIds(plan)).toContain("existing-site-url");
  });

  it.each([
    "Website redesign services",
    "Website redesign services next year",
    "Website redesign this year for hotels",
    "Website redesign in Krakow",
    "New company website. Website redesign in 2019",
    "New company website. Website redesign in March, 2019",
    "Refresh of the camp site next year",
    "Hotel website, no redesign of the website next year",
    "Website redesign for small businesses",
    "Website of a studio that does website redesign",
    "Studio offering website redesign",
    "Agency for website redesign",
    "Agency: SEO, website redesign, hosting",
    "Redesign of websites for small firms",
    "Redesign of kitchens and bathrooms",
    "Hotel website. No website redesign.",
    "Hotel website, no redesign of the website",
    "Hotel website after the redesign of the hotel",
    "Website redesign and SEO agency",
    "Website redesign and hosting services",
    "Website redesign for the hospitality industry",
    "Website redesign for a monthly fee",
    "Digital agency - website redesign and SEO",
    "Freelance web designer - website redesign and maintenance",
    "Guide to website redesign",
    "Agency website presenting website redesign and SEO",
    "Refresh of the camp site",
  ])("%s is a new site, in English", (purpose) => {
    expect(planOf(purpose).classification).toMatchObject({ type: "marketing-site", hasExistingSite: false });
  });

  it.each([
    "The website redesign for our hotel was completed in 2023.",
    "Website redesign and migration are out of scope.",
    "Website migration with redirects is not part of this project.",
    "Website refresh with new photos every season.",
    "Przebudowa strony hotelu była w 2022 roku.",
    "Przebudowa strony zakończona w zeszłym roku.",
  ])("the note %s orders no rebuild", (notes) => {
    expect(planOf("Strona hotelu", notes).classification.type).toBe("marketing-site");
  });

  it("the notes are read the same way", () => {
    expect(planOf("Strona hotelu", "Przebudowa strony hotelu, która była zrobiona w 2015 roku.").classification.type).toBe("modernization");
    expect(planOf("Strona hotelu", "Przebudowa strony hotelu z 2015 roku.").classification.type).toBe("modernization");
    expect(planOf("Strona hotelu", "Hotel jest po przebudowie.").classification.type).toBe("marketing-site");
  });
});
