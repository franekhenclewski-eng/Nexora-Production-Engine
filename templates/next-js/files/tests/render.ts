import { type ComponentType, createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Part } from "./catalogue.ts";

const modules = import.meta.glob<Record<string, ComponentType<Record<string, unknown>>>>("../src/components/*.tsx", { eager: true });
const components = new Map(Object.values(modules).flatMap((module) => Object.entries(module)));
const REACT_NAMES: Record<string, string> = { autocomplete: "autoComplete", hreflang: "hrefLang", maxlength: "maxLength", srcdoc: "srcDoc", tabindex: "tabIndex" };

export const names = [...components.keys()];

/** A Figure around what a condition such as {photo && <img … />} leaves when it does not hold. */
export const emptyFigures: [what: string, render: () => Promise<string>][] = [null, undefined, false, "", " "].map((left) => [
  JSON.stringify(left) ?? "undefined",
  async () => renderToStaticMarkup(createElement(components.get("Figure") ?? "", null, left)),
]);

/** The markup of parts of the catalogue. */
export async function render(parts: readonly Part[] = []): Promise<string> {
  // React writes <link rel="preload"> for an image, which belongs into <head>.
  return renderToStaticMarkup(createElement(Fragment, null, ...parts.map(node))).replace(/<link rel="preload"[^>]*>/g, "");
}

function node(part: Part): ReactNode {
  if (typeof part === "string") return part;
  const [name, props = {}, children = [], media] = part;
  const component = components.get(name);
  if (!component && /^[A-Z]/.test(name)) throw new Error(`No component ${name}`);
  const named = Object.fromEntries(Object.entries(props).map(([key, value]) => [REACT_NAMES[key] ?? key, value]));
  return createElement(component ?? name, { ...named, ...(media ? { media: createElement(Fragment, null, ...media.map(node)) } : {}) }, ...children.map(node));
}
