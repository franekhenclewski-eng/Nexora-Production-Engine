<script lang="ts">
  import { resolve } from "$app/paths";
  import { defaultLocale, localePath } from "../locales.ts";
  import { name } from "../site.ts";
  import Heading from "./components/Heading.svelte";
  import Link from "./components/Link.svelte";
  import Section from "./components/Section.svelte";
  import Stack from "./components/Stack.svelte";

  const { status }: { status: number } = $props();
</script>

<svelte:head>
  <title>{status}</title>
</svelte:head>

<Section>
  <Stack>
    <Heading level={1}>{status}</Heading>
    <p><Link href={resolve(localePath(defaultLocale))}><bdi>{name}</bdi></Link></p>
  </Stack>
</Section>
