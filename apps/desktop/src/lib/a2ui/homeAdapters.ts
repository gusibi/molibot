import type {
  DesktopHandoverPending,
  DesktopHomeMemoryReview,
  DesktopHomeNotification
} from "@molibot/desktop-contract";
import { sanitizeA2uiSurface } from "@molibot/shared/a2ui/sanitize";
import type {
  A2uiButtonItem,
  A2uiComponentNode,
  A2uiSurface,
  A2uiSurfaceVariant,
  A2uiTone
} from "@molibot/shared/a2ui/types";
import type { Translation } from "../i18n";
import {
  actionOpens,
  crossChannelSessionLabel,
  crossChannelSessions,
  displayTime,
  notificationTitle,
  payloadList,
  payloadText
} from "../chat/homeNotificationView";
import { taskHeadline } from "../chat/eventPrompt";
import { CHANNEL_LABELS, CHANNEL_LOGOS } from "../chat/channelBrand";
import { approvalToA2uiSurface } from "./workflowAdapters";

/**
 * Splits a raw multi-clause task prompt into a scannable headline + concise
 * subtitle preview so homepage cards read like curated briefs, not raw prompts.
 */
export function summarizeHeadline(raw: string): { title: string; preview?: string } {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= 36) return { title: clean };
  const split = clean.match(/^(.{6,34}?)[：:，,。；;]\s*(.+)$/);
  if (split) {
    const head = split[1].trim();
    const rest = split[2].trim();
    if (head && rest) {
      return {
        title: head,
        preview: rest.length > 110 ? `${rest.slice(0, 108)}…` : rest
      };
    }
  }
  return {
    title: `${clean.slice(0, 34)}…`,
    preview: clean.length > 110 ? `${clean.slice(0, 108)}…` : clean
  };
}

export function memoryEntryToA2uiSurface(input: {
  memoryPendingCount: number;
  skillDraftCount: number;
  memoryReview?: DesktopHomeMemoryReview;
  zh: boolean;
}): A2uiSurface {
  const { memoryPendingCount, skillDraftCount, memoryReview, zh } = input;
  const parts: string[] = [];
  if (memoryPendingCount > 0) {
    const suffix = memoryReview?.hasMore && memoryReview.pendingReviewCount === undefined ? "+" : "";
    parts.push(
      zh
        ? `${memoryPendingCount}${suffix} 条新记忆等你确认`
        : `${memoryPendingCount}${suffix} new memories to review`
    );
  }
  if (skillDraftCount > 0) {
    const suffix = memoryReview?.skillDraftHasMore ? "+" : "";
    parts.push(
      zh
        ? `${skillDraftCount}${suffix} 份技能草稿待审核`
        : `${skillDraftCount}${suffix} skill drafts to review`
    );
  }

  const components: Record<string, A2uiComponentNode> = {};
  const metricIds: string[] = [];
  if (memoryPendingCount > 0) {
    const suffix = memoryReview?.hasMore && memoryReview.pendingReviewCount === undefined ? "+" : "";
    components.mem_metric = {
      type: "metric",
      label: zh ? "待确认记忆" : "Memories to review",
      value: `${memoryPendingCount}${suffix}`,
      tone: "accent"
    };
    metricIds.push("mem_metric");
  }
  if (skillDraftCount > 0) {
    const suffix = memoryReview?.skillDraftHasMore ? "+" : "";
    components.skill_metric = {
      type: "metric",
      label: zh ? "待审核技能草稿" : "Skill drafts",
      value: `${skillDraftCount}${suffix}`,
      tone: "neutral"
    };
    metricIds.push("skill_metric");
  }

  const children: string[] = [];
  if (metricIds.length > 0) {
    components.kpis = {
      type: "grid",
      columns: metricIds.length === 1 ? 2 : 2,
      children: metricIds
    };
    children.push("kpis");
  }

  components.actions = {
    type: "button_group",
    buttons: [
      {
        id: "open_memory",
        label: zh ? "去记忆中心" : "Open Memory Center",
        variant: "primary",
        command: "open_memory"
      }
    ]
  };
  children.push("actions");

  components.root = {
    type: "stack",
    direction: "vertical",
    gap: "sm",
    children
  };

  return {
    version: "a2ui/1.0",
    surfaceId: "home:memory-entry",
    eyebrow: zh ? "记忆与技能" : "Memory & Skills",
    title: parts.join(" · "),
    variant: "memory",
    tone: "accent",
    compact: true,
    headerAction: { kind: "command", command: "open_memory" },
    root: "root",
    components
  };
}

export function homeRunningTaskToA2uiSurface(input: {
  preview?: string;
  elapsed: string;
  channel: string;
  subagents: number;
  /** What the live run is doing right now, from the agent activity trace. */
  action?: string;
  actionElapsed?: string;
  slow?: boolean;
  copy: Translation;
  openable: boolean;
}): A2uiSurface {
  const { preview, elapsed, channel, subagents, action, actionElapsed, slow, copy, openable } = input;
  const subagentLabel = subagents > 0
    ? (subagents === 1 ? copy.handoverSubagent : copy.handoverSubagents).replace("{count}", String(subagents))
    : "";
  const meta = [elapsed, subagentLabel, channel].filter(Boolean).join(" · ");
  const actionLine = [action, actionElapsed].filter(Boolean).join(" · ");

  const components: Record<string, A2uiComponentNode> = {};
  const children: string[] = [];
  if (actionLine) {
    components.action = { type: "text", content: actionLine, variant: "muted" };
    children.push("action");
  }
  if (slow) {
    components.slow = { type: "text", content: copy.agentStepSlow, variant: "muted" };
    children.push("slow");
  }
  if (meta) {
    components.meta = { type: "text", content: meta, variant: "muted" };
    children.push("meta");
  }
  components.root = { type: "stack", direction: "vertical", gap: "sm", children };

  return {
    version: "a2ui/1.0",
    surfaceId: "home:running-task",
    eyebrow: copy.agentStudioWorking,
    title: taskHeadline(preview, copy) || copy.homeRunningTask,
    variant: "briefing",
    tone: "accent",
    compact: true,
    ...(openable
      ? { headerAction: { kind: "command", command: "open_agent_activity" } as const }
      : {}),
    testId: "home-running-task",
    root: "root",
    components
  };
}

export function homeActionNotificationToA2uiSurface(input: {
  item: DesktopHomeNotification;
  live?: DesktopHandoverPending;
  busyId: string;
  stale: boolean;
  zh: boolean;
  copy: Translation;
  formatTime: (value: string) => string;
  optionLabel: (option: string) => string;
}): A2uiSurface {
  const { item, live, busyId, stale, zh, copy, formatTime, optionLabel } = input;
  const isBusy = Boolean(live && busyId === live.id);
  const title = notificationTitle(item, zh);
  const timeIso = displayTime(item);
  const timestamp = formatTime(timeIso);
  const detail = payloadText(item, "detail");
  const canOpen = actionOpens(item);
  const headerAction =
    canOpen && !stale
      ? ({ kind: "command", command: "open_action", payload: { itemId: item.id } } as const)
      : undefined;

  if (live?.kind === "approval" && live.actionable && live.requestId) {
    return approvalToA2uiSurface({
      cardId: live.id,
      title,
      command: detail,
      options: [
        {
          id: "approve_once",
          label: isBusy ? (zh ? "处理中…" : "Working…") : copy.handoverApproveOnce
        },
        { id: "reject", label: copy.handoverReject }
      ],
      defaultOptionId: "approve_once",
      dangerOptionId: "reject",
      disabled: stale || Boolean(busyId),
      submitting: isBusy,
      compact: true,
      timestamp,
      timestampIso: timeIso,
      headerAction,
      testId: "handover-pending-card",
      enableShortcuts: false
    });
  }

  const components: Record<string, A2uiComponentNode> = {};
  const children: string[] = [];

  if (detail) {
    components.detail = {
      type: "text",
      content: detail,
      variant: item.payload.kind === "approval" ? "mono" : "muted"
    };
    children.push("detail");
  }

  const buttons: A2uiButtonItem[] = [];
  if (live?.kind === "decision") {
    for (const option of live.options ?? []) {
      buttons.push({
        id: option,
        label: isBusy ? (zh ? "处理中…" : "Working…") : optionLabel(option),
        variant: "secondary",
        command: "answer_decision",
        payload: { itemId: item.id, option },
        disabled: stale || Boolean(busyId)
      });
    }
  } else if (live?.kind === "plan") {
    buttons.push(
      {
        id: "accept_edits",
        label: isBusy ? (zh ? "启动中…" : "Starting…") : copy.handoverAcceptEditsMode,
        variant: "primary",
        command: "plan_mode",
        payload: { itemId: item.id, mode: "accept_edits" },
        disabled: stale || Boolean(busyId)
      },
      {
        id: "manual",
        label: copy.handoverManualMode,
        variant: "secondary",
        command: "plan_mode",
        payload: { itemId: item.id, mode: "manual" },
        disabled: stale || Boolean(busyId)
      }
    );
    if (canOpen) {
      buttons.push({
        id: "review_plan",
        label: zh ? "先看计划" : "Review plan",
        variant: "ghost",
        command: "open_action",
        payload: { itemId: item.id },
        disabled: stale
      });
    }
  } else if (live || canOpen) {
    buttons.push({
      id: "open",
      label: zh ? "去处理" : "Open",
      variant: "primary",
      command: "open_action",
      payload: { itemId: item.id },
      disabled: stale
    });
  }

  if (buttons.length > 0) {
    components.actions = {
      type: "button_group",
      buttons,
      disabled: stale
    };
    children.push("actions");
  }

  components.root = {
    type: "stack",
    direction: "vertical",
    gap: "sm",
    children
  };

  const isPlan = live?.kind === "plan" || item.payload.kind === "plan";

  return {
    version: "a2ui/1.0",
    surfaceId: `home:action:${item.id}`,
    eyebrow: isPlan
      ? (zh ? "待拍板 · 计划" : "Action · Plan")
      : (zh ? "待拍板" : "Needs Decision"),
    title,
    variant: isPlan ? "plan" : "approval",
    timestamp,
    timestampIso: timeIso,
    tone: "warning",
    compact: true,
    ...(headerAction ? { headerAction } : {}),
    testId: "handover-pending-card",
    root: "root",
    components
  };
}

export function homeReadyNotificationToA2uiSurface(input: {
  item: DesktopHomeNotification;
  sessionId: string;
  previewable: boolean;
  expanded: boolean;
  stale: boolean;
  zh: boolean;
  copy: Translation;
  formatTime: (value: string) => string;
  failureLabel: string;
}): A2uiSurface {
  const { item, sessionId, previewable, expanded, stale, zh, copy, formatTime, failureLabel } = input;
  const rawTitle = notificationTitle(item, zh);
  const headline = summarizeHeadline(rawTitle);
  const timeIso = displayTime(item);
  const timestamp = formatTime(timeIso);
  const dismissAction = !stale
    ? ({ kind: "command", command: "dismiss_notification", payload: { itemId: item.id } } as const)
    : undefined;

  // Support Agent-pushed custom A2UI surfaces embedded directly in notification payload.
  const embedded = item.payload?.a2uiSurface ? sanitizeA2uiSurface(item.payload.a2uiSurface) : null;
  if (embedded) {
    return {
      ...embedded,
      surfaceId: `home:custom:${item.id}`,
      eyebrow: embedded.eyebrow ?? (zh ? "实时简报" : "Live Brief"),
      title: embedded.title ?? headline.title,
      variant: embedded.variant ?? "briefing",
      timestamp: embedded.timestamp ?? timestamp,
      timestampIso: timeIso,
      compact: true,
      ...(dismissAction ? { dismissAction, dismissLabel: zh ? "收起" : "Dismiss" } : {})
    };
  }

  const crossSessions = item.type === "cross-channel" ? crossChannelSessions(item) : [];

  let headerAction: A2uiSurface["headerAction"];
  if (!stale) {
    if (item.type === "plan-completed") {
      headerAction = { kind: "command", command: "open_plan_read", payload: { itemId: item.id } };
    } else if (item.type === "materials") {
      headerAction = { kind: "command", command: "open_files_read", payload: { itemId: item.id } };
    } else if (item.type === "cross-channel") {
      if (crossSessions.length === 1) {
        const only = crossSessions[0];
        headerAction = {
          kind: "command",
          command: "open_cross_channel",
          payload: {
            itemId: item.id,
            sessionId: only.sessionId,
            channel: only.channel,
            ...(only.title ? { title: only.title } : {})
          }
        };
      } else if (crossSessions.length === 0) {
        headerAction = { kind: "command", command: "open_cross_channel", payload: { itemId: item.id } };
      }
    } else if (sessionId) {
      headerAction = { kind: "command", command: "open_conversation", payload: { itemId: item.id } };
    } else if (previewable) {
      headerAction = { kind: "command", command: "toggle_preview", payload: { itemId: item.id } };
    }
  }

  const components: Record<string, A2uiComponentNode> = {};
  const children: string[] = [];

  if (headline.preview && item.type !== "materials" && item.type !== "cross-channel") {
    components.preview = {
      type: "text",
      content: headline.preview,
      variant: "muted"
    };
    children.push("preview");
  }

  if (item.type === "materials") {
    const files = payloadList(item, "createdFiles").slice(0, 4);
    if (files.length > 0) {
      components.files = {
        type: "tag_list",
        items: files.map((file) => ({ label: file, tone: "neutral" }))
      };
      children.push("files");
    }
  }

  if (item.type === "cross-channel") {
    const channels = payloadList(item, "channels");
    if (channels.length > 0) {
      components.channels = {
        type: "tag_list",
        items: channels.map((channel) => {
          const label = CHANNEL_LABELS[channel];
          const icon = CHANNEL_LOGOS[channel];
          return {
            label: label ? (zh ? label.zh : label.en) : channel,
            tone: "accent" as const,
            ...(icon ? { icon } : {})
          };
        })
      };
      children.push("channels");
    }
    if (crossSessions.length === 1) {
      const only = crossSessions[0];
      const summary = only.title || only.preview;
      if (summary) {
        components.cross_summary = {
          type: "text",
          content: summary,
          variant: "muted"
        };
        children.push("cross_summary");
      }
    }
  }

  if (item.type === "task-failed" && failureLabel) {
    components.failure = {
      type: "callout",
      tone: "danger",
      body: failureLabel
    };
    children.push("failure");
  }

  const buttons: A2uiButtonItem[] = [];
  if (item.type === "plan-completed") {
    buttons.push({
      id: "open_plan",
      label: zh ? "查看计划" : "View plan",
      variant: "secondary",
      command: "open_plan_read",
      payload: { itemId: item.id },
      disabled: stale
    });
  } else if (item.type === "materials") {
    buttons.push({
      id: "open_files",
      label: zh ? "打开文件" : "Open files",
      variant: "secondary",
      command: "open_files_read",
      payload: { itemId: item.id },
      disabled: stale
    });
  } else if (item.type === "cross-channel") {
    if (crossSessions.length === 1) {
      const only = crossSessions[0];
      buttons.push({
        id: "open_cross_session_0",
        label: zh ? "查看对话" : "Open conversation",
        variant: "secondary",
        command: "open_cross_channel",
        payload: {
          itemId: item.id,
          sessionId: only.sessionId,
          channel: only.channel,
          ...(only.title ? { title: only.title } : {})
        },
        disabled: stale
      });
    } else if (crossSessions.length > 1) {
      const distinctChannels = new Set(crossSessions.map((session) => session.channel));
      const multiChannel = distinctChannels.size > 1;
      const visibleSessions = crossSessions.slice(0, 4);
      visibleSessions.forEach((session, index) => {
        buttons.push({
          id: `open_cross_session_${index}`,
          label: crossChannelSessionLabel(session, { zh, multiChannel, showCount: true }),
          variant: "secondary",
          command: "open_cross_channel",
          payload: {
            itemId: item.id,
            sessionId: session.sessionId,
            channel: session.channel,
            ...(session.title ? { title: session.title } : {})
          },
          disabled: stale
        });
      });
      if (crossSessions.length > visibleSessions.length) {
        buttons.push({
          id: "open_history",
          label: zh ? "全部历史" : "All history",
          variant: "ghost",
          command: "open_cross_channel",
          payload: { itemId: item.id },
          disabled: stale
        });
      }
    } else {
      buttons.push({
        id: "open_history",
        label: zh ? "查看对话" : "Open history",
        variant: "secondary",
        command: "open_cross_channel",
        payload: { itemId: item.id },
        disabled: stale
      });
    }
  } else {
    if (previewable) {
      buttons.push({
        id: "toggle_preview",
        label: expanded ? (zh ? "收起预览" : "Hide preview") : (zh ? "快速预览" : "Quick preview"),
        variant: "secondary",
        command: "toggle_preview",
        payload: { itemId: item.id },
        expanded,
        disabled: stale
      });
    }
    if (sessionId) {
      buttons.push({
        id: "continue_chat",
        label: zh ? "接着聊" : "Continue chat",
        variant: "ghost",
        command: "open_conversation",
        payload: { itemId: item.id },
        disabled: stale
      });
    }
  }

  if (buttons.length > 0) {
    components.actions = {
      type: "button_group",
      buttons,
      disabled: stale
    };
    children.push("actions");
  }

  components.root = {
    type: "stack",
    direction: "vertical",
    gap: "sm",
    children
  };

  const isDone = item.type === "task-result" || item.type === "plan-completed";
  const tone: A2uiTone | undefined =
    item.type === "task-failed" ? "danger" : isDone ? "positive" : undefined;

  const variant: A2uiSurfaceVariant =
    item.type === "task-failed"
      ? "alert"
      : item.type === "plan-completed"
        ? "plan"
        : item.type === "materials"
          ? "materials"
          : item.type === "cross-channel"
            ? "channel"
            : "briefing";

  const eyebrow =
    item.type === "task-failed"
      ? (zh ? "任务异常" : "Task Failed")
      : item.type === "plan-completed"
        ? (zh ? "计划完成" : "Plan Completed")
        : item.type === "materials"
          ? (zh ? "新产出文件" : "New Files")
          : item.type === "cross-channel"
            ? (zh ? "跨渠道动态" : "Cross-Channel")
            : (zh ? "任务成果" : "Briefing");

  return {
    version: "a2ui/1.0",
    surfaceId: `home:ready:${item.id}`,
    eyebrow,
    title: headline.title,
    variant,
    ...(isDone ? { badge: { label: copy.homeStampDone, tone: "positive" as A2uiTone } } : {}),
    timestamp,
    timestampIso: timeIso,
    ...(tone ? { tone } : {}),
    compact: true,
    ...(headerAction ? { headerAction } : {}),
    ...(dismissAction ? { dismissAction, dismissLabel: zh ? "收起" : "Dismiss" } : {}),
    ...(item.type === "cross-channel" ? { testId: "handover-cross-channel" } : {}),
    root: "root",
    components
  };
}
