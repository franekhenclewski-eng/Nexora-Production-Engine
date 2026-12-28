import type { Handle } from "@sveltejs/kit/hooks";
import { textDirection } from "./locales.ts";
import { localeAt, requestedAddress } from "./structure/addresses.ts";

/** Writes the language of the page into src/app.html. */
export const handle: Handle = ({ event, resolve }) => {
  const locale = localeAt(requestedAddress(event.url.pathname));
  return resolve(event, {
    transformPageChunk: ({ html }) => html.replace("%lang%", locale).replace("%dir%", textDirection(locale)),
  });
};
