<script lang="ts">
  import { notices } from "../../design/classes.ts";
  import type { NoticeProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { tone = "info", children, ...rest }: Native<"div", NoticeProps> = $props();
  const role = { info: undefined, success: "status", error: "alert" } as const;
</script>

<div role={role[tone]} {...rest} class={notices[tone]}>{@render children?.()}</div>
