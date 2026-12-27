import type { Columns, Gap, Level, Look } from "./props.ts";

/**
 * The look of every component, the same for every framework. Tailwind finds the class names by reading this file as text, so
 * each one stands here whole. Colours, sizes, distances and corners only by the names of tokens.css and brand.css, and "start"
 * and "end" instead of left and right.
 * A component that has a ground of its own names the text on it, too.
 */
const disabled = "disabled:border-line disabled:bg-surface-muted disabled:text-ink-muted";
const action = `inline-flex min-h-control items-center justify-center rounded-control border px-6 py-2 text-center font-bold ${disabled}`;
/** "secondary" is readable on every ground; "primary" stands on "plain" and "muted" only. */
export const button: Record<Look, string> = {
  primary: `${action} border-primary-edge bg-primary text-on-primary hover:bg-primary-hover`,
  secondary: `${action} border-field bg-surface text-ink hover:border-ink hover:bg-surface-muted`,
};
/** The padding makes it easier to hit, and moves nothing: in a line of text it takes no place. */
export const link = "py-1 underline underline-offset-link hover:no-underline aria-[current]:font-bold";

export const heading: Record<Level, string> = {
  1: "text-3xl text-balance",
  2: "text-2xl text-balance",
  3: "text-xl text-balance",
  4: "text-lg text-balance",
};

const width = "mx-auto w-full max-w-page px-gutter";
export const section = {
  plain: "bg-surface text-ink",
  muted: "bg-surface-muted text-ink",
  brand: "bg-primary text-on-primary",
  inner: { section: `${width} py-section`, footer: `${width} py-8` },
};
export const stack: Record<Gap, string> = {
  tight: "flex flex-col gap-2",
  normal: "flex flex-col gap-6",
};
export const cluster = "flex flex-wrap items-center gap-x-6 gap-y-3";
export const grid: Record<Columns, string> = {
  cards: "grid grid-cols-cards gap-6",
  halves: "grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-12",
  compact: "grid grid-cols-compact gap-4",
  side: "grid grid-cols-1 gap-8 md:grid-cols-side md:gap-12",
};

// The picture has the outer corners of the card. The card cuts nothing off, or the ring of a link with the focus would not be seen.
// The box of a missing picture has a line of its own, which stays only below it.
const cardRoot = "relative flex h-full flex-col rounded-card border border-line bg-surface text-ink [&>figure>*]:rounded-b-none [&>figure>*]:border-x-0 [&>figure>*]:border-t-0";
export const card = {
  // The picture reaches the edge of the card, and its caption begins where the title does.
  root: {
    normal: `${cardRoot} [&>figure>figcaption]:px-6`,
    compact: `${cardRoot} [&>figure>figcaption]:px-2`,
  },
  body: {
    normal: "flex grow flex-col gap-2 p-6",
    compact: "flex grow flex-col gap-2 p-2",
  },
  // The title of a normal card looks like a heading of level 4.
  compactTitle: "text-base text-balance narrow-words",
  // The link covers the card.
  link: "underline-offset-link after:absolute after:inset-0 hover:underline",
};

const notice = "rounded-control border border-s-mark bg-surface p-4 text-ink";
export const notices: Record<"info" | "success" | "error", string> = {
  info: `${notice} border-field`,
  success: `${notice} border-success`,
  error: `${notice} border-danger`,
};

/** A short word that stands for itself, such as "new" or "sold out". As wide as its text, also in a column. */
export const badge = "narrow-words inline-block w-fit rounded-control border border-field bg-surface px-2 text-sm font-bold text-ink";

export const rows = {
  // A grid of one column asks for no least width, so that a long word in a label does not widen what the rows stand in.
  root: "grid max-w-prose grid-cols-1 border-t border-line",
  // A value that leaves the label less than a third of the row, or less than its longest word, goes below it.
  row: "flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-line py-3",
  label: "max-w-full grow basis-1/3 font-bold wrap-break-word",
  // In the colour of the other text, so that it is readable on a coloured section, too.
  note: "basis-full text-sm",
};

export const accordion = {
  root: "max-w-prose rounded-control border border-field bg-surface text-ink open-on-paper",
  title: "chevron cursor-pointer rounded-control py-3 ps-4 pe-12 font-bold underline-offset-link hover:underline",
  body: "px-4 pb-4",
};

const control = `my-1 min-h-control w-full rounded-control border border-field bg-surface px-3 py-2 text-ink aria-invalid:border-danger ${disabled}`;
export const field = {
  root: "flex flex-col gap-1",
  label: "font-bold",
  error: "text-sm font-bold text-danger",
  control,
  select: `${control} chevron pe-12`,
  choice: "flex items-start gap-3",
  // Its edge stays visible when it is disabled: no text in it says that it is there.
  checkbox:
    "tick size-6 shrink-0 border border-field bg-surface text-ink checked:border-primary-edge checked:bg-primary checked:text-on-primary aria-invalid:border-danger disabled:border-field disabled:bg-surface-muted disabled:text-ink-muted",
};

export const header = {
  root: "border-b border-line",
  skip: "sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-2 focus:z-10 focus:rounded-control focus:bg-primary focus:px-6 focus:py-3 focus:font-bold focus:text-on-primary",
  bar: `${width} flex flex-wrap items-center gap-x-6 py-3 md:justify-between`,
  // Beside the button of the menu a long name breaks; it keeps half of the width at least.
  name: "grow basis-1/2 py-2 font-heading text-lg font-bold text-balance md:grow-0 md:basis-auto",
  // On a small screen the open list takes a row of its own below the name and the button.
  navigation: "contents md:block",
  menu: "peer md:hidden",
  button: "min-h-control cursor-pointer chevron rounded-control border border-field py-2 ps-4 pe-12 font-bold hover:border-ink",
  items: "mt-3 hidden w-full flex-col peer-open:flex md:mt-0 md:flex md:flex-row md:flex-wrap md:gap-x-6",
  item: "block border-t border-line py-3 underline-offset-link hover:underline aria-[current]:font-bold aria-[current]:underline md:border-0 md:py-2",
};

/** "note" is also the hint of a field. A "figure" is never torn between its digits, and one of seven has room in a compact grid. */
export const text = { body: "max-w-prose", lead: "max-w-prose text-lg", note: "text-sm text-ink-muted", figure: "font-heading text-xl wrap-normal" };
/** Stands in design.css: it is the look of elements that a CMS or a text file writes, which have no class of their own. */
export const prose = "prose";
/** "cropped" and "uncropped" stand in design.css, because they reach the picture inside a link or a <picture> too. */
const picture = "cropped rounded-card";
/** Never taken for a picture. It has the form of one, and is higher where its text needs more room. */
const missing = "flex items-center justify-center rounded-card border border-dashed border-field bg-surface-muted px-4 text-center text-sm text-ink-muted";
export const figure = {
  root: "flex flex-col gap-3",
  wide: `${picture} aspect-wide`,
  square: `${picture} aspect-square`,
  tall: `${picture} aspect-tall`,
  whole: "uncropped rounded-card",
  missing: {
    wide: `${missing} aspect-wide py-4`,
    square: `${missing} aspect-square py-4`,
    tall: `${missing} aspect-tall py-4`,
    // Nobody knows the form of this one yet.
    whole: `${missing} py-12`,
  },
  caption: "text-sm",
};
