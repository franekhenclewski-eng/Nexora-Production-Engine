import type { HTMLAttributes, HTMLTag } from "astro/types";

/** The attributes of an element that a component passes on. Its look comes from src/design only. */
export type Native<Tag extends HTMLTag, Own> = Own & Omit<HTMLAttributes<Tag>, "class" | "class:list" | "style" | keyof Own>;
