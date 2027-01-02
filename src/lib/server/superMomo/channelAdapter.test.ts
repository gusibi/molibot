import assert from "node:assert/strict";
import test from "node:test";
import {
  formatClarificationText,
  MemoryDeliveryAdapter,
  progressSentence,
  publicStep
} from "./channelAdapter.js";
import type { SuperMomoClarification } from "$lib/shared/superMomo.js";

function clarification(): Pick<SuperMomoClarification, "prompt" | "options"> {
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

test("plain chat omits prefabricated headings while preserving quotes and requested formatting", async () => {
  const { naturalReply } = await import("./channelAdapter.js");
  for (const label of ["**结论：** ", "结论：", "## 核心结论\n", "先说结论：", "先说结论，", "一句话总结：", "总结：", "**先说结论**：", "\n\n结论：", "**结论：**\n", "### 总结\n"]) {
    assert.equal(naturalReply(label + "可以。", "能用吗"), "可以。");
  }
  // Lead-in followed by a labelled paragraph / Markdown heading / bold label.
  assert.equal(naturalReply("可以。\n\n结论：不用换。", "能换吗"), "可以。\n\n不用换。");
  assert.equal(naturalReply("可以。\n\n**结论：** 不用换。", "能换吗"), "可以。\n\n不用换。");
  assert.equal(naturalReply("可以。\n\n**结论**：不用换。", "能换吗"), "可以。\n\n不用换。");
  assert.equal(naturalReply("可以。\n\n## 结论\n\n不用换。", "能换吗"), "可以。\n\n不用换。");
  assert.equal(naturalReply("可以。\n\n### 总结\n不用换。", "能换吗"), "可以。\n\n不用换。");
  assert.equal(naturalReply("可以。\n## 结论\n不用换。", "能换吗"), "可以。\n不用换。");
  assert.equal(naturalReply("可以。\n\n__结论：__ 不用换。", "能换吗"), "可以。\n\n不用换。");
  assert.equal(naturalReply("可以。\n\n结论：不用换。\n\n总结：直接换就行。", "能换吗"), "可以。\n\n不用换。\n\n直接换就行。");
  assert.equal(naturalReply("可以。\n\n结论：**不用换。**", "能换吗"), "可以。\n\n**不用换。**");
  // Do not touch inline prose, dangling labels or quoted originals.
  for (const text of [
    "结论未定。",
    "> 结论：可以。",
    "可以。\n\n> 结论：不用换。",
    "可以。\n\n“结论：不用换。”",
    "原话\n结论：可以。",
    "可以。结论：不用换。",
    "结论：",
    "可以。\n\n结论：",
    "```\n可以。\n\n结论：不用换。\n```",
    "~~~md\n## 结论\n不用换。\n~~~"
  ]) {
    assert.equal(naturalReply(text, "能用吗"), text);
  }
  assert.equal(naturalReply("结论：可以。", "按原文输出"), "结论：可以。");
  assert.equal(naturalReply("可以。\n\n结论：不用换。", "按原文输出"), "可以。\n\n结论：不用换。");
  assert.equal(naturalReply("可以。\n\n结论：不用换。", "用 Markdown 标题输出，保留加粗"), "可以。\n\n结论：不用换。");
  assert.equal(naturalReply("可以。\n\n结论：不用换。", "给我加个标题和加粗"), "可以。\n\n结论：不用换。");
  // Negative instructions are not a request to keep the heading.
  assert.equal(naturalReply("结论：可以。", "不要用结论开头，直接说"), "可以。");
  assert.equal(naturalReply("结论：可以。", "别先说结论"), "可以。");
  assert.equal(naturalReply("可以。\n\n结论：不用换。", "不要用“结论：”这种标题，直接说"), "可以。\n\n不用换。");
  assert.equal(naturalReply("可以。\n\n**结论：** 不用换。", "不要写总结标题"), "可以。\n\n不用换。");
  assert.equal(naturalReply("结论：可以。", "用标题格式并包含结论"), "结论：可以。");
});

test("publicStep keeps concrete action labels and drops vague, internal or unsafe ones", () => {
  assert.equal(publicStep("bash", "Sandbox: 检查 CUA 是否已安装"), "检查 CUA 是否已安装");
  assert.equal(publicStep("bash", "Host Bash: 安装依赖"), "安装依赖");
  assert.equal(publicStep("bash", "运行 MOMO 回归测试"), "运行 MOMO 回归测试");
  assert.equal(publicStep("bash", "正在检查项目结构。"), "检查项目结构");
  assert.equal(publicStep("bash", "执行命令"), "");
  assert.equal(publicStep("bash", "bash"), "");
  assert.equal(publicStep("bash", "检查 /Users/alice/.ssh/id_rsa"), "");
  assert.equal(publicStep("bash", "检查 token=abcd1234"), "");
  assert.equal(publicStep("bash", "读取密钥文件"), "");
  assert.equal(publicStep("thinking", "检查项目结构"), "");
  assert.equal(publicStep("web_fetch", "web_fetch"), "读取网页");
});

test("progressSentence stays silent without a concrete step or completed lookup", () => {
  assert.equal(progressSentence("直接回答这个问题", "", 0), "");
  assert.equal(progressSentence("查一下 CUA", "检查 CUA 是否已安装", 0), "正在检查 CUA 是否已安装。");
  assert.equal(progressSentence("查一下 CUA", "", 2), "已完成 2 次查询，正在核对返回的信息。");
});
