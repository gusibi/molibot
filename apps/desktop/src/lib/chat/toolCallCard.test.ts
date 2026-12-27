import assert from "node:assert/strict";
import test from "node:test";
import { activityDurationMs, formatToolCallDuration, toolCallName, toolCallSummary } from "./toolCallCard";

test("the live timer keeps tenths under a minute and a finished quick call drops to milliseconds", () => {
  assert.equal(formatToolCallDuration(0, true), "0.0s");
  assert.equal(formatToolCallDuration(340, true), "0.3s");
  assert.equal(formatToolCallDuration(340, false), "340ms");
  assert.equal(formatToolCallDuration(12_340, true), "12.3s");
  assert.equal(formatToolCallDuration(12_340, false), "12.3s");
  // Never shows "0ms" for a finished instant; at least 1ms is claimed.
  assert.equal(formatToolCallDuration(0, false), "1ms");
  assert.equal(formatToolCallDuration(Number.NaN, false), "1ms");
  assert.equal(formatToolCallDuration(-50, true), "0.0s");
});

test("long tool durations use the compact minute/hour/day ladder", () => {
  assert.equal(formatToolCallDuration(60_000, false), "1m 00s");
  assert.equal(formatToolCallDuration(75_400, false), "1m 15s");
  assert.equal(formatToolCallDuration(2 * 3_600_000 + 5 * 60_000, false), "2h 05m");
  assert.equal(formatToolCallDuration(3 * 86_400_000 + 3 * 3_600_000, false), "3d 3h");
});

test("recorded duration wins, then the timestamp span fills in", () => {
  assert.equal(activityDurationMs({ durationMs: 1_500 }), 1_500);
  assert.equal(activityDurationMs({ durationMs: 0, startedAt: "2026-08-14T12:00:00.000Z", finishedAt: "2026-08-14T12:00:02.000Z" }), 0);
  assert.equal(activityDurationMs({ startedAt: "2026-08-14T12:00:00.000Z", finishedAt: "2026-08-14T12:00:02.500Z" }), 2_500);
  assert.equal(activityDurationMs({ startedAt: "not a date", finishedAt: "2026-08-14T12:00:02.500Z" }), undefined);
  assert.equal(activityDurationMs({}), undefined);
});

test("tool names use the tool id, notes stay nameless, subagents do not borrow their generated key", () => {
  assert.equal(toolCallName({ kind: "tool", tool: "read", key: "read-1" }), "read");
  assert.equal(toolCallName({ kind: "tool", key: "write-12" }), "write");
  assert.equal(toolCallName({ kind: "note", key: "note-处理中" }), "");
  assert.equal(toolCallName({ kind: "subagent", key: "subagent:writer:0" }), "subagent");
  assert.equal(toolCallName({ kind: "subagent", tool: "explore", key: "subagent:writer:0" }), "explore");
});

test("a summary that only repeats the tool name is dropped", () => {
  assert.equal(toolCallSummary({ label: "write" }, "write"), "");
  assert.equal(toolCallSummary({ label: " Read " }, "read"), "");
  assert.equal(toolCallSummary({ label: "读取 package.json" }, "read"), "读取 package.json");
  assert.equal(toolCallSummary({ label: "   " }, "read"), "");
  assert.equal(toolCallSummary({ label: "处理中" }, ""), "处理中");
});
