/**
 * Machine-readable ids of the stack and of the providers (NX-AUD-030, NX-AUD-096), what the site needs from its
 * hosting, and the hosting-conflict gap when the client's hosting does not run it.
 */
import { describe, expect, it } from "vitest";
import { mustUseGap } from "../src/analysis/unplanned.js";
import { validateBrief, type ProjectBrief } from "../src/brief/schema.js";
import { loadDocumentsRegistry } from "../src/integrations/documents.js";
import { buildPlan } from "../src/plan/build.js";
import { ProjectPlanSchema } from "../src/plan/schema.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
import { hostId, hostRuns, isHostingProvider, KNOWN_HOSTS } from "../src/knowledge/hosting.js";
import { KEBAB_CASE_ID } from "../src/knowledge/identifiers.js";
import { nameReader } from "../src/knowledge/names.js";
import { KNOWN_PLATFORMS, platformId, SITE_HOSTS } from "../src/knowledge/platforms.js";
import { providerIds, providerTermId } from "../src/knowledge/providers.js";
import { PLATFORM_NAMES } from "../src/stack/select.js";
import type { ProjectPlan, RequirementGap } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";

type Constraints = NonNullable<ProjectBrief["constraints"]>;

const options = { catalog: loadCatalog(), registry: loadDocumentsRegistry() };
const plan = (constraints: Constraints, features = ["Contact form"]): ProjectPlan =>
  buildPlan(
    {
      project: { name: "Test", purpose: "Company website" },
      goals: { primaryOutcome: "More customers" },
      audience: { primary: "Local customers" },
      features,
      constraints,
    },
    options,
  );
const gap = (made: ProjectPlan, id: string): RequirementGap | undefined => made.gaps.find((entry) => entry.id === id);
const provider = (made: ProjectPlan, id: string): string | null | undefined =>
  made.dependencies.find((entry) => entry.id === id)?.providerId;

const SHOP = ["Online shop with card payments"];
const ACCOUNTS = ["Member login area"];

describe("the id vocabulary", () => {
  // A program maps these ids to scaffolds: a renamed platform must not change its id unnoticed.
  it("of the platforms is pinned", () => {
    expect(PLATFORM_NAMES.map(platformId).join(" ")).toBe(
      "woocommerce shopify prestashop magento bigcommerce shoper idosell medusa saleor wordpress drupal joomla sanity " +
        "contentful strapi payload-cms storyblok decap-cms keystatic wix squarespace webflow next-js nuxt astro sveltekit " +
        "gatsby eleventy remix hugo jekyll angular laravel django react vue svelte wagtail flask fastapi ruby-on-rails " +
        "symfony asp-net spring phoenix",
    );
  });

  it("of the hosts is pinned", () => {
    expect(KNOWN_HOSTS.map(hostId).join(" ")).toBe(
      "github-pages gitlab-pages amazon-s3 static-hosting vercel netlify cloudflare node-js-hosting shared-hosting vps " +
        "own-server container-hosting aws azure",
    );
    expect([isHostingProvider("vercel"), isHostingProvider("vps"), isHostingProvider(null)]).toEqual([true, false, false]);
  });

  it("of the providers is pinned", () => {
    expect({
      payments: providerIds("payments").join(" "),
      booking: providerIds("booking").join(" "),
      "contact-form": providerIds("contact-form").join(" "),
      newsletter: providerIds("newsletter").join(" "),
      "live-chat": providerIds("live-chat").join(" "),
      analytics: providerIds("analytics").join(" "),
    }).toEqual({
      payments:
        "stripe payu przelewy24 tpay paypal adyen mollie imoje paynow autopay square braintree klarna shopify-payments paddle " +
        "lemon-squeezy checkout-com worldpay sumup zettle gocardless revolut payoneer dotpay hotpay",
      booking:
        "calendly cal-com booksy acuity simplybook setmore microsoft-bookings znanylekarz doctolib versum profitroom hotres " +
        "kwhotel cloudbeds mews fresha reservio bookero zoho-bookings opentable thefork resy",
      "contact-form":
        "formspree mailgun postmark sendgrid typeform jotform google-forms netlify-forms hubspot salesforce pipedrive zoho livespace",
      newsletter:
        "mailchimp mailerlite brevo buttondown klaviyo getresponse freshmail activecampaign convertkit campaign-monitor " +
        "constant-contact mailjet beehiiv substack salesmanago hubspot salesforce sendgrid",
      "live-chat":
        "intercom tawk crisp-chat tidio smartsupp olark userlike freshchat hubspot zendesk salesforce messenger whatsapp",
      analytics:
        "google-analytics google-tag-manager matomo piwik plausible umami fathom adobe-analytics mixpanel posthog hotjar " +
        "microsoft-clarity hubspot",
    });
  });

  it.each<[string, string]>([
    ["p24", "przelewy24"],
    ["cal com", "cal-com"],
    ["lemonsqueezy", "lemon-squeezy"],
    ["blue media", "autopay"],
    ["bluemedia", "autopay"],
    ["sendinblue", "brevo"],
    ["tawk.to", "tawk"],
    ["crisp.chat", "crisp-chat"],
    ["chat crisp", "crisp-chat"],
    ["czat crisp", "crisp-chat"],
    ["via crisp", "crisp-chat"],
    ["przez crisp", "crisp-chat"],
    ["ga4", "google-analytics"],
  ])("the other name %s has the id %s", (term, id) => {
    expect(providerTermId(term)).toBe(id);
  });

  it("is kebab-case and gives different platforms different ids", () => {
    const capabilities = ["payments", "booking", "contact-form", "newsletter", "live-chat", "analytics"] as const;
    const platforms = PLATFORM_NAMES.map(platformId);
    for (const id of [...platforms, ...KNOWN_HOSTS.map(hostId), ...capabilities.flatMap(providerIds)]) expect(id).toMatch(KEBAB_CASE_ID);
    expect(new Set(platforms).size).toBe(PLATFORM_NAMES.length);
  });
});

describe("hostRuns", () => {
  it.each<[string, "static" | "server", string | null, string]>([
    ["github-pages", "static", "TypeScript", "yes"],
    ["github-pages", "server", "TypeScript", "no"],
    ["github-pages", "server", null, "no"],
    ["vercel", "server", "TypeScript", "yes"],
    ["vercel", "server", "PHP", "unknown"],
    ["netlify", "server", "TypeScript", "yes"],
    ["netlify", "server", "PHP", "no"],
    ["netlify", "server", null, "yes"],
    ["netlify", "server", "Go", "yes"],
    ["shared-hosting", "server", "PHP", "yes"],
    ["shared-hosting", "server", "TypeScript", "unknown"],
    ["vps", "server", "Elixir", "yes"],
    // A host the engine does not know is never judged.
    ["a-later-host", "static", "TypeScript", "unknown"],
    ["a-later-host", "server", "TypeScript", "unknown"],
    ["home-pl", "server", null, "unknown"],
    ["", "static", null, "unknown"],
  ])("%s, %s, %s: %s", (id, runtime, language, expected) => {
    expect(hostRuns(id, runtime, language)).toBe(expected);
  });
});

describe("stack ids", () => {
  it.each<[Constraints, string | null, string | null]>([
    [{}, "astro", null],
    [{ preferredStack: "SvelteKit" }, "sveltekit", null],
    [{ preferredStack: "next 14" }, "next-js", null],
    [{ preferredStack: "Next.js or Astro" }, "next-js", null],
    [{ preferredStack: "Not Astro" }, "next-js", null],
    [{ preferredStack: "Next.js 15 + TypeScript and Tailwind CSS" }, "next-js", null],
    [{ mustUse: ["Nuxt"] }, "nuxt", null],
    [{ mustUse: ["Django"] }, "django", null],
    [{ mustUse: ["Django", "Astro"] }, "astro", "django"],
    [{ preferredStack: "Django backend with an Astro frontend" }, "astro", "django"],
    [{ preferredStack: "WordPress" }, "wordpress", null],
    [{ preferredStack: "React" }, "react", null],
    // The engine knows no framework there, or does not know which one is meant.
    [{ preferredStack: "TYPO3" }, null, null],
    [{ preferredStack: "TypeScript and Tailwind CSS" }, null, null],
    [{ preferredStack: "Currently on Wix" }, null, null],
    [{ preferredStack: "Not Astro, Next.js, SvelteKit or Nuxt" }, null, null],
  ])("%j: framework %s, back end %s", (constraints, frameworkId, backendId) => {
    expect(plan(constraints).stack).toMatchObject({ frameworkId, backendId });
  });

  it.each([
    "headless CMS like Sanity", "like Shopify", "Shopify-like shop", "WordPress-like CMS",
    "No Strapi like Sanity", "Instead of Strapi like Sanity", // the "i" of "Strapi" is not "I like"
  ])(
    "%s names an example: no id, and the plan asks",
    (preferredStack) => {
      const made = plan({ preferredStack }, [...SHOP, "Blog"]);
      expect(made.stack).toMatchObject({ cmsId: null, commerceId: null });
      expect(made.stack.frameworkId).not.toBe("wordpress");
      expect(gap(made, "preferred-stack-unclear")?.question).toContain(preferredStack);
    },
  );

  it("a spelling two names share is refused when the list is read", () => {
    const names = [{ id: "one", terms: ["php", "one"] }, { id: "two", terms: ["php"] }];
    expect(() => nameReader(names, new Set())).toThrow('"php" is a spelling of both one and two');
  });

  it.each(["We like Sanity", "We'd like Sanity", "I like Sanity"])("%s is a wish", (preferredStack) => {
    expect(plan({ preferredStack }, ["Blog"]).stack.cmsId).toBe("sanity");
  });

  it.each<[Constraints, string | null]>([
    [{}, null], // Decap CMS / Keystatic: chosen in the architecture workflow
    [{ mustUse: ["Decap CMS"] }, "decap-cms"],
    [{ mustUse: ["Payload"] }, "payload-cms"],
    [{ mustUse: ["Wix"] }, "wix"],
    [{ mustUse: ["Decap CMS", "Keystatic"] }, null],
    [{ preferredStack: "Next.js + Sanity" }, "sanity"],
    [{ preferredStack: "WordPress" }, "wordpress"],
    [{ preferredStack: "Wagtail" }, "wagtail"],
    [{ preferredStack: "Django" }, null], // its admin or a headless CMS
    // Of preferred alternatives the first is planned, as for frameworks.
    [{ preferredStack: "Next.js, Sanity or Strapi" }, "sanity"],
    // Only the option the client leaves over, or one of several required ones: the client settles nothing.
    [{ preferredStack: "No Keystatic" }, null],
    [{ mustUse: ["Sanity or Strapi"] }, null],
    [{ mustUse: ["Sanity", "Strapi"] }, null],
    [{ mustUse: ["Content import from Sanity"] }, null],
    [{ mustUse: ["Sanity", "Content import from Strapi"] }, null], // the plan names Strapi
    [{ preferredStack: "Next.js or Nuxt with Sanity" }, null],
    [{ mustUse: ["Decap CMS"], preferredStack: "WordPress" }, "decap-cms"],
  ])("%j with a blog: CMS %s, also as the provider of cms-access", (constraints, cmsId) => {
    const made = plan(constraints, ["Blog"]);
    expect(made.stack.cms).not.toBeNull();
    expect(made.stack.cmsId).toBe(cmsId);
    expect(provider(made, "cms-access")).toBe(cmsId);
  });

  it.each<[Constraints, string | null]>([
    [{}, null],
    [{ budgetTier: "low" }, null], // Shopify is recommended there, the client has not chosen it
    [{ mustUse: ["Medusa"] }, "medusa"],
    [{ preferredStack: "Next.js + Shopify" }, "shopify"],
    [{ mustUse: ["WordPress", "WooCommerce"] }, "woocommerce"],
    [{ mustUse: ["Adobe Commerce"] }, "magento"],
    [{ mustUse: ["Shopify", "WooCommerce"] }, null],
    [{ mustUse: ["Product import from WooCommerce"] }, null],
    [{ mustUse: ["WooCommerce", "Integration with Shopify"] }, null], // the plan names Shopify
    [{ preferredStack: "Shopify or Medusa" }, "shopify"],
    [{ preferredStack: "Next.js or Nuxt with Medusa" }, null],
  ])("%j with a shop: commerce platform %s, also as the provider of its account", (constraints, commerceId) => {
    const made = plan(constraints, SHOP);
    expect(made.stack.commerceId).toBe(commerceId);
    expect(provider(made, "commerce-platform-account")).toBe(commerceId);
  });

  it("a commerce platform required where nothing is sold is no part of the stack", () => {
    const { stack } = plan({ mustUse: ["Shopify"] });
    expect(stack).toMatchObject({ data: null, commerceId: null });
  });

  it("a shop with a blog has no CMS id for the option left over", () => {
    const made = plan({ preferredStack: "Bez Sanity" }, [...SHOP, "Blog"]);
    expect(made.stack.cms).toContain("Payload");
    expect(made.stack.cmsId).toBeNull();
    // Named beside a framework that is not planned: the rules' own list of options does not settle it.
    expect(plan({ preferredStack: "Next.js or Nuxt with Sanity" }, [...SHOP, "Blog"]).stack.cmsId).toBeNull();
  });

  it("the commerce account names the platform of the stack when constraints.mustUse names two", () => {
    const made = plan({ mustUse: ["Product import from WooCommerce", "Shopify"] }, SHOP);
    expect(made.stack.data).toContain("Shopify");
    expect(made.stack.commerceId).toBe("shopify");
    expect(made.dependencies.find(({ id }) => id === "commerce-platform-account")?.reason).toMatch(/^Shopify account/);
  });
});

describe("provider ids of the dependencies", () => {
  it.each<[string, Constraints, string[], string | null]>([
    ["payment-provider-account", { mustUse: ["Przelewy24"] }, SHOP, "przelewy24"],
    ["payment-provider-account", { mustUse: ["P24"] }, SHOP, "przelewy24"],
    ["payment-provider-account", {}, ["Payments via Stripe"], "stripe"],
    ["payment-provider-account", {}, SHOP, null],
    ["payment-provider-account", { mustUse: ["Stripe / PayU"] }, SHOP, null],
    ["payment-provider-account", { mustUse: ["Acme Pay"] }, SHOP, null],
    ["booking-provider", {}, ["Booking with Cal.com"], "cal-com"],
    ["booking-provider", {}, ["Online booking"], null],
    ["newsletter-provider", {}, ["Newsletter via Mailchimp"], "mailchimp"],
    ["newsletter-provider", {}, ["Newsletter via Mailchimp, not Brevo"], null],
    ["live-chat-provider", {}, ["Live chat via Crisp"], "crisp-chat"],
    ["analytics-account", {}, ["GA4 analytics"], "google-analytics"],
    ["form-email-delivery", {}, ["Contact form with HubSpot"], "hubspot"],
    ["hosting-account", { hosting: "Netlify" }, SHOP, "netlify"],
    ["hosting-account", { hosting: "Client's own VPS (OVH)" }, SHOP, null],
    ["domain-and-dns", {}, SHOP, null],
    ["payment-provider-account", { mustUse: ["Autopay (Blue Media)"] }, SHOP, "autopay"],
    ["payment-provider-account", { mustUse: ["PayU"] }, ["Online shop, payments e.g. Stripe"], null],
  ])("%s with %j and %j: %s", (id, constraints, features, expected) => {
    expect(provider(plan(constraints, features), id)).toBe(expected);
  });

  // The wordings are in tests/wordings.test.ts.
  it("a text that says more leaves the provider open, and the reason quotes it", () => {
    const account = plan({ mustUse: ["Stripe for now"] }, SHOP).dependencies.find(({ id }) => id === "payment-provider-account");
    expect(account?.providerId).toBeNull();
    expect(account?.reason).toContain("Stripe for now");
  });
});

// The wordings are in tests/wordings.test.ts.
describe("the id of the hosting", () => {
  it.each<[string, string | null]>([
    ["Vercel (free plan)", "vercel"],
    ["VPS OVH", "vps"],
    ["Cloudflare", "cloudflare"],
    ["GitHub Pages for now", null],
    ["Vercel or Netlify", null],
  ])("%s: %s, and no question for a static site", (hosting, id) => {
    const made = plan({ hosting });
    expect(made.stack.hostingId).toBe(id);
    expect(gap(made, "hosting-conflict")).toBeUndefined();
    expect(gap(made, "hosting")).toBeUndefined();
  });

  it.each(["", " "])("%j never reaches the plan: the brief is refused", (hosting) => {
    expect(() => plan({ hosting, mustUse: ["Vercel"] })).toThrow(/constraints\.hosting/);
  });

  it.each(["none", "do ustalenia"])("%s is no hosting: the hosting gap asks, and constraints.mustUse may give one", (hosting) => {
    const made = plan({ hosting }, ACCOUNTS);
    expect(made.stack.hostingId).toBeNull();
    expect(made.stack.hosting).toBe(plan({}, ACCOUNTS).stack.hosting);
    expect(gap(made, "hosting")).toBeDefined();
    expect(gap(made, "hosting-conflict")).toBeUndefined();
    expect(plan({ hosting, mustUse: ["Vercel"] }).stack.hostingId).toBe("vercel");
    // The rules only offer Netlify: that does not settle a requirement.
    expect(gap(plan({ hosting, mustUse: ["Netlify", "Vercel"] }), "must-use-unplanned")?.question).toContain('"Netlify"');
  });

  it("is null for an unknown host, which is asked about only when the site needs a server", () => {
    expect(plan({ hosting: "home.pl" }).stack.hostingId).toBeNull();
    expect(gap(plan({ hosting: "home.pl" }), "hosting-conflict")).toBeUndefined();
  });

  it("is not read from constraints.preferredStack: the hosting gap asks", () => {
    const made = plan({ preferredStack: "Next.js on Vercel" }, ACCOUNTS);
    expect(made.stack).toMatchObject({ frameworkId: "next-js", hostingId: null });
    expect(gap(made, "hosting")).toBeDefined();
  });
});

describe("site runtime", () => {
  it.each<[Constraints, string[], string]>([
    [{}, ["Contact form", "Blog", "Newsletter"], "static"],
    [{ preferredStack: "Next.js" }, ["Contact form"], "static"],
    [{ preferredStack: "Hugo" }, ["Contact form"], "static"],
    [{}, ["Online donations by card"], "server"],
    [{}, ACCOUNTS, "server"],
    [{}, SHOP, "server"],
    [{ preferredStack: "Hugo" }, ACCOUNTS, "server"],
    [{ mustUse: ["Django"] }, ["Contact form"], "server"],
    [{ preferredStack: "WordPress" }, ["Contact form"], "server"],
    [{ preferredStack: "Next.js with Laravel API" }, ["Contact form"], "server"],
  ])("%j with %j: %s, in agreement with the hosting the rules recommend", (constraints, features, runtime) => {
    const made = plan(constraints, features);
    expect(made.stack.runtime).toBe(runtime);
    expect(/^Static hosting with/.test(made.stack.hosting)).toBe(runtime === "static");
    expect(renderPlanMarkdown(made)).toContain(`| Site runtime | ${runtime === "static" ? "static files" : "server or serverless functions"} |`);
  });
});

it("the report does not promise static files for a framework the engine does not know", () => {
  const made = plan({ preferredStack: "TYPO3" });
  expect(made.stack).toMatchObject({ frameworkId: null, runtime: "static" });
  expect(renderPlanMarkdown(made)).toContain("| Site runtime | static files, unless the framework needs a server |");
});

it("no id, runtime or provider id settles a constraints.mustUse entry: only the texts of the plan do", () => {
  const input = validateBrief({
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features: ["Contact form"],
    constraints: { mustUse: ["Acme Studio"] },
  });
  if (!input.ok) throw new Error(input.pretty);
  const { gaps, stack, dependencies, workflows } = buildPlan(input.brief, options);
  const others = gaps.filter(({ id }) => id !== "must-use-unplanned");
  const ask = (change: object, providerId: string | null = null): RequirementGap | undefined =>
    mustUseGap(input.brief, {
      gaps: others,
      stack: { ...stack, ...change },
      dependencies: dependencies.map((dependency) => ({ ...dependency, providerId })),
      workflows,
    });
  const asked = ask({});
  expect(asked?.question).toContain('"Acme Studio"');
  // The text of the CMS does settle it, so the entry is one that the fields below could settle by mistake.
  expect(ask({ cms: "Acme Studio" })).toBeUndefined();
  for (const field of ["frameworkId", "backendId", "cmsId", "commerceId", "hostingId", "runtime"]) {
    expect(ask({ [field]: "acme-studio" }), field).toEqual(asked);
  }
  expect(ask({}, "acme-studio")).toEqual(asked);
});

describe("the hosting-conflict gap", () => {
  const SHOP_ONLY = ["Online shop", "Contact form"];
  const typed = (
    type: ProjectBrief["project"]["type"],
    constraints: Constraints,
    features = ["Contact form"],
    purpose = "Company website",
  ): ProjectPlan =>
    buildPlan(
      {
        project: { name: "Test", purpose, type },
        goals: { primaryOutcome: "More customers" },
        audience: { primary: "Local customers" },
        features,
        constraints,
      },
      options,
    );

  /** A shop on GitHub Pages, which blocks, with other fields of the brief changed. */
  const shopWith = (fields: Partial<ProjectBrief>): ProjectPlan =>
    buildPlan({ ...plan({ hosting: "GitHub Pages", mustUse: ["Stripe"] }, SHOP_ONLY).brief, ...fields }, options);

  it.each<[string, ProjectPlan]>([
    ["a feature that is plainly a shop", plan({ hosting: "GitHub Pages" }, SHOP_ONLY)],
    ["empty notes", shopWith({ notes: "" })],
    ["blank notes", shopWith({ notes: " \n" })],
    ["other fields that name no other place", shopWith({ business: { name: "Kubki", existingWebsite: "https://kubki.pl" } })],
    ["the same in Polish", plan({ hosting: "hosting statyczny" }, ["Sklep internetowy"])],
    ["the project type of a shop", typed("e-commerce", { hosting: "GitLab Pages" })],
    ["the project type of a web application", typed("web-application", { hosting: "S3" })],
    ["everything else is plain", plan({ hosting: "GitHub Pages" }, ["Online shop with checkout", "Customer accounts", "Online payments", "Blog", "About us"])],
    ["a payment provider and the framework beside it", plan({ hosting: "GitHub Pages", mustUse: ["Stripe"], preferredStack: "Next.js" }, SHOP_ONLY)],
  ])("blocks when the client himself needs a server and the hosting has none: %s", (_, made) => {
    const found = gap(made, "hosting-conflict");
    expect(found).toMatchObject({ severity: "blocking", field: "constraints.hosting" });
    expect(found).not.toHaveProperty("assumption");
    expect(found?.question).toMatch(/^The hosting \("[^"]+"\) cannot run the planned site\. The plan builds /);
    expect(found?.question).toMatch(/, which needs a Node\.js server\. Which applies: this hosting, or what needs the server\?$/);
    expect(made.readiness).toBe("blocked");
    expect(made.blockingQuestions).toContain(found?.question);
    expect(gap(made, "hosting")).toBeUndefined();
  });

  // Every one of these was a wrong block in an earlier version, or stands for one.
  it.each<[string, ProjectPlan]>([
    ...[
      "Member login area", "Membership information", "Membership page", "Account manager contact details",
      "Login button to our app", "Client login (link to external system)", "Przycisk logowania do naszej aplikacji",
      "Panel klienta (link)", "Logowanie do dziennika elektronicznego (link)", "Pricing with sign up button to our app",
      "Link to the existing customer portal", "Link to our online shop", "Webshop (separate Shopify store)",
      "Online shop hosted elsewhere", "Przekierowanie do sklepu internetowego", "Sklep zewnętrzny", "Sklep Allegro",
      "Online donations by card", "Online payments", "Customer accounts",
      "Donation button (PayPal)", "Stripe payment link", "Online shop with card payments",
    ].map((feature): [string, ProjectPlan] => [feature, plan({ hosting: "GitHub Pages" }, ["Contact form", feature])]),
    ...[
      "VPS", "Own server", "Our server", "OVH", "AWS", "Netlify", "Heroku for backend", "Render", "Railway", "Firebase",
      "Supabase", "Our own API", "Node.js API on Render", "Google Cloud", "Django", "WooCommerce", "Shopify Payments",
    ].map((entry): [string, ProjectPlan] => [
      `${entry} in constraints.mustUse`,
      plan({ hosting: "GitHub Pages", mustUse: [entry] }, SHOP_ONLY),
    ]),
    ...[
      "React with Express API on Render", "React and Supabase", "Next.js on Vercel", "Next.js with Laravel API",
      "Headless WordPress", "Headless Shopify", "PrestaShop",
    ].map((preferredStack): [string, ProjectPlan] => [
      `${preferredStack} as preferred stack`,
      plan({ hosting: "GitHub Pages", preferredStack }, SHOP_ONLY),
    ]),
    ...[
      ["Webshop (separate Shopify store)"], ["Online shop via Ecwid"], ["Snipcart cart and checkout"],
      ["Sklep przez Ecwid", "Galeria"], ["Product catalogue", "Link to our Allegro shop"], ["Online shop hosted elsewhere"],
      ["Online shop", "Payments via Snipcart"], ["Sklep internetowy", "Koszyk i płatności przez Snipcart"],
      ["Online shop", "Back end on our own server"], ["Sklep internetowy", "Backend na osobnym serwerze VPS"],
      ["Online shop", "API hosted on Render"], ["Online shop", "Back end on Netlify"], ["Online shop", "Blog from a headless CMS"],
    ].map((features): [string, ProjectPlan] => [`a shop with ${features.join(", ")}`, typed("e-commerce", { hosting: "GitHub Pages" }, features)]),
    ...[
      ["Single-page app using our existing REST API"], ["Front end for our API"], ["Dashboard with data from Supabase"],
      ["Calculator running fully in the browser, no server"], ["Login through Firebase Auth", "Data in Firestore"],
      ["Supabase back end", "Task list"], ["Panel klienta, API na naszym serwerze"], ["Search over our back-end"],
    ].map((features): [string, ProjectPlan] => [`an application with ${features.join(", ")}`, typed("web-application", { hosting: "GitHub Pages" }, features)]),
    ...[
      "Shop built in Shopify", "Shop whose back end runs already", "Sklep, backend działa już", "Front-end of our shop",
      "Frontend sklepu", "Headless shop", "Static site for our existing shop API", "Shop on our office server",
      "Sklep na naszym serwerze", "Shop hosted by Ecwid", "Shop that runs on Netlify",
    ].map((purpose): [string, ProjectPlan] => [`the purpose "${purpose}"`, typed("e-commerce", { hosting: "GitHub Pages" }, ["Blog"], purpose)]),
    ...([
      { project: { name: "Landing page for our Shopify shop", purpose: "Company website" } },
      { goals: { primaryOutcome: "More orders in our Shopify store" } },
      { goals: { primaryOutcome: "Więcej zamówień", kpis: ["zamówienia w PrestaShopie"] } },
      { audience: { primary: "Customers of our Shopify store" } },
      { business: { brandContext: "Handmade mugs.\nShopify runs the shop itself." } },
      { business: { brandContext: "Today the site is in D:\\netlify." } },
      { features: ["Online shop\nEcwid"] },
      { business: { brandContext: "Kubki\n\tNetlify" } },
      { business: { existingWebsite: "https://kubki.myshopify.com" } },
      ...[
        "Shop on Etsy", "Sklep na Amazonie", "Website for our Allegro shop", "Sklep na eBayu", "Sklep na OLX-ie", "Vinted shop",
        "Landing page for our Facebook shop", "Sprzedajemy przez Instagram", "Nakładka do backendu sklepu", "Front-endy sklepu",
      ].map((purpose) => ({ project: { name: "Test", purpose } })),
    ] satisfies Partial<ProjectBrief>[]).map((fields): [string, ProjectPlan] => [JSON.stringify(fields), shopWith(fields)]),
    ["a server framework on its own", typed("web-application", { hosting: "Netlify", preferredStack: "WordPress" })],
  ])("only asks when the need for a server is not certain or may be met elsewhere: %s", (_, made) => {
    expect(gap(made, "hosting-conflict")).toMatchObject({
      severity: "important",
      question: expect.stringMatching(
        / cannot run the planned site\. The plan builds .*, which needs .*server\. Does that part stand elsewhere, is it only a link, or is another hosting meant\?$/,
      ) as string,
      assumption: expect.stringContaining("It is not assumed that") as string,
    });
    expect(made.blockingQuestions.filter((question) => question.includes("cannot run"))).toEqual([]);
  });

  it("only asks when there are notes, which may say anything", () => {
    const { brief } = plan({ hosting: "GitHub Pages" }, SHOP_ONLY);
    for (const notes of ["Our store runs on Shopify.", "The shop itself is an Ecwid widget.", "Backend działa już na naszym serwerze."]) {
      expect(gap(buildPlan({ ...brief, notes }, options), "hosting-conflict")?.severity, notes).toBe("important");
    }
  });

  it("a host of constraints.mustUse only asks", () => {
    const found = gap(plan({ mustUse: ["GitHub Pages"] }, SHOP_ONLY), "hosting-conflict");
    expect(found).toMatchObject({ severity: "important", field: "constraints.mustUse" });
  });

  it.each<[Constraints, string[], string]>([
    [{ hosting: "home.pl" }, SHOP, "needs a Node.js server"], // sells several kinds
    [{ hosting: "hosting współdzielony" }, ACCOUNTS, "Next.js (App Router) with user-accounts, which needs a Node.js server"],
    [{ hosting: "S3 on our server" }, SHOP, "needs a Node.js server"],
    [{ hosting: "GitHub Pages or Vercel" }, SHOP, "needs a Node.js server"],
    [{ hosting: "GitHub Pages for now" }, SHOP, "needs a Node.js server"],
    [{ hosting: "Vercel", preferredStack: "WordPress" }, ["Contact form"], "needs a PHP server"],
    [{ hosting: "home.pl", preferredStack: "Phoenix" }, ["Contact form"], "needs an Elixir server"],
    [{ hosting: "home.pl", preferredStack: "Hugo" }, ACCOUNTS, "needs a server"],
    [{ hosting: "shared hosting", preferredStack: "Next.js with Laravel" }, ACCOUNTS, "needs a PHP server and a Node.js server"],
    // The engine does not know what the framework needs, or the client names only a language, a shop or a CMS.
    [{ hosting: "Vercel", preferredStack: "TYPO3" }, ACCOUNTS, "The plan builds TYPO3 with user-accounts, which may need a server of its own"],
    [{ hosting: "shared hosting", preferredStack: "Node.js" }, ["Contact form"], "may need a server of its own"],
    [{ hosting: "GitHub Pages", preferredStack: "PHP and MySQL" }, ["Contact form"], "may need a server of its own"],
    [{ hosting: "Vercel", preferredStack: "PrestaShop" }, SHOP, "may need a server of its own"],
    [{ hosting: "Cloudflare Pages", preferredStack: "PHP and MySQL" }, ["Contact form"], "may need a server of its own"],
    [{ hosting: "Vercel", preferredStack: "Strapi" }, ["Blog"], "may need a server of its own"],
    [{ hosting: "home.pl", preferredStack: "Wix with Django" }, ACCOUNTS, "needs a Python server"],
  ])("asks whether a hosting that may run the site does: %j with %j", (constraints, features, need) => {
    const found = gap(plan(constraints, features), "hosting-conflict");
    expect(found?.severity).toBe("important");
    expect(found?.question).toMatch(new RegExp(`^Does the hosting \\("${constraints.hosting}"\\) run the planned site\\? The plan builds `));
    expect(found?.question).toContain(`${need}.`);
  });

  it("a site builder beside a server framework does not hide what the server needs", () => {
    expect(gap(plan({ hosting: "GitHub Pages", preferredStack: "Wix with Django" }, ACCOUNTS), "hosting-conflict")?.question).toContain(
      "cannot run the planned site. The plan builds Wix with Django with user-accounts, which needs a Python server.",
    );
  });

  it("a platform that hosts itself says nothing about a server", () => {
    expect(KNOWN_PLATFORMS.filter(({ hosted, server }) => hosted === true && server !== undefined)).toEqual([]);
  });

  it("the platforms that only host what is built in them are pinned", () => {
    expect(SITE_HOSTS.map(({ name }) => name).join(" ")).toBe(
      "Shopify BigCommerce Shoper IdoSell Wix Squarespace Webflow WordPress.com Weebly Jimdo Webnode WebWave Framer Blogger",
    );
  });

  it.each<[Constraints, string[], string]>([
    [{ hosting: "Wix" }, ["Contact form"], "Wix"],
    [{ hosting: "Hosting: Squarespace (Pro plan)" }, ["Contact form"], "Squarespace"],
    [{ hosting: "WordPress.com" }, ACCOUNTS, "WordPress.com"],
    [{ hosting: "Shopify", preferredStack: "Next.js + Shopify" }, SHOP, "Shopify"],
  ])("asks when the hosting is a platform the site is not built in: %j with %j", (constraints, features, platform) => {
    const made = plan(constraints, features);
    expect(made.stack.hostingId).toBeNull();
    expect(gap(made, "hosting-conflict")).toMatchObject({
      severity: "important",
      question: `Which hosting is meant by "${constraints.hosting}"? ${platform} only hosts what is built in it, and the plan builds ${made.stack.framework}.`,
    });
  });

  it("an important one stands before the optional gaps", () => {
    const { gaps } = plan({ hosting: "home.pl" }, SHOP);
    const at = gaps.findIndex(({ id }) => id === "hosting-conflict");
    expect(gaps[at]?.severity).toBe("important");
    expect(gaps.slice(0, at).map(({ severity }) => severity)).not.toContain("optional");
    expect(gaps.slice(at).map(({ severity }) => severity)).toContain("optional");
  });

  it.each<[Constraints, string[]]>([
    [{}, SHOP], // the hosting gap asks
    // Static files run anywhere, also on a host the engine does not know or cannot tell.
    [{ hosting: "GitHub Pages" }, ["Contact form", "Blog"]],
    [{ hosting: "home.pl" }, ["Contact form"]],
    [{ hosting: "static hosting on our server" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "SvelteKit" }, ["Contact form"]],
    // Also not for a stack the engine does not know, for which the generator asks.
    ...["HTML, CSS, JS", "statyczny HTML", "HTML5 + Bootstrap", "JAMstack", "Docusaurus", "dowolny", "TYPO3"].map(
      (preferredStack): [Constraints, string[]] => [{ hosting: "GitHub Pages", preferredStack }, ["Contact form"]],
    ),
    // A site builder that is left, refused or beside the hosting.
    ...["Vercel (we are leaving Wix)", "Migrating from Wix to Netlify", "Vercel, not Webflow", "Netlify; shop on Shopify"].map(
      (hosting): [Constraints, string[]] => [{ hosting }, ["Contact form"]],
    ),
    // Built in a platform that hosts it itself.
    [{ hosting: "GitHub Pages", preferredStack: "Wix" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "Wix" }, ACCOUNTS],
    [{ hosting: "home.pl", preferredStack: "Shopify" }, SHOP_ONLY],
    [{ hosting: "GitHub Pages" }, ["Contact form", "Social media accounts"]],
    [{ hosting: "GitHub Pages" }, ["Contact form", "Konto na Instagramie"]],
    [{ hosting: "Vercel" }, SHOP],
    [{ hosting: "Netlify" }, ACCOUNTS],
    [{ hosting: "Cloudflare Pages" }, ["Online donations by card"]],
    [{ hosting: "Vercel", preferredStack: "Django" }, ["Contact form"]],
    [{ hosting: "shared hosting", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "własny serwer", mustUse: ["Django"] }, SHOP],
    [{ hosting: "AWS Frankfurt" }, SHOP],
    [{ hosting: "Wix", preferredStack: "Wix" }, ["Contact form"]],
    [{ hosting: "Webnode", preferredStack: "Webnode" }, ["Contact form"]],
    [{ hosting: "Webflow", mustUse: ["Webflow"] }, ["Contact form", "Blog"]],
    [{ hosting: "WordPress.com", mustUse: ["WordPress"] }, ["Blog"]],
    [{ hosting: "GitHub Pages", preferredStack: "Shopify with Tailwind CSS" }, ["Contact form"]],
    [{ hosting: "Shopify", preferredStack: "Shopify" }, ["Contact form"]],
    [{ hosting: "Shopify", preferredStack: "Shopify" }, SHOP],
    [{ hosting: "WordPress.com", preferredStack: "WordPress" }, ["Contact form"]],
    // Both parts run there.
    [{ hosting: "VPS", preferredStack: "Next.js with Laravel" }, ACCOUNTS],
    [{ hosting: "Vercel", preferredStack: "Next.js with Django" }, ACCOUNTS],
    // The front end is hosted by its platform.
    [{ hosting: "shared hosting", preferredStack: "Wix with Laravel" }, ACCOUNTS],
    // Only known tools, a language or a platform that the table of hosts knows to run there.
    [{ hosting: "GitHub Pages", preferredStack: "TypeScript, no PHP" }, ["Contact form"]],
    [{ hosting: "VPS", preferredStack: "TYPO3" }, SHOP],
    [{ hosting: "Vercel", preferredStack: "Node.js" }, ["Contact form"]],
    [{ hosting: "shared hosting", preferredStack: "PrestaShop" }, SHOP],
    [{ hosting: "shared hosting", preferredStack: "PrestaShop, not Strapi" }, ["Contact form"]],
    [{ hosting: "shared hosting", preferredStack: "PHP and MySQL, no Node.js" }, ["Contact form"]],
    // A CMS that is a hosted service or only files.
    [{ hosting: "GitHub Pages", preferredStack: "Contentful" }, ["Blog"]],
    [{ hosting: "Netlify", preferredStack: "Sanity" }, ["Blog"]],
    [{ hosting: "Netlify", preferredStack: "Storyblok" }, ["Blog"]],
    [{ hosting: "GitHub Pages", preferredStack: "Decap CMS" }, ["Blog"]],
    [{ hosting: "GitHub Pages", preferredStack: "Keystatic" }, ["Blog"]],
    // Asked about by preferred-stack-unclear.
    [{ hosting: "GitHub Pages", preferredStack: "Currently on WordPress and PHP" }, ["Contact form"]],
  ])("does not arise: %j with %j", (constraints, features) => {
    expect(gap(plan(constraints, features), "hosting-conflict")).toBeUndefined();
  });

  it("stands next to a stack conflict, which it does not replace", () => {
    const made = plan({ preferredStack: "SvelteKit", mustUse: ["Next.js", "Stripe"], hosting: "GitHub Pages" }, SHOP_ONLY);
    expect(made.gaps.filter(({ severity }) => severity === "blocking").map(({ id }) => id)).toEqual([
      "preferred-stack-conflict",
      "hosting-conflict",
    ]);
  });
});

describe("a host required by constraints.mustUse", () => {
  it.each<[string, string]>([
    ["Vercel", "vercel"],
    ["GitHub Pages", "github-pages"],
    ["OVH shared hosting", "shared-hosting"],
    ["own server", "own-server"],
    ["VPS", "vps"],
    ["Hosting współdzielony", "shared-hosting"],
    ["Serwer dedykowany", "own-server"],
    ["Hosting na Vercelu", "vercel"],
  ])("%s is the hosting of the plan", (entry, hostingId) => {
    const made = plan({ mustUse: [entry] });
    expect(made.stack).toMatchObject({ hostingId, hosting: `${entry} (required by constraints.mustUse)` });
    expect(made.assumptions).toContain(`stack: ${entry} is required by constraints.mustUse and is the hosting.`);
    expect(gap(made, "hosting")).toBeUndefined();
    expect(gap(made, "must-use-unplanned")).toBeUndefined();
  });

  it.each([
    [["Cloudflare"]],
    [["Kubernetes"]],
    [["AWS"]],
    [["S3"]],
    [["Netlify Forms"]],
    [["Integration with Vercel"]],
    [["No Vercel"]],
    [["Vercel", "Netlify"]],
    [["Vercel", "Vercel hosting"]],
  ])("%j settles no hosting", (mustUse) => {
    const made = plan({ mustUse });
    expect(made.stack.hostingId).toBeNull();
    expect(gap(made, "hosting")).toBeDefined();
  });

  it("yields to constraints.hosting, and is asked about unless that names it", () => {
    const made = plan({ mustUse: ["Vercel"], hosting: "Netlify" });
    expect(made.stack).toMatchObject({ hosting: "Netlify", hostingId: "netlify" });
    expect(gap(made, "must-use-unplanned")?.question).toContain('"Vercel"');
    expect(gap(plan({ hosting: "OVH VPS", mustUse: ["VPS"] }), "must-use-unplanned")).toBeUndefined();
  });

  it("is no candidate for the payment provider, which still blocks", () => {
    expect(gap(plan({ mustUse: ["VPS"] }, SHOP), "payment-provider")?.severity).toBe("blocking");
    // Beside another hosting it is an entry like any other.
    expect(gap(plan({ mustUse: ["VPS"], hosting: "Vercel" }, SHOP), "payment-provider")?.severity).toBe("important");
  });
});

describe("the plan contract", () => {
  const made = plan({ hosting: "Vercel" }, SHOP);
  const parses = (change: object): boolean => ProjectPlanSchema.safeParse({ ...made, stack: { ...made.stack, ...change } }).success;

  it("requires each id, which may be null or one a later engine knows", () => {
    for (const field of ["frameworkId", "backendId", "cmsId", "commerceId", "hostingId"]) {
      expect(parses({ [field]: undefined }), field).toBe(false);
      expect(parses({ [field]: null }), field).toBe(true);
      expect(parses({ [field]: "a-later-platform" }), field).toBe(true);
      expect(parses({ [field]: "Next.js" }), field).toBe(false);
    }
    expect(parses({ runtime: "edge" })).toBe(false);
  });
});
