import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, Classification, ProjectType } from "../types.js";
import { containsTerm } from "./features.js";

/** Modernization intent (EN + PL stems). Only counts when an existing website is referenced. */
const MODERNIZATION_TERMS = [
  "redesign*",
  "moderni*",
  "refresh*",
  "migrat*",
  "rebuild*",
  "revamp*",
  "przebudow*",
  "moderniz*",
  "odswiez*",
  "migrac*",
  "nowa wersja",
  "nowej wersji",
] as const;

const BLOG_TERMS = [
  "blog*",
  "magazine*",
  "news",
  "article",
  "articles",
  "magazyn*",
  "aktualnosc*",
  "artykul*",
  "wiadomosc*",
] as const;

const PORTFOLIO_TERMS = ["portfolio*"] as const;

const LANDING_TERMS = [
  "landing*",
  "one page*",
  "onepage*",
  "single page*",
  "campaign*",
  "launch*",
  "waitlist*",
  "wait list*",
  "jednostronic*",
  "kampani*",
] as const;

/**
 * Capabilities that represent a site's primary content. A blog-content site is one whose only
 * content capability is the blog (a gallery or a download centre would point elsewhere).
 */
const CONTENT_CAPABILITIES: readonly Capability[] = ["blog", "gallery", "file-downloads"];

function result(
  type: ProjectType,
  confidence: number,
  reasons: string[],
  hasExistingSite: boolean,
): Classification {
  return { type, confidence, reasons, hasExistingSite };
}

/**
 * Classify the project into a ProjectType. An explicit `project.type` wins (confidence 1);
 * otherwise ordered rules are evaluated and the first match wins (confidence 0.5..0.9).
 */
export function classifyProject(brief: ProjectBrief, capabilities: Capability[]): Classification {
  const hasExistingSite = Boolean(brief.business?.existingWebsite);
  const reasons: string[] = [];

  if (brief.project.type) {
    return result(brief.project.type, 1, [`Project type given explicitly in the brief: ${brief.project.type}.`], hasExistingSite);
  }

  const purpose = brief.project.purpose;
  const purposeAndNotes = `${purpose}\n${brief.notes ?? ""}`;
  const has = (capability: Capability): boolean => capabilities.includes(capability);

  if (hasExistingSite) {
    if (containsTerm(purposeAndNotes, MODERNIZATION_TERMS)) {
      reasons.push("Existing website referenced and the purpose/notes describe a redesign or migration.");
      return result("modernization", 0.9, reasons, hasExistingSite);
    }
    reasons.push("Existing website referenced, but no redesign/migration intent found — treated as a new build.");
  }

  if (has("e-commerce")) {
    reasons.push("Features include e-commerce (shop, cart or checkout).");
    return result("e-commerce", 0.85, reasons, hasExistingSite);
  }

  if (has("user-accounts")) {
    reasons.push("Features include user accounts/login, which implies application behaviour.");
    return result("web-application", 0.75, reasons, hasExistingSite);
  }

  const contentCapabilities = CONTENT_CAPABILITIES.filter(has);
  if (contentCapabilities.length === 1 && contentCapabilities[0] === "blog" && containsTerm(purpose, BLOG_TERMS)) {
    reasons.push("Blog is the only content capability and the purpose is publishing-oriented.");
    return result("blog-content", 0.8, reasons, hasExistingSite);
  }

  if (containsTerm(`${brief.project.name}\n${purpose}`, PORTFOLIO_TERMS)) {
    reasons.push("Project name or purpose mentions a portfolio.");
    return result("portfolio", 0.8, reasons, hasExistingSite);
  }

  if (containsTerm(purpose, LANDING_TERMS)) {
    reasons.push("Purpose describes a single-page landing, campaign or launch.");
    return result("landing-page", 0.7, reasons, hasExistingSite);
  }

  reasons.push("No specialised signals found — defaulting to a marketing/company website.");
  return result("marketing-site", 0.5, reasons, hasExistingSite);
}
