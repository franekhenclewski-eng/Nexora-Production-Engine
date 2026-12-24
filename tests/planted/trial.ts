/**
 * Plants the mistakes of this folder into a project of the generator, so that its check "design" can be tried on them:
 * shared/ holds the same mistakes for every framework, and the folders next to it one page each that shows them, with those that
 * a framework writes in its own way. expected.ts says what the check has to report.
 */
import { appendFileSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXPECTED } from "./expected.js";

const FOLDER = import.meta.dirname;
/** The line of design.css behind which the planted stylesheet comes. */
const LAST_IMPORT = '@import "./brand.css";';

/** Files that are served as they are: the proof for a search engine and a page that sends its visitor on have no mistake, the others have. */
const FILES = ["proof.html", "sends-on.html", "bare.html", "no-doctype.html"];
const STYLESHEETS = ["planted.css", "imported.css", "print.css", "print-more.css"];
/** What the check has to read. */
export const PLANTED_PAGES = ["/planted/", ...FILES.map((name) => `/${name}`)];

/** Writes the mistakes into a project of this scaffold. They count from its next build on. */
export function plant(project: string, framework: string): void {
  const shared = (name: string): string => join(FOLDER, "shared", name);
  for (const name of ["mistakes.html", "good.html", "global.css", "module.module.css"]) cpSync(shared(name), join(project, "src/planted", name));
  for (const name of [...FILES, ...STYLESHEETS]) cpSync(shared(name), join(project, framework === "sveltekit" ? "static" : "public", name));
  cpSync(join(FOLDER, framework), project, { recursive: true });
  appendFileSync(join(project, "src/design/tokens.css"), readFileSync(shared("tokens.css")));
  const styles = join(project, "src/design/design.css");
  const parts = readFileSync(styles, "utf8").split(LAST_IMPORT);
  // Otherwise the mistakes of a stylesheet would be missing, and the check would seem to be blind.
  if (parts.length !== 2) throw new Error(`design.css of the project holds the line ${LAST_IMPORT} ${parts.length - 1} times, and not once: the planted stylesheet has no place in it`);
  writeFileSync(styles, parts.join(`${LAST_IMPORT}\n@import "../planted/global.css";`));
}

/** What the check has reported although it is no mistake, and the mistakes that it has not reported exactly once. */
export function misreported(findings: readonly string[]): string[] {
  const isAbout = (finding: string, [mark, reason]: readonly [string, string]): boolean => {
    const [subject = "", explanation = ""] = finding.split(" :: ");
    return subject.includes(mark) && explanation.includes(reason);
  };
  return [
    ...findings.filter((finding) => EXPECTED.filter((expected) => isAbout(finding, expected)).length !== 1).map((finding) => `reported by mistake: ${finding}`),
    ...EXPECTED.map((expected) => ({ expected, count: findings.filter((finding) => isAbout(finding, expected)).length }))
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
console.log(JSON.stringify(await checkDesign(origin, ${JSON.stringify(PLANTED_PAGES)})));
process.exit();`;
