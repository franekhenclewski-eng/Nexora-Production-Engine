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
import { platformId } from "../src/knowledge/platforms.js";
import { providerIds } from "../src/knowledge/providers.js";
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
  ])("%j with a shop: commerce platform %s, also as the provider of its account", (constraints, commerceId) => {
    const made = plan(constraints, SHOP);
    expect(made.stack.commerceId).toBe(commerceId);
    expect(provider(made, "commerce-platform-account")).toBe(commerceId);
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
    ["newsletter-provider", {}, ["Newsletter via Mailchimp, not Brevo"], "mailchimp"],
    ["live-chat-provider", {}, ["Live chat via Crisp"], "crisp-chat"],
    ["analytics-account", {}, ["GA4 analytics"], "google-analytics"],
    ["form-email-delivery", {}, ["Contact form with HubSpot"], "hubspot"],
    ["hosting-account", { hosting: "Netlify" }, SHOP, "netlify"],
    ["hosting-account", { hosting: "Client's own VPS (OVH)" }, SHOP, null],
    ["domain-and-dns", {}, SHOP, null],
  ])("%s with %j and %j: %s", (id, constraints, features, expected) => {
    expect(provider(plan(constraints, features), id)).toBe(expected);
  });
});

describe("the id of the hosting", () => {
  it.each<[string, string | null]>([
    ["GitHub Pages for now", "github-pages"],
    ["Cloudflare", "cloudflare"],
    ["AWS Frankfurt", "aws"],
    ["OVH VPS", "vps"],
    ["home.pl", null],
    ["home.pl + Cloudflare", null],
    ["home.pl, DNS at Cloudflare", null],
    ["GitHub Pages or Vercel", null],
    ["No GitHub Pages", null],
  ])("%s: %s", (hosting, id) => {
    expect(plan({ hosting }).stack.hostingId).toBe(id);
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
  it.each<[Constraints, string[], RegExp]>([
    [{ hosting: "GitHub Pages" }, SHOP, /needs a Node\.js server, and GitHub Pages only serves static files/],
    [{ hosting: "GitHub Pages" }, ACCOUNTS, /Next\.js \(App Router\) with user-accounts/],
    [{ hosting: "GitLab Pages" }, ["Online donations by card"], /Astro with payments/],
    [{ hosting: "hosting statyczny" }, SHOP, /only serves static files/],
    [{ hosting: "GitHub Pages / GitLab Pages" }, SHOP, /GitHub Pages only serves static files, GitLab Pages only/],
    [{ hosting: "GitHub Pages", mustUse: ["Django"] }, ["Contact form"], /builds Django, which needs a Python server/],
    [{ hosting: "Netlify", preferredStack: "WordPress" }, ["Contact form"], /needs a PHP server, and Netlify does not run one/],
    [{ hosting: "GitHub Pages", preferredStack: "Hugo" }, ACCOUNTS, /needs a server, and GitHub Pages/],
  ])("blocks when the hosting cannot run the site: %j with %j", (constraints, features, question) => {
    const made = plan(constraints, features);
    const found = gap(made, "hosting-conflict");
    expect(found).toMatchObject({ severity: "blocking", field: "constraints.hosting" });
    expect(found).not.toHaveProperty("assumption");
    expect(found?.question).toMatch(question);
    expect(made.readiness).toBe("blocked");
    expect(made.blockingQuestions).toContain(found?.question);
    expect(gap(made, "hosting")).toBeUndefined();
  });

  it.each<[Constraints, string[]]>([
    [{ hosting: "home.pl" }, SHOP], // sells several kinds
    [{ hosting: "OVH shared hosting" }, SHOP], // PHP; some plans run Node.js as well
    [{ hosting: "hosting współdzielony" }, ACCOUNTS],
    [{ hosting: "Vercel", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "home.pl", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "No GitHub Pages" }, SHOP],
    [{ hosting: "GitHub Pages for now" }, SHOP],
    // The back end may stand elsewhere than the front end.
    [{ hosting: "Netlify", preferredStack: "Next.js with Laravel API" }, ["Contact form"]],
    [{ hosting: "Netlify", preferredStack: "Headless WordPress" }, ["Contact form"]],
    // More than the hosting, or an unknown host next to a known one.
    [{ hosting: "home.pl, DNS at Cloudflare" }, SHOP],
    [{ hosting: "home.pl + Vercel" }, SHOP],
    [{ hosting: "S3 and Lambda" }, SHOP],
    [{ hosting: "Vercel, later GitHub Pages" }, ACCOUNTS],
    // The engine does not know what the framework needs, also where the site itself could be static.
    [{ hosting: "GitHub Pages", preferredStack: "TYPO3" }, ["Contact form"]],
    [{ hosting: "Vercel", preferredStack: "TYPO3" }, SHOP],
    [{ hosting: "home.pl", preferredStack: "TYPO3" }, ["Contact form"]],
  ])("asks when it is not certain: %j with %j", (constraints, features) => {
    const found = gap(plan(constraints, features), "hosting-conflict");
    expect(found?.severity).toBe("important");
    expect(found?.question).toContain(`"${constraints.hosting}"`);
    expect(found?.assumption).toContain("It is not assumed that");
  });

  it.each<[Constraints, string[]]>([
    [{}, SHOP], // the hosting gap asks
    // Static files run anywhere, also on a host the engine does not know.
    [{ hosting: "GitHub Pages" }, ["Contact form", "Blog"]],
    [{ hosting: "home.pl" }, ["Contact form"]],
    [{ hosting: "OVH shared hosting" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "SvelteKit" }, ["Contact form"]],
    [{ hosting: "Vercel" }, SHOP],
    [{ hosting: "Netlify" }, ACCOUNTS],
    [{ hosting: "Cloudflare Pages" }, ["Online donations by card"]],
    [{ hosting: "Vercel", preferredStack: "Django" }, ["Contact form"]],
    [{ hosting: "shared hosting", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "Client's own VPS (OVH)" }, SHOP],
    [{ hosting: "własny serwer", mustUse: ["Django"] }, SHOP],
    [{ hosting: "GitHub Pages or Vercel" }, SHOP],
    [{ hosting: "Cloudflare" }, SHOP],
    [{ hosting: "AWS Frankfurt" }, SHOP],
    // Only known tools; the engine follows its rules for the rest.
    [{ hosting: "GitHub Pages", preferredStack: "TypeScript and Tailwind CSS" }, ["Contact form"]],
    [{ hosting: "VPS", preferredStack: "TYPO3" }, SHOP],
    // Asked about by preferred-stack-unclear.
    [{ hosting: "GitHub Pages", preferredStack: "Currently on Wix" }, ["Contact form"]],
  ])("does not arise: %j with %j", (constraints, features) => {
    expect(gap(plan(constraints, features), "hosting-conflict")).toBeUndefined();
  });

  it("stands next to a stack conflict, which it does not replace", () => {
    const made = plan({ preferredStack: "SvelteKit", mustUse: ["Next.js"], hosting: "GitHub Pages" }, ACCOUNTS);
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
    ["Cloudflare hosting", "cloudflare"],
  ])("%s is the hosting of the plan", (entry, hostingId) => {
    const made = plan({ mustUse: [entry] });
    expect(made.stack).toMatchObject({ hostingId, hosting: `${entry} (required by constraints.mustUse)` });
    expect(made.assumptions).toContain(`stack: ${entry} is required by constraints.mustUse and is the hosting.`);
    expect(gap(made, "hosting")).toBeUndefined();
    expect(gap(made, "must-use-unplanned")).toBeUndefined();
  });

  it("is checked like constraints.hosting", () => {
    expect(gap(plan({ mustUse: ["GitHub Pages"] }, ACCOUNTS), "hosting-conflict")).toMatchObject({
      severity: "blocking",
      field: "constraints.mustUse",
    });
  });

  it.each([["Cloudflare"], ["Docker"], ["AWS"], ["Netlify Forms"], ["Vercel Analytics"], ["Integration with Vercel"], ["Vercel", "Netlify"]])(
    "%s settles no hosting",
    (...mustUse) => {
      const made = plan({ mustUse });
      expect(made.stack.hostingId).toBeNull();
      expect(gap(made, "hosting")).toBeDefined();
    },
  );

  it("yields to constraints.hosting, and is then asked about", () => {
    const made = plan({ mustUse: ["Vercel"], hosting: "Netlify" });
    expect(made.stack).toMatchObject({ hosting: "Netlify", hostingId: "netlify" });
    expect(gap(made, "must-use-unplanned")?.question).toContain('"Vercel"');
  });

  it("is no candidate for the payment provider, which still blocks", () => {
    expect(gap(plan({ mustUse: ["VPS"] }, SHOP), "payment-provider")?.severity).toBe("blocking");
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
