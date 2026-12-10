<script lang="ts">
  import type { A2uiMetricNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiMetricNode } = $props();

  const SPARK_W = 120;
  const SPARK_H = 28;
  const SPARK_PAD = 2;

  let sparkPath = $derived.by(() => {
    const pts = node.sparkline;
    if (!pts || pts.length < 2) return null;
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    const coords = pts.map((val, idx) => {
      const x = SPARK_PAD + (idx / (pts.length - 1)) * (SPARK_W - SPARK_PAD * 2);
      const y = SPARK_PAD + (1 - (val - min) / span) * (SPARK_H - SPARK_PAD * 2);
      return [x, y] as const;
    });
    const line = coords
      .map(([x, y], idx) => `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ");
    const area = `${line} L${coords[coords.length - 1][0].toFixed(1)},${SPARK_H} L${coords[0][0].toFixed(1)},${SPARK_H} Z`;
    const last = coords[coords.length - 1];
    return { line, area, last };
  });
</script>

<div class="a2ui-metric" data-tone={node.tone ?? "neutral"}>
  <span class="a2ui-metric-label">{node.label}</span>
  <div class="a2ui-metric-row">
    <strong class="a2ui-metric-value tnum">{node.value}</strong>
    {#if node.delta}
      <span class="a2ui-metric-delta tnum" data-tone={node.tone ?? "neutral"}>{node.delta}</span>
    {/if}
  </div>
  {#if sparkPath}
    <svg
      class="a2ui-metric-sparkline"
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path class="a2ui-metric-spark-area" data-tone={node.tone ?? "accent"} d={sparkPath.area} />
      <path class="a2ui-metric-spark-line" data-tone={node.tone ?? "accent"} d={sparkPath.line} />
      <circle
        class="a2ui-metric-spark-dot"
        data-tone={node.tone ?? "accent"}
        cx={sparkPath.last[0]}
        cy={sparkPath.last[1]}
        r="2.4"
      />
    </svg>
  {/if}
  {#if node.caption}
    <span class="a2ui-metric-caption">{node.caption}</span>
  {/if}
</div>
