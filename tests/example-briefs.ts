/**
 * The briefs of which `npm run check:projects` makes a project, and which of them belong to one part of it: CI runs a part for each
 * variant, that is for each framework with and without a server.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBriefFile } from "../src/brief/load.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { SCAFFOLDS } from "../src/generator/scaffold.js";
import type { ProjectPlan } from "../src/types.js";

const EXAMPLES = fileURLToPath(new URL("../examples/briefs/", import.meta.url));

/** For the variants that no example brief selects. Both companies are made up. */
const MORE_BRIEFS: Record<string, ProjectBrief> = {
  "scenario-next-js-static": {
    project: { name: "Lantern & Oak Joinery", purpose: "Present the work of a joinery" },
    goals: { primaryOutcome: "More enquiries for fitted furniture" },
    audience: { primary: "Home owners who renovate" },
    features: ["Contact form", "Gallery of finished work"],
    constraints: { preferredStack: "Next.js", hosting: "GitHub Pages" },
  },
  "scenario-sveltekit-server": {
    project: { name: "Klub Żeglarski Przystań", purpose: "Strona klubu ze strefą dla członków", locales: ["pl", "en"] },
    goals: { primaryOutcome: "Członkowie sami sprawdzają terminy rejsów" },
    audience: { primary: "Członkowie klubu" },
    features: ["Logowanie członków", "Kalendarz rejsów"],
    constraints: { preferredStack: "SvelteKit", hosting: "VPS" },
  },
};

/** The example briefs, and those above. */
export function exampleBriefs(): { name: string; brief: ProjectBrief }[] {
  const examples = readdirSync(EXAMPLES).map((file) => {
    const loaded = loadBriefFile(join(EXAMPLES, file));
    if (!loaded.ok) throw new Error(loaded.pretty);
    return { name: file.replace(/\.\w+$/, ""), brief: loaded.brief };
  });
  return [...examples, ...Object.entries(MORE_BRIEFS).map(([name, brief]) => ({ name, brief }))];
}

export interface Part { framework?: string | undefined; runtime?: string | undefined }
export const VARIANTS = SCAFFOLDS.flatMap(({ id, runtimes }) => runtimes.map((runtime) => ({ framework: id, runtime })));

/** Whether a project belongs to a part; one without a framework or a runtime has those of every one. */
export const isIn = ({ framework, runtime }: Part, part: Part): boolean => framework === (part.framework ?? framework) && runtime === (part.runtime ?? runtime);
export const isChosen = ({ stack: { frameworkId, runtime } }: ProjectPlan, part: Part): boolean => isIn({ framework: frameworkId ?? undefined, runtime }, part);
