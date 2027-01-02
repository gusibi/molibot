<script lang="ts">
  import type { DesktopKanbanBoardItem } from "@molibot/desktop-contract";
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import Layers from "reicon-svelte/icons/Layers";
  import Loader from "reicon-svelte/icons/Loader";
  import Refresh from "reicon-svelte/icons/Refresh";
  import X from "reicon-svelte/icons/X";
  import { loadDesktopKanbanBoard } from "../api";
  import type { Translation } from "../i18n";
  import PlanCard from "./PlanCard.svelte";
  import { sessionPlanInspector } from "./sessionPlanUi";

  type PlanStageTab = "doing" | "todo" | "done";

  let {
    copy,
    locale = "zh-CN",
    endpoint = "",
    onClose,
    onOpenPlanBoard = null,
    onSelectPlan = null,
    motionClosing = false,
    onMotionEnd = () => {}
  }: {
    copy: Translation;
    locale?: "zh-CN" | "en";
    endpoint?: string;
    onClose: () => void;
    onOpenPlanBoard?: (() => void) | null;
    onSelectPlan?: ((item: DesktopKanbanBoardItem) => void) | null;
    motionClosing?: boolean;
    onMotionEnd?: (event: TransitionEvent) => void;
  } = $props();

  const zh = $derived(locale === "zh-CN");
  let items = $state<DesktopKanbanBoardItem[]>([]);
  let loading = $state(false);
  let error = $state("");
  let activeTab = $state<PlanStageTab>("doing");
  let tabTouched = $state(false);
  let loadedEndpoint = $state("");
  let seq = 0;

  const doingItems = $derived(items.filter((item) => item.stage === "doing"));
  const todoItems = $derived(items.filter((item) => item.stage === "todo"));
  const doneItems = $derived(items.filter((item) => item.stage === "done"));
  const visibleItems = $derived(
    activeTab === "doing"
      ? doingItems
      : activeTab === "todo"
        ? todoItems
        : doneItems
  );

  async function refreshBoard(): Promise<void> {
    if (!endpoint) return;
    const currentSeq = ++seq;
    loading = true;
    error = "";
    try {
      const page = await loadDesktopKanbanBoard(endpoint, { limit: 60 });
      if (currentSeq !== seq) return;
      items = page.items;
      if (!tabTouched) {
        if (page.items.some((item) => item.stage === "doing")) {
          activeTab = "doing";
        } else if (page.items.some((item) => item.stage === "todo")) {
          activeTab = "todo";
        } else if (page.items.some((item) => item.stage === "done")) {
          activeTab = "done";
        } else {
          activeTab = "doing";
        }
      }
    } catch (cause) {
      if (currentSeq !== seq) return;
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (currentSeq === seq) loading = false;
    }
  }

  $effect(() => {
    if (!endpoint || endpoint === loadedEndpoint) return;
    loadedEndpoint = endpoint;
    void refreshBoard();
  });

  function selectTab(next: PlanStageTab): void {
    tabTouched = true;
    activeTab = next;
  }

  function progressLabel(item: DesktopKanbanBoardItem): string {
    if (item.progress && item.progress.total > 0) {
      return zh
        ? `步骤 ${item.progress.completed}/${item.progress.total}`
        : `Steps ${item.progress.completed}/${item.progress.total}`;
    }
    if (item.checklist && item.checklist.checkedTotal > 0) {
      return zh
        ? `清单 ${item.checklist.doneChecked}/${item.checklist.checkedTotal}`
        : `Checklist ${item.checklist.doneChecked}/${item.checklist.checkedTotal}`;
    }
    return item.executorLabel || "";
  }
</script>

<aside
  class="session-plan-inspector"
  class:motion-closing={motionClosing}
  aria-label={zh ? "任务计划" : copy.planBoardTitle}
  ontransitionend={onMotionEnd}
>
  <header class="file-panel-head">
    <div class="inspector-head-title">
      <Layers size={15} aria-hidden="true" />
      <strong>{zh ? "任务计划" : copy.planBoardTitle}</strong>
    </div>
    <div class="inspector-head-actions">
      {#if endpoint}
        <button
          type="button"
          class="icon-button"
          aria-label={copy.backgroundJobsRefresh}
          title={copy.backgroundJobsRefresh}
          disabled={loading}
          onclick={() => void refreshBoard()}
        >
          <Refresh size={15} aria-hidden="true" />
        </button>
      {/if}
      <button
        type="button"
        class="icon-button"
        aria-label={copy.closePanel}
        title={copy.closePanel}
        onclick={onClose}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  </header>

  <div class="plan-inspector-tabs" role="tablist" aria-label={zh ? "计划状态筛选" : "Plan stage filter"}>
    <button
      type="button"
      role="tab"
      class="plan-inspector-tab"
      class:active={activeTab === "doing"}
      aria-selected={activeTab === "doing"}
      onclick={() => selectTab("doing")}
    >
      <span>{zh ? "进行中" : "Doing"}</span>
      <span class="plan-inspector-tab-count tnum">{doingItems.length}</span>
    </button>
    <button
      type="button"
      role="tab"
      class="plan-inspector-tab"
      class:active={activeTab === "todo"}
      aria-selected={activeTab === "todo"}
      onclick={() => selectTab("todo")}
    >
      <span>{zh ? "待办" : "To Do"}</span>
      <span class="plan-inspector-tab-count tnum">{todoItems.length}</span>
    </button>
    <button
      type="button"
      role="tab"
      class="plan-inspector-tab"
      class:active={activeTab === "done"}
      aria-selected={activeTab === "done"}
      onclick={() => selectTab("done")}
    >
      <span>{zh ? "已完成" : "Done"}</span>
      <span class="plan-inspector-tab-count tnum">{doneItems.length}</span>
    </button>
  </div>

  <div class="plan-inspector-body">
    {#if $sessionPlanInspector}
      <div class="plan-inspector-live">
        <PlanCard
          plan={$sessionPlanInspector.plan}
          {copy}
          inInspector
          onResolve={(decision) => {
            if (decision === "complete") $sessionPlanInspector?.complete();
          }}
        />
      </div>
    {/if}

    {#if loading && items.length === 0}
      <p class="browser-state" role="status">{copy.loading}</p>
    {:else if error}
      <p class="browser-state browser-error" role="alert">{error}</p>
    {:else if visibleItems.length === 0}
      <div class="inspector-empty-state">
        <p>
          {#if activeTab === "doing"}
            {zh ? "暂无进行中的计划。" : "No plans in progress."}
          {:else if activeTab === "todo"}
            {zh ? "暂无待办计划。" : "No to-do plans."}
          {:else}
            {zh ? "暂无已完成计划。" : "No completed plans yet."}
          {/if}
        </p>
      </div>
    {:else}
      <div class="plan-inspector-list">
        {#each visibleItems as item (item.executionId)}
          {@const meta = progressLabel(item)}
          <button
            type="button"
            class="plan-inspector-card"
            onclick={() => onSelectPlan?.(item)}
          >
            <div class="plan-inspector-card-head">
              <span class="plan-inspector-card-icon" data-stage={item.stage} aria-hidden="true">
                {#if item.stage === "done"}
                  <CheckCircle size={14} />
                {:else if item.stage === "doing"}
                  <Loader size={14} />
                {:else}
                  <Layers size={14} />
                {/if}
              </span>
              <span class="plan-inspector-card-title">{item.title}</span>
            </div>
            {#if item.goal && item.goal !== item.title}
              <p class="plan-inspector-card-goal">{item.goal}</p>
            {/if}
            {#if meta}
              <span class="plan-inspector-card-meta tnum">{meta}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}
  </div>

  {#if onOpenPlanBoard}
    <footer class="miniapps-inspector-footer">
      <button
        type="button"
        class="miniapps-inspector-launchpad"
        onclick={onOpenPlanBoard}
      >
        <span>{zh ? "打开完整计划板" : `Open ${copy.planBoardTitle}`}</span>
        <ArrowRight size={14} aria-hidden="true" />
      </button>
    </footer>
  {/if}
</aside>
