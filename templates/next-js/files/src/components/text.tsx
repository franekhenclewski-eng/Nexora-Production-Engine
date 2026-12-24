import { text } from "../design/classes.ts";
import type { TextProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Text({ look = "body", ...rest }: Native<"p", TextProps>) {
  return <p {...rest} className={text[look]} />;
}
