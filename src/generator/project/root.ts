import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import type { Stats } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { FORBIDDEN_CHARACTER, RESERVED_FOLDER_NAME } from "../../brief/schema.js";
import { readTextFile } from "../../input/text-file.js";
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
  | "GIT_MISSING"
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
  | "FILES_IGNORED"
  | "FILES_CHANGED"
  | "NOT_COMPLETE"
  | "FILE_SYSTEM"
  | "STOPPED"
  /** What `build` threw: an install or a check that failed, or a defect. */
  | "BUILD_FAILED";

/** A project that was not created; nothing that existed was changed. `code` is stable, the message is for people. */
export class ProjectError extends Error {
  override readonly name = "ProjectError";
  /** The files or lines it is about, one by one. */
  readonly details: readonly string[];
  readonly #thrown: unknown;
  constructor(
    readonly code: ProjectErrorCode,
    message: string,
    options: ErrorOptions & { details?: readonly string[] } = {},
    /** Folder with the logs of the run; undefined when it kept none. */
    readonly results?: string,
    thrown?: unknown,
  ) {
    super(message, options);
    this.details = options.details ?? [];
    this.#thrown = thrown;
  }

  /** What stopped the run, as it was thrown: for its type and code. It is not redacted, so never print it; no logger shows it by itself. */
  get thrown(): unknown {
    return this.#thrown;
  }
}

export const errnoOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/** Does a step at the file system; an error of the system becomes a ProjectError that begins with `failed`. */
export function atFileSystem<T>(failed: string, step: () => T): T {
  try {
    return step();
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    throw new ProjectError("FILE_SYSTEM", `${failed} (${errnoOf(error) ?? String(error)})`, { cause: error });
  }
}

/** What stands at a path, links not followed; undefined when nothing does. */
export function entryAt(path: string): Stats | undefined {
  return atFileSystem(`Cannot look at ${path}`, () => {
    try {
      return lstatSync(path);
    } catch (error) {
      if (errnoOf(error) === "ENOENT" || errnoOf(error) === "ENOTDIR") return undefined;
      throw error;
    }
  });
}

/**
 * Where a file of a project stands. Undefined when there is none, and also when a link stands there or on the way: whoever
 * reads the file would read another one.
 */
export function plainFile(project: string, path: string): string | undefined {
  const at = join(project, path);
  try {
    return lstatSync(at).isFile() && realpathSync.native(at) === at ? at : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads from the file at a path that was looked at before. What has taken its place meanwhile is not read: undefined for a
 * pipe, which is not waited for, and for a folder; an error for a link.
 */
export function readPlain<T>(path: string, read: (file: number, stats: Stats) => T): T | undefined {
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stats = fstatSync(file);
    return stats.isFile() ? read(file, stats) : undefined;
  } finally {
    closeSync(file);
  }
}

function ancestorsOf(path: string): string[] {
  const found = [path];
  for (let at = path; dirname(at) !== at; at = dirname(at)) found.push(dirname(at));
  return found;
}

/** A package.json that cannot be read may be the engine's, so it is refused; one that is no JSON (a merge at work) is searched for the name. */
function isEngineCheckout(folder: string): boolean {
  const path = join(folder, "package.json");
  if (entryAt(path) === undefined) return false;
  const file = readTextFile(path, { what: "The file", maxBytes: 1024 * 1024 });
  if (!file.ok) throw new ProjectError("ROOT_INVALID", `The projects folder may be inside a checkout of the engine. ${file.error}`);
  try {
    return (JSON.parse(file.text) as { name?: unknown } | null)?.name === ENGINE_PACKAGE;
  } catch {
    return file.text.includes(`"${ENGINE_PACKAGE}"`);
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

/** The user's home folder; empty when the system knows none, as in a container that runs as a user without an entry. */
export function homeFolder(): string {
  try {
    return homedir();
  } catch {
    return "";
  }
}

/**
 * The folder that holds the projects: `requested`, or `~/nexora-projects`. Refused inside a checkout of the engine, inside
 * a generated project and where it cannot be a folder. With `create` it is made when it is missing, but only its last
 * part, so a mistyped path makes nothing; without it nothing is written.
 */
export function openProjectsRoot(requested: string | undefined, { create, home = homeFolder() }: { create: boolean; home?: string }): ProjectsRoot {
  if (process.platform === "win32") {
    throw new ProjectError("SYSTEM_UNSUPPORTED", "Projects are generated on Linux and macOS only: on Windows, run the engine in WSL");
  }
  if (requested === undefined && !isAbsolute(home)) throw new ProjectError("ROOT_INVALID", "The home folder is not known (HOME is empty or relative, or the user has none): choose a projects folder");
  const wanted = requested ?? join(home, DEFAULT_PROJECTS_FOLDER);
  if (wanted.trim() === "") throw new ProjectError("ROOT_INVALID", "The projects folder is an empty path");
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
  // It is printed in reports and warnings, where such a character would act on the terminal.
  if (/[\t\n]/.test(path) || FORBIDDEN_CHARACTER.test(path)) throw new ProjectError("ROOT_INVALID", "The path of the projects folder has a control character or an invisible one");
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

/** The slug and the plan of a generated project; undefined for a folder that is none. Throws when it cannot be read. */
export function readMetadata(folder: string): { slug: string; planDigest: string } | undefined {
  const path = join(folder, METADATA_FILE);
  if (entryAt(path)?.isFile() !== true) return undefined;
  const text = atFileSystem(`Cannot read ${path}`, () => readPlain(path, (file) => readFileSync(file, "utf8")));
  if (text === undefined) return undefined;
  try {
    const { slug, plan } = MetadataSchema.parse(JSON.parse(text));
    return { slug, planDigest: plan.digest };
  } catch {
    return undefined;
  }
}

/**
 * Refuses every place for a project but a free one and an empty folder. The projects folder is itself the record of the
 * slugs in use. Names are compared without case: on macOS and Windows "Acme" and "acme" are one folder. An empty folder
 * is free only under the slug itself, as the project would not get its own name from "Acme".
 */
export function assertFree(root: string, slug: string, planDigest: string): void {
  assertSlug(slug);
  let names: string[];
  try {
    names = readdirSync(root).filter((name) => name.toLowerCase() === slug);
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
    if (atFileSystem(`${path} exists and cannot be read; nothing was changed`, () => readdirSync(path)).length === 0 && name === slug) continue;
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
