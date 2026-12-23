<script lang="ts">
  import Folder from "reicon-svelte/icons/Folder";
  import Grid from "reicon-svelte/icons/Grid";
  import History from "reicon-svelte/icons/History";
  import ListCheck3 from "reicon-svelte/icons/ListCheck3";
  import Tasks from "reicon-svelte/icons/Tasks";
  import type { Translation } from "../i18n";

  export type RightRailPanel =
    | "history"
    | "plan"
    | "activity"
    | "files"
    | "miniapps";

  let {
    activePanel = null,
    showHistory = false,
    showPlan = false,
    showActivity = false,
    showFiles = false,
    showMiniApps = false,
    planActiveCount = 0,
    activityActiveCount = 0,
    filesCount = 0,
    filesUnread = false,
    locale = "zh-CN",
    copy,
    onSelect
  }: {
    activePanel?: RightRailPanel | null;
    showHistory?: boolean;
    showPlan?: boolean;
    showActivity?: boolean;
    showFiles?: boolean;
    showMiniApps?: boolean;
    planActiveCount?: number;
    activityActiveCount?: number;
    filesCount?: number;
    filesUnread?: boolean;
    locale?: "zh-CN" | "en";
    copy: Translation;
    onSelect: (panel: RightRailPanel) => void;
  } = $props();

  const zh = $derived(locale === "zh-CN");
  const historyLabel = $derived(zh ? "对话历史" : "History");
  const planLabel = $derived(zh ? "任务计划" : copy.planBoardTitle);
  const activityLabel = $derived(copy.activitySummaryLabel);
  const filesLabel = $derived(copy.files);
  const miniAppsLabel = $derived(copy.miniAppsNav);

  function formatBadge(count: number): string {
    return count > 99 ? "99+" : String(count);
  }
</script>

<nav
  class="right-utility-rail"
  aria-label={zh ? "右侧工具面板" : "Utility panels"}
>
  <div class="right-utility-rail-group">
    {#if showFiles}
      <button
        type="button"
        class="right-rail-btn"
        class:active={activePanel === "files"}
        data-has-activity={filesUnread || undefined}
        aria-pressed={activePanel === "files"}
        aria-label={filesLabel}
        title={filesLabel}
        onclick={() => onSelect("files")}
      >
        <Folder size={16} aria-hidden="true" />
        {#if filesCount > 0}
          <span class="right-rail-badge tnum" class:muted={!filesUnread}>{formatBadge(filesCount)}</span>
        {/if}
      </button>
    {/if}

    {#if showPlan}
      <button
        type="button"
        class="right-rail-btn"
        class:active={activePanel === "plan"}
        data-has-activity={planActiveCount > 0 || undefined}
        aria-pressed={activePanel === "plan"}
        aria-label={planLabel}
        title={planLabel}
        onclick={() => onSelect("plan")}
      >
        <Tasks size={16} aria-hidden="true" />
        {#if planActiveCount > 0}
          <span class="right-rail-badge tnum">{formatBadge(planActiveCount)}</span>
        {/if}
      </button>
    {/if}

    {#if showActivity}
      <button
        type="button"
        class="right-rail-btn"
        class:active={activePanel === "activity"}
        data-has-activity={activityActiveCount > 0 || undefined}
        aria-pressed={activePanel === "activity"}
        aria-label={activityLabel}
        title={activityLabel}
        onclick={() => onSelect("activity")}
      >
        <ListCheck3 size={16} aria-hidden="true" />
        {#if activityActiveCount > 0}
          <span class="right-rail-dot" aria-hidden="true"></span>
          <span class="right-rail-badge tnum">{formatBadge(activityActiveCount)}</span>
        {/if}
      </button>
    {/if}

    {#if showMiniApps}
      <button
        type="button"
        class="right-rail-btn"
        class:active={activePanel === "miniapps"}
        aria-pressed={activePanel === "miniapps"}
        aria-label={miniAppsLabel}
        title={miniAppsLabel}
        onclick={() => onSelect("miniapps")}
      >
        <Grid size={16} aria-hidden="true" />
      </button>
    {/if}

    {#if showHistory}
      <button
        type="button"
        class="right-rail-btn"
        class:active={activePanel === "history"}
        aria-pressed={activePanel === "history"}
        aria-label={historyLabel}
        title={historyLabel}
        onclick={() => onSelect("history")}
      >
        <History size={16} aria-hidden="true" />
      </button>
    {/if}
  </div>
</nav>
