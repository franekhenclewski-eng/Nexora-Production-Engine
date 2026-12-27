import { accordion } from "../design/classes.ts";
import type { AccordionProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Accordion({ title, children, ...rest }: Native<"details", AccordionProps>) {
  return (
    <details {...rest} className={accordion.root}>
      <summary className={accordion.title}>{title}</summary>
      <div className={accordion.body}>{children}</div>
    </details>
  );
}
