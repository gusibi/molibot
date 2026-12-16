import assert from "node:assert/strict";
import test from "node:test";
import {
  describesProjectFileMutationClaim,
  getFileOutputReceipt,
  getFileMutationReceipt,
  isProviderCapacityError,
  isRetryableModelError,
  describesUnexecutedMiniAppChange,
  isProjectFileMutationReceipt,
  isMiniAppInstallReceipt,
  modelRetryDelayMs,
  REPEATED_TOOL_FAILURE_NOTICE_THRESHOLD,
  resolveFinalErrorAction,
  finalErrorUserMessage,
  resolvePromptAttemptDecision,
  shouldCountToolResultAsFailure,
  shouldEmitFinalRunnerError,
  toolFailureSignature,
  trackRepeatedToolFailure,
  verifyProjectFileMutationClaim
} from "$lib/server/agent/core/runnerRetryState.js";

test("Project file completion claims require a successful Project mutation receipt", () => {
  const fabricated = [
    "改动记录（git diff）",
    "```diff",
    "diff --git a/@02-内容创作/a.md b/@02-内容创作/a.md",
    "+invented",
    "```",
    "文件已保存至你指定的目录。"
  ].join("\n");
  assert.equal(describesProjectFileMutationClaim(fabricated), true);
  assert.equal(describesProjectFileMutationClaim("文件尚未修改；目标路径不存在。"), false);
  assert.equal(describesProjectFileMutationClaim("建议修改这个文件。"), false);
  assert.equal(describesProjectFileMutationClaim("公众号短文案已经生成完成。"), false);

  assert.equal(isProjectFileMutationReceipt("edit", true, { details: { rootKind: "project", action: "modified", relativePath: "a.md" } }), false);
  assert.equal(isProjectFileMutationReceipt("edit", false, { details: { rootKind: "scratch", action: "modified", relativePath: "a.md" } }), false);
  assert.equal(isProjectFileMutationReceipt("edit", false, { details: { rootKind: "project", action: "modified", relativePath: "a.md" } }), true);
  assert.equal(isProjectFileMutationReceipt("write", false, { details: { rootKind: "project", action: "created", relativePath: "b.md" } }), true);
  assert.deepEqual(getFileMutationReceipt("write", false, { details: { rootKind: "scratch", action: "created", relativePath: "report.md" } }), {
    rootKind: "scratch",
    action: "created",
    relativePath: "report.md"
  });

  const verified = verifyProjectFileMutationClaim({
    finalText: fabricated,
    userMessage: "你改了什么？",
    successfulMutationCount: 0
  });
  assert.equal(verified.corrected, true);
  assert.doesNotMatch(verified.text, /diff --git|文件已保存/);
  assert.match(verified.text, /没有成功的文件写入回执/);

  assert.deepEqual(
    verifyProjectFileMutationClaim({
      finalText: fabricated,
      userMessage: "请修改文件",
      successfulMutationCount: 1
    }),
    { text: fabricated, corrected: false }
  );
});

test("successful file-producing tools expose a final output receipt", () => {
  assert.deepEqual(getFileOutputReceipt(false, {
    details: { rootKind: "project", action: "generated", relativePath: "dist/report.pdf" }
  }), {
    rootKind: "project",
    action: "generated",
    relativePath: "dist/report.pdf"
  });
  assert.equal(getFileOutputReceipt(true, {
    details: { rootKind: "project", action: "created", relativePath: "failed.md" }
  }), null);
  assert.equal(getFileOutputReceipt(false, { details: { action: "created" } }), null);
});

test("Mini App completion prose is distinguishable from an honest blocked report", () => {
  assert.equal(describesUnexecutedMiniAppChange("✅ 已为你完成 Mini App 安装和更新，manifest.json 是 1.1.0。"), true);
  assert.equal(describesUnexecutedMiniAppChange("我现在真正更新了 ~/.molibot/miniapps/apps/expense-tracker。"), true);
  assert.equal(describesUnexecutedMiniAppChange("由于路径被拒绝，尚未完成小程序安装。"), false);
  assert.equal(describesUnexecutedMiniAppChange("下面解释如何安装普通 npm 包。"), false);
});

test("only a successful miniAppManage install result counts as an install receipt", () => {
  const receipt = {
    details: {
      action: "install",
      appId: "expense-tracker",
      version: "1.1.0",
      manifestHash: "abc123"
    }
  };
  assert.equal(isMiniAppInstallReceipt("miniAppManage", false, receipt), true);
  assert.equal(isMiniAppInstallReceipt("miniAppManage", true, receipt), false);
  assert.equal(isMiniAppInstallReceipt("miniAppManage", false, {
    details: { ...receipt.details, action: "validate" }
  }), false);
  assert.equal(isMiniAppInstallReceipt("write", false, receipt), false);
});

test("retryable 429 error stays a retryable request error instead of collapsing into empty response", () => {
  const result = resolvePromptAttemptDecision({
    stopReason: "error",
    errorMessage: "Chat upstream returned 429",
    finalText: "",
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2
  });

  assert.deepEqual(result, {
    kind: "retryable_error",
    message: "Chat upstream returned 429"
  });
});

test("final attempt keeps a terminal request error when retries are exhausted", () => {
  const result = resolvePromptAttemptDecision({
    stopReason: "error",
    errorMessage: "Chat upstream returned 429",
    finalText: "",
    attemptCount: 2,
    maxModelRetries: 2,
    maxEmptyRetries: 2
  });

  assert.deepEqual(result, {
    kind: "terminal_error",
    message: "Chat upstream returned 429"
  });
});

test("a retryable error becomes terminal once tools have executed, to avoid re-running side effects", () => {
  const result = resolvePromptAttemptDecision({
    stopReason: "error",
    errorMessage: "Chat upstream returned 429",
    finalText: "",
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2,
    attemptExecutedTools: true
  });

  // Retrying would re-run the tool steps (e.g. re-send a message), so the
  // otherwise-retryable 429 is treated as terminal instead.
  assert.deepEqual(result, {
    kind: "terminal_error",
    message: "Chat upstream returned 429"
  });
});

test("a retryable error still retries when no tools executed in the failed attempt", () => {
  const result = resolvePromptAttemptDecision({
    stopReason: "error",
    errorMessage: "socket hang up",
    finalText: "",
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2,
    attemptExecutedTools: false
  });

  assert.deepEqual(result, {
    kind: "retryable_error",
    message: "socket hang up"
  });
});

test("aborted prompt is terminal and never becomes an empty-response retry", () => {
  const result = resolvePromptAttemptDecision({
    stopReason: "aborted",
    errorMessage: "Command aborted",
    finalText: "",
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2
  });

  assert.deepEqual(result, { kind: "aborted" });
});

test("a structured completion ends the attempt without requiring assistant text", () => {
  const result = resolvePromptAttemptDecision({
    stopReason: "stop",
    finalText: "",
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2,
    completedWithoutText: true
  });

  assert.deepEqual(result, { kind: "success" });
});

test("successful final text suppresses stale runner error replacement", () => {
  assert.equal(shouldEmitFinalRunnerError("Chat upstream returned 429", "模型最终回复"), false);
  assert.equal(shouldEmitFinalRunnerError("Chat upstream returned 429", ""), true);
});

test("budget-blocked tool calls are not counted as tool failures", () => {
  // A genuine tool error counts as a failure.
  assert.equal(shouldCountToolResultAsFailure(true, false), true);
  // A call blocked by the run budget is a budget signal, not a tool failure —
  // otherwise hitting the tool-call budget cascades into the tool-failure budget.
  assert.equal(shouldCountToolResultAsFailure(true, true), false);
  // A successful call never counts.
  assert.equal(shouldCountToolResultAsFailure(false, false), false);
  assert.equal(shouldCountToolResultAsFailure(false, true), false);
});

test("resolveFinalErrorAction preserves a streamed partial answer instead of wiping it", () => {
  // Nothing to emit when there is no error.
  assert.equal(resolveFinalErrorAction({ errorMessage: undefined, finalText: "", streamedPartial: "" }).kind, "none");
  // The final message already carries a real answer — leave it alone.
  assert.equal(resolveFinalErrorAction({ errorMessage: "boom", finalText: "答案", streamedPartial: "" }).kind, "none");
  // Error with no final text but a visible streamed partial → keep the partial, note the error.
  assert.equal(resolveFinalErrorAction({ errorMessage: "boom", finalText: "", streamedPartial: "已经写了一半" }).kind, "preserve_partial");
  // Error with nothing shown at all → the generic fallback message is acceptable.
  assert.equal(resolveFinalErrorAction({ errorMessage: "boom", finalText: "", streamedPartial: "" }).kind, "generic");
});

test("account-level exhaustion is never retried, unlike a transient 429", () => {
  // These arrive as 429s and used to match the bare `quota` substring, so a
  // drained subscription burned every retry before failing anyway.
  assert.equal(isRetryableModelError("429 insufficient_quota: You exceeded your current quota"), false);
  assert.equal(isRetryableModelError("Monthly usage limit reached; enable available balance"), false);
  assert.equal(isRetryableModelError("billing hard limit reached"), false);

  assert.equal(isRetryableModelError("Chat upstream returned 429"), true);
  assert.equal(isRetryableModelError("rate limit exceeded, please retry"), true);
});

test("transport failures pi tracks are retryable without this project listing them", () => {
  assert.equal(isRetryableModelError("upstream connect error or disconnect/reset before headers"), true);
  assert.equal(isRetryableModelError("fetch failed"), true);
  assert.equal(isRetryableModelError("Anthropic stream ended before message_stop"), true);
  assert.equal(isRetryableModelError("WebSocket closed unexpectedly"), true);

  // Still covered by the patterns kept from the original matcher.
  assert.equal(isRetryableModelError("read ECONNRESET"), true);
  assert.equal(isRetryableModelError("Service temporarily unavailable"), true);

  assert.equal(isRetryableModelError("invalid_request_error: unknown model"), false);
  assert.equal(isRetryableModelError(""), false);
});

test("repeated tool failures are recognised by class, not by exact error text", () => {
  // The three `ls` calls that started a real run's death spiral carried three
  // different paths in the same error; an exact compare saw three unrelated
  // failures and never warned the model.
  const a = toolFailureSignature("ls", "Path not found: /w/scratch/~/.molibot/miniapps/apps/expense-tracker");
  const b = toolFailureSignature("ls", "Path not found: /w/scratch/~/.molibot/miniapps/apps");
  assert.equal(a, b);
  // A different tool, or a different kind of error, is a different class.
  assert.notEqual(a, toolFailureSignature("read", "Path not found: /w/scratch/~/x"));
  assert.notEqual(a, toolFailureSignature("ls", "Permission denied: /w/scratch/x"));
});

test("a failure streak only counts consecutive failures of the same class", () => {
  let state = trackRepeatedToolFailure(undefined, { signature: "ls::a" });
  assert.deepEqual(state, { signature: "ls::a", count: 1 });
  state = trackRepeatedToolFailure(state, { signature: "ls::a" });
  state = trackRepeatedToolFailure(state, { signature: "ls::a" });
  assert.equal(state?.count, REPEATED_TOOL_FAILURE_NOTICE_THRESHOLD);

  // A success in between means the model is making progress — reset.
  assert.equal(trackRepeatedToolFailure(state, undefined), undefined);
  // So does a different failure class.
  assert.deepEqual(trackRepeatedToolFailure(state, { signature: "read::b" }), { signature: "read::b", count: 1 });
});

test("interrupted replies and provider failures expose different user-facing notices", () => {
  assert.match(finalErrorUserMessage({aborted: true, errorMessage: "Request was aborted", userText: "重新分析"}), /已中止/);
  assert.match(finalErrorUserMessage({aborted: true, userText: "Analyze again"}), /interrupted/);
  assert.match(finalErrorUserMessage({aborted: false, errorMessage: "Provider returned HTTP 429", userText: "Analyze"}), /HTTP 429/);
});

test("model failure retries use their configured limit independently from empty responses", () => {
  const input = { stopReason: "error" as const, errorMessage: "Chat upstream returned 429", finalText: "",
    maxEmptyRetries: 2, maxModelRetries: 6 };
  assert.equal(resolvePromptAttemptDecision({ ...input, attemptCount: 5 }).kind, "retryable_error");
  assert.equal(resolvePromptAttemptDecision({ ...input, attemptCount: 6 }).kind, "terminal_error");
  assert.equal(resolvePromptAttemptDecision({ ...input, stopReason: "stop", errorMessage: undefined, attemptCount: 2 }).kind, "terminal_empty");
});

test("an error response is authoritative even when the attempt window carries leftover text", () => {
  // 2026-10-18: a rebased message window surfaced a previous turn's reply as
  // candidateFinalText, the decision read it as success, and model failover
  // stopped at candidate 2 of 21 while the user was shown the stale text.
  const staleWindowText = "几点，供参考：**关于做东西：** 能跑比完美重要。";
  const result = resolvePromptAttemptDecision({
    stopReason: "error",
    errorMessage: "402: {\"message\":\"Insufficient Balance\",\"code\":\"invalid_request_error\"}",
    finalText: staleWindowText,
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2
  });

  assert.equal(result.kind, "terminal_error");
  assert.match((result as { message: string }).message, /Insufficient Balance/);
});

test("a transient error with leftover window text still retries instead of succeeding", () => {
  const result = resolvePromptAttemptDecision({
    stopReason: "error",
    errorMessage: "socket hang up",
    finalText: "上一轮的旧回复",
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2,
    attemptExecutedTools: false
  });

  assert.deepEqual(result, { kind: "retryable_error", message: "socket hang up" });
});

test("a structured completion still reads as success when a later round errors", () => {
  // The terminal tool already delivered the user-facing receipt; re-running the
  // attempt on another model would execute it twice.
  const result = resolvePromptAttemptDecision({
    stopReason: "error",
    errorMessage: "Chat upstream returned 429",
    finalText: "",
    attemptCount: 0,
    maxModelRetries: 2,
    maxEmptyRetries: 2,
    completedWithoutText: true
  });

  assert.deepEqual(result, { kind: "success" });
});

test("provider retry hints set the retry cadence instead of a fixed one-second loop", () => {
  // The shape observed from the local relay's 429 body.
  const cooldown = `429: {"type":"server_error","message":"Upstream request failed: [prefill_cap_refused] the cell is at capacity; retry shortly (after 30 s)"} | proxy: {"code":"model_cooldown","reset_seconds":29,"reset_time":"29s"}`;
  assert.equal(modelRetryDelayMs(cooldown), 29_000);
  assert.equal(modelRetryDelayMs("429 Too Many Requests, Retry-After: 12"), 12_000);
  assert.equal(modelRetryDelayMs("socket hang up"), 1000);
  // Clamp a long hint so one stalled provider cannot freeze the run.
  assert.equal(modelRetryDelayMs('{"reset_seconds": 600}'), 30_000);
});

test("capacity or cooldown failures fail over to the next candidate", () => {
  const cooldown = '429: {"code":"model_cooldown","message":"All credentials are cooling down"}';
  const capacity = "upstream request failed: [prefill_cap_refused] the cell is at capacity";
  assert.equal(isProviderCapacityError(cooldown), true);
  assert.equal(isProviderCapacityError(capacity), true);
  assert.equal(isProviderCapacityError("socket hang up"), false);
  // Account exhaustion is terminal, not a capacity event worth falling over.
  assert.equal(isProviderCapacityError("429 insufficient_quota: usage limit reached"), false);
});

test("article staging, past status and unrelated links are not project edits", () => {
  for (const finalText of [
    "原文已抓取并保存为 markdown 文件，但有一个地方需要你决定：\n已保存到 /tmp/article.md",
    "还没发。我只抓取了原文并保存为 markdown 文件，之后一直在等你选择处理方案。\n原文已保存到 `/tmp/article.md`",
    "昨天已修改文件 a.md。今天未做修改。",
    "已更新发布状态。详见 https://example.com",
    "文件尚未保存成功。"
  ]) assert.deepEqual(verifyProjectFileMutationClaim({ finalText, userMessage: "发了吗", successfulMutationCount: 0 }),
    { text: finalText, corrected: false });
});

test("an unverified project claim cannot erase the rest of an answer", () => {
  const { text, corrected } = verifyProjectFileMutationClaim({
    finalText: "还没发布。文件已保存到 docs/a.md，但还需要你决定语言。\n下一步请选择。", userMessage: "保存", successfulMutationCount: 0
  });
  assert.ok(corrected);
  assert.match(text, /还没发布。/);
  assert.match(text, /还需要你决定语言/);
  assert.match(text, /下一步请选择/);
  assert.doesNotMatch(text, /文件已保存|修正路径/);
});

test("temporary copies cannot vouch for another project file, and English sentences survive", () => {
  for (const [finalText, keep] of [
    ["已保存到 /tmp/source.md。项目文件已修改。还没发布。", "还没发布。"],
    ["Not published. I saved the file docs/a.md. Choose a language.", "Choose a language."],
    ["昨天已保存到 /tmp/a.md。刚刚已修改文件 b.md。", "昨天已保存到 /tmp/a.md。"]
  ]) {
    const result = verifyProjectFileMutationClaim({ finalText, userMessage: "status", successfulMutationCount: 0 });
    assert.equal(result.corrected, true);
    assert.ok(result.text.includes(keep));
  }
});

test("quoted code is not a completion claim and remains intact beside a correction", () => {
  const example = '```js\nconsole.log("文件已保存");\n```';
  assert.equal(describesProjectFileMutationClaim(example), false);
  const result = verifyProjectFileMutationClaim({
    finalText: example + "\n项目文件已修改。", userMessage: "修改", successfulMutationCount: 0
  });
  assert.ok(result.corrected);
  assert.ok(result.text.startsWith(example));
});
