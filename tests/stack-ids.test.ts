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
import { HOST_PAIRS, hostId, hostRuns, isHostingProvider, KNOWN_HOSTS } from "../src/knowledge/hosting.js";
import { KEBAB_CASE_ID } from "../src/knowledge/identifiers.js";
import { KNOWN_PLATFORMS, platformId, SITE_HOSTS } from "../src/knowledge/platforms.js";
import { providerIds, providerTermId } from "../src/knowledge/providers.js";
import { clientHostId, hostingFit } from "../src/stack/hosting.js";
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

  it.each(["headless CMS like Sanity", "like Shopify", "Shopify-like shop", "WordPress-like CMS"])(
    "%s names an example: no id, and the plan asks",
    (preferredStack) => {
      const made = plan({ preferredStack }, [...SHOP, "Blog"]);
      expect(made.stack).toMatchObject({ cmsId: null, commerceId: null });
      expect(made.stack.frameworkId).not.toBe("wordpress");
      expect(gap(made, "preferred-stack-unclear")?.question).toContain(preferredStack);
    },
  );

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
    ["newsletter-provider", {}, ["Newsletter via Mailchimp, not Brevo"], "mailchimp"],
    ["live-chat-provider", {}, ["Live chat via Crisp"], "crisp-chat"],
    ["analytics-account", {}, ["GA4 analytics"], "google-analytics"],
    ["form-email-delivery", {}, ["Contact form with HubSpot"], "hubspot"],
    ["hosting-account", { hosting: "Netlify" }, SHOP, "netlify"],
    ["hosting-account", { hosting: "Client's own VPS (OVH)" }, SHOP, null],
    ["domain-and-dns", {}, SHOP, null],
    ["payment-provider-account", { mustUse: ["Autopay (Blue Media)"] }, SHOP, "autopay"],
    // Settled by one entry, suggested by another.
    ["payment-provider-account", { mustUse: ["Stripe"] }, ["Online shop, payments e.g. Stripe"], "stripe"],
    ["payment-provider-account", { mustUse: ["PayU"] }, ["Online shop, payments e.g. Stripe"], null],
  ])("%s with %j and %j: %s", (id, constraints, features, expected) => {
    expect(provider(plan(constraints, features), id)).toBe(expected);
  });

  it.each([
    "Stripe or another provider",
    "Stripe or Acme Pay",
    "Stripe (or similar)",
    "Stripe, or another provider",
    "Stripe, Acme Pay or similar",
    "Stripe lub inny operator",
    "Acme Pay or Stripe",
    "Stripe / Acme Pay",
    "Stripe?",
    "Payments, e.g. Stripe",
    "Payments (e.g. Stripe)",
    "Płatności np. przez Stripe",
    "A provider such as Stripe",
    "Preferably Stripe",
    // Refused, left or only the current one.
    "anything but Stripe",
    "any provider except Stripe",
    "avoid Stripe",
    "wszystko oprócz Stripe",
    "dowolny operator poza Stripe",
    "zamiast Stripe",
    "rezygnujemy ze Stripe",
    "obecnie Stripe, szukamy nowego operatora",
    "from Stripe to our own system",
    "Stripe nie wchodzi w grę",
    "Stripe is too expensive",
    "not only Stripe",
    "Stripe odpada",
    "using Stripe, leaving it in March",
    "Stripe, od marca nowy operator",
    "obecnie przez Stripe",
    "we have Stripe, looking for a cheaper one",
    "mamy Stripe, szukamy tańszego",
    "mamy Stripe, potrzebny zamiennik",
    "chyba przez Stripe",
    // Only considered, also where the doubt follows the name.
    "Stripe for now",
    "Stripe tylko na start",
    "Stripe maybe",
    "Stripe perhaps",
    "Stripe if possible",
    "Stripe, jeśli możliwe",
    "Stripe (optional)",
    "Stripe (for example)",
    "Stripe, for example",
    "Stripe - to be confirmed",
    "Stripe (to be decided)",
    "Stripe (tbc)",
    "Stripe (do ustalenia)",
    "Stripe later",
    "Prefer Stripe",
    "Stripe-like provider",
    "compatible with Stripe",
    // One of several.
    "either Stripe or Acme Pay",
    "one of: Stripe, Acme Pay",
    "Stripe payments or Acme Pay",
    "Stripe and/or Acme Pay",
    "Stripe, Acme Pay or Foo Pay",
    "Stripe vs Acme Pay",
    // A word beside the name that no list knows.
    "client dislikes Stripe",
  ])("%s leaves the provider open, and the reason quotes it", (entry) => {
    const account = plan({ mustUse: [entry] }, SHOP).dependencies.find(({ id }) => id === "payment-provider-account");
    expect(account?.providerId).toBeNull();
    expect(account?.reason).toContain(entry);
  });

  it.each([
    "Stripe",
    "Stripe (cards or BLIK)",
    "Stripe payments by card or BLIK",
    "Płatności kartą lub BLIK przez Stripe",
    "Card or wallet payments via Stripe",
    "Stripe instead of PayU or Tpay",
    "Migrate from PayU to Stripe",
    "Stripe, delivery by courier or pickup point",
    // An "or" or a slash about something else.
    "Stripe with Apple Pay or Google Pay",
    "Stripe (cards, Apple Pay or BLIK)",
    "Stripe, Apple Pay or Google Pay",
    "Stripe for one-time or recurring payments",
    "Stripe with PLN or EUR payments",
    "Stripe (https://stripe.com)",
    "https://www.stripe.com/pl",
    "Stripe, nie PayU",
    "Stripe bez PayPal",
    "bramka płatnicza Stripe",
    "konto Stripe klienta",
    "Must be Stripe",
  ])("%s settles on Stripe", (entry) => {
    expect(provider(plan({ mustUse: [entry] }, SHOP), "payment-provider-account")).toBe("stripe");
  });

  it("the same holds for the other providers", () => {
    expect(provider(plan({}, ["Booking with Calendly or similar"]), "booking-provider")).toBeNull();
    expect(provider(plan({}, ["Newsletter, for example Mailchimp"]), "newsletter-provider")).toBeNull();
  });

  it.each<[string, string, string | null]>([
    ["booking-provider", "Booking via Calendly for online or phone consultations", "calendly"],
    ["booking-provider", "Booking with Cal.com, cancel or reschedule", "cal-com"],
    ["booking-provider", "Booking via Calendly (calendly.com/studio)", "calendly"],
    ["booking-provider", "Booking via Calendly with preferred time selection", "calendly"],
    ["booking-provider", "Booking via calendly.com/studio", "calendly"],
    ["booking-provider", "Booking via cal.com/studio", "cal-com"],
    ["booking-provider", "Rezerwacja przez Calendly, klient może anulować", "calendly"],
    ["booking-provider", "Rezerwacja wizyt online lub telefonicznie przez Booksy", "booksy"],
    ["booking-provider", "System rezerwacji Profitroom", "profitroom"],
    ["booking-provider", "Online booking, currently Calendly, we want something else", null],
    ["booking-provider", "Rezerwacja, jeśli możliwe przez Calendly", null],
    ["booking-provider", "Our own booking, Calendly is too limited", null],
    ["newsletter-provider", "Newsletter via Mailchimp with single or double opt-in", "mailchimp"],
    ["newsletter-provider", "Newsletter via Brevo in Polish or English", "brevo"],
    ["newsletter-provider", "Newsletter Mailchimp", "mailchimp"],
    ["newsletter-provider", "Newsletter w Mailchimpie", "mailchimp"],
    ["newsletter-provider", "Newsletter, anything but Mailchimp", null],
    ["newsletter-provider", "Newsletter przez Mailchimpa lub coś tańszego", null],
    ["newsletter-provider", "Newsletter, import subscribers from Mailchimp", null],
    ["form-email-delivery", "Contact form via Formspree with e-mail or phone", "formspree"],
    ["form-email-delivery", "Formularz kontaktowy Typeform", "typeform"],
    ["form-email-delivery", "Contact form with Formspree?", null],
    ["analytics-account", "Analytics with Plausible, daily/weekly reports", "plausible"],
    ["analytics-account", "Analytics (Plausible preferred)", null],
    ["live-chat-provider", "Live chat via Tidio, leave a message when offline", "tidio"],
    ["live-chat-provider", "Live chat, currently Intercom", null],
    ["live-chat-provider", "Live chat, answers via Crisp", "crisp-chat"],
  ])("%s with %s: %s", (id, feature, expected) => {
    expect(provider(plan({}, [feature]), id)).toBe(expected);
  });
});

describe("the id of the hosting", () => {
  it.each<[string, string]>([
    ["Cloudflare", "cloudflare"],
    ["AWS Frankfurt", "aws"],
    ["AWS, Frankfurt", "aws"],
    ["AWS EC2", "aws"],
    ["Amazon EC2", "aws"],
    ["EC2", "aws"],
    ["OVH VPS", "vps"],
    ["VPS, OVH", "vps"],
    ["DigitalOcean VPS", "vps"],
    ["Vercel (free tier)", "vercel"],
    ["GitHub Pages only", "github-pages"],
    // Two hosts of which one is a product of the other, or a kind of hosting that the other offers (HOST_PAIRS).
    ["S3 on AWS", "amazon-s3"],
    ["S3 (AWS)", "amazon-s3"],
    ["S3 on our AWS account", "amazon-s3"],
    ["Amazon Web Services S3", "amazon-s3"],
    ["static website hosting on S3 (AWS)", "amazon-s3"],
    ["static hosting on AWS", "static-hosting"],
    ["Docker on a VPS at AWS", "vps"],
    ["static hosting on Netlify", "netlify"],
    ["Static hosting (GitHub Pages)", "github-pages"],
    ["VPS on AWS", "vps"],
    ["własny serwer VPS", "vps"],
    ["Docker na VPS", "vps"],
    ["Kubernetes on AWS", "container-hosting"],
    // The address of a host.
    ["Vercel.com", "vercel"],
    ["https://vercel.com", "vercel"],
    ["https://www.netlify.com/", "netlify"],
    ["Vercel (vercel.com)", "vercel"],
    // Whose it is, the plan, the site, the software and the size of a server.
    ["Vercel Hobby", "vercel"],
    ["we already have a Vercel account", "vercel"],
    ["hosted by Vercel", "vercel"],
    ["Netlify with own domain", "netlify"],
    ["GitHub Pages with a custom domain", "github-pages"],
    ["S3 static website hosting", "amazon-s3"],
    ["existing VPS", "vps"],
    ["istniejący VPS", "vps"],
    ["VPS (Ubuntu 22.04)", "vps"],
    ["VPS with Node.js 20 and PostgreSQL", "vps"],
    ["VPS, 2 vCPU, 4 GB RAM", "vps"],
    ["VPS z OVH", "vps"],
    ["shared hosting with PHP 8 and MySQL", "shared-hosting"],
    ["hosting współdzielony z PHP i MySQL", "shared-hosting"],
    ["hosting z PHP i MySQL", "shared-hosting"],
    ["AWS (Frankfurt, eu-central-1)", "aws"],
    // Polish forms.
    ["hosting na Vercelu", "vercel"],
    ["na hostingu współdzielonym", "shared-hosting"],
    ["na hostingu statycznym", "static-hosting"],
    ["na własnym serwerze klienta", "own-server"],
    ["serwer dedykowany", "own-server"],
    ["na VPS-ie", "vps"],
  ])("%s: %s", (hosting, id) => {
    const made = plan({ hosting });
    expect(made.stack.hostingId).toBe(id);
    expect(gap(made, "hosting-conflict")).toBeUndefined();
  });

  it.each([
    // Refused, left or only the current one.
    "No GitHub Pages",
    "anything but Netlify",
    "any host except Vercel",
    "avoid Vercel",
    "leaving Vercel",
    "Moving away from GitHub Pages",
    "Currently on Netlify, need something new",
    "GitHub Pages for now",
    "zamiast Netlify",
    "wszystko oprócz Vercel",
    "dowolny poza Netlify",
    "rezygnujemy z Netlify, szukamy nowego hostingu",
    "z Vercela na Netlify",
    // Not certain, several, or another service.
    "GitHub Pages?",
    "GitHub Pages or Vercel",
    "Vercel or our hosting",
    "VPS or OVH",
    "Vercel, Netlify",
    "Vercel + AWS",
    "AWS, S3",
    "AWS/S3",
    "AWS Azure",
    "VPS, static hosting",
    "Cloudflare DNS",
    "home.pl, DNS at Cloudflare",
    "home.pl + Cloudflare",
    "home.pl, Vercel",
    // A server beside a host that is no part of it.
    "VPS with S3",
    "AWS with S3",
    "AWS EC2 S3",
    "own server with S3",
    "Docker with S3",
    "VPS with static hosting",
    "static hosting on own server",
    "S3 / AWS",
    "VPS with Cloudflare",
    "VPS (Cloudflare)",
    "own server (Cloudflare)",
    "Cloudflare VPS",
    "AWS Cloudflare",
    "Own server with Vercel",
    "GitHub Pages with own server",
    "GitHub Pages / GitLab Pages",
    // Another hosting without a name, or software that this host does not run.
    "GitHub Pages, our hosting",
    "GitHub Pages, server",
    "GitHub Pages and server",
    "S3 with PHP",
    "z VPS na home.pl",
    // The host is on another machine, which may be anything.
    "static hosting on our server",
    "GitHub Pages - our server",
    "GitHub Pages. Our server",
    "statyczny hosting (nasz serwer)",
    "hosting statyczny na serwerze klienta",
    "static hosting on client's cloud",
    "Cloudflare w naszym hostingu",
    // Three, of which two would do.
    "static hosting AWS Netlify",
    "Netlify static hosting on AWS",
    "static hosting on VPS on AWS",
  ])("%s: none, and the plan asks which one is meant, for a static site as well", (hosting) => {
    for (const features of [["Contact form"], ACCOUNTS]) {
      const made = plan({ hosting }, features);
      expect(made.stack.hostingId).toBeNull();
      expect(provider(made, "hosting-account")).toBeNull();
      expect(gap(made, "hosting-conflict")).toMatchObject({ severity: "important", field: "constraints.hosting" });
      expect(gap(made, "hosting-conflict")?.question).toMatch(
        features === ACCOUNTS ? /^Which hosting is meant by .* needs a Node\.js server\.$/ : /^Which hosting is meant by .* as static files\.$/,
      );
    }
  });

  // Pinned, so that a pair added to the table is a decision of its own.
  const PAIRS = [
    "amazon-s3 aws: narrow",
    "static-hosting aws azure: narrow",
    "static-hosting amazon-s3 github-pages gitlab-pages vercel netlify cloudflare: wide",
    "vps aws azure own-server: narrow",
    "container-hosting aws azure: narrow",
    "container-hosting vps own-server: wide",
  ];
  const settled = (first: string, second: string, joined: "on" | "beside" | "other"): string | null => {
    for (const [narrow = "", ...rest] of PAIRS.map((pair) => pair.split(" "))) {
      const wide = rest.map((id) => id.replace(":", "")).slice(0, -1);
      const [one, other] = narrow === first ? [first, second] : [second, first];
      if (narrow !== one || !wide.includes(other) || joined === "other" || (joined === "on" && one !== first)) continue;
      return rest.at(-1) === "narrow" ? one : other;
    }
    return null;
  };

  it("two hosts settle only for the pairs of the table and in the wordings that say so, whatever else joins them", () => {
    expect(HOST_PAIRS.map(({ narrow, wide, settles }) => `${narrow} ${wide.join(" ")}: ${settles}`)).toEqual(PAIRS);
    const joints = {
      on: ["# on #", "# na #", "# w #", "# in #", "# at #", "# (on #)", "# on our # account"],
      beside: ["# #", "# (#)", "# - #"],
      other: ["with", "z", "ze", "and", "i", "oraz", "or", "lub", "albo", "/", ",", ";", "+", "&", ":", "plus", "by", "via", "for", "from", "to", "instead of", "zamiast", "behind", "then", "\n"]
        .map((word) => `# ${word} #`),
    };
    const namesOf = (host: (typeof KNOWN_HOSTS)[number]): string[] =>
      [host.terms[0], host.ambiguousTerms?.at(-1)].filter((term) => term !== undefined).map((term) => term.replaceAll("*", ""));
    const wrong: string[] = [];
    let checked = 0;
    for (const first of KNOWN_HOSTS) {
      for (const second of KNOWN_HOSTS.filter((host) => host !== first)) {
        for (const [joined, forms] of Object.entries(joints) as ["on" | "beside" | "other", string[]][]) {
          for (const [form, one, two] of forms.flatMap((form) => namesOf(first).flatMap((one) => namesOf(second).map((two) => [form, one, two] as const)))) {
            const hosting = { text: form.replace("#", one).replace("#", two), field: "constraints.hosting" } as const;
            const expected = settled(hostId(first), hostId(second), joined);
            checked += 1;
            if (clientHostId(hosting) !== expected) wrong.push(`${hosting.text}: ${clientHostId(hosting)}, not ${expected}`);
            if (expected === null && hostingFit(hosting, "server", "Elixir").fit !== "unsettled") wrong.push(`${hosting.text}: judged`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(6000);
  });

  it("a host on or beside a machine or a cloud of the client's settles nothing, whatever joins them", () => {
    const joints = ["on", "na", "w", "in", "at", "(#)", "-", ",", ".", "/", "with", "z", "and", "i", "or", "lub", "+"];
    const settling: string[] = [];
    for (const host of KNOWN_HOSTS) {
      for (const name of [host.terms[0], host.ambiguousTerms?.at(-1)].filter((term) => term !== undefined).map((term) => term.replaceAll("*", ""))) {
        for (const other of ["our server", "naszym serwerze", "serwerze klienta", "our cloud"]) {
          for (const joint of joints) {
            const text = joint === "(#)" ? `${name} (${other})` : `${name} ${joint} ${other}`;
            if (clientHostId({ text, field: "constraints.hosting" }) !== null) settling.push(text);
          }
        }
      }
    }
    expect(settling).toEqual([]);
  });

  // A reading of the pair rule that the lead still confirms: Docker is no second host there, but software of the server.
  it("Docker is software on a VPS and on an own server only, and a hosting anywhere else", () => {
    const settling = ["with", "z", "and", "i", "oraz", "+", ","].flatMap((joint) =>
      KNOWN_HOSTS.filter((host) => hostId(host) !== "container-hosting").flatMap((host) => {
        const name = (host.terms[0] ?? host.ambiguousTerms?.at(-1) ?? "").replaceAll("*", "");
        const id = clientHostId({ text: `${name} ${joint} docker`, field: "constraints.hosting" });
        return id === null ? [] : [`${joint} ${id}`];
      }),
    );
    expect(settling).toEqual(["with", "z", "and", "i", "oraz", "+", ","].flatMap((joint) => [`${joint} vps`, `${joint} own-server`]));
  });

  it.each(["none", "brak", "n/a", "TBD", "to be decided", "do ustalenia", "brak, do ustalenia z klientem", "No hosting yet", "nie wiem", "any"])(
    "%s is no hosting: the hosting gap asks, and constraints.mustUse may give one",
    (hosting) => {
      const made = plan({ hosting }, ACCOUNTS);
      expect(made.stack.hostingId).toBeNull();
      expect(made.stack.hosting).toBe(plan({}, ACCOUNTS).stack.hosting);
      expect(gap(made, "hosting")).toBeDefined();
      expect(gap(made, "hosting-conflict")).toBeUndefined();
      expect(plan({ hosting, mustUse: ["Vercel"] }).stack.hostingId).toBe("vercel");
      // The rules only offer Netlify: that does not settle a requirement.
      expect(gap(plan({ hosting, mustUse: ["Netlify", "Vercel"] }), "must-use-unplanned")?.question).toContain('"Netlify"');
    },
  );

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
  it.each<[Constraints, string[], RegExp]>([
    [{ hosting: "GitHub Pages" }, SHOP, /needs a Node\.js server, and GitHub Pages only serves static files/],
    [{ hosting: "GitHub Pages" }, ACCOUNTS, /Next\.js \(App Router\) with user-accounts/],
    [{ hosting: "hosting statyczny" }, SHOP, /only serves static files/],
    [{ hosting: "GitHub Pages", mustUse: ["Django"] }, ["Contact form"], /builds Django, which needs a Python server/],
    [{ hosting: "Netlify", preferredStack: "WordPress" }, ["Contact form"], /needs a PHP server, and Netlify does not run one/],
    [{ hosting: "GitHub Pages", preferredStack: "Hugo" }, ACCOUNTS, /needs a server, and GitHub Pages/],
    [{ hosting: "Netlify", preferredStack: "Phoenix" }, ["Contact form"], /needs an Elixir server, and Netlify does not run one/],
    [{ hosting: "S3 on AWS" }, ACCOUNTS, /Amazon S3 only serves static files/],
    [{ hosting: "AWS (S3)" }, ACCOUNTS, /Amazon S3 only serves static files/],
    [{ hosting: "AWS static hosting" }, ACCOUNTS, /Static hosting only serves static files/],
    [{ hosting: "static hosting (Azure)" }, ACCOUNTS, /Static hosting only serves static files/],
    [{ hosting: "statyczny hosting na AWS", preferredStack: "WordPress" }, ["Contact form"], /Static hosting only serves static files/],
    [{ hosting: "GitHub Pages", preferredStack: "PrestaShop" }, SHOP, /PrestaShop with e-commerce, payments, which needs a server/],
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
    // What a kind of hosting runs may differ, what a provider runs is known.
    [{ hosting: "Vercel with PHP", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "home.pl", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "No GitHub Pages" }, SHOP],
    [{ hosting: "GitHub Pages for now" }, SHOP],
    [{ hosting: "S3 on our server", mustUse: ["Django"] }, ["Contact form"]],
    [{ hosting: "hosting statyczny na naszym serwerze", preferredStack: "WordPress" }, ["Contact form"]],
    // Functions, not the servers of AWS.
    [{ hosting: "AWS Amplify", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "AWS Lambda", preferredStack: "WordPress" }, ["Contact form"]],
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
    [{ hosting: "Vercel or Netlify", preferredStack: "TYPO3" }, ["Contact form"]],
    // Only a language, or only a shop or CMS that does not host itself.
    [{ hosting: "Netlify", preferredStack: "PrestaShop" }, SHOP],
    [{ hosting: "Vercel", preferredStack: "PrestaShop" }, SHOP],
    [{ hosting: "Netlify", preferredStack: "WooCommerce" }, SHOP],
    [{ hosting: "Cloudflare Pages", preferredStack: "Magento" }, SHOP],
    [{ hosting: "Netlify", preferredStack: "Python" }, ACCOUNTS],
    [{ hosting: "Netlify", preferredStack: "PHP and MySQL" }, ACCOUNTS],
    [{ hosting: "GitHub Pages", preferredStack: "PHP" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "Node.js" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "Java" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "Strapi" }, ["Blog"]],
    [{ hosting: "GitHub Pages or Vercel" }, SHOP],
    [{ hosting: "GitHub Pages / GitLab Pages" }, SHOP],
    [{ hosting: "statyczny hosting na VPS", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "shared hosting", preferredStack: "Magento" }, SHOP],
    [{ hosting: "Vercel", preferredStack: "Strapi" }, ["Blog"]],
    [{ hosting: "home.pl", preferredStack: "Phoenix" }, ["Contact form"]],
    // Headless: the shop hosts itself, its front end does not.
    [{ hosting: "GitHub Pages", preferredStack: "Headless Shopify" }, SHOP],
  ])("asks when it is not certain: %j with %j", (constraints, features) => {
    const found = gap(plan(constraints, features), "hosting-conflict");
    expect(found?.severity).toBe("important");
    expect(found?.question).toContain(`"${constraints.hosting}"`);
    expect(found?.question).not.toContain("a Elixir");
    expect(found?.assumption).toContain("It is not assumed that");
  });

  it.each<[Constraints, string[], string]>([
    [{ hosting: "GitHub Pages", preferredStack: "Wix" }, ["Contact form"], "Wix"],
    [{ hosting: "home.pl", preferredStack: "Wix" }, ACCOUNTS, "Wix"],
    [{ hosting: "VPS", preferredStack: "Squarespace" }, ["Contact form"], "Squarespace"],
    [{ hosting: "GitHub Pages", preferredStack: "Webflow" }, ["Contact form"], "Webflow"],
    [{ hosting: "GitHub Pages", preferredStack: "Shopify" }, SHOP, "Shopify"],
    [{ hosting: "home.pl", preferredStack: "Shopify theme" }, SHOP, "Shopify"],
    [{ hosting: "home.pl", preferredStack: "Shoper" }, SHOP, "Shoper"],
    [{ hosting: "anything but Netlify", preferredStack: "BigCommerce" }, SHOP, "BigCommerce"],
  ])("asks what the hosting is for when the platform hosts the site itself: %j with %j", (constraints, features, platform) => {
    expect(gap(plan(constraints, features), "hosting-conflict")).toMatchObject({
      severity: "important",
      question: `${platform} hosts the site itself, so what is the given hosting ("${constraints.hosting}") for?`,
      assumption: `The site runs on ${platform}. "${constraints.hosting}" is not used for it until the client says what it is for.`,
    });
  });

  it("the platforms that host a site themselves are pinned", () => {
    expect(KNOWN_PLATFORMS.filter(({ hosted }) => hosted).map(({ name }) => name).join(" ")).toBe(
      "Shopify BigCommerce Shoper IdoSell Wix Squarespace Webflow",
    );
    expect(SITE_HOSTS.map(({ name }) => name).join(" ")).toBe(
      "Shopify BigCommerce Shoper IdoSell Wix Squarespace Webflow WordPress.com Weebly Jimdo Webnode WebWave Framer Blogger",
    );
  });

  it.each<[Constraints, string[], string]>([
    [{ hosting: "Wix" }, ["Contact form"], "Wix"],
    [{ hosting: "Squarespace Business plan" }, ["Contact form"], "Squarespace"],
    [{ hosting: "Shopify" }, ["Contact form"], "Shopify"],
    [{ hosting: "WordPress.com" }, ACCOUNTS, "WordPress.com"],
    [{ hosting: "not Wix" }, ["Contact form"], "Wix"],
    [{ hosting: "Shopify", preferredStack: "Next.js + Shopify" }, SHOP, "Shopify"],
  ])("asks when the hosting is a platform the site is not built in: %j with %j", (constraints, features, platform) => {
    const made = plan(constraints, features);
    expect(made.stack.hostingId).toBeNull();
    expect(gap(made, "hosting-conflict")).toMatchObject({
      severity: "important",
      question: `Which hosting is meant by "${constraints.hosting}"? ${platform} only hosts what is built in it, and the plan builds ${made.stack.framework}.`,
    });
  });

  it.each<[Constraints, string[]]>([
    [{ hosting: "not Wix", preferredStack: "Wix" }, ["Contact form"]],
    [{ hosting: "moving away from Shopify", preferredStack: "Shopify" }, SHOP],
    [{ hosting: "Wix, later own server", preferredStack: "Wix" }, ["Contact form"]],
    [{ hosting: "Wix, OVH", preferredStack: "Wix" }, ["Contact form"]],
  ])("a refusal of the platform the site is built in is no agreement: %j", (constraints, features) => {
    expect(gap(plan(constraints, features), "hosting-conflict")?.question).toContain("hosts the site itself, so what is the given hosting");
  });

  it.each<[string, string[], string]>([
    ["GitLab Pages", ["Online donations by card"], "Online donations by card"],
    ["GitHub Pages", ["Donation button (PayPal)"], "PayPal"],
    ["GitHub Pages", ["Stripe payment link"], "Stripe"],
  ])("%s with only payments asks whether they are a link: %j", (hosting, features) => {
    const made = plan({ hosting, mustUse: ["Stripe"] }, features);
    expect(made.stack.runtime).toBe("server");
    expect(made.readiness).not.toBe("blocked");
    expect(gap(made, "hosting-conflict")).toMatchObject({
      severity: "important",
      question:
        `Is the payment only a link or a button that opens the provider's own page? Otherwise the hosting ("${hosting}") cannot run it: ` +
        `the plan builds Astro with payments, which needs a Node.js server, and ${hosting} only serves static files.`,
    });
  });

  it.each<[Constraints, string[]]>([
    [{ mustUse: ["Stripe"] }, SHOP],
    [{ mustUse: ["Stripe"] }, [...ACCOUNTS, "Online donations by card"]],
    [{ mustUse: ["Stripe", "Django"] }, ["Online donations by card"]],
  ])("payments beside something else that needs the server still block: %j with %j", (constraints, features) => {
    expect(gap(plan({ ...constraints, hosting: "GitHub Pages" }, features), "hosting-conflict")?.severity).toBe("blocking");
  });

  it.each<[Constraints, string]>([
    [{ hosting: "GitHub Pages", mustUse: ["VPS"] }, "VPS"],
    [{ hosting: "GitHub Pages", mustUse: ["Own server"] }, "Own server"],
    [{ hosting: "static hosting", mustUse: ["AWS"] }, "AWS"],
    [{ hosting: "GitHub Pages", mustUse: ["Blog", "Netlify"] }, "Netlify"],
    [{ hosting: "GitHub Pages", mustUse: ["Our server"] }, "Our server"],
    [{ hosting: "GitHub Pages", mustUse: ["OVH"] }, "OVH"],
  ])("asks which hosting is meant when constraints.mustUse names another one that may run the site: %j", (constraints, other) => {
    const made = plan(constraints, ACCOUNTS);
    expect(gap(made, "hosting-conflict")).toMatchObject({
      severity: "important",
      question: expect.stringContaining(`Which hosting is meant, "${constraints.hosting}" or "${other}" (constraints.mustUse)?`) as string,
    });
    // Asked once.
    expect(gap(made, "must-use-unplanned")?.question ?? "").not.toContain(`"${other}"`);
  });

  it("the same for two hosts of constraints.mustUse", () => {
    expect(gap(plan({ mustUse: ["GitHub Pages", "AWS"] }, ACCOUNTS), "hosting-conflict")).toMatchObject({
      severity: "important",
      field: "constraints.mustUse",
      question: expect.stringContaining('"GitHub Pages" or "AWS"') as string,
    });
  });

  it.each([[["GitHub Pages hosting"]], [["Static hosting"]], [["Stripe"]]])("still blocks when constraints.mustUse names none that may: %j", (mustUse) => {
    expect(gap(plan({ hosting: "GitHub Pages", mustUse }, ACCOUNTS), "hosting-conflict")?.severity).toBe("blocking");
  });

  it.each([
    "Link to the existing customer portal",
    "Login link to the app",
    "Customer portal link",
    "Link to our online shop",
    "Button to the online shop",
    "Przycisk do sklepu internetowego",
    "Konto na Instagramie",
    "Nasze konto na Facebooku",
    "Facebook and Instagram accounts",
    "Our accounts on LinkedIn, YouTube & TikTok",
    "Sklep na Allegro",
  ])("%s may only be a link to a page elsewhere, so the plan asks", (feature) => {
    const made = plan({ hosting: "GitHub Pages" }, ["Contact form", "Link to the terms", feature]);
    expect(gap(made, "hosting-conflict")).toMatchObject({
      severity: "important",
      question: expect.stringMatching(/^Is "([^"]+)" only a link to a page outside the website\? Otherwise the hosting \("GitHub Pages"\) cannot run it: /) as string,
    });
    expect(gap(made, "hosting-conflict")?.question).toContain(`"${feature}"`);
  });

  it("asks about such a link and the payments together", () => {
    const made = plan({ hosting: "GitHub Pages" }, ["Konto na Instagramie", "Online donations by card"]);
    const question = /^Is "Konto na Instagramie" only a link .*\? Is the payment only a link or a button /;
    expect(gap(made, "hosting-conflict")?.question).toMatch(question);
    const required = plan({ hosting: "GitHub Pages", mustUse: ["Stripe"] }, ["Konto na Instagramie"]);
    expect(gap(required, "hosting-conflict")?.question).toMatch(question);
  });

  it.each([
    ["Konto na stronie"],
    ["Login with Facebook account"],
    ["Login link sent by e-mail"],
    ["Konto klienta i konto na Facebooku"],
    ["Member login area, link to the statute"],
    ["Online shop"],
    ["Online shop, link to the statute"],
    ["Konto na Instagramie", "Member login area"],
  ])("accounts and shops built here still block: %s", (...features) => {
    expect(gap(plan({ hosting: "GitHub Pages" }, features), "hosting-conflict")?.severity).toBe("blocking");
  });

  it("a server framework blocks beside such a link", () => {
    expect(gap(plan({ hosting: "GitHub Pages", mustUse: ["Django"] }, ["Konto na Instagramie"]), "hosting-conflict")?.severity).toBe("blocking");
  });

  it("a project type that needs a server blocks beside payments as well", () => {
    const made = buildPlan(
      {
        project: { name: "Test", purpose: "Company website", type: "web-application" },
        goals: { primaryOutcome: "More customers" },
        audience: { primary: "Local customers" },
        features: ["Online donations by card"],
        constraints: { hosting: "GitHub Pages" },
      },
      options,
    );
    expect(gap(made, "hosting-conflict")?.severity).toBe("blocking");
  });

  it.each<[Constraints]>([
    [{ hosting: "shared hosting", preferredStack: "Next.js with Laravel" }],
    [{ hosting: "shared hosting", preferredStack: "SvelteKit with Laravel" }],
    [{ hosting: "shared hosting", mustUse: ["Astro", "Laravel"] }],
  ])("asks whether the hosting runs both the front end and the back end: %j", (constraints) => {
    expect(gap(plan(constraints, ACCOUNTS), "hosting-conflict")).toMatchObject({
      severity: "important",
      question: expect.stringContaining('Does the hosting ("shared hosting") run both a PHP server and a Node.js server?') as string,
    });
  });

  it("a site builder next to a server back end needs a server for that", () => {
    expect(gap(plan({ hosting: "home.pl", preferredStack: "Wix with Django" }, ACCOUNTS), "hosting-conflict")?.question).toContain(
      "run a Python server?",
    );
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
    [{ hosting: "Cloudflare" }, SHOP],
    [{ hosting: "AWS Frankfurt" }, SHOP],
    [{ hosting: "AWS Lightsail", preferredStack: "WordPress" }, ["Contact form"]],
    // The text itself says that the language runs there.
    [{ hosting: "shared hosting with Node.js" }, ACCOUNTS],
    [{ hosting: "hosting z PHP i Node.js" }, SHOP],
    [{ hosting: "shared hosting, Node 20" }, ACCOUNTS],
    [{ hosting: "shared hosting with Python", mustUse: ["Django"] }, ["Contact form"]],
    [{ hosting: "Node.js hosting with PHP", preferredStack: "WordPress" }, ["Contact form"]],
    // Only known tools; the engine follows its rules for the rest.
    [{ hosting: "GitHub Pages", preferredStack: "TypeScript and Tailwind CSS" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "TypeScript, no PHP" }, ["Contact form"]],
    [{ hosting: "VPS", preferredStack: "TYPO3" }, SHOP],
    [{ hosting: "VPS", preferredStack: "PrestaShop" }, SHOP],
    [{ hosting: "shared hosting", preferredStack: "PHP" }, ["Contact form"]],
    [{ hosting: "Vercel", preferredStack: "Next.js + Shopify" }, SHOP],
    [{ hosting: "Wix", preferredStack: "Wix" }, ["Contact form"]],
    [{ hosting: "Wix Premium plan", preferredStack: "Wix" }, ["Contact form"]],
    [{ hosting: "WordPress.com", preferredStack: "WordPress" }, ["Contact form"]],
    [{ hosting: "managed WordPress hosting (OVH)", preferredStack: "WordPress" }, ["Contact form"]],
    // Both parts run there.
    [{ hosting: "VPS", preferredStack: "Next.js with Laravel" }, ACCOUNTS],
    [{ hosting: "Vercel", preferredStack: "Next.js with Django" }, ACCOUNTS],
    // The front end is hosted by its platform.
    [{ hosting: "shared hosting", preferredStack: "Wix with Laravel" }, ACCOUNTS],
    // The table of hosts knows that the language runs there.
    [{ hosting: "Node.js hosting", preferredStack: "Node.js" }, ["Contact form"]],
    [{ hosting: "Vercel", preferredStack: "Node.js" }, ["Contact form"]],
    [{ hosting: "Vercel", preferredStack: "Node" }, ["Contact form"]],
    [{ hosting: "shared hosting", preferredStack: "PHP and MySQL" }, ["Contact form"]],
    [{ hosting: "Vercel", preferredStack: "Python and PostgreSQL" }, ["Contact form"]],
    [{ hosting: "shared hosting", preferredStack: "PrestaShop" }, SHOP],
    [{ hosting: "shared hosting", preferredStack: "PHP and MySQL, no Node.js" }, ["Contact form"]],
    // A CMS that is a hosted service or only files.
    [{ hosting: "GitHub Pages", preferredStack: "Contentful" }, ["Blog"]],
    [{ hosting: "Netlify", preferredStack: "Sanity" }, ["Blog"]],
    [{ hosting: "Netlify", preferredStack: "Storyblok" }, ["Blog"]],
    [{ hosting: "GitHub Pages", preferredStack: "Decap CMS" }, ["Blog"]],
    [{ hosting: "GitHub Pages", preferredStack: "Keystatic" }, ["Blog"]],
    // Asked about by preferred-stack-unclear.
    [{ hosting: "GitHub Pages", preferredStack: "Currently on Wix" }, ["Contact form"]],
    [{ hosting: "GitHub Pages", preferredStack: "We prefer WordPress over Wix" }, ["Contact form"]],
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
    ["Hosting na Vercelu", "vercel"],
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

  it.each([["Cloudflare"], ["Docker"], ["AWS"], ["Netlify Forms"], ["Vercel Analytics"], ["Integration with Vercel"], ["Vercel?"], ["No Vercel"], ["S3 on AWS"], ["Vercel or Netlify"], ["Vercel", "Netlify"], ["OVH VPS", "Hetzner VPS"]])(
    "%s settles no hosting",
    (...mustUse) => {
      const made = plan({ mustUse });
      expect(made.stack.hostingId).toBeNull();
      expect(gap(made, "hosting")).toBeDefined();
    },
  );

  it.each<[string[], string, string]>([
    [["Vercel", "Vercel hosting"], "Vercel", "vercel"],
    [["Vercel", "vercel"], "Vercel", "vercel"],
    // The entry that names the company says more.
    [["VPS", "OVH VPS"], "OVH VPS", "vps"],
    [["own server", "Dedicated server"], "own server", "own-server"],
  ])("%j name one host, which is the hosting of the plan", (mustUse, hosting, hostingId) => {
    const made = plan({ mustUse });
    expect(made.stack).toMatchObject({ hostingId, hosting: `${hosting} (required by constraints.mustUse)` });
    expect(gap(made, "hosting")).toBeUndefined();
    expect(gap(made, "must-use-unplanned")).toBeUndefined();
  });

  it("is not asked about when constraints.hosting is the same host, unless it names a company or software that one lacks", () => {
    expect(gap(plan({ hosting: "OVH VPS", mustUse: ["Virtual private server"] }), "must-use-unplanned")).toBeUndefined();
    expect(gap(plan({ hosting: "VPS", mustUse: ["OVH VPS"] }), "must-use-unplanned")?.question).toContain('"OVH VPS"');
    expect(gap(plan({ hosting: "VPS", mustUse: ["VPS with MySQL"] }), "must-use-unplanned")?.question).toContain('"VPS with MySQL"');
  });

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
