import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import type { Stats } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import { RESERVED_FOLDER_NAME } from "../../brief/schema.js";
import { KEBAB_CASE_ID, MAX_SLUG_LENGTH } from "../../knowledge/identifiers.js";

/** Folder in the user's home that holds every generated project, whichever checkout of the engine made it. */
const DEFAULT_PROJECTS_FOLDER = "nexora-projects";
/** The engine's own folder in the projects folder: runs at work and the results of the last run of each slug. */
export const STATE_FOLDER = ".nexora";
/** File in the root of a project that says NEXORA generated it, and from which plan. */
export const METADATA_FILE = "nexora.project.json";
/** `name` in the package.json of every checkout of the engine. */
const ENGINE_PACKAGE = "nexora-production-engine";

export type ProjectErrorCode =
  | "SYSTEM_UNSUPPORTED"
  | "ROOT_INVALID"
  | "ROOT_IN_ENGINE"
  | "ROOT_IN_PROJECT"
  | "SLUG_INVALID"
  | "PROJECT_EXISTS"
  | "DESTINATION_FOREIGN"
  | "DESTINATION_NOT_A_FOLDER"
  | "DESTINATION_IS_A_LINK"
  | "PATH_INVALID"
  | "LINK_LEAVES_PROJECT"
  | "NOT_COMPLETE"
  | "FILE_SYSTEM"
  | "STOPPED"
  /** What `build` threw: an install or a check that failed, or a defect. */
  | "BUILD_FAILED";

/** A project that was not created; nothing that existed was changed. `code` is stable, the message is for people. */
export class ProjectError extends Error {
  override readonly name = "ProjectError";
  constructor(
    readonly code: ProjectErrorCode,
    message: string,
    options?: ErrorOptions,
    /** Folder with the logs of the run; undefined when it kept none. */
    readonly results?: string,
  ) {
    super(message, options);
  }
}

export const errnoOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/** What stands at a path, links not followed; undefined when nothing does. */
export function entryAt(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if (errnoOf(error) === "ENOENT" || errnoOf(error) === "ENOTDIR") return undefined;
    throw error;
  }
}

function ancestorsOf(path: string): string[] {
  const found = [path];
  for (let at = path; dirname(at) !== at; at = dirname(at)) found.push(dirname(at));
  return found;
}

function isEngineCheckout(folder: string): boolean {
  try {
    return (JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { name?: unknown }).name === ENGINE_PACKAGE;
  } catch {
    return false;
  }
}

/** What the tools of a project look up in the folders above it, and would take for the project's own. */
const FOUND_FROM_BELOW = [".git", "node_modules", "package.json", "package-lock.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "yarn.lock", "bun.lock"];

export interface ProjectsRoot {
  /** Real path: no part of it is a link. */
  readonly path: string;
  /** Files above the projects that their tools can pick up. */
  readonly warnings: readonly string[];
}

/**
 * The folder that holds the projects: `requested`, or `~/nexora-projects`. Refused inside a checkout of the engine, inside
 * a generated project and where it cannot be a folder. With `create` it is made when it is missing, but only its last
 * part, so a mistyped path makes nothing; without it nothing is written.
 */
export function openProjectsRoot(requested: string | undefined, { create, home = homedir() }: { create: boolean; home?: string }): ProjectsRoot {
  if (process.platform === "win32") {
    throw new ProjectError("SYSTEM_UNSUPPORTED", "Projects are generated on Linux and macOS only: on Windows, run the engine in WSL");
  }
  const wanted = requested ?? join(home, DEFAULT_PROJECTS_FOLDER);
  if (wanted.trim() === "" || wanted.includes("\0")) throw new ProjectError("ROOT_INVALID", "The projects folder is an empty or impossible path");
  const absolute = resolve(wanted);
  let path: string;
  let exists = true;
  try {
    path = realpathSync.native(absolute);
  } catch (error) {
    if (errnoOf(error) !== "ENOENT") throw new ProjectError("ROOT_INVALID", `Cannot open the projects folder ${absolute} (${errnoOf(error)})`, { cause: error });
    if (entryAt(absolute) !== undefined) throw new ProjectError("ROOT_INVALID", `The projects folder ${absolute} is a link to a folder that does not exist`);
    try {
      path = join(realpathSync.native(dirname(absolute)), basename(absolute));
    } catch (cause) {
      throw new ProjectError("ROOT_INVALID", `Cannot create the projects folder ${absolute}: the folder above it does not exist`, { cause });
    }
    exists = false;
  }
  // Before anything is written: the real path is judged, so a link into the engine is found, too.
  const above = ancestorsOf(path);
  const engine = above.find(isEngineCheckout);
  if (engine !== undefined) {
    throw new ProjectError("ROOT_IN_ENGINE", `The projects folder ${path} is inside a checkout of the engine (${engine}): a project there would use its packages and its Git repository. Choose a folder outside it`);
  }
  const project = above.find((folder) => entryAt(join(folder, METADATA_FILE)) !== undefined || basename(folder) === STATE_FOLDER);
  if (project !== undefined) throw new ProjectError("ROOT_IN_PROJECT", `The projects folder ${path} is inside ${project}, which belongs to another project`);
  if (exists) {
    if (!lstatSync(path).isDirectory()) throw new ProjectError("ROOT_INVALID", `The projects folder ${path} is not a folder`);
  } else if (create) makeFolder(path);
  const warnings = above.flatMap((folder) =>
    FOUND_FROM_BELOW.filter((name) => entryAt(join(folder, name)) !== undefined).map((name) => `${join(folder, name)} is above the projects: their tools can pick it up`),
  );
  return { path, warnings };
}

/** Makes a folder, for its owner only without a `mode`, or uses the one that is there; refuses a link or a file in its place. */
export function makeFolder(path: string, mode = 0o700): string {
  try {
    mkdirSync(path, { mode });
  } catch (error) {
    if (errnoOf(error) !== "EEXIST" || !lstatSync(path).isDirectory()) {
      throw new ProjectError("FILE_SYSTEM", `Cannot use ${path} (${errnoOf(error)}): it must be a folder the engine can write`, { cause: error });
    }
  }
  return path;
}

/** As the slug of a brief. Checked again here: at the file system no caller is trusted to have done it. */
export function assertSlug(slug: unknown): asserts slug is string {
  if (typeof slug !== "string" || slug.length > MAX_SLUG_LENGTH || !KEBAB_CASE_ID.test(slug) || RESERVED_FOLDER_NAME.test(slug)) {
    throw new ProjectError("SLUG_INVALID", "The project slug cannot name a folder");
  }
}

/** What this module needs to know of METADATA_FILE; `plan.digest` is digestPlan of the plan. */
const MetadataSchema = z.object({ slug: z.string(), plan: z.object({ digest: z.string() }) });

/** The slug and the plan of a generated project; undefined for a folder that is none. */
export function readMetadata(folder: string): { slug: string; planDigest: string } | undefined {
  const path = join(folder, METADATA_FILE);
  try {
    if (!lstatSync(path).isFile()) return undefined;
    const { slug, plan } = MetadataSchema.parse(JSON.parse(readFileSync(path, "utf8")));
    return { slug, planDigest: plan.digest };
  } catch {
    return undefined;
  }
}

function isEmpty(folder: string): boolean {
  try {
    return readdirSync(folder).length === 0;
  } catch {
    return false;
  }
}

/**
 * Refuses every place for a project but a free one and an empty folder. The projects folder is itself the record of the
 * slugs in use. Names are compared without case: on macOS and Windows "Acme" and "acme" are one folder.
 */
export function assertFree(root: string, slug: string, planDigest: string): void {
  assertSlug(slug);
  let names: string[];
  try {
    names = readdirSync(root).filter((name) => name.normalize("NFC").toLowerCase() === slug);
  } catch (error) {
    if (errnoOf(error) === "ENOENT") return;
    throw new ProjectError("FILE_SYSTEM", `Cannot read the projects folder ${root} (${errnoOf(error)})`, { cause: error });
  }
  for (const name of names) {
    const path = join(root, name);
    const entry = entryAt(path);
    if (entry === undefined) continue;
    if (entry.isSymbolicLink()) throw new ProjectError("DESTINATION_IS_A_LINK", `${path} is a link; a project is never written through one`);
    if (!entry.isDirectory()) throw new ProjectError("DESTINATION_NOT_A_FOLDER", `${path} is not a folder; nothing was changed`);
    if (name === slug && isEmpty(path)) continue;
    const metadata = readMetadata(path);
    if (metadata === undefined) throw new ProjectError("DESTINATION_FOREIGN", `${path} exists and was not generated by NEXORA; nothing was changed`);
    throw new ProjectError(
      "PROJECT_EXISTS",
      metadata.planDigest === planDigest
        ? `The project ${path} was already generated from this plan; nothing was changed`
        : `Another project, or an earlier plan of this one, already has the slug "${slug}" (${path}); nothing was changed. For another project, set project.slug in the brief`,
    );
  }
}
