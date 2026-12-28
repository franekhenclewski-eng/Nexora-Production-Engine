<script lang="ts">
  import { pagination } from "../../design/classes.ts";
  import { shownPages } from "../../design/pagination.ts";
  import type { PaginationProps } from "../../design/props.ts";
  import Link from "./Link.svelte";
  import type { Native } from "./native.ts";

  const { label, pages, current, previous, next, ...rest }: Native<"nav", PaginationProps> = $props();
  const shown = $derived(shownPages({ pages, current, label }));
  const [before, behind] = $derived([pages[current - 2], pages[current]]);
</script>

{#if shown.length > 1}
  <nav {...rest} aria-label={label} class={pagination.root}>
    <ul role="list" class={pagination.pages}>
      {#each shown as page, index (index)}
        {#if page}
          <li><a href={page.href} aria-current={page.isCurrent ? "page" : undefined} class={pagination.page}>{page.label}</a></li>
        {:else}
          <li aria-hidden="true" class={pagination.gap}>…</li>
        {/if}
      {/each}
    </ul>
    <div class={pagination.steps}>
      {#if before}<Link href={before.href} rel="prev" look="secondary">{previous}</Link>{/if}
      {#if behind}<Link href={behind.href} rel="next" look="secondary">{next}</Link>{/if}
    </div>
  </nav>
{/if}
