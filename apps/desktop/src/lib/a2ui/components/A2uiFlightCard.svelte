<script lang="ts">
  import type { A2uiFlightCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let { node, ctx }: { node: A2uiFlightCardNode; ctx: A2uiRenderContext } = $props();

  let isCjk = $derived(/[\u4e00-\u9fff]/.test(`${node.airline}${node.badge ?? ""}${node.cabin ?? ""}`));

  let stopsText = $derived.by(() => {
    if (node.stopsLabel) return node.stopsLabel;
    if (node.stops === undefined) return "";
    if (node.stops === 0) return isCjk ? "直飞" : "Nonstop";
    return isCjk ? `经停 ${node.stops} 次` : `${node.stops} stop${node.stops === 1 ? "" : "s"}`;
  });

  function selectFlight(): void {
    if (!ctx.onAction) return;
    const prompt =
      node.actionPrompt ||
      `Select flight ${node.airline}${node.flightNumber ? ` ${node.flightNumber}` : ""} (${node.fromCode} → ${node.toCode}, ${node.price})`;
    ctx.onAction({
      kind: "send_prompt",
      prompt,
      label: node.actionLabel || node.flightNumber || node.airline
    });
  }
</script>

<div class="a2ui-flight-card">
  <div class="a2ui-flight-head">
    <div class="a2ui-flight-carrier">
      <strong class="a2ui-flight-airline">{node.airline}</strong>
      {#if node.flightNumber}
        <span class="a2ui-flight-num tnum">{node.flightNumber}</span>
      {/if}
      {#if node.date}
        <span class="a2ui-flight-sep">·</span>
        <span class="a2ui-flight-date">{node.date}</span>
      {/if}
    </div>
    {#if node.badge}
      <span class="a2ui-flight-badge">{node.badge}</span>
    {/if}
  </div>

  <div class="a2ui-flight-body">
    <div class="a2ui-flight-endpoint">
      {#if node.departTime}
        <strong class="a2ui-flight-time tnum">{node.departTime}</strong>
      {/if}
      <span class="a2ui-flight-code tnum">{node.fromCode}</span>
      {#if node.fromCity}
        <span class="a2ui-flight-city">{node.fromCity}</span>
      {/if}
    </div>

    <div class="a2ui-flight-route">
      {#if node.duration}
        <span class="a2ui-flight-duration tnum">{node.duration}</span>
      {/if}
      <div class="a2ui-flight-track" aria-hidden="true">
        <span class="a2ui-flight-dot"></span>
        <span class="a2ui-flight-line"></span>
        <svg class="a2ui-flight-plane" width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
          <path d="M14.6 7.3L9.8 6.4 6.7 1.8a.6.6 0 0 0-.5-.3H5.3a.4.4 0 0 0-.4.5l1.2 4.3-3.2-.4-1-1.5a.4.4 0 0 0-.3-.2H1a.3.3 0 0 0-.3.4l.7 3.4-.7 3.4a.3.3 0 0 0 .3.4h.6a.4.4 0 0 0 .3-.2l1-1.5 3.2-.4L4.9 14a.4.4 0 0 0 .4.5h.9a.6.6 0 0 0 .5-.3l3.1-4.6 4.8-.9a.7.7 0 0 0 0-1.4Z" />
        </svg>
        <span class="a2ui-flight-line"></span>
        <span class="a2ui-flight-dot"></span>
      </div>
      {#if stopsText}
        <span class="a2ui-flight-stops" class:is-direct={node.stops === 0}>{stopsText}</span>
      {/if}
    </div>

    <div class="a2ui-flight-endpoint is-end">
      {#if node.arriveTime}
        <strong class="a2ui-flight-time tnum">{node.arriveTime}</strong>
      {/if}
      <span class="a2ui-flight-code tnum">{node.toCode}</span>
      {#if node.toCity}
        <span class="a2ui-flight-city">{node.toCity}</span>
      {/if}
    </div>

    <div class="a2ui-flight-price-col">
      <strong class="a2ui-flight-price tnum">{node.price}</strong>
      {#if node.cabin}
        <span class="a2ui-flight-cabin">{node.cabin}</span>
      {/if}
    </div>
  </div>

  {#if (node.actionLabel || node.actionPrompt) && ctx.onAction}
    <div class="a2ui-flight-foot">
      <button type="button" class="a2ui-action-btn is-primary" onclick={selectFlight}>
        {node.actionLabel || (isCjk ? "选择此航班" : "Select flight")}
      </button>
    </div>
  {/if}
</div>
