<script lang="ts">
  import { field } from "../../design/classes.ts";
  import { fieldParts } from "../../design/field.ts";
  import type { SelectProps } from "../../design/props.ts";
  import Field from "./Field.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, error, options, value, ...rest }: Native<"select", SelectProps> = $props();
  const parts = $derived(fieldParts({ name, id, hint, error }));
</script>

<Field {label} {hint} {error} {parts}>
  <select {...rest} {...parts.control} defaultValue={value} class={field.select}>
    {#each options as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
  </select>
</Field>
