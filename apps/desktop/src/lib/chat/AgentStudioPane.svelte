<script lang="ts">
  import Buildings from "reicon-svelte/icons/Buildings";
  import ChatRoundLine from "reicon-svelte/icons/ChatRoundLine";
  import Grid4 from "reicon-svelte/icons/Grid4";
  import Loader from "reicon-svelte/icons/Loader";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import Plug from "reicon-svelte/icons/Plug";
  import Settings2 from "reicon-svelte/icons/Settings2";
  import Sliders from "reicon-svelte/icons/Sliders";
  import { tick } from "svelte";
  import type {
    DesktopAgentActionKind,
    DesktopAgentActionStepItem,
    DesktopAgentActivityItem,
    DesktopAgentItem
  } from "@molibot/desktop-contract";
  import type { Translation } from "../i18n";
  import { taskHeadline } from "./eventPrompt";
  import AgentAtelier from "./AgentAtelier.svelte";
  import type { AtelierClip } from "./agentAtelierMotion";
  import { atelierCharacter } from "./agentAtelierCast";
  import AgentCityInspector from "./AgentCityInspector.svelte";
  import {
    projectAgentCity,
    reconcileAgentCitySlots,
    type AgentCityFloor,
    type AgentCityStatus
  } from "./agentCityProjection";

  export let copy: Translation;
  export let serviceReady: boolean;
  export let onOpenAgentSettings: (agentId?: string) => void;
  export let onOpenAgentChat: (agentId: string) => void = () => {};

  const SLOT_STORAGE_KEY = "molibot-agent-city-slots-v1";
  const VIEW_STORAGE_KEY = "molibot-agent-studio-view-v2";
  type StudioView = "atelier" | "cards";
  export let agents: DesktopAgentItem[] = [];
  export let activities: DesktopAgentActivityItem[] = [];
  export let activityReady = false;
  export let activityError = "";
  export let focusedAgentId = "";
  let slotMap: Record<string, number> = readStoredSlots();
  let viewMode: StudioView = readStoredViewMode();
  let selectedFloorKey: string | null = null;
  let appliedFocusedAgentId = "";
  let atelierInspector: HTMLDivElement;
  let rosterQuery = "";
  let rosterFilter: "all" | "active" = "all";
  function readStoredSlots(): Record<string, number> {
    try {
      const value = JSON.parse(localStorage.getItem(SLOT_STORAGE_KEY) || "{}");
      return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, number> : {};
    } catch {
      return {};
    }
  }

  function readStoredViewMode(): StudioView {
    try {
      const saved = localStorage.getItem(VIEW_STORAGE_KEY);
      return saved === "cards" ? "cards" : "atelier";
    } catch {
      return "atelier";
    }
  }

  function setViewMode(next: StudioView): void {
    viewMode = next;
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }

  $: globalAgent = {
    id: "default",
    name: copy.agentStudioGlobalName,
    description: copy.agentStudioGlobalDescription,
    enabled: true,
    canExecute: true,
    permissionMode: null,
    modelOverrides: 0,
    modelRouting: { textModelKey: "", sttModelKey: "" }
  } satisfies DesktopAgentItem;
  $: visibleAgents = agents.some((agent) => agent.id === "default") ? agents : [globalAgent, ...agents];
  $: projection = projectAgentCity({ agents: visibleAgents, activities, slots: slotMap });
  $: cityFloors = [projection.globalFloor, ...projection.buildings.flatMap((building) => building.floors)];
  $: studioFloors = viewMode === "atelier" ? [...cityFloors, ...projection.unplacedFloors] : cityFloors;
  $: floorByAgent = new Map(studioFloors.map((floor) => [floor.agent.id, floor]));
  $: atelierMembers = viewMode === "atelier" ? visibleAgents.flatMap((agent) => {
    const floor = floorByAgent.get(agent.id);
    return floor ? [atelierMember(floor, copy, projection.slotState.slots[agent.id])] : [];
  }) : [];
  $: workingCount = studioFloors.filter((floor) => floor.state === "working").length;
  $: selectedFloor = selectedFloorKey ? studioFloors.find((floor) => floor.key === selectedFloorKey) ?? null : null;
  $: if (selectedFloorKey && !studioFloors.some((floor) => floor.key === selectedFloorKey)) {
    selectedFloorKey = null;
  }
  $: enabledCount = visibleAgents.filter((agent) => agent.enabled).length;
  $: activeWorkerCount = studioFloors.reduce(
    (total, floor) => total + floor.subagents.instances.filter((subagent) => subagent.status === "working").length,
    0
  );
  $: totalToolCalls = studioFloors.reduce(
    (total, floor) => total + (floor.activity?.toolCallCount ?? floor.runs[0]?.toolCallCount ?? 0),
    0
  );
  $: totalModelCalls = studioFloors.reduce(
    (total, floor) => total + (floor.activity?.modelCallCount ?? floor.runs[0]?.modelCallCount ?? 0),
    0
  );
  $: totalActiveTokens = studioFloors.reduce(
    (total, floor) => total + (floor.activity?.totalTokens ?? floor.runs[0]?.totalTokens ?? 0),
    0
  );
  $: rosterFloors = [...cityFloors].sort((left, right) => {
    const rank = (status: AgentCityStatus): number =>
      status === "working" ? 4 : status === "error" ? 3 : status === "completed" ? 2 : status === "idle" ? 1 : 0;
    const delta = rank(right.state) - rank(left.state);
    if (delta !== 0) return delta;
    if (left.kind === "global") return -1;
    if (right.kind === "global") return 1;
    return left.agent.name.localeCompare(right.agent.name);
  });
  $: filteredRosterFloors = rosterFloors.filter((floor) => {
    if (rosterFilter === "active" && floor.state !== "working" && floor.state !== "error") return false;
    const needle = rosterQuery.trim().toLowerCase();
    if (!needle) return true;
    return (
      floor.agent.name.toLowerCase().includes(needle) ||
      floor.agent.description.toLowerCase().includes(needle) ||
      Boolean(floor.activity?.taskPreview.toLowerCase().includes(needle))
    );
  });
  $: if (projection.workingCount === 0 && rosterFilter === "active") {
    rosterFilter = "all";
  }
  $: {
    const nextSlots = reconcileAgentCitySlots(agents.filter(agent => agent.id !== "default").map(agent => agent.id), slotMap).slots;
    if (JSON.stringify(slotMap) !== JSON.stringify(nextSlots)) {
      slotMap = nextSlots;
      localStorage.setItem(SLOT_STORAGE_KEY, JSON.stringify(slotMap));
    }
  }
  $: if (focusedAgentId !== appliedFocusedAgentId) {
    const floor = floorByAgent.get(focusedAgentId);
    if (floor || !focusedAgentId) {
      selectedFloorKey = floor?.key ?? null;
      appliedFocusedAgentId = focusedAgentId;
    }
  }

  function statusLabel(status: AgentCityStatus): string {
    if (status === "working") return copy.agentStudioWorking;
    if (status === "completed") return copy.agentStudioCompleted;
    if (status === "error") return copy.agentStudioFailed;
    if (status === "disabled") return copy.agentStudioOffDuty;
    return copy.agentStudioAvailable;
  }

  function actionKindLabel(kind: DesktopAgentActionKind): string {
    if (kind === "tool_call") return copy.agentCityActionTool;
    if (kind === "model_call") return copy.agentCityActionModel;
    if (kind === "skill_usage") return copy.agentCityActionSkill;
    if (kind === "subagent_task") return copy.agentCityActionSubagent;
    return copy.agentCityActionApproval;
  }

  function currentFloorAction(floor: AgentCityFloor): DesktopAgentActionStepItem | null {
    return floor.currentAction ?? floor.activity?.currentAction ?? null;
  }

  function atelierMember(floor: AgentCityFloor, labels: Translation, slot?: number) {
    const working = floor.state === "working";
    const approvalRun = working ? floor.runs.find((run) =>
      run.status === "working" && run.currentAction?.kind === "approval" && run.currentAction.status === "waiting") : null;
    const latestAction = working ? approvalRun?.currentAction ?? currentFloorAction(floor) : null;
    const action = latestAction?.status === "working" || latestAction?.status === "waiting" ? latestAction : null;
    const tool = action?.name.toLowerCase() ?? "";
    const needsApproval = action?.kind === "approval";
    const waiting = action?.status === "waiting" || needsApproval;
    const reading = action?.kind === "tool_call" && tool === "read";
    const executing = action?.kind === "tool_call" && tool === "bash";
    const clip: AtelierClip = waiting ? "idle" : reading ? "read" : executing ? "exec"
      : action?.kind === "subagent_task" ? "delegate" : "think";
    const actionText = action
      ? [needsApproval ? labels.waitingApproval
        : waiting ? labels.agentAtelierWaiting
        : reading ? labels.agentAtelierReading
        : executing ? labels.agentAtelierExecuting : actionKindLabel(action.kind), action.name].filter(Boolean).join(" · ")
      : statusLabel(floor.state);

    return {
      id: floor.key,
      name: floor.agent.name,
      character: atelierCharacter(floor.agent.id, slot),
      working,
      needsApproval,
      clip,
      task: working ? taskHeadline((approvalRun ?? floor.activity)?.taskPreview, copy) || labels.agentStudioTaskUnavailable : "",
      action: actionText
    };
  }

  function shortModelLabel(floor: AgentCityFloor): string {
    const raw = floor.activity?.activeModel || floor.agent.modelRouting.textModelKey || "";
    if (!raw) return copy.agentStudioDefaultRoute;
    const parts = raw.split(/[:/|]/).filter(Boolean);
    const short = parts[parts.length - 1] || raw;
    return short.length > 22 ? `${short.slice(0, 21)}…` : short;
  }

  function permissionLabel(floor: AgentCityFloor): string {
    if (!floor.agent.permissionMode) return copy.agentCityInspectorInherited;
    return {
      plan: copy.permissionModePlan,
      manual: copy.permissionModeManual,
      accept_edits: copy.permissionModeAcceptEdits,
      auto: copy.permissionModeAuto
    }[floor.agent.permissionMode];
  }

  $: recentRunsFeed = studioFloors
    .flatMap((floor) =>
      floor.runs.map((run) => ({
        runId: run.runId,
        floorKey: floor.key,
        agentId: floor.agent.id,
        agentName: floor.agent.name,
        status: run.status,
        taskPreview: taskHeadline(run.taskPreview, copy) || copy.agentStudioTaskUnavailable,
        botName: run.botName,
        channel: run.channel,
        startedAt: run.startedAt,
        toolCalls: run.toolCallCount ?? 0,
        subagentCount: run.subagents.length
      }))
    )
    .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt))
    .slice(0, 10);

  function formatCompactTokens(tokens: number | undefined): string {
    if (!tokens || tokens <= 0) return "";
    if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k tok`;
    return `${tokens} tok`;
  }

  async function inspectAtelierAgent(key: string): Promise<void> {
    selectedFloorKey = key;
    await tick();
    atelierInspector?.scrollIntoView({ block: "nearest" });
  }

  function channelLabel(channel: string): string {
    if (channel === "feishu") return copy.channelFeishu;
    if (channel === "weixin") return copy.channelWeixin;
    if (channel === "telegram") return "Telegram";
    if (channel === "qq") return "QQ";
    if (channel === "web") return "Web";
    return channel;
  }

  function activityTime(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(date);
  }

</script>

<svelte:window onkeydown={(event) => { if (event.key === "Escape") selectedFloorKey = null; }} />

<section class="agent-studio" aria-label={copy.agentStudio}>
  <header class="agent-studio-header">
    <div class="agent-studio-summary" aria-label={copy.agentStudioSummary}>
      <span class="agent-studio-summary-status" data-active={workingCount > 0}>
        <i></i>
        {#if activityReady && workingCount > 0}
          <strong>{workingCount}</strong>{copy.agentStudioWorkingCount}
        {:else}
          <strong>{enabledCount}</strong>{copy.agentStudioOnDuty}
        {/if}
      </span>
      <span class="agent-studio-summary-divider" aria-hidden="true"></span>
      <span><strong>{visibleAgents.length}</strong>{copy.agentStudioResidents}</span>
      {#if activityReady && activeWorkerCount > 0}
        <span><strong>{activeWorkerCount}</strong>{copy.agentStudioWorkers}</span>
      {/if}
      {#if activityReady && totalToolCalls > 0}
        <span><strong>{totalToolCalls}</strong>{copy.agentCityMetricTools}</span>
      {/if}
      {#if activityReady && totalModelCalls > 0}
        <span><strong>{totalModelCalls}</strong>{copy.agentCityMetricModels}</span>
      {/if}
      {#if activityReady && totalActiveTokens > 0}
        <span><strong>{formatCompactTokens(totalActiveTokens)}</strong>{copy.agentCityMetricTokens}</span>
      {/if}
    </div>

    <div class="agent-studio-header-actions">
      <div class="agent-studio-view-switch" role="tablist" aria-label={copy.agentStudio}>
        <button
          type="button"
          role="tab"
          class:is-active={viewMode === "atelier"}
          aria-selected={viewMode === "atelier"}
          onclick={() => setViewMode("atelier")}
        >
          <Buildings size={14} aria-hidden="true" />
          {copy.agentAtelierView}
        </button>
        <button
          type="button"
          role="tab"
          class:is-active={viewMode === "cards"}
          aria-selected={viewMode === "cards"}
          onclick={() => setViewMode("cards")}
        >
          <Grid4 size={14} aria-hidden="true" />
          {copy.agentStudioViewCards}
        </button>
      </div>
      <button type="button" class="agent-studio-manage-btn" onclick={() => onOpenAgentSettings()}>
        <Settings2 size={14} aria-hidden="true" />
        {copy.agentCityOpenAgentSettings}
      </button>
    </div>
  </header>

  {#if !serviceReady}
    <div class="agent-studio-state"><Plug size={28} aria-hidden="true" /><p>{copy.agentStudioUnavailable}</p></div>
  {:else if !activityReady && activityError}
    <div class="agent-studio-state" role="alert"><p>{copy.agentActivityUnavailable}</p></div>
  {:else if !activityReady}
    <div class="agent-studio-state"><Loader class="agent-studio-spinner" size={28} aria-hidden="true" /><p>{copy.loadingChat}</p></div>
  {:else}
    {#if viewMode === "atelier"}
      <AgentAtelier members={atelierMembers} {copy} selectedId={selectedFloorKey ?? ""} onSelect={inspectAtelierAgent} />
      {#if selectedFloor}
        <div class="agent-atelier-inspector" bind:this={atelierInspector}>
          <AgentCityInspector
            floor={selectedFloor}
            {copy}
            {statusLabel}
            {channelLabel}
            {activityTime}
            onClose={() => (selectedFloorKey = null)}
            onOpenChat={onOpenAgentChat}
            onOpenSettings={onOpenAgentSettings}
          />
        </div>
      {/if}
    {:else}
      <div class="agent-studio-workbench">
        <div class="agent-studio-workbench-bar">
          <div class="agent-studio-workbench-search">
            <Magnifier size={14} aria-hidden="true" />
            <input
              bind:value={rosterQuery}
              type="search"
              placeholder={copy.agentCitySearchLabel}
              aria-label={copy.agentCitySearchLabel}
            />
          </div>
          {#if projection.workingCount > 0}
            <div class="agent-city-roster-filter" role="group" aria-label={copy.agentStudioActivityStatus}>
              <button type="button" class:is-active={rosterFilter === "all"} onclick={() => (rosterFilter = "all")}>
                {copy.agentCityRosterTitle} ({visibleAgents.length})
              </button>
              <button type="button" class:is-active={rosterFilter === "active"} onclick={() => (rosterFilter = "active")}>
                {copy.agentStudioWorking} ({projection.workingCount})
              </button>
            </div>
          {/if}
        </div>

        <div class="agent-studio-card-grid">
          {#each filteredRosterFloors as floor (floor.key)}
            {@const action = currentFloorAction(floor)}
            {@const latestRun = floor.runs[0] ?? null}
            <article class="agent-studio-card" data-status={floor.state}>
              <header class="agent-studio-card-head">
                <div class="agent-studio-card-title">
                  <span class="agent-city-hud-dot" data-status={floor.state}></span>
                  <strong>{floor.agent.name}</strong>
                </div>
                <span class="agent-studio-card-status" data-status={floor.state}>{statusLabel(floor.state)}</span>
              </header>

              <p class="agent-studio-card-desc">{floor.agent.description || copy.agentStudioNoDescription}</p>

              {#if action && (floor.state === "working" || floor.state === "error" || action.status === "waiting")}
                <div class="agent-studio-card-activity" data-status={action.status}>
                  <span>{actionKindLabel(action.kind)}</span>
                  <code>{action.name}</code>
                </div>
              {:else if floor.activity?.taskPreview}
                <div class="agent-studio-card-activity" data-status={floor.state}>
                  <p>{taskHeadline(floor.activity.taskPreview, copy) || copy.agentStudioTaskUnavailable}</p>
                  <small>{channelLabel(floor.activity.channel)} · {activityTime(floor.activity.startedAt)}</small>
                </div>
              {:else if latestRun}
                <div class="agent-studio-card-activity" data-status={latestRun.status}>
                  <p>{taskHeadline(latestRun.taskPreview, copy) || copy.agentStudioTaskUnavailable}</p>
                  <small>{channelLabel(latestRun.channel)} · {activityTime(latestRun.startedAt)}</small>
                </div>
              {/if}

              <dl class="agent-studio-card-meta">
                <div>
                  <dt>{copy.model}</dt>
                  <dd title={floor.agent.modelRouting.textModelKey || copy.agentStudioDefaultRoute}>{shortModelLabel(floor)}</dd>
                </div>
                <div>
                  <dt>{copy.permissionMode}</dt>
                  <dd>{permissionLabel(floor)}</dd>
                </div>
              </dl>

              <footer class="agent-studio-card-actions">
                <button type="button" class="agent-studio-card-primary" onclick={() => onOpenAgentChat(floor.agent.id)}>
                  <ChatRoundLine size={14} aria-hidden="true" />
                  {copy.agentCityInspectorOpenChat}
                </button>
                <button type="button" class="agent-studio-card-secondary" onclick={() => onOpenAgentSettings(floor.agent.id)}>
                  <Sliders size={14} aria-hidden="true" />
                  {copy.agentStudioConfigure}
                </button>
              </footer>
            </article>
          {:else}
            <p class="agent-studio-card-empty">{copy.agentCitySearchEmpty}</p>
          {/each}
        </div>
      </div>
    {/if}

    <section class="agent-studio-runs-panel" aria-label={copy.agentStudioRecentActivityTitle}>
      <header class="agent-studio-runs-head">
        <h3>{copy.agentStudioRecentActivityTitle}</h3>
        {#if recentRunsFeed.length > 0}
          <span>{recentRunsFeed.length}</span>
        {/if}
      </header>
      {#if recentRunsFeed.length > 0}
        <ul class="agent-studio-runs-list">
          {#each recentRunsFeed as item (item.runId)}
            <li>
              <button
                type="button"
                class="agent-studio-run-row"
                onclick={() => onOpenAgentChat(item.agentId)}
              >
                <span class="agent-city-hud-dot" data-status={item.status}></span>
                <strong class="agent-studio-run-agent">{item.agentName}</strong>
                <span class="agent-studio-run-task">{taskHeadline(item.taskPreview, copy)}</span>
                <span class="agent-studio-run-meta">
                  {channelLabel(item.channel)}
                  {#if item.toolCalls > 0}· {item.toolCalls} {copy.agentCityMetricTools}{/if}
                  {#if item.subagentCount > 0}· {item.subagentCount} {copy.agentStudioSubagents}{/if}
                </span>
                <time>{activityTime(item.startedAt)}</time>
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="agent-studio-quick-dispatch">
          <p>{copy.agentStudioQuickDispatchHint}</p>
          <div class="agent-studio-quick-chips">
            {#each rosterFloors.slice(0, 6) as floor (floor.key)}
              <button type="button" onclick={() => onOpenAgentChat(floor.agent.id)}>
                <span class="agent-city-hud-dot" data-status={floor.state}></span>
                <strong>{floor.agent.name}</strong>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </section>
  {/if}

  {#if activityError}<p class="agent-studio-error" role="alert">{activityError}</p>{/if}
</section>

<style>
  .agent-atelier-inspector :global(.agent-city-inspector) {
    position: static;
    width: 100%;
    max-height: 420px;
    box-sizing: border-box;
    background: var(--card-bg);
    box-shadow: none;
  }
</style>
