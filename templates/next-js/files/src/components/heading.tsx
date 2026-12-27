import { heading } from "../design/classes.ts";
import type { HeadingProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Heading({ level, ...rest }: Native<"h1", HeadingProps>) {
  const Tag = `h${level}` as const;
  return <Tag {...rest} className={heading[level]} />;
}
