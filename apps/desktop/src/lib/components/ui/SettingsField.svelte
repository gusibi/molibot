<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    label,
    wide = false,
    element = "label",
    class: className = "",
    children
  }: {
    label: string;
    wide?: boolean;
    /** Div keeps the field layout where a nested control is itself a label (e.g. switches). */
    element?: "label" | "div";
    class?: string;
    children: Snippet;
  } = $props();
</script>

<svelte:element
  this={element}
  class={`settings-field${wide ? " settings-field-wide" : ""}${className ? ` ${className}` : ""}`}
>
  <span>{label}</span>
  {@render children()}
</svelte:element>
