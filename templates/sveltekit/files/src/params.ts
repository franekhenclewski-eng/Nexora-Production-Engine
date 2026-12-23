import { defineParams } from "@sveltejs/kit/params";
import { localePath } from "./locales.ts";
import { locales } from "./site.ts";

/** The language at this part of an address: "pt-BR" for "pt-br". The first language has none, as it stands at "/". */
export function localeOf(segment: string | undefined): string | undefined {
  return locales.find((locale) => localePath(locale) === `/${segment}/`);
}

export const params = defineParams({
  locale: (segment) => (localeOf(segment) ? segment : undefined),
});
