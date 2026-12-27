<script lang="ts">
  /**
   * Tool Call Card — one agent tool call in a single row, ported from
   * affectUI's ToolCallCard (MIT, https://github.com/flohoeller/affectui).
   *
   * The header carries a tile icon, the tool id in mono, the human summary and
   * a status cluster: a ring spinner with a live timer while running, a check
   * with the final duration once done, or the failure mark. Expanding reveals
   * the caller's body (the project's own diff / code / terminal / screenshot
   * renderers) under a Result head. The body only mounts once the card opens,
   * so collapsed history does not build diff/code viewers it never shows; its
   * entrance animates opacity and transform only, never height or grid tracks,
   * per DESIGN.md §Motion. Entrance animations are skipped on initial mount so
   * opening a long session does not replay every check and card body at once.
   */
  import CaretRight from "reicon-svelte/icons/CaretRight";
  import InfoCircle from "reicon-svelte/icons/InfoCircle";
  import { untrack, type Snippet } from "svelte";
  import type { ReiconComponent } from "../components/ui/iconTypes";
  import type { Translation } from "../i18n";
  import { liveActivityClock, watchLiveActivityClock } from "./liveActivityClock.svelte";
  import { formatToolCallDuration } from "./toolCallCard";

  let {
    name = "",
    summary = "",
    icon: Icon,
    status = "info",
    startedAt,
    durationMs,
    open = false,
    expandable = false,
    class: className = "",
    copy,
    children
  }: {
    /** Tool id shown in mono; notes leave it empty. */
    name?: string;
    /** Human summary (the activity's label). */
    summary?: string;
    icon: ReiconComponent;
    status?: "running" | "success" | "error" | "info";
    startedAt?: string;
    durationMs?: number;
    /** Auto-open state for the native disclosure while running or on failure. */
    open?: boolean;
    expandable?: boolean;
    class?: string;
    copy: Translation;
    children?: Snippet;
  } = $props();

  const mountedAt = Date.now();
  const running = $derived(status === "running");
  const origin = $derived.by(() => {
    const start = startedAt ? Date.parse(startedAt) : Number.NaN;
    return Number.isFinite(start) ? start : mountedAt;
  });

  let openState = $state(untrack(() => open));
  let bodyMounted = $state(untrack(() => open));
  let lastOpenProp = untrack(() => open);
  let lastOpenState = untrack(() => openState);
  let lastStatus = untrack(() => status);
  let openChanged = $state(false);
  let statusChanged = $state(false);
  let elapsed = $state(0);

  // Follow programmatic open/close from the activity's lifecycle (running,
  // error, computer-use screenshots) without fighting a reader's own toggle.
  $effect(() => {
    if (open === lastOpenProp) return;
    lastOpenProp = open;
    openState = open;
  });

  $effect(() => {
    if (openState === lastOpenState) return;
    lastOpenState = openState;
    openChanged = true;
    if (openState) bodyMounted = true;
  });

  $effect(() => {
    if (status === lastStatus) return;
    lastStatus = status;
    statusChanged = true;
  });

  const animated = $derived(statusChanged || openChanged);

  // One shared 100ms clock for every running card; the timer stops as soon as
  // the call settles and the recorded duration takes over.
  $effect(() => {
    if (!running) return;
    return watchLiveActivityClock();
  });

  $effect(() => {
    if (!running) return;
    elapsed = Math.max(0, liveActivityClock.now - origin);
  });

  const timeLabel = $derived.by(() => {
    if (running) return formatToolCallDuration(elapsed, true);
    if (typeof durationMs === "number" && Number.isFinite(durationMs)) return formatToolCallDuration(durationMs, false);
    return elapsed > 0 ? formatToolCallDuration(elapsed, false) : "";
  });
</script>

{#snippet head()}
  <span class="tool-card-icon" aria-hidden="true"><Icon size={14} /></span>
  <span class="tool-card-main">
    {#if name}<code class="tool-card-name" title={name}>{name}</code>{/if}
    {#if summary}<span class="tool-card-summary" title={summary}>{summary}</span>{/if}
  </span>
  {#key status}
    <span class="tool-card-status" data-status={status}>
      {#if status === "running"}
        <svg class="tool-card-spinner" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="5.75" />
          <path d="M8 2.25a5.75 5.75 0 0 1 5.75 5.75" />
        </svg>
        <span class="tool-card-time">{timeLabel}</span>
      {:else if status === "success"}
        <svg class="tool-card-check" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 8.4 6.6 11.3 12.5 4.9" />
        </svg>
        {#if timeLabel}<span class="tool-card-time">{timeLabel}</span>{/if}
      {:else if status === "error"}
        <svg class="tool-card-error" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
          <path d="M8 5v3.4M8 10.9v.1" />
        </svg>
        <span class="tool-card-failed">{copy.failed}</span>
      {:else}
        <InfoCircle class="tool-card-info" size={14} aria-hidden="true" />
        {#if timeLabel}<span class="tool-card-time">{timeLabel}</span>{/if}
      {/if}
    </span>
  {/key}
  {#if expandable}<CaretRight class="tool-card-chevron" size={14} aria-hidden="true" />{/if}
{/snippet}

{#if expandable}
  <details
    class="tool-card {className}"
    data-state={status}
    data-animate={animated ? "" : undefined}
    bind:open={openState}
  >
    <summary class="tool-card-head">{@render head()}</summary>
    {#if bodyMounted}
      <div class="tool-card-body">{@render children?.()}</div>
    {/if}
  </details>
{:else}
  <div class="tool-card {className}" data-state={status} data-animate={animated ? "" : undefined}>
    <div class="tool-card-head">{@render head()}</div>
  </div>
{/if}
