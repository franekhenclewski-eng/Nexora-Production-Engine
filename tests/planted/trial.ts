/**
 * Plants the mistakes of this folder into a project of the generator, so that its check "design" can be tried on them:
 * shared/ holds the same mistakes for every framework, and the folders next to it one page each that shows them, with those that
 * a framework writes in its own way. Four more stand in looks of the components that no page uses, so only the catalogue shows
 * them. expected.ts says what the check has to report.
 */
import { appendFileSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { EXPECTED } from "./expected.js";

const FOLDER = import.meta.dirname;
/** The line of design.css behind which the planted stylesheet comes. */
const LAST_IMPORT = '@import "./brand.css";';

/** Files that are served as they are: the proof for a search engine and two pages that send their visitor on, one of them to another server, have no mistake, the others have. */
const FILES = ["proof.html", "sends-on.html", "leaves.html", "guarded.html", "bare.html", "no-doctype.html"];
const STYLESHEETS = ["planted.css", "imported.css", "print.css", "print-more.css"];
/** In classes.ts: a class without a rule, a text without contrast, and a checkbox whose edge and tick nobody sees. */
const LOOKS = [
  ["`${notice} border-success`", "`${notice} border-success bg-green-100`"],
  ['"text-sm font-bold text-danger"', '"text-sm font-bold text-line"'],
  ["tick size-6 shrink-0 border border-field ", "tick size-6 shrink-0 border border-line "],
  [" checked:text-on-primary aria-invalid:", " checked:text-primary aria-invalid:"],
] as const;
/** The files with the words of the client, and two such words that Tailwind would take for a class. None may become one, so the check has nothing to report of them. */
const OF_CLIENT = ["src/site.ts", "src/structure/pages.ts"];
const CLIENT_WORDS = "\n// border-3 [color:#fe0103]\n";
/** What the check has to read, and with them the catalogue of the components. */
export const PLANTED_PAGES = ["/planted/", ...FILES.map((name) => `/${name}`)];

/** Writes the text at the only place of the other one. Otherwise the mistakes would be missing, and the check would seem to be blind. */
function replaceIn(file: string, changes: readonly (readonly [from: string, to: string])[]): void {
  let text = readFileSync(file, "utf8");
  for (const [from, to] of changes) {
    const parts = text.split(from);
    if (parts.length !== 2) throw new Error(`${basename(file)} of the project holds ${from} ${parts.length - 1} times, and not once: the planted mistake has no place in it`);
    text = parts.join(to);
  }
  writeFileSync(file, text);
}

/** Writes the mistakes into a project of this scaffold. They count from its next build on, and from the next catalogue. */
export function plant(project: string, framework: string): void {
  const shared = (name: string): string => join(FOLDER, "shared", name);
  for (const name of ["mistakes.html", "good.html", "global.css", "module.module.css"]) cpSync(shared(name), join(project, "src/planted", name));
  for (const name of [...FILES, ...STYLESHEETS]) cpSync(shared(name), join(project, framework === "sveltekit" ? "static" : "public", name));
  cpSync(join(FOLDER, framework), project, { recursive: true });
  for (const file of OF_CLIENT) appendFileSync(join(project, file), CLIENT_WORDS);
  appendFileSync(join(project, "src/design/tokens.css"), readFileSync(shared("tokens.css")));
  replaceIn(join(project, "src/design/design.css"), [[LAST_IMPORT, `${LAST_IMPORT}\n@import "../planted/global.css";`]]);
  replaceIn(join(project, "src/design/classes.ts"), LOOKS);
}

/** What a check has reported although it is no mistake, and the mistakes that it has not reported exactly once. */
export function misreported(findings: readonly string[], all: readonly (readonly [mark: string, reason: string])[] = EXPECTED): string[] {
  const isAbout = (finding: string, [mark, reason]: readonly [string, string]): boolean => {
    const [subject = "", explanation = ""] = finding.split(" :: ");
    return subject.includes(mark) && explanation.includes(reason);
  };
  return [
    ...findings.filter((finding) => all.filter((expected) => isAbout(finding, expected)).length !== 1).map((finding) => `reported by mistake: ${finding}`),
    ...all.map((expected) => ({ expected, count: findings.filter((finding) => isAbout(finding, expected)).length }))
      .filter(({ count }) => count !== 1)
      .map(({ expected, count }) => `reported ${count} times: ${expected.join(" :: ")}`),
  ];
}

/**
 * Code for `node --input-type=module --eval` in the folder of the built project: its last line is what the check reports, as JSON.
 * In a process of its own: tsx changes functions, and one of them runs in the page. It asks for each page first: the check would
 * say nothing about one without a mistake that is not there.
 */
export const RUN_DESIGN = `
import { checkDesign } from "./harness/design.ts";
import { startSite } from "./harness/site.ts";
const { origin } = await startSite();
for (const page of ${JSON.stringify(PLANTED_PAGES)}) {
  const { status } = await fetch(origin + page);
  if (status !== 200) throw new Error(page + " was answered with status " + status);
}
console.log(JSON.stringify(await checkDesign(origin, ${JSON.stringify(PLANTED_PAGES)}, true)));
process.exit();`;
