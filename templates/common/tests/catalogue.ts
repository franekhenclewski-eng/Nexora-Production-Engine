import { textDirection } from "../src/locales.ts";
import { locales, name } from "../src/site.ts";

/** A text, a component or an element (in lower case), written the same way for every framework. "media" is the slot of a card. */
export type Part = string | [name: string, props?: Record<string, unknown>, children?: Part[], media?: Part[]];

/** The languages of the catalogue: those of the site, and always one that is written from right to left. */
export const sampleLocales = locales.some((locale) => textDirection(locale) === "rtl") ? locales : [...locales, "ar"];

// Stands for any picture: hills and a sun, so that one can see where a component cuts it.
const landscape = (left: number, width: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} 0 ${width} 9"><path fill="#d3d7dc" d="M0 0h12v9H0z"/><circle cx="9" cy="2.5" r="1" fill="#f4f5f6"/>` +
  '<path fill="#aeb4bc" d="M0 7l4-4 5 6H0z"/><path fill="#8d949e" d="M5 9l4-4 3 3v1z"/></svg>';
const image = (left = 0, width = 12) => ({ src: `data:image/svg+xml,${encodeURIComponent(landscape(left, width))}`, width: width * 100, height: 900 });
const picture: Part = ["img", { ...image(), alt: "" }];
/** Twice as high as it is wide, and so higher than every box. */
const tall: Part = ["img", { ...image(6, 4.5), alt: "" }];
/** Stands for a film, a form or a player for sound. No browser asks for its address, because it holds a page of its own. */
const frame = (title: string, src: string, size: { width?: number | string; height: number }): Part => [
  "iframe",
  { srcdoc: `<body style='margin: 0'><img src='${image().src}' alt='' style='width: 100%; height: 100vh; object-fit: cover'>`, src, title, ...size, allow: "autoplay; fullscreen" },
];

/** Every component in every look. The harness shows it in the styles of the built site; it is no page of the site. */
export function catalogue(locale: string): Part[] {
  // Node knows the months in nearly every language, so no text is made up.
  const format = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  const months = Array.from({ length: 12 }, (_, index) => format.format(Date.UTC(2026, index)));
  const [short = "", second = "", third = ""] = months;
  const list = new Intl.ListFormat(locale).format(months);
  // A sentence by its letters alone, also in a language whose months are short ones.
  const long = Array.from({ length: Math.ceil(41 / list.length) }, () => list).join(" ");
  /** Longer than a phone is wide, without a place to break. */
  const word = months.join("").replaceAll(" ", "");
  /** One long line with places to break, one that begins with a word of this language, and one without a place to break. */
  const code = `const months = [${months.map((month) => JSON.stringify(month)).join(", ")}];\n${JSON.stringify(short)}: 1,\n${word}();`;
  const items = months.slice(0, 5).map((label, index) => ({ label, href: `#${index}` }));
  const options = months.map((label, index) => ({ label, value: String(index) }));
  const languages = { label: short, items: items.slice(0, 3).map((item, index) => ({ ...item, current: index === 1 })) };
  const navigation = { label: short, menu: second, skip: third, items: items.map((item, index) => ({ ...item, ...(index === 1 ? { current: "page" } : {}) })) };
  /** Seven entries, which is the most, one of them in several words. */
  const most = [...items, { label: `${short} ${second}`, href: "#5", current: "true" }, { label: third, href: "#6" }];
  const price = (value: number): string => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(value);
  const digits = (value: number): string => new Intl.NumberFormat(locale).format(value);
  /** A result in numbers, with a note that says what it counts. */
  const result = (value: number, index: number): Part[] => [["Text", { look: "figure" }, [digits(value)]], ["Text", { look: "note" }, [months[index] ?? ""]]];
  const clock = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "numeric", timeZone: "UTC" });
  const hours = (from: number, to: number): string => clock.formatRange(Date.UTC(2026, 0, 1, from), Date.UTC(2026, 0, 1, to, 30));

  return [
    ["Header", { name, home: "#", navigation }],
    ["Header", { name, home: "#" }],
    ["Header", { name, home: "#", logo: image(), navigation: { ...navigation, items: items.slice(0, 3) }, action: { label: short, href: "#" } }],
    ["Header", { name: long, home: "#", navigation: { ...navigation, items: most }, languages, action: { label: long, href: "#" } }],
    // A part of the page in the other direction. Of more than three languages, one entry leads to the whole list.
    ["div", { dir: textDirection(locale) === "rtl" ? "ltr" : "rtl" }, [["Header", { name, home: "#", logo: image(6, 4.5), navigation: { ...navigation, items: most }, languages: { label: short, items: [{ label: second, href: "#" }] } }]]],
    ["Header", { name: word, home: "#", languages, action: { label: second, href: "#" } }],
    [
      "main",
      { id: "main" },
      [
        ["Section", { tone: "brand" }, [["Stack", {}, [
          ["Heading", { level: 1 }, [name]],
          ["Text", { look: "lead" }, [long]],
          ["Cluster", {}, [["Link", { href: "#", look: "secondary" }, [short]], ["Link", { href: "#" }, [second]]]],
        ]]]],
        ["Section", {}, [["Stack", {}, [
          ["Heading", { level: 2 }, [short]],
          ["Grid", { as: "ul" }, [
            ["li", {}, [["Card", { title: short, level: 3, href: "#" }, [["Text", {}, [long]], ["Text", { look: "note" }, [second]]], [["Figure", { caption: long }, [picture]]]]]],
            ["li", {}, [["Card", { title: long, level: 3, href: "#" }, [["Text", { look: "note" }, [third]]], [["Figure", { shape: "square" }, [["picture", {}, [tall]]]]]]]],
            ["li", {}, [["Card", { title: word, level: 3 }, [["Text", {}, [word]]]]]],
            ["li", {}, [["Card", { title: third, level: 3 }, [["Text", {}, [long]]], [["Figure", { shape: "tall" }, [picture]]]]]],
            ["li", {}, [["Card", { title: second, level: 3 }, [["Text", {}, [long]]], [["Figure", { shape: "whole" }, [["picture", {}, [tall]]]]]]]],
            ["li", {}, [["Card", { title: third, level: 3 }, [["Text", {}, [long]]], [["Figure", { shape: "whole" }, [frame(third, "https://player.vimeo.com/video/", { height: 150 })]]]]]],
          ]],
        ]]]],
        ["Section", {}, [["Stack", {}, [
          ["Grid", { as: "ul", columns: "compact" }, [
            ["li", {}, [["Card", { title: second, level: 3, href: "#", size: "compact" }, [["Badge", {}, [short]], ["Text", { look: "note" }, [price(12)]]], [["Figure", { shape: "square", image: { ...image(), alt: short }, eager: true }]]]]],
            ["li", {}, [["Card", { title: `${third} ${short}`, level: 3, href: "#", size: "compact" }, [["Text", { look: "note" }, [price(1234.5)]]], [["Figure", { shape: "square", missing: { id: "square", text: second } }]]]]],
            ["li", {}, [["Card", { title: word, level: 3, size: "compact" }, [["Badge", {}, [word]]], [["Figure", { shape: "square", image: { ...image(6, 4.5), decorative: true }, caption: word }]]]]],
            ["li", {}, [["Card", { title: short, level: 3, size: "compact" }, [["Text", { look: "note" }, [long]]]]]],
            ["li", {}, [["Card", { title: third, level: 3, size: "compact" }, [["Badge", {}, [second]]], [["Figure", { shape: "square", missing: { id: "long", text: long } }]]]]],
          ]],
          ["Grid", { columns: "side" }, [
            ["Stack", { as: "ul", gap: "tight" }, [...items, { label: word, href: "#" }].map(({ href, label }): Part => ["li", {}, [["Link", { href }, [label]]]])],
            ["Stack", {}, [
              ["Rows", { items: [
                { label: short, value: hours(9, 17) },
                { label: second, value: price(12), note: long },
                { label: long, value: price(1234.5) },
                { label: third, value: long },
                { label: word, value: word, note: word },
              ] }],
              ["Stack", { gap: "tight" }, [
                ["Accordion", { title: short }, [["Text", {}, [long]]]],
                ["Accordion", { title: long, open: true }, [["Stack", { gap: "tight" }, [["Text", {}, [long, " ", ["Link", { href: "#" }, [second]]]], ["Text", { look: "note" }, [third]]]]]],
                ["Accordion", { title: word }, [word]],
              ]],
              // The last two beside a badge, in a row that leaves each as wide as its content.
              ["Grid", { columns: "compact" }, [
                ...[7, 98.5, 1250, 1250000].map((value, index): Part => ["Stack", { gap: "tight" }, result(value, index)]),
                ...[7, 1250000].map((value, index): Part => ["Cluster", {}, [["Badge", {}, [third]], ["Stack", { gap: "tight" }, result(value, index)]]]),
              ]],
              // In a card, whose padding leaves a figure less room, and beside a button, where the grid is as wide as its content.
              ["Grid", { columns: "compact" }, [
                ["Card", { title: second, level: 3, href: "#" }, result(1250000, 0), [["Figure", { shape: "square" }, [picture]]]],
                ["Card", { title: third, level: 3 }, result(38, 1)],
                ["Card", { title: short, level: 3, href: "#", size: "compact" }, result(1250000, 2), [["Figure", { shape: "square" }, [picture]]]],
              ]],
              ["Cluster", {}, [["Grid", { columns: "compact" }, [1250, 1250000].map((value, index): Part => ["Stack", { gap: "tight" }, result(value, index)])], ["Link", { href: "#", look: "primary" }, [short]]]],
            ]],
          ]],
          ["Breadcrumbs", { label: short, items: items.slice(0, 2), current: { label: long } }],
          // Wider than a phone, then one whose numbers are wider than a sheet of paper, and then two that fit a phone.
          ["Table", {
            caption: long,
            columns: [{ label: second }, ...months.slice(0, 6).map((label) => ({ label, number: true })), { label: third }],
            rows: [
              [short, ...[1, 1250, 7, 98.5, 12].map(digits), "", second],
              [{ text: `${second} ${third}`, href: "#" }, ...[20, 3, 1250000, 4, 5, 6].map(digits), { text: long, href: "#" }],
              [word, "", ...[2, 3, 4, 5, 6].map(digits), ""],
            ],
            empty: third,
          }],
          ["Table", {
            caption: second,
            columns: [{ label: short, number: true }, ...months.map((label) => ({ label, number: true }))],
            rows: [2025, 2026].map((year) => [String(year), ...months.map((_, index) => price(1250000 + index))]),
          }],
          ["Table", { caption: short, columns: [{ label: second, number: true }, { label: third, number: true }], rows: [[digits(36), digits(23.5)], [digits(37), digits(24)]] }],
          ["Table", { caption: third, columns: [{ label: short }, { label: second, names: true }], rows: [[hours(9, 17), second], [hours(10, 14), { text: third, href: "#" }]] }],
          ["Pagination", { label: second, pages: Array.from({ length: 40 }, (_, index) => ({ href: `#${index}`, label: digits(index + 1) })), current: 20, previous: short, next: second }],
          ["Pagination", { label: third, pages: [2026, 2025].map((year) => ({ href: `#${year}`, label: String(year) })), current: 1, previous: short, next: word }],
          ["Grid", {}, [
            ["Figure", { caption: long, missing: { id: "wide", text: long } }],
            ["Figure", { shape: "tall", missing: { id: "tall", text: word } }],
            ["Figure", { shape: "whole", missing: { id: "whole", text: short } }],
            ["Figure", { shape: "whole", image: { ...image(6, 4.5), alt: third }, caption: second }],
          ]],
        ]]]],
        ["Section", { tone: "muted" }, [["Grid", { columns: "halves" }, [
          ["Stack", {}, [
            ["Stack", { gap: "tight" }, [["Heading", { level: 2 }, [word]], ["Text", { look: "note" }, [second]]]],
            ["Notice", {}, [long]], ["Notice", { tone: "success" }, [long]], ["Notice", { tone: "error" }, [word]],
          ]],
          ["Stack", {}, [
            ["Input", { name: "plain", label: short, required: true }],
            ["Input", { name: "wrong", label: word, hint: long, error: long, value: second }],
            ["Input", { name: "closed", label: third, value: second, disabled: true }],
            ["Textarea", { name: "text", label: long, value: long }],
            ["Select", { name: "choice", label: second, options }],
            ["Checkbox", { name: "consent", hint: long, error: third }, [long, " ", ["Link", { href: "#" }, [short]]]],
            ["Checkbox", { name: "open" }, [second]],
            ["Checkbox", { name: "chosen", checked: true }, [short]],
            ["Checkbox", { name: "fixed", checked: true, disabled: true }, [third]],
            ["Choices", { name: "one", label: long, hint: second, options: [...options.slice(0, 2), { value: "long", label: long, hint: long }, { value: "taken", label: word, disabled: true }], value: "0" }],
            ["Choices", {
              ...{ name: "amount", label: short, error: long, look: "row", value: "free" },
              options: [10, 25, 50, 1250].map((value) => ({ value: String(value), label: price(value) })),
              free: { value: "free", label: third, field: { name: "free", label: second, type: "number", min: 1 } },
            }],
            ["Choices", { name: "several", label: second, multiple: true, look: "row", options: options.slice(0, 5), value: ["1", "3"] }],
            ["Choices", { name: "done", label: third, disabled: true, options: options.slice(0, 2), value: "1" }],
            ["FileField", { name: "file", label: short, limits: long }],
            ["FileField", { name: "files", label: word, hint: second, limits: long, error: third, multiple: true, accept: ".pdf" }],
            ["FileField", { name: "no-file", label: third, limits: second, disabled: true }],
            ["Cluster", {}, [["Button", {}, [short]], ["Button", { look: "secondary" }, [second]], ["Button", { disabled: true }, [third]], ["Link", { href: "#", look: "primary" }, [word]]]],
          ]],
        ]]]],
        ["Section", {}, [["Grid", { columns: "halves" }, [
          ["Prose", {}, [
            ["h2", {}, [short]], ["p", {}, [long]],
            ["h3", {}, [second]], ["ul", {}, [["li", {}, [short]], ["li", {}, [second]]]], ["ol", {}, [["li", {}, [third]], ["li", {}, [short]]]], ["blockquote", {}, [long]],
            ["h4", {}, [third]], ["p", {}, [["a", { href: "#" }, [word]]]],
            ["h5", {}, [short]], ["dl", {}, items.slice(0, 2).flatMap(({ label }): Part[] => [["dt", {}, [label]], ["dd", {}, [long]]])],
            ["h6", {}, [second]], ["pre", {}, [["code", {}, [code]]]],
            ["figure", {}, [frame(short, "https://www.youtube-nocookie.com/embed/", { width: 560, height: 315 }), ["figcaption", {}, [long]]]],
            frame(third, "https://www.youtube.com/embed/", { width: 315, height: 560 }),
            frame(second, "https://open.spotify.com/embed/", { width: "100%", height: 152 }), frame(third, "https://forms.office.com/", { width: 640, height: 480 }),
            frame(short, "https://embed.podcasts.apple.com/", { height: 175 }),
            ["table", {}, [["tbody", {}, items.slice(0, 2).map(({ label }): Part => ["tr", {}, [["td", {}, [long]], ["td", {}, [label]]]])]]],
            ["table", {}, [
              ["thead", {}, [["tr", {}, items.slice(0, 4).map(({ label }): Part => ["th", {}, [label]])]]],
              ["tbody", {}, [["tr", {}, [["td", {}, [short]], ["td", {}, ["120"]], ["td", {}, ["60"]], ["td", {}, [long]]]]]],
            ]],
            // One whose words need less than a phone has.
            ["table", {}, [["tbody", {}, [["tr", {}, [["th", {}, [short]], ...["1", "2", "3"].map((size): Part => ["td", {}, [size]])]]]]]],
            ["h1", {}, [third]],
          ]],
          ["Stack", {}, [["Heading", { level: 3 }, [second]], ["Figure", { caption: long }, [["a", { href: "#" }, [["img", { ...image(), alt: short }]]]]], ["Heading", { level: 4 }, [third]], ["Text", {}, [long]]]],
        ]]]],
      ],
    ],
    [
      "Section",
      { as: "footer", tone: "brand" },
      [["Stack", {}, [
        ["Grid", { columns: "halves" }, [
          ["Rows", { items: [{ label: short, value: hours(9, 17), note: second }, { label: second, value: hours(10, 14) }] }],
          ["Stack", {}, [
            ["Breadcrumbs", { label: second, items: items.slice(0, 1), current: { label: third } }],
            ["Pagination", { label: short, pages: items, current: 2, previous: second, next: third }],
            ["Table", { caption: second, columns: [{ label: short }, { label: third, number: true }], rows: [[second, digits(12)], [third, ""]], empty: short }],
            ["Accordion", { title: third }, [long]], ["Badge", {}, [short]], ["Figure", { shape: "whole", missing: { id: "footer", text: second } }],
          ]],
        ]],
        ["Cluster", { as: "ul" }, items.map(({ href, label }, index): Part => ["li", {}, [["Link", { href, ...(index === 0 ? { "aria-current": "page" } : {}) }, [label]]]])],
      ]]],
    ],
  ];
}

/** The components of a list of parts, those inside others included. */
export function namesIn(parts: readonly Part[] = []): string[] {
  return parts.flatMap((part) => (typeof part === "string" ? [] : [...(/^[A-Z]/.test(part[0]) ? [part[0]] : []), ...namesIn(part[2]), ...namesIn(part[3])]));
}
