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
const image = (left = 0, width = 12) => ({ src: `data:image/svg+xml,${encodeURIComponent(landscape(left, width))}`, alt: "", width: width * 100, height: 900 });
const picture: Part = ["img", image()];
/** Twice as high as it is wide, and so higher than every box. */
const tall: Part = ["img", image(6, 4.5)];
/** Stands for a film, wider than a phone, or for a player for sound. It has no address, because the harness asks no other server for one. */
const frame = (title: string, width: number | string, height: number, allow: string): Part => [
  "iframe",
  { srcdoc: `<body style='margin: 0'><img src='${image().src}' alt='' style='width: 100%; height: 100vh; object-fit: cover'>`, title, width, height, allow },
];

/** Every component in every look. The harness shows it in the styles of the built site; it is no page of the site. */
export function catalogue(locale: string): Part[] {
  // Node knows the months in nearly every language, so no text is made up.
  const format = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  const months = Array.from({ length: 12 }, (_, index) => format.format(Date.UTC(2026, index)));
  const [short = "", second = "", third = ""] = months;
  const long = new Intl.ListFormat(locale).format(months);
  /** Longer than a phone is wide, without a place to break. */
  const word = months.join("").replaceAll(" ", "");
  /** One long line with places to break, and one without. */
  const code = `const months = [${months.map((month) => JSON.stringify(month)).join(", ")}];\n${word}();`;
  const items = months.slice(0, 5).map((label, index) => ({ label, href: `#${index}` }));
  const options = months.map((label, index) => ({ label, value: String(index) }));

  return [
    ["Header", { name, home: "#", current: "#1", navigation: { label: short, menu: second, skip: third, items } }],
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
            ["li", {}, [["Card", { title: short, level: 3, href: "#" }, [["Text", {}, [long]], ["Text", { look: "note" }, [second]]], [["Figure", {}, [picture]]]]]],
            ["li", {}, [["Card", { title: long, level: 3, href: "#" }, [["Text", { look: "note" }, [third]]], [["Figure", { shape: "square" }, [["picture", {}, [tall]]]]]]]],
            ["li", {}, [["Card", { title: word, level: 3 }, [["Text", {}, [word]]]]]],
            ["li", {}, [["Card", { title: third, level: 3 }, [["Text", {}, [long]]], [["Figure", { shape: "tall" }, [picture]]]]]],
            ["li", {}, [["Card", { title: second, level: 3 }, [["Text", {}, [long]]], [["Figure", { shape: "whole" }, [["picture", {}, [tall]]]]]]]],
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
            ["figure", {}, [frame(short, 560, 315, "fullscreen"), ["figcaption", {}, [long]]]], frame(second, "100%", 150, "autoplay; fullscreen"),
            ["table", {}, [["tbody", {}, items.slice(0, 2).map(({ label }): Part => ["tr", {}, [["th", {}, [label]], ["td", {}, [long]]]])]]],
          ]],
          ["Stack", {}, [["Heading", { level: 3 }, [second]], ["Figure", { caption: long }, [["a", { href: "#" }, [["img", { ...image(), alt: short }]]]]], ["Heading", { level: 4 }, [third]], ["Text", {}, [long]]]],
        ]]]],
      ],
    ],
    [
      "Section",
      { as: "footer", tone: "brand" },
      [["Cluster", { as: "ul" }, items.map(({ href, label }, index): Part => ["li", {}, [["Link", { href, ...(index === 0 ? { "aria-current": "page" } : {}) }, [label]]]])]],
    ],
  ];
}

/** The components of a list of parts, those inside others included. */
export function namesIn(parts: readonly Part[] = []): string[] {
  return parts.flatMap((part) => (typeof part === "string" ? [] : [...(/^[A-Z]/.test(part[0]) ? [part[0]] : []), ...namesIn(part[2]), ...namesIn(part[3])]));
}
