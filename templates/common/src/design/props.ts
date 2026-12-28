/**
 * What the components take besides the attributes of their element, the same for every framework. Every text a component
 * shows is a prop without a default: this project has no words of its own.
 */
export type Look = "primary" | "secondary";
/**
 * The ground of a section. On "brand" a button has the look "secondary"; a field of a form or a text of the look "note"
 * would not be readable there, and stands in a card or in another section.
 */
export type Tone = "plain" | "muted" | "brand";
export type Level = 1 | 2 | 3 | 4;
export type Gap = "tight" | "normal";
/**
 * "cards" are as many as fit, and "halves" two of the same width on a wide screen. "compact" is for small things, such as products:
 * two on a phone, and never more than four. "side" has a narrow first column, for a filter or the pages of a part, which stands above
 * the rest on a phone.
 */
export type Columns = "cards" | "halves" | "compact" | "side";
export type Group = "div" | "ul";

export interface ButtonProps {
  look?: Look;
}

/** Without a look it is a link in a text; with one it looks like a button. */
export interface LinkProps {
  href: string;
  look?: Look;
}

export interface HeadingProps {
  /** Its place in the outline of the page, and so its size. */
  level: Level;
}

/** "footer" is the end of the page, and lower. */
export interface SectionProps {
  as?: "section" | "footer";
  tone?: Tone;
}

/** "ul" wants <li> children. */
export interface StackProps {
  as?: Group;
  gap?: Gap;
}

export interface GridProps {
  as?: Group;
  columns?: Columns;
}

/** The picture of a card, its "media", is a Figure. */
export interface CardProps {
  title: string;
  level: Level;
  /** With an address, the whole card leads there. */
  href?: string;
  /** "compact" has a smaller title and less room around its text, for a card in a compact grid. */
  size?: "normal" | "compact";
}

/** Names with a value each: prices, a menu, opening hours. A group of them has a Heading before it. Without any, nothing is written. */
export interface RowsProps {
  items: readonly {
    label: string;
    value: string;
    /** Below the two, such as what a dish is made of. */
    note?: string;
  }[];
}

/**
 * A question that opens its answer, without a script. Several stand in a Stack. The title is no heading, so the outline of the page
 * does not hold it. With the same "name", only one of several is open at a time.
 */
export interface AccordionProps {
  title: string;
}

export interface NoticeProps {
  /** Never the only sign of what happened: the text says it. */
  tone?: "info" | "success" | "error";
}
/** Whether a screen reader reads a notice out when it appears. */
export const noticeRoles = { info: undefined, success: "status", error: "alert" } as const;

/** The parts of every form field. */
export interface FieldProps {
  name: string;
  /** Says also when the field may be left empty; the required ones are marked for the browser only. */
  label: string;
  /** The same as the name, with "-" for its spaces, unless two forms of a page use that name. */
  id?: string;
  hint?: string;
  error?: string;
}

export interface InputProps extends FieldProps {
  type?: "text" | "email" | "tel" | "number" | "date" | "time" | "password" | "search";
  /** What stands in the field at first. A later one replaces it in an untouched field, and never another text or choice. */
  value?: string;
}

export interface TextareaProps extends FieldProps {
  /** As in InputProps. */
  value?: string;
}

export interface SelectProps extends FieldProps {
  options: readonly { value: string; label: string }[];
  /** As in InputProps. Without it the list shows its first option. */
  value?: string;
  /** It is always a list that opens, for one choice. Several choices are several checkboxes. */
  multiple?: never;
  size?: never;
}

/** Its label is its content, because a consent often holds a link. */
export interface CheckboxProps extends Omit<FieldProps, "label"> {
  checked?: boolean;
  /** It is always a box to tick. */
  type?: never;
}

export interface NavigationProps {
  /** The name of the navigation, for a screen reader. */
  label: string;
  /** On the button that opens it on a small screen. */
  menu: string;
  /** On the link that leads past it, to <main id="main">. */
  skip: string;
  items: readonly { href: string; label: string }[];
}

export interface HeaderProps {
  name: string;
  /** The address of the start page in the language of the page. */
  home: string;
  /** The address of the page itself. */
  current?: string;
  /** A site of one page has none. */
  navigation?: NavigationProps;
}

export interface TextProps {
  /**
   * "lead" opens a page; "note" is a date, a price for comparison or the size of a file. "figure" is a result in numbers, with a
   * "note" that says what it counts; only the client knows such a number.
   */
  look?: "body" | "lead" | "note" | "figure";
}

/** A picture file. Its width and height, in pixels, keep its place free while it loads. */
export type Picture = { src: string; width: number; height: number } & (
  | {
      /** What it shows, for those who do not see it. */
      alt: string;
      decorative?: false;
    }
  | {
      alt?: undefined;
      /** It shows nothing that the text does not say, so a screen reader passes it over. */
      decorative: true;
    }
);

/** Its picture is "image", or its content where a CMS or the framework writes the element. With neither, it needs "missing". */
export interface FigureProps {
  caption?: string;
  image?: Picture;
  /** The first large picture of a page is loaded at once, every other one when the visitor comes near. */
  eager?: boolean;
  /**
   * Stands in place of a picture that the page needs and does not have yet: its id, and a text that says what has to be shown. An
   * "image" counts more, but the content does not, because not every framework can say whether that will show anything: leave this
   * out as soon as the content holds the picture.
   */
  missing?: { id: string; text: string };
  /**
   * The form its picture is cut to, so that pictures in a row are alike. "whole" cuts nothing off, as for a work of art, a plan,
   * a poster or a cover; that picture needs its width and height.
   */
  shape?: "wide" | "square" | "tall" | "whole";
}
