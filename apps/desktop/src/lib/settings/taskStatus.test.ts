import assert from "node:assert/strict";
import test from "node:test";
import {
  formatRelativeUntilTarget,
  resolveAgendaSlotBadge,
  resolveCurrentRunStatusText,
  resolveNextUpDisplay,
  resolvePrimaryTaskStatusText,
  type TaskStatusLabels
} from "./taskStatus";

const zhLabels: TaskStatusLabels = {
  running: "运行中",
  starting: "正在启动",
  paused: "已暂停",
  enabled: "已启用",
  idle: "空闲",
  neverRunYet: "尚未运行",
  reminderPending: "提醒",
  reminderReminded: "已提醒",
  nextUp: "即将执行",
  relativeSoon: "即将执行",
  relativeInMinutes: "{count} 分钟后",
  relativeInHours: "{count} 小时后",
  relativeInDays: "{count} 天后",
  fallbackStatus: (s) => (s === "error" ? "错误" : s === "skipped" ? "已跳过" : s),
  executionStatus: (s) => s
};

test("running one-shot task displays consistent running status across list, detail, next-up banner, and agenda slot", () => {
  const scheduledAt = new Date("2026-12-12T12:09:00+08:00");
  const now = new Date("2026-12-12T12:14:00+08:00");
  const task = { type: "one-shot" as const, status: "pending", enabled: true, active: true };
  const flags = { running: true, starting: false };

  assert.equal(resolvePrimaryTaskStatusText(task, flags, zhLabels), "运行中");
  assert.equal(resolveCurrentRunStatusText(task, flags, zhLabels), "运行中");

  const nextUp = resolveNextUpDisplay(scheduledAt, now, flags, zhLabels);
  assert.equal(nextUp.badgeText, "运行中");
  assert.equal(nextUp.tone, "running");
  assert.equal(nextUp.countdownText, "", "running banner must not show a duplicate '即将触发' pill");

  const slot = resolveAgendaSlotBadge(task, scheduledAt, now, true, flags, zhLabels);
  assert.equal(slot.text, "运行中");
  assert.equal(slot.tone, "running");
});

test("starting task displays consistent starting status across all surfaces", () => {
  const scheduledAt = new Date("2026-12-12T12:15:00+08:00");
  const now = new Date("2026-12-12T12:14:50+08:00");
  const task = { type: "periodic" as const, status: "active", enabled: true, active: false };
  const flags = { running: false, starting: true };

  assert.equal(resolvePrimaryTaskStatusText(task, flags, zhLabels), "正在启动");
  assert.equal(resolveCurrentRunStatusText(task, flags, zhLabels), "正在启动");
  assert.deepEqual(resolveNextUpDisplay(scheduledAt, now, flags, zhLabels), {
    badgeText: "正在启动",
    tone: "starting",
    countdownText: ""
  });
  assert.deepEqual(resolveAgendaSlotBadge(task, scheduledAt, now, true, flags, zhLabels), {
    text: "正在启动",
    tone: "starting"
  });
});

test("upcoming task due within 1 minute uses unified wording and avoids duplicate banner badges", () => {
  const scheduledAt = new Date("2026-12-12T12:15:00+08:00");
  const now = new Date("2026-12-12T12:14:30+08:00");
  const task = { type: "one-shot" as const, status: "pending", enabled: true, active: false };
  const flags = { running: false, starting: false };

  assert.equal(resolvePrimaryTaskStatusText(task, flags, zhLabels), "提醒");
  assert.equal(formatRelativeUntilTarget(scheduledAt, now, zhLabels), "即将执行");

  const nextUp = resolveNextUpDisplay(scheduledAt, now, flags, zhLabels);
  assert.equal(nextUp.badgeText, "即将执行");
  assert.equal(nextUp.countdownText, "", "banner must not show '即将执行' twice");

  const slot = resolveAgendaSlotBadge(task, scheduledAt, now, true, flags, zhLabels);
  assert.equal(slot.text, "即将执行");
  assert.equal(slot.tone, "next");
});

test("upcoming task further in the future displays countdown alongside next-up badge", () => {
  const scheduledAt = new Date("2026-12-12T12:30:00+08:00");
  const now = new Date("2026-12-12T12:14:00+08:00");
  const task = { type: "periodic" as const, status: "active", enabled: true, active: false };
  const flags = { running: false, starting: false };

  const nextUp = resolveNextUpDisplay(scheduledAt, now, flags, zhLabels);
  assert.equal(nextUp.badgeText, "即将执行");
  assert.equal(nextUp.countdownText, "16 分钟后");

  const slot = resolveAgendaSlotBadge(task, scheduledAt, now, true, flags, zhLabels);
  assert.equal(slot.text, "16 分钟后");
  assert.equal(slot.tone, "next");
});
