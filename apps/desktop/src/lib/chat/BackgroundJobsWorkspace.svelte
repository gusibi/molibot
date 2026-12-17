<script lang="ts">
  import { onDestroy } from "svelte";
  import type { DesktopBackgroundJobItem } from "@molibot/desktop-contract";
  import TerminalSquare from "reicon-svelte/icons/TerminalSquare";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import Refresh from "reicon-svelte/icons/Refresh";
  import type { Translation } from "../i18n";
  import { loadDesktopBackgroundJobs } from "../api";
  import ChatHeader from "./ChatHeader.svelte";
  import BackgroundJobRow from "./BackgroundJobRow.svelte";
  import SegmentedControl from "../components/ui/SegmentedControl.svelte";
  import WorkspaceSearch from "../components/ui/WorkspaceSearch.svelte";
  import Button from "../components/ui/Button.svelte";
  import {
    filterBackgroundJobs,
    summarizeBackgroundJobs,
    type BackgroundJobFilter
  } from "./backgroundJobsView";

  let {
    copy,
    endpoint,
    agentId = "",
    formatTime = (iso: string) => iso,
    onOpenSession
  }: {
    copy: Translation;
    endpoint: string;
    agentId?: string;
    formatTime?: (iso: string) => string;
    onOpenSession?: (job: DesktopBackgroundJobItem) => void;
  } = $props();

  let jobs = $state<DesktopBackgroundJobItem[]>([]);
  let loading = $state(true);
  let refreshing = $state(false);
  let error = $state("");
  let filter = $state<BackgroundJobFilter>("all");
  let query = $state("");
  let requestSeq = 0;

  const summary = $derived(summarizeBackgroundJobs(jobs));
  const filtered = $derived(filterBackgroundJobs(jobs, filter, query));
  const filterOptions = $derived<
    Array<{ value: BackgroundJobFilter; label: string; count: number }>
  >([
    { value: "all", label: copy.backgroundJobsFilterAll, count: summary.total },
    {
      value: "active",
      label: copy.backgroundJobsFilterActive,
      count: summary.active
    },
    {
      value: "finished",
      label: copy.backgroundJobsFilterFinished,
      count: summary.finished
    }
  ]);

  async function fetchJobs(
    targetEndpoint: string,
    targetAgentId: string,
    seq: number,
    silent: boolean
  ): Promise<void> {
    if (!silent) loading = true;
    try {
      const items = await loadDesktopBackgroundJobs(targetEndpoint, {
        agentId: targetAgentId || undefined,
        limit: 100
      });
      if (seq !== requestSeq) return;
      jobs = items;
      error = "";
    } catch (cause) {
      if (seq !== requestSeq) return;
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (seq === requestSeq) {
        loading = false;
        refreshing = false;
      }
    }
  }

  function refreshNow(): void {
    if (!endpoint) return;
    refreshing = true;
    const seq = ++requestSeq;
    void fetchJobs(endpoint, agentId, seq, true);
  }

  $effect(() => {
    const targetEndpoint = endpoint;
    const targetAgentId = agentId;
    const seq = ++requestSeq;
    jobs = [];
    error = "";
    loading = true;
    refreshing = false;
    if (!targetEndpoint) {
      loading = false;
      return;
    }
    void fetchJobs(targetEndpoint, targetAgentId, seq, false);
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const nextSeq = ++requestSeq;
      void fetchJobs(targetEndpoint, targetAgentId, nextSeq, true);
    }, 2500);
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const nextSeq = ++requestSeq;
      void fetchJobs(targetEndpoint, targetAgentId, nextSeq, true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  });

  onDestroy(() => {
    requestSeq += 1;
  });
</script>

{#snippet headerActions()}
  <div class="workspace-header-tools">
    <WorkspaceSearch
      value={query}
      label={copy.backgroundJobsSearchLabel}
      placeholder={copy.backgroundJobsSearchPlaceholder}
      closeLabel={copy.closeSearch}
      onInput={(value) => (query = value)}
    />
    <Button
      variant="icon"
      title={copy.backgroundJobsRefresh}
      disabled={loading || refreshing}
      onclick={refreshNow}
    >
      <Refresh size={16} aria-hidden="true" />
    </Button>
  </div>
{/snippet}

<ChatHeader title={copy.backgroundJobsAllTitle} actions={headerActions} />

<div class="bg-jobs-shell">
  <div class="bg-jobs-toolbar">
    <SegmentedControl
      options={filterOptions}
      value={filter}
      onChange={(next) => (filter = next)}
      ariaLabel={copy.backgroundJobsFilterLabel}
    />
    <span class="bg-jobs-toolbar-count" aria-live="polite">
      {copy.backgroundJobsTotalCount.replace(
        "{count}",
        String(filtered.length),
      )}
    </span>
    {#if error && jobs.length > 0}
      <span class="bg-jobs-inline-error" role="status"
        >{copy.backgroundJobsLoadFailed}</span
      >
    {/if}
  </div>

  <div class="bg-jobs-scroll">
    {#if loading && jobs.length === 0}
      <div class="workspace-empty" role="status"><p>{copy.loading}</p></div>
    {:else if error && jobs.length === 0}
      <div class="workspace-empty" role="alert">
        <p>{copy.backgroundJobsLoadFailed}</p>
        <small>{error}</small>
        <Button onclick={refreshNow}>{copy.backgroundJobsRetry}</Button>
      </div>
    {:else if jobs.length === 0}
      <div class="bg-jobs-empty" role="status">
        <TerminalSquare size={24} aria-hidden="true" />
        <h2>{copy.backgroundJobsEmpty}</h2>
        <p>{copy.backgroundJobsEmptyHint}</p>
      </div>
    {:else if filtered.length === 0}
      <div class="bg-jobs-empty" role="status">
        <Magnifier size={24} aria-hidden="true" />
        <h2>{copy.backgroundJobsNoMatch}</h2>
      </div>
    {:else}
      <ul class="bg-job-list" aria-label={copy.backgroundJobsAllTitle}>
        {#each filtered as job (job.id)}
          <BackgroundJobRow
            {job}
            {endpoint}
            {copy}
            {formatTime}
            showSession
            {onOpenSession}
            onChanged={refreshNow}
          />
        {/each}
      </ul>
    {/if}
  </div>
</div>
