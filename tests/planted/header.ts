/**
 * Tries the header of a generated project in a browser with everything that it can hold: a long name or a logo, as many entries as
 * a navigation has, languages, and an action. The pages of a project show only a part of that, and the catalogue is not used.
 * With the same build it tries the way up to the start page (trail.ts).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { trailSite, TRY_TRAIL } from "./trail.js";

/** Runs a program in a folder. "output" is everything that it has printed, "stdout" what it has printed there. */
type Run = (program: string, args: readonly string[], cwd: string) => { status: number | null; stdout: string; output: string };

/** The headers that are tried, each on a page of its own below /header-trial/. "part" and "list" are places on that page. */
const HEADERS = `import type { HeaderProps } from "./design/props.ts";

const items = ["Products", "Services", "References", "Certificates", "Careers", "Partner programme", "Contact"].map((label) => ({ href: "#part", label }));
const languages = ([["pl", "polski"], ["en", "English"], ["uk", "українська"]] as const).map(([lang, label]) => ({ href: "#part", hreflang: lang, lang, label, current: lang === "en" }));
const navigation = { label: "Main navigation", menu: "Menu", skip: "Skip to content", items };
/** The words are English, the entries Arabic. */
const foreign = { lang: "en", dir: "ltr" as const };

export const HEADERS = {
  everything: {
    name: "The Benevolent Association of Friends of the Old Harbour and Its Lighthouses",
    home: "/header-trial/everything/",
    navigation: { ...navigation, items: [{ href: "#part", label: "About us", current: "page" as const }, ...items.slice(1)] },
    languages: { label: "Languages", items: languages },
    action: { href: "#part", label: "Request a quote for the whole association" },
  },
  "right-to-left": {
    ...{ name: "مخبز المرفأ", home: "/header-trial/right-to-left/", logo: { src: "/favicon.svg", width: 32, height: 32 } },
    navigation: { ...navigation, ...foreign, items: ["خدماتنا", "الأسعار", "من نحن", "اتصل بنا"].map((label, index) => ({ href: "#part", label, lang: "ar", dir: "rtl" as const, ...(index === 1 ? { current: "true" as const } : {}) })) },
    languages: { label: "Languages", ...foreign, items: [{ href: "#list", label: "Languages" }] },
    action: { href: "#part", label: "احجز طاولة" },
  },
  "without-menu": {
    ...{ name: "Rechtsanwaltskammergesellschaft", home: "/header-trial/without-menu/" },
    languages: { label: "Languages", items: languages },
    action: { href: "#part", label: "Get started" },
  },
  "name-alone": { name: "Harbour Bakery", home: "/header-trial/name-alone/" },
} satisfies Record<string, HeaderProps>;
`;
const NAMES = ["everything", "right-to-left", "without-menu", "name-alone"];
const directionOf = (name: string): string => (name === "right-to-left" ? 'lang="ar" dir="rtl"' : 'lang="en" dir="ltr"');

/** What stands below each header: the places that its links lead to, and a link, so that the keyboard has a way out of the header. */
const PLACES = '<h1>Trial</h1><p id="part">Part</p><p id="list">List</p><a href="#list">After the header</a>';

/** The files of one page. Each marks itself once its code in the browser has taken over. In SvelteKit the header of the site stands above the trial. */
const PAGES: Record<string, (name: string) => Record<string, string>> = {
  astro: (name) => ({
    [`src/pages/header-trial/${name}.astro`]: `---
import Header from "../../components/Header.astro";
import "../../design/design.css";
import { HEADERS } from "../../header-trial.ts";
---

<!doctype html>
<html ${directionOf(name)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <title>T</title>
  </head>
  <body>
    <div id="trial"><Header {...HEADERS["${name}"]} /></div>
    <main id="main">${PLACES}</main>
    <script>
      // After the code of the header, which stands above it.
      document.body.dataset.ready = "true";
    </script>
  </body>
</html>
`,
  }),
  "next-js": (name) => ({
    [`src/app/header-trial/${name}/layout.tsx`]: `import type { ReactNode } from "react";
import "../../../design/design.css";

export default function Layout({ children }: { children: ReactNode }) {
  return <html ${directionOf(name)}><body>{children}</body></html>;
}
`,
    [`src/app/header-trial/${name}/page.tsx`]: `"use client";
import { useEffect } from "react";
import { Header } from "../../../components/header.tsx";
import { HEADERS } from "../../../header-trial.ts";

export default function Page() {
  useEffect(() => void (document.body.dataset.ready = "true"), []);
  return <><div id="trial"><Header {...HEADERS["${name}"]} /></div><main id="main">${PLACES}</main></>;
}
`,
  }),
  sveltekit: (name) => ({
    [`src/routes/header-trial/${name}/+page.svelte`]: `<script lang="ts">
  import { onMount } from "svelte";
  import Header from "#lib/components/Header.svelte";
  import { HEADERS } from "../../../header-trial.ts";
  onMount(() => void (document.body.dataset.ready = "true"));
</script>

<div id="trial" ${directionOf(name)}><Header {...HEADERS["${name}"]} /></div>
${PLACES}
`,
  }),
};

/**
 * Code for \`node --input-type=module --eval\` in the folder of the built project: its last line is the list of what is wrong, as JSON.
 * The keyboard goes through each header, at five widths, with the menu closed and open. What it reaches has to be exactly what the
 * header holds there, in this order: name, menu, entries, languages, action; and all of it has to stand on the screen.
 */
const TRY = `
import { launch } from "./harness/responsive.ts";
import { startSite } from "./harness/site.ts";
import { HEADERS } from "./src/header-trial.ts";
const problems = new Set();
try {
  const { origin } = await startSite();
  const browser = await launch();
  /** The texts of the links and the button that the key Tab reaches, and with "!" each that a visitor does not see whole. */
  const walk = async (tab) => {
    const texts = [];
    await tab.locator("#trial a").first().focus();
    for (;;) {
      const text = await tab.evaluate(() => {
        const element = document.activeElement;
        if (!element?.closest("#trial")) return null;
        const { left, right, width, height } = element.getBoundingClientRect();
        const isSeen = element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && width > 1 && height > 1;
        const isWhole = left >= -1 && right <= innerWidth + 1 && [element, ...element.querySelectorAll("bdi, img")].every((part) => {
          const box = part.getBoundingClientRect();
          const [wide, high] = [Math.max(part.clientWidth, box.width), Math.max(part.clientHeight, box.height)];
          return box.left >= left - 1 && box.right <= right + 1 && part.scrollWidth <= wide + 1 && part.scrollHeight <= high + 1;
        });
        return (isSeen && isWhole ? "" : "!") + (element.textContent.trim() || element.querySelector("img")?.alt);
      });
      if (text === null || texts.length > 50) return texts.join(", ");
      texts.push(text);
      await tab.keyboard.press("Tab");
    }
  };
  for (const javaScriptEnabled of [false, true]) {
    for (const width of [320, 360, 768, 1024, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled });
      const tab = await context.newPage();
      tab.on("pageerror", (error) => problems.add(String(error)));
      for (const [name, { name: site, navigation, languages, action }] of Object.entries(HEADERS)) {
        const say = (problem) => problems.add("header " + name + " at " + width + " px " + (javaScriptEnabled ? "with" : "without") + " scripts: " + problem);
        const compare = async (state, expected) => {
          const found = await walk(tab);
          if (found !== expected.join(", ")) say(state + " the keyboard finds " + found + ", and not " + expected.join(", "));
          const excess = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (excess > 0) say(state + " the page is " + excess + " px too wide");
        };
        await tab.goto(origin + "/header-trial/" + name + "/");
        if (javaScriptEnabled) await tab.waitForSelector("[data-ready]");
        const start = [...(navigation ? [navigation.skip] : []), site];
        const inside = [...(navigation?.items ?? []), ...(languages?.items ?? [])].map(({ label }) => label);
        const end = action ? [action.label] : [];
        const hasMenu = navigation !== undefined && width < 768;
        await compare("closed,", hasMenu ? [...start, navigation.menu, ...end] : [...start, ...inside, ...end]);
        if (!hasMenu) continue;
        const menu = tab.locator("#trial details");
        const isOpen = () => menu.evaluate((element) => element.open);
        const toggle = () => tab.locator("#trial summary").press("Enter");
        await toggle();
        await compare("open,", [...start, navigation.menu, ...inside, ...end]);
        if (!javaScriptEnabled) continue;
        // The way to the content, one of the entries, one of the languages, the action, and the name. All but the name lead to a part of
        // this page, so nothing is loaded anew. The name leads to the page itself, which Astro loads again, so it is the last one.
        for (const label of [navigation.skip, navigation.items.at(-1).label, languages.items[0].label, action.label, site]) {
          if (!(await isOpen())) await toggle();
          const links = tab.locator("#trial a");
          const link = label === site ? links.nth(1) : links.filter({ hasText: label }).last();
          // Only the keyboard finds the way to the content.
          await (label === navigation.skip ? link.press("Enter") : link.click());
          await tab.waitForFunction(() => !document.querySelector("#trial details").open, undefined, { timeout: 10_000 }).catch(() => say("the menu stays open after the link " + label));
        }
      }
      await context.close();
    }
  }
} catch (error) {
  problems.add(String(error));
}
console.log(JSON.stringify([...problems]));
process.exit();`;

/** What is wrong with the header and with the way up in a browser. Leaves the files of the project as they were; its last build is that of the trial. */
export function checkHeader(project: string, framework: string, runtime: string, run: Run): string[] {
  const pagesOf = PAGES[framework];
  if (pagesOf === undefined) return [`header.ts knows no trial of the header for ${framework}`];
  const files = Object.entries({ "src/header-trial.ts": HEADERS, ...Object.assign({}, ...NAMES.map(pagesOf)) as Record<string, string> });
  const site = Object.entries(trailSite(framework, runtime)).map(([file, content]) => ({ file: join(project, file), content, own: readFileSync(join(project, file), "utf8") }));
  // The proxy of a Next.js server answers each page that it does not know with the status 404.
  const proxy = join(project, "src/proxy.ts");
  const before = existsSync(proxy) ? readFileSync(proxy, "utf8") : undefined;
  const folders = ["src/pages", "src/app", "src/routes"].map((folder) => join(project, folder, "header-trial"));
  try {
    for (const [file, content] of files) {
      mkdirSync(dirname(join(project, file)), { recursive: true });
      writeFileSync(join(project, file), content);
    }
    for (const { file, content } of site) writeFileSync(file, content);
    // The test that each project has holds the HTML of every page to what the page is to show, here also of those below another one.
    const tested = run(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/pages.test"], project);
    if (tested.status !== 0) return [`the test of the pages does not pass on a site with pages below others:\n${tested.output.slice(-4000)}`];
    if (before !== undefined) {
      const parts = before.split("otherPages: readonly string[] = [");
      if (parts.length !== 2) return ["src/proxy.ts has no list of other pages"];
      writeFileSync(proxy, parts.join(`otherPages: readonly string[] = [${NAMES.map((name) => `"/header-trial/${name}/", `).join("")}`));
    }
    const built = run("npm", ["run", "build"], project);
    if (built.status !== 0) return [`the trial of the header cannot be built:\n${built.output.slice(-4000)}`];
    return Object.entries({ "the header": TRY, "the way up": TRY_TRAIL }).flatMap(([name, code]) => {
      const { stdout, output } = run(process.execPath, ["--input-type=module", "--eval", code], project);
      const report = stdout.trim().split("\n").at(-1) ?? "";
      return report.startsWith("[") ? (JSON.parse(report) as string[]) : [`the trial of ${name} did not end:\n${output.slice(-4000)}`];
    });
  } finally {
    if (before !== undefined) writeFileSync(proxy, before);
    for (const { file, own } of site) writeFileSync(file, own);
    for (const path of [...folders, join(project, "src/header-trial.ts")]) rmSync(path, { recursive: true, force: true });
  }
}
