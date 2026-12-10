<script lang="ts">
  import type { A2uiChartNode, A2uiTone } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiChartNode } = $props();

  const SERIES_TONES: A2uiTone[] = ["accent", "positive", "warning", "danger", "neutral"];

  let activeIndex = $state<number | null>(null);

  function seriesTone(index: number, explicit?: A2uiTone): A2uiTone {
    return explicit ?? SERIES_TONES[index % SERIES_TONES.length];
  }

  function formatNumber(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "—";
    const abs = Math.abs(value);
    if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "")}B`;
    if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
    if (abs >= 10_000) return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
    if (Number.isInteger(value)) return String(value);
    return value.toFixed(2).replace(/\.?0+$/, "");
  }

  function niceStep(range: number, ticks = 4): number {
    if (range <= 0) return 1;
    const rough = range / ticks;
    const power = Math.pow(10, Math.floor(Math.log10(rough)));
    const fraction = rough / power;
    if (fraction <= 1) return 1 * power;
    if (fraction <= 2) return 2 * power;
    if (fraction <= 2.5) return 2.5 * power;
    if (fraction <= 5) return 5 * power;
    return 10 * power;
  }

  // SVG coordinate system for bar & line charts
  const VIEW_W = 560;
  const VIEW_H = 228;
  const PAD_LEFT = 46;
  const PAD_RIGHT = 14;
  const PAD_TOP = 20;
  const PAD_BOTTOM = 28;
  const PLOT_W = VIEW_W - PAD_LEFT - PAD_RIGHT;
  const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM;

  let bounds = $derived.by(() => {
    const nums: number[] = [];
    for (const s of node.series) {
      for (const v of s.values) {
        if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
      }
    }
    const rawMin = nums.length ? Math.min(0, ...nums) : 0;
    const rawMax = nums.length ? Math.max(0, ...nums) : 1;
    const span = rawMax - rawMin || 1;
    const step = niceStep(span, 4);
    const min = Math.floor(rawMin / step) * step;
    const max = Math.ceil(rawMax / step) * step;
    const ticks: number[] = [];
    for (let v = min; v <= max + step * 0.001; v += step) {
      ticks.push(Math.round(v * 1e6) / 1e6);
    }
    return { min, max: max === min ? min + 1 : max, ticks };
  });

  function yFor(value: number): number {
    const ratio = (value - bounds.min) / (bounds.max - bounds.min);
    return PAD_TOP + PLOT_H * (1 - ratio);
  }

  let zeroY = $derived(yFor(0));

  let showInlineBarValues = $derived(
    node.kind === "bar" &&
      node.series.length === 1 &&
      (node.showValues === true || node.labels.length <= 12)
  );

  let horizontalMax = $derived.by(() => {
    let m = 0;
    for (const s of node.series) {
      for (const v of s.values) {
        if (typeof v === "number" && Number.isFinite(v)) {
          m = Math.max(m, Math.abs(v));
        }
      }
    }
    return m || 1;
  });

  function xForCategory(index: number): number {
    const count = node.labels.length;
    if (count <= 1) return PAD_LEFT + PLOT_W / 2;
    if (node.kind === "line" || node.kind === "area") {
      return PAD_LEFT + (index / (count - 1)) * PLOT_W;
    }
    const slot = PLOT_W / count;
    return PAD_LEFT + slot * index + slot / 2;
  }

  const PIE_COLORS = [
    "var(--accent)",
    "var(--chart-green, var(--online))",
    "var(--chart-teal, #007e88)",
    "var(--chart-orange, var(--warning))",
    "var(--chart-red, var(--danger))",
    "var(--chart-blue, #0085bc)",
    "var(--chart-indigo, #7046cf)"
  ];

  const PIE_R = 64;
  const PIE_CX = 84;
  const PIE_CY = 84;

  let pieSlices = $derived.by(() => {
    if (node.kind !== "pie") return { total: 0, slices: [] as Array<{ idx: number; label: string; value: number; pct: number; color: string; path: string }> };
    const first = node.series[0];
    if (!first) return { total: 0, slices: [] };
    const raw = node.labels
      .map((label, idx) => ({
        idx,
        label,
        value: typeof first.values[idx] === "number" && Number.isFinite(first.values[idx]) ? Math.max(0, first.values[idx] as number) : 0
      }))
      .filter((entry) => entry.value > 0);
    const total = raw.reduce((sum, entry) => sum + entry.value, 0);
    if (total <= 0) return { total: 0, slices: [] };
    const innerR = node.donut === false ? 0 : 40;
    let angle = -Math.PI / 2;
    const slices = raw.map((entry, sliceIdx) => {
      const sweep = (entry.value / total) * Math.PI * 2;
      const start = angle;
      const end = angle + sweep;
      angle = end;
      const largeArc = sweep > Math.PI ? 1 : 0;
      const safeSweep = Math.min(sweep, Math.PI * 1.999);
      const safeEnd = start + safeSweep;
      const x1 = PIE_CX + PIE_R * Math.cos(start);
      const y1 = PIE_CY + PIE_R * Math.sin(start);
      const x2 = PIE_CX + PIE_R * Math.cos(safeEnd);
      const y2 = PIE_CY + PIE_R * Math.sin(safeEnd);
      let path: string;
      if (innerR > 0) {
        const ix1 = PIE_CX + innerR * Math.cos(safeEnd);
        const iy1 = PIE_CY + innerR * Math.sin(safeEnd);
        const ix2 = PIE_CX + innerR * Math.cos(start);
        const iy2 = PIE_CY + innerR * Math.sin(start);
        path = `M${x1.toFixed(2)},${y1.toFixed(2)} A${PIE_R},${PIE_R} 0 ${largeArc} 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${ix1.toFixed(2)},${iy1.toFixed(2)} A${innerR},${innerR} 0 ${largeArc} 0 ${ix2.toFixed(2)},${iy2.toFixed(2)} Z`;
      } else {
        path = `M${PIE_CX},${PIE_CY} L${x1.toFixed(2)},${y1.toFixed(2)} A${PIE_R},${PIE_R} 0 ${largeArc} 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z`;
      }
      return {
        ...entry,
        pct: (entry.value / total) * 100,
        color: PIE_COLORS[sliceIdx % PIE_COLORS.length],
        path
      };
    });
    return { total, slices };
  });

  function buildLinePath(values: Array<number | null>): string {
    let d = "";
    let started = false;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v === null || !Number.isFinite(v)) {
        started = false;
        continue;
      }
      const x = xForCategory(i);
      const y = yFor(v);
      d += `${started ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
      started = true;
    }
    return d.trim();
  }

  function buildAreaPath(values: Array<number | null>): string {
    const validIndices: number[] = [];
    for (let i = 0; i < values.length; i++) {
      if (typeof values[i] === "number" && Number.isFinite(values[i])) {
        validIndices.push(i);
      }
    }
    if (validIndices.length < 2) return "";
    const line = buildLinePath(values);
    const firstX = xForCategory(validIndices[0]).toFixed(1);
    const lastX = xForCategory(validIndices[validIndices.length - 1]).toFixed(1);
    const base = zeroY.toFixed(1);
    return `${line} L${lastX},${base} L${firstX},${base} Z`;
  }

  const uid = `a2c-${Math.random().toString(36).slice(2, 8)}`;

  function toneColorVar(tone: A2uiTone): string {
    switch (tone) {
      case "positive": return "var(--online)";
      case "warning": return "var(--warning)";
      case "danger": return "var(--danger)";
      case "neutral": return "var(--label-secondary)";
      default: return "var(--accent)";
    }
  }

  // Decide label stride so X-axis labels never collide on dense series
  let labelStride = $derived(
    node.labels.length > 18 ? 3 : node.labels.length > 12 ? 2 : 1
  );
</script>

<div class="a2ui-chart" data-kind={node.kind}>
  <div class="a2ui-chart-head">
    <div class="a2ui-chart-heading">
      {#if node.title}
        <h4 class="a2ui-chart-title">{node.title}</h4>
      {/if}
      {#if node.unit}
        <span class="a2ui-chart-unit">{node.unit}</span>
      {/if}
    </div>

    <div class="a2ui-chart-readout" aria-live="polite">
      {#if activeIndex !== null && node.labels[activeIndex] !== undefined}
        <span class="a2ui-chart-readout-label">{node.labels[activeIndex]}</span>
        {#each node.series as s, sIndex (s.name + sIndex)}
          <span class="a2ui-chart-readout-item" data-tone={seriesTone(sIndex, s.tone)}>
            <span class="a2ui-chart-swatch" aria-hidden="true"></span>
            {#if node.series.length > 1}
              <span class="a2ui-chart-readout-name">{s.name}</span>
            {/if}
            <strong class="tnum">{formatNumber(s.values[activeIndex])}{node.unit ? ` ${node.unit}` : ""}</strong>
          </span>
        {/each}
      {:else if node.series.length > 1}
        <div class="a2ui-chart-legend">
          {#each node.series as s, sIndex (s.name + sIndex)}
            <span class="a2ui-chart-legend-item" data-tone={seriesTone(sIndex, s.tone)}>
              <span class="a2ui-chart-swatch" aria-hidden="true"></span>
              <span>{s.name}</span>
            </span>
          {/each}
        </div>
      {/if}
    </div>
  </div>

  {#if node.kind === "pie"}
    <div class="a2ui-pie-layout">
      <svg
        class="a2ui-pie-svg"
        viewBox="0 0 168 168"
        role="img"
        aria-label={node.title || "Pie chart"}
        onmouseleave={() => { activeIndex = null; }}
      >
        {#each pieSlices.slices as slice (slice.idx)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <path
            class="a2ui-pie-slice"
            class:active={activeIndex === slice.idx}
            class:dimmed={activeIndex !== null && activeIndex !== slice.idx}
            d={slice.path}
            fill={slice.color}
            onmouseenter={() => { activeIndex = slice.idx; }}
          />
        {/each}
        {#if node.donut !== false}
          {@const activeSlice = activeIndex !== null ? pieSlices.slices.find((s) => s.idx === activeIndex) : null}
          <text class="a2ui-pie-center-val tnum" x={PIE_CX} y={PIE_CY - 2} text-anchor="middle">
            {activeSlice ? `${activeSlice.pct.toFixed(1)}%` : formatNumber(pieSlices.total)}
          </text>
          <text class="a2ui-pie-center-label" x={PIE_CX} y={PIE_CY + 14} text-anchor="middle">
            {activeSlice ? activeSlice.label.slice(0, 12) : (node.unit || "Total")}
          </text>
        {/if}
      </svg>
      <div class="a2ui-pie-legend">
        {#each pieSlices.slices as slice (slice.idx)}
          <div
            class="a2ui-pie-legend-row"
            class:active={activeIndex === slice.idx}
            role="group"
            onmouseenter={() => { activeIndex = slice.idx; }}
            onmouseleave={() => { activeIndex = null; }}
          >
            <span class="a2ui-pie-dot" style={`background:${slice.color}`} aria-hidden="true"></span>
            <span class="a2ui-pie-name" title={slice.label}>{slice.label}</span>
            <span class="a2ui-pie-val tnum">{formatNumber(slice.value)}{node.unit ? ` ${node.unit}` : ""}</span>
            <span class="a2ui-pie-pct tnum">{slice.pct.toFixed(1)}%</span>
          </div>
        {/each}
      </div>
    </div>
  {:else if node.kind === "horizontal_bar"}
    <div class="a2ui-hbar-list">
      {#each node.labels as label, idx (label + idx)}
        <div
          class="a2ui-hbar-row"
          class:active={activeIndex === idx}
          role="group"
          onmouseenter={() => { activeIndex = idx; }}
          onmouseleave={() => { activeIndex = null; }}
        >
          <span class="a2ui-hbar-label" title={label}>{label}</span>
          <div class="a2ui-hbar-tracks">
            {#each node.series as s, sIndex (s.name + sIndex)}
              {@const val = s.values[idx]}
              {@const pct = val !== null && Number.isFinite(val) ? Math.max(2, (Math.abs(val) / horizontalMax) * 100) : 0}
              <div class="a2ui-hbar-track-line">
                <div class="a2ui-hbar-track">
                  <div
                    class="a2ui-hbar-fill"
                    data-tone={seriesTone(sIndex, s.tone)}
                    style={`width: ${pct.toFixed(1)}%`}
                  ></div>
                </div>
                <span class="a2ui-hbar-val tnum">{formatNumber(val)}</span>
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <div class="a2ui-chart-svg-wrap">
      <svg
        class="a2ui-chart-svg"
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={node.title || "Chart"}
        onmouseleave={() => { activeIndex = null; }}
      >
        <defs>
          {#each node.series as s, sIndex (s.name + sIndex)}
            {@const tone = seriesTone(sIndex, s.tone)}
            <linearGradient id={`${uid}-grad-${sIndex}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color={toneColorVar(tone)} stop-opacity={node.kind === "area" ? "0.28" : "0.18"} />
              <stop offset="100%" stop-color={toneColorVar(tone)} stop-opacity="0.01" />
            </linearGradient>
          {/each}
        </defs>
        <!-- Horizontal grid lines + Y-axis labels -->
        {#each bounds.ticks as tick (tick)}
          {@const y = yFor(tick)}
          <line
            class="a2ui-chart-gridline"
            class:zero={tick === 0}
            x1={PAD_LEFT}
            x2={VIEW_W - PAD_RIGHT}
            y1={y}
            y2={y}
          />
          <text class="a2ui-chart-axis-text" x={PAD_LEFT - 8} y={y + 3.5} text-anchor="end">
            {formatNumber(tick)}
          </text>
        {/each}

        {#if node.kind === "bar"}
          {@const slotW = PLOT_W / Math.max(1, node.labels.length)}
          {@const groupW = Math.min(slotW * 0.72, 44 * node.series.length)}
          {@const barGap = node.series.length > 1 ? 3 : 0}
          {@const barW = Math.max(4, (groupW - barGap * (node.series.length - 1)) / node.series.length)}

          {#each node.labels as label, idx (label + idx)}
            {@const slotX = PAD_LEFT + slotW * idx}
            {@const groupStart = slotX + (slotW - groupW) / 2}
            {@const isDimmed = activeIndex !== null && activeIndex !== idx}
            <g
              class="a2ui-chart-col"
              class:dimmed={isDimmed}
              class:active={activeIndex === idx}
            >
              <!-- Invisible hover hit-zone covering the whole slot -->
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <rect
                class="a2ui-chart-hit"
                x={slotX}
                y={PAD_TOP}
                width={slotW}
                height={PLOT_H + PAD_BOTTOM}
                onmouseenter={() => { activeIndex = idx; }}
              />
              {#each node.series as s, sIndex (s.name + sIndex)}
                {@const val = s.values[idx]}
                {#if val !== null && Number.isFinite(val)}
                  {@const yVal = yFor(val)}
                  {@const barY = Math.min(yVal, zeroY)}
                  {@const barH = Math.max(2, Math.abs(zeroY - yVal))}
                  {@const barX = groupStart + sIndex * (barW + barGap)}
                  <rect
                    class="a2ui-chart-bar"
                    data-tone={seriesTone(sIndex, s.tone)}
                    x={barX}
                    y={barY}
                    width={barW}
                    height={barH}
                    rx="5"
                  />
                  {#if showInlineBarValues}
                    <text
                      class="a2ui-chart-value-label"
                      x={barX + barW / 2}
                      y={val >= 0 ? barY - 5 : barY + barH + 11}
                      text-anchor="middle"
                    >
                      {formatNumber(val)}
                    </text>
                  {/if}
                {/if}
              {/each}
            </g>
          {/each}
        {:else}
          <!-- Line chart -->
          {#if activeIndex !== null}
            {@const guideX = xForCategory(activeIndex)}
            <line
              class="a2ui-chart-guide"
              x1={guideX}
              x2={guideX}
              y1={PAD_TOP}
              y2={PAD_TOP + PLOT_H}
            />
          {/if}

          {#each node.series as s, sIndex (s.name + sIndex)}
            {@const tone = seriesTone(sIndex, s.tone)}
            {#if node.kind === "area" || node.series.length === 1}
              {@const area = buildAreaPath(s.values)}
              {#if area}
                <path class="a2ui-chart-area" fill={`url(#${uid}-grad-${sIndex})`} d={area} />
              {/if}
            {/if}
            <path class="a2ui-chart-line" data-tone={tone} d={buildLinePath(s.values)} />
            {#each s.values as val, idx (idx)}
              {#if val !== null && Number.isFinite(val)}
                {@const cx = xForCategory(idx)}
                {@const cy = yFor(val)}
                <circle
                  class="a2ui-chart-point"
                  class:active={activeIndex === idx}
                  data-tone={tone}
                  cx={cx}
                  cy={cy}
                  r={activeIndex === idx ? 4.5 : 3}
                />
              {/if}
            {/each}
          {/each}

          <!-- Hover slices for line chart -->
          {#each node.labels as label, idx (label + idx)}
            {@const cx = xForCategory(idx)}
            {@const sliceW = PLOT_W / Math.max(1, node.labels.length)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <rect
              class="a2ui-chart-hit"
              x={Math.max(PAD_LEFT, cx - sliceW / 2)}
              y={PAD_TOP}
              width={sliceW}
              height={PLOT_H + PAD_BOTTOM}
              onmouseenter={() => { activeIndex = idx; }}
            />
          {/each}
        {/if}

        <!-- X-axis labels -->
        {#each node.labels as label, idx (label + idx)}
          {#if idx % labelStride === 0 || idx === node.labels.length - 1}
            <text
              class="a2ui-chart-axis-text"
              class:active={activeIndex === idx}
              x={xForCategory(idx)}
              y={VIEW_H - 7}
              text-anchor="middle"
            >
              {label}
            </text>
          {/if}
        {/each}
      </svg>
    </div>
  {/if}
</div>
