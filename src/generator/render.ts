import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { inline } from "../report/markdown.js";
import type { ProjectPlan } from "../types.js";
import type { Scaffold } from "./scaffold.js";

export interface RenderedFile {
  /** Path in the project, with "/". */
  path: string;
  content: string | Buffer;
  executable: boolean;
}

export interface RenderedScaffold {
  files: RenderedFile[];
  /** Version of the framework, as package.json has it. */
  frameworkVersion: string;
  /** Names of the variables in .env.example. */
  variables: string[];
}

/** Template files stored under another name: npm leaves the first two out of a package, and the third would be this repository's own. */
const STORED_AS = new Map([["_gitignore", ".gitignore"], ["_npmrc", ".npmrc"], ["_eslint.config.js", "eslint.config.js"]]);

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Paths of the files below a template folder, with "/". Every file counts, so a test compares them with what Git tracks. */
export function templateFiles(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"));
}

/** The text with its one occurrence of `literal` replaced; by a function, as "$&" in a string would be read as a pattern. */
function replaceOnce(text: string, literal: string, replacement: string): string {
  if (text.split(literal).length !== 2) throw new Error(`The template must hold this text exactly once: ${literal}`);
  return text.replace(literal, () => replacement);
}

/**
 * The files of a project, in the order of their paths. It writes nothing. The name is the client's text: it reaches code
 * only as a JSON string and the README only escaped; of the brief nothing else is used.
 */
export function renderScaffold(scaffold: Scaffold, { project: { slug, name }, profile: { locales }, stack: { runtime } }: ProjectPlan): RenderedScaffold {
  const files = new Map<string, string | Buffer>();
  for (const folder of scaffold.templates(runtime)) {
    for (const path of templateFiles(folder)) files.set(STORED_AS.get(path) ?? path, readFileSync(join(folder, path)));
  }
  const read = (path: string): string => {
    const content = files.get(path);
    if (content === undefined) throw new Error(`The ${scaffold.name} scaffold has no ${path}`);
    return content.toString();
  };

  const manifest = JSON.parse(read("package.json")) as Manifest;
  files.set("package.json", json({ ...manifest, name: slug }));
  const lockfile = JSON.parse(read("package-lock.json")) as { packages: Record<string, object> };
  files.set("package-lock.json", json({ ...lockfile, name: slug, packages: { ...lockfile.packages, "": { ...lockfile.packages[""], name: slug } } }));
  files.set(
    "src/site.ts",
    replaceOnce(
      replaceOnce(read("src/site.ts"), 'locales: readonly string[] = ["en"]', `locales: readonly string[] = [${locales.map((locale) => JSON.stringify(locale)).join(", ")}]`),
      'name: string = "Example site"',
      `name: string = ${JSON.stringify(name)}`,
    ),
  );
  // In one pass: a name can itself hold "{{slug}}".
  const values = new Map([["name", inline(name)], ["slug", slug]]);
  files.set("README.md", read("README.md").replace(/\{\{(\w+)\}\}/g, (placeholder, key: string) => {
    const value = values.get(key);
    if (value === undefined) throw new Error(`The README of the ${scaffold.name} scaffold has an unknown placeholder ${placeholder}`);
    return value;
  }));

  const frameworkVersion = { ...manifest.devDependencies, ...manifest.dependencies }[scaffold.frameworkPackage];
  if (frameworkVersion === undefined) throw new Error(`The package.json of the ${scaffold.name} scaffold lacks ${scaffold.frameworkPackage}`);
  return {
    files: [...files].map(([path, content]) => ({ path, content, executable: path.startsWith(".githooks/") })).sort((a, b) => (a.path < b.path ? -1 : 1)),
    frameworkVersion,
    variables: [...read(".env.example").matchAll(/^\s*([A-Za-z_]\w*)\s*=/gm)].map((match) => match[1] ?? ""),
  };
}
