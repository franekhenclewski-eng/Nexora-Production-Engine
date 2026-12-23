<script lang="ts">
  import "../app.css";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { localePath } from "../locales.ts";
  import type { LayoutProps } from "./$types";

  const { data, children }: LayoutProps = $props();
</script>

<main class="mx-auto flex w-full max-w-3xl grow flex-col justify-center gap-6 px-6 py-16">
  {@render children()}
</main>

{#if data.languages.length > 1}
  <!-- Another language loads the whole page: only the server writes lang and dir. -->
  <nav class="mx-auto w-full max-w-3xl px-6 py-8" data-sveltekit-reload>
    <ul class="flex flex-wrap gap-x-6 gap-y-2">
      {#each data.languages as { locale, name, dir } (locale)}
        <li>
          <a
            class="inline-block py-1 underline underline-offset-4 aria-[current]:font-semibold aria-[current]:no-underline"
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
