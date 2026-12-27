<script lang="ts">
  import { field, text } from "../../design/classes.ts";
  import { fileParts } from "../../design/field.ts";
  import type { FileFieldProps } from "../../design/props.ts";
  import Field from "./Field.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, limits, error, ...rest }: Native<"input", FileFieldProps> = $props();
  const parts = $derived(fileParts({ name, id, hint, limits, error }, rest));
</script>

<Field {label} {hint} {error} {parts}>
  <p id={parts.limits} class={text.note}>{limits}</p>
  <input {...parts.control} type="file" class={field.file} />
</Field>
