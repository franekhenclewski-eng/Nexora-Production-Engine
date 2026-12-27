import { mkdirSync, writeFileSync } from "node:fs";
import { type DefaultTreeAdapterTypes, parseFragment } from "parse5";
import { expect, it } from "vitest";
import * as classes from "../src/design/classes.ts";
import { textDirection } from "../src/locales.ts";
import { catalogue, namesIn, type Part, sampleLocales } from "./catalogue.ts";
import { emptyFigures, names, render } from "./render.ts";

/**
 * What every component writes: the same file, and so the same markup, for every framework of NEXORA. In place of a class
 * stands its name in src/design/classes.ts.
 */
const contract: [part: Exclude<Part, string>, html: string][] = [
  [["Button", {}, ["T"]], `<button class="button.primary" type="submit">T</button>`],
  [["Button", { look: "secondary", type: "button", disabled: true, "data-x": "1" }, ["T"]], `<button class="button.secondary" data-x="1" disabled type="button">T</button>`],
  [["Link", { href: "/a/", hreflang: "pl" }, ["T"]], `<a class="link" href="/a/" hreflang="pl">T</a>`],
  [["Link", { href: "https://example.com/", look: "primary", rel: "external" }, ["T"]], `<a class="button.primary" href="https://example.com/" rel="external">T</a>`],
  [["Link", { href: "/a.pdf", download: true }, ["T"]], `<a class="link" download="" href="/a.pdf">T</a>`],
  [["Link", { href: "/a.pdf", download: "b.pdf" }, ["T"]], `<a class="link" download="b.pdf" href="/a.pdf">T</a>`],
  [["Link", { href: "/a.pdf", download: "" }, ["T"]], `<a class="link" download="" href="/a.pdf">T</a>`],
  [["Link", { href: "/a/", download: false }, ["T"]], `<a class="link" href="/a/">T</a>`],
  [["Heading", { level: 1 }, ["T"]], `<h1 class="heading.1">T</h1>`],
  [["Heading", { level: 2, id: "a" }, ["T"]], `<h2 class="heading.2" id="a">T</h2>`],
  [["Heading", { level: 3 }, ["T"]], `<h3 class="heading.3">T</h3>`],
  [["Heading", { level: 4 }, ["T"]], `<h4 class="heading.4">T</h4>`],
  [["Section", { "aria-labelledby": "a" }, ["T"]], `<section aria-labelledby="a" class="section.plain"><div class="section.inner.section">T</div></section>`],
  [["Section", { tone: "muted" }, ["T"]], `<section class="section.muted"><div class="section.inner.section">T</div></section>`],
  [["Section", { as: "footer", tone: "brand" }, ["T"]], `<footer class="section.brand"><div class="section.inner.footer">T</div></footer>`],
  [["Stack", {}, ["T"]], `<div class="stack.normal">T</div>`],
  [["Stack", { as: "ul", gap: "tight" }, [["li", {}, ["T"]]]], `<ul class="stack.tight" role="list"><li>T</li></ul>`],
  [["Stack", { as: "ul", role: "group" }, [["li", {}, ["T"]]]], `<ul class="stack.normal" role="group"><li>T</li></ul>`],
  [["Grid", { as: "ul" }, [["li", {}, ["T"]]]], `<ul class="grid.cards" role="list"><li>T</li></ul>`],
  ...["halves", "compact", "side"].map((columns): [Exclude<Part, string>, string] => [["Grid", { columns }, ["T"]], `<div class="grid.${columns}">T</div>`]),
  [["Cluster", { as: "ul" }, [["li", {}, ["T"]]]], `<ul class="cluster" role="list"><li>T</li></ul>`],
  [["Text", {}, ["T"]], `<p class="text.body">T</p>`],
  [["Text", { look: "lead" }, ["T"]], `<p class="text.lead">T</p>`],
  [["Text", { look: "note" }, ["T"]], `<p class="text.note">T</p>`],
  [["Text", { look: "figure" }, ["T"]], `<p class="text.figure">T</p>`],
  [["Badge", { id: "a" }, ["T"]], `<span class="badge" id="a">T</span>`],
  [["Prose", {}, [["h2", {}, ["T"]]]], `<div class="prose"><h2>T</h2></div>`],
  [["Figure", { caption: "C" }, [["b", {}, ["T"]]]], `<figure class="figure.root"><div class="figure.wide"><b>T</b></div><figcaption class="figure.caption">C</figcaption></figure>`],
  ...["square", "tall", "whole"].map((shape): [Exclude<Part, string>, string] => [
    ["Figure", { shape }, ["T"]],
    `<figure class="figure.root"><div class="figure.${shape}">T</div></figure>`,
  ]),
  [
    ["Figure", { image: { src: "/a.jpg", alt: "A", width: 4, height: 3 } }],
    `<figure class="figure.root"><div class="figure.wide"><img alt="A" height="3" loading="lazy" src="/a.jpg" width="4"></div></figure>`,
  ],
  [
    // A picture that is there counts more than the note that it is missing.
    ["Figure", { image: { src: "/a.jpg", decorative: true, width: 4, height: 3 }, eager: true, shape: "whole", caption: "C", missing: { id: "a", text: "T" } }],
    `<figure class="figure.root"><div class="figure.whole"><img alt="" height="3" loading="eager" src="/a.jpg" width="4"></div><figcaption class="figure.caption">C</figcaption></figure>`,
  ],
  [["Figure", { missing: { id: "a", text: "T" }, caption: "C" }], `<figure class="figure.root"><div class="figure.missing.wide" data-missing-asset="a">T</div><figcaption class="figure.caption">C</figcaption></figure>`],
  // It cannot know what its content will show, so the note replaces that.
  [["Figure", { missing: { id: "a", text: "T" } }, [["b", {}, ["B"]]]], `<figure class="figure.root"><div class="figure.missing.wide" data-missing-asset="a">T</div></figure>`],
  ...["square", "tall", "whole"].map((shape): [Exclude<Part, string>, string] => [
    ["Figure", { missing: { id: "a", text: "T" }, shape }],
    `<figure class="figure.root"><div class="figure.missing.${shape}" data-missing-asset="a">T</div></figure>`,
  ]),
  [
    ["Card", { title: "T", level: 3 }, [["p", {}, ["B"]]]],
    `<article class="card.root.normal"><div class="card.body.normal"><h3 class="heading.4">T</h3><p>B</p></div></article>`,
  ],
  [
    ["Card", { title: "T", level: 2, href: "/a/" }, [], [["figure", {}, ["M"]]]],
    `<article class="card.root.normal"><figure>M</figure><div class="card.body.normal"><h2 class="heading.4"><a class="card.link" href="/a/">T</a></h2></div></article>`,
  ],
  [["Card", { title: "T", level: 3, size: "compact" }], `<article class="card.root.compact"><div class="card.body.compact"><h3 class="card.compactTitle">T</h3></div></article>`],
  [["Rows", { items: [] }], ""],
  [
    // Two rows may have the same label.
    ["Rows", { items: [{ label: "L", value: "V" }, { label: "L", value: "W", note: "N" }] }],
    `<dl class="rows.root"><div class="rows.row"><dt class="rows.label">L</dt><dd>V</dd></div>` +
      `<div class="rows.row"><dt class="rows.label">L</dt><dd>W</dd><dd class="rows.note">N</dd></div></dl>`,
  ],
  [["Accordion", { title: "T" }, [["p", {}, ["B"]]]], `<details class="accordion.root"><summary class="accordion.title">T</summary><div class="accordion.body"><p>B</p></div></details>`],
  [["Accordion", { title: "T", open: true, name: "n" }, ["B"]], `<details class="accordion.root" name="n" open><summary class="accordion.title">T</summary><div class="accordion.body">B</div></details>`],
  [["Notice", {}, ["T"]], `<div class="notices.info">T</div>`],
  [["Notice", { tone: "success" }, ["T"]], `<div class="notices.success" role="status">T</div>`],
  [["Notice", { tone: "error", id: "a" }, ["T"]], `<div class="notices.error" id="a" role="alert">T</div>`],
  [["Notice", { tone: "error", role: "status" }, ["T"]], `<div class="notices.error" role="status">T</div>`],
  [
    ["Input", { name: "n", label: "L" }],
    `<div class="field.root"><label class="field.label" for="n">L</label><input class="field.control" id="n" name="n" type="text"></div>`,
  ],
  [
    ["Input", { name: "n", id: "i", label: "L", hint: "H", error: "E", type: "email", value: "V", autocomplete: "email", maxlength: 9, required: true }],
    `<div class="field.root"><label class="field.label" for="i">L</label><p class="text.note" id="i-hint">H</p>` +
      `<input aria-describedby="i-error i-hint" aria-invalid="true" autocomplete="email" class="field.control" id="i" maxlength="9" name="n" required type="email" value="V">` +
      `<p class="field.error" id="i-error">E</p></div>`,
  ],
  [
    ["Input", { name: "a  b", label: "L", hint: "H" }],
    `<div class="field.root"><label class="field.label" for="a-b">L</label><p class="text.note" id="a-b-hint">H</p><input aria-describedby="a-b-hint" class="field.control" id="a-b" name="a  b" type="text"></div>`,
  ],
  [
    ["Textarea", { name: "n", label: "L", hint: "H", required: true, value: "V\n<b>" }],
    `<div class="field.root"><label class="field.label" for="n">L</label><p class="text.note" id="n-hint">H</p>` +
      `<textarea aria-describedby="n-hint" class="field.control" id="n" name="n" required rows="5">V\n&lt;b></textarea></div>`,
  ],
  // A browser leaves out the first line break of a <textarea>. The second value is one as a form sends it.
  ...["\nV", "\r\nV"].map((value): [Exclude<Part, string>, string] => [
    ["Textarea", { name: "n", label: "L", value }],
    `<div class="field.root"><label class="field.label" for="n">L</label><textarea class="field.control" id="n" name="n" rows="5">\n\nV</textarea></div>`,
  ]),
  [
    ["Select", { name: "n", label: "L", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], value: "b" }],
    `<div class="field.root"><label class="field.label" for="n">L</label><select class="field.select" id="n" name="n"><option value="a">A</option><option selected value="b">B</option></select></div>`,
  ],
  [
    ["Select", { name: "n", label: "L", options: [{ value: "a", label: "A" }], error: "E", required: true }],
    `<div class="field.root"><label class="field.label" for="n">L</label><select aria-describedby="n-error" aria-invalid="true" class="field.select" id="n" name="n" required><option value="a">A</option></select>` +
      `<p class="field.error" id="n-error">E</p></div>`,
  ],
  [
    ["Checkbox", { name: "n", id: "i", required: true, hint: "H", error: "E" }, ["T"]],
    `<div class="field.choice"><input aria-describedby="i-error i-hint" aria-invalid="true" class="field.checkbox" id="i" name="n" required type="checkbox">` +
      `<div class="field.root"><label for="i">T</label><p class="text.note" id="i-hint">H</p><p class="field.error" id="i-error">E</p></div></div>`,
  ],
  [
    ["Checkbox", { name: "n", checked: true }, ["T"]],
    `<div class="field.choice"><input checked class="field.checkbox" id="n" name="n" type="checkbox"><div class="field.root"><label for="n">T</label></div></div>`,
  ],
  [
    ["Header", { name: "N", home: "/" }],
    `<header class="header.root"><div class="header.bar"><a class="header.name" href="/"><bdi>N</bdi></a></div></header>`,
  ],
  [
    ["Header", { name: "N", home: "/", current: "/b/", navigation: { label: "L", menu: "M", skip: "S", items: [{ href: "/a/", label: "A" }, { href: "/b/", label: "B" }] } }],
    `<header class="header.root"><a class="header.skip" href="#main">S</a><div class="header.bar"><a class="header.name" href="/"><bdi>N</bdi></a>` +
      `<nav aria-label="L" class="header.navigation"><details class="header.menu"><summary class="header.button">M</summary></details><ul class="header.items" role="list">` +
      `<li><a class="header.item" href="/a/">A</a></li><li><a aria-current="page" class="header.item" href="/b/">B</a></li></ul></nav></div></header>`,
  ],
  [
    ["Header", { name: "N", home: "/", current: "/c/", navigation: { label: "L", menu: "M", skip: "S", items: [{ href: "/a/", label: "A" }] } }],
    `<header class="header.root"><a class="header.skip" href="#main">S</a><div class="header.bar"><a class="header.name" href="/"><bdi>N</bdi></a>` +
      `<nav aria-label="L" class="header.navigation"><details class="header.menu"><summary class="header.button">M</summary></details><ul class="header.items" role="list">` +
      `<li><a class="header.item" href="/a/">A</a></li></ul></nav></div></header>`,
  ],
];

/** What a client writes is text, also where it looks like markup. */
const TEXT = `</textarea><b title='1'>"2" &amp; 3</b>`;
const texts: [name: string, write: (text: string) => Part][] = [
  ["children", (text) => ["Text", {}, [text]]],
  ["the title of a card", (title) => ["Card", { title, level: 2 }]],
  ["the title of a card with an address", (title) => ["Card", { title, level: 2, href: "/a/" }]],
  ["a caption", (caption) => ["Figure", { caption }, ["M"]]],
  ["the text of a picture", (alt) => ["Figure", { image: { src: "/a.jpg", alt, width: 4, height: 3 } }]],
  ["the text for a missing picture", (text) => ["Figure", { missing: { id: "a", text } }]],
  ["rows", (text) => ["Rows", { items: [{ label: text, value: text, note: text }] }]],
  ["the title of an accordion", (title) => ["Accordion", { title }]],
  ["the name of the site", (name) => ["Header", { name, home: "/" }]],
  ["a navigation", (text) => ["Header", { name: "N", home: "/", navigation: { label: text, menu: text, skip: text, items: [{ href: "/a/", label: text }] } }]],
  ["an input", (text) => ["Input", { name: "n", label: text, hint: text, error: text, value: text }]],
  ["a textarea", (text) => ["Textarea", { name: "n", label: text, value: text }]],
  ["a select", (text) => ["Select", { name: "n", label: "L", options: [{ value: text, label: text }] }]],
  ["a checkbox", (text) => ["Checkbox", { name: "n", hint: text, error: text }, [text]]],
];

const escaped = (text: string): string => text.replaceAll("<", "&lt;");

/** Every class of src/design/classes.ts with its name there, such as "button.primary". */
const namesOf = (value: unknown, name: string): [look: string, name: string][] =>
  typeof value === "string" ? [[value, name]] : Object.entries(value as object).flatMap(([key, inner]) => namesOf(inner, name ? `${name}.${key}` : key));
const looks = namesOf({ ...classes }, "");
const nameOf = new Map(looks);

/** The markup with sorted attributes and the names of the classes, and without comments and the spaces between elements. */
function normal(html: string): string {
  // The parser keeps the first of two attributes with the same name, as a browser does, and only says so here.
  const twice: string[] = [];
  const write = (node: DefaultTreeAdapterTypes.ChildNode): string => {
    if ("value" in node) return node.value.trim() === "" ? "" : escaped(node.value);
    if (!("tagName" in node)) return "";
    const attributes = node.attrs.map(({ name, value }) => ` ${name}="${escaped(name === "class" ? (nameOf.get(value) ?? value) : value)}"`);
    return `<${node.tagName}${attributes.sort().join("")}>${node.childNodes.map(write).join("")}</${node.tagName}>`;
  };
  const { childNodes } = parseFragment(html, { onParseError: ({ code, startOffset }) => void (code === "duplicate-attribute" && twice.push(html.slice(0, startOffset))) });
  expect(twice, "an attribute is written twice").toEqual([]);
  return childNodes.map(write).join("");
}
const looksIn = (html: string): string[] => [...new Set([...html.matchAll(/ class="([^"]*)"/g)].map(([, name = ""]) => name))].sort();

it.each(contract)("%j", async (part, html) => {
  expect(normal(await render([part]))).toBe(normal(html));
});

it.each<[name: string, props?: object, children?: Part[]]>([["Input"], ["Textarea"], ["Select", { options: [] }], ["Checkbox", {}, ["T"]]])(
  "%s: what a page says about the control is added to the hint, and an error counts more",
  async (name, props, children) => {
    const said = async (given: object): Promise<string[]> => {
      const html = normal(await render([[name, { name: "n", label: "L", ...props, ...given }, children]]));
      return [...html.matchAll(/ (aria-[^>]*?) class="field\.(?:control|select|checkbox)"/g)].map(([, attributes = ""]) => attributes);
    };
    expect(await said({ "aria-describedby": "x", "aria-invalid": "true" })).toEqual(['aria-describedby="x" aria-invalid="true"']);
    expect(await said({ "aria-describedby": "x", "aria-invalid": false, hint: "H", error: "E" })).toEqual(['aria-describedby="n-error n-hint x" aria-invalid="true"']);
  },
);

it.each(texts)("%s stays a text", async (_, write) => {
  const plain = normal(await render([write("WORD")]));
  expect(plain).toContain("WORD");
  expect(normal(await render([write(TEXT)]))).toBe(plain.replaceAll("WORD", escaped(TEXT)));
});

const file = { src: "/a.jpg", width: 4, height: 3 };
it.each<[what: string, image: object, reason: string]>([
  ["without a text", file, "a text that says what it shows"],
  ["with an empty text", { ...file, alt: " " }, "a text that says what it shows"],
  ["for decoration, with a text", { ...file, alt: "A", decorative: true }, "a text that says what it shows"],
  ["without a size", { src: "/a.jpg", alt: "A" }, "its width and height"],
  ["without a height", { ...file, alt: "A", height: 0 }, "its width and height"],
])("a picture %s is refused with its address", async (_, image, reason) => {
  const written = render([["Figure", { image }]]);
  await expect(written).rejects.toThrow("/a.jpg");
  await expect(written).rejects.toThrow(reason);
});

it.each<[what: string, address: object]>([["without an address", {}], ["with an empty address", { src: "" }], ["with a blank address", { src: " " }]])(
  "a picture %s is refused with its text",
  async (_, address) => {
    await expect(render([["Figure", { image: { width: 4, height: 3, alt: "A", ...address } }]])).rejects.toThrow('The picture with the text "A" needs its address');
  },
);

it.each<[what: string, missing: object]>([["without a text", { id: "a" }], ["with a blank text", { id: "a", text: " " }], ["without an id", { id: "", text: "T" }]])(
  "a missing picture %s is refused",
  async (_, missing) => {
    await expect(render([["Figure", { missing }]])).rejects.toThrow("needs an id and a text that says what has to be shown");
  },
);

it.each<[what: string, props: Record<string, unknown>]>([["without properties", {}], ["whose image is null", { image: null }], ["whose image is undefined", { image: undefined }], ["with a caption alone", { caption: "C" }]])(
  "a Figure %s is refused",
  async (_, props) => {
    await expect(render([["Figure", props]])).rejects.toThrow(/^The Figure with the caption "C?" has no picture\. .*"missing"/);
  },
);

it.each(emptyFigures)("a Figure around a condition that leaves %s is refused", async (_, written) => {
  await expect(written()).rejects.toThrow('has no picture. Give it one as "image" or as its content, or keep its place with "missing".');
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

it("every component has its markup in the contract", () => {
  expect(components.length).toBeGreaterThan(0);
  expect([...new Set(namesIn(contract.map(([part]) => part)))].sort()).toEqual(components);
});

it("every look has its markup in the contract", () => {
  expect(looksIn(contract.map(([, html]) => html).join(""))).toEqual([...nameOf.values()].sort());
});

it("every component stands in the catalogue", () => {
  expect([...new Set(namesIn(catalogue("en")))].sort()).toEqual(components);
});

it.each(sampleLocales)("the catalogue shows every look of src/design/classes.ts, and no other: %s", async (locale) => {
  const html = await render(catalogue(locale));
  // First of all for the harness, which shows it in the styles of the built site.
  mkdirSync(".harness/catalogue", { recursive: true });
  writeFileSync(`.harness/catalogue/${locale}.html`, `<html lang="${locale}" dir="${textDirection(locale)}"><body>${html}</body></html>\n`);
  // Written like another one, a look that nobody shows would not be missed.
  expect(nameOf.size).toBe(looks.length);
  expect(looksIn(normal(html))).toEqual([...nameOf.values()].sort());
});
