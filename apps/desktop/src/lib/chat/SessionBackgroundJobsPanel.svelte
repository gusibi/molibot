<script lang="ts">
  import { onDestroy } from "svelte";
  import type { DesktopBackgroundJobItem } from "@molibot/desktop-contract";
  import TerminalSquare from "reicon-svelte/icons/TerminalSquare";
  import ChevronDown from "reicon-svelte/icons/ChevronDown";
  import Clock from "reicon-svelte/icons/Clock";
  import type { Translation } from "../i18n";
  import { loadDesktopBackgroundJobs } from "../api";
  import BackgroundJobRow from "./BackgroundJobRow.svelte";
  import {
    isBackgroundJobActive,
    summarizeBackgroundJobs
  } from "./backgroundJobsView";

  let {
    endpoint,
    serviceReady = true,
    sessionId,
    copy,
    formatTime = defaultFormatTime
  }: {
    endpoint: string;
    serviceReady?: boolean;
    sessionId: string;
    copy: Translation;
    formatTime?: (iso: string) => string;
  } = $props();

  let jobs = $state<DesktopBackgroundJobItem[]>([]);
  let loaded = $state(false);
  let error = $state("");
  let userExpanded = $state<boolean | null>(null);
  let requestSeq = 0;

  const summary = $derived(summarizeBackgroundJobs(jobs));
  const expanded = $derived(userExpanded ?? summary.active > 0);

  function defaultFormatTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  }

  async function fetchJobs(
    targetEndpoint: string,
    targetSessionId: string,
    seq: number,
    silent: boolean
  ): Promise<void> {
    try {
      const items = await loadDesktopBackgroundJobs(targetEndpoint, {
        sessionId: targetSessionId,
        limit: 50
      });
      if (seq !== requestSeq) return;
      jobs = items.filter((item) => item.sessionId === targetSessionId);
      error = "";
    } catch (cause) {
      if (seq !== requestSeq) return;
      if (!silent || jobs.length === 0) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
    } finally {
      if (seq === requestSeq) loaded = true;
    }
  }

  function refresh(): void {
    if (!serviceReady || !endpoint || !sessionId) return;
    const seq = ++requestSeq;
    void fetchJobs(endpoint, sessionId, seq, true);
  }

  $effect(() => {
    const targetEndpoint = endpoint;
    const targetSessionId = sessionId;
    const ready = serviceReady;
    const seq = ++requestSeq;
    jobs = [];
    loaded = false;
    error = "";
    userExpanded = null;
    if (!ready || !targetEndpoint || !targetSessionId) return;
    void fetchJobs(targetEndpoint, targetSessionId, seq, false);
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const nextSeq = ++requestSeq;
      void fetchJobs(targetEndpoint, targetSessionId, nextSeq, true);
    }, 2500);
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const nextSeq = ++requestSeq;
      void fetchJobs(targetEndpoint, targetSessionId, nextSeq, true);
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

  const hasLive = $derived(jobs.some((job) => isBackgroundJobActive(job.status)));
</script>

{#if loaded && jobs.length > 0}
  <section
    class="session-jobs-panel"
    data-expanded={expanded || undefined}
    aria-label={copy.backgroundJobsTitle}
  >
    <div class="session-jobs-head">
      <button
        type="button"
        class="session-jobs-toggle"
        aria-expanded={expanded}
        onclick={() => (userExpanded = !expanded)}
      >
        <TerminalSquare size={15} aria-hidden="true" />
        <span class="session-jobs-title">{copy.backgroundJobsTitle}</span>
        <span class="session-jobs-count"
          >{copy.backgroundJobsTotalCount.replace(
            "{count}",
            String(summary.total),
          )}</span
        >
        {#if summary.active > 0}
          <span class="session-jobs-live" data-active={hasLive || undefined}
            ><span class="bg-job-dot" aria-hidden="true"></span
            >{copy.backgroundJobsRunningCount.replace(
              "{count}",
              String(summary.active),
            )}</span
          >
        {/if}
        <ChevronDown
          class="session-jobs-chevron"
          size={14}
          aria-hidden="true"
        />
      </button>
    </div>
    {#if expanded}
      <div class="session-jobs-body">
        {#if error}
          <p class="bg-jobs-inline-error" role="status">
            {copy.backgroundJobsLoadFailed}
          </p>
        {/if}
        <ul class="bg-job-list" aria-label={copy.backgroundJobsTitle}>
          {#each jobs as job (job.id)}
            <BackgroundJobRow
              job={job}
              endpoint={endpoint}
              copy={copy}
              formatTime={formatTime}
              variant="session"
              onChanged={refresh}
            />
          {/each}
        </ul>
      </div>
    {/if}
  </section>
{/if}
