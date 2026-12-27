/**
 * Checks that the site shows no colour, size, typeface or duration that its design system (src/design/tokens.css and
 * brand.css) does not declare, that every text in the HTML is readable on its ground, and that a checkbox or a radio button
 * which the site draws itself can be seen, with its tick. It reads the built and running site, so it does not matter how a value
 * got there: a class, a <style>, a CSS module, an attribute or a script. A value that is needed once is declared in the design
 * system, too. Each of its values is called a token. After the pages it reads the catalogue of the components (catalogue.ts), so
 * that a component or a look that no page shows is held to the same.
 * No rule or style may name a file of another server either, not even for a state such as hover or for print. The site itself
 * is none, nor is the address that one of its pages gives itself in <link rel="canonical">.
 *
 * These values are always allowed, but not in an aspect-ratio: 0, 1, 1em and 100%; for boxes, grids and places also whole
 * numbers (columns, layers), simple shares such as 50% or a third, and turns by a multiple of 15 or 36 degrees; 50% for a
 * round corner; and the place of an element in a list, when a delay counts with it: calc(var(--i) * var(--a-token)). Rules for
 * print and for forced colours are free, and so are the colours of a mask, the sides, the contrast and the 1px of a text for
 * screen readers only, the accent of a control that nobody sees, the widths of Tailwind's class "container", what Tailwind's
 * reset gives a plain element, a value for older browsers that the same selector replaces in an @supports, and the curve of
 * fade() and slide() of Astro, with their times as long as the site sets none.
 * A token with color(display-p3 ...) behind one with color-mix() is reported, because there the build keeps only its colour for
 * older browsers, and every visitor sees that one. Write it with oklch().
 * It holds to the same what a CMS or Markdown writes into a text: its classes, its colours and columns set to the left or right.
 * Write a rule for such a class in src/design/design.css, and switch the rest off where the text is made. A text needs its
 * contrast in a disabled control, too, although WCAG leaves that one free.
 * It does not see: pictures, <canvas>, the inside of an <iframe>, a shape that <use> takes from another file, <meta
 * name="theme-color">, the steps of an animation that a script starts, an animation that is written in an SVG (<animate>
 * cannot take a token), what appears only after an action, some time after loading or in a window of another width, a page
 * whose script sends its visitor to another page of another server at once, a stylesheet that a <noscript> links, a frame or
 * a <use> in one, the size that a browser gives a control, the colours of a <meter>, what a script or a <style> of its own
 * gives a component that no page uses, a file that holds nothing but text, without a doctype, a border whose width the
 * browser chose (3px) where a rule of the page gives another one that width, and in a rule for print a shorthand with var()
 * of which a later declaration replaces a part.
 * It does not judge: whether a token of the right kind is the right one; sides inside a position, an origin or a gradient; the
 * width and height that an attribute gives a picture or a frame, as they also keep its place free while it loads; outdated
 * attributes other than color, bgcolor and align; a variable that only another page declares; the geometry of a drawing in an SVG,
 * with its attributes for the width of its strokes and the opacity of its fills and strokes, and in CSS, where the arrow of a
 * list and the tick of a checkbox are drawn with simple turns and shares; the classes in a shadow root and in a <noscript>; what
 * an opacity takes from the contrast of a text; the contrast of a text on a picture, on a layer with an opacity or one that a
 * ::before or ::after paints, in a table with a ground in a column, in a state such as hover, in an SVG, in ::before or
 * ::after, in a shadow root, or anywhere but in the middle of its first line; a box that is disabled, whose edge or tick is a
 * shadow, an outline, a gradient, a letter or another element, or whose edge stands in its ::before or ::after; the tick of a
 * box that is not ticked on the page; and a ticked box that has none.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { BrowserContext } from "playwright-core";
import { serveCatalogue } from "./catalogue.ts";
import { readStylesheet } from "./links.ts";
import { askPage, launch, openContext, openPage, shorter } from "./responsive.ts";

const DESIGN = ["src/design/tokens.css", "src/design/brand.css"];

type Token = [name: string, value: string];

interface Given {
  tokens: Token[];
  /** What Tailwind's own reset declares, such as the size of <small>. */
  reset: string;
  /** The times and curves that fade() and slide() of Astro have of their own. */
  transitions: string[];
}

/** What one page says. */
interface Answer {
  /** It is no page for visitors, but a file such as the proof for a search engine. */
  isFile?: boolean;
  findings: string[];
  /** The names of the variables that it declares, and the address that it gives the site. */
  declared: string[];
  /** Findings that hold only when no other page declares the variable, or the address, either. */
  undeclared: [name: string, finding: string][];
}
/** The declarations of a rule or an element that name files, and what the addresses in them are relative to. */
type Style = [where: string, css: string, base: string];

/** Opens every page once, and then the catalogue of the components. Returns a line for each finding, with the first page that shows it. */
export async function checkDesign(origin: string, pages: readonly string[], withCatalogue = false): Promise<string[]> {
  const css = DESIGN.map((file) => readFileSync(file, "utf8")).join("\n").replace(/\/\*.*?\*\//gs, "");
  const tokens = [...css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map(([, name = "", value = ""]): Token => [name, value.trim()]);
  if (tokens.length === 0) throw new Error(`${DESIGN.join(" and ")} declare nothing.`);
  const reset = readFileSync(createRequire(import.meta.url).resolve("tailwindcss/preflight.css"), "utf8");
  // Only a project with Astro has this module.
  const address = "astro/virtual-modules/transitions.js";
  const effects: string = await import(address).then(({ fade, slide }) => JSON.stringify([fade(), slide()]), () => "");
  const transitions = [...effects.matchAll(/"(?:duration|delay|easing)":(?:"([^"]*)"|(\d+))/g)].map(([, text, milliseconds]) => text ?? `${milliseconds}ms`);
  const found = new Map<string, string>();
  const declared = new Set<string>();
  const undeclared = new Map<string, [name: string, page: string]>();
  const browser = await launch();
  try {
    const context = await openContext(browser, origin);
    // Without the catalogue, the pages of the site are read all the same.
    const missCatalogue = (error: unknown): string[] => {
      found.set(`the catalogue of the components could not be shown (${String(error).split("\n")[0]})`, "");
      return [];
    };
    const catalogue = withCatalogue ? await serveCatalogue(context, origin, pages).catch(missCatalogue) : [];
    let [isLeft, isRead] = [false, false];
    for (const page of [...pages, ...catalogue]) {
      const answer = await inspectPage(context, origin + page, { tokens, reset, transitions });
      if (!answer) {
        isLeft = true;
        continue;
      }
      if (!answer.isFile && pages.includes(page)) isRead = true;
      for (const finding of answer.findings) if (!found.has(finding)) found.set(finding, page);
      for (const name of answer.declared) declared.add(name);
      for (const [name, finding] of answer.undeclared) if (!undeclared.has(finding)) undeclared.set(finding, [name, page]);
    }
    if (isLeft && !isRead) found.set("no page of the site could be read, because a script sends every visitor to another server; let it do so only on the live site", "");
  } finally {
    await browser.close();
  }
  for (const [finding, [name, page]] of undeclared) if (!declared.has(name)) found.set(finding, page);
  return [...found].map(([finding, page]) => (page ? `${shorter(page)}: ` : "") + shorten(finding));
}

/** An element can have a long list of classes. What is shown and what is wrong stand behind it, and have to stay. */
function shorten(finding: string): string {
  const [subject = "", ...reason] = finding.split(" :: ");
  return [subject.length > 200 ? `${subject.slice(0, 90)}…${subject.slice(-100)}` : subject, ...reason].join(" :: ");
}

/** Nothing for a page whose script sends its visitor on to another server, such as one that only leads to a booking service. */
async function inspectPage(context: BrowserContext, url: string, given: Given): Promise<Answer | undefined> {
  const tab = await context.newPage();
  const missing = new Set<string>();
  // The browser shows a stylesheet that is not there as an empty one.
  tab.on("response", (response) => {
    if (response.request().resourceType() === "stylesheet" && response.status() >= 400) {
      missing.add(`stylesheet ${new URL(response.url()).pathname} :: cannot be read: status ${response.status()}; correct its address`);
    }
  });
  /** The address to which the visitor was sent last. That it failed can be told only after the browser shows its own page. */
  let unanswered = url;
  tab.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === tab.mainFrame()) unanswered = request.url();
  });
  try {
    await openPage(tab, url);
    const read = await askPage(tab, () => tab.evaluate(inspect, given));
    if (!read) {
      const [page, next] = [new URL(url), new URL(unanswered)];
      // The same page on another server is the live site: a script in the layout may do this to every page.
      if (next.origin !== page.origin && next.pathname.replace(/\/$/, "") !== page.pathname.replace(/\/$/, "")) return undefined;
      throw new Error(`a script sends its visitor to ${shorter(unanswered)}, which does not answer here; let it do so only on the live site`);
    }
    const { styles, ...answer } = read;
    return { ...answer, findings: [...missing, ...answer.findings], undeclared: [...answer.undeclared, ...listForeign(styles, new URL(url).origin)] };
  } catch (error) {
    return { findings: [`the page :: could not be read (${String(error).split("\n")[0]})`], declared: [], undeclared: [] };
  } finally {
    await tab.close();
  }
}

/** The files of other servers that these styles name. "#id" is a part of the page, whatever the base is. */
function listForeign(styles: readonly Style[], origin: string): Answer["undeclared"] {
  return styles.flatMap(([where, css, base]) =>
    readStylesheet(css)
      .flatMap((address) => (address.startsWith("#") ? [] : (URL.parse(address, base) ?? [])))
      .filter((address) => /^https?:$/.test(address.protocol) && address.origin !== origin)
      .map((address): [string, string] => [address.origin, `${where} asks another server for ${address.href} :: keep the file in the project and write its address without a server; if it is the address of this site, name it in <link rel="canonical">`]),
  );
}

/** Runs in the page. */
async function inspect({ tokens, reset, transitions }: Given): Promise<(Answer & { styles: Style[] }) | undefined> {
  // The browser's own page, which it shows for an address that does not answer.
  if (location.protocol === "chrome-error:") return undefined;
  // Such as the proof for a search engine that the site is yours. It is no page for visitors.
  if (!document.doctype && !document.querySelector("body *, link, style")) return { findings: [], declared: [], undeclared: [], isFile: true, styles: [] };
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
    important?: boolean;
    /** The rules among which its own stands. */
    list?: CSSRuleList;
  }
  const found = new Set<string>();
  const undeclared: Answer["undeclared"] = [];
  const styles: Style[] = [];
  let declarations: Declaration[] = [];
  const classes = new Set<string>();
  const known = new Set(tokens.map(([name]) => name));

  // 1. What the page declares: its rules, its style attributes and the values in other attributes.
  /** The units of shares, turns and resolutions. Every other one measures a length or a time. */
  const SHARES = /^(?:%|fr|deg|turn|x|dppx|[sld]?v\w+|cq\w+)?$/i;
  const NUMBERS = /(?<![\w.#-])([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|[a-z]+)?/gi;
  const breakpoints = new Set(tokens.filter(([name]) => /^--(?:breakpoint|container)-/.test(name)).map(([, value]) => value));
  const withoutEscapes = (selector: string): string =>
    selector.replace(/\\([\da-f]{1,6})\s?|\\(.)/gi, (_, code?: string, character = "") => (code ? String.fromCodePoint(Number.parseInt(code, 16)) : character));

  /** Every part of the condition is for paper, or for a visitor who has replaced all colours. */
  const isElsewhere = (condition: string): boolean =>
    condition.split(",").every((query) => /^\s*(?:only )?print\b|^(?!.*\b(?:not|or)\b).*\(forced-colors(?:: ?active)?\)/.test(query));
  const readCondition = (kind: string, condition: string): void => {
    if (isElsewhere(condition)) return;
    for (const [length, , unit = ""] of condition.matchAll(NUMBERS)) {
      if (!SHARES.test(unit) && !breakpoints.has(length)) found.add(`${kind} ${condition} :: ${length} is no breakpoint of the design system; use the value of a --breakpoint-* or --container-* token, or declare one in src/design/`);
    }
  };
  /** The box of a text for screen readers only, such as the one with which a framework announces a new page: nothing of it is seen. */
  const isCutOff = (style: CSSStyleDeclaration): boolean =>
    /^rect\(([01]px), \1, \1, \1\)$/.test(style.getPropertyValue("clip")) || /^inset\((?:50|100)%\)$/.test(style.getPropertyValue("clip-path"));
  /** The parts of a shorthand, such as margin, stand in the order top, right, bottom, left; those of the corners begin at the top left. */
  const isSided = (style: CSSStyleDeclaration, property: string, value: string): boolean => {
    if (isCutOff(style)) return false;
    if (/^(?:text-align|float|clear|justify-(?:content|items|self))$/.test(property)) return /^(?:left|right)$/.test(value);
    const twin = property.replace(/^(?!--)(.*-)?(left|right)\b(?!-style)/, (_, start = "", side: string) => start + (side === "left" ? "right" : "left"));
    // The middle is the middle from both sides.
    if (twin !== property) return value !== "50%" && style.getPropertyValue(property) !== style.getPropertyValue(twin);
    if (!/^(?:inset|(?:scroll-)?(?:margin|padding)|border-(?:width|color|radius))$/.test(property)) return false;
    const [first, second = first, third = first, fourth = second] = value.match(/(?:[^\s()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))+/g) ?? [];
    return property === "border-radius" ? first !== second || third !== fourth : second !== fourth;
  };
  const readStyle = (style: CSSStyleDeclaration, where: string, base = false, list?: CSSRuleList): void => {
    // Without addresses and texts, a semicolon ends a declaration.
    const text = style.cssText.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/url\([^)]*\)/g, "url()").replace(/\s+/g, " ");
    for (const declaration of text.split(";")) {
      const [, property, value = ""] = /^\s*([\w-]+)\s*:\s*(.*?)\s*(?:!important\s*)?$/s.exec(declaration) ?? [];
      if (property === undefined || ((property === "clip" || /^-?1px$/.test(value)) && isCutOff(style))) continue;
      if (value === "" && !property.startsWith("--")) {
        found.add(`${where} :: a shorthand with var() cannot be read, because a declaration behind it replaces a part of it, as border-bottom does with border; write its parts one by one`);
        continue;
      }
      // The browser writes "border: none" back with the width medium.
      const line = `${value} ${style.getPropertyValue(property.replace(/(?:-width)?$/, "-style"))}`;
      if (/medium/.test(value) && /none|hidden/.test(line) && /^(?:medium|none|hidden|currentcolor|\s)+$/i.test(line)) continue;
      // The page transitions of Astro name their animations astroFadeIn, astroSlideToLeft and the like.
      if (style.getPropertyValue("animation-name").startsWith("astro") && /^[, ]*$/.test(transitions.reduce((rest, own) => rest.replaceAll(own, ""), value))) continue;
      declarations.push({ where, property, value, raw: style.getPropertyValue(property), base, sided: isSided(style, property, value), important: style.getPropertyPriority(property) !== "", list });
    }
  };
  const nameOf = (rule: CSSRule): string => {
    const around = rule.parentRule ? nameOf(rule.parentRule) : "";
    if ("selectorText" in rule) return `${around} ${withoutEscapes(String(rule.selectorText))}`.trim();
    if (rule instanceof CSSScopeRule) return `${around} @scope (${withoutEscapes(rule.start ?? "")})`.trim();
    // Such as @position-try --above. A step of @keyframes, and declarations behind a nested rule, belong to the rule around them.
    const [name] = /^@(?!media|supports|layer|container|scope|starting-style)[\w-]+ [\w-]+/.exec(rule.cssText) ?? [];
    return name ?? around;
  };
  const readFiles = ({ cssText }: CSSStyleDeclaration, where: string, base = document.baseURI): void => {
    if (/url\(|image-set\(/i.test(cssText)) styles.push([where, cssText, base]);
  };
  /** Of rules for elsewhere, such as paper, only the names of the classes and the files count. */
  const readRules = (rules: CSSRuleList, base = false, elsewhere = false): void => {
    for (const rule of rules) {
      // "@font-face" and "@page" have no name of their own.
      if ("style" in rule) readFiles(rule.style as CSSStyleDeclaration, nameOf(rule) || (/^@[\w-]+/.exec(rule.cssText)?.[0] ?? ""), rule.parentStyleSheet?.href ?? undefined);
      if (rule instanceof CSSFontFaceRule || rule instanceof CSSPageRule) continue;
      // The start value of a variable. That of a token is never seen, as the page gives it its own.
      if (rule instanceof CSSPropertyRule && !known.has(rule.name)) {
        const value = rule.initialValue ?? "";
        declarations.push({ where: "@property", property: rule.name, value, raw: value, base, sided: false });
      }
      if (rule instanceof CSSImportRule) {
        readCondition("@import", rule.media.mediaText);
        readSheet(rule.styleSheet, rule.href, elsewhere);
      }
      const selectors = rule instanceof CSSStyleRule ? [rule.selectorText] : rule instanceof CSSScopeRule ? [rule.start, rule.end] : [];
      for (const [, name = ""] of selectors.join().matchAll(/\.((?:\\[\da-f]{1,6}\s?|\\.|[\w-]|[^\0-\x7f])+)/gi)) classes.add(withoutEscapes(name));
      if (rule instanceof CSSMediaRule || rule instanceof CSSContainerRule) readCondition(rule instanceof CSSMediaRule ? "@media" : "@container", rule.conditionText);
      if ("style" in rule && !elsewhere) readStyle(rule.style as CSSStyleDeclaration, nameOf(rule), base, rules);
      if ("cssRules" in rule) {
        const leaves = rule instanceof CSSMediaRule && isElsewhere(rule.conditionText);
        readRules(rule.cssRules as CSSRuleList, base || (rule instanceof CSSLayerBlockRule && rule.name === "base"), elsewhere || leaves);
      }
      // A build writes a value for older browsers, and behind it the real one with the same selector in an @supports.
      if (rule instanceof CSSSupportsRule && CSS.supports(rule.conditionText)) {
        const real = declarations.filter(({ list }) => list === rule.cssRules);
        declarations = declarations.filter((old) => old.list !== rules || !real.some(({ where, property, important }) => where === old.where && property === old.property && (important || !old.important)));
      }
    }
  };
  const readSheet = (sheet: CSSStyleSheet | null, name: string, elsewhere = false): void => {
    let rules: CSSRuleList | undefined;
    try {
      rules = sheet?.cssRules;
    } catch {
      // It comes from another site.
    }
    if (rules) readRules(rules, false, elsewhere || isElsewhere(sheet?.media.mediaText ?? ""));
    else found.add(`stylesheet ${name} :: cannot be read; if it comes from another site, copy it into this one`);
  };
  /** An element as it stands in the code, so that it can be found there. */
  const tagOf = (element: Element): string => {
    const names = [...element.classList].join(" ");
    return `<${element.localName}${names && ` class="${names}"`}>`;
  };
  const OF_DRAWINGS = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color", "font-size", "font-weight", "letter-spacing", "opacity"];
  const readTree = (root: Document | ShadowRoot): void => {
    for (const sheet of [...root.styleSheets, ...root.adoptedStyleSheets]) readSheet(sheet, sheet.href ?? "<style>");
    for (const element of root.querySelectorAll<HTMLElement | SVGElement>("*")) {
      const tag = `<${element.localName}>`;
      if (element.hasAttribute("style")) {
        readStyle(element.style, `${tag} style`);
        readFiles(element.style, `${tag} style`);
      }
      if (element.hasAttribute("media")) readCondition(`${tag} media`, element.getAttribute("media") ?? "");
      // With scripts, as here, it holds nothing but text. parseHTML() leaves out scripts and frames; TypeScript does not know it yet.
      if (element.localName === "noscript") readTree((Document as unknown as { parseHTML: (html: string, options: object) => Document }).parseHTML(element.textContent ?? "", { sanitizer: {} }));
      if (element.matches("font, big")) found.add(`${tag} :: an outdated element with a look of its own; use a class`);
      // In a <mask> or <clipPath> a colour says what is seen, and is none.
      for (const name of element.closest("mask, clipPath") ? [] : element instanceof SVGElement ? OF_DRAWINGS : ["color", "bgcolor", "align"]) {
        const raw = element.getAttribute(name);
        if (raw !== null) declarations.push({ where: tag, property: name, value: raw.replace(/url\([^)]*\)/, "url()"), raw, base: false, sided: name === "align" && /^(?:left|right)$/i.test(raw) });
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
  /** A token, or a length or time that is written down. */
  const isAmount = (part: string): boolean => (part.startsWith("var(") ? known.has(part.slice(4, -1)) : !SHARES.test(part.replace(/^[\d.]+/, "")));
  /** The variables by which such an amount is multiplied or divided. A delay may count with the place of an element in its list. */
  const factors = new Set<string>();
  for (const { property, value } of declarations) {
    if (endsOf(property).every((end) => /^(?:animation|transition)(?:-delay)?$/.test(end))) continue;
    for (const [, amount = "", name = ""] of value.matchAll(/(?<=(var\(--[\w-]+\)|[\d.]+[a-z]+) ?[*/] ?)var\((--[\w-]+)/g)) if (isAmount(amount)) factors.add(name);
    for (const [, name = "", amount = ""] of value.matchAll(/var\((--[\w-]+)[^()]*\)(?= ?\* ?(var\(--[\w-]+\)|[\d.]+[a-z]+))/g)) if (isAmount(amount)) factors.add(name);
  }

  const COLOURED = /color|background|border|outline|fill|stroke|shadow|decoration|column-rule|filter|image|emphasis/;
  /** Where whole numbers and simple shares are a choice of the design, too. */
  const SCALED = /^(?:font|line-height|letter-|word-|text-|margin|padding|(?:row-|column-)?gap|border.*radius|.*filter|scale|zoom)/;
  /** What a token is made for, by the start of its name. One that stands in no line fits everywhere. */
  const KINDS: [names: RegExp, properties: RegExp][] = [
    [/^--color-/, COLOURED],
    [/^--(?:leading-|text-.+--line-height$)/, /^(?:font|line-height)$/],
    [/^--text-(?!(?:underline|decoration|shadow|indent)-|.+--)/, /^font(?:-size)?$/],
    [/^--font-weight-/, /^font(?:-weight)?$/],
    [/^--font-(?!weight-)/, /^font(?:-family)?$/],
    [/^--radius-/, /radius$|^clip-path$/],
    [/^--aspect-/, /^aspect-ratio$/],
    [/^--(?:spacing|container|breakpoint)-/, /^(?!font|letter-|outline(?!-offset)|border(?!-spacing)|.*(?:color|fill|stroke|opacity|scale))/],
  ];
  const FREE_WORDS = /^(?:transparent|currentcolor|inherit|initial|unset|revert|revert-layer)$/i;
  const LINES = /^(?:border(?:-(?:top|right|bottom|left|(?:block|inline)(?:-start|-end)?))?|outline|column-rule)$/;
  /** What the page itself declares: Tailwind leaves out a token that nothing in src/ uses. */
  const declared = new Set(declarations.map(({ property }) => property));
  /** var() with a reserve value. That of a token is never used, unless the token is not in the page. */
  const RESERVE = /var\(\s*(--[\w-]+)\s*,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g;
  /** The first part of a value that is written down and not taken from a token. */
  const literal = (property: string, value: string): string | undefined => {
    const ends = endsOf(property);
    const endsIn = (properties: RegExp): boolean => ends.some((end) => properties.test(end));
    const text = value
      .replace(RESERVE, (all, name: string) => (known.has(name) && declared.has(name) ? "var()" : all))
      // A colour that cannot be seen.
      .replace(/rgba\(0, 0, 0, 0\)|#0000(?:0000)?\b/g, " ")
      // The colour of shadow-ink is the token itself.
      .replace(/color-mix\(in oklab, (var\(--[\w-]+\)) var\(--tw-[\w-]*alpha\), transparent\)/, "$1");
    const isFont = endsIn(/^font(?:-family|-size|-weight)?$/);
    // What a mask is painted with says what is seen, and is no colour.
    const isColoured = ends.some((end) => COLOURED.test(end) && !end.includes("mask"));
    if (isFont && text.includes('""')) return "a typeface";
    const colour = isColoured && /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|(?:ok)?lab|(?:ok)?lch|color|color-mix)\(/i.exec(text)?.[0];
    if (colour) return colour.replace("(", "()");
    for (const [word] of text.matchAll(/(?<![\w.#-])-?[a-z][\w-]*(?![\w(-])/gi)) {
      if (!FREE_WORDS.test(word) && (isFont || (isColoured && CSS.supports("color", word)) || (endsIn(/^(?:border|outline|column-rule)/) && /^(?:thin|medium|thick)$/i.test(word)))) return word;
    }
    const isLine = LINES.test(property) && /\b(?:solid|dashed|dotted|double|groove|ridge|inset|outset)\b/i.test(text);
    if (isLine && !/(?<![\w.#-])\.?\d/.test(text) && namesIn(value).every((name) => name.startsWith("--color-"))) return "the width of 3px that the browser chooses";
    // A token times a number is a value of its own.
    const isProduct = /calc\(.*var\(/.test(text) || factors.has(property);
    for (const { 0: number, 1: amount, 2: unit = "", index } of text.matchAll(NUMBERS)) {
      const size = Math.abs(Number(amount));
      const [before, behind] = [text.slice(0, index), text.slice(index + number.length)];
      const isFactor = isProduct || (text.includes("var(") && (/(?:\*|\(.*var\([^()]*\) ?\/) ?$/.test(before) || /^ ?\*/.test(behind)));
      const isScaled = endsIn(SCALED) || /\b(?:scale|matrix)\w*\([^()]*$/i.test(before);
      if (endsIn(/^aspect-ratio$/)) return number;
      // Tailwind writes "fully round" as a size beyond 1e6.
      if (size === 0 || (size === 1 && /^(?:em)?$/.test(unit)) || (size === 100 && unit === "%") || size > 1e6) continue;
      if (size === 50 && unit === "%" && ends.every((end) => /radius$/.test(end))) continue;
      if (isScaled || !SHARES.test(unit) || (isFactor && unit === "")) return number;
      if (/^(?:fr)?$/.test(unit) ? !Number.isInteger(size) : !isSimple(size, unit) && !endsIn(/position/)) return number;
    }
    return undefined;
  };
  /** A share or a turn in whole 24ths or tenths, as in w-1/3 or h-[90vh]. Builds round them. */
  const isSimple = (size: number, unit: string): boolean => {
    const whole = { deg: 360, turn: 1 }[unit] ?? 100;
    return unit === "x" || [24, 10].some((parts) => Math.abs((size / whole) * parts - Math.round((size / whole) * parts)) < 0.01);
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
  /** A build writes a colour in another notation. */
  const isSameColour = (one: string, other: string): boolean => paint(one).join() === paint(other).join();
  /** Two ways to write the same value: a build shortens them. */
  const isSame = (one: string, other: string): boolean => {
    const plain = (value: string): string =>
      value.replace(/(?<![\w#.])(\d*\.?\d+)(ms\b)?/g, (_, number: string, isTime?: string) => (isTime ? `${Number(number) / 1000}s` : String(Number(number)))).replace(/["'\s]/g, "");
    if (plain(one) === plain(other)) return true;
    if ([one, other].every((value) => !value.includes("var(") && CSS.supports("color", value))) return isSameColour(one, other);
    // Values with colours in them, as they look in the end.
    const COLOUR = /\b(?:rgba?|(?:ok)?lab|(?:ok)?lch|color)\([^()]*\)/g;
    return ["box-shadow", "background-image"].some((property) => {
      const [first = "", second = ""] = [one, other].map((value) => {
        sample.style.cssText = "";
        sample.style.setProperty(property, value);
        return getComputedStyle(sample).getPropertyValue(property);
      });
      const colours = second.match(COLOUR) ?? [];
      return !/^(?:none)?$/.test(first) && first.replace(COLOUR, "#") === second.replace(COLOUR, "#") && (first.match(COLOUR) ?? []).every((colour, index) => isSameColour(colour, colours[index] ?? ""));
    });
  };
  /** Tailwind writes a shadow out, with a variable around its colour, and as a filter each part of it on its own. */
  const isShadowToken = ({ property, value }: Declaration): boolean => {
    if (!/^(?:--tw-(?:(?:inset-)?shadow|drop-shadow-size)|text-shadow)$/.test(property)) return false;
    const shadow = value.replace(/\) drop-shadow\(/g, ", ").replace(/^drop-shadow\((.*)\)$/, "$1");
    return tokens.some(([, token]) => isSame(token, shadow));
  };

  /** Tailwind writes the values of the --breakpoint-* tokens into its class "container". */
  const isContainer = ({ where, property, value }: Declaration): boolean => /^\.(?:.+:)?container$/.test(where) && property === "max-width" && breakpoints.has(value);

  const SIDES = ["top", "right", "bottom", "left"];
  /** Colours, typefaces and widths of outlines, as the browser writes them, that need no further finding: those of the tokens, and those already found. */
  const explained = new Set(["none"]);
  const explain = (property: string, value: string): void => {
    sample.style.cssText = `font-family: ${value}; color: ${value}; ${property}: ${value}`;
    const { color, backgroundColor, fontFamily } = getComputedStyle(sample);
    for (const shown of [color, backgroundColor, fontFamily]) explained.add(shown);
  };
  /** The same for the widths of borders. Often one class gives a border its style, and another one its width. */
  const widths = new Set<string>();
  const explainLine = ({ property, raw }: Declaration): void => {
    // The sample has none of the variables that a rule declares for itself.
    const own = declarations.filter((other) => !known.has(other.property) && namesIn(raw).includes(other.property)).map((other) => `${other.property}: ${other.raw}; `);
    sample.style.cssText = `${own.join("")}outline-style: solid; border: 0 solid; ${property}: ${raw}`;
    const style = getComputedStyle(sample);
    if (property.startsWith("border")) {
      // A border without a style has the width that the browser chooses, too.
      for (const side of SIDES) if (!/none|hidden/.test(style.getPropertyValue(`border-${side}-style`))) widths.add(style.getPropertyValue(`border-${side}-width`));
    } else if (!/none|auto/.test(style.outlineStyle)) explained.add(style.outlineWidth);
  };
  for (const [name, value] of tokens) explain(name, value);
  /** What the tokens themselves are made of, such as a font that Next.js loads: it writes its name in a variable, and in a class. */
  const parts = new Set(tokens.flatMap(([, value]) => namesIn(value)).filter((name) => !known.has(name)));
  const adopted = declarations.filter(({ property }) => parts.has(property)).map(({ raw }) => raw);
  /** Tailwind's reset gives a line of 1px to <hr> alone. */
  const isOfReset = ({ where, property, value, base }: Declaration): boolean => base && ofReset.has(`${property}: ${value}`) && (value !== "1px" || where === "hr");
  for (const declaration of declarations) {
    const { where, property, value, raw, sided } = declaration;
    const text = `${where} { ${property}: ${raw.replace(/url\((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)"'])*\)/g, "url()").replace(/\s+/g, " ")} }`;
    if (known.has(property)) {
      if (tokens.some(([name, token]) => name === property && isSame(token, raw))) continue;
      found.add(`${text} :: gives a token another value; change it where it is declared, or use another token`);
      explain(property, raw);
      continue;
    }
    if (adopted.some((other) => isSame(other, raw)) || isOfReset(declaration) || isShadowToken(declaration) || isContainer(declaration)) continue;
    // The start values of Tailwind's own variables; the first is for browsers without @property.
    if (/^--tw-/.test(property) && /^(?:\*,|@property)/.test(where)) continue;
    const part = literal(property, value);
    if (part !== undefined) {
      found.add(`${text} :: ${part} is not taken from the design system; use a token, or declare one in src/design/`);
      explain(property, raw);
    }
    if (/^(?:outline|border(?:-(?:top|right|bottom|left|(?:block|inline)(?:-(?:start|end))?))?)(?:-width)?$/.test(property) && !/browser|medium/.test(part ?? "")) explainLine(declaration);
    if (sided) found.add(`${text} :: is the wrong side in a language written from right to left; use start and end`);
    for (const [, name = ""] of value.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
      if (known.has(name) && !declared.has(name)) found.add(`${text} :: ${name} is not in the page: Tailwind leaves out a token that nothing in src/ uses, and a page without the styles of src/ has none; move this style into src/`);
      else if (!declared.has(name)) undeclared.push([name, `${text} :: ${name} is declared nowhere; correct the name, declare it in src/design/, or if a script sets it later, add a value for the time before, as in var(--name, 0)`]);
    }
    for (const name of namesIn(value)) {
      const kind = known.has(name) && KINDS.find(([names]) => names.test(name))?.[1];
      const end = kind && endsOf(property).find((candidate) => !kind.test(candidate));
      if (end) found.add(`${text} :: ${name} is not made for ${end}; use a token that is, or declare one in src/design/`);
    }
  }
  frame.remove();

  // 3. What the visitor sees in the end, whatever gave it: also the styles that the browser has for an element.
  const luminance = (parts: number[]): number => {
    const [r = 0, g = 0, b = 0] = parts.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const PICTURES = "img, video, canvas, iframe, svg";
  // Otherwise the browser would leave out a layer that lets clicks through.
  const reachable = new CSSStyleSheet();
  reachable.replaceSync("* { pointer-events: auto !important }");
  document.adoptedStyleSheets.push(reachable);
  /** A layer that is painted in a ::before or ::after, and at least as large as the text. */
  const hasPaintedLayer = (element: Element, { width, height }: DOMRect): boolean =>
    ["::before", "::after"].some((part) => {
      const style = getComputedStyle(element, part);
      const isPainted = style.backgroundImage !== "none" || paint(style.backgroundColor)[3] !== 0;
      return /absolute|fixed/.test(style.position) && style.opacity !== "0" && isPainted && parseFloat(style.width) >= width && parseFloat(style.height) >= height;
    });
  /** The element and those that it stands in. */
  const aroundOf = (element: Element | null): Element[] => (element ? [element, ...aroundOf(element.parentElement)] : []);
  /** The element, if it is a row or a group of rows of a table, and the group around it. */
  const rowsOf = (element: Element | null): Element[] => (element && /^table-(?:row|header|footer)/.test(getComputedStyle(element).display) ? [element, ...rowsOf(element.parentElement)] : []);
  /** A table with a ground in a column. Which cells stand on it, only the browser knows. */
  const hasPaintedColumn = (layer: Element): boolean => [...layer.querySelectorAll("col, colgroup")].some((column) => paint(getComputedStyle(column).backgroundColor)[3] !== 0);
  /** The colours behind a text, the lowest first; nothing when people have to judge it, as with a picture or a layer that lets something through. */
  const groundOf = (element: Element, boxOf: () => DOMRect | undefined): string[] | undefined => {
    element.scrollIntoView({ block: "start", behavior: "instant" });
    const box = boxOf();
    const hit = box ? document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2) : [];
    // The browser names a cell and the table, but not the row and the group of rows between them.
    const stack = hit.flatMap((layer) => [layer, ...rowsOf(layer.parentElement)]);
    // Of a text that is hidden now, such as in a closed menu: what it stands in.
    const layers = stack.includes(element) ? stack.slice(stack.indexOf(element)) : aroundOf(element);
    const ground: string[] = [];
    for (const layer of layers) {
      const { backgroundColor, backgroundImage } = getComputedStyle(layer);
      const opacities = aroundOf(layer).filter((part) => !part.contains(element)).map((part) => Number(getComputedStyle(part).opacity));
      if (opacities.includes(0)) continue;
      if (layer.matches(PICTURES) || (layer.matches("table") && hasPaintedColumn(layer)) || backgroundImage !== "none" || (box && hasPaintedLayer(layer, box))) return undefined;
      const alpha = paint(backgroundColor)[3] ?? 0;
      if (alpha > 0 && opacities.some((opacity) => opacity < 1)) return undefined;
      ground.unshift(backgroundColor);
      if (alpha === 255) return ground;
    }
    return ["white", ...ground];
  };
  /** What is for screen readers only stands in a box of one pixel. */
  const isForReaders = (element: Element): boolean => aroundOf(element).some((part) => part.clientWidth === 1 && part.clientHeight === 1);
  /** Of two colours that are painted. */
  const contrastOf = (one: number[], other: number[]): number => {
    const [dark = 0, light = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
  };
  const nameOfColour = (parts: number[]): string => `rgb(${parts.slice(0, 3).join(", ")})`;
  /** 1.4.3 of WCAG 2.2 AA, here also for a disabled control. */
  const readText = (element: Element, what: string, { color, fontSize, fontWeight }: CSSStyleDeclaration, boxOf: () => DOMRect | undefined): void => {
    if (isForReaders(element)) return;
    const ground = groundOf(element, boxOf);
    if (!ground) return;
    const colour = paint(...ground);
    const contrast = contrastOf(paint(...ground, color), colour);
    const needed = parseFloat(fontSize) >= (Number(fontWeight) >= 700 ? 18.66 : 24) ? 3 : 4.5;
    if (contrast < needed) found.add(`${what} shows ${color} on ${nameOfColour(colour)} :: a contrast of ${contrast.toFixed(2)}:1 is too low to read; it takes ${needed}:1`);
  };
  /** The colours of the borders of an element and of its own ground. */
  const coloursOf = (style: CSSStyleDeclaration): string[] =>
    ["top", "right", "bottom", "left"]
      .filter((side) => style.getPropertyValue(`border-${side}-width`) !== "0px")
      .map((side) => style.getPropertyValue(`border-${side}-color`))
      .concat(style.backgroundColor)
      .filter((colour) => paint(colour)[3] !== 0);
  /** 1.4.11 of WCAG 2.2 AA, for a checkbox or a radio button that the site draws itself: its edge, which is a border or its ground, and its tick. */
  const readBox = (element: HTMLInputElement, tag: string, style: CSSStyleDeclaration): void => {
    const boxOf = (): DOMRect => element.getBoundingClientRect();
    const [around, own] = [groundOf(element.parentElement ?? document.body, boxOf), groundOf(element, boxOf)];
    if (!around || !own) return;
    const page = paint(...around);
    /** Of several colours the one that is seen best counts. */
    const read = (what: string, colours: number[][], behind: number[]): void => {
      const [colour = behind] = colours.sort((a, b) => contrastOf(b, behind) - contrastOf(a, behind));
      const contrast = contrastOf(colour, behind);
      if (contrast < 3) found.add(`${tag} shows ${what} ${nameOfColour(colour)} on ${nameOfColour(behind)} :: a contrast of ${contrast.toFixed(2)}:1 is too low to see; it takes 3:1`);
    };
    const parts = ["::before", "::after"]
      .map((part) => getComputedStyle(element, part))
      .filter(({ content, display, opacity }) => content !== "none" && display !== "none" && opacity !== "0");
    const edges = coloursOf(style).map((colour) => paint(...own, colour));
    /** What has no edge of its own may get it from its ::before or ::after, or from an element of about its size in its place. */
    const isDrawnElsewhere = (): boolean => {
      const { x, y, width, height } = boxOf();
      const hit = document.elementsFromPoint(x + width / 2, y + height / 2);
      // These sizes are rounded, and 0 for an inline element such as a label.
      const isAsSmall = ({ clientWidth, clientHeight }: Element): boolean => clientWidth > 0 && clientWidth - width < 1 && clientHeight - height < 1;
      return parts.length > 0 || !hit.includes(element) || hit.some((layer) => layer !== element && isAsSmall(layer));
    };
    const hasEdge = edges.some((edge) => edge.join() !== page.join());
    if (style.boxShadow === "none" && style.outlineStyle === "none" && (hasEdge || !isDrawnElsewhere())) read("an edge", edges, page);
    for (const part of element.checked ? parts : []) {
      const colours = coloursOf(part).map((colour) => paint(...own, colour));
      if (colours.length > 0) read("a tick", colours, paint(...own));
    }
  };
  const CHOSEN = "not taken from the design system; the browser chooses it where no rule does; give it a class with a token";
  const hasFill = (element: Element): boolean => element instanceof SVGGeometryElement && !(element instanceof SVGLineElement);
  /** <use> gives its own fill to every shape in it that has none. */
  const hasUnpainted = (use: SVGUseElement): boolean => {
    const drawn = document.querySelector(`[id="${CSS.escape(use.href.baseVal.slice(1))}"]`);
    return drawn !== null && [drawn, ...drawn.querySelectorAll("*")].some((part) => hasFill(part) && !explained.has(getComputedStyle(part).fill));
  };
  const animated = [...document.querySelectorAll<SVGAnimationElement>("animate, set")].map((step) => ({ targetElement: step.targetElement, name: step.getAttribute("attributeName") }));
  const grounds = [document.body, document.documentElement].map((element) => getComputedStyle(element).backgroundColor);
  if (grounds.every((colour) => colour === "rgba(0, 0, 0, 0)")) found.add("<body> :: no background, so the browser chooses it; give it a colour of the design system");
  for (const element of document.querySelectorAll("html, body, body *")) {
    const tag = tagOf(element);
    for (const name of element.classList) if (!classes.has(name)) found.add(`class "${name}" in the HTML :: no rule has it; correct the name, declare its value in src/design/, or use a data- attribute if only a script needs it`);
    if (element.closest("mask, clipPath, script, style")) continue;
    // Shown only where <use> or a text along a path names it.
    if (element.closest("symbol, defs, pattern, marker")?.matches("symbol, defs")) continue;
    const style = getComputedStyle(element);
    // Never drawn, so it has no style at all: what stands in a <video>, an <audio> or a <progress>.
    if (style.color === "") continue;
    const properties = ["color", "background-color", "font-family"];
    if (element instanceof SVGGeometryElement) properties.push("stroke");
    if (hasFill(element) || (element instanceof SVGUseElement && hasUnpainted(element))) properties.push("fill");
    // The width that the browser chooses for outline-dashed alone.
    if (style.outlineWidth === "3px" && !/none|auto/.test(style.outlineStyle)) properties.push("outline-width");
    for (const side of SIDES) {
      const width = style.getPropertyValue(`border-${side}-width`);
      // The width that the browser chooses for a border with nothing but a style.
      if (width !== "3px" || widths.has(width) || /none|hidden/.test(style.getPropertyValue(`border-${side}-style`))) continue;
      found.add(`${tag} shows { border-${side}-width: ${width} } :: ${CHOSEN}`);
      widths.add(width);
    }
    // Often a switch of the site's own stands in front of a control that nobody sees.
    const isUnseen = (): boolean => style.opacity === "0" || style.display === "none" || isForReaders(element);
    if (style.appearance !== "none" && element.matches("input[type=checkbox], input[type=radio], input[type=range], progress") && !isUnseen()) properties.push("accent-color");
    if (style.appearance === "none" && element instanceof HTMLInputElement && element.matches(":is([type=checkbox], [type=radio]):enabled") && !isUnseen()) readBox(element, tag, style);
    for (const property of properties) {
      // What an <animate> shows at this moment.
      if (animated.some(({ targetElement, name }) => name === property && targetElement?.contains(element))) continue;
      const value = style.getPropertyValue(property);
      // The tip of an arrow may take the colour of its line: context-stroke.
      if (explained.has(value) || /^(?:url\(|context-)/.test(value)) continue;
      if (![...explained].some((other) => isSame(other, value))) found.add(`${tag} shows { ${property}: ${value} } :: ${CHOSEN}`);
      // What an element hands down is said once.
      if (!/accent-color|fill/.test(property)) explained.add(value);
    }
    const text = [...element.childNodes].find((node) => node instanceof Text && node.data.trim() !== "");
    const boxOfText = (): DOMRect | undefined => {
      const range = document.createRange();
      if (text) range.selectNodeContents(text);
      return range.getClientRects()[0];
    };
    const boxOfField = (): DOMRect => element.getBoundingClientRect();
    const isField = element.matches("textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=hidden])");
    if (isField || text) readText(element, tag, style, isField ? boxOfField : boxOfText);
    if (isField && element.getAttribute("placeholder")) readText(element, `${tag}::placeholder`, getComputedStyle(element, "::placeholder"), boxOfField);
  }
  // One with another path is that of a text which was first published elsewhere.
  const addresses = [...document.querySelectorAll<HTMLLinkElement>("link[rel=canonical]")].flatMap(({ href }) => URL.parse(href) ?? []);
  const withoutSlash = (path: string): string => path.replace(/\/$/, "");
  const own = addresses.filter(({ pathname }) => withoutSlash(pathname) === withoutSlash(location.pathname)).map(({ origin }) => origin);
  return { findings: [...found], declared: [...[...declared].filter((name) => name.startsWith("--")), ...own], undeclared, styles };
}
