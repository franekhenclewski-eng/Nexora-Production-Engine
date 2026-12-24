<script lang="ts">
  import { header } from "../../design/classes.ts";
  import type { HeaderProps } from "../../design/props.ts";

  const { name, home, current, navigation }: HeaderProps = $props();
</script>

<header class={header.root}>
  {#if navigation}<a href="#main" class={header.skip}>{navigation.skip}</a>{/if}
  <div class={header.bar}>
    <a href={home} class={header.name}><bdi>{name}</bdi></a>
    {#if navigation}
      <nav aria-label={navigation.label} class={header.navigation}>
        <!-- Made anew, and so closed, on every page: this header stays while the pages change. -->
        {#key current}
          <details class={header.menu}>
            <summary class={header.button}>{navigation.menu}</summary>
          </details>
        {/key}
        <ul role="list" class={header.items}>
          <!-- The address is no key: two entries may have the same one. -->
          {#each navigation.items as { href, label }, index (index)}
            <li><a {href} aria-current={href === current ? "page" : undefined} class={header.item}>{label}</a></li>
          {/each}
        </ul>
      </nav>
    {/if}
  </div>
</header>
