import type { ComponentProps, JSX } from "react";

/** The attributes of an element that a component passes on. Its look comes from src/design only. */
export type Native<Tag extends keyof JSX.IntrinsicElements, Own> = Own & Omit<ComponentProps<Tag>, "className" | "style" | "defaultValue" | "defaultChecked" | keyof Own>;
