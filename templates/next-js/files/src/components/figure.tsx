import { figure } from "../design/classes.ts";
import type { FigureProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Figure({ caption, shape = "wide", children, ...rest }: Native<"figure", FigureProps>) {
  return (
    <figure {...rest} className={figure.root}>
      <div className={figure[shape]}>{children}</div>
      {caption && <figcaption className={figure.caption}>{caption}</figcaption>}
    </figure>
  );
}
