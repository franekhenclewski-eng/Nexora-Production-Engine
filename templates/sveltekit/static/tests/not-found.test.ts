import { render } from "svelte/server";
import { expect, it } from "vitest";
import NotFound from "../src/routes/404/+page.svelte";
import { structure } from "../src/structure/pages.ts";
import { notFoundView } from "../src/structure/view.ts";
import { elements, shown } from "./html.ts";

it("the page for unknown addresses says so in every language", () => {
  const view = notFoundView(structure, "/404");
  const { head, body } = render(NotFound, { props: { data: { view }, params: {} } });
  expect(elements(head, "title")).toMatchObject([{ text: shown(view.title) }]);
  const [first, ...others] = view.parts.map(({ title }) => title);
  expect(["h1", "h2"].map((level) => elements(body, level).map(({ text }) => text))).toEqual([[first], others]);
});
