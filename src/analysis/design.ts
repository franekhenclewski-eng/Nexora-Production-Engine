import type { ProjectBrief } from "../brief/schema.js";
import type { DesignCharacter, DesignDirection, ProjectType } from "../types.js";

/** The character of a site whose brief chooses none: by the kind of site only, as nothing is read out of a text. */
const CHARACTER_OF: Record<ProjectType, DesignCharacter> = {
  "landing-page": "bold",
  "marketing-site": "calm",
  portfolio: "editorial",
  "blog-content": "editorial",
  "e-commerce": "practical",
  "web-application": "practical",
  modernization: "calm",
};

/** What the design system of the project starts from; the generator makes the rest of it (src/generator/design/). */
export const designDirection = ({ design }: ProjectBrief, type: ProjectType): DesignDirection => ({
  character: design?.character ?? CHARACTER_OF[type],
  primaryColor: design?.primaryColor ?? null,
});
