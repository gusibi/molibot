<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Desktop from "reicon-svelte/icons/Desktop";
  import { desktopComputerUseScreenshotUrl, loadDesktopComputerUseActivity, normalizeAppearance, normalizeThemeFamily } from "../api";
  import { initialLocale, normalizeLocale, translator, type Locale } from "../i18n";
  import { THEME_RECIPE_BY_FAMILY } from "../theme/recipes";
  import type { ComputerUseAction, ComputerUseLiveActivity } from "@molibot/shared/computerUse";
  import type { ComputerUseFrontmostWindow } from "@molibot/shared/computerUse";

  const APPEARANCE_STORAGE_KEY = "molibot-desktop-appearance";
  const THEME_FAMILY_STORAGE_KEY = "molibot-desktop-theme-family";
  const LOCALE_STORAGE_KEY = "molibot-desktop-locale";
  const ACTIVE_POLL_MS = 450;
  const IDLE_POLL_MS = 1000;

  type DesktopStatusPayload = {
    service: { endpoint: string | null; state: string };
  };

  const storedLocale = localStorage.getItem(LOCALE_STORAGE_KEY);
  let locale = $state<Locale>(storedLocale ? normalizeLocale(storedLocale) : initialLocale());
  let activity = $state<ComputerUseLiveActivity>({ active: false });
  let frontmost = $state<ComputerUseFrontmostWindow | null>(null);
  let endpoint = $state<string | null>(null);
  let now = $state(Date.now());
  let failedScreenshotUrl = $state("");

  const copy = $derived(translator(locale));
  const elapsedMs = $derived.by(() => {
    if (!activity.active || !activity.startedAt) return 0;
    const started = Date.parse(activity.startedAt);
    return Number.isFinite(started) ? Math.max(0, now - started) : 0;
  });
  const elapsedLabel = $derived(formatElapsed(elapsedMs));
  const taskText = $derived(activity.task?.trim() || actionLabel(activity.action));
  const screenshotUrl = $derived(
    endpoint && activity.screenshotKey
      ? desktopComputerUseScreenshotUrl(endpoint, activity.screenshotKey, activity.screenshotUpdatedAt ?? activity.updatedAt ?? "")
      : ""
  );
  const showScreenshot = $derived(Boolean(screenshotUrl) && failedScreenshotUrl !== screenshotUrl);

  let disposed = false;
  let pollTimer: number | undefined;
  let pollInFlight = false;
  let frontmostInFlight = false;
  let hudVisible = false;
  let pollFailures = 0;

  function applyHudTheme(): void {
    const root = document.documentElement;
    const appearance = normalizeAppearance(localStorage.getItem(APPEARANCE_STORAGE_KEY));
    const family = normalizeThemeFamily(localStorage.getItem(THEME_FAMILY_STORAGE_KEY));
    const resolved = appearance === "system"
      ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : appearance;
    root.dataset.appearance = appearance;
    root.dataset.themeFamily = family;
    root.dataset.themeRecipe = THEME_RECIPE_BY_FAMILY[family];
    root.dataset.resolvedAppearance = resolved;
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

  async function resolveEndpoint(): Promise<string | null> {
    if (endpoint) return endpoint;
    try {
      const status = await invoke<DesktopStatusPayload>("desktop_status");
      if (status.service.state === "ready" && status.service.endpoint) {
        endpoint = status.service.endpoint;
        return endpoint;
      }
    } catch {
      // Service not ready yet; keep polling on the idle cadence.
    }
    return null;
  }

  async function setHudVisible(visible: boolean): Promise<void> {
    if (hudVisible === visible) return;
    try {
      await invoke("set_computer_use_hud_visible", { visible });
      hudVisible = visible;
    } catch {
      // Native host unavailable (for example in a browser preview); retry next tick.
    }
  }

  async function refreshFrontmost(): Promise<void> {
    if (frontmostInFlight) return;
    frontmostInFlight = true;
    try {
      frontmost = await invoke<ComputerUseFrontmostWindow>("computer_use_frontmost");
    } catch {
      frontmost = null;
    } finally {
      frontmostInFlight = false;
    }
  }

  async function poll(): Promise<void> {
    if (disposed || pollInFlight) return;
    pollInFlight = true;
    try {
      const currentEndpoint = await resolveEndpoint();
      if (!currentEndpoint) {
        pollFailures += 1;
        if (pollFailures >= 3) await deactivate();
      } else {
        const next = await loadDesktopComputerUseActivity(currentEndpoint, AbortSignal.timeout(1500));
        pollFailures = 0;
        activity = next;
        await setHudVisible(next.active);
        if (next.active) {
          void refreshFrontmost();
        } else {
          frontmost = null;
          failedScreenshotUrl = "";
        }
      }
    } catch {
      pollFailures += 1;
      if (pollFailures >= 3) await deactivate();
    } finally {
      pollInFlight = false;
      if (!disposed) {
        pollTimer = window.setTimeout(() => void poll(), activity.active ? ACTIVE_POLL_MS : IDLE_POLL_MS);
      }
    }
  }

  async function deactivate(): Promise<void> {
    activity = { active: false };
    frontmost = null;
    await setHudVisible(false);
  }

  onMount(() => {
    applyHudTheme();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => applyHudTheme();
    media.addEventListener("change", onMediaChange);
    const onStorage = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY) {
        locale = event.newValue ? normalizeLocale(event.newValue) : initialLocale();
      }
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === THEME_FAMILY_STORAGE_KEY) {
        applyHudTheme();
      }
    };
    window.addEventListener("storage", onStorage);
    void poll();
    return () => {
      disposed = true;
      media.removeEventListener("change", onMediaChange);
      window.removeEventListener("storage", onStorage);
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
      void setHudVisible(false);
    };
  });

  $effect(() => {
    if (!activity.active) return;
    now = Date.now();
    const timer = window.setInterval(() => {
      now = Date.now();
    }, 500);
    return () => window.clearInterval(timer);
  });
</script>

<svelte:head>
  <title>{copy.computerUseHudTitle}</title>
</svelte:head>

<div class="cu-hud" data-active={activity.active ? "true" : "false"} data-engine={activity.engineId ?? ""}>
  <header class="cu-hud-head" data-tauri-drag-region>
    <span class="cu-hud-live" aria-hidden="true"><span class="cu-hud-dot"></span></span>
    <span class="cu-hud-title">{copy.computerUseHudTitle}</span>
    {#if activity.engineShortName}
      <span class="cu-hud-engine" title={activity.engineName}>{activity.engineShortName}</span>
    {/if}
    {#if activity.active}
      <span class="cu-hud-elapsed" aria-label={copy.computerUseHudEngine}>{elapsedLabel}</span>
    {/if}
  </header>

  <div class="cu-hud-body">
    <div class="cu-hud-info">
      <p class="cu-hud-task" title={taskText}>{taskText}</p>
      {#if frontmost?.appName}
        <div class="cu-hud-app">
          <Desktop size={13} aria-hidden="true" />
          <span class="cu-hud-app-name" title={frontmost.bundleId || frontmost.appName}>{frontmost.appName}</span>
        </div>
      {/if}
      {#if frontmost?.windowTitle}
        <p class="cu-hud-window" title={frontmost.windowTitle}>
          <span class="cu-hud-window-key">{copy.computerUseHudWindow}</span>
          <span>{frontmost.windowTitle}</span>
        </p>
      {:else if frontmost?.appName}
        <p class="cu-hud-window cu-hud-window-muted">{copy.computerUseHudNoWindow}</p>
      {:else}
        <p class="cu-hud-window cu-hud-window-muted">{copy.computerUseHudWorking}</p>
      {/if}
    </div>
    {#if showScreenshot}
      <figure class="cu-hud-shot">
        <img
          src={screenshotUrl}
          alt={copy.computerUseScreenshotAlt}
          onerror={() => (failedScreenshotUrl = screenshotUrl)}
        />
      </figure>
    {/if}
  </div>
</div>
