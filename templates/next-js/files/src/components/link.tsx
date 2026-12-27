import NextLink from "next/link";
import { button, link } from "../design/classes.ts";
import type { LinkProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Link({ look, ...rest }: Native<"a", LinkProps>) {
  return <NextLink {...rest} className={look ? button[look] : link} />;
}
