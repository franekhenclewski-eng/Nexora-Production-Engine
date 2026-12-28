<script lang="ts">
  import { page } from "$app/state";
  import Content from "#lib/blocks/Content.svelte";
  import Heading from "#lib/components/Heading.svelte";
  import Link from "#lib/components/Link.svelte";
  import Section from "#lib/components/Section.svelte";
  import Stack from "#lib/components/Stack.svelte";
  import Text from "#lib/components/Text.svelte";
  import { name } from "../site.ts";
  import type { View } from "../structure/view.ts";

  /** Of the layout, which has asked for it before the page failed. It says only whether the address is one of pages.ts, and not why the request failed. */
  const view = $derived(page.data.view as View);
  const words = $derived(view.words);
  const isMissing = $derived(page.status === 404);
  /** The page for an unknown address, or in place of one that is closed. */
  const isTold = $derived((isMissing && view.type === "not-found") || (page.status === 403 && view.type === "closed"));
  const title = $derived(isMissing ? words.notFoundTitle : words.failedTitle);
</script>

<svelte:head>
  <title>{isTold ? view.title : `${title} – ${name}`}</title>
</svelte:head>

{#if isTold && view.type !== "page"}
  <Content {view} />
{:else}
  <Section lang={view.wordsLang} dir={view.wordsDir}>
    <Stack>
      <Heading level={1}>{title}</Heading>
      <Text>{isMissing ? words.notFoundText : words.failedText}</Text>
      <p><Link href={view.header.home}>{words.toStart}</Link></p>
    </Stack>
  </Section>
{/if}
