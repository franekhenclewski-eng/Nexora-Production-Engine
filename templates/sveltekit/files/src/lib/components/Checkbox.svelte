<script lang="ts">
  import { field, text } from "../../design/classes.ts";
  import { fieldParts } from "../../design/field.ts";
  import type { CheckboxProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { name, id, hint, error, checked, children, ...rest }: Native<"input", CheckboxProps> = $props();
  const parts = $derived(fieldParts({ name, id, hint, error }, rest));
</script>

<div class={field.choice}>
  <input {...parts.control} type="checkbox" defaultChecked={checked} class={field.checkbox} />
  <div class={field.root}>
    <label for={parts.control.id} class={field.choiceLabel}>{@render children?.()}</label>
    {#if hint}<p id={parts.hint} class={text.note}>{hint}</p>{/if}
    {#if error}<p id={parts.error} class={field.error}>{error}</p>{/if}
  </div>
</div>
