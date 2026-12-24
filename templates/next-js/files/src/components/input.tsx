import { field } from "../design/classes.ts";
import { fieldParts } from "../design/field.ts";
import type { InputProps } from "../design/props.ts";
import { Field } from "./field.tsx";
import type { Native } from "./native.ts";

export function Input({ name, id, label, hint, error, type = "text", value, ...rest }: Native<"input", InputProps>) {
  const parts = fieldParts({ name, id, hint, error });
  return (
    <Field label={label} hint={hint} error={error} parts={parts}>
      <input {...rest} {...parts.control} type={type} defaultValue={value} className={field.control} />
    </Field>
  );
}
