<script lang="ts">
  import { breadcrumbs } from "../../design/classes.ts";
  import type { BreadcrumbsProps } from "../../design/props.ts";
  import Link from "./Link.svelte";
  import type { Native } from "./native.ts";

  const { label, items, current, ...rest }: Native<"nav", BreadcrumbsProps> = $props();
</script>

{#if items.length > 0}
  <nav {...rest} aria-label={label}>
    <ol role="list" class={breadcrumbs.items}>
      <!-- The address is no key: two entries may lead to the same page. -->
      {#each items as item, index (index)}<li class={breadcrumbs.item}><Link href={item.href}>{item.label}</Link></li>{/each}
      <li class={breadcrumbs.item}><span aria-current="page" class={breadcrumbs.current}>{current}</span></li>
    </ol>
  </nav>
{/if}
