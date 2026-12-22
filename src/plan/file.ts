import { randomBytes } from "node:crypto";
import { accessSync, closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { stripBom } from "../brief/load.js";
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
    // is no plan, so no other run replaces it, and what is removed after an error is this run's own. A network drive may
    // name an error only when the text is really stored, so that comes before the first byte, too. Whatever else is
    // wrong, this meets it as well.
    const fd = unlessTaken(() => openSync(target, "wx", 0o600));
    if (fd === undefined) return false;
    try {
      const text = readFileSync(temporary);
      writeFileSync(fd, Buffer.concat([Buffer.alloc(1), text.subarray(1)]));
      fsyncSync(fd);
      writeSync(fd, text, 0, 1, 0);
    } catch (error) {
      rmSync(target, { force: true });
      throw error;
    } finally {
      closeSync(fd);
    }
    return true;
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

/**
 * Write a rendered plan in one step, readable by its owner only (it embeds the client's brief): a write that fails
 * leaves the earlier plan whole. A file that is no plan of this project is not replaced, an empty one included, as another
 * run may be writing it; nor is one that was made read-only. A link to a plan stays a link. `attempts` is how often a
 * name is tried that another run takes meanwhile.
 */
export function writePlanFile(path: string, output: string, plan: ProjectPlan, attempts = 3): void {
  const current = textToReplace(path);
  if (current === undefined && lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true) {
    throw new Error(`Cannot write the plan to ${path}: it is a link to a file that does not exist`);
  }
  if (current !== undefined && !isPlanOf(plan, current)) {
    throw new Error(`Refusing to replace ${path}: it is not a plan of this project (${plan.project.slug}). Choose another path, or remove the file first`);
  }
  const target = current === undefined ? path : realpathSync(path);
  // Not named after the target, whose name may already be as long as a name can be.
  const temporary = join(dirname(target), `.nexora-${randomBytes(6).toString("hex")}.tmp`);
  let written = false;
  let taken = false;
  try {
    if (current !== undefined) accessSync(target, constants.W_OK);
    writeFileSync(temporary, "", { flag: "wx", mode: 0o600 });
    written = true;
    writeFileSync(temporary, output, "utf8");
    if (current !== undefined) renameSync(temporary, target);
    else {
      taken = !publish(temporary, target);
      rmSync(temporary, { force: true });
    }
  } catch (error) {
    if (written) rmSync(temporary, { force: true });
    const code = (error as NodeJS.ErrnoException).code ?? "unknown error";
    throw new Error(`Cannot write the plan to ${path} (${code}): the file and its folder must exist and be writable`, { cause: error });
  }
  if (!taken) return;
  // Another run wrote there meanwhile: its file is looked at like any other, and when it is gone again, the name is free.
  // Not without end: with a slash at its end, a link to nothing is always taken and never has a file to look at.
  if (attempts <= 1) {
    throw new Error(`Cannot write the plan to ${path}: the name is taken, but there is no file to read, so nothing was written`);
  }
  writePlanFile(path, output, plan, attempts - 1);
}
