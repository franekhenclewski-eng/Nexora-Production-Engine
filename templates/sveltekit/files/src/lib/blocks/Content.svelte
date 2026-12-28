<script lang="ts">
  import type { View } from "../../structure/view.ts";
  import Breadcrumbs from "../components/Breadcrumbs.svelte";
  import Cluster from "../components/Cluster.svelte";
  import Heading from "../components/Heading.svelte";
  import Link from "../components/Link.svelte";
  import Notice from "../components/Notice.svelte";
  import Section from "../components/Section.svelte";
  import Stack from "../components/Stack.svelte";
  import Text from "../components/Text.svelte";

  /** What stands between the header and the footer of a page, one section for each of its blocks. */
  const { view }: { view: View } = $props();
</script>

{#if view.type === "page"}
  <Section>
    <Stack>
      {#if view.trail}<Breadcrumbs {...view.trail} />{/if}
      <Heading level={1} lang={view.heading.lang}><bdi>{view.heading.text}</bdi></Heading>
      {#if view.below.length > 0}
        <Stack as="ul" gap="tight">
          {#each view.below as { href, label, current } (href)}
            <li><Link {href} lang={label.lang} aria-current={current}><bdi>{label.text}</bdi></Link></li>
          {/each}
        </Stack>
      {/if}
    </Stack>
  </Section>
  {#each view.blocks as { id, title, state, notice, form, needs } (id)}
    <Section {id} data-needs={needs}>
      <Stack>
        {#if title}<Heading level={2} lang={title.lang}><bdi>{title.text}</bdi></Heading>{/if}
        <Notice data-unfinished={state} data-form={form}><p lang={view.wordsLang} dir={view.wordsDir}>{notice}</p></Notice>
      </Stack>
    </Section>
  {/each}
{:else}
  {#each view.parts as { lang, dir, title, text, starts }, index (lang)}
    <Section {lang} {dir}>
      <Stack>
        <Heading level={index === 0 ? 1 : 2}>{title}</Heading>
        <Text>{text}</Text>
        {#if starts.length > 0}
          <Cluster as="ul">
            {#each starts as start (start.locale)}
              <li><Link href={start.href} hreflang={start.locale} lang={start.lang} dir={start.dir}>{start.label}</Link></li>
            {/each}
          </Cluster>
        {/if}
      </Stack>
    </Section>
  {/each}
{/if}
