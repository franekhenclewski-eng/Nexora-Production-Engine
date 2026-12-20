import type { ProjectBrief } from "../brief/schema.js";
import type { Capability, Classification, ProjectType } from "../types.js";
import { containsTerm, normalizeText } from "./features.js";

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

const MODERNIZATION_STEMS = "(?:redesign|moderni|refresh|migrat|migrac|rebuild|revamp|przebudow|odswiez)";

/**
 * Remove negated modernization statements ("no migration needed", "we do not plan a redesign",
 * "bez przebudowy", "migracja nie jest potrzebna") so they do not count as modernization intent.
 * Works on normalized text (lowercase, no diacritics).
 */
export function stripNegatedModernization(text: string): string {
  const normalized = normalizeText(text);
  const before = new RegExp(
    `\\b(?:no|not|without|never|nie|bez|zadnej|zadnego|zadna)\\b(?:\\s+\\S+){0,3}?\\s+${MODERNIZATION_STEMS}\\S*`,
    "g",
  );
  const after = new RegExp(
    `\\b${MODERNIZATION_STEMS}\\S*(?:\\s+\\S+){0,2}?\\s+(?:is\\s+|are\\s+)?(?:not\\s+(?:needed|planned|required|necessary)|unnecessary|niepotrzebn\\S*|nie\\s+(?:jest|sa)\\s+potrzebn\\S*|nie\\s+planujemy)`,
    "g",
  );
  return normalized.replace(after, " ").replace(before, " ");
}

/**
 * Wording that refers to the client's current website ("obecnej strony", "our existing site",
 * "the old WordPress"). Together with MODERNIZATION_TERMS it reveals an existing site even when
 * the brief gives no URL; on its own ("current offers") it does not.
 */
const EXISTING_SITE_TERMS = [
  "existing",
  "current",
  "old",
  "outdated",
  "legacy",
  "our website",
  "our site",
  "our store",
  "our shop",
  "obecn*",
  "istniejac*",
  "dotychczasow*",
  "stara",
  "starej",
  "stary",
  "starego",
  "starym",
  "przestarzal*",
  "naszej strony",
  "nasza strone",
  "naszego sklepu",
  "aktualnej strony",
  "aktualna strone",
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
  const purpose = brief.project.purpose;
  const purposeAndNotes = `${purpose}\n${brief.notes ?? ""}`;
  const modernizationIntent = containsTerm(stripNegatedModernization(purposeAndNotes), MODERNIZATION_TERMS);
  const hasUrl = Boolean(brief.business?.existingWebsite);
  // Without a URL, an existing site is still evident from "rebuild/migrate" + "current/old site".
  const describedSite = !hasUrl && modernizationIntent && containsTerm(purposeAndNotes, EXISTING_SITE_TERMS);
  const hasExistingSite = hasUrl || describedSite;
  const reasons: string[] = [];

  if (brief.project.type) {
    return result(brief.project.type, 1, [`Project type given explicitly in the brief: ${brief.project.type}.`], hasExistingSite);
  }

  const has = (capability: Capability): boolean => capabilities.includes(capability);

  if (hasExistingSite) {
    if (modernizationIntent) {
      reasons.push(
        describedSite
          ? "The purpose/notes describe redesigning or migrating the current website (no URL given in business.existingWebsite)."
          : "Existing website referenced and the purpose/notes describe a redesign or migration.",
      );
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
