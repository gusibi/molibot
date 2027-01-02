<script lang="ts">
  import type { DesktopMiniAppItem } from "@molibot/desktop-contract";
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import Grid from "reicon-svelte/icons/Grid";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import Star from "reicon-svelte/icons/Star";
  import StarOff from "reicon-svelte/icons/StarOff";
  import X from "reicon-svelte/icons/X";
  import XCircle from "reicon-svelte/icons/XCircle";
  import type { Translation } from "../i18n";
  import { loadMiniApps, miniAppsStore } from "../stores/miniapps.svelte";
  import MiniAppIcon from "./MiniAppIcon.svelte";
  import {
    loadMiniAppQuickAccess,
    recordMiniAppRecent,
    saveMiniAppQuickAccess,
    toggleMiniAppFavorite,
    type MiniAppQuickAccessState
  } from "./miniAppQuickAccess";

  let {
    copy,
    endpoint = "",
    onOpenApp = () => {},
    onOpenLaunchpad = () => {},
    onClose,
    motionClosing = false,
    onMotionEnd = () => {}
  }: {
    copy: Translation;
    endpoint?: string;
    onOpenApp?: (appId: string) => void;
    onOpenLaunchpad?: () => void;
    onClose: () => void;
    motionClosing?: boolean;
    onMotionEnd?: (event: TransitionEvent) => void;
  } = $props();

  let query = $state("");
  let loadedEndpoint = $state("");
  let catalogEndpoint = $state("");
  let quickAccess = $state<MiniAppQuickAccessState>({ favoriteIds: [], recentIds: [] });

  $effect(() => {
    if (!endpoint || endpoint === loadedEndpoint) return;
    loadedEndpoint = endpoint;
    catalogEndpoint = "";
    quickAccess = loadMiniAppQuickAccess(
      typeof localStorage === "undefined" ? null : localStorage,
      endpoint
    );
    void loadMiniApps(endpoint).then(() => {
      if (loadedEndpoint === endpoint) catalogEndpoint = endpoint;
    });
  });

  const catalogReady = $derived(Boolean(endpoint) && catalogEndpoint === endpoint);
  const availableApps = $derived(
    (catalogReady ? miniAppsStore.items : [])
      .filter((app) => app.enabled && app.status === "active" && !app.error)
      .sort((left, right) => left.name.localeCompare(right.name))
  );
  const normalizedQuery = $derived(query.trim().toLocaleLowerCase());
  const filteredApps = $derived(
    normalizedQuery
      ? availableApps.filter((app) =>
          `${app.name}\n${app.description}`.toLocaleLowerCase().includes(normalizedQuery)
        )
      : availableApps
  );
  const favoriteApps = $derived(
    availableApps.filter((app) => quickAccess.favoriteIds.includes(app.id))
  );
  const recentApps = $derived(
    quickAccess.recentIds
      .map((id) => availableApps.find((app) => app.id === id))
      .filter(
        (app): app is DesktopMiniAppItem =>
          app !== undefined && !quickAccess.favoriteIds.includes(app.id)
      )
  );
  const remainingApps = $derived(
    availableApps.filter((app) => !quickAccess.favoriteIds.includes(app.id))
  );
  const hasSearch = $derived(Boolean(normalizedQuery));

  function persistQuickAccess(next: MiniAppQuickAccessState): void {
    quickAccess = next;
    saveMiniAppQuickAccess(
      typeof localStorage === "undefined" ? null : localStorage,
      endpoint,
      next
    );
  }

  function handleOpenApp(appId: string): void {
    persistQuickAccess(recordMiniAppRecent(quickAccess, appId));
    onOpenApp(appId);
  }

  function handleToggleFavorite(event: MouseEvent, appId: string): void {
    event.stopPropagation();
    persistQuickAccess(toggleMiniAppFavorite(quickAccess, appId));
  }

  function isFavorite(appId: string): boolean {
    return quickAccess.favoriteIds.includes(appId);
  }
</script>

{#snippet appRow(app: DesktopMiniAppItem)}
  <div class="miniapp-inspector-row">
    <button
      type="button"
      class="miniapp-inspector-item"
      onclick={() => handleOpenApp(app.id)}
    >
      <span class="miniapp-inspector-icon" aria-hidden="true">
        <MiniAppIcon src={app.iconDataUri} label={app.name} size="list" />
      </span>
      <span class="miniapp-inspector-copy">
        <span class="miniapp-inspector-name">{app.name}</span>
        {#if app.description}
          <span class="miniapp-inspector-desc">{app.description}</span>
        {/if}
      </span>
    </button>
    <button
      type="button"
      class="icon-button miniapp-inspector-fav"
      class:is-favorite={isFavorite(app.id)}
      aria-label={isFavorite(app.id) ? copy.miniAppsUnfavorite : copy.miniAppsFavorite}
      title={isFavorite(app.id) ? copy.miniAppsUnfavorite : copy.miniAppsFavorite}
      onclick={(event) => handleToggleFavorite(event, app.id)}
    >
      {#if isFavorite(app.id)}
        <Star size={14} weight="Filled" aria-hidden="true" />
      {:else}
        <StarOff size={14} aria-hidden="true" />
      {/if}
    </button>
  </div>
{/snippet}

<aside
  class="miniapps-inspector"
  class:motion-closing={motionClosing}
  aria-label={copy.miniAppsNav}
  ontransitionend={onMotionEnd}
>
  <header class="file-panel-head">
    <div class="inspector-head-title">
      <Grid size={15} aria-hidden="true" />
      <strong>{copy.miniAppsNav}</strong>
    </div>
    <button
      type="button"
      class="icon-button"
      aria-label={copy.closePanel}
      title={copy.closePanel}
      onclick={onClose}
    >
      <X size={16} aria-hidden="true" />
    </button>
  </header>

  <div class="miniapps-inspector-search-wrap">
    <div class="browser-search">
      <Magnifier size={14} aria-hidden="true" />
      <input
        bind:value={query}
        autocomplete="off"
        spellcheck="false"
        placeholder={copy.miniAppsQuickSearchPlaceholder}
        aria-label={copy.miniAppsQuickSearchPlaceholder}
      />
      {#if query}
        <button
          type="button"
          aria-label={copy.channelQrClear}
          onclick={() => (query = "")}
        >
          <XCircle weight="Filled" size={14} aria-hidden="true" />
        </button>
      {/if}
    </div>
  </div>

  <div class="miniapps-inspector-body">
    {#if miniAppsStore.loading && !catalogReady}
      <p class="browser-state" role="status">{copy.loading}</p>
    {:else if miniAppsStore.loadError}
      <p class="browser-state browser-error" role="alert">{copy.miniAppsQuickLoadFailed}</p>
    {:else if availableApps.length === 0}
      <p class="browser-state">{copy.miniAppsEmpty}</p>
    {:else if hasSearch}
      {#if filteredApps.length === 0}
        <p class="browser-state">
          {copy.miniAppsSearchEmpty.replace("{query}", query.trim())}
        </p>
      {:else}
        <div class="miniapps-inspector-section">
          {#each filteredApps as app (app.id)}
            {@render appRow(app)}
          {/each}
        </div>
      {/if}
    {:else}
      {#if favoriteApps.length > 0}
        <section class="miniapps-inspector-section">
          <h3 class="miniapps-inspector-section-title">{copy.miniAppsFavorites}</h3>
          {#each favoriteApps as app (app.id)}
            {@render appRow(app)}
          {/each}
        </section>
      {/if}
      {#if recentApps.length > 0}
        <section class="miniapps-inspector-section">
          <h3 class="miniapps-inspector-section-title">{copy.miniAppsRecent}</h3>
          {#each recentApps as app (app.id)}
            {@render appRow(app)}
          {/each}
        </section>
      {/if}
      {#if remainingApps.length > 0}
        <section class="miniapps-inspector-section">
          <h3 class="miniapps-inspector-section-title">{copy.miniAppsAll}</h3>
          {#each remainingApps as app (app.id)}
            {@render appRow(app)}
          {/each}
        </section>
      {/if}
    {/if}
  </div>

  <footer class="miniapps-inspector-footer">
    <button
      type="button"
      class="miniapps-inspector-launchpad"
      onclick={onOpenLaunchpad}
    >
      <span>{copy.miniAppsSettingsTitle}</span>
      <ArrowRight size={14} aria-hidden="true" />
    </button>
  </footer>
</aside>
