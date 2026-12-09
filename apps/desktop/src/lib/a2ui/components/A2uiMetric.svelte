<script lang="ts">
  import type { A2uiMetricNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiMetricNode } = $props();
</script>

<div class="a2ui-metric" data-tone={node.tone ?? "neutral"}>
  <span class="a2ui-metric-label">{node.label}</span>
  <div class="a2ui-metric-row">
    <strong class="a2ui-metric-value tnum">{node.value}</strong>
    {#if node.delta}
      <span class="a2ui-metric-delta tnum" data-tone={node.tone ?? "neutral"}>{node.delta}</span>
    {/if}
  </div>
  {#if node.caption}
    <span class="a2ui-metric-caption">{node.caption}</span>
  {/if}
</div>
