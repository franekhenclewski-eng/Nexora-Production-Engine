<script lang="ts">
  import { tick } from "svelte";
  import { choices, field, text } from "../../design/classes.ts";
  import { choiceParts, keepChoice } from "../../design/field.ts";
  import type { ChoicesProps } from "../../design/props.ts";
  import Input from "./Input.svelte";
  import type { Native } from "./native.ts";

  const { name, id, label, hint, error, look = "list", options, free, value, multiple, required, ...rest }: Native<"fieldset", ChoicesProps> = $props();
  const parts = $derived(choiceParts({ name, id, hint, error, options, free, value, multiple, required }, rest));
  const box = $derived(multiple ? field.checkbox : choices.radio);
  let group: HTMLFieldSetElement | undefined;

  // Svelte writes a new first choice into each box alone, and so could take back the one of a visitor.
  $effect.pre(() => {
    void parts;
    if (group) void tick().then(keepChoice(group));
  });
</script>

<fieldset {...parts.group} bind:this={group} class={choices.root}>
  <legend class={field.label}>{label}</legend>
  {#if hint}<p id={parts.hint} class={text.note}>{hint}</p>{/if}
  <div class={choices[look]}>
    {#each parts.options as option (option.key)}
      <div class={field.choice}>
        <input {...option.control} defaultChecked={option.isChosen} class={box} />
        <div class={field.root}>
          <label for={option.control.id} class={field.choiceLabel}>{option.label}</label>
          {#if option.hint}<p id={option.hintId} class={text.note}>{option.hint}</p>{/if}
        </div>
      </div>
    {/each}
    {#if free && parts.free}
      <div class={choices.free}>
        <input {...parts.free.control} defaultChecked={parts.free.isChosen} class={box} />
        <div class={choices.field}>
          <label for={parts.free.control.id} class={field.choiceLabel}>{free.label}</label>
          <Input {...free.field} />
        </div>
      </div>
    {/if}
  </div>
  {#if error}<p id={parts.error} class={field.error}>{error}</p>{/if}
</fieldset>
