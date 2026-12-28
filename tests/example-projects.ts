/**
 * Makes a project of every example brief with the built CLI and holds the result to what Parts I and II of Stage II promise. It takes
 * minutes, network and a browser, so it is no part of `npm test`:
 *
 *   npm run check:projects -- [--framework <id>] [--runtime static|server] [--out <matrix.json>]
 *
 * A ready plan becomes a project of which the install and every check passed, with one commit and a clean Git status, that
 * holds no path of the engine. A blocked plan becomes nothing. One project of each variant is also cloned, and works there
 * without the original; its checks find mistakes that are planted there. CI runs one part for each variant (job
 * generated-projects), and a part is given by its framework and its runtime.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import type { ProjectBrief } from "../src/brief/schema.js";
import { EXIT_BLOCKED, EXIT_OK } from "../src/cli.js";
import { brandCss, renderScaffold } from "../src/generator/render.js";
import { GenerationResultSchema, PROJECT_CHECKS } from "../src/generator/result.js";
import type { GenerationResult } from "../src/generator/result.js";
import { SCAFFOLDS } from "../src/generator/scaffold.js";
import { projectMetadata } from "../src/generator/metadata.js";
import { METADATA_FILE } from "../src/generator/project/root.js";
import { STRUCTURE_FILE } from "../src/generator/structure.js";
import { buildPlan, digestPlan } from "../src/index.js";
import { MAX_PAGE_VERSIONS, pageVersions } from "../src/knowledge/pages.js";
import { completenessOf, FoundPagesSchema } from "../src/plan/completeness.js";
import { DESIGN_CHARACTERS, SITE_RUNTIMES } from "../src/types.js";
import type { ProjectPlan } from "../src/types.js";
import { exampleBriefs, isChosen, isIn, VARIANTS } from "./example-briefs.js";
import { closedPlan, openFiles, plantOpen, RUN_SHUT, runClosed } from "./planted/closed.js";
import { checkHeader } from "./planted/header.js";
import { expectedPages } from "./planted/pages/expected.js";
import { defectsBrief, plantPages, RUN_PAGES } from "./planted/pages/plant.js";
import { misreported, plant, RUN_DESIGN } from "./planted/trial.js";

const ROOT = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const CLI = join(ROOT, "dist/cli.js");
const EXAMPLES = join(ROOT, "examples/briefs");

/** What the tokens of brand.css are in each character of a design. */
const CHARACTER_VALUES = DESIGN_CHARACTERS.map((character) => {
  const [, values] = /@theme (\{[^}]*\})/.exec(brandCss({ character, primaryColor: null })) ?? [];
  if (values === undefined) throw new Error(`brand.css of the character ${character} has no values to try`);
  return [character, `:root ${values}`];
});

/** A site nearly as large as a plan may be. Its pages have made-up names, and it stands in a clone only while one test runs. */
const LARGE_BRIEF: ProjectBrief = {
  project: { name: "Large site", purpose: "Present the rooms of a hotel", locales: ["pl", "en", "de"] },
  goals: { primaryOutcome: "More enquiries" },
  audience: { primary: "Travellers" },
  features: Array.from({ length: 163 }, (_, index) => `Room ${index + 1000} with a view`),
};

interface Row {
  brief: string;
  readiness: ProjectPlan["readiness"];
  framework: string | null;
  frameworkVersion: string | null;
  runtime: ProjectPlan["stack"]["runtime"];
  status: GenerationResult["status"] | null;
  /** Milliseconds of each check that passed; of the others the result. */
  checks: Record<string, number | string>;
  /** Milliseconds of `npm ci` and `npm run verify` in a clone; null where another project of the variant was cloned. */
  clone: number | null;
  durationMs: number;
  problems: string[];
}

const { values: options } = parseArgs({ options: { framework: { type: "string" }, runtime: { type: "string" }, out: { type: "string" } } });
const frameworks = SCAFFOLDS.map(({ id }) => id);
if (options.framework !== undefined && !frameworks.includes(options.framework)) {
  throw new Error(`Unknown --framework "${options.framework}" (use one of: ${frameworks.join(", ")})`);
}

if (options.runtime !== undefined && !(SITE_RUNTIMES as readonly string[]).includes(options.runtime)) {
  throw new Error(`Unknown --runtime "${options.runtime}" (use one of: ${SITE_RUNTIMES.join(", ")})`);
}

const base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-examples-")));
// Not after a signal: that ends the process without this event, and the folder stays.
process.once("exit", () => rmSync(base, { recursive: true, force: true }));

/** The environment of a developer: without what `npm run` adds, which would lend a clone the tools of the engine. */
const developer = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:CI|INIT_CWD|npm_.*|GIT_.*)$/i.test(name)));
developer["PATH"] = (process.env["PATH"] ?? "").split(delimiter).filter((folder) => !/[\\/]node_modules[\\/]/.test(`${folder}/`)).join(delimiter);
if (process.env["CI"] === undefined) {
  // The machines of GitHub show a page in a wider font than many computers, and a table or a menu that fits here may not fit
  // there. So in a clone the browser shows "system-ui" in DejaVu Sans, where it is installed; the generator's own checks take
  // the font of the system. Chromium takes "system-ui" from what fontconfig answers for sans-serif: a rule for "system-ui"
  // changes nothing. Only a browser on Linux reads this file.
  const wide = `<match target="pattern"><test name="family"><string>sans-serif</string></test><edit name="family" mode="prepend" binding="strong"><string>DejaVu Sans</string></edit></match>`;
  developer["FONTCONFIG_FILE"] = join(base, "fonts.conf");
  writeFileSync(developer["FONTCONFIG_FILE"], `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n<include ignore_missing="yes">/etc/fonts/fonts.conf</include>\n${wide}\n</fontconfig>\n`);
}

function run(program: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = developer): { status: number | null; stdout: string; output: string } {
  const { status, stdout, stderr, error } = spawnSync(program, args, { cwd, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status, stdout: stdout ?? "", output: `${stdout ?? ""}${stderr ?? ""}${error?.message ?? ""}` };
}
const lastLines = (text: string): string => text.split("\n").filter((line) => line.trim() !== "").slice(-40).join("\n");

/** Files that hold the path of the engine and links that lead out of the project. Of the packages only the links are looked at. */
function tracesOfEngine(project: string, folder = project, packages = false): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isSymbolicLink()) return resolve(folder, readlinkSync(path)).startsWith(`${project}/`) ? [] : [`${path} is a link out of the project`];
    if (entry.isDirectory()) return tracesOfEngine(project, path, packages || entry.name === "node_modules");
    return !packages && lstatSync(path).isFile() && readFileSync(path).includes(ROOT) ? [`${path} holds the path of the engine`] : [];
  });
}

/** What is wrong with a project that the generator says it made. */
function checkProject(project: string, result: GenerationResult): string[] {
  const git = (...args: string[]): string => run("git", args, project).output.trim();
  const problems: string[] = [];
  const passed = result.checks.filter(({ status }) => status === "passed").map(({ id }) => id);
  if (passed.join() !== PROJECT_CHECKS.join()) problems.push(`passed only: ${passed.join(", ")}`);
  const status = git("status", "--porcelain");
  if (status !== "") problems.push(`Git status is not clean: ${status}`);
  const commits = git("rev-list", "--all");
  if (commits !== result.commit) problems.push(`the commits are not the one of the result: ${commits}`);
  if (git("ls-files").split("\n").length !== result.files.length) problems.push("the commit does not hold the files of the result");
  return [...problems, ...tracesOfEngine(project)];
}

/** Made up, and put together here so that no check takes it for a secret. */
const SECRET = ["made-up", "value", "4711"].join("-");

/** The widths of the check "responsive", and the names of all its views, as its messages say them. */
const WIDTHS = [360, 768, 1024, 1440];
const LARGE = "320 px with text of 200 %";
const VIEWS = [...WIDTHS.map((width) => `${width} px`), LARGE];

/** Blocks of a page that a visitor sees, or can open: each has to be passed over. The last one is not there, which the check "pages" reports. */
const SHOWN_BLOCKS: Record<string, string> = {
  text: '<section id="text"><div><p>x</p></div></section>',
  opened: '<details name="one"><summary>x</summary>x</details><details name="one"><summary>x</summary><details><summary>x</summary><p id="opened">x</p></details></details>',
  found: '<p id="found" hidden="until-found">x</p>',
  "goes-when-open": '<style>[open] + #goes-when-open { display: none }</style><details><summary>x</summary>x</details><p id="goes-when-open">x</p>',
  contents: '<div id="contents" style="display: contents">x</div>',
  faded: '<p id="faded" style="opacity: 0">x</p>',
  later: '<p id="later" style="visibility: hidden">x</p>',
  spoken: '<p id="spoken" style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%)">x</p>',
  field: '<div id="field"><input style="max-width: 100%"></div>',
  choice: '<div id="choice"><select><option>x</option></select></div>',
  drawing: '<div id="drawing"><svg width="20" height="20"><path d="M0 0h20v20H0z"/></svg></div>',
  film: '<div id="film"><video controls><source src="data:,"></video></div>',
  absent: "",
};
/** Blocks that the styles hide, each in another way; the last one on a phone only. */
const HIDDEN_BLOCKS: Record<string, string> = {
  gone: '<section id="gone" style="display: none"><p>x</p></section>',
  inside: '<div style="display: none"><section id="inside"><p>x</p></section></div>',
  wrapped: '<section id="wrapped" style="padding: 20px"><div><br><p style="display: none">x</p><img alt="x" src="data:," style="display: none"></div></section>',
  sealed: '<details><summary style="display: none">x</summary><p id="sealed">x</p></details>',
  skipped: '<div style="content-visibility: hidden"><p id="skipped">x</p></div>',
  phone: '<style>@media (width < 700px) { #phone { display: none } }</style><p id="phone">x</p>',
};

/**
 * Runs the responsive check of a project on eight good pages and on eight that are too wide, and on one with blocks that are seen or
 * hidden, and prints what it reports. In a process of its own: tsx changes functions, and one of them runs in the page.
 */
const MEASURE = `
import { createServer } from "node:http";
import { checkPages } from "./harness/responsive.ts";
const bodies = {
  "/good": "<body>",
  "/wide": '<body><div style="width: 2000px">x</div>',
  "/hidden": '<body style="overflow-x: hidden"><div style="width: 2000px">x</div>',
  "/both": '<style>html, body { overflow-x: hidden }</style><body><div style="width: 2000px">x</div>',
  "/pseudo": '<style>html, body { overflow-x: hidden } p::before { content: "x"; display: block; width: 2000px }</style><body><p>x</p>',
  "/flexible": '<style>html { display: flex } html, body { overflow-x: hidden }</style><body><pre style="overflow-x: auto">' + "x".repeat(900) + "</pre>",
  "/leftwards": '<style>html { direction: rtl }</style><body><div style="width: 2000px">x</div>',
  "/menu": '<body><details name="menu"><summary>x</summary><div style="width: 2000px">x</div></details><details name="menu"><summary>x</summary>x</details>',
  "/closed": '<style>[open] + div { display: none }</style><body><details><summary>x</summary>x</details><div style="width: 2000px">x</div>',
  // Small, so that the titles of the closed ones leave room for the open one on the narrowest phone too.
  "/one-open": '<body style="display: flex; font-size: 8px">' + '<details name="menu"><summary>x</summary><div style="width: 250px">x</div></details>'.repeat(4),
  "/sends-on": '<body><script>addEventListener("load", () => location.replace("/good"))</script>',
  "/sends-on-twice": '<body><script>addEventListener("load", () => location.replace("/sends-on"))</script>',
  "/sends-on-slowly": '<body><script>addEventListener("load", () => location.replace("/slow"))</script>',
  // The first page with styles, so that the catalogue is shown in them. It names the first server as its own.
  "/named": '<link rel="canonical" href="https://own.invalid/named/"><style>body { background: url(https://own.invalid/a.png), url(https://other.invalid/a.png) }</style></head><body>',
  "/blocks": ${JSON.stringify(`<body>${Object.values({ ...SHOWN_BLOCKS, ...HIDDEN_BLOCKS }).join("\n")}`)},
  "/scrolls": '<style>html, body { overflow-x: hidden }</style><body><div style="overflow-x: auto"><div style="width: 2000px">x</div></div>',
};
const head = '<!doctype html><html lang="en"><head><title>x</title><meta name="viewport" content="width=device-width">';
const server = createServer(({ url }, response) => {
  response.setHeader("content-type", "text/html");
  if (url !== "/slow") return response.end(head + bodies[url]);
  // What is too wide arrives later than the check tries again.
  response.write(head + "<body><p>x</p>");
  setTimeout(() => response.end(bodies["/wide"]), 700);
});
// Another server, which no page may reach.
const calls = [];
const other = createServer().on("upgrade", (_, socket) => {
  calls.push("another server was reached");
  socket.destroy();
});
await new Promise((done) => other.listen(0, "127.0.0.1", done));
bodies["/talks"] = '<body><script>new WebSocket("ws://127.0.0.1:' + other.address().port + '/")</script>';
server.listen(0, "127.0.0.1", async () => {
  const origin = "http://127.0.0.1:" + server.address().port;
  const problems = await checkPages(origin, Object.keys(bodies));
  const asked = (await checkPages(origin, ["/named"], true)).filter((problem) => problem.includes("another server"));
  const blocks = await checkPages(origin, ["/blocks"], false, new Map([["/blocks", ${JSON.stringify(Object.keys({ ...SHOWN_BLOCKS, ...HIDDEN_BLOCKS }))}]]));
  console.log([...problems.map((problem) => problem.replace(/: \\d+ px too wide.*/, "")), ...blocks.map((problem) => problem.split(", because")[0]), ...asked.map((problem) => problem.split(" (")[0]), ...calls].join());
  process.exit();
});`;
const TOO_WIDE = ["/wide", "/hidden", "/both", "/pseudo", "/leftwards", "/menu", "/closed", "/sends-on-slowly"].flatMap((page) => VIEWS.map((view) => `${page} at ${view}`));
const UNSEEN_BLOCKS = VIEWS.flatMap((view) => Object.keys(HIDDEN_BLOCKS).filter((id) => id !== "phone" || view === "360 px" || view === LARGE).map((id) => `/blocks at ${view}: the block "${id}" shows nothing`));

/** A page at /client/ makes this folder in an Astro site without a server. It must not hide the other pages from the checks. */
const PAGES = `
import { startSite } from "./harness/site.ts";
const { pages } = await startSite();
console.log(pages.includes("/"));
process.exit();`;

/** Where each framework has the files in which mistakes are planted, and how it writes the style that is one of them. */
const COMPONENTS: Record<string, { button: string; header: string; wide: string; prose: string; extra: string; typed: readonly (readonly [file: string, from: string, to: string])[] }> = {
  astro: { button: "src/components/Button.astro", header: "src/components/Header.astro", wide: 'style="min-width: 40rem"', prose: "src/components/Prose.astro", extra: "src/components/Extra.astro", typed: [
    ["src/components/Checkbox.astro", '{ ...parts.control, type: "checkbox" }', '{ type: "checkbox", ...parts.control }'],
    ["src/components/FileField.astro", '{ ...parts.control, type: "file" }', '{ type: "file", ...parts.control }'],
  ] },
  "next-js": { button: "src/components/button.tsx", header: "src/components/header.tsx", wide: 'style={{ minWidth: "40rem" }}', prose: "src/components/prose.tsx", extra: "src/components/extra.tsx", typed: [
    ["src/components/checkbox.tsx", '{...parts.control} ref={useFirstValue(ref)} type="checkbox"', 'type="checkbox" {...parts.control} ref={useFirstValue(ref)}'],
    ["src/components/file-field.tsx", '{...parts.control} type="file"', 'type="file" {...parts.control}'],
  ] },
  sveltekit: { button: "src/lib/components/Button.svelte", header: "src/lib/components/Header.svelte", wide: 'style="min-width: 40rem"', prose: "src/lib/components/Prose.svelte", extra: "src/lib/components/Extra.svelte", typed: [
    ["src/lib/components/Checkbox.svelte", '{...parts.control} type="checkbox"', 'type="checkbox" {...parts.control}'],
    ["src/lib/components/FileField.svelte", '{...parts.control} type="file"', 'type="file" {...parts.control}'],
  ] },
};

/**
 * Measures the catalogue of the components alone, on the site as it was built, and whether each box of a picture has the form
 * that its class gives it and the picture fills it, or for "whole" has the proportions of the picture. In a text from a CMS a
 * long line of code stays in its box and begins at its left, and a film keeps its form, but a form, a player for sound and an
 * upright film the height they were given. No usual word of a table is torn, and a first heading is as large as the second. What
 * an editor or a person writes in other ways has its form at every width: a table stays in its text, fills it, and hides no row or,
 * on paper, column; a film fills a box with a form of its own; and code has no more lines than it was written in. A long word of
 * a heading breaks where its language allows it, or at a soft hyphen, and a word that fits a line does not. The arrow of a list
 * stands on the side that its text keeps free, also in a part of the page with another direction. A checkbox is drawn by its
 * class, never so round that it looks like a radio button, and has a tick in the colour of its text only when it is ticked; where
 * the visitor has replaced all colours, the browser paints it, and shows an arrow of its own at each list that opens. A compact grid
 * has two columns on a phone and four on a wide screen, and stays in a box that is narrower than one of them; with numbers beside a
 * button or in a table cell, where it is as wide as its content, it has the width of one column. With the values of every character its
 * large numbers are larger than the notes below them and whole up to seven digits, also in a card of either size, a longer one stays in
 * its place too, and a word of a title or a badge breaks only where its language allows it. With large text on a phone seven digits are
 * whole even when each is as wide as it is high, and in a card inside a card a number can still be read. Beside a badge a number and its
 * note take no more room than they need, and the link of a card with a number covers its picture, in older browsers too. Of the fonts only those of this machine are measured. The box of a missing picture has at least the
 * form of its class. A caption in a card begins where the title does. In rows, such as opening hours, the name of a day beside
 * hours in two parts is not torn at any width of a phone, a usual value stands beside it, and an address stays in its row, also
 * where a box is as wide as its content. An accordion opens and closes with the keyboard, in a page that may run no script, and a closed one has its
 * answer on paper. A table scrolls in its own box where it is too wide, with the keyboard too, and its caption stays in view, and there
 * a name in Japanese stays whole; on paper all of it stands in the page, and only one that is wider than a sheet tears a number. The choices
 * of a group are drawn as the checkboxes are, and round, and one that is closed looks so at its words. The pages of a long list stand in
 * one line on a phone, each large enough for a finger. The numbers of a table end on the right and the arrows between breadcrumbs point
 * on, also in a part of the page with another direction, and those arrows, the current page of a list and the words of the main button
 * are dark on paper, and there a heading goes to the next sheet with the card below it. On a phone, and in larger windows with text of
 * twice its size, no table in a text makes the page wider than the window or stands out of its text, also in a list, in a row written by
 * hand, or with cells that an editor forbade to break. Where the text has its usual size, a table of two columns has no torn word, one of
 * eight columns of numbers in Chinese does not scroll, and a name in Chinese stays whole beside a long text. A field for a colour keeps its
 * size there. A field for files shows the whole name of a long one.
 */
const MEASURE_CATALOGUE = `
import { serveCatalogue } from "./harness/catalogue.ts";
import { checkPages, launch } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
const { origin } = await startSite();
const problems = await checkPages(origin, [], true);
const context = await (await launch()).newContext({ viewport: { width: 360, height: 900 } });
for (const address of await serveCatalogue(context, origin, [])) {
  const tab = await context.newPage();
  await tab.goto(origin + address);
  const uncut = await tab.evaluate(() => [...document.querySelectorAll("figure img")].filter((picture) => {
    const frame = picture.closest("figure > div");
    const [own, box] = [picture, frame].map((element) => element.getBoundingClientRect());
    const isWhole = frame.classList.contains("uncropped");
    const [width, height] = isWhole ? [picture.naturalWidth, picture.naturalHeight] : getComputedStyle(frame).aspectRatio.split("/").map(Number);
    return !(Math.abs(box.width / box.height - width / height) < 0.02) || ["x", "y", "width", "height"].some((side) => Math.abs(own[side] - box[side]) > 1);
  }).length);
  if (uncut > 0) problems.push(address + " has pictures that are not cut to their form: " + uncut);
  // The pages with planted mistakes hold no component, and have no <main>.
  const misfits = await tab.evaluate(() => {
    if (!document.querySelector("main")) return "";
    const code = document.querySelector("pre");
    const frame = (address, box = ".prose") => document.querySelector(box + " iframe[src*='" + address + "']");
    const [film, upright, sound, form, podcast, whole] = [frame("nocookie"), frame("youtube.com"), frame("spotify"), frame("forms"), frame("podcasts"), frame("vimeo", "figure")];
    const fills = (box) => box.offsetWidth === box.parentElement.clientWidth;
    const isFilm = (box) => fills(box) && Math.abs(box.offsetWidth / box.offsetHeight - 16 / 9) < 0.02;
    // As wide as it was given, or as its place is.
    const keeps = (box, width, height) => box.offsetWidth === Math.min(width, box.parentElement.clientWidth) && box.offsetHeight === height;
    /** Where the letter at this place of the text stands. */
    const boxOf = (text, at) => {
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      return range.getBoundingClientRect();
    };
    const line = code.querySelector("code").firstChild;
    // In Chinese and Japanese a line may end behind any letter.
    // The languages of these scripts have no spaces between their words, so a line may end inside of what looks like one.
    const isTorn = ({ firstChild: text }) => [...text.data.matchAll(/[^ ,،]+/g)].some(({ 0: word, index }) =>
      word.length <= 14 && !/[\\p{sc=Han}\\p{sc=Hira}\\p{sc=Kana}\\p{sc=Mymr}]/u.test(word) && boxOf(text, index).top + 5 < boxOf(text, index + word.length - 1).top);
    // A drawing written into the page, in the link of a picture that is cut to its form.
    const link = document.querySelector("figure > .cropped > a");
    const drawing = link.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg"));
    drawing.setAttribute("viewBox", "0 0 1 2");
    const [drawn, place] = [drawing, link.parentElement].map((element) => element.getBoundingClientRect());
    drawing.remove();
    const [heading, second] = ["h1", "h2"].map((name) => getComputedStyle(document.querySelector(".prose " + name)));
    const all = (selector) => [...document.querySelectorAll(selector)];
    const missing = all("[data-missing-asset]");
    return Object.entries({
      code: code.scrollWidth <= code.clientWidth && getComputedStyle(code).overflowX === "visible",
      "code that begins with a word": boxOf(line, line.data.indexOf("\\n") + 1).left - code.getBoundingClientRect().left < 24,
      film: isFilm(film),
      "film in a figure": isFilm(whole),
      "upright film": keeps(upright, 315, 560),
      sound: fills(sound) && sound.offsetHeight === 152,
      form: keeps(form, 640, 480),
      podcast: keeps(podcast, 300, 175),
      table: ![...document.querySelectorAll(".prose :is(th, td)")].some(isTorn),
      drawing: Math.abs(drawn.width - place.width) < 1 && Math.abs(drawn.height - place.height) < 1,
      "first heading": heading.fontSize === second.fontSize && heading.marginTop === "32px",
      "compact grid": all(".grid-cols-compact:not(.flex-wrap > *)").length > 1 && all(".grid-cols-compact:not(.flex-wrap > *)").every((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length === 2),
      // 8.5rem, the least width of its columns.
      "compact grid beside a button": all(".flex-wrap > .grid-cols-compact").length > 0 && all(".flex-wrap > .grid-cols-compact").every((grid) => grid.offsetWidth === 136),
      // Outside of a row a share of the place, such as half of it, counts for nothing.
      "compact grid with numbers in a box as wide as its content": ["inline-block", "table-cell"].every((display) => {
        const box = document.querySelector("main").appendChild(document.createElement("div"));
        box.style.display = display;
        box.append(document.querySelector(".flex-wrap > .grid-cols-compact").cloneNode(true));
        const { offsetWidth } = box;
        box.remove();
        return offsetWidth === 136;
      }),
      "number beside a badge": all(".grid-cols-compact > .flex-wrap > .flex-col").length > 1 && all(".grid-cols-compact > .flex-wrap > .flex-col").every((box) => {
        const range = document.createRange();
        const widths = [...box.children].map((text) => {
          range.selectNodeContents(text);
          text.style.whiteSpace = "nowrap";
          const { width } = range.getBoundingClientRect();
          text.style.whiteSpace = "";
          return width;
        });
        // A machine without a font for the digits of a language can need more than the row has (see below).
        return Math.abs(box.getBoundingClientRect().width - Math.min(box.parentElement.clientWidth, Math.max(...widths))) < 1;
      }),
      "link over the picture of a card with a number": (() => {
        const cards = all(".grid-cols-compact article:has(a):has(img):has(.text-figure)");
        // Up to Chrome 128 a container also holds what is placed over a box around it.
        const boxes = cards.flatMap((card) => [card, ...card.querySelectorAll("*")]).filter((box) => getComputedStyle(box).containerType !== "normal");
        for (const box of boxes) box.style.contain = "layout";
        const isCovered = cards.every((card) => {
          const picture = card.querySelector("img");
          picture.scrollIntoView({ block: "center" });
          const { x, y, width, height } = picture.getBoundingClientRect();
          return document.elementFromPoint(x + width / 2, y + height / 2)?.matches("article h3 > a") === true;
        });
        for (const box of boxes) box.style.contain = "";
        scrollTo(0, 0);
        return cards.length > 1 && boxes.length > 1 && isCovered;
      })(),
      "compact grid in a narrow box": (() => {
        const box = document.querySelector("main").appendChild(document.createElement("div"));
        box.style.width = "100px";
        box.append(document.querySelector("ul.grid-cols-compact").cloneNode(true));
        const fits = box.scrollWidth <= 100;
        box.remove();
        return fits;
      })(),
      "caption of a card": (() => {
        const captions = all("article > figure > figcaption");
        // The place where a line begins in the content of this box.
        const startOf = (box) => {
          const { direction, paddingLeft, paddingRight } = getComputedStyle(box);
          const { left, right } = box.getBoundingClientRect();
          return direction === "rtl" ? right - parseFloat(paddingRight) : left + parseFloat(paddingLeft);
        };
        const looks = new Set(captions.map((caption) => caption.closest("article").className));
        return looks.size === 2 && captions.every((caption) => Math.abs(startOf(caption) - startOf(caption.closest("article").querySelector("h3"))) < 1);
      })(),
      rows: (() => {
        const list = document.querySelector("main dl:not(.prose *)").cloneNode(true);
        list.replaceChildren(list.firstElementChild);
        const box = document.querySelector("main").appendChild(document.createElement("div"));
        box.append(document.createElement("div"));
        box.firstChild.append(list);
        const [label, value] = list.querySelectorAll("dt, dd");
        // Two lines are not always twice as high: a browser rounds the height of a box.
        const isWhole = () => label.offsetHeight < 1.5 * parseFloat(getComputedStyle(label).lineHeight);
        const isBeside = () => value.offsetTop < label.offsetTop + label.offsetHeight;
        const fits = [
          ["Понедельник", "8:00–12:00, 14:00–18:00", isWhole],
          ["Physiotherapie", "8:00–12:00, 14:00–18:00", isWhole],
          ["Personalizowane", "8:00–16:00 (kasa do 15:30)", isWhole],
          ["Donnerstag", "9–12 und 14–18 Uhr", isWhole],
          ["Wednesday", "by appointment only", isWhole],
          ["Poniedziałek", "8:00–16:00", () => isWhole() && isBeside()],
          ["biuro.rezerwacje@piekarniapodklosemwarszawa.example", "12 €", () => ["block", "flex"].every((display) => {
            box.style.display = display;
            return box.scrollWidth <= box.clientWidth;
          })],
        ].every(([name, words, isRight]) => {
          [label.textContent, value.textContent] = [name, words];
          // From a card on the narrowest phone on. Each word is torn at a few widths only, and at other ones in another font.
          return Array.from({ length: 241 }, (_, index) => 240 + index).every((width) => {
            box.style.width = width + "px";
            return isRight();
          });
        });
        box.remove();
        return fits;
      })(),
      "missing picture": missing.length > 3 && missing.every((box) => {
        const [width, height] = getComputedStyle(box).aspectRatio.split("/").map(Number);
        return !height || box.offsetHeight + 1 >= box.offsetWidth * height / width;
      }),
    }).filter(([, fits]) => !fits).map(([name]) => name).join(" and ");
  });
  if (misfits !== "") problems.push(address + " has something that does not fit: " + misfits);
  if ((await tab.locator("main").count()) > 0) {
    await tab.focus("main details:not([open]) > summary");
    const states = [];
    for (const key of ["Enter", "Space"]) {
      await tab.keyboard.press(key);
      states.push(await tab.evaluate(() => document.activeElement.parentElement.open));
    }
    if (states.join() !== "true,false") problems.push(address + " has an accordion that the keyboard does not open and close: " + states.join());
    await tab.setViewportSize({ width: 1440, height: 900 });
    const columns = await tab.evaluate(() => ["ul.grid-cols-compact", ".md\\\\:grid-cols-side"].map((name) => getComputedStyle(document.querySelector(name)).gridTemplateColumns.split(" ").length).join());
    if (columns !== "4,2") problems.push(address + " has grids with other columns than four and two on a wide screen: " + columns);
    await tab.emulateMedia({ media: "print" });
    const unprinted = await tab.evaluate(() => [...document.querySelectorAll("main details:not([open])")].filter((box) => box.offsetHeight < box.firstElementChild.offsetHeight + 16).length);
    if (unprinted > 0) problems.push(address + " has " + unprinted + " closed accordions whose answer is not on paper");
    // As wide as a sheet of A4 without its margins, about.
    await tab.setViewportSize({ width: 720, height: 900 });
    const unread = await tab.evaluate(() => {
      const all = (selector) => [...document.querySelectorAll(selector)];
      const isTorn = (cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const tops = [...range.getClientRects()].map(({ top }) => top);
        return Math.max(...tops) - Math.min(...tops) > 3;
      };
      const tables = all("[role=region] > table");
      // Only the one with a year of large amounts does not fit the sheet otherwise.
      const numbers = tables.filter((table) => table.rows[0].cells.length < 13).flatMap((table) => [...table.querySelectorAll(".tabular-nums:not(:has(span))")]);
      const figures = all(".grid-cols-compact .text-figure");
      const { backgroundColor: surface, color: ink } = getComputedStyle(document.documentElement);
      const [pages, arrows] = [all("nav > ul:has(+ div) a[aria-current]").map((page) => getComputedStyle(page)), all("nav > ol > li + li").map((item) => getComputedStyle(item, "::before"))];
      const buttons = all(".bg-primary:is(a, button):not(:disabled)").map((button) => getComputedStyle(button));
      return Object.entries({
        "whole tables": tables.length > 0 && tables.every((table) => table.offsetWidth <= table.parentElement.clientWidth),
        "whole numbers": numbers.length > 9 && !numbers.some(isTorn),
        // This machine may have no font for the digits of Burmese (see below).
        "whole figures": figures.length > 10 && figures.every((figure) => parseFloat(getComputedStyle(figure).fontSize) >= 12 && (document.documentElement.lang === "my" || !isTorn(figure))),
        "a dark current page": pages.length > 0 && pages.every(({ backgroundColor, color }) => backgroundColor === surface && color === ink),
        "a dark main button": buttons.length > 0 && buttons.every(({ backgroundColor, color }) => backgroundColor === surface && color === ink),
        "dark arrows": arrows.length > 0 && arrows.every(({ borderTopColor }) => borderTopColor === ink),
        // Columns break by the same rules as sheets. The card has no room below the heading, alone or in a Stack.
        "a heading with its card": ["", "flex flex-col gap-6"].every((stack) => {
          const sheets = document.querySelector("main").appendChild(document.createElement("div"));
          sheets.style.cssText = "columns: 1; height: 1000px; column-fill: auto";
          const space = sheets.appendChild(document.createElement("div"));
          space.style.height = "800px";
          const place = sheets.appendChild(document.createElement("div"));
          place.className = stack;
          place.append(...["main h2:not(.prose *)", "article:not(:has(figure))"].map((name) => document.querySelector(name).cloneNode(true)));
          place.lastChild.style.minHeight = "400px";
          const [first, heading, card] = [space, ...place.children].map((box) => box.getBoundingClientRect().left);
          sheets.remove();
          return Math.abs(card - first) > 100 && Math.abs(heading - card) < 2;
        }),
      }).filter(([, isRight]) => !isRight).map(([name]) => name).join(" and ");
    });
    if (unread !== "") problems.push(address + " does not have on paper: " + unread);
    await tab.emulateMedia({ media: "screen" });
    await tab.setViewportSize({ width: 320, height: 900 });
    await tab.evaluate(() => [...document.querySelectorAll("[role=region]")].find((box) => box.scrollWidth > box.clientWidth + 100)?.focus());
    const onwards = (await tab.evaluate(() => document.dir)) === "rtl" ? "ArrowLeft" : "ArrowRight";
    for (let times = 0; times < 5; times += 1) await tab.keyboard.press(onwards);
    const isScrolled = await tab.waitForFunction(() => Math.abs(document.activeElement.scrollLeft) > 100, null, { timeout: 5000 }).then(() => true, () => false);
    if (!isScrolled) problems.push(address + " has a wide table that the keyboard does not scroll");
    const unseen = await tab.evaluate(() => {
      const box = document.activeElement;
      const [frame, caption] = [box, box.querySelector("caption > span") ?? box].map((element) => element.getBoundingClientRect());
      const boxes = [...document.querySelectorAll("[role=region]")];
      const textOf = (cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return range;
      };
      // Each time in the other direction: a part of the page, and a part of that one.
      const parts = [document.querySelector("main")];
      for (const dir of [document.dir === "rtl" ? "ltr" : "rtl", document.dir]) {
        const part = document.createElement("div");
        part.dir = dir;
        part.append(...["nav:has(> ol)", "[role=region]:has(th.tabular-nums + td.tabular-nums)"].map((name) => document.querySelector(name).cloneNode(true)));
        parts.push(parts.at(-1).appendChild(part));
      }
      const directed = parts.map((part) => ({
        turn: getComputedStyle(part).direction === "rtl" ? "-45deg" : "45deg",
        items: [...part.querySelectorAll("nav > ol > li + li")].filter((item) => item.closest("[dir], main") === part),
        numbers: [...part.querySelectorAll("td.tabular-nums:not(:has(span))")].filter((cell) => cell.closest("[dir], main") === part),
      }));
      const [arrowsPointOn, numbersEndRight] = [
        directed.every(({ turn, items }) => items.length > 0 && items.every((item) => getComputedStyle(item, "::before").rotate === turn)),
        directed.every(({ numbers }) => numbers.length > 0 && numbers.every((cell) => cell.getBoundingClientRect().right - textOf(cell).getBoundingClientRect().right < 14)),
      ];
      parts[1].remove();
      // A table of names, with names in a language that may break between any two letters.
      const course = document.querySelector("[role=region]:has(td + th[scope=row])").cloneNode(true);
      const words = [["曜日", "講座名", "講師", "教室", "対象", "持ち物"], ["月曜日", "和菓子", "山田花子", "調理室", "大人", "エプロンとタオル"]];
      [...course.querySelectorAll("tr")].slice(0, 2).forEach((row, index) => row.replaceChildren(...words[index].map((word, place) => {
        const cell = row.cells[place === 0 ? 1 : 0].cloneNode();
        cell.textContent = word;
        return cell;
      })));
      course.querySelector("tr:nth-child(2)").remove();
      box.parentElement.append(course);
      const isJapaneseWhole = course.scrollWidth > course.clientWidth && [...course.querySelectorAll("tr > *")].every((cell) => textOf(cell).getBoundingClientRect().height < 30);
      course.remove();
      const choices = [...document.querySelectorAll("[type=radio], [type=checkbox]")];
      return Object.entries({
        "the caption of a table that is scrolled": Math.abs(frame.left - caption.left) < 3 && Math.abs(frame.right - caption.right) < 3,
        "a table that fits": boxes.some((one) => one.scrollWidth <= one.clientWidth),
        "seven pages in a line": [...document.querySelectorAll("nav > ul:has(> [aria-hidden])")].every((list) => list.children.length === 7 && list.offsetHeight < 60),
        "pages for a finger": [...document.querySelectorAll("nav > ul:has(+ div) a")].every((page) => page.offsetHeight >= 44 && page.offsetWidth >= 32),
        "arrows that point on": arrowsPointOn,
        "numbers that end on the right": numbersEndRight,
        "whole names in Japanese": isJapaneseWhole,
        "words that show a closed choice": choices.some((choice) => choice.matches(":disabled:not(:checked)")) && choices.every((choice) => {
          const [label, around] = [choice.labels[0], choice.labels[0].parentElement].map((element) => getComputedStyle(element));
          return (label.color !== around.color) === choice.matches(":disabled") && (label.textDecorationLine === "line-through") === choice.matches(":disabled:not(:checked)");
        }),
      }).filter(([, isRight]) => !isRight).map(([name]) => name).join(" and ");
    });
    if (unseen !== "") problems.push(address + " does not have on a phone: " + unseen);
  }
  for (const [width, media] of [[360, "screen"], [768, "screen"], [820, "screen"], [1024, "screen"], [1440, "screen"], [720, "print"], [1046, "print"]]) {
    await tab.setViewportSize({ width, height: 900 });
    await tab.emulateMedia({ media });
    const misshapen = await tab.evaluate(() => {
      const text = document.querySelector(".prose");
      if (!text) return "";
      const table = (style, rows) => '<table style="' + style + '">' + rows.map((cells) => "<tr><td>" + cells.join("</td><td>") + "</td></tr>").join("") + "</table>";
      const isWhole = (box) => box.offsetWidth <= text.clientWidth && box.scrollHeight <= box.clientHeight && box.rows[0].offsetWidth >= box.clientWidth - 1 &&
        (matchMedia("screen").matches || box.scrollWidth <= box.clientWidth);
      // With a page of its own, so that nobody is asked for its address.
      const frame = (address, width, height) => '<iframe srcdoc="" src="https://' + address + '" width="' + width + '" height="' + height + '"></iframe>';
      const isFilm = (box) => box.offsetWidth === text.clientWidth && Math.abs(box.offsetWidth / box.offsetHeight - 16 / 9) < 0.02;
      const hasLines = (count) => (box) => {
        const { paddingTop, paddingBottom, lineHeight } = getComputedStyle(box);
        return Math.round((box.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)) / parseFloat(lineHeight)) === count;
      };
      // No short word and no number may stand in two lines. On paper a long word may, because nothing scrolls there, but not in the
      // first of a few columns.
      const isUntorn = (box) => [...box.querySelectorAll("td")].every(({ firstChild: words, cellIndex }) => [...words.data.matchAll(/[^ ,]+/g)].every(({ 0: word, index }) => {
        const [first, last] = [index, index + word.length - 1].map((at) => {
          const range = document.createRange();
          range.setStart(words, at);
          range.setEnd(words, at + 1);
          return range.getBoundingClientRect().top;
        });
        const longest = matchMedia("screen").matches || (cellIndex === 0 && box.rows[0].cells.length <= 8) ? 14 : 4;
        return word.length > longest || last < first + 5;
      }));
      const LONG = "Opis produktu, który zajmuje dużo miejsca i mówi, do czego służy w domu, w ogrodzie i w podróży";
      const days = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
      const prices = [["Strzyżenie damskie", "od 120 zł", "60 minut"], ["Koloryzacja", "od 180 zł", "120 minut"], ["Strzyżenie męskie", "60 zł", "30 minut"]];
      return Object.entries({
        "small table": [table("", [["Pas", "70", "76"]]), isWhole],
        "wide table": [table("", [["Godzina", ...days]]), isWhole],
        "words of a wide table": [table("", [["Godzina", ...days]]), isUntorn],
        "numbers beside a long text": [table("", [["Poniedziałek", "120", LONG, "luty"]]), isUntorn],
        "room for a long text": [table("", [["Model", "120", LONG, "luty"]]), ({ rows: [{ cells }] }) => cells[1].offsetWidth < 80],
        "numbers in ten columns": [table("", [["Rok", ...Array(8).fill("120"), LONG]]), isUntorn],
        "cells over several columns": ['<table><tr><td colspan="3">Razem</td><td>120</td></tr><tr><td rowspan="2">Wtorek</td><td colspan="3">120</td></tr><tr><td>luty</td><td>120</td></tr></table>', isWhole],
        "address below a heading over both columns": ['<table><tr><td colspan="2">Kontakt</td></tr><tr><td>E-mail</td><td>biuro.rezerwacje@piekarniapodklosemwarszawa.example</td></tr></table>', (box) => box.scrollWidth <= text.clientWidth],
        // In a row of things a box is as wide as its content, and a table that scrolls says of itself that it has none.
        "table in a row": ['<div style="display: flex; flex-wrap: wrap"><div class="prose">' + table("", prices) + "</div></div>", (row) => row.querySelector("table").offsetWidth === row.clientWidth],
        "table of eight columns in a narrow place": ['<div class="prose" style="width: 20rem">' + table("", [["Rok", ...Array(6).fill("120"), LONG]]) + "</div>", (place) => place.firstChild.offsetWidth <= place.clientWidth],
        "table of four columns in a narrow place": ['<div class="prose" style="width: 20rem">' + table("", [["Pas", "120", LONG, "luty"]]) + "</div>", (place) => isUntorn(place.firstChild)],
        // Some editors write both attributes into every cell. Its columns are those of the same table without them.
        "table whose cells stand over one column": ['<div class="prose" style="width: 20rem">' + ["<td>", '<td colspan="1" rowspan="1">'].map((cell) => table("", [["Pas", "120", LONG, "luty"]]).replaceAll("<td>", cell)).join("") + "</div>", (place) => {
          const [plain, ones] = [...place.children].map((box) => [...box.rows[0].cells].map((one) => one.offsetWidth).join());
          return plain === ones && isUntorn(place.lastChild);
        }],
        "table with merged cells in a narrow place": ['<div class="prose" style="width: 20rem"><table><tr><td rowspan="2">Rok</td><td>120</td><td>120</td><td>120</td><td>' + LONG + "</td></tr><tr><td>120</td><td>120</td><td>120</td><td>" + LONG + "</td></tr></table></div>", (place) => place.firstChild.offsetWidth <= place.clientWidth],
        "text in a row": ['<div style="display: flex; flex-wrap: wrap"><div class="prose"><p>' + LONG + LONG + "</p></div></div>", (row) => row.firstChild.offsetWidth === row.clientWidth],
        "table with a least width": [table("min-width: 900px", prices), isWhole],
        "table with a height": [table("height: 40px", prices), isWhole],
        "table with a width": [table("width: 900px", prices), isWhole],
        "table of two columns with a width": [table("width: 900px", prices.map((cells) => cells.slice(0, 2))), isWhole],
        "film of Dailymotion": [frame("geo.dailymotion.com/player.html", 560, 315), isFilm],
        "film of Loom": [frame("www.loom.com/embed/x", 640, 360), isFilm],
        "film without a height": [frame("www.youtube.com/embed/x", "100%", "100%"), isFilm],
        "film in an upright box": ['<div style="width: 180px; aspect-ratio: 9 / 16">' + frame("www.youtube.com/embed/x", "100%", "100%") + "</div>", ({ firstChild: box }) => box.offsetWidth === 180 && box.offsetHeight === 320],
        chat: [frame("www.youtube.com/live_chat?v=x", 300, 600), (box) => box.offsetWidth === 300 && box.offsetHeight === 600],
        "code with spaces around it": ["<pre>\\n  <code>a\\nb</code>\\n</pre>", hasLines(2)],
        "code in several parts": ["<pre><code>a</code>\\n<code>b</code>\\n<code>c</code></pre>", hasLines(3)],
        "code in a line": ["<pre>$ <code>a</code> # b</pre>", hasLines(1)],
      }).filter(([, [html, isRight]]) => {
        text.insertAdjacentHTML("beforeend", html);
        const isWrong = !isRight(text.lastElementChild);
        text.lastElementChild.remove();
        return isWrong;
      }).map(([name]) => name).join(" and ");
    });
    if (misshapen !== "") problems.push(address + " at " + width + " px, " + media + ", has something in a text without its form: " + misshapen);
  }
  await tab.emulateMedia({ media: "screen" });
  const browser = await context.newCDPSession(tab);
  for (const [width, size, standard] of [[320, "100", 16], [390, "100", 16], [320, "200", 32], [560, "200", 32]]) {
    await tab.setViewportSize({ width, height: 900 });
    await browser.send("Page.setFontSizes", { fontSizes: { standard } });
    const crowded = await tab.evaluate(([width, isLarge]) => {
      const texts = [document.querySelector("main .prose"), document.querySelector("article:not(:has(figure))")];
      if (!texts[0]) return "";
      const card = texts[1].appendChild(document.createElement("div"));
      card.className = "prose";
      const row = (cells) => "<tr><td>" + cells.join("</td><td>") + "</td></tr>";
      const two = (style = "") => '<table style="' + style + '">' + row(["Poniedziałek", "9:00–17:00"]) + row(["Donnerstag", "geschlossen"]) + "</table>";
      const three = "<table>" + row(["Strzyżenie damskie", "od 120 zł", "60 minut"]) + "</table>";
      const list = (html) => "<ul><li>Sklep<ul><li>Godziny" + html + "</li></ul></li></ul>";
      const kinds = {
        "two columns": two(),
        "two columns with a width": two("width: 900px"),
        "a long word": "<table>" + row(["Rechtsschutzversicherungsgesellschaften", "Donaudampfschifffahrtsgesellschaft"]) + "</table>",
        "an address": "<table>" + row(["E-mail", "biuro.rezerwacje@piekarniapodklosemwarszawa.example"]) + "</table>",
        "Chinese": '<table lang="zh">' + row(["星期一", "上午九点至下午五点"]) + row(["星期二", "休息"]) + "</table>",
        "three columns in Chinese": '<table lang="zh">' + row(["星期一", "上午九点至下午五点，中午十二点至一点休息，节假日除外", "一百二十元"]) + "</table>",
        "eight columns of numbers in Chinese": '<table lang="zh">' + row(["球队", "赛", "胜", "平", "负", "进", "失", "分"]) + row(["北京国安", "9", "6", "2", "1", "18", "7", "20"]) + "</table>",
        "a table in a cell": "<table>" + row([two(), "9:00"]) + "</table>",
        "two tables in a row": "<table>" + row([two(), two()]) + "</table>",
        "a table of three columns in a frame of one cell": "<table>" + row([three]) + "</table>",
        "a cell over two columns": '<table><tr><td colspan="2">Kontakt</td></tr>' + row(["Telefon", "+48 22 123 45 67"]) + "</table>",
        "a cell over two rows": '<table><tr><td rowspan="2">Poniedziałek</td><td>9:00–12:00</td></tr><tr><td>14:00–18:00</td></tr></table>',
        "a table in a list of the second level": list(two()),
        "a table in a quote in a list": "<ul><li><blockquote>" + two() + "</blockquote></li></ul>",
        "a table in an explanation": "<dl><dt>Sklep</dt><dd>" + two() + "</dd></dl>",
        "a table in a row written by hand": '<div style="display: flex; gap: 1rem"><div class="prose">' + list(two()) + "</div><p>Zapraszamy</p></div>",
        "cells that may not break": '<table><tr><td nowrap>Poniedziałek i wtorek w sklepie</td><td style="white-space: nowrap">od 8:00 do 16:00 bez przerwy</td></tr></table>',
        "words that may not break": "<table>" + row(["<nobr>Poniedziałek i wtorek w sklepie</nobr>", '<span style="white-space: nowrap">od 8:00 do 16:00 bez przerwy</span>']) + "</table>",
        "fields": "<table>" + row(['<input size="30">', '<textarea cols="50"></textarea>']) + "</table>",
        "a field for a colour": "<table>" + row(["Kolor", '<input type="color">']) + "</table>",
      };
      // How many of the first cells have to stay whole where the text has its usual size and all of the width.
      const whole = { "two columns": 4, ...(width === 390 ? { "three columns in Chinese": 1 } : {}) };
      const wrong = [texts[0], card].flatMap((text) => Object.entries(kinds).filter(([kind, html]) => {
        text.insertAdjacentHTML("beforeend", html);
        const added = text.lastElementChild;
        const table = added.matches("table") ? added : added.querySelector("table");
        const isTorn = ({ firstChild: words }) => {
          const range = document.createRange();
          range.selectNodeContents(words);
          return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1;
        };
        const { scrollWidth, clientWidth } = document.documentElement;
        const [own, place] = [table, table.closest(".prose")].map((box) => box.getBoundingClientRect());
        const isUsual = text === texts[0] && !isLarge;
        const colour = table.querySelector("[type=color]");
        const isRight = scrollWidth <= clientWidth && own.left > place.left - 1 && own.right < place.right + 1 &&
          !(colour && colour.offsetWidth < 40) &&
          !(isUsual && [...table.querySelectorAll("td")].slice(0, whole[kind] ?? 0).some(isTorn)) &&
          !(isUsual && kind.startsWith("eight") && table.scrollWidth > table.clientWidth);
        added.remove();
        return !isRight;
      }).map(([kind]) => kind + (text === card ? " in a card" : "")));
      card.remove();
      return wrong.join(" and ");
    }, [width, standard === 32]);
    if (crowded !== "") problems.push(address + " at " + width + " px with text of " + size + " % has no room for: " + crowded);
  }
  await tab.setViewportSize({ width: 320, height: 900 });
  if ((await tab.locator("main").count()) > 0) {
    // The browser draws the name itself. Where it is whole, a longer one takes more lines.
    const field = tab.locator("main [type=file]:enabled:not([multiple])");
    const heights = [];
    for (const name of ["a.pdf", "a-letter-to-the-bakery-with-a-long-name-of-2026.pdf"]) {
      await field.setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from("x") });
      heights.push(await field.evaluate((box) => box.offsetHeight));
    }
    if (!(heights[1] > heights[0] + 40)) problems.push(address + " has a field for files that cuts off the name of one: " + heights.join());
  }
  await browser.send("Page.setFontSizes", { fontSizes: { standard: 16 } });
  await tab.setViewportSize({ width: 360, height: 900 });
  const torn = await tab.evaluate(() => {
    if (!document.querySelector("main")) return "";
    const heading = document.body.appendChild(document.createElement("h1"));
    heading.className = "text-3xl text-balance";
    /** The places at which the browser breaks this text in boxes of many widths. */
    const breaksOf = (lang, text) => {
      heading.lang = lang;
      heading.textContent = text;
      const places = new Set();
      for (let width = 7.5; width <= 12; width += 0.25) {
        heading.style.width = width + "em";
        const range = document.createRange();
        const tops = [...text].map((_, index) => {
          range.setStart(heading.firstChild, index);
          range.setEnd(heading.firstChild, index + 1);
          return [...range.getClientRects()].at(-1)?.top;
        });
        tops.forEach((top, index) => index > 0 && top > tops[index - 1] + 5 && places.add(index));
      }
      return [...places];
    };
    const wrong = [
      ["de", "Rechtsschutzversicherung", [6, 12, 15, 17]],
      // A soft hyphen serves where the browser does not know the language, as Chrome does not know Polish.
      ["pl", "Współ\u00adodpo\u00adwie\u00addzial\u00adność", [6, 11, 15, 21]],
      ...[["en", "Our photography portfolio"], ["de", "Unsere wichtigsten Leistungen"], ["pl", "Nasze najlepsze realizacje"]].map(([lang, text]) => [lang, text, [...text.matchAll(/ /g)].flatMap(({ index }) => [index, index + 1])]),
    ].filter(([lang, text, places]) => {
      const breaks = breaksOf(lang, text);
      return breaks.length === 0 || breaks.some((place) => !places.includes(place));
    });
    heading.remove();
    return wrong.map(([, text]) => text).join(" and ");
  });
  if (torn !== "") problems.push(address + " tears words of a heading: " + torn);
  if ((await tab.locator("main").count()) > 0) {
    for (const [character, values] of ${JSON.stringify(CHARACTER_VALUES)}) {
      const style = await tab.addStyleTag({ content: values });
      for (const [width, standard] of [[320, 16], [360, 16], [768, 16], [800, 16], [1024, 16], [1440, 16], [320, 32], [768, 32], [1440, 32]]) {
        await tab.setViewportSize({ width, height: 900 });
        await browser.send("Page.setFontSizes", { fontSizes: { standard } });
        const tears = await tab.evaluate((isLargeOnPhone) => {
          const isInside = (number) => number.scrollWidth <= number.clientWidth && document.documentElement.scrollWidth <= innerWidth;
          const stands = (number) => number.offsetHeight < 1.5 * parseFloat(getComputedStyle(number).lineHeight);
          const sizeOf = (text) => parseFloat(getComputedStyle(text).fontSize);
          // One that nobody can read is whole at every width, too. With large text on a phone the padding of a card leaves it less.
          const isLegible = (number) => sizeOf(number) >= 12 && (isLargeOnPhone || sizeOf(number) > sizeOf(number.nextElementSibling));
          /** How many times its size the number is wide. */
          const lengthOf = (number) => {
            const range = document.createRange();
            range.selectNodeContents(number);
            number.style.whiteSpace = "nowrap";
            const { width } = range.getBoundingClientRect();
            number.style.whiteSpace = "";
            return width / parseFloat(getComputedStyle(number).fontSize);
          };
          const all = [...document.querySelectorAll(".grid-cols-compact .font-heading")];
          const numbers = all.filter((number) => {
            const text = number.textContent;
            // A machine without a font for the digits of a language draws them wider than any such font does (tokens.css).
            const fits = isLegible(number) && isInside(number) && (stands(number) || (!isLargeOnPhone && lengthOf(number) > 6.2));
            number.textContent = "1234567".repeat(5);
            const isKept = isInside(number);
            number.textContent = "１,２５０,０００";
            const isWhole = isInside(number) && (stands(number) || !isLargeOnPhone);
            number.textContent = text;
            return !fits || !isKept || !isWhole;
          });
          if (all.length === 0) return "no number";
          // How a word of a title breaks in large text, the view above does not promise. In some fonts for Burmese a line of it is wider than
          // its place, so a title in this language is no larger there than the one of a card. Its own fonts this machine does not have.
          const probe = document.body.appendChild(document.createElement("p"));
          probe.className = "text-xl";
          const most = parseFloat(getComputedStyle(probe).fontSize);
          probe.remove();
          const titles = isLargeOnPhone && document.documentElement.lang === "my" ? [...document.querySelectorAll("h1, h2")].filter((title) => parseFloat(getComputedStyle(title).fontSize) > most) : [];
          if (isLargeOnPhone) {
            const box = document.querySelector("article > .p-6:not(.grid-cols-compact *)");
            const inner = box.appendChild(document.querySelector(".grid-cols-compact:has(.p-6 .text-figure)").cloneNode(true));
            const isRead = [...inner.querySelectorAll(".text-figure")].every((number) => sizeOf(number) >= 20) && document.documentElement.scrollWidth <= innerWidth;
            inner.remove();
            return [...numbers, ...titles].map((element) => element.textContent).concat(isRead ? [] : "a number in a card inside a card").join(" and ");
          }
          const card = document.querySelector("ul.grid-cols-compact li:has(.w-fit)").cloneNode(true);
          document.querySelector("ul.grid-cols-compact").append(card);
          const [title, badge] = ["h3", ".w-fit"].map((name) => card.querySelector(name));
          // A word that no list of a language here knows, such as a Polish one, has to fit.
          const words = [
            [title, "de", "Waschmaschine", [5, 7, 10]],
            [title, "de", "Kinderkleidung", [6, 10]],
            [title, "de", "Geschenkbox", [8]],
            [title, "de", "Sauerteigbrot", [5, 9]],
            [title, "en", "Earrings", []],
            [title, "pl", "Bransoletka", []],
            [badge, "de", "Ausverkauft", [6]],
            [badge, "pl", "Wyprzedane", []],
          ].filter(([element, lang, word, places]) => {
            element.lang = lang;
            element.textContent = word;
            const range = document.createRange();
            const tops = [...word].map((_, index) => {
              range.setStart(element.firstChild, index);
              range.setEnd(element.firstChild, index + 1);
              return [...range.getClientRects()].at(-1).top;
            });
            return tops.some((top, index) => index > 0 && top > tops[index - 1] + 5 && !places.includes(index));
          });
          card.remove();
          return [...numbers.map((number) => number.textContent), ...words.map(([, , word]) => word)].join(" and ");
        }, width === 320 && standard === 32);
        if (tears !== "") problems.push(address + " at " + width + " px with text of " + standard + " px, " + character + ", tears in a compact grid: " + tears);
      }
      await style.evaluate((element) => element.remove());
    }
    await browser.send("Page.setFontSizes", { fontSizes: { standard: 16 } });
    await tab.setViewportSize({ width: 360, height: 900 });
  }
  const covered = await tab.evaluate(() => [["", ""], ["", "ltr"], ["", "rtl"], ["ltr", "rtl"]].flatMap(([outer, inner]) => [...document.querySelectorAll("select")].filter((list) => {
    list.parentElement.parentElement.dir = outer;
    list.parentElement.dir = inner;
    const { paddingLeft, paddingRight, backgroundPositionX } = getComputedStyle(list);
    return parseFloat(paddingRight) > parseFloat(paddingLeft) !== backgroundPositionX.includes("100%");
  })).length);
  if (covered > 0) problems.push(address + " has lists whose arrow lies on the text: " + covered);
  for (const forcedColors of ["none", "active"]) {
    await tab.emulateMedia({ forcedColors });
    const misdrawn = await tab.evaluate((isForced) => [...document.querySelectorAll("[type=checkbox]")].flatMap((box) => [false, true].map((isMixed) => {
      box.indeterminate = isMixed;
      const { appearance, borderRadius, color, printColorAdjust } = getComputedStyle(box);
      const { backgroundColor, clipPath, content, display } = getComputedStyle(box, "::before");
      const isDrawn = content !== "none" && display !== "none" && backgroundColor === color;
      const isDash = clipPath.split(",").length === 4;
      const isRight = isDrawn === ((box.checked || isMixed) && !isForced) && (!isDrawn || isDash === isMixed);
      return isRight && printColorAdjust === "exact" && (appearance === "auto") === isForced && parseFloat(borderRadius) <= 4;
    })).filter((isRight) => !isRight).length, forcedColors === "active");
    const unround = await tab.evaluate((isForced) => [...document.querySelectorAll("[type=radio]")].filter((box) => {
      const { appearance, borderRadius, color, printColorAdjust } = getComputedStyle(box);
      const { backgroundColor, content, display } = getComputedStyle(box, "::before");
      const isDrawn = content !== "none" && display !== "none" && backgroundColor === color;
      return isDrawn !== (box.checked && !isForced) || printColorAdjust !== "exact" || (appearance === "auto") !== isForced || !(parseFloat(borderRadius) >= 12);
    }).length, forcedColors === "active");
    if (unround > 0) problems.push(address + " has radio buttons that are drawn wrongly with forced colours " + forcedColors + ": " + unround);
    if (misdrawn > 0) problems.push(address + " has checkboxes that are drawn wrongly with forced colours " + forcedColors + ": " + misdrawn);
    // Either the arrow of the design system, or that of the browser: a sign before the title, or the list as the browser draws it.
    const unmarked = await tab.evaluate((isForced) => [...document.querySelectorAll(".chevron")].filter((opener) => {
      const { appearance, backgroundImage, listStyleType } = getComputedStyle(opener);
      const isOwn = opener.matches("summary") ? listStyleType !== "none" : appearance === "auto";
      return isOwn !== isForced || (backgroundImage.includes("gradient") === isForced);
    }).length, forcedColors === "active");
    if (unmarked > 0) problems.push(address + " has lists without the right arrow with forced colours " + forcedColors + ": " + unmarked);
  }
  const fixed = await tab.evaluate(() => {
    document.documentElement.style.setProperty("--border-width-thin", "5px");
    // A text from a CMS can hold one; the catalogue has none.
    document.body.append(document.createElement("hr"));
    return [...document.querySelectorAll("body *")].filter((element) => ["Top", "Right", "Bottom", "Left"].some((side) => getComputedStyle(element)["border" + side + "Width"] === "1px")).length;
  });
  if (fixed > 0) problems.push(address + " has lines whose width is not that of the design system: " + fixed);
}
// Without the examples in brackets, and without how much is too wide.
console.log(problems.map((problem) => problem.split(" (")[0].replace(/\\d+ px too/, "too")).join());
process.exit();`;

/** What a visitor can reach, or a browser never draws, so that the check has to say nothing about it. */
const SEEN = `<style>
  html { scroll-behavior: smooth }
  .fades { opacity: 0; transition: opacity 9s } .fades:focus { opacity: 1 }
  .slides { position: absolute; top: 0; transform: translateY(-200%); transition: transform 9s } .slides:focus { transform: none }
</style>
<a href="#x" class="fades">x</a><a href="#x" class="slides">x</a><p style="height: 2000px">x</p>
<details name="group"><summary>x</summary>x</details><details name="group"><summary>x</summary><a href="#x">x</a></details>
<input type="hidden"><input size="4" list="list"><datalist id="list"><option>x</option></datalist><button disabled style="pointer-events: none">x</button>
<script type="application/ld+json">{}</script><noscript>x</noscript><template>x</template>
<a href="#x"><svg width="20" height="20"><title>x</title><desc>x</desc><path d="M0 0h20v20H0z"/></svg></a>
${[
  // A text for a screen reader, a picture cut to its form, one with a text, texts that scroll, and one with a line as high as its size.
  '<p style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap">spoken</p>',
  `<div style="width: 20px; height: 20px; overflow: hidden"><img alt="x" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" style="width: 40px; max-width: none; height: 40px"></div>`,
  '<svg style="display: block" width="100" height="24"><text y="18" font-size="24">LOGO</text></svg>',
  '<div style="width: 20px; height: 20px; overflow: auto"><p style="width: 200px; height: 200px; padding: 50px">scrolls</p></div>',
  '<p style="overflow: hidden; font-size: 40px; line-height: 1">tight</p>',
  // A field that is a pixel too high for its box, and texts that leave theirs: a legend stands on the border.
  '<div style="border: 9px solid; height: 40px; overflow: hidden"><input style="display: block; margin: 0; height: 23px; min-height: 0; font-size: 13px"></div>',
  '<div style="height: 4px; overflow: hidden"><p style="position: absolute">placed</p><p style="position: fixed; pointer-events: none">fixed</p></div>',
  '<fieldset style="border: 9px solid; overflow: hidden"><legend>legend</legend>x</fieldset>',
  // A box that is drawn larger than it is laid out.
  '<div style="width: 40px; overflow: hidden; transform: scale(1.5)">scaled</div>',
  // One that always stands open, and needs no button. Closed, a list without height shows nothing; open, it is whole.
  '<details open><summary style="display: none">x</summary>always open</details>',
  // Links that are higher than the window, as one box and line by line, and one that is wider.
  `<a href="#x">${"x<br>".repeat(90)}</a>`,
  `<p><a href="#x">${"x<br>".repeat(90)}</a></p>`,
  '<div style="overflow-x: auto"><a href="#x" style="display: block; width: 4000px; text-align: center">wide</a></div>',
  '<style>.list { height: 0; overflow: hidden } [open] + .list { height: auto }</style><details><summary>x</summary></details><p class="list">opened</p>',
].join("\n")}`;
/** A ground and a picture from another server: the first in a list that has to be opened, the second far down and asked for late. */
const FOREIGN = ["https://other.invalid/ground.png", "https://other.invalid/picture.png"];
const ASKING = `<details name="group"><summary>x</summary>x</details>
<details name="group"><summary>x</summary><p style="background-image: url('${FOREIGN[0]}')">x</p></details>
<p style="height: 20000px">x</p><img loading="lazy" src="${FOREIGN[1]}" alt="x" width="20" height="20">`;
/** As a site with a strict policy in its <head> has it: the page may not fetch anything itself. The late picture is still heard. */
const POLICY = `<meta http-equiv="content-security-policy" content="connect-src 'none'">`;
/** Seven things that nobody can see, or reach, each in another way. */
const UNSEEN = `<a href="#x" style="display: block; height: 4px; overflow: hidden; opacity: 0">faded</a><p hidden>hidden</p><input size="4" style="visibility: hidden"><button disabled hidden>x</button>
<details name="group"><summary style="display: none">x</summary>closed for ever</details><details name="group"><summary>x</summary>x</details>
<a href="#x" style="position: absolute; left: -99rem">outside</a>
<div style="position: relative"><a href="#x">covered</a><div style="position: absolute; inset: 0"></div></div>`;
/** Ten texts and fields that a box cuts off: to each side, in each state, wholly, with a sign that says so, and in a line that is too low. */
const CUT = `<style>.half { height: 10px; overflow: hidden; line-height: 20px }</style>
<p class="half"><span style="overflow: hidden">below</span></p>
<div style="overflow: hidden"><p style="margin-top: -10px">at the top</p></div>
<p style="overflow: hidden; font-size: 40px; line-height: 0.5">in half</p>
<p style="overflow: hidden; text-indent: -4px">at the start, which makes nothing longer</p>
<p style="width: 20px; overflow-x: clip; white-space: nowrap">at the end</p>
<p style="width: 60px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">with an ellipsis</p>
<div class="half"><div><input></div></div>
<style>details:not([open]) + .closed { height: 10px } [open] > .goes { display: none }</style><details name="group"><summary class="goes">x</summary><p class="half">only when open</p></details><p class="closed" style="overflow: hidden; line-height: 20px">only when closed</p>
<div style="height: 0; overflow: hidden"><p>wholly</p></div>`;

/**
 * The catalogue of a verified project: its pictures are there, no built file holds it, and mistakes in the components are found.
 * No second build is needed, as the tests write the catalogue. Leaves the project as it was.
 */
function checkCatalogue(project: string, framework: string): string[] {
  const folder = join(project, ".harness/catalogue");
  const locales = readdirSync(folder).filter((file) => file.endsWith(".html")).map((file) => file.replace(".html", "")).sort();
  const pictures = locales.flatMap((locale) => WIDTHS.map((width) => `${locale}-${width}.png`).concat(`${locale}-360-open.png`));
  const missing = pictures.filter((picture) => !existsSync(join(folder, picture)));
  if (!locales.includes("ar") || missing.length > 0) return [`the catalogue is not complete: ${locales.join()} without ${missing.join()}`];

  /** The files outside the packages that hold this text, without those that may. */
  const holding = (text: string, allowed: string): string[] =>
    run("grep", ["-rlF", "-e", text, "--exclude-dir=node_modules", "."], project).stdout.trim().split("\n").filter((file) => file !== "" && !file.startsWith(allowed));
  // A server that made the catalogue for a visitor would hold what the test is made of, such as a line of its picture.
  const source = "tests/catalogue.ts";
  const line = /d="(M0 7[^"]+)"/.exec(readFileSync(join(project, source), "utf8"))?.[1];
  if (line === undefined) return [`${source} has no picture to look for`];
  const making = holding(line, `./${source}`);
  if (making.length > 0) return [`the site can make the catalogue: ${making.join(", ")}`];
  // Two things that stand nowhere else: the address of its picture, and the word made of all months, which has more than 40 letters in some languages only.
  for (const locale of locales) {
    const html = readFileSync(join(folder, `${locale}.html`), "utf8");
    const { format } = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
    const word = Array.from({ length: 12 }, (_, month) => format(Date.UTC(2026, month))).join("").replaceAll(" ", "");
    for (const [mark, text] of [["a picture", /src="(data:image[^"]+)"/.exec(html)?.[1]], [`the word ${word}`, html.includes(`>${word}<`) ? word : undefined]]) {
      if (text === undefined) return [`the catalogue ${locale} does not have ${mark}`];
      const outside = holding(text, "./.harness/catalogue/");
      if (outside.length > 0) return [`the catalogue is part of the site: ${outside.join(", ")}`];
    }
  }

  const files = COMPONENTS[framework];
  if (files === undefined) return [`example-projects.ts knows no components of ${framework}`];
  const edited = ["src/design/classes.ts", "src/design/field.ts", files.button, files.header, ...files.typed.map(([file]) => file), ...locales.map((locale) => `.harness/catalogue/${locale}.html`)];
  const before = new Map(edited.map((file) => [file, readFileSync(join(project, file), "utf8")]));
  const plant = (file: string, from: string, to: string): void => {
    const parts = (before.get(file) ?? "").split(from);
    if (parts.length !== 2) throw new Error(`${file} of ${framework} has ${parts.length - 1} places with ${from}`);
    writeFileSync(join(project, file), parts.join(to));
  };
  plant("src/design/classes.ts", 'export const prose = "prose";', 'export const prose = "prose";\nexport const unseen = "bg-primary text-on-primary print:bg-surface print:disabled:text-ink";');
  plant("src/design/field.ts", '("true" as const)', '("yes" as const)');
  plant(files.button, "button[look]", "button.secondary");
  // A page can then make another field of these two.
  for (const [file, from, to] of files.typed) plant(file, from, to);
  // Only the open menu of a phone is then too wide; the contract sees an attribute that it does not know.
  plant(files.header, 'role="list"', `role="list" ${files.wide}`);
  writeFileSync(join(project, files.extra), readFileSync(join(project, files.prose), "utf8").replace("function Prose(", "function Extra("));
  // Before those of the languages in the alphabet.
  const more = Object.entries({ "a-cut": CUT, "a-foreign": ASKING, "a-seen": SEEN, "a-strict": ASKING.replace("picture.png", "strict.png"), "a-unseen": UNSEEN }).map(([name, html]) => ({
    file: join(project, `.harness/catalogue/${name}.html`),
    html: `<html lang="en" dir="ltr">${name === "a-strict" ? POLICY : ""}<body>${html}</body></html>\n`,
  }));
  try {
    const report = ".harness/planted.json";
    const tested = run(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/components.test.ts", "--reporter=json", `--outputFile=${report}`], project);
    if (!existsSync(join(project, report))) return [`the tests of the components did not run:\n${lastLines(tested.output)}`];
    const { testResults } = JSON.parse(readFileSync(join(project, report), "utf8")) as { testResults: { assertionResults: { status: string; title: string }[] }[] };
    const failed = testResults.flatMap(({ assertionResults }) => assertionResults).filter(({ status }) => status !== "passed");
    // A test of the contract has the component and its properties as its name.
    const names = failed.map(({ title }) => /^\["(\w+)"/.exec(title)?.[1] ?? title).sort();
    const expected = [
      "Button", "Checkbox", "Choices", "Choices", "FileField", "Header", "Header", "Input", "Select",
      "Choices: what a page says about the group is added to the hint, and an error counts more",
      ...["Checkbox", "FileField", "Input", "Select", "Textarea"].map((name) => `${name}: what a page says about the control is added to the hint, and an error counts more`),
      ...["Checkbox", "FileField"].map((name) => `${name} writes no attribute twice, and what it sets itself stays`),
      "every look with a text on the main colour gives it a dark one on paper, prints its ground, or stays off the paper",
      "every component has its markup in the contract", "every look has its markup in the contract", "every component stands in the catalogue",
      ...locales.map((locale) => `the catalogue shows every look of src/design/classes.ts, and no other: ${locale}`),
    ];
    if (names.join("\n") !== expected.sort().join("\n")) return [`the tests of the components did not find exactly the planted mistakes, but:\n${names.join("\n")}`];
    for (const { file, html } of more) writeFileSync(file, html);
    const unseen = "things that nobody can see, not even with the menu open";
    /** Compares what the check says about the catalogue, which is the same for each language. */
    const misreported = (expected: readonly string[]): string[] => {
      const measured = run(process.execPath, ["--input-type=module", "--eval", MEASURE_CATALOGUE], project);
      const planted = Object.entries({ "a-cut": "10 things that are cut off", "a-unseen": `7 ${unseen}` }).flatMap(([page, what]) =>
        VIEWS.map((view) => `/.catalogue/${page} at ${view}: ${what}`),
      );
      // Each once, although the page is opened in five views.
      const asking = [...FOREIGN.map((address) => `/.catalogue/a-foreign: asks another server for ${address}`), `/.catalogue/a-strict: asks another server for https://other.invalid/strict.png`];
      const lines = [...planted, ...locales.flatMap((locale) => expected.map((line) => `/.catalogue/${locale} at ${line}`)), ...asking].join();
      return measured.stdout.trim().split("\n").at(-1) === lines ? [] : [`the responsive check did not report exactly this:\n${lines}\nbut:\n${lastLines(measured.output)}`];
    };
    const wide = misreported(["360 px: too wide", `${LARGE}: too wide`]);
    if (wide.length > 0) return wide;
    // In the HTML alone, because the styles are those of the last build: a menu that shows nothing when it is open, a skip link
    // that stays small when it has the focus, and notices that are hidden.
    for (const locale of locales) {
      const html = before.get(`.harness/catalogue/${locale}.html`) ?? "";
      const planted = html.replace(" peer-open:flex ", " ").replace(/"sr-only [^"]*"/, '"sr-only"').replaceAll('class="rounded-control border border-s-mark ', 'class="hidden ');
      writeFileSync(join(project, `.harness/catalogue/${locale}.html`), planted);
    }
    return misreported(VIEWS.map((view) => `${view}: ${view === "360 px" || view === LARGE ? 9 : 4} ${unseen}`));
  } finally {
    for (const [file, content] of before) writeFileSync(join(project, file), content);
    for (const file of [join(project, files.extra), ...more.map(({ file }) => file)]) rmSync(file, { force: true });
  }
}

/** The files in which the site of a plan differs from that of another one, apart from its design. */
const OWN_FILES = ["src/site.ts", "src/env.ts", ".env.example", STRUCTURE_FILE];

/**
 * Whether the check "pages" and the comparison with the plan find what is missing in a site, each defect of tests/planted/pages/
 * exactly once for each version of a page, and nothing in the same site as the engine writes it. Leaves the sources of the project as
 * they were, and the last build.
 */
function checkPlantedPages(project: string, framework: string, runtime: string): string[] {
  const scaffold = SCAFFOLDS.find(({ id }) => id === framework);
  if (scaffold === undefined) throw new Error(`There is no scaffold ${framework}`);
  const plan = buildPlan(defectsBrief(scaffold.name, runtime));
  if (plan.readiness === "blocked" || plan.stack.frameworkId !== framework || plan.stack.runtime !== runtime) {
    throw new Error(`The site for the planted defects is ${plan.readiness}, ${plan.stack.frameworkId} and ${plan.stack.runtime}`);
  }
  const { files, frameworkVersion } = renderScaffold(scaffold, plan);
  const metadata = projectMetadata(plan, scaffold, { planDigest: digestPlan(plan), frameworkVersion, generatedAt: new Date().toISOString() });
  const own = [...files.filter(({ path }) => OWN_FILES.includes(path)), { path: METADATA_FILE, content: `${JSON.stringify(metadata, null, 2)}\n` }];
  const before = own.map(({ path }) => [join(project, path), readFileSync(join(project, path))] as const);

  /** What the two checks and the comparison say of the site as it stands there now; a text says why there is no answer. */
  const look = (): { check: string[]; comparison: string[]; measured: string[]; unplanned: string[] } | string => {
    const built = run("npm", ["run", "build"], project);
    if (built.status !== 0) return `the site for the planted defects cannot be built:\n${lastLines(built.output)}`;
    const { status, stdout, output } = run(process.execPath, ["--input-type=module", "--eval", RUN_PAGES], project);
    if (status !== 0) return `the check of the pages ended with ${status}:\n${lastLines(output)}`;
    const { found, problems, measured } = JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as { found: unknown; problems: string[]; measured: string[] };
    const { problems: comparison, unplanned } = completenessOf(plan, FoundPagesSchema.parse(found));
    return { check: problems, comparison, measured, unplanned };
  };
  let restore = (): void => undefined;
  try {
    for (const { path, content } of own) writeFileSync(join(project, path), content);
    const good = look();
    if (typeof good === "string") return [good];
    if (Object.values(good).flat().length > 0) return [`something is reported of a site that has all its pages:\n${JSON.stringify(good, null, 2)}`];
    restore = plantPages(project, framework, runtime);
    const bad = look();
    if (typeof bad === "string") return [bad];
    const expected = expectedPages(runtime);
    // A line begins with the page, its language and its address, or its address and the width, and no address holds ": ".
    const wrong = (["check", "comparison", "measured"] as const).flatMap((by) => misreported(bad[by].map((line) => line.replace(": ", " :: ")), expected[by]).map((line) => `${by}: ${line}`));
    if (bad.unplanned.join() !== expected.unplanned.join()) wrong.push(`not in the plan are: ${bad.unplanned.join(", ")}`);
    return wrong.length === 0 ? [] : [`the pages that are missing or changed were not reported exactly:\n${wrong.join("\n")}`];
  } finally {
    restore();
    for (const [file, content] of before) writeFileSync(file, content);
  }
}

/**
 * Builds a site that search engines may not list, with a server one that is closed to everybody but its guests, and holds it to what
 * tests/planted/closed.ts says. The second one is then built without its guard, which the harness has to find. Leaves the project as it
 * was, and the last build.
 */
function checkClosedSite(project: string, framework: string, runtime: string): string[] {
  const scaffold = SCAFFOLDS.find(({ id }) => id === framework);
  if (scaffold === undefined) throw new Error(`There is no scaffold ${framework}`);
  const plan = closedPlan(scaffold.name, framework, runtime);
  const { files, frameworkVersion } = renderScaffold(scaffold, plan);
  const metadata = projectMetadata(plan, scaffold, { planDigest: digestPlan(plan), frameworkVersion, generatedAt: new Date().toISOString() });
  const own = [...files.filter(({ path }) => OWN_FILES.includes(path)), { path: METADATA_FILE, content: `${JSON.stringify(metadata, null, 2)}\n` }];
  const before = [...own.map(({ path }) => path), "src/structure/view.ts"].map((path) => [join(project, path), readFileSync(join(project, path))] as const);
  try {
    for (const { path, content } of own) writeFileSync(join(project, path), content);
    // The tests that each project has render every page, those of the server too.
    const tested = run(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/pages.test", "tests/on-request.test", "tests/not-found.test"], project);
    if (tested.status !== 0) return [`the tests of the pages do not pass on a site that is not to be listed:\n${lastLines(tested.output)}`];
    const built = run("npm", ["run", "build"], project);
    if (built.status !== 0) return [`the site that is not to be listed cannot be built:\n${lastLines(built.output)}`];
    const { status, stdout, output } = run(process.execPath, ["--input-type=module", "--eval", runClosed(runtime)], project);
    if (status !== 0) return [`the check of the site that is not to be listed ended with ${status}:\n${lastLines(output)}`];
    const { found, wrong } = JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as { found: unknown; wrong: string[] };
    const { problems, unplanned } = completenessOf(plan, FoundPagesSchema.parse(found));
    const all = [...wrong, ...problems, ...unplanned, ...(runtime === "server" ? openFiles(project, framework, plan).map((file) => `${file} holds a part of the closed page, and everybody can open it`) : [])];
    if (all.length > 0) return [`the site that is not to be listed is not as planned:\n${all.join("\n")}`];
    if (runtime !== "server") return [];

    /** What the harness says of the closed pages on a server that nobody has told to open them, or why it says nothing. */
    const askClosed = (): string[] => {
      const asked = run(process.execPath, ["harness/closed.ts"], project);
      const { problems: shown } = JSON.parse(readFileSync(join(project, ".harness/closed.json"), "utf8")) as { problems?: string[] };
      return asked.status === 0 && shown ? shown : [`harness/closed.ts ended with ${asked.status}:\n${lastLines(asked.output)}`];
    };
    const shut = run(process.execPath, ["--input-type=module", "--eval", RUN_SHUT], project);
    if (shut.status !== 0) return [`the trial of the closed site ended with ${shut.status}:\n${lastLines(shut.output)}`];
    const open = [...askClosed(), ...(JSON.parse(shut.stdout.trim().split("\n").at(-1) ?? "") as string[])];
    if (open.length > 0) return [`the closed site is not closed:\n${open.join("\n")}`];

    plantOpen(project);
    const rebuilt = run("npm", ["run", "build"], project);
    if (rebuilt.status !== 0) return [`the closed site without its guard cannot be built:\n${lastLines(rebuilt.output)}`];
    const reported = askClosed();
    const missed = plan.site.pages.filter(({ access }) => access !== "public").flatMap(({ id, versions }) => versions.map(({ locale }) => `${id}@${locale} `)).filter((version) => !reported.some((line) => line.startsWith(version)));
    return missed.length === 0 ? [] : [`the harness does not find that the guard is gone from ${missed.join(", ")}. It says:\n${reported.join("\n")}`];
  } finally {
    for (const [file, content] of before) writeFileSync(file, content);
  }
}

/** Whether the test that renders every page of the site ends in its time on a large one. Leaves the project as it was. */
function checkLargeSite(project: string, framework: string): string[] {
  const plan = buildPlan(LARGE_BRIEF);
  const count = pageVersions(plan.site);
  if (plan.readiness === "blocked" || count < MAX_PAGE_VERSIONS * 0.9) throw new Error(`The large site is ${plan.readiness} and has ${count} page versions, not nearly ${MAX_PAGE_VERSIONS}`);
  const scaffold = SCAFFOLDS.find(({ id }) => id === framework);
  if (scaffold === undefined) throw new Error(`There is no scaffold ${framework}`);
  const large = renderScaffold(scaffold, plan).files.filter(({ path }) => ["src/site.ts", STRUCTURE_FILE].includes(path));
  const before = large.map(({ path }) => [join(project, path), readFileSync(join(project, path))] as const);
  try {
    for (const { path, content } of large) writeFileSync(join(project, path), content);
    const { status, output } = run(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/pages.test"], project);
    return status === 0 ? [] : [`the test of the pages does not pass on a site with ${count} page versions:\n${lastLines(output)}`];
  } finally {
    for (const [file, content] of before) writeFileSync(file, content);
  }
}

/** Two entries of the menu, and two of a list, have the same address or value. The first leads to a part of the first page. */
const ITEMS = '[{ href: "/trial/a/#form", label: "A" }, { href: "/trial/b/", label: "B" }, { href: "/trial/b/", label: "C" }]';
const OPTIONS = '[{ value: "a", label: "A" }, { value: "b", label: "B" }, { value: "b", label: "B" }, { value: "c", label: "C" }]';
/**
 * Pages to try in a browser, which the tests of a project do not: two pages below one header, on the first a form with the five
 * kinds of fields that have a first value, and in Next.js a picture that fills its box. The first page marks itself once its code in the browser has
 * taken over. This header stands in an element of its own, because in SvelteKit that of the site is above it. It is not told which page it stands on. The card on the second page gets the
 * title that the README gives as its example of a soft hyphen. The page /own-file/ is made as the README says of a page with a file of its own.
 */
const TRIAL_PAGES: Record<string, Record<string, string>> = {
  astro: {
    "src/pages/own-file.astro": `---
import Layout from "../layouts/Layout.astro";
import { structure } from "../structure/pages.ts";
import { frameOf } from "../structure/view.ts";
---

<Layout view={README_FRAME}><h1>own</h1></Layout>
`,
    "src/layouts/Trial.astro": `---
import Header from "../components/Header.astro";
import "../design/design.css";
---

<!doctype html>
<html lang="en">
  <head>
    <meta name="viewport" content="width=device-width" />
    <title>T</title>
  </head>
  <body>
    <div id="trial"><Header name="N" home="/" navigation={{ label: "L", menu: "M", skip: "S", items: ${ITEMS} }} /></div>
    <main id="main"><slot /></main>
  </body>
</html>
`,
    "src/pages/trial/a.astro": `---
import Checkbox from "../../components/Checkbox.astro";
import Choices from "../../components/Choices.astro";
import Input from "../../components/Input.astro";
import Select from "../../components/Select.astro";
import Textarea from "../../components/Textarea.astro";
import Trial from "../../layouts/Trial.astro";
---

<Trial>
  <form id="form">
    <Input name="input" label="L" />
    <Textarea name="textarea" label="L" />
    <Select name="select" label="L" options={${OPTIONS}} />
    <Checkbox name="checkbox">L</Checkbox>
    <Choices name="one" label="L" options={${OPTIONS}} />
  </form>
</Trial>
<script>
  // After the code of the components, which stands above it.
  document.body.dataset.ready = "true";
</script>
`,
    "src/pages/trial/b.astro": `---
import Card from "../../components/Card.astro";
import Trial from "../../layouts/Trial.astro";
---

<Trial><h1>b</h1><Card title="T" level={2} /></Trial>
`,
  },
  sveltekit: {
    "src/routes/own-file/+page.svelte": `<svelte:head>README_TITLE</svelte:head>
<h1>own</h1>
`,
    "src/routes/trial/+layout.svelte": `<script lang="ts">
  import Header from "#lib/components/Header.svelte";
  import type { LayoutProps } from "./$types";
  const { children }: LayoutProps = $props();
</script>

<div id="trial"><Header name="N" home="/" navigation={{ label: "L", menu: "M", skip: "S", items: ${ITEMS} }} /></div>
{@render children()}
`,
    "src/routes/trial/a/+page.svelte": `<script lang="ts">
  import { onMount } from "svelte";
  import Checkbox from "#lib/components/Checkbox.svelte";
  import Choices from "#lib/components/Choices.svelte";
  import Input from "#lib/components/Input.svelte";
  import Select from "#lib/components/Select.svelte";
  import Textarea from "#lib/components/Textarea.svelte";
  let given = $state<{ text?: string; choice?: string; checked?: boolean }>({ text: "\\ntwo words", choice: "b", checked: true });
  let options = $state(${OPTIONS});
  onMount(() => void (document.body.dataset.ready = "true"));
</script>

<form id="form">
  <Input name="input" label="L" value={given.text?.trim()} />
  <Textarea name="textarea" label="L" value={given.text} />
  <Select name="select" label="L" value={given.choice} {options} />
  <Checkbox name="checkbox" value="yes" checked={given.checked}>L</Checkbox>
  <Choices name="one" label="L" value={given.choice} {options} />
  <button type="button" id="other" onclick={() => (given = { text: "three", choice: "c" })}>other</button>
  <button type="button" id="none" onclick={() => (given = {})}>none</button>
  <button type="button" id="more" onclick={() => (options = [{ value: "new", label: "New" }, ...options.toReversed()])}>more</button>
</form>
`,
    "src/routes/trial/b/+page.svelte": `<script lang="ts">
  import Card from "#lib/components/Card.svelte";
</script>

<h1>b</h1>
<Card title="T" level={2} />
`,
  },
  "next-js": {
    "src/app/own-file/layout.tsx": `import type { ReactNode } from "react";
import { SiteDocument } from "../../layouts/site-document.tsx";
import { structure } from "../../structure/pages.ts";
import { frameOf } from "../../structure/view.ts";

README_METADATA

export default function Layout({ children }: { children: ReactNode }) {
  return <SiteDocument view={README_FRAME}>{children}</SiteDocument>;
}
`,
    "src/app/own-file/page.tsx": `export default function Page() {
  return <h1>own</h1>;
}
`,
    "src/app/trial/layout.tsx": `import type { ReactNode } from "react";
import { Header } from "../../components/header.tsx";
import "../../design/design.css";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en"><body>
      <div id="trial"><Header name="N" home="/" navigation={{ label: "L", menu: "M", skip: "S", items: ${ITEMS} }} /></div>
      <main id="main">{children}</main>
    </body></html>
  );
}
`,
    "src/app/trial/a/page.tsx": `"use client";
import Image from "next/image";
import { useActionState, useEffect, useState } from "react";
import { Checkbox } from "../../../components/checkbox.tsx";
import { Choices } from "../../../components/choices.tsx";
import { Figure } from "../../../components/figure.tsx";
import { Input } from "../../../components/input.tsx";
import { Link } from "../../../components/link.tsx";
import { Select } from "../../../components/select.tsx";
import { Textarea } from "../../../components/textarea.tsx";

const options = ${OPTIONS};
interface Sent { times: number; text?: string; choice?: string; checked?: boolean; one?: string }
/** Gives back what was sent, as after an error, unless the text is good. */
const answer = ({ times }: Sent, data: FormData): Sent =>
  data.get("text") === "good" ? { times: times + 1 } : { times: times + 1, text: String(data.get("text")), choice: String(data.get("select")), checked: data.has("checkbox"), one: String(data.get("one")) };
export default function Page() {
  const [shown, show] = useState(options);
  const [kept, keep] = useState("a");
  const [sent, send] = useActionState(answer, { times: 0, choice: "b", checked: true, one: "b" });
  useEffect(() => void (document.body.dataset.ready = "true"), []);
  return (
    <>
      <Figure><Image fill src="/favicon.svg" alt="" /></Figure>
      <form id="form" action={send} data-times={sent.times}>
        <Input name="text" label="L" value={sent.text} />
        <Textarea name="area" label="L" value={sent.text} />
        <Select name="select" label="L" options={shown} value={sent.choice} />
        <Checkbox name="checkbox" value="yes" checked={sent.checked}>L</Checkbox>
        <Choices name="one" label="L" options={shown} value={sent.one} />
        <button id="send">send</button>
        <button type="button" id="more" onClick={() => show([{ value: "new", label: "New" }, ...shown.toReversed()])}>more</button>
        <button type="button" id="fewer" onClick={() => show(options.slice(-1))}>fewer</button>
      </form>
      <Select name="kept" label="L" options={options} value={kept} onChange={({ target }) => keep(target.value)} />
      <Link id="language" href="/trial/b/" hrefLang="en">L</Link>
    </>
  );
}
`,
    // A first value that changes while the page stays, without a form that is sent: in the page as it was loaded, and in one part
    // that only the browser makes.
    "src/app/trial/first/page.tsx": `"use client";
import { useEffect, useState } from "react";
import { Checkbox } from "../../../components/checkbox.tsx";
import { Choices } from "../../../components/choices.tsx";
import { Input } from "../../../components/input.tsx";
import { Select } from "../../../components/select.tsx";
import { Textarea } from "../../../components/textarea.tsx";

/** React calls a function that stays the same once for each field, not again while a visitor types in another one. */
const note = (field: object | null): void => {
  document.body.dataset.refs = (document.body.dataset.refs ?? "") + (field ? "+" : "-");
};

export default function Page() {
  const [count, setCount] = useState(1);
  const [more, setMore] = useState(false);
  useEffect(() => void (document.body.dataset.ready = "true"), []);
  return [true, more].map((shown, index) => shown && (
    <form key={index}>
      <Input ref={note} name="input" label="L" value={"text " + count} />
      <Textarea ref={note} name="textarea" label="L" value={"\\ntext\\r\\n" + count} />
      <Select ref={note} name="select" label="L" options={[{ value: "a", label: "A" }]} />
      <Checkbox ref={note} name="checkbox" value="yes" checked={count % 2 === 1}>L</Checkbox>
      <Choices ref={note} name="several" label="L" multiple options={["a", "b", "c"].map((value) => ({ value, label: value }))} value={["c", count % 2 === 1 ? "a" : "b"]} />
      <button type="button" className="next" onClick={() => setCount(count + 1)}>next</button>
      <button type="button" className="more" onClick={() => setMore(true)}>more</button>
    </form>
  ));
}
`,
    // A form next to something that waits: while React takes the page over, when the visitor empties a field again, and once more
    // for something new.
    "src/app/trial/again/page.tsx": `"use client";
import { Suspense, use, useEffect, useState } from "react";
import { Choices } from "../../../components/choices.tsx";
import { Textarea } from "../../../components/textarea.tsx";

const wait = () => new Promise<void>((done) => setTimeout(done, 300));
const empty = () => void (document.querySelector<HTMLTextAreaElement>("[name=empty]")!.value = "");
const first = typeof window === "undefined" ? Promise.resolve() : wait().then(empty);
function Late({ next }: { next: Promise<void> | undefined }) {
  use(next ?? first);
  useEffect(() => void (document.body.dataset.ready = next ? "again" : "true"), [next]);
  return null;
}
export default function Page() {
  const [next, setNext] = useState<Promise<void>>();
  return (
    <Suspense fallback="...">
      <form>
        <Textarea name="textarea" label="L" value="text" />
        <Textarea name="empty" label="L" />
        <Choices name="one" label="L" options={[{ value: "a", label: "A" }, { value: "b", label: "B" }]} value="a" />
        <button type="button" onClick={() => setNext(wait())}>again</button>
      </form>
      <Late next={next} />
    </Suspense>
  );
}
`,
    "src/app/trial/b/page.tsx": `import { Card } from "../../../components/card.tsx";

export default function Page() {
  return (
    <>
      <h1>b</h1>
      <Card title="T" level={2} />
    </>
  );
}
`,
  },
};
/** What the form holds as it is loaded, and what a visitor makes of it. */
const FIRST = "input,two words;textarea,\\ntwo words;select,b;checkbox,yes;one,b";
const TYPED = "input,a;textarea,a;select,a;one,a";
const EMPTY = "input,;textarea,;select,a";
/** The part of the trial with scripts that only one framework has, and what it reports; and whether a link to another page loads a new document. */
const TRIALS: Record<string, { steps: string; report: string[]; link: "same document" | "loaded anew" }> = {
  astro: { steps: "", report: [], link: "loaded anew" },
  sveltekit: {
    steps: `
const reset = () => tab.evaluate(() => document.forms[0].reset());
const type = () => tab.evaluate(() => {
  for (const field of document.forms[0].elements) {
    if (field.type === "checkbox" ? field.checked : field.type === "radio" && field.value === "a") field.click();
    if (field.type !== "checkbox" && field.type !== "radio") field.value = "a";
  }
});
say(await held());
await type();
await reset();
say(await held());
await early(type);
for (const button of ["#other", "#none"]) {
  await tab.click(button);
  say(await held());
  await reset();
  say(await held());
  await type();
}
// In the order of a form action that went well: first the reset, then the new values.
await tab.click("#other");
await reset();
await tab.click("#none");
say(await held());
await tab.selectOption("select", "c");
await tab.check("[type=radio][value=c]");
await tab.click("#more");
say(await held());`,
    report: [FIRST, FIRST, "0", TYPED, TYPED, "input,three;textarea,three;select,c;one,c", TYPED, EMPTY, EMPTY, "input,;textarea,;select,c;one,c"],
    link: "same document",
  },
  "next-js": {
    steps: `
say(await tab.evaluate(() => {
  const [own, box] = ["figure img", "figure > div"].map((name) => document.querySelector(name).getBoundingClientRect());
  return ["x", "y", "width", "height"].every((side) => Math.abs(own[side] - box[side]) <= 1) ? "filled" : "not filled";
}));
await early(async () => {
  await tab.selectOption("[name=select]", "a");
  await tab.uncheck("[name=checkbox]");
  await tab.check("[name=one][value=a]");
});
let times = 0;
const send = async (text) => {
  await tab.fill("[name=text]", text);
  await tab.click("#send");
  await tab.waitForSelector('[data-times="' + ++times + '"]');
  say(await held());
};
await send("bad");
await tab.selectOption("[name=select]", "c");
await tab.check("[name=checkbox]");
await tab.check("[name=one][value=c]");
await send("bad");
await send("worse");
await send("good");
await tab.selectOption("[name=select]", "c");
await tab.check("[name=one][value=c]");
await tab.click("#more");
say(await held());
await tab.click("#fewer");
say((await tab.locator("[name=select] option").allTextContents()).join());
await tab.focus("[name=kept]");
await tab.selectOption("[name=kept]", "c");
say(await tab.evaluate(() => document.activeElement.name + " " + document.activeElement.value));
// A link to another language, although this page has the same layout.
await tab.evaluate(() => (window.stays = true));
await tab.click("#language");
await tab.waitForSelector("h1:text-is('b')");
say(await tab.evaluate(() => (window.stays ? "same document" : "loaded anew")));
await tab.goto(origin + "/trial/a/");
await tab.waitForSelector("[data-ready]");
await early(() => tab.fill("[name=textarea]", "own"), "/trial/first/");
await tab.goto(origin + "/trial/first/");
await tab.waitForSelector("[data-ready]");
await tab.click(".more");
const both = () => tab.evaluate(() => [...document.forms].map((form) => [...new FormData(form)].map(([, value]) => value.replaceAll(/\\r?\\n/g, "/")).join()).join(";"));
say(await both());
await tab.click(".next >> nth=0");
say(await both());
for (const name of ["input", "textarea"]) for (const place of [0, 1]) await tab.fill("[name=" + name + "] >> nth=" + place, "own");
await tab.uncheck("[name=several][value=c] >> nth=1");
await tab.click(".next >> nth=0");
say(await both());
say(await tab.evaluate(() => document.body.dataset.refs));
await early(async () => {
  for (const name of ["textarea", "empty"]) await tab.fill("[name=" + name + "]", "own");
  await tab.check("[name=one][value=b]");
}, "/trial/again/");
await tab.fill("[name=textarea]", "own and more");
await tab.click("form button");
await tab.waitForSelector('[data-ready="again"]');
say(await held());`,
    report: [
      ...["filled", "0", "text,;area,;select,a;one,a", "text,bad;area,bad;select,a;one,a", "text,bad;area,bad;select,c;checkbox,yes;one,c", "text,worse;area,worse;select,c;checkbox,yes;one,c"],
      ...["text,;area,;select,a", "text,;area,;select,c;one,c", "C", "kept c", "loaded anew"],
      "0", "input,text 1;textarea,own;select,a;checkbox,yes;several,a;several,c",
      "text 1,/text/1,a,yes,a,c;text 1,/text/1,a,yes,a,c", "text 2,/text/2,a,b,c;text 2,/text/2,a,b,c", "own,own,a,yes,a,c;own,own,a,yes,b", "++++++++++", "0", "textarea,own;empty,;one,b", "textarea,own and more;empty,;one,b",
    ],
    link: "same document",
  },
};
const tryPages = (steps: string): string => `
import { checkLinks } from "./harness/links.ts";
import { launch } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
import { placesOf } from "./src/structure/addresses.ts";
import { structure } from "./src/structure/pages.ts";
const report = [];
const say = (line) => report.push(line);
/** By its name, as a visitor knows it: what element holds the label in the link is the affair of the component. */
const linkIn = (page, name) => page.locator("#trial nav").getByRole("link", { name, exact: true });
try {
  const site = await startSite();
  const { origin } = site;
  // Without scripts the page shows the texts of its header, its labels and its heading, the menu opens, and its links lead on.
  const plain = await (await launch()).newPage({ viewport: { width: 360, height: 900 }, javaScriptEnabled: false });
  const texts = () => plain.evaluate(() =>
    [...document.querySelectorAll("#trial :is(a, summary), form label, h1")]
      .filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((element) => element.textContent).join());
  // First the start page of the project, or the page that it leads to.
  await plain.goto(origin + "/");
  await plain.waitForSelector("h1", { state: "attached" });
  say(await plain.evaluate(() => (document.querySelector("h1").checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? "start page" : "start page without its heading")));
  await plain.goto(origin + "/own-file/");
  say(await plain.title() + " in " + (await plain.locator("header").count()) + " frame");
  // Each page of the plan at its address, or that it is closed where it is not for everybody, also with every letter of it encoded, and an address without a page that Next.js would take
  // for the start page. Of a page with a file of its own Next.js itself answers such letters with the status 500.
  const answer = async (path) => {
    const response = await fetch(origin + path);
    return response.status + " " + /<title>([^<]*)/.exec(await response.text())?.[1];
  };
  const wrong = [];
  for (const { address, page } of placesOf(structure)) {
    const [plain, encoded] = [await answer(address), await answer(address.replace(/[a-z0-9]/g, (letter) => "%" + letter.charCodeAt(0).toString(16)))];
    if (!plain.startsWith(page.access === "public" ? "200 " : "403 ") || encoded !== plain) wrong.push(address + " is answered with " + plain + ", and encoded with " + encoded);
  }
  say(wrong.join() || "every page at its address");
  const [nothing, index, encoded, files] = [await answer("/no-such-page/"), await answer("/index/"), await answer("/%69ndex/"), await answer("/_next/no-such-page/")];
  say(nothing.startsWith("404 ") && index === nothing && encoded === nothing && files.startsWith("404 ") ? "no page at /index/" : "/index/ is answered with " + index + ", with an encoded letter with " + encoded + ", and /_next/no-such-page/ with " + files);
  await plain.goto(origin + "/trial/a/");
  say(await texts());
  await plain.click("#trial summary");
  say(await texts());
  await linkIn(plain, "B").click();
  await plain.waitForURL(origin + "/trial/b/");
  say(await texts());
  say((await plain.textContent("h2")).includes("\\u00ad") ? "soft hyphen" : "no soft hyphen");
  const tab = await (await launch()).newPage({ viewport: { width: 360, height: 900 } });
  tab.on("pageerror", (error) => say(String(error)));
  const held = () => tab.evaluate(() => [...new FormData(document.forms[0])].join(";").replaceAll("\\n", "\\\\n"));
  /** Loads the page, and the visitor does something before its code arrives. */
  const early = async (act, page = "/trial/a/") => {
    const { promise: done, resolve: goOn } = Promise.withResolvers();
    await tab.route(/\\.js$/, async (route) => { await done; await route.continue(); });
    await tab.goto(origin + page, { waitUntil: "commit" });
    await tab.waitForSelector("form button >> nth=-1");
    await act();
    say(String(await tab.locator("[data-ready]").count()));
    goOn();
    await tab.waitForSelector("[data-ready]");
    say(await held());
  };
  await tab.goto(origin + "/trial/a/");
  await tab.waitForSelector("[data-ready]");
  const menu = () => tab.evaluate(() => (document.querySelector("#trial details").open ? "open" : "closed"));
  await tab.click("#trial summary");
  say(await menu());
  await linkIn(tab, "A").click();
  say(await menu());
  ${steps}
  say((await tab.locator("#trial nav li").allTextContents()).join());
  await tab.evaluate(() => (window.stays = true));
  await tab.click("#trial summary");
  await linkIn(tab, "B").click();
  await tab.waitForSelector("h1:text-is('b')");
  say(await tab.evaluate(() => (window.stays ? "same document" : "loaded anew")));
  say(await menu());
  say((await checkLinks(site)).problems.map(({ to, problem }) => to + " " + problem).join());
} catch (error) {
  say(String(error));
}
console.log(JSON.stringify(report));
process.exit();`;
/** The start page, the page with a file of its own, the addresses of the site, then the name of the site, the button of the menu and its entries, and the fields; the link past the menu is there for a screen reader. */
const WITHOUT_SCRIPTS = ["start page", "Prices in 1 frame", "every page at its address", "no page at /index/", "S,N,M,L,L,L,L,A,B,B,C", "S,N,M,A,B,C,L,L,L,L,A,B,B,C", "S,N,M,b", "soft hyphen"];

/** Names pages with a folder of their own to the proxy of a Next.js server, as its README says; without that they get the status 404. */
function allowPages(project: string, pages: readonly string[]): void {
  const file = join(project, "src/proxy.ts");
  if (!existsSync(file)) return;
  const parts = readFileSync(file, "utf8").split("otherPages: readonly string[] = [");
  if (parts.length !== 2) throw new Error("src/proxy.ts has no list of other pages");
  writeFileSync(file, parts.join(`otherPages: readonly string[] = [${pages.map((page) => `${JSON.stringify(page)}, `).join("")}`));
}

/** What a browser makes of the components, without scripts and with the code of the framework. */
function checkInBrowser(project: string, framework: string): string[] {
  const trial = TRIALS[framework];
  if (trial === undefined) return [`example-projects.ts knows no trial in a browser for ${framework}`];
  const readme = readFileSync(join(project, "README.md"), "utf8");
  const example = /`(title=[^`]+)`/.exec(readme)?.[1];
  if (example === undefined) return ["the README has no example of a soft hyphen for a component"];
  /** What the README says of a page with a file of its own, by the place that it has in the trial. */
  const advice: Record<string, string | undefined> = {
    README_FRAME: /frameOf\([^)]+\)/.exec(readme)?.[0],
    README_METADATA: /export const metadata = \{[^}]+\};/.exec(readme)?.[0],
    README_TITLE: /<title>[^<`]+<\/title>/.exec(readme)?.[0],
  };
  for (const [file, content] of Object.entries(TRIAL_PAGES[framework] ?? {})) {
    mkdirSync(dirname(join(project, file)), { recursive: true });
    const lacking = Object.keys(advice).filter((place) => content.includes(place) && advice[place] === undefined);
    if (lacking.length > 0) return [`the README does not say how a page with a file of its own is made: ${lacking.join(", ")}`];
    const page = content.replace('title="T"', () => example).replace(/README_[A-Z]+/g, (place) => advice[place] ?? place);
    writeFileSync(join(project, file), page);
    if (page === content) continue;
    const linted = run(process.execPath, ["node_modules/eslint/bin/eslint.js", "--max-warnings", "0", file], project);
    if (linted.status !== 0) return [`the linter refuses the example of the README, ${example}:\n${lastLines(linted.output)}`];
  }
  allowPages(project, ["/own-file/", "/trial/a/", "/trial/b/", "/trial/first/", "/trial/again/"]);
  const built = run("npm", ["run", "build"], project);
  if (built.status !== 0) return [`the pages for the browser cannot be built:\n${lastLines(built.output)}`];
  const { stdout, output } = run(process.execPath, ["--input-type=module", "--eval", tryPages(trial.steps)], project);
  const expected = JSON.stringify([...WITHOUT_SCRIPTS, "open", "closed", ...trial.report, "A,B,C", trial.link, "closed", ""]);
  return stdout.trim().split("\n").at(-1) === expected ? [] : [`the browser did not report exactly this:\n${expected}\nbut:\n${lastLines(output)}`];
}

/**
 * What no component takes: a class, a style, the names of the browser for a first value, which the components have under names of
 * their own, a picture that neither has a text nor says that it is decoration, a group of checkboxes that has to be answered, and a file
 * that the page chooses. A file for each framework, with one mistake for
 * the types in a line.
 */
const MISUSES: Record<string, { file: string; start: string; lines: Record<string, string>; end: string }> = {
  astro: {
    file: "src/Wrong.astro",
    start: `---
import Button from "./components/Button.astro";
import Checkbox from "./components/Checkbox.astro";
import Choices from "./components/Choices.astro";
import Figure from "./components/Figure.astro";
import FileField from "./components/FileField.astro";
import Input from "./components/Input.astro";
---
`,
    lines: {
      class: '<Button class="x">T</Button>',
      "class:list": '<Button class:list={["x"]}>T</Button>',
      style: '<Button style="color: red">T</Button>',
      defaultValue: '<Input name="input" label="L" defaultValue="x" />',
      defaultChecked: '<Checkbox name="checkbox" defaultChecked>L</Checkbox>',
      image: '<Figure image={{ src: "/a.jpg", width: 4, height: 3 }} />',
      Choices: '<Choices name="choices" label="L" options={[]} multiple required />',
      value: '<FileField name="file" label="L" limits="M" value="x" />',
    },
    end: "",
  },
  "next-js": {
    file: "src/wrong.tsx",
    start: `import { Button } from "./components/button.tsx";
import { Checkbox } from "./components/checkbox.tsx";
import { Choices } from "./components/choices.tsx";
import { Figure } from "./components/figure.tsx";
import { FileField } from "./components/file-field.tsx";
import { Input } from "./components/input.tsx";
export const wrong = [
`,
    lines: {
      className: '<Button key="1" className="x">T</Button>,',
      style: '<Button key="2" style={{ color: "red" }}>T</Button>,',
      defaultValue: '<Input key="3" name="input" label="L" defaultValue="x" />,',
      defaultChecked: '<Checkbox key="4" name="checkbox" defaultChecked>L</Checkbox>,',
      image: '<Figure key="5" image={{ src: "/a.jpg", width: 4, height: 3 }} />,',
      Choices: '<Choices key="6" name="choices" label="L" options={[]} multiple required />,',
      value: '<FileField key="7" name="file" label="L" limits="M" value="x" />,',
    },
    end: "];\n",
  },
  sveltekit: {
    file: "src/Wrong.svelte",
    start: `<script lang="ts">
  import Button from "#lib/components/Button.svelte";
  import Checkbox from "#lib/components/Checkbox.svelte";
  import Choices from "#lib/components/Choices.svelte";
  import Figure from "#lib/components/Figure.svelte";
  import FileField from "#lib/components/FileField.svelte";
  import Input from "#lib/components/Input.svelte";
</script>
`,
    lines: {
      class: '<Button class="x">T</Button>',
      style: '<Button style="color: red">T</Button>',
      defaultValue: '<Input name="input" label="L" defaultValue="x" />',
      defaultChecked: '<Checkbox name="checkbox" defaultChecked>L</Checkbox>',
      image: '<Figure image={{ src: "/a.jpg", width: 4, height: 3 }} />',
      required: '<Choices name="choices" label="L" options={[]} multiple required />',
      value: '<FileField name="file" label="L" limits="M" value="x" />',
    },
    end: "",
  },
};

/** Whether the types of a project refuse exactly what no component takes. Leaves the project as it was. */
function checkTypes(project: string, framework: string): string[] {
  const misuse = MISUSES[framework];
  if (misuse === undefined) return [`example-projects.ts knows no misuse of the components of ${framework}`];
  const { file, start, lines, end } = misuse;
  writeFileSync(join(project, file), `${start}${Object.values(lines).join("\n")}\n${end}`);
  const output = stripVTControlCharacters(run("npm", ["run", "types"], project).output);
  rmSync(join(project, file));
  // Each error begins with its place, as "src/wrong.tsx(5,17)", "/whole/path/src/Wrong.svelte:5:9" or "src/Wrong.svelte" 5:9.
  const places = [...output.matchAll(/(?<!\S)(\S+\.\w+)(?:[(:]|" )(\d+)[,:](\d+)/g)].map(([, path = "", line, column]) => `${path.endsWith(file) ? file : path}:${line}:${column}`);
  const first = start.split("\n").length;
  const expected = Object.entries(lines).map(([name, line], index) => `${file}:${first + index}:${line.indexOf(name) + 1}`);
  return places.sort().join() === expected.sort().join() ? [] : [`the types did not refuse exactly ${Object.keys(lines).join(", ")} (${expected.join(", ")}):\n${lastLines(output)}`];
}

/**
 * Clones the project, removes it, and does in the clone what its README says. A filled .env lies there, whose value no command
 * may print or write.
 */
function checkClone(project: string, clone: string, variant: string): string[] {
  const steps: [string, string[], string][] = [
    ["git", ["clone", "--quiet", project, clone], base],
    ["npm", ["run", "setup"], clone],
    ["npm", ["ci"], clone],
    ["npm", ["run", "verify"], clone],
  ];
  for (const [program, args, cwd] of steps) {
    const { status, output } = run(program, args, cwd);
    if (output.includes(SECRET)) return [`in a clone, ${program} ${args.join(" ")} printed a value of .env`];
    if (status !== 0) return [`in a clone, ${program} ${args.join(" ")} ended with ${status}:\n${lastLines(output)}`];
    if (program === "git") {
      rmSync(project, { recursive: true });
      writeFileSync(join(clone, ".env"), `CONTENT_TOKEN=${SECRET}\n`);
    }
  }
  // The logs of the harness and what the build has written. The cache of Vitest, which Git ignores, holds the variables of Astro.
  const holding = run("grep", ["-rlF", SECRET, "."], clone).output.trim().split("\n").filter((file) => !file.startsWith("./node_modules/"));
  if (holding.join() !== "./.env") return [`in a clone, a value of .env stands in:\n${holding.join("\n")}`];
  const measured = run(process.execPath, ["--input-type=module", "--eval", MEASURE], clone);
  const reported = [...TOO_WIDE, ...UNSEEN_BLOCKS, "/.catalogue/ar: asks another server for https://other.invalid/a.png"].join();
  if (measured.stdout.trim() !== reported) return [`the responsive check did not report exactly the pages that are too wide, the blocks that nobody sees and the one server that is not the site's own:\n${lastLines(measured.output)}`];
  const [framework = "", runtime = ""] = variant.split(" ");
  const wrong = checkCatalogue(clone, framework);
  if (wrong.length > 0) return wrong.map((problem) => `in a clone, ${problem}`);
  // Of each framework once: the runtime changes nothing in that test.
  const large = variant.endsWith(" static") ? checkLargeSite(clone, framework) : [];
  const misbehaving = [...large, ...checkPlantedPages(clone, framework, runtime), ...checkClosedSite(clone, framework, runtime), ...checkTypes(clone, framework), ...checkInBrowser(clone, framework), ...checkHeader(clone, framework, runtime, run)];
  if (misbehaving.length > 0) return misbehaving.map((problem) => `in a clone, ${problem}`);
  if (variant === "astro static") {
    mkdirSync(join(clone, "dist/client"));
    const started = run(process.execPath, ["--input-type=module", "--eval", PAGES], clone);
    if (started.stdout.trim() !== "true") return [`a folder dist/client hides the pages from the checks:\n${lastLines(started.output)}`];
  }
  return tryDesign(clone, framework).map((problem) => `in a clone, ${problem}`);
}

/** Plants the mistakes of tests/planted/ in the clone, which has passed the check without them. Last: they stay in it. */
function tryDesign(clone: string, framework: string): string[] {
  plant(clone, framework);
  allowPages(clone, ["/planted/"]);
  const built = run("npm", ["run", "build"], clone);
  if (built.status !== 0) return [`the planted project cannot be built:\n${lastLines(built.output)}`];
  // The build has the planted looks of the components; the catalogue gets them from the test that writes it.
  const written = run(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/components.test.ts"], clone);
  if (written.status !== 0) return [`the catalogue of the planted project cannot be written:\n${lastLines(written.output)}`];
  const { status, stdout, output } = run(process.execPath, ["--input-type=module", "--eval", RUN_DESIGN], clone);
  if (status !== 0) return [`the check of the design ended with ${status} on the planted project:\n${lastLines(output)}`];
  // Next.js prints a line of its own before it.
  const wrong = misreported(JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as string[]);
  return wrong.length === 0 ? [] : [`the check of the design did not report exactly the planted mistakes:\n${wrong.join("\n")}`];
}

const files = readdirSync(EXAMPLES);
const briefs = exampleBriefs().map(({ name, brief }) => {
  const file = files.find((one) => one.replace(/\.\w+$/, "") === name);
  if (file !== undefined) return { name, path: join(EXAMPLES, file) };
  const path = join(base, `${name}.json`);
  writeFileSync(path, JSON.stringify(brief));
  return { name, path };
});
const planned = briefs.map(({ name, path }) => {
  const planPath = join(base, `${name}.plan.json`);
  const { status, output } = run(process.execPath, [CLI, "plan", path, "--format", "json", "--out", planPath], base);
  if (status !== EXIT_OK && status !== EXIT_BLOCKED) throw new Error(`${name} cannot be planned:\n${output}`);
  const plan = JSON.parse(readFileSync(planPath, "utf8")) as ProjectPlan;
  // Said in every part: such a brief would otherwise be in none.
  if (!frameworks.includes(plan.stack.frameworkId ?? "")) throw new Error(`${name} has the framework "${plan.stack.frameworkId}", for which there is no scaffold`);
  return { name, planPath, plan };
});

const projects = join(base, "projects");
mkdirSync(projects);
const cloned = new Set<string>();
const rows: Row[] = [];
for (const { name, planPath, plan } of planned) {
  const { frameworkId: framework, runtime } = plan.stack;
  if (!isChosen(plan, options)) continue;
  const start = performance.now();
  console.log(`${name} (${framework}, ${runtime}, ${plan.readiness}) ...`);
  const row: Row = { brief: name, readiness: plan.readiness, framework, frameworkVersion: null, runtime, status: null, checks: {}, clone: null, durationMs: 0, problems: [] };
  rows.push(row);

  const { status: exitCode, stdout, output } = run(process.execPath, [CLI, "generate", planPath, "--format", "json", "--projects-root", projects], base, process.env);
  const project = join(projects, plan.project.slug);
  const blocked = plan.readiness === "blocked";
  const result = stdout === "" ? undefined : GenerationResultSchema.parse(JSON.parse(stdout));
  if (exitCode !== (blocked ? EXIT_BLOCKED : EXIT_OK)) {
    const details = result?.checks.filter(({ status }) => status !== "passed").flatMap((check) => [`${check.id} ${check.status}`, ...check.details]);
    row.problems.push(`nexora generate ended with ${exitCode}:\n${result === undefined ? lastLines(output) : [result.problem?.message, ...(details ?? [])].join("\n")}`);
  }
  if (existsSync(project) === blocked) row.problems.push(blocked ? "a blocked plan has made a folder" : "there is no project");
  if (result === undefined) row.problems.push("nexora generate printed no result");
  else {
    row.status = result.status;
    row.frameworkVersion = result.stack?.frameworkVersion ?? null;
    row.checks = Object.fromEntries(result.checks.map(({ id, status, durationMs }) => [id, status === "passed" ? durationMs : status]));
    // Its protection is not built and nobody can open it, so nobody may take such a site for a finished one.
    if (result.status === "generated" && plan.profile.access !== "public") row.problems.push("a site with pages that are not for everybody is called generated, without a warning");
    if (result.warnings.length > 0) console.log(result.warnings.map((warning) => `  warning: ${warning}`).join("\n"));
    if (row.problems.length === 0 && !blocked) {
      row.problems.push(...checkProject(project, result));
      const variant = `${framework} ${runtime}`;
      if (!cloned.has(variant)) {
        cloned.add(variant);
        const from = performance.now();
        row.problems.push(...checkClone(project, join(base, "clone"), variant));
        row.clone = Math.round(performance.now() - from);
      }
    }
  }
  for (const folder of [project, join(base, "clone")]) rmSync(folder, { recursive: true, force: true });
  row.durationMs = Math.round(performance.now() - start);
  console.log(row.problems.length === 0 ? `  good after ${(row.durationMs / 1000).toFixed(1)} s` : row.problems.map((problem) => `  ✖ ${problem}`).join("\n"));
}

const uncovered = VARIANTS.filter((variant) => isIn(variant, options))
  .map(({ framework, runtime }) => `${framework} ${runtime}`)
  .filter((variant) => !rows.some(({ framework, runtime, readiness }) => readiness !== "blocked" && `${framework} ${runtime}` === variant));

const seconds = (value: number | string | null | undefined): string => (typeof value === "number" ? (value / 1000).toFixed(1) : (value ?? "—"));
const table = [
  `Node.js ${process.version}, times in seconds`,
  "",
  `| Brief | Framework | Runtime | Result | ${PROJECT_CHECKS.join(" | ")} | clone | Total |`,
  `| ${Array.from({ length: PROJECT_CHECKS.length + 6 }, () => "---").join(" | ")} |`,
  ...rows.map((row) =>
    `| ${[row.brief, [row.framework, row.frameworkVersion].filter(Boolean).join(" "), row.runtime, row.problems.length === 0 ? row.status : `**not good** (${row.status})`, ...PROJECT_CHECKS.map((id) => seconds(row.checks[id])), seconds(row.clone), seconds(row.durationMs)].join(" | ")} |`,
  ),
  ...uncovered.map((variant) => `\nNo brief makes a project of the variant ${variant}.`),
  "",
].join("\n");
console.log(`\n${table}`);
if (options.out !== undefined) writeFileSync(options.out, `${JSON.stringify(rows, null, 2)}\n`);
if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], table);
if (uncovered.length > 0 || rows.some(({ problems }) => problems.length > 0)) process.exitCode = 1;
