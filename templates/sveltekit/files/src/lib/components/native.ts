import type { SvelteHTMLElements } from "svelte/elements";

/** The attributes of an element that a component passes on. Its look comes from src/design only. */
export type Native<Tag extends keyof SvelteHTMLElements & string, Own> = Own & Omit<SvelteHTMLElements[Tag], "class" | "style" | "defaultValue" | "defaultChecked" | keyof Own>;
