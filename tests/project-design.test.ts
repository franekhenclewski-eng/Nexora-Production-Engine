/**
 * The design of a project (src/generator/design/): readable for every colour that a client can give, complete for every
 * character, and held by the test that each project brings along (templates/common/tests/design.test.ts).
 */
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { LANGUAGE_NAMES } from "../src/analysis/languages.js";
import { CHARACTERS, designNotes, paletteOf, textSizes } from "../src/generator/design/characters.js";
import { ALWAYS_READABLE, contrast, makePalette, PART_CONTRAST, shadeForTabs } from "../src/generator/design/palette.js";
import type { Palette } from "../src/generator/design/palette.js";
import { BRAND_FILE, brandCss, faviconSvg } from "../src/generator/render.js";
import { DESIGN_CHARACTERS } from "../src/types.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-design-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const HEX = /^#[0-9a-f]{6}$/;
/** Every 17th step of each channel, with 0 and 255: 4096 colours. PALETTE_STEP=5 tries 140 608. */
const STEP = Number(process.env["PALETTE_STEP"] ?? 17);
/** The fine grid is run by hand and takes its time. */
const GRID_RUN = { timeout: STEP < 17 ? 120_000 : 5_000 };
const steps = Array.from({ length: Math.floor(255 / STEP) + 1 }, (_, index) => (index * STEP).toString(16).padStart(2, "0"));
const GRID = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));

const unreadable = (palette: Palette): string[] =>
  ALWAYS_READABLE.filter(([front, ground, least]) => !(contrast(palette[front], palette[ground]) >= least)).map(([front, ground]) => `${front} on ${ground}`);

describe("the palette", () => {
  it.each([
    ["#000000", "#ffffff", 21],
    ["#ffffff", "#ffffff", 1],
    ["#767676", "#ffffff", 4.54],
    ["#ff0000", "#ffffff", 4],
  ])("measures the contrast of %s and %s as %d", (a, b, expected) => {
    expect(contrast(a, b)).toBeCloseTo(expected, 2);
    expect(contrast(b, a)).toBe(contrast(a, b));
  });

  // Every colour with the tint of every character, as a brief can combine them, and with none. A test for each tint.
  it.each([0, ...new Set(Object.values(CHARACTERS).map(({ tint }) => tint))])("is readable for every colour with a tint of %d, keeps it for areas, and darkens its edge only where it must", GRID_RUN, (tint) => {
    const wrong = GRID.flatMap((primary) => {
      const palette = makePalette({ primary, tint });
      const problems = unreadable(palette);
      if (palette.primary !== primary) problems.push("the colour is changed");
      if (contrast(palette["primary-hover"], primary) < 1.15) problems.push("the pointer shows nothing");
      if (contrast(primary, palette["surface-muted"]) >= PART_CONTRAST && palette["primary-edge"] !== primary) problems.push("the edge is darkened for nothing");
      if (Object.values(palette).some((color) => !HEX.test(color))) problems.push("not a colour");
      return problems.length > 0 ? [`${primary} (${tint}): ${problems.join(", ")}`] : [];
    });
    expect(wrong).toEqual([]);
  });
});

describe("the shade for the tabs of a browser", () => {
  /** Chrome and Firefox: the tab in front and one behind it, in a light and in a dark window. */
  const TABS = ["#ffffff", "#dee1e6", "#f0f0f4", "#35363a", "#202124", "#42414d", "#1c1b22"];

  it("is seen on each of them, for every colour, as well as one colour can", GRID_RUN, () => {
    // What a grey reaches that has the same contrast on the darkest light tab and on the lightest dark one.
    const best = Math.sqrt(contrast("#dee1e6", "#42414d"));
    expect(best).toBeGreaterThan(2.7);
    expect(GRID.map(shadeForTabs).filter((shade) => !TABS.every((tab) => contrast(shade, tab) > 0.97 * best))).toEqual([]);
  });

  it("keeps the hue: a red stays red, a grey stays grey", () => {
    expect(["#ff0000", "#400000", "#ffd400", "#000000", "#ffffff"].map(shadeForTabs)).toEqual(["#ff3628", "#bd7367", "#a08400", "#878787", "#878787"]);
  });
});

describe("the characters", () => {
  it.each(DESIGN_CHARACTERS)("%s is complete, and its own colours are readable", (id) => {
    const { primary, tint, headingFont, bodyFont, headingWeight, title, controlRadius, cardRadius } = CHARACTERS[id];
    expect(primary).toMatch(HEX);
    // Of more tint the grid above knows nothing.
    expect(tint).toBeGreaterThanOrEqual(0);
    expect(tint).toBeLessThanOrEqual(0.01);
    for (const font of [headingFont, bodyFont]) expect(font).toMatch(/, (?:sans-)?serif$/);
    expect([400, 700]).toContain(headingWeight);
    expect(controlRadius).toBeLessThanOrEqual(0.75);
    expect(cardRadius).toBeGreaterThanOrEqual(controlRadius);
    // Rem: the sizes rise, on a phone as on a wide screen, and stay above the running text.
    const ends = Object.values(textSizes(title)).map((size) => /^clamp\(([\d.]+)rem, .*, ([\d.]+)rem\)$/.exec(size)?.slice(1).map(Number) ?? []);
    for (const end of [0, 1]) {
      const sizes = [1, ...ends.map((values) => values[end] ?? 0)];
      expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => a - b));
    }
    expect(ends.at(-1)?.[1]).toBe(title);
    expect(unreadable(paletteOf({ character: id, primaryColor: null }))).toEqual([]);
  });

  it("are the closed list of the plan, each with a look of its own", () => {
    expect(Object.keys(CHARACTERS)).toEqual([...DESIGN_CHARACTERS]);
    expect(new Set(DESIGN_CHARACTERS.map((character) => brandCss({ character, primaryColor: "#1f5a3c" }))).size).toBe(DESIGN_CHARACTERS.length);
  });
});

describe("the catalogue of the components", async () => {
  const load = (file: string): Promise<object> => import(pathToFileURL(join(ROOT, "templates/common", file)).href) as Promise<object>;
  type Part = string | [name: string, props?: object, children?: Part[], media?: Part[]];
  type Looks = Record<string, string>;
  const { catalogue } = (await load("tests/catalogue.ts")) as { catalogue: (locale: string) => Part[] };
  const { tableParts } = (await load("src/design/table.ts")) as {
    tableParts: (table: object) => { columns: { look: string }[]; rows: { look: string; isName: boolean }[][] };
  };
  const { table } = (await load("src/design/classes.ts")) as { table: { head: Looks; name: Looks; cell: Looks } };
  const tablesIn = (parts: readonly Part[] = []): object[] =>
    parts.flatMap((part) => (typeof part === "string" ? [] : [...(part[0] === "Table" ? [part[1] ?? {}] : []), ...tablesIn(part[2]), ...tablesIn(part[3])]));

  // Every project tests its catalogue in its own languages, so a language that fails there cannot be generated. The look of a column is
  // the only one that depends on the length of the words.
  it.each([...LANGUAGE_NAMES.map(([tag]) => tag), "zh-Hans", "zh-Hant", "yue", "ii", "th", "km", "am"])("shows every look of a table in %s", (locale) => {
    const parts = tablesIn(catalogue(locale)).map(tableParts);
    const cells = parts.flatMap(({ rows }) => rows.flat());
    const shown = (looks: string[]): string[] => [...new Set(looks)].sort();
    expect({
      head: shown(parts.flatMap(({ columns }) => columns.map(({ look }) => look))),
      name: shown(cells.filter(({ isName }) => isName).map(({ look }) => look)),
      cell: shown(cells.filter(({ isName }) => !isName).map(({ look }) => look)),
    }).toEqual({ head: Object.keys(table.head).sort(), name: Object.keys(table.name).sort(), cell: Object.keys(table.cell).sort() });
  });
});

describe("the looks of the components", async () => {
  const classes = (await import(pathToFileURL(join(ROOT, "templates/common/src/design/classes.ts")).href)) as object;
  const listed = new Set(ALWAYS_READABLE.map(([front, ground]) => `${front} on ${ground}`));
  const roles = Object.keys(makePalette({ primary: "#000000", tint: 0 }));
  /** Whatever a component stands on that has no ground of its own. A section of the look "brand" has a test of its own below. */
  const PAGE = ["surface", "surface-muted"];
  const TABLE_LINES = ["root.few", "root.many", "head.text", "head.long", "head.number", "row"].map((look) => `table.${look}`);
  /** Lines that nobody needs to see: around a disabled control (WCAG 2.2, 1.4.11, leaves it out), and for decoration. */
  const NEED_NONE = [
    ...["button.primary", "button.secondary", "field.control", "field.select", "field.file"].map((look) => `${look}: disabled:border-line`),
    ...["card.root.normal", "card.root.compact", "header.root", "header.item", "rows.root", "rows.row", ...TABLE_LINES].map((look) => `${look}: border-line`),
  ];

  const looksOf = (value: unknown, name = ""): [name: string, look: string][] =>
    typeof value === "string" ? [[name, value]] : Object.entries(value as object).flatMap(([key, inner]) => looksOf(inner, name === "" ? key : `${name}.${key}`));

  /**
   * The classes of a look that bring a colour on a ground without a listed pair, in each state by itself, such as "hover:".
   * It does not see what design.css gives a look, and a filter or a blend.
   */
  function unlisted(look: string, page = PAGE): string[] {
    const states = new Map<string, Map<string, { css: string; role: string }>>([["", new Map()]]);
    const wrong = new Set<string>();
    for (const css of look.split(" ")) {
      const [, state = "", part = "", role = ""] = new RegExp(`^(.*:)?([a-z-]+?)-(${roles.join("|")})(?:/.*)?$`).exec(css) ?? [];
      if (role === "") {
        // A value in brackets, an "important", an opacity, or a colour that is no role: nothing here can measure it.
        const own = css.slice(css.lastIndexOf(":") + 1);
        if (/[!()[\]]|^(?:bg|accent|opacity)-|-(?:transparent|current|inherit)$/.test(own)) wrong.add(`${css} is not understood`);
        continue;
      }
      const colours = states.get(state) ?? new Map<string, { css: string; role: string }>();
      if (!["bg", "text", "border", "outline", "accent"].includes(part) || css.includes("/") || colours.has(part)) wrong.add(`${css} is not understood`);
      states.set(state, colours.set(part, { css, role }));
    }
    for (const own of states.values()) {
      const { bg, text, ...edges } = Object.fromEntries([...(states.get("") ?? []), ...own]);
      if (bg && !text) wrong.add(`${bg.css} has no text`);
      const pairs = [...(text ? [{ ...text, grounds: bg ? [bg.role] : page }] : []), ...Object.values(edges).map((edge) => ({ ...edge, grounds: page }))];
      for (const { css, role, grounds } of pairs) if (grounds.some((ground) => !listed.has(`${role} on ${ground}`))) wrong.add(css);
    }
    return [...wrong];
  }

  it("use no pair of colours that the palette does not hold readable", () => {
    const found = looksOf({ ...classes }).flatMap(([name, look]) => unlisted(look).map((css) => `${name}: ${css}`));
    expect(found.sort()).toEqual(NEED_NONE.sort());
  });

  it("use on a section of the look \"brand\" no such pair either, except for the edge of what a text on its own ground makes known", () => {
    // What props.ts keeps off such a section, or puts in a card there, and what stands above every section.
    const elsewhere = /^(?:button\.primary|text\.note|field\..*|choices\..*|header\..*)$/;
    const found = looksOf({ ...classes })
      .filter(([name]) => !elsewhere.test(name))
      .flatMap(([name, look]) => unlisted(look, ["primary"]).map((css) => `${name}: ${css}`));
    // For many colours most of these edges have less than 3:1 there. WCAG 2.2, 1.4.11, asks for no edge where the text says what it is.
    const edges = [
      ...["border-field", "hover:border-ink", "disabled:border-line"].map((css) => `button.secondary: ${css}`),
      ...["card.root.normal", "card.root.compact", "rows.root", "rows.row", ...TABLE_LINES].map((look) => `${look}: border-line`),
      ...["accordion.root", "badge", ...["wide", "square", "tall", "whole"].map((shape) => `figure.missing.${shape}`)].map((look) => `${look}: border-field`),
      ...["border-field", "aria-[current]:border-primary-edge"].map((css) => `pagination.page: ${css}`),
      ...["info: border-field", "success: border-success", "error: border-danger"].map((css) => `notices.${css}`),
    ];
    expect(found.sort()).toEqual(edges.sort());
  });

  it("are dark on paper where they stand on the main colour, because a browser leaves out that ground there", () => {
    // Printed with their ground, or not at all.
    const apart = /^(?:field\.checkbox|choices\.radio|header\.skip)$/;
    const found = looksOf({ ...classes }).filter(([name, look]) => !apart.test(name) && look.includes("text-on-primary"));
    expect(found.map(([name]) => name).sort()).toEqual(["button.primary", "header.action", "pagination.page", "section.brand"]);
    // Each in the state in which it is light. The main button is light unless it is disabled, and the action of the header has its classes.
    const states: Record<string, string> = { "button.primary": "not-disabled:", "header.action": "not-disabled:", "pagination.page": "aria-[current]:", "section.brand": "" };
    for (const [name, look] of found) {
      const own = look.split(" ");
      const state = states[name] ?? "";
      expect(own, name).toEqual(expect.arrayContaining([`print:${state}bg-surface`, `print:${state}text-ink`]));
      expect(own.filter((css) => css.endsWith("text-on-primary")), name).toEqual([`${state === "not-disabled:" ? "" : state}text-on-primary`]);
    }
    expect(found.find(([name]) => name === "button.primary")?.[1].split(" ")).toContain("disabled:text-ink-muted");
  });

  // What it looks like is measured by `npm run check:projects`, in the fonts of one machine.
  it("give a figure of seven digits room on the narrowest phone with large text, in every numbering system and in every box, and let a longer one break", () => {
    const { text, grid, card } = classes as { text: Record<string, string>; grid: Record<string, string>; card: { body: Record<string, string> } };
    expect(text["figure"]?.split(" ")).toEqual(expect.arrayContaining(["max-w-full", "text-figure", "break-keep", "wrap-break-word"]));
    // Without it the figure would go by the width of the window, and not of the box that it stands in.
    expect(grid["compact"]?.split(" ")).toContain("figures-by-place");
    const [css = "", rules = ""] = ["tokens", "design"].map((name) => readFileSync(join(ROOT, `templates/common/src/design/${name}.css`), "utf8"));
    // A box that is as wide as its content would then have no width at all: it gets that of a column of the grid.
    expect(rules).toMatch(/:has\(> \.text-figure\):not\(article > \*[^{]*\{\s*container-type: inline-size;\s*contain-intrinsic-inline-size: var\(--container-column\);/);
    expect(css).toMatch(/--grid-template-columns-compact: .*max\(var\(--container-column\), /);
    const size = /--text-figure: max\(([\d.]+)rem, min\(var\(--text-xl\), 100cqi \/ ([\d.]+), \(100vw - 2 \* var\(--spacing-gutter\)\) \/ ([\d.]+)\)\);/.exec(css) ?? [];
    const [least = 0, cell = 0, phone = 0] = size.slice(1).map(Number);
    expect(cell).toBeGreaterThan(0);
    // On that phone the same holds in a box that is narrower than the page. A card is asked for its own width, so the size has to know its padding.
    expect(css).toContain(`--text-figure-wide: max(${least}rem, min(var(--text-figure), 100cqi / ${phone}));`);
    const onPhone = rules.slice(rules.lastIndexOf("@media (width < theme(--container-cells)) {"));
    expect(onPhone).toMatch(/\n {2}\.text-figure \{\s*font-size: var\(--text-figure-wide\);/);
    for (const [kind, padding, name] of [["normal", 6, "card"], ["compact", 2, "compact-card"]] as const) {
      expect(card.body[kind]?.split(" ")).toContain(`p-${padding}`);
      const place = `(100cqi - var(--spacing-${2 * padding}))`;
      for (const [look, times] of [["figure", cell], ["figure-wide", phone]] as const) expect(css).toContain(`--text-${look}-in-${name}: max(${least}rem, min(var(--text-figure), ${place} / ${times}));`);
      expect(rules).toContain(`\n  article > .p-${padding} > .text-figure {\n    font-size: var(--text-figure-in-${name});`);
      expect(onPhone).toContain(`\n  .figures-by-place article > .p-${padding} > .text-figure {\n    font-size: var(--text-figure-wide-in-${name});`);
    }

    const systems = Intl.supportedValuesOf("numberingSystem").map((system) => `en-u-nu-${system}`);
    const languages = [...LANGUAGE_NAMES.map(([tag]) => tag), "my", "ne", "ta", "km", "dz", "ccp", "nqo", "sat", "mr", "de-CH"];
    /** How many times its size a number can be wide: no digit is wider than it is high, and no mark or space between them wider than 0.4. */
    const widthOf = (locale: string): number => {
      const letters = [...new Intl.NumberFormat(locale).format(1250000)];
      const digits = letters.filter((letter) => /[\p{Nd}\p{Nl}\p{Lo}]/u.test(letter)).length;
      return (digits * 10 + (letters.length - digits) * 4) / 10;
    };
    expect([...systems, ...languages].filter((locale) => widthOf(locale) > phone)).toEqual([]);
    expect(widthOf("my")).toBeGreaterThan(7);
    // 320 px with text of 200 % are 10rem, of which the page leaves 8rem. There the figure is still as large as the running text.
    expect(8 / phone).toBeGreaterThanOrEqual(1);
    // In a card of the normal size 3rem and its edge are taken from them, and the least size of a figure must not tear it there.
    expect((8 - 3 - 1 / 16) / phone).toBeGreaterThanOrEqual(least);
    expect(least).toBeGreaterThan(0);
  });

  it.each([
    ["button.primary", ["border", "border-primary-edge"]],
    ["button.secondary", ["border", "border-field"]],
    ["field.control", ["border", "border-field"]],
    ["field.select", ["border", "border-field"]],
    ["field.checkbox", ["tick", "border", "border-field", "checked:border-primary-edge", "checked:text-on-primary", "aria-invalid:border-danger", "disabled:border-field", "disabled:bg-surface-muted", "disabled:text-ink-muted"]],
    ["field.file", ["border", "border-field", "file:border", "file:border-field"]],
    ["choices.radio", ["dot", "border", "border-field", "checked:border-primary-edge", "checked:text-on-primary", "in-aria-invalid:border-danger", "in-aria-invalid:checked:border-danger", "in-aria-invalid:disabled:border-danger", "disabled:border-field", "disabled:bg-surface-muted", "disabled:text-ink-muted"]],
    ["header.button", ["border", "border-field"]],
  ])("show the edge of a control, or its tick: %s", (name, edge) => {
    expect(new Map(looksOf({ ...classes })).get(name)?.split(" ")).toEqual(expect.arrayContaining(edge));
  });

  it.each([
    ["accent-primary", ["accent-primary"]],
    ["bg-primary text-on-primary hover:bg-surface", ["text-on-primary"]],
    ["bg-surface text-ink focus:text-line", ["focus:text-line"]],
    ["border-primary-edge aria-invalid:border-primary", ["aria-invalid:border-primary"]],
    ["bg-surface", ["bg-surface has no text"]],
    ["decoration-ink", ["decoration-ink is not understood"]],
    ["text-ink/50", ["text-ink/50 is not understood"]],
    ["accent-primary!", ["accent-primary! is not understood"]],
    ["accent-(--color-primary)", ["accent-(--color-primary) is not understood"]],
    ["hover:accent-[#f2a516]", ["hover:accent-[#f2a516] is not understood"]],
    ["text-[pink]", ["text-[pink] is not understood"]],
    ["text-ink-muted opacity-60", ["opacity-60 is not understood"]],
    ["text-ink border-transparent", ["border-transparent is not understood"]],
    ["text-lg text-ink border border-s-mark [&>figure>*]:rounded-none aria-[current]:font-bold", []],
  ])("are read from their classes: %s", (look, expected) => {
    expect(unlisted(look)).toEqual(expected);
  });
});

describe("the notes for the report", () => {
  const notes = (primaryColor: string | null): string[] => designNotes({ character: "warm", primaryColor });

  it("say what became of the client's colour, and nothing of the default one", () => {
    expect(notes(null)).toEqual([]);
    expect(notes("#1f5a3c")).toEqual(["The main colour #1f5a3c is used unchanged for areas, with white text on it"]);
    expect(notes("#ffd400")).toMatchInlineSnapshot(`
      [
        "The main colour #ffd400 is used unchanged for areas, with dark text in #1d1b12 on it",
        "On a tinted section #ffd400 has a contrast of 1.29:1, and WCAG 2.2 AA asks for 3:1 for the edge of a control, so borders have its darker shade #a78a00",
      ]
    `);
    expect(notes("#808080")[0]).toMatchInlineSnapshot(`"The main colour #808080 is used unchanged for areas, with black text on it"`);
  });

  it("never say that a contrast is enough where the edge was darkened", GRID_RUN, () => {
    const wrong = GRID.flatMap(notes).filter((note) => Number(/a contrast of ([\d.]+):1/.exec(note)?.[1] ?? 0) >= PART_CONTRAST);
    expect(wrong).toEqual([]);
  });
});

it("the favicon has the shade of the client's colour, or of the character's own", () => {
  const colours = [null, "#ffd400"].map((primaryColor) => /fill="(#[0-9a-f]{6})"/.exec(faviconSvg({ character: "warm", primaryColor }))?.[1]);
  expect(colours).toEqual([CHARACTERS.warm.primary, "#ffd400"].map(shadeForTabs));
});

describe("brand.css", () => {
  it("holds the character's own colour, or the client's, and the same bytes for the same plan", () => {
    expect(brandCss({ character: "warm", primaryColor: null })).toMatchInlineSnapshot(`
      "/* The colours, fonts, sizes and corners of this site (design "warm"). Each value may be changed; tests/design.test.ts holds the contrast.
         It reads a colour only as #rrggbb, a size only in rem (0rem, not 0) or as clamp(), and a font name with a space only in quotes. */
      @theme {
        --color-surface: #ffffff;
        --color-surface-muted: #f8f1f3;
        --color-ink: #21181b;
        --color-ink-muted: #6b6063;
        --color-line: #dfd9db;
        --color-field: #8f8286;
        --color-primary: #6e2142;
        --color-on-primary: #ffffff;
        --color-primary-hover: #580a30;
        --color-primary-edge: #6e2142;
        --color-danger: #c4242b;
        --color-success: #1d6b3c;
        --font-heading: 'Iowan Old Style', 'Palatino Linotype', 'URW Palladio L', P052, serif;
        --font-body: Seravek, 'Gill Sans Nova', Ubuntu, Calibri, 'DejaVu Sans', source-sans-pro, sans-serif;
        --font-weight-heading: 700;
        --text-lg: clamp(1.1934rem, 1.1436rem + 0.2212vw, 1.3427rem);
        --text-xl: clamp(1.4242rem, 1.298rem + 0.5609vw, 1.8028rem);
        --text-2xl: clamp(1.6996rem, 1.4593rem + 1.0681vw, 2.4205rem);
        --text-3xl: clamp(2.0283rem, 1.6211rem + 1.8099vw, 3.25rem);
        --radius-control: 0.75rem;
        --radius-card: 1.25rem;
      }
      "
    `);
    const client = brandCss({ character: "warm", primaryColor: "#ffd400" });
    expect(client).toContain("  --color-primary: #ffd400;\n");
    expect(client).toBe(brandCss({ character: "warm", primaryColor: "#ffd400" }));
    expect(client).not.toContain(CHARACTERS.warm.primary);
  });

  /** The tests of a project that fail with this brand.css, and the names of all. `editDesign` changes its design.css. */
  async function projectTest(css: string, editDesign?: (css: string) => string): Promise<{ all: string[]; failed: string[] }> {
    const folder = mkdtempSync(join(base, "project-"));
    mkdirSync(join(folder, "tests"));
    cpSync(join(ROOT, "templates/common/src/design"), join(folder, "src/design"), { recursive: true });
    cpSync(join(ROOT, "templates/common/tests/design.test.ts"), join(folder, "tests/design.test.ts"));
    writeFileSync(join(folder, BRAND_FILE), css);
    if (editDesign !== undefined) {
      const file = join(folder, "src/design/design.css");
      const [before, after] = [readFileSync(file, "utf8"), editDesign(readFileSync(file, "utf8"))];
      expect(after).not.toBe(before);
      writeFileSync(file, after);
    }
    symlinkSync(join(ROOT, "node_modules"), join(folder, "node_modules"));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("VITEST")));
    await new Promise<void>((done) => {
      execFile(process.execPath, [join(ROOT, "node_modules/vitest/vitest.mjs"), "run", "--root", folder, "--reporter=json", "--outputFile=report.json"], { cwd: folder, env }, () => done());
    });
    const report = JSON.parse(readFileSync(join(folder, "report.json"), "utf8")) as { testResults: { assertionResults: { title: string; status: string }[] }[] };
    const tests = report.testResults.flatMap(({ assertionResults }) => assertionResults);
    return { all: tests.map(({ title }) => title), failed: tests.filter(({ status }) => status !== "passed").map(({ title }) => title) };
  }

  it("passes the test that a project brings along, which knows the same pairs and fails for a wrong value", { timeout: 60_000 }, async () => {
    const good = brandCss({ character: "practical", primaryColor: null });
    const change = (token: string, value: string | null): string => {
      const line = new RegExp(`^  --${token}: .*;\\n`, "m");
      expect(good).toMatch(line);
      return good.replace(line, value === null ? "" : `  --${token}: ${value};\n`);
    };
    const [order, form, missing, place] = ["the site gets the values of both files, and none of Tailwind's own", "every value is written in a form that this test can read", "no value is missing that another one, or the style of a plain element, needs", "every colour has its place, as a text, an edge, a ground or decoration"];
    const [untouched, noSemicolon, ...edited] = await Promise.all([
      good,
      good.replace(/;\n\}\n$/, "\n}\n"),
      change("color-ink-muted", "#9a9a9a"),
      change("color-on-primary", "#ffffff"),
      change("color-field", "oklch(0.6 0 0)"),
      change("text-3xl", "4em"),
      change("radius-card", null),
      `${good}@theme { --color-accent: #ff0000; }\n`,
      // CSS allows both: the last value without a semicolon, and a space before the colon.
      `${good}@theme { --color-ink: #dddddd }\n`,
      `${good}@theme { --color-field : #dddddd; }\n`,
    ].map((css) => projectTest(css)).concat([
      projectTest(good, (css) => css.replace(/(@import "\.\/tokens\.css";)\n(@import "\.\/brand\.css";)/, "$2\n$1")),
      projectTest(good, (css) => css.replace('@import "./brand.css";\n', "")),
    ]));
    const pairs = ALWAYS_READABLE.map(([front, ground, least]) => `${front} is readable on ${ground} (${least}:1)`);
    expect(untouched?.failed).toEqual([]);
    expect(noSemicolon?.failed).toEqual([]);
    expect(untouched?.all.filter((title) => title.includes(" is readable on ")).sort()).toEqual(pairs.sort());
    expect(edited.map(({ failed }) => failed)).toEqual([
      ["ink-muted is readable on surface (4.5:1)", "ink-muted is readable on surface-muted (4.5:1)"],
      ["on-primary is readable on primary (4.5:1)", "on-primary is readable on primary-hover (4.5:1)"],
      [form, "field is readable on surface (3:1)", "field is readable on surface-muted (3:1)"],
      [form],
      [missing],
      [place],
      ["ink is readable on surface (4.5:1)", "ink is readable on surface-muted (4.5:1)"],
      ["field is readable on surface (3:1)", "field is readable on surface-muted (3:1)"],
      [order],
      [order],
    ]);
  });
});
