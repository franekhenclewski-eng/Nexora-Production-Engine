import type { FieldProps } from "./props.ts";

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
