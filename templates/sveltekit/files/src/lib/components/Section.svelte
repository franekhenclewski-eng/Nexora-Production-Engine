<script lang="ts">
  import { section } from "../../design/classes.ts";
  import type { SectionProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { as = "section", tone = "plain", children, ...rest }: Native<"section", SectionProps> = $props();
</script>

<svelte:element this={as} {...rest} class={section[tone]}><div class={section.inner[as]}>{@render children?.()}</div></svelte:element>
