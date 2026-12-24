import { field } from "../design/classes.ts";
import { fieldParts } from "../design/field.ts";
import type { SelectProps } from "../design/props.ts";
import { Field } from "./field.tsx";
import type { Native } from "./native.ts";

export function Select({ name, id, label, hint, error, options, value, ...rest }: Native<"select", SelectProps>) {
  const parts = fieldParts({ name, id, hint, error });
  return (
    <Field label={label} hint={hint} error={error} parts={parts}>
      <select {...rest} {...parts.control} defaultValue={value} className={field.select}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </Field>
  );
}
