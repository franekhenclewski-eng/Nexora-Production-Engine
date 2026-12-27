<script lang="ts">
  import { heading } from "../../design/classes.ts";
  import type { HeadingProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { level, children, ...rest }: Native<"h1", HeadingProps> = $props();
</script>

<svelte:element this={`h${level}`} {...rest} class={heading[level]}>{@render children?.()}</svelte:element>
