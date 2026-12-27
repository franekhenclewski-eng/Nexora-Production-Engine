import NextLink from "next/link";
import { button, link } from "../design/classes.ts";
import type { LinkProps } from "../design/props.ts";
import type { Native } from "./native.ts";

/** With "hrefLang" it loads the whole page: another language is another document. Other links do not, where the pages share a layout. */
export function Link({ look, ...rest }: Native<"a", LinkProps>) {
  const Tag = rest.hrefLang ? "a" : NextLink;
  return <Tag {...rest} className={look ? button[look] : link} />;
}
