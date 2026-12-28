<script lang="ts">
  import Content from "#lib/blocks/Content.svelte";
  import type { PageProps } from "./$types";

  const { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.view.title}</title>
</svelte:head>

<Content view={data.view} />
