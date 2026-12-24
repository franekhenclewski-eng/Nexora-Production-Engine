<script lang="ts">
  import { field } from "../../design/classes.ts";
  import { fieldParts } from "../../design/field.ts";
  import type { TextareaProps } from "../../design/props.ts";
  import Field from "./Field.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, error, value, rows = 5, ...rest }: Native<"textarea", TextareaProps> = $props();
  const parts = $derived(fieldParts({ name, id, hint, error }, rest));
</script>

<!-- The server writes only the value; a form that is reset goes back to the default value. -->
<Field {label} {hint} {error} {parts}>
  <textarea {...parts.control} {rows} {value} defaultValue={value} class={field.control}></textarea>
</Field>
