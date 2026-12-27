/**
 * The palette of a project: from the main colour of a brand to a colour for each role, as "#rrggbb". Pure, and right
 * for every colour: each pair of ALWAYS_READABLE has the contrast WCAG 2.2 AA asks for (tests/project-design.test.ts tries
 * a grid over all colours). On a page a given colour is never changed where it fills an area: white, the dark ink or black is always
 * readable on it. Only as the edge of a control is it darkened, in its own hue and only as far as needed.
 * The favicon has a shade of its own (shadeForTabs).
 *
 * Shades are made in OKLCH (https://bottosson.github.io/posts/oklab/), where equal steps of lightness look equal; contrast
 * is measured on the rounded colours that the CSS holds.
 */

/** 1.4.3 (text) and 1.4.11 (parts of a control). */
export const TEXT_CONTRAST = 4.5;
export const PART_CONTRAST = 3;

export interface Palette {
  /** The page, and a tinted section or card on it. */
  surface: string;
  "surface-muted": string;
  /** Text, secondary text, a decorative line, and the border of a field. */
  ink: string;
  "ink-muted": string;
  line: string;
  field: string;
  /** The brand as a filled area, with what stands on it, its shade under the pointer, and a border on the page. */
  primary: string;
  "on-primary": string;
  "primary-hover": string;
  "primary-edge": string;
  /** Text of an error and of a success. */
  danger: string;
  success: string;
}
export type Role = keyof Palette;

/**
 * What is readable in every palette: the first on the second, with at least this contrast. Components use no other pair, except
 * for lines that nobody needs to see.
 */
export const ALWAYS_READABLE: readonly (readonly [Role, Role, number])[] = [
  ...(["surface", "surface-muted"] as const).flatMap((surface) => [
    ...(["ink", "ink-muted", "danger", "success"] as const).map((role) => [role, surface, TEXT_CONTRAST] as const),
    ...(["field", "primary-edge"] as const).map((role) => [role, surface, PART_CONTRAST] as const),
  ]),
  ["on-primary", "primary", TEXT_CONTRAST],
  ["on-primary", "primary-hover", TEXT_CONTRAST],
];

type Triple = readonly [number, number, number];
interface Oklch {
  l: number;
  c: number;
  h: number;
}

const toLinear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const fromLinear = (value: number): number => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const channel = (hex: string, at: number): number => toLinear(Number.parseInt(hex.slice(at, at + 2), 16) / 255);
const linearRgb = (hex: string): Triple => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];

function luminance(hex: string): number {
  const [r, g, b] = linearRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast of two colours by WCAG 2.2, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function toOklch(hex: string): Oklch {
  const [r, g, b] = linearRgb(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(x, y);
  // A grey has no hue, but its rounding errors would give it one.
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: c < 0.002 ? 0 : c, h: Math.atan2(y, x) };
}

function fromOklch({ l, c, h }: Oklch): Triple {
  const x = c * Math.cos(h);
  const y = c * Math.sin(h);
  const long = (l + 0.3963377774 * x + 0.2158037573 * y) ** 3;
  const medium = (l - 0.1055613458 * x - 0.0638541728 * y) ** 3;
  const short = (l - 0.0894841775 * x - 1.291485548 * y) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

/** The colour a screen shows for it: the same lightness and hue, and as much of the chroma as fits. */
function toHex({ l, c, h }: Oklch): string {
  const fits = (chroma: number): boolean => fromOklch({ l, c: chroma, h }).every((value) => value >= -0.0001 && value <= 1.0001);
  let low = fits(c) ? c : 0;
  if (low < c) {
    let high = c;
    for (let step = 0; step < 12; step += 1) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
  }
  const rgb = fromOklch({ l, c: low, h }).map((value) => Math.round(fromLinear(Math.min(1, Math.max(0, value))) * 255));
  return `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/** The colour itself when it has this contrast on all of the surfaces, otherwise the first darker shade of it that has. */
function readableOn(surfaces: readonly string[], hex: string, ratio: number): string {
  const color = toOklch(hex);
  let shade = hex;
  for (let l = color.l; surfaces.some((surface) => contrast(shade, surface) < ratio); l -= 0.005) {
    // The surfaces are light, so black is enough at the latest.
    if (l <= 0) return "#000000";
    shade = toHex({ ...color, l });
  }
  return shade;
}

/** About the darkest tab of a light browser window and the lightest of a dark one: what is seen on both is seen on every other. */
const LIGHT_TAB = "#dee1e6";
const DARK_TAB = "#42414d";

/** The shade of a colour that is seen best on light and dark tabs alike: the one with the same contrast on both. */
export function shadeForTabs(hex: string): string {
  const color = toOklch(hex);
  let low = 0;
  let high = 1;
  for (let step = 0; step < 12; step += 1) {
    const middle = (low + high) / 2;
    const shade = toHex({ ...color, l: middle });
    if (contrast(shade, DARK_TAB) < contrast(shade, LIGHT_TAB)) low = middle;
    else high = middle;
  }
  return toHex({ ...color, l: high });
}

/** `tint` is how much of the brand's hue the greys have (chroma of OKLCH, 0 for none). */
export function makePalette({ primary, tint }: { primary: string; tint: number }): Palette {
  const brand = toOklch(primary);
  /** Of a grey brand it is a pure grey. */
  const neutral = (l: number, c: number): string => toHex({ l, c: Math.min(c, brand.c), h: brand.h });
  const surface = "#ffffff";
  const muted = neutral(0.965, tint);
  const surfaces = [surface, muted];
  const ink = neutral(0.22, 2 * tint);
  /** White where it is readable, otherwise the ink, otherwise black: white or black has at least 4.58 on every colour. */
  const textOn = (fill: string): string => ["#ffffff", ink].find((text) => contrast(text, fill) >= TEXT_CONTRAST) ?? "#000000";

  const onPrimary = textOn(primary);
  // Darker, as a button that is pressed; lighter where darker hardly shows or would take the text its contrast.
  const darker = toHex({ ...brand, l: brand.l - 0.07 });
  const hover = brand.l > 0.3 && contrast(onPrimary, darker) >= TEXT_CONTRAST ? darker : toHex({ ...brand, l: Math.max(brand.l + 0.07, 0.32) });

  return {
    surface,
    "surface-muted": muted,
    ink,
    "ink-muted": readableOn(surfaces, neutral(0.5, 2 * tint), TEXT_CONTRAST),
    line: neutral(0.89, tint),
    field: readableOn(surfaces, neutral(0.62, 2 * tint), PART_CONTRAST),
    primary,
    "on-primary": onPrimary,
    "primary-hover": hover,
    "primary-edge": readableOn(surfaces, primary, PART_CONTRAST),
    danger: readableOn(surfaces, "#c4242b", TEXT_CONTRAST),
    success: readableOn(surfaces, "#1d6b3c", TEXT_CONTRAST),
  };
}
