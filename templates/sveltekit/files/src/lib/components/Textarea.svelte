<script lang="ts">
  import { browser } from "$app/env";
  import { field } from "../../design/classes.ts";
  import { fieldParts } from "../../design/field.ts";
  import type { TextareaProps } from "../../design/props.ts";
  import Field from "./Field.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, error, value, rows = 5, ...rest }: Native<"textarea", TextareaProps> = $props();
  const parts = $derived(fieldParts({ name, id, hint, error }, rest));
</script>

<!--
  The server writes only the value, after a line break, which the browser leaves out: it would otherwise take one of the text.
  In the browser there is only the default value, which replaces nothing that a visitor has typed.
-->
<Field {label} {hint} {error} {parts}>
  <textarea {...parts.control} {rows} value={browser ? undefined : `\n${value ?? ""}`} defaultValue={value ?? ""} class={field.control}></textarea>
</Field>
