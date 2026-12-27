<script lang="ts">
  import { stack } from "../../design/classes.ts";
  import type { StackProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { as = "div", gap = "normal", children, ...rest }: Native<"div", StackProps> = $props();
</script>

<svelte:element this={as} role={as === "div" ? undefined : "list"} {...rest} class={stack[gap]}>{@render children?.()}</svelte:element>
