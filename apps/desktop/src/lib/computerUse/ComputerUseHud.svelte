<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Desktop from "reicon-svelte/icons/Desktop";
  import { desktopComputerUseScreenshotUrl, isTauriRuntime, loadDesktopComputerUseActivity } from "../api";
  import { translator, type Locale } from "../i18n";
  import {
    HUD_CORNERS,
    clampHudPosition,
    cornerPosition,
    nearestHudCorner,
    normalizeHudCorner,
    type HudCorner,
    type HudPoint
  } from "./hudCorner";
  import type {
    ComputerUseAction,
    ComputerUseFrontmostWindow,
    ComputerUseLiveActivity
  } from "@molibot/shared/computerUse";

  const CORNER_STORAGE_KEY = "molibot-computer-use-hud-corner";
  const ACTIVE_POLL_MS = 450;
  const IDLE_POLL_MS = 600;
  const SNAP_DURATION_MS = 240;

  interface Props {
    endpoint: string | null;
    locale: Locale;
  }

  let { endpoint, locale }: Props = $props();

  let activity = $state<ComputerUseLiveActivity>({ active: false });
  let frontmost = $state<ComputerUseFrontmostWindow | null>(null);
  let now = $state(Date.now());
  let failedScreenshotUrl = $state("");

  let corner = $state<HudCorner>(normalizeHudCorner(
    typeof localStorage !== "undefined" ? localStorage.getItem(CORNER_STORAGE_KEY) : null
  ));
  let layerEl = $state<HTMLDivElement | null>(null);
  let cardEl = $state<HTMLElement | null>(null);
  let dragPos = $state<HudPoint | null>(null);
  let dragCard = $state({ width: 0, height: 0 });
  let dragging = $state(false);
  let snapping = $state(false);
  let previewCorner = $state<HudCorner | null>(null);

  const copy = $derived(translator(locale));
  const isLingering = $derived(activity.active && activity.activeCount === 0);
  const elapsedMs = $derived.by(() => {
    if (!activity.active || !activity.startedAt) return 0;
    const started = Date.parse(activity.startedAt);
    if (!Number.isFinite(started)) return 0;
    const end = isLingering && activity.updatedAt ? Date.parse(activity.updatedAt) : now;
    return Number.isFinite(end) ? Math.max(0, end - started) : Math.max(0, now - started);
  });
  const elapsedLabel = $derived(formatElapsed(elapsedMs));
  const taskText = $derived(activity.task?.trim() || actionLabel(activity.action));
  const screenshotUrl = $derived(
    endpoint && activity.screenshotKey
      ? desktopComputerUseScreenshotUrl(endpoint, activity.screenshotKey, activity.screenshotUpdatedAt ?? activity.updatedAt ?? "")
      : ""
  );
  const showScreenshot = $derived(Boolean(screenshotUrl) && failedScreenshotUrl !== screenshotUrl);
  const cardStyle = $derived(
    dragPos ? `left: ${dragPos.left}px; top: ${dragPos.top}px;` : undefined
  );
  const dropHintStyle = $derived(
    dragging && dragCard.width > 0 && dragCard.height > 0
      ? `width: ${dragCard.width}px; height: ${dragCard.height}px;`
      : undefined
  );
  const captionTitle = $derived.by(() => {
    const parts = [taskText];
    if (frontmost?.appName) parts.push(frontmost.appName);
    if (frontmost?.windowTitle) parts.push(frontmost.windowTitle);
    return parts.join(" · ");
  });

  let disposed = false;
  let pollTimer: number | undefined;
  let pollInFlight = false;
  let frontmostInFlight = false;
  let pollFailures = 0;

  let dragPointerId: number | null = null;
  let dragStartPointer = { x: 0, y: 0 };
  let dragStartOrigin = { left: 0, top: 0 };
  let dragBounds = { width: 0, height: 0 };
  let snapAnimation: Animation | null = null;

  function cancelSnapAnimation(): void {
    if (!snapAnimation) return;
    snapAnimation.cancel();
    snapAnimation = null;
    snapping = false;
  }

  function motionReduced(): boolean {
    return document.documentElement.dataset.performance === "low"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function actionLabel(action: ComputerUseAction | undefined): string {
    if (action === "reset") return copy.computerUseActionReset;
    if (action === "reference") return copy.computerUseActionReference;
    if (action === "run") return copy.computerUseActionRun;
    return copy.computerUseActionWorking;
  }

  function formatElapsed(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const seconds = totalSeconds % 60;
    const minutes = Math.floor(totalSeconds / 60) % 60;
    const hours = Math.floor(totalSeconds / 3600);
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
      : `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  function persistCorner(next: HudCorner): void {
    corner = next;
    try {
      localStorage.setItem(CORNER_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }

  function onHeadPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !layerEl || !cardEl) return;
    event.preventDefault();
    const layerRect = layerEl.getBoundingClientRect();
    // Measure before cancelling any in-flight snap so the drag starts from the
    // card's current visual position, not its logical target corner.
    const cardRect = cardEl.getBoundingClientRect();
    cancelSnapAnimation();
    dragBounds = { width: layerRect.width, height: layerRect.height };
    dragCard = { width: cardRect.width, height: cardRect.height };
    dragStartPointer = { x: event.clientX, y: event.clientY };
    dragStartOrigin = clampHudPosition(
      cardRect.left - layerRect.left,
      cardRect.top - layerRect.top,
      dragBounds,
      dragCard
    );
    dragPos = { ...dragStartOrigin };
    dragging = true;
    snapping = false;
    previewCorner = nearestHudCorner(dragStartOrigin.left, dragStartOrigin.top, dragBounds, dragCard);
    dragPointerId = event.pointerId;
    (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
  }

  function onHeadPointerMove(event: PointerEvent): void {
    if (!dragging || event.pointerId !== dragPointerId) return;
    const next = clampHudPosition(
      dragStartOrigin.left + (event.clientX - dragStartPointer.x),
      dragStartOrigin.top + (event.clientY - dragStartPointer.y),
      dragBounds,
      dragCard
    );
    dragPos = next;
    previewCorner = nearestHudCorner(next.left, next.top, dragBounds, dragCard);
  }

  function finishDrag(event: PointerEvent): void {
    if (!dragging || event.pointerId !== dragPointerId) return;
    (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
    dragPointerId = null;
    dragging = false;
    const current = dragPos ?? dragStartOrigin;
    const targetCorner = nearestHudCorner(current.left, current.top, dragBounds, dragCard);
    const targetPos = cornerPosition(targetCorner, dragBounds, dragCard);
    const dx = current.left - targetPos.left;
    const dy = current.top - targetPos.top;
    previewCorner = null;
    persistCorner(targetCorner);
    cancelSnapAnimation();
    snapping = true;
    dragPos = targetPos;
    if (motionReduced() || !cardEl || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) {
      snapping = false;
      dragPos = null;
      return;
    }
    const easing = getComputedStyle(cardEl).getPropertyValue("--ease-spring").trim()
      || "cubic-bezier(0.32, 0.72, 0, 1)";
    void tick().then(() => {
      if (!cardEl || !snapping) return;
      const animation = cardEl.animate(
        [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }],
        { duration: SNAP_DURATION_MS, easing }
      );
      snapAnimation = animation;
      animation.finished.then(() => {
        if (snapAnimation !== animation) return;
        snapAnimation = null;
        snapping = false;
        dragPos = null;
      }).catch(() => {});
    });
  }

  async function refreshFrontmost(): Promise<void> {
    if (!isTauriRuntime() || frontmostInFlight) return;
    frontmostInFlight = true;
    try {
      frontmost = await invoke<ComputerUseFrontmostWindow>("computer_use_frontmost");
    } catch {
      frontmost = null;
    } finally {
      frontmostInFlight = false;
    }
  }

  function clearActivity(): void {
    activity = { active: false };
    frontmost = null;
    failedScreenshotUrl = "";
    dragging = false;
    snapping = false;
    cancelSnapAnimation();
    dragPos = null;
    previewCorner = null;
    dragPointerId = null;
  }

  function scheduleNextPoll(): void {
    if (disposed) return;
    if (pollTimer !== undefined) {
      window.clearTimeout(pollTimer);
      pollTimer = undefined;
    }
    if (!endpoint) return;
    pollTimer = window.setTimeout(() => void poll(), activity.active ? ACTIVE_POLL_MS : IDLE_POLL_MS);
  }

  async function poll(): Promise<void> {
    const currentEndpoint = endpoint;
    if (disposed || pollInFlight || !currentEndpoint) return;
    pollInFlight = true;
    try {
      const next = await loadDesktopComputerUseActivity(currentEndpoint, AbortSignal.timeout(1500));
      if (endpoint !== currentEndpoint) return;
      pollFailures = 0;
      activity = next;
      if (next.active) {
        if (!isLingering) void refreshFrontmost();
      } else {
        frontmost = null;
        failedScreenshotUrl = "";
      }
    } catch (error) {
      pollFailures += 1;
      if (pollFailures === 3) {
        console.warn("[computer-use-hud] Activity poll failed repeatedly:", error);
      }
      if (pollFailures >= 3) clearActivity();
    } finally {
      pollInFlight = false;
      scheduleNextPoll();
    }
  }

  $effect(() => {
    const currentEndpoint = endpoint;
    if (pollTimer !== undefined) {
      window.clearTimeout(pollTimer);
      pollTimer = undefined;
    }
    pollFailures = 0;
    if (!currentEndpoint) {
      clearActivity();
      return;
    }
    void poll();
  });

  $effect(() => {
    if (!activity.active || isLingering) return;
    now = Date.now();
    const timer = window.setInterval(() => {
      now = Date.now();
    }, 500);
    return () => window.clearInterval(timer);
  });

  onMount(() => {
    const onVisibilityChange = () => {
      if (!document.hidden && endpoint) void poll();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
      cancelSnapAnimation();
    };
  });
</script>

{#if activity.active}
  <div class="cu-hud-layer" bind:this={layerEl} aria-live="polite">
    {#if dragging}
      {#each HUD_CORNERS as candidate (candidate)}
        <div
          class="cu-hud-drop-hint"
          data-corner={candidate}
          data-active={previewCorner === candidate ? "true" : "false"}
          style={dropHintStyle}
          aria-hidden="true"
        ></div>
      {/each}
    {/if}

    <div
      class="cu-hud"
      bind:this={cardEl}
      role="presentation"
      data-active={activity.active ? "true" : "false"}
      data-lingering={isLingering ? "true" : "false"}
      data-has-shot={showScreenshot ? "true" : "false"}
      data-corner={corner}
      data-dragging={dragging ? "true" : "false"}
      data-snapping={snapping ? "true" : "false"}
      data-engine={activity.engineId ?? ""}
      style={cardStyle}
      aria-label={copy.computerUseHudTitle}
      onpointerdown={onHeadPointerDown}
      onpointermove={onHeadPointerMove}
      onpointerup={finishDrag}
      onpointercancel={finishDrag}
    >
      {#if showScreenshot}
        <figure class="cu-hud-stage">
          <img
            src={screenshotUrl}
            alt={copy.computerUseScreenshotAlt}
            draggable="false"
            onerror={() => (failedScreenshotUrl = screenshotUrl)}
          />
          {#if activity.engineShortName}
            <span class="cu-hud-badge" title={activity.engineName}>{activity.engineShortName}</span>
          {/if}
        </figure>
      {/if}

      <footer class="cu-hud-bar" title={captionTitle}>
        <span class="cu-hud-live" aria-hidden="true"><span class="cu-hud-dot"></span></span>
        <span class="cu-hud-caption">{taskText}</span>
        {#if frontmost?.appName}
          <span class="cu-hud-meta">
            <Desktop size={12} aria-hidden="true" />
            <span>{frontmost.appName}</span>
          </span>
        {:else if !showScreenshot && activity.engineShortName}
          <span class="cu-hud-meta">{activity.engineShortName}</span>
        {/if}
        <span class="cu-hud-elapsed" aria-label={copy.computerUseHudEngine}>{elapsedLabel}</span>
      </footer>
    </div>
  </div>
{/if}
