<script lang="ts">
  import { onDestroy } from "svelte";
  import type { DesktopBackgroundJobItem } from "@molibot/desktop-contract";
  import Refresh from "reicon-svelte/icons/Refresh";
  import type { Translation } from "../i18n";
  import {
    killDesktopBackgroundJob,
    loadDesktopBackgroundJobLog,
    formatDurationMs
  } from "../api";
  import Button from "../components/ui/Button.svelte";
  import {
    BACKGROUND_JOB_STATUS_KEYS,
    backgroundJobDurationMs,
    formatBackgroundJobLog,
    isBackgroundJobActive
  } from "./backgroundJobsView";

  let {
    job,
    endpoint,
    copy,
    formatTime,
    showSession = false,
    variant = "workspace",
    onOpenSession,
    onChanged
  }: {
    job: DesktopBackgroundJobItem;
    endpoint: string;
    copy: Translation;
    formatTime: (iso: string) => string;
    showSession?: boolean;
    variant?: "workspace" | "session";
    onOpenSession?: (job: DesktopBackgroundJobItem) => void;
    onChanged?: () => void | Promise<void>;
  } = $props();

  let logOpen = $state(false);
  let logContent = $state("");
  let logTruncated = $state(false);
  let logLoaded = $state(false);
  let logLoading = $state(false);
  let logError = $state("");
  let logSeq = 0;

  let confirmStop = $state(false);
  let stopping = $state(false);
  let stopError = $state("");

  const active = $derived(isBackgroundJobActive(job.status));
  const logView = $derived.by(() => formatBackgroundJobLog(logContent));
  const duration = $derived.by(() => {
    const ms = backgroundJobDurationMs(job);
    return ms > 0 ? formatDurationMs(ms) : "";
  });

  async function fetchLog(silent = false): Promise<void> {
    if (!endpoint || !job.id) return;
    const seq = ++logSeq;
    if (!silent) logLoading = true;
    logError = "";
    try {
      const result = await loadDesktopBackgroundJobLog(endpoint, job.id);
      if (seq !== logSeq) return;
      logContent = result.content;
      logTruncated = result.truncated;
      logLoaded = true;
    } catch (cause) {
      if (seq !== logSeq) return;
      logError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (seq === logSeq) logLoading = false;
    }
  }

  function toggleLog(): void {
    logOpen = !logOpen;
    if (logOpen && !logLoaded) void fetchLog();
  }

  $effect(() => {
    if (!logOpen || !active || !endpoint) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void fetchLog(true);
    }, 2000);
    return () => clearInterval(timer);
  });

  onDestroy(() => {
    logSeq += 1;
  });

  async function stopJob(): Promise<void> {
    if (stopping) return;
    stopping = true;
    stopError = "";
    try {
      const result = await killDesktopBackgroundJob(endpoint, job.id);
      confirmStop = false;
      if (result.outcome === "failed") {
        stopError = result.message || copy.backgroundJobsKillFailed;
      }
      await onChanged?.();
    } catch (cause) {
      stopError =
        cause instanceof Error ? cause.message : copy.backgroundJobsKillFailed;
    } finally {
      stopping = false;
    }
  }
</script>

<li
  class="bg-job-row"
  class:bg-job-row-session={variant === "session"}
  data-status={job.status}
  data-active={active || undefined}
>
  <div class="bg-job-main">
    <span class="bg-job-status" data-status={job.status}>
      <span class="bg-job-dot" aria-hidden="true"></span>
      <span>{copy[BACKGROUND_JOB_STATUS_KEYS[job.status]]}</span>
    </span>
    <code class="bg-job-command" title={job.command}>{job.command}</code>
  </div>

  <div class="bg-job-meta">
    {#if showSession}
      <span class="bg-job-session">
        {#if onOpenSession}
          <button
            type="button"
            class="bg-job-session-link"
            title={copy.backgroundJobsOpenSession}
            onclick={() => onOpenSession?.(job)}>{job.sessionTitle}</button
          >
        {:else}
          {job.sessionTitle}
        {/if}
      </span>
    {/if}
    <span
      >{job.executionTarget === "sandbox"
        ? copy.backgroundJobsTargetSandbox
        : copy.backgroundJobsTargetHost}</span
    >
    {#if job.pid !== null}
      <span class="bg-job-mono"
        >{copy.backgroundJobsPid.replace("{pid}", String(job.pid))}</span
      >
    {/if}
    <span class="bg-job-time"
      >{copy.backgroundJobsStartedAt.replace(
        "{time}",
        formatTime(job.startedAt),
      )}</span
    >
    {#if duration}
      <span
        >{copy.backgroundJobsDuration.replace("{duration}", duration)}</span
      >
    {/if}
    {#if !active && job.exitCode !== null}
      <span class="bg-job-mono" data-failed={job.exitCode !== 0 || undefined}
        >{copy.backgroundJobsExitCode.replace(
          "{code}",
          String(job.exitCode),
        )}</span
      >
    {/if}
    {#if !active && job.signal}
      <span class="bg-job-mono">{job.signal}</span>
    {/if}
  </div>

  {#if job.error}
    <p class="bg-job-error">{job.error}</p>
  {/if}

  <div class="bg-job-actions">
    <Button
      variant="text"
      size="compact"
      aria-expanded={logOpen}
      onclick={toggleLog}
      >{logOpen ? copy.backgroundJobsHideLog : copy.backgroundJobsShowLog}</Button
    >
    {#if active}
      {#if confirmStop}
        <Button
          variant="secondary"
          size="compact"
          disabled={stopping}
          onclick={() => (confirmStop = false)}
          >{copy.backgroundJobsStopCancel}</Button
        >
        <Button
          variant="secondary"
          size="compact"
          danger
          disabled={stopping}
          onclick={() => void stopJob()}
          >{stopping
            ? copy.backgroundJobsStopping
            : copy.backgroundJobsStopConfirm}</Button
        >
      {:else}
        <Button
          variant="text"
          size="compact"
          danger
          onclick={() => {
            stopError = "";
            confirmStop = true;
          }}>{copy.backgroundJobsStop}</Button
        >
      {/if}
    {/if}
  </div>

  {#if stopError}
    <p class="bg-job-action-error" role="alert">{stopError}</p>
  {/if}

  {#if logOpen}
    <div class="bg-job-log-wrap">
      <div class="bg-job-log-head">
        <span>{copy.backgroundJobsLogTitle}</span>
        <Button
          variant="text"
          size="compact"
          disabled={logLoading}
          onclick={() => void fetchLog()}
        >
          <Refresh size={13} aria-hidden="true" />
          {logLoading
            ? copy.backgroundJobsLogLoading
            : copy.backgroundJobsRefreshLog}
        </Button>
      </div>
      {#if logError}
        <p class="bg-job-error" role="alert"
          >{copy.backgroundJobsLogFailed}: {logError}</p
        >
      {:else if logLoading && !logLoaded}
        <p class="bg-job-log-empty" role="status"
          >{copy.backgroundJobsLogLoading}</p
        >
      {:else if !logContent}
        <p class="bg-job-log-empty">{copy.backgroundJobsLogEmpty}</p>
      {:else}
        {#if logView.progress}
          <div
            class="bg-job-progress"
            data-complete={logView.progress.percent >= 100 || undefined}
          >
            <div class="bg-job-progress-head">
              <span>{copy.backgroundJobsLogProgress}</span>
              <span class="bg-job-progress-percent"
                >{logView.progress.percent}%</span
              >
            </div>
            <div
              class="bg-job-progress-track"
              role="progressbar"
              aria-label={copy.backgroundJobsLogProgress}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={logView.progress.percent}
            >
              <span
                class="bg-job-progress-fill"
                style:transform={`scaleX(${Math.max(
                  0,
                  Math.min(1, logView.progress.percent / 100),
                )})`}
              ></span>
            </div>
            <div class="bg-job-progress-meta">
              <span
                >{copy.backgroundJobsLogReceived
                  .replace("{received}", logView.progress.received)
                  .replace("{total}", logView.progress.total)}</span
              >
              {#if logView.progress.speed}
                <span
                  >{copy.backgroundJobsLogSpeed.replace(
                    "{speed}",
                    logView.progress.speed,
                  )}</span
                >
              {/if}
              {#if logView.progress.remaining}
                <span
                  >{copy.backgroundJobsLogRemaining.replace(
                    "{remaining}",
                    logView.progress.remaining,
                  )}</span
                >
              {/if}
            </div>
          </div>
        {/if}
        {#if logView.text}
          <pre class="bg-job-log">{logView.text}</pre>
        {:else if !logView.progress}
          <p class="bg-job-log-empty">{copy.backgroundJobsLogEmpty}</p>
        {/if}
        {#if logTruncated}
          <p class="bg-job-log-note">{copy.backgroundJobsLogTruncated}</p>
        {/if}
      {/if}
    </div>
  {/if}
</li>
