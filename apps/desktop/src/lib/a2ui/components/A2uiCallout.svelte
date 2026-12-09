<script lang="ts">
  import AlertCircle from "reicon-svelte/icons/AlertCircle";
  import AlertTriangle from "reicon-svelte/icons/AlertTriangle";
  import Check from "reicon-svelte/icons/Check";
  import type { A2uiCalloutNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiCalloutNode } = $props();
  let tone = $derived(node.tone ?? "neutral");
</script>

<div class="a2ui-callout" data-tone={tone} role="note">
  <span class="a2ui-callout-icon" aria-hidden="true">
    {#if tone === "positive"}
      <Check size={14} />
    {:else if tone === "warning"}
      <AlertTriangle size={14} />
    {:else}
      <AlertCircle size={14} />
    {/if}
  </span>
  <div class="a2ui-callout-content">
    {#if node.title}
      <strong class="a2ui-callout-title">{node.title}</strong>
    {/if}
    <p class="a2ui-callout-body">{node.body}</p>
  </div>
</div>
