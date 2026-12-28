<script lang="ts">
  import { figure } from "../../design/classes.ts";
  import { missingPicture, pictureAttributes } from "../../design/picture.ts";
  import type { FigureProps } from "../../design/props.ts";
  import type { Native } from "./native.ts";

  const { caption, shape = "wide", image, eager, missing, children, ...rest }: Native<"figure", FigureProps> = $props();
  const picture = $derived(image && pictureAttributes(image, eager));
  const note = $derived(missingPicture({ image, missing, caption }, Boolean(children)));
</script>

<figure {...rest} class={figure.root}>
  {#if note}
    <div class={figure.missing[shape]} data-missing-asset={note.id}>{note.text}</div>
  {:else}
    <div class={figure[shape]}>
      {#if picture}
        <!-- One by one: handed on together, Svelte adds two scripts to the element. -->
        <img loading={picture.loading} src={picture.src} alt={picture.alt} width={picture.width} height={picture.height} />
      {:else}
        {@render children?.()}
      {/if}
    </div>
  {/if}
  {#if caption}<figcaption class={figure.caption}>{caption}</figcaption>{/if}
</figure>
