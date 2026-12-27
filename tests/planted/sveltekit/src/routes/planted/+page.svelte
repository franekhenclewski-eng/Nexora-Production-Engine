<script lang="ts">
  import good from "../../planted/good.html?raw";
  import mistakes from "../../planted/mistakes.html?raw";
  import styles from "../../planted/module.module.css";

  const color = "red";
</script>

<svelte:head>
  <title>x</title>
</svelte:head>

<!-- eslint-disable-next-line svelte/no-at-html-tags -->
{@html good + mistakes}
<i class={styles.planted}></i>
<i class="scoped"></i>
<i class={`text-${color}-500`}></i>
<i style:margin-top="24px"></i>

<style>
  .scoped {
    padding-top: 25px;
  }
</style>
