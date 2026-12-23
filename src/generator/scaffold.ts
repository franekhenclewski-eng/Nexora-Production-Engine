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
  /** Folders with the template files; a file of a later folder replaces that of an earlier one. */
  templates(runtime: SiteRuntime): readonly string[];
}

/** The scaffolds of the engine. None yet: each comes with its templates. */
export const SCAFFOLDS: readonly Scaffold[] = [];
