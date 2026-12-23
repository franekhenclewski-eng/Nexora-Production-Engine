import { readFileSync } from "node:fs";
import type { Handle } from "@sveltejs/kit/hooks";
import { expect, it } from "vitest";
import { handle } from "../src/hooks.server.ts";
import { localePath, textDirection } from "../src/locales.ts";
import { locales } from "../src/site.ts";

it.each(locales)("a page states its language and direction: %s", async (locale) => {
  const html = readFileSync("src/app.html", "utf8");
  const event = { params: { locale: localePath(locale).slice(1, -1) || undefined } } as Parameters<Handle>[0]["event"];
  const response = await handle({
    event,
    resolve: async (_, options) => new Response(await options?.transformPageChunk?.({ html, done: true })),
  });
  expect(await response.text()).toContain(`<html lang="${locale}" dir="${textDirection(locale)}">`);
});
