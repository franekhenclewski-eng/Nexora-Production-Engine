import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { firstOf } from "../../report/markdown.js";
import { BEGINNING_LEFT_OUT, howItEnded } from "./child.js";
import { atFileSystem, plainFile, ProjectError } from "./root.js";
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

/** What is staged. */
export interface Staged {
  /** The id of its tree: holds also where the list of files is too long to be kept as a whole. */
  readonly tree: string;
  /** A line per file with its mode, id and path, to name what differs. */
  readonly files: readonly string[];
  /** Path and hash of each file as it stands in the folder: Git can be told to stage it with other line ends or encoding. */
  readonly raw: ReadonlyMap<string, string>;
}

/** Makes a new repository on `main`, with the project's own hooks, and stages those files of the scaffold that still stand. */
async function stage(workspace: ProjectWorkspace): Promise<Staged> {
  await git(workspace, ["init", "--quiet", "--initial-branch=main", "--template="]);
  await git(workspace, ["config", "core.hooksPath", HOOKS_FOLDER]);
  const standing = workspace.files.filter((file) => plainFile(workspace.path, file) !== undefined);
  // By name, so that a file the scaffold did not write stays out; by force, so that a changed .gitignore hides nothing.
  await git(workspace, ["add", "--force", "--pathspec-from-file=-", "--pathspec-file-nul"], { input: standing.map((file) => `:(literal)${file}`).join("\0") });
  const files = (await git(workspace, ["ls-files", "--stage"])).split("\n");
  const raw = new Map(standing.map((file) => [file, createHash("sha256").update(readFileSync(join(workspace.path, file))).digest("hex")]));
  return { tree: await git(workspace, ["write-tree"]), files, raw };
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
  const staged = await stage(workspace);
  const ignored = await ignoredFiles(workspace, workspace.files);
  if (ignored.length > 0) throw new ProjectError("FILES_IGNORED", "The project's .gitignore covers files of the scaffold", { details: firstOf(ignored, MAX_LISTED_FILES) });
  return staged;
}

/**
 * What Git says nothing about: whatever is named .git below the root, and pipes, sockets and devices. In a folder that the
 * .gitignore covers they may stand: a package can have them.
 */
async function unseenByGit(workspace: ProjectWorkspace): Promise<string[]> {
  const unseen = atFileSystem("Cannot look through the project", () => entriesIn(workspace.path))
    .filter((entry) => entry.name.toLowerCase() === ".git" || !(entry.isFile() || entry.isDirectory() || entry.isSymbolicLink()))
    .map(({ parentPath, name }) => relative(workspace.path, join(parentPath, name)))
    .filter((path) => path !== ".git");
  const ignored = await ignoredFiles(workspace, unseen);
  return unseen.filter((path) => !ignored.includes(path));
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
  assertInPlace(workspace.path);
  atFileSystem("Cannot remove the .git folder that the checks could write to", () => rmSync(join(workspace.path, ".git"), { recursive: true, force: true }));
  const now = await stage(workspace);
  const lineOf = ({ files }: Staged, path: string): string | undefined => files.find((line) => line.endsWith(`\t${path}`));
  const different = workspace.files.filter((path) => lineOf(before, path) !== lineOf(now, path) || before.raw.get(path) !== now.raw.get(path));
  if (now.tree !== before.tree || different.length > 0) {
    refuse(firstOf(different.map((path) => `${lineOf(now, path) === undefined ? "gone" : "changed"}: ${path}`), MAX_LISTED_FILES));
  }
  const unseen = await unseenByGit(workspace);
  if (unseen.length > 0) refuse(firstOf(unseen.map((path) => `left: ${path}`), MAX_LISTED_FILES));
  await git(workspace, ["commit", "--quiet", "-m", "Initial scaffold generated by NEXORA"]);
  const status = await git(workspace, ["status", "--porcelain", "--untracked-files=no"]);
  if (status !== "") refuse(firstOf(status.split("\n").map((line) => `changed: ${line.slice(3)}`), MAX_LISTED_FILES));
  const left = await leftFiles(workspace);
  if (left.length > 0) refuse(left);
  return git(workspace, ["rev-parse", "HEAD"]);
}
