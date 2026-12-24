import { section } from "../design/classes.ts";
import type { SectionProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Section({ as: Tag = "section", tone = "plain", children, ...rest }: Native<"section", SectionProps>) {
  return (
    <Tag {...rest} className={section[tone]}>
      <div className={section.inner[Tag]}>{children}</div>
    </Tag>
  );
}
