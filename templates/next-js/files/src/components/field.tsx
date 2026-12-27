import type { ReactNode } from "react";
import { field, text } from "../design/classes.ts";
import type { fieldParts } from "../design/field.ts";
import type { FieldProps } from "../design/props.ts";

interface Props extends Pick<FieldProps, "label" | "hint" | "error"> {
  parts: ReturnType<typeof fieldParts>;
  children: ReactNode;
}

/** The frame of Input, Textarea and Select, which pages use instead. */
export function Field({ label, hint, error, parts, children }: Props) {
  return (
    <div className={field.root}>
      <label htmlFor={parts.control.id} className={field.label}>{label}</label>
      {hint && <p id={parts.hint} className={text.note}>{hint}</p>}
      {children}
      {error && <p id={parts.error} className={field.error}>{error}</p>}
    </div>
  );
}
