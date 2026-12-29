import assert from "node:assert/strict";
import test from "node:test";
import {
  formatClarificationText,
  MemoryDeliveryAdapter
} from "./channelAdapter.js";
import type { SuperEntryClarification } from "$lib/shared/superEntry.js";

function clarification(): Pick<SuperEntryClarification, "prompt" | "options"> {
  return {
    prompt: "请选择要使用的账号或项目",
    options: [
      { id: "one", label: "Alpha 项目", description: "主项目" },
      { id: "two", label: "Beta 项目" },
      { id: "cancel", label: "取消" }
    ]
  };
}

test("plain-text clarification fallback numbers 2-3 options and cancel", () => {
  const text = formatClarificationText(clarification());
  const lines = text.split("\n");
  assert.equal(lines[0], "请选择要使用的账号或项目");
  assert.match(lines[1], /^1\. Alpha 项目 — 主项目$/);
  assert.match(lines[2], /^2\. Beta 项目$/);
  assert.match(lines[3], /^3\. 取消$/);
  assert.match(lines[4], /取消/);
});

test("memory delivery fixture dedupes by idempotency key and keeps reply routing", async () => {
  const adapter = new MemoryDeliveryAdapter("feishu");
  const first = await adapter.sendText({
    chatId: "c-1", threadId: "t-1", replyToMessageId: "m-1",
    text: "第一次", idempotencyKey: "key-1"
  });
  const duplicate = await adapter.sendText({
    chatId: "c-1", threadId: "t-1", replyToMessageId: "m-1",
    text: "第一次", idempotencyKey: "key-1"
  });
  assert.equal(first.messageId, duplicate.messageId);
  assert.equal(adapter.sent.length, 1);
  assert.deepEqual(adapter.sent[0], {
    chatId: "c-1", threadId: "t-1", replyToMessageId: "m-1",
    idempotencyKey: "key-1", text: "第一次", kind: "answer"
  });
});

test("memory delivery fixture records failure and uncertain outcomes distinctly", async () => {
  const adapter = new MemoryDeliveryAdapter("telegram");
  adapter.failNext = true;
  await assert.rejects(() => adapter.sendText({ chatId: "c", text: "失败", idempotencyKey: "fail-1" }));
  assert.equal(adapter.sent.length, 0);

  adapter.uncertainNext = true;
  const uncertain = await adapter.sendText({ chatId: "c", text: "未知", idempotencyKey: "unknown-1" });
  assert.equal(uncertain.uncertain, true);
  assert.equal(adapter.sent.length, 1);

  const expectations = new MemoryDeliveryAdapter("weixin", { "fail-2": "fail", "unknown-2": "uncertain" });
  await assert.rejects(() => expectations.sendText({ chatId: "c", text: "失败", idempotencyKey: "fail-2" }));
  const expectedUncertain = await expectations.sendText({ chatId: "c", text: "未知", idempotencyKey: "unknown-2" });
  assert.equal(expectedUncertain.uncertain, true);
});
