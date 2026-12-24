<script lang="ts">
  import { figure } from "../../design/classes.ts";
  import type { FigureProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { caption, shape = "wide", children, ...rest }: Native<"figure", FigureProps> = $props();
</script>

<figure {...rest} class={figure.root}>
  <div class={figure[shape]}>{@render children?.()}</div>
  {#if caption}<figcaption class={figure.caption}>{caption}</figcaption>{/if}
</figure>
