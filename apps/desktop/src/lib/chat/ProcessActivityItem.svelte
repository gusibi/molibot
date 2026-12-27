<script lang="ts">
  import { onDestroy } from "svelte";
  import Check from "reicon-svelte/icons/Check";
  import Copy from "reicon-svelte/icons/Copy";
  import { ACTIVITY_TOOL_ICONS } from "./activityIcons";
  import type { DesktopConversationActivity } from "@molibot/desktop-contract";
  import { html as renderDiffHtml } from "diff2html";
  import type { Translation } from "../i18n";
  import CodeViewer from "../projects/CodeViewer.svelte";
  import {
    activityPreview,
    activityToolIcon,
    classifyActivityBody,
    formatActivityStats
  } from "./activityView";
  import { retryActivityLabel } from "./retryPresentation";
  import { desktopComputerUseScreenshotUrl } from "../api";
  import ToolCallCard from "./ToolCallCard.svelte";
  import { activityDurationMs, toolCallName, toolCallSummary } from "./toolCallCard";

  let {
    activity,
    copy,
    onOpenPath = null,
    endpoint = ""
  }: {
    activity: DesktopConversationActivity;
    copy: Translation;
    onOpenPath?: ((path: string, mutates: boolean) => void) | null;
    endpoint?: string;
  } = $props();

  let expanded = $state(false);
  let screenshotFailed = $state(false);
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let screenshotKey = $state<string>();

  const body = $derived(classifyActivityBody(activity));
  const stats = $derived(formatActivityStats(activity));
  const rawBodyContent = $derived(body?.kind === "diff" ? (body.diff ?? "") : (body?.content ?? ""));
  const preview = $derived(activityPreview(rawBodyContent));
  const bodyContent = $derived(activity.state === "running" ? rawBodyContent.split("\n").slice(-12).join("\n") : expanded ? rawBodyContent : preview.content);
  const Icon = $derived(ACTIVITY_TOOL_ICONS[activityToolIcon(activity)]);
  const isRetry = $derived(activity.kind === "retry" || activity.tool === "retry");
  const retryLabel = $derived(retryActivityLabel(activity, copy));
  const computerUse = $derived(activity.computerUse);
  const toolName = $derived(toolCallName(activity));
  const toolSummary = $derived(toolCallSummary(activity, toolName));
  const toolDuration = $derived(activityDurationMs(activity));
  const hasDetail = $derived(Boolean(body || computerUse || stats.length));
  const autoOpen = $derived(activity.state === "error" || activity.state === "running" || Boolean(computerUse?.screenshot));
  const screenshotUrl = $derived(computerUse?.screenshot && endpoint
    ? desktopComputerUseScreenshotUrl(endpoint, activity.key, activity.finishedAt ?? activity.startedAt ?? "")
    : "");

  $effect(() => {
    if (screenshotKey === activity.key) return;
    screenshotKey = activity.key;
    screenshotFailed = false;
    expanded = false;
    copied = false;
  });

  onDestroy(() => {
    if (copyTimer) clearTimeout(copyTimer);
  });

  function diffHtml(diff: string): string {
    return renderDiffHtml(diff, {
      drawFileList: false,
      outputFormat: "line-by-line",
      matching: "lines",
      renderNothingWhenEmpty: false
    });
  }

  async function copyResult(): Promise<void> {
    if (!rawBodyContent) return;
    try {
      await navigator.clipboard.writeText(rawBodyContent);
    } catch {
      return;
    }
    copied = true;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied = false;
    }, 1400);
  }
</script>

{#snippet resultBody()}
  <div class="tool-card-section-head">
    <span class="tool-card-section-label">{copy.toolCallResult}</span>
    {#if stats.length}<span class="tool-card-stats">{stats.join(" · ")}</span>{/if}
    {#if rawBodyContent.trim()}
      <button
        type="button"
        class="tool-card-copy"
        data-copied={copied ? "" : undefined}
        aria-label={copied ? copy.copied : copy.toolCallCopyResult}
        title={copied ? copy.copied : copy.toolCallCopyResult}
        onclick={() => void copyResult()}
      >
        {#if copied}<Check size={14} aria-hidden="true" />{:else}<Copy size={14} aria-hidden="true" />{/if}
      </button>
    {/if}
  </div>
  {#if computerUse}
    <div class="process-computer-use" data-engine={computerUse.engineId}>
      <div class="process-computer-use-head">
        <span class="process-computer-use-engine">{computerUse.engineName}</span>
        {#if computerUse.task}<span class="process-computer-use-task">{computerUse.task}</span>{/if}
      </div>
      {#if computerUse.detail}
        <pre class="process-computer-use-code">{computerUse.detail}</pre>
      {/if}
      {#if screenshotUrl && !screenshotFailed}
        <figure class="process-computer-use-shot">
          <img src={screenshotUrl} alt={copy.computerUseScreenshotAlt} loading="lazy" onerror={() => screenshotFailed = true} />
        </figure>
      {/if}
    </div>
  {/if}
  {#if body && body.kind === "diff" && body.diff}
    <div class="project-diff-preview run-activity-diff">{@html diffHtml(bodyContent)}</div>
  {:else if body && (body.kind === "code" || body.kind === "json")}
    <div class="run-activity-viewer">
      <CodeViewer content={bodyContent} filePath={body.kind === "json" ? `${activity.key}.json` : (body.filePath ?? "")} {copy} />
    </div>
  {:else if body && body.kind === "terminal"}
    <pre class="run-activity-terminal">{bodyContent}</pre>
  {:else if body}
    <pre>{bodyContent}</pre>
  {/if}
  {#if preview.truncated}
    <div class="run-activity-more">
      {#if activity.paths?.[0] && onOpenPath}
        <button type="button" onclick={() => onOpenPath?.(activity.paths![0], activity.mutates === true)}>{copy.runActivityOpenFile}</button>
      {/if}
      <button type="button" aria-expanded={expanded} onclick={() => expanded = !expanded}>{expanded ? copy.collapseMessage : copy.expandMessage}</button>
    </div>
  {/if}
{/snippet}

{#if isRetry}
  <div class="process-timeline-entry process-timeline-retry" data-state={activity.state} role="listitem">
    <ToolCallCard
      class="process-retry-pill"
      summary={retryLabel}
      icon={Icon}
      status={activity.state}
      startedAt={activity.startedAt}
      durationMs={toolDuration}
      open={(!activity.retry && activity.state === "error") || expanded}
      expandable={Boolean(body)}
      {copy}
    >
      {#if activity.retry?.model}<p class="process-retry-model">{activity.retry.model}</p>{/if}
      <pre>{bodyContent}</pre>
    </ToolCallCard>
  </div>
{:else}
  <div class="process-timeline-entry process-timeline-tool" data-state={activity.state} role="listitem">
    <ToolCallCard
      name={toolName}
      summary={toolSummary}
      icon={Icon}
      status={activity.state}
      startedAt={activity.startedAt}
      durationMs={toolDuration}
      open={autoOpen}
      expandable={hasDetail}
      {copy}
    >
      {@render resultBody()}
    </ToolCallCard>
  </div>
{/if}
