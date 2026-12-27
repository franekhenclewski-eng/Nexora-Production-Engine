import { type Component, createRawSnippet } from "svelte";
import { render as renderSvelte } from "svelte/server";
import type { Part } from "./catalogue.ts";

const modules = import.meta.glob<{ default: Component<Record<string, unknown>> }>("../src/lib/components/*.svelte", { eager: true });
const components = new Map(Object.entries(modules).map(([path, module]) => [path.replace(/^.*\/|\.svelte$/g, ""), module.default]));

export const names = [...components.keys()];

/** The markup of parts of the catalogue. */
export async function render(parts: readonly Part[] = []): Promise<string> {
  return parts.map(write).join("");
}

function write(part: Part): string {
  if (typeof part === "string") return part.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const [name, props = {}, children = [], media] = part;
  const inside = children.map(write).join("");
  const component = components.get(name);
  if (component) {
    const snippet = (markup: string) => createRawSnippet(() => ({ render: () => markup }));
    return renderSvelte(component, { props: { ...props, children: snippet(inside), ...(media ? { media: snippet(media.map(write).join("")) } : {}) } }).body;
  }
  if (/^[A-Z]/.test(name)) throw new Error(`No component ${name}`);
  return `<${name}${Object.entries(props).map(([key, value]) => ` ${key}="${value}"`).join("")}>${inside}${name === "img" ? "" : `</${name}>`}`;
}
