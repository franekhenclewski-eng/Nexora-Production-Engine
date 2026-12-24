import { grid } from "../design/classes.ts";
import type { GridProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Grid({ as = "div", columns = "cards", ...rest }: Native<"div", GridProps>) {
  const Tag = as as "div";
  return <Tag role={as === "div" ? undefined : "list"} {...rest} className={grid[columns]} />;
}
