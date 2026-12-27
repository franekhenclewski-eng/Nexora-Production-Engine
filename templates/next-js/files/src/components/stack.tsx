import { stack } from "../design/classes.ts";
import type { StackProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Stack({ as = "div", gap = "normal", ...rest }: Native<"div", StackProps>) {
  const Tag = as as "div";
  return <Tag role={as === "div" ? undefined : "list"} {...rest} className={stack[gap]} />;
}
