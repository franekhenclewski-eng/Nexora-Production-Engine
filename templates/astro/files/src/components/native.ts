import type { HTMLAttributes, HTMLTag } from "astro/types";

/**
 * The attributes of an element that a component passes on. Its look comes from src/design only. "class:list" is refused by
 * name: left out alone, it would pass unseen, and replace the class of the component.
 */
export type Native<Tag extends HTMLTag, Own> = Own & { "class:list"?: never } & Omit<HTMLAttributes<Tag>, "class" | "class:list" | "style" | keyof Own>;
