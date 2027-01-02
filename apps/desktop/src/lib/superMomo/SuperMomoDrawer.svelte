<script lang="ts">
  import { untrack } from "svelte";
  import { saveBlobAsFile } from "../saveFile";
  import { routingProfileError } from "./profileFeedback";
  import type { SuperMomoViewState } from "./viewState.svelte";
  import type { Translation } from "../i18n";
  import type {
    SuperMomoAgentRoutingProfile,
    SuperMomoBackupInfo,
    SuperMomoMemoryContext,
    SuperMomoRequest,
    SuperMomoSearchHit,
    SuperMomoSearchResult
  } from "@molibot/shared/superMomo";
  import BookOpen from "reicon-svelte/icons/BookOpen";
  import Compass from "reicon-svelte/icons/Compass";
  import Database from "reicon-svelte/icons/Database";
  import Gear from "reicon-svelte/icons/Gear";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import X from "reicon-svelte/icons/X";
  import Button from "../components/ui/Button.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingsTabs from "../settings/SettingsTabs.svelte";
  import SuperMomoRoutingSettings from "./SuperMomoRoutingSettings.svelte";
  import AttentionDigestSettings from "./AttentionDigestSettings.svelte";
  import {
    backupSuperMomo,
    deleteSuperMomoScope,
    exportSuperMomoScope,
    loadSuperMomoBackups,
    loadSuperMomoMemory,
    loadSuperMomoProjectRoutingProfile,
    restoreSuperMomo,
    searchSuperMomo
  } from "../api";

  export type SuperMomoDrawerPanel = "status" | "search" | "memory" | "data" | "settings";

  let {
    copy,
    endpoint,
    serviceReady,
    view,
    panel,
    formatTime = (iso: string) => iso,
    onClose = () => {},
    onRoutingChanged = () => {},
    onOpenSession = () => {}
  }: {
    copy: Translation;
    endpoint: string;
    serviceReady: boolean;
    view: SuperMomoViewState;
    panel: SuperMomoDrawerPanel;
    formatTime?: (iso: string) => string;
    onClose?: () => void;
    onRoutingChanged?: () => void;
    onOpenSession?: (input: { conversationId: string; agentId?: string; projectId?: string }) => void;
  } = $props();

  let routingSettings = $state<SuperMomoRoutingSettings>();
  type SettingsTab = "routing" | "attention";
  let settingsTab = $state<SettingsTab>("routing");
  const settingsTabs = $derived([
    { id: "routing" as const, label: copy.superMomoRoutingTitle },
    { id: "attention" as const, label: copy.attentionDigest }
  ]);
  let searchQuery = $state("");
  let searchTime = $state<"all" | "today" | "yesterday">("all");
  let searchType = $state<"all" | "message" | "task" | "approval" | "artifact" | "request">("all");
  let searchSource = $state<"main" | "ordinary" | "all">("main");
  let searchResult = $state<SuperMomoSearchResult | null>(null);
  let searchInput = $state<HTMLInputElement>();
  $effect(() => {
    if (panel === "search") searchInput?.focus();
  });
  let searching = $state(false);
  let searchError = $state("");
  let searchMoreLoading = $state(false);
  let searchGeneration = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  let memory = $state<SuperMomoMemoryContext | null>(null);
  let memoryLoading = $state(false);
  let memoryError = $state("");

  let generatedProfiles = $state<Record<string, SuperMomoAgentRoutingProfile>>({});
  let projectProfileErrors = $state<Record<string, string>>({});
  let generatingProjects = $state(false);
  let profileBusyId = $state("");
  let profileError = $state("");
  let backups = $state<SuperMomoBackupInfo[]>([]);
  let backupsLoading = $state(false);
  let backupsError = $state("");
  let selectedBackup = $state("");
  let confirming = $state<"restore" | "delete" | null>(null);
  let dataBusy = $state(false);
  let localNotice = $state("");

  const available = $derived(Boolean(endpoint) && serviceReady);
  const stateView = $derived(view.stateView);
  const config = $derived(view.configView);
  const panelTitle = $derived(
    panel === "status" ? copy.superMomoStatusTitle
      : panel === "search" ? copy.superMomoSearchTab
        : panel === "memory" ? copy.superMomoMemoryTab
          : panel === "data" ? copy.superMomoDataTab
            : copy.superMomoSettingsTab
  );
  const selectedBackupFile = $derived(selectedBackup || backups[0]?.file || "");
  const searchFilterSummary = $derived.by(() => {
    const parts: string[] = [];
    if (searchTime === "today") parts.push(copy.superMomoSearchTimeToday);
    if (searchTime === "yesterday") parts.push(copy.superMomoSearchTimeYesterday);
    if (searchType !== "all") parts.push(typeLabel(searchType));
    if (searchSource === "ordinary") parts.push(copy.superMomoSearchScopeOrdinary);
    if (searchSource === "all") parts.push(copy.superMomoSearchScopeAll);
    return parts.join(" · ");
  });
  const memoryEmpty = $derived(memory
    ? memory.shortTerm.length === 0
      && memory.workingMemory.projects.length === 0
      && memory.workingMemory.topics.length === 0
      && memory.workingMemory.activeTasks.length === 0
      && memory.workingMemory.pendingApprovals.length === 0
      && memory.workingMemory.recentDeliveries.length === 0
      && memory.longTerm.length === 0
    : false);

  function currentTimezone(): string {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  }

  function requestStatusLabel(status: SuperMomoRequest["status"]): string {
    switch (status) {
      case "queued": return copy.superMomoRequestStatusQueued;
      case "running": return copy.superMomoRequestStatusRunning;
      case "waiting_approval": return copy.superMomoRequestStatusWaitingApproval;
      case "needs_clarification": return copy.superMomoRequestStatusNeedsClarification;
      case "needs_verification": return copy.superMomoRequestStatusNeedsVerification;
      case "completed": return copy.superMomoRequestStatusCompleted;
      case "failed": return copy.superMomoRequestStatusFailed;
      case "cancelled": return copy.superMomoRequestStatusCancelled;
      default: return status;
    }
  }

  function sessionStatusLabel(status: string): string {
    if (status === "idle") return copy.superMomoStatusIdle;
    return requestStatusLabel(status as SuperMomoRequest["status"]);
  }

  function memoryRoleLabel(role: string): string {
    switch (role) {
      case "user": return copy.superMomoMemoryRoleUser;
      case "assistant": return copy.superMomoMemoryRoleAssistant;
      case "notice": return copy.superMomoMemoryRoleNotice;
      case "clarification": return copy.superMomoMemoryRoleClarification;
      default: return role;
    }
  }

  function taskStatusLabel(status: string): string {
    switch (status) {
      case "queued":
      case "running":
      case "waiting_approval":
      case "needs_clarification":
      case "needs_verification":
      case "completed":
      case "failed":
      case "cancelled":
        return requestStatusLabel(status);
      default:
        return status;
    }
  }

  function deliveryStatusLabel(status: string): string {
    switch (status) {
      case "pending": return copy.superMomoDeliveryPending;
      case "sending": return copy.superMomoDeliverySending;
      case "sent": return copy.superMomoDeliverySent;
      case "failed": return copy.superMomoRequestStatusFailed;
      default: return copy.superMomoDeliveryUnknown;
    }
  }

  function conversationLabel(ref: { kind?: string; agentId?: string; projectId?: string; sessionId?: string; conversationId?: string }): string {
    if (ref.kind === "project" && ref.projectId) return config?.projects.find((item) => item.id === ref.projectId)?.name ?? ref.projectId;
    if (ref.agentId) return config?.agents.find((item) => item.id === ref.agentId)?.name ?? ref.agentId;
    return ref.conversationId || ref.sessionId || "";
  }

  function hitKindLabel(hit: SuperMomoSearchHit): string {
    switch (hit.kind) {
      case "task": return copy.superMomoSearchTypeTask;
      case "approval": return copy.superMomoSearchTypeApproval;
      case "artifact": return copy.superMomoSearchTypeArtifact;
      case "request": return copy.superMomoSearchTypeRequest;
      default: return copy.superMomoSearchTypeMessage;
    }
  }

  function typeLabel(value: string): string {
    switch (value) {
      case "message": return copy.superMomoSearchTypeMessage;
      case "task": return copy.superMomoSearchTypeTask;
      case "approval": return copy.superMomoSearchTypeApproval;
      case "artifact": return copy.superMomoSearchTypeArtifact;
      case "request": return copy.superMomoSearchTypeRequest;
      default: return copy.superMomoSearchTypeAll;
    }
  }

  function openHit(hit: SuperMomoSearchHit): void {
    if (!hit.conversationId) return;
    onOpenSession({
      conversationId: hit.conversationId,
      agentId: hit.target?.kind === "agent" ? hit.target.agentId : undefined,
      projectId: hit.target?.kind === "project" ? hit.target.projectId : undefined
    });
  }

  function hasSearchIntent(): boolean {
    return Boolean(searchQuery.trim())
      || searchTime !== "all"
      || searchType !== "all"
      || searchSource !== "main";
  }

  function resetSearch(): void {
    searchGeneration += 1;
    searching = false;
    searchMoreLoading = false;
    searchError = "";
    searchResult = null;
  }

  function scheduleSearch(): void {
    if (searchTimer) clearTimeout(searchTimer);
    // Invalidate any in-flight search immediately so a slower response for the
    // previous query cannot overwrite what the user is typing now.
    searchGeneration += 1;
    searchTimer = setTimeout(() => {
      searchTimer = null;
      if (hasSearchIntent()) void runSearch(true);
      else resetSearch();
    }, 300);
  }

  function updateSearchFilter(): void {
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    if (hasSearchIntent()) void runSearch(true);
    else resetSearch();
  }

  async function runSearch(reset: boolean): Promise<void> {
    if (!available) return;
    if (!reset && (searching || searchMoreLoading)) return;
    const current = ++searchGeneration;
    if (reset) {
      searching = true;
      searchMoreLoading = false;
      searchError = "";
    } else {
      searchMoreLoading = true;
      searchError = "";
    }
    try {
      const queryText = searchQuery.trim();
      const result = await searchSuperMomo(endpoint, {
        ...(queryText ? { query: queryText } : {}),
        ...(searchTime === "all" ? {} : { day: searchTime }),
        timezone: currentTimezone(),
        type: searchType === "all" ? "all" : searchType,
        source: searchSource,
        limit: 30,
        ...(!reset && searchResult?.nextCursor ? { cursor: searchResult.nextCursor } : {})
      });
      if (current !== searchGeneration) return;
      if (reset) searchResult = result;
      else if (searchResult) {
        searchResult = {
          ...result,
          hits: [...searchResult.hits, ...result.hits]
        };
      }
    } catch (cause) {
      if (current === searchGeneration) searchError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (current === searchGeneration) {
        searching = false;
        searchMoreLoading = false;
      }
    }
  }

  async function loadMemory(): Promise<void> {
    if (!available || memoryLoading) return;
    memoryLoading = true;
    memoryError = "";
    try {
      memory = await loadSuperMomoMemory(endpoint);
    } catch (cause) {
      memoryError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      memoryLoading = false;
    }
  }

  async function loadBackups(): Promise<void> {
    if (!available) return;
    const requestEndpoint = endpoint;
    backupsLoading = true;
    backupsError = "";
    try {
      const list = await loadSuperMomoBackups(requestEndpoint);
      if (endpoint !== requestEndpoint) return;
      backups = list;
      if (selectedBackup && !list.some((item) => item.file === selectedBackup)) selectedBackup = "";
    } catch (cause) {
      if (endpoint === requestEndpoint) backupsError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (endpoint === requestEndpoint) backupsLoading = false;
    }
  }

  async function generateProjectProfile(projectId: string, refresh: boolean): Promise<void> {
    if (!available || profileBusyId) return;
    const requestEndpoint = endpoint;
    profileBusyId = projectId;
    delete projectProfileErrors[projectId];
    try {
      const profile = await loadSuperMomoProjectRoutingProfile(requestEndpoint, projectId, refresh);
      if (endpoint !== requestEndpoint) return;
      generatedProfiles[projectId] = profile;
      onRoutingChanged();
    } catch (cause) {
      if (endpoint === requestEndpoint) projectProfileErrors[projectId] = routingProfileError(copy, cause, refresh);
    } finally {
      profileBusyId = "";
    }
  }

  const missingProjectIds = $derived((config?.projects ?? [])
    .filter((project) => !generatedProfiles[project.id] && !project.routingProfile)
    .map((project) => project.id));

  async function generateMissingProjectProfiles(): Promise<void> {
    if (!available || generatingProjects || profileBusyId) return;
    const requestEndpoint = endpoint;
    generatingProjects = true;
    try {
      for (const id of missingProjectIds) {
        if (!available || endpoint !== requestEndpoint) break;
        await generateProjectProfile(id, false);
        if (projectProfileErrors[id]) break;
      }
    } finally {
      generatingProjects = false;
    }
  }

  async function exportData(): Promise<void> {
    if (!available || dataBusy) return;
    dataBusy = true;
    profileError = "";
    localNotice = "";
    confirming = null;
    try {
      const data = await exportSuperMomoScope(endpoint);
      const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const saved = await saveBlobAsFile(file, `momo-${new Date().toISOString().slice(0, 10)}.json`);
      if (saved === "cancelled") return;
      const count = Array.isArray(data.messages) ? data.messages.length : 0;
      localNotice = copy.superMomoExportReady.replace("{count}", String(count));
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      dataBusy = false;
    }
  }

  async function createBackup(): Promise<void> {
    if (!available || dataBusy) return;
    dataBusy = true;
    profileError = "";
    confirming = null;
    try {
      const backup = await backupSuperMomo(endpoint);
      localNotice = copy.superMomoBackupCreated.replace("{file}", backup.file);
      selectedBackup = backup.file;
      await loadBackups();
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      dataBusy = false;
    }
  }

  async function restoreBackup(): Promise<void> {
    const file = selectedBackupFile;
    if (!available || dataBusy || !file) return;
    dataBusy = true;
    profileError = "";
    confirming = null;
    try {
      const restored = await restoreSuperMomo(endpoint, file);
      localNotice = copy.superMomoRestoreDone.replace("{file}", restored.file);
      view.requestDataReset();
      await loadBackups();
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      dataBusy = false;
    }
  }

  async function deleteScope(): Promise<void> {
    if (!available || dataBusy) return;
    dataBusy = true;
    profileError = "";
    confirming = null;
    try {
      await deleteSuperMomoScope(endpoint);
      localNotice = copy.superMomoDeleted;
      view.requestDataReset();
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      dataBusy = false;
    }
  }

  $effect(() => () => {
    if (searchTimer) clearTimeout(searchTimer);
  });

  $effect(() => {
    if (endpoint) {
      generatedProfiles = {};
      projectProfileErrors = {};
      backups = [];
      selectedBackup = "";
    }
  });

  $effect(() => {
    const currentPanel = panel;
    const ready = available;
    const currentEndpoint = endpoint;
    untrack(() => {
      confirming = null;
      localNotice = "";
      profileError = "";
      if (!ready || !currentEndpoint) return;
      if (currentPanel === "memory") void loadMemory();
      if (currentPanel === "data") void loadBackups();
    });
  });

  $effect(() => {
    const seq = view.dataResetSeq;
    if (!seq) return;
    untrack(() => {
      if (panel === "memory") void loadMemory();
      if (panel === "data") void loadBackups();
    });
  });
</script>

{#snippet panelIcon()}
  {#if panel === "status"}
    <Compass size={16} aria-hidden="true" />
  {:else if panel === "search"}
    <Magnifier size={16} aria-hidden="true" />
  {:else if panel === "memory"}
    <BookOpen size={16} aria-hidden="true" />
  {:else if panel === "data"}
    <Database size={16} aria-hidden="true" />
  {:else}
    <Gear size={16} aria-hidden="true" />
  {/if}
{/snippet}

<div class="super-momo-drawer" data-panel={panel}>
  <header class="super-momo-drawer-head">
    <h2>{@render panelIcon()}{panelTitle}</h2>
    <Button variant="icon" title={copy.closePanel} ariaLabel={copy.closePanel} onclick={onClose}>
      <X size={16} aria-hidden="true" />
    </Button>
  </header>

  <div class="super-momo-drawer-body">
    {#if panel === "status"}
      <div class="super-momo-drawer-status">
        <section class="super-momo-rail-section">
          <h3>{copy.superMomoFocus}</h3>
          <p class="super-momo-rail-meta">{stateView?.focus.current ? conversationLabel(stateView.focus.current) : copy.superMomoNoFocus}</p>
        </section>
        <section class="super-momo-rail-section">
          <h3>{copy.superMomoActiveSessions}</h3>
          {#if (stateView?.activeSessions ?? []).length === 0}
            <p class="super-momo-rail-empty">{copy.superMomoNoActiveSessions}</p>
          {:else}
            <ul class="super-momo-session-list">
              {#each stateView!.activeSessions as session ((session.scopeKey ?? "") + conversationLabel(session.conversationRef) + session.lastActivityAt)}
                <li data-status={session.status}>
                  <strong>{session.title ?? conversationLabel(session.conversationRef)}</strong>
                  <span>{sessionStatusLabel(session.status)}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      </div>
    {:else if panel === "search"}
      <form class="super-momo-search-form" onsubmit={(event) => {
        event.preventDefault();
        if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
        if (hasSearchIntent()) void runSearch(true);
        else resetSearch();
      }}>
        <div class="super-momo-search-field">
          <Magnifier size={16} aria-hidden="true" />
          <input
            bind:this={searchInput}
            value={searchQuery}
            placeholder={copy.superMomoSearchPlaceholder}
            aria-label={copy.superMomoSearchPlaceholder}
            oninput={(event) => {
              searchQuery = (event.currentTarget as HTMLInputElement).value;
              scheduleSearch();
            }}
          />
          {#if searching}<span class="super-momo-search-progress" role="status">{copy.superMomoSearching}</span>{/if}
        </div>
        <details class="super-momo-search-filters">
          <summary>{copy.superMomoSearchFilters}{#if searchFilterSummary} · {searchFilterSummary}{/if}</summary>
          <div class="super-momo-search-filter-grid">
            <SelectControl
              value={searchTime}
              ariaLabel={copy.superMomoSearchTimeAll}
              options={[
                { value: "all", label: copy.superMomoSearchTimeAll },
                { value: "today", label: copy.superMomoSearchTimeToday },
                { value: "yesterday", label: copy.superMomoSearchTimeYesterday }
              ]}
              onChange={(value) => { searchTime = value as typeof searchTime; updateSearchFilter(); }}
            />
            <SelectControl
              value={searchType}
              ariaLabel={copy.superMomoSearchTypeAll}
              options={[
                { value: "all", label: copy.superMomoSearchTypeAll },
                { value: "message", label: copy.superMomoSearchTypeMessage },
                { value: "task", label: copy.superMomoSearchTypeTask },
                { value: "approval", label: copy.superMomoSearchTypeApproval },
                { value: "artifact", label: copy.superMomoSearchTypeArtifact },
                { value: "request", label: copy.superMomoSearchTypeRequest }
              ]}
              onChange={(value) => { searchType = value as typeof searchType; updateSearchFilter(); }}
            />
            <SelectControl
              value={searchSource}
              ariaLabel={copy.superMomoSearchScopeMain}
              options={[
                { value: "main", label: copy.superMomoSearchScopeMain },
                { value: "ordinary", label: copy.superMomoSearchScopeOrdinary },
                { value: "all", label: copy.superMomoSearchScopeAll }
              ]}
              onChange={(value) => { searchSource = value as typeof searchSource; updateSearchFilter(); }}
            />
          </div>
        </details>
      </form>
      {#if searchError}
        <div class="super-momo-options">
          <p class="super-momo-error-text" role="alert">{searchError}</p>
          <Button size="compact" disabled={searching} onclick={() => void runSearch(true)}>{copy.superMomoRetry}</Button>
        </div>
      {/if}
      <div class="super-momo-search-results">
        {#if searchResult?.summary}
          <section class="super-momo-search-summary" data-unknown={searchResult.summary.unknown ? "true" : "false"}>
            <p>{searchResult.summary.text}</p>
            {#if searchResult.summary.unknown}<span>{copy.superMomoSearchSummaryUnknown}</span>{/if}
          </section>
        {/if}
        {#if searchResult && searchResult.hits.length === 0}
          <div class="super-momo-panel-state" role="status">
            <Magnifier size={20} aria-hidden="true" />
            <p>{copy.superMomoSearchNoResults}</p>
          </div>
        {:else if searchResult}
          <ul class="super-momo-hit-list">
            {#each searchResult.hits as hit (hit.id)}
              <li class="super-momo-hit">
                <header>
                  <span class="super-momo-hit-kind">{hitKindLabel(hit)}</span>
                  {#if hit.title}<strong>{hit.title}</strong>{/if}
                  <time datetime={hit.createdAt}>{formatTime(hit.createdAt)}</time>
                </header>
                <p>{hit.snippet}</p>
                {#if hit.conversationId}
                  <div class="super-momo-hit-actions">
                    <Button variant="text" size="compact" onclick={() => openHit(hit)}>{copy.superMomoOpenSession}</Button>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
          {#if searchResult.hasMore}
            <div class="super-momo-more">
              <Button size="compact" disabled={searchMoreLoading} onclick={() => void runSearch(false)}>{searchMoreLoading ? copy.loading : copy.superMomoSearchMore}</Button>
            </div>
          {/if}
        {:else if !searching}
          <div class="super-momo-panel-state" role="status">
            <Magnifier size={20} aria-hidden="true" />
            <p>{copy.superMomoSearchPlaceholder}</p>
          </div>
        {/if}
      </div>
    {:else if panel === "memory"}
      {#if memoryError}<p class="super-momo-error-text" role="alert">{memoryError}</p>{/if}
      {#if memoryLoading && !memory}
        <div class="super-momo-panel-state" role="status"><p>{copy.loading}</p></div>
      {:else if memoryEmpty}
        <div class="super-momo-panel-state" role="status"><p>{copy.superMomoMemoryEmpty}</p></div>
      {:else if memory}
        <div class="super-momo-memory-grid">
          {#if memory.shortTerm.length > 0}
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryShortTerm}</h3>
              <ul>{#each memory.shortTerm as message (message.id)}<li data-role={message.role}><span>{memoryRoleLabel(message.role)}</span><p>{message.content}</p></li>{/each}</ul>
            </section>
          {/if}
          {#if memory.workingMemory.activeTasks.length > 0}
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryActiveTasks}</h3>
              <ul>{#each memory.workingMemory.activeTasks as task (task.id)}<li><strong>{task.title}</strong><span>{taskStatusLabel(task.status)}</span></li>{/each}</ul>
            </section>
          {/if}
          {#if memory.workingMemory.projects.length > 0}
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryProjects}</h3>
              <ul>{#each memory.workingMemory.projects as project (project.id)}<li><strong>{project.name || project.id}</strong></li>{/each}</ul>
            </section>
          {/if}
          {#if memory.workingMemory.topics.length > 0}
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryTopics}</h3>
              <ul>{#each memory.workingMemory.topics as topic (topic.id)}<li><strong>{topic.title}</strong>{#if topic.summary}<p>{topic.summary}</p>{/if}</li>{/each}</ul>
            </section>
          {/if}
          {#if memory.workingMemory.pendingApprovals.length > 0}
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryPendingApprovals}</h3>
              <ul>{#each memory.workingMemory.pendingApprovals as approval (approval.requestId)}<li><strong>{approval.summary ?? approval.requestIdLabel ?? copy.superMomoApprovalTitle}</strong></li>{/each}</ul>
            </section>
          {/if}
          {#if memory.workingMemory.recentDeliveries.length > 0}
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryDeliveries}</h3>
              <ul>{#each memory.workingMemory.recentDeliveries as delivery (delivery.id)}<li data-status={delivery.status}><strong>{deliveryStatusLabel(delivery.status)}</strong><p>{delivery.content}</p>{#if delivery.error}<span class="super-momo-error-text">{copy.superMomoDeliveryFailed}: {delivery.error}</span>{/if}</li>{/each}</ul>
            </section>
          {/if}
          {#if memory.longTerm.length > 0}
            <section class="super-momo-memory-section super-momo-memory-longterm">
              <h3>{copy.superMomoMemoryLongTerm}</h3>
              <ul>{#each memory.longTerm as item (item.id)}<li><strong>{item.content}</strong></li>{/each}</ul>
            </section>
          {/if}
        </div>
      {/if}
    {:else if panel === "data"}
      <section class="super-momo-data-group">
        <div class="super-momo-options">
          <h3 class="super-momo-panel-title">{copy.superMomoProfilesTitle}</h3>
          {#if missingProjectIds.length > 0}
            <Button size="compact" disabled={!available || generatingProjects || Boolean(profileBusyId)}
              onclick={() => void generateMissingProjectProfiles()}>{copy.superMomoGenerateProjectProfiles}</Button>
          {/if}
        </div>
        <div class="super-momo-profile-list">
          {#each config?.projects ?? [] as project (project.id)}
            {@const profile = generatedProfiles[project.id] ?? project.routingProfile}
            <section class="super-momo-profile-card" aria-busy={profileBusyId === project.id}>
              <header><strong>{project.name}</strong></header>
              {#if profile}
                <p>{profile.description}</p>
                <dl class="super-momo-project-conditions">
                  <div><dt>{copy.superMomoRoutingUseWhen}</dt><dd>{profile.useWhen}</dd></div>
                  <div><dt>{copy.superMomoRoutingAvoidWhen}</dt><dd>{profile.avoidWhen}</dd></div>
                </dl>
              {:else if project.description}
                <p>{project.description}</p>
              {/if}
              {#if projectProfileErrors[project.id]}
                <p class="super-momo-error-text" role="alert">{projectProfileErrors[project.id]}</p>
              {/if}
              <div class="super-momo-options">
                <Button size="compact" disabled={!available || Boolean(profileBusyId) || generatingProjects}
                  ariaLabel={(profile ? copy.superMomoRoutingRefreshProfile : copy.superMomoRoutingGenerate) + " · " + project.name}
                  onclick={() => void generateProjectProfile(project.id, Boolean(profile))}>
                  {profileBusyId === project.id ? copy.superMomoRoutingGenerating : profile ? copy.superMomoRoutingRefreshProfile : copy.superMomoRoutingGenerate}
                </Button>
              </div>
            </section>
          {/each}
        </div>
      </section>
      <section class="super-momo-data-group">
        <h3 class="super-momo-panel-title">{copy.superMomoDataTitle}</h3>
        <div class="super-momo-data-actions">
          <Button size="compact" disabled={dataBusy} onclick={() => void exportData()}>{copy.superMomoExport}</Button>
          <Button size="compact" disabled={dataBusy} onclick={() => void createBackup()}>{copy.superMomoBackup}</Button>
        </div>
        {#if localNotice}<p class="super-momo-notice" role="status">{localNotice}</p>{/if}
        {#if profileError}<p class="super-momo-error-text" role="alert">{profileError}</p>{/if}
        <section class="super-momo-restore" aria-label={copy.superMomoRestore}>
          <h4>{copy.superMomoRestore}</h4>
          {#if backupsLoading && backups.length === 0}
            <p class="super-momo-rail-empty" role="status">{copy.loading}</p>
          {:else if backupsError}
            <p class="super-momo-error-text" role="alert">{backupsError}</p>
          {:else if backups.length === 0}
            <p class="super-momo-rail-empty">{copy.superMomoNoBackups}</p>
          {:else}
            <SelectControl
              value={selectedBackupFile}
              ariaLabel={copy.superMomoRestoreSelect}
              options={backups.map((item) => ({ value: item.file, label: `${item.file} · ${formatTime(item.createdAt)}` }))}
              onChange={(value) => { selectedBackup = value; confirming = null; }}
            />
            {#if confirming === "restore"}
              <p class="super-momo-confirm-hint">{copy.superMomoRestoreOverwriteHint}</p>
              <div class="super-momo-options">
                <Button variant="primary" size="compact" disabled={dataBusy} onclick={() => void restoreBackup()}>{copy.superMomoConfirmRestore}</Button>
                <Button variant="secondary" size="compact" disabled={dataBusy} onclick={() => (confirming = null)}>{copy.cancel}</Button>
              </div>
            {:else}
              <div class="super-momo-options">
                <Button size="compact" disabled={dataBusy} onclick={() => (confirming = "restore")}>{copy.superMomoRestore}</Button>
              </div>
            {/if}
          {/if}
        </section>
        <section class="super-momo-danger-zone" aria-label={copy.superMomoDeleteScope}>
          {#if confirming === "delete"}
            <p class="super-momo-confirm-hint">{copy.superMomoDeleteScopeConfirm}</p>
            <div class="super-momo-options">
              <Button variant="primary" size="compact" danger disabled={dataBusy} onclick={() => void deleteScope()}>{copy.superMomoConfirmDelete}</Button>
              <Button variant="secondary" size="compact" disabled={dataBusy} onclick={() => (confirming = null)}>{copy.cancel}</Button>
            </div>
          {:else}
            <Button variant="text" size="compact" danger disabled={dataBusy} onclick={() => (confirming = "delete")}>{copy.superMomoDeleteScope}</Button>
          {/if}
        </section>
      </section>
    {:else if panel === "settings"}
      <div class="super-momo-settings-shell">
        <SettingsTabs
          tabs={settingsTabs}
          active={settingsTab}
          ariaLabel={copy.superMomoSettingsTab}
          idPrefix="momo-settings"
          onSelect={(id) => (settingsTab = id)}
        >
          {#snippet children(tab)}
            {#if tab === "routing"}
              {#key endpoint}
                <SuperMomoRoutingSettings
                  bind:this={routingSettings}
                  {endpoint}
                  {copy}
                  active={true}
                  ready={available}
                  bind:draft={view.routingDraft}
                  onRoutingChanged={() => { void routingSettings?.load(); onRoutingChanged(); }}
                />
              {/key}
            {:else}
              <AttentionDigestSettings {copy} />
            {/if}
          {/snippet}
        </SettingsTabs>
      </div>
    {/if}
  </div>
</div>

<style>
  .super-momo-profile-card p,
  .super-momo-project-conditions,
  .super-momo-project-conditions dd { margin: 0; overflow-wrap: anywhere; }
  .super-momo-project-conditions { display: grid; gap: 8px; }
  .super-momo-project-conditions dt { font-weight: 600; }
  .super-momo-project-conditions dd { color: var(--label-secondary); }
</style>
