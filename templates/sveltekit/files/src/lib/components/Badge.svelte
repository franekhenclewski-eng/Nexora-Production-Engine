<script lang="ts">
  import { badge } from "../../design/classes.ts";
  import type { Native } from "./native.ts";

  const { children, ...rest }: Native<"span", object> = $props();
</script>

<span {...rest} class={badge}>{@render children?.()}</span>
