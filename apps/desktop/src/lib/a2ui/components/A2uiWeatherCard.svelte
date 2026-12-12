<script lang="ts">
  import type { A2uiWeatherCardNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiWeatherCardNode } = $props();

  type WeatherKind = "sunny" | "partly" | "cloudy" | "rain" | "storm" | "snow" | "fog";

  function classifyCondition(raw?: string): WeatherKind {
    const s = (raw ?? "").toLowerCase();
    if (/雷|storm|thunder|lightning/.test(s)) return "storm";
    if (/雪|snow|sleet|blizzard/.test(s)) return "snow";
    if (/雨|rain|shower|drizzle/.test(s)) return "rain";
    if (/雾|霾|fog|mist|haze/.test(s)) return "fog";
    if (/多云|晴间多云|partly|mostly sunny|few clouds/.test(s)) return "partly";
    if (/阴|cloud|overcast/.test(s)) return "cloudy";
    return "sunny";
  }

  let heroKind = $derived(classifyCondition(node.condition));

  // Detect CJK from location or condition so stat labels feel native in both languages.
  let isCjk = $derived(/[\u4e00-\u9fff]/.test(`${node.location}${node.condition}`));

  let normalizedUnit = $derived(
    node.unit === "C" || node.unit === "c"
      ? "°C"
      : node.unit === "F" || node.unit === "f"
        ? "°F"
        : (node.unit ?? "")
  );

  let tempParts = $derived.by(() => {
    const raw = node.temperature.trim();
    const effective =
      raw && raw !== "—" && raw !== "-"
        ? raw
        : (node.condition.match(/(-?\d+(?:\.\d+)?)\s*(°[CF]?|°)/i)?.[0] ?? raw);
    const m = effective.match(/^(-?\d+(?:\.\d+)?)\s*(°[CF]?|°)?(.*)$/i);
    if (!m) return { num: effective || "—", unit: normalizedUnit };
    return { num: m[1], unit: m[2] || normalizedUnit || "°" };
  });

  let dailyBounds = $derived.by(() => {
    if (!node.daily?.length) return { min: 0, max: 1 };
    const lows = node.daily.map((d) => d.low);
    const highs = node.daily.map((d) => d.high);
    const min = Math.min(...lows);
    const max = Math.max(...highs);
    return { min, max: max === min ? min + 1 : max };
  });

  function barRangeStyle(low: number, high: number): string {
    const span = dailyBounds.max - dailyBounds.min || 1;
    const left = Math.max(0, Math.min(92, ((low - dailyBounds.min) / span) * 100));
    const width = Math.max(8, Math.min(100 - left, ((high - low) / span) * 100));
    return `left:${left.toFixed(1)}%;width:${width.toFixed(1)}%`;
  }

  let stats = $derived.by(() => {
    const out: Array<{ icon: "thermo" | "drop" | "wind"; label: string; value: string }> = [];
    if (node.feelsLike) {
      out.push({ icon: "thermo", label: isCjk ? "体感温度" : "Feels like", value: node.feelsLike });
    }
    if (node.humidity) {
      out.push({ icon: "drop", label: isCjk ? "湿度" : "Humidity", value: node.humidity });
    }
    if (node.wind) {
      out.push({ icon: "wind", label: isCjk ? "风速" : "Wind", value: node.wind });
    }
    return out;
  });
</script>

{#snippet weatherIcon(kind: WeatherKind, size: number)}
  <svg
    class="a2ui-wx-icon"
    data-kind={kind}
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    aria-hidden="true"
  >
    {#if kind === "sunny"}
      <circle cx="24" cy="24" r="9" stroke="currentColor" stroke-width="2.6" />
      <path
        d="M24 7v4M24 37v4M7 24h4M37 24h4M12 12l2.8 2.8M33.2 33.2L36 36M36 12l-2.8 2.8M14.8 33.2L12 36"
        stroke="currentColor"
        stroke-width="2.6"
        stroke-linecap="round"
      />
    {:else if kind === "partly"}
      <path
        d="M28 11v3M37 15l-2.2 2.2M41 24h-3M19 15l2.2 2.2"
        stroke="var(--wx-sun)"
        stroke-width="2.4"
        stroke-linecap="round"
      />
      <path
        d="M22.5 23a6.5 6.5 0 1 1 11.4 4.2"
        stroke="var(--wx-sun)"
        stroke-width="2.5"
        stroke-linecap="round"
      />
      <path
        d="M15 36h17.5a6.5 6.5 0 0 0 .8-12.95A8.5 8.5 0 0 0 16.7 21a6.5 6.5 0 0 0-1.7 15Z"
        stroke="currentColor"
        stroke-width="2.6"
        stroke-linejoin="round"
      />
    {:else if kind === "cloudy" || kind === "fog"}
      <path
        d="M14 35h20a7 7 0 0 0 1-13.9A9.5 9.5 0 0 0 16.4 19a7 7 0 0 0-2.4 16Z"
        stroke="currentColor"
        stroke-width="2.6"
        stroke-linejoin="round"
      />
    {:else if kind === "rain"}
      <path
        d="M14 29h20a6.5 6.5 0 0 0 .8-12.95A8.5 8.5 0 0 0 17 14.5a6.5 6.5 0 0 0-3 14.5Z"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linejoin="round"
      />
      <path
        d="M18 34l-1.5 5M25 34l-1.5 5M32 34l-1.5 5"
        stroke="var(--wx-rain)"
        stroke-width="2.5"
        stroke-linecap="round"
      />
    {:else if kind === "storm"}
      <path
        d="M14 28h20a6.5 6.5 0 0 0 .8-12.95A8.5 8.5 0 0 0 17 13.5a6.5 6.5 0 0 0-3 14.5Z"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linejoin="round"
      />
      <path
        d="M25.5 29l-3.5 6h4l-2.5 6"
        stroke="var(--wx-sun)"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    {:else}
      <path
        d="M14 28h20a6.5 6.5 0 0 0 .8-12.95A8.5 8.5 0 0 0 17 13.5a6.5 6.5 0 0 0-3 14.5Z"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linejoin="round"
      />
      <circle cx="18" cy="35" r="1.8" fill="var(--wx-rain)" />
      <circle cx="24" cy="38" r="1.8" fill="var(--wx-rain)" />
      <circle cx="30" cy="35" r="1.8" fill="var(--wx-rain)" />
    {/if}
  </svg>
{/snippet}

<div class="a2ui-wx-card" data-weather={heroKind}>
  <div class="a2ui-wx-hero">
    <div class="a2ui-wx-hero-main">
      <div class="a2ui-wx-location">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M8 14.2s4.5-3.8 4.5-7.4a4.5 4.5 0 1 0-9 0c0 3.6 4.5 7.4 4.5 7.4Z"
            stroke="currentColor"
            stroke-width="1.4"
          />
          <circle cx="8" cy="6.8" r="1.6" stroke="currentColor" stroke-width="1.3" />
        </svg>
        <span>{node.location}</span>
      </div>
      <div class="a2ui-wx-temp-row">
        <span class="a2ui-wx-temp-num tnum">{tempParts.num}</span>
        {#if tempParts.unit}
          <span class="a2ui-wx-temp-unit">{tempParts.unit}</span>
        {/if}
      </div>
      <div class="a2ui-wx-condition">{node.condition}</div>
      {#if node.high || node.low}
        <div class="a2ui-wx-hl tnum">
          {#if node.high}<span>{isCjk ? "最高" : "H"} {node.high}</span>{/if}
          {#if node.high && node.low}<span class="a2ui-wx-dot">·</span>{/if}
          {#if node.low}<span>{isCjk ? "最低" : "L"} {node.low}</span>{/if}
        </div>
      {/if}
    </div>
    <div class="a2ui-wx-hero-icon">
      {@render weatherIcon(heroKind, 56)}
    </div>
  </div>

  {#if stats.length}
    <div class="a2ui-wx-stats" style={`grid-template-columns: repeat(${stats.length}, minmax(0, 1fr))`}>
      {#each stats as stat (stat.label)}
        <div class="a2ui-wx-stat">
          <span class="a2ui-wx-stat-icon" aria-hidden="true">
            {#if stat.icon === "thermo"}
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                <path d="M9.5 9.2V3.5a1.5 1.5 0 0 0-3 0v5.7a2.8 2.8 0 1 0 3 0Z" stroke="currentColor" stroke-width="1.3" />
              </svg>
            {:else if stat.icon === "drop"}
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                <path d="M8 2.2S3.8 7.1 3.8 10a4.2 4.2 0 1 0 8.4 0C12.2 7.1 8 2.2 8 2.2Z" stroke="currentColor" stroke-width="1.3" />
              </svg>
            {:else}
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                <path d="M2 6h8.2a1.8 1.8 0 1 0-1.8-1.8M2 9.5h10.2a1.8 1.8 0 1 1-1.8 1.8M2 13h5.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
              </svg>
            {/if}
          </span>
          <div class="a2ui-wx-stat-copy">
            <span class="a2ui-wx-stat-label">{stat.label}</span>
            <strong class="a2ui-wx-stat-val tnum">{stat.value}</strong>
          </div>
        </div>
      {/each}
    </div>
  {/if}

  {#if node.hourly?.length}
    <div class="a2ui-wx-divider"></div>
    <div class="a2ui-wx-hourly">
      {#each node.hourly as slot, idx (slot.time + idx)}
        <div class="a2ui-wx-hour" class:is-now={idx === 0}>
          <span class="a2ui-wx-hour-time">{slot.time}</span>
          {@render weatherIcon(classifyCondition(slot.condition || node.condition), 22)}
          <strong class="a2ui-wx-hour-temp tnum">{slot.temp}</strong>
          {#if slot.precip}
            <span class="a2ui-wx-hour-precip tnum">{slot.precip}</span>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if node.daily?.length}
    <div class="a2ui-wx-divider"></div>
    <div class="a2ui-wx-daily">
      {#each node.daily as day, idx (day.day + idx)}
        <div class="a2ui-wx-day-row">
          <span class="a2ui-wx-day-name">{day.day}</span>
          <span class="a2ui-wx-day-cond">
            {@render weatherIcon(classifyCondition(day.condition), 20)}
            {#if day.precip}
              <span class="a2ui-wx-day-precip tnum">{day.precip}</span>
            {/if}
          </span>
          <span class="a2ui-wx-day-low tnum">{Math.round(day.low)}°</span>
          <div class="a2ui-wx-range-track" aria-hidden="true">
            <div class="a2ui-wx-range-bar" style={barRangeStyle(day.low, day.high)}></div>
          </div>
          <span class="a2ui-wx-day-high tnum">{Math.round(day.high)}°</span>
        </div>
      {/each}
    </div>
  {/if}
</div>
