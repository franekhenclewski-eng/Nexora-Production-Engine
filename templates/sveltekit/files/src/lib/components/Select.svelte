<script lang="ts">
  import { tick } from "svelte";
  import { field } from "../../design/classes.ts";
  import { fieldParts, isUntouched, optionKeys, resetList } from "../../design/field.ts";
  import type { SelectProps } from "../../design/props.ts";
  import Field from "./Field.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, error, options, value, ...rest }: Native<"select", SelectProps> = $props();
  const parts = $derived(fieldParts({ name, id, hint, error }, rest));
  const keys = $derived(optionKeys(options));
  let list: HTMLSelectElement | undefined;

  // Svelte keeps a new first value for the next reset. Without a choice of the visitor the list shows it, as an <input> does.
  $effect.pre(() => {
    void value;
    if (list && isUntouched(list)) void tick().then(() => list && resetList(list));
  });
</script>

<Field {label} {hint} {error} {parts}>
  <select bind:this={list} {...parts.control} defaultValue={value} class={field.select}>
    {#each options as option, index (keys[index])}<option value={option.value}>{option.label}</option>{/each}
  </select>
</Field>
