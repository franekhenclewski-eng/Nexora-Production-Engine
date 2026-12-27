import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SiteRuntime } from "../types.js";

/** The Node.js the scaffolds need: this major version, from this minor one on, as `engines` in their package.json says. */
export const PROJECT_NODE = { major: 24, minor: 16 } as const;

/**
 * What the generator knows of one framework (ADR-0005): the folders with its template files. Which files differ per project
 * is the same for every scaffold (render.ts).
 */
export interface Scaffold {
  /** `stack.frameworkId` of the plans it builds. */
  id: string;
  name: string;
  /** Raised with every change of its templates. */
  version: number;
  /** The package in package.json whose version is that of the framework. */
  frameworkPackage: string;
  runtimes: readonly SiteRuntime[];
  /**
   * Ids of the hosts with a platform of their own (OWN_PLATFORM_HOSTS) that run its server build as it is, as Vercel runs
   * Next.js. For the others of them the adapter has to be exchanged.
   */
  runsAsBuiltOn: readonly string[];
  /** The folder of the files that a project serves as they are. */
  publicFolder: string;
  /** Folders with the template files; a file of a later folder replaces that of an earlier one. */
  templates(runtime: SiteRuntime): readonly string[];
}

/** templates/ of the package, seen from src/ as from dist/. */
const TEMPLATES = fileURLToPath(new URL("../../templates/", import.meta.url));
const templates = (id: string): Scaffold["templates"] => (runtime) => ["common", `${id}/files`, `${id}/${runtime}`].map((folder) => join(TEMPLATES, folder));

/** The scaffolds of the engine. After a change of a template, tests/scaffolds.test.ts asks for a new version. */
export const SCAFFOLDS: readonly Scaffold[] = [
  {
    id: "astro",
    name: "Astro",
    version: 7,
    frameworkPackage: "astro",
    runtimes: ["static", "server"],
    runsAsBuiltOn: [],
    publicFolder: "public",
    templates: templates("astro"),
  },
  {
    id: "next-js",
    name: "Next.js",
    version: 7,
    frameworkPackage: "next",
    runtimes: ["static", "server"],
    // Both take the project as it is and add their own adapter when they build it (Netlify: its documentation, 2026-12-23).
    runsAsBuiltOn: ["vercel", "netlify"],
    publicFolder: "public",
    templates: templates("next-js"),
  },
  {
    id: "sveltekit",
    name: "SvelteKit",
    version: 7,
    frameworkPackage: "@sveltejs/kit",
    runtimes: ["static", "server"],
    runsAsBuiltOn: [],
    publicFolder: "static",
    templates: templates("sveltekit"),
  },
];
