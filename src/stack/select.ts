import type { ProjectBrief } from "../brief/schema.js";
import { isDynamicProfile } from "../knowledge/capabilities.js";
import { KNOWN_PLATFORMS, platformId, platformsIn, type KnownPlatform, type PlatformLayer } from "../knowledge/platforms.js";
import { containsTerm, escapeRegExp } from "../knowledge/text.js";
import type { Capability, ProjectProfile, SiteRuntime, StackRecommendation } from "../types.js";
import { clientHosting, clientHostId } from "./hosting.js";

/**
 * Rule-based technology stack selection.
 *
 * Principles: prefer free / open-source tooling, TypeScript everywhere (unless a framework override
 * names another language), and a fixed quality toolchain (unit, e2e + visual regression,
 * accessibility, performance budgets). The function is pure and deterministic: the same brief +
 * profile always yields the same recommendation, with rationale lines in a stable order.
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
/** Options of the rule-based CMSs: `name` is the KNOWN_PLATFORMS name, `label` the stack.cms wording. */
const GIT_CMS_OPTIONS = [
  { name: "Decap CMS", label: "Decap CMS" },
  { name: "Keystatic", label: "Keystatic" },
] as const;
const HEADLESS_CMS_OPTIONS = [
  { name: "Sanity", label: "Sanity free tier" },
  { name: "Payload CMS", label: "Payload, open-source" },
] as const;

function cmsOptions(
  options: readonly { name: string; label: string }[],
  excluded: ReadonlySet<string>,
): string {
  const allowed = options.filter((option) => !excluded.has(option.name)).map((option) => option.label);
  return allowed.length > 0 ? allowed.join(" / ") : "chosen in the architecture workflow";
}

/** Rule-based CMS of a content site, without the options the client rules out. */
function gitCms(excluded: ReadonlySet<string>): string {
  return `Git-based CMS (${cmsOptions(GIT_CMS_OPTIONS, excluded)}) — free`;
}

/** Rule-based CMS of a shop or application, without the options the client rules out. */
function headlessCms(excluded: ReadonlySet<string>): string {
  return `Headless CMS for editorial content (${cmsOptions(HEADLESS_CMS_OPTIONS, excluded)})`;
}

const SERVERLESS_HOSTING =
  "Serverless hosting with free tier (Cloudflare Pages / Netlify / Vercel functions) — final choice and account owned by client";
const NEXT = "Next.js (App Router)";

/** Mutable working copy of the recommendation while rules are applied. */
type Draft = Omit<StackRecommendation, "testing" | "constraintNotes" | keyof StackIds> & {
  testing: string[];
  constraintNotes: string[];
};

/** Known platforms the client requires (constraints.mustUse). */
export function mustUsePlatforms(brief: ProjectBrief): KnownPlatform[] {
  return platformsIn(brief.constraints?.mustUse ?? []);
}

/** Words of a constraints.mustUse entry that say nothing beyond the platforms it names. */
const PLAIN_MUST_USE =
  /(?<![\p{L}\p{N}])(?:v?\d+(?:\.\d+)*|cms|headless|front[ -]?end|back[ -]?end|and|with|i|z)(?![\p{L}\p{N}])|[+,()]/giu;

/**
 * Names of the platforms constraints.mustUse requires plainly: in an entry of platform names and
 * neutral words only. "Product import from WooCommerce", "Next.js or Astro" and "WordPress, not Wix"
 * may not require a platform they name, so a conflict on it is asked about and does not block.
 */
export function plainMustUsePlatforms(brief: ProjectBrief): ReadonlySet<string> {
  const plain = (brief.constraints?.mustUse ?? []).filter(
    (entry) => entry.replace(PLATFORM_NAME, " ").replace(PLAIN_MUST_USE, " ").trim() === "",
  );
  return new Set(platformsIn(plain).map((platform) => platform.name));
}

/**
 * The platforms constraints.mustUse makes the plan use: "No Nuxt" or "Integration with Nuxt" requires
 * nothing next to a plain preferred stack that refuses Nuxt.
 */
export function requiredPlatforms(brief: ProjectBrief): KnownPlatform[] {
  const plain = plainMustUsePlatforms(brief);
  const ruledOut = preferredStack(brief)?.ruledOut ?? [];
  return mustUsePlatforms(brief).filter((platform) => plain.has(platform.name) || !ruledOut.includes(platform.name));
}

/** The platforms constraints.mustUse requires plainly: only these are combined with a preferred stack. */
function plainlyRequired(brief: ProjectBrief): KnownPlatform[] {
  const plain = plainMustUsePlatforms(brief);
  return mustUsePlatforms(brief).filter((platform) => plain.has(platform.name));
}

/** Separates alternatives ("WordPress or Astro"): one of them is built, not both. */
const ALTERNATIVE = /[\s(](?:or|lub|albo)\s/i;
/** Says which side of a pair a framework is ("Next.js front end, Django API"): not an alternative to the other. */
const STACK_SIDE = /(?<![a-z])(?:front|back|api)/i;

/**
 * Split a stack text at its alternatives. In "Next.js, Nuxt or Astro" the commas before the "or"
 * separate alternatives too, when each part names a framework and none says which side of a pair it
 * is, or when all parts name one layer ("Shopify, WooCommerce or Medusa"): "Next.js, Sanity or Strapi"
 * and "Next.js front end, Laravel API or Django" stay together.
 */
function splitAlternatives(text: string): string[] {
  const [first = "", ...others] = text.split(ALTERNATIVE);
  const listed = first.split(",").filter((part) => part.trim() !== "");
  const layers = new Set(listed.map((part) => platformsIn([part]).map(({ name }) => layerOf(name)).join()));
  const isList =
    others.length > 0 &&
    ((layers.size === 1 && !layers.has("")) ||
      listed.every((part) => knownFrameworks(part).length > 0 && !STACK_SIDE.test(part)));
  return [...(isList ? listed : [first]), ...others].map((part) => part.trim());
}

/** constraints.preferredStack as read by the stack rules and the conflict gaps alike. */
export interface PreferredStack {
  /** The client's text. */
  text: string;
  /**
   * Whether the text is plain (readStack). One that is not is the framework as the client wrote it, chooses
   * nothing else and contradicts nothing for certain.
   */
  plain: boolean;
  /** Wanted alternatives, the one that fits constraints.mustUse best first; empty when it only rules out or is not plain. */
  alternatives: readonly string[];
  /** Names of the known platforms it rules out: none is recommended. Empty when it is not plain. */
  ruledOut: readonly string[];
  /** Whether the client is asked how the text is meant (the preferred-stack-unclear gap) instead of about a conflict. */
  asks: boolean;
  /** Whether it refuses a tool, a host or a language that the plan may use all the same: the same gap, next to any conflict. */
  refusesTool: boolean;
  /** Whether another framework that is not planned comes with a CMS or shop the planned one lacks ("Next.js or Nuxt with Sanity"). */
  leavesPlatform: boolean;
}

export function preferredStack(brief: ProjectBrief): PreferredStack | undefined {
  const text = brief.constraints?.preferredStack;
  if (text === undefined) return undefined;
  const { alternatives, refusedTools, ...reading } = readStack(text);
  // An alternative that names a required framework fits best, then one that names a required platform
  // of another layer ("Sanity or Strapi"), then one the required frameworks are combined with.
  const required = mustUsePlatforms(brief);
  const naming = alternatives.filter((option) => knownFrameworks(option).length > 0);
  const fits = naming.filter((option) => missingFrameworks(option, required).length === 0);
  const fitting =
    fits.find((option) => required.some((platform) => namesFramework(option, platform))) ??
    (naming.length > 0 ? fits : alternatives).find((option) =>
      platformsIn([option]).some((named) => required.some((platform) => platform.name === named.name)),
    ) ??
    fits[0];
  // PHP, Python and Ruby are asked about unless every platform wanted or in constraints.mustUse uses another language.
  const wanted = [...alternatives, ...(brief.constraints?.mustUse ?? [])];
  const ordered = fitting === undefined ? alternatives : [fitting, ...alternatives.filter((option) => option !== fitting)];
  const site = (option: string): boolean => platformsIn([option]).some((platform) => platform.layer === "framework");
  const beside = (option: string): KnownPlatform[] =>
    platformsIn([option]).filter(({ layer }) => layer === "cms" || layer === "commerce");
  const [planned, ...others] = ordered;
  const covered = [...required, ...beside(planned ?? "")].map(({ layer }) => layer);
  return {
    text,
    ...reading,
    leavesPlatform:
      planned !== undefined && site(planned) && others.some((option) => site(option) && beside(option).some(({ layer }) => !covered.includes(layer))),
    refusesTool: refusedTools.some((tool) => !SERVER_LANGUAGES.has(tool) || wanted.some((entry) => mayUse(entry, tool))),
    alternatives: ordered,
  };
}

/** Whether a text names a language (in lower case) that it does not refuse, or a platform not known to use another one. */
function mayUse(text: string, language: string): boolean {
  const others = [...FRAMEWORK_PROFILES, ...KNOWN_PLATFORMS]
    .filter((entry) => (entry.language ?? language).toLowerCase() !== language)
    .map(({ name }) => name);
  if (stackWords(text).words.some(({ name }) => name !== "" && !others.includes(name))) return true;
  return containsTerm(text, [language]) && !readStack(text).refusedTools.includes(language);
}

/** Whether the preferred stack is the framework of the plan: unless it only rules out platforms or decides nothing. */
function replacesFramework(preferred: PreferredStack | undefined): boolean {
  return preferred !== undefined && (!preferred.plain || preferred.alternatives.length > 0);
}

function namesFramework(option: string, platform: KnownPlatform): boolean {
  return platform.layer === "framework" && knownFrameworks(option).some((profile) => profile.name === platform.name);
}

/**
 * Frameworks an option names, without what a required framework is used with: its libraries ("React"
 * next to Next.js), a site builder that is required as well, and any site builder when only a server
 * framework is required ("Wix" next to Django: whether they are used together is asked).
 */
function frameworksBeside(option: string, required: readonly KnownPlatform[]): FrameworkProfile[] {
  const usedWith = FRAMEWORK_PROFILES.filter((profile) => required.some((platform) => platform.name === profile.name))
    .flatMap((profile) => profile.libraries ?? []);
  const frameworks = required.filter((platform) => platform.layer === "framework");
  if (frameworks.length > 0) {
    const from = frameworks.every(isServerFramework) ? KNOWN_PLATFORMS : required;
    usedWith.push(...from.filter((platform) => platform.layer === "builder").map((platform) => platform.name));
  }
  return knownFrameworks(option).filter((profile) => !usedWith.includes(profile.name));
}

/**
 * Required frameworks (constraints.mustUse) that a preferred alternative replaces: those it does not
 * name although it names another framework of the same kind (site or server). One of the other kind is
 * not replaced: a front end and its back end are combined. An alternative that names no framework
 * ("Next.js, Sanity or Strapi") goes with the first one of the `alternatives` that does.
 */
export function missingFrameworks(
  option: string,
  required: readonly KnownPlatform[],
  alternatives: readonly string[] = [option],
): KnownPlatform[] {
  const naming = [option, ...alternatives].find((entry) => knownFrameworks(entry).length > 0) ?? option;
  const beside = frameworksBeside(naming, required);
  return required.filter(
    (platform) =>
      platform.layer === "framework" &&
      !namesFramework(naming, platform) &&
      beside.some((profile) => profile.server === isServerFramework(platform)),
  );
}

/**
 * Required frameworks (constraints.mustUse) that are used together with a preferred stack naming no
 * framework of its own ("TypeScript and Tailwind CSS", "React" next to Next.js): the site framework
 * and the server one, if any. Empty when the preferred stack names a framework or nothing wanted.
 * Read by the stack and the preferred-stack-conflict gap alike.
 */
export function frameworksUsedWithPreferred(
  { alternatives }: PreferredStack,
  required: readonly KnownPlatform[],
): KnownPlatform[] {
  const [option] = alternatives;
  if (option === undefined || frameworksBeside(option, required).length > 0) return [];
  if (knownFrameworks(option).length === 0 && alternatives.some((entry) => knownFrameworks(entry).length > 0)) return [];
  const frameworks = required.filter((platform) => platform.layer === "framework");
  return [
    frameworks.find((platform) => !isServerFramework(platform)),
    frameworks.find((platform) => isServerFramework(platform)),
  ].filter((platform) => platform !== undefined);
}

/**
 * Required platforms whose names go before the preferred stack in the framework: the frameworks it is
 * used together with, or a required CMS when it names no framework but the language of that CMS ("PHP
 * and MySQL" with WordPress), which is then built as that CMS, not headless next to another framework.
 */
function requiredWithPreferred(brief: ProjectBrief, preferred: PreferredStack): KnownPlatform[] {
  const required = plainlyRequired(brief);
  const frameworks = frameworksUsedWithPreferred(preferred, required);
  const [option] = preferred.alternatives;
  if (frameworks.length > 0 || option === undefined) return frameworks;
  if (preferred.alternatives.some((entry) => knownFrameworks(entry).length > 0)) return [];
  const cms = required.find(
    (platform) =>
      platform.layer === "cms" &&
      knownFrameworks(platform.name).some((profile) => containsTerm(option, [profile.language.toLowerCase()])),
  );
  return cms === undefined ? [] : [cms];
}

/** The commerce platform constraints.preferredStack names, unless constraints.mustUse requires one. */
export function preferredCommerce(brief: ProjectBrief): KnownPlatform | undefined {
  if (requiredPlatforms(brief).some((platform) => platform.layer === "commerce")) return undefined;
  return firstPreferred(brief, (platform) => platform.layer === "commerce");
}

/**
 * The CMS or hosted site builder constraints.preferredStack names, unless constraints.mustUse
 * requires one. A CMS that is itself a framework (WordPress) is applied by reconcileFramework, and a
 * site builder replaces the framework, so it counts only in the chosen alternative. The other
 * alternatives count only when the chosen one names neither ("Next.js, Sanity or Strapi").
 */
export function preferredCms(brief: ProjectBrief): KnownPlatform | undefined {
  if (requiredPlatforms(brief).some((platform) => platform.layer === "cms" || platform.layer === "builder")) {
    return undefined;
  }
  const separate = (platform: KnownPlatform): boolean =>
    platform.layer === "cms" && knownFrameworks(platform.name).length === 0;
  const chosen = platformsIn([chosenAlternative(brief) ?? ""]).filter(
    (platform) => platform.layer === "cms" || platform.layer === "builder",
  );
  if (chosen.length === 0) return firstPreferred(brief, separate);
  return chosen.find(separate) ?? chosen.find((platform) => platform.layer === "builder");
}

/**
 * True when constraints.preferredStack brings a CMS or site builder: one of its own (preferredCms) or a
 * framework that is itself a CMS ("WordPress").
 */
export function prefersCms(brief: ProjectBrief): boolean {
  return (
    preferredCms(brief) !== undefined ||
    knownFrameworks(chosenAlternative(brief) ?? "").some((profile) => profile.cms === true)
  );
}

/** The preferred alternative that is built: the first one naming a framework, else the first. */
function chosenAlternative(brief: ProjectBrief): string | undefined {
  const alternatives = preferredStack(brief)?.alternatives ?? [];
  return alternatives.find((option) => knownFrameworks(option).length > 0) ?? alternatives[0];
}

/**
 * The first platform that passes `test` in the chosen preferred alternative, then in those that name
 * no framework ("Next.js, Sanity or Strapi"). An alternative naming another framework is not built,
 * and neither are its platforms ("WordPress + WooCommerce or Next.js" with Next.js required).
 */
function firstPreferred(brief: ProjectBrief, test: (platform: KnownPlatform) => boolean): KnownPlatform | undefined {
  const chosen = chosenAlternative(brief);
  if (chosen === undefined) return undefined;
  const others = (preferredStack(brief)?.alternatives ?? []).filter(
    (option) => option !== chosen && knownFrameworks(option).length === 0,
  );
  for (const option of [chosen, ...others]) {
    const found = platformsIn([option]).find(test);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * Current platforms of a site being migrated or modernized: known commerce platforms, CMSs and site
 * builders named in the purpose, notes, industry or features, unless constraints.mustUse requires
 * or constraints.preferredStack names them (then they are kept, not replaced). Empty when there is no existing site.
 */
export function migrationSourcePlatforms(
  brief: ProjectBrief,
  profile: Pick<ProjectProfile, "type" | "hasExistingSite">,
): KnownPlatform[] {
  if (!profile.hasExistingSite && profile.type !== "modernization") return [];
  const kept = [...requiredPlatforms(brief), ...platformsIn(preferredStack(brief)?.alternatives ?? [])];
  const required = new Set(kept.map((platform) => platform.name));
  const texts = [brief.project.purpose, brief.notes ?? "", brief.business?.industry ?? "", ...brief.features];
  return platformsIn(texts).filter((platform) => platform.layer !== "framework" && !required.has(platform.name));
}

/**
 * Names of the known platforms the rules must not recommend: the commerce platforms the client
 * migrates away from and what constraints.preferredStack rules out ("Next.js, not Shopify"; with
 * WordPress also its plugin WooCommerce, unless that is wanted), except those constraints.mustUse
 * requires. Used by the stack and the dependencies alike.
 */
export function excludedPlatforms(
  brief: ProjectBrief,
  profile: Pick<ProjectProfile, "type" | "hasExistingSite">,
): ReadonlySet<string> {
  const sources = migrationSourcePlatforms(brief, profile).filter((platform) => platform.layer === "commerce");
  const preferred = preferredStack(brief);
  const excluded = new Set([...sources.map((platform) => platform.name), ...(preferred?.ruledOut ?? [])]);
  if (
    preferred?.ruledOut.includes("WordPress") === true &&
    !platformsIn(preferred.alternatives).some((platform) => platform.name === "WooCommerce")
  ) {
    excluded.add("WooCommerce");
  }
  for (const platform of requiredPlatforms(brief)) excluded.delete(platform.name);
  return excluded;
}

/** A commerce option: `name` is its KNOWN_PLATFORMS name, `label` the stack.data wording. */
interface CommerceOption {
  name: string;
  label: string;
}

/** Managed and self-hosted commerce options, in preference order (first is the default). */
const MANAGED_COMMERCE: readonly CommerceOption[] = [
  { name: "Shopify", label: "Shopify Storefront API (managed)" },
  { name: "BigCommerce", label: "BigCommerce (managed, headless API)" },
];
const SELF_HOSTED_COMMERCE: readonly CommerceOption[] = [
  { name: "Medusa", label: "Medusa (open-source, self-hosted)" },
  { name: "Saleor", label: "Saleor (open-source, self-hosted)" },
];

/** The first option that is not excluded; undefined when every one is. */
function firstAllowed(options: readonly CommerceOption[], excluded: ReadonlySet<string>): CommerceOption | undefined {
  return options.find((option) => !excluded.has(option.name));
}

/**
 * Example commerce platform for the commerce-platform account: the first managed or self-hosted
 * option that is not excluded (see excludedPlatforms), undefined when every one is.
 */
export function commerceExample(kind: "managed" | "self-hosted", excluded: ReadonlySet<string>): string | undefined {
  return firstAllowed(kind === "managed" ? MANAGED_COMMERCE : SELF_HOSTED_COMMERCE, excluded)?.name;
}

/** The self-hosted commerce platform a data layer names, if any. */
function selfHostedIn(data: string | null): string | undefined {
  return SELF_HOSTED_COMMERCE.find((option) => data?.includes(option.name))?.name;
}

/** Hosting a self-hosted commerce platform needs: Medusa is a Node application, Saleor is not. */
function selfHostedHosting(name: string): string {
  return `${name === "Medusa" ? "Node" : "container"} hosting for ${name}`;
}

/** Hosting of the rule-based shop front end, plus that of a self-hosted platform its data layer names. */
function commerceHosting(data: string | null): string {
  const selfHosted = selfHostedIn(data);
  return `Vercel / Netlify (serverless)${selfHosted === undefined ? "" : ` or ${selfHostedHosting(selfHosted)}`}`;
}

function has(profile: ProjectProfile, capability: Capability): boolean {
  return profile.capabilities.includes(capability);
}

/** Editorial content needs a CMS when the client edits pages (cms) or publishes posts (blog). */
function needsCms(profile: ProjectProfile): boolean {
  return has(profile, "cms") || has(profile, "blog");
}

function contentSiteStack(profile: ProjectProfile, excluded: ReadonlySet<string>): Draft {
  const cms = needsCms(profile) ? gitCms(excluded) : null;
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
 * migrating away from or rules out (`excluded`) are replaced by the next option.
 */
function commerceData(budgetTier: ProjectProfile["budgetTier"], excluded: ReadonlySet<string>): string {
  const undecided = "chosen in the architecture workflow";
  const managed = firstAllowed(MANAGED_COMMERCE, excluded)?.label ?? `a managed commerce platform ${undecided}`;
  const selfHosted =
    firstAllowed(SELF_HOSTED_COMMERCE, excluded)?.label ?? `an open-source, self-hosted platform ${undecided}`;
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
  const cms = needsCms(profile) ? headlessCms(excluded) : null;
  if (cms) rationale.push("Headless CMS separates editorial content from the commerce catalogue.");
  const data = commerceData(profile.budgetTier, excluded);
  return {
    framework: NEXT,
    language: "TypeScript",
    styling: "Tailwind CSS",
    cms,
    hosting: commerceHosting(data),
    data,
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

function webAppStack(profile: ProjectProfile, excluded: ReadonlySet<string>): Draft {
  const rationale = [
    "Next.js (App Router): full-stack React with server components, route handlers and server actions.",
    "PostgreSQL with Drizzle ORM: type-safe schema and migrations; free managed tiers (Supabase / Neon) for start.",
    "Authentication: Auth.js or Supabase Auth (open-source, no per-user licence cost).",
  ];
  const cms = needsCms(profile) ? headlessCms(excluded) : null;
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
function serverContentStack(profile: ProjectProfile, excluded: ReadonlySet<string>): Draft {
  const draft = contentSiteStack(profile, excluded);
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
  else if (profile.type === "web-application" || has(profile, "user-accounts")) draft = webAppStack(profile, excluded);
  else if (isDynamicProfile(profile)) draft = serverContentStack(profile, excluded);
  else draft = contentSiteStack(profile, excluded);

  if (profile.type === "modernization") {
    draft.rationale.push("Final stack confirmed after the audit workflow; content migration from existing site.");
    draft.alternatives.push("Keep existing platform and modernize theme if audit shows migration is not justified");
  }
  return draft;
}

/**
 * What the stack needs to know about a known framework: its language, whether it needs an
 * application server (it cannot ship as static or serverless output), whether it is itself a CMS,
 * and its i18n routing solution.
 */
interface FrameworkProfile {
  /** Keywords (normalized notation, see containsTerm), matched as whole terms. */
  terms: readonly string[];
  name: string;
  language: string;
  server: boolean;
  cms?: boolean;
  i18n?: string;
  /** Known UI libraries (listed below on their own) it is built on or used with: no other framework next to it. */
  libraries?: readonly string[];
}

const NEXT_PROFILE: FrameworkProfile = {
  terms: ["next.js", "nextjs", "next js"],
  name: "Next.js",
  language: "TypeScript",
  server: false,
  i18n: "next-intl",
  libraries: ["React"],
};

/**
 * Known frameworks, in match order: front-end frameworks first, so in a combination ("Next.js with
 * Django REST") the site framework comes first and the server back ends after it. Unknown
 * frameworks keep the rule-based language.
 */
const FRAMEWORK_PROFILES: readonly FrameworkProfile[] = [
  NEXT_PROFILE,
  { terms: ["nuxt", "nuxt.js", "nuxtjs"], name: "Nuxt", language: "TypeScript", server: false, i18n: "Nuxt i18n (@nuxtjs/i18n)", libraries: ["Vue"] },
  { terms: ["astro"], name: "Astro", language: "TypeScript", server: false, i18n: "Astro i18n", libraries: ["React", "Vue", "Svelte"] },
  { terms: ["sveltekit", "svelte kit"], name: "SvelteKit", language: "TypeScript", server: false, libraries: ["Svelte"] },
  { terms: ["remix"], name: "Remix", language: "TypeScript", server: false, libraries: ["React"] },
  { terms: ["gatsby"], name: "Gatsby", language: "TypeScript", server: false, libraries: ["React"] },
  { terms: ["hugo"], name: "Hugo", language: "Go", server: false },
  { terms: ["jekyll"], name: "Jekyll", language: "Ruby", server: false },
  // After the frameworks built on them, so "Next.js (React)" is Next.js.
  { terms: ["eleventy", "11ty"], name: "Eleventy", language: "TypeScript", server: false },
  { terms: ["angular"], name: "Angular", language: "TypeScript", server: false },
  { terms: ["react", "reactjs"], name: "React", language: "TypeScript", server: false },
  { terms: ["vue", "vuejs"], name: "Vue", language: "TypeScript", server: false },
  { terms: ["svelte"], name: "Svelte", language: "TypeScript", server: false },
  // Hosted site builders replace the site framework (see PlatformLayer).
  { terms: ["wix"], name: "Wix", language: "TypeScript", server: false },
  { terms: ["squarespace"], name: "Squarespace", language: "TypeScript", server: false },
  { terms: ["webflow"], name: "Webflow", language: "TypeScript", server: false },
  { terms: ["wagtail"], name: "Wagtail", language: "Python", server: true, cms: true },
  { terms: ["django"], name: "Django", language: "Python", server: true },
  { terms: ["flask"], name: "Flask", language: "Python", server: true },
  { terms: ["fastapi"], name: "FastAPI", language: "Python", server: true },
  { terms: ["ruby on rails", "rails"], name: "Ruby on Rails", language: "Ruby", server: true },
  { terms: ["laravel"], name: "Laravel", language: "PHP", server: true },
  { terms: ["symfony"], name: "Symfony", language: "PHP", server: true },
  { terms: ["wordpress"], name: "WordPress", language: "PHP", server: true, cms: true },
  { terms: ["drupal"], name: "Drupal", language: "PHP", server: true, cms: true },
  { terms: ["joomla"], name: "Joomla", language: "PHP", server: true, cms: true },
  { terms: ["asp.net", "blazor"], name: "ASP.NET", language: "C#", server: true },
  { terms: ["spring boot", "spring framework"], name: "Spring", language: "Java", server: true },
  { terms: ["phoenix"], name: "Phoenix", language: "Elixir", server: true },
];

/** The languages of the server frameworks, in lower case. */
const SERVER_LANGUAGES: ReadonlySet<string> = new Set(
  FRAMEWORK_PROFILES.filter(({ server }) => server).map(({ language }) => language.toLowerCase()),
);

/** Names of the platforms and frameworks by keyword, longest keyword first, so "Next.js" is not cut short. */
const NAMES_BY_TERM = [
  ...KNOWN_PLATFORMS.map(({ term, name }) => [term, name] as const),
  ...FRAMEWORK_PROFILES.flatMap(({ terms, name }) => terms.map((term) => [term, name] as const)),
].sort(([a], [b]) => b.length - a.length);

/** A known platform or framework in raw text, also declined in Polish ("WordPressa", "Drupalem", "Medusą"). */
const PLATFORM_NAME = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${NAMES_BY_TERM.map(([term]) => escapeRegExp(term).replace(/a$/, "(?:a|ą|ę|y|ie)")).join("|")})(?:['’]?(?:a|em|ie|u|owi))?(?![\\p{L}\\p{N}])`,
  "giu",
);

/**
 * The words of a plain preferred stack, by what they do in it; the first match wins and its letter stands
 * for the word in the forms below. Everything else is "?", and one such word makes the whole text uncertain
 * (readStack): add a word here only when it can never change which platform is wanted.
 */
const STACK_WORDS: readonly (readonly [kind: string, words: string])[] = [
  /** No decision ("No preference between Shopify and Medusa"). */
  ["U", "(?:(?:no|nie\\s+mamy|bez)\\s+prefer\\p{L}*|(?:not|un)\\s?(?:sure|decided)|nie\\s+wiem\\p{L}*)(?:\\s+(?:between|whether|about|if|czy|między|pomiędzy))?"],
  /** "No code", which refuses nothing. */
  ["C", "no[\\s-]code"],
  /** Names a replaced platform: the wanted one may follow without any separator ("Zamiast WordPressa Next.js"). */
  ["R", "(?:instead\\s+of|rather\\s+than|zamiast)(?:\\s+(?:an?|the|using))*"],
  /** "Without" and what refuses, with the verb after it. */
  ["B", "(?:without|bez)(?:\\s+(?:an?|the|any|use|using))*"],
  ["N", "(?:(?:we|i|please|proszę)\\s+)*(?:never\\s+mind|anything\\s+but|avoid|nigdy(?:\\s+nie)?|never|do\\s+not|don['’]?t|not(?!\\s+only)|no|nie(?!\\s+tylko))(?:\\s+(?:want|need|to|use|using|with|for|z|ze|chcemy|chcę|potrzebujemy|używa\\p{L}*|an?|the|any))*"],
  /** A current platform, and a word that says so before its name. */
  ["S", "currently|obecnie|aktualnie|we\\s+use|używamy|(?:the\\s+)?(?:current|existing|old|obecn[ay]|star[ay])\\s+(?:site|website|shop|store|strona|sklep)\\s+(?:is|runs|jest)"],
  ["E", "current|existing|old|obecn\\p{L}*|star(?:y|a|ego|ej)|our|nasz\\p{L}*"],
  /** Moving from one platform to another. */
  ["M", "(?:leav|chang|replac|migrat|mov)(?:e|ing|ion)|(?:abandon|drop|switch)(?:p?ing)?|mind|(?:odchodz|odejś|przechodz|przejś|zmie[nń]|zmian|rezygn|porzuc|zast[ęą]p|zamian|migracj)\\p{L}*"],
  ["F", "(?:away\\s+)?from|od"],
  ["G", "to|na|do|by|przez|for|dla|on|in|w"],
  ["P", PLATFORM_NAME.source],
  /** Languages, libraries and hosts, which fill no layer of the plan; the plan may still name an "H". */
  ["H", "typescript|php|python|ruby|tailwind(?:\\s*css)?|node(?:\\.js)?|postgres(?:ql)?|supabase|vercel|netlify|cloudflare|vps|docker|stripe"],
  ["T", "javascript|html|css|sass|scss|bootstrap|jquery|my\\s?sql|mongodb|firebase|aws|azure|templates?|szablon\\p{L}*"],
  ["K", "keep(?:\\s+it)?|stay|zosta\\p{L}*"],
  /** Ends a refusal ("not WordPress anymore"). */
  ["V", "any\\s?more|any\\s+longer|at\\s+all|już"],
  /** Limits what follows it ("just Next.js"); anything else it limits is not plain ("WordPress only for the blog"). */
  ["Q", "only|just|tylko"],
  /** Wishes. "Like" alone names an example ("a CMS like Sanity"), except in "No-code tool like Webflow". */
  ["L", "but|ale|lecz|us(?:e|ing)|u[żz]yj\\p{L}*|(?:we\\s+|we['’]d\\s+|i\\s+)?(?:want|(?<=(?:we|we['’]d|i|no[\\s-]code\\s+tool)\\s+)like|prefer(?:red|ably)?|need)(?:\\s+to)?|chcemy|preferujemy|wolimy|najlepiej|ideally|please|proszę"],
  ["O", "or|nor|lub|albo|ani"],
  ["A", "and|i|oraz"],
  ["W", "with|z|ze"],
  /** Parts of a site: a platform whose part is moved or refused is not itself left ("Replace the Shopify theme"). */
  ["X", "themes?|motyw\\p{L}*|pages?|blog\\p{L}*"],
  ["Y", "front[\\s-]?end|back[\\s-]?end|headless|hosting\\p{L}*|(?:rest\\s+|graphql\\s+)?api|graphql"],
  /** A part as well, but the whole of a commerce platform ("our WooCommerce shop"). */
  ["s", "shops?|stores?|sklep\\p{L}*"],
  /** Neutral words. */
  ["n", "v?\\d+(?:\\.\\d+)*|an?|the|we|it|as|of|jako|new|now[aey]|modern|latest|newest|najnowsz\\p{L}*|versions?|wersj\\p{L}*|hosted|stack|frameworks?|cms|(?:web)?sites?|web|stron\\p{L}*|witryn\\p{L}*|apps?(?:\\s+router)?|applications?|aplikacj\\p{L}*|tools?|static|serverless|next\\s+to\\s+our\\s+(?:crm|erp)"],
];
const STACK_TOKEN = new RegExp(
  `(?:${STACK_WORDS.map(([, words]) => `(${words})`).join("|")})(?![\\p{L}\\p{N}])|[,/+&;()–—-]|[.!:](?=\\s|$)|[\\p{L}\\p{N}]+|\\S`,
  "giu",
);

interface StackWord {
  start: number;
  text: string;
  /** Name of a platform; empty for any other word. */
  name: string;
}

/**
 * The words of a stack text and their kinds, one letter each: those of STACK_WORDS, "," "/" "+" (also "&"),
 * ";" for any other punctuation, "p" for the WordPress plugin WooCommerce next to WordPress, "?" unknown. A
 * shop ("s") is "n" next to a commerce platform, the one before it if any ("Shopify for the shop"), else "X".
 */
function stackWords(text: string): { words: StackWord[]; kinds: string } {
  let kinds = "";
  const words = [...text.matchAll(STACK_TOKEN)].map((match): StackWord => {
    const [word] = match;
    const known = STACK_WORDS[match.slice(1).findIndex((group) => group !== undefined)]?.[0];
    const mark = /[,/+]/.test(word) ? word : /[;().!:–—-]/.test(word) ? ";" : "?";
    kinds += known ?? (word === "&" ? "+" : mark);
    const term = NAMES_BY_TERM.find(([entry]) => word.toLowerCase().startsWith(entry.replace(/a$/, "")));
    return { start: match.index, text: word, name: known === "P" ? (term?.[1] ?? word) : "" };
  });
  kinds = kinds
    .replace(/P(?:([W+/]?)P)?/g, (found, _, at: number) =>
      words[at]?.name === "WordPress" && words[at + found.length - 1]?.name === "WooCommerce" ? `${found.slice(0, -1)}p` : found,
    )
    .replace(/([Pp][nG]*)?s/g, (found, before: string | undefined, at: number) => {
      const platform = before === undefined ? words.slice(at).find(({ name }) => name !== "") : words[at];
      return `${before ?? ""}${layerOf(platform?.name ?? "") === "commerce" ? "n" : "X"}`;
    });
  return { words, kinds };
}

/** Stack layer whose platforms exclude each other: a CMS and a site builder share one, a back end has its own. */
function layerOf(name: string): string | undefined {
  const platform = KNOWN_PLATFORMS.find((entry) => entry.name === name);
  if (platform === undefined) return undefined;
  if (platform.layer === "builder") return "cms";
  return isServerFramework(platform) ? "server" : platform.layer;
}

/** A stack text as read by readStack: fields of PreferredStack, and the tools, hosts and languages refused, in lower case. */
type StackReading = Pick<PreferredStack, "plain" | "ruledOut" | "asks"> & { alternatives: string[]; refusedTools: string[] };

/**
 * One platform, or WordPress with its plugin; one refused thing; a list of current or replaced platforms; and
 * what may not follow such a list, as it names a part of the last platform ("from Shopify templates").
 */
const ONE = "P(?:[W+/]?p)?";
const ITEM = `(?:${ONE}|[TH])`;
const LIST = `[nE]*${ONE}n*(?:[OA+/]${ONE}n*)*`;
const NO_PART = `(?!n*(?:[THXY]|[OA+/]n*P))`;
/**
 * The forms of a plain text that refuse or leave a platform, read where they start:
 * - `refusal` of bare names, "not WordPress or Joomla" or (group 2) "No Wix, Squarespace or Webflow";
 * - `kept`, a refused move ("We don't want to leave Shopify", "Don't replace WordPress with Wix"), which
 *   keeps the first platform and refuses the second;
 * - `move` ("from WordPress to Next.js", "Replace WordPress with Astro"), which leaves the first;
 * - `state`, a current platform ("Next.js (currently WordPress)").
 */
const FORMS = {
  refusal: new RegExp(`([NBR])(?:(${ITEM}(?:,${ITEM})+,?[OA]${ITEM})|${ITEM}(?:[OA/]${ITEM})*)(V*)`, "y"),
  kept: new RegExp(`([NBR]M[FW]*)(${LIST})?(?:([GW])(${LIST}))?(?![GW])`, "y"),
  move: new RegExp(`(?:M[nE]*[FW]*|F|(?<![^])W)(${LIST})${NO_PART}([GW](?=n*P))?`, "y"),
  state: new RegExp(`S[WGnL]*(${LIST})${NO_PART}`, "y"),
};
/** Platforms joined to a refused one ("not WordPress with Strapi"): not wanted either. */
const JOINED = new RegExp(`Wn*[PTH]n*(?:[OAW]n*Pn*)*(?=[;LQNB,]|$)`, "y");
/** What may follow a refusal; after a comma another name may be wanted or refused, so there it is not plain. */
const REFUSAL_END = /(?:[;LQNB]|,(?!n*P)|[OA][WNBL]|$)/y;
/** A limit that is not on a platform ("only for the blog"), or a platform for one part ("for the blog", "blog on ..."). */
const LIMITED = /Q(?![nLG]*P|[;,]|$)|Gn*X|XGn*P/;

/**
 * True for a text whose platforms may serve only a part of the site: see LIMITED; "blog on WordPress only"; and
 * a move that names a front end, a back end or a headless use, which may keep behind it the platform it leaves.
 */
function namesPartOnly(kinds: string): boolean {
  return LIMITED.test(kinds) || (kinds.includes("X") && /Q(?:[;,]|$)/.test(kinds)) || (kinds.includes("Y") && /[MF]/.test(kinds));
}

/**
 * Read a stack text (constraints.preferredStack). It is plain only when every word of it is one of
 * STACK_WORDS and what it refuses, leaves or uses now has one of the FORMS; any other text is not plain
 * ("Not WordPress, Next.js", "no paid WordPress plugins", "We prefer WordPress over Wix"), and the plan then
 * follows the rules and asks. The same holds for a platform that serves, moves or refuses only a part of the
 * site ("WordPress only for the blog", "Replace the Shopify theme with Next.js"), for an old site next to a new
 * one, and for alternatives of different layers ("Shopify or Wix"). A plain current platform is left when a wanted one takes its layer, kept
 * otherwise, and asked about either way unless the text says to keep it. A plain "No preference between
 * Shopify and Medusa" wants and rules out nothing.
 */
function readStack(text: string): StackReading {
  const named: StackReading = { plain: true, alternatives: splitAlternatives(text), ruledOut: [], asks: false, refusedTools: [] };
  if (NEXT_SHORTHAND.test(text.trim())) return named;
  const { words, kinds } = stackWords(text);
  const reading = kinds.includes("?") ? undefined : plainReading(text, words, kinds);
  // Without a known platform nothing can be misread: the text is a framework or tools of the client's own.
  if (reading !== undefined || !kinds.includes("P")) return reading ?? named;
  return { plain: false, alternatives: [], ruledOut: [], asks: true, refusedTools: [] };
}

/** The reading of a text without unknown words; undefined when it is not plain. */
function plainReading(text: string, words: readonly StackWord[], kinds: string): StackReading | undefined {
  const dropped = new Set<StackWord>();
  const ruledOut = new Set<string>();
  const moved: StackWord[] = [];
  const current: StackWord[] = [];
  const currently: StackWord[] = [];
  const platforms = (from: number, to: number): StackWord[] => words.slice(from, to).filter(({ name }) => name !== "");
  const drop = (from: number, to: number, refused = true): void => {
    if (refused) platforms(from, to).forEach(({ name }) => ruledOut.add(name));
    words.slice(from, to).forEach((word) => dropped.add(word));
  };
  const read = (form: RegExp, at: number): RegExpExecArray | null => {
    form.lastIndex = at;
    return form.exec(kinds);
  };
  const wants = (): StackWord[] => platforms(0, words.length).filter((word) => !dropped.has(word));

  if (kinds.startsWith("U")) {
    return /^U[POA,;nGV]*$/.test(kinds) ? { plain: true, alternatives: [], ruledOut: [], asks: kinds.includes("P"), refusedTools: [] } : undefined;
  }
  if (namesPartOnly(kinds)) return undefined;
  // A slash may mean "or" ("WordPress/Astro", "WordPress/React/Next.js"), unless it joins a framework and its UI library
  // ("React/Next.js") or WordPress and its plugin ("WordPress / WooCommerce"). It compares the names nearest to it, also
  // past tools and brackets ("Next.js (React) / WordPress") and in "and/or".
  const parts = (name: string): readonly string[] =>
    name === "WordPress" ? ["WooCommerce"] : (FRAMEWORK_PROFILES.find((profile) => profile.name === name)?.libraries ?? []);
  for (const { 0: run, index } of kinds.matchAll(/[Pp](?:[^/Pp]*\/(?:[nO;]*|[nHTXY/]*)[Pp])+/g)) {
    const names = platforms(index, index + run.length).map(({ name }) => name);
    if (names.some((a) => names.some((b) => a !== b && !parts(a).includes(b) && !parts(b).includes(a)))) return undefined;
  }
  const refusedTools: string[] = [];
  for (let at = 0; at < words.length; ) {
    const kept = read(FORMS.kept, at);
    const refusal = read(FORMS.refusal, at);
    const move = read(FORMS.move, at);
    const state = read(FORMS.state, at);
    if (kept !== null) {
      const [form, verb = "", first = "", , second = ""] = kept;
      if (first === "" && second === "") return undefined;
      drop(at, at + verb.length, false);
      drop(at + verb.length + first.length, at + form.length);
      at += form.length;
    } else if (refusal !== null) {
      const [form, negation, list, over = ""] = refusal;
      const replaces = negation === "R" && platforms(0, at).every((word) => dropped.has(word));
      let end = at + form.length;
      if (list !== undefined) {
        // "No Wix, Squarespace or Webflow" is one list; "Not WordPress, Next.js or Nuxt" may want the frameworks, and
        // "Not Wix, WordPress or Drupal" and "Nie Wix, WordPress lub Drupal" what follows the comma.
        const listed = new Set(platforms(at, end).map(({ name }) => /^(?:framework|server)$/.test(layerOf(name) ?? "framework")));
        const connector = words[end - over.length - 2]?.text ?? "";
        const open = listed.size > 1 || /^(?:lub|albo)$/i.test(connector) || /^not$/i.test(words[at]?.text ?? "");
        if (listed.size > 1 && replaces) end = at + kinds.slice(at).indexOf(",");
        else if (open && !/^(?:nor|ani)$/i.test(connector)) return undefined;
      }
      refusedTools.push(...words.slice(at, end).flatMap((word, index) => (kinds[at + index] === "H" ? word.text.toLowerCase() : [])));
      const joined = negation === "N" && kinds[at + 1] === "P" && over === "" ? read(JOINED, end) : null;
      // "Instead of Wix, Webflow" and "without WordPress with Astro" name the wanted one next.
      const wantedNext =
        (replaces && /^(?:P|,P(?!,))/.test(kinds.slice(end))) ||
        (kinds[end] === "W" && (negation !== "N" || kinds[at + 1] !== "P" || over !== ""));
      if (joined === null && !wantedNext && read(REFUSAL_END, end) === null) return undefined;
      drop(at, end);
      // Not wanted, but not ruled out for every other combination either.
      if (joined !== null) drop(end, end + joined[0].length, false);
      at = end + (joined?.[0].length ?? 0);
    } else if (move !== null) {
      const [form, left = "", onward] = move;
      const elsewhere = platforms(at, at + form.length).length < platforms(0, words.length).length;
      if (onward === undefined && !(elsewhere && /^M.*[FW]/.test(form.slice(0, -left.length)))) return undefined;
      moved.push(...platforms(at, at + form.length));
      drop(at, at + form.length);
      at += form.length;
    } else if (state !== null) {
      current.push(...platforms(at, at + state[0].length));
      currently.push(...words.slice(at, at + state[0].length));
      at += state[0].length;
    } else if (/^(?:[NBRUSEF]|M(?![nE]*G)|W$)/.test(kinds.slice(at))) {
      return undefined;
    } else {
      // Up to the target of a move ("Move our site to"), or with what is kept ("Keep our").
      at += /^(?:M[nE]*G|K[nE]*)/.exec(kinds.slice(at))?.[0].length ?? 1;
    }
  }
  // "Sklep z WooCommerce na WordPressie" uses both; other pairs may be a move or a mistake.
  for (const { index, 1: between = "" } of kinds.matchAll(/[Pp](?=([nXY]*)Gn*P)/g)) {
    const [first = "", second = ""] = [words[index]?.name, platforms(index + 1, words.length)[0]?.name];
    const link = words[index + 1 + between.length];
    if (link === undefined || dropped.has(link) || /^(?:on|in|w)$/i.test(link.text)) continue;
    if (kinds[index - 1] !== "W" || layerOf(first) === layerOf(second) || knownFrameworks(first).length > 0) return undefined;
  }
  const others = wants().filter((word) => !current.includes(word));
  if (others.length > 1) {
    // Several sites or parts ("WordPress, new site: Next.js", "Shopify shop, WordPress blog"), or several wishes
    // ("We like WordPress, but prefer Next.js").
    if (/X(?!W)/.test(kinds) || words.some(({ text: word }) => /^(?:new|now[aey])$/i.test(word))) return undefined;
    const [first = 0, ...next] = others.map((word) => words.indexOf(word));
    const between = kinds.slice(first, (next.at(-1) ?? first) + 1);
    if (/[LQ](?!W)/.test(between)) return undefined;
    // A move without its source ("WordPress site, moving to Next.js") may leave the other platform.
    if (/[M;,]/.test(between) && words.some((word, at) => kinds[at] === "M" && !dropped.has(word))) return undefined;
  }

  // What is left needs a successor: "Replace Shopify with Next.js" may keep the shop behind a new front end.
  const succeeded = ({ name }: StackWord): boolean =>
    knownFrameworks(name).length > 0 || others.some((other) => layerOf(other.name) === layerOf(name));
  if (!moved.every(succeeded)) return undefined;
  // The current platforms: kept when the text says so or the wanted ones leave their layer to them.
  const asks = current.length > 0 && !kinds.includes("K");
  if (asks) {
    if (others.length === 0) return undefined;
    const left = current.filter(succeeded);
    left.forEach(({ name }) => ruledOut.add(name));
    (left.length === current.length ? currently : left).forEach((word) => dropped.add(word));
  }
  // "No React" rules out what is built on React alone, such as Next.js.
  for (const { name, libraries } of FRAMEWORK_PROFILES) {
    if (libraries?.every((library) => ruledOut.has(library)) === true) ruledOut.add(name);
  }
  if (wants().some(({ name }) => ruledOut.has(name))) return undefined;

  // Names in their base form: the rules below know "WordPress", not "WordPressa".
  let affirmed = "";
  let from = 0;
  for (const word of words) {
    const declined = word.name !== "" && !containsTerm(word.text, NAMES_BY_TERM.map(([term]) => term));
    affirmed += text.slice(from, word.start) + (dropped.has(word) ? " " : declined ? word.name : word.text);
    from = word.start + word.text.length;
  }
  if (dropped.size > 0) {
    // "Preferably not WordPress" names nothing wanted.
    if (!words.some((word, at) => !dropped.has(word) && /[PpTHC]/.test(kinds[at] ?? ""))) affirmed = "";
    affirmed = affirmed.replace(/[ \t]+/g, " ");
  }
  const alternatives = splitAlternatives(affirmed)
    .map((part) =>
      dropped.size === 0 ? part : part.replace(/^(?:[\s,;.()+–—-]|(?:but|ale|lecz|use|tylko|użyj|uzyj)\s)+|[\s,;.()+–—-]+$/gi, ""),
    )
    .filter((part) => part !== "");
  // Two platforms for one layer that are no alternatives ("Shopify, WooCommerce"): which one is open.
  const crowded = alternatives.some((part) => {
    const layers = platformsIn([part]).map(({ name }) => layerOf(name));
    return new Set(layers).size < layers.length;
  });
  if (crowded || mixesAlternatives(alternatives)) return undefined;
  return { plain: true, alternatives, ruledOut: [...ruledOut], asks, refusedTools };
}

/**
 * True when alternatives that name no framework do not stand for a layer of the one that is built: "Shopify or
 * Wix" and "Shopify or WordPress with WooCommerce" offer two whole solutions, "Next.js, Sanity or Strapi" two CMSs.
 */
function mixesAlternatives(alternatives: readonly string[]): boolean {
  const layers = alternatives.map((option) => new Set(platformsIn([option]).map(({ name }) => layerOf(name))));
  const chosen = Math.max(0, alternatives.findIndex((option) => knownFrameworks(option).length > 0));
  return alternatives.some((option, at) => {
    const own = layers[at] ?? new Set();
    const built = layers[chosen] ?? new Set();
    if (at === chosen || own.size === 0 || knownFrameworks(option).length > 0) return false;
    return ![...own].every((layer) => built.has(layer)) || (at < chosen && own.size < built.size);
  });
}

/**
 * A value that is only "Next", optionally with a version or "App Router" ("Next", "next 14",
 * "Next 14 App Router"): shorthand for Next.js. A bare "next" inside free text ("WordPress next to
 * our CRM") is not, so it is not one of NEXT_PROFILE's whole terms.
 */
const NEXT_SHORTHAND = /^next(?:\s+v?\d+(?:\.\d+)*)?(?:\s+(?:with\s+)?(?:the\s+)?app\s+router)?$/i;

/**
 * Profiles of every known framework named in one alternative (whole terms only), in
 * FRAMEWORK_PROFILES order: front-end frameworks first, then server back ends.
 */
function knownFrameworks(option: string): FrameworkProfile[] {
  if (NEXT_SHORTHAND.test(option.trim())) return [NEXT_PROFILE];
  return FRAMEWORK_PROFILES.filter((profile) => containsTerm(option, profile.terms));
}

/** The framework of a stack, and the brief field its text comes from. */
type StackFramework = Pick<StackRecommendation, "framework" | "frameworkSource">;

/**
 * Profiles of the frameworks a stack's framework text asks for: not one it rules out ("Next.js, not
 * WordPress"), of alternatives ("WordPress or Astro") only the first that names a framework, and none
 * when the text is not plain. A text that starts with a required framework names only wanted ones.
 */
function frameworkProfiles({ framework, frameworkSource }: StackFramework): FrameworkProfile[] {
  return knownFrameworks(frameworkSource === "mustUse" ? framework : (firstNamingFramework(framework) ?? ""));
}

function firstNamingFramework(text: string): string | undefined {
  return readStack(text).alternatives.find((option) => knownFrameworks(option).length > 0);
}

/** True for a server framework (Django, Laravel), which can be the back end of a front-end framework. */
export function isServerFramework(platform: KnownPlatform): boolean {
  return platform.layer === "framework" && knownFrameworks(platform.name)[0]?.server === true;
}

/**
 * The framework the data layer and authentication belong to (the server back end, or the site
 * framework without one) when it is not a JavaScript/TypeScript one: Drizzle ORM and Auth.js do not
 * fit it. Undefined otherwise.
 */
export function nonJavaScriptOwner(
  stack: StackFramework,
): { name: string; server: boolean } | undefined {
  const named = frameworkProfiles(stack);
  const owner = named.find((profile) => profile.server) ?? named[0];
  return owner !== undefined && owner.language !== "TypeScript" ? owner : undefined;
}

/**
 * i18n routing solution for a stack's framework (rule-based or client-preferred): that of the site
 * framework, the first one named. The framework is matched by whole term ("WordPress next to our CRM" is
 * not Next.js), except in a preferred stack that is not plain.
 */
function i18nLibrary(stack: StackFramework): string {
  // A text that is not plain chooses nothing, so its words are matched as loosely as before (rule-based plan).
  // A required framework is a choice, whatever the text after it says.
  const loose = stack.frameworkSource === "mustUse" || readStack(stack.framework).plain ? null : (/astro/i.exec(stack.framework) ?? /next/i.exec(stack.framework));
  if (loose !== null) return /astro/i.test(loose[0]) ? "Astro i18n" : "next-intl";
  const site = frameworkProfiles(stack)[0];
  return site?.i18n ?? `${site?.name ?? stack.framework}'s i18n routing (confirmed in the architecture workflow)`;
}

/** The machine-readable part of a stack. */
type StackIds = Pick<StackRecommendation, "frameworkId" | "backendId" | "cmsId" | "commerceId" | "hostingId" | "runtime">;

/** Every platform and framework that can have an id in a plan (platformId). */
export const PLATFORM_NAMES: readonly string[] = [
  ...new Set([...KNOWN_PLATFORMS, ...FRAMEWORK_PROFILES].map(({ name }) => name)),
];

/**
 * The languages the servers of the stack's framework run: that of its server back end first, or of the site framework
 * when it renders on a server itself. A front end that does so next to a back end in another language adds its own
 * ("Next.js with Laravel"). Empty when it is not settled: a static site generator (Hugo) with a back end still to be
 * chosen, or no framework the engine knows.
 */
export function serverLanguages(stack: StackFramework): string[] {
  const [site, ...others] = frameworkProfiles(stack);
  const backend = others.find(({ server }) => server);
  const rendering = site !== undefined && (site.server || site.language === "TypeScript") && !isHosted(site.name);
  return [...new Set([...(backend === undefined ? [] : [backend.language]), ...(rendering ? [site.language] : [])])];
}

const isHosted = (name: string): boolean => KNOWN_PLATFORMS.some((platform) => platform.name === name && platform.hosted === true);

/** The wanted alternative of a stack's framework that is built: the first that names a framework, else the first. */
function builtAlternative(stack: StackFramework): string {
  return firstNamingFramework(stack.framework) ?? readStack(stack.framework).alternatives[0] ?? "";
}

/**
 * The platform that hosts the site itself, when the site is built in it: a site builder ("Wix") without a server back
 * end, or a hosted shop ("Shopify") that the client names without a framework, a headless use or an unknown word.
 */
export function hostingPlatform(stack: StackFramework): KnownPlatform | undefined {
  const [site, ...others] = frameworkProfiles(stack);
  if (others.some(({ server }) => server)) return undefined;
  if (site === undefined && /[?Y]/.test(stackWords(stack.framework).kinds)) return undefined;
  return platformsIn([builtAlternative(stack)]).find(({ hosted, name }) => hosted === true && (site === undefined || name === site.name));
}

/** The languages a client may name instead of a framework, by the words for them. */
const NAMED_LANGUAGES: ReadonlyMap<string, string> = new Map([
  ...FRAMEWORK_PROFILES.filter(({ server }) => server).map(({ language }) => [language.toLowerCase(), language] as const),
  ["node", "TypeScript"],
]);

/**
 * What a hosting must run where the plan has no framework that says so: the language the client names ("PHP and MySQL"),
 * the one a shop or CMS runs on ("PrestaShop") or its own name ("Strapi"), and the whole text when it names something
 * unknown ("TYPO3"). Empty for other known tools ("TypeScript and Tailwind CSS"), for a CMS that needs no server
 * ("Sanity"), and for a text that the preferred-stack-unclear gap asks about.
 */
export function unsettledNeeds(stack: StackFramework): string[] {
  const { asks, refusedTools } = readStack(stack.framework);
  if (asks || frameworkProfiles(stack).length > 0) return [];
  return [
    ...(stackWords(stack.framework).kinds.includes("?") ? [stack.framework] : []),
    ...[...NAMED_LANGUAGES]
      .filter(([word]) => containsTerm(stack.framework, [word]) && !refusedTools.some((tool) => containsTerm(tool, [word])))
      .map(([, language]) => language),
    ...platformsIn([builtAlternative(stack)]).flatMap(({ name, hosted, server = name }) =>
      hosted === true || server === null ? [] : [server],
    ),
  ];
}

/**
 * Id of the one platform of a layer the client settles on: the one constraints.mustUse requires plainly, else the
 * `preferred` one (preferredCms, preferredCommerce), which of alternatives is the first, as for frameworks
 * (NX-AUD-093). Null when the text of the stack (`chosen`) names another one.
 */
function settledPlatform(
  brief: ProjectBrief,
  layers: readonly PlatformLayer[],
  preferred: KnownPlatform | undefined,
  chosen: string | null,
): string | null {
  const required = plainlyRequired(brief).filter(({ layer }) => layers.includes(layer));
  const [platform, ...others] = required.length > 0 ? required : [preferred];
  return platform !== undefined && others.length === 0 && names(chosen, platform) ? platformId(platform.name) : null;
}

/** The ids of a finished stack, from the readings its texts and its language come from. */
function stackIds(draft: Draft, brief: ProjectBrief, profile: ProjectProfile): StackIds {
  const frameworks = frameworkProfiles(draft);
  const [site] = frameworks;
  const server = frameworks.find((entry) => entry.server);
  const cms = frameworks.find((entry) => entry.cms === true);
  const runtime: SiteRuntime = isDynamicProfile(profile) || server !== undefined ? "server" : "static";
  return {
    frameworkId: site === undefined ? null : platformId(site.name),
    backendId: server === undefined || server === site ? null : platformId(server.name),
    cmsId:
      cms !== undefined && draft.cms?.includes(cms.name) === true
        ? platformId(cms.name)
        : settledPlatform(brief, ["cms", "builder"], preferredCms(brief), draft.cms),
    commerceId: settledPlatform(brief, ["commerce"], preferredCommerce(brief), draft.data),
    hostingId: clientHostId(clientHosting(brief)),
    runtime,
  };
}

/** Lint/type-check and unit-test tooling of a language, in the workflow validation notation. */
interface LanguageToolchain {
  lint: string;
  unit: string;
}

/** The catalog's TypeScript toolchain, as its validation entries name it. */
export const TYPESCRIPT_TOOLCHAIN: LanguageToolchain = { lint: "eslint + tsc", unit: "vitest" };

/** Toolchains of the other languages FRAMEWORK_PROFILES names. */
const LANGUAGE_TOOLCHAINS: Readonly<Record<string, LanguageToolchain>> = {
  Python: { lint: "ruff + mypy", unit: "pytest" },
  PHP: { lint: "PHP_CodeSniffer + PHPStan", unit: "PHPUnit" },
  Ruby: { lint: "RuboCop", unit: "RSpec or Minitest" },
  Go: { lint: "gofmt + go vet", unit: "go test" },
  "C#": { lint: "dotnet format + .NET analyzers", unit: "xUnit" },
  Java: { lint: "Checkstyle + javac", unit: "JUnit" },
  Elixir: { lint: "mix format + Credo", unit: "ExUnit" },
};

function toolchain(language: string): LanguageToolchain {
  return LANGUAGE_TOOLCHAINS[language] ?? TYPESCRIPT_TOOLCHAIN;
}

/**
 * Languages of a stack: its language (the site framework's), then the language of every known
 * server back end named with the framework in another language ("Next.js with Django REST" gives
 * TypeScript and Python).
 */
export function stackLanguages(stack: StackFramework & Pick<StackRecommendation, "language">): string[] {
  const languages = [stack.language];
  for (const profile of frameworkProfiles(stack)) {
    if (profile.server && !languages.includes(profile.language)) languages.push(profile.language);
  }
  return languages;
}

/**
 * The stack's replacements for the TypeScript toolchain the workflow catalog names: the scaffold
 * phrase for "TypeScript strict mode", and the lint/type-check and unit-test entries for the
 * validation entries "eslint + tsc" and "vitest". A TypeScript-only stack gets the catalog's own
 * wording back.
 */
export function stackToolchain(stack: StackFramework & Pick<StackRecommendation, "language">): {
  scaffold: string;
  lint: string[];
  unit: string[];
} {
  const languages = stackLanguages(stack);
  return {
    scaffold: listJoin(
      languages.map((language) =>
        language === "TypeScript" ? `${language} strict mode` : `${language} (strict type checking where available)`,
      ),
    ),
    lint: languages.map((language) => toolchain(language).lint),
    unit: languages.map((language) => toolchain(language).unit),
  };
}

/** Rule-based data layer of an application: Drizzle ORM is a TypeScript library. */
const DRIZZLE = "Drizzle ORM";
/** TypeScript-only tools of the rule-based application stack. */
const TYPESCRIPT_ONLY_TOOLS = [DRIZZLE, "Auth.js"] as const;
/** The rule-based unit-test runner (DEFAULT_TESTING): a JavaScript/TypeScript runner. */
const VITEST = "Vitest";

/**
 * Make the stack consistent with a framework that replaced the rule-based one (preferredStack or a
 * mustUse framework). Every known framework named counts: the first is the site framework, and a
 * server framework named with a front end ("Django backend with an Astro frontend") is its back end.
 *
 * - The language follows the site framework; the unit-test runner follows each language.
 * - A server framework replaces the rule-based static or serverless hosting, and a CMS framework or
 *   a server framework replaces the rule-based CMS (`ruleCms`, null when the layer holds none or one
 *   that constraints.mustUse requires or constraints.preferredStack names: those never change here).
 * - The data layer and auth belong to the server back end, or to the site framework without one:
 *   when that is not TypeScript, Drizzle ORM is replaced by its ORM, or, for a static site
 *   generator (Hugo, Jekyll) with no back end, by an ORM chosen with a separate back end, which a
 *   dynamic profile (accounts, payments, a shop) then needs for its server work and hosting.
 *
 * Returns the rule-based rationale lines the override made obsolete (removed from draft.rationale),
 * marked as superseded. A framework named together with others keeps its own lines.
 */
function reconcileFramework(
  draft: Draft,
  ruleFramework: string,
  ruleLines: ReadonlySet<string>,
  dynamic: boolean,
  ruleCms: string | null,
): string[] {
  const rule = knownFrameworks(ruleFramework)[0];
  const named = frameworkProfiles(draft);
  if (draft.framework === ruleFramework || (rule !== undefined && named.length === 1 && named[0] === rule)) return [];

  const site = named[0];
  const server = named.find((profile) => profile.server);
  const frontEnd = site !== undefined && site !== server ? site : undefined;
  const owner = server ?? site;

  const obsolete: ((line: string) => boolean)[] = [];
  const notes: string[] = [];
  // Lines naming the replaced framework ("Astro: content-focused…", "…Astro with a serverless adapter…").
  if (rule === undefined || !named.includes(rule)) {
    const ruleName = rule?.name ?? ruleFramework;
    obsolete.push((line) => line.includes(ruleName));
  }

  if (site !== undefined) {
    draft.language = site.language;
    const units = stackLanguages(draft).map((language) =>
      language === "TypeScript" ? VITEST : toolchain(language).unit,
    );
    draft.testing = draft.testing.flatMap((tool) => (tool === VITEST ? units : [tool]));
    if (frontEnd !== undefined && server !== undefined) {
      notes.push(
        `${frontEnd.name} is the site (front-end) framework, so the language is ${frontEnd.language}; ${server.name} is the back end (${server.language}).`,
      );
    }
  }

  if (owner !== undefined && owner.language !== "TypeScript") {
    obsolete.push((line) => TYPESCRIPT_ONLY_TOOLS.some((tool) => line.includes(tool)));
    if (owner.server) {
      if (draft.data !== null && draft.data.includes(DRIZZLE)) {
        draft.data = draft.data.replace(DRIZZLE, `the ORM and migrations of ${owner.name}`);
      }
    } else {
      if (draft.data !== null && draft.data.includes(DRIZZLE)) {
        draft.data = draft.data.replace(DRIZZLE, "the ORM of a separate back end (chosen in the architecture workflow)");
      }
      if (dynamic) {
        draft.hosting = `Static hosting for the ${owner.name} site plus application hosting for a separate back end (chosen in the architecture workflow) — final choice and account owned by client`;
        notes.push(
          `${owner.name} is a static site generator with no server runtime: the accounts, payments or database the project needs require a separate back end, chosen in the architecture workflow.`,
        );
      }
    }
  }

  if (server !== undefined) {
    // Decided by the data layer: a commerce platform fixed by the brief replaced the self-hosted option.
    const selfHosted = selfHostedIn(draft.data);
    const fixed = /\((?:required by )?constraints\./.test(draft.data ?? "");
    const shopHosting =
      selfHosted === undefined ? "" : ` (plus ${selfHostedHosting(selfHosted)}${fixed ? "" : " if it is chosen"})`;
    const front = frontEnd !== undefined ? `, with the ${frontEnd.name} front end on static or serverless hosting or served by it` : "";
    draft.hosting = `Application hosting for ${server.name} (${server.language}): PaaS or VPS${front} — final choice and account owned by client${shopHosting}`;
    obsolete.push((line) => line.startsWith("Static output") || line.startsWith("Payments need server endpoints"));
    notes.push(
      `${server.name} needs an application server (${server.language}), so it replaces the rule-based static or serverless hosting.`,
    );
  }

  const cmsOwner = named.find((profile) => profile.cms === true) ?? server;
  if (cmsOwner !== undefined && ruleCms !== null && (cmsOwner.cms === true || ruleCms.startsWith("Git-based CMS"))) {
    draft.alternatives.unshift(`${ruleCms} (rule-based recommendation)`);
    draft.cms =
      cmsOwner.cms === true
        ? `${cmsOwner.name} (the framework is the CMS)`
        : `${cmsOwner.name} admin or a headless CMS (chosen in the architecture workflow)`;
    obsolete.push((line) => line.startsWith("Git-based CMS") || line.startsWith("Headless CMS"));
    notes.push(
      cmsOwner.cms === true
        ? `${cmsOwner.name} is itself a CMS, so it replaces the rule-based CMS (${ruleCms}).`
        : `A Git-based CMS edits a static site's repository, so with ${cmsOwner.name} the CMS is its admin or a headless CMS.`,
    );
  }

  const superseded: string[] = [];
  draft.rationale = draft.rationale.filter((line) => {
    if (!ruleLines.has(line) || !obsolete.some((test) => test(line))) return true;
    superseded.push(`Superseded by the framework override (${draft.framework}): ${line}`);
    return false;
  });
  draft.rationale.push(...notes);
  return superseded;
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
 * replaces the rule-based one (unless constraints.preferredStack names a stack; the stack is
 * then `overridden` with frameworkSource "mustUse", see reconcileFramework; a required front-end
 * framework and a required server framework are combined, "Astro with Django"), and a hosted
 * site builder is recorded without switching the framework, as whether the site is built in it is
 * an architecture decision. Each applied requirement is listed in constraintNotes, and whatever it
 * replaces is kept first among the alternatives: the rule-based choice labelled "(rule-based
 * recommendation)", and every CMS or site builder that earlier requirements had put in the CMS layer
 * (e.g. mustUse [WordPress, Wix], [Wix, Squarespace], or [Decap, Keystatic, Wix] where the rule-based
 * Git CMS already names both Decap and Keystatic) labelled "(required by constraints.mustUse)" in
 * the order they were applied (KNOWN_PLATFORMS order), with the note naming each of them
 * ("replacing Astro, the required Decap CMS, the required Keystatic and the hosting"). Every
 * replaced CMS is kept once. A required framework replaced by another of its kind is labelled the
 * same way (such a brief gets the must-use-conflict gap).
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
  // KNOWN_PLATFORMS lists the front-end frameworks before the server ones, so it is known by then.
  let requiredFrontEnd: string | null = null;
  let requiredServer: string | null = null;
  const ruleFramework = draft.framework;
  const preferred = replacesFramework(preferredStack(brief));
  for (const platform of requiredPlatforms(brief)) {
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
      case "framework": {
        if (preferred) break;
        const server = isServerFramework(platform);
        if (server && requiredFrontEnd !== null) {
          if (requiredServer === null) {
            draft.constraintNotes.push(
              `${requiredFrontEnd} and ${platform.name} are both required by constraints.mustUse: ${requiredFrontEnd} is the front end and ${platform.name} the back end; how they are connected is decided in the architecture workflow.`,
            );
          } else {
            draft.alternatives.unshift(`${requiredServer} (required by constraints.mustUse)`);
            draft.constraintNotes.push(
              `${platform.name} is required by constraints.mustUse and replaces the required ${requiredServer} as the back end of ${requiredFrontEnd}.`,
            );
          }
          requiredServer = platform.name;
          draft.framework = `${requiredFrontEnd} with ${platform.name}`;
          draft.overridden = true;
          draft.frameworkSource = "mustUse";
          break;
        }
        const previous: string | null = requiredServer ?? requiredFrontEnd;
        if (server) requiredServer = platform.name;
        else requiredFrontEnd = platform.name;
        if (names(draft.framework, platform)) break;
        draft.alternatives.unshift(
          previous === null ? `${draft.framework} (rule-based recommendation)` : `${previous} (required by constraints.mustUse)`,
        );
        draft.constraintNotes.push(
          `${platform.name} is required by constraints.mustUse and replaces the ${previous === null ? `rule-based framework (${draft.framework})` : `required ${previous}`}; compatibility with the remaining stack is validated in the architecture workflow.`,
        );
        draft.framework = platform.name;
        draft.overridden = true;
        draft.frameworkSource = "mustUse";
        if (draft.framework === ruleFramework) {
          // Back to the rules' own choice (mustUse [Nuxt, Astro]): neither an override nor an alternative to itself.
          draft.alternatives = draft.alternatives.filter((line) => line !== `${ruleFramework} (rule-based recommendation)`);
          draft.overridden = false;
          delete draft.frameworkSource;
        }
        break;
      }
    }
  }
}

/** An alternative cut out of a bracket ("React (Next.js", "Astro)" of "React (Next.js or Remix)") with its brackets paired. */
function pairBrackets(option: string): string {
  const opened = option.split("(").length - option.split(")").length;
  if (opened > 0) return `${option}${")".repeat(opened)}`;
  return opened < 0 && !option.includes("(") ? option.replaceAll(")", "") : option;
}

/**
 * Framework of a preferred stack: the client's text, or the chosen one of its alternatives. A framework
 * of the other kind that constraints.mustUse requires is combined with it ("Next.js front end with
 * Django") and noted in constraintNotes. A stack naming no
 * framework is used with the required one ("Next.js + TypeScript and Tailwind CSS"), or with a required
 * CMS in whose language it is ("WordPress + PHP and MySQL"; see requiredWithPreferred). A text that is
 * not plain stands alone.
 */
function preferredFramework(draft: Draft, brief: ProjectBrief, preferred: PreferredStack): string {
  const [option] = preferred.alternatives;
  if (option === undefined) return preferred.text;
  const together = requiredWithPreferred(brief, preferred);
  if (together.length > 0) return `${together.map((platform) => platform.name).join(" with ")} + ${pairBrackets(option)}`;
  const named = frameworksBeside(option, requiredPlatforms(brief));
  // Of alternatives ("Next.js or Astro", "Shopify or WooCommerce") one is built, so only it is the framework
  // (NX-AUD-093). Unknown words that name no framework ("Whatever is best or cheapest") offer no such choice.
  const choice = named.length > 0 || !stackWords(preferred.text).kinds.includes("?");
  const literal =
    preferred.alternatives.length === 1 || !choice ? preferred.text : pairBrackets(chosenAlternative(brief) ?? option);
  const site = named.find((profile) => !profile.server);
  const server = named.find((profile) => profile.server);
  if ((site === undefined) === (server === undefined)) return literal;
  const required = plainlyRequired(brief).find(
    (platform) => platform.layer === "framework" && isServerFramework(platform) === (server === undefined),
  );
  if (required === undefined) return literal;
  // Beside a negation or an alternative the combined name would be misread, so the framework is named alone.
  const plain = preferred.alternatives.length === 1 && option === preferred.text.trim();
  const own = plain ? option : (named[0]?.name ?? option);
  draft.constraintNotes.push(
    `${required.name} is required by constraints.mustUse and is combined with the preferred ${named[0]?.name ?? option} as its ${server === undefined ? "back end" : "front end"}; how they are connected is decided in the architecture workflow.`,
  );
  return server === undefined ? `${own} with ${required.name}` : `${required.name} with ${own}`;
}

/**
 * Apply the commerce platform and the CMS or site builder that constraints.preferredStack names,
 * unless constraints.mustUse requires one for that layer (preferredCommerce, preferredCms). The CMS
 * is set also when the rules chose none, or named it as one option of several.
 */
function applyPreferredPlatforms(draft: Draft, brief: ProjectBrief): void {
  const commerce = preferredCommerce(brief);
  if (commerce !== undefined && draft.data !== null && draft.data.startsWith("Commerce platform:")) {
    draft.alternatives.unshift(`${draft.data.replace(/^Commerce platform: /, "")} (rule-based recommendation)`);
    draft.data = `Commerce platform: ${commerce.name} (constraints.preferredStack)`;
    draft.rationale.push(`${commerce.name} is named in constraints.preferredStack and replaces the rule-based commerce platform.`);
  }
  const cms = preferredCms(brief);
  if (cms === undefined) return;
  const replaced = draft.cms === null ? "is the CMS" : `replaces the rule-based CMS (${draft.cms})`;
  if (draft.cms !== null) draft.alternatives.unshift(`${draft.cms} (rule-based recommendation)`);
  if (cms.layer === "builder") {
    draft.cms = `${cms.name} (hosted site builder, constraints.preferredStack)`;
    draft.rationale.push(
      `${cms.name} (a hosted site builder) is named in constraints.preferredStack and ${replaced}; whether its own hosting also replaces the recommended one is decided in the architecture workflow.`,
    );
    return;
  }
  // Decap and Keystatic edit the site's repository, so they need no workspace of their own.
  const kind = GIT_CMS_OPTIONS.some((option) => option.name === cms.name) ? "Git-based CMS, " : "";
  draft.cms = `${cms.name} (${kind}constraints.preferredStack)`;
  draft.rationale.push(`${cms.name} is named in constraints.preferredStack and ${replaced}.`);
}

/** Site frameworks the rules fall back to when the client rules out the rule-based one, in order. */
const FALLBACK_FRAMEWORKS = [
  { name: "Next.js", label: NEXT },
  { name: "SvelteKit", label: "SvelteKit" },
  { name: "Nuxt", label: "Nuxt" },
] as const;

/**
 * Replace a rule-based framework that constraints.preferredStack rules out ("Not Astro") when nothing
 * the client names replaces it. It is still a rule-based choice, so the stack is not `overridden`; the
 * constraint note says why it differs. Returns whether it was replaced.
 */
function replaceRuledOutFramework(draft: Draft, excluded: ReadonlySet<string>): boolean {
  const current = knownFrameworks(draft.framework)[0];
  if (current === undefined || !excluded.has(current.name)) return false;
  const next = FALLBACK_FRAMEWORKS.find((option) => !excluded.has(option.name));
  draft.framework = next?.label ?? "Site framework chosen in the architecture workflow";
  if (next !== undefined) draft.alternatives = draft.alternatives.filter((line) => !line.startsWith(next.name));
  draft.constraintNotes.push(
    `${current.name}, the rule-based framework, is ruled out by constraints.preferredStack: ${next === undefined ? "a site framework is chosen in the architecture workflow" : `${next.name}, the next option, is recommended instead`}.`,
  );
  return true;
}

/** Select the recommended stack for a project. Pure and deterministic. */
export function selectStack(brief: ProjectBrief, profile: ProjectProfile): StackRecommendation {
  const sources = migrationSourcePlatforms(brief, profile);
  const excluded = excludedPlatforms(brief, profile);
  const draft = baseStack(profile, excluded);
  const ruleFramework = draft.framework;
  const ruleCms = draft.cms;
  const ruleHosting = draft.hosting;
  const ruleLines = new Set(draft.rationale);
  const commerce = draft.data !== null && draft.data.startsWith("Commerce platform:");
  for (const platform of sources) {
    if (platform.layer === "commerce" && commerce) {
      draft.constraintNotes.push(
        `${platform.name} is the current platform named in the brief: it is the data-migration source and is not recommended again; if the client wants to stay on it, the audit revisits the platform choice.`,
      );
    }
  }
  applyMustUsePlatforms(draft, brief);
  const original = draft.framework;
  const preferred = preferredStack(brief);
  const overriding = preferred !== undefined && replacesFramework(preferred);
  if (overriding) draft.framework = preferredFramework(draft, brief, preferred);
  const replaced = !overriding && replaceRuledOutFramework(draft, excluded);
  draft.rationale.push(...draft.constraintNotes);

  if (overriding) {
    const together = requiredWithPreferred(brief, preferred).map((platform) => platform.name);
    draft.overridden = true;
    draft.frameworkSource = together.length > 0 ? "mustUse" : "preferredStack";
    draft.rationale.push(
      together.length > 0
        ? `${listJoin(together)}, required by constraints.mustUse, and the preferred stack (constraints.preferredStack = "${preferred.text}") are used together; rule-based choice was ${original}. Compatibility with the remaining stack is validated in the architecture workflow.`
        : `Framework overridden by client preference (constraints.preferredStack = "${preferred.text}"); rule-based choice was ${original}. Compatibility with the remaining stack is validated in the architecture workflow.`,
    );
    // The rules' own framework, used with the preferred tools, is no alternative to itself.
    if (draft.framework !== original && !together.some((name) => name === knownFrameworks(original)[0]?.name)) {
      draft.alternatives.unshift(`${original} (rule-based recommendation)`);
    }
    applyPreferredPlatforms(draft, brief);
  } else if (preferred !== undefined) {
    draft.rationale.push(
      `constraints.preferredStack ("${preferred.text}") names no wanted stack${preferred.asks ? "" : ", only what to avoid"}${replaced ? "" : ": the framework is not overridden by it"}.`,
    );
  }

  // The rules' framework lines are superseded, not listed first, and the language, hosting and
  // CMS follow the final framework. The rule-based CMS value may name a required one ("Decap CMS").
  const cmsRequired = requiredPlatforms(brief).some((platform) => platform.layer === "cms" && names(draft.cms, platform));
  const superseded = reconcileFramework(
    draft,
    ruleFramework,
    ruleLines,
    isDynamicProfile(profile),
    draft.cms === ruleCms && !cmsRequired ? ruleCms : null,
  );
  // The self-hosted platform's hosting follows the final data layer: a fixed Shopify needs no Medusa hosting.
  if (commerce && draft.hosting === ruleHosting) draft.hosting = commerceHosting(draft.data);
  // What the client rules out is no alternative either.
  draft.alternatives = draft.alternatives.filter((line) => !platformsIn([line]).some((platform) => excluded.has(platform.name)));

  // A rule-based CMS line is obsolete whatever replaced that CMS (constraints.mustUse, the preferred
  // stack), not only when the framework did.
  if (ruleCms !== null && draft.cms !== null && draft.cms !== ruleCms) {
    const stale = (line: string): boolean => ruleLines.has(line) && /^(?:Git-based|Headless) CMS/.test(line);
    const cms = draft.cms.replace(/ \(.*$/, "");
    superseded.push(...draft.rationale.filter(stale).map((line) => `Superseded by the CMS choice (${cms}): ${line}`));
    draft.rationale = draft.rationale.filter((line) => !stale(line));
  }

  // Multilingual sites need locale-aware routing; the solution depends on the FINAL framework
  // (after any client override). Several locales imply multilingual even without the capability.
  if (has(profile, "multilingual") || profile.locales.length > 1) {
    draft.rationale.push(
      `Multilingual: i18n routing with ${i18nLibrary(draft)}, locale-prefixed URLs and hreflang alternates.`,
    );
  }

  const hosting = clientHosting(brief);
  if (hosting?.field === "constraints.hosting") {
    draft.hosting = hosting.text;
    draft.rationale.push(`Hosting set by client constraint (constraints.hosting = "${hosting.text}").`);
  } else if (hosting !== undefined) {
    const note = `${hosting.text} is required by constraints.mustUse and is the hosting.`;
    draft.hosting = `${hosting.text} (required by constraints.mustUse)`;
    draft.constraintNotes.push(note);
    draft.rationale.push(note);
  }

  draft.rationale.push(...superseded);
  return { ...draft, ...stackIds(draft, brief, profile) };
}
