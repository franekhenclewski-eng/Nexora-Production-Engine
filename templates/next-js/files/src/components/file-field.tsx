import { field, text } from "../design/classes.ts";
import { fileParts } from "../design/field.ts";
import type { FileFieldProps } from "../design/props.ts";
import { Field } from "./field.tsx";
import type { Native } from "./native.ts";

export function FileField({ name, id, label, hint, limits, error, ...rest }: Native<"input", FileFieldProps>) {
  const parts = fileParts({ name, id, hint, limits, error }, rest);
  return (
    <Field label={label} hint={hint} error={error} parts={parts}>
      <p id={parts.limits} className={text.note}>{limits}</p>
      <input {...parts.control} type="file" className={field.file} />
    </Field>
  );
}
