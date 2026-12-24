<script lang="ts">
  import { resolve } from "$app/paths";
  import { defaultLocale, localePath } from "../locales.ts";
  import { name } from "../site.ts";

  const { status }: { status: number } = $props();
</script>

<svelte:head>
  <title>{status}</title>
</svelte:head>

<h1 class="text-3xl text-balance">{status}</h1>
<p><a class="inline-block py-1 underline underline-offset-link hover:no-underline" href={resolve(localePath(defaultLocale))}><bdi>{name}</bdi></a></p>
