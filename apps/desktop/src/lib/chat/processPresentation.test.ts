import assert from "node:assert/strict";
import test from "node:test";
import { translator } from "../i18n";
import { processPresentation } from "./processPresentation";
import type { TranscriptProcessBlock } from "./transcript";

test("visible progress uses structured status, never model commentary, thinking or tool payloads", () => {
  const blocks: TranscriptProcessBlock[] = [
    { id: "thinking", kind: "thinking", content: "PRIVATE_REASONING" },
    { id: "a", kind: "text", content: "已抓取原文。" },
    { id: "b", kind: "text", content: "正在整理图片。" },
    { id: "c", kind: "text", content: "准备校验文章。" },
    { id: "tools", kind: "activities", activities: [{ key: "bash", kind: "tool", tool: "bash", label: "校验文章", state: "running", summary: "RAW_LOG", startedAt: "2026-10-08T00:00:00Z" }] }
  ];
  const result = processPresentation(blocks, translator("zh-CN"));
  assert.equal(result.status, "正在执行命令…");
  assert.equal(result.detail, "校验文章");
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_REASONING|RAW_LOG|已抓取原文|正在整理图片|准备校验文章/);
});

test("App recovery progress is localized without exposing provider diagnostics", () => {
  const blocks: TranscriptProcessBlock[] = [{ id: "retry", kind: "activities", activities: [{ key: "app:1", kind: "retry", state: "running", label: "server fallback label", summary: "RAW_ENDPOINT",
    retry: { phase: "countdown", attempt: 3, maxRetries: 10, remainingSeconds: 5 } }] }];
  assert.equal(processPresentation(blocks, translator("en")).status, "Model connection interrupted; retrying in 5s · 3/10");
  assert.equal(processPresentation(blocks, translator("zh-CN")).status, "模型连接中断，5 秒后重试 · 3/10");
  assert.doesNotMatch(JSON.stringify(processPresentation(blocks, translator("en"))), /RAW_ENDPOINT|server fallback/);
  // The transcript entry names a recovery itself; every other live phase is
  // narrated once, by the pinned run-status row.
  assert.equal(processPresentation(blocks, translator("en")).retrying, true);
});

test("routine phases are not flagged as a recovery", () => {
  const blocks: TranscriptProcessBlock[] = [{ id: "tools", kind: "activities", activities: [{ key: "read", kind: "tool", tool: "read", label: "login.ts", state: "running" }] }];
  assert.equal(processPresentation(blocks, translator("en")).retrying, false);
  assert.equal(processPresentation([], translator("en")).retrying, false);
});

test("missing commentary gets a localized honest status and ignores terminal tools", () => {
  const blocks: TranscriptProcessBlock[] = [{ id: "tools", kind: "activities", activities: [{ key: "parent", kind: "tool", tool: "subagent", label: "subagent", state: "running" }, { key: "done", kind: "tool", tool: "read", label: "read", state: "success" }] }];
  assert.equal(processPresentation(blocks, translator("en")).status, "A subagent is working on the delegated task…");
  assert.equal(processPresentation([], translator("zh-CN")).status, "正在思考");
  assert.equal(processPresentation([], translator("en")).status, "Thinking");
});
