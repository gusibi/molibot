import test from "node:test";
import assert from "node:assert/strict";
import { translator } from "../i18n";
import {
  homeActionNotificationToA2uiSurface,
  homeReadyNotificationToA2uiSurface,
  homeRunningTaskToA2uiSurface,
  memoryEntryToA2uiSurface
} from "./homeAdapters";

const copy = translator("zh-CN");

test("memoryEntryToA2uiSurface formats counts and open_memory command", () => {
  const surface = memoryEntryToA2uiSurface({
    memoryPendingCount: 3,
    skillDraftCount: 1,
    zh: true
  });
  assert.match(surface.title ?? "", /3 条新记忆/);
  assert.match(surface.title ?? "", /1 份技能草稿/);
  assert.equal(surface.variant, "memory");
  assert.equal(surface.headerAction?.kind, "command");
  assert.equal(surface.components.kpis?.type, "grid");
  assert.equal(surface.components.mem_metric?.type, "metric");
});

test("homeRunningTaskToA2uiSurface hides the event envelope and opens the activity view", () => {
  const surface = homeRunningTaskToA2uiSurface({
    preview: "[EVENT:task-1.json:one-shot:2026-12-12T06:20:30.000Z] Use render_ui to produce a long report",
    elapsed: "32s",
    channel: "Web",
    subagents: 0,
    copy: translator("en"),
    openable: true
  });

  assert.equal(surface.testId, "home-running-task");
  assert.equal(surface.eyebrow, "Working");
  assert.equal(surface.title, "Background task");
  assert.deepEqual(surface.headerAction, { kind: "command", command: "open_agent_activity" });
  assert.equal(surface.components.meta?.type, "text");
  if (surface.components.meta?.type === "text") assert.equal(surface.components.meta.content, "32s · Web");
  assert.doesNotMatch(JSON.stringify(surface), /render_ui|\[EVENT:/);
});

test("homeRunningTaskToA2uiSurface shows an ordinary task preview as the title", () => {
  const surface = homeRunningTaskToA2uiSurface({
    preview: "Prepare the weekly report",
    elapsed: "2 min",
    channel: "Telegram",
    subagents: 2,
    copy: translator("en"),
    openable: false
  });

  assert.equal(surface.title, "Prepare the weekly report");
  assert.equal(surface.headerAction, undefined);
  if (surface.components.meta?.type === "text") {
    assert.equal(surface.components.meta.content, "2 min · 2 subagents · Telegram");
  }
});

test("homeRunningTaskToA2uiSurface shows the live step and a slow-step hint", () => {
  const surface = homeRunningTaskToA2uiSurface({
    preview: "查珠海今日风力逐时预报",
    elapsed: "5 min",
    channel: "Feishu",
    subagents: 0,
    action: "Running a command…",
    actionElapsed: "Running for 4 min",
    slow: true,
    copy: translator("en"),
    openable: true
  });

  assert.equal(surface.components.action?.type, "text");
  if (surface.components.action?.type === "text") {
    assert.equal(surface.components.action.content, "Running a command… · Running for 4 min");
  }
  assert.equal(surface.components.slow?.type, "text");
  if (surface.components.slow?.type === "text") {
    assert.match(surface.components.slow.content, /may be stuck/);
  }
});

test("homeActionNotificationToA2uiSurface delegates live approvals to approvalToA2uiSurface", () => {
  const surface = homeActionNotificationToA2uiSurface({
    item: {
      id: "n-1",
      type: "action-required",
      refId: "p-1",
      status: "unread",
      createdAt: "2026-12-11T10:00:00.000Z",
      updatedAt: "2026-12-11T10:00:00.000Z",
      payload: { title: "执行命令", detail: "git status", kind: "approval" }
    },
    live: {
      id: "p-1",
      kind: "approval",
      actionable: true,
      requestId: "req-1",
      title: "执行命令"
    } as any,
    busyId: "",
    stale: false,
    zh: true,
    copy,
    formatTime: () => "10:00",
    optionLabel: (o) => o
  });

  assert.equal(surface.testId, "handover-pending-card");
  assert.equal(surface.compact, true);
  assert.equal(surface.components.command?.type, "text");
  if (surface.components.actions?.type === "button_group") {
    assert.equal(surface.components.actions.shortcuts, false);
    assert.equal(surface.components.actions.buttons.length, 2);
  }
});

test("homeReadyNotificationToA2uiSurface renders embedded custom A2UI surface when payload supplies one", () => {
  const surface = homeReadyNotificationToA2uiSurface({
    item: {
      id: "n-custom",
      type: "task-result",
      status: "unread",
      createdAt: "2026-12-11T08:00:00.000Z",
      updatedAt: "2026-12-11T08:00:00.000Z",
      payload: {
        text: "晨间简报",
        a2uiSurface: {
          surfaceId: "briefing-1",
          root: "wx",
          components: {
            wx: { type: "weather_card", location: "Shanghai", temperature: "18°C", condition: "Clear" }
          }
        }
      }
    },
    sessionId: "s-1",
    previewable: false,
    expanded: false,
    stale: false,
    zh: true,
    copy,
    formatTime: () => "08:00",
    failureLabel: ""
  });

  assert.equal(surface.surfaceId, "home:custom:n-custom");
  assert.equal(surface.title, "晨间简报");
  assert.equal(surface.components.wx?.type, "weather_card");
  assert.equal(surface.dismissAction?.kind, "command");
});

test("homeReadyNotificationToA2uiSurface opens the single cross-channel conversation directly", () => {
  const surface = homeReadyNotificationToA2uiSurface({
    item: {
      id: "n-cc-1",
      type: "cross-channel",
      status: "unread",
      createdAt: "2026-12-22T11:28:00.000Z",
      updatedAt: "2026-12-22T11:28:00.000Z",
      payload: {
        count: 2,
        channels: ["weixin"],
        latestAt: "2026-12-22T11:28:00.000Z",
        sessions: [
          {
            sessionId: "ext-wx-1",
            channel: "weixin",
            title: "磁盘排查记录",
            replyCount: 2,
            latestAt: "2026-12-22T11:28:00.000Z"
          }
        ]
      }
    },
    sessionId: "",
    previewable: false,
    expanded: false,
    stale: false,
    zh: true,
    copy,
    formatTime: () => "11:28",
    failureLabel: ""
  });

  assert.equal(surface.headerAction?.kind, "command");
  if (surface.headerAction?.kind === "command") {
    assert.equal(surface.headerAction.command, "open_cross_channel");
    assert.equal(surface.headerAction.payload?.sessionId, "ext-wx-1");
  }
  assert.equal(surface.components.cross_summary?.type, "text");
  if (surface.components.cross_summary?.type === "text") {
    assert.equal(surface.components.cross_summary.content, "磁盘排查记录");
  }
  assert.equal(surface.components.actions?.type, "button_group");
  if (surface.components.actions?.type === "button_group") {
    assert.equal(surface.components.actions.buttons.length, 1);
    assert.equal(surface.components.actions.buttons[0].label, "查看对话");
    assert.equal(surface.components.actions.buttons[0].payload?.sessionId, "ext-wx-1");
  }
});

test("homeReadyNotificationToA2uiSurface lists each cross-channel conversation when replies span multiple sessions", () => {
  const surface = homeReadyNotificationToA2uiSurface({
    item: {
      id: "n-cc-2",
      type: "cross-channel",
      status: "unread",
      createdAt: "2026-12-22T11:28:00.000Z",
      updatedAt: "2026-12-22T11:28:00.000Z",
      payload: {
        count: 2,
        channels: ["weixin"],
        latestAt: "2026-12-22T11:28:00.000Z",
        sessions: [
          { sessionId: "ext-wx-1", channel: "weixin", title: "周末安排", replyCount: 1, latestAt: "2026-12-22T11:28:00.000Z" },
          { sessionId: "ext-wx-2", channel: "weixin", title: "磁盘告警", replyCount: 1, latestAt: "2026-12-22T11:10:00.000Z" }
        ]
      }
    },
    sessionId: "",
    previewable: false,
    expanded: false,
    stale: false,
    zh: true,
    copy,
    formatTime: () => "11:28",
    failureLabel: ""
  });

  assert.equal(surface.headerAction, undefined);
  assert.equal(surface.components.actions?.type, "button_group");
  if (surface.components.actions?.type === "button_group") {
    assert.deepEqual(
      surface.components.actions.buttons.map((b) => ({ label: b.label, sessionId: b.payload?.sessionId })),
      [
        { label: "周末安排", sessionId: "ext-wx-1" },
        { label: "磁盘告警", sessionId: "ext-wx-2" }
      ]
    );
  }
});
