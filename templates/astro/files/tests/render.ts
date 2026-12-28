import { experimental_AstroContainer as AstroContainer } from "astro/container";
import type { AstroComponentFactory } from "astro/runtime/server/index.js";
import type { Part } from "./catalogue.ts";

const container = await AstroContainer.create();
const modules = import.meta.glob<{ default: AstroComponentFactory }>("../src/components/*.astro", { eager: true });
const components = new Map(Object.entries(modules).map(([path, module]) => [path.replace(/^.*\/|\.astro$/g, ""), module.default]));

export const names = [...components.keys()];

/** A Figure around what a condition such as {photo && <img … />} leaves when it does not hold: nothing, or the space around it. */
export const emptyFigures: [what: string, render: () => Promise<string>][] = ["", "\n  "].map((left) => [JSON.stringify(left), () => write(["Figure", {}, [left]])]);

/** The markup of parts of the catalogue. */
export async function render(parts: readonly Part[] = []): Promise<string> {
  const written = await Promise.all(parts.map(write));
  return written.join("");
}

async function write(part: Part): Promise<string> {
  if (typeof part === "string") return part.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const [name, props = {}, children, media] = part;
  const component = components.get(name);
  if (component) {
    const html = await container.renderToString(component, { props, slots: { ...(children ? { default: await render(children) } : {}), ...(media ? { media: await render(media) } : {}) } });
    // Astro names the script of a component by its source file, which no built page has. The catalogue lets no script run anyway.
    return html.replace(/<script type="module" src="[^"]*\?astro&type=script&[^"]*"><\/script>/g, "");
  }
  if (/^[A-Z]/.test(name)) throw new Error(`No component ${name}`);
  return `<${name}${Object.entries(props).map(([key, value]) => ` ${key}="${value}"`).join("")}>${await render(children)}${name === "img" ? "" : `</${name}>`}`;
}
