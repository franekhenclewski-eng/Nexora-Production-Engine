import { mkdirSync, writeFileSync } from "node:fs";
import { type DefaultTreeAdapterTypes, parseFragment } from "parse5";
import { expect, it } from "vitest";
import * as classes from "../src/design/classes.ts";
import { textDirection } from "../src/locales.ts";
import { catalogue, namesIn, type Part, sampleLocales } from "./catalogue.ts";
import { names, render } from "./render.ts";

/**
 * What every component writes: the same file, and so the same markup, for every framework of NEXORA. The attributes stand
 * in the order of their names, without class; the look has tests of its own below.
 */
const contract: [part: Exclude<Part, string>, html: string][] = [
  [["Button", {}, ["T"]], `<button type="submit">T</button>`],
  [["Button", { type: "button", disabled: true, "data-x": "1" }, ["T"]], `<button data-x="1" disabled type="button">T</button>`],
  [["Link", { href: "/a/", hreflang: "pl" }, ["T"]], `<a href="/a/" hreflang="pl">T</a>`],
  [["Link", { href: "https://example.com/", look: "primary", rel: "external" }, ["T"]], `<a href="https://example.com/" rel="external">T</a>`],
  [["Heading", { level: 2, id: "a" }, ["T"]], `<h2 id="a">T</h2>`],
  [["Section", { "aria-labelledby": "a" }, ["T"]], `<section aria-labelledby="a"><div>T</div></section>`],
  [["Section", { as: "footer", tone: "brand" }, ["T"]], `<footer><div>T</div></footer>`],
  [["Stack", {}, ["T"]], `<div>T</div>`],
  [["Stack", { as: "ul" }, [["li", {}, ["T"]]]], `<ul role="list"><li>T</li></ul>`],
  [["Grid", { as: "ul" }, [["li", {}, ["T"]]]], `<ul role="list"><li>T</li></ul>`],
  [["Cluster", { as: "ul" }, [["li", {}, ["T"]]]], `<ul role="list"><li>T</li></ul>`],
  [["Text", { look: "note" }, ["T"]], `<p>T</p>`],
  [["Prose", {}, [["h2", {}, ["T"]]]], `<div><h2>T</h2></div>`],
  [["Figure", { caption: "C" }, [["b", {}, ["T"]]]], `<figure><div><b>T</b></div><figcaption>C</figcaption></figure>`],
  [["Card", { title: "T", level: 3 }, [["p", {}, ["B"]]]], `<article><div><h3>T</h3><p>B</p></div></article>`],
  [["Card", { title: "T", level: 2, href: "/a/" }, [], [["figure", {}, ["M"]]]], `<article><figure>M</figure><div><h2><a href="/a/">T</a></h2></div></article>`],
  [["Notice", {}, ["T"]], `<div>T</div>`],
  [["Notice", { tone: "success" }, ["T"]], `<div role="status">T</div>`],
  [["Notice", { tone: "error", id: "a" }, ["T"]], `<div id="a" role="alert">T</div>`],
  [["Input", { name: "n", label: "L" }], `<div><label for="n">L</label><input id="n" name="n" type="text"></div>`],
  [
    ["Input", { name: "n", id: "i", label: "L", hint: "H", error: "E", type: "email", value: "V", autocomplete: "email", maxlength: 9, required: true }],
    `<div><label for="i">L</label><p id="i-hint">H</p><input aria-describedby="i-error i-hint" aria-invalid="true" autocomplete="email" id="i" maxlength="9" name="n" required type="email" value="V"><p id="i-error">E</p></div>`,
  ],
  [
    ["Textarea", { name: "n", label: "L", hint: "H", required: true, value: "V\n<b>" }],
    `<div><label for="n">L</label><p id="n-hint">H</p><textarea aria-describedby="n-hint" id="n" name="n" required rows="5">V\n&lt;b></textarea></div>`,
  ],
  [
    ["Select", { name: "n", label: "L", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], value: "b" }],
    `<div><label for="n">L</label><select id="n" name="n"><option value="a">A</option><option selected value="b">B</option></select></div>`,
  ],
  [
    ["Select", { name: "n", label: "L", options: [{ value: "a", label: "A" }], error: "E", required: true }],
    `<div><label for="n">L</label><select aria-describedby="n-error" aria-invalid="true" id="n" name="n" required><option value="a">A</option></select><p id="n-error">E</p></div>`,
  ],
  [
    ["Checkbox", { name: "n", id: "i", required: true, hint: "H", error: "E" }, ["T"]],
    `<div><input aria-describedby="i-error i-hint" aria-invalid="true" id="i" name="n" required type="checkbox"><div><label for="i">T</label><p id="i-hint">H</p><p id="i-error">E</p></div></div>`,
  ],
  [["Checkbox", { name: "n", checked: true }, ["T"]], `<div><input checked id="n" name="n" type="checkbox"><div><label for="n">T</label></div></div>`],
  [["Header", { name: "N", home: "/" }], `<header><div><a href="/"><bdi>N</bdi></a></div></header>`],
  [
    ["Header", { name: "N", home: "/", current: "/b/", navigation: { label: "L", menu: "M", skip: "S", items: [{ href: "/a/", label: "A" }, { href: "/b/", label: "B" }] } }],
    `<header><a href="#main">S</a><div><a href="/"><bdi>N</bdi></a><nav aria-label="L"><details><summary>M</summary></details>` +
      `<ul role="list"><li><a href="/a/">A</a></li><li><a aria-current="page" href="/b/">B</a></li></ul></nav></div></header>`,
  ],
  [
    ["Header", { name: "N", home: "/", current: "/c/", navigation: { label: "L", menu: "M", skip: "S", items: [{ href: "/a/", label: "A" }] } }],
    `<header><a href="#main">S</a><div><a href="/"><bdi>N</bdi></a><nav aria-label="L"><details><summary>M</summary></details><ul role="list"><li><a href="/a/">A</a></li></ul></nav></div></header>`,
  ],
];

/** What a client writes is text, also where it looks like markup. */
const TEXT = `</textarea><b title='1'>"2" &amp; 3</b>`;
const texts: [name: string, write: (text: string) => Part][] = [
  ["children", (text) => ["Text", {}, [text]]],
  ["the title of a card", (title) => ["Card", { title, level: 2 }]],
  ["the title of a card with an address", (title) => ["Card", { title, level: 2, href: "/a/" }]],
  ["a caption", (caption) => ["Figure", { caption }, ["M"]]],
  ["the name of the site", (name) => ["Header", { name, home: "/" }]],
  ["a navigation", (text) => ["Header", { name: "N", home: "/", navigation: { label: text, menu: text, skip: text, items: [{ href: "/a/", label: text }] } }]],
  ["an input", (text) => ["Input", { name: "n", label: text, hint: text, error: text, value: text }]],
  ["a textarea", (text) => ["Textarea", { name: "n", label: text, value: text }]],
  ["a select", (text) => ["Select", { name: "n", label: "L", options: [{ value: text, label: text }] }]],
  ["a checkbox", (text) => ["Checkbox", { name: "n", hint: text, error: text }, [text]]],
];

const escaped = (text: string): string => text.replaceAll("<", "&lt;");

/** The markup with sorted attributes, and without class, comments and the spaces between elements. */
function normal(html: string): string {
  const write = (node: DefaultTreeAdapterTypes.ChildNode): string => {
    if ("value" in node) return node.value.trim() === "" ? "" : escaped(node.value);
    if (!("tagName" in node)) return "";
    const attributes = node.attrs.filter(({ name }) => name !== "class").map(({ name, value }) => ` ${name}="${escaped(value)}"`);
    return `<${node.tagName}${attributes.sort().join("")}>${node.childNodes.map(write).join("")}</${node.tagName}>`;
  };
  return parseFragment(html).childNodes.map(write).join("");
}

it.each(contract)("%j", async (part, html) => {
  expect(normal(await render([part]))).toBe(normal(html));
});

it.each(texts)("%s stays a text", async (_, write) => {
  const plain = normal(await render([write("WORD")]));
  expect(plain).toContain("WORD");
  expect(normal(await render([write(TEXT)]))).toBe(plain.replaceAll("WORD", escaped(TEXT)));
});

it("fields of the same name on one page have ids of their own", async () => {
  const given = { name: "n", label: "L", hint: "H", error: "E" };
  const html = await render([
    ["Input", given],
    ["Input", { ...given, id: "a" }],
    ["Textarea", { ...given, id: "b" }],
    ["Select", { ...given, id: "c", options: [] }],
    ["Checkbox", { name: "n", hint: "H", error: "E", id: "d" }, ["L"]],
  ]);
  const values = (attribute: string): string[] => [...html.matchAll(new RegExp(` ${attribute}="([^"]*)"`, "g"))].flatMap(([, value = ""]) => value.split(" "));
  const ids = values("id").sort();
  expect(ids).toHaveLength(15);
  expect(new Set(ids).size).toBe(15);
  // Each control has a label, a hint and an error, and none of another one.
  expect([...values("for"), ...values("aria-describedby")].sort()).toEqual(ids);
});

// Header is made of parts, and has no attribute of its own to pass on.
const attributed = [...new Map(contract.map(([part]) => [part[0], part])).values()].filter(([name]) => name !== "Header");
it.each(attributed.map((part) => ({ part })))("$part.0 passes on an attribute once", async ({ part: [name, props, children, media] }) => {
  const html = await render([[name, { ...props, "data-passed": "1" }, children, media] as Part]);
  expect(html.split(' data-passed="1"')).toHaveLength(2);
});

// Field is the inner frame of Input, Textarea and Select.
const components = names.filter((name) => name !== "Field").sort();

it("every component has its markup in the contract, and stands in the catalogue", () => {
  expect(components.length).toBeGreaterThan(0);
  expect([...new Set(namesIn(contract.map(([part]) => part)))].sort()).toEqual(components);
  expect([...new Set(namesIn(catalogue("en")))].sort()).toEqual(components);
});

it.each(sampleLocales)("the catalogue shows every look of src/design/classes.ts, and no other: %s", async (locale) => {
  const html = await render(catalogue(locale));
  // First of all for the harness, which shows it in the styles of the built site.
  mkdirSync(".harness/catalogue", { recursive: true });
  writeFileSync(`.harness/catalogue/${locale}.html`, `<html lang="${locale}" dir="${textDirection(locale)}"><body>${html}</body></html>\n`);
  const looksIn = (value: unknown): string[] => (typeof value === "string" ? [value] : Object.values(value as object).flatMap(looksIn));
  const looks = looksIn({ ...classes }).sort();
  // Written like another one, a look that nobody shows would not be missed.
  expect(new Set(looks).size).toBe(looks.length);
  const shown = [...html.matchAll(/ class="([^"]*)"/g)].map(([, value = ""]) => value.replaceAll("&amp;", "&").replaceAll("&gt;", ">"));
  expect([...new Set(shown)].sort()).toEqual(looks);
});
