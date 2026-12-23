import { render } from "svelte/server";
import { expect, it } from "vitest";
import NotFound from "../src/routes/404/+page.svelte";
import { elements } from "./html.ts";

it("the page for unknown addresses says 404", () => {
  const { head, body } = render(NotFound);
  expect(elements(head, "title")).toMatchObject([{ text: "404" }]);
  expect(elements(body, "h1")).toMatchObject([{ text: "404" }]);
});
