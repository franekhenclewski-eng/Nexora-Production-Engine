import { button } from "../design/classes.ts";
import type { ButtonProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Button({ look = "primary", type = "submit", ...rest }: Native<"button", ButtonProps>) {
  return <button {...rest} type={type} className={button[look]} />;
}
