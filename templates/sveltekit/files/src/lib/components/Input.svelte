<script lang="ts">
  import { browser } from "$app/env";
  import { field } from "../../design/classes.ts";
  import { fieldParts } from "../../design/field.ts";
  import type { InputProps } from "../../design/props.ts";
  import Field from "./Field.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, error, type = "text", value, ...rest }: Native<"input", InputProps> = $props();
  const parts = $derived(fieldParts({ name, id, hint, error }, rest));
</script>

<!-- As the default value it replaces nothing that a visitor has typed. The browser would write undefined as a word. -->
<Field {label} {hint} {error} {parts}>
  <input {...parts.control} {type} defaultValue={browser ? (value ?? "") : value} class={field.control} />
</Field>
