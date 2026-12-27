<script lang="ts">
  import { rows } from "../../design/classes.ts";
  import type { RowsProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { items, ...rest }: Native<"dl", RowsProps> = $props();
</script>

{#if items.length > 0}
  <dl {...rest} class={rows.root}>
    <!-- The label is no key: two rows may have the same one. -->
    {#each items as { label, value, note }, index (index)}
      <div class={rows.row}>
        <dt class={rows.label}>{label}</dt>
        <dd>{value}</dd>
        {#if note}<dd class={rows.note}>{note}</dd>{/if}
      </div>
    {/each}
  </dl>
{/if}
