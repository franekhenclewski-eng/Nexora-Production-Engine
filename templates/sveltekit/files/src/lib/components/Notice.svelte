<script lang="ts">
  import { notices } from "../../design/classes.ts";
  import { noticeRoles, type NoticeProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { tone = "info", role = noticeRoles[tone], children, ...rest }: Native<"div", NoticeProps> = $props();
</script>

<div {...rest} {role} class={notices[tone]}>{@render children?.()}</div>
