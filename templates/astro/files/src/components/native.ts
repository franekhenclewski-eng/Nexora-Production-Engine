import type { HTMLAttributes, HTMLTag } from "astro/types";

/**
 * The attributes of an element that a component passes on. Its look comes from src/design only. "class:list" is refused by
 * name: left out alone, it would pass unseen, and replace the class of the component.
 * An attribute that a component itself sets stands with the others in one object: beside {...rest}, Astro would write it twice, and
 * a browser reads the first one.
 */
export type Native<Tag extends HTMLTag, Own> = Own & { "class:list"?: never } & Omit<HTMLAttributes<Tag>, "class" | "class:list" | "style" | keyof Own>;
