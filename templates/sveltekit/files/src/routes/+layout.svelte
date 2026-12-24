<script lang="ts">
  import "../design/design.css";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { localePath } from "../locales.ts";
  import type { LayoutProps } from "./$types";

  const { data, children }: LayoutProps = $props();
</script>

<main class="mx-auto flex w-full max-w-page grow flex-col justify-center gap-6 px-gutter py-section">
  {@render children()}
</main>

{#if data.languages.length > 1}
  <!-- Another language loads the whole page: only the server writes lang and dir. -->
  <nav class="bg-surface-muted" data-sveltekit-reload>
    <ul class="mx-auto flex w-full max-w-page flex-wrap gap-x-6 gap-y-2 px-gutter py-6">
      {#each data.languages as { locale, name, dir } (locale)}
        <li>
          <a
            class="inline-block py-1 underline underline-offset-link hover:no-underline aria-[current]:font-bold aria-[current]:no-underline"
            href={resolve(localePath(locale))}
            hreflang={locale}
            lang={locale}
            {dir}
            aria-current={page.url.pathname === resolve(localePath(locale)) ? "page" : undefined}
          >
            {name}
          </a>
        </li>
      {/each}
    </ul>
  </nav>
{/if}
