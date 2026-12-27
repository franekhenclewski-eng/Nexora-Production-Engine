<script lang="ts">
  import { button, link } from "../../design/classes.ts";
  import type { LinkProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { look, href, download, children, ...rest }: Native<"a", LinkProps> = $props();
</script>

<!-- Svelte would write true and false as words, and so as the name of the file. -->
<a {...rest} {href} download={typeof download === "string" ? download : download ? "" : undefined} class={look ? button[look] : link}>{@render children?.()}</a>
