<script lang="ts">
  import { cluster } from "../../design/classes.ts";
  import type { StackProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { as = "div", children, ...rest }: Native<"div", Pick<StackProps, "as">> = $props();
</script>

<svelte:element this={as} role={as === "div" ? undefined : "list"} {...rest} class={cluster}>{@render children?.()}</svelte:element>
