<script lang="ts">
  import type { Snippet } from "svelte";
  import { field, text } from "../../design/classes.ts";
  import type { fieldParts } from "../../design/field.ts";
  import type { FieldProps } from "../../design/props.ts";

  /** The frame of Input, Textarea and Select, which pages use instead. */
  interface Props extends Pick<FieldProps, "label" | "hint" | "error"> {
    parts: ReturnType<typeof fieldParts>;
    children: Snippet;
  }
  const { label, hint, error, parts, children }: Props = $props();
</script>

<div class={field.root}>
  <label for={parts.control.id} class={field.label}>{label}</label>
  {#if hint}<p id={parts.hint} class={text.note}>{hint}</p>{/if}
  {@render children()}
  {#if error}<p id={parts.error} class={field.error}>{error}</p>{/if}
</div>
