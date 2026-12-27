/**
 * Regression tests for the Graphify review findings GF-0011..GF-0019 (docs/quality/graphify-ledger.json).
 * Each test fails without its fix; the ledger cites them by name as evidence.
 */
import { spawnSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { classifyProject } from "../src/analysis/classify.js";
import { normalizeFeatures } from "../src/analysis/features.js";
import { resolveLocales } from "../src/analysis/locale.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { EXIT_ERROR, main } from "../src/cli.js";
import type { CliIo } from "../src/cli.js";
import { mayCollectPersonalData } from "../src/knowledge/capabilities.js";
import { characterOfIndustry, requirementTopics } from "../src/knowledge/industries.js";
import { buildPlan } from "../src/plan/build.js";
import type { ProjectPlan } from "../src/types.js";

const POLICY_SCRIPT = fileURLToPath(new URL("../scripts/check-policy.mjs", import.meta.url));
const EXAMPLE_BRIEF = fileURLToPath(new URL("../examples/briefs/pl-bakery-website.yaml", import.meta.url));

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

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "nexora-graphify-"));
  tempDirs.push(dir);
  return dir;
}
function put(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content, "utf8");
}
function checkPolicy(root: string): string {
  return spawnSync(process.execPath, [POLICY_SCRIPT, root], { encoding: "utf8" }).stderr;
}

describe("GF-0011 check-policy: frontmatter values stay on their own line", () => {
  it("GF-0011 a blank description followed by another key is reported", () => {
    const root = tempDir();
    put(root, ".claude/agents/blank-desc.md", "---\nname: blank-desc\ndescription:\ntools: Read\n---\nSee NEXORA-OP-1.\n");
    put(root, ".claude/agents/blank-name.md", "---\nname:\ndescription: Something\n---\nSee NEXORA-OP-1.\n");
    put(root, ".claude/agents/complete.md", "---\nname: complete\ndescription: Does things\ntools: Read\n---\nSee NEXORA-OP-1.\n");
    const stderr = checkPolicy(root);
    expect(stderr).toContain(".claude/agents/blank-desc.md: frontmatter needs name and description");
    expect(stderr).toContain(".claude/agents/blank-name.md: frontmatter needs name and description");
    expect(stderr).not.toMatch(/complete\.md: frontmatter needs/);
    expect(stderr).not.toMatch(/complete\.md: name/);
  });
});

describe("GF-0018 check-policy: percent-encoded link paths", () => {
  it("GF-0018 a percent-encoded link to an existing file passes; a truly broken one is still reported", () => {
    const root = tempDir();
    put(root, "docs/guide notes.md", "# Guide\n");
    put(
      root,
      "README.md",
      "[guide](docs/guide%20notes.md) [anchor](docs/guide%20notes.md#top) [missing](docs/missing%20file.md) [bad](docs/bad%E0%A4%A.md)\n",
    );
    const stderr = checkPolicy(root);
    expect(stderr).not.toContain("broken link docs/guide%20notes.md");
    expect(stderr).toContain("README.md: broken link docs/missing%20file.md");
    expect(stderr).toContain("README.md: broken link docs/bad%E0%A4%A.md");
  });
});

describe("GF-0012 / GF-0013 / GF-0014 gaps: mustUse entries are tied to the capability they serve", () => {
  it("GF-0012 a non-payment tool in mustUse does not downgrade the blocking payment-provider gap", () => {
    const plan = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Notion"] } }));
    expect(gap(plan, "payment-provider")).toMatchObject({ severity: "blocking" });
    expect(plan.readiness).toBe("blocked");
    // A booking-only tool is not a payment-provider candidate either.
    const booking = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Acme Appointments"] } }));
    expect(gap(booking, "payment-provider")).toMatchObject({ severity: "blocking" });
    // Must not regress: an unknown name may still be the provider (see regressions.test.ts "Acme Hub").
    const unknown = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Acme Pay", "Notion"] } }));
    expect(gap(unknown, "payment-provider")).toMatchObject({ severity: "important" });
    expect(gap(unknown, "payment-provider")?.question).toBe('Is "Acme Pay" the payment provider, with a merchant account in the client\'s name?');
  });

  it("GF-0013 a payment-only mustUse entry is not assumed to be the booking system", () => {
    const plan = buildPlan(brief(["Online appointment booking"], { constraints: { mustUse: ["Acme Pay"] } }));
    const booking = gap(plan, "booking-provider");
    expect(booking).toBeDefined();
    expect(booking?.assumption).not.toContain("Acme Pay");
    // An unknown name with no payment hint is still offered as the booking candidate, but only in the question:
    // it is not assumed to be the booking system (GF-0022).
    const unknown = buildPlan(brief(["Online appointment booking"], { constraints: { mustUse: ["Acme Hub", "Acme Pay"] } }));
    expect(gap(unknown, "booking-provider")?.question).toContain('Is "Acme Hub" (required by constraints.mustUse) meant as the booking system?');
    expect(gap(unknown, "booking-provider")?.assumption).not.toContain("Acme Hub");
    // A name that says it is a booking system is still assumed to be it.
    const hinted = buildPlan(brief(["Online appointment booking"], { constraints: { mustUse: ["Acme Appointments", "Acme Pay"] } }));
    expect(gap(hinted, "booking-provider")?.assumption).toBe(
      "The booking/scheduling system is the one named in constraints.mustUse (Acme Appointments), embedded or integrated.",
    );
  });

  it("GF-0014 a booking role phrase that mentions a payment method still names the booking provider", () => {
    const plan = buildPlan(brief(["Online booking"], { constraints: { mustUse: ["Online booking paid by card"] } }));
    expect(gap(plan, "booking-provider")).toBeUndefined();
    // Must not regress: a payment method alone still names no payment provider.
    const payments = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Card payments"] } }));
    expect(gap(payments, "payment-provider")).toMatchObject({ severity: "blocking" });
  });
});

describe("GF-0015 / GF-0016 classify: negation scope", () => {
  it("GF-0015 a negation in one sentence does not erase a redesign request in the next", () => {
    const withUrl = (purpose: string, notes?: string): ProjectBrief =>
      brief(["Contact form"], {
        project: { name: "Test", purpose },
        business: { name: "Test", existingWebsite: "https://example.com" },
        ...(notes === undefined ? {} : { notes }),
      });
    expect(classifyProject(withUrl("No budget. We want redesign."), []).type).toBe("modernization");
    expect(classifyProject(withUrl("No budget", "Redesign of the website"), []).type).toBe("modernization");
    expect(classifyProject(withUrl("We want a redesign. Hosting is not needed."), []).type).toBe("modernization");
    // Must not regress: a negation inside its own sentence still removes the intent.
    expect(classifyProject(withUrl("Company website. No redesign needed."), []).type).not.toBe("modernization");
  });

  it("GF-0016 negated 'no existing website' wording is not an existing site", () => {
    for (const purpose of [
      "New build: we have no existing website, we will migrate our content to the new platform",
      "We don't have a current website; we will migrate our Facebook posts",
      "Nie mamy obecnej strony, planujemy migrację treści z Facebooka",
    ]) {
      const result = classifyProject(brief(["Contact form"], { project: { name: "Test", purpose } }), []);
      expect(result.hasExistingSite, purpose).toBe(false);
      expect(result.type, purpose).not.toBe("modernization");
    }
    // Must not regress: a real reference to the current site is still recognised.
    for (const purpose of ["Redesign of our current website", "We are not happy with our current site and want a redesign"]) {
      const result = classifyProject(brief(["Contact form"], { project: { name: "Test", purpose } }), []);
      expect(result.hasExistingSite, purpose).toBe(true);
      expect(result.type, purpose).toBe("modernization");
    }
  });
});

describe("GF-0017 cli: --out never overwrites the input brief", () => {
  it("GF-0017 a hard-linked --out path to the input brief is refused and the brief is left intact", async () => {
    const dir = tempDir();
    const input = join(dir, "brief.yaml");
    const alias = join(dir, "alias.yaml");
    const original = readFileSync(EXAMPLE_BRIEF, "utf8");
    writeFileSync(input, original, "utf8");
    linkSync(input, alias);
    let stderr = "";
    const io: CliIo = { stdout: () => undefined, stderr: (text) => (stderr += text) };
    const code = await main(["plan", input, "--out", alias], io);
    expect(code).toBe(EXIT_ERROR);
    expect(stderr).toContain("Refusing to write the plan");
    expect(readFileSync(input, "utf8")).toBe(original);
  });
});

describe("GF-0019 locale: assumed only when a locale is inferred", () => {
  it("GF-0019 explicit locales with nothing added are not reported as assumed", () => {
    const explicit = brief(["Multilingual site"], { project: { name: "Test", purpose: "Company website", locales: ["en"] } });
    expect(resolveLocales(explicit, ["multilingual"], normalizeFeatures(explicit.features))).toEqual({ locales: ["en"], assumed: false });
    // Must not regress: an added second locale is an assumption.
    const german = brief(["Multilingual site"], { project: { name: "Test", purpose: "Company website", locales: ["de"] } });
    expect(resolveLocales(german, ["multilingual"], normalizeFeatures(german.features))).toEqual({ locales: ["de", "en"], assumed: true });
  });
});

describe("GF-0012 / GF-0013 / GF-0015 follow-ups", () => {
  const dependency = (plan: ProjectPlan, id: string) => plan.dependencies.find((entry) => entry.id === id);

  it("GF-0013 dependency reasons never name a payment-only entry as booking system or a booking-only entry as payment provider", () => {
    for (const entry of ["Acme Pay", "Bitpay", "Acme Checkout", "Acme Billing"]) {
      const plan = buildPlan(brief(["Online appointment booking"], { constraints: { mustUse: [entry] } }));
      const reason = dependency(plan, "booking-provider")?.reason;
      expect(reason, entry).toBeDefined();
      expect(reason, entry).not.toContain(entry);
    }
    const payments = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Acme Appointments"] } }));
    const paymentReason = dependency(payments, "payment-provider-account")?.reason;
    expect(paymentReason).toBeDefined();
    expect(paymentReason).not.toContain("Acme Appointments");
    // With both capabilities, each dependency names only the entry that fits it, like the gaps do.
    const both = buildPlan(
      brief(["Online appointment booking", "Pay online"], { constraints: { mustUse: ["Acme Pay", "Acme Appointments"] } }),
    );
    expect(dependency(both, "booking-provider")?.reason).toContain("(Acme Appointments)");
    expect(dependency(both, "payment-provider-account")?.reason).toContain("(Acme Pay)");
    // Must not regress: an unknown name with no other capability hint is still the candidate.
    const unknown = buildPlan(brief(["Online appointment booking"], { constraints: { mustUse: ["Acme Hub"] } }));
    expect(dependency(unknown, "booking-provider")?.reason).toContain("constraints.mustUse (Acme Hub)");
    const pay = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Acme Pay"] } }));
    expect(dependency(pay, "payment-provider-account")?.reason).toContain("constraints.mustUse (Acme Pay)");
  });

  it("GF-0012 dotted tool names and common analytics, consent, social and AI tools keep the blocking payment-provider gap", () => {
    for (const entry of [
      "Make.com",
      "make.com",
      "Monday.com",
      "Make com",
      "Hotjar",
      "Cookiebot",
      "Instagram",
      "Facebook",
      "Facebook Pixel",
      "Meta Pixel",
      "ChatGPT",
      "OpenAI",
    ]) {
      const plan = buildPlan(brief(["Pay online"], { constraints: { mustUse: [entry] } }));
      expect(gap(plan, "payment-provider"), entry).toMatchObject({ severity: "blocking" });
      expect(plan.readiness, entry).toBe("blocked");
      expect(dependency(plan, "payment-provider-account")?.reason, entry).not.toContain(entry);
    }
    // Must not regress: an unknown name next to a known tool may still be the provider.
    const unknown = buildPlan(brief(["Pay online"], { constraints: { mustUse: ["Acme Pay", "Make.com"] } }));
    expect(gap(unknown, "payment-provider")?.question).toBe('Is "Acme Pay" the payment provider, with a merchant account in the client\'s name?');
  });

  it.each<[string]>([
    ["Facebook Pay"],
    ["Pixel Pay"],
    ["Instagram Shopping"],
    ["Instagram Checkout"],
    ["Facebook Marketplace"],
    ["Facebook Shop"],
  ])("GF-0012 a payment or shop product named after a known non-provider tool stays the payment-provider candidate: %s", (entry) => {
    const plan = buildPlan(brief(["Pay online", "Online appointment booking"], { constraints: { mustUse: [entry] } }));
    expect(gap(plan, "payment-provider")).toMatchObject({
      severity: "important",
      question: `Is "${entry}" the payment provider, with a merchant account in the client's name?`,
    });
    expect(plan.readiness).toBe("ready-with-assumptions");
    expect(dependency(plan, "payment-provider-account")?.reason).toContain(`constraints.mustUse (${entry})`);
  });

  it.each<[string]>([
    ["Make.com"],
    ["Monday.com"],
    ["Hotjar"],
    ["Cookiebot"],
    ["Instagram"],
    ["Instagram feed"],
    ["Facebook"],
    ["Facebook Pixel"],
    ["Meta Pixel"],
    ["ChatGPT"],
    ["OpenAI"],
    ["Notion"],
    ["Payload CMS"],
  ])("GF-0012 must not regress: a non-payment tool keeps the blocking payment-provider gap next to booking: %s", (entry) => {
    const plan = buildPlan(brief(["Pay online", "Online appointment booking"], { constraints: { mustUse: [entry] } }));
    expect(gap(plan, "payment-provider")).toMatchObject({ severity: "blocking" });
    expect(plan.readiness).toBe("blocked");
    expect(dependency(plan, "payment-provider-account")?.reason).not.toContain(entry);
  });

  it("GF-0012 must not regress: an unknown payment name next to Make.com keeps the important question next to booking", () => {
    const plan = buildPlan(brief(["Pay online", "Online appointment booking"], { constraints: { mustUse: ["Acme Pay", "Make.com"] } }));
    expect(gap(plan, "payment-provider")).toMatchObject({
      severity: "important",
      question: 'Is "Acme Pay" the payment provider, with a merchant account in the client\'s name?',
    });
    expect(plan.readiness).toBe("ready-with-assumptions");
  });

  it("GF-0015 a comma, colon or spaced dash ends the scope of a negation before a redesign", () => {
    const withUrl = (purpose: string): ProjectBrief =>
      brief(["Contact form"], {
        project: { name: "Test", purpose },
        business: { name: "Test", existingWebsite: "https://example.com" },
      });
    for (const purpose of [
      "No budget, redesign of the website",
      "No deadline, migration to WordPress",
      "No budget limits: redesign",
      "No rush - redesign",
      "No rush – redesign",
      "No rush — redesign",
      "Bez budżetu, przebudowa strony",
    ]) {
      expect(classifyProject(withUrl(purpose), []).type, purpose).toBe("modernization");
    }
    // Must not regress: a negation inside its own clause still removes the intent, and an
    // after-negation ("Migration: not needed") still reaches across the punctuation.
    for (const purpose of [
      "No redesign, just a new contact form",
      "No, we do not need a redesign",
      "Company website - no redesign needed",
      "Migration: not needed",
      "Redesign - not needed",
      "Company website. No redesign needed.",
    ]) {
      expect(classifyProject(withUrl(purpose), []).type, purpose).not.toBe("modernization");
    }
  });
});

describe("GF-0022 an unrelated tool in constraints.mustUse is never assumed to be the booking or payment provider", () => {
  const dependency = (plan: ProjectPlan, id: string) => plan.dependencies.find((entry) => entry.id === id);

  it.each(["Acme Hub", "Contoso Suite", "Zenith Desk"])(
    "GF-0022 %s with a booking feature is only a candidate in the question, not the assumed booking system",
    (tool) => {
      const plan = buildPlan(brief(["Online appointment booking"], { constraints: { mustUse: [tool] } }));
      const booking = gap(plan, "booking-provider");
      expect(booking?.question).toContain(`Is "${tool}" (required by constraints.mustUse) meant as the booking system?`);
      expect(booking?.assumption).not.toContain(tool);
      const reason = dependency(plan, "booking-provider")?.reason ?? "";
      expect(reason).toContain(`constraints.mustUse (${tool})`);
      expect(reason).toContain("it is not assumed");
      expect(reason).not.toContain("presumably");
    },
  );

  it.each(["Acme Hub", "Contoso Suite", "Zenith Desk"])(
    "GF-0022 %s with a payment feature is only a candidate in the question, not the assumed payment provider",
    (tool) => {
      const plan = buildPlan(brief(["Pay online"], { constraints: { mustUse: [tool] } }));
      const payment = gap(plan, "payment-provider");
      expect(payment?.question).toContain(`Is "${tool}" (required by constraints.mustUse) the payment provider? If not, which payment provider`);
      expect(payment?.assumption).toContain("No payment provider is assumed");
      const reason = dependency(plan, "payment-provider-account")?.reason ?? "";
      expect(reason).toContain("it is not assumed");
      expect(reason).not.toContain("presumably");
    },
  );

  it.each(["Trello", "Notion", "Slack", "Asana"])(
    "GF-0022 the known non-provider tool %s is named neither in the booking nor in the payment gap",
    (tool) => {
      const plan = buildPlan(brief(["Online appointment booking", "Pay online"], { constraints: { mustUse: [tool] } }));
      expect(JSON.stringify(gap(plan, "booking-provider"))).not.toContain(tool);
      expect(gap(plan, "payment-provider")).toMatchObject({ severity: "blocking" });
      expect(JSON.stringify(gap(plan, "payment-provider"))).not.toContain(tool);
    },
  );

  it.each([
    ["booking", "Acme Appointments", "Online appointment booking"],
    ["payments", "Acme Pay", "Pay online"],
    ["payments", "Instagram Shopping", "Pay online"],
  ])("GF-0022 must not regress: a %s product named %s is still the assumed provider", (capability, tool, feature) => {
    const plan = buildPlan(brief([feature], { constraints: { mustUse: [tool] } }));
    const id = capability === "booking" ? "booking-provider" : "payment-provider";
    expect(gap(plan, id)?.assumption).toContain(`constraints.mustUse (${tool})`);
  });
});

describe("GF-0037 a calendar or OTA channel in constraints.mustUse is not the booking system", () => {
  const dependency = (plan: ProjectPlan, id: string) => plan.dependencies.find((entry) => entry.id === id);

  it.each(["Google Calendar", "Outlook Calendar", "Apple Calendar", "iCal", "Booking.com", "Airbnb", "Expedia"])(
    "GF-0037 %s next to online booking keeps the booking-provider question and is not presented as the scheduler",
    (tool) => {
      const plan = buildPlan(brief(["Online booking"], { constraints: { mustUse: [tool] } }));
      const booking = gap(plan, "booking-provider");
      expect(booking?.question).toContain("Do you already use a booking/scheduling system");
      expect(booking?.question).toContain(`"${tool}" (constraints.mustUse) is integrated as a calendar or listing channel`);
      expect(booking?.assumption).not.toContain(`(${tool})`);
      const reason = dependency(plan, "booking-provider")?.reason ?? "";
      expect(reason).not.toContain("uses the scheduling service named in the brief");
      expect(reason).toContain("Online booking needs a scheduling service");
      expect(reason).toContain(`${tool} (constraints.mustUse) is integrated with it as a calendar or listing channel, not as the booking system`);
      expect(gap(plan, "payment-provider")).toBeUndefined();
    },
  );

  it("GF-0037 a booking feature naming only a calendar does not name the booking system", () => {
    const plan = buildPlan(brief(["Online booking synced with Google Calendar"]));
    expect(gap(plan, "booking-provider")).toBeDefined();
    expect(dependency(plan, "booking-provider")?.reason).not.toContain("uses the scheduling service named in the brief");
  });

  it.each(["Calendly", "Booksy", "SimplyBook.me", "Cal.com", "Calendly synced with Google Calendar", "Booking calendar from Acme"])(
    "GF-0037 must not regress: %s still names the booking system",
    (tool) => {
      const plan = buildPlan(brief(["Online booking"], { constraints: { mustUse: [tool] } }));
      expect(gap(plan, "booking-provider")).toBeUndefined();
      expect(dependency(plan, "booking-provider")?.reason).toContain(`uses the scheduling service named in the brief (${tool})`);
    },
  );

  it("GF-0037 must not regress: a calendar or OTA alone implies no booking, Acme Appointments stays the assumed system", () => {
    for (const tool of ["Google Calendar", "Booking.com", "Airbnb"]) {
      const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse: [tool] } }));
      expect(plan.profile.capabilities, tool).toEqual(["contact-form"]);
    }
    const acme = buildPlan(brief(["Online booking"], { constraints: { mustUse: ["Acme Appointments", "Google Calendar"] } }));
    expect(gap(acme, "booking-provider")?.assumption).toContain("constraints.mustUse (Acme Appointments)");
  });

  it.each([
    ["Online booking", "Kalendarz Google"],
    ["Rezerwacja online", "Kalendarz Google"],
    ["Online booking", "Google Kalendarz"],
    ["Online booking", "Calendar (Google)"],
    ["Online booking", "Google Workspace Calendar"],
    ["Online booking", "Zoho Calendar"],
  ])("GF-0037 any calendar (%s with %s, Polish or unlisted) is a channel, not the booking system", (feature, tool) => {
    const plan = buildPlan(brief([feature], { constraints: { mustUse: [tool] } }));
    expect(gap(plan, "booking-provider")?.question).toContain(
      `"${tool}" (constraints.mustUse) is integrated as a calendar or listing channel`,
    );
    const reason = dependency(plan, "booking-provider")?.reason ?? "";
    expect(reason).not.toContain("uses the scheduling service named in the brief");
    expect(reason).toContain(`${tool} (constraints.mustUse) is integrated with it as a calendar or listing channel`);
  });

  it.each([
    "Booking system from Acme synced with Google Calendar",
    "Acme booking engine with Airbnb sync",
    "System rezerwacji Acme z Kalendarzem Google",
  ])("GF-0037 must not regress: the client's own booking system synced with a channel (%s) still names the booking system (GF-0046 keeps it)", (tool) => {
    const plan = buildPlan(brief(["Online booking"], { constraints: { mustUse: [tool] } }));
    expect(gap(plan, "booking-provider")).toBeUndefined();
    const reason = dependency(plan, "booking-provider")?.reason ?? "";
    expect(reason).toContain(`uses the scheduling service named in the brief (${tool})`);
    expect(reason).not.toContain("not as the booking system");
  });

  it.each([
    ["Calendly", "Google Calendar"],
    ["Booksy", "Booking.com"],
    ["Cal.com", "Kalendarz Google"],
  ])("GF-0046 a named booking system (%s) still mentions the channel %s from constraints.mustUse", (system, channel) => {
    const plan = buildPlan(brief(["Online booking"], { constraints: { mustUse: [system, channel] } }));
    expect(gap(plan, "booking-provider")).toBeUndefined();
    const reason = dependency(plan, "booking-provider")?.reason ?? "";
    expect(reason).toContain(`uses the scheduling service named in the brief (${system})`);
    expect(reason).toContain(`${channel} (constraints.mustUse) is integrated with it as a calendar or listing channel, not as the booking system`);
  });
});

/** What the plan of a feature on its own does with it. */
function reading(source: string): "page" | "custom" | "other" {
  const [feature] = normalizeFeatures([source]);
  return feature?.standardPage ? "page" : feature?.custom ? "custom" : "other";
}

describe("GF-0204 a delivery named beside the smallest order does not make a page of its check", () => {
  it.each([
    "Minimum order value check. Free shipping over 50 zl",
    "Minimum order value check for products. Free delivery over 50 zl",
    "Free delivery over 50 zl. Minimum order value per product",
    "Minimum order value per product. More information by phone",
    "Minimalna kwota zamówienia dla produktów, darmowa dostawa od 100 zł",
  ])("GF-0204 %s is asked about", (source) => {
    expect(gap(buildPlan(brief(["Contact form", source])), "custom-features")?.question).toContain(source);
  });

  it.each([
    // The page is named: it holds everything beside it.
    "Price list, minimum order of 20 pieces",
    "Minimum order of 20 pieces, price list",
    "Cennik i minimalna kwota zamówienia",
    "Regulamin: minimalna kwota zamówienia",
    // Delivery and information name the page in the same clause, or as the whole of another one.
    "Minimum order and delivery of products",
    "Shipping: minimum order 50 zl",
    "Delivery information, minimum order 50 zl",
    "Informacje o dostawie: minimalna kwota zamówienia",
    "Products, delivery, minimum order 20 pieces",
  ])("GF-0204 must not regress: %s is a page", (source) => {
    expect(reading(source)).toBe("page");
  });
});

describe("GF-0205 a generated catalog is a function in both spellings", () => {
  it.each(["Catalog generation", "Catalogue generation", "Product catalog generation"])("GF-0205 %s", (source) => {
    expect(reading(source)).toBe("custom");
  });
});

describe("GF-0206 only a whole word before a filter names goods", () => {
  it.each(["Repair filter products", "Hair filter products", "Thousand filter products"])("GF-0206 %s keeps the filter", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it.each(["Air filter products", "Sand filter products", "HEPA/air filter products"])("GF-0206 must not regress: %s are goods", (source) => {
    expect(reading(source)).toBe("page");
  });
});

describe("GF-0207 a trade is found by whole words", () => {
  it.each([
    ["Taxi company", "practical", ["profession"]],
    ["Taxi", "practical", ["profession"]],
    ["Petrol station", "practical", []],
    ["Tax advisor", "calm", ["profession"]],
    ["Pet shop", "warm", []],
  ])("GF-0207 %s is a %s trade", (industry, character, topics) => {
    expect(characterOfIndustry(industry)).toBe(character);
    expect(requirementTopics({ industry, purpose: "Company website", audience: "Local customers" })).toEqual(topics);
  });
});

describe("GF-0208 only a whole word after an application or a forum tells a firm or a page", () => {
  const typeOf = (purpose: string): string => classifyProject(brief(["Pricing"], { project: { name: "Test", purpose } }), []).type;

  it.each([
    "Web app sitemap generator",
    "Web app designation tool",
    "Web app designed for beekeepers",
    "Web app pagespeed monitor",
    "Community forum sitemap generator",
    "Community forum hallmark collectors use",
  ])("GF-0208 %s is an application", (purpose) => {
    expect(typeOf(purpose)).toBe("web-application");
  });

  it.each([
    ...["design agency", "designers", "designing", "development company", "developers", "consulting", "consultancy", "consultants", "studios"].map((firm) => `Web app ${firm}`),
    ...["services", "builders", "makers", "websites", "sites", "pages"].map((page) => `Web app ${page}`),
    ...["events", "conferences", "meetings", "halls", "developers", "designers", "archives", "brochures", "websites", "pages"].map((page) => `Community forum ${page}`),
  ])("GF-0208 must not regress: %s is a site", (purpose) => {
    expect(typeOf(purpose)).toBe("marketing-site");
  });
});

const collects = (source: string): boolean => mayCollectPersonalData({ source, custom: true });

describe("GF-0209 personal data that a feature rules out is not collected", () => {
  it.each([
    "Statistics without personal data",
    "Statistics without personal data - only numbers",
    "Newsletter archive, we do not collect personal data",
    "Visit counter, we don't collect any personal data",
    "Visit counter without cookies or personal data",
    "Statystyki bez danych osobowych",
    "Nie zbieramy danych osobowych",
    "Licznik odwiedzin, nie zbieramy żadnych danych osobowych",
    "Statystyki bez przetwarzania danych osobowych",
  ])("GF-0209 %s", (source) => {
    expect(collects(source)).toBe(false);
  });

  it("GF-0209 the plan of such a feature asks for no privacy documents", () => {
    const plan = buildPlan(brief(["Statistics without personal data"]));
    expect(plan.features[0]?.custom).toBe(true);
    expect(gap(plan, "privacy-compliance")).toBeUndefined();
    expect(plan.dependencies.map(({ id }) => id)).not.toContain("legal-documents");
  });

  it.each([
    // Something else is handed in.
    "Registration form without personal data stored abroad",
    "Survey without personal data",
    // The negator belongs to another word, or limits what is done with the data.
    "Statistics without personal data stored abroad",
    "Personal data export without a password",
    "No paper forms, personal data online",
    "No fee for personal data",
    "Not only personal data",
    "We do not sell personal data",
    "Statystyki bez danych osobowych przechowywanych za granicą",
    "Eksport danych osobowych bez logowania",
    "Nie tylko dane osobowe",
    // One mention is refused, the other is not.
    "Statistics without personal data, export of personal data",
  ])("GF-0209 must not regress: %s may collect it", (source) => {
    expect(collects(source)).toBe(true);
  });
});

describe("GF-0210 an age check may name the ages of many", () => {
  it.each([
    ["Check customers ages at checkout", "Check customers ages at checkout"],
    ["Online shop, verify customers' ages", "verify customers' ages"],
    ["Online shop, verify the customer's age", "verify the customer's age"],
    ["Online shop, verify buyers' ages", "verify buyers' ages"],
  ])("GF-0210 %s", (source, part) => {
    expect(gap(buildPlan(brief([source])), "feature-parts-unplanned")?.question).toContain(`"${part}"`);
  });

  it("GF-0210 must not regress: ages alone are no check", () => {
    expect(gap(buildPlan(brief(["Booking for all ages"])), "feature-parts-unplanned")).toBeUndefined();
  });
});

describe("GF-0211 a full stop, a comma or a semicolon after \"to order\" ends the clause", () => {
  it.each(["Kitchens to order.", "Kitchens to order, wardrobes", "Kitchens to order. Delivery in 3 weeks", "Kitchens to order; oak and pine", "Furniture to order. Free measuring", "Oak furniture to order", "Tell us your idea. Furniture to order"])(
    "GF-0211 %s asks visitors for nothing",
    (source) => expect(collects(source)).toBe(false),
  );

  it.each([
    ...["Call us to order. Free measuring", "Pick furniture you like and click to order"],
    ...["Choose furniture to order", "Tell us which furniture to order", "Choose kitchens to order"],
  ])("GF-0211 must not regress: %s may collect data", (source) => {
    expect(collects(source)).toBe(true);
  });
});

describe("GF-0212 a refusal to sell or share personal data says that there is some", () => {
  it.each(["We never sell personal data", "Never sell personal data", "We never share personal data with others", "Nigdy nie sprzedajemy danych osobowych"])(
    "GF-0212 %s may collect it",
    (source) => expect(collects(source)).toBe(true),
  );
});
