"use client";

import { field } from "../design/classes.ts";
import { fieldParts } from "../design/field.ts";
import type { TextareaProps } from "../design/props.ts";
import { Field } from "./field.tsx";
import { useFirstValue } from "./first-value.ts";
import type { Native } from "./native.ts";

export function Textarea({ name, id, label, hint, error, value, rows = 5, ref, ...rest }: Native<"textarea", TextareaProps>) {
  const parts = fieldParts({ name, id, hint, error }, rest);
  return (
    <Field label={label} hint={hint} error={error} parts={parts}>
      {/* As the browser keeps them. A form sends "\r\n", which React would lose at the start. */}
      <textarea {...parts.control} ref={useFirstValue(parts.control.id, ref)} rows={rows} defaultValue={value?.replace(/\r\n?/g, "\n")} className={field.control} />
    </Field>
  );
}
