import { badge } from "../design/classes.ts";
import type { Native } from "./native.ts";

export function Badge(props: Native<"span", object>) {
  return <span {...props} className={badge} />;
}
