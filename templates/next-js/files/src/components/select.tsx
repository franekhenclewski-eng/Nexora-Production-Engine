"use client";

import { useImperativeHandle, useLayoutEffect, useRef } from "react";
import { field } from "../design/classes.ts";
import { fieldParts, isUntouched, optionKeys, resetList } from "../design/field.ts";
import type { SelectProps } from "../design/props.ts";
import { Field } from "./field.tsx";
import type { Native } from "./native.ts";

export function Select({ name, id, label, hint, error, options, value, ref, ...rest }: Native<"select", SelectProps>) {
  const parts = fieldParts({ name, id, hint, error }, rest);
  const keys = optionKeys(options);
  const own = useRef<HTMLSelectElement>(null);
  useImperativeHandle(ref, () => own.current as HTMLSelectElement, []);
  useLayoutEffect(() => {
    if (own.current) giveFirstValue(own.current, value);
  });
  return (
    <Field label={label} hint={hint} error={error} parts={parts}>
      <select {...parts.control} ref={own} defaultValue={value} className={field.select}>
        {options.map((option, index) => <option key={keys[index]} value={option.value}>{option.label}</option>)}
      </select>
    </Field>
  );
}

/**
 * React reads the first value of a list only once, and resets a form after its action. Without a choice of the visitor the list
 * shows a new first value, as an <input> does. With the value as its key it would be made anew instead, and lose the focus.
 */
function giveFirstValue(list: HTMLSelectElement, value: string | undefined): void {
  const [untouched, place] = [isUntouched(list), list.selectedIndex];
  for (const option of list.options) option.defaultSelected = option.value === value;
  if (untouched) resetList(list);
  else if (list.selectedIndex !== place) list.selectedIndex = place;
}
