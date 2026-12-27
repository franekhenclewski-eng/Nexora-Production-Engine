import type { DesignCharacter, DesignDirection } from "../../types.js";
import { contrast, makePalette, PART_CONTRAST } from "./palette.js";
import type { Palette } from "./palette.js";

/**
 * Fonts that computers and phones already have: a page asks no server for one, and text in any script finds its letters.
 * The lists are those of https://github.com/system-fonts/modern-font-stacks (CC0); most of their fonts have only the
 * weights 400 and 700, so no other is used with them.
 */
const FONTS = {
  system: "system-ui, sans-serif",
  humanist: "Seravek, 'Gill Sans Nova', Ubuntu, Calibri, 'DejaVu Sans', source-sans-pro, sans-serif",
  oldStyle: "'Iowan Old Style', 'Palatino Linotype', 'URW Palladio L', P052, serif",
  transitional: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, serif",
  industrial: "Bahnschrift, 'DIN Alternate', 'Franklin Gothic Medium', 'Nimbus Sans Narrow', sans-serif-condensed, sans-serif",
} as const;

export interface Character {
  /** The main colour of a project whose client gives none. */
  primary: string;
  /** How much of the hue of the brand the greys have (makePalette). */
  tint: number;
  headingFont: string;
  bodyFont: string;
  headingWeight: 400 | 700;
  /** Size of the title of a page on a wide screen, in rem; the other sizes follow from it (textSizes). */
  title: number;
  /** Corners of a control, in rem: at most 0.75, as a rounder one cuts into the text of a field with several lines. */
  controlRadius: number;
  /** Corners of a card or a picture, in rem. */
  cardRadius: number;
}

export const CHARACTERS: Record<DesignCharacter, Character> = {
  /** Harbour blue and mist; nothing is loud. A practice, an office, a site that is renewed. */
  calm: { primary: "#1c5872", tint: 0.006, headingFont: FONTS.humanist, bodyFont: FONTS.system, headingWeight: 700, title: 2.75, controlRadius: 0.375, cardRadius: 0.5 },
  /** Damson, an old-style serif over a soft sans, round corners. A table, a shop window, a neighbourhood. */
  warm: { primary: "#6e2142", tint: 0.008, headingFont: FONTS.oldStyle, bodyFont: FONTS.humanist, headingWeight: 700, title: 3.25, controlRadius: 0.75, cardRadius: 1.25 },
  /** Bottle green, one book face, large and light, square corners. The text and the pictures are the design. */
  editorial: { primary: "#254a3a", tint: 0.004, headingFont: FONTS.transitional, bodyFont: FONTS.transitional, headingWeight: 400, title: 4, controlRadius: 0, cardRadius: 0 },
  /** Cobalt in whole areas, a very large narrow heading, round corners. One message. */
  bold: { primary: "#1a3fd0", tint: 0.01, headingFont: FONTS.industrial, bodyFont: FONTS.system, headingWeight: 700, title: 5, controlRadius: 0.75, cardRadius: 1.5 },
  /** Marigold buttons with dark text on neutral greys, small sizes. Many products or data, and one thing to press. */
  practical: { primary: "#f2a516", tint: 0.003, headingFont: FONTS.system, bodyFont: FONTS.system, headingWeight: 700, title: 2.25, controlRadius: 0.25, cardRadius: 0.375 },
};

export function paletteOf({ character, primaryColor }: DesignDirection): Palette {
  const { primary, tint } = CHARACTERS[character];
  return makePalette({ primary: primaryColor ?? primary, tint });
}

const TEXT_NAMES: Record<string, string> = { "#ffffff": "white text", "#000000": "black text" };

/** What became of the client's colour, for the report, a sentence each. Empty with the default colours. */
export function designNotes(design: DesignDirection): string[] {
  if (design.primaryColor === null) return [];
  const palette = paletteOf(design);
  const { primary, "on-primary": text, "primary-edge": edge } = palette;
  // On the darker one of the two light grounds, which decides. Rounded down, so that it never says 3.00 and fails.
  const onPage = (Math.floor(contrast(primary, palette["surface-muted"]) * 100) / 100).toFixed(2);
  return [
    `The main colour ${primary} is used unchanged for areas, with ${TEXT_NAMES[text] ?? `dark text in ${text}`} on it`,
    ...(edge === primary ? [] : [`On a tinted section ${primary} has a contrast of ${onPage}:1, and WCAG 2.2 AA asks for ${PART_CONTRAST}:1 for the edge of a control, so borders and ticked boxes have its darker shade ${edge}`]),
  ];
}

const NARROW = 22.5;
const WIDE = 90;
const round = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * The sizes above the running text, as clamp(): even steps up to `title` at 1440 px, and smaller ones at 360 px, where a long
 * word has to fit. Each has a part in rem, so it grows with the visitor's own font size, too.
 */
export function textSizes(title: number): Record<"lg" | "xl" | "2xl" | "3xl", string> {
  const size = (step: number): string => {
    const wide = title ** (step / 4);
    const narrow = wide ** 0.6;
    const slope = (wide - narrow) / (WIDE - NARROW);
    return `clamp(${round(narrow)}rem, ${round(narrow - slope * NARROW)}rem + ${round(slope * 100)}vw, ${round(wide)}rem)`;
  };
  return { lg: size(1), xl: size(2), "2xl": size(3), "3xl": size(4) };
}
