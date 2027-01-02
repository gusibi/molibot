<script lang="ts">
  import type {
    DesktopBackgroundJobItem,
    DesktopSubagentTaskItem
  } from "@molibot/desktop-contract";
  import Cpu from "reicon-svelte/icons/Cpu";
  import TerminalSquare from "reicon-svelte/icons/TerminalSquare";
  import X from "reicon-svelte/icons/X";
  import Refresh from "reicon-svelte/icons/Refresh";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import XCircle from "reicon-svelte/icons/XCircle";
  import type { Translation } from "../i18n";
  import { formatDurationMs } from "../api";
  import Button from "../components/ui/Button.svelte";
  import BackgroundJobRow from "./BackgroundJobRow.svelte";
  import { isBackgroundJobActive } from "./backgroundJobsView";
  import {
    subagentEmblemTone,
    type ActivityInspectorTab
  } from "./backgroundJobsHeader";

  let {
    endpoint,
    tab = "subagents",
    jobs = [],
    subagents = [],
    loading = false,
    error = "",
    currentSessionId = "",
    showSession = true,
    copy,
    formatTime = defaultFormatTime,
    onSelectTab,
    onRefresh,
    onOpenSession,
    onOpenAllJobs,
    onClose,
    motionClosing = false,
    onMotionEnd = () => {}
  }: {
    endpoint: string;
    tab?: ActivityInspectorTab;
    jobs?: DesktopBackgroundJobItem[];
    subagents?: DesktopSubagentTaskItem[];
    loading?: boolean;
    error?: string;
    currentSessionId?: string;
    showSession?: boolean;
    copy: Translation;
    formatTime?: (iso: string) => string;
    onSelectTab?: (tab: ActivityInspectorTab) => void;
    onRefresh?: () => void;
    onOpenSession?: (target: {
      sessionId: string;
      channel: string;
      sessionTitle: string;
      projectId: string | null;
      roomId: string | null;
      agentId: string | null;
    }) => void;
    onOpenAllJobs?: () => void;
    onClose: () => void;
    motionClosing?: boolean;
    onMotionEnd?: (event: TransitionEvent) => void;
  } = $props();

  let expandedIds = $state<Record<string, boolean>>({});
  let refreshing = $state(false);

  const runningSubagents = $derived(subagents.filter((item) => item.status === "working"));
  const finishedSubagents = $derived(subagents.filter((item) => item.status !== "working"));
  const runningJobs = $derived(jobs.filter((job) => isBackgroundJobActive(job.status)));
  const finishedJobs = $derived(jobs.filter((job) => !isBackgroundJobActive(job.status)));

  function defaultFormatTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  }

  function subagentStatusLabel(status: DesktopSubagentTaskItem["status"]): string {
    if (status === "working") return copy.activitySubagentStatusWorking;
    if (status === "completed") return copy.activitySubagentStatusCompleted;
    if (status === "aborted") return copy.activitySubagentStatusAborted;
    return copy.activitySubagentStatusError;
  }

  function toggleExpanded(id: string): void {
    expandedIds = { ...expandedIds, [id]: !expandedIds[id] };
  }

  function handleRefresh(): void {
    if (!onRefresh || refreshing) return;
    refreshing = true;
    try {
      onRefresh();
    } finally {
      setTimeout(() => {
        refreshing = false;
      }, 240);
    }
  }
</script>

<aside
  class="session-activity-inspector"
  class:motion-closing={motionClosing}
  aria-label={copy.activitySummaryLabel}
  ontransitionend={onMotionEnd}
>
  <header class="activity-inspector-head">
    <div class="activity-inspector-tabs" role="tablist" aria-label={copy.activitySummaryLabel}>
      <button
        type="button"
        role="tab"
        class="activity-inspector-tab"
        aria-selected={tab === "subagents"}
        data-active={tab === "subagents" || undefined}
        onclick={() => onSelectTab?.("subagents")}
      >
        <Cpu size={14} aria-hidden="true" />
        <span>{copy.activitySubagentsTitle}</span>
        {#if subagents.length > 0}
          <span class="activity-inspector-tab-count tnum">{subagents.length}</span>
        {/if}
      </button>
      <button
        type="button"
        role="tab"
        class="activity-inspector-tab"
        aria-selected={tab === "jobs"}
        data-active={tab === "jobs" || undefined}
        onclick={() => onSelectTab?.("jobs")}
      >
        <TerminalSquare size={14} aria-hidden="true" />
        <span>{copy.backgroundJobsTitle}</span>
        {#if jobs.length > 0}
          <span class="activity-inspector-tab-count tnum">{jobs.length}</span>
        {/if}
      </button>
    </div>
    <div class="activity-inspector-head-actions">
      {#if onRefresh}
        <Button
          variant="icon"
          title={copy.backgroundJobsRefresh}
          disabled={refreshing}
          onclick={handleRefresh}
        >
          <Refresh size={15} aria-hidden="true" />
        </Button>
      {/if}
      <Button
        variant="icon"
        title={copy.closePanel}
        onclick={onClose}
      >
        <X size={16} aria-hidden="true" />
      </Button>
    </div>
  </header>

  <div class="activity-inspector-body">
    {#if error}
      <p class="bg-jobs-inline-error activity-inspector-error" role="status">
        {error}
      </p>
    {/if}

    {#if tab === "subagents"}
      {#if loading && subagents.length === 0}
        <div class="activity-inspector-empty" role="status">
          <p>{copy.loading}</p>
        </div>
      {:else if subagents.length === 0}
        <div class="activity-inspector-empty" role="status">
          <Cpu size={22} aria-hidden="true" />
          <h3>{copy.activitySubagentsEmpty}</h3>
          <p>{copy.activitySubagentsEmptyHint}</p>
        </div>
      {:else}
        {#if runningSubagents.length > 0}
          <section class="activity-group">
            <h3 class="activity-group-title tnum">
              {copy.activitySectionRunning} · {runningSubagents.length}
            </h3>
            <ul class="subagent-list" aria-label={copy.activitySectionRunning}>
              {#each runningSubagents as item (item.id)}
                {@render subagentItem(item)}
              {/each}
            </ul>
          </section>
        {/if}
        {#if finishedSubagents.length > 0}
          <section class="activity-group">
            <h3 class="activity-group-title tnum">
              {copy.activitySectionFinished} · {finishedSubagents.length}
            </h3>
            <ul class="subagent-list" aria-label={copy.activitySectionFinished}>
              {#each finishedSubagents as item (item.id)}
                {@render subagentItem(item)}
              {/each}
            </ul>
          </section>
        {/if}
      {/if}
    {:else}
      {#if loading && jobs.length === 0}
        <div class="activity-inspector-empty" role="status">
          <p>{copy.loading}</p>
        </div>
      {:else if jobs.length === 0}
        <div class="activity-inspector-empty" role="status">
          <TerminalSquare size={22} aria-hidden="true" />
          <h3>{copy.backgroundJobsEmpty}</h3>
          <p>{copy.backgroundJobsEmptyHint}</p>
        </div>
      {:else}
        {#if runningJobs.length > 0}
          <section class="activity-group">
            <h3 class="activity-group-title tnum">
              {copy.activitySectionRunning} · {runningJobs.length}
            </h3>
            <ul class="bg-job-list" aria-label={copy.activitySectionRunning}>
              {#each runningJobs as job (job.id)}
                <BackgroundJobRow
                  {job}
                  {endpoint}
                  {copy}
                  {formatTime}
                  variant="session"
                  showSession={showSession && job.sessionId !== currentSessionId}
                  onOpenSession={onOpenSession}
                  onChanged={onRefresh}
                />
              {/each}
            </ul>
          </section>
        {/if}
        {#if finishedJobs.length > 0}
          <section class="activity-group">
            <h3 class="activity-group-title tnum">
              {copy.activitySectionFinished} · {finishedJobs.length}
            </h3>
            <ul class="bg-job-list" aria-label={copy.activitySectionFinished}>
              {#each finishedJobs as job (job.id)}
                <BackgroundJobRow
                  {job}
                  {endpoint}
                  {copy}
                  {formatTime}
                  variant="session"
                  showSession={showSession && job.sessionId !== currentSessionId}
                  onOpenSession={onOpenSession}
                  onChanged={onRefresh}
                />
              {/each}
            </ul>
          </section>
        {/if}
        {#if onOpenAllJobs}
          <div class="activity-inspector-footer">
            <Button variant="text" size="compact" onclick={onOpenAllJobs}>
              {copy.activityOpenAllJobs}
            </Button>
          </div>
        {/if}
      {/if}
    {/if}
  </div>
</aside>

{#snippet subagentItem(item: DesktopSubagentTaskItem)}
  {@const expanded = Boolean(expandedIds[item.id])}
  {@const snippet = item.errorPreview || item.resultPreview || item.taskPreview || subagentStatusLabel(item.status)}
  {@const duration = item.durationMs > 0 ? formatDurationMs(item.durationMs) : ""}
  <li class="subagent-row" data-status={item.status} data-expanded={expanded || undefined}>
    <button
      type="button"
      class="subagent-row-trigger"
      aria-expanded={expanded}
      onclick={() => toggleExpanded(item.id)}
    >
      <span
        class="subagent-emblem"
        data-tone={item.status === "error" || item.status === "aborted" ? "danger" : subagentEmblemTone(item.name)}
        data-active={item.status === "working" || undefined}
        aria-hidden="true"
      >
        {#if item.status === "error" || item.status === "aborted"}
          <XCircle size={15} />
        {:else}
          <Cpu size={15} />
        {/if}
      </span>
      <span class="subagent-row-content">
        <span class="subagent-row-top">
          <span class="subagent-row-name">{item.name}</span>
          <time class="subagent-row-time tnum" datetime={item.startedAt}>{formatTime(item.startedAt)}</time>
        </span>
        <span class="subagent-row-snippet">{snippet}</span>
      </span>
    </button>
    {#if expanded}
      <div class="subagent-detail">
        <div class="subagent-detail-meta">
          <span class="subagent-status-badge" data-status={item.status}>
            {#if item.status === "completed"}
              <CheckCircle size={12} aria-hidden="true" />
            {:else if item.status === "error" || item.status === "aborted"}
              <XCircle size={12} aria-hidden="true" />
            {:else}
              <span class="bg-job-dot" aria-hidden="true"></span>
            {/if}
            <span>{subagentStatusLabel(item.status)}</span>
          </span>
          {#if duration}
            <span class="tnum">{copy.backgroundJobsDuration.replace("{duration}", duration)}</span>
          {/if}
          {#if item.model}
            <span class="subagent-detail-mono">{item.model}</span>
          {/if}
          {#if showSession && item.sessionId !== currentSessionId && onOpenSession}
            <button
              type="button"
              class="bg-job-session-link"
              title={copy.backgroundJobsOpenSession}
              onclick={() => onOpenSession?.(item)}
            >{item.sessionTitle}</button>
          {/if}
        </div>
        {#if item.taskPreview}
          <div class="subagent-detail-block">
            <span class="subagent-detail-label">{copy.activityTaskPrompt}</span>
            <p class="subagent-detail-text">{item.taskPreview}</p>
          </div>
        {/if}
        {#if item.resultPreview}
          <div class="subagent-detail-block">
            <span class="subagent-detail-label">{copy.activityTaskOutput}</span>
            <p class="subagent-detail-text">{item.resultPreview}</p>
          </div>
        {/if}
        {#if item.errorPreview}
          <div class="subagent-detail-block">
            <span class="subagent-detail-label">{copy.activityTaskError}</span>
            <p class="subagent-detail-text subagent-detail-error">{item.errorPreview}</p>
          </div>
        {/if}
      </div>
    {/if}
  </li>
{/snippet}
