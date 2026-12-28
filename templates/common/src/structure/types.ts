/** The pages of this site as data: where each one stands and what stands on it. The closed lists are those of the plan that the site was made from. */
export type PageType = "home" | "content" | "collection" | "entry" | "function" | "legal";
/** Who may open a page: everybody, guests with one password, or people with an account. */
export type PageAccess = "public" | "guests" | "accounts";
/** Whether search engines may list the site. */
export type SiteIndexing = "allowed" | "refused";
/** "none": it is reached by the name of the site, a list or a control such as the basket. */
export type NavigationPlace = "primary" | "footer" | "none";
export type BlockKind =
  | "text"
  | "contact"
  | "gallery"
  | "media"
  | "map"
  | "downloads"
  | "outside"
  | "entries"
  | "entry"
  | "products"
  | "product"
  | "cart"
  | "checkout"
  | "payment"
  | "result"
  | "form"
  | "booking"
  | "search"
  | "sign-in"
  | "account"
  | "live-chat"
  | "analytics"
  | "editing"
  | "languages"
  | "custom";
export type FormPurpose = "enquiry" | "application" | "sign-up" | "order" | "quote" | "reservation" | "reply" | "contribution" | "report";
export type FieldType = "text" | "email" | "tel" | "url" | "number" | "date" | "time" | "textarea" | "select" | "radio" | "checkbox" | "file";

/** `null`: nobody has said yet what it is called in this language, and the page shows that. */
export interface Title {
  locale: string;
  title: string | null;
}

export interface Block {
  /** Unique on its page: its id in the HTML. */
  id: string;
  kind: BlockKind;
  /** The subject, such as "prices"; null when it is none of the known ones. */
  topic: string | null;
  /** In the languages of its page; empty for a kind without a heading of its own. */
  titles: readonly Title[];
  /** The id of its form. */
  form: string | null;
  /** What it does not work without, such as an account of the client. */
  needs: readonly string[];
}

export interface Page {
  id: string;
  type: PageType;
  topic: string | null;
  /** The id of the page above it. */
  parent: string | null;
  navigation: NavigationPlace;
  access: PageAccess;
  blocks: readonly Block[];
  /**
   * One for each language that the page exists in; that may be only some of the site. The path stands below the start page of its
   * language, "" is the start page itself, and ":entry" at the end stands for one entry of a list.
   */
  versions: readonly (Title & { path: string })[];
}

export interface Form {
  id: string;
  purpose: FormPurpose;
  fields: readonly { id: string; type: FieldType; required: boolean }[];
}

export interface Structure {
  runtime: "static" | "server";
  /** A site of one page: its parts are blocks of the start page, and the menu leads to them. */
  onePage: boolean;
  /** A page that is not public is never for search engines; "refused" is for every page, also the one for unknown addresses. */
  indexing: SiteIndexing;
  /** In the order of the navigation. */
  pages: readonly Page[];
  /** Blocks that stand on every page. */
  everywhere: readonly Block[];
  forms: readonly Form[];
}
