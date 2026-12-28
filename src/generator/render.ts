import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { inline } from "../report/markdown.js";
import type { DesignDirection, ProjectPlan } from "../types.js";
import { CHARACTERS, paletteOf, textSizes } from "./design/characters.js";
import { shadeForTabs } from "./design/palette.js";
import { ciMinutes } from "./limits.js";
import type { Scaffold } from "./scaffold.js";
import { STRUCTURE_FILE, structureFile } from "./structure.js";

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

/** The only template files that the generator changes. Every other file it writes itself, and none of those may be in a template. */
type ChangedFile = "package.json" | "package-lock.json" | "src/site.ts" | "src/env.ts" | ".env.example" | ".github/workflows/ci.yml" | "README.md";

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Paths of the files below a template folder. Every file counts, so a test compares them with what Git tracks. */
export function templateFiles(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)));
}

/** The text with its one occurrence of `literal` replaced; by a function, as "$&" in a string would be read as a pattern. */
function replaceOnce(text: string, literal: string, replacement: string): string {
  if (text.split(literal).length !== 2) throw new Error(`The template must hold this text exactly once: ${literal}`);
  return text.replace(literal, () => replacement);
}

/** A file of a project that no template holds, like its favicon.svg: the values come from the plan. */
export const BRAND_FILE = "src/design/brand.css";

/** The text of BRAND_FILE: what makes one site look different from another. The rest of the scale is in tokens.css of the templates. */
export function brandCss(design: DesignDirection): string {
  const { headingFont, bodyFont, headingWeight, title, controlRadius, cardRadius } = CHARACTERS[design.character];
  const tokens = [
    ...Object.entries(paletteOf(design)).map(([role, color]) => [`color-${role}`, color]),
    ["font-heading", headingFont],
    ["font-body", bodyFont],
    ["font-weight-heading", headingWeight],
    ...Object.entries(textSizes(title)).map(([name, size]) => [`text-${name}`, size]),
    ["radius-control", `${controlRadius}rem`],
    ["radius-card", `${cardRadius}rem`],
  ];
  return `/* The colours, fonts, sizes and corners of this site (design "${design.character}"). Each value may be changed; tests/design.test.ts holds the contrast.
   It reads a colour only as #rrggbb, a size only in rem (0rem, not 0) or as clamp(), and a font name with a space only in quotes. */
@theme {
${tokens.map(([name, value]) => `  --${name}: ${value};`).join("\n")}
}
`;
}

/** A dot in the shade of the main colour that is seen on a light and on a dark tab, until the site has a sign of its own. */
export function faviconSvg(design: DesignDirection): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="${shadeForTabs(paletteOf(design).primary)}" /></svg>\n`;
}

/**
 * The variable that opens the pages that are not for everybody, on the computer of a developer, and the one value that does
 * (templates/common/src/structure/access.ts). Only a project with such pages names it.
 */
export const TRIAL = { variable: "OPEN_CLOSED_PAGES", value: "only-on-this-computer" } as const;

const TRIAL_EXAMPLE = `
# Optional. The pages that are not for everybody are closed until their protection is built. To look at them on your own
# computer, with \`npm run dev\` or \`npm run preview\`, give this the value ${TRIAL.value}; no other one opens them.
# Never set it at the host of the site, or for a server that others reach: everybody could read these pages then.
${TRIAL.variable}=
`;

/** src/env.ts with the names of variables that the site can run without. In SvelteKit the framework reads them, in the others the file itself. */
function withOptional(text: string, names: readonly string[]): string {
  return text.includes("defineEnvVars({})")
    ? replaceOnce(text, "defineEnvVars({})", `defineEnvVars({ ${names.map((name) => `${name}: { schema: optional }`).join(", ")} })`)
    : replaceOnce(text, "optionalEnv: readonly string[] = []", `optionalEnv: readonly string[] = ${JSON.stringify(names)}`);
}

/**
 * The files of a project, in the order of their paths. It writes nothing. The name and the titles of the pages are the client's
 * text: they reach code only as JSON, and the name reaches the README only escaped. Of the brief nothing else is used but closed
 * values of the plan. A template file with the path of a file that the generator writes is refused: one would hide the other.
 */
export function renderScaffold(scaffold: Scaffold, plan: ProjectPlan): RenderedScaffold {
  const { project: { slug, name }, profile: { locales }, design, site, stack: { runtime } } = plan;
  const files = new Map<string, string | Buffer>();
  for (const folder of scaffold.templates(runtime)) {
    for (const path of templateFiles(folder)) files.set(STORED_AS.get(path) ?? path, readFileSync(join(folder, path)));
  }
  const read = (path: string): string => {
    const content = files.get(path);
    if (content === undefined) throw new Error(`The ${scaffold.name} scaffold has no ${path}`);
    return content.toString();
  };
  const change = (path: ChangedFile, content: string): void => void files.set(path, content);
  const add = (path: string, content: string): void => {
    if (files.has(path)) throw new Error(`The ${scaffold.name} scaffold has a ${path}, which the generator writes itself`);
    files.set(path, content);
  };

  const manifest = JSON.parse(read("package.json")) as Manifest;
  change("package.json", json({ ...manifest, name: slug }));
  const lockfile = JSON.parse(read("package-lock.json")) as { packages: Record<string, object> };
  change("package-lock.json", json({ ...lockfile, name: slug, packages: { ...lockfile.packages, "": { ...lockfile.packages[""], name: slug } } }));
  change(
    "src/site.ts",
    replaceOnce(
      replaceOnce(read("src/site.ts"), 'locales: readonly string[] = ["en"]', `locales: readonly string[] = [${locales.map((locale) => JSON.stringify(locale)).join(", ")}]`),
      'name: string = "Example site"',
      `name: string = ${JSON.stringify(name)}`,
    ),
  );
  if (site.pages.some(({ access }) => access !== "public")) {
    change("src/env.ts", withOptional(read("src/env.ts"), [TRIAL.variable]));
    change(".env.example", `${read(".env.example").trimEnd()}\n${TRIAL_EXAMPLE}`);
  }
  // The checks of a large site take longer than those of a small one.
  const workflow = ".github/workflows/ci.yml";
  change(workflow, replaceOnce(read(workflow), "timeout-minutes: 20", `timeout-minutes: ${ciMinutes(plan)}`));
  add(BRAND_FILE, brandCss(design));
  add(`${scaffold.publicFolder}/favicon.svg`, faviconSvg(design));
  add(STRUCTURE_FILE, structureFile(plan));
  // In one pass: a name can itself hold "{{slug}}".
  const values = new Map([["name", inline(name)], ["slug", slug]]);
  change("README.md", read("README.md").replace(/\{\{(\w+)\}\}/g, (placeholder, key: string) => {
    const value = values.get(key);
    if (value === undefined) throw new Error(`The README of the ${scaffold.name} scaffold has an unknown placeholder ${placeholder}`);
    return value;
  }));

  const frameworkVersion = { ...manifest.devDependencies, ...manifest.dependencies }[scaffold.frameworkPackage];
  if (frameworkVersion === undefined) throw new Error(`The package.json of the ${scaffold.name} scaffold lacks ${scaffold.frameworkPackage}`);
  return {
    files: [...files].map(([path, content]) => ({ path, content, executable: path.startsWith(".githooks/") })).sort((a, b) => (a.path < b.path ? -1 : 1)),
    frameworkVersion,
    variables: [...read(".env.example").matchAll(/^([A-Za-z_]\w*)=/gm)].map((match) => match[1] ?? ""),
  };
}
