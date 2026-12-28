/**
 * Asks for the pages that are not for everybody of a server that has not been told to open them (planned.ts). run.ts starts it in a
 * process of its own, because a framework may read its variables only when its server starts. It reads the pages in .harness/closed.json
 * and writes what is wrong there, too: a file without "problems" is one of a run that did not come to its end.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { TRIAL } from "../src/structure/access.ts";
import { checkClosed, type ClosedPage } from "./planned.ts";

const FILE = ".harness/closed.json";
/** How long the built site may take to start. */
const START_S = 60;

process.chdir(resolve(import.meta.dirname, ".."));
// Before the site is loaded, and empty instead of taken away: a value in .env would otherwise open the pages.
process.env[TRIAL.variable] = "";
const late = setTimeout(() => {
  console.error(`The built site did not start within ${START_S} s.`);
  process.exit(1);
}, START_S * 1000);
const { startSite } = await import("./site.ts");
const { origin } = await startSite();
clearTimeout(late);

const { asked } = JSON.parse(readFileSync(FILE, "utf8")) as { asked: ClosedPage[] };
writeFileSync(FILE, `${JSON.stringify({ asked, problems: await checkClosed(origin, asked) }, null, 2)}\n`);
// The server would keep the process alive.
process.exit();
