import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// What WCAG 2.2 AA asks for: 4.5 for text (1.4.3), 3 for the edge of a control (1.4.11).
const GROUNDS = ["surface", "surface-muted"];
const PAIRS: [front: string, grounds: string[], least: number][] = [
  ["ink", GROUNDS, 4.5],
  ["ink-muted", GROUNDS, 4.5],
  ["danger", GROUNDS, 4.5],
  ["success", GROUNDS, 4.5],
  ["on-primary", ["primary", "primary-hover"], 4.5],
  ["field", GROUNDS, 3],
  ["primary-edge", GROUNDS, 3],
];
/** Only decoration. */
const FREE = ["line"];

const read = (name: string): string => readFileSync(`src/design/${name}.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** In the order of design.css: a later value replaces an earlier one. The last value of a block needs no semicolon. */
const values = read("tokens") + read("brand");
const tokens = new Map([...values.matchAll(/--([\w-]+)\s*:([^;}]*)/g)].map(([, name = "", value = ""]) => [name, value.trim()]));
const colours = [...tokens.keys()].filter((name) => name.startsWith("color-")).map((name) => name.slice("color-".length));

const SIZE = /^\d+(?:\.\d+)?rem$/;
const FLUID = /^clamp\(\d+(?:\.\d+)?rem, -?\d+(?:\.\d+)?rem \+ -?\d+(?:\.\d+)?vw, \d+(?:\.\d+)?rem\)$/;
/** The form of a value, by the name of its token; the first one that fits counts. */
const FORMS: [name: RegExp, ...forms: RegExp[]][] = [
  [/^color-/, /^#[\da-f]{6}$/i],
  [/^font-weight-/, /^[1-9]00$/],
  [/^(?:font|default-(?:mono-)?font-family)/, /^(?:[\w-]+|'[^']+'|"[^"]+")(?:, *(?:[\w-]+|'[^']+'|"[^"]+"))*$/, /^var\(--font-\w+\)$/],
  [/--line-height$/, /^[12](?:\.\d+)?$/],
  [/^text-underline-offset-/, /^\d+(?:\.\d+)?em$/],
  // That of a number, which has to fit its place.
  [/^text-figure$/, /^max\(\d+(?:\.\d+)?rem, min\(var\(--text-xl\), 100cqi \/ \d+(?:\.\d+)?, \(100vw - 2 \* var\(--spacing-gutter\)\) \/ \d+(?:\.\d+)?\)\)$/, SIZE, FLUID],
  [/^text-figure-(?:wide|in)/, /^max\(\d+(?:\.\d+)?rem, min\(var\(--text-figure\), (?:100cqi|\(100cqi - var\(--spacing-\d+\)\)) \/ \d+(?:\.\d+)?\)\)$/, SIZE, FLUID],
  [/^(?:text|spacing)-/, SIZE, FLUID],
  [/^(?:container|breakpoint|radius)-/, SIZE],
  [/^(?:border|outline)-width-/, /^\d+(?:\.\d+)?px$/, SIZE],
  [/^default-\w+-width$/, /^var\(--border-width-\w+\)$/],
  [/^aspect-/, /^\d+(?:\.\d+)?(?: ?\/ ?\d+(?:\.\d+)?)?$/],
  [/^grid-template-columns-/, /^repeat\(.+\)$/, /^\d+(?:\.\d+)?rem minmax\(0, 1fr\)$/],
];

it("the site gets the values of both files, and none of Tailwind's own", () => {
  const order = ["tailwindcss", "./tokens.css", "./brand.css"];
  const imports = [...read("design").matchAll(/@import\s+["']([^"']+)["']/g)].map(([, name = ""]) => name);
  // The first line of tokens.css removes Tailwind's values, and would remove those of brand.css if they came before it.
  expect(imports.filter((name) => order.includes(name))).toEqual(order);
  expect(read("tokens")).toContain("--*: initial;");
});

it("every value is written in a form that this test can read", () => {
  const wrong = [...tokens].filter(([name, value]) => !FORMS.find(([names]) => names.test(name))?.slice(1).some((form) => form.test(value)));
  expect(wrong, "write a colour as #rrggbb, a size in rem (0rem, not 0) or as clamp() of rem and vw, the width of a line in px or rem, a form as 3 / 2, a font name with a space in quotes").toEqual([]);
});

it("no value is missing that another one, or the style of a plain element, needs", () => {
  const named = [...(values + read("design")).matchAll(/var\(--([\w-]+)\)/g)].map(([, name = ""]) => name);
  const sizes = [...tokens.keys()].filter((name) => name.endsWith("--line-height")).map((name) => name.replace("--line-height", ""));
  expect(sizes.length).toBeGreaterThan(0);
  expect([...named, ...sizes, "radius-control", "radius-card"].filter((name) => !tokens.has(name))).toEqual([]);
});

it("every colour has its place, as a text, an edge, a ground or decoration", () => {
  expect(colours.sort()).toEqual([...new Set([...PAIRS.flatMap(([front, grounds]) => [front, ...grounds]), ...FREE])].sort());
});

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

it.each(PAIRS.flatMap(([front, grounds, least]) => grounds.map((ground) => [front, ground, least] as const)))("%s is readable on %s (%d:1)", (front, ground, least) => {
  const [dark = 0, light = 0] = [front, ground].map((name) => luminance(tokens.get(`color-${name}`) ?? "")).sort((a, b) => a - b);
  expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(least);
});
