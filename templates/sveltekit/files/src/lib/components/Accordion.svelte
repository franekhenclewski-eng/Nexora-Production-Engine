<script lang="ts">
  import { accordion } from "../../design/classes.ts";
  import type { AccordionProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { title, children, ...rest }: Native<"details", AccordionProps> = $props();
</script>

<details {...rest} class={accordion.root}>
  <summary class={accordion.title}>{title}</summary>
  <div class={accordion.body}>{@render children?.()}</div>
</details>
