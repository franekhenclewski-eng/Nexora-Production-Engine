<script lang="ts">
  import { button } from "../../design/classes.ts";
  import type { ButtonProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { look = "primary", type = "submit", children, ...rest }: Native<"button", ButtonProps> = $props();
</script>

<button {...rest} {type} class={button[look]}>{@render children?.()}</button>
