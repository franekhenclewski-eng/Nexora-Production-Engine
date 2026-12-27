<script lang="ts">
  import { table } from "../../design/classes.ts";
  import type { TableProps } from "../../design/props.ts";
  import { tableParts } from "../../design/table.ts";
  import Link from "./Link.svelte";
  import type { Native } from "./native.ts";

  const { caption, columns, rows, empty, ...rest }: Native<"div", TableProps> = $props();
  const parts = $derived(tableParts({ caption, columns, rows, empty }));
</script>

{#if parts.rows.length > 0}
  <!-- The keyboard can reach the box, because its content may have to be scrolled, and not every browser offers that by itself. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div {...rest} role="region" aria-label={caption} tabindex="0" class={table.root[parts.size]}>
    <table class={table.grid}>
      <caption class={table.caption}><span class={table.title}>{caption}</span></caption>
      <thead>
        <!-- No label is a key: two columns may have the same one, and so may two rows. -->
        <tr>{#each parts.columns as { label, look }, index (index)}<th scope="col" class={table.head[look]}>{label}</th>{/each}</tr>
      </thead>
      <tbody>
        {#each parts.rows as cells, index (index)}
          <tr class={table.row}>
            {#each cells as { text, href, isEmpty, isName, look }, place (place)}
              <svelte:element this={isName ? "th" : "td"} scope={isName ? "row" : undefined} class={table[isName ? "name" : "cell"][look]}>
                {#if isEmpty}<span class={table.empty}>{text}</span>{:else if href}<Link {href}>{text}</Link>{:else}{text}{/if}
              </svelte:element>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
