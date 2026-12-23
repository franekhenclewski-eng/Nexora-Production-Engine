import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { firstOf } from "../../report/markdown.js";
import { BEGINNING_LEFT_OUT, howItEnded } from "./child.js";
import { atFileSystem, plainFile, ProjectError, readPlain } from "./root.js";
import { assertInPlace, entriesIn } from "./workspace.js";
import type { ProjectWorkspace } from "./workspace.js";

/** Who makes the first commit: the tool, said plainly. Not written to the project's settings, so no later commit has it. */
const TOOL = { name: "NEXORA Production Engine", email: "nexora@generated.invalid" };

/** Folder of the project's own Git hooks; tracked, so a review sees a change to them. */
const HOOKS_FOLDER = ".githooks";

/** Most files that a problem names. */
const MAX_LISTED_FILES = 20;

/**
 * Runs Git in the project and returns its output. No hook runs, as a check can leave one in the project's own folder of
 * hooks. `answers`: exit codes besides 0 that are an answer, not a failure.
 */
async function git(workspace: ProjectWorkspace, args: readonly string[], { input, answers = [] }: { input?: string; answers?: readonly number[] } = {}): Promise<string> {
  const result = await workspace.run("git", ["-c", "core.quotePath=false", "-c", "core.hooksPath=/dev/null", ...args], {
    timeoutMs: 60_000,
    input,
    env: {
      // No settings, ignore file or attributes but the project's: not the machine's, nor what a check left in the home of the run.
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_ATTR_NOSYSTEM: "1",
      XDG_CONFIG_HOME: "/dev/null",
      GIT_TERMINAL_PROMPT: "0",
      GIT_AUTHOR_NAME: TOOL.name,
      GIT_AUTHOR_EMAIL: TOOL.email,
      GIT_COMMITTER_NAME: TOOL.name,
      GIT_COMMITTER_EMAIL: TOOL.email,
    },
  });
  const answered = result.ok || (result.reason === "exit" && answers.includes(result.exitCode ?? 0));
  if (!answered) throw new Error(`git ${args[0]} failed (${howItEnded(result)}):\n${result.output}`);
  return result.output.trimEnd();
}

/** A file as it stands in the project's folder. */
interface FileState {
  readonly size: number;
  /** All that Git keeps of the mode. */
  readonly executable: boolean;
  readonly hash: string;
}

/** Undefined when no plain file stands there that can be read, or one of another size than `size`: that one is not read. */
function stateOf(project: string, path: string, size?: number): FileState | undefined {
  const at = plainFile(project, path);
  if (at === undefined) return undefined;
  try {
    return readPlain(at, (file, stats) =>
      size !== undefined && stats.size !== size
        ? undefined
        : { size: stats.size, executable: (stats.mode & 0o100) !== 0, hash: createHash("sha256").update(readFileSync(file)).digest("hex") },
    );
  } catch {
    return undefined;
  }
}

/** What is staged. */
export interface Staged {
  /** The id of its tree. */
  readonly tree: string;
  readonly files: ReadonlyMap<string, FileState | undefined>;
}

/** Makes a new repository on `main`, with the project's own hooks, stages the files of the scaffold and returns the id of the tree. */
async function stage(workspace: ProjectWorkspace): Promise<string> {
  await git(workspace, ["init", "--quiet", "--initial-branch=main", "--template="]);
  await git(workspace, ["config", "core.hooksPath", HOOKS_FOLDER]);
  // By name, so that a file the scaffold did not write stays out; by force, so that a changed .gitignore hides nothing.
  await git(workspace, ["add", "--force", "--pathspec-from-file=-", "--pathspec-file-nul"], { input: workspace.files.map((file) => `:(literal)${file}`).join("\0") });
  return git(workspace, ["write-tree"]);
}

/** Those of the paths that the project's own .gitignore covers; that of the user or the machine does not count. */
export async function ignoredFiles(workspace: ProjectWorkspace, paths: readonly string[]): Promise<string[]> {
  const ignored = await git(workspace, ["check-ignore", "--no-index", "--stdin"], { input: paths.join("\n"), answers: [1] });
  return ignored.split("\n").filter((path) => path !== "");
}

/**
 * Makes the project a repository of its own and stages the files the scaffold wrote. Before the checks, so that they see
 * what will be committed. The result is for commitProject. Fails when the project's .gitignore covers one of the files.
 */
export async function stageProject(workspace: ProjectWorkspace): Promise<Staged> {
  const tree = await stage(workspace);
  const ignored = await ignoredFiles(workspace, workspace.files);
  if (ignored.length > 0) throw new ProjectError("FILES_IGNORED", "The project's .gitignore covers files of the scaffold", { details: firstOf(ignored, MAX_LISTED_FILES) });
  return { tree, files: new Map(workspace.files.map((path) => [path, stateOf(workspace.path, path)])) };
}

/** The generated files that are not what they were, each with what became of it. */
function changedFiles({ path: project, files }: ProjectWorkspace, before: Staged): string[] {
  return files.flatMap((path) => {
    const was = before.files.get(path);
    const is = stateOf(project, path, was?.size);
    if (is !== undefined && is.hash === was?.hash && is.executable === was.executable) return [];
    return [`${plainFile(project, path) === undefined ? "gone" : "changed"}: ${path}`];
  });
}

/** What Git says nothing about: whatever is named .git below the root, and pipes, sockets and devices. */
function unseenByGit(project: string): string[] {
  return atFileSystem("Cannot look through the project", () => entriesIn(project))
    .filter((entry) => entry.name.toLowerCase() === ".git" || !(entry.isFile() || entry.isDirectory() || entry.isSymbolicLink()))
    .map(({ parentPath, name }) => relative(project, join(parentPath, name)))
    .filter((path) => path !== ".git");
}

/** The files that are neither staged nor covered by the .gitignore in the root; one in a folder is itself a file that is left. */
async function leftFiles(workspace: ProjectWorkspace): Promise<string[]> {
  // The tag "?" before each path, so that the line of a name that is not printed is not empty.
  const output = await git(workspace, ["ls-files", "-t", "--others", "--exclude-from=.gitignore"]);
  if (output === "") return [];
  const lines = output.split("\n").map((line) => line.replace(/^\? ?/, "left: "));
  return lines[0] === BEGINNING_LEFT_OUT ? [...lines.slice(1, MAX_LISTED_FILES + 1), "and more"] : firstOf(lines, MAX_LISTED_FILES);
}

/**
 * Makes the first commit and returns its id. The checks could write to the .git folder, so it goes, with every commit,
 * setting, branch and ignore rule they left in it, and the repository is made again. Fails when the install or the checks
 * have changed a generated file, or left one that the project's .gitignore does not cover.
 */
export async function commitProject(workspace: ProjectWorkspace, before: Staged): Promise<string> {
  const refuse = (details: string[]): never => {
    throw new ProjectError("FILES_CHANGED", "The install or a check changed generated files, or left files that .gitignore does not cover", { details });
  };
  const refuseLeft = (paths: readonly string[]): void => {
    if (paths.length > 0) refuse(firstOf(paths.map((path) => `left: ${path}`), MAX_LISTED_FILES));
  };
  assertInPlace(workspace.path);
  atFileSystem("Cannot remove the .git folder that the checks could write to", () => rmSync(join(workspace.path, ".git"), { recursive: true, force: true }));
  // Before Git reads anything: it would wait for a pipe with one of the names that it opens, and go through a file of any size.
  const changed = changedFiles(workspace, before);
  if (changed.length > 0) refuse(firstOf(changed, MAX_LISTED_FILES));
  const unseen = unseenByGit(workspace.path);
  refuseLeft(unseen.filter((path) => /(?:^|\/)\.git(?:ignore|attributes)$/i.test(path)));
  const tree = await stage(workspace);
  // Where the .gitignore covers them they may stand: a package can have them.
  const ignored = await ignoredFiles(workspace, unseen);
  refuseLeft(unseen.filter((path) => !ignored.includes(path)));
  // Either a file that was left has Git read the same files in another way, or one of them has changed since they were compared.
  if (tree !== before.tree) refuse(await leftFiles(workspace));
  await git(workspace, ["commit", "--quiet", "-m", "Initial scaffold generated by NEXORA"]);
  const status = await git(workspace, ["status", "--porcelain", "--untracked-files=no"]);
  if (status !== "") refuse(firstOf(status.split("\n").map((line) => `changed: ${line.slice(3)}`), MAX_LISTED_FILES));
  const left = await leftFiles(workspace);
  if (left.length > 0) refuse(left);
  return git(workspace, ["rev-parse", "HEAD"]);
}
