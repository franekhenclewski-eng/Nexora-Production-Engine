"use client";

import { field } from "../design/classes.ts";
import { fieldParts } from "../design/field.ts";
import type { InputProps } from "../design/props.ts";
import { Field } from "./field.tsx";
import { useFirstValue } from "./first-value.ts";
import type { Native } from "./native.ts";

export function Input({ name, id, label, hint, error, type = "text", value, ref, ...rest }: Native<"input", InputProps>) {
  const parts = fieldParts({ name, id, hint, error }, rest);
  return (
    <Field label={label} hint={hint} error={error} parts={parts}>
      <input {...parts.control} ref={useFirstValue(parts.control.id, ref)} type={type} defaultValue={value} className={field.control} />
    </Field>
  );
}
