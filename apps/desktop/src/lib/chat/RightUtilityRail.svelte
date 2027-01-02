<script lang="ts">
  import BookOpen from "reicon-svelte/icons/BookOpen";
  import Compass from "reicon-svelte/icons/Compass";
  import Database from "reicon-svelte/icons/Database";
  import Folder from "reicon-svelte/icons/Folder";
  import Gear from "reicon-svelte/icons/Gear";
  import Grid from "reicon-svelte/icons/Grid";
  import History from "reicon-svelte/icons/History";
  import ListCheck3 from "reicon-svelte/icons/ListCheck3";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import Tasks from "reicon-svelte/icons/Tasks";
  import type { Translation } from "../i18n";

  export type RightRailPanel =
    | "momoStatus"
    | "momoSearch"
    | "momoMemory"
    | "momoData"
    | "momoSettings"
    | "momoConversations"
    | "history"
    | "plan"
    | "activity"
    | "files"
    | "miniapps";

  let {
    activePanel = null,
    showMomoStatus = false,
    showMomoConversations = false,
    showMomoSearch = false,
    showMomoMemory = false,
    showMomoData = false,
    showMomoSettings = false,
    momoActiveCount = 0,
    showHistory = false,
    showPlan = false,
    showActivity = false,
    showFiles = false,
    showMiniApps = false,
    showGeneralTools = true,
    planActiveCount = 0,
    activityActiveCount = 0,
    filesCount = 0,
    filesUnread = false,
    locale = "zh-CN",
    copy,
    onSelect
  }: {
    activePanel?: RightRailPanel | null;
    showMomoStatus?: boolean;
    showMomoConversations?: boolean;
    showMomoSearch?: boolean;
    showMomoMemory?: boolean;
    showMomoData?: boolean;
    showMomoSettings?: boolean;
    momoActiveCount?: number;
    showHistory?: boolean;
    showPlan?: boolean;
    showActivity?: boolean;
    showFiles?: boolean;
    showMiniApps?: boolean;
    /** Conversation workspaces hide their rail group on the standalone MOMO surface. */
    showGeneralTools?: boolean;
    planActiveCount?: number;
    activityActiveCount?: number;
    filesCount?: number;
    filesUnread?: boolean;
    locale?: "zh-CN" | "en";
    copy: Translation;
    onSelect: (panel: RightRailPanel, trigger?: HTMLElement) => void;
  } = $props();

  const zh = $derived(locale === "zh-CN");
  const momoStatusLabel = $derived(copy.superMomoStatusTitle);
  const momoConversationsLabel = $derived(copy.superMomoConversationsTitle);
  const momoSearchLabel = $derived(copy.superMomoSearchTab);
  const momoMemoryLabel = $derived(copy.superMomoMemoryTab);
  const momoDataLabel = $derived(copy.superMomoDataTab);
  const momoSettingsLabel = $derived(copy.superMomoSettingsTab);
  const historyLabel = $derived(zh ? "对话历史" : "History");
  const planLabel = $derived(zh ? "任务计划" : copy.planBoardTitle);
  const activityLabel = $derived(copy.activitySummaryLabel);
  const filesLabel = $derived(copy.files);
  const miniAppsLabel = $derived(copy.miniAppsNav);
  const hasMomoPanels = $derived(
    showMomoStatus || showMomoConversations || showMomoSearch || showMomoMemory || showMomoData || showMomoSettings
  );

  function formatBadge(count: number): string {
    return count > 99 ? "99+" : String(count);
  }
</script>

<nav
  class="right-utility-rail"
  aria-label={zh ? "右侧工具面板" : "Utility panels"}
>
  {#if hasMomoPanels}
    <div class="right-utility-rail-group">
      {#if showMomoStatus}
        <button
          type="button"
          class="right-rail-btn"
          class:active={activePanel === "momoStatus"}
          data-has-activity={momoActiveCount > 0 || undefined}
          aria-pressed={activePanel === "momoStatus"}
          aria-label={momoStatusLabel}
          title={momoStatusLabel}
          onclick={(event) => onSelect("momoStatus", event.currentTarget)}
        >
          <Compass size={16} aria-hidden="true" />
          {#if momoActiveCount > 0}
            <span class="right-rail-badge tnum">{formatBadge(momoActiveCount)}</span>
          {/if}
        </button>
      {/if}

      {#if showMomoConversations}
        <button
          type="button"
          class="right-rail-btn"
          class:active={activePanel === "momoConversations"}
          aria-pressed={activePanel === "momoConversations"}
          aria-label={momoConversationsLabel}
          title={momoConversationsLabel}
          onclick={(event) => onSelect("momoConversations", event.currentTarget)}
        >
          <History size={16} aria-hidden="true" />
        </button>
      {/if}

      {#if showMomoSearch}
        <button
          type="button"
          class="right-rail-btn"
          class:active={activePanel === "momoSearch"}
          aria-pressed={activePanel === "momoSearch"}
          aria-label={momoSearchLabel}
          title={momoSearchLabel}
          onclick={(event) => onSelect("momoSearch", event.currentTarget)}
        >
          <Magnifier size={16} aria-hidden="true" />
        </button>
      {/if}

      {#if showMomoMemory}
        <button
          type="button"
          class="right-rail-btn"
          class:active={activePanel === "momoMemory"}
          aria-pressed={activePanel === "momoMemory"}
          aria-label={momoMemoryLabel}
          title={momoMemoryLabel}
          onclick={(event) => onSelect("momoMemory", event.currentTarget)}
        >
          <BookOpen size={16} aria-hidden="true" />
        </button>
      {/if}

      {#if showMomoData}
        <button
          type="button"
          class="right-rail-btn"
          class:active={activePanel === "momoData"}
          aria-pressed={activePanel === "momoData"}
          aria-label={momoDataLabel}
          title={momoDataLabel}
          onclick={(event) => onSelect("momoData", event.currentTarget)}
        >
          <Database size={16} aria-hidden="true" />
        </button>
      {/if}

      {#if showMomoSettings}
        <button
          type="button"
          class="right-rail-btn"
          class:active={activePanel === "momoSettings"}
          aria-pressed={activePanel === "momoSettings"}
          aria-label={momoSettingsLabel}
          title={momoSettingsLabel}
          onclick={(event) => onSelect("momoSettings", event.currentTarget)}
        >
          <Gear size={16} aria-hidden="true" />
        </button>
      {/if}
    </div>
  {/if}

  {#if showGeneralTools}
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
  {/if}
</nav>
