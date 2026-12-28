"use client";

import { field, text } from "../design/classes.ts";
import { fieldParts } from "../design/field.ts";
import type { CheckboxProps } from "../design/props.ts";
import { useFirstValue } from "./first-value.ts";
import type { Native } from "./native.ts";

export function Checkbox({ name, id, hint, error, checked, children, ref, ...rest }: Native<"input", CheckboxProps>) {
  const parts = fieldParts({ name, id, hint, error }, rest);
  return (
    <div className={field.choice}>
      <input {...parts.control} ref={useFirstValue(ref)} type="checkbox" defaultChecked={checked ?? false} className={field.checkbox} />
      <div className={field.root}>
        <label htmlFor={parts.control.id} className={field.choiceLabel}>{children}</label>
        {hint && <p id={parts.hint} className={text.note}>{hint}</p>}
        {error && <p id={parts.error} className={field.error}>{error}</p>}
      </div>
    </div>
  );
}
