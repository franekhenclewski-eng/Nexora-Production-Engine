import { notices } from "../design/classes.ts";
import { noticeRoles, type NoticeProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Notice({ tone = "info", role = noticeRoles[tone], ...rest }: Native<"div", NoticeProps>) {
  return <div {...rest} role={role} className={notices[tone]} />;
}
