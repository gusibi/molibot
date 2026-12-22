<script lang="ts">
  import { Popover } from "bits-ui";
  import AgentAvatar from "../components/ui/AgentAvatar.svelte";
  import TerminalSquare from "reicon-svelte/icons/TerminalSquare";
  import ListCheck3 from "reicon-svelte/icons/ListCheck3";
  import Cpu from "reicon-svelte/icons/Cpu";
  import ChevronRight from "reicon-svelte/icons/ChevronRight";
  import { translator } from "../i18n";
  import {
    backgroundJobsHeader,
    subagentEmblemTone,
    type ActivityInspectorTab
  } from "./backgroundJobsHeader";
  import { windowHeader } from "./windowHeader";

  /**
   * The content card's identity row: the Agent's avatar, its name, the
   * conversation (or page) title, the channel it belongs to, and the page's
   * action row — all on one line inside the card's own surface, so the window has
   * one content surface instead of a background band with a floating card under
   * it (DESIGN.md). Pages publish this content through `ChatHeader`; this
   * component only renders whatever the mounted page published.
   */
  let {
    locale = "zh-CN",
    hideActivityTrigger = false
  }: {
    locale?: "zh-CN" | "en";
    hideActivityTrigger?: boolean;
  } = $props();

  let popoverOpen = $state(false);
  const copy = $derived(translator(locale));

  function formatSummaryLine(working: number, completed: number, failed: number): string {
    const parts: string[] = [];
    if (working > 0) parts.push(copy.activityCountWorking.replace("{count}", String(working)));
    if (completed > 0) parts.push(copy.activityCountCompleted.replace("{count}", String(completed)));
    if (failed > 0) parts.push(copy.activityCountFailed.replace("{count}", String(failed)));
    return parts.join(" · ");
  }

  function openTab(tab: ActivityInspectorTab): void {
    popoverOpen = false;
    $backgroundJobsHeader.onOpenTab?.(tab);
  }
</script>

{#if $windowHeader.title}
  <header
    class="chat-session-head"
    data-theme-region="header"
    data-tauri-drag-region
  >
    <AgentAvatar
      name={$windowHeader.agentLabel || $windowHeader.title}
      src={$windowHeader.agentAvatar}
    />
    <div class="chat-session-head-text" data-tauri-drag-region>
      {#if $windowHeader.agentLabel}
        {#if $windowHeader.onAgentClick}
          <button
            type="button"
            class="chat-session-head-agent"
            title={locale === "zh-CN"
              ? `打开 ${$windowHeader.agentLabel} 首页`
              : `Open ${$windowHeader.agentLabel} home`}
            aria-label={locale === "zh-CN"
              ? `打开 ${$windowHeader.agentLabel} 首页`
              : `Open ${$windowHeader.agentLabel} home`}
            onclick={$windowHeader.onAgentClick}
            >{$windowHeader.agentLabel}</button
          >
        {:else}
          <span class="chat-session-head-agent" title={$windowHeader.agentLabel}
            >{$windowHeader.agentLabel}</span
          >
        {/if}
        <span class="chat-session-head-sep" aria-hidden="true">/</span>
      {/if}
      <span
        class="chat-session-head-title"
        title={$windowHeader.title}
        data-tauri-drag-region>{$windowHeader.title}</span
      >
      {#if $windowHeader.subtitle}
        <span class="chat-session-head-sub" title={$windowHeader.subtitle}
          >{$windowHeader.subtitle}</span
        >
      {/if}
      {#if $windowHeader.sourceLabel}
        <span
          class="chat-session-head-source"
          title={$windowHeader.sourceLabel}
          >{$windowHeader.sourceLabel}</span
        >
      {/if}
    </div>
    {#if $windowHeader.actions}
      <div class="chat-session-head-actions">
        {@render $windowHeader.actions()}
      </div>
    {/if}
    {#if !hideActivityTrigger && $backgroundJobsHeader.visible && $backgroundJobsHeader.onOpenTab}
      <Popover.Root bind:open={popoverOpen}>
        <Popover.Trigger
          class="activity-header-trigger"
          data-active={$backgroundJobsHeader.activeCount > 0 || undefined}
          data-open={popoverOpen || $backgroundJobsHeader.inspectorOpen || undefined}
          title={$backgroundJobsHeader.label || copy.activitySummaryLabel}
          aria-label={$backgroundJobsHeader.label || copy.activitySummaryLabel}
        >
          <ListCheck3 size={16} aria-hidden="true" />
          {#if $backgroundJobsHeader.activeCount > 0}
            <span class="activity-header-dot" aria-hidden="true"></span>
            <span class="activity-header-count tnum">{$backgroundJobsHeader.activeCount}</span>
          {/if}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            class="activity-summary-popover"
            align="end"
            sideOffset={8}
          >
            {#if $backgroundJobsHeader.subagents.total === 0 && $backgroundJobsHeader.jobs.total === 0}
              <p class="activity-summary-empty">{copy.activityPopoverEmpty}</p>
            {:else}
              {#if $backgroundJobsHeader.subagents.total > 0}
                <button
                  type="button"
                  class="activity-summary-section"
                  onclick={() => openTab("subagents")}
                >
                  <span class="activity-summary-section-head">
                    <span class="activity-summary-section-label">{copy.activitySubagentsTitle}</span>
                    <ChevronRight class="activity-summary-chevron" size={14} aria-hidden="true" />
                  </span>
                  <span class="activity-summary-section-row">
                    <span class="activity-summary-emblems" aria-hidden="true">
                      {#each $backgroundJobsHeader.subagents.names.slice(0, 3) as name, index (`${name}-${index}`)}
                        <span class="activity-emblem-mini" data-tone={subagentEmblemTone(name)}>
                          <Cpu size={12} />
                        </span>
                      {/each}
                    </span>
                    <span class="activity-summary-meta tnum">
                      {formatSummaryLine(
                        $backgroundJobsHeader.subagents.working,
                        $backgroundJobsHeader.subagents.completed,
                        $backgroundJobsHeader.subagents.failed
                      )}
                    </span>
                  </span>
                </button>
              {/if}
              {#if $backgroundJobsHeader.jobs.total > 0}
                <button
                  type="button"
                  class="activity-summary-section"
                  onclick={() => openTab("jobs")}
                >
                  <span class="activity-summary-section-head">
                    <span class="activity-summary-section-label">{copy.backgroundJobsTitle}</span>
                    <ChevronRight class="activity-summary-chevron" size={14} aria-hidden="true" />
                  </span>
                  <span class="activity-summary-section-row">
                    <span
                      class="activity-emblem-mini"
                      data-tone={$backgroundJobsHeader.jobs.active > 0 ? "accent" : $backgroundJobsHeader.jobs.failed > 0 ? "warning" : "online"}
                      data-active={$backgroundJobsHeader.jobs.active > 0 || undefined}
                      aria-hidden="true"
                    >
                      <TerminalSquare size={12} />
                    </span>
                    <span class="activity-summary-meta tnum">
                      {formatSummaryLine(
                        $backgroundJobsHeader.jobs.active,
                        $backgroundJobsHeader.jobs.completed,
                        $backgroundJobsHeader.jobs.failed
                      )}
                    </span>
                  </span>
                </button>
              {/if}
            {/if}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    {/if}
  </header>
{/if}
