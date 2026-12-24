<script lang="ts">
  import { field } from "../../design/classes.ts";
  import { fieldParts } from "../../design/field.ts";
  import type { InputProps } from "../../design/props.ts";
  import Field from "./Field.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, error, type = "text", value, ...rest }: Native<"input", InputProps> = $props();
  const parts = $derived(fieldParts({ name, id, hint, error }));
</script>

<Field {label} {hint} {error} {parts}>
  <input {...rest} {...parts.control} {type} defaultValue={value} class={field.control} />
</Field>
