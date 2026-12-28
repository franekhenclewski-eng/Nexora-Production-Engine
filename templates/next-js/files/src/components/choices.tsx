"use client";

import { useImperativeHandle, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { choices, field, text } from "../design/classes.ts";
import { boxesOf, choiceParts, keepChoice } from "../design/field.ts";
import type { ChoicesProps } from "../design/props.ts";
import { Input } from "./input.tsx";
import type { Native } from "./native.ts";

const never = () => () => {};

export function Choices({ name, id, label, hint, error, look = "list", options, free, value, multiple, required, ref, ...rest }: Native<"fieldset", ChoicesProps>) {
  const parts = choiceParts({ name, id, hint, error, options, free, value, multiple, required }, rest);
  const box = multiple ? field.checkbox : choices.radio;
  const own = useRef<HTMLFieldSetElement>(null);
  // Later the group sets its first choice itself: React would write it into each box alone, and so take back the one of a visitor.
  const isWritten = useSyncExternalStore(never, () => false, () => true);
  const isChosen = ({ isChosen }: { isChosen: boolean }) => (isWritten ? isChosen : undefined);
  useImperativeHandle(ref, () => own.current as HTMLFieldSetElement, []);
  useLayoutEffect(() => {
    if (own.current) giveFirstChoice(own.current, [...parts.options, ...(parts.free ? [parts.free] : [])]);
  });
  return (
    <fieldset {...parts.group} ref={own} className={choices.root}>
      <legend className={field.label}>{label}</legend>
      {hint && <p id={parts.hint} className={text.note}>{hint}</p>}
      <div className={choices[look]}>
        {parts.options.map((option) => (
          <div key={option.key} className={field.choice}>
            <input {...option.control} defaultChecked={isChosen(option)} className={box} />
            <div className={field.root}>
              <label htmlFor={option.control.id} className={field.choiceLabel}>{option.label}</label>
              {option.hint && <p id={option.hintId} className={text.note}>{option.hint}</p>}
            </div>
          </div>
        ))}
        {free && parts.free && (
          <div className={choices.free}>
            <input {...parts.free.control} defaultChecked={isChosen(parts.free)} className={box} />
            <div className={choices.field}>
              <label htmlFor={parts.free.control.id} className={field.choiceLabel}>{free.label}</label>
              <Input {...free.field} />
            </div>
          </div>
        )}
      </div>
      {error && <p id={parts.error} className={field.error}>{error}</p>}
    </fieldset>
  );
}

function giveFirstChoice(group: HTMLFieldSetElement, options: { control: { id: string }; isChosen: boolean }[]): void {
  const showChoice = keepChoice(group);
  const chosen = new Set(options.filter(({ isChosen }) => isChosen).map(({ control }) => control.id));
  for (const box of boxesOf(group)) box.defaultChecked = chosen.has(box.id);
  showChoice();
}
