import { prose } from "../design/classes.ts";
import type { Native } from "./native.ts";

export function Prose(props: Native<"div", object>) {
  return <div {...props} className={prose} />;
}
