import { localePath } from "../../locales.ts";
import { locales } from "../../site.ts";
import type { EntryGenerator } from "./$types";

/** One start page per language; the first language has no folder. */
export const entries: EntryGenerator = () => locales.map((locale) => ({ locale: localePath(locale).slice(1, -1) }));
