import type { Columns, Gap, Level, Look } from "./props.ts";

/**
 * The look of every component, the same for every framework. Tailwind finds the class names by reading this file as text, so
 * each one stands here whole. Colours, sizes, distances and corners only by the names of tokens.css and brand.css, and "start"
 * and "end" instead of left and right.
 * A component that has a ground of its own names the text on it, too.
 */
const disabled = "disabled:border-line disabled:bg-surface-muted disabled:text-ink-muted";
const action = "inline-flex min-h-control items-center justify-center rounded-control border px-6 py-2 text-center font-bold print:break-inside-avoid";
const primary = "border-primary-edge bg-primary text-on-primary hover:bg-primary-hover print:not-disabled:bg-surface print:not-disabled:text-ink";
/** "secondary" is readable on every ground; "primary" stands on "plain" and "muted" only. On paper its ground is left out, and with it the light text. */
export const button: Record<Look, string> = {
  primary: `${action} ${disabled} ${primary}`,
  secondary: `${action} ${disabled} border-field bg-surface text-ink hover:border-ink hover:bg-surface-muted`,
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
  // Browsers leave the ground out on paper, and what is light on it would hardly be seen there, or not at all.
  brand: "bg-primary text-on-primary print:bg-surface print:text-ink",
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
  compact: "grid grid-cols-compact gap-4 figures-by-place",
  side: "grid grid-cols-1 gap-8 md:grid-cols-side md:gap-12",
};

// The picture has the outer corners of the card. The card cuts nothing off, or the ring of a link with the focus would not be seen.
// The box of a missing picture has a line of its own, which stays only below it. Torn between two sheets of paper, a card would grow
// over what stands below it.
const cardRoot = "print:break-inside-avoid relative flex h-full flex-col rounded-card border border-line bg-surface text-ink [&>figure>*]:rounded-b-none [&>figure>*]:border-x-0 [&>figure>*]:border-t-0";
export const card = {
  // The picture reaches the edge of the card, and its caption begins where the title does.
  root: {
    normal: `${cardRoot} [&>figure>figcaption]:px-6`,
    compact: `${cardRoot} [&>figure>figcaption]:px-2`,
  },
  // For the size of a figure, design.css knows these two by their padding.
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

/**
 * The cells of a table by what their column holds. Chinese and Japanese may break between any two letters, and would, in a column as
 * narrow as one of them, so on a screen a name stays whole; a sentence gets a column with room for it. A number is never torn, except
 * on paper in a table that is wider than the sheet ("crowded"): otherwise its last columns would be lost.
 */
const inset = "px-3 py-2 print:px-1";
// Numbers are written from left to right in every language, so their last digits stand on the right in each.
const digits = `${inset} text-end rtl:text-start align-top tabular-nums not-print:break-keep`;
const cell = {
  text: `${inset} text-start align-top not-print:break-keep`,
  long: `${inset} text-start align-top`,
  number: `${digits} whitespace-nowrap`,
  crowded: `${digits} not-print:whitespace-nowrap`,
};
const column = `${inset} border-b border-line bg-surface-muted align-bottom text-ink`;
export const table = {
  // On paper nothing scrolls: there the columns share the width, and words may break.
  root: {
    // As wide as a text: in few columns that are far apart, the eye would lose the row.
    few: "table-box w-full max-w-prose rounded-card border border-line bg-surface text-ink",
    many: "table-box w-full rounded-card border border-line bg-surface text-ink",
  },
  grid: "table-on-paper w-full text-sm wrap-break-word md:text-base print:text-sm print:wrap-anywhere",
  caption: "text-start",
  title: "table-caption-in-view px-3 pt-3 pb-2 font-bold print:px-1",
  head: {
    text: `${column} text-start not-print:break-keep`,
    long: `${column} text-start not-print:min-w-sentence`,
    number: `${column} text-end rtl:text-start not-print:break-keep`,
  },
  row: "border-b border-line last:border-b-0 print:break-inside-avoid",
  name: { text: `${cell.text} font-bold`, long: `${cell.long} font-bold`, number: `${cell.number} font-bold`, crowded: `${cell.crowded} font-bold` },
  cell,
  empty: "bg-surface whitespace-normal text-ink-muted",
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
  // The words on its button are those of the browser. In a large size they can be longer than a phone is wide, so they may take two
  // lines, and the name of the chosen file goes below them instead of being cut off.
  file: `my-1 min-h-control w-full rounded-control border border-field bg-surface p-2 text-clip whitespace-normal text-ink file:me-3 file:max-w-full file:whitespace-normal file:cursor-pointer file:rounded-control file:border file:border-field file:bg-surface-muted file:px-3 file:py-2 file:font-bold file:text-ink aria-invalid:border-danger disabled:file:cursor-auto disabled:file:text-ink-muted ${disabled}`,
  choice: "group flex items-start gap-3",
  // One that is closed looks so at its words, too: the fill of the small box is hardly seen. What is chosen there still counts.
  choiceLabel: "group-has-[>:disabled]:text-ink-muted group-has-[>:disabled:not(:checked)]:line-through",
  // Its edge stays visible when it is disabled: no text in it says that it is there.
  checkbox:
    "tick size-6 shrink-0 border border-field bg-surface text-ink checked:border-primary-edge checked:bg-primary checked:text-on-primary aria-invalid:border-danger disabled:border-field disabled:bg-surface-muted disabled:text-ink-muted",
};

export const choices = {
  root: "flex min-w-0 flex-col gap-1",
  list: "my-1 flex flex-col gap-3",
  row: "my-1 flex flex-wrap gap-x-6 gap-y-3",
  // As field.checkbox, and round. An error is said of the whole group, and alone it would count less than a state of the button itself.
  radio:
    "dot size-6 shrink-0 rounded-full border border-field bg-surface text-ink checked:border-primary-edge checked:bg-primary checked:text-on-primary in-aria-invalid:border-danger in-aria-invalid:checked:border-danger in-aria-invalid:disabled:border-danger disabled:border-field disabled:bg-surface-muted disabled:text-ink-muted",
  // The one with a field takes a line of its own, also among those in a row.
  free: "group flex basis-full items-start gap-3",
  field: "flex min-w-0 grow flex-col gap-2",
};

export const breadcrumbs = {
  items: "flex flex-wrap gap-x-2 gap-y-1 text-sm",
  // An arrow that points on, in the direction of the text, and that no screen reader reads.
  item: "before:me-2 before:inline-block before:size-2 before:rotate-45 before:border-e before:border-t first:before:hidden rtl:before:-rotate-45",
  current: "py-1 font-bold",
};

export const pagination = {
  root: "flex flex-wrap items-center justify-between gap-4 print:break-inside-avoid",
  pages: "flex flex-wrap gap-1",
  // Seven page numbers, which is the most, stand in one line on the narrowest phone, so there they are not as wide as they are high.
  // Labels of four digits each, such as years, take two lines there. On paper the ground is left out, and with it the light text.
  page: "flex min-h-control min-w-8 items-center justify-center rounded-control border border-field bg-surface px-1 text-ink hover:underline aria-[current]:border-primary-edge aria-[current]:bg-primary aria-[current]:font-bold aria-[current]:text-on-primary md:min-w-control md:px-2 forced-colors:aria-[current]:border-mark print:aria-[current]:bg-surface print:aria-[current]:text-ink",
  gap: "flex items-center px-1",
  steps: "flex flex-wrap gap-2",
};

/**
 * On a small screen: the name and the button of the menu, then what the menu opens, then the action over the whole width. On a wide
 * one all of it stands in one row, and what has no room beside the name goes below it together. Six entries or more with something
 * behind them seldom fit there: they get a row of their own, and the rest stands beside the name. The keyboard goes from the name
 * through the entries to the rest in each case.
 */
export const header = {
  root: "group border-b border-line",
  // It has its place at the start of the row also while it is hidden: its margin of -1 px would stand out of a page that runs the other way.
  skip: "sr-only start-4 print:hidden focus:not-sr-only focus:absolute focus:top-2 focus:z-10 focus:rounded-control focus:bg-primary focus:px-6 focus:py-3 focus:font-bold focus:text-on-primary",
  bar: `${width} flex flex-wrap items-center gap-x-6 gap-y-3 py-3 md:gap-x-12`,
  // Beside the button of the menu a long name breaks; it keeps half of the width at least.
  name: "min-w-0 grow basis-1/2 py-2 font-heading text-lg font-bold text-balance has-[img]:py-0 md:me-auto md:grow-0 md:basis-auto",
  // As high as the name with its padding. One that is more than four times as wide as high gets no wider, and is lower.
  logo: "h-12 w-auto max-w-full object-contain object-left rtl:object-right md:max-w-sentence",
  // Entries alone stand at the end of the row. With something behind them they begin after the name. On paper nobody can follow them.
  rest: "contents md:flex md:flex-wrap md:items-center md:justify-between md:gap-x-12 md:gap-y-3 md:has-[>div]:grow md:not-print:has-[>div]:has-[li:nth-child(6)]:contents print:hidden",
  // On a small screen the open list takes a row of its own below the name and the button. On a wide one the entries break into more
  // lines down to two thirds of the row, before what stands behind them goes below them.
  navigation: "contents md:block md:max-w-max md:grow md:basis-2/3 md:group-has-[li:nth-child(6)]:not-last:order-1 md:group-has-[li:nth-child(6)]:not-last:max-w-none md:group-has-[li:nth-child(6)]:not-last:basis-full",
  menu: "peer md:hidden",
  button: "min-h-control cursor-pointer chevron rounded-control border border-field py-2 ps-4 pe-12 font-bold hover:border-ink",
  items: "hidden w-full flex-col peer-open:flex md:flex md:flex-row md:flex-wrap md:gap-x-6",
  // The mark of the current entry stands before its text on a small screen and below it on a wide one, and moves no other entry.
  item: "relative block border-t border-line py-3 underline-offset-link hover:underline max-md:aria-[current]:font-bold aria-[current]:before:absolute aria-[current]:before:border-primary-edge max-md:aria-[current]:before:inset-y-3 max-md:aria-[current]:before:-start-3 max-md:aria-[current]:before:border-s-mark md:border-0 md:py-2 md:aria-[current]:before:inset-x-0 md:aria-[current]:before:bottom-0 md:aria-[current]:before:border-b-mark",
  aside: "contents md:ms-auto md:flex md:flex-wrap md:items-center md:justify-end md:gap-x-6 md:gap-y-3",
  // They open and close with the entries. Without a menu nothing could open them, and they are always seen.
  languages: "max-md:group-has-[details]:w-full max-md:group-has-[details:not([open])]:hidden",
  language: "block py-3 text-sm text-ink-muted underline-offset-link hover:text-ink hover:underline aria-[current]:font-bold aria-[current]:text-ink md:py-2",
  action: `${action} ${primary} print:bg-surface print:text-ink max-md:grow max-md:group-has-[details]:w-full`,
};

/**
 * "note" is also the hint of a field. A "figure" is torn between its digits only where its place is narrower than it. In a compact grid
 * one of seven digits has room, also in a card or in a row of things there (design.css), except in a place so narrow that nobody could
 * read it whole.
 */
export const text = { body: "max-w-prose", lead: "max-w-prose text-lg", note: "text-sm text-ink-muted", figure: "max-w-full font-heading text-figure break-keep wrap-break-word" };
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
