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
      {#each items as { href, label: text, lang, dir }, index (index)}<li class={breadcrumbs.item}><Link {href} {lang}><bdi {dir}>{text}</bdi></Link></li>{/each}
      <li class={breadcrumbs.item}><span aria-current="page" lang={current.lang} class={breadcrumbs.current}><bdi dir={current.dir}>{current.label}</bdi></span></li>
    </ol>
  </nav>
{/if}
