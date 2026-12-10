<script lang="ts">
  import type { A2uiProgressNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiProgressNode } = $props();

  let max = $derived(node.max && node.max > 0 ? node.max : 100);
  let ratio = $derived(Math.min(1, Math.max(0, node.value / max)));
  let pct = $derived(Math.round(ratio * 100));
  let variant = $derived(node.variant ?? "bar");
  let tone = $derived(node.tone ?? "accent");

  const RING_R = 30;
  const RING_C = 2 * Math.PI * RING_R;
  const GAUGE_R = 44;
  const GAUGE_ARC = Math.PI * GAUGE_R;
</script>

<div class="a2ui-progress" data-variant={variant} data-tone={tone}>
  {#if variant === "ring"}
    <div class="a2ui-progress-ring-wrap">
      <svg class="a2ui-progress-ring-svg" viewBox="0 0 76 76" aria-hidden="true">
        <circle class="a2ui-progress-track-stroke" cx="38" cy="38" r={RING_R} />
        <circle
          class="a2ui-progress-fill-stroke"
          data-tone={tone}
          cx="38"
          cy="38"
          r={RING_R}
          stroke-dasharray={RING_C}
          stroke-dashoffset={RING_C * (1 - ratio)}
          transform="rotate(-90 38 38)"
        />
      </svg>
      {#if node.showValue !== false}
        <span class="a2ui-progress-ring-val tnum">{pct}%</span>
      {/if}
    </div>
    <div class="a2ui-progress-meta">
      {#if node.label}
        <strong class="a2ui-progress-label">{node.label}</strong>
      {/if}
      {#if node.caption}
        <span class="a2ui-progress-caption">{node.caption}</span>
      {/if}
    </div>
  {:else if variant === "gauge"}
    <div class="a2ui-progress-gauge-wrap">
      <svg class="a2ui-progress-gauge-svg" viewBox="0 0 112 66" aria-hidden="true">
        <path
          class="a2ui-progress-track-stroke"
          d="M 12 56 A 44 44 0 0 1 100 56"
        />
        <path
          class="a2ui-progress-fill-stroke"
          data-tone={tone}
          d="M 12 56 A 44 44 0 0 1 100 56"
          stroke-dasharray={GAUGE_ARC}
          stroke-dashoffset={GAUGE_ARC * (1 - ratio)}
        />
      </svg>
      {#if node.showValue !== false}
        <span class="a2ui-progress-gauge-val tnum">{pct}%</span>
      {/if}
    </div>
    <div class="a2ui-progress-meta">
      {#if node.label}
        <strong class="a2ui-progress-label">{node.label}</strong>
      {/if}
      {#if node.caption}
        <span class="a2ui-progress-caption">{node.caption}</span>
      {/if}
    </div>
  {:else}
    <div class="a2ui-progress-head">
      {#if node.label}
        <span class="a2ui-progress-label">{node.label}</span>
      {/if}
      {#if node.showValue !== false}
        <span class="a2ui-progress-pct tnum">{pct}%</span>
      {/if}
    </div>
    <div class="a2ui-progress-track" role="progressbar" aria-valuenow={node.value} aria-valuemin={0} aria-valuemax={max}>
      <div class="a2ui-progress-fill" data-tone={tone} style={`width: ${pct}%`}></div>
    </div>
    {#if node.caption}
      <span class="a2ui-progress-caption">{node.caption}</span>
    {/if}
  {/if}
</div>
