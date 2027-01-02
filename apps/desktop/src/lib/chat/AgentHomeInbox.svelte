<script lang="ts">
  import { untrack } from "svelte";
  import { loadDesktopPlans } from "../api";
  import type { HomeInbox } from "./homeInbox";
  import Refresh from "reicon-svelte/icons/Refresh";
  import Undo from "reicon-svelte/icons/Undo";
  import Bell from "reicon-svelte/icons/Bell";
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import type { HomeDeskPresence } from "./homePresence";
  import type { TurnFileItem } from "./turnFiles";
  import HomeTaskResult from "./HomeTaskResult.svelte";
  import Button from "../components/ui/Button.svelte";
  import A2uiSurface from "../a2ui/A2uiSurface.svelte";
  import {
    homeActionNotificationToA2uiSurface,
    homeReadyNotificationToA2uiSurface,
    memoryEntryToA2uiSurface
  } from "../a2ui/homeAdapters";
  import { homePlanListItemToA2uiSurface } from "../a2ui/workflowAdapters";
  import type { A2uiSurfaceAction } from "@molibot/shared/a2ui/types";
  import type {
    DesktopHandoverPending,
    DesktopHomeMemoryReview,
    DesktopHomeNotification,
    DesktopPlanListItem,
  } from "@molibot/desktop-contract";
  import {
    crossChannelSessions,
    executionId,
    failureText,
    notificationTitle,
    payloadText,
    resolveActionOpenTarget,
  } from "./homeNotificationView";
  import { deriveHomeDeskCards } from "./homeDeskCards";

  let {
    endpoint,
    inbox,
    locale,
    stale,
    revision,
    formatTime,
    copy,
    memoryReview,
    pending,
    busyId = "",
    onResolve,
    onAnswer,
    onPlan,
    onOpen,
    onHistory,
    onNotifications,
    onPlans,
    onTasks,
    onFiles,
    onResultFile,
    onOpenMemory,
    onPresenceChange = () => {},
  }: {
    endpoint: string;
    inbox: HomeInbox;
    locale: string;
    stale: boolean;
    revision: string;
    formatTime: (value: string) => string;
    copy: import("../i18n").Translation;
    memoryReview?: DesktopHomeMemoryReview;
    /** Live pending items: actions resolve through these, never the row snapshot. */
    pending: DesktopHandoverPending[];
    busyId?: string;
    onResolve?: (
      items: DesktopHandoverPending[],
      decision: "approve_once" | "reject",
    ) => void;
    onAnswer?: (item: DesktopHandoverPending, answer: string) => void;
    onPlan?: (
      item: DesktopHandoverPending,
      mode: "manual" | "accept_edits",
    ) => void;
    onOpen?: (input: {
      sessionId?: string;
      projectId?: string;
      channel?: string;
      title?: string;
      agentId?: string;
      planId?: string;
      executionId?: string;
    }) => boolean | Promise<boolean>;
    onHistory?: () => void;
    onNotifications?: () => void;
    onPlans: (planId?: string) => void;
    onTasks: () => void;
    onFiles: () => void;
    onResultFile: (sessionId: string, file: TurnFileItem) => void;
    onOpenMemory: () => void;
    /** Reports what is on the desk so the greeting can count exactly that. */
    onPresenceChange?: (presence: HomeDeskPresence) => void;
  } = $props();

  let plans = $state<DesktopPlanListItem[]>([]);
  let plansError = $state(false);
  let expandedId = $state("");

  const zh = $derived(locale === "zh-CN");
  const livePending = $derived(new Map(pending.map((item) => [item.id, item])));
  const cards = $derived(
    deriveHomeDeskCards({
      notifications: $inbox.notifications,
      pending,
      memoryReview,
      plans,
    }),
  );
  const activeNotifications = $derived(cards.activeNotifications);
  const notificationsById = $derived(
    new Map(activeNotifications.map((item) => [item.id, item])),
  );

  // Group 1: Things genuinely waiting for user action.
  const actionItems = $derived(cards.actionItems);

  // Group 2: Fresh deliverables & updates ready to read or continue.
  const readyItems = $derived(cards.readyItems);

  // Only finished work and produced material count as "done"; replies from
  // other channels and follow-ups are updates, not deliveries.
  const doneCount = $derived(
    readyItems.filter((item) => item.type === "task-result" || item.type === "plan-completed" || item.type === "materials").length,
  );
  const failedCount = $derived(readyItems.filter((item) => item.type === "task-failed").length);

  const memoryPendingCount = $derived(cards.memoryPendingCount);
  const skillDraftCount = $derived(cards.skillDraftCount);
  const showMemoryEntry = $derived(cards.showMemoryEntry);
  const visiblePlans = $derived(cards.visiblePlans);
  const hasReadySection = $derived(cards.hasReadySection);
  const hasAnyContent = $derived(
    cards.hasCards || $inbox.undoItems.length > 0 || $inbox.loadError || $inbox.writeError || plansError,
  );

  // Untracked: the callback belongs to the parent, and reporting must not depend on its identity.
  $effect(() => {
    const presence = { hasContent: hasAnyContent, decisionCount: actionItems.length, doneCount, failedCount };
    untrack(() => onPresenceChange(presence));
  });

  function friendlyPlanStatus(status: string): string {
    switch (status) {
      case "running":
      case "verifying":
      case "queued":
      case "retry_wait":
        return zh ? "进行中" : "In progress";
      case "waiting_approval":
      case "waiting_for_approval":
      case "waiting_for_user":
      case "recovery_required":
        return zh ? "等你处理" : "Needs your input";
      case "paused":
      case "planned":
        return zh ? "已暂停" : "Paused";
      case "failed":
      case "aborted":
      case "interrupted":
      case "partial":
        return zh ? "遇到问题" : "Needs attention";
      default:
        return zh ? "进行中" : "In progress";
    }
  }

  function liveItem(
    item: DesktopHomeNotification,
  ): DesktopHandoverPending | undefined {
    return item.refId ? livePending.get(item.refId) : undefined;
  }

  function optionLabel(option: string): string {
    if (option === "confirm_completion")
      return copy.handoverOptionConfirmCompletion;
    if (option === "continue_work") return copy.handoverOptionContinueWork;
    if (option === "retry_after_recovery_review")
      return copy.durableRetryAfterRecoveryReview;
    if (option === "completed") return copy.planStatusCompleted;
    if (option === "not_completed") return copy.continueAction;
    return option;
  }

  function itemSessionId(item: DesktopHomeNotification): string {
    const live = liveItem(item);
    return live?.sessionId || payloadText(item, "sessionId");
  }

  async function refreshPlans(target: string, signal: AbortSignal) {
    try {
      const result = await loadDesktopPlans(target, { limit: 20 });
      if (signal.aborted) return;
      plans = result.items.filter(
        (plan) => !plan.projectId && !plan.archived && plan.status !== "cancelled",
      );
      plansError = false;
    } catch {
      if (!signal.aborted) plansError = true;
    }
  }

  let retry = $state(0);
  $effect(() => {
    endpoint;
    plans = [];
    plansError = false;
    expandedId = "";
  });

  $effect(() => {
    revision;
    retry;
    const target = endpoint;
    if (!target || stale) return;
    const request = new AbortController();
    void inbox.refresh(target);
    void refreshPlans(target, request.signal);
    return () => request.abort();
  });

  function failureLabel(item: DesktopHomeNotification): string {
    switch (item.payload.detailCode) {
      case "model_auth": return copy.handoverDetailModelAuth;
      case "model_missing": return copy.handoverDetailModelMissing;
      case "account_balance": return copy.handoverDetailAccountBalance;
      case "run_budget": return copy.handoverDetailRunBudget;
      default: return failureText(item);
    }
  }

  function togglePreview(item: DesktopHomeNotification): void {
    expandedId = expandedId === item.id ? "" : item.id;
  }

  function canPreview(item: DesktopHomeNotification): boolean {
    return (
      (item.type === "task-result" || item.type === "task-failed") &&
      Boolean(executionId(item))
    );
  }

  async function openConversation(item: DesktopHomeNotification, sessionId = itemSessionId(item)) {
    if (!sessionId || stale) return;
    const target = endpoint;
    const opened = await onOpen?.({
      sessionId,
      projectId: payloadText(item, "projectId") || undefined,
      channel: payloadText(item, "channel") || undefined,
      title: notificationTitle(item, zh),
      agentId: item.botId || undefined,
    });
    if (opened) await inbox.commitRead(target, item);
  }

  function openAction(
    item: DesktopHomeNotification,
    live?: DesktopHandoverPending,
  ): void {
    void onOpen?.(resolveActionOpenTarget(item, live));
  }

  function openPlanAndRead(item: DesktopHomeNotification): void {
    void inbox.commitRead(endpoint, item);
    onPlans(payloadText(item, "planId") || item.refId || undefined);
  }

  function openFilesAndRead(item: DesktopHomeNotification): void {
    void inbox.commitRead(endpoint, item);
    onFiles();
  }

  async function openCrossChannel(
    item: DesktopHomeNotification,
    target?: { sessionId?: string; channel?: string; title?: string },
  ): Promise<void> {
    const sessions = crossChannelSessions(item);
    const resolvedSessionId = target?.sessionId || (sessions.length === 1 ? sessions[0].sessionId : "");
    if (resolvedSessionId && onOpen) {
      const matched = sessions.find((entry) => entry.sessionId === resolvedSessionId);
      const targetEndpoint = endpoint;
      const opened = await onOpen({
        sessionId: resolvedSessionId,
        channel: target?.channel || matched?.channel || undefined,
        title: target?.title || matched?.title || undefined,
        agentId: item.botId || undefined,
      });
      if (opened && !stale) await inbox.commitRead(targetEndpoint, item);
      return;
    }
    if (!stale) await inbox.commitRead(endpoint, item);
    onHistory?.();
  }

  function handleSurfaceAction(action: A2uiSurfaceAction, contextItem?: DesktopHomeNotification): void {
    if (action.kind === "open_url") {
      window.open(action.url, "_blank", "noopener,noreferrer");
      return;
    }
    if (action.kind !== "command") return;
    const payload = action.payload ?? {};
    const itemId = typeof payload.itemId === "string" ? payload.itemId : contextItem?.id;
    const item = itemId ? notificationsById.get(itemId) ?? contextItem : contextItem;
    const live = item ? liveItem(item) : undefined;

    switch (action.command) {
      case "resolve_approval": {
        const decision = payload.optionId === "reject" ? "reject" : "approve_once";
        if (live && !stale && !busyId) onResolve?.([live], decision);
        return;
      }
      case "answer_decision": {
        const option = typeof payload.option === "string" ? payload.option : "";
        if (live && option && !stale && !busyId) onAnswer?.(live, option);
        return;
      }
      case "plan_mode": {
        const mode = payload.mode === "manual" ? "manual" : "accept_edits";
        if (live && !stale && !busyId) onPlan?.(live, mode);
        return;
      }
      case "open_action": {
        if (item && !stale) openAction(item, live);
        return;
      }
      case "open_memory": {
        onOpenMemory();
        return;
      }
      case "open_plan": {
        const planId = typeof payload.planId === "string" ? payload.planId : undefined;
        onPlans(planId);
        return;
      }
      case "open_plan_read": {
        if (item && !stale) openPlanAndRead(item);
        return;
      }
      case "open_files_read": {
        if (item && !stale) openFilesAndRead(item);
        return;
      }
      case "open_cross_channel": {
        if (item && !stale) {
          const targetSessionId = typeof payload.sessionId === "string" ? payload.sessionId : undefined;
          const targetChannel = typeof payload.channel === "string" ? payload.channel : undefined;
          const targetTitle = typeof payload.title === "string" ? payload.title : undefined;
          void openCrossChannel(
            item,
            targetSessionId
              ? { sessionId: targetSessionId, channel: targetChannel, title: targetTitle }
              : undefined,
          );
        }
        return;
      }
      case "open_conversation": {
        if (item && !stale) void openConversation(item);
        return;
      }
      case "toggle_preview": {
        if (item && !stale) togglePreview(item);
        return;
      }
      case "dismiss_notification": {
        if (item && !stale) {
          if (expandedId === item.id) expandedId = "";
          inbox.dismiss(endpoint, item);
        }
        return;
      }
    }
  }

  const memorySurface = $derived(
    showMemoryEntry
      ? memoryEntryToA2uiSurface({
          memoryPendingCount,
          skillDraftCount,
          memoryReview,
          zh
        })
      : null
  );
</script>

{#if !$inbox.loading && hasAnyContent}
  <section
    class="agent-home-feed"
    aria-label={zh ? "待处理与新成果" : "Updates"}
  >
    {#if $inbox.loadError || plansError}
      <p class="agent-home-handover-stale" role="alert">
        {zh ? "动态读取失败" : "Could not load updates."}
        <Button variant="text" disabled={stale} onclick={() => retry++}
          ><Refresh size={14} aria-hidden="true" />{zh ? "重试" : "Retry"}</Button
        >
      </p>
    {/if}

    {#if $inbox.writeError}
      <p class="agent-home-handover-stale" role="alert">
        {zh ? "未能标为已读，请重试。" : "Could not mark the update as read. Try again."}
      </p>
    {/if}

    {#if actionItems.length}
      <div class="agent-home-band agent-home-band--action">
        <div class="agent-home-band-head">
          <h2 class="agent-home-band-label">
            {zh ? "需要你拍板" : "Needs your decision"}
          </h2>
          <span class="agent-home-band-count">{actionItems.length}</span>
        </div>

        <div class="agent-home-work-grid">
          {#each actionItems as item (item.id)}
            {@const live = liveItem(item)}
            {@const surface = homeActionNotificationToA2uiSurface({
              item,
              live,
              busyId,
              stale,
              zh,
              copy,
              formatTime,
              optionLabel
            })}
            <A2uiSurface
              {surface}
              ctx={{ copy, onAction: (action) => handleSurfaceAction(action, item) }}
            />
          {/each}
        </div>
      </div>
    {/if}

    {#if hasReadySection}
      <div class="agent-home-band agent-home-work">
        <div class="agent-home-band-head">
          <h2 class="agent-home-band-label">
            {zh ? "刚为你准备好" : "Ready for you"}
          </h2>
          <div class="agent-home-band-actions">
            {#if onNotifications}
              <Button
                variant="icon"
                title={zh ? "通知中心" : "Notifications"}
                ariaLabel={zh ? "通知中心" : "Notifications"}
                onclick={onNotifications}
                ><Bell size={15} aria-hidden="true" /></Button
              >
            {/if}
            <Button variant="text" onclick={onTasks}
              >{zh ? "全部任务" : "All tasks"}<ArrowRight
                size={13}
                aria-hidden="true"
              /></Button
            >
          </div>
        </div>

        <div class="agent-home-work-grid">
          {#if memorySurface}
            <A2uiSurface
              surface={memorySurface}
              ctx={{ copy, onAction: (action) => handleSurfaceAction(action) }}
            />
          {/if}

          {#each readyItems as item (item.id)}
            {@const sessionId = itemSessionId(item)}
            {@const previewable = canPreview(item)}
            {@const surface = homeReadyNotificationToA2uiSurface({
              item,
              sessionId,
              previewable,
              expanded: expandedId === item.id,
              stale,
              zh,
              copy,
              formatTime,
              failureLabel: failureLabel(item)
            })}
            <article class="agent-home-a2ui-item" data-type={item.type} data-expanded={expandedId === item.id}>
              <A2uiSurface
                {surface}
                ctx={{ copy, onAction: (action) => handleSurfaceAction(action, item) }}
              />
              {#if expandedId === item.id && previewable}
                {#key `${endpoint}:${item.id}:${executionId(item)}`}
                  <HomeTaskResult
                    {endpoint}
                    taskId={typeof item.payload.taskId === "string"
                      ? item.payload.taskId
                      : ""}
                    executionId={executionId(item)}
                    {locale}
                    {stale}
                    {copy}
                    {onFiles}
                    {onResultFile}
                    onContinueChat={(sid) => void openConversation(item, sid)}
                    onClose={() => {
                      expandedId = "";
                    }}
                  />
                {/key}
              {/if}
            </article>
          {/each}

          {#each visiblePlans.slice(0, 3) as plan (plan.planId)}
            {@const planSurface = homePlanListItemToA2uiSurface({
              plan,
              statusLabel: friendlyPlanStatus(plan.status),
              zh
            })}
            <A2uiSurface
              surface={planSurface}
              ctx={{ copy, onAction: (action) => handleSurfaceAction(action) }}
            />
          {/each}
        </div>

        {#if visiblePlans.length > 3}
          <Button variant="text" onclick={() => onPlans()}
            >{zh ? "查看全部计划" : "View all plans"}<ArrowRight
              size={13}
              aria-hidden="true"
            /></Button
          >
        {/if}
      </div>
    {/if}

    {#if $inbox.undoItems.length}
      <div class="agent-home-undo-stack">
        {#each $inbox.undoItems as item (item.id)}
          <div class="agent-home-undo-bar">
            <span role="status">{zh ? "已收起" : "Dismissed"} · {notificationTitle(item, zh)}</span>
            <Button variant="text" onclick={() => inbox.undo(item.id)}
              ><Undo size={14} aria-hidden="true" />{zh ? "撤销" : "Undo"}</Button
            >
          </div>
        {/each}
      </div>
    {/if}
  </section>
{/if}
