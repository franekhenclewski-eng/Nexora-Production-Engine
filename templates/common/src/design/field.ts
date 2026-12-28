import type { ChoicesProps, FieldProps, FileFieldProps, SelectProps } from "./props.ts";

/** What a page can say about the control, too. */
interface Said {
  "aria-describedby"?: string | null | undefined;
  "aria-invalid"?: unknown;
}

type Capture = boolean | string | null | undefined;

/**
 * The ids that tie the parts of a field together, and all attributes of the control: those of the page are the rest. A list of ids
 * is divided by spaces, so none stays in an id that comes from the name.
 */
export function fieldParts<Rest extends Said>({ name, id = name.replace(/\s+/g, "-"), hint, limits, error }: Omit<FieldProps, "label"> & { limits?: string }, rest: Rest) {
  const parts = { hint: hint ? `${id}-hint` : undefined, limits: limits ? `${id}-limits` : undefined, error: error ? `${id}-error` : undefined };
  return {
    ...parts,
    control: {
      ...rest,
      id,
      name,
      "aria-describedby": [parts.error, parts.hint, parts.limits, rest["aria-describedby"]].filter(Boolean).join(" ") || undefined,
      "aria-invalid": error ? ("true" as const) : (rest["aria-invalid"] as Rest["aria-invalid"]),
    },
  };
}

/**
 * The parts of a field for files. Without its limits a visitor would learn them only from the error, so that stops the build. "capture"
 * is a word or none at all, and not every framework makes that of true and false.
 */
export function fileParts<Rest extends Said & { capture?: Capture }>(given: Omit<FileFieldProps, "label">, rest: Rest) {
  if (!given.limits?.trim()) throw new Error(`The field for files "${given.name}" needs a text that says what it takes, as "limits".`);
  const { capture } = rest;
  return fieldParts(given, { ...rest, capture: capture === true ? "" : capture === false ? undefined : capture });
}

export type Control = HTMLInputElement | HTMLTextAreaElement;
/** Shows the first value of a field where the one before it still stands, and never in place of another text. Returns it. */
export function showFirstValue(control: Control, before: string | boolean | undefined): string | boolean {
  if (control.type === "checkbox" && "checked" in control) {
    if (control.checked === before) control.checked = control.defaultChecked;
    return control.defaultChecked;
  }
  if (typeof before === "string" && before !== control.defaultValue) {
    // The browser cleans a value: an address loses its spaces, a number that is none becomes empty.
    const cleaned = control.cloneNode() as Control;
    cleaned.value = before;
    if (control.value === cleaned.value) control.value = control.defaultValue;
  }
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

/**
 * The attributes of a group of choices, and those of each box in it; the last one is that with a field. An error of one choice belongs to
 * the whole group, and that of several to each box: for a screen reader a group of checkboxes cannot be wrong. A free choice that nobody
 * could tell from another one, or whose field has the name or the id of the group, stops the build.
 */
export function choiceParts<Rest extends Said>({ name, id, hint, error, options, free, value, multiple, required }: Omit<ChoicesProps, "label" | "look">, rest: Rest) {
  const { control, ...parts } = fieldParts({ name, id, hint, error }, rest);
  const invalid = control["aria-invalid"];
  if (free) {
    const refuse = (reason: string): never => {
      throw new Error(`The free choice of "${name}" ${reason}.`);
    };
    if (options.some(({ value }) => value === free.value)) refuse(`has the value "${free.value}" of another one`);
    if (free.field.name === name) refuse("has a field with the name of the group: give it one of its own");
    if (fieldParts(free.field, {}).control.id === control.id) refuse(`has a field with the id "${control.id}" of the group: give it one of its own`);
  }
  const all = free ? [...options, { value: free.value, label: free.label }] : options;
  // One of several, also where two of them have the same value.
  const first = all.findIndex((option) => option.value === value);
  const chosen: readonly unknown[] = Array.isArray(value) ? value : [];
  const keys = optionKeys(all);
  const boxes = all.map((option, index) => {
    const own = `${control.id}-choice-${index + 1}`;
    const { value, label, hint, disabled } = { hint: undefined, disabled: undefined, ...option };
    return {
      key: keys[index],
      label,
      hint,
      hintId: hint ? `${own}-hint` : undefined,
      isChosen: multiple ? chosen.includes(value) : index === first,
      control: {
        id: own,
        name,
        value,
        type: multiple ? ("checkbox" as const) : ("radio" as const),
        required: required || undefined,
        disabled: disabled || undefined,
        "aria-describedby": hint ? `${own}-hint` : undefined,
        "aria-invalid": multiple ? invalid : undefined,
      },
    };
  });
  return {
    ...parts,
    // Only the boxes have the name: what is sent comes from them.
    group: { ...control, name: undefined, role: multiple ? undefined : ("radiogroup" as const), "aria-invalid": multiple ? undefined : invalid },
    options: free ? boxes.slice(0, -1) : boxes,
    free: free ? boxes.at(-1) : undefined,
  };
}

export const boxesOf = (group: HTMLElement): HTMLInputElement[] => [...group.querySelectorAll<HTMLInputElement>("input[type=radio], input[type=checkbox]")];

/**
 * Notes what is chosen in a group before its first choice changes. Its answer, called after that, brings a choice of the visitor back, and
 * shows the new first one where nothing was chosen yet.
 */
export function keepChoice(group: HTMLElement): () => void {
  const before = boxesOf(group);
  const isUntouched = before.every(({ checked, defaultChecked }) => checked === defaultChecked);
  const chosen = before.filter(({ checked }) => checked);
  return () => {
    for (const box of boxesOf(group)) box.checked = isUntouched ? box.defaultChecked : chosen.includes(box);
  };
}
