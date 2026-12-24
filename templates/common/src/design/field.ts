import type { FieldProps } from "./props.ts";

/** The ids that tie the parts of a field together, and what the control says about them. */
export function fieldParts({ name, id = name, hint, error }: Omit<FieldProps, "label">) {
  const parts = { hint: hint ? `${id}-hint` : undefined, error: error ? `${id}-error` : undefined };
  return {
    ...parts,
    control: {
      id,
      name,
      "aria-describedby": [parts.error, parts.hint].filter(Boolean).join(" ") || undefined,
      "aria-invalid": error ? ("true" as const) : undefined,
    },
  };
}
