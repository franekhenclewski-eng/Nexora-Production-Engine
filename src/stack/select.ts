import { containsTerm } from "../analysis/features.js";
import { isDynamicProfile } from "../analysis/profile.js";
import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, ProjectProfile, StackRecommendation } from "../types.js";

/**
 * Rule-based technology stack selection.
 *
 * Principles: prefer free / open-source tooling, TypeScript everywhere, and a fixed quality
 * toolchain (unit, e2e + visual regression, accessibility, performance budgets). The function is
 * pure and deterministic: the same brief + profile always yields the same recommendation, with
 * rationale lines in a stable order.
 */

/** Testing toolchain applied to every project (validation is never optional). */
export const DEFAULT_TESTING: readonly string[] = [
  "Vitest",
  "Playwright (e2e + visual regression)",
  "axe-core (accessibility)",
  "Lighthouse CI (performance budgets)",
];

const STATIC_HOSTING =
  "Static hosting with free tier (Cloudflare Pages / Netlify / Vercel) — final choice and account owned by client";
const GIT_CMS = "Git-based CMS (Decap CMS / Keystatic) — free";
const HEADLESS_CMS = "Headless CMS for editorial content (Sanity free tier / Payload, open-source)";
const SERVERLESS_HOSTING =
  "Serverless hosting with free tier (Cloudflare Pages / Netlify / Vercel functions) — final choice and account owned by client";
const NEXT = "Next.js (App Router)";

/** Mutable working copy of the recommendation while rules are applied. */
type Draft = Omit<StackRecommendation, "testing" | "constraintNotes"> & {
  testing: string[];
  constraintNotes: string[];
};

/**
 * Stack layer a known platform belongs to: a CMS, a hosted site builder (which would replace the
 * framework and hosting), a commerce platform or a site framework.
 */
export type PlatformLayer = "cms" | "builder" | "commerce" | "framework";

export interface KnownPlatform {
  /** Keyword (normalized notation, see containsTerm). */
  term: string;
  name: string;
  layer: PlatformLayer;
}

/** Platforms recognised in constraints.mustUse and, for migrations, as the current platform. */
export const KNOWN_PLATFORMS: readonly KnownPlatform[] = [
  { term: "woocommerce", name: "WooCommerce", layer: "commerce" },
  { term: "shopify", name: "Shopify", layer: "commerce" },
  { term: "prestashop", name: "PrestaShop", layer: "commerce" },
  { term: "magento", name: "Magento", layer: "commerce" },
  { term: "adobe commerce", name: "Magento", layer: "commerce" },
  { term: "bigcommerce", name: "BigCommerce", layer: "commerce" },
  { term: "shoper", name: "Shoper", layer: "commerce" },
  { term: "idosell", name: "IdoSell", layer: "commerce" },
  { term: "medusa", name: "Medusa", layer: "commerce" },
  { term: "saleor", name: "Saleor", layer: "commerce" },
  { term: "wordpress", name: "WordPress", layer: "cms" },
  { term: "drupal", name: "Drupal", layer: "cms" },
  { term: "joomla", name: "Joomla", layer: "cms" },
  { term: "sanity", name: "Sanity", layer: "cms" },
  { term: "contentful", name: "Contentful", layer: "cms" },
  { term: "strapi", name: "Strapi", layer: "cms" },
  { term: "payload", name: "Payload CMS", layer: "cms" },
  { term: "storyblok", name: "Storyblok", layer: "cms" },
  { term: "decap", name: "Decap CMS", layer: "cms" },
  { term: "keystatic", name: "Keystatic", layer: "cms" },
  { term: "wix", name: "Wix", layer: "builder" },
  { term: "squarespace", name: "Squarespace", layer: "builder" },
  { term: "webflow", name: "Webflow", layer: "builder" },
  // Not a bare "next": "Courier with next-day delivery" does not require Next.js.
  { term: "next.js", name: "Next.js", layer: "framework" },
  { term: "nextjs", name: "Next.js", layer: "framework" },
  { term: "next js", name: "Next.js", layer: "framework" },
  { term: "nuxt", name: "Nuxt", layer: "framework" },
  { term: "astro", name: "Astro", layer: "framework" },
  { term: "sveltekit", name: "SvelteKit", layer: "framework" },
  { term: "gatsby", name: "Gatsby", layer: "framework" },
  { term: "eleventy", name: "Eleventy", layer: "framework" },
  { term: "11ty", name: "Eleventy", layer: "framework" },
  { term: "laravel", name: "Laravel", layer: "framework" },
  { term: "django", name: "Django", layer: "framework" },
];

/** Known platforms named in the texts, in KNOWN_PLATFORMS order, without duplicates. */
export function platformsIn(texts: readonly string[]): KnownPlatform[] {
  const found = new Map<string, KnownPlatform>();
  for (const platform of KNOWN_PLATFORMS) {
    if (!found.has(platform.name) && texts.some((text) => containsTerm(text, [platform.term]))) {
      found.set(platform.name, platform);
    }
  }
  return [...found.values()];
}

/** Known platforms the client requires (constraints.mustUse). */
export function mustUsePlatforms(brief: ProjectBrief): KnownPlatform[] {
  return platformsIn(brief.constraints?.mustUse ?? []);
}

/**
 * Current platforms of a site being migrated or modernized: known commerce platforms, CMSs and site
 * builders named in the purpose, notes, industry or features, unless constraints.mustUse requires
 * them (then they are kept, not replaced). Empty when there is no existing site.
 */
export function migrationSourcePlatforms(
  brief: ProjectBrief,
  profile: Pick<ProjectProfile, "type" | "hasExistingSite">,
): KnownPlatform[] {
  if (!profile.hasExistingSite && profile.type !== "modernization") return [];
  const required = new Set(mustUsePlatforms(brief).map((platform) => platform.name));
  const texts = [brief.project.purpose, brief.notes ?? "", brief.business?.industry ?? "", ...brief.features];
  return platformsIn(texts).filter((platform) => platform.layer !== "framework" && !required.has(platform.name));
}

/** A commerce option: `name` is its KNOWN_PLATFORMS name, `label` the stack.data wording. */
interface CommerceOption {
  name: string;
  label: string;
}

/** Managed and self-hosted commerce options, in preference order (first is the default). */
const MANAGED_COMMERCE: readonly [CommerceOption, ...CommerceOption[]] = [
  { name: "Shopify", label: "Shopify Storefront API (managed)" },
  { name: "BigCommerce", label: "BigCommerce (managed, headless API)" },
];
const SELF_HOSTED_COMMERCE: readonly [CommerceOption, ...CommerceOption[]] = [
  { name: "Medusa", label: "Medusa (open-source, self-hosted)" },
  { name: "Saleor", label: "Saleor (open-source, self-hosted)" },
];

function firstAllowed(
  options: readonly [CommerceOption, ...CommerceOption[]],
  excluded: ReadonlySet<string>,
): CommerceOption {
  return options.find((option) => !excluded.has(option.name)) ?? options[0];
}

/**
 * Example managed commerce platform for the commerce-platform account: Shopify, or BigCommerce when
 * the client is migrating away from Shopify.
 */
export function managedCommerceExample(excluded: ReadonlySet<string> = new Set()): string {
  return firstAllowed(MANAGED_COMMERCE, excluded).name;
}

function has(profile: ProjectProfile, capability: Capability): boolean {
  return profile.capabilities.includes(capability);
}

/** Editorial content needs a CMS when the client edits pages (cms) or publishes posts (blog). */
function needsCms(profile: ProjectProfile): boolean {
  return has(profile, "cms") || has(profile, "blog");
}

function contentSiteStack(profile: ProjectProfile): Draft {
  const cms = needsCms(profile) ? GIT_CMS : null;
  const rationale = [
    "Astro: content-focused, ships zero JavaScript by default — best Core Web Vitals and SEO for content sites.",
    "Static output keeps hosting free and operations minimal.",
  ];
  if (cms) rationale.push("Git-based CMS lets the client edit content without a paid CMS subscription.");
  return {
    framework: "Astro",
    language: "TypeScript",
    styling: "Tailwind CSS",
    cms,
    hosting: STATIC_HOSTING,
    data: null,
    testing: [...DEFAULT_TESTING],
    rationale,
    alternatives: [
      "Next.js (static export) if significant interactive/app functionality is added later",
      "Eleventy for a minimal, template-only site",
    ],
    overridden: false,
    constraintNotes: [],
  };
}

/**
 * Commerce data layer phrasing depends on budget: low budgets get a managed hosted platform to
 * minimise operations, high budgets get a headless setup for flexibility. Platforms the client is
 * migrating away from (`excluded`) are replaced by the next option.
 */
function commerceData(budgetTier: ProjectProfile["budgetTier"], excluded: ReadonlySet<string>): string {
  const managed = firstAllowed(MANAGED_COMMERCE, excluded).label;
  const selfHosted = firstAllowed(SELF_HOSTED_COMMERCE, excluded).label;
  switch (budgetTier) {
    case "low":
      return `Commerce platform: ${managed} — managed hosted platform recommended to minimise ops; ${selfHosted} as alternative`;
    case "high":
      return `Commerce platform: ${selfHosted} or ${managed} — headless architecture for flexibility`;
    case "medium":
      return `Commerce platform: ${managed} or ${selfHosted}`;
  }
}

function commerceStack(profile: ProjectProfile, excluded: ReadonlySet<string>): Draft {
  const rationale = [
    "Next.js (App Router): server rendering + incremental revalidation suits product catalogues and cart/checkout flows.",
    profile.budgetTier === "low"
      ? "Low budget: managed commerce platform minimises operations, security and PCI scope."
      : profile.budgetTier === "high"
        ? "High budget: headless commerce gives full control over UX, integrations and data model."
        : "Medium budget: managed platform by default, headless open-source option if custom logic grows.",
  ];
  const cms = needsCms(profile) ? HEADLESS_CMS : null;
  if (cms) rationale.push("Headless CMS separates editorial content from the commerce catalogue.");
  return {
    framework: NEXT,
    language: "TypeScript",
    styling: "Tailwind CSS",
    cms,
    hosting: "Vercel / Netlify (serverless) or Node hosting for Medusa",
    data: commerceData(profile.budgetTier, excluded),
    testing: [...DEFAULT_TESTING],
    rationale,
    alternatives: [
      ...(excluded.has("Shopify") ? [] : ["Hosted Shopify theme (no custom frontend) for the lowest cost and fastest launch"]),
      ...(excluded.has("WooCommerce") ? [] : ["WooCommerce if the client already operates WordPress"]),
    ],
    overridden: false,
    constraintNotes: [],
  };
}

function webAppStack(profile: ProjectProfile): Draft {
  const rationale = [
    "Next.js (App Router): full-stack React with server components, route handlers and server actions.",
    "PostgreSQL with Drizzle ORM: type-safe schema and migrations; free managed tiers (Supabase / Neon) for start.",
    "Authentication: Auth.js or Supabase Auth (open-source, no per-user licence cost).",
  ];
  const cms = needsCms(profile) ? HEADLESS_CMS : null;
  if (cms) rationale.push("Headless CMS for marketing/editorial pages alongside the application.");
  return {
    framework: NEXT,
    language: "TypeScript",
    styling: "Tailwind CSS",
    cms,
    hosting: "Vercel / Netlify or container hosting",
    data: "PostgreSQL (Supabase / Neon free tier) + Drizzle ORM",
    testing: [...DEFAULT_TESTING],
    rationale,
    alternatives: [
      "SvelteKit or Remix for a lighter full-stack framework",
      "Self-hosted PostgreSQL in a container when data residency requires it",
    ],
    overridden: false,
    constraintNotes: [],
  };
}

/**
 * Content site that takes payments (donations, deposits, vouchers) without a shop or accounts:
 * Astro stays, but checkout-session and webhook endpoints need on-demand (server) routes, so the
 * site is deployed with a serverless adapter instead of as purely static output.
 */
function serverContentStack(profile: ProjectProfile): Draft {
  const draft = contentSiteStack(profile);
  draft.hosting = SERVERLESS_HOSTING;
  draft.rationale[1] =
    "Payments need server endpoints (checkout session, provider webhooks, refunds): Astro with a serverless adapter renders those routes on demand while content pages stay prerendered.";
  return draft;
}

/**
 * Base stack for a project. The capabilities decide whether a server runtime is needed (the same
 * isDynamicProfile predicate as the hosting gap and the `dynamic` workflow condition), so a
 * content type with accounts or payments never gets a static-only stack.
 */
function baseStack(profile: ProjectProfile, excluded: ReadonlySet<string>): Draft {
  let draft: Draft;
  if (profile.type === "e-commerce" || has(profile, "e-commerce")) draft = commerceStack(profile, excluded);
  else if (profile.type === "web-application" || has(profile, "user-accounts")) draft = webAppStack(profile);
  else if (isDynamicProfile(profile)) draft = serverContentStack(profile);
  else draft = contentSiteStack(profile);

  if (profile.type === "modernization") {
    draft.rationale.push("Final stack confirmed after the audit workflow; content migration from existing site.");
    draft.alternatives.push("Keep existing platform and modernize theme if audit shows migration is not justified");
  }
  return draft;
}

/** i18n routing solution for a framework name (rule-based or client-preferred). */
function i18nLibrary(framework: string): string {
  if (/astro/i.test(framework)) return "Astro i18n";
  if (/next/i.test(framework)) return "next-intl";
  return `${framework}'s i18n routing (confirmed in the architecture workflow)`;
}

/**
 * True when a stack layer value already names the platform, by its name or its keyword (the
 * rule-based headless CMS says "Payload", the platform name is "Payload CMS").
 */
function names(value: string | null, platform: KnownPlatform): boolean {
  return (
    value !== null &&
    (value.toLowerCase().includes(platform.name.toLowerCase()) || containsTerm(value, [platform.term]))
  );
}

/** "A", "A and B", "A, B and C". */
function listJoin(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
}

/**
 * Apply platforms required by constraints.mustUse. A hard requirement is never silently
 * contradicted: the CMS or commerce layer is set to the required platform, a required framework
 * replaces the rule-based one (unless constraints.preferredStack names a framework), and a hosted
 * site builder is recorded without switching the framework, as whether the site is built in it is
 * an architecture decision. Each applied requirement is listed in constraintNotes, and whatever it
 * replaces is kept first among the alternatives: the rule-based choice labelled "(rule-based
 * recommendation)", and every CMS or site builder that earlier requirements had put in the CMS layer
 * (e.g. mustUse [WordPress, Wix], [Wix, Squarespace], or [Decap, Keystatic, Wix] where the rule-based
 * Git CMS already names both Decap and Keystatic) labelled "(required by constraints.mustUse)" in
 * the order they were applied (KNOWN_PLATFORMS order), with the note naming each of them
 * ("replacing Astro, the required Decap CMS, the required Keystatic and the hosting"). Every
 * replaced CMS is kept once.
 */
function applyMustUsePlatforms(draft: Draft, brief: ProjectBrief): void {
  // What the CMS layer currently holds: the rules' choice (until a requirement replaces it or names
  // it as required) and the names of the required CMSs / site builder it satisfies. The rule-based
  // layer can satisfy several requirements at once ("Decap CMS / Keystatic").
  let ruleBasedCms = draft.cms;
  let requiredCms: string[] = [];
  /** Keep the current CMS layer among the alternatives; returns how a note names it (empty: empty layer). */
  const replaceCms = (): string[] => {
    if (requiredCms.length > 0) {
      const replaced = requiredCms;
      draft.alternatives.unshift(...replaced.map((name) => `${name} (required by constraints.mustUse)`));
      requiredCms = [];
      ruleBasedCms = null;
      return replaced.map((name) => `the required ${name}`);
    }
    if (ruleBasedCms !== null) {
      const replaced = ruleBasedCms;
      draft.alternatives.unshift(`${replaced} (rule-based recommendation)`);
      ruleBasedCms = null;
      return [`the rule-based CMS (${replaced})`];
    }
    return [];
  };
  for (const platform of mustUsePlatforms(brief)) {
    switch (platform.layer) {
      case "cms": {
        if (names(draft.cms, platform)) {
          // The CMS layer already names the required one: it is now (also) a requirement.
          ruleBasedCms = null;
          if (!requiredCms.includes(platform.name)) requiredCms.push(platform.name);
          break;
        }
        const replaced = replaceCms();
        draft.constraintNotes.push(
          `${platform.name} is required by constraints.mustUse and replaces ${replaced.length > 0 ? listJoin(replaced) : "the rule-based CMS (none)"}; headless use or a theme is decided in the architecture workflow.`,
        );
        draft.cms = `${platform.name} (required by constraints.mustUse; headless or theme decided in the architecture workflow)`;
        requiredCms = [platform.name];
        break;
      }
      case "builder": {
        if (names(draft.cms, platform)) break;
        const replaced = listJoin([draft.framework, ...replaceCms(), "the hosting"]);
        draft.cms = `${platform.name} (hosted site builder required by constraints.mustUse)`;
        requiredCms = [platform.name];
        draft.constraintNotes.push(
          `${platform.name} (a hosted site builder) is required by constraints.mustUse: whether the site is built in it, replacing ${replaced}, or only its content is reused is decided in the architecture workflow.`,
        );
        break;
      }
      case "commerce":
        // The rule-based data layer may name the platform as one option ("Shopify ... or Medusa"):
        // a requirement still replaces the choice.
        if (draft.data !== null && draft.data.startsWith("Commerce platform:")) {
          draft.alternatives.unshift(`${draft.data.replace(/^Commerce platform: /, "")} (rule-based recommendation)`);
          draft.data = `Commerce platform: ${platform.name} (required by constraints.mustUse)`;
          draft.constraintNotes.push(
            `${platform.name} is required by constraints.mustUse and replaces the rule-based commerce platform.`,
          );
        } else {
          draft.constraintNotes.push(
            `${platform.name} is required by constraints.mustUse, but no feature sells online: its role is confirmed in the architecture workflow.`,
          );
        }
        break;
      case "framework":
        if (brief.constraints?.preferredStack !== undefined || names(draft.framework, platform)) break;
        draft.alternatives.unshift(`${draft.framework} (rule-based recommendation)`);
        draft.constraintNotes.push(
          `${platform.name} is required by constraints.mustUse and replaces the rule-based framework (${draft.framework}); compatibility with the remaining stack is validated in the architecture workflow.`,
        );
        draft.framework = platform.name;
        break;
    }
  }
}

/** Select the recommended stack for a project. Pure and deterministic. */
export function selectStack(brief: ProjectBrief, profile: ProjectProfile): StackRecommendation {
  const sources = migrationSourcePlatforms(brief, profile);
  const excluded = new Set(sources.filter((platform) => platform.layer === "commerce").map((platform) => platform.name));
  const draft = baseStack(profile, excluded);
  const commerce = draft.data !== null && draft.data.startsWith("Commerce platform:");
  for (const platform of sources) {
    if (platform.layer === "commerce" && commerce) {
      draft.constraintNotes.push(
        `${platform.name} is the current platform named in the brief: it is the data-migration source and is not recommended again; if the client wants to stay on it, the audit revisits the platform choice.`,
      );
    }
  }
  applyMustUsePlatforms(draft, brief);
  draft.rationale.push(...draft.constraintNotes);

  const preferred = brief.constraints?.preferredStack;
  if (preferred !== undefined) {
    const original = draft.framework;
    draft.framework = preferred;
    draft.overridden = true;
    draft.rationale.push(
      `Framework overridden by client preference (constraints.preferredStack = "${preferred}"); rule-based choice was ${original}. Compatibility with the remaining stack is validated in the architecture workflow.`,
    );
    if (preferred !== original) {
      draft.alternatives.unshift(`${original} (rule-based recommendation)`);
    }
  }

  // Multilingual sites need locale-aware routing; the solution depends on the FINAL framework
  // (after any client override). Several locales imply multilingual even without the capability.
  if (has(profile, "multilingual") || profile.locales.length > 1) {
    draft.rationale.push(
      `Multilingual: i18n routing with ${i18nLibrary(draft.framework)}, locale-prefixed URLs and hreflang alternates.`,
    );
  }

  const hosting = brief.constraints?.hosting;
  if (hosting !== undefined) {
    draft.hosting = hosting;
    draft.rationale.push(`Hosting set by client constraint (constraints.hosting = "${hosting}").`);
  }

  return draft;
}
