import type { Page } from "./types.ts";

/**
 * The variable that opens every page, and its one value that does. It is for a look at such pages on your own computer: on a server that
 * others reach, it would show them to everybody. src/env.ts and .env.example name it on a site that has such pages.
 */
export const TRIAL = { variable: "OPEN_CLOSED_PAGES", value: "only-on-this-computer" } as const;

/** Next.js has this file in two bundles, and the log needs one line. */
const TOLD = Symbol.for("nexora.closed-pages-are-open");

/**
 * Whether the server may show a page to this visitor. Every route that makes a page for a request asks it, where the view is made
 * (viewFor in view.ts). Nothing lets single visitors in yet, so a page that is not for everybody is closed to all: also when `trial`, the
 * value of the variable, is missing, empty or any other than the one above, and for an access that nobody knows.
 */
export function mayBeShown({ access }: Pick<Page, "access">, trial: unknown): boolean {
  if (access === "public") return true;
  if (trial !== TRIAL.value) return false;
  const told = globalThis as { [TOLD]?: boolean };
  if (!told[TOLD]) console.warn(`${TRIAL.variable} is set: this server shows the pages that are not for everybody to whoever asks for them. Never set it where others reach the site.`);
  told[TOLD] = true;
  return true;
}
