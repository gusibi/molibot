import assert from "node:assert/strict";
import test from "node:test";
import type { DesktopHomeNotification } from "@molibot/desktop-contract";
import {
  actionOpens,
  attentionDigestItems,
  attentionDigestSummary,
  crossChannelSessionLabel,
  crossChannelSessions,
  displayTime,
  matchesNotificationCategory,
  memoryReviewSummary,
  notificationTitle,
  notificationTypeLabel,
  openActionLabel,
  planProgressText,
  resolveActionOpenTarget,
  resolveSessionCompletedTarget
} from "./homeNotificationView";

function makeNotification(overrides: Partial<DesktopHomeNotification>): DesktopHomeNotification {
  return {
    id: "n-1",
    type: "task-result",
    payload: {},
    status: "unread",
    createdAt: "2026-11-10T08:00:00.000Z",
    updatedAt: "2026-11-10T08:00:00.000Z",
    ...overrides
  };
}

test("resolveActionOpenTarget falls back to payload fields when live pending item is gone", () => {
  const resolved = makeNotification({
    type: "action-required",
    status: "resolved",
    botId: "default",
    payload: {
      kind: "plan",
      title: "重构工作台",
      planId: "plan-42",
      sessionId: "sess-9",
      projectId: "proj-onlinestool",
      channel: "web"
    }
  });
  assert.equal(actionOpens(resolved), true);
  assert.deepEqual(resolveActionOpenTarget(resolved), {
    sessionId: "sess-9",
    projectId: "proj-onlinestool",
    channel: "web",
    title: "重构工作台",
    agentId: "default",
    planId: "plan-42"
  });
});

test("resolveActionOpenTarget keeps the Project id of a live pending item", () => {
  const resolved = resolveActionOpenTarget(
    makeNotification({ type: "action-required", payload: { sessionId: "sess-1" } }),
    {
      id: "broker:recovery-review:r1",
      kind: "approval",
      title: "recovery_review",
      createdAt: "2026-11-10T08:00:00.000Z",
      agentId: "default",
      sessionId: "sess-1",
      projectId: "proj-onlinestool",
      requestId: "recovery-review:r1",
      actionable: false
    }
  );
  assert.equal(resolved.projectId, "proj-onlinestool");
  assert.equal(resolved.sessionId, "sess-1");
});

test("matchesNotificationCategory groups plan, memory, task, action and channel notifications accurately", () => {
  const planCompleted = makeNotification({ type: "plan-completed", payload: { planId: "p1", title: "Plan" } });
  const planApproval = makeNotification({ type: "action-required", payload: { kind: "plan", planId: "p2" } });
  const memory = makeNotification({ type: "memory-review" });
  const materials = makeNotification({ type: "materials" });
  const taskFailed = makeNotification({ type: "task-failed" });
  const crossChannel = makeNotification({ type: "cross-channel" });

  assert.equal(matchesNotificationCategory(planCompleted, "plan"), true);
  assert.equal(matchesNotificationCategory(planApproval, "plan"), true);
  assert.equal(matchesNotificationCategory(planApproval, "action"), true);
  assert.equal(matchesNotificationCategory(memory, "memory"), true);
  assert.equal(matchesNotificationCategory(materials, "task"), true);
  assert.equal(matchesNotificationCategory(taskFailed, "task"), true);
  assert.equal(matchesNotificationCategory(crossChannel, "channel"), true);
  assert.equal(matchesNotificationCategory(memory, "plan"), false);
});

test("notificationTitle, displayTime, memoryReviewSummary and planProgressText format known fields without fabrication", () => {
  const memory = makeNotification({
    type: "memory-review",
    payload: { localDate: "2026-11-10", createdCandidates: 3, committedMemories: 1, pendingReviewCount: 2, skillDraftCount: 1 }
  });
  assert.equal(notificationTitle(memory, true), "每日记忆反思");
  assert.equal(memoryReviewSummary(memory, true), "2026-11-10 · 新增候选 3 条 · 保存记忆 1 条 · 待确认 2 条 · 技能草稿 1 条");

  const plan = makeNotification({
    type: "plan-completed",
    payload: { title: "交付计划", updatedAt: "2026-11-10T10:30:00.000Z", progress: { completed: 4, total: 4 } }
  });
  assert.equal(notificationTitle(plan, true), "交付计划");
  assert.equal(displayTime(plan), "2026-11-10T10:30:00.000Z");
  assert.equal(planProgressText(plan, true), "已完成 4/4 步");
});

test("session-completed notifications format title, category, action label and target", () => {
  const sessionNote = makeNotification({
    type: "session-completed",
    refId: "sess-88",
    botId: "personal",
    projectId: "proj-3",
    payload: {
      sessionId: "sess-88",
      title: "季度复盘梳理",
      preview: "已汇总本季度关键指标与风险项。",
      agentId: "writer",
      projectId: "proj-3",
      channel: "web",
      completedAt: "2026-11-14T06:15:00.000Z"
    }
  });
  assert.equal(notificationTitle(sessionNote, true), "季度复盘梳理");
  assert.equal(notificationTypeLabel(sessionNote.type, true), "对话");
  assert.equal(openActionLabel(sessionNote, true), "定位到对话");
  assert.equal(displayTime(sessionNote), "2026-11-14T06:15:00.000Z");
  assert.equal(matchesNotificationCategory(sessionNote, "session"), true);
  assert.equal(matchesNotificationCategory(sessionNote, "task"), false);
  assert.deepEqual(resolveSessionCompletedTarget(sessionNote), {
    sessionId: "sess-88",
    projectId: "proj-3",
    agentId: "writer",
    channel: "web",
    title: "季度复盘梳理"
  });
});

test("failed memory-review notifications route primary action to logs when no reviews are pending", () => {
  const failedOnly = makeNotification({
    type: "memory-review",
    payload: { localDate: "2026-12-09", failedTargets: 29, failedSessions: 6, pendingReviewCount: 0 }
  });
  assert.equal(openActionLabel(failedOnly, true), "查看日志");
  assert.equal(openActionLabel(failedOnly, false), "View logs");

  const failedWithPending = makeNotification({
    type: "memory-review",
    payload: { localDate: "2026-12-09", failedTargets: 2, pendingReviewCount: 3 }
  });
  assert.equal(openActionLabel(failedWithPending, true), "打开记忆中心");
  assert.equal(openActionLabel(failedWithPending, false), "Open Memory Center");
});

test("cross-channel notifications parse sessions and format direct conversation labels", () => {
  const single = makeNotification({
    type: "cross-channel",
    payload: {
      count: 2,
      channels: ["weixin"],
      latestAt: "2026-12-22T11:28:00.000Z",
      sessions: [
        { sessionId: "ext-1", channel: "weixin", title: "周末聚餐", replyCount: 2, latestAt: "2026-12-22T11:28:00.000Z" }
      ]
    }
  });
  assert.equal(crossChannelSessions(single).length, 1);
  assert.equal(openActionLabel(single, true), "查看对话");
  assert.equal(openActionLabel(single, false), "Open conversation");

  const multi = makeNotification({
    type: "cross-channel",
    payload: {
      count: 3,
      channels: ["weixin", "feishu"],
      latestAt: "2026-12-22T11:28:00.000Z",
      sessions: [
        { sessionId: "ext-1", channel: "weixin", title: "周末聚餐", replyCount: 2, latestAt: "2026-12-22T11:28:00.000Z" },
        { sessionId: "ext-2", channel: "feishu", preview: "请确认发版窗口", replyCount: 1, latestAt: "2026-12-22T11:10:00.000Z" }
      ]
    }
  });
  const parsed = crossChannelSessions(multi);
  assert.equal(parsed.length, 2);
  assert.equal(crossChannelSessionLabel(parsed[0], { zh: true, multiChannel: true, showCount: true }), "微信 · 周末聚餐 (2 条)");
  assert.equal(crossChannelSessionLabel(parsed[1], { zh: true, multiChannel: true, showCount: true }), "飞书 · 请确认发版窗口");
  assert.equal(crossChannelSessionLabel(parsed[0], { zh: true, multiChannel: false, showCount: true }), "周末聚餐 (2 条)");
});

test("attention digest renders as one dated card with structured items", () => {
  const digest = makeNotification({
    type: "attention-digest",
    payload: {
      localDate: "2027-01-02",
      count: 2,
      items: [
        { source: "github-actions", sourceKey: "gh:a:1", title: "gusibi/molibot · Verify 失败", summary: "main · failure", severity: "error", at: "2027-01-02T01:00:00.000Z" },
        { source: "mail", sourceKey: "mail:m1", title: "邮件 · 账单到期提醒", summary: "billing@onlinestool.com", severity: "warn", at: "2027-01-02T02:00:00.000Z" }
      ]
    }
  });
  assert.equal(notificationTitle(digest, true), "2027-01-02 关注摘要");
  assert.equal(notificationTypeLabel(digest.type, true), "关注摘要");
  assert.equal(openActionLabel(digest, true), "打开自动任务");
  assert.equal(attentionDigestSummary(digest, true), "2 项需要留意");
  assert.equal(attentionDigestItems(digest).length, 2);
  assert.equal(matchesNotificationCategory(digest, "task"), true);
});

test("follow-up notifications use their task title instead of the generic task label", () => {
  const followUp = makeNotification({
    type: "follow-up",
    refId: "exec-7",
    payload: { planId: "exec-7", title: "监控发版分支", summary: "每两小时检查一次" }
  });
  assert.equal(notificationTitle(followUp, true), "监控发版分支");
  assert.equal(openActionLabel(followUp, true), "查看任务");
  const untitled = makeNotification({ type: "follow-up", payload: {} });
  assert.equal(notificationTitle(untitled, true), "跟进检查");
  assert.equal(notificationTitle(untitled, false), "Follow-up check");
});
