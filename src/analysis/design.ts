import type { ProjectBrief } from "../brief/schema.js";
import { characterOfIndustry } from "../knowledge/industries.js";
import type { DesignCharacter, DesignDirection, ProjectType } from "../types.js";

/** The character of a site whose brief chooses none, by the kind of site. */
const CHARACTER_OF: Record<ProjectType, DesignCharacter> = {
  "landing-page": "bold",
  "marketing-site": "calm",
  portfolio: "editorial",
  "blog-content": "editorial",
  "e-commerce": "practical",
  "web-application": "practical",
  modernization: "calm",
};

/** Kinds of site that say nothing about the client: there the industry decides, when the engine knows it. */
const OPEN_TYPES: ReadonlySet<ProjectType> = new Set(["marketing-site", "modernization"]);

/** What decided the character: the brief itself, its business.industry or the kind of site. */
export type CharacterSource = "brief" | "industry" | "type";

/**
 * The character of the design and what decided it. Of the client's words only the short field business.industry is read,
 * by a closed table; no sentence is (ADR-0008).
 */
export function designCharacter({ design, business }: ProjectBrief, type: ProjectType): { character: DesignCharacter; source: CharacterSource } {
  if (design?.character !== undefined) return { character: design.character, source: "brief" };
  const ofIndustry = OPEN_TYPES.has(type) ? characterOfIndustry(business?.industry) : undefined;
  return ofIndustry === undefined ? { character: CHARACTER_OF[type], source: "type" } : { character: ofIndustry, source: "industry" };
}

/** What the design system of the project starts from; the generator makes the rest of it (ADR-0008). */
export const designDirection = (brief: ProjectBrief, type: ProjectType): DesignDirection => ({
  character: designCharacter(brief, type).character,
  primaryColor: brief.design?.primaryColor ?? null,
});
