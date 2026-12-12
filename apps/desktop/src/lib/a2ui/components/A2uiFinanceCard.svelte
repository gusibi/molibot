<script lang="ts">
  import type { A2uiFinanceCardNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiFinanceCardNode } = $props();

  let direction = $derived(node.direction ?? "flat");

  let sparkPath = $derived.by(() => {
    const vals = node.sparkline;
    if (!vals || vals.length < 2) return null;
    const w = 160;
    const h = 44;
    const pad = 4;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const pts = vals.map((v, i) => {
      const x = pad + (i / (vals.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
    });
    const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");
    const area = `${line} L${pts[pts.length - 1][0]},${h - pad} L${pts[0][0]},${h - pad} Z`;
    const last = pts[pts.length - 1];
    return { w, h, line, area, last };
  });
</script>

<div class="a2ui-finance" data-direction={direction}>
  <div class="a2ui-finance-top">
    <div class="a2ui-finance-identity">
      <div class="a2ui-finance-symbol-row">
        <span class="a2ui-finance-symbol tnum">{node.symbol}</span>
        {#if node.market}
          <span class="a2ui-finance-market">{node.market}</span>
        {/if}
        {#if node.badge}
          <span class="a2ui-finance-badge">{node.badge}</span>
        {/if}
      </div>
      {#if node.name}
        <div class="a2ui-finance-name">{node.name}</div>
      {/if}
    </div>

    {#if sparkPath}
      <svg
        class="a2ui-finance-spark"
        viewBox={`0 0 ${sparkPath.w} ${sparkPath.h}`}
        width={sparkPath.w}
        height={sparkPath.h}
        aria-hidden="true"
      >
        <path class="a2ui-finance-spark-area" d={sparkPath.area} />
        <path class="a2ui-finance-spark-line" d={sparkPath.line} fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <circle class="a2ui-finance-spark-dot" cx={sparkPath.last[0]} cy={sparkPath.last[1]} r="3" />
      </svg>
    {/if}
  </div>

  <div class="a2ui-finance-price-row">
    <div class="a2ui-finance-price tnum">
      {#if node.currency}
        <span class="a2ui-finance-currency">{node.currency}</span>
      {/if}
      <span>{node.price}</span>
    </div>
    {#if node.change || node.changePercent}
      <span class="a2ui-finance-delta tnum" data-direction={direction}>
        {#if direction === "up"}▲{:else if direction === "down"}▼{:else}•{/if}
        {[node.change, node.changePercent].filter(Boolean).join(" ")}
      </span>
    {/if}
    {#if node.updatedAt}
      <span class="a2ui-finance-updated tnum">{node.updatedAt}</span>
    {/if}
  </div>

  {#if node.metrics?.length}
    <div class="a2ui-finance-metrics">
      {#each node.metrics as metric (metric.label)}
        <div class="a2ui-finance-metric">
          <span class="a2ui-finance-metric-label">{metric.label}</span>
          <span class="a2ui-finance-metric-value" class:tnum={metric.mono !== false}>{metric.value}</span>
        </div>
      {/each}
    </div>
  {/if}
</div>
