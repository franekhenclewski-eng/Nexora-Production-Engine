import type { PlannedBlock, PlannedPage, PlannedSite, ProjectPlan } from "../types.js";

/** The data file of a project: its pages, what stands on them and its forms. No template holds it. */
export const STRUCTURE_FILE = "src/structure/pages.ts";

const blockOf = ({ id, kind, topic, titles, form, needs }: PlannedBlock): object => ({ id, kind, topic, titles, form, needs });

/**
 * The text of STRUCTURE_FILE, in the types of templates/common/src/structure/types.ts. A title can be the client's text, so the
 * site stands there as JSON, which is no code. Where in the plan something comes from says nothing to a project and is left out.
 */
export function structureFile({ site, stack: { runtime }, profile: { type } }: ProjectPlan): string {
  const structure = {
    runtime,
    onePage: type === "landing-page",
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

/**
 * The pages that no link of a project leads to: they are opened by a control, such as the basket, or by another system. Header and
 * footer name the pages of the top level that have a place there, and each page those below it. A page of an entry is none of them.
 */
export function pagesWithoutLink({ pages }: PlannedSite): PlannedPage[] {
  const isLinked = ({ type, navigation, parent }: PlannedPage): boolean => {
    if (type === "home" || (parent === null && navigation !== "none")) return true;
    const above = pages.find(({ id }) => id === parent);
    return above !== undefined && isLinked(above);
  };
  return pages.filter((page) => page.type !== "entry" && !isLinked(page));
}

export interface ProjectPages {
  pages: { id: string; type: string; access: string; versions: { locale: string; address: string }[]; blocks: string[]; forms: string[] }[];
  /** Ids of the blocks that stand on every page. */
  everywhere: string[];
}

/** The pages for nexora.project.json: by their ids, without a title. The page of an entry has ":entry" in its address. */
export function projectPages({ site, profile: { locales } }: ProjectPlan): ProjectPages {
  const formsOf = (blocks: readonly PlannedBlock[]): string[] => blocks.flatMap(({ form }) => form ?? []);
  return {
    pages: site.pages.map(({ id, type, access, versions, blocks }) => ({
      id,
      type,
      access,
      // The start page of the first language is "/", of any other one "/<language>/".
      versions: versions.map(({ locale, path }) => ({ locale, address: ["", ...(locale === locales[0] ? [] : [locale.toLowerCase()]), ...(path === "" ? [] : [path]), ""].join("/") })),
      blocks: blocks.map((block) => block.id),
      forms: formsOf(blocks),
    })),
    everywhere: site.everywhere.map(({ id }) => id),
  };
}
