<script lang="ts">
  import "../design/design.css";
  import Cluster from "#lib/components/Cluster.svelte";
  import Header from "#lib/components/Header.svelte";
  import Link from "#lib/components/Link.svelte";
  import Section from "#lib/components/Section.svelte";
  import Stack from "#lib/components/Stack.svelte";
  import type { LayoutProps } from "./$types";

  const { data, children }: LayoutProps = $props();
  const { head, header, footer, languages, languagesId, languagesNeeds, words, wordsLang } = $derived(data.view);
</script>

<svelte:head>
  {#if head.noindex}<meta name="robots" content="noindex" />{/if}
</svelte:head>

<Header {...header} />
<main id="main" class="grow">
  {@render children()}
</main>

{#if footer.length + languages.length > 0}
  <Section as="footer" tone="muted">
    <Stack>
      {#if footer.length > 0}
        <nav aria-label={words.footerNavigation} lang={wordsLang}>
          <Cluster as="ul">
            {#each footer as { href, label, current } (href)}
              <li><Link {href} lang={label.lang} aria-current={current}><bdi>{label.text}</bdi></Link></li>
            {/each}
          </Cluster>
        </nav>
      {/if}
      {#if languages.length > 0}
        <!-- Another language loads the whole page: only the server writes lang and dir. -->
        <nav id={languagesId} data-needs={languagesNeeds} aria-label={words.languages} lang={wordsLang} data-sveltekit-reload>
          <Cluster as="ul">
            {#each languages as { href, locale, name, dir, current } (locale)}
              <li><Link {href} hreflang={locale} lang={locale} {dir} aria-current={current ? "page" : undefined}>{name}</Link></li>
            {/each}
          </Cluster>
        </nav>
      {/if}
    </Stack>
  </Section>
{/if}
