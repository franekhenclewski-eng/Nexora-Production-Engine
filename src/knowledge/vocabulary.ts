/**
 * The closed value lists of the domain and their types. A leaf module (src/knowledge/ imports nothing of the engine
 * outside itself); src/types.ts re-exports it, so the shared contract stays in one place for its readers.
 */

/** Website archetypes NEXORA knows how to plan for. */
export const PROJECT_TYPES = [
  "landing-page",
  "marketing-site",
  "portfolio",
  "blog-content",
  "e-commerce",
  "web-application",
  "modernization",
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

/** Canonical capabilities that free-text feature descriptions are normalized into. */
export const CAPABILITIES = [
  "contact-form",
  "e-commerce",
  "payments",
  "blog",
  "cms",
  "booking",
  "newsletter",
  "multilingual",
  "user-accounts",
  "search",
  "analytics",
  "gallery",
  "maps",
  "live-chat",
  "file-downloads",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Budget tiers of a project; the brief, the profile, the plan and the workflow conditions share them. */
export const BUDGET_TIERS = ["low", "medium", "high"] as const;
export type BudgetTier = (typeof BUDGET_TIERS)[number];

/** How far the client's content (and images) is ready; shared like BUDGET_TIERS. */
export const CONTENT_READINESS = ["ready", "partial", "none"] as const;
export type ContentReadiness = (typeof CONTENT_READINESS)[number];

/**
 * The characters of a design system: a pairing of fonts, corners, sizes and default colours each (src/generator/design/).
 * `calm`: quiet and clear; `warm`: friendly, for a place people visit; `editorial`: for reading and pictures; `bold`: large
 * and loud, for one message; `practical`: compact, for many products or data.
 */
export const DESIGN_CHARACTERS = ["calm", "warm", "editorial", "bold", "practical"] as const;
export type DesignCharacter = (typeof DESIGN_CHARACTERS)[number];

/** What serves the finished site: plain files, or a program that runs for each request (a server or serverless functions). */
export const SITE_RUNTIMES = ["static", "server"] as const;
export type SiteRuntime = (typeof SITE_RUNTIMES)[number];

export const WORKFLOW_PHASES = [
  "intake",
  "audit",
  "architecture",
  "design-system",
  "content",
  "development",
  "responsive",
  "seo-accessibility",
  "testing",
  "performance",
  "deployment",
  "maintenance",
] as const;
export type WorkflowPhase = (typeof WORKFLOW_PHASES)[number];
