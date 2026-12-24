<script lang="ts">
  import "../design/design.css";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import Cluster from "#lib/components/Cluster.svelte";
  import Header from "#lib/components/Header.svelte";
  import Link from "#lib/components/Link.svelte";
  import Section from "#lib/components/Section.svelte";
  import { defaultLocale, localePath } from "../locales.ts";
  import { localeOf } from "../params.ts";
  import { name as site } from "../site.ts";
  import type { LayoutProps } from "./$types";

  const { data, children }: LayoutProps = $props();
  const home = $derived(resolve(localePath(localeOf(page.params.locale) ?? defaultLocale)));
</script>

<Header name={site} {home} />
<main id="main" class="grow">
  {@render children()}
</main>

{#if data.languages.length > 1}
  <Section as="footer" tone="muted">
    <!-- Another language loads the whole page: only the server writes lang and dir. -->
    <nav data-sveltekit-reload>
      <Cluster as="ul">
        {#each data.languages as { locale, name, dir } (locale)}
          <li>
            <Link
              href={resolve(localePath(locale))}
              hreflang={locale}
              lang={locale}
              {dir}
              aria-current={page.url.pathname === resolve(localePath(locale)) ? "page" : undefined}
            >
              {name}
            </Link>
          </li>
        {/each}
      </Cluster>
    </nav>
  </Section>
{/if}
