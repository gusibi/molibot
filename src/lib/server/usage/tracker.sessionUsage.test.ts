import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AiUsageTracker } from "$lib/server/usage/tracker.js";

// Spec numbers from docs/requirements/session-usage-summary.md: three reported
// turns of 45,521 / 20,760 / 21,803 tokens → session total 88,084 with 8,114
// cache-read of 84,028 full input (9.66%), plus a zero-token failure and a
// foreign session that must not leak in.
test("getSessionUsage sums every token kind for one session and derives nothing", () => {
  const tracker = new AiUsageTracker({ usageDir: mkdtempSync(join(tmpdir(), "molibot-session-summary-")) });
  tracker.record({ channel: "web", provider: "pi", model: "deepseek", sessionId: "s-1", inputTokens: 40_000, cacheReadTokens: 4_000, outputTokens: 1_521, totalTokens: 45_521 });
  tracker.record({ channel: "web", provider: "pi", model: "deepseek", sessionId: "s-1", inputTokens: 18_000, cacheReadTokens: 2_000, outputTokens: 760, totalTokens: 20_760 });
  tracker.record({ channel: "web", provider: "pi", model: "deepseek", sessionId: "s-1", inputTokens: 17_914, cacheReadTokens: 2_114, outputTokens: 1_775, totalTokens: 21_803 });
  tracker.record({ channel: "web", provider: "pi", model: "deepseek", sessionId: "s-1", status: "error", errorCode: "provider_failed" });
  tracker.record({ channel: "web", provider: "pi", model: "deepseek", sessionId: "s-other", inputTokens: 9_999, outputTokens: 1, totalTokens: 10_000 });
  tracker.record({ channel: "miniapp", provider: "host", model: "text", inputTokens: 5, outputTokens: 1, totalTokens: 6 });

  const summary = tracker.getSessionUsage("s-1");
  assert.deepEqual(
    { requests: summary.requests, input: summary.inputTokens, output: summary.outputTokens, read: summary.cacheReadTokens, write: summary.cacheWriteTokens, total: summary.totalTokens },
    { requests: 4, input: 75_914, output: 4_056, read: 8_114, write: 0, total: 88_084 }
  );
  // Full input = uncached + cache read + cache write; the ratio never averages
  // per-turn percentages (45,521… turns would average 6.3%).
  const fullInput = summary.inputTokens + summary.cacheReadTokens + summary.cacheWriteTokens;
  assert.equal(fullInput, 84_028);
  assert.equal(Math.round((summary.cacheReadTokens / fullInput) * 100), 10);
  assert.ok(Math.abs(summary.cacheReadTokens / fullInput - 0.0966) < 0.0005);
  assert.ok(summary.coverageStart !== null && summary.coverageStart <= tracker.list()[tracker.list().length - 1].ts);
});

test("getSessionUsage returns zeros with null coverage for unknown or blank sessions", () => {
  const tracker = new AiUsageTracker({ usageDir: mkdtempSync(join(tmpdir(), "molibot-session-summary-empty-")) });
  tracker.record({ channel: "web", provider: "pi", model: "deepseek", sessionId: "s-1", inputTokens: 10, outputTokens: 1, totalTokens: 11 });

  const unknown = tracker.getSessionUsage("s-missing");
  assert.deepEqual({ requests: unknown.requests, totalTokens: unknown.totalTokens, coverageStart: unknown.coverageStart }, { requests: 0, totalTokens: 0, coverageStart: null });
  const blank = tracker.getSessionUsage("  ");
  assert.equal(blank.requests, 0);
  assert.equal(blank.coverageStart, null);
});


test("committed response usage is counted once across tracker reopen and rejects conflicting facts", () => {
  const usageDir = mkdtempSync(join(tmpdir(), "molibot-usage-receipts-"));
  const input = { channel: "web", botId: "bot", provider: "pi", model: "model", sessionId: "s-1", requestId: "entry-1", inputTokens: 10, outputTokens: 2 };
  const first = new AiUsageTracker({ usageDir });
  first.record(input);
  const reopened = new AiUsageTracker({ usageDir });
  reopened.record(input);
  assert.equal(reopened.getSessionUsage("s-1").requests, 1);
  assert.equal(reopened.getSessionUsage("s-1").totalTokens, 12);
  assert.equal(reopened.list()[0].requestId, "entry-1");
  assert.throws(() => reopened.record({ ...input, outputTokens: 3 }), /conflicting/);
  reopened.record({ ...input, requestId: "entry-2" });
  first.record({ ...input, requestId: "entry-2" });
  assert.equal(first.getSessionUsage("s-1").requests, 2);
  reopened.record({ ...input, sessionId: "s-2" });
  assert.equal(reopened.getSessionUsage("s-2").requests, 1);
});

test("explicit provider costs survive tracker reopen while absent prices stay unknown", () => {
  const usageDir = mkdtempSync(join(tmpdir(), "molibot-cost-receipts-"));
  try {
    const tracker = new AiUsageTracker({ usageDir });
    const paid = { requestId: "paid", channel: "web", botId: "owner", provider: "fixture", model: "classifier", totalTokens: 4, estimatedCostUsd: 0.03 };
    tracker.record(paid);
    tracker.record({ ...paid, requestId: "unknown", estimatedCostUsd: undefined });
    const reopened = new AiUsageTracker({ usageDir });
    reopened.record(paid);
    assert.equal(reopened.list().length, 2);
    assert.equal(reopened.list().find(row => row.requestId === "paid")!.estimatedCostUsd, 0.03);
    assert.equal(reopened.list().find(row => row.requestId === "unknown")!.estimatedCostUsd, undefined);
  } finally { rmSync(usageDir, { recursive: true, force: true }); }
});

test("getSessionUsage updates incrementally on record and merges live imageUsageSource without rescanning ledger", () => {
  const usageDir = mkdtempSync(join(tmpdir(), "molibot-session-usage-index-"));
  try {
    let imageCalls = 0;
    const tracker = new AiUsageTracker({
      usageDir,
      imageUsageSource: () => {
        imageCalls += 1;
        return [{
          ts: "2026-12-10T01:00:00.000Z",
          channel: "web",
          botId: "default",
          sessionId: "s-hot",
          provider: "pi",
          model: "img",
          api: "images",
          capability: "image",
          inputTokens: 10,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          totalTokens: 30,
          estimatedCostUsd: 0.02
        }];
      }
    });
    tracker.record({ channel: "web", botId: "default", sessionId: "s-hot", provider: "openai", model: "gpt", inputTokens: 100, outputTokens: 50, totalTokens: 150 });
    const first = tracker.getSessionUsage("s-hot");
    assert.equal(first.requests, 2);
    assert.equal(first.totalTokens, 180);
    assert.equal(first.imageEstimatedCostUsd, 0.02);

    tracker.record({ channel: "web", botId: "default", sessionId: "s-hot", provider: "openai", model: "gpt", inputTokens: 200, outputTokens: 50, totalTokens: 250 });
    const second = tracker.getSessionUsage("s-hot");
    assert.equal(second.requests, 3);
    assert.equal(second.totalTokens, 430);
    assert.equal(imageCalls, 2);
  } finally { rmSync(usageDir, { recursive: true, force: true }); }
});
