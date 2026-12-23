import { randomBytes } from "node:crypto";
import { accessSync, closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { constants as system } from "node:os";
import { dirname } from "node:path";
import { stripBom } from "../input/text-file.js";
import { PLAN_HEADING, renderPlanMarkdown } from "../report/markdown.js";
import type { ProjectPlan } from "../types.js";

/** The text of the file at a path, with "\n" line ends and no byte order mark; undefined when nothing is there. */
function currentText(path: string): string | undefined {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  try {
    if (!fstatSync(fd).isFile()) throw new Error(`Cannot write the plan to ${path}: it is not a regular file`);
    // An editor may have changed both; the file is still the same plan.
    return stripBom(readFileSync(fd, "utf8")).replaceAll("\r\n", "\n");
  } finally {
    closeSync(fd);
  }
}

/** The name and the slug of the project a plan file belongs to, in either format; undefined when it is no plan. */
function projectOf(text: string): { heading?: string; name?: string; slug: string } | undefined {
  if (text.startsWith(PLAN_HEADING)) {
    const slug = /^\*\*Project slug:\*\* `([^`\n]*)`/m.exec(text)?.[1];
    return slug === undefined ? undefined : { heading: text.split("\n", 1)[0], slug };
  }
  try {
    const { schemaVersion, project } = JSON.parse(text) as Partial<ProjectPlan>;
    return schemaVersion === undefined || project === undefined ? undefined : { name: project.name, slug: project.slug };
  } catch {
    return undefined;
  }
}

/** True when a plan stands at the path, of whatever project. Never throws. */
export function isPlanFile(path: string): boolean {
  try {
    return projectOf(currentText(path) ?? "") !== undefined;
  } catch {
    return false;
  }
}

/**
 * True when the text is a plan of the same project. A slug the brief states is the project's identity, also after its
 * name has changed; one that was made from the name may be that of another project, so the name counts too.
 */
function isPlanOf(plan: ProjectPlan, text: string): boolean {
  const project = projectOf(text);
  if (project === undefined || project.slug !== plan.project.slug) return false;
  if (plan.brief.project.slug !== undefined) return true;
  return project.heading === undefined ? project.name === plan.project.name : project.heading === renderPlanMarkdown(plan).split("\n", 1)[0];
}

/** Runs a step that makes a file only where none is; undefined when one is there. */
function unlessTaken<T>(step: () => T): T | undefined {
  try {
    return step();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return undefined;
    throw error;
  }
}

/** True when the file at a path is the open one: someone may have removed that and put another in its place. */
function isOpenFile(fd: number, path: string): boolean {
  const own = fstatSync(fd, { bigint: true });
  const there = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  return there !== undefined && there.ino === own.ino && there.dev === own.dev;
}

/** Runs a step of a clean-up. When it fails, the file stays: what the user is told is how the write itself ended. */
function quietly(step: () => void): void {
  try {
    step();
  } catch {
    // Nothing more can be done about it.
  }
}

/** Gives a finished file its name when nothing has that name yet; false when something does. */
function publish(temporary: string, target: string): boolean {
  try {
    return unlessTaken(() => {
      linkSync(temporary, target);
      return true;
    }) ?? false;
  } catch {
    // Not every file system has hard links, and renaming would replace what another run has written there meanwhile. So
    // the text goes to a file that only this run can have made. Its first byte is written last: until then the file
    // is no plan, so no other run replaces it. A network drive may name an error only when the text is really stored, so
    // that comes before the first byte, too. Whatever else is wrong, this meets it as well.
    const fd = unlessTaken(() => openSync(target, "wx", 0o600));
    if (fd === undefined) return false;
    let named: boolean;
    try {
      const text = readFileSync(temporary);
      writeFileSync(fd, Buffer.concat([Buffer.alloc(1), text.subarray(1)]));
      fsyncSync(fd);
      writeSync(fd, text, 0, 1, 0);
      // Someone may have removed the file while it was no plan yet: then the name is looked at again.
      named = isOpenFile(fd, target);
    } catch (error) {
      quietly(() => {
        if (isOpenFile(fd, target)) rmSync(target, { force: true });
      });
      quietly(() => closeSync(fd));
      throw error;
    }
    closeSync(fd);
    return named;
  }
}

/** The code of an error of the file system. For a used-up quota Node has no name, only the number of the system. */
function codeOf(error: unknown): string | undefined {
  const { code, errno } = error as NodeJS.ErrnoException;
  return errno === -system.errno.EDQUOT ? "EDQUOT" : code;
}

/** What to look at after an error of the file system, by its code. */
function adviceFor(code: string | undefined): string {
  switch (code) {
    case "ENOENT":
    case "ENOTDIR":
    case "EACCES":
    case "EPERM":
    case "EROFS":
      return "its folder must exist and be writable, and a file that is already there must be writable, too";
    case "EISDIR":
      return "the path names a folder, not a file";
    case "ENOSPC":
    case "EDQUOT":
      return "there is no room left to write it";
    default:
      return "the file system refused to write it";
  }
}

/** The text at the path the plan goes to, as `currentText` reads it; nothing is written where that fails. */
function textToReplace(path: string): string | undefined {
  try {
    return currentText(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === undefined) throw error;
    throw new Error(`Cannot write the plan to ${path} (${code}): the path cannot be read, so nothing was written`, { cause: error });
  }
}

/** True when a plan of the same project still stands at the path. Never throws. */
function isStillPlanOf(plan: ProjectPlan, path: string): boolean {
  try {
    return isPlanOf(plan, currentText(path) ?? "");
  } catch {
    return false;
  }
}

/**
 * Write a rendered plan in one step, readable by its owner only (it embeds the client's brief): a write that fails
 * leaves the earlier plan whole. A file that is no plan of this project is not replaced, an empty one included, as another
 * run may be writing it; nor is one that was made read-only, except by root. A link to a plan stays a link. `attempts`
 * is how often it is tried when someone else makes, changes or removes the file meanwhile.
 */
export function writePlanFile(path: string, output: string, plan: ProjectPlan, attempts = 3): void {
  const current = textToReplace(path);
  if (current === undefined && lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true) {
    throw new Error(`Cannot write the plan to ${path}: it is a link to a file that does not exist`);
  }
  if (current !== undefined && !isPlanOf(plan, current)) {
    throw new Error(`Refusing to replace ${path}: it is not a plan of this project (${plan.project.slug}). Choose another path, or remove the file first`);
  }
  if (attempts <= 0) {
    const reason = current === undefined ? "the name is taken, but there is no file to read" : "the file there changed at every attempt";
    throw new Error(`Cannot write the plan to ${path}: ${reason}, so nothing was written`);
  }
  let target = path;
  let temporary: string | undefined;
  let done = false;
  try {
    if (current !== undefined) {
      // The system's own way: the other one shortens "link/.." before it follows the link, which leads elsewhere.
      target = realpathSync.native(path);
      accessSync(target, constants.W_OK);
    }
    // Not named after the target, whose name may already be as long as a name can be. Not joined, for "link/.." again.
    temporary = `${dirname(target)}/.nexora-${randomBytes(6).toString("hex")}.tmp`;
    writeFileSync(temporary, output, { flag: "wx", mode: 0o600 });
    if (current === undefined) done = publish(temporary, target);
    else if (isStillPlanOf(plan, target)) {
      renameSync(temporary, target);
      return;
    }
  } catch (error) {
    const code = codeOf(error);
    // The name of the temporary file was in use, so that file is not this run's to remove.
    if (code === "EEXIST") temporary = undefined;
    // A plan that was there and is gone is no error: the name is free now.
    if (code !== "ENOENT" || current === undefined) {
      throw new Error(`Cannot write the plan to ${path} (${code ?? "unknown error"}): ${adviceFor(code)}`, { cause: error });
    }
  } finally {
    const left = temporary;
    if (left !== undefined) quietly(() => rmSync(left, { force: true }));
  }
  // Someone wrote there meanwhile: that file is looked at like any other, and when it is gone again, the name is free.
  // Not without end: with a slash at its end, a link to nothing is always taken and never has a file to look at.
  if (!done) writePlanFile(path, output, plan, attempts - 1);
}
