<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { header } from "../../design/classes.ts";
  import type { HeaderProps } from "../../design/props.ts";

  const { name, home, current, navigation }: HeaderProps = $props();
  let menu = $state<HTMLDetailsElement>();
  const close = (): void => {
    if (menu) menu.open = false;
  };
  // Below a shared layout this header stays while the pages change. A link to another part of the same page changes none.
  onNavigate(close);
</script>

<header class={header.root}>
  {#if navigation}<a href="#main" class={header.skip}>{navigation.skip}</a>{/if}
  <div class={header.bar}>
    <a href={home} class={header.name}><bdi>{name}</bdi></a>
    {#if navigation}
      <nav aria-label={navigation.label} class={header.navigation}>
        <details bind:this={menu} class={header.menu}>
          <summary class={header.button}>{navigation.menu}</summary>
        </details>
        <ul role="list" class={header.items}>
          <!-- The address is no key: two entries may have the same one. -->
          {#each navigation.items as { href, label }, index (index)}
            <li><a {href} onclick={close} aria-current={href === current ? "page" : undefined} class={header.item}>{label}</a></li>
          {/each}
        </ul>
      </nav>
    {/if}
  </div>
</header>
