import { addressOf, pagesWithoutLink } from "../plan/completeness.js";
import type { PlannedBlock, ProjectPlan } from "../types.js";

/** The data file of a project: its pages, what stands on them and its forms. No template holds it. */
export const STRUCTURE_FILE = "src/structure/pages.ts";

const blockOf = ({ id, kind, topic, titles, form, needs }: PlannedBlock): object => ({ id, kind, topic, titles, form, needs });

/**
 * The text of STRUCTURE_FILE, in the types of templates/common/src/structure/types.ts. A title can be the client's text, so the
 * site stands there as JSON, which is no code. Where in the plan something comes from says nothing to a project and is left out.
 */
export function structureFile({ site, stack: { runtime }, profile: { type, indexing } }: ProjectPlan): string {
  const structure = {
    runtime,
    onePage: type === "landing-page",
    indexing,
    pages: site.pages.map(({ id, type: pageType, topic, parent, navigation, access, versions, blocks }) => ({ id, type: pageType, topic, parent, navigation, access, versions, blocks: blocks.map(blockOf) })),
    everywhere: site.everywhere.map(blockOf),
    forms: site.forms.map(({ id, purpose, fields }) => ({ id, purpose, fields })),
  };
  return `import type { Structure } from "./types.ts";

/**
 * The pages of this site, what stands on each of them and its forms. Written once from the plan, and yours from then on: add or
 * change a page here and in nexora.project.json. A title of null shows a mark until somebody gives it.
 */
export const structure: Structure = ${JSON.stringify(structure, null, 2)};
`;
}

interface ProjectBlock { id: string; form: string | null; needs: string[] }
export interface ProjectPages {
  /** Whether search engines may list the site; one of its pages only when everybody may open it, too. */
  indexing: string;
  pages: { id: string; type: string; access: string; linked: boolean; versions: { locale: string; address: string }[]; blocks: ProjectBlock[] }[];
  /** The blocks that stand on every page. */
  everywhere: ProjectBlock[];
}

/** The pages for nexora.project.json: by their ids, without a title. The page of an entry has ":entry" in its address. */
export function projectPages({ site, profile: { locales, indexing } }: ProjectPlan): ProjectPages {
  const withoutLink = pagesWithoutLink(site);
  const partsOf = (blocks: readonly PlannedBlock[]): ProjectBlock[] => blocks.map(({ id, form, needs }) => ({ id, form, needs }));
  return {
    indexing,
    pages: site.pages.map((page) => ({
      id: page.id,
      type: page.type,
      access: page.access,
      linked: !withoutLink.includes(page),
      versions: page.versions.map(({ locale, path }) => ({ locale, address: addressOf(locale, path, locales) })),
      blocks: partsOf(page.blocks),
    })),
    everywhere: partsOf(site.everywhere),
  };
}
