import { readFileSync } from "node:fs";
import type { Handle } from "@sveltejs/kit/hooks";
import { expect, it } from "vitest";
import { handle } from "../src/hooks.server.ts";
import { localePath, textDirection } from "../src/locales.ts";
import { locales } from "../src/site.ts";

it.each(locales)("a page states its language and direction, also where no page is: %s", async (locale) => {
  const html = readFileSync("src/app.html", "utf8");
  const start = localePath(locale);
  const encoded = start.replace(/[a-z]/, (letter) => `%${letter.charCodeAt(0).toString(16)}`);
  for (const address of [start, encoded, `${start}no-such-page/`]) {
    const event = { url: new URL(address, "https://example.com") } as Parameters<Handle>[0]["event"];
    const response = await handle({
      event,
      resolve: async (_, options) => new Response(await options?.transformPageChunk?.({ html, done: true })),
    });
    expect(await response.text()).toContain(`<html lang="${locale}" dir="${textDirection(locale)}">`);
  }
});
