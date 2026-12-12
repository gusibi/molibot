import test from "node:test";
import assert from "node:assert/strict";
import { translator } from "../i18n";
import { eventKindEyebrow, isEventPrompt, parseEventPrompt, taskHeadline } from "./eventPrompt";

const copy = translator("en");

test("parseEventPrompt splits the scheduler envelope from the instruction", () => {
  const parsed = parseEventPrompt(
    "[EVENT:task-1797056346469-hx150k.json:one-shot:2026-12-12T06:20:30.000Z] 生成一份今日状态简报"
  );
  assert.deepEqual(parsed, {
    filename: "task-1797056346469-hx150k.json",
    kind: "one-shot",
    schedule: "2026-12-12T06:20:30.000Z",
    text: "生成一份今日状态简报"
  });
});

test("parseEventPrompt accepts an envelope without a schedule and multi-line instructions", () => {
  const parsed = parseEventPrompt("[EVENT:event-1778258863702.json:periodic]\nDo the scheduled thing");
  assert.equal(parsed?.kind, "periodic");
  assert.equal(parsed?.schedule, "");
  assert.equal(parsed?.text, "Do the scheduled thing");
});

test("ordinary messages that merely mention the word EVENT are not triggers", () => {
  assert.equal(parseEventPrompt("请解释 /hosttools 命令和 [EVENT:...] 的区别"), null);
  assert.equal(isEventPrompt("请解释 [EVENT:...] 的区别"), false);
  assert.equal(isEventPrompt("[EVENT:task-1.json:one-shot] run"), true);
});

test("taskHeadline never exposes an event envelope", () => {
  assert.equal(
    taskHeadline("[EVENT:task-1.json:one-shot:2026-12-12T06:20:30.000Z] Use render_ui to produce a report", copy),
    "Background task"
  );
  assert.equal(taskHeadline("Prepare the weekly report", copy), "Prepare the weekly report");
  assert.equal(taskHeadline("", copy), "");
  assert.equal(taskHeadline(undefined, copy), "");
  assert.match(taskHeadline("x".repeat(120), copy), /…$/);
});

test("eventKindEyebrow only calls a repeating trigger a scheduled task", () => {
  assert.equal(eventKindEyebrow("one-shot", copy), "One-shot task");
  assert.equal(eventKindEyebrow("periodic", copy), "Scheduled task");
  assert.equal(eventKindEyebrow("custom", copy), "Automated task");
  assert.equal(eventKindEyebrow("", copy), "Automated task");
  const zh = translator("zh-CN");
  assert.equal(eventKindEyebrow("one-shot", zh), "一次性任务");
  assert.equal(eventKindEyebrow("periodic", zh), "定时任务");
});
