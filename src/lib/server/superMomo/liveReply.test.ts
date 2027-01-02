import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperMomoStore, superMomoScopeKey } from "./store.js";
import { SuperMomoService, type SuperMomoServiceDeps } from "./service.js";
import type { SuperMomoRouteClassifier } from "./routeClassifier.js";
import type { ExecutionHooks, ExecutionOutcome, ExecutionRunInput, ExecutionSession, SteerResult, StopResult, SuperMomoExecutor } from "./executor.js";
import type { SuperMomoAccess, SuperMomoScopeContext } from "./config.js";
import type { SuperMomoScope, SuperMomoTarget } from "$lib/shared/superMomo.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { MemoryDeliveryAdapter, type ChannelSendResult } from "./channelAdapter.js";
import { SqliteOutbox } from "$lib/server/channels/shared/outbox.js";
import { classifyFeishuOutboxError } from "$lib/server/channels/feishu/outboxErrors.js";
import { sendFeishuText } from "$lib/server/channels/feishu/messaging.js";
import {
  readSuperMomoLiveReplySettings,
  updateSuperMomoLiveReplySettings
} from "$lib/server/settings/handlers/superMomoLiveReply.js";
import {
  DEFAULT_LIVE_REPLY_TIMING,
  buildLiveSummaryPrompts,
  defaultLiveSummaryTransport,
  inspectLiveReplyConfig,
  resolveLiveReplyModel,
  redactEvidenceText,
  sanitizeEvidence,
  findingProgressSentence,
  sanitizeSummaryOutput,
  type LiveReplyTiming,
  type LiveSummaryTransportInput
} from "./liveSummary.js";

const LIVE_MODEL_KEY = "custom|local-live-test|small";
const MAIN_MODEL_KEY = "custom|local-live-test|main";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function until(predicate: () => boolean, timeoutMs = 1500, label = "condition"): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(5);
  }
  throw new Error(`timed out waiting for ${label}`);
}

interface PendingRun {
  input: ExecutionRunInput;
  runId: string;
  resolve: (outcome: ExecutionOutcome) => void;
  stopped: boolean;
}

class LiveExecutor implements SuperMomoExecutor {
  sessions: ExecutionSession[] = [];
  runs: ExecutionRunInput[] = [];
  pending = new Map<string, PendingRun>();
  hooksByRequest = new Map<string, ExecutionHooks>();
  steerCalls: Array<{ runId?: string; text: string; media?: ExecutionRunInput["media"] }> = [];
  stopCalls: Array<{ runId?: string }> = [];
  approvalCalls: Array<{ approvalRequestId: string; decision: string }> = [];
  steerAccepted = true;
  stopMode: "abort" | "fail" | "ignore" = "abort";
  approvalMode: "resume" | "stale" | "not_resumed" = "resume";
  private seq = 0;

  async createOrResolveSession(input: { target: SuperMomoTarget; conversation?: ExecutionSession["conversation"]; newSession: boolean }): Promise<ExecutionSession> {
    const existing = input.conversation && !input.newSession
      ? this.sessions.find((session) => session.conversationId === (input.conversation!.conversationId ?? input.conversation!.sessionId))
      : undefined;
    if (existing) return existing;
    const id = `conv-${++this.seq}`;
    const session: ExecutionSession = {
      conversation: input.target.kind === "project"
        ? { kind: "project", projectId: input.target.projectId, conversationId: id, sessionId: id }
        : { kind: "agent", agentId: input.target.agentId, sessionId: id, conversationId: id },
      conversationId: id,
      agentId: input.target.kind === "agent" ? input.target.agentId : undefined,
      projectId: input.target.kind === "project" ? input.target.projectId : undefined,
      externalUserId: "test-external",
      runnerChatId: `runner-${id}`
    };
    this.sessions.push(session);
    return session;
  }

  run(input: ExecutionRunInput): Promise<ExecutionOutcome> {
    this.runs.push(input);
    const runId = `run-${++this.seq}`;
    this.hooksByRequest.set(input.requestId, input.hooks);
    input.hooks.onRunStarted?.({ runId, stage: "run", conversationId: input.session.conversationId });
    return new Promise<ExecutionOutcome>((resolve) => {
      this.pending.set(input.requestId, { input, runId, resolve, stopped: false });
    });
  }

  async steer(input: { runId?: string; text: string; media?: ExecutionRunInput["media"] }): Promise<SteerResult> {
    this.steerCalls.push({ runId: input.runId, text: input.text, media: input.media });
    if (!this.steerAccepted) return { accepted: false };
    const pending = [...this.pending.values()].find((entry) => !entry.stopped);
    return { accepted: true, runId: pending?.runId ?? input.runId };
  }

  async stop(input: { runId?: string }): Promise<StopResult> {
    this.stopCalls.push({ runId: input.runId });
    if (this.stopMode === "fail") return { stopped: false, status: "unknown" };
    const entry = [...this.pending.entries()].find(([, pending]) => pending.runId === input.runId && !pending.stopped);
    if (this.stopMode === "ignore") return { stopped: true, status: "unknown" };
    if (!entry) return { stopped: false, status: "unknown" };
    const [requestId, pending] = entry;
    pending.stopped = true;
    this.pending.delete(requestId);
    pending.resolve({
      status: "cancelled", text: "已确认的部分结果", runId: pending.runId,
      incomplete: true, error: "user_stop"
    });
    return { stopped: true, status: "cancelled" };
  }

  approvalWaiters = new Map<string, { resolve: (outcome: ExecutionOutcome) => void }>();
  requestIdByApproval = new Map<string, string>();

  async resolveApproval(input: { approvalRequestId: string; decision: "approve" | "reject"; hooks: ExecutionRunInput["hooks"] }) {
    this.approvalCalls.push({ approvalRequestId: input.approvalRequestId, decision: input.decision });
    if (this.approvalMode === "stale") return { resolved: false, resumed: false };
    if (this.approvalMode === "not_resumed") return { resolved: true, resumed: false };
    const requestId = this.requestIdByApproval.get(input.approvalRequestId);
    if (requestId) this.hooksByRequest.set(requestId, input.hooks);
    let resolve!: (outcome: ExecutionOutcome) => void;
    const completion = new Promise<ExecutionOutcome>((done) => { resolve = done; });
    this.approvalWaiters.set(input.approvalRequestId, { resolve });
    return { resolved: true, resumed: true, completion };
  }

  emitApproval(requestId: string, approvalRequestId: string, summary = "执行受保护操作"): void {
    this.requestIdByApproval.set(approvalRequestId, requestId);
    this.hooksByRequest.get(requestId)?.onApproval?.({ approvalRequestId, summary });
  }

  completeApproval(approvalRequestId: string, outcome: Partial<ExecutionOutcome> = {}): void {
    const waiter = this.approvalWaiters.get(approvalRequestId);
    if (!waiter) throw new Error(`no approval waiter for ${approvalRequestId}`);
    this.approvalWaiters.delete(approvalRequestId);
    waiter.resolve({
      status: outcome.status ?? "completed",
      text: outcome.text ?? "批准后的最终答案",
      runId: outcome.runId ?? "run-approval",
      ...outcome
    } as ExecutionOutcome);
  }

  async probe(): Promise<"running" | "completed" | "unknown"> {
    return "unknown";
  }

  complete(requestId: string, outcome: Partial<ExecutionOutcome> = {}): void {
    const pending = this.pending.get(requestId);
    if (!pending) throw new Error(`no pending run for ${requestId}`);
    this.pending.delete(requestId);
    pending.resolve({
      status: "completed",
      text: outcome.text ?? `完成：${pending.input.text}`,
      runId: pending.runId,
      ...outcome
    });
  }

  emitProgress(requestId: string, toolName: string, label: string, hint?: string): void {
    this.hooksByRequest.get(requestId)?.onProgress?.({
      toolName, label, ...(hint ? { hint } : {})
    });
  }

  emitEvidence(requestId: string, evidence: { id: string; toolName: string; summary: string; isError?: boolean }): void {
    this.hooksByRequest.get(requestId)?.onEvidence?.({
      id: evidence.id,
      toolName: evidence.toolName,
      isError: Boolean(evidence.isError),
      summary: evidence.summary
    });
  }

  emitDelta(requestId: string, fullText: string, delta = fullText): void {
    this.hooksByRequest.get(requestId)?.onDelta?.(fullText, delta);
  }

  emitReplace(requestId: string, text: string): void {
    this.hooksByRequest.get(requestId)?.onReplace?.(text);
  }
}

function testBaseSettings(): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    timezone: "UTC",
    agents: [
      { id: "default", name: "Momo", enabled: true, description: "通用助手" },
      { id: "writer", name: "Writer", enabled: true, description: "写作与内容整理" }
    ],
    channels: {
      ...defaultRuntimeSettings.channels,
      telegram: {
        instances: [{
          id: "bot-1", name: "Bot", enabled: true, agentId: "default",
          credentials: { token: "unit-test-token" }, allowedChatIds: [],
          superMomo: { enabled: true, allowedAgentIds: ["default", "writer"], allowedProjectIds: ["p1"] }
        }]
      }
    }
  } as RuntimeSettings;
}

function liveSettings(overrides: { enabled?: boolean; modelKey?: string; extra?: Partial<RuntimeSettings> } = {}): RuntimeSettings {
  const base = testBaseSettings();
  return {
    ...base,
    providerMode: "custom",
    defaultCustomProviderId: "local-live-test",
    customProviders: [{
      id: "local-live-test",
      name: "Local live test",
      enabled: true,
      protocol: "openai-compatible",
      baseUrl: "http://127.0.0.1:1/v1",
      apiKey: "test-key",
      path: "/chat/completions",
      defaultModel: "main",
      models: ["main", "small"].map((id) => ({
        id, enabled: true, tags: ["text"], supportedRoles: ["system", "user", "assistant", "tool", "developer"]
      }))
    }],
    modelRouting: { ...base.modelRouting, textModelKey: MAIN_MODEL_KEY },
    superMomoLiveReply: {
      enabled: overrides.enabled ?? true,
      modelKey: overrides.modelKey ?? LIVE_MODEL_KEY
    },
    ...(overrides.extra ?? {})
  } as RuntimeSettings;
}

interface TransportCall {
  input: LiveSummaryTransportInput;
  startedAt: number;
  finishedAt?: number;
}

type TransportHandler = (input: LiveSummaryTransportInput, callIndex: number) => Promise<string> | string;

function transportSpy(handler: TransportHandler) {
  const calls: TransportCall[] = [];
  const fn = async (input: LiveSummaryTransportInput): Promise<string> => {
    const call: TransportCall = { input, startedAt: Date.now() };
    calls.push(call);
    try {
      const text = await handler(input, calls.length);
      call.finishedAt = Date.now();
      return text;
    } catch (error) {
      call.finishedAt = Date.now();
      throw error;
    }
  };
  return { calls, fn };
}

function createHarness(
  t: { after(fn: () => void): void },
  options: {
    settings?: RuntimeSettings;
    progressDelayMs?: number;
    sheet?: { firstCheckMs?: number; minIntervalMs?: number; generationTimeoutMs?: number; maxCalls?: number; editWaitMs?: number; rateLimitRetryMs?: number };
    transport?: (input: LiveSummaryTransportInput, callIndex: number) => Promise<string> | string;
    classifier?: SuperMomoRouteClassifier | null;
  } = {}
) {
  const dir = mkdtempSync(path.join(tmpdir(), "super-momo-live-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => store.close());
  const executor = new LiveExecutor();
  let settings = options.settings ?? liveSettings();
  const spy = transportSpy(options.transport ?? (() => "阶段性发现：已核对关键信息。"));
  const projects = [{ id: "p1", name: "Alpha", instructions: "Alpha" }];
  let appAccess: SuperMomoAccess = {
    enabled: true, agentIds: ["default", "writer"], projectIds: ["p1", "p2"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  let botAccess: SuperMomoAccess = {
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  const resolveScopeContext = (scope: SuperMomoScope): SuperMomoScopeContext => {
    const access = scope.kind === "app" ? appAccess : botAccess;
    const normalized = scope.kind === "bot" ? { ...scope, timezone: access.timezone } : scope;
    return {
      scopeKey: superMomoScopeKey(normalized),
      access,
      workspaceId: scope.kind === "app" ? scope.workspaceId : `bot:${scope.channel}:${scope.instanceId}`,
      settings
    };
  };
  const timing: LiveReplyTiming = {
    ...DEFAULT_LIVE_REPLY_TIMING,
    firstCheckMs: 15,
    minIntervalMs: 35,
    generationTimeoutMs: 60,
    maxCalls: 6,
    editWaitMs: 120,
    rateLimitRetryMs: 20,
    ...(options.sheet ?? {})
  };
  const createService = (serviceStore: SuperMomoStore, serviceExecutor: LiveExecutor, transport = spy.fn) => new SuperMomoService({
    store: serviceStore,
    executor: serviceExecutor,
    preferences: null,
    now: () => new Date(),
    stopWaitMs: 200,
    progressDelayMs: options.progressDelayMs,
    resolveScopeContext,
    listProjects: () => projects,
    getProject: (id) => projects.find((project) => project.id === id),
    tasks: [],
    routeClassifier: options.classifier ?? null,
    liveReplyTiming: timing,
    liveReplyTransport: transport
  });
  const service = createService(store, executor);
  const dbPath = path.join(dir, "super-momo.sqlite");
  const restart = () => {
    const nextStore = new SuperMomoStore(dbPath);
    t.after(() => nextStore.close());
    const nextExecutor = new LiveExecutor();
    const nextService = createService(nextStore, nextExecutor);
    return { store: nextStore, executor: nextExecutor, service: nextService };
  };
  const appScope: SuperMomoScope = { kind: "app", operatorId: "owner", workspaceId: "ws-1" };
  const botScope: SuperMomoScope = {
    kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c-1",
    senderId: "u-1", isGroup: false
  };
  return {
    dir, dbPath, store, executor, service, spy, appScope, botScope, restart,
    get settings() { return settings; },
    setSettings(next: RuntimeSettings) { settings = next; },
    setBotAccess(next: SuperMomoAccess) { botAccess = next; },
    setAppAccess(next: SuperMomoAccess) { appAccess = next; }
  };
}

function messageIdForVisible(adapter: MemoryDeliveryAdapter, needle: string): string {
  const entry = [...adapter.visible.entries()].find(([, text]) => text.includes(needle));
  if (!entry) throw new Error(`no visible message containing ${needle}`);
  return entry[0];
}

test("live summary inputs are permission-filtered and redacted; outputs reject blank, duplicate and unsafe claims", () => {
  assert.equal(sanitizeEvidence({ id: "e1", toolName: "shell_exec", summary: "rm -rf /" }), null);
  assert.equal(sanitizeEvidence({ id: "e2", toolName: "web_search", summary: "", isError: false }), null);
  assert.equal(sanitizeEvidence({ id: "e3", toolName: "web_search", summary: "{\"secret\":\"value\"}" }), null);
  assert.equal(findingProgressSentence("甲报价含运费300元。"), "查到：甲报价含运费300元。");
  assert.equal(findingProgressSentence("任务已完成，全部工作结束。"), null);
  assert.equal(findingProgressSentence("建议批准该操作。"), null);
  assert.equal(findingProgressSentence("Bearer eyJabcdefghij.klmnopqrst.uvwxyz12345"), null);
  assert.equal(sanitizeEvidence({ id: "e4", toolName: "web_search", summary: "failed", isError: true }), null);
  const clean = sanitizeEvidence({
    id: "e5", toolName: "web_search",
    summary: "报价单在 /Users/alice/private/quote.pdf，token=abcd1234，Bearer abcdefghijklmnop"
  });
  assert.ok(clean);
  assert.doesNotMatch(clean!.text, /\/Users\/alice|abcd1234|abcdefghijklmnop/);
  assert.match(clean!.text, /\[local-path\]|\[redacted\]/);
  const prompts = buildLiveSummaryPrompts({
    requestText: "核对报价 sk-abcdefgh12345678",
    supplements: ["只比较含税价"],
    evidence: [{ id: "e5", toolName: "web_search", text: clean!.text }],
    previousSummary: "上一版摘要",
    visibleBody: "可见正文"
  });
  assert.match(prompts.userPrompt, /核对报价/);
  assert.match(prompts.userPrompt, /只比较含税价/);
  assert.doesNotMatch(prompts.userPrompt, /sk-abcdefgh12345678/);
  assert.doesNotMatch(prompts.systemPrompt, /核对报价/);
  assert.equal(sanitizeSummaryOutput("   "), null);
  assert.equal(sanitizeSummaryOutput("我计划继续搜索更多资料"), null);
  assert.equal(sanitizeSummaryOutput("正在为您搜索相关信息"), null);
  assert.equal(sanitizeSummaryOutput("接下来我会继续查找更多资料"), null);
  assert.equal(sanitizeSummaryOutput("目前正在核对报价，等待结果。"), null);
  assert.equal(sanitizeSummaryOutput("进度：已完成第一阶段，接下来会继续分析。"), null);
  assert.equal(sanitizeSummaryOutput("正在执行命令。"), null);
  assert.equal(sanitizeSummaryOutput("正在处理中。"), null);
  assert.equal(sanitizeSummaryOutput("任务已经完成，甲更便宜。"), null);
  assert.equal(sanitizeSummaryOutput("所有工作全部完成。"), null);
  assert.equal(sanitizeSummaryOutput("任务已完成，甲更便宜。"), null);
  assert.equal(sanitizeSummaryOutput("请批准该操作。"), null);
  assert.equal(sanitizeSummaryOutput("可以执行删除操作，建议批准。"), null);
  assert.equal(sanitizeSummaryOutput("甲含运费，乙未列运费。", "甲含运费，乙未列运费。"), null);
  assert.equal(sanitizeSummaryOutput("发现甲含运费，正在核对乙的价格。"), "发现甲含运费，正在核对乙的价格。");
  assert.equal(sanitizeSummaryOutput("甲含运费，乙未列运费。"), "甲含运费，乙未列运费。");
  assert.doesNotMatch(redactEvidenceText("/Users/alice/demo sk-abcdefgh12345678"), /alice|abcdefgh/);
  const unsupported = liveSettings({
    modelKey: "pi|anthropic|claude-opus-5-5",
    extra: { piModelProvider: "anthropic", piModelName: "claude-opus-5-5" }
  });
  const config = inspectLiveReplyConfig(unsupported);
  assert.equal(config.modelConfigured, true);
  assert.equal(config.thinkingOffSupported, false);
  assert.equal(config.reason, "thinking_off_unsupported");
});

test("MR-01: default off never calls a summary model or posts a placeholder", async (t) => {
  const h = createHarness(t, { settings: liveSettings({ enabled: false }) });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const result = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:m1", text: "两分钟核对任务"
  }, { adapter });
  assert.equal(result.ok, true);
  const id = result.request!.id;
  h.executor.emitEvidence(id, { id: "web:1", toolName: "web_search", summary: "查到一份报价" });
  await sleep(120);
  assert.equal(h.spy.calls.length, 0);
  assert.equal(adapter.sent.length, 0);
  assert.equal(adapter.edits.length, 0);
  assert.equal(h.store.getRequest(id)?.liveSummary, undefined);
  h.executor.complete(id, { text: "主任务最终完成" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  assert.deepEqual(adapter.sent.map((item) => item.text), ["主任务最终完成"]);
  assert.equal(adapter.edits.length, 0);
  assert.equal(h.spy.calls.length, 0);
});

test("MR-02: enabled summary skips fast tasks completed before the first check", async (t) => {
  const h = createHarness(t);
  const adapter = new MemoryDeliveryAdapter("telegram");
  const result = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:m2", text: "四秒内直接回答"
  }, { adapter });
  const id = result.request!.id;
  h.executor.complete(id, { text: "直接答案" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  await sleep(80);
  assert.equal(h.spy.calls.length, 0);
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.sent[0].text, "直接答案");
  assert.equal(adapter.edits.length, 0);
});

test("MR-03: evidence before first check generates once and stays quiet without new evidence", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 20, minIntervalMs: 40 },
    transport: () => "甲含运费，乙未列运费，总价暂不能直接比较。"
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const result = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:m3", text: "核对两份报价"
  }, { adapter });
  const id = result.request!.id;
  h.executor.emitEvidence(id, { id: "web:quote-1", toolName: "web_search", summary: "甲含运费，乙未列运费" });
  await until(() => adapter.sent.length === 1, 1200, "staged summary send");
  assert.equal(h.spy.calls.length, 1);
  const sqliteSummary = h.store.getRequest(id)?.liveSummary;
  assert.equal(sqliteSummary, "甲含运费，乙未列运费，总价暂不能直接比较。");
  assert.match(adapter.visible.values().next().value ?? "", /^阶段性摘要：/);
  assert.equal(adapter.sent[0].replyToMessageId, "m3");
  await sleep(150);
  assert.equal(h.spy.calls.length, 1);
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.edits.length, 0);
  const summaryEvents = h.store.listEvents(superMomoScopeKey(h.botScope), 0).filter((event) => event.type === "request_summary");
  assert.equal(summaryEvents.length, 1);
  h.executor.complete(id, { text: "完整报价比较：甲更优。" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.edits.length, 1);
  assert.equal(adapter.edits[0].messageId, messageIdForVisible(adapter, "完整报价比较"));
  assert.equal(adapter.visible.values().next().value, "完整报价比较：甲更优。");
  assert.equal(h.store.getRequest(id)?.liveSummary, "甲含运费，乙未列运费，总价暂不能直接比较。");
  assert.equal(h.store.getRequest(id)?.liveSummaryStale, true);
});

test("MR-04: continuous evidence keeps one generation in flight and respects interval, timeout and max calls without blocking main", async (t) => {
  let active = 0;
  let maxActive = 0;
  const starts: number[] = [];
  let stalledResolve: ((text: string) => void) | undefined;
  const h = createHarness(t, {
    sheet: { firstCheckMs: 10, minIntervalMs: 50, generationTimeoutMs: 35, maxCalls: 3 },
    transport: (input, index) => {
      starts.push(Date.now());
      active += 1;
      maxActive = Math.max(maxActive, active);
      return new Promise<string>((resolve, reject) => {
        if (index === 2) {
          // Slow response that must time out and be rejected when it arrives late.
          const timer = setTimeout(() => {
            active -= 1;
            stalledResolve = () => resolve("迟到的超时摘要");
            resolve("迟到的超时摘要");
          }, 160);
          input.signal.addEventListener("abort", () => {
            clearTimeout(timer);
            active -= 1;
            reject(new Error("aborted"));
          }, { once: true });
          return;
        }
        const timer = setTimeout(() => {
          active -= 1;
          resolve(`阶段性发现${index}：甲报价包含运费。`);
        }, 8);
        input.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          active -= 1;
          reject(new Error("aborted"));
        }, { once: true });
      });
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const result = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:m4", text: "持续检索并比较报价"
  }, { adapter });
  const id = result.request!.id;
  const ticker = setInterval(() => {
    const index = starts.length + Math.floor(Math.random() * 1000);
    h.executor.emitEvidence(id, {
      id: `web:item-${++evidenceSeq}`,
      toolName: "web_search",
      summary: `新检索发现 ${evidenceSeq}：含不同费用口径`
    });
  }, 12);
  let evidenceSeq = 0;
  try {
    await sleep(260);
  } finally {
    clearInterval(ticker);
  }
  assert.equal(maxActive, 1);
  assert.ok(h.spy.calls.length <= 3);
  assert.ok(h.spy.calls.length >= 2);
  for (let index = 1; index < starts.length; index += 1) {
    assert.ok(starts[index] - starts[index - 1] >= 42, `generation interval too small: ${starts[index] - starts[index - 1]}`);
  }
  // No backlog: finishing more evidence after the cap never starts another call.
  assert.equal(h.store.getRequest(id)?.status, "running");
  h.executor.emitEvidence(id, { id: "web:after-cap", toolName: "web_search", summary: "达到上限后的新证据" });
  await sleep(80);
  assert.equal(h.spy.calls.length, 3);
  assert.equal(maxActive, 1);
  h.executor.complete(id, { text: "主任务无需等待摘要即可完成" });
  const completed = await h.service.waitForRequest(id, 300);
  assert.equal(completed?.status, "completed");
  assert.match(adapter.visible.values().next().value ?? "", /主任务无需等待摘要即可完成/);
});

test("MR-05: parallel requests keep order, each bot message edits only its own original id", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 15, minIntervalMs: 30 },
    transport: (input) => {
      if (input.userPrompt.includes("任务A")) {
        return input.userPrompt.includes("乙附表")
          ? "A摘要：甲含运费；乙附表另列运费300元。"
          : "A摘要：甲含运费。";
      }
      return `B摘要：会议在三楼302`;
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const a = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:a", text: "任务A 核对报价" }, { adapter });
  const b = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:b", text: "任务B 会议地点" }, { adapter });
  assert.equal(a.ok && b.ok, true);
  const aId = a.request!.id;
  const bId = b.request!.id;
  assert.ok(a.request!.firstSendSeq < b.request!.firstSendSeq);
  h.executor.emitEvidence(aId, { id: "web:a1", toolName: "web_search", summary: "甲含运费" });
  h.executor.emitEvidence(bId, { id: "web:b1", toolName: "web_search", summary: "会议在三楼302" });
  await until(() => adapter.sent.length === 2, 1500, "two staged messages");
  const aMessageId = messageIdForVisible(adapter, "A摘要");
  const bMessageId = messageIdForVisible(adapter, "B摘要");
  assert.notEqual(aMessageId, bMessageId);
  assert.match(adapter.visible.get(aMessageId) ?? "", /^阶段性摘要：/);
  assert.match(adapter.visible.get(bMessageId) ?? "", /^阶段性摘要：/);
  h.executor.complete(bId, { text: "B最终答案：会议在三楼302。" });
  assert.equal((await h.service.waitForRequest(bId, 1000))?.status, "completed");
  assert.equal(adapter.sent.length, 2);
  assert.equal(adapter.visible.get(bMessageId), "B最终答案：会议在三楼302。");
  const bEditsBefore = adapter.edits.filter((edit) => edit.messageId === bMessageId).length;
  h.executor.emitEvidence(aId, { id: "web:a2", toolName: "web_search", summary: "乙附表另列运费300元" });
  await until(() => (adapter.visible.get(aMessageId) ?? "").includes("乙附表"), 1500, "A edits original message");
  assert.equal(adapter.sent.length, 2);
  assert.equal(adapter.visible.get(aMessageId)?.includes("阶段性摘要"), true);
  assert.equal(adapter.visible.get(bMessageId), "B最终答案：会议在三楼302。");
  assert.equal(adapter.edits.filter((edit) => edit.messageId === bMessageId).length, bEditsBefore);
  assert.ok(adapter.edits.filter((edit) => edit.messageId === aMessageId).length >= 1);
  const page = h.service.getHistory(h.botScope);
  const aGroup = page.items.find((group) => group.request.id === aId);
  const bGroup = page.items.find((group) => group.request.id === bId);
  assert.ok(aGroup && bGroup);
  assert.ok(aGroup!.firstSendSeq < bGroup!.firstSendSeq);
});

test("MR-06a: same text from different sources and duplicate inbound stay independent", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 15 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      if (JSON.stringify(payload.newEvidence).includes("来源一证据")) return "来源一摘要：甲含运费。";
      return "来源二摘要：乙未列运费。";
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const first = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:same-1", text: "核对两份报价"
  }, { adapter });
  assert.equal(first.ok, true);
  const duplicate = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:same-1", text: "核对两份报价"
  }, { adapter });
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.request?.id, first.request!.id);
  const second = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:same-2", text: "核对两份报价"
  }, { adapter });
  assert.equal(second.ok, true);
  assert.notEqual(second.request!.id, first.request!.id);
  assert.ok(first.request!.firstSendSeq < second.request!.firstSendSeq);

  h.executor.emitEvidence(first.request!.id, { id: "web:source-1", toolName: "web_search", summary: "来源一证据：甲含运费" });
  h.executor.emitEvidence(second.request!.id, { id: "web:source-2", toolName: "web_search", summary: "来源二证据：乙未列运费" });
  await until(() => adapter.sent.length === 2, 1200, "two independent summaries");
  const firstMessageId = messageIdForVisible(adapter, "来源一摘要");
  const secondMessageId = messageIdForVisible(adapter, "来源二摘要");
  assert.notEqual(firstMessageId, secondMessageId);
  assert.equal(h.spy.calls.length, 2);
  const sourceOnePrompt = h.spy.calls.find((call) => call.input.userPrompt.includes("来源一证据"))!;
  const sourceTwoPrompt = h.spy.calls.find((call) => call.input.userPrompt.includes("来源二证据"))!;
  assert.doesNotMatch(sourceOnePrompt.input.userPrompt, /来源二证据/);
  assert.doesNotMatch(sourceTwoPrompt.input.userPrompt, /来源一证据/);
  assert.equal(adapter.sent.filter((item) => /来源一摘要|来源二摘要/.test(item.text)).length, 2);
  const scopeRequests = h.store.listRequests({ scopeKey: superMomoScopeKey(h.botScope), limit: 10 });
  assert.equal(scopeRequests.length, 2);
});

test("MR-06b: supplement and correction invalidate only A and keep old execution distinct from new", async (t) => {
  let steerTargetId = "";
  const h = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 20, maxCalls: 6 },
    classifier: async (input) => {
      if (steerTargetId && input.text.includes("只看含税价")) return { intent: "supplement", requestId: steerTargetId };
      return { intent: "independent" };
    },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      if (payload.currentRequest.includes("会议地点")) return "B摘要：会议在三楼302。";
      if (payload.currentRequest.includes("修正版报价")) return "修正摘要：按修正口径核对，甲含运费。";
      if (payload.acceptedSupplements.some((text: string) => text.includes("只看含税价"))) return "补充摘要：按含税价比较，甲含运费。";
      return "A摘要：甲含运费，乙未列运费。";
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const a = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:a", text: "核对报价A" }, { adapter });
  const b = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:b", text: "会议地点B" }, { adapter });
  const aId = a.request!.id;
  const bId = b.request!.id;
  steerTargetId = aId;
  h.executor.emitEvidence(aId, { id: "web:a-1", toolName: "web_search", summary: "A证据：甲含运费，乙未列运费" });
  h.executor.emitEvidence(bId, { id: "web:b-1", toolName: "web_search", summary: "B证据：会议在三楼302" });
  await until(() => adapter.sent.length === 2, 1200, "A and B summaries");
  const aMessageId = messageIdForVisible(adapter, "A摘要");
  const bMessageId = messageIdForVisible(adapter, "B摘要");
  assert.equal(adapter.visible.get(bMessageId), "阶段性摘要：\nB摘要：会议在三楼302。");
  const bEditsBefore = adapter.edits.filter((edit) => edit.messageId === bMessageId).length;

  // Supplement on A: old summary is withdrawn before the next generation proves itself.
  const supplement = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:a-sup", text: "改成只看含税价"
  }, { adapter });
  assert.equal(supplement.ok, true);
  assert.equal(supplement.request?.action, "steer");
  assert.equal(supplement.request?.parentRequestId, aId);
  await until(() => (adapter.visible.get(aMessageId) ?? "").includes("补充摘要"), 1200, "supplemented A summary");
  const supplementCall = h.spy.calls.find((call) => JSON.parse(call.input.userPrompt).acceptedSupplements.some((text: string) => text.includes("只看含税价")));
  assert.ok(supplementCall);
  assert.equal(JSON.parse(supplementCall!.input.userPrompt).currentRequest, "核对报价A");
  assert.equal(adapter.visible.get(bMessageId), "阶段性摘要：\nB摘要：会议在三楼302。");
  assert.equal(adapter.edits.filter((edit) => edit.messageId === bMessageId).length, bEditsBefore);
  assert.equal(adapter.sent.length, 2);
  const withdrawnEvents = h.store.listEvents(superMomoScopeKey(h.botScope), 0)
    .filter((event) => event.type === "request_summary" && event.requestId === aId && (event.payload as { withdrawn?: boolean }).withdrawn);
  assert.ok(withdrawnEvents.length >= 1);

  // Correction on A stops old A and starts a distinct correction request with its own binding.
  const correction = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:a-correct",
    text: "修正版报价：按新口径重新核对", correctionOfRequestId: aId
  }, { adapter });
  assert.equal(correction.ok, true);
  const correctedId = correction.request!.id;
  assert.notEqual(correctedId, aId);
  assert.equal(correction.request?.action, "correct");
  assert.equal(correction.request?.parentRequestId, aId);
  assert.ok(correction.request!.firstSendSeq > a.request!.firstSendSeq);
  const oldA = h.store.getRequest(aId)!;
  assert.ok(["cancelled", "completed", "failed"].includes(oldA.status));
  assert.equal(oldA.liveSummary, "补充摘要：按含税价比较，甲含运费。");
  assert.equal(oldA.liveSummaryStale, true);
  await until(() => !(adapter.visible.get(aMessageId) ?? "").includes("补充摘要")
    && !(adapter.visible.get(aMessageId) ?? "").startsWith("阶段性摘要"), 1200, "old A summary withdrawn after correction");
  assert.equal(adapter.visible.get(bMessageId), "阶段性摘要：\nB摘要：会议在三楼302。");
  assert.equal(adapter.edits.filter((edit) => edit.messageId === bMessageId).length, bEditsBefore);
  // Late evidence on old A is rejected; new execution gets its own staged message.
  const callsBeforeLate = h.spy.calls.length;
  h.executor.emitEvidence(aId, { id: "web:a-late", toolName: "web_search", summary: "旧执行迟到证据" });
  h.executor.emitEvidence(correctedId, { id: "web:a-correction", toolName: "web_search", summary: "修正证据：附加费用已确认" });
  await until(() => adapter.sent.some((item) => item.text.includes("修正摘要")), 1200, "corrected summary send");
  const correctedMessage = adapter.sent.find((item) => item.text.includes("修正摘要"))!;
  assert.notEqual(correctedMessage.idempotencyKey, adapter.sent[0].idempotencyKey);
  assert.equal(adapter.sent.filter((item) => item.text.includes("修正摘要")).length, 1);
  assert.equal(h.spy.calls.length, callsBeforeLate + 1);
  const correctedCall = h.spy.calls.at(-1)!;
  const correctedPayload = JSON.parse(correctedCall.input.userPrompt);
  assert.match(correctedPayload.currentRequest, /修正版报价/);
  assert.doesNotMatch(correctedCall.input.userPrompt, /B证据|会议地点B|A证据/);
  h.executor.complete(bId, { text: "B最终答案：会议在三楼302。" });
  await h.service.waitForRequest(bId, 1000);
  assert.equal(adapter.visible.get(bMessageId), "B最终答案：会议在三楼302。");
});

interface GateableAdapterOptions {
  canEdit?: boolean;
  gateLiveEdits?: boolean;
}

class GateableAdapter extends MemoryDeliveryAdapter {
  liveGate?: Promise<void>;
  liveGateHits = 0;
  constructor(channel = "telegram", options: GateableAdapterOptions = {}) {
    super(channel, undefined, { canEdit: options.canEdit ?? true });
    this.gateLiveEdits = options.gateLiveEdits ?? false;
  }
  gateLiveEdits = false;
  async editText(input: Parameters<MemoryDeliveryAdapter["editText"]>[0]) {
    if (this.gateLiveEdits && this.liveGate && input.idempotencyKey.includes(":live:")) {
      this.liveGateHits += 1;
      await this.liveGate;
    }
    return super.editText(input);
  }
}

test("MR-07: final answer always wins over in-flight or late summaries", async (t) => {
  // Case 1: summary generation is still in flight when the main run completes.
  let releaseGeneration!: (text: string) => void;
  const generationGate = new Promise<string>((resolve) => { releaseGeneration = resolve; });
  const h = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 15 },
    transport: () => generationGate
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:final-race", text: "生成期间完成"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:race-1", toolName: "web_search", summary: "生成中的证据" });
  await until(() => h.spy.calls.length === 1, 1000, "summary generation started");
  h.executor.complete(id, { text: "正式完整答案" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.sent[0].text, "正式完整答案");
  assert.equal(adapter.edits.length, 0);
  releaseGeneration("迟到的摘要");
  await sleep(60);
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.edits.length, 0);
  assert.equal(adapter.visible.get(adapter.sent[0].idempotencyKey) ?? adapter.visible.values().next().value, "正式完整答案");
  assert.equal(h.store.getRequest(id)?.liveSummary, undefined);

  // Case 2: a summary edit is slow while the final answer arrives; the late edit cannot overwrite the terminal text.
  const h2 = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 15, editWaitMs: 25 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      return payload.newEvidence.some((item: { text: string }) => item.text.includes("第二证据"))
        ? "阶段性摘要第二版：乙另列运费300元。"
        : "阶段性摘要第一版：甲含运费。";
    }
  });
  const adapter2 = new GateableAdapter("telegram", { gateLiveEdits: true });
  const second = await h2.service.submit({
    scope: h2.botScope, sourceMessageId: "telegram:c-1:edit-race", text: "正式答案到达时仍在编辑"
  }, { adapter: adapter2 });
  const id2 = second.request!.id;
  h2.executor.emitEvidence(id2, { id: "web:race-2a", toolName: "web_search", summary: "第一证据：甲含运费" });
  await until(() => adapter2.sent.length === 1, 1200, "initial staged summary");
  const messageId = messageIdForVisible(adapter2, "第一版");
  let releaseGate!: () => void;
  adapter2.liveGate = new Promise<void>((resolve) => { releaseGate = resolve; });
  h2.executor.emitEvidence(id2, { id: "web:race-2b", toolName: "web_search", summary: "第二证据：乙另列运费300元" });
  await until(() => adapter2.liveGateHits === 1, 1200, "second summary edit pending");
  h2.executor.complete(id2, { text: "终态完整答案" });
  assert.equal((await h2.service.waitForRequest(id2, 1200))?.status, "completed");
  assert.equal(adapter2.visible.get(messageId), "终态完整答案");
  assert.equal(adapter2.sent.length, 1);
  releaseGate();
  await until(() => adapter2.visible.get(messageId) === "终态完整答案" && adapter2.liveGateHits === 1, 1000, "terminal answer repaired");
  await sleep(30);
  assert.equal(adapter2.visible.get(messageId), "终态完整答案");
  assert.equal(adapter2.sent.length, 1);
  assert.equal(h2.store.getRequest(id2)?.liveSummary, "阶段性摘要第一版：甲含运费。");
  assert.equal(h2.store.getRequest(id2)?.liveSummaryStale, true);
});

test("MR-07b: a staged message whose first send resolves after the final answer is repaired instead of left stale", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 15, editWaitMs: 25 },
    transport: () => "阶段性摘要第一版：甲含运费。"
  });
  class LateSendAdapter extends MemoryDeliveryAdapter {
    liveSendGate?: Promise<void>;
    liveSendHits = 0;
    override async sendText(input: Parameters<MemoryDeliveryAdapter["sendText"]>[0]) {
      if (this.liveSendGate && input.idempotencyKey.endsWith(":live")) {
        this.liveSendHits += 1;
        await this.liveSendGate;
      }
      return super.sendText(input);
    }
  }
  const adapter = new LateSendAdapter("telegram");
  let releaseSend!: () => void;
  adapter.liveSendGate = new Promise<void>((resolve) => { releaseSend = resolve; });
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:late-first-send", text: "首次摘要发送很慢"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:late-send", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.liveSendHits === 1, 1200, "staged first send in flight");
  h.executor.complete(id, { text: "完整最终答案" });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  assert.ok(adapter.sent.some((item) => item.text === "完整最终答案"));
  releaseSend();
  await until(() => adapter.liveSendHits === 1 && [...adapter.visible.values()].length >= 2
    && [...adapter.visible.values()].some((text) => text.includes("最终结果见后续消息")), 1200, "late staged send repaired to a short pointer");
  await sleep(20);
  const visible = [...adapter.visible.values()];
  assert.equal(visible.filter((text) => text === "完整最终答案").length, 1);
  assert.doesNotMatch(visible.join("\n"), /阶段性摘要：甲含运费/);
  assert.ok(visible.some((text) => /^阶段性摘要：\n最终结果见后续消息。$/.test(text)));
});

test("MR-07c: terminal delivery is not blocked by an in-flight staged edit and repairs it on release", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 15, editWaitMs: 5000 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      return payload.newEvidence.some((item: { text: string }) => item.text.includes("第二证据"))
        ? "阶段性摘要第二版：乙另列运费300元。"
        : "阶段性摘要第一版：甲含运费。";
    }
  });
  const adapter = new GateableAdapter("telegram", { gateLiveEdits: true });
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:slow-terminal", text: "终态不能被慢编辑阻塞"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:slow-1", toolName: "web_search", summary: "第一证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "initial staged summary");
  const messageId = messageIdForVisible(adapter, "第一版");
  let releaseGate!: () => void;
  adapter.liveGate = new Promise<void>((resolve) => { releaseGate = resolve; });
  h.executor.emitEvidence(id, { id: "web:slow-2", toolName: "web_search", summary: "第二证据：乙另列运费300元" });
  await until(() => adapter.liveGateHits === 1, 1200, "second summary edit pending");
  const completedAt = Date.now();
  h.executor.complete(id, { text: "终态完整答案" });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  assert.ok(Date.now() - completedAt < 1000, "terminal delivery must not wait for an in-flight summary edit");
  await until(() => adapter.visible.get(messageId) === "终态完整答案", 300, "terminal answer written while summary edit is pending");
  releaseGate();
  await sleep(40);
  assert.equal(adapter.visible.get(messageId), "终态完整答案");
  assert.equal(adapter.sent.length, 1);
});

test("MR-08a: approval pauses summaries, resumes with fresh identity and keeps one message position", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 15 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      return payload.newEvidence.some((item: { text: string }) => item.text.includes("恢复证据"))
        ? "恢复摘要：乙另列运费300元。"
        : "审批前摘要：甲含运费。";
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:approve-flow", text: "需要审批的任务"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:before-approval", toolName: "web_search", summary: "审批前证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "pre-approval summary");
  const messageId = messageIdForVisible(adapter, "审批前摘要");

  h.executor.emitApproval(id, "apr-flow", "执行危险操作");
  h.executor.complete(id, { status: "waiting_approval", text: "", approvalRequestId: "apr-flow", approvalSummary: "执行危险操作" });
  const waiting = await h.service.waitForRequest(id, 1200);
  assert.equal(waiting?.status, "waiting_approval");
  assert.equal(waiting?.liveSummary, undefined);
  assert.equal(adapter.sent.length, 1);
  assert.match(adapter.visible.get(messageId) ?? "", /任务需要审批/);
  assert.doesNotMatch(adapter.visible.get(messageId) ?? "", /审批前摘要/);
  // Late summary evidence during approval is ignored.
  const callsWhileWaiting = h.spy.calls.length;
  h.executor.emitEvidence(id, { id: "web:while-approval", toolName: "web_search", summary: "审批时迟到证据" });
  await sleep(40);
  assert.equal(h.spy.calls.length, callsWhileWaiting);
  assert.doesNotMatch(adapter.visible.get(messageId) ?? "", /审批前摘要/);

  // Resume: old summary is not carried over; new evidence is summarized under the same bound message.
  const decision = h.service.decideApproval(h.botScope, {
    requestId: id, approvalRequestId: "apr-flow", decision: "approve", adapter
  });
  await until(() => h.executor.approvalWaiters.has("apr-flow"), 1000, "approval resume started");
  await until(() => h.store.getLiveReply(id)?.status === "active", 1000, "resumed live state");
  h.executor.emitEvidence(id, { id: "web:resume", toolName: "web_search", summary: "恢复证据：乙另列运费300元" });
  await until(() => (adapter.visible.get(messageId) ?? "").includes("恢复摘要"), 1200, "resumed summary");
  const resumedCall = h.spy.calls.at(-1)!;
  const resumedPayload = JSON.parse(resumedCall.input.userPrompt);
  assert.deepEqual(resumedPayload.newEvidence.map((item: { text: string }) => item.text), ["恢复证据：乙另列运费300元"]);
  assert.equal(resumedPayload.previousSummaryForCoherenceOnly, undefined);
  assert.equal(adapter.sent.length, 1);
  h.executor.completeApproval("apr-flow", { status: "completed", text: "批准后的最终答案" });
  const approved = await decision;
  assert.equal(approved.ok, true);
  assert.equal(approved.request?.status, "completed");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.visible.get(messageId), "批准后的最终答案");
  assert.equal(h.executor.approvalCalls.length, 1);
  assert.equal(h.executor.approvalCalls[0].approvalRequestId, "apr-flow");
});

test("MR-08b: approval applies only to its request; reject, stop and failure preserve confirmed partials without promoting summaries", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 8, minIntervalMs: 15 },
    transport: () => "阶段性摘要：已确认甲含运费。"
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const a = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:apr-a", text: "审批任务A" }, { adapter });
  const b = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:apr-b", text: "审批任务B" }, { adapter });
  const aId = a.request!.id;
  const bId = b.request!.id;
  for (const [id, approvalId] of [[aId, "apr-a"], [bId, "apr-b"]] as const) {
    h.executor.emitEvidence(id, { id: `web:${approvalId}`, toolName: "web_search", summary: "证据：甲含运费" });
  }
  await until(() => adapter.sent.length === 2, 1200, "two summaries before approvals");
  assert.equal(adapter.sent.filter((item) => item.replyToMessageId === "apr-a").length, 1);
  assert.equal(adapter.sent.filter((item) => item.replyToMessageId === "apr-b").length, 1);
  const summaryMessageIds = [...adapter.visible.keys()];
  assert.equal(summaryMessageIds.length, 2);
  assert.ok(summaryMessageIds.every((messageId) => (adapter.visible.get(messageId) ?? "").startsWith("阶段性摘要：")));
  for (const [id, approvalId] of [[aId, "apr-a"], [bId, "apr-b"]] as const) {
    h.executor.emitApproval(id, approvalId);
    h.executor.complete(id, { status: "waiting_approval", text: "", approvalRequestId: approvalId });
  }
  await h.service.waitForRequest(aId, 1000);
  await h.service.waitForRequest(bId, 1000);
  assert.equal(h.store.getRequest(aId)?.status, "waiting_approval");
  assert.equal(h.store.getRequest(bId)?.status, "waiting_approval");
  assert.ok(summaryMessageIds.every((messageId) => {
    const text = adapter.visible.get(messageId) ?? "";
    return text.includes("任务需要审批") && !text.includes("阶段性摘要");
  }));
  assert.equal(adapter.sent.length, 2);
  // Deciding B only resumes B; A remains waiting with no execution.
  const decisionB = h.service.decideApproval(h.botScope, {
    requestId: bId, approvalRequestId: "apr-b", decision: "approve", adapter
  });
  await until(() => h.executor.approvalWaiters.has("apr-b"), 1000, "B resume started");
  assert.equal(h.store.getRequest(aId)?.status, "waiting_approval");
  assert.equal(h.executor.approvalCalls.length, 1);
  assert.equal(h.executor.approvalCalls[0].approvalRequestId, "apr-b");
  h.executor.completeApproval("apr-b", { status: "failed", text: "已确认的部分结果：已核验的部分", error: "tool_failed", incomplete: true });
  const outcomeB = await decisionB;
  assert.equal(outcomeB.request?.status, "failed");
  const bMessages = h.store.listMessagesForRequest(bId);
  assert.ok(bMessages.some((message) => message.role === "assistant" && message.content.includes("已确认的部分结果")));
  assert.ok([...adapter.visible.values()].some((text) => text.includes("已确认的部分结果") && !text.includes("阶段性摘要")));
  assert.doesNotMatch(JSON.stringify(bMessages), /阶段性摘要：已确认甲含运费/);
  assert.equal(h.store.getRequest(aId)?.status, "waiting_approval");

  // Reject on A: summary cannot become the answer.
  const rejectDecision = h.service.decideApproval(h.botScope, {
    requestId: aId, approvalRequestId: "apr-a", decision: "reject", adapter
  });
  await until(() => h.executor.approvalWaiters.has("apr-a"), 1000, "A reject started");
  h.executor.completeApproval("apr-a", { status: "failed", text: "", error: "approval_rejected" });
  const rejected = await rejectDecision;
  assert.equal(rejected.request?.status, "failed");
  assert.ok([...adapter.visible.values()].some((text) => /approval_rejected|失败|拒绝|审批/.test(text) && !text.includes("阶段性摘要")));
  assert.doesNotMatch(JSON.stringify(h.store.listMessagesForRequest(aId)), /阶段性摘要：已确认甲含运费/);
  assert.ok(h.executor.approvalCalls.some((call) => call.approvalRequestId === "apr-a" && call.decision === "reject"));

  // Stop while waiting approval keeps actionable state closed and never resumes the run.
  const c = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:apr-c", text: "审批任务C" }, { adapter });
  const cId = c.request!.id;
  h.executor.emitEvidence(cId, { id: "web:apr-c", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.sent.length === 3, 1200, "C summary");
  h.executor.emitApproval(cId, "apr-c");
  h.executor.complete(cId, { status: "waiting_approval", text: "", approvalRequestId: "apr-c" });
  await h.service.waitForRequest(cId, 1000);
  const approvalsBeforeStop = h.executor.approvalCalls.length;
  const stopped = await h.service.stopRequest(h.botScope, { requestId: cId, adapter });
  assert.equal(stopped.ok, true);
  assert.equal(stopped.request?.status, "cancelled");
  await sleep(30);
  assert.equal(h.executor.approvalCalls.length, approvalsBeforeStop);
  assert.doesNotMatch(JSON.stringify(adapter.visible.values()), /阶段性摘要：已确认甲含运费/);
  assert.match([...adapter.visible.values()].join("\n"), /停止/);
  assert.doesNotMatch([...adapter.visible.values()].join("\n"), /阶段性摘要/);
  assert.equal(adapter.sent.length, 3);
});

test("MR-09a: summary prompts stay isolated, redact sensitive evidence and reject unsafe/empty outputs", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 12, maxCalls: 10 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      if (payload.currentRequest.includes("请求B")) return "B有效摘要：会议在三楼302。";
      const count = h.spy.calls.length;
      if (count === 1) return "   ";
      if (count === 2) return "我计划继续搜索更多资料";
      if (count === 3) return "建议批准该操作";
      if (count === 4) return "任务已完成";
      if (count === 5) return "A有效摘要：甲含运费，敏感信息已脱敏。";
      return "A有效摘要：甲含运费，敏感信息已脱敏。";
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const a = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:iso-a", text: "请求A核对报价" }, { adapter });
  const b = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:iso-b", text: "请求B会议地点" }, { adapter });
  const aId = a.request!.id;
  const bId = b.request!.id;
  // Disallowed, error, blank, raw JSON and duplicate evidence never reach the prompt or trigger calls.
  h.executor.emitEvidence(aId, { id: "shell:1", toolName: "shell_exec", summary: "SHELL_SECRET_RAW" });
  h.executor.emitEvidence(aId, { id: "web:err", toolName: "web_search", summary: "ERROR_SECRET_RAW", isError: true });
  h.executor.emitEvidence(aId, { id: "web:blank", toolName: "web_search", summary: "   " });
  h.executor.emitEvidence(aId, { id: "web:json", toolName: "web_search", summary: "{\"raw\":\"JSON_SECRET_RAW\"}" });
  await sleep(30);
  assert.equal(h.spy.calls.length, 0);
  const sanitizedEvidence = "甲报价 /Users/private/quote.pdf token=TOPSECRET12345678";
  h.executor.emitEvidence(aId, { id: "web:a-valid", toolName: "web_search", summary: sanitizedEvidence });
  h.executor.emitEvidence(aId, { id: "web:a-valid", toolName: "web_search", summary: sanitizedEvidence });
  await until(() => h.spy.calls.length >= 1, 1000, "first A attempt");
  // Trigger further generations for invalid output sequence.
  for (let index = 1; index <= 5; index += 1) {
    await until(() => h.spy.calls.length >= index, 1000, `A call ${index}`);
    if (index < 5) {
      await sleep(20);
      h.executor.emitEvidence(aId, { id: `web:a-seq-${index}`, toolName: "web_search", summary: `新增证据序号${index}` });
    }
  }
  await until(() => (adapter.visible.values().next().value ?? "").includes("A有效摘要"), 1200, "valid A summary");
  assert.equal(adapter.sent.length, 1);
  assert.doesNotMatch(JSON.stringify(adapter.visible.values()), /我计划继续搜索|建议批准|任务已完成/);
  const aCalls = h.spy.calls.filter((call) => JSON.parse(call.input.userPrompt).currentRequest.includes("请求A"));
  assert.ok(aCalls.length >= 5);
  const firstPrompt = aCalls[0].input.userPrompt;
  assert.match(firstPrompt, /\[local-path\]|\[redacted\]/);
  for (const secret of ["SHELL_SECRET_RAW", "ERROR_SECRET_RAW", "JSON_SECRET_RAW", "TOPSECRET12345678", "/Users/private", "请求B", "B证据"]) {
    assert.doesNotMatch(firstPrompt, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.equal(JSON.parse(firstPrompt).newEvidence.length, 1);
  assert.doesNotMatch(aCalls[0].input.systemPrompt, /请求A|甲报价/);
  // Invalid outputs were never persisted as visible summary.
  const summaryEvents = h.store.listEvents(superMomoScopeKey(h.botScope), 0)
    .filter((event) => event.type === "request_summary" && event.requestId === aId);
  assert.ok(summaryEvents.length >= 1);
  assert.doesNotMatch(JSON.stringify(summaryEvents), /我计划继续|建议批准|任务已完成|A有效摘要/);

  // B is isolated: its prompt has no A request/evidence text.
  h.executor.emitEvidence(bId, { id: "web:b-valid", toolName: "web_search", summary: "B证据：三楼302" });
  await until(() => adapter.sent.length === 2, 1200, "B summary");
  const bCall = h.spy.calls.find((call) => JSON.parse(call.input.userPrompt).currentRequest.includes("请求B"))!;
  assert.ok(bCall);
  assert.doesNotMatch(bCall.input.userPrompt, /请求A|甲报价|甲含运费|TOPSECRET|web:a-valid/);
  // Duplicate output from A was not re-sent or re-edited.
  assert.equal(adapter.sent.filter((item) => item.text.includes("A有效摘要")).length, 1);
});

test("MR-09b: model switch and access revocation abort in-flight summaries and reject late results", async (t) => {
  let release!: (text: string) => void;
  const gate = new Promise<string>((resolve) => { release = resolve; });
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 12 },
    transport: () => gate
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:switch", text: "切换模型中的请求"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:switch", toolName: "web_search", summary: "新证据：甲含运费" });
  await until(() => h.spy.calls.length === 1, 1000, "generation started before switch");
  h.setSettings(liveSettings({ modelKey: MAIN_MODEL_KEY }));
  release("切换模型后迟到的摘要");
  await sleep(50);
  assert.equal(adapter.sent.length, 0);
  assert.equal(adapter.edits.length, 0);
  assert.equal(h.store.getRequest(id)?.liveSummary, undefined);
  assert.equal(h.store.getLiveReply(id)?.status, "closed");

  // Revocation mid-flight: a second harness because the first scope is switched.
  let releaseRevoked!: (text: string) => void;
  const gateRevoked = new Promise<string>((resolve) => { releaseRevoked = resolve; });
  const h2 = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 12 },
    transport: () => gateRevoked
  });
  const adapter2 = new MemoryDeliveryAdapter("telegram");
  const started2 = await h2.service.submit({
    scope: h2.botScope, sourceMessageId: "telegram:c-1:revoke", text: "撤权中的请求"
  }, { adapter: adapter2 });
  const id2 = started2.request!.id;
  h2.executor.emitEvidence(id2, { id: "web:revoke", toolName: "web_search", summary: "新证据：甲含运费" });
  await until(() => h2.spy.calls.length === 1, 1000, "generation started before revoke");
  h2.setBotAccess({
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: [],
    projectIds: [], defaultAgentId: "default", timezone: "Asia/Shanghai"
  });
  releaseRevoked("撤权后迟到的摘要");
  await sleep(50);
  assert.equal(adapter2.sent.length, 0);
  assert.equal(adapter2.edits.length, 0);
  assert.equal(h2.store.getRequest(id2)?.liveSummary, undefined);
  assert.equal(h2.store.getLiveReply(id2)?.status, "closed");
});

test("MR-09c: disabling or switching after a staged summary withdraws the invalid temporary content", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:withdraw", text: "切换后失效摘要"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:wd-1", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "staged summary visible");
  assert.match(adapter.sent[0].text, /^阶段性摘要：/);
  assert.equal(h.spy.calls.length, 1);

  h.setSettings(liveSettings({ enabled: false }));
  h.executor.emitEvidence(id, { id: "web:wd-2", toolName: "web_search", summary: "证据：补充信息" });
  await until(() => [...adapter.visible.values()].some((text) => text.includes("原结论已失效")), 1200, "withdrawn summary retracted");
  assert.equal(h.spy.calls.length, 1);
  assert.equal(adapter.sent.length, 1);
  assert.match(adapter.edits.at(-1)?.text ?? "", /^阶段性摘要：\n原结论已失效/);

  h.executor.complete(id, { text: "正式最终答案" });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  assert.equal([...adapter.visible.values()][0], "正式最终答案");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.edits.at(-1)?.text, "正式最终答案");
});

test("MR-09d: settings revalidation immediately withdraws a published summary without waiting for new evidence", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:revalidate", text: "关闭摘要立即撤回"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:rv-1", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "staged summary visible");
  assert.match(adapter.sent[0].text, /^阶段性摘要：/);
  h.setSettings(liveSettings({ enabled: false }));
  h.service.revalidateLiveReplies();
  await until(() => [...adapter.visible.values()].some((text) => text.includes("原结论已失效")), 1200, "summary retracted immediately");
  assert.match(adapter.edits.at(-1)?.text ?? "", /^阶段性摘要：\n原结论已失效/);
  assert.equal(h.spy.calls.length, 1);
  assert.equal(h.store.getRequest(id)?.liveSummaryStale, true);
  h.executor.complete(id, { text: "正式最终答案" });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  assert.equal([...adapter.visible.values()][0], "正式最终答案");
  assert.equal(adapter.sent.length, 1);
});

test("final delivery timings split business retries from channel call time", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10, rateLimitRetryMs: 5 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:delivery-timings", text: "发送耗时统计"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:timing-1", toolName: "web_search", summary: "证据：已核对" });
  await until(() => adapter.sent.length === 1, 1200, "summary bound");
  adapter.editRateLimitNext = 1;
  adapter.editRateLimitRetryAfterMs = 5;
  h.executor.complete(id, { text: "最终完整答案" });
  assert.equal((await h.service.waitForRequest(id, 1500))?.status, "completed");
  const timings = h.store.getRequest(id)?.timings;
  assert.equal(timings?.deliveryAttempts, 2);
  assert.equal(timings?.deliveryRetries, 1);
  assert.ok((timings?.channelSendMs ?? -1) >= 0);
  assert.ok((timings?.deliveryMs ?? -1) >= 5);
});

test("MR-10a: non-editable channel never calls the summary model and still receives one final answer", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 6, minIntervalMs: 12 } });
  const adapter = new MemoryDeliveryAdapter("telegram", undefined, { canEdit: false });
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:no-edit", text: "微信式不可编辑渠道"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:no-edit-1", toolName: "web_search", summary: "证据：甲含运费" });
  await sleep(70);
  assert.equal(h.spy.calls.length, 0);
  assert.equal(adapter.sent.length, 0);
  assert.equal(adapter.edits.length, 0);
  h.executor.emitEvidence(id, { id: "web:no-edit-2", toolName: "web_search", summary: "证据：乙未列运费" });
  await sleep(40);
  assert.equal(h.spy.calls.length, 0);
  h.executor.complete(id, { text: "完整最终答案" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  assert.deepEqual(adapter.sent.map((item) => item.text), ["完整最终答案"]);
  assert.equal(adapter.edits.length, 0);
});

test("MR-10b: summary edit rate limits coalesce to the latest version without extra messages", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 10, rateLimitRetryMs: 8, maxCalls: 8 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      const latest = payload.newEvidence.at(-1)?.text ?? "";
      const match = /版本(\d+)/.exec(latest);
      return `摘要内容：版本${match?.[1] ?? "?"}已确认。`;
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:rate-limit", text: "限流测试"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:rl-1", toolName: "web_search", summary: "证据版本1" });
  await until(() => (adapter.visible.values().next().value ?? "").includes("版本1"), 1200, "first summary");
  adapter.editRateLimitNext = 2;
  adapter.editRateLimitRetryAfterMs = 8;
  h.executor.emitEvidence(id, { id: "web:rl-2", toolName: "web_search", summary: "证据版本2" });
  await until(() => h.spy.calls.length >= 2, 1000, "second generation");
  await sleep(2);
  h.executor.emitEvidence(id, { id: "web:rl-3", toolName: "web_search", summary: "证据版本3" });
  await until(() => h.spy.calls.length >= 3, 1000, "third generation");
  await sleep(2);
  h.executor.emitEvidence(id, { id: "web:rl-4", toolName: "web_search", summary: "证据版本4" });
  await until(() => h.spy.calls.length >= 4, 1000, "fourth generation");
  await until(() => (adapter.visible.values().next().value ?? "").includes("版本4"), 1500, "latest summary after rate limit");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.edits.at(-1)?.messageId, [...adapter.visible.keys()][0]);
  assert.match(adapter.edits.at(-1)?.text ?? "", /版本4/);
  assert.doesNotMatch([...adapter.visible.values()].join("\n"), /版本2|版本3/);
});

test("MR-10e: a newer summary published while a rate-limit retry timer is pending is not dropped", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 10, rateLimitRetryMs: 80, maxCalls: 8 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      const latest = payload.newEvidence.at(-1)?.text ?? "";
      const match = /版本(\d+)/.exec(latest);
      return `摘要内容：版本${match?.[1] ?? "?"}已确认。`;
    }
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:rate-limit-pending", text: "限流期间新摘要"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:rlp-1", toolName: "web_search", summary: "证据版本1" });
  await until(() => adapter.visible.values().next().value?.includes("版本1") === true, 1200, "first summary");

  adapter.editRateLimitNext = 1;
  adapter.editRateLimitRetryAfterMs = 80;
  h.executor.emitEvidence(id, { id: "web:rlp-2", toolName: "web_search", summary: "证据版本2" });
  await until(() => h.store.getRequest(id)?.liveSummary?.includes("版本2") === true, 1200, "second summary persisted");
  await sleep(10);
  h.executor.emitEvidence(id, { id: "web:rlp-3", toolName: "web_search", summary: "证据版本3" });
  await until(() => h.store.getRequest(id)?.liveSummary?.includes("版本3") === true, 1200, "third summary persisted while rate-limited");
  await sleep(10);
  await until(() => adapter.visible.values().next().value?.includes("版本3") === true, 1200, "latest summary delivered after rate-limit timer");
  assert.equal(adapter.sent.length, 1);
  assert.match(adapter.edits.at(-1)?.text ?? "", /版本3/);
});

test("MR-10c: deleted staged message fails deterministically and sends one clearly labeled final answer", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:deleted", text: "消息删除测试"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:del-1", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "summary bound");
  const messageId = [...adapter.visible.keys()][0];
  adapter.deletedMessageIds.add(messageId);
  h.executor.emitEvidence(id, { id: "web:del-2", toolName: "web_search", summary: "证据：乙未列运费" });
  await until(() => h.store.getLiveReply(id)?.bindingStatus === "failed", 1200, "deterministic failure recorded");
  assert.equal(adapter.edits.length, 0);
  h.executor.complete(id, { text: "最终完整答案" });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  assert.equal(adapter.sent.length, 2);
  assert.equal(adapter.sent[1].text, "正式答案：\n最终完整答案");
  assert.ok(adapter.sent[1].replyToMessageId === "deleted");
  await sleep(40);
  assert.equal(adapter.sent.length, 2);
});

test("MR-10d: uncertain sends never guess ids or blind-resend, and uncertain final edits stay recorded", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  adapter.uncertainNext = true;
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:uncertain-send", text: "发送结果不明"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:us-1", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "uncertain send attempted");
  await until(() => h.store.getLiveReply(id)?.bindingStatus === "unknown", 1000, "unknown binding recorded");
  await sleep(50);
  assert.ok(h.spy.calls.length <= 1);
  h.executor.emitEvidence(id, { id: "web:us-2", toolName: "web_search", summary: "证据：乙未列运费" });
  await sleep(40);
  assert.equal(adapter.edits.length, 0);
  h.executor.complete(id, { text: "最终完整答案" });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  assert.equal(adapter.sent.length, 2);
  assert.equal(adapter.sent[1].text, "正式答案：\n最终完整答案");
  assert.equal(adapter.edits.length, 0);
  assert.match(adapter.sent[0].text, /^阶段性摘要：/);

  // Uncertain final edit: recorded as unknown, no resend and no guessed edit.
  const h2 = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter2 = new MemoryDeliveryAdapter("telegram");
  const second = await h2.service.submit({
    scope: h2.botScope, sourceMessageId: "telegram:c-1:uncertain-edit", text: "编辑结果不明"
  }, { adapter: adapter2 });
  const id2 = second.request!.id;
  h2.executor.emitEvidence(id2, { id: "web:ue-1", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter2.sent.length === 1, 1200, "summary bound");
  const messageId = [...adapter2.visible.keys()][0];
  adapter2.editUncertainNext = true;
  h2.executor.complete(id2, { text: "终态答案" });
  assert.equal((await h2.service.waitForRequest(id2, 1200))?.status, "completed");
  assert.equal(adapter2.sent.length, 1);
  assert.equal(adapter2.edits.length, 1);
  assert.equal(adapter2.edits[0].messageId, messageId);
  assert.equal(adapter2.visible.get(messageId), "阶段性摘要：\n阶段性发现：已核对关键信息。");
  assert.equal(h2.store.getLiveReply(id2)?.bindingStatus, "unknown");
  const delivery = h2.store.listDeliveries(superMomoScopeKey(h2.botScope), { requestId: id2 })[0];
  assert.equal(delivery?.status, "unknown");
  await sleep(30);
  assert.equal(adapter2.sent.length, 1);
});

test("MR-11a: reconnect waits expose the latest live summary and history keeps the running group", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:reconnect", text: "重连预览"
  }, { adapter });
  const id = started.request!.id;
  const { cursor } = await h.service.getState(h.botScope);
  const controller = new AbortController();
  const next = h.service.waitForChange(h.botScope, cursor, controller.signal);
  h.executor.emitEvidence(id, { id: "web:reconnect-1", toolName: "web_search", summary: "证据：甲含运费" });
  const update = await next;
  assert.ok(update);
  assert.equal(update!.previews.length, 1);
  assert.equal(update!.previews[0].id, id);
  assert.equal(update!.previews[0].liveSummary, "阶段性发现：已核对关键信息。");
  const history = h.service.getHistory(h.botScope);
  const group = history.items.find((item) => item.request.id === id);
  assert.ok(group);
  assert.equal(group!.request.liveSummary, "阶段性发现：已核对关键信息。");
  assert.equal((await h.service.getState(h.botScope)).requests.find((request) => request.id === id)?.liveSummary, "阶段性发现：已核对关键信息。");
});

test("MR-11b: restart reconciliation marks staged bindings verification_needed without replaying or recreating messages", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:restart", text: "重启恢复测试"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:restart-1", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "summary bound before restart");
  const liveBefore = h.store.getLiveReply(id)!;
  assert.equal(liveBefore.bindingStatus, "bound");
  assert.ok(liveBefore.platformMessageId);
  const sentBefore = adapter.sent.length;
  const editsBefore = adapter.edits.length;
  const r = h.restart();
  await r.service.reconcile();
  const restarted = r.store.getRequest(id)!;
  assert.equal(restarted.status, "needs_verification");
  assert.equal(restarted.liveSummary, "阶段性发现：已核对关键信息。");
  assert.equal(restarted.liveSummaryStale, true);
  const liveAfter = r.store.getLiveReply(id)!;
  assert.equal(liveAfter.status, "verification_needed");
  assert.equal(liveAfter.bindingStatus, "verification_needed");
  assert.equal(liveAfter.platformMessageId, liveBefore.platformMessageId);
  assert.equal(r.executor.runs.length, 0);
  assert.equal(r.executor.sessions.length, 0);
  assert.equal(adapter.sent.length, sentBefore);
  assert.equal(adapter.edits.length, editsBefore);
  const history = r.service.getHistory(h.botScope);
  const group = history.items.find((item) => item.request.id === id);
  assert.ok(group);
  assert.equal(group!.request.status, "needs_verification");
  assert.equal(group!.request.liveSummary, undefined);
  const messages = r.store.listMessagesForRequest(id);
  assert.ok(messages.some((message) => message.role === "notice" && /重启后无法确认/.test(message.content)));
});

test("MR-12: retained stale summaries stay out of public views, messages, search, export and memory", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:ephemeral", text: "检查临时摘要边界"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "web:eph-1", toolName: "web_search", summary: "证据：甲含运费" });
  await until(() => adapter.sent.length === 1, 1200, "summary sent");
  const ephemeral = "阶段性唯一短语ZETA0715";
  h.store.updateRequest(id, { liveSummary: ephemeral });
  assert.doesNotMatch(JSON.stringify(h.store.listMessagesForRequest(id)), /ZETA0715/);
  const search = await h.service.search({ scope: h.botScope, query: "ZETA0715" });
  assert.equal(search.total, 0);
  assert.doesNotMatch(JSON.stringify(h.service.exportScope(h.botScope)), /ZETA0715/);
  assert.doesNotMatch(JSON.stringify(await h.service.memory(h.botScope)), /ZETA0715/);
  assert.doesNotMatch(JSON.stringify(h.store.listEvents(superMomoScopeKey(h.botScope), 0)), /阶段性发现/);
  h.executor.complete(id, { text: "正式最终答案" });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  assert.equal(h.store.getRequest(id)?.liveSummary, ephemeral);
  assert.equal(h.store.getRequest(id)?.liveSummaryStale, true);
  assert.doesNotMatch(JSON.stringify(h.service.exportScope(h.botScope)), /ZETA0715|阶段性发现/);
  assert.doesNotMatch(JSON.stringify(h.service.getHistory(h.botScope)), /ZETA0715|阶段性发现/);
  assert.match(JSON.stringify(h.store.listMessagesForRequest(id)), /正式最终答案/);
});

test("MR-12b: a completed request's retained summary feeds routing instead of its full answer", async (t) => {
  const seen: import("./router.js").ModelClassifyInput[] = [];
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 10 },
    classifier: async (input) => {
      seen.push(input);
      return input.text.includes("核对两份报价")
        ? { intent: "new_session", target: { kind: "agent", agentId: "default" }, confidence: 0.9 }
        : { intent: "follow_up", confidence: 0.9 };
    },
    transport: () => "阶段摘要：甲含运费，乙未列运费。"
  });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const first = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:summary-route", text: "核对两份报价"
  }, { adapter });
  const id = first.request!.id;
  h.executor.emitEvidence(id, { id: "web:summary-route", toolName: "web_search", summary: "甲含运费，乙未列运费" });
  await until(() => adapter.sent.length === 1, 1200, "staged summary before completion");
  const finalAnswer = "完整最终答案：甲含运费，乙未列运费，甲总价更低。不应整段进入路由上下文。";
  h.executor.complete(id, { text: finalAnswer });
  assert.equal((await h.service.waitForRequest(id, 1200))?.status, "completed");
  const stored = h.store.getRequest(id)!;
  assert.equal(stored.liveSummary, "阶段摘要：甲含运费，乙未列运费。");
  assert.equal(stored.liveSummaryStale, true);
  const history = h.service.getHistory(h.botScope);
  const group = history.items.find((item) => item.request.id === id);
  assert.equal(group?.request.liveSummary, undefined);
  assert.equal(group?.request.liveSummaryStale, undefined);

  const second = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:summary-route-2", text: "那乙的运费呢"
  }, { adapter });
  assert.equal(second.ok, true);
  const input = seen.at(-1)!;
  const turns = [
    ...(input.focusedTurns ?? []),
    ...(input.history ?? []).flatMap((item) => item.turns)
  ];
  assert.ok(turns.some((turn) => turn.user === "核对两份报价" && turn.assistant === "阶段摘要：甲含运费，乙未列运费。"));
  assert.ok(turns.every((turn) => !turn.assistant?.includes("完整最终答案")));
  h.executor.complete(second.request!.id, { text: "乙另列运费。" });
  await h.service.waitForRequest(second.request!.id, 1200);
});

test("MR-13a: live reply settings handler validates model choice and supplies credential and thinking-off diagnostics", async () => {
  let current = liveSettings({ enabled: false, modelKey: "" });
  const runtime = {
    getSettings: () => current,
    updateSettings: (patch: Partial<RuntimeSettings>) => { current = { ...current, ...patch }; }
  };
  const initial = await readSuperMomoLiveReplySettings(runtime);
  assert.equal(initial.config.enabled, false);
  const small = initial.options.find((option) => option.key === LIVE_MODEL_KEY);
  assert.ok(small);
  assert.equal(small!.thinkingOffSupported, true);
  const enabled = await updateSuperMomoLiveReplySettings(runtime, { enabled: true, modelKey: LIVE_MODEL_KEY });
  assert.equal(enabled.config.enabled, true);
  assert.equal(enabled.config.modelConfigured, true);
  assert.equal(enabled.config.reason, undefined);
  assert.equal(enabled.config.modelKey, LIVE_MODEL_KEY);
  await assert.rejects(() => updateSuperMomoLiveReplySettings(runtime, { enabled: true, modelKey: "" }), /live_reply_model_required/);
  await assert.rejects(() => updateSuperMomoLiveReplySettings(runtime, { enabled: true, modelKey: "custom|missing|model" }), /live_reply_model_unavailable/);
  const locked = liveSettings({
    modelKey: "pi|anthropic|claude-opus-5-5",
    extra: { piModelProvider: "anthropic", piModelName: "claude-opus-5-5" }
  });
  current = locked;
  const lockedView = await readSuperMomoLiveReplySettings(runtime);
  const opus = lockedView.options.find((option) => option.key === "pi|anthropic|claude-opus-5-5");
  assert.ok(opus);
  assert.equal(opus!.thinkingOffSupported, false);
  assert.equal(lockedView.config.thinkingOffSupported, false);
  assert.equal(lockedView.config.reason, "thinking_off_unsupported");
  const missingKey = liveSettings();
  missingKey.customProviders[0].apiKey = "";
  current = missingKey;
  const missingView = await readSuperMomoLiveReplySettings(runtime);
  assert.equal(missingView.config.reason, "missing_credential");
});

test("MR-13b: thinking-off unsupported and missing credentials skip summaries without calling another model", async (t) => {
  const lockedSettings = liveSettings({
    modelKey: "pi|anthropic|claude-opus-5-5",
    extra: { piModelProvider: "anthropic", piModelName: "claude-opus-5-5" }
  });
  const h = createHarness(t, { settings: lockedSettings, sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:no-thinking-off", text: "不支持关闭思考"
  }, { adapter });
  h.executor.emitEvidence(started.request!.id, { id: "web:nto-1", toolName: "web_search", summary: "证据：甲含运费" });
  await sleep(60);
  assert.equal(h.spy.calls.length, 0);
  assert.equal(adapter.sent.length, 0);
  h.executor.complete(started.request!.id, { text: "主模型正常完成" });
  assert.equal((await h.service.waitForRequest(started.request!.id, 1000))?.status, "completed");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.sent[0].text, "主模型正常完成");

  const missingKey = liveSettings();
  missingKey.customProviders[0].apiKey = "";
  const resolved = await resolveLiveReplyModel(missingKey);
  assert.equal(resolved.ok, false);
  if (!resolved.ok) assert.equal(resolved.reason, "missing_credential");
  const h2 = createHarness(t, { settings: missingKey, sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  const adapter2 = new MemoryDeliveryAdapter("telegram");
  const second = await h2.service.submit({
    scope: h2.botScope, sourceMessageId: "telegram:c-1:no-key", text: "缺少凭据"
  }, { adapter: adapter2 });
  h2.executor.emitEvidence(second.request!.id, { id: "web:nk-1", toolName: "web_search", summary: "证据：甲含运费" });
  await sleep(60);
  assert.equal(h2.spy.calls.length, 0);
  assert.equal(adapter2.sent.length, 0);
  h2.executor.complete(second.request!.id, { text: "仍然给出主模型答案" });
  assert.equal((await h2.service.waitForRequest(second.request!.id, 1000))?.status, "completed");
  assert.deepEqual(adapter2.sent.map((item) => item.text), ["仍然给出主模型答案"]);
});

test("MR-13c: default summary transport sends the selected small model a tool-free, thinking-off request with no fallback", async (t) => {
  let body: Record<string, unknown> | undefined;
  let requestedPath = "";
  const server = createServer(async (request, response) => {
    requestedPath = request.url ?? "";
    let raw = "";
    for await (const chunk of request) raw += chunk;
    body = JSON.parse(raw);
    const model = String(body?.model ?? "small");
    const chunk = (delta: unknown, finishReason: string | null) => ({
      id: "live-fixture", object: "chat.completion.chunk", created: 1, model,
      choices: [{ index: 0, delta, finish_reason: finishReason }],
      usage: finishReason ? { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } : undefined
    });
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write(`data: ${JSON.stringify(chunk({ role: "assistant", content: "阶段性核验：甲含运费。" }, null))}\n\n`);
    response.write(`data: ${JSON.stringify(chunk({}, "stop"))}\n\n`);
    response.end("data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const port = (server.address() as { port: number }).port;
  const settings = liveSettings();
  settings.customProviders[0].baseUrl = `http://127.0.0.1:${port}/v1`;
  const resolved = await resolveLiveReplyModel(settings);
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.model.id, "small");
  const text = await defaultLiveSummaryTransport({
    model: resolved.model,
    apiKey: resolved.apiKey,
    systemPrompt: "SYS_PROMPT_ONLY",
    userPrompt: "USER_DATA_ONLY",
    maxTokens: 256,
    signal: new AbortController().signal
  });
  assert.match(text, /甲含运费/);
  assert.match(requestedPath, /\/v1\/chat\/completions$/);
  assert.ok(body);
  assert.equal(body!.model, "small");
  assert.ok(!body!.tools || (Array.isArray(body!.tools) && body!.tools.length === 0));
  assert.equal(body!.tool_choice, undefined);
  assert.equal(body!.functions, undefined);
  assert.equal(body!.reasoning, undefined);
  assert.equal(body!.thinking, undefined);
  assert.ok(body!.reasoning_effort === undefined || body!.reasoning_effort === "none" || body!.reasoning_effort === "off");
  const serialized = JSON.stringify(body!.messages);
  assert.match(serialized, /SYS_PROMPT_ONLY/);
  assert.match(serialized, /USER_DATA_ONLY/);
});

test("MR-14: long tasks without disclosable information show only weak typing and never fabricate summaries", async (t) => {
  const h = createHarness(t, { sheet: { firstCheckMs: 5, minIntervalMs: 10 } });
  let typing = 0;
  const adapter = Object.assign(new MemoryDeliveryAdapter("telegram"), {
    showTyping: async () => { typing += 1; }
  });
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:opaque", text: "无披露信息的长时间任务"
  }, { adapter });
  const id = started.request!.id;
  h.executor.emitEvidence(id, { id: "shell:1", toolName: "shell_exec", summary: "rm secret" });
  h.executor.emitEvidence(id, { id: "web:error", toolName: "web_search", summary: "error", isError: true });
  h.executor.emitEvidence(id, { id: "web:blank", toolName: "web_search", summary: "" });
  await sleep(250);
  assert.equal(typing, 1);
  assert.equal(h.spy.calls.length, 0);
  assert.equal(adapter.sent.length, 0);
  assert.equal(adapter.edits.length, 0);
  assert.equal(h.store.getRequest(id)?.status, "running");
  assert.equal(h.store.getRequest(id)?.liveSummary, undefined);
  assert.equal(h.store.listEvents(superMomoScopeKey(h.botScope), 0).filter((event) => event.type === "request_summary").length, 0);
  assert.doesNotMatch(JSON.stringify(h.store.listMessagesForRequest(id)), /已完成|阶段性/);
  h.executor.complete(id, { text: "主任务最终完成" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.sent[0].text, "主任务最终完成");
  assert.equal(h.spy.calls.length, 0);
});

class LimitedDeliveryAdapter extends MemoryDeliveryAdapter {
  constructor(private readonly limit: number) { super("telegram"); }
  async editText(input: Parameters<MemoryDeliveryAdapter["editText"]>[0]) {
    if (input.text.length > this.limit) throw new Error("message_too_long");
    return super.editText(input);
  }
  async sendText(input: Parameters<MemoryDeliveryAdapter["sendText"]>[0]) {
    if (input.text.length <= this.limit) return super.sendText(input);
    const chunks: string[] = [];
    for (let index = 0; index < input.text.length; index += this.limit) {
      chunks.push(input.text.slice(index, index + this.limit));
    }
    const first = await super.sendText({
      ...input,
      text: chunks[0],
      idempotencyKey: `${input.idempotencyKey}:chunk:0`
    });
    for (let index = 1; index < chunks.length; index += 1) {
      await super.sendText({
        ...input,
        text: `（续）${chunks[index]}`,
        idempotencyKey: `${input.idempotencyKey}:chunk:${index}`
      });
    }
    return first;
  }
}

test("MR-15: overlong final answers with attachments and supplements arrive complete without staged leftovers", async (t) => {
  let steerTargetId = "";
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 10 },
    classifier: async (input) => {
      if (steerTargetId && input.text.includes("补充要求")) return { intent: "supplement", requestId: steerTargetId };
      return { intent: "independent" };
    },
    transport: () => "长报告阶段性摘要：甲含运费。"
  });
  const adapter = new LimitedDeliveryAdapter(80);
  const started = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:long-final", text: "汇总正式报告",
    attachments: [{ kind: "file", id: "att-1", name: "报价单.pdf", mediaType: "application/pdf" }]
  }, { adapter });
  const id = started.request!.id;
  steerTargetId = id;
  h.executor.emitEvidence(id, { id: "web:long-1", toolName: "web_search", summary: "长报告证据：甲含运费" });
  await until(() => adapter.visible.size === 1, 1200, "staged summary bound");
  const stagedMessageId = [...adapter.visible.keys()][0];
  assert.match(adapter.visible.get(stagedMessageId) ?? "", /阶段性摘要：/);
  const supplement = await h.service.submit({
    scope: h.botScope, sourceMessageId: "telegram:c-1:long-supplement", text: "补充要求：附上最终意见"
  }, { adapter });
  assert.equal(supplement.ok, true);
  assert.equal(supplement.request?.action, "steer");
  h.executor.hooksByRequest.get(id)?.onArtifact?.({ kind: "artifact", id: "art-2", name: "最终意见.md" });
  const longText = Array.from({ length: 12 }, (_, index) => `第${index + 1}段：核对结论、费用明细与补充说明。`).join("\n");
  h.executor.complete(id, { text: longText });
  assert.equal((await h.service.waitForRequest(id, 1500))?.status, "completed");
  // The old staged message is cleared, and the full result is delivered in labeled chunks exactly once.
  assert.doesNotMatch(adapter.visible.get(stagedMessageId) ?? "", /长报告阶段性摘要/);
  const finalSends = adapter.sent.slice(1);
  assert.ok(finalSends.length >= 2);
  assert.match(finalSends[0].text, /^正式答案：\n/);
  const reassembled = finalSends.map((item, index) => item.text.replace(index === 0 ? /^正式答案：\n/ : /^（续）/, "")).join("");
  assert.equal(reassembled, longText);
  assert.doesNotMatch(reassembled, /阶段性摘要|长报告阶段性摘要/);
  assert.equal(new Set(adapter.sent.map((item) => item.idempotencyKey)).size, adapter.sent.length);
  assert.doesNotMatch([...adapter.visible.values()].join("\n"), /长报告阶段性摘要/);
  const stored = h.store.getRequest(id)!;
  assert.equal(stored.attachments?.[0]?.id, "att-1");
  const assistant = h.store.listMessagesForRequest(id).find((message) => message.role === "assistant");
  assert.equal(assistant?.content, longText);
  assert.ok(assistant?.attachments?.some((item) => item.id === "art-2"));
  const steerRecord = h.store.getRequest(supplement.request!.id);
  assert.equal(steerRecord?.status, "completed");
});

test("App preview is transient and cannot displace the answer used by the next turn", async t => {
  const h = createHarness(t, { settings: liveSettings({ enabled: false }), progressDelayMs: 25 });
  const result = await h.service.submit({ scope: h.appScope, sourceMessageId: "transient", text: "比较两份报价" });
  const id = result.request!.id;
  await sleep(120);
  assert.equal(h.store.getRequest(id)?.timings?.firstProgressAt, undefined, "no filler preview without a concrete step");
  h.executor.emitProgress(id, "bash", "Sandbox: 比较两份报价");
  await until(() => !!h.store.getRequest(id)?.timings?.firstProgressAt, 1000, "published progress");
  const request = h.service.getHistory(h.appScope).items.find(item => item.request.id === id)!.request;
  assert.equal(request.liveSummary, "正在比较两份报价。");
  assert.equal(h.store.getRequest(id)?.liveSummary, undefined);
  assert.equal(request.timings?.firstContentAt, undefined);
  assert.equal(h.spy.calls.length, 0);
  h.executor.complete(id, { text: "甲含运费，乙另计。" });
  await h.service.waitForRequest(id, 1000);
  assert.equal(h.service.getHistory(h.appScope).items[0].request.liveSummary, undefined);
});

test("App records no useful feedback during a silent first check, then previews a short finding on evidence", async t => {
  const h = createHarness(t, { settings: liveSettings({ enabled: false }), progressDelayMs: 20 });
  const result = await h.service.submit({ scope: h.appScope, sourceMessageId: "app-silent", text: "比较两份报价" });
  const id = result.request!.id;
  await sleep(80);
  assert.ok(h.store.getRequest(id)?.timings?.noUsefulFeedbackAt);
  assert.equal(h.store.getRequest(id)?.timings?.firstProgressAt, undefined);
  assert.equal(h.store.getRequest(id)?.timings?.firstUsefulAt, undefined);
  const before = h.service.getHistory(h.appScope).items.find((item) => item.request.id === id)!.request;
  assert.equal(before.liveSummary, undefined);
  h.executor.emitEvidence(id, { id: "web:app-1", toolName: "web_search", summary: "甲含运费300元。" });
  await until(() => Boolean(h.store.getRequest(id)?.timings?.firstUsefulAt), 1000, "useful finding");
  await until(() => h.service.getHistory(h.appScope).items.find((item) => item.request.id === id)?.request.liveSummary === "查到：甲含运费300元。", 1000, "App finding preview");
  h.executor.complete(id, { text: "最终答案" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  const after = h.service.getHistory(h.appScope).items.find((item) => item.request.id === id)!.request;
  assert.equal(after.liveSummary, undefined);
});

test("Telegram stays quiet during a silent run, then updates the same message from a concrete step to the answer", async t => {
  const h = createHarness(t, { progressDelayMs: 25 });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const result = await h.service.submit({ scope: h.botScope, sourceMessageId: "telegram:c-1:32", text: "排查故障原因" }, { adapter });
  const id = result.request!.id;
  await sleep(140);
  assert.equal(adapter.sent.length, 0);
  assert.equal(h.store.getRequest(id)?.timings?.firstProgressAt, undefined);
  assert.equal(h.store.getRequest(id)?.status, "running");
  h.executor.emitProgress(id, "bash", "bash");
  await sleep(80);
  assert.equal(adapter.sent.length, 0, "vague bash steps stay silent");
  h.executor.emitProgress(id, "bash", "bash", "检查服务状态");
  await until(() => adapter.sent.length === 1, 1000, "concrete step update");
  assert.equal(adapter.sent[0].text, "阶段性摘要：\n正在检查服务状态。");
  assert.doesNotMatch(adapter.sent[0].text, /执行命令/);
  assert.equal(h.spy.calls.length, 0);
  h.executor.emitEvidence(id, { id: "web:1", toolName: "web_search", summary: "已核对服务状态。" });
  await until(() => adapter.edits.length > 0, 1000, "later evidence summary");
  h.executor.complete(id, { text: "服务已恢复。" });
  await h.service.waitForRequest(id, 1000);
  await until(() => adapter.edits.at(-1)?.text === "服务已恢复。", 1000, "terminal edit");
  assert.equal(adapter.sent.length, 1);
});

test("WeChat receives staged evidence summaries within its message cap and the full answer", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 10, generationTimeoutMs: 200, maxCalls: 6 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      const latest = payload.newEvidence.at(-1)?.text ?? "";
      return latest.includes("乙附表")
        ? "补充发现：乙附表另列运费300元。"
        : "发现：甲含运费300元，乙未列运费。";
    }
  });
  h.setBotAccess({
    enabled: true, channel: "weixin", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  });
  const scope: SuperMomoScope = {
    kind: "bot", channel: "weixin", instanceId: "bot-1", chatId: "c-1", senderId: "u-1", isGroup: false
  };
  const adapter = new MemoryDeliveryAdapter("weixin", undefined, { canEdit: false });
  const started = await h.service.submit({
    scope, source: "weixin", sourceMessageId: "weixin:c-1:42", text: "核对两份报价"
  }, { adapter });
  assert.equal(started.ok, true);
  const id = started.request!.id;
  assert.equal(adapter.canEdit, false);

  h.executor.emitEvidence(id, { id: "web:wx-1", toolName: "web_search", summary: "甲报价含运费300元，乙未列运费。" });
  await until(() => adapter.sent.length === 1, 1500, "first WeChat finding");
  assert.match(adapter.sent[0].text, /^阶段性摘要：\n/);
  assert.match(adapter.sent[0].text, /发现：甲含运费300元/);
  assert.equal(adapter.sent[0].replyToMessageId, "42");
  assert.equal(adapter.edits.length, 0);

  h.executor.emitEvidence(id, { id: "web:wx-2", toolName: "web_search", summary: "乙附表另列运费300元。" });
  await until(() => adapter.sent.length === 2, 1500, "supplemental WeChat finding");
  assert.match(adapter.sent[1].text, /^阶段性摘要：\n/);
  assert.match(adapter.sent[1].text, /补充发现：乙附表另列运费300元/);
  assert.notEqual(adapter.sent[0].idempotencyKey, adapter.sent[1].idempotencyKey);
  assert.equal(adapter.edits.length, 0);

  // The WeChat budget is the two original progress messages; extra evidence adds no spam.
  h.executor.emitEvidence(id, { id: "web:wx-3", toolName: "web_search", summary: "额外第三批证据。" });
  await sleep(80);
  assert.equal(adapter.sent.length, 2);
  assert.equal(h.spy.calls.length, 2);

  h.executor.complete(id, { text: "完整答案：甲含运费更划算。" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  await until(() => adapter.sent.length === 3, 1500, "WeChat final answer");
  assert.equal(adapter.sent[2].text, "正式答案：\n完整答案：甲含运费更划算。");
  assert.equal(adapter.sent[2].replyToMessageId, "42");
  assert.equal(adapter.edits.length, 0);
  const timings = h.store.getRequest(id)?.timings;
  assert.ok(timings?.firstUsefulAt);
  assert.ok(timings?.deliveredAt);
});

test("parallel WeChat requests keep their staged summaries and final answers on their own messages", async (t) => {
  const h = createHarness(t, {
    sheet: { firstCheckMs: 5, minIntervalMs: 10, generationTimeoutMs: 200, maxCalls: 6 },
    transport: (input) => {
      const payload = JSON.parse(input.userPrompt);
      const requestText = String(payload.currentRequest ?? "");
      const latest = payload.newEvidence.at(-1)?.text ?? "";
      if (requestText.includes("任务甲")) return latest.includes("补充") ? "阶段甲补充：甲第二项。" : "阶段甲：甲事实。";
      return latest.includes("补充") ? "阶段乙补充：乙第二项。" : "阶段乙：乙事实。";
    }
  });
  h.setBotAccess({
    enabled: true, channel: "weixin", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  });
  const scope: SuperMomoScope = {
    kind: "bot", channel: "weixin", instanceId: "bot-1", chatId: "c-1", senderId: "u-1", isGroup: false
  };
  const adapter = new MemoryDeliveryAdapter("weixin", undefined, { canEdit: false });
  const a = await h.service.submit({ scope, source: "weixin", sourceMessageId: "weixin:c-1:a42", text: "任务甲 核对报价" }, { adapter });
  const b = await h.service.submit({ scope, source: "weixin", sourceMessageId: "weixin:c-1:b43", text: "任务乙 查询会议" }, { adapter });
  assert.equal(a.ok && b.ok, true);
  const aId = a.request!.id;
  const bId = b.request!.id;
  h.executor.emitEvidence(aId, { id: "web:a-1", toolName: "web_search", summary: "甲事实已确认。" });
  h.executor.emitEvidence(bId, { id: "web:b-1", toolName: "web_search", summary: "乙事实已确认。" });
  await until(() => adapter.sent.length === 2, 1500, "two WeChat findings");
  const aSummary = adapter.sent.find((item) => item.text.includes("阶段甲"));
  const bSummary = adapter.sent.find((item) => item.text.includes("阶段乙"));
  assert.ok(aSummary && bSummary);
  assert.equal(aSummary!.replyToMessageId, "a42");
  assert.equal(bSummary!.replyToMessageId, "b43");
  assert.doesNotMatch(aSummary!.text, /阶段乙/);
  assert.doesNotMatch(bSummary!.text, /阶段甲/);

  h.executor.emitEvidence(aId, { id: "web:a-2", toolName: "web_search", summary: "甲补充事实。" });
  await until(() => adapter.sent.some((item) => item.text.includes("阶段甲补充")), 1500, "WeChat A supplemental summary");
  const aSupplement = adapter.sent.find((item) => item.text.includes("阶段甲补充"))!;
  assert.equal(aSupplement.replyToMessageId, "a42");
  assert.equal(adapter.sent.filter((item) => item.text.includes("阶段甲")).length, 2);
  assert.equal(adapter.sent.filter((item) => item.text.includes("阶段乙")).length, 1);

  h.executor.complete(bId, { text: "最终答案：会议室302。" });
  assert.equal((await h.service.waitForRequest(bId, 1000))?.status, "completed");
  await until(() => adapter.sent.some((item) => item.text === "正式答案：\n最终答案：会议室302。"), 1500, "WeChat B final");
  h.executor.complete(aId, { text: "最终答案：甲报价更优。" });
  assert.equal((await h.service.waitForRequest(aId, 1000))?.status, "completed");
  await until(() => adapter.sent.some((item) => item.text === "正式答案：\n最终答案：甲报价更优。"), 1500, "WeChat A final");
  const bFinal = adapter.sent.find((item) => item.text === "正式答案：\n最终答案：会议室302。")!;
  const aFinal = adapter.sent.find((item) => item.text === "正式答案：\n最终答案：甲报价更优。")!;
  assert.equal(aFinal.replyToMessageId, "a42");
  assert.equal(bFinal.replyToMessageId, "b43");
  assert.equal(adapter.sent.length, 5);
  assert.equal(adapter.edits.length, 0);
});

class OutboxBackedAdapter extends MemoryDeliveryAdapter {
  private outbox?: SqliteOutbox<Parameters<MemoryDeliveryAdapter["sendText"]>[0], { messageId: string }>;
  transportAttempts = 0;

  constructor() {
    super("feishu");
  }

  configureOutbox(faults: Error[]) {
    const queue = [...faults];
    this.outbox = new SqliteOutbox<Parameters<MemoryDeliveryAdapter["sendText"]>[0], { messageId: string }>({
      channel: "feishu",
      instanceId: "bot-1",
      dbFile: ":memory:",
      retryDelayMs: 10,
      maxRetryDelayMs: 40,
      classifyError: (error) => classifyFeishuOutboxError(error),
      deliver: async (payload) => {
        this.transportAttempts += 1;
        const fault = queue.shift();
        if (fault) throw fault;
        const result = await super.sendText(payload);
        return { messageId: result.messageId ?? "" };
      }
    });
  }

  override async sendText(input: Parameters<MemoryDeliveryAdapter["sendText"]>[0]): Promise<ChannelSendResult> {
    if (!this.outbox) return super.sendText(input);
    const completion = await this.outbox.enqueueWithMeta(input.chatId, input, { deliveryKey: input.idempotencyKey });
    return { messageId: completion.result.messageId, delivery: completion.meta };
  }

  closeOutbox() {
    this.outbox?.close();
  }
}

function feishuOutboxHarness(t: { after(fn: () => void): void }) {
  const h = createHarness(t, { settings: liveSettings({ enabled: false }), progressDelayMs: 500 });
  h.setBotAccess({
    enabled: true, channel: "feishu", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  });
  const scope: SuperMomoScope = {
    kind: "bot", channel: "feishu", instanceId: "bot-1", chatId: "c-1", senderId: "u-1", isGroup: false
  };
  return { h, scope };
}

test("Feishu outbox fault injection: rate limit retries with Retry-After, delivers once with segmented timing, and late progress cannot overwrite", async (t) => {
  const { h, scope } = feishuOutboxHarness(t);
  const adapter = new OutboxBackedAdapter();
  t.after(() => adapter.closeOutbox());
  const rateLimit = Object.assign(new Error("Request failed with status code 429"), {
    status: 429, retryAfterMs: 30
  });
  adapter.configureOutbox([rateLimit]);
  const started = await h.service.submit({
    scope, source: "feishu", sourceMessageId: "feishu:c-1:rl", text: "限流后的最终答案"
  }, { adapter });
  const id = started.request!.id;
  h.executor.complete(id, { text: "完整最终答案" });
  assert.equal((await h.service.waitForRequest(id, 1000))?.status, "completed");
  await until(() => Boolean(h.store.getRequest(id)?.timings?.deliveredAt), 3000, "channel confirmation");
  const timings = h.store.getRequest(id)!.timings!;
  assert.equal(adapter.transportAttempts, 2);
  assert.deepEqual(adapter.sent.map((item) => item.text), ["完整最终答案"]);
  assert.equal(adapter.edits.length, 0);
  assert.equal(h.store.listDeliveries(superMomoScopeKey(scope), { requestId: id })[0]?.status, "sent");
  assert.equal(timings.outboxAttempts, 2);
  assert.ok((timings.outboxQueuedMs ?? 0) >= 20, `Retry-After hint should drive queue wait, got ${timings.outboxQueuedMs}`);
  assert.ok((timings.outboxSendMs ?? -1) >= 0);
  assert.ok((timings.outboxTotalMs ?? -1) >= (timings.outboxQueuedMs ?? 0));
  assert.ok(timings.completedAt && timings.deliveryStartedAt && timings.deliveredAt);
  assert.ok(Date.parse(timings.deliveryStartedAt!) >= Date.parse(timings.completedAt!));
  assert.ok(Date.parse(timings.deliveredAt!) >= Date.parse(timings.deliveryStartedAt!));
  assert.ok((timings.generationToDeliveryMs ?? -1) >= 0);
  assert.ok(timings.firstUsefulAt);

  h.executor.emitProgress(id, "bash", "bash", "检查服务状态");
  await sleep(120);
  assert.deepEqual(adapter.sent.map((item) => item.text), ["完整最终答案"]);
  assert.equal(adapter.edits.length, 0);
  assert.equal(adapter.transportAttempts, 2);
});

test("Feishu outbox fault injection: retryable errors recover once; unknown results are never resent", async (t) => {
  const retry = feishuOutboxHarness(t);
  const retryAdapter = new OutboxBackedAdapter();
  t.after(() => retryAdapter.closeOutbox());
  retryAdapter.configureOutbox([new Error("503 Service Unavailable")]);
  const retryStarted = await retry.h.service.submit({
    scope: retry.scope, source: "feishu", sourceMessageId: "feishu:c-1:retry", text: "可重试错误"
  }, { adapter: retryAdapter });
  const retryId = retryStarted.request!.id;
  retry.h.executor.complete(retryId, { text: "重试后的答案" });
  assert.equal((await retry.h.service.waitForRequest(retryId, 1000))?.status, "completed");
  await until(() => Boolean(retry.h.store.getRequest(retryId)?.timings?.deliveredAt), 3000, "retry delivered");
  assert.equal(retryAdapter.transportAttempts, 2);
  assert.deepEqual(retryAdapter.sent.map((item) => item.text), ["重试后的答案"]);
  assert.equal(retry.h.store.getRequest(retryId)?.timings?.outboxAttempts, 2);
  assert.equal(retry.h.store.listDeliveries(superMomoScopeKey(retry.scope), { requestId: retryId })[0]?.status, "sent");

  const unknown = feishuOutboxHarness(t);
  const unknownAdapter = new OutboxBackedAdapter();
  t.after(() => unknownAdapter.closeOutbox());
  unknownAdapter.configureOutbox([new Error("socket hang up")]);
  const unknownStarted = await unknown.h.service.submit({
    scope: unknown.scope, source: "feishu", sourceMessageId: "feishu:c-1:unknown", text: "结果未知"
  }, { adapter: unknownAdapter });
  const unknownId = unknownStarted.request!.id;
  unknown.h.executor.complete(unknownId, { text: "可能已送达的答案" });
  assert.equal((await unknown.h.service.waitForRequest(unknownId, 1000))?.status, "completed");
  await until(() => unknown.h.store.listDeliveries(superMomoScopeKey(unknown.scope), { requestId: unknownId })[0]?.status === "unknown", 3000, "unknown delivery recorded");
  await sleep(120);
  assert.equal(unknownAdapter.transportAttempts, 1, "unknown outcome must not be resent");
  assert.equal(unknownAdapter.sent.length, 0);
  assert.equal(unknown.h.store.listDeliveries(superMomoScopeKey(unknown.scope), { requestId: unknownId })[0]?.status, "unknown");
  const unknownTimings = unknown.h.store.getRequest(unknownId)?.timings;
  assert.equal(unknownTimings?.deliveredAt, undefined);
  assert.ok(unknown.h.store.listActivities(superMomoScopeKey(unknown.scope), { requestId: unknownId }).some((item) => item.kind === "delivery_failed"));
});

test("sendFeishuText propagates transport errors only when the outbox asks, and marks partial chunk delivery uncertain", async () => {
  const rateError = Object.assign(new Error("Request failed with status code 429"), { status: 429 });
  const failingClient = { im: { message: { create: async () => { throw rateError; }, reply: async () => { throw rateError; } } } } as never;
  assert.equal(await sendFeishuText(failingClient, "oc_chat", "hello"), null);
  await assert.rejects(
    () => sendFeishuText(failingClient, "oc_chat", "hello", { propagateErrors: true }),
    (error: unknown) => error === rateError
  );
  assert.equal(classifyFeishuOutboxError(rateError), "retryable");

  let createCalls = 0;
  const partialError = Object.assign(new Error("socket hang up"), {});
  const partialClient = {
    im: {
      message: {
        create: async () => {
          createCalls += 1;
          if (createCalls === 2) throw partialError;
          return { data: { message_id: "om_first_chunk" } };
        }
      }
    }
  } as never;
  await assert.rejects(
    () => sendFeishuText(partialClient, "oc_chat", `${"甲".repeat(3000)}\n\n${"乙".repeat(3000)}`, { propagateErrors: true }),
    (error: unknown) => error === partialError
  );
  assert.equal(createCalls, 2);
  assert.equal((partialError as { uncertain?: boolean }).uncertain, true);
  assert.equal(classifyFeishuOutboxError(partialError), "unknown");
});
