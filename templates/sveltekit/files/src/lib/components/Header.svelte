<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { header } from "../../design/classes.ts";
  import type { HeaderProps } from "../../design/props.ts";
  import Cluster from "./Cluster.svelte";

  const { name, home, logo, navigation, action, languages }: HeaderProps = $props();
  let menu = $state<HTMLDetailsElement>();
  const close = (): void => {
    if (menu) menu.open = false;
  };
  // Below a shared layout this header stays while the pages change. A link to another part of the same page changes none.
  onNavigate(close);
</script>

<header class={header.root}>
  {#if navigation}<a href="#main" lang={navigation.lang} onclick={close} class={header.skip}><bdi dir={navigation.dir}>{navigation.skip}</bdi></a>{/if}
  <div class={header.bar}>
    <a href={home} class={header.name}>{#if logo}<img src={logo.src} width={logo.width} height={logo.height} alt={name} class={header.logo} />{:else}<bdi>{name}</bdi>{/if}</a>
    {#if navigation || action || languages}
      <div class={header.rest}>
        {#if navigation}
          <nav aria-label={navigation.label} lang={navigation.lang} class={header.navigation}>
            <details bind:this={menu} class={header.menu}>
              <summary class={header.button}><bdi dir={navigation.dir}>{navigation.menu}</bdi></summary>
            </details>
            <ul role="list" class={header.items}>
              <!-- The address is no key: two entries may have the same one. -->
              {#each navigation.items as { href, label, lang, dir, current }, index (index)}
                <li><a {href} {lang} onclick={close} aria-current={current} class={header.item}><bdi {dir}>{label}</bdi></a></li>
              {/each}
            </ul>
          </nav>
        {/if}
        {#if action || languages}
          <div class={header.aside}>
            {#if languages}
              <!-- Another language loads the whole page: only the server writes lang and dir. -->
              <nav aria-label={languages.label} lang={languages.lang} class={header.languages} data-sveltekit-reload>
                <Cluster as="ul">
                  {#each languages.items as { href, label, lang, dir, hreflang, current }, index (index)}
                    <li><a {href} {hreflang} {lang} onclick={close} aria-current={current ? "page" : undefined} class={header.language}><bdi {dir}>{label}</bdi></a></li>
                  {/each}
                </Cluster>
              </nav>
            {/if}
            {#if action}<a href={action.href} lang={action.lang} onclick={close} class={header.action}><bdi dir={action.dir}>{action.label}</bdi></a>{/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>
</header>
