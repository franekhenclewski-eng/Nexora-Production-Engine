import type { Handle } from "@sveltejs/kit/hooks";
import { defaultLocale, textDirection } from "./locales.ts";
import { localeOf } from "./params.ts";

/** Writes the language of the page into src/app.html. */
export const handle: Handle = ({ event, resolve }) => {
  const locale = localeOf(event.params.locale) ?? defaultLocale;
  return resolve(event, {
    transformPageChunk: ({ html }) => html.replace("%lang%", locale).replace("%dir%", textDirection(locale)),
  });
};
