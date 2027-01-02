import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { EventExecutionLease } from "$lib/server/agent/eventsLeaseStore.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { classifyTaskAttention, digestWindow, evaluateConditionalAttention, isInQuietHours } from "./attentionPolicy.js";
import { HomeNotificationStore } from "./homeNotifications.js";
import { reconcileDailyAttentionDigest } from "./taskAttention.js";

function makeStore(t: { after: (fn: () => void) => void }): HomeNotificationStore {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-attention-"));
  const original = { ...storagePaths };
  storagePaths.notificationsDbFile = path.join(root, "notifications.sqlite");
  t.after(() => { Object.assign(storagePaths, original); rmSync(root, { recursive: true, force: true }); });
  return new HomeNotificationStore(storagePaths.notificationsDbFile);
}

function lease(overrides: Partial<EventExecutionLease>): EventExecutionLease {
  return {
    id: "lease-1",
    leaseScope: "default",
    eventFile: "periodic-1.json",
    eventType: "periodic",
    triggerSlot: "2027-01-01T10:00",
    chatId: "chat-1",
    sessionId: "session-1",
    channel: "web",
    taskId: "task-1",
    runId: "run-1",
    status: "completed",
    attempt: 1,
    maxAttempts: 3,
    timeoutMs: 120000,
    startedAt: "2027-01-01T10:00:00.000Z",
    lastHeartbeatAt: "2027-01-01T10:00:01.000Z",
    finishedAt: "2027-01-01T10:01:00.000Z",
    eventPayloadJson: JSON.stringify({ text: "[EVENT:periodic-1.json:periodic:0 10 * * *] 检查今日事项" }),
    ...overrides
  };
}

test("quiet hours 22:00–09:00 defer conditional delivery and keep late-evening items for next morning", t => {
  const tz = "Asia/Shanghai";
  assert.equal(isInQuietHours(new Date("2027-01-01T13:59:00.000Z"), tz, 22, 9), false); // 21:59 local
  assert.equal(isInQuietHours(new Date("2027-01-01T14:00:00.000Z"), tz, 22, 9), true); // 22:00 local
  assert.equal(isInQuietHours(new Date("2027-01-02T00:59:00.000Z"), tz, 22, 9), true); // 08:59 local
  assert.equal(isInQuietHours(new Date("2027-01-02T01:00:00.000Z"), tz, 22, 9), false); // 09:00 local

  const evening = new Date("2027-01-01T15:30:00.000Z"); // 23:30 local
  const morning = new Date("2027-01-02T01:05:00.000Z"); // 09:05 local
  assert.equal(digestWindow(evening, tz, 22).key, digestWindow(morning, tz, 22).key);
  assert.equal(digestWindow(morning, tz, 22).key, "2027-01-02");

  const store = makeStore(t);
  const settings = { ...defaultRuntimeSettings, timezone: tz };
  const eveningLease = lease({
    id: "late-evening",
    finishedAt: evening.toISOString(),
    eventPayloadJson: JSON.stringify({ text: "[EVENT:a.json:periodic:30 23 * * *] 每晚检查" }),
    status: "failed",
    lastError: "接口超时"
  });
  const deps = {
    homeNotifications: store,
    getSettings: () => settings,
    listFinishedSince: () => [eveningLease]
  };

  const deferred = reconcileDailyAttentionDigest({ ...deps, now: () => evening });
  assert.equal(deferred.status, "quiet_hours");
  assert.equal(store.list({ status: "unread" }).length, 0);

  const delivered = reconcileDailyAttentionDigest({ ...deps, now: () => morning });
  assert.equal(delivered.status, "delivered");
  assert.equal(delivered.items.length, 1);
  const row = store.list({ status: "unread" })[0];
  assert.equal(row.type, "attention-digest");
  assert.equal((row.payload.items as Array<{ title: string }>)[0].title, "每晚检查");
});

test("routine all-zero task results stay silent; failures and explicit result markers surface", t => {
  const store = makeStore(t);
  const now = new Date("2027-01-01T04:00:00.000Z"); // 12:00 Asia/Shanghai
  const settings = { ...defaultRuntimeSettings, timezone: "Asia/Shanghai" };
  const silentLease = lease({ id: "ok", result: { completedTargets: 3, committedMemories: 0, archivedCount: 2 } });
  const reviewLease = lease({ id: "review", result: { pendingReviewCount: 2 } });
  let leases = [silentLease];
  const deps = {
    homeNotifications: store,
    getSettings: () => settings,
    listFinishedSince: () => leases,
    readResultText: (_id: string, sessionId: string) => sessionId === "session-1" ? "今日无异常" : "预算部分仍为空，需要你确认后继续。"
  };

  assert.equal(reconcileDailyAttentionDigest({ ...deps, now: () => now }).status, "silent");
  assert.equal(store.list({ status: "all" }).length, 0);

  leases = [silentLease, reviewLease];
  const result = reconcileDailyAttentionDigest({ ...deps, now: () => now });
  assert.equal(result.status, "delivered");
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].severity, "info");
  assert.equal(store.list({ status: "unread" }).length, 1);
});

test("classifyTaskAttention never treats the instruction envelope as a result marker", () => {
  // The classifier receives result text only; callers must strip the envelope.
  const instructionAsResult = classifyTaskAttention({
    status: "success",
    resultText: "[EVENT:a.json:periodic:0 8 * * *] 检查是否有失败或异常需要关注"
  });
  assert.equal(instructionAsResult.reason, "result_marker");
  const marker = classifyTaskAttention({ status: "success", resultText: "CI 失败，需要你处理" });
  assert.equal(marker.worthAttention, true);
  assert.equal(classifyTaskAttention({ status: "error", error: "timeout" }).severity, "error");
  assert.equal(classifyTaskAttention({ status: "success", resultText: "一切正常" }).reason, "silent");
  assert.equal(classifyTaskAttention({ status: "success", resultText: "没有发现异常" }).reason, "silent");
});

test("turning off task results silences leases while keeping external source items", t => {
  const store = makeStore(t);
  const now = new Date("2027-01-01T04:00:00.000Z");
  const base = defaultRuntimeSettings;
  const settings = {
    ...base,
    timezone: "Asia/Shanghai",
    attentionDigest: { ...base.attentionDigest, includeTaskResults: false }
  };
  const failed = lease({ id: "failed", status: "failed", lastError: "超时" });
  const result = reconcileDailyAttentionDigest({
    homeNotifications: store,
    getSettings: () => settings,
    listFinishedSince: () => [failed],
    extraItems: [{
      source: "github-actions",
      sourceKey: "gh-actions:a/b:1",
      title: "a/b · Verify 失败",
      summary: "main · push",
      severity: "error",
      at: "2027-01-01T03:00:00.000Z"
    }],
    now: () => now
  });
  assert.equal(result.status, "delivered");
  assert.deepEqual(result.items.map(item => item.sourceKey), ["gh-actions:a/b:1"]);
});

test("daily cap and disabled policy are deterministic", () => {
  const now = new Date("2027-01-01T04:00:00.000Z");
  const policy = { ...defaultRuntimeSettings.attentionDigest };
  assert.equal(evaluateConditionalAttention({
    now, timezone: "Asia/Shanghai", policy,
    deliveriesToday: 2, lastDeliveredAt: new Map(), sourceKey: "daily-digest:2027-01-01"
  }).reason, "daily_cap");
  assert.equal(evaluateConditionalAttention({
    now, timezone: "Asia/Shanghai", policy: { ...policy, enabled: false },
    deliveriesToday: 0, lastDeliveredAt: new Map(), sourceKey: "daily-digest:2027-01-01"
  }).reason, "disabled");
});
