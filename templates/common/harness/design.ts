/**
 * Checks that the site shows no colour, size, typeface or duration that its design system (src/design/tokens.css and
 * brand.css) does not declare, and that every text is readable on its ground. It reads the built and running site, so it does
 * not matter how a value got there: a class, a <style>, a CSS module, an attribute or a script. A value that is needed once is
 * declared in the design system, too.
 *
 * Free are 0, 1, 1px, 1em and 100%; for boxes, grids and places also whole numbers (columns, ratios, layers), simple shares
 * such as 50% or a third, and turns by a multiple of 15 degrees.
 * It does not see: pictures, <canvas>, the inside of an <iframe>, <meta name="theme-color">, the steps of an animation that a
 * script starts, what appears only after an action or in a window of another width, and the size that a browser gives a control.
 * It does not judge: whether a token of the right kind is the right one, sides inside a position, an origin or a gradient, and
 * the contrast of a text on a picture, under an opacity, or in a state such as hover.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { BrowserContext } from "playwright-core";
import { askPage, launch } from "./responsive.ts";

const DESIGN = ["src/design/tokens.css", "src/design/brand.css"];

type Token = [name: string, value: string];

/** Opens every page once. Returns a line for each finding, with the first page that shows it. */
export async function checkDesign(origin: string, pages: readonly string[]): Promise<string[]> {
  const css = DESIGN.map((file) => readFileSync(file, "utf8")).join("\n").replace(/\/\*.*?\*\//gs, "");
  const tokens = [...css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map(([, name = "", value = ""]): Token => [name, value.trim()]);
  if (tokens.length === 0) throw new Error(`${DESIGN.join(" and ")} declare nothing.`);
  // What Tailwind's own reset declares, such as the size of <small>.
  const reset = readFileSync(createRequire(import.meta.url).resolve("tailwindcss/preflight.css"), "utf8");
  const found = new Map<string, string>();
  const browser = await launch();
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route((url) => url.origin !== origin, (route) => route.abort());
    // Every page that the check reads. One that is no page of the site has to be answered by the same origin.
    for (const page of pages) {
      for (const finding of await inspectPage(context, origin + page, tokens, reset)) if (!found.has(finding)) found.set(finding, page);
    }
  } finally {
    await browser.close();
  }
  return [...found].map(([finding, page]) => `${page}: ${finding}`);
}

async function inspectPage(context: BrowserContext, url: string, tokens: Token[], reset: string): Promise<string[]> {
  const tab = await context.newPage();
  try {
    await tab.goto(url);
    return await askPage(tab, () => tab.evaluate(inspect, { tokens, reset }));
  } catch (error) {
    return [`the page :: could not be read (${String(error).split("\n")[0]})`];
  } finally {
    await tab.close();
  }
}

/** Runs in the page. */
async function inspect({ tokens, reset }: { tokens: Token[]; reset: string }): Promise<string[]> {
  // Such as the proof for a search engine that the site is yours. It is no page for visitors.
  if (!document.doctype) return [];
  // The framework may take over the page after it has loaded.
  await new Promise((done) => requestIdleCallback(done, { timeout: 1000 }));

  interface Declaration {
    where: string;
    property: string;
    /** Without its texts and addresses. */
    value: string;
    raw: string;
    /** It stands in the layer of the reset. */
    base: boolean;
    /** It has another value for the left than for the right. */
    sided: boolean;
  }
  const found = new Set<string>();
  const declarations: Declaration[] = [];
  const classes = new Set<string>();
  const known = new Set(tokens.map(([name]) => name));
  const registered = new Set<string>();

  // 1. What the page declares: its rules, its style attributes and the colours in other attributes.
  const MEASURES = /^(?:px|r?em|r?ex|r?ch|r?ic|r?cap|r?lh|pt|pc|cm|mm|q|in|m?s)$/i;
  const NUMBERS = /(?<![\w.#-])([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|[a-z]+)?/gi;
  const breakpoints = new Set(tokens.filter(([name]) => /^--(?:breakpoint|container)-/.test(name)).map(([, value]) => value));
  const withoutEscapes = (selector: string): string =>
    selector.replace(/\\([\da-f]{1,6})\s?|\\(.)/gi, (_, code?: string, character = "") => (code ? String.fromCodePoint(Number.parseInt(code, 16)) : character));

  const readCondition = (kind: string, condition: string): void => {
    for (const [length, , unit = ""] of condition.matchAll(NUMBERS)) {
      if (MEASURES.test(unit) && !breakpoints.has(length)) found.add(`${kind} ${condition} :: ${length} is no breakpoint of the design system; use one, or declare it`);
    }
  };
  /** The parts of a shorthand, such as margin, stand in the order top, right, bottom, left; those of the corners begin at the top left. */
  const isSided = (style: CSSStyleDeclaration, property: string, value: string): boolean => {
    // A text for screen readers only, such as the one with which a framework announces a new page, has no side to be seen on.
    if (style.clip.startsWith("rect(0")) return false;
    if (/^(?:text-align|float|clear)$/.test(property)) return /^(?:left|right)$/.test(value);
    const twin = property.replace(/^(?!--)(.*-)?(left|right)\b(?!-style)/, (_, start = "", side: string) => start + (side === "left" ? "right" : "left"));
    // The middle is the middle from both sides.
    if (twin !== property) return value !== "50%" && style.getPropertyValue(property) !== style.getPropertyValue(twin);
    if (!/^(?:inset|(?:scroll-)?(?:margin|padding)|border-(?:width|color|radius))$/.test(property)) return false;
    const [first, second = first, third = first, fourth = second] = value.match(/(?:[^\s()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))+/g) ?? [];
    return property === "border-radius" ? first !== second || third !== fourth : second !== fourth;
  };
  const readStyle = (style: CSSStyleDeclaration, where: string, base = false): void => {
    // Without addresses and texts, a semicolon ends a declaration.
    const text = style.cssText.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/url\([^)]*\)/g, "url()");
    for (const declaration of text.split(";")) {
      const [, property, value = ""] = /^\s*([\w-]+)\s*:\s*(.*?)\s*(?:!important\s*)?$/s.exec(declaration) ?? [];
      if (property !== undefined) declarations.push({ where, property, value, raw: style.getPropertyValue(property), base, sided: isSided(style, property, value) });
    }
  };
  const nameOf = (rule: CSSRule): string => {
    if ("selectorText" in rule) return withoutEscapes(String(rule.selectorText));
    if (rule.parentRule instanceof CSSKeyframesRule) return `@keyframes ${rule.parentRule.name}`;
    // Declarations behind a nested rule belong to the rule around it.
    return rule.parentRule ? nameOf(rule.parentRule) : "@page";
  };
  /** Of rules for elsewhere, such as paper, only the names of the classes count. */
  const readRules = (rules: CSSRuleList, base = false, elsewhere = false): void => {
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) continue;
      if (rule instanceof CSSPropertyRule) registered.add(rule.name);
      if (rule instanceof CSSImportRule) readSheet(rule.styleSheet, rule.href);
      if (rule instanceof CSSStyleRule) for (const [, name = ""] of rule.selectorText.matchAll(/\.((?:\\[\da-f]{1,6}\s?|\\.|[\w-]|[^\0-\x7f])+)/gi)) classes.add(withoutEscapes(name));
      if (rule instanceof CSSMediaRule || rule instanceof CSSContainerRule) readCondition(rule instanceof CSSMediaRule ? "@media" : "@container", rule.conditionText);
      if ("style" in rule && !elsewhere) readStyle(rule.style as CSSStyleDeclaration, nameOf(rule), base);
      if ("cssRules" in rule) {
        // The second is for a visitor who has replaced all colours.
        const leaves = rule instanceof CSSMediaRule && /^print$|forced-colors/.test(rule.conditionText);
        readRules(rule.cssRules as CSSRuleList, base || (rule instanceof CSSLayerBlockRule && rule.name === "base"), elsewhere || leaves);
      }
    }
  };
  const readSheet = (sheet: CSSStyleSheet | null, name: string): void => {
    try {
      if (!sheet) throw new Error();
      readRules(sheet.cssRules);
    } catch {
      found.add(`stylesheet ${name} :: cannot be read; if it comes from another site, copy it into this one`);
    }
  };
  /** Of an SVG in the page, too. In a <mask> they are no colours but say what is seen. */
  const COLOURS = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color", "bgcolor"];
  const readTree = (root: Document | ShadowRoot): void => {
    for (const link of root.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i]')) if (!link.sheet) readSheet(null, link.href);
    for (const sheet of [...root.styleSheets, ...root.adoptedStyleSheets]) readSheet(sheet, sheet.href ?? "<style>");
    for (const element of root.querySelectorAll<HTMLElement | SVGElement>("*")) {
      const tag = `<${element.localName}>`;
      if (element.hasAttribute("style")) readStyle(element.style, `${tag} style`);
      if (element.hasAttribute("media")) readCondition(`${tag} media`, element.getAttribute("media") ?? "");
      if (element.localName === "font") found.add(`${tag} :: this element sets a typeface, a size and a colour of its own; use a class`);
      for (const name of element.closest("mask") ? [] : COLOURS) {
        const raw = element.getAttribute(name);
        if (raw !== null) declarations.push({ where: tag, property: name, value: raw.replace(/url\([^)]*\)/, "url()"), raw, base: false, sided: false });
      }
      if (element.shadowRoot) readTree(element.shadowRoot);
    }
  };
  const resetSheet = new CSSStyleSheet();
  resetSheet.replaceSync(reset);
  readRules(resetSheet.cssRules);
  const ofReset = new Set(declarations.splice(0).map(({ property, value }) => `${property}: ${value}`));
  readTree(document);

  // 2. Whether each value is taken from a token, and from one of the right kind.
  /** The variables whose values a value takes. Others can stand in it, too, as names of what moves. */
  const namesIn = (value: string): string[] => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name = ""]) => name);
  const users = new Map<string, Set<string>>();
  for (const { property, value } of declarations) for (const name of namesIn(value)) users.set(name, (users.get(name) ?? new Set()).add(property));
  /** The properties in which a declaration ends: itself, or for a variable those that use it, also through other variables. */
  const endsOf = (property: string, seen = new Set<string>()): string[] => {
    if (!property.startsWith("--")) return [property];
    if (seen.has(property)) return [];
    seen.add(property);
    return [...(users.get(property) ?? [])].flatMap((user) => endsOf(user, seen));
  };

  const COLOURED = /color|background|border|outline|fill|stroke|shadow|decoration|column-rule|filter|image|emphasis/;
  /** Where whole numbers and simple shares are a choice of the design, too. */
  const SCALED = /^(?:font|line-height|margin|padding|(?:row-|column-)?gap|.*filter|scale|zoom)/;
  /** What a token is made for, by the start of its name. One that stands in no line fits everywhere. */
  const KINDS: [names: RegExp, properties: RegExp][] = [
    [/^--color-/, COLOURED],
    [/^--(?:leading-|text-.+--line-height$)/, /^(?:font|line-height)$/],
    [/^--text-(?!(?:underline|decoration|shadow|indent)-|.+--)/, /^font(?:-size)?$/],
    [/^--font-weight-/, /^font(?:-weight)?$/],
    [/^--font-(?!weight-)/, /^font(?:-family)?$/],
    [/^--radius-/, /radius$|^clip-path$/],
    [/^--(?:spacing|container|breakpoint)-/, /^(?!font|letter-|outline(?!-offset)|border(?!-spacing)|.*(?:color|fill|stroke|opacity|scale))/],
  ];
  const FREE_WORDS = /^(?:transparent|currentcolor|inherit|initial|unset|revert|revert-layer)$/i;
  /** var() with a reserve value. That of a token is never used. */
  const RESERVE = /var\(\s*(--[\w-]+)\s*,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g;
  /** The first part of a value that is written down and not taken from a token. */
  const literal = (property: string, value: string): string | undefined => {
    const ends = endsOf(property);
    const endsIn = (properties: RegExp): boolean => ends.some((end) => properties.test(end));
    // Without the names of variables, and without a colour that cannot be seen.
    const text = value.replace(RESERVE, (all, name: string) => (known.has(name) ? "var(--)" : all)).replace(/--[\w-]+/g, "--").replace(/rgba\(0, 0, 0, 0\)|#0000(?:0000)?\b/g, " ");
    const isFont = endsIn(/^font(?:-family|-size|-weight)?$/);
    // What a mask is painted with says what is seen, and is no colour.
    const isColoured = ends.some((end) => COLOURED.test(end) && !end.includes("mask"));
    if (isFont && text.includes('""')) return "a typeface";
    const colour = isColoured && /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|(?:ok)?lab|(?:ok)?lch|color|color-mix|light-dark)\(/i.exec(text)?.[0];
    if (colour) return colour.replace("(", "()");
    for (const [word] of text.matchAll(/(?<![\w.#-])-?[a-z][\w-]*(?![\w(-])/gi)) {
      if (!FREE_WORDS.test(word) && (isFont || (isColoured && CSS.supports("color", word)) || (endsIn(/^(?:border|outline|column-rule)/) && /^(?:thin|thick)$/i.test(word)))) return word;
    }
    // A token times a number is a value of its own.
    const isProduct = /calc\(.*var\(/.test(text);
    for (const [number, amount, unit = ""] of text.matchAll(NUMBERS)) {
      const size = Math.abs(Number(amount));
      // Beyond the last one is Tailwind's way to say "round".
      if (size === 0 || (size === 1 && /^(?:px|em)?$/.test(unit)) || (size === 100 && unit === "%") || size > 1e6) continue;
      if (endsIn(SCALED) || MEASURES.test(unit) || (isProduct && unit === "")) return number;
      if (/^(?:fr)?$/.test(unit) ? !Number.isInteger(size) : !isSimple(size, unit) && !endsIn(/position/)) return number;
    }
    return undefined;
  };
  /** A share or a turn in whole 24ths or tenths, as in w-1/3 or h-[90vh]. Builds round them. */
  const isSimple = (size: number, unit: string): boolean => {
    const whole = /^(?:%|[sld]?v\w+|cq\w+)$/i.test(unit) ? 100 : { deg: 360, turn: 1 }[unit];
    return whole === undefined || [24, 10].some((parts) => Math.abs((size / whole) * parts - Math.round((size / whole) * parts)) < 0.01);
  };

  const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  /** The colour, each part from 0 to 255, of colours painted one over the other. */
  const paint = (...colours: string[]): number[] => {
    if (!canvas) return [];
    canvas.clearRect(0, 0, 1, 1);
    for (const colour of colours) {
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
    }
    return [...canvas.getImageData(0, 0, 1, 1).data];
  };
  const frame = document.body.appendChild(document.createElement("i"));
  // What the sample shows when it has nothing of its own.
  frame.style.cssText = 'color: #01010101; font-family: "-"';
  const sample = frame.appendChild(document.createElement("i"));
  /** Two ways to write the same value: a build shortens them. */
  const isSame = (one: string, other: string): boolean => {
    const plain = (value: string): string =>
      value.toLowerCase().replace(/(?<![\w#.])(\d*\.?\d+)(ms\b)?/g, (_, number: string, isTime?: string) => (isTime ? `${Number(number) / 1000}s` : String(Number(number)))).replace(/["'\s]/g, "");
    if (plain(one) === plain(other)) return true;
    // A build also writes a colour in another notation, for older browsers. Rounded, each part can differ by one or two.
    if ([one, other].every((value) => !value.includes("var(") && CSS.supports("color", value))) {
      const colour = paint(other);
      return paint(one).every((part, index) => Math.abs(part - (colour[index] ?? 0)) <= 2);
    }
    // Values with colours in them.
    return ["box-shadow", "background-image"].some((property) => {
      const [first, second] = [one, other].map((value) => {
        sample.style.cssText = "";
        sample.style.setProperty(property, value);
        return sample.style.getPropertyValue(property);
      });
      return first !== "" && !first?.includes("var(") && first === second;
    });
  };
  /** Tailwind writes a shadow out, with a variable around its colour. */
  const isShadowToken = ({ property, value }: Declaration): boolean => {
    if (!/^(?:--tw-(?:inset-)?shadow|text-shadow)$/.test(property)) return false;
    const plain = value.replace(/var\(--tw-[\w-]+, ?((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, "$1");
    return tokens.some(([, token]) => isSame(token, plain));
  };

  /** Colours and typefaces, as the browser writes them, that need no further finding: those of the tokens, and those already found. */
  const explained = new Set(["rgba(0, 0, 0, 0)", "none"]);
  const explain = (property: string, value: string): void => {
    sample.style.cssText = `font-family: ${value}; color: ${value}; ${property}: ${value}`;
    const { color, backgroundColor, fontFamily } = getComputedStyle(sample);
    for (const shown of [color, backgroundColor, fontFamily]) explained.add(shown);
  };
  for (const [name, value] of tokens) explain(name, value);
  /** What the tokens themselves are made of, such as a font that Next.js loads: it writes its name in a variable, and in a class. */
  const parts = new Set(tokens.flatMap(([, value]) => namesIn(value)));
  const adopted = declarations.filter(({ property }) => parts.has(property) && !known.has(property)).map(({ raw }) => raw);
  const declared = new Set([...known, ...registered, ...declarations.map(({ property }) => property)]);
  for (const declaration of declarations) {
    const { where, property, value, raw, base, sided } = declaration;
    const text = `${where} { ${property}: ${value} }`;
    if (known.has(property)) {
      if (tokens.some(([name, token]) => name === property && isSame(token, raw))) continue;
      found.add(`${text} :: gives a token another value; change it where it is declared, or use another token`);
      explain(property, raw);
      continue;
    }
    if (adopted.some((other) => isSame(other, raw)) || (base && ofReset.has(`${property}: ${value}`)) || isShadowToken(declaration)) continue;
    // The start values of Tailwind's own variables, for browsers without @property.
    if (/^--tw-/.test(property) && /^\*,/.test(where)) continue;
    const part = literal(property, value);
    if (part !== undefined) {
      found.add(`${text} :: ${part} is not taken from the design system; use a token, or declare one`);
      explain(property, raw);
    }
    if (sided) found.add(`${text} :: is the wrong side in a language written from right to left; use start and end`);
    for (const [, name = ""] of value.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) if (!declared.has(name)) found.add(`${text} :: ${name} is declared nowhere; correct the name, or declare it`);
    for (const name of namesIn(value)) {
      const kind = known.has(name) && KINDS.find(([names]) => names.test(name))?.[1];
      const end = kind && endsOf(property).find((candidate) => !kind.test(candidate));
      if (end) found.add(`${text} :: ${name} is not made for ${end}; use a token of that kind`);
    }
  }
  frame.remove();

  // 3. What the visitor sees in the end, whatever gave it: also the styles that the browser has for an element.
  const luminance = (parts: number[]): number => {
    const [r = 0, g = 0, b = 0] = parts.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  /** The colours behind an element, the lowest first; nothing when a picture is among them, which is for people to judge. */
  const groundOf = (element: Element | null, above: string[] = []): string[] | undefined => {
    if (!element) return ["white", ...above];
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    if (backgroundImage !== "none") return undefined;
    const ground = [backgroundColor, ...above];
    return paint(backgroundColor)[3] === 255 ? ground : groundOf(element.parentElement, ground);
  };
  /** 1.4.3 of WCAG 2.2 AA. */
  const readText = (element: Element, what: string, { color, fontSize, fontWeight }: CSSStyleDeclaration): void => {
    const ground = groundOf(element);
    if (!ground) return;
    const colour = paint(...ground);
    const [dark = 0, light = 0] = [luminance(paint(...ground, color)), luminance(colour)].sort((a, b) => a - b);
    const contrast = (light + 0.05) / (dark + 0.05);
    const needed = parseFloat(fontSize) >= (Number(fontWeight) >= 700 ? 18.66 : 24) ? 3 : 4.5;
    if (contrast < needed) found.add(`${what} shows ${color} on rgb(${colour.slice(0, 3).join(", ")}) :: a contrast of ${contrast.toFixed(2)}:1 is too low to read; it takes ${needed}:1`);
  };
  const grounds = [document.body, document.documentElement].map((element) => getComputedStyle(element).backgroundColor);
  if (grounds.every((colour) => colour === "rgba(0, 0, 0, 0)")) found.add("<body> :: no background, so the browser chooses it; give it a colour of the design system");
  for (const element of document.querySelectorAll("html, body, body *")) {
    const tag = `<${element.localName}>`;
    for (const name of element.classList) if (!classes.has(name)) found.add(`class "${name}" in the HTML :: no rule has it; correct the name, or declare its value in the design system`);
    if (element.closest("mask, clipPath, script, style")) continue;
    const style = getComputedStyle(element);
    const properties = ["color", "background-color", "font-family"];
    if (element instanceof SVGGeometryElement) properties.push("fill", "stroke");
    if (style.appearance !== "none" && element.matches("input[type=checkbox], input[type=radio], input[type=range], progress")) properties.push("accent-color");
    for (const property of properties) {
      const value = style.getPropertyValue(property);
      if (explained.has(value) || value.startsWith("url(")) continue;
      if (![...explained].some((other) => isSame(other, value))) found.add(`${tag} shows { ${property}: ${value} } :: not taken from the design system; the browser chooses it where no rule does`);
      explained.add(value);
    }
    if (element.closest("svg")) continue;
    const isField = element.matches("select, textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=hidden])");
    if (isField || [...element.childNodes].some((node) => node instanceof Text && node.data.trim() !== "")) readText(element, tag, style);
    if (isField && element.getAttribute("placeholder")) readText(element, `${tag}::placeholder`, getComputedStyle(element, "::placeholder"));
  }
  return [...found];
}
