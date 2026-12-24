<script lang="ts">
  import { prose } from "../../design/classes.ts";
  import type { Native } from "./native.ts";

  const { children, ...rest }: Native<"div", object> = $props();
</script>

<div {...rest} class={prose}>{@render children?.()}</div>
