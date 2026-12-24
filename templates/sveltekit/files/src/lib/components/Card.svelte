<script lang="ts">
  import type { Snippet } from "svelte";
  import { card, heading } from "../../design/classes.ts";
  import type { CardProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { title, level, href, media, children, ...rest }: Native<"article", CardProps & { media?: Snippet }> = $props();
</script>

<article {...rest} class={card.root}>
  {@render media?.()}
  <div class={card.body}>
    <svelte:element this={`h${level}`} class={heading[4]}>
      {#if href}<a {href} class={card.link}>{title}</a>{:else}{title}{/if}
    </svelte:element>
    {@render children?.()}
  </div>
</article>
