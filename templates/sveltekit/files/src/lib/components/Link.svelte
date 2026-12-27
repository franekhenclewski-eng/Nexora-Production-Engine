<script lang="ts">
  import { button, link } from "../../design/classes.ts";
  import type { LinkProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { look, href, children, ...rest }: Native<"a", LinkProps> = $props();
</script>

<a {...rest} {href} class={look ? button[look] : link}>{@render children?.()}</a>
