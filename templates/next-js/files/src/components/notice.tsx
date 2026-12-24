import { notices } from "../design/classes.ts";
import type { NoticeProps } from "../design/props.ts";
import type { Native } from "./native.ts";

const role = { info: undefined, success: "status", error: "alert" } as const;

export function Notice({ tone = "info", ...rest }: Native<"div", NoticeProps>) {
  return <div role={role[tone]} {...rest} className={notices[tone]} />;
}
