import { field } from "../design/classes.ts";
import { fieldParts } from "../design/field.ts";
import type { TextareaProps } from "../design/props.ts";
import { Field } from "./field.tsx";
import type { Native } from "./native.ts";

export function Textarea({ name, id, label, hint, error, value, rows = 5, ...rest }: Native<"textarea", TextareaProps>) {
  const parts = fieldParts({ name, id, hint, error });
  return (
    <Field label={label} hint={hint} error={error} parts={parts}>
      <textarea {...rest} {...parts.control} rows={rows} defaultValue={value} className={field.control} />
    </Field>
  );
}
