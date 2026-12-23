import { languageName, textDirection } from "../locales.ts";
import { locales } from "../site.ts";
import type { LayoutServerLoad } from "./$types";

/** Stands here and not in +layout.svelte, because that also runs in the browser, which would write other names. */
export const load = (() => ({
  languages: locales.map((locale) => ({ locale, name: languageName(locale), dir: textDirection(locale) })),
})) satisfies LayoutServerLoad;
