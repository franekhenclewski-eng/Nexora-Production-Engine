<script lang="ts">
  import Heading from "#lib/components/Heading.svelte";
  import Section from "#lib/components/Section.svelte";
  import { name } from "../../site.ts";
</script>

<svelte:head>
  <title>{name}</title>
</svelte:head>

<Section>
  <Heading level={1}><bdi>{name}</bdi></Heading>
</Section>
