<script lang="ts">
  import { text } from "../../design/classes.ts";
  import type { TextProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { look = "body", children, ...rest }: Native<"p", TextProps> = $props();
</script>

<p {...rest} class={text[look]}>{@render children?.()}</p>
