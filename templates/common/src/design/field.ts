import type { FieldProps, SelectProps } from "./props.ts";

/** What a page can say about the control, too. */
interface Said {
  "aria-describedby"?: string | null | undefined;
  "aria-invalid"?: unknown;
}

/** The ids that tie the parts of a field together, and all attributes of the control: those of the page are the rest. */
export function fieldParts<Rest extends Said>({ name, id = name, hint, error }: Omit<FieldProps, "label">, rest: Rest) {
  const parts = { hint: hint ? `${id}-hint` : undefined, error: error ? `${id}-error` : undefined };
  return {
    ...parts,
    control: {
      ...rest,
      id,
      name,
      "aria-describedby": [parts.error, parts.hint, rest["aria-describedby"]].filter(Boolean).join(" ") || undefined,
      "aria-invalid": error ? ("true" as const) : (rest["aria-invalid"] as Rest["aria-invalid"]),
    },
  };
}

export type Control = HTMLInputElement | HTMLTextAreaElement;
/** Shows the first value of a field where the one before it still stands, and nothing that a visitor has typed. Returns it. */
export function showFirstValue(control: Control, before: string | boolean | undefined): string | boolean {
  if (control.type === "checkbox" && "checked" in control) {
    if (control.checked === before) control.checked = control.defaultChecked;
    return control.defaultChecked;
  }
  if (control.value === before && before !== control.defaultValue) control.value = control.defaultValue;
  return control.defaultValue;
}

/** Tells the options of a list apart, also two with the same value. By its place alone, a choice would move when the list changes. */
export function optionKeys(options: SelectProps["options"]): string[] {
  const seen = new Map<string, number>();
  return options.map(({ value }) => {
    const times = seen.get(value) ?? 0;
    seen.set(value, times + 1);
    return `${times} ${value}`;
  });
}

/** Whether a list shows what a reset of the form brings back, and so nothing that a visitor has chosen. */
export function isUntouched(list: HTMLSelectElement): boolean {
  if ([...list.options].some(({ defaultSelected }) => defaultSelected)) return list.selectedOptions[0]?.defaultSelected === true;
  return list.selectedIndex === 0;
}

/** Does with one list what a reset of the form does. */
export function resetList(list: HTMLSelectElement): void {
  for (const option of list.options) option.selected = option.defaultSelected;
}
