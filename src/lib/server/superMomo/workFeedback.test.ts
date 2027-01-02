import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import type { SuperMomoScope, SuperMomoTarget } from "$lib/shared/superMomo.js";
import { MemoryDeliveryAdapter } from "./channelAdapter.js";
import type { ExecutionOutcome, ExecutionRunInput, ExecutionSession, SteerResult, StopResult, SuperMomoExecutor } from "./executor.js";
import { SuperMomoService, type SuperMomoServiceDeps } from "./service.js";
import { SuperMomoStore, superMomoScopeKey } from "./store.js";
import type { SuperMomoAccess, SuperMomoScopeContext } from "./config.js";

interface PendingRun {
  input: ExecutionRunInput;
  runId: string;
  resolve: (outcome: ExecutionOutcome) => void;
}

class StepExecutor implements SuperMomoExecutor {
  private seq = 0;
  readonly pending = new Map<string, PendingRun>();

  async createOrResolveSession(input: { target: SuperMomoTarget }): Promise<ExecutionSession> {
    const id = `conv-${++this.seq}`;
    return {
      conversation: input.target.kind === "agent"
        ? { kind: "agent", agentId: input.target.agentId, sessionId: id, conversationId: id }
        : { kind: "project", projectId: input.target.projectId, sessionId: id, conversationId: id },
      conversationId: id,
      agentId: input.target.kind === "agent" ? input.target.agentId : undefined,
      projectId: input.target.kind === "project" ? input.target.projectId : undefined,
      externalUserId: "test-external",
      runnerChatId: `runner-${id}`
    };
  }

  run(input: ExecutionRunInput): Promise<ExecutionOutcome> {
    const runId = `run-${++this.seq}`;
    input.hooks.onRunStarted?.({ runId, stage: "run", conversationId: input.session.conversationId });
    return new Promise<ExecutionOutcome>((resolve) => {
      this.pending.set(runId, { input, runId, resolve });
    });
  }

  emitStep(toolName: string, label: string, evidence?: string, hint?: string): void {
    for (const pending of this.pending.values()) {
      pending.input.hooks.onProgress?.({ toolName, label, ...(hint ? { hint } : {}) });
      if (evidence) {
        pending.input.hooks.onEvidence?.({ id: `tool:${label}`, toolName, isError: false, summary: evidence });
      }
    }
  }

  complete(outcome: Partial<ExecutionOutcome> = {}): void {
    const pending = [...this.pending.values()].at(-1);
    if (!pending) throw new Error("no pending run");
    this.pending.delete(pending.runId);
    pending.resolve({ status: "completed", text: "完整答案", runId: pending.runId, ...outcome });
  }

  async steer(): Promise<SteerResult> { return { accepted: false }; }
  async stop(): Promise<StopResult> { return { stopped: false, status: "unknown" }; }
  async resolveApproval(): Promise<{ resolved: boolean; resumed: boolean }> { return { resolved: false, resumed: false }; }
  async probe(): Promise<"running" | "completed" | "unknown"> { return "unknown"; }
}

function harness(
  t: { after(fn: () => void): void },
  channel: "feishu" | "weixin",
  deps: Partial<SuperMomoServiceDeps> = {}
) {
  const dir = mkdtempSync(path.join(tmpdir(), "super-momo-work-feedback-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => store.close());
  const executor = new StepExecutor();
  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    timezone: "UTC",
    agents: [{ id: "default", name: "Momo", enabled: true }]
  } as RuntimeSettings;
  const scope: SuperMomoScope = {
    kind: "bot", channel, instanceId: `${channel}-1`, chatId: "chat-1", senderId: "user-1", isGroup: false
  };
  const access: SuperMomoAccess = {
    enabled: true, channel, instanceId: `${channel}-1`, agentIds: ["default"], projectIds: [],
    defaultAgentId: "default", timezone: "UTC"
  };
  const resolveScopeContext = (): SuperMomoScopeContext => ({
    scopeKey: superMomoScopeKey(scope), access, workspaceId: `bot:${channel}:${channel}-1`, settings
  });
  const service = new SuperMomoService({ store, executor, preferences: null, resolveScopeContext, routeClassifier: null, progressDelayMs: 100, ...deps });
  return { store, executor, service, scope, settings };
}

class TrackedAdapter extends MemoryDeliveryAdapter {
  typingCount = 0;
  constructor(channel: string, options: { canEdit?: boolean } = {}) {
    super(channel, undefined, options);
  }
  async showTyping(): Promise<void> {
    this.typingCount += 1;
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for delivery");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("editable channel shows immediate working feedback, edits one progress message in place, then converges to the final answer", async (t) => {
  const { store, executor, service, scope } = harness(t, "feishu");
  const adapter = new TrackedAdapter("feishu", { canEdit: true });
  const sourceMessageId = "feishu:oc_chat:om_user";
  const result = await service.submit({
    scope, source: "feishu", sourceMessageId, text: "查一下两份报价", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  const requestId = result.request!.id;

  // Immediate platform indicator, no placeholder chat message, no extra model call.
  assert.equal(adapter.workStarted.length, 1);
  assert.equal(adapter.workStarted[0].requestId, requestId);
  assert.equal(adapter.workStarted[0].sourceMessageId, sourceMessageId);
  assert.equal(adapter.sent.length, 0);

  executor.emitStep("web_search", "web_search");
  await waitFor(() => adapter.sent.length === 1);
  assert.doesNotMatch(adapter.sent[0].text, /MOMO 正在干活/);
  assert.match(adapter.sent[0].text, /搜索资料/);
  assert.equal(store.getLiveReply(requestId)?.bindingStatus, "bound");
  const messageId = store.getLiveReply(requestId)?.platformMessageId!;
  assert.ok(messageId);

  // A later step updates the same message rather than posting another one.
  await new Promise((resolve) => setTimeout(resolve, 1600));
  executor.emitStep("web_fetch", "web_fetch");
  await waitFor(() => adapter.edits.length === 1);
  assert.equal(adapter.edits[0].messageId, messageId);
  assert.match(adapter.edits[0].text, /读取网页/);
  assert.equal(adapter.sent.length, 1);

  executor.complete();
  await waitFor(() => adapter.workFinished.length === 1);
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.edits.at(-1)?.messageId, messageId);
  assert.equal(adapter.edits.at(-1)?.text, "完整答案");
  assert.equal(adapter.workFinished[0].outcome, "success");

  // Late progress after terminal state must never rewrite the delivered answer.
  executor.emitStep("web_search", "late_step");
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal(adapter.edits.at(-1)?.text, "完整答案");
});

test("late progress edit resolving after the terminal answer is repaired and never blocks terminal delivery", async (t) => {
  const { executor, service, scope } = harness(t, "feishu");
  class GateableWorkAdapter extends TrackedAdapter {
    workEditGate?: Promise<void>;
    workEditHits = 0;
    override async editText(input: Parameters<MemoryDeliveryAdapter["editText"]>[0]) {
      if (this.workEditGate && input.idempotencyKey.includes(":work:")) {
        this.workEditHits += 1;
        await this.workEditGate;
      }
      return super.editText(input);
    }
  }
  const adapter = new GateableWorkAdapter("feishu", { canEdit: true });
  const result = await service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:oc_chat:late-progress", text: "核对两份报价", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  const requestId = result.request!.id;
  executor.emitStep("web_search", "web_search");
  await waitFor(() => adapter.sent.length === 1);
  const messageId = [...adapter.visible.keys()][0];

  await new Promise((resolve) => setTimeout(resolve, 1600));
  let releaseEdit!: () => void;
  adapter.workEditGate = new Promise<void>((resolve) => { releaseEdit = resolve; });
  executor.emitStep("web_fetch", "web_fetch");
  await waitFor(() => adapter.workEditHits === 1);

  const completedAt = Date.now();
  executor.complete({ text: "终态完整答案" });
  await waitFor(() => service.store.getRequest(requestId)?.status === "completed", 500);
  assert.ok(Date.now() - completedAt < 1000, "terminal state must not wait for the in-flight progress write");
  await waitFor(() => adapter.visible.get(messageId) === "终态完整答案", 500);

  releaseEdit();
  await waitFor(() => adapter.workEditHits === 1 && adapter.visible.get(messageId) === "终态完整答案", 1000);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(adapter.visible.get(messageId), "终态完整答案");
  assert.equal(adapter.edits.at(-1)?.text, "终态完整答案");
  assert.equal(adapter.workFinished.at(-1)?.outcome, "success");
});

test("non-editable channel refreshes typing, caps transient step messages, and stops typing on terminal", async (t) => {
  const { executor, service, scope } = harness(t, "weixin");
  const adapter = new TrackedAdapter("weixin", { canEdit: false });
  const result = await service.submit({
    scope, source: "weixin", sourceMessageId: "weixin:chat-1:42", text: "查一下 Embedding", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  assert.equal(adapter.typingCount, 1);
  assert.equal(adapter.workStarted.length, 1);
  assert.equal(adapter.sent.length, 0);

  executor.emitStep("web_search", "web_search");
  await waitFor(() => adapter.sent.length === 1);
  assert.match(adapter.sent[0].text, /正在搜索资料/);

  await new Promise((resolve) => setTimeout(resolve, 2600));
  executor.emitStep("web_fetch", "web_fetch");
  await waitFor(() => adapter.sent.length === 2);
  assert.match(adapter.sent[1].text, /读取网页/);

  await new Promise((resolve) => setTimeout(resolve, 2600));
  executor.emitStep("bash", "bash");
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(adapter.sent.length, 2); // WeChat does not get flooded with step messages.

  executor.complete();
  await waitFor(() => adapter.workFinished.length === 1);
  assert.equal(adapter.sent.at(-1)?.text, "完整答案");
  assert.equal(adapter.workFinished[0].outcome, "success");
});

test("when staged summaries are configured, progress steps do not compete for the same message", async (t) => {
  const { store, executor, service, scope, settings } = harness(t, "feishu", {
    liveReplyTiming: { firstCheckMs: 0, minIntervalMs: 1000, generationTimeoutMs: 1000, maxCalls: 2 },
    liveReplyTransport: async () => "查到甲含运费，乙未列运费，两份总价暂不能直接比较。"
  });
  const base = settings as RuntimeSettings & {
    providerMode: string;
    defaultCustomProviderId: string;
    customProviders: unknown[];
    modelRouting: { textModelKey?: string };
    superMomoLiveReply: { enabled: boolean; modelKey: string };
  };
  base.providerMode = "custom";
  base.defaultCustomProviderId = "local-live-test";
  base.customProviders = [{
    id: "local-live-test", name: "local", enabled: true, protocol: "openai-compatible",
    baseUrl: "http://127.0.0.1:1/v1", apiKey: "test-key", path: "/chat/completions",
    defaultModel: "small",
    models: ["main", "small"].map((id) => ({ id, enabled: true, tags: ["text"], supportedRoles: ["system", "user", "assistant", "tool"] }))
  }];
  base.modelRouting.textModelKey = "custom|local-live-test|main";
  base.superMomoLiveReply = { enabled: true, modelKey: "custom|local-live-test|small" };

  const adapter = new TrackedAdapter("feishu", { canEdit: true });
  const result = await service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:oc_chat:om_user", text: "核对两份报价", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  assert.equal(adapter.workStarted.length, 1);

  executor.emitStep("web_search", "web_search", "甲报价含运费 300 元，乙报价未列运费。");
  await waitFor(() => adapter.sent.some((item) => item.text.includes("阶段性摘要")));
  assert.equal(adapter.sent.filter((item) => item.idempotencyKey.includes(":work")).length, 0);
  assert.equal(store.getLiveReply(result.request!.id)?.bindingStatus, "bound");

  executor.complete();
  await waitFor(() => adapter.workFinished.length === 1);
  assert.equal(adapter.edits.at(-1)?.text, "完整答案");
});

test("a slow working indicator is awaited before finishWorking, avoiding a stale processing reaction", async (t) => {
  const { executor, service, scope } = harness(t, "feishu");
  const events: string[] = [];
  class SlowIndicatorAdapter extends TrackedAdapter {
    async showWorking(): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve, 60));
      events.push("started");
    }
    async finishWorking(): Promise<void> {
      events.push("finished");
    }
  }
  const adapter = new SlowIndicatorAdapter("feishu", { canEdit: true });
  const result = await service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:oc_chat:om_user", text: "快速问题", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  executor.complete();
  await waitFor(() => events.includes("finished"));
  assert.deepEqual(events, ["started", "finished"]);
});

test("slow first tool produces a safe update before completion without waiting for evidence", async (t) => {
  const { executor, service, scope } = harness(t, "weixin", { progressDelayMs: 40 });
  const adapter = new TrackedAdapter("weixin", { canEdit: false });
  await service.submit({ scope, text: "查一下网页", sourceMessageId: "slow" }, { adapter });
  executor.emitStep("thinking", "不可公开");
  executor.emitStep("webFetch", "不可公开");
  await waitFor(() => adapter.sent.length > 0, 500);
  assert.match(adapter.sent[0].text, /读取网页/);
  assert.doesNotMatch(adapter.sent[0].text, /不可公开|思考|MOMO/);
  assert.equal(executor.pending.size, 1);
  executor.complete({ text: "**结论：** 可以继续。" });
  await waitFor(() => adapter.workFinished.length === 1);
  assert.equal(adapter.sent.at(-1)?.text, "可以继续。");
});

test("attachment-only messages keep trusted media outside of routing and storage", async (t) => {
  const { executor, service, scope } = harness(t, "feishu");
  const media = { workspaceDir: "local-test", attachments: [], imageContents: [{ type: "image" as const, data: "test-image", mimeType: "image/png" }] };
  const result = await service.ingestChannelInbound({ scope: scope as Extract<SuperMomoScope, {kind:"bot"}>, adapter: new TrackedAdapter("feishu"), text: "", sourceMessageId: "media", media });
  assert.equal(result.ok, true);
  assert.equal([...executor.pending.values()][0].input.media, media);
  assert.doesNotMatch(JSON.stringify(result.request), /test-image/);
  executor.complete();
});

test("exact stop bypasses semantic decision even when the model is offline", async (t) => {
  let decisions = 0;
  const { service, scope } = harness(t, "feishu", { routeClassifier: async () => { decisions++; return null; } });
  const adapter = new TrackedAdapter("feishu");
  const result = await service.submit({ scope, text: "/stop", sourceMessageId: "stop" }, { adapter });
  assert.equal(decisions, 0);
  assert.match(result.notice ?? "", /没有可停止/);
});

test("generic shell steps stay silent until a concrete action is known", async (t) => {
  const { executor, service, scope } = harness(t, "feishu", { progressDelayMs: 30 });
  const adapter = new TrackedAdapter("feishu", { canEdit: true });
  await service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:oc_chat:om_bash", text: "检查项目状态", operatorId: "user-1"
  }, { adapter });

  executor.emitStep("bash", "bash");
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(adapter.sent.length, 0, "a vague command step must not publish generic progress");

  executor.emitStep("bash", "bash", undefined, "运行测试");
  await waitFor(() => adapter.sent.length === 1);
  assert.equal(adapter.sent[0].text, "正在运行测试。");
  assert.doesNotMatch(adapter.sent[0].text, /执行命令/);

  await new Promise((resolve) => setTimeout(resolve, 1600));
  executor.emitStep("bash", "Sandbox: 检查 CUA 是否已安装");
  await waitFor(() => adapter.edits.length === 1);
  assert.equal(adapter.edits[0].text, "正在检查 CUA 是否已安装。");
  executor.complete();
});

test("hung first tool publishes a concrete action without marking useful feedback", async (t) => {
  const { store, executor, service, scope } = harness(t, "feishu", { progressDelayMs: 40 });
  const adapter = new TrackedAdapter("feishu", { canEdit: true });
  const result = await service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:oc_chat:om_hung", text: "查一下最新的报价", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  const requestId = result.request!.id;
  executor.emitStep("web_search", "web_search");
  await waitFor(() => adapter.sent.length === 1);
  assert.equal(adapter.sent[0].text, "正在搜索资料。");
  const timings = store.getRequest(requestId)?.timings;
  assert.ok(timings?.firstProgressAt);
  assert.equal(timings?.firstUsefulAt, undefined);
  assert.equal(timings?.noUsefulFeedbackAt, undefined);
  executor.complete();
  await waitFor(() => adapter.workFinished.length === 1);
  assert.equal(adapter.edits.at(-1)?.text, "完整答案");
});

test("silent task keeps weak state, records no useful feedback, then delivers the final answer", async (t) => {
  const { store, executor, service, scope } = harness(t, "weixin", { progressDelayMs: 30 });
  const adapter = new TrackedAdapter("weixin", { canEdit: false });
  const result = await service.submit({
    scope, source: "weixin", sourceMessageId: "weixin:chat-1:silent", text: "需要很久且暂时没有公开信息的任务", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  const requestId = result.request!.id;
  assert.equal(adapter.workStarted.length, 1);
  await waitFor(() => Boolean(store.getRequest(requestId)?.timings?.noUsefulFeedbackAt));
  assert.equal(adapter.sent.length, 0, "no filler message before any public finding");
  const before = store.getRequest(requestId)?.timings;
  assert.equal(before?.firstProgressAt, undefined);
  assert.equal(before?.firstUsefulAt, undefined);
  assert.equal(store.getRequest(requestId)?.status, "running");
  executor.complete({ text: "最终答案" });
  await waitFor(() => adapter.workFinished.length === 1);
  assert.equal(adapter.sent.at(-1)?.text, "最终答案");
  const after = store.getRequest(requestId)?.timings;
  assert.ok(after?.firstUsefulAt);
  assert.ok(after?.deliveredAt);
  assert.ok(after?.noUsefulFeedbackAt);
});

test("evidence batches publish short findings instead of only lookup counts", async (t) => {
  const { store, executor, service, scope } = harness(t, "feishu");
  const adapter = new TrackedAdapter("feishu", { canEdit: true });
  const result = await service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:oc_chat:om_findings", text: "核对两份报价", operatorId: "user-1"
  }, { adapter });
  assert.equal(result.ok, true);
  const requestId = result.request!.id;
  await new Promise((resolve) => setTimeout(resolve, 140));
  executor.emitStep("web_search", "web_search", "甲报价含运费 300 元。");
  await waitFor(() => adapter.sent.length === 1);
  await waitFor(() => adapter.edits.some((item) => item.text === "查到：甲报价含运费 300 元。"), 3000);
  assert.ok(adapter.edits.every((item) => !/已完成 \d+ 次查询/.test(item.text)));
  assert.ok(store.getRequest(requestId)?.timings?.firstUsefulAt);
  await new Promise((resolve) => setTimeout(resolve, 1600));
  executor.emitStep("web_search", "web_search", "乙报价未列运费。");
  await waitFor(() => adapter.edits.at(-1)?.text === "查到：乙报价未列运费。", 4000);
  executor.complete({ text: "完整对比：甲含运费，乙未列。" });
  await waitFor(() => adapter.workFinished.length === 1);
  assert.equal(adapter.edits.at(-1)?.text, "完整对比：甲含运费，乙未列。");
});

test("routing wait never sends a filler chat message", async (t) => {
  let release!: (value: { intent: "new_task"; target: { kind: "agent"; agentId: string }; confidence: number }) => void;
  const routing = new Promise<{ intent: "new_task"; target: { kind: "agent"; agentId: string }; confidence: number }>((resolve) => { release = resolve; });
  const { executor, service, scope } = harness(t, "feishu", { progressDelayMs: 30, routeClassifier: () => routing });
  const adapter = new TrackedAdapter("feishu", { canEdit: true });
  const pending = service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:oc_chat:om_route_wait", text: "那算了 我不试用了", operatorId: "user-1"
  }, { adapter });
  await new Promise((resolve) => setTimeout(resolve, 160));
  assert.equal(adapter.sent.length, 0, "slow routing must not post filler progress");
  release({ intent: "new_task", target: { kind: "agent", agentId: "default" }, confidence: 0.9 });
  const result = await pending;
  assert.equal(result.ok, true);
  executor.complete();
});
