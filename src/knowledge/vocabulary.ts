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
 * The characters of a design system: a pairing of fonts, corners, sizes and default colours each (ADR-0008).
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

/**
 * The types of a planned page (ADR-0009). `entry` is the pattern of one entry of a `collection`; `function` does something
 * for the visitor (sign-in, basket, search results); a `legal` page is a draft until the client approves it.
 */
export const PAGE_TYPES = ["home", "content", "collection", "entry", "function", "legal"] as const;
export type PageType = (typeof PAGE_TYPES)[number];

/** Who may open a page: everybody, guests with one password, or people with an account. */
export const PAGE_ACCESS = ["public", "guests", "accounts"] as const;
export type PageAccess = (typeof PAGE_ACCESS)[number];

/** Whether search engines may list the site. */
export const SITE_INDEXING = ["allowed", "refused"] as const;
export type SiteIndexing = (typeof SITE_INDEXING)[number];

/** Where a page stands in the navigation. `none`: it is reached by the logo, a list or a control such as the basket. */
export const NAVIGATION_PLACES = ["primary", "footer", "none"] as const;
export type NavigationPlace = (typeof NAVIGATION_PLACES)[number];

/** What a block of a page is or does. A new kind raises `schemaVersion`, so the list holds more than today's rules use. */
export const BLOCK_KINDS = [
  "text",
  "contact",
  "gallery",
  "media",
  "map",
  "downloads",
  "outside",
  "entries",
  "entry",
  "products",
  "product",
  "cart",
  "checkout",
  "payment",
  "result",
  "form",
  "booking",
  "search",
  "sign-in",
  "account",
  "live-chat",
  "analytics",
  "editing",
  "languages",
  "custom",
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** What happens with a sent form, and so what its page may promise. */
export const FORM_PURPOSES = ["enquiry", "application", "sign-up", "order", "quote", "reservation", "reply", "contribution", "report"] as const;
export type FormPurpose = (typeof FORM_PURPOSES)[number];

export const FIELD_TYPES = ["text", "email", "tel", "url", "number", "date", "time", "textarea", "select", "radio", "checkbox", "file"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
