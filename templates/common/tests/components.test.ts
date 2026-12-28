import { mkdirSync, writeFileSync } from "node:fs";
import { type DefaultTreeAdapterTypes, parseFragment } from "parse5";
import { expect, it } from "vitest";
import * as classes from "../src/design/classes.ts";
import { textDirection } from "../src/locales.ts";
import { catalogue, namesIn, type Part, sampleLocales } from "./catalogue.ts";
import { emptyFigures, names, render } from "./render.ts";

const pagesOf = (count: number) => Array.from({ length: count }, (_, index) => ({ href: `/${index + 1}/`, label: String(index + 1) }));
/** The markup of the pages that are written here, with the current one in brackets, and P and N for the page before and the next. */
const paginationOf = (shown: string, current: number): string => {
  const entries = shown.split(" ").filter((entry) => !/[PN]/.test(entry)).map((entry) => {
    const [page] = /\d+/.exec(entry) ?? [];
    return page === undefined ? `<li aria-hidden="true" class="pagination.gap">…</li>` : `<li><a ${entry === page ? "" : 'aria-current="page" '}class="pagination.page" href="/${page}/">${page}</a></li>`;
  });
  const step = (sign: string, place: number, rel: string): string => (shown.includes(sign) ? `<a class="button.secondary" href="/${place}/" rel="${rel}">${sign}</a>` : "");
  return `<nav aria-label="L" class="pagination.root"><ul class="pagination.pages" role="list">${entries.join("")}</ul><div class="pagination.steps">${step("P", current - 1, "prev")}${step("N", current + 1, "next")}</div></nav>`;
};

type Column = [cells: string[], look: "text" | "long" | "number" | "crowded"];
/** The markup of a table from the cells of its columns and the look that each gets. The first one names the rows. */
const tableOf = (...columns: Column[]): [Exclude<Part, string>, string] => {
  const rows = (columns[0]?.[0] ?? []).map((_, row) => columns.map(([cells]) => cells[row] ?? ""));
  const isNumber = (look: string): boolean => look === "number" || look === "crowded";
  const head = columns.map(([, look]) => `<th class="table.head.${isNumber(look) ? "number" : look}" scope="col">A</th>`).join("");
  const body = rows.map((cells) => `<tr class="table.row">${cells
    .map((text, place) => {
      const shown = text === "" ? `<span class="table.empty">${EMPTY}</span>` : text;
      const look = columns[place]?.[1];
      return place === 0 ? `<th class="table.name.${look}" scope="row">${shown}</th>` : `<td class="table.cell.${look}">${shown}</td>`;
    })
    .join("")}</tr>`);
  return [
    ["Table", { caption: "C", empty: EMPTY, columns: columns.map(([, look]) => ({ label: "A", number: isNumber(look) })), rows }],
    `<div aria-label="C" class="table.root.${columns.length > 3 ? "many" : "few"}" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr>${head}</tr></thead><tbody>${body.join("")}</tbody></table></div>`,
  ];
};
/** For cells that say nothing: longer than any number, which must not count for the room of a column of numbers. */
const EMPTY = "W".repeat(39);
const times = (count: number, column: Column): Column[] => Array.from({ length: count }, () => column);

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
  [["Table", { caption: "C", columns: [{ label: "A" }], rows: [] }], ""],
  [
    // The look of a column comes from its cells: B holds a sentence.
    ["Table", { caption: "C", columns: [{ label: "A" }, { label: "B" }, { label: "N", number: true }], rows: [["a", "W".repeat(41), "1"], [{ text: "a", href: "/a/" }, " ", ""]], empty: "E", id: "i" }],
    `<div aria-label="C" class="table.root.few" id="i" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr><th class="table.head.text" scope="col">A</th><th class="table.head.long" scope="col">B</th><th class="table.head.number" scope="col">N</th></tr></thead><tbody>` +
      `<tr class="table.row"><th class="table.name.text" scope="row">a</th><td class="table.cell.long">${"W".repeat(41)}</td><td class="table.cell.number">1</td></tr>` +
      `<tr class="table.row"><th class="table.name.text" scope="row"><a class="link" href="/a/">a</a></th><td class="table.cell.long"><span class="table.empty">E</span></td><td class="table.cell.number"><span class="table.empty">E</span></td></tr>` +
      `</tbody></table></div>`,
  ],
  [
    ["Table", { caption: "C", columns: [{ label: "N", number: true }, { label: "A", names: true }], rows: [["1", "a"]] }],
    `<div aria-label="C" class="table.root.few" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr><th class="table.head.number" scope="col">N</th><th class="table.head.text" scope="col">A</th></tr></thead>` +
      `<tbody><tr class="table.row"><td class="table.cell.number">1</td><th class="table.name.text" scope="row">a</th></tr></tbody></table></div>`,
  ],
  [
    ["Table", { caption: "C", columns: [{ label: "N", number: true }], rows: [["1"]] }],
    `<div aria-label="C" class="table.root.few" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr><th class="table.head.number" scope="col">N</th></tr></thead><tbody><tr class="table.row"><th class="table.name.number" scope="row">1</th></tr></tbody></table></div>`,
  ],
  [
    ["Table", { caption: "C", columns: ["A", "B", "D", "E"].map((label) => ({ label })), rows: [["a", "b", "d", "e"]] }],
    `<div aria-label="C" class="table.root.many" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr>${["A", "B", "D", "E"].map((label) => `<th class="table.head.text" scope="col">${label}</th>`).join("")}</tr></thead>` +
      `<tbody><tr class="table.row"><th class="table.name.text" scope="row">a</th>${["b", "d", "e"].map((text) => `<td class="table.cell.text">${text}</td>`).join("")}</tr></tbody></table></div>`,
  ],
  // Ten letters without a space are a name, and eleven a sentence, also as the name of a row or a column.
  [
    ["Table", { caption: "C", columns: [{ label: "曜日" }, { label: "講座" }], rows: [["あ".repeat(10), "あ".repeat(11)]] }],
    `<div aria-label="C" class="table.root.few" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr><th class="table.head.text" scope="col">曜日</th><th class="table.head.long" scope="col">講座</th></tr></thead>` +
      `<tbody><tr class="table.row"><th class="table.name.text" scope="row">${"あ".repeat(10)}</th><td class="table.cell.long">${"あ".repeat(11)}</td></tr></tbody></table></div>`,
  ],
  [
    ["Table", { caption: "C", columns: [{ label: "展".repeat(11) }], rows: [["春"]] }],
    `<div aria-label="C" class="table.root.few" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr><th class="table.head.long" scope="col">${"展".repeat(11)}</th></tr></thead><tbody><tr class="table.row"><th class="table.name.long" scope="row">春</th></tr></tbody></table></div>`,
  ],
  // The name and five amounts take 12 and 5 times 12 letters of a sheet, which has 72. With one letter more in an amount they do not fit.
  ...(["number", "crowded"] as const).map((look): [Exclude<Part, string>, string] => {
    const amounts = [...Array.from({ length: 4 }, () => "1 250,00 zł"), look === "number" ? "1 250,00 zł" : "12 250,00 zł"];
    return [
      ["Table", { caption: "C", columns: [{ label: "A" }, ...amounts.map(() => ({ label: "N", number: true }))], rows: [["a", ...amounts]] }],
      `<div aria-label="C" class="table.root.many" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
        `<thead><tr><th class="table.head.text" scope="col">A</th>${amounts.map(() => `<th class="table.head.number" scope="col">N</th>`).join("")}</tr></thead>` +
        `<tbody><tr class="table.row"><th class="table.name.text" scope="row">a</th>${amounts.map((amount) => `<td class="table.cell.${look}">${amount}</td>`).join("")}</tr></tbody></table></div>`,
    ];
  }),
  [
    ["Table", { caption: "C", columns: [{ label: "N", number: true }], rows: [["1".repeat(72)]] }],
    `<div aria-label="C" class="table.root.few" role="region" tabindex="0"><table class="table.grid"><caption class="table.caption"><span class="table.title">C</span></caption>` +
      `<thead><tr><th class="table.head.number" scope="col">N</th></tr></thead><tbody><tr class="table.row"><th class="table.name.crowded" scope="row">${"1".repeat(72)}</th></tr></tbody></table></div>`,
  ],
  // 40 letters are a name, and 41 a sentence. A letter of Chinese, Japanese, Korean or Yi counts twice, also between spaces and marks.
  tableOf([["W".repeat(40)], "text"], [["W".repeat(41)], "long"]),
  ...["一月、", "ꋍꆪ、", "1월, "].map((month) => tableOf([[month.repeat(8).trim()], "text"], [[month.repeat(9).trim()], "long"])),
  tableOf([["가".repeat(10)], "text"], [["가".repeat(11)], "long"]),
  // A column of numbers takes five letters at least, up to 13 columns. Of more than that, each takes only what it needs.
  tableOf([["1".repeat(11)], "number"], ...times(12, [["1"], "number"])),
  tableOf([["1".repeat(12)], "crowded"], ...times(12, [["1"], "crowded"])),
  tableOf(...times(15, [["1"], "number"])),
  // A column of texts takes six, and that of the names twelve: with four others they leave room for three amounts of 12, and with five not.
  tableOf(...times(5, [["a"], "text"]), ...times(3, [["1 250,00 zł"], "number"])),
  tableOf(...times(6, [["a"], "text"]), ...times(3, [["1 250,00 zł"], "crowded"])),
  // These amounts have seven letters and take 12 places, because four of the letters are wide.
  tableOf([["a"], "text"], ...times(5, [["125만원정도"], "number"])),
  tableOf([["a"], "text"], ...times(6, [["125만원정도"], "crowded"])),
  // What stands in an empty cell can break, so it takes no room of a number.
  tableOf([["a", "b"], "text"], ...times(2, [["1", ""], "number"])),
  [["Breadcrumbs", { label: "L", items: [], current: { label: "C" } }], ""],
  [
    ["Breadcrumbs", { label: "L", items: [{ href: "/", label: "A" }, { href: "/b/", label: "B" }], current: { label: "C" } }],
    `<nav aria-label="L"><ol class="breadcrumbs.items" role="list"><li class="breadcrumbs.item"><a class="link" href="/"><bdi>A</bdi></a></li><li class="breadcrumbs.item"><a class="link" href="/b/"><bdi>B</bdi></a></li>` +
      `<li class="breadcrumbs.item"><span aria-current="page" class="breadcrumbs.current"><bdi>C</bdi></span></li></ol></nav>`,
  ],
  // English words on an Arabic page, and one title that is Arabic: the text alone gets a direction, and the arrows keep that of the page.
  [
    ["Breadcrumbs", { label: "L", lang: "en", items: [{ href: "/ar/", label: "A", dir: "ltr" }, { href: "/ar/b/", label: "B", lang: "ar" }], current: { label: "C", lang: "ar" } }],
    `<nav aria-label="L" lang="en"><ol class="breadcrumbs.items" role="list"><li class="breadcrumbs.item"><a class="link" href="/ar/"><bdi dir="ltr">A</bdi></a></li><li class="breadcrumbs.item"><a class="link" href="/ar/b/" lang="ar"><bdi>B</bdi></a></li>` +
      `<li class="breadcrumbs.item"><span aria-current="page" class="breadcrumbs.current" lang="ar"><bdi>C</bdi></span></li></ol></nav>`,
  ],
  ...[0, 1].map((count): [Exclude<Part, string>, string] => [["Pagination", { label: "L", pages: pagesOf(count), current: 1, previous: "P", next: "N" }], ""]),
  ...(
    [
      [1, 2, "[1] 2 N"],
      [2, 2, "P 1 [2]"],
      [1, 9, "[1] 2 … 9 N"],
      // A gap for one page alone would take as much room as the page.
      [4, 9, "P 1 2 3 [4] 5 … 9 N"],
      [5, 9, "P 1 … 4 [5] 6 … 9 N"],
      [6, 9, "P 1 … 5 [6] 7 8 9 N"],
      [9, 9, "P 1 … 8 [9]"],
      [500, 1000, "P 1 … 499 [500] 501 … 1000 N"],
    ] as const
  ).map(([current, count, shown]): [Exclude<Part, string>, string] => [["Pagination", { label: "L", pages: pagesOf(count), current, previous: "P", next: "N" }], paginationOf(shown, current)]),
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
      `<div class="field.root"><label class="field.choiceLabel" for="i">T</label><p class="text.note" id="i-hint">H</p><p class="field.error" id="i-error">E</p></div></div>`,
  ],
  [
    ["Checkbox", { name: "n", checked: true }, ["T"]],
    `<div class="field.choice"><input checked class="field.checkbox" id="n" name="n" type="checkbox"><div class="field.root"><label class="field.choiceLabel" for="n">T</label></div></div>`,
  ],
  [
    ["FileField", { name: "n", label: "L", limits: "M", multiple: false }],
    `<div class="field.root"><label class="field.label" for="n">L</label><p class="text.note" id="n-limits">M</p><input aria-describedby="n-limits" class="field.file" id="n" name="n" type="file"></div>`,
  ],
  [
    ["FileField", { name: "n", id: "i", label: "L", hint: "H", limits: "M", error: "E", accept: ".pdf,image/*", multiple: true, required: true }],
    `<div class="field.root"><label class="field.label" for="i">L</label><p class="text.note" id="i-hint">H</p><p class="text.note" id="i-limits">M</p>` +
      `<input accept=".pdf,image/*" aria-describedby="i-error i-hint i-limits" aria-invalid="true" class="field.file" id="i" multiple name="n" required type="file"><p class="field.error" id="i-error">E</p></div>`,
  ],
  // To take a picture with the camera: any, none, or that on one side.
  ...([[true, 'capture="" '], [false, ""], ["environment", 'capture="environment" ']] as const).map(([capture, written]): [Exclude<Part, string>, string] => [
    ["FileField", { name: "n", label: "L", limits: "M", capture }],
    `<div class="field.root"><label class="field.label" for="n">L</label><p class="text.note" id="n-limits">M</p><input aria-describedby="n-limits" ${written}class="field.file" id="n" name="n" type="file"></div>`,
  ]),
  [
    ["Choices", { name: "n", label: "L", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], value: "b" }],
    `<fieldset class="choices.root" id="n" role="radiogroup"><legend class="field.label">L</legend><div class="choices.list">` +
      `<div class="field.choice"><input class="choices.radio" id="n-choice-1" name="n" type="radio" value="a"><div class="field.root"><label class="field.choiceLabel" for="n-choice-1">A</label></div></div>` +
      `<div class="field.choice"><input checked class="choices.radio" id="n-choice-2" name="n" type="radio" value="b"><div class="field.root"><label class="field.choiceLabel" for="n-choice-2">B</label></div></div></div></fieldset>`,
  ],
  [
    [
      "Choices",
      {
        ...{ name: "a  b", label: "L", hint: "H", error: "E", look: "row", required: true, disabled: true, value: "o" },
        options: [{ value: "a", label: "A", hint: "I", disabled: true }],
        free: { value: "o", label: "O", field: { name: "m", label: "M", type: "number", min: 1, value: "5" } },
      },
    ],
    `<fieldset aria-describedby="a-b-error a-b-hint" aria-invalid="true" class="choices.root" disabled id="a-b" role="radiogroup"><legend class="field.label">L</legend><p class="text.note" id="a-b-hint">H</p><div class="choices.row">` +
      `<div class="field.choice"><input aria-describedby="a-b-choice-1-hint" class="choices.radio" disabled id="a-b-choice-1" name="a  b" required type="radio" value="a">` +
      `<div class="field.root"><label class="field.choiceLabel" for="a-b-choice-1">A</label><p class="text.note" id="a-b-choice-1-hint">I</p></div></div>` +
      `<div class="choices.free"><input checked class="choices.radio" id="a-b-choice-2" name="a  b" required type="radio" value="o"><div class="choices.field"><label class="field.choiceLabel" for="a-b-choice-2">O</label>` +
      `<div class="field.root"><label class="field.label" for="m">M</label><input class="field.control" id="m" min="1" name="m" type="number" value="5"></div></div></div></div><p class="field.error" id="a-b-error">E</p></fieldset>`,
  ],
  [
    // Two with one value: a group of radio buttons has one choice.
    ["Choices", { name: "n", label: "L", options: [{ value: "a", label: "A" }, { value: "a", label: "B" }], value: "a" }],
    `<fieldset class="choices.root" id="n" role="radiogroup"><legend class="field.label">L</legend><div class="choices.list">` +
      `<div class="field.choice"><input checked class="choices.radio" id="n-choice-1" name="n" type="radio" value="a"><div class="field.root"><label class="field.choiceLabel" for="n-choice-1">A</label></div></div>` +
      `<div class="field.choice"><input class="choices.radio" id="n-choice-2" name="n" type="radio" value="a"><div class="field.root"><label class="field.choiceLabel" for="n-choice-2">B</label></div></div></div></fieldset>`,
  ],
  [
    // A group of checkboxes cannot be wrong for a screen reader, so each box is.
    ["Choices", { name: "n", id: "i", label: "L", error: "E", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }, { value: "c", label: "C" }], value: ["a", "c"] }],
    `<fieldset aria-describedby="i-error" class="choices.root" id="i"><legend class="field.label">L</legend><div class="choices.list">` +
      ["a", "b", "c"]
        .map((value, index) => {
          const own = `i-choice-${index + 1}`;
          return `<div class="field.choice"><input aria-invalid="true" ${value === "b" ? "" : "checked "}class="field.checkbox" id="${own}" name="n" type="checkbox" value="${value}"><div class="field.root"><label class="field.choiceLabel" for="${own}">${value.toUpperCase()}</label></div></div>`;
        })
        .join("") +
      `</div><p class="field.error" id="i-error">E</p></fieldset>`,
  ],
  [
    ["Header", { name: "N", home: "/" }],
    `<header class="header.root"><div class="header.bar"><a class="header.name" href="/"><bdi>N</bdi></a></div></header>`,
  ],
  [
    // The words of the navigation are in another language than the page, and one entry is in a third one.
    ["Header", {
      ...{ name: "N", home: "/", logo: { src: "/a.svg", width: 4, height: 3 }, action: { href: "/d/", label: "D", lang: "en", dir: "ltr" } },
      navigation: {
        ...{ label: "L", menu: "M", skip: "S", lang: "en", dir: "ltr" },
        items: [{ href: "/a/", label: "A", lang: "ar" }, { href: "/b/", label: "B", current: "true" }, { href: "/c/", label: "C", lang: "uk", dir: "ltr", current: "page" }],
      },
      languages: { label: "W", lang: "en", dir: "ltr", items: [{ href: "/", label: "X", hreflang: "ar", lang: "ar", current: true }, { href: "/en/", label: "Y", hreflang: "en", dir: "ltr", current: false }] },
    }],
    `<header class="header.root"><a class="header.skip" href="#main" lang="en"><bdi dir="ltr">S</bdi></a><div class="header.bar"><a class="header.name" href="/"><img alt="N" class="header.logo" height="3" src="/a.svg" width="4"></a>` +
      `<div class="header.rest"><nav aria-label="L" class="header.navigation" lang="en"><details class="header.menu"><summary class="header.button"><bdi dir="ltr">M</bdi></summary></details><ul class="header.items" role="list">` +
      `<li><a class="header.item" href="/a/" lang="ar"><bdi>A</bdi></a></li><li><a aria-current="true" class="header.item" href="/b/"><bdi>B</bdi></a></li><li><a aria-current="page" class="header.item" href="/c/" lang="uk"><bdi dir="ltr">C</bdi></a></li></ul></nav>` +
      `<div class="header.aside"><nav aria-label="W" class="header.languages" lang="en"><ul class="cluster" role="list"><li><a aria-current="page" class="header.language" href="/" hreflang="ar" lang="ar"><bdi>X</bdi></a></li><li><a class="header.language" href="/en/" hreflang="en"><bdi dir="ltr">Y</bdi></a></li></ul></nav>` +
      `<a class="header.action" href="/d/" lang="en"><bdi dir="ltr">D</bdi></a></div></div></div></header>`,
  ],
  [
    ["Header", { name: "N", home: "/", navigation: { label: "L", menu: "M", skip: "S", items: [{ href: "/a/", label: "A" }] } }],
    `<header class="header.root"><a class="header.skip" href="#main"><bdi>S</bdi></a><div class="header.bar"><a class="header.name" href="/"><bdi>N</bdi></a>` +
      `<div class="header.rest"><nav aria-label="L" class="header.navigation"><details class="header.menu"><summary class="header.button"><bdi>M</bdi></summary></details><ul class="header.items" role="list">` +
      `<li><a class="header.item" href="/a/"><bdi>A</bdi></a></li></ul></nav></div></div></header>`,
  ],
  [
    ["Header", { name: "N", home: "/", languages: { label: "W", items: [{ href: "#languages", label: "W" }] } }],
    `<header class="header.root"><div class="header.bar"><a class="header.name" href="/"><bdi>N</bdi></a><div class="header.rest"><div class="header.aside">` +
      `<nav aria-label="W" class="header.languages"><ul class="cluster" role="list"><li><a class="header.language" href="#languages"><bdi>W</bdi></a></li></ul></nav></div></div></div></header>`,
  ],
  [
    ["Header", { name: "N", home: "/", action: { href: "/d/", label: "D" } }],
    `<header class="header.root"><div class="header.bar"><a class="header.name" href="/"><bdi>N</bdi></a><div class="header.rest"><div class="header.aside"><a class="header.action" href="/d/"><bdi>D</bdi></a></div></div></div></header>`,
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
  ["a table", (text) => ["Table", { caption: text, columns: [{ label: text }, { label: "B" }, { label: "C" }], rows: [[text, { text, href: "/a/" }, ""]], empty: text }]],
  ["breadcrumbs", (text) => ["Breadcrumbs", { label: text, items: [{ href: "/", label: text }], current: { label: text } }]],
  ["a pagination", (text) => ["Pagination", { label: text, pages: ["/a/", "/b/", "/c/"].map((href) => ({ href, label: text })), current: 2, previous: text, next: text }]],
  ["the title of an accordion", (title) => ["Accordion", { title }]],
  ["the name of the site", (name) => ["Header", { name, home: "/" }]],
  ["a navigation", (text) => ["Header", { name: "N", home: "/", navigation: { label: text, menu: text, skip: text, items: [{ href: "/a/", label: text }] } }]],
  ["the text of a logo", (name) => ["Header", { name, home: "/", logo: { src: "/a.svg", width: 4, height: 3 } }]],
  ["the languages and the action of a header", (label) => ["Header", { name: "N", home: "/", languages: { label, items: [{ href: "/a/", label }] }, action: { href: "/b/", label } }]],
  ["an input", (text) => ["Input", { name: "n", label: text, hint: text, error: text, value: text }]],
  ["a textarea", (text) => ["Textarea", { name: "n", label: text, value: text }]],
  ["a select", (text) => ["Select", { name: "n", label: "L", options: [{ value: text, label: text }] }]],
  ["a checkbox", (text) => ["Checkbox", { name: "n", hint: text, error: text }, [text]]],
  ["a field for files", (text) => ["FileField", { name: "n", label: text, hint: text, limits: text, error: text }]],
  ["choices", (text) => ["Choices", { name: "n", label: text, hint: text, error: text, options: [{ value: text, label: text, hint: text }], free: { value: `other ${text}`, label: text, field: { name: "m", label: text } } }]],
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
    // "data-sveltekit-…" speaks to the router of one framework, and pages.test.ts of that one looks at it.
    const attributes = node.attrs.filter(({ name }) => !name.startsWith("data-sveltekit-")).map(({ name, value }) => ` ${name}="${escaped(name === "class" ? (nameOf.get(value) ?? value) : value)}"`);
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

it.each<[name: string, props?: object, children?: Part[]]>([["Input"], ["Textarea"], ["Select", { options: [] }], ["Checkbox", {}, ["T"]], ["FileField", { limits: "M" }]])(
  "%s: what a page says about the control is added to the hint, and an error counts more",
  async (name, props, children) => {
    const said = async (given: object): Promise<string[]> => {
      const html = normal(await render([[name, { name: "n", label: "L", ...props, ...given }, children]]));
      return [...html.matchAll(/ (aria-[^>]*?) class="field\.(?:control|select|checkbox|file)"/g)].map(([, attributes = ""]) => attributes);
    };
    // Only a field for files says its limits, too.
    const limits = name === "FileField" ? "n-limits " : "";
    expect(await said({ "aria-describedby": "x", "aria-invalid": "true" })).toEqual([`aria-describedby="${limits}x" aria-invalid="true"`]);
    expect(await said({ "aria-describedby": "x", "aria-invalid": false, hint: "H", error: "E" })).toEqual([`aria-describedby="n-error n-hint ${limits}x" aria-invalid="true"`]);
  },
);

it("Choices: what a page says about the group is added to the hint, and an error counts more", async () => {
  const said = async (given: object): Promise<string[]> => {
    const html = normal(await render([["Choices", { name: "n", label: "L", options: [{ value: "a", label: "A" }], ...given }]]));
    return [...html.matchAll(/<(?:fieldset|input) (aria-.*?) class=/g)].map(([, attributes = ""]) => attributes);
  };
  expect(await said({ "aria-describedby": "x", "aria-invalid": "true" })).toEqual(['aria-describedby="x" aria-invalid="true"']);
  expect(await said({ "aria-describedby": "x", "aria-invalid": false, hint: "H", error: "E" })).toEqual(['aria-describedby="n-error n-hint x" aria-invalid="true"']);
  expect(await said({ "aria-describedby": "x", hint: "H", error: "E", multiple: true })).toEqual(['aria-describedby="n-error n-hint x"', 'aria-invalid="true"']);
});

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

const grid = { caption: "C", columns: [{ label: "A" }, { label: "B" }], rows: [["a", "b"]] };
it.each<[what: string, table: object, reason: string]>([
  ["without a caption", { caption: " " }, 'needs a text that says what it shows, as "caption"'],
  ["with a column without a label", { columns: [{ label: "A" }, { label: "" }] }, 'The table "C" needs a label for column 2'],
  ["with a cell too few", { rows: [["a", "b"], ["a"]] }, 'The table "C" has 2 columns, but row 2 has 1'],
  ["with a row without a name", { rows: [["", "b"]], empty: "E" }, 'The table "C" has no name for row 1, in the column "A"'],
  ["without a caption, also without rows", { caption: " ", rows: [] }, 'needs a text that says what it shows, as "caption"'],
  ["with two columns that name the rows", { columns: [{ label: "A", names: true }, { label: "B", names: true }] }, 'The table "C" has more than one column that names the rows'],
  ["with a link without an address", { rows: [["a", { text: "b", href: " " }]] }, 'The table "C" has a link without an address in row 1, in the column "B"'],
  ["with an empty cell that nobody explains", { rows: [["a", " "]] }, 'The table "C" has nothing in row 1, in the column "B"'],
])("a table %s is refused", async (_, given, reason) => {
  await expect(render([["Table", { ...grid, ...given }]])).rejects.toThrow(reason);
});

it.each([[0, 3], [4, 3], [2, 1], [0, 1], [2, 0]])("the page %d of %d is refused", async (current, count) => {
  await expect(render([["Pagination", { label: "L", pages: pagesOf(count), current, previous: "P", next: "N" }]])).rejects.toThrow(`has ${count} pages, and none in place ${current}`);
});

it.each<[what: string, free: object, reason: string]>([
  ["with the value of another choice", { value: "a" }, 'The free choice of "n n" has the value "a" of another one'],
  ["whose field has the name of the group", { field: { name: "n n", id: "i", label: "M" } }, 'The free choice of "n n" has a field with the name of the group'],
  ["whose field gets the id of the group from its name", { field: { name: "n-n", label: "M" } }, 'has a field with the id "n-n" of the group'],
  ["whose field is given the id of the group", { field: { name: "m", id: "n-n", label: "M" } }, 'has a field with the id "n-n" of the group'],
])("a free choice %s is refused", async (_, given, reason) => {
  const free = { value: "o", label: "O", field: { name: "m", label: "M" }, ...given };
  await expect(render([["Choices", { name: "n n", label: "L", options: [{ value: "a", label: "A" }], free }]])).rejects.toThrow(reason);
});

it("a field for files that does not say what it takes is refused", async () => {
  await expect(render([["FileField", { name: "n", label: "L", limits: " " }]])).rejects.toThrow('The field for files "n" needs a text that says what it takes, as "limits"');
});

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
    ["FileField", { ...given, id: "e", limits: "M" }],
  ]);
  const values = (attribute: string): string[] => [...html.matchAll(new RegExp(` ${attribute}="([^"]*)"`, "g"))].flatMap(([, value = ""]) => value.split(" "));
  const ids = values("id").sort();
  expect(ids).toHaveLength(19);
  expect(new Set(ids).size).toBe(19);
  // Each control has a label, a hint and an error, the one for files also its limits, and none of another one.
  expect([...values("for"), ...values("aria-describedby")].sort()).toEqual(ids);
});

// Header is made of parts, and has no attribute of its own to pass on.
const attributed = [...new Map(contract.map(([part]) => [part[0], part])).values()].filter(([name]) => name !== "Header");
it.each(attributed.map((part) => ({ part })))("$part.0 passes on an attribute once", async ({ part: [name, props, children, media] }) => {
  const html = await render([[name, { ...props, "data-passed": "1" }, children, media] as Part]);
  expect(html.split(' data-passed="1"')).toHaveLength(2);
});

it.each(attributed.map((part) => ({ part })))("$part.0 writes no attribute twice, and what it sets itself stays", async ({ part: [name, props, children, media] }) => {
  const write = async (given: object): Promise<string> => normal(await render([[name, { ...props, ...given }, children, media] as Part]));
  const plain = await write({ "data-passed": "1" });
  const own = [...(/<[^>]* data-passed="1"[^>]*>/.exec(plain)?.[0] ?? "").matchAll(/ ([a-z-]+)(?==")/g)].flatMap(([, attribute = ""]) => attribute);
  // Another type would make another field of these two. What the other components set is a start that a page may replace.
  const kept = ["Checkbox", "FileField"].includes(name) ? ["type"] : ["Table", "Breadcrumbs", "Pagination"].includes(name) ? own : [];
  expect(own).toEqual(expect.arrayContaining(kept));
  // The look is never passed on, and what a page says of a control is added to its hint (above).
  for (const attribute of own.filter((one) => !["class", "data-passed", "aria-describedby", "aria-invalid"].includes(one) && !(one in (props ?? {})))) {
    const given = await write({ [attribute]: "x", "data-passed": "1" });
    if (kept.includes(attribute)) expect(given, attribute).toBe(plain);
  }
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

/** A browser prints no grounds unless the visitor asks for them. The text on the main colour, often white, would then be on white. */
it("every look with a text on the main colour gives it a dark one on paper, prints its ground, or stays off the paper", () => {
  const pale = looks.flatMap(([look, name]) => {
    const own = look.split(" ");
    // In the same state, and with the light ground that it is readable on. A button that is closed has a dark text on a screen, too.
    const isDark = (state: string): boolean =>
      [state, ...(state === "" && own.includes("disabled:text-ink-muted") ? ["not-disabled:"] : [])].some((when) => ["bg-surface", "text-ink"].every((css) => own.includes(`print:${when}${css}`)));
    // The tick and the dot are printed with their ground (design.css).
    if (["tick", "dot", "print:hidden"].some((css) => own.includes(css))) return [];
    return own.filter((css) => css.endsWith("text-on-primary") && !isDark(css.replace("text-on-primary", ""))).map((css) => `${name}: ${css}`);
  });
  expect(pale, "add print:bg-surface and print:text-ink, with the state before them, as in button.primary").toEqual([]);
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
