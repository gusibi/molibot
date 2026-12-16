<script lang="ts">
  import { onMount } from "svelte";
  import CaretRight from "reicon-svelte/icons/CaretRight";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import InfoCircle from "reicon-svelte/icons/InfoCircle";
  import XCircle from "reicon-svelte/icons/XCircle";
  import { ACTIVITY_TOOL_ICONS } from "./activityIcons";
  import type { DesktopConversationActivity } from "@molibot/desktop-contract";
  import { html as renderDiffHtml } from "diff2html";
  import type { Translation } from "../i18n";
  import CodeViewer from "../projects/CodeViewer.svelte";
  import { activityPreview, activityToolIcon, classifyActivityBody, formatActivityMetadata } from "./activityView";
  import { retryActivityLabel } from "./retryPresentation";
  import { desktopComputerUseScreenshotUrl } from "../api";

  export let activity: DesktopConversationActivity;
  export let copy: Translation;
  export let onOpenPath: ((path: string, mutates: boolean) => void) | null = null;
  export let endpoint = "";

  let expanded = false;
  let screenshotFailed = false;
  let screenshotKey = "";
  let now = Date.now();
  onMount(() => {
    if (activity.state !== "running") return;
    const timer = setInterval(() => {
      if (activity.state === "running") now = Date.now();
      else clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  });
  $: body = classifyActivityBody(activity);
  $: metadata = formatActivityMetadata(activity.state === "running" && activity.startedAt
    ? { ...activity, durationMs: Math.max(0, now - Date.parse(activity.startedAt)) }
    : activity);
  $: rawBodyContent = body?.kind === "diff" ? (body.diff ?? "") : (body?.content ?? "");
  $: preview = activityPreview(rawBodyContent);
  $: bodyContent = activity.state === "running" ? rawBodyContent.split("\n").slice(-12).join("\n") : expanded ? rawBodyContent : preview.content;
  $: ToolIcon = ACTIVITY_TOOL_ICONS[activityToolIcon(activity)];
  $: isRetry = activity.kind === "retry" || activity.tool === "retry";
  $: retryLabel = retryActivityLabel(activity, copy);
  $: computerUse = activity.computerUse;
  $: if (screenshotKey !== activity.key) {
    screenshotKey = activity.key;
    screenshotFailed = false;
  }
  $: screenshotUrl = computerUse?.screenshot && endpoint
    ? desktopComputerUseScreenshotUrl(endpoint, activity.key, activity.finishedAt ?? activity.startedAt ?? "")
    : "";
  $: hasDetail = Boolean(body || computerUse);

  const STATUS_ICONS = {
    success: CheckCircle,
    error: XCircle,
    other: InfoCircle
  } as const;

  function statusIcon(state: DesktopConversationActivity["state"]): (typeof STATUS_ICONS)[keyof typeof STATUS_ICONS] {
    if (state === "success") return STATUS_ICONS.success;
    if (state === "error") return STATUS_ICONS.error;
    return STATUS_ICONS.other;
  }

  function diffHtml(diff: string): string {
    return renderDiffHtml(diff, {
      drawFileList: false,
      outputFormat: "line-by-line",
      matching: "lines",
      renderNothingWhenEmpty: false
    });
  }
</script>

{#if isRetry}
  <div class="process-timeline-entry process-timeline-retry" data-state={activity.state} role="listitem">
    <details class="process-retry-pill" open={!activity.retry && activity.state === "error" || expanded}>
      <summary class="process-retry-summary">
        <span class="process-retry-title">
          <ToolIcon class={activity.state === "running" ? "process-tool-icon process-retry-icon-running" : "process-tool-icon"} size={14} aria-hidden="true" />
          <span class="process-retry-label-text">{retryLabel}</span>
        </span>
        {#if metadata.length}<small>{metadata.join(" · ")}</small>{/if}
        <CaretRight class="process-retry-caret" size={14} aria-hidden="true" />
      </summary>
      {#if body}
        <div class="run-activity-body process-retry-body">
          {#if activity.retry?.model}<p>{activity.retry.model}</p>{/if}
          <pre>{bodyContent}</pre>
        </div>
      {/if}
    </details>
  </div>
{:else}
  <div class="process-timeline-entry process-timeline-tool" data-state={activity.state} role="listitem">
    {#if activity.state === "running"}
      <div class="timeline-wave-node" aria-hidden="true">
        <span class="timeline-wave-bar"></span>
        <span class="timeline-wave-bar"></span>
        <span class="timeline-wave-bar"></span>
      </div>
    {:else}
      {@const StatusIcon = statusIcon(activity.state)}
      <StatusIcon weight="Filled" size={14} aria-hidden="true" />
    {/if}
    {#if hasDetail}
      <details class="process-tool-detail" open={activity.state === "error" || activity.state === "running" || Boolean(computerUse?.screenshot)}>
        <summary>
          <span class="process-tool-title">
            <ToolIcon class={activity.state === "running" ? "process-tool-icon process-tool-running" : "process-tool-icon"} size={14} aria-hidden="true" />
            <span class="process-tool-label-text">{activity.label}</span>
          </span>
          {#if metadata.length}<small>{metadata.join(" · ")}</small>{/if}
          <CaretRight size={14} aria-hidden="true" />
        </summary>
        <div class="run-activity-body">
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
        </div>
      </details>
    {:else if !hasDetail}
      <div class="process-tool-row">
        <span class="process-timeline-label">
          <ToolIcon class={activity.state === "running" ? "process-tool-icon process-tool-running" : "process-tool-icon"} size={14} aria-hidden="true" />
          <span class="process-tool-label-text">{activity.label}</span>
        </span>
        {#if metadata.length}<small>{metadata.join(" · ")}</small>{/if}
      </div>
    {/if}
  </div>
{/if}
