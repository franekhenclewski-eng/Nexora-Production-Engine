import { cluster } from "../design/classes.ts";
import type { StackProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Cluster({ as = "div", ...rest }: Native<"div", Pick<StackProps, "as">>) {
  const Tag = as as "div";
  return <Tag role={as === "div" ? undefined : "list"} {...rest} className={cluster} />;
}
