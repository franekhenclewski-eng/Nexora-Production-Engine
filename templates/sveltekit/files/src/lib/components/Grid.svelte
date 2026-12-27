<script lang="ts">
  import { grid } from "../../design/classes.ts";
  import type { GridProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { as = "div", columns = "cards", children, ...rest }: Native<"div", GridProps> = $props();
</script>

<svelte:element this={as} role={as === "div" ? undefined : "list"} {...rest} class={grid[columns]}>{@render children?.()}</svelte:element>
