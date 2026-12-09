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
    if (node.kind === "line") {
      return PAD_LEFT + (index / (count - 1)) * PLOT_W;
    }
    const slot = PLOT_W / count;
    return PAD_LEFT + slot * index + slot / 2;
  }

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

  {#if node.kind === "horizontal_bar"}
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
                    rx="3"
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
            {#if node.series.length === 1}
              {@const area = buildAreaPath(s.values)}
              {#if area}
                <path class="a2ui-chart-area" data-tone={tone} d={area} />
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
