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
/** The name of the part for a screen reader is one of its texts, so a page does not give it as an attribute. */
interface Named {
  "aria-label"?: never;
}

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

/** In a table a text can lead to a page of its own, such as an order, a talk or a document. One that has none is written as a text alone. */
export type TableCell = string | { text: string; href: string };

/**
 * Values with a name in two directions: sizes, a timetable, a programme, a league table, the orders of an account. Two columns of a
 * short list are Rows. Where it is wider than its place, it scrolls by itself. Every cell belongs to one row and one column; what stands
 * over several is several tables. Without rows, nothing is written.
 */
export interface TableProps extends Named {
  /** Says what the table shows. */
  caption: string;
  role?: never;
  tabindex?: never;
  tabIndex?: never;
  columns: readonly {
    label: string;
    /**
     * Numbers stand below each other by their last digit, and are not torn, except on paper where a row of them is wider than the sheet.
     * Give each the same number of decimals.
     */
    number?: boolean;
    /** Its cells name their rows, as the team in a league table does. Without one, those of the first column do; two are refused. */
    names?: boolean;
  }[];
  /** As many cells in each row as there are columns. */
  rows: readonly (readonly TableCell[])[];
  /**
   * Stands in a cell without a text, because an empty one leaves open whether something is missing: "no course", "closed", "sold out". A
   * sign such as a dash says nothing to a screen reader. Without it, a cell without a text is refused.
   */
  empty?: string;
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

interface Choice {
  value: string;
  label: string;
}
/**
 * Choices that all stand on the page: one of several, or with "multiple" as many as the visitor likes. The label is the question above
 * them. For a long list with one choice there is Select, and for a consent Checkbox.
 */
export type ChoicesProps = FieldProps & {
  /** "row" puts short ones, such as amounts or sizes, side by side. */
  look?: "list" | "row";
  options: readonly (Choice & {
    hint?: string;
    /** Such as a time that is taken: let the hint say why. The "disabled" of the whole group closes them all. */
    disabled?: boolean;
  })[];
  /**
   * The last choice, with a field of its own: another amount than those given, or an answer in the visitor's own words. No script
   * ties the two together. So whoever reads the form can find this field filled in beside another choice, or empty beside this one:
   * then ask again, and never guess an amount. It has a value that no other choice has, and its field a name that is not that of the group.
   */
  free?: Choice & { field: InputProps & { min?: number | string; max?: number | string; step?: number | string; required?: never } };
} & (
    | {
        multiple?: false;
        /** What is chosen at first. A later one replaces it in an untouched group, and never a choice of the visitor. */
        value?: string;
        required?: boolean;
      }
    | {
        multiple: true;
        /** As for one choice. */
        value?: readonly string[];
        /** A browser knows no "at least one of these": the label says it, and whoever reads the form checks it. */
        required?: never;
      }
  );

/**
 * For files from the visitor's device. It only lets them choose: the form around it needs method="post", enctype="multipart/form-data"
 * and an address that takes files. The browser writes the words on its button, in its own language, and forgets the files when the page
 * loads anew, so an error has to ask for them again.
 */
export interface FileFieldProps extends FieldProps {
  /** In words, for people: the kinds it takes, the greatest size, and with "multiple" how many. The address that takes the files has to check all of it. */
  limits: string;
  /** The kinds once more, for the browser, such as ".pdf,.jpg" or "image/*". A visitor can choose others all the same. */
  accept?: string;
  /** Several files at once. */
  multiple?: boolean;
  /** No browser takes a file from the page. */
  value?: never;
  type?: never;
}

/** Its label is its content, because a consent often holds a link. */
export interface CheckboxProps extends Omit<FieldProps, "label"> {
  checked?: boolean;
  /** It is always a box to tick. */
  type?: never;
}

/** The language of a text, where it is another one than that of what stands around it, and its direction, where it is another one than that of the page. */
interface Told {
  lang?: string;
  dir?: "ltr" | "rtl";
}

/** The way from the start page to a page below it. Without a page above, nothing is written. */
export interface BreadcrumbsProps extends Named {
  /** The name of this navigation, for a screen reader. */
  label: string;
  /** The pages above, the start page first. */
  items: readonly (Told & { href: string; label: string })[];
  /** The page itself, by its title. */
  current: Told & { label: string };
}

/**
 * The pages of a long list. It shows the first and the last one, the current one with its neighbours, and a gap for the others. With one
 * page, nothing is written.
 */
export interface PaginationProps extends Named {
  /** The name of this navigation, for a screen reader, such as "Pages of the archive". */
  label: string;
  /** Every page in its order. The label is mostly its number, but it can be a year, too. */
  pages: readonly { href: string; label: string }[];
  /** The place of the page itself among them; the first one is 1. Answer an address with a page that does not exist before, as not found. */
  current: number;
  /** On the links to the page before and the one behind. */
  previous: string;
  next: string;
}

/**
 * What stands above every page: whose site it is, where its pages are, its languages, and the one thing that it wants its visitors to
 * do. On a small screen the entries and the languages wait behind a button, and the action is always seen. A part that is left out
 * writes nothing.
 */
export interface HeaderProps {
  name: string;
  /** The address of the start page in the language of the page. */
  home: string;
  /** Stands in place of the name, which is then its text for those who do not see it. Its width and height, in pixels, give its form. */
  logo?: { src: string; width: number; height: number };
  /** A site of one page may have none. */
  navigation?: Told & {
    /** The name of the navigation, for a screen reader. */
    label: string;
    /** On the button that opens it on a small screen. */
    menu: string;
    /** On the link that leads past it, to <main id="main">. */
    skip: string;
    /** An entry without a language of its own has that of the navigation. */
    items: readonly (Told & {
      href: string;
      label: string;
      /** For aria-current: "page" on the page itself, "true" on a page above it. */
      current?: "page" | "true";
    })[];
  };
  /** What the site is for, such as a booking or a call. It needs an address that exists. */
  action?: Told & { href: string; label: string };
  /** Up to three stand here by their own names; more of them are one entry that leads to the whole list. */
  languages?: Told & {
    /** The name of this navigation, for a screen reader. */
    label: string;
    items: readonly (Told & {
      href: string;
      label: string;
      /** The language of the page that it leads to. */
      hreflang?: string;
      current?: boolean;
    })[];
  };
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
