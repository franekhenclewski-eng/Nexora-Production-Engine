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
const NEXT = "Next.js (App Router)";

/** Mutable working copy of the recommendation while rules are applied. */
type Draft = Omit<StackRecommendation, "testing"> & { testing: string[] };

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
  };
}

/**
 * Commerce data layer phrasing depends on budget: low budgets get a managed hosted platform to
 * minimise operations, high budgets get a headless setup for flexibility.
 */
function commerceData(budgetTier: ProjectProfile["budgetTier"]): string {
  switch (budgetTier) {
    case "low":
      return "Commerce platform: Shopify Storefront API (managed) — managed hosted platform recommended to minimise ops; Medusa (open-source, self-hosted) as alternative";
    case "high":
      return "Commerce platform: Medusa (open-source, self-hosted) or Shopify Storefront API (managed) — headless architecture for flexibility";
    case "medium":
      return "Commerce platform: Shopify Storefront API (managed) or Medusa (open-source, self-hosted)";
  }
}

function commerceStack(profile: ProjectProfile): Draft {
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
    data: commerceData(profile.budgetTier),
    testing: [...DEFAULT_TESTING],
    rationale,
    alternatives: [
      "Hosted Shopify theme (no custom frontend) for the lowest cost and fastest launch",
      "WooCommerce if the client already operates WordPress",
    ],
    overridden: false,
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
  };
}

/** Base stack for a project; modernization delegates to the stack matching its capabilities. */
function baseStack(profile: ProjectProfile): Draft {
  switch (profile.type) {
    case "landing-page":
    case "marketing-site":
    case "portfolio":
    case "blog-content":
      return contentSiteStack(profile);
    case "e-commerce":
      return commerceStack(profile);
    case "web-application":
      return webAppStack(profile);
    case "modernization": {
      const draft = has(profile, "e-commerce")
        ? commerceStack(profile)
        : has(profile, "user-accounts")
          ? webAppStack(profile)
          : contentSiteStack(profile);
      draft.rationale.push(
        "Final stack confirmed after the audit workflow; content migration from existing site.",
      );
      draft.alternatives.push(
        "Keep existing platform and modernize theme if audit shows migration is not justified",
      );
      return draft;
    }
  }
}

/** Select the recommended stack for a project. Pure and deterministic. */
export function selectStack(brief: ProjectBrief, profile: ProjectProfile): StackRecommendation {
  const draft = baseStack(profile);

  // Multilingual sites need locale-aware routing; the solution depends on the base framework.
  // Several locales imply multilingual even if the capability was not listed explicitly.
  if (has(profile, "multilingual") || profile.locales.length > 1) {
    const i18n = draft.framework === "Astro" ? "Astro i18n" : "next-intl";
    draft.rationale.push(
      `Multilingual: i18n routing with ${i18n}, locale-prefixed URLs and hreflang alternates.`,
    );
  }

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

  const hosting = brief.constraints?.hosting;
  if (hosting !== undefined) {
    draft.hosting = hosting;
    draft.rationale.push(`Hosting set by client constraint (constraints.hosting = "${hosting}").`);
  }

  return draft;
}
