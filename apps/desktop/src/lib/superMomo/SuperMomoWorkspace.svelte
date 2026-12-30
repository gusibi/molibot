<script lang="ts">
  import { tick } from "svelte";
  import type { Translation } from "../i18n";
  import type {
    SuperMomoConfigView,
    SuperMomoMemoryContext,
    SuperMomoProjectProfile,
    SuperMomoRequest,
    SuperMomoRequestGroup,
    SuperMomoSearchHit,
    SuperMomoSearchResult,
    SuperMomoStateView,
    SuperMomoTarget
  } from "@molibot/shared/superMomo";
  import Compass from "reicon-svelte/icons/Compass";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import Refresh from "reicon-svelte/icons/Refresh";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import ChatHeader from "../chat/ChatHeader.svelte";
  import ChatInputArea from "../chat/ChatInputArea.svelte";
  import { inferAttachmentKind } from "../chat/composerAttachments";
  import { shouldSubmitComposer } from "../chat/composerInput";
  import Button from "../components/ui/Button.svelte";
  import SegmentedControl from "../components/ui/SegmentedControl.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import {
    backupSuperMomo,
    deleteSuperMomoProjectProfile,
    deleteSuperMomoScope,
    decideSuperMomoApproval,
    exportSuperMomoScope,
    loadSuperMomoEvents,
    loadSuperMomoHistory,
    loadSuperMomoMemory,
    loadSuperMomoProfiles,
    loadSuperMomoState,
    restoreSuperMomo,
    saveSuperMomoProjectProfile,
    searchSuperMomo,
    stopSuperMomo,
    submitSuperMomo
  } from "../api";

  let {
    copy,
    endpoint,
    serviceReady,
    formatTime = (iso: string) => iso,
    onOpenSession = () => {}
  }: {
    copy: Translation;
    endpoint: string;
    serviceReady: boolean;
    formatTime?: (iso: string) => string;
    onOpenSession?: (input: { conversationId: string; agentId?: string; projectId?: string }) => void;
  } = $props();

  type SuperMomoTab = "dialog" | "search" | "memory" | "data";

  let tab = $state<SuperMomoTab>("dialog");
  let stateView = $state<SuperMomoStateView | null>(null);
  let configView = $state<SuperMomoConfigView | null>(null);
  let historyGroups = $state<SuperMomoRequestGroup[]>([]);
  let historyCursor = $state<string | undefined>(undefined);
  let historyHasMore = $state(false);
  let loading = $state(true);
  let refreshing = $state(false);
  let loadingMore = $state(false);
  let error = $state("");
  let notice = $state("");
  let actionError = $state("");
  let composerText = $state("");
  let chatInputArea = $state<ChatInputArea | null>(null);
  let newSession = $state(false);
  let sending = $state(false);
  let stoppingId = $state("");
  let clarificationBusyId = $state("");
  let approvalBusyId = $state("");
  let lastSeq = $state(0);

  let searchQuery = $state("");
  let searchTime = $state<"all" | "today" | "yesterday">("all");
  let searchType = $state<"all" | "message" | "task" | "approval" | "artifact" | "request">("all");
  let searchSource = $state<"main" | "ordinary" | "all">("main");
  let searchResult = $state<SuperMomoSearchResult | null>(null);
  let searching = $state(false);
  let searchError = $state("");
  let searchMoreLoading = $state(false);

  let memory = $state<SuperMomoMemoryContext | null>(null);
  let memoryLoading = $state(false);
  let memoryError = $state("");

  let profiles = $state<SuperMomoProjectProfile[]>([]);
  let profileDrafts = $state<Record<string, { description: string; aliases: string }>>({});
  let profileBusyId = $state("");
  let profileError = $state("");
  let restoreFile = $state("");
  let dataBusy = $state(false);
  let exportCount = $state<number | null>(null);
  let localNotice = $state("");

  let generation = 0;
  let localTimer: ReturnType<typeof setTimeout> | null = null;

  const available = $derived(Boolean(endpoint) && serviceReady);
  const tabs = $derived<Array<{ value: SuperMomoTab; label: string }>>([
    { value: "dialog", label: copy.superMomoDialogTab },
    { value: "search", label: copy.superMomoSearchTab },
    { value: "memory", label: copy.superMomoMemoryTab },
    { value: "data", label: copy.superMomoDataTab }
  ]);
  const pendingClarifications = $derived(stateView?.clarifications.filter((item) => item.status === "pending") ?? []);
  const activeRequests = $derived(
    (stateView?.requests ?? []).filter((item) => ["queued", "running", "waiting_approval", "needs_verification", "needs_clarification"].includes(item.status))
  );

  function flash(message: string): void {
    notice = message;
    if (localTimer) clearTimeout(localTimer);
    localTimer = setTimeout(() => {
      if (notice === message) notice = "";
    }, 5000);
  }

  function newClientMessageId(prefix: string): string {
    const random = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return `desktop:${prefix}:${random}`;
  }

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
      case "completed": return copy.superMomoRequestStatusCompleted;
      case "failed": return copy.superMomoRequestStatusFailed;
      case "cancelled": return copy.superMomoRequestStatusCancelled;
      case "needs_verification": return copy.superMomoRequestStatusNeedsVerification;
      default: return status;
    }
  }

  function actionLabel(action: SuperMomoRequest["action"]): string {
    switch (action) {
      case "start": return copy.superMomoActionStart;
      case "independent": return copy.superMomoActionIndependent;
      case "steer": return copy.superMomoActionSteer;
      case "supplement": return copy.superMomoActionSupplement;
      case "query": return copy.superMomoActionQuery;
      case "correct": return copy.superMomoActionCorrect;
      case "new_session": return copy.superMomoActionNewSession;
      case "clarify": return copy.superMomoActionClarify;
      case "reject": return copy.superMomoActionReject;
      default: return action;
    }
  }

  function routeLabel(route: SuperMomoRequest["routeKind"]): string {
    switch (route) {
      case "agent": return copy.superMomoRouteAgent;
      case "project": return copy.superMomoRouteProject;
      case "default_agent": return copy.superMomoRouteDefaultAgent;
      case "clarify": return copy.superMomoRouteClarify;
      case "reject": return copy.superMomoRouteReject;
      default: return route;
    }
  }

  function agentName(agentId?: string): string {
    if (!agentId) return "";
    return configView?.agents.find((agent) => agent.id === agentId)?.name ?? agentId;
  }

  function projectName(projectId?: string): string {
    if (!projectId) return "";
    return configView?.projects.find((project) => project.id === projectId)?.name ?? projectId;
  }

  function targetName(target?: SuperMomoTarget): string {
    if (!target) return "";
    return target.kind === "project" ? projectName(target.projectId) : agentName(target.agentId);
  }

  function targetLabel(target?: SuperMomoTarget): string {
    if (!target) return "";
    const kind = target.kind === "project" ? copy.superMomoRouteProject : copy.superMomoRouteAgent;
    return `${kind} · ${targetName(target)}`;
  }

  function requestRouteLabel(request: SuperMomoRequest): string {
    const target = request.target
      ?? (request.projectId
        ? { kind: "project" as const, projectId: request.projectId }
        : request.agentId
          ? { kind: "agent" as const, agentId: request.agentId }
          : undefined);
    const kind = routeLabel(request.routeKind);
    const name = targetName(target);
    return name ? `${kind} · ${name}` : kind;
  }

  function isActive(status: SuperMomoRequest["status"]): boolean {
    return status === "queued" || status === "running" || status === "waiting_approval";
  }

  function conversationLabel(ref: { kind?: string; agentId?: string; projectId?: string; sessionId?: string; conversationId?: string }): string {
    if (ref.kind === "project") return `${copy.superMomoRouteProject} · ${projectName(ref.projectId) || ref.sessionId || ""}`;
    return `${copy.superMomoRouteAgent} · ${agentName(ref.agentId) || ref.sessionId || ""}`;
  }

  function currentFocusId(): string {
    const focus = stateView?.focus.current;
    if (!focus) return "";
    return focus.conversationId ?? focus.sessionId ?? "";
  }

  async function loadStateAndHistory(silent: boolean): Promise<void> {
    if (!available) return;
    const current = ++generation;
    if (!silent) refreshing = true;
    try {
      const [snapshot, page] = await Promise.all([
        loadSuperMomoState(endpoint),
        loadSuperMomoHistory(endpoint, { limit: 50 })
      ]);
      if (current !== generation) return;
      stateView = snapshot.state;
      configView = snapshot.config;
      historyGroups = page.items;
      historyCursor = page.nextCursor;
      historyHasMore = page.hasMore;
      if (!silent || error) error = "";
      syncProfileDrafts(snapshot.config);
    } catch (cause) {
      if (current !== generation) return;
      if (!silent) error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (current === generation) {
        loading = false;
        refreshing = false;
      }
    }
  }

  function syncProfileDrafts(config: SuperMomoConfigView): void {
    const next: Record<string, { description: string; aliases: string }> = {};
    for (const project of config.projects) {
      const existing = profileDrafts[project.id];
      next[project.id] = existing ?? { description: project.description ?? "", aliases: (project.aliases ?? []).join(", ") };
    }
    profileDrafts = next;
  }

  async function loadMoreHistory(): Promise<void> {
    if (!available || !historyHasMore || loadingMore) return;
    loadingMore = true;
    try {
      const page = await loadSuperMomoHistory(endpoint, { cursor: historyCursor, limit: 50 });
      historyGroups = [...historyGroups, ...page.items];
      historyCursor = page.nextCursor;
      historyHasMore = page.hasMore;
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loadingMore = false;
    }
  }

  async function submitComposer(): Promise<void> {
    const text = composerText.trim();
    if (!available || !text || sending) return;
    sending = true;
    actionError = "";
    try {
      const result = await submitSuperMomo(endpoint, {
        sourceMessageId: newClientMessageId("msg"),
        text,
        timezone: currentTimezone(),
        ...(newSession ? { explicitSession: "new" } : {})
      });
      if (!result.ok) {
        actionError = result.notice ?? result.error ?? copy.superMomoActionFailed;
      } else {
        composerText = "";
        if (result.notice) flash(result.notice);
      }
      await loadStateAndHistory(true);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      sending = false;
    }
  }

  function beginCorrection(request: SuperMomoRequest): void {
    composerText = `纠正：${request.text.slice(0, 120)}`;
    void tick().then(() => chatInputArea?.focusInput());
  }

  async function retryRequest(request: SuperMomoRequest): Promise<void> {
    if (!available || sending || request.status === "needs_verification") return;
    sending = true;
    actionError = "";
    try {
      const result = await submitSuperMomo(endpoint, {
        sourceMessageId: newClientMessageId("retry"),
        text: request.text,
        timezone: currentTimezone(),
        ...(request.target ? { explicitTarget: request.target } : {}),
        ...(request.conversationId ? { explicitConversationId: request.conversationId } : {})
      });
      if (!result.ok) actionError = result.notice ?? result.error ?? copy.superMomoActionFailed;
      else if (result.notice) flash(result.notice);
      await loadStateAndHistory(true);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      sending = false;
    }
  }

  function openRequestSession(request: SuperMomoRequest): void {
    if (!request.conversationId) return;
    onOpenSession({
      conversationId: request.conversationId,
      agentId: request.agentId,
      projectId: request.projectId
    });
  }

  async function stopRequest(requestId: string): Promise<void> {
    if (!available || stoppingId) return;
    stoppingId = requestId;
    actionError = "";
    try {
      const result = await stopSuperMomo(endpoint, requestId);
      if (!result.ok && result.notice) actionError = result.notice;
      else if (result.notice) flash(result.notice);
      await loadStateAndHistory(true);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      stoppingId = "";
    }
  }

  async function decideApproval(requestId: string, decision: "approve" | "reject"): Promise<void> {
    if (!available || approvalBusyId) return;
    approvalBusyId = requestId;
    actionError = "";
    try {
      const result = await decideSuperMomoApproval(endpoint, { requestId, decision });
      if (!result.ok && result.notice) actionError = result.notice;
      else if (result.notice) flash(result.notice);
      await loadStateAndHistory(true);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      approvalBusyId = "";
    }
  }

  async function chooseClarification(clarificationId: string, optionId: string): Promise<void> {
    if (!available || clarificationBusyId) return;
    clarificationBusyId = clarificationId;
    actionError = "";
    try {
      const result = await submitSuperMomo(endpoint, {
        sourceMessageId: newClientMessageId("clarify"),
        text: "",
        timezone: currentTimezone(),
        clarificationId,
        clarificationOptionId: optionId
      });
      if (!result.ok) {
        actionError = result.notice ?? copy.superMomoClarifyExpired;
      } else if (result.notice) {
        flash(result.notice);
      }
      await loadStateAndHistory(true);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      clarificationBusyId = "";
    }
  }

  async function runSearch(reset: boolean): Promise<void> {
    if (!available || searching || searchMoreLoading) return;
    if (reset) {
      searching = true;
      searchError = "";
      searchResult = null;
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
      if (reset) searchResult = result;
      else if (searchResult) {
        searchResult = {
          ...result,
          hits: [...searchResult.hits, ...result.hits]
        };
      }
    } catch (cause) {
      searchError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      searching = false;
      searchMoreLoading = false;
    }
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

  async function loadProfiles(): Promise<void> {
    if (!available) return;
    try {
      profiles = await loadSuperMomoProfiles(endpoint);
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  async function saveProfile(projectId: string): Promise<void> {
    if (!available || profileBusyId) return;
    profileBusyId = projectId;
    profileError = "";
    try {
      const draft = profileDrafts[projectId] ?? { description: "", aliases: "" };
      await saveSuperMomoProjectProfile(endpoint, {
        projectId,
        description: draft.description.trim(),
        aliases: draft.aliases.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
      });
      localNotice = copy.superMomoProfileSaved;
      await Promise.all([loadProfiles(), loadStateAndHistory(true)]);
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      profileBusyId = "";
    }
  }

  async function removeProfile(projectId: string): Promise<void> {
    if (!available || profileBusyId) return;
    profileBusyId = projectId;
    profileError = "";
    try {
      await deleteSuperMomoProjectProfile(endpoint, projectId);
      await Promise.all([loadProfiles(), loadStateAndHistory(true)]);
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      profileBusyId = "";
    }
  }

  async function exportData(): Promise<void> {
    if (!available || dataBusy) return;
    dataBusy = true;
    profileError = "";
    try {
      const data = await exportSuperMomoScope(endpoint);
      const count = Array.isArray(data.messages) ? data.messages.length : 0;
      exportCount = count;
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
    try {
      const backup = await backupSuperMomo(endpoint);
      localNotice = copy.superMomoBackupCreated.replace("{file}", backup.file);
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      dataBusy = false;
    }
  }

  async function restoreBackup(): Promise<void> {
    if (!available || dataBusy || !restoreFile.trim()) return;
    dataBusy = true;
    profileError = "";
    try {
      const restored = await restoreSuperMomo(endpoint, restoreFile.trim());
      localNotice = copy.superMomoRestoreDone.replace("{file}", restored.file);
      restoreFile = "";
      await loadStateAndHistory(true);
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      dataBusy = false;
    }
  }

  async function deleteScope(): Promise<void> {
    if (!available || dataBusy || !window.confirm(copy.superMomoDeleteScopeConfirm)) return;
    dataBusy = true;
    profileError = "";
    try {
      await deleteSuperMomoScope(endpoint);
      localNotice = copy.superMomoDeleted;
      await loadStateAndHistory(true);
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      dataBusy = false;
    }
  }

  $effect(() => {
    const targetEndpoint = endpoint;
    const ready = serviceReady;
    if (!targetEndpoint || !ready) {
      loading = false;
      return;
    }
    loading = true;
    error = "";
    actionError = "";
    notice = "";
    void loadStateAndHistory(false);
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadStateAndHistory(true);
    }, 1800);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadStateAndHistory(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      generation += 1;
    };
  });

  $effect(() => {
    if (tab === "memory") void loadMemory();
    if (tab === "data") void loadProfiles();
  });

  $effect(() => () => {
    if (localTimer) clearTimeout(localTimer);
  });

  async function refreshEvents(): Promise<void> {
    if (!available) return;
    try {
      const events = await loadSuperMomoEvents(endpoint, lastSeq, undefined);
      const maxSeq = events.reduce((max, event) => Math.max(max, event.seq), lastSeq);
      if (maxSeq !== lastSeq) lastSeq = maxSeq;
    } catch {
      // Event cursor is advisory; polling state remains the source of truth.
    }
  }
</script>

{#snippet headerActions()}
  <div class="workspace-header-tools">
    <Button variant="icon" title={copy.superMomoRefresh} disabled={loading || refreshing} onclick={() => { void loadStateAndHistory(true); void refreshEvents(); }}>
      <Refresh size={16} aria-hidden="true" />
    </Button>
  </div>
{/snippet}

<ChatHeader title={copy.superMomoNav} actions={headerActions} />

<div class="super-momo-shell">
  <header class="super-momo-intro">
    <p>{copy.superMomoSubtitle}</p>
    <SegmentedControl
      options={tabs}
      value={tab}
      onChange={(next) => (tab = next)}
      ariaLabel={copy.superMomoNav}
      role="tablist"
    />
  </header>

  {#if notice}<div class="super-momo-notice" role="status">{notice}</div>{/if}

  {#if tab === "dialog"}
    <div class="super-momo-dialog">
      <div class="super-momo-main">
        <div class="super-momo-stream" aria-live="polite">
          {#if loading && historyGroups.length === 0}
            <div class="super-momo-state" role="status">
              <p class="super-momo-state-copy">{copy.loading}</p>
            </div>
          {:else if error && historyGroups.length === 0}
            <div class="super-momo-state super-momo-state-error" role="alert">
              <TriangleWarning size={28} aria-hidden="true" />
              <h2>{copy.superMomoLoadFailed}</h2>
              <p class="super-momo-state-copy">{error}</p>
              <Button size="compact" onclick={() => void loadStateAndHistory(false)}>{copy.superMomoRetry}</Button>
            </div>
          {:else if historyGroups.length === 0}
            <div class="super-momo-welcome" role="status">
              <span class="super-momo-welcome-mark" aria-hidden="true"><Compass size={30} /></span>
              <h2>{copy.superMomoEmptyTitle}</h2>
              <p>{copy.superMomoEmptyHint}</p>
            </div>
          {:else}
            <div class="super-momo-feed">
              {#each [...historyGroups].reverse() as group (group.request.id)}
                <article class="super-momo-entry" data-status={group.request.status} aria-label={group.request.text}>
                  <header class="super-momo-entry-head">
                    <div class="super-momo-entry-meta">
                      <span class="super-momo-status" data-status={group.request.status}><i aria-hidden="true"></i>{requestStatusLabel(group.request.status)}</span>
                      <span class="super-momo-entry-route">{requestRouteLabel(group.request)}</span>
                      <span class="super-momo-entry-action">{actionLabel(group.request.action)}</span>
                      <time datetime={group.request.createdAt}>{formatTime(group.request.createdAt)}</time>
                    </div>
                    <div class="super-momo-entry-actions">
                      {#if group.request.conversationId}
                        <Button variant="text" size="compact" onclick={() => openRequestSession(group.request)}>{copy.superMomoOpenSession}</Button>
                      {/if}
                      {#if group.request.status === "completed" || group.request.status === "failed"}
                        <Button variant="text" size="compact" onclick={() => beginCorrection(group.request)}>{copy.superMomoCorrect}</Button>
                      {/if}
                      {#if group.request.status === "failed" || group.request.status === "cancelled"}
                        <Button variant="text" size="compact" disabled={sending} onclick={() => void retryRequest(group.request)}>{copy.superMomoRetryRequest}</Button>
                      {/if}
                      {#if isActive(group.request.status)}
                        <Button variant="text" size="compact" disabled={stoppingId === group.request.id} onclick={() => void stopRequest(group.request.id)}>
                          {stoppingId === group.request.id ? copy.superMomoStopping : copy.superMomoStop}
                        </Button>
                      {/if}
                    </div>
                  </header>
                  <div class="super-momo-entry-body">
                    <p class="super-momo-request-text">{group.request.text}</p>
                    {#if group.request.waitingReason}<p class="super-momo-reason">{group.request.waitingReason}</p>{/if}
                    {#if group.request.error}<p class="super-momo-error-text" role="alert">{group.request.error}</p>{/if}
                    {#if group.request.status === "needs_verification"}
                      <p class="super-momo-unknown-note">{copy.superMomoUnknownNotice}</p>
                    {/if}
                    {#if group.request.streamingText}
                      <pre class="super-momo-streaming">{group.request.streamingText}</pre>
                    {/if}
                    {#each group.supplements as supplement (supplement.id)}
                      <p class="super-momo-supplement"><strong>{actionLabel(supplement.action)}</strong><span>{supplement.text}</span></p>
                    {/each}
                    {#each group.messages as message (message.id)}
                      {#if message.role === "assistant" || message.role === "notice" || message.role === "clarification"}
                        <div class="super-momo-message" data-role={message.role}>
                          <p>{message.content}</p>
                          {#if message.incomplete}<span class="super-momo-incomplete">{requestStatusLabel("needs_verification")}</span>{/if}
                        </div>
                      {/if}
                    {/each}
                    {#if group.clarification && group.clarification.status === "pending"}
                      <section class="super-momo-prompt" aria-label={copy.superMomoClarifyTitle}>
                        <strong>{copy.superMomoClarifyTitle}</strong>
                        <p>{group.clarification.prompt}</p>
                        <div class="super-momo-options">
                          {#each group.clarification.options as option (option.id)}
                            <Button
                              variant={option.id === "cancel" ? "text" : "secondary"}
                              size="compact"
                              disabled={clarificationBusyId === group.clarification.id}
                              onclick={() => void chooseClarification(group.clarification!.id, option.id)}
                            >
                              {option.label}
                            </Button>
                          {/each}
                        </div>
                      </section>
                    {/if}
                    {#if group.pendingApproval}
                      <section class="super-momo-prompt" aria-label={copy.superMomoApprovalTitle}>
                        <strong>{copy.superMomoApprovalTitle}</strong>
                        {#if group.pendingApproval.summary}<p>{group.pendingApproval.summary}</p>{/if}
                        <div class="super-momo-options">
                          <Button variant="primary" size="compact" disabled={approvalBusyId === group.request.id || !group.pendingApproval.decisionStillValid} onclick={() => void decideApproval(group.request.id, "approve")}>{copy.superMomoApprove}</Button>
                          <Button variant="secondary" size="compact" disabled={approvalBusyId === group.request.id} onclick={() => void decideApproval(group.request.id, "reject")}>{copy.superMomoReject}</Button>
                        </div>
                      </section>
                    {/if}
                  </div>
                </article>
              {/each}
              {#if historyHasMore}
                <div class="super-momo-more">
                  <Button size="compact" disabled={loadingMore} onclick={() => void loadMoreHistory()}>{loadingMore ? copy.loading : copy.superMomoSearchMore}</Button>
                </div>
              {/if}
            </div>
          {/if}
        </div>
        <ChatInputArea
          bind:this={chatInputArea}
          bind:value={composerText}
          {copy}
          placeholder={copy.superMomoComposerPlaceholder}
          disabled={!available || sending}
          canSend={available && !sending && Boolean(composerText.trim())}
          modelReady={true}
          showModelMenu={false}
          showFileTool={false}
          showRecordingTool={false}
          fileToolDisabled={true}
          recordingToolDisabled={true}
          error={actionError}
          editorKey="super-momo"
          onSend={() => void submitComposer()}
          onStop={() => {}}
          onKeydown={(event) => {
            if (shouldSubmitComposer(event)) {
              event.preventDefault();
              void submitComposer();
            }
          }}
          onAddFiles={() => {}}
          onToggleRecording={() => {}}
          onFinishRecording={() => {}}
          onRemoveQueued={() => {}}
          onRemoveFile={() => {}}
          onDismissError={() => (actionError = "")}
          onDismissRecordingError={() => {}}
          onOpenSettings={() => {}}
          onChangeModel={() => {}}
          onChangeThinking={() => {}}
          inferAttachmentKind={inferAttachmentKind}
        >
          <svelte:fragment slot="mention">
            <span class="super-momo-route-mode">{copy.superMomoTargetAuto}</span>
            <label class="super-momo-new-session">
              <input
                type="checkbox"
                checked={newSession}
                onchange={(event) => (newSession = (event.currentTarget as HTMLInputElement).checked)}
              />
              <span>{copy.superMomoNewSession}</span>
            </label>
          </svelte:fragment>
        </ChatInputArea>
      </div>

      <aside class="super-momo-rail" aria-label={copy.superMomoActiveSessions}>
        <section class="super-momo-rail-section">
          <h2>{copy.superMomoFocus}</h2>
          {#if stateView?.focus.current}
            <p class="super-momo-rail-value">{conversationLabel(stateView.focus.current)}</p>
            <p class="super-momo-rail-meta">{currentFocusId()}</p>
          {:else}
            <p class="super-momo-rail-empty">{copy.superMomoNoFocus}</p>
          {/if}
        </section>
        <section class="super-momo-rail-section">
          <h2>{copy.superMomoConcurrency}</h2>
          <p class="super-momo-rail-metric">{activeRequests.length}</p>
          <p class="super-momo-rail-meta">{copy.superMomoActiveSessions}</p>
        </section>
        <section class="super-momo-rail-section">
          <h2>{copy.superMomoActiveSessions}</h2>
          {#if (stateView?.activeSessions ?? []).length === 0}
            <p class="super-momo-rail-empty">{copy.superMomoNoActiveSessions}</p>
          {:else}
            <ul class="super-momo-session-list">
              {#each stateView!.activeSessions as session (conversationLabel(session.conversationRef) + session.lastActivityAt)}
                <li data-status={session.status}>
                  <strong>{session.title ?? conversationLabel(session.conversationRef)}</strong>
                  <span>{requestStatusLabel(session.status === "idle" ? "completed" : session.status === "waiting_approval" ? "waiting_approval" : session.status === "needs_verification" ? "needs_verification" : "running")}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      </aside>
    </div>
  {:else if tab === "search"}
    <div class="super-momo-panel">
      <div class="super-momo-panel-inner">
        <form class="super-momo-search-form" onsubmit={(event) => { event.preventDefault(); void runSearch(true); }}>
          <div class="super-momo-search-field">
            <Magnifier size={16} aria-hidden="true" />
            <input
              value={searchQuery}
              placeholder={copy.superMomoSearchPlaceholder}
              aria-label={copy.superMomoSearchPlaceholder}
              oninput={(event) => (searchQuery = (event.currentTarget as HTMLInputElement).value)}
            />
          </div>
          <SelectControl
            value={searchTime}
            ariaLabel={copy.superMomoSearchTimeAll}
            options={[
              { value: "all", label: copy.superMomoSearchTimeAll },
              { value: "today", label: copy.superMomoSearchTimeToday },
              { value: "yesterday", label: copy.superMomoSearchTimeYesterday }
            ]}
            onChange={(value) => (searchTime = value as typeof searchTime)}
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
            onChange={(value) => (searchType = value as typeof searchType)}
          />
          <SelectControl
            value={searchSource}
            ariaLabel={copy.superMomoSearchScopeMain}
            options={[
              { value: "main", label: copy.superMomoSearchScopeMain },
              { value: "ordinary", label: copy.superMomoSearchScopeOrdinary },
              { value: "all", label: copy.superMomoSearchScopeAll }
            ]}
            onChange={(value) => (searchSource = value as typeof searchSource)}
          />
          <Button variant="primary" type="submit" disabled={searching}>{searching ? copy.superMomoSearching : copy.superMomoSearch}</Button>
        </form>
        {#if searchError}<p class="super-momo-error-text" role="alert">{searchError}</p>{/if}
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
                  {#if hit.target}<span class="super-momo-target">{targetLabel(hit.target)}</span>{/if}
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
      </div>
    </div>
  {:else if tab === "memory"}
    <div class="super-momo-panel">
      <div class="super-momo-panel-inner">
        <h2 class="super-momo-panel-title">{copy.superMomoMemoryTitle}</h2>
        {#if memoryError}<p class="super-momo-error-text" role="alert">{memoryError}</p>{/if}
        {#if memoryLoading && !memory}
          <div class="super-momo-panel-state" role="status"><p>{copy.loading}</p></div>
        {:else if memory}
          <div class="super-momo-memory-grid">
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryShortTerm}</h3>
              {#if memory.shortTerm.length === 0}<p class="super-momo-rail-empty">{copy.superMomoMemoryEmpty}</p>{/if}
              <ul>{#each memory.shortTerm as message (message.id)}<li data-role={message.role}><span>{message.role}</span><p>{message.content}</p></li>{/each}</ul>
            </section>
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryActiveTasks}</h3>
              {#if memory.workingMemory.activeTasks.length === 0}<p class="super-momo-rail-empty">{copy.superMomoMemoryEmpty}</p>{/if}
              <ul>{#each memory.workingMemory.activeTasks as task (task.id)}<li><strong>{task.title}</strong><span>{task.status}</span></li>{/each}</ul>
            </section>
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryProjects}</h3>
              {#if memory.workingMemory.projects.length === 0}<p class="super-momo-rail-empty">{copy.superMomoMemoryEmpty}</p>{/if}
              <ul>{#each memory.workingMemory.projects as project (project.id)}<li><strong>{project.name}</strong><span>{project.id}</span></li>{/each}</ul>
            </section>
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryTopics}</h3>
              {#if memory.workingMemory.topics.length === 0}<p class="super-momo-rail-empty">{copy.superMomoMemoryEmpty}</p>{/if}
              <ul>{#each memory.workingMemory.topics as topic (topic.id)}<li><strong>{topic.title}</strong>{#if topic.summary}<p>{topic.summary}</p>{/if}</li>{/each}</ul>
            </section>
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryPendingApprovals}</h3>
              {#if memory.workingMemory.pendingApprovals.length === 0}<p class="super-momo-rail-empty">{copy.superMomoMemoryEmpty}</p>{/if}
              <ul>{#each memory.workingMemory.pendingApprovals as approval (approval.requestId)}<li><strong>{approval.summary ?? approval.requestId}</strong></li>{/each}</ul>
            </section>
            <section class="super-momo-memory-section">
              <h3>{copy.superMomoMemoryDeliveries}</h3>
              {#if memory.workingMemory.recentDeliveries.length === 0}<p class="super-momo-rail-empty">{copy.superMomoMemoryEmpty}</p>{/if}
              <ul>{#each memory.workingMemory.recentDeliveries as delivery (delivery.id)}<li data-status={delivery.status}><strong>{delivery.status}</strong><p>{delivery.content}</p>{#if delivery.error}<span class="super-momo-error-text">{copy.superMomoDeliveryFailed}: {delivery.error}</span>{/if}</li>{/each}</ul>
            </section>
            <section class="super-momo-memory-section super-momo-memory-longterm">
              <h3>{copy.superMomoMemoryLongTerm}</h3>
              {#if memory.longTerm.length === 0}<p class="super-momo-rail-empty">{copy.superMomoMemoryEmpty}</p>{/if}
              <ul>{#each memory.longTerm as item (item.id)}<li><strong>{item.content}</strong>{#if item.scope}<span>{item.scope}</span>{/if}</li>{/each}</ul>
            </section>
          </div>
        {/if}
      </div>
    </div>
  {:else}
    <div class="super-momo-panel">
      <div class="super-momo-panel-inner">
        <section class="super-momo-data-group">
          <h2 class="super-momo-panel-title">{copy.superMomoProfilesTitle}</h2>
          {#if profileError}<p class="super-momo-error-text" role="alert">{profileError}</p>{/if}
          {#if localNotice}<p class="super-momo-notice" role="status">{localNotice}</p>{/if}
          <div class="super-momo-profile-list">
            {#each configView?.projects ?? [] as project (project.id)}
              {@const draft = profileDrafts[project.id] ?? { description: "", aliases: "" }}
              <section class="super-momo-profile-card">
                <header><strong>{project.name}</strong><code>{project.id}</code></header>
                <label>
                  <span>{copy.superMomoProfileDescription}</span>
                  <textarea rows="2" value={draft.description} oninput={(event) => { const value = (event.currentTarget as HTMLTextAreaElement).value; profileDrafts = { ...profileDrafts, [project.id]: { ...draft, description: value } }; }}></textarea>
                </label>
                <label>
                  <span>{copy.superMomoProfileAliases}</span>
                  <input value={draft.aliases} placeholder={copy.superMomoProfileAliases} oninput={(event) => { const value = (event.currentTarget as HTMLInputElement).value; profileDrafts = { ...profileDrafts, [project.id]: { ...draft, aliases: value } }; }} />
                </label>
                <div class="super-momo-options">
                  <Button variant="primary" size="compact" disabled={profileBusyId === project.id} onclick={() => void saveProfile(project.id)}>{copy.superMomoProfileSave}</Button>
                  {#if profiles.some((item) => item.projectId === project.id)}
                    <Button variant="text" size="compact" disabled={profileBusyId === project.id} onclick={() => void removeProfile(project.id)}>{copy.superMomoProfileDelete}</Button>
                  {/if}
                </div>
              </section>
            {/each}
          </div>
        </section>

        <section class="super-momo-data-group">
          <h2 class="super-momo-panel-title">{copy.superMomoDataTitle}</h2>
          <div class="super-momo-data-actions">
            <Button size="compact" disabled={dataBusy} onclick={() => void exportData()}>{copy.superMomoExport}</Button>
            {#if exportCount !== null}<span>{copy.superMomoExportReady.replace("{count}", String(exportCount))}</span>{/if}
            <Button size="compact" disabled={dataBusy} onclick={() => void createBackup()}>{copy.superMomoBackup}</Button>
            <div class="super-momo-restore-row">
              <input value={restoreFile} placeholder={copy.superMomoRestoreFile} aria-label={copy.superMomoRestoreFile} oninput={(event) => (restoreFile = (event.currentTarget as HTMLInputElement).value)} />
              <Button size="compact" disabled={dataBusy || !restoreFile.trim()} onclick={() => void restoreBackup()}>{copy.superMomoRestore}</Button>
            </div>
            <Button variant="text" size="compact" danger disabled={dataBusy} onclick={() => void deleteScope()}>{copy.superMomoDeleteScope}</Button>
          </div>
        </section>
      </div>
    </div>
  {/if}
</div>
