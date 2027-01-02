import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperMomoStore, superMomoScopeKey, parseSuperMomoScopeKey } from "./store.js";
import { SuperMomoService, SUPER_MOMO_STREAM_FLUSH_MS, setSuperMomoServiceForTests, type SuperMomoServiceDeps } from "./service.js";
import { GET as getSuperMomo, POST as postSuperMomo } from "../../../routes/api/super-momo/+server.js";
import type { SuperMomoRouteClassifier } from "./routeClassifier.js";
import type { ModelClassifyInput } from "./router.js";
import type { SuperMomoAccess, SuperMomoScopeContext } from "./config.js";
import type { ExecutionOutcome, ExecutionRunInput, ExecutionSession, SteerResult, StopResult, SuperMomoExecutor } from "./executor.js";
import type { SuperMomoScope, SuperMomoTarget } from "$lib/shared/superMomo.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { MemoryDeliveryAdapter } from "./channelAdapter.js";
import { appRoutingProfileScopeKey } from "./routingContext.js";
import { DEFAULT_WORKSPACE_ID } from "$lib/server/workspaces/store.js";

interface PendingRun {
  input: ExecutionRunInput;
  runId: string;
  resolve: (outcome: ExecutionOutcome) => void;
  stopped: boolean;
}

class FakeExecutor implements SuperMomoExecutor {
  sessions: ExecutionSession[] = [];
  runs: ExecutionRunInput[] = [];
  runIds: string[] = [];
  steerCalls: Array<{ runId?: string; text: string; media?: ExecutionRunInput["media"] }> = [];
  stopCalls: Array<{ runId?: string }> = [];
  approvalCalls: Array<{ approvalRequestId: string; decision: string }> = [];
  pending = new Map<string, PendingRun>();
  steerAccepted = true;
  stopMode: "abort" | "fail" | "ignore" = "abort";
  approvalMode: "resume" | "stale" | "not_resumed" = "resume";
  probeResult: "running" | "completed" | "unknown" = "unknown";
  private seq = 0;

  async createOrResolveSession(input: { target: SuperMomoTarget; conversation?: ExecutionSession["conversation"]; newSession: boolean }): Promise<ExecutionSession> {
    const existing = input.conversation && !input.newSession
      ? this.sessions.find((s) => s.conversationId === (input.conversation!.conversationId ?? input.conversation!.sessionId))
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
    input.hooks.onRunStarted?.({ runId, stage: "run", conversationId: input.session.conversationId });
    input.hooks.onDelta?.("部分输出", "部分输出");
    if (input.text.includes("审批")) {
      return Promise.resolve({ status: "waiting_approval", text: "", runId, approvalRequestId: `apr-${runId}`, approvalSummary: "执行命令" });
    }
    if (input.text.includes("阻塞") || input.text.includes("side-effect")) {
      if (input.text.includes("side-effect")) {
        input.hooks.onProgress?.({ toolName: "bash", label: "已执行副作用" });
      }
      return new Promise<ExecutionOutcome>((resolve) => {
        this.pending.set(runId, { input, runId, resolve, stopped: false });
      });
    }
    return Promise.resolve({ status: "completed", text: `done:${input.text}`, runId });
  }

  async steer(input: { runId?: string; text: string; media?: ExecutionRunInput["media"] }): Promise<SteerResult> {
    this.steerCalls.push({ runId: input.runId, text: input.text, media: input.media });
    if (!this.steerAccepted) return { accepted: false };
    const pending = [...this.pending.values()].find((p) => !p.stopped);
    return { accepted: true, runId: pending?.runId ?? input.runId };
  }

  async stop(input: { runId?: string }): Promise<StopResult> {
    this.stopCalls.push({ runId: input.runId });
    if (this.stopMode === "fail") return { stopped: false, status: "unknown" };
    const pending = [...this.pending.values()].find((p) => p.runId === input.runId && !p.stopped);
    if (this.stopMode === "ignore") return { stopped: true, status: "unknown" };
    if (!pending) return { stopped: false, status: "unknown" };
    pending.stopped = true;
    pending.resolve({ status: "cancelled", text: "部分输出", runId: pending.runId, incomplete: true, error: "user_stop" });
    return { stopped: true, status: "cancelled" };
  }

  async resolveApproval(input: { approvalRequestId: string; decision: "approve" | "reject"; hooks: ExecutionRunInput["hooks"] }) {
    this.approvalCalls.push({ approvalRequestId: input.approvalRequestId, decision: input.decision });
    if (this.approvalMode === "stale") return { resolved: false, resumed: false };
    if (this.approvalMode === "not_resumed") return { resolved: true, resumed: false };
    input.hooks.onDelta?.("恢复输出", "恢复输出");
    return {
      resolved: true,
      resumed: true,
      completion: Promise.resolve({
        status: input.decision === "approve" ? "completed" : "failed",
        text: input.decision === "approve" ? "approved result" : "",
        error: input.decision === "approve" ? undefined : "approval_rejected"
      } as ExecutionOutcome)
    };
  }

  async probe(): Promise<"running" | "completed" | "unknown"> {
    return this.probeResult;
  }

  complete(runId: string, outcome: Partial<ExecutionOutcome> = {}) {
    const pending = this.pending.get(runId);
    if (!pending) throw new Error(`No pending run ${runId}`);
    this.pending.delete(runId);
    pending.resolve({ status: "completed", text: `completed:${pending.input.text}`, runId, ...outcome });
  }
}

function testSettings(): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    timezone: "UTC",
    agents: [
      { id: "default", name: "Momo", enabled: true, description: "通用助手" },
      { id: "writer", name: "Writer", enabled: true, description: "写作与内容整理" },
      { id: "buffett", name: "Buffett", enabled: true, description: "专注价值投资与港美股市场研究" },
      { id: "value-research", name: "价值投资研究员", enabled: true, description: "公司基本面与估值研究" }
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

function scripted(...steps: import("./router.js").ModelClassifyResult["intent"][]): SuperMomoRouteClassifier {
  return async input => {
    const intent = steps.shift() ?? "generic";
    const requests = input.requests ?? [];
    const active = requests.filter((request) => request.status === "running" || request.status === "queued");
    const requestId = (active.at(-1) ?? requests.at(-1))?.id;
    if (intent === "query") return { intent, requestId, queryKind: "status" };
    if (intent === "supplement" || intent === "dependent" || intent === "correct") return { intent, requestId };
    return { intent };
  };
}

function harness(
  t: { after(fn: () => void): void },
  options: { routeClassifier?: SuperMomoRouteClassifier | null } = {}
) {
  const dir = mkdtempSync(path.join(tmpdir(), "super-momo-service-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => store.close());
  const executor = new FakeExecutor();
  const settings = testSettings();
  const projects = [
    { id: "p1", name: "Alpha", instructions: "Alpha 项目" },
    { id: "p2", name: "Beta", instructions: "Beta 项目" }
  ];
  let clock = new Date("2026-06-15T04:00:00.000Z").getTime();
  let appAccess: SuperMomoAccess = {
    enabled: true, agentIds: ["default", "writer"], projectIds: ["p1", "p2"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  let botAccess: SuperMomoAccess = {
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  let customBotAccess: SuperMomoAccess | undefined;
  const resolveScopeContext = (scope: SuperMomoScope): SuperMomoScopeContext => {
    const access = scope.kind === "app"
      ? appAccess
      : (customBotAccess ?? botAccess);
    const normalized = scope.kind === "bot" ? { ...scope, timezone: access.timezone } : scope;
    const workspaceId = scope.kind === "app" ? scope.workspaceId : `bot:${scope.channel}:${scope.instanceId}`;
    return {
      scopeKey: superMomoScopeKey(normalized),
      access: scope.kind === "app" ? appAccess : access,
      workspaceId,
      settings
    };
  };
  const service = new SuperMomoService({
    store,
    executor,
    preferences: null,
    now: () => new Date(clock),
    stopWaitMs: 100,
    resolveScopeContext,
    listProjects: () => projects,
    getProject: (id) => projects.find((p) => p.id === id),
    tasks: [],
    routeClassifier: options.routeClassifier === undefined ? null : options.routeClassifier
  });
  const appScope: SuperMomoScope = { kind: "app", operatorId: "owner", workspaceId: "ws-1" };
  const botScope: SuperMomoScope = { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c-1", senderId: "u-1", isGroup: false };
  store.saveAppRoutingAgentIds(superMomoScopeKey(appScope), ["writer", "buffett", "value-research"]);
  return {
    dir, store, executor, service, appScope, botScope, settings, resolveScopeContext,
    setAppAccess: (access: Partial<SuperMomoAccess>) => { appAccess = { ...appAccess, ...access }; },
    setBotAccess: (access: SuperMomoAccess) => { botAccess = access; },
    setCustomBotAccess: (access: SuperMomoAccess | undefined) => { customBotAccess = access; },
    advance: (ms: number) => { clock += ms; }
  };
}

async function submitAndWait(service: SuperMomoService, input: Parameters<SuperMomoService["submit"]>[0], options?: Parameters<SuperMomoService["submit"]>[1]) {
  const result = await service.submit(input, options);
  if (result.ok && result.request) {
    const settled = await service.waitForRequest(result.request.id, 1000);
    return { ...result, request: settled ?? result.request };
  }
  return result;
}

test("delivery timings record channel send duration and outbox telemetry", async (t) => {
  const h = harness(t);
  const adapter = new MemoryDeliveryAdapter("telegram");
  const baseSend = adapter.sendText.bind(adapter);
  adapter.sendText = async (input) => ({
    ...(await baseSend(input)),
    delivery: { attemptCount: 3, totalMs: 95, queuedMs: 40, sendMs: 12 }
  });
  const result = await submitAndWait(h.service, {
    scope: h.botScope, sourceMessageId: "telegram:c-1:timings", text: "耗时统计"
  }, { adapter });
  assert.equal(result.request?.status, "completed");
  const timings = result.request?.timings;
  assert.equal(timings?.deliveryAttempts, 1);
  assert.equal(timings?.deliveryRetries, 0);
  assert.equal(timings?.outboxAttempts, 3);
  assert.equal(timings?.outboxQueuedMs, 40);
  assert.equal(timings?.outboxSendMs, 12);
  assert.equal(timings?.outboxTotalMs, 95);
  assert.ok((timings?.channelSendMs ?? -1) >= 0);
  assert.ok((timings?.deliveryMs ?? -1) >= 0);
  assert.ok(timings?.deliveryStartedAt);
  assert.ok(timings?.deliveredAt);
  assert.ok((timings?.generationToDeliveryMs ?? -1) >= 0);
  assert.ok(timings?.firstUsefulAt);
});

test("submit creates request, routes default agent, commits focus, and dedupes by source message", async (t) => {
  const h = harness(t);
  const first = await submitAndWait(h.service, {
    scope: h.appScope, sourceMessageId: "m-1", text: "整理今天的会议记录"
  });
  assert.equal(first.ok, true);
  assert.equal(first.request?.status, "completed");
  assert.equal(first.request?.target?.kind, "agent");
  const messages = h.store.listMessagesForRequest(first.request!.id);
  assert.ok(messages.some((m) => m.role === "assistant" && m.content.includes("done:")));
  const focus = h.store.getFocus(superMomoScopeKey(h.appScope));
  assert.equal(focus.current?.agentId, "default");
  const dup = await h.service.submit({ scope: h.appScope, sourceMessageId: "m-1", text: "整理今天的会议记录" });
  assert.equal(dup.duplicate, true);
  assert.equal(h.store.listRequests({ scopeKey: superMomoScopeKey(h.appScope) }).length, 1);
  assert.equal(h.executor.runs.length, 1);
});

test("independent tasks run in parallel with separate sessions", async (t) => {
  const h = harness(t);
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞任务一" });
  assert.equal(first.request?.status, "running");
  const second = await h.service.submit({ scope: h.appScope, text: "另外一件事 阻塞任务二" });
  assert.equal(second.ok, true);
  assert.equal(second.request?.status, "running");
  assert.equal(second.request?.action, "independent");
  assert.equal(h.executor.runs.length, 2);
  const [s1, s2] = [...h.executor.pending.values()].map((p) => p.input.session.conversationId);
  assert.notEqual(second.request?.conversationId, first.request?.conversationId);
  assert.notEqual(s1, s2);
  h.executor.complete([...h.executor.pending.keys()][0], { status: "completed", text: "done 1" });
  h.executor.complete([...h.executor.pending.keys()][0], { status: "completed", text: "done 2" });
  assert.equal((await h.service.waitForRequest(first.request!.id))?.status, "completed");
  assert.equal((await h.service.waitForRequest(second.request!.id))?.status, "completed");
});

test("same-session requests are mutually exclusive and start after the active run finishes", async (t) => {
  const h = harness(t);
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞任务一" });
  assert.equal(first.request?.status, "running");
  const convId = first.request!.conversationId!;
  const second = await h.service.submit({
    scope: h.appScope,
    text: "同一会话的第二项任务",
    explicitTarget: { kind: "agent", agentId: "default" },
    explicitConversationId: convId
  });
  assert.equal(second.ok, true);
  assert.equal(second.request?.status, "queued");
  assert.match(second.request?.waitingReason ?? "", /^waiting_for_(request|session):/);
  assert.equal(h.executor.runs.length, 1);
  const runId = [...h.executor.pending.keys()][0];
  h.executor.complete(runId, { status: "completed", text: "first done" });
  assert.equal((await h.service.waitForRequest(first.request!.id))?.status, "completed");
  const released = await h.service.waitForRequest(second.request!.id, 1000);
  assert.equal(released?.status, "completed");
  assert.equal(released?.conversationId, convId);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.runs[1].session.conversationId, convId);
});

test("supplement on queued request merges before start; running steer accepted or rejected without replay", async (t) => {
  const h = harness(t, { routeClassifier: scripted("supplement", "generic", "supplement", "supplement") });
  const scopeKey = superMomoScopeKey(h.appScope);
  const queued = h.store.createRequest({
    id: "queued-1", scopeKey, operatorId: "owner", text: "尚未开始的请求", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "default" }, status: "queued", agentId: "default", createdAt: new Date(h.store ? Date.now() : 0).toISOString()
  });
  const merged = await h.service.submit({ scope: h.appScope, text: "补充一下要包含图表" });
  assert.equal(merged.ok, true);
  assert.equal(merged.request?.action, "supplement");
  assert.equal(merged.request?.parentRequestId, queued.id);
  assert.match(h.store.getRequest(queued.id)!.text, /尚未开始的请求[\s\S]*补充一下要包含图表/);
  assert.equal(h.executor.runs.length, 0);

  const running = await h.service.submit({ scope: h.appScope, text: "阻塞任务" });
  const pendingRunId = [...h.executor.pending.keys()][0];
  h.executor.steerAccepted = true;
  const steered = await h.service.submit({ scope: h.appScope, text: "改成只看摘要" });
  assert.equal(steered.ok, true);
  assert.equal(steered.request?.action, "steer");
  assert.equal(h.executor.steerCalls.length, 1);
  assert.equal(h.executor.steerCalls[0].runId, pendingRunId);

  h.executor.steerAccepted = false;
  const rejected = await h.service.submit({ scope: h.appScope, text: "再改成只看标题" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.request?.status, "needs_verification");
  assert.equal(h.executor.runs.length, 1);
  h.executor.complete(pendingRunId, { status: "completed", text: "final" });
  assert.equal((await h.service.waitForRequest(running.request!.id))?.status, "completed");
});

test("media and attachment refs from a queued supplement merge into the merged run", async (t) => {
  const h = harness(t, { routeClassifier: scripted("generic", "generic", "supplement") });
  const image = (name: string) => ({ type: "image" as const, data: `image-${name}`, mimeType: "image/png" });
  const file = (name: string) => ({
    original: name, local: `attachments/${name}`, mediaType: "file" as const, mimeType: "text/plain", isImage: false, isAudio: false
  });
  const ref = (id: string) => ({ kind: "file" as const, id, name: id });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞原任务" });
  assert.equal(first.request?.status, "running");
  const conversationId = first.request!.conversationId!;
  const queuedMedia = { workspaceDir: "/tmp/ws", attachments: [file("a.txt")], imageContents: [image("a")] };
  const second = await h.service.submit({
    scope: h.appScope,
    text: "排队任务",
    attachments: [ref("ref-a")],
    explicitTarget: { kind: "agent", agentId: "default" },
    explicitConversationId: conversationId
  }, { media: queuedMedia });
  assert.equal(second.request?.status, "queued");
  const supplementMedia = { workspaceDir: "/tmp/ws", attachments: [file("b.txt")], imageContents: [image("b")] };
  const supplement = await h.service.submit({
    scope: h.appScope,
    text: "补充附件",
    attachments: [ref("ref-b")]
  }, { media: supplementMedia });
  assert.equal(supplement.ok, true);
  assert.equal(supplement.request?.action, "supplement");
  const merged = h.store.getRequest(second.request!.id)!;
  assert.match(merged.text, /排队任务[\s\S]*补充附件/);
  assert.deepEqual(merged.attachments?.map((item) => item.id), ["ref-a", "ref-b"]);

  const firstRunId = [...h.executor.pending.keys()][0];
  h.executor.complete(firstRunId, { status: "completed", text: "first done" });
  assert.equal((await h.service.waitForRequest(first.request!.id))?.status, "completed");
  assert.equal((await h.service.waitForRequest(second.request!.id))?.status, "completed");
  assert.equal(h.executor.runs.length, 2);
  assert.deepEqual(h.executor.runs[1].media?.imageContents.map((item) => item.data), ["image-a", "image-b"]);
  assert.deepEqual(h.executor.runs[1].media?.attachments.map((item) => item.local), ["attachments/a.txt", "attachments/b.txt"]);
  assert.deepEqual(h.executor.runs[1].attachments?.map((item) => item.id), ["ref-a", "ref-b"]);
});

test("media sent with a steer supplement is passed to the running executor", async (t) => {
  const h = harness(t, { routeClassifier: scripted("generic", "supplement") });
  const media = {
    workspaceDir: "/tmp/ws",
    attachments: [{ original: "c.txt", local: "attachments/c.txt", mediaType: "file" as const, mimeType: "text/plain", isImage: false, isAudio: false }],
    imageContents: [{ type: "image" as const, data: "image-c", mimeType: "image/png" }]
  };
  const started = await h.service.submit({ scope: h.botScope, text: "阻塞原任务" });
  assert.equal(started.request?.status, "running");
  const steered = await h.service.submit({ scope: h.botScope, text: "看图补充" }, { media });
  assert.equal(steered.ok, true);
  assert.equal(steered.request?.action, "steer");
  assert.equal(h.executor.steerCalls.length, 1);
  assert.deepEqual(h.executor.steerCalls[0].media?.imageContents.map((item) => item.data), ["image-c"]);
  assert.deepEqual(h.executor.steerCalls[0].media?.attachments.map((item) => item.local), ["attachments/c.txt"]);
  const runId = [...h.executor.pending.keys()][0];
  h.executor.complete(runId, { status: "completed", text: "final" });
  await h.service.waitForRequest(started.request!.id);
});

test("media from the original message survives clarification before the selected run starts", async (t) => {
  const h = harness(t, { routeClassifier: async () => ({ intent: "clarify" }) });
  const adapter = new MemoryDeliveryAdapter();
  const media = {
    workspaceDir: "/tmp/ws",
    attachments: [{ original: "d.txt", local: "attachments/d.txt", mediaType: "file" as const, mimeType: "text/plain", isImage: false, isAudio: false }],
    imageContents: [{ type: "image" as const, data: "image-d", mimeType: "image/png" }]
  };
  const ask = await h.service.submit({ scope: h.botScope, text: "帮我看看这个附件", sourceMessageId: "clar-media" }, { adapter, media });
  assert.equal(ask.request?.status, "needs_clarification");
  assert.ok(adapter.sent.some((item) => item.idempotencyKey.endsWith(":clarification")));
  const option = ask.clarification!.options.find((item) => item.target)!;
  const chosen = await h.service.submit({
    scope: h.botScope,
    clarificationId: ask.clarification!.id,
    clarificationOptionId: option.id,
    text: "1",
    sourceMessageId: "clar-media-choice"
  });
  assert.equal(chosen.ok, true);
  const settled = await h.service.waitForRequest(chosen.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.equal(h.executor.runs.length, 1);
  assert.deepEqual(h.executor.runs[0].media?.imageContents.map((item) => item.data), ["image-d"]);
  assert.deepEqual(h.executor.runs[0].media?.attachments.map((item) => item.local), ["attachments/d.txt"]);
});

test("stop targets the exact active runId and marks unknown when stop fails", async (t) => {
  const h = harness(t);
  const started = await h.service.submit({ scope: h.appScope, text: "阻塞任务" });
  const runId = [...h.executor.pending.keys()][0];
  const stopped = await h.service.stopRequest(h.appScope, { requestId: started.request!.id });
  assert.equal(stopped.ok, true);
  assert.deepEqual(h.executor.stopCalls.at(-1), { runId });
  const after = h.store.getRequest(started.request!.id)!;
  assert.equal(after.status, "cancelled");
  assert.ok(h.store.listMessagesForRequest(after.id).some((m) => m.role === "assistant" && m.incomplete));

  h.executor.stopMode = "fail";
  const second = await h.service.submit({ scope: h.appScope, text: "阻塞任务二" });
  const secondStop = await h.service.stopRequest(h.appScope, { requestId: second.request!.id });
  assert.equal(secondStop.ok, false);
  assert.equal(secondStop.request?.status, "needs_verification");
  assert.match(secondStop.notice ?? "", /无法确认/);
});

test("stop delivers exactly one notice and marks the work feedback outcome as aborted", async (t) => {
  const h = harness(t);
  const adapter = new MemoryDeliveryAdapter("telegram");
  const started = await h.service.submit({ scope: h.botScope, text: "阻塞任务", sourceMessageId: "stop-run" }, { adapter });
  assert.equal(started.request?.status, "running");
  const queued = await h.service.submit({
    scope: h.botScope,
    text: "排队中的任务",
    explicitTarget: { kind: "agent", agentId: "default" },
    explicitConversationId: started.request!.conversationId!
  });
  assert.equal(queued.request?.status, "queued");
  const queuedStop = await h.service.stopRequest(h.botScope, { requestId: queued.request!.id, adapter, sourceMessageId: "stop-q" });
  assert.equal(queuedStop.ok, true);
  assert.equal(queuedStop.notice, "已取消排队的任务。");
  assert.deepEqual(adapter.sent.filter((item) => item.idempotencyKey.includes("stopped")).map((item) => item.text), ["已取消排队的任务。"]);

  const sentBeforeRunningStop = adapter.sent.length;
  const runningStop = await h.service.stopRequest(h.botScope, { requestId: started.request!.id, adapter, sourceMessageId: "stop-r" });
  assert.equal(runningStop.ok, true);
  await new Promise((resolve) => setTimeout(resolve, 30));
  const runningSent = adapter.sent.slice(sentBeforeRunningStop);
  assert.equal(runningSent.filter((item) => /任务已停止|已停止|已取消排队/.test(item.text)).length, 0);
  assert.equal(runningSent.filter((item) => item.text.includes("部分输出")).length, 1);
  assert.equal(adapter.workFinished.at(-1)?.outcome, "aborted");
});

test("entry stop works on app scope and accepts whitespace explanations", async (t) => {
  let decisions = 0;
  const h = harness(t, { routeClassifier: async () => { decisions += 1; return { intent: "generic" }; } });
  const started = await h.service.submit({ scope: h.appScope, text: "阻塞任务" });
  assert.equal(started.request?.status, "running");
  const stopped = await h.service.submit({ scope: h.appScope, text: "停止当前任务 先停一下" });
  assert.equal(stopped.ok, true);
  assert.equal(decisions, 1);
  assert.equal(h.store.getRequest(started.request!.id)?.status, "cancelled");
});

test("approval flow resumes once and stale approvals never replay", async (t) => {
  const h = harness(t);
  const waiting = await h.service.submit({ scope: h.appScope, text: "需要审批的任务" });
  assert.equal(waiting.request?.status, "waiting_approval");
  const approvalRequestId = waiting.request?.approvalRequestId;
  assert.match(approvalRequestId ?? "", /^apr-/);
  const page = h.service.getHistory(h.appScope);
  assert.equal(page.items[0]?.pendingApproval?.decisionStillValid, false);

  const approved = await h.service.decideApproval(h.appScope, { requestId: waiting.request!.id, decision: "approve" });
  assert.equal(approved.ok, true);
  assert.equal(approved.request?.status, "completed");
  assert.equal(h.executor.approvalCalls.length, 1);
  assert.deepEqual(h.executor.approvalCalls[0], { approvalRequestId, decision: "approve" });
  assert.ok(h.store.listMessagesForRequest(waiting.request!.id).some((m) => m.content === "approved result"));

  const stale = await h.service.submit({ scope: h.appScope, text: "另一个需要审批的任务" });
  h.executor.approvalMode = "stale";
  const staleResult = await h.service.decideApproval(h.appScope, { requestId: stale.request!.id, decision: "approve" });
  assert.equal(staleResult.ok, false);
  assert.equal(staleResult.request?.status, "needs_verification");
  assert.equal(h.executor.runs.length, 2);
});

test("correction stops and replaces active request; side effects or unknown block auto retry", async (t) => {
  const h = harness(t, { routeClassifier: scripted("generic", "correct", "generic", "correct") });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞任务" });
  const corrected = await h.service.submit({ scope: h.appScope, text: "不对，你理解错了，重做" });
  assert.equal(corrected.ok, true);
  assert.equal(corrected.request?.action, "correct");
  assert.equal(corrected.request?.parentRequestId, first.request?.id);
  assert.equal(h.store.getRequest(first.request!.id)?.status, "cancelled");
  const settled = await h.service.waitForRequest(corrected.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.equal(h.executor.runs.length, 2);

  // Side-effect cancellation must not auto retry.
  h.executor.stopMode = "ignore";
  const side = await h.service.submit({ scope: h.appScope, text: "side-effect 阻塞任务" });
  const blocked = await h.service.submit({ scope: h.appScope, text: "不对，你理解错了，重做" });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.request?.status, "needs_verification");
  assert.equal(h.executor.runs.length, 3); // original + corrected + side-effect only
  assert.ok(side.request);
});

test("correction of queued request updates original in place", async (t) => {
  const h = harness(t, { routeClassifier: scripted("correct") });
  const scopeKey = superMomoScopeKey(h.appScope);
  const queued = h.store.createRequest({
    id: "q-correct", scopeKey, operatorId: "owner", text: "旧内容", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "default" }, status: "queued", agentId: "default", createdAt: new Date().toISOString()
  });
  const result = await h.service.submit({ scope: h.appScope, text: "不对，你理解错了，改成正确的" });
  assert.equal(result.ok, true);
  const old = h.store.getRequest(queued.id);
  assert.ok(old);
  assert.equal(h.store.listRequests({ scopeKey }).find(r => r.id !== queued.id)?.parentRequestId, queued.id);
  assert.match(old!.text, /不对/);
  const settled = await h.service.waitForRequest(queued.id, 1000);
  assert.equal(settled?.status, "completed");
});

test("clarification binds selection, cancel, expiry, and revocation", async (t) => {
  const h = harness(t);
  h.setCustomBotAccess({
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default", "writer"], projectIds: ["p1"],
    defaultAgentId: undefined, timezone: "Asia/Shanghai"
  });
  const clarify = await h.service.submit({ scope: h.botScope, text: "帮我写个总结" }, { adapter: new MemoryDeliveryAdapter() });
  assert.equal(clarify.ok, true);
  assert.equal(clarify.request?.status, "needs_clarification");
  const clar = clarify.clarification!;
  assert.ok(clar.options.length >= 2 && clar.options.length <= 3);
  assert.equal(clar.options.at(-1)?.id, "cancel");
  assert.equal(h.store.getFocus(superMomoScopeKey(h.botScope)).current, undefined);

  const chosen = await h.service.submit({ scope: h.botScope, clarificationId: clar.id, clarificationOptionId: clar.options[0].id, text: "1" });
  assert.equal(chosen.ok, true);
  const settled = await h.service.waitForRequest(chosen.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.ok(settled?.target);

  // Cancel path
  const second = await h.service.submit({ scope: h.botScope, text: "另一个需要选择的总结" });
  assert.equal(second.request?.status, "needs_clarification");
  const cancelled = await h.service.submit({ scope: h.botScope, clarificationId: second.clarification!.id, clarificationOptionId: "cancel", text: "取消" });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.request?.status, "cancelled");
  assert.equal(h.executor.runs.length, 1);

  // Expiry path: late "1" must not become a new task.
  const third = await h.service.submit({ scope: h.botScope, text: "第三个需要选择的总结" });
  assert.equal(third.request?.status, "needs_clarification");
  h.advance(20 * 60 * 1000);
  const late = await h.service.submit({ scope: h.botScope, clarificationId: third.clarification!.id, clarificationOptionId: third.clarification!.options[0].id, text: "1" });
  assert.equal(late.ok, false);
  assert.match(late.error ?? "", /clarification_expired/);
  assert.equal(h.executor.runs.length, 1);

  // Revocation after clarification invalidates selection.
  const fresh = harness(t);
  fresh.setCustomBotAccess({
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default", "writer"], projectIds: ["p1"],
    defaultAgentId: undefined, timezone: "Asia/Shanghai"
  });
  const ask = await fresh.service.submit({ scope: fresh.botScope, text: "帮我写个总结" });
  assert.equal(ask.request?.status, "needs_clarification");
  const chosenOption = ask.clarification!.options.find((o) => o.target?.kind === "agent" && o.target.agentId === "default")!;
  fresh.setCustomBotAccess({
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["writer"], projectIds: ["p1"],
    defaultAgentId: undefined, timezone: "Asia/Shanghai"
  });
  const revoked = await fresh.service.submit({ scope: fresh.botScope, clarificationId: ask.clarification!.id, clarificationOptionId: chosenOption.id, text: chosenOption.label });
  assert.equal(revoked.ok, false);
  assert.equal(revoked.error, "clarification_target_unauthorized");
  assert.equal(fresh.executor.runs.length, 0);
});

test("disabled entry rejects, group scope rejects, and pending clarification invalidates on disable", async (t) => {
  const h = harness(t);
  h.setCustomBotAccess({
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default", "writer"], projectIds: ["p1"],
    defaultAgentId: undefined, timezone: "Asia/Shanghai"
  });
  const ask = await h.service.submit({ scope: h.botScope, text: "帮我写个总结" });
  assert.equal(ask.request?.status, "needs_clarification");
  h.setCustomBotAccess({ enabled: false, channel: "telegram", instanceId: "bot-1", agentIds: [], projectIds: [], timezone: "Asia/Shanghai" });
  const state = await h.service.getState(h.botScope).catch((error) => error);
  assert.ok(state instanceof Error);
  assert.match((state as Error).message, /super_momo_disabled/);
  assert.equal(h.store.getClarification(ask.clarification!.id)?.status, "invalid");
  const rejected = await h.service.submit({ scope: h.botScope, text: "帮我写个总结" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error, "super_momo_disabled");

  const group = await h.service.submit({ scope: { ...h.botScope, isGroup: true }, text: "搜索昨天" });
  assert.equal(group.ok, false);
  assert.equal(group.error, "group_scope_cannot_use_super_momo");
});

test("crash reconciliation marks unknown unfinished runs and never replays", async (t) => {
  const h = harness(t);
  const scopeKey = superMomoScopeKey(h.appScope);
  const request = h.store.createRequest({
    id: "crash-req", scopeKey, operatorId: "owner", text: "崩溃前的任务", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "default" }, status: "running", agentId: "default",
    conversationId: "conv-x", sessionId: "conv-x", createdAt: new Date().toISOString()
  });
  h.store.createAttempt({
    id: "crash-attempt", requestId: request.id, conversationId: "conv-x", sessionId: "conv-x",
    target: { kind: "agent", agentId: "default" }, runId: "run-x", status: "running"
  });
  h.executor.probeResult = "unknown";
  await h.service.reconcile();
  const reconciled = h.store.getRequest(request.id)!;
  assert.equal(reconciled.status, "needs_verification");
  assert.match(reconciled.error ?? "", /无法确认/);
  assert.equal(h.executor.runs.length, 0);
  assert.equal(h.store.listAttempts(request.id)[0]?.status, "needs_verification");
  assert.ok(h.store.listMessagesForRequest(request.id).some((m) => m.role === "notice" && /未自动重放/.test(m.content)));
});

test("status query after restart marks running request unknown instead of assuming done", async (t) => {
  const h = harness(t, { routeClassifier: scripted("query") });
  const scopeKey = superMomoScopeKey(h.appScope);
  const request = h.store.createRequest({
    id: "stale-req", scopeKey, operatorId: "owner", text: "重启前的任务", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "default" }, status: "running", agentId: "default",
    conversationId: "conv-y", sessionId: "conv-y", createdAt: new Date().toISOString()
  });
  const attempt = h.store.createAttempt({
    id: "stale-attempt", requestId: request.id, conversationId: "conv-y", sessionId: "conv-y",
    target: { kind: "agent", agentId: "default" }, runId: "run-y", status: "running"
  });
  await h.service.reconcile();
  // Reconciled already marks it unknown; query answers unknown explicitly.
  const query = await h.service.submit({ scope: h.appScope, text: "刚才那个任务处理完了吗" });
  assert.equal(query.ok, true);
  assert.match(query.notice ?? "", /无法确认|未知|待核对/);
  assert.equal(h.store.getRequest(request.id)?.status, "needs_verification");
  assert.equal(h.executor.runs.length, 0);
  assert.ok(attempt.id);
});

test("dependent request waits only for its parent and then runs", async (t) => {
  const h = harness(t, { routeClassifier: scripted("generic", "dependent") });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞任务一" });
  const waiting = await h.service.submit({ scope: h.appScope, text: "继续刚才的任务" });
  assert.equal(waiting.ok, true);
  assert.equal(waiting.request?.status, "queued");
  assert.match(waiting.request?.waitingReason ?? "", new RegExp(`waiting_for_request:${first.request!.id}`));
  assert.equal(h.executor.runs.length, 1);
  const runId = [...h.executor.pending.keys()][0];
  h.executor.complete(runId, { status: "completed", text: "parent done" });
  assert.equal((await h.service.waitForRequest(first.request!.id, 1000))?.status, "completed");
  const released = await h.service.waitForRequest(waiting.request!.id, 1000);
  assert.equal(released?.status, "completed");
  assert.equal(h.executor.runs.length, 2);
});

test("bot receipts are idempotent deliveries to the original chat; failed delivery stays recorded", async (t) => {
  const h = harness(t, { routeClassifier: scripted("generic", "generic", "query") });
  const adapter = new MemoryDeliveryAdapter("telegram");
  const result = await h.service.submit({ scope: h.botScope, text: "私聊任务" }, { adapter });
  const settled = await h.service.waitForRequest(result.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.sent[0].kind, "answer");
  assert.equal(adapter.sent[0].chatId, "c-1");
  assert.match(adapter.sent[0].text, /done:私聊任务/);
  const scopeKey = superMomoScopeKey({ ...h.botScope, timezone: "Asia/Shanghai" });
  const deliveries = h.store.listDeliveries(scopeKey, { requestId: result.request!.id });
  assert.equal(deliveries[0].status, "sent");
  assert.ok(deliveries[0].platformMessageId);

  adapter.failNext = true;
  const failed = await h.service.submit({ scope: h.botScope, text: "第二个私聊任务" }, { adapter });
  const failedSettled = await h.service.waitForRequest(failed.request!.id, 1000);
  assert.equal(failedSettled?.status, "completed");
  const failedDeliveries = h.store.listDeliveries(scopeKey, { requestId: failed.request!.id });
  assert.equal(failedDeliveries[0].status, "failed");
  const activities = h.store.listActivities(scopeKey, { requestId: failed.request!.id });
  assert.ok(activities.some((a) => a.kind === "delivery_failed"));

  const query = await h.service.submit({ scope: h.botScope, text: "刚才那个任务完成了吗" });
  assert.equal(query.ok, true);
  assert.match(query.notice ?? "", /任务已完成/);
});

test("semantic routing dispatches an investment question to the specialized Agent", async (t) => {
  let seen: ModelClassifyInput | undefined;
  const h = harness(t, {
    routeClassifier: async (input) => {
      seen = input;
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.93 };
    }
  });
  h.setAppAccess({ agentIds: ["default", "writer", "buffett", "value-research"] });
  const result = await submitAndWait(h.service, {
    scope: h.appScope,
    text: "恒生科技昨天涨多少？"
  });
  assert.equal(result.ok, true);
  assert.equal(result.request?.status, "completed");
  assert.deepEqual(result.request?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(result.request?.agentId, "buffett");
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.runs[0].session.agentId, "buffett");
  assert.ok(seen?.agentOptions.some((agent) => agent.id === "buffett" && /价值投资/.test(agent.description ?? "")));
  // Full project instructions are never exposed to the classifier.
  assert.equal(seen?.projectOptions.find((project) => project.id === "p1")?.description, "");
  const routed = h.store.listActivities(superMomoScopeKey(h.appScope), { requestId: result.request!.id })
    .find((activity) => activity.kind === "request_routed");
  assert.equal(routed?.detail?.usedModel, true);
  assert.deepEqual(routed?.detail?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(routed?.detail?.modelCalls, 1);
  assert.equal(typeof routed?.detail?.routeMs, "number");
  assert.equal(typeof routed?.detail?.modelMs, "number");
});

test("classifier failure dispatches a standalone analysis to the default Agent", async (t) => {
  const h = harness(t, { routeClassifier: async () => { throw new Error("timeout"); } });
  const result = await submitAndWait(h.service, { scope: h.appScope, text: "帮我分析一下长鑫存储和中芯国际" });
  assert.equal(result.request?.status, "completed");
  assert.equal(result.request?.agentId, "default");
  assert.equal(h.executor.runs.length, 1);
});

test("classifier failure continues the focused Agent session instead of the stale default session", async (t) => {
  let calls = 0;
  const h = harness(t, { routeClassifier: async () => {
    calls += 1;
    if (calls === 1) return { intent: "generic", confidence: 0.9 };
    if (calls === 2) return { intent: "new_session", target: { kind: "agent", agentId: "default" }, confidence: 0.9 };
    throw new Error("model timeout");
  } });
  const scopeKey = superMomoScopeKey(h.appScope);
  const seed = await submitAndWait(h.service, { scope: h.appScope, text: "智元是哪个公司" });
  assert.equal(seed.request?.status, "completed");
  const defaultBefore = h.store.getDefaultSession(scopeKey, "agent:default")?.conversationId;
  assert.equal(defaultBefore, seed.request?.conversationId);
  const first = await submitAndWait(h.service, { scope: h.appScope, text: "我想要坐大巴从深圳到广州 在哪里可以买票" });
  assert.equal(first.request?.action, "new_session");
  assert.notEqual(first.request?.conversationId, defaultBefore);
  const followUp = await submitAndWait(h.service, { scope: h.appScope, text: "现在大巴为啥这么便宜 真的赚钱吗" });
  assert.equal(followUp.ok, true);
  assert.equal(followUp.request?.status, "completed");
  assert.equal(followUp.request?.conversationId, first.request?.conversationId);
  assert.equal(followUp.request?.sessionId, first.request?.sessionId);
  assert.equal(h.executor.sessions.length, 2);
  assert.equal(h.executor.runs.length, 3);
  assert.equal(h.store.getDefaultSession(scopeKey, "agent:default")?.conversationId, defaultBefore);
  const routed = h.store.listActivities(scopeKey, { requestId: followUp.request!.id })
    .find((activity) => activity.kind === "request_routed");
  assert.equal(routed?.detail?.reason, "routing_failed_continue_focus");
});

test("a semantic follow-up proceeds if the focused run finishes during classification", async (t) => {
  let entered!: () => void;
  let finishClassification!: () => void;
  const enteredClassifier = new Promise<void>((resolve) => { entered = resolve; });
  const classificationBarrier = new Promise<void>((resolve) => { finishClassification = resolve; });
  const h = harness(t, { routeClassifier: async (input) => {
    assert.equal(input.focusedTurns?.at(-1)?.user, "分析中芯国际（阻塞）");
    entered();
    await classificationBarrier;
    return { intent: "follow_up", confidence: 0.9 };
  } });
  const first = await h.service.submit({
    scope: h.appScope, text: "分析中芯国际（阻塞）", explicitTarget: { kind: "agent", agentId: "default" }
  });
  const pending = [...h.executor.pending.values()][0];
  const followUp = h.service.submit({ scope: h.appScope, text: "毛利率呢？" });
  await enteredClassifier;
  pending.resolve({ status: "completed", text: "分析结果", runId: pending.runId });
  assert.equal((await h.service.waitForRequest(first.request!.id, 1000))?.status, "completed");
  finishClassification();
  const followUpResult = await followUp;
  const completed = await h.service.waitForRequest(followUpResult.request!.id, 1000);
  assert.equal(completed?.status, "completed");
  assert.equal(completed?.conversationId, first.request?.conversationId);
  assert.equal(h.executor.runs.length, 2);
});

test("an unavailable named Agent cannot be silently replaced", async (t) => {
  const h = harness(t, { routeClassifier: scripted("unknown_agent") });
  const result = await h.service.submit({ scope: h.appScope, text: "让审计助手核对这份报表" });
  assert.equal(result.request?.status, "needs_clarification");
  assert.equal(h.executor.runs.length, 0);
});

test("Agent revoked during classification is never admitted", async (t) => {
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>((resolve) => { started = resolve; });
  const resume = new Promise<void>((resolve) => { release = resolve; });
  const h = harness(t, { routeClassifier: async () => {
    started();
    await resume;
    return { intent: "new_task", target: { kind: "agent", agentId: "writer" } };
  } });
  const submit = h.service.submit({ scope: h.appScope, text: "润色这段内容" });
  await entered;
  h.setAppAccess({ agentIds: ["default"] });
  release();
  await submit;
  assert.equal(h.executor.runs.length, 0);
  assert.equal(h.executor.sessions.length, 0);
});

test("status lookup cannot disclose the reply from a revoked Agent", async (t) => {
  const h = harness(t, { routeClassifier: scripted("generic", "query") });
  await submitAndWait(h.service, {
    scope: h.appScope, explicitTarget: { kind: "agent", agentId: "writer" }, text: "私有结果标记"
  });
  h.setAppAccess({ agentIds: ["default"] });
  const status = await h.service.submit({ scope: h.appScope, text: "完成了吗？" });
  assert.match(status.notice ?? "", /没有找到相关任务记录/);
  assert.doesNotMatch(status.notice ?? "", /私有结果标记/);
});

test("a date in a project data request still reaches the selected Project", async (t) => {
  const h = harness(t, { routeClassifier: async () => ({
    intent: "new_task", target: { kind: "project", projectId: "p1" }
  }) });
  const result = await submitAndWait(h.service, {
    scope: h.appScope, text: "帮我看一下昨天发的那个帖子的数据"
  });
  assert.equal(result.request?.status, "completed");
  assert.equal(h.executor.runs[0]?.session.projectId, "p1");
});

test("a removed App routing candidate cannot be named or auto-selected on subsequent requests", async (t) => {
  const h = harness(t, { routeClassifier: scripted("unknown_agent", "generic") });
  assert.deepEqual((await h.service.saveAppRouting(h.appScope, [])).confirmedAgentIds, []);
  const rejected = await h.service.submit({ scope: h.appScope, text: "让 Writer 助手润色文案" });
  assert.equal(rejected.request?.status, "needs_clarification");
  assert.equal(h.executor.runs.length, 0);
  const generic = await submitAndWait(h.service, { scope: h.appScope, text: "水的沸点是多少？" });
  assert.equal(generic.request?.agentId, "default");
});

test("a completed request can be corrected by ID while another Agent keeps running", async (t) => {
  const h = harness(t);
  const original = await submitAndWait(h.service, { scope: h.appScope, text: "整理合同摘要" });
  const originalId = original.request!.id;
  assert.equal(original.request?.status, "completed");

  const other = await h.service.submit({
    scope: h.appScope, text: "阻塞另一条写作任务",
    explicitTarget: { kind: "agent", agentId: "writer" }
  });
  assert.equal(other.request?.status, "running");

  const correction = await submitAndWait(h.service, {
    scope: h.appScope, text: "改成三段", correctionOfRequestId: originalId
  });
  assert.equal(correction.request?.status, "completed");
  assert.equal(correction.request?.parentRequestId, originalId);
  assert.equal(correction.request?.conversationId, original.request?.conversationId);
  assert.equal(h.store.getRequest(other.request!.id)?.status, "running");
  assert.deepEqual(h.executor.stopCalls, []);

  const history = h.service.getHistory(h.appScope, { limit: 1, watch: [originalId] });
  assert.equal(history.items[0]?.request.id, other.request?.id);
  const revised = history.watchedItems?.[0]?.corrections?.[0];
  assert.equal(revised?.request.id, correction.request?.id);
  assert.ok(revised?.messages.some((message) => message.role === "assistant"));

  const foreign = await h.service.submit({ scope: h.botScope, text: "改一下", correctionOfRequestId: originalId });
  assert.equal(foreign.error, "correction_request_unavailable");
  h.executor.complete([...h.executor.pending.keys()][0]);
  await h.service.waitForRequest(other.request!.id, 1000);
});

test("clarification buttons choose the named card even when option IDs repeat", async (t) => {
  const h = harness(t, { routeClassifier: async () => ({ intent: "clarify" }) });
  const first = await h.service.submit({ scope: h.appScope, text: "整理一份资料" });
  const second = await h.service.submit({ scope: h.appScope, text: "看看另一份资料" });
  assert.equal(first.clarification?.options[0]?.id, second.clarification?.options[0]?.id);
  const chosen = await h.service.submit({
    scope: h.appScope, text: "",
    clarificationId: second.clarification!.id, clarificationOptionId: second.clarification!.options[0]!.id
  });
  assert.equal(chosen.ok, true);
  assert.equal(chosen.request?.id, second.request?.id);
  assert.equal(h.store.getRequest(first.request!.id)?.status, "needs_clarification");
  await h.service.waitForRequest(chosen.request!.id, 1000);
});

test("choosing a clarified history option continues that exact conversation", async (t) => {
  const h = harness(t, { routeClassifier: scripted("generic", "generic", "ambiguous_session") });
  const first = await submitAndWait(h.service, { scope: h.appScope, text: "整理第一份周报", explicitSession: "new" });
  const second = await submitAndWait(h.service, { scope: h.appScope, text: "整理第二份周报", explicitSession: "new" });
  assert.notEqual(first.request?.conversationId, second.request?.conversationId);
  h.store.updateFocus(superMomoScopeKey(h.appScope), (focus) => ({ ...focus, current: undefined }));

  const ambiguous = await h.service.submit({ scope: h.appScope, text: "继续刚才的分析" });
  const option = ambiguous.clarification?.options.find((candidate) => candidate.sessionTitle === "整理第一份周报");
  assert.ok(option?.sessionUpdatedAt);
  assert.equal(option.session?.conversationId, first.request?.conversationId);
  const resumed = await submitAndWait(h.service, {
    scope: h.appScope, text: "",
    clarificationId: ambiguous.clarification!.id, clarificationOptionId: option.id
  });
  assert.equal(resumed.request?.conversationId, first.request?.conversationId);
  assert.equal(resumed.request?.status, "completed");
});

test("a declined target suggestion can run the same request once with the default Agent", async (t) => {
  const h = harness(t, { routeClassifier: async () => ({ intent: "clarify" }) });
  const text = "帮我整理一份技术报告";
  const first = await h.service.submit({ scope: h.appScope, text });
  assert.equal(first.request?.status, "needs_clarification");
  assert.equal(first.clarification?.options.some((item) => item.target?.kind === "project"), false);
  assert.equal(h.executor.sessions.length, 0);
  assert.equal(h.executor.runs.length, 0);
  const option = first.clarification?.options.find((item) => item.id === "continue_default");
  assert.deepEqual(option?.target, { kind: "agent", agentId: "default" });
  const selection = { scope: h.appScope, text: "", clarificationId: first.clarification!.id, clarificationOptionId: option!.id };
  const [continued, repeat] = await Promise.all([h.service.submit(selection), h.service.submit(selection)]);
  assert.equal(continued.request?.id, first.request?.id);
  assert.equal(repeat.ok, false);
  assert.equal((await h.service.waitForRequest(first.request!.id, 1000))?.status, "completed");
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.runs[0].text, text);
  assert.equal(h.executor.runs[0].session.agentId, "default");
  assert.equal(h.executor.runs[0].session.projectId, undefined);
});

test("reading a legacy card never reinterprets its text or replaces its options", async (t) => {
  const h = harness(t);
  const scopeKey = superMomoScopeKey(h.appScope);
  const target = { kind: "project", projectId: "p1" } as const;
  const text = "Agent 项目有哪些技术要点和容易掉进去的坑";
  h.store.createRequest({
    id: "legacy-user-request", scopeKey, operatorId: "owner", text,
    action: "clarify", routeKind: "clarify", status: "needs_clarification",
    waitingReason: "project_not_authorized_or_unknown", clarificationId: "legacy-card",
    createdAt: "2026-06-15T04:00:00.000Z"
  });
  h.store.createClarification({
    id: "legacy-card", scopeKey, requestId: "legacy-user-request", operatorId: "owner",
    prompt: "请选择一个项目", status: "pending", expiresAt: "2026-06-15T04:15:00.000Z",
    candidateTargets: [target], options: [
      { id: "opt_1", target, label: "项目：Alpha", action: "start" },
      { id: "cancel", label: "取消", action: "reject" }
    ]
  });
  const card = h.service.getHistory(h.appScope).items[0]?.clarification;
  assert.deepEqual(card?.options.map(({ id }) => id), ["opt_1", "cancel"]);
  assert.equal(h.executor.runs.length, 0);
});

test("streaming deltas are coalesced, persisted live, and discarded once the final result lands", async (t) => {
  const h = harness(t);
  const started = await h.service.submit({ scope: h.appScope, text: "阻塞任务" });
  const requestId = started.request!.id;
  const runId = [...h.executor.pending.keys()][0];
  const pending = h.executor.pending.get(runId)!;
  // Publish the first fragment immediately, then coalesce the rest.
  assert.equal(h.store.getRequest(requestId)?.streamingText, "部分输出");
  let fullText = "部分输出";
  for (let index = 0; index < 200; index += 1) {
    const delta = `片段${index}`;
    fullText += delta;
    pending.input.hooks.onDelta?.(fullText, delta);
  }
  await new Promise((resolve) => setTimeout(resolve, SUPER_MOMO_STREAM_FLUSH_MS + 60));
  assert.equal(h.store.getRequest(requestId)?.streamingText, fullText);
  const scopeKey = superMomoScopeKey(h.appScope);
  const deltas = h.store.listEvents(scopeKey, 0, 500).filter((event) => event.type === "request_delta");
  assert.equal(deltas.length, 2);
  assert.equal(deltas[0].payload.delta, "部分输出");
  assert.deepEqual(deltas[1].payload, { attemptId: deltas[0].payload.attemptId, fragmentSeq: 201, delta: fullText.slice(4) });

  pending.input.hooks.onReplace?.("替换后的完整文本");
  pending.input.hooks.onDelta?.("替换后的完整文本+续写", "+续写");
  await new Promise((resolve) => setTimeout(resolve, SUPER_MOMO_STREAM_FLUSH_MS + 60));
  assert.equal(h.store.getRequest(requestId)?.streamingText, "替换后的完整文本+续写");
  const replaced = h.store.listEvents(scopeKey, 0, 500).filter((event) => event.type === "request_delta");
  assert.equal(replaced.length, 3);
  assert.equal(replaced[2].payload.replace, true);
  assert.equal(replaced[2].payload.fullText, "替换后的完整文本+续写");

  h.executor.complete(runId, { text: "最终答复" });
  await h.service.waitForRequest(requestId, 1000);
  const final = h.store.getRequest(requestId)!;
  assert.equal(final.status, "completed");
  assert.equal(final.streamingText, undefined);
  pending.input.hooks.onDelta?.("完成后迟到片段", "完成后迟到片段");
  await new Promise((resolve) => setTimeout(resolve, SUPER_MOMO_STREAM_FLUSH_MS + 40));
  assert.equal(h.store.getRequest(requestId)?.streamingText, undefined);
  const assistantMessages = h.store.listMessagesForRequest(requestId).filter((message) => message.role === "assistant");
  assert.deepEqual(assistantMessages.map((message) => message.content), ["最终答复"]);
});

test("persist before classification and merge a model-linked supplement during routing", async (t) => {
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  const h = harness(t, { routeClassifier: async input => {
    calls++;
    if (calls === 1) {
      enter();
      await barrier;
    } else if (calls === 2) {
      return { intent: "supplement", requestId: input.requests?.[0]?.id };
    }
    return { intent: "generic" };
  } });
  const scope = h.appScope;
  const first = h.service.submit({ scope, text: "比较甲乙", sourceMessageId: "a" });
  await entered;
  const key = superMomoScopeKey(scope);
  const pending = h.store.getRequestBySource(key, "a");
  assert.equal(pending?.waitingReason, "routing");
  assert.equal(h.store.listMessagesForRequest(pending!.id)[0]?.content, "比较甲乙");
  await h.service.submit({ scope, text: "现金流也放进表里", sourceMessageId: "b" });
  assert.equal(h.executor.runs.length, 0);
  release();
  await first;
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.runs[0].text, "比较甲乙\n现金流也放进表里");
  assert.equal(h.store.getRequestBySource(key, "b")?.firstSendSeq, 2);
});

test("a dependency admitted during routing inherits the eventual specialist and session exactly once", async t => {
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const h = harness(t, { routeClassifier: async input => {
    const source = input.requests?.[0];
    if (source) return { intent: "dependent", requestId: source.id };
    enter();
    await barrier;
    return { intent: "new_task", target: { kind: "agent", agentId: "writer" } };
  } });
  const scope = h.appScope;
  const first = h.service.submit({ scope, text: "分析甲乙", sourceMessageId: "one" });
  await entered;
  const duplicate = await h.service.submit({ scope, text: "分析甲乙", sourceMessageId: "one" });
  assert.equal(duplicate.duplicate, true);
  assert.equal(h.service.getHistory(scope).items[0].request.waitingReason, "routing");
  const second = await h.service.submit({ scope, text: "把结论整理成表格", sourceMessageId: "two" });
  assert.equal(second.request?.waitingReason, "waiting_for_request:" + duplicate.request?.id);
  assert.equal(h.executor.sessions.length, 0);
  release();
  await first;
  const settled = await h.service.waitForRequest(second.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(settled?.agentId, "writer");
  assert.equal(settled?.conversationId, h.executor.runs[0].session.conversationId);
});

test("model-selected approval cannot authorize execution on its own", async t => {
  const h = harness(t, { routeClassifier: async input => input.requests?.length
    ? { intent: "approve", requestId: input.requests[0].id } : { intent: "generic" } });
  const first = await h.service.submit({ scope: h.appScope, text: "需要审批" });
  await h.service.waitForRequest(first.request!.id, 1000);
  const result = await h.service.submit({ scope: h.appScope, text: "同意" });
  assert.equal(result.error, "approval_confirmation_required");
  assert.equal(h.executor.approvalCalls.length, 0);
});

test("read-only history includes a still-routing request without creating a session", async t => {
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const h = harness(t, { routeClassifier: async input => {
    if (input.requests?.length) return { intent: "query", queryKind: "history" };
    enter();
    await barrier;
    return { intent: "generic" };
  } });
  const scope = h.appScope;
  const first = h.service.submit({ scope, text: "长鑫存储和中芯国际" });
  await entered;
  const history = await h.service.submit({ scope, text: "我刚才问了什么" });
  release();
  await first;
  assert.match(history.notice ?? "", /长鑫存储和中芯国际/);
  assert.doesNotMatch(history.notice ?? "", /我刚才问了什么/);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);
});

test("slow bot requests use ephemeral typing only, never a placeholder message", async t => {
  const h = harness(t);
  let typing = 0;
  const adapter = Object.assign(new MemoryDeliveryAdapter(), {
    showTyping: async () => { typing++; throw new Error("typing unavailable"); }
  });
  const input = { scope: h.botScope, sourceMessageId: "slow", text: "阻塞任务" };
  const result = await h.service.submit(input, { adapter });
  await h.service.submit(input, { adapter });
  await new Promise(resolve => setTimeout(resolve, 260));
  assert.equal(adapter.sent.length, 0);
  assert.equal(typing, 1);
  assert.equal(h.store.listDeliveries(superMomoScopeKey(h.botScope), { requestId: result.request!.id }).length, 0);
  h.executor.complete([...h.executor.pending.keys()][0], { text: "最终结果" });
  await h.service.waitForRequest(result.request!.id, 1000);
  assert.deepEqual(adapter.sent.map(item => item.text), ["最终结果"]);
});

test("change wait wakes at admission before classification, including a missed event", async t => {
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const h = harness(t, { routeClassifier: async () => { await barrier; return { intent: "generic" }; } });
  const signal = AbortSignal.timeout(1000);
  const wake = h.service.waitForChange(h.appScope, 0, signal);
  const submit = h.service.submit({ scope: h.appScope, text: "比较甲乙" });
  await wake;
  await h.service.waitForChange(h.appScope, 0, signal);
  assert.equal(signal.aborted, false);
  assert.equal((await h.service.getState(h.appScope)).requests[0].waitingReason, "routing");
  release();
  await submit;
});

test("change wait returns scoped previews and falls back to a refresh at completion", async t => {
  const h = harness(t);
  const scope = h.appScope;
  const { request } = await h.service.submit({ scope, text: "阻塞任务" });
  const { cursor } = await h.service.getState(scope);
  const controller = new AbortController();
  const next = h.service.waitForChange(scope, cursor, controller.signal);
  const [runId, pending] = [...h.executor.pending][0];
  pending.input.hooks.onDelta?.("部分输出，已核对", "，已核对");
  const guard = setTimeout(() => controller.abort(), 1000);
  t.after(() => clearTimeout(guard));
  const update = await next;
  assert.deepEqual(update?.previews, [{ id: request!.id, streamingText: "部分输出，已核对" }]);
  assert.ok(update!.cursor > cursor);
  const final = h.service.waitForChange(scope, update!.cursor, controller.signal);
  h.executor.complete(runId);
  assert.equal(await final, null);
  assert.equal(controller.signal.aborted, false);
  await h.service.waitForRequest(request!.id, 1000);
  const settled = await h.service.getState(scope);
  const cancelled = h.service.waitForChange(scope, settled.cursor, controller.signal);
  controller.abort();
  assert.equal(await cancelled, null);
});

test("focused dialogue carries three complete turns and a tentative informational continuation stays in session", async t => {
  const { classifySuperMomoRoute } = await import("./routeClassifier.js");
  const states: any[] = [];
  const h = harness(t, { routeClassifier: input => classifySuperMomoRoute(input, {
    provider: { async decide({ context, question }) {
      states.push({ ...JSON.parse(context.state), keys: Object.keys(question!.criteria) });
      return { level: states.length === 1 ? "new_A1" : "continue_S1", confidence: states.length === 5 ? 0.52 : 0.95,
        provider: "local", model: "mock" };
    } }
  }) });
  const questions = ["介绍一下这条线路", "沿途有什么景点", "第二个怎么走", "开放时间呢", "周末也一样吗"];
  const ids = [];
  for (const text of questions) {
    const result = await submitAndWait(h.service, { scope: h.botScope, text });
    ids.push(result.request?.conversationId);
    h.advance(41000);
  }
  assert.equal(new Set(ids).size, 1);
  assert.equal(h.executor.runs.length, 5);
  assert.deepEqual(states[4].targets.find((t: any) => t.isDefault).sessions[0].turns.map((v: any) => [v.user, v.assistant]),
    questions.slice(1, 4).map(q => [q, "done:" + q]));
  assert.equal(states[4].targets.find((t: any) => t.isDefault).sessions[0].secondsSinceLastReply, 41);
  assert.deepEqual(states[4].keys.filter((k: string) => k.startsWith("continue")), ["continue_S1"]);
});

test("unresolved routing with a focused conversation offers the exact session instead of unrelated agents", async t => {
  const h = harness(t, { routeClassifier: scripted("generic", "clarify") });
  const first = await submitAndWait(h.service, { scope: h.appScope, text: "比较两份计划" });
  const question = await h.service.submit({ scope: h.appScope, text: "继续刚才的讨论" });
  assert.deepEqual(question.clarification?.options.map(o => o.id), ["opt_1", "cancel"]);
  assert.equal(question.clarification?.options[0].session?.conversationId, first.request?.conversationId);
  assert.equal(h.executor.runs.length, 1);
  const resumed = await submitAndWait(h.service, { scope: h.appScope, text: "",
    clarificationId: question.clarification!.id, clarificationOptionId: "opt_1" });
  assert.equal(resumed.request?.conversationId, first.request?.conversationId);
});

test("refocusing an older conversation retains the answer outside the recent request window", async t => {
  let seen: ModelClassifyInput | undefined;
  const h = harness(t, { routeClassifier: async input => { seen = input; return { intent: "generic" }; } });
  const scopeKey = superMomoScopeKey(h.appScope);
  await submitAndWait(h.service, { scope: h.appScope, text: "旧会话的问题" });
  for (let i = 0; i < 51; i++) {
    h.store.createRequest({
      id: "other-" + i, scopeKey, operatorId: "owner", text: "无关会话", action: "start", routeKind: "agent",
      target: { kind: "agent", agentId: "default" }, conversationId: "other", status: "completed",
      createdAt: "2026-06-15T04:00:00.000Z"
    });
  }
  await submitAndWait(h.service, { scope: h.appScope, text: "再介绍一下" });
  assert.equal(seen?.focusedTurns?.at(-1)?.assistant, "done:旧会话的问题");
});

test("one routing pass receives active authorized history separately from the focused replies", async t => {
  const seen: ModelClassifyInput[] = [];
  const h = harness(t, { routeClassifier: async input => { seen.push(input); return { intent: "generic" }; } });
  const submit = (text: string) => submitAndWait(h.service, { scope: h.appScope, text });
  await submit("orchidcare notes");
  await submit("unrelated topic");
  await submit("orchidcare tips");
  assert.equal(seen.length, 3);
  assert.deepEqual(seen[2].history?.flatMap(item => item.turns.map(turn => [turn.user, turn.assistant])), [["orchidcare notes", "done:orchidcare notes"]]);
  assert.equal(seen[2].focusedTurns?.at(-1)?.user, "unrelated topic");
  assert.equal(h.executor.runs.length, 3);
  await submitAndWait(h.service, { scope: h.appScope, text: "orchidcare", explicitSession: "new" });
  assert.equal(seen[3].history, undefined);
  assert.equal(seen[3].focusedTurns, undefined);
});

test("unavailable explicit targets are not silently reassigned and never open an Agent picker", async t => {
  const h = harness(t, { routeClassifier: scripted("unavailable") });
  const result = await h.service.submit({ scope: h.appScope, text: "请指定的助手读取私有项目" });
  assert.equal(result.error, "requested_target_unavailable");
  assert.equal(result.clarification, undefined);
  assert.equal(h.executor.runs.length, 0);
});

test("routing history excludes historical content after access is revoked", async t => {
  const inputs: ModelClassifyInput[] = [];
  const h = harness(t, { routeClassifier: async value => { inputs.push(value); return { intent: "generic" }; } });
  await submitAndWait(h.service, { scope: h.appScope, text: "orchidcare confidential", explicitTarget: { kind: "agent", agentId: "writer" } });
  await submitAndWait(h.service, { scope: h.appScope, text: "a different topic", explicitSession: "new" });
  h.setAppAccess({ agentIds: ["default"] });
  await submitAndWait(h.service, { scope: h.appScope, text: "orchidcare" });
  assert.doesNotMatch(JSON.stringify(inputs.at(-1)), /confidential/);
});

test("one decision returns to yesterday's exact conversation after another Agent fills the recent window", async t => {
  const { classifySuperMomoRoute } = await import("./routeClassifier.js");
  let calls = 0;
  let last: any;
  const h = harness(t, { routeClassifier: input => classifySuperMomoRoute(input, { provider: {
    async decide({ context }) {
      calls++;
      last = JSON.parse(context.state);
      const prior = last.targets.flatMap((t: any) => t.sessions).find((item: any) => item.turns?.some((turn: any) => turn.assistant === "done:想找一个安静的海岛"));
      return { level: prior ? "continue_" + prior.id : "new_A1", confidence: 0.96 };
    }
  } }) });
  const scope = h.appScope;
  const first = await submitAndWait(h.service, { scope, text: "想找一个安静的海岛" });
  await submitAndWait(h.service, { scope, text: "另一件独立的事", explicitSession: "new" });
  h.advance(86400000);
  for (let i = 0; i < 55; i++) {
    h.store.createRequest({
      id: "finance-" + i, scopeKey: superMomoScopeKey(scope), operatorId: "owner", text: "恒生科技投资讨论 " + i,
      target: { kind: "agent", agentId: "writer" }, conversationId: "finance", status: "completed",
      action: "start", routeKind: "agent", createdAt: "2026-06-16T03:59:00.000Z"
    });
  }
  h.store.commitFocus(superMomoScopeKey(scope), { kind: "agent", agentId: "writer", conversationId: "finance" });
  const before = calls;
  const result = await submitAndWait(h.service, { scope, text: "昨天推荐的那个地方怎么过去？" });
  assert.equal(calls - before, 1);
  assert.equal(result.request?.conversationId, first.request?.conversationId);
  assert.equal(result.request?.agentId, "default");
  assert.equal(last.targets.find((t: any) => t.sessions.some((s: any) => s.current)).isDefault, undefined);
  assert.equal(last.targets.find((t: any) => t.isDefault).sessions.length, 2);
  assert.equal(last.targets.filter((t: any) => !t.isDefault).flatMap((t: any) => t.sessions).length, 1);
});

test("a project can resume its non-default session after switching projects, using local activity dates", async t => {
  const { classifySuperMomoRoute } = await import("./routeClassifier.js");
  const postSessionText = "帮我整理昨天发布的恒生科技帖子数据";
  const states: any[] = [];
  const h = harness(t, { routeClassifier: input => classifySuperMomoRoute(input, { provider: {
    async decide({ context }) {
      const state = JSON.parse(context.state);
      states.push(state);
      const match = state.targets.flatMap((t: any) => t.sessions).find((entry: any) => entry.turns.some((turn: any) => turn.user === postSessionText));
      return { level: match ? "continue_" + match.id : "new_A1", confidence: 0.96 };
    }
  } }) });
  const scope = h.appScope;
  const alpha = { kind: "project" as const, projectId: "p1" };
  const beta = { kind: "project" as const, projectId: "p2" };
  const base = await submitAndWait(h.service, { scope, text: "整理运营周报", explicitTarget: alpha });
  const notes = await submitAndWait(h.service, { scope, text: postSessionText, explicitTarget: alpha, explicitSession: "new" });
  assert.notEqual(notes.request?.conversationId, base.request?.conversationId);
  h.advance(86400000);
  await submitAndWait(h.service, { scope, text: "制定季度计划", explicitTarget: beta, explicitSession: "new" });
  const resumed = await submitAndWait(h.service, { scope, text: "昨天发的恒生科技帖收藏量是多少？" });
  assert.equal(resumed.request?.projectId, "p1");
  assert.equal(resumed.request?.conversationId, notes.request?.conversationId);
  assert.equal(h.executor.sessions.length, 3);
  const last = states.at(-1);
  assert.match(last.localTime, /^2026-06-16T12:00:00\+08:00$/);
  assert.deepEqual(last.targets.flatMap((t: any) => t.sessions).filter((s: any) => !s.current).map((s: any) => s.lastActiveAt), Array(2).fill("2026-06-15T12:00:00+08:00"));
  h.advance(8 * 86400000);
  await submitAndWait(h.service, { scope, text: "新的话题" });
  assert.equal(states.at(-1).targets.flatMap((t: any) => t.sessions).length, 0);
});

test("routing nests local turn times under the right target and session, with a single decision per message", async t => {
  const { classifySuperMomoRoute } = await import("./routeClassifier.js");
  const states: any[] = [];
  const h = harness(t, { routeClassifier: input => classifySuperMomoRoute(input, { provider: {
    async decide({ context }) {
      const state = JSON.parse(context.state);
      states.push(state);
      const current = state.targets?.flatMap((owner: any) => owner.sessions).find((s: any) => s.current);
      const level = current ? "continue_" + current.id : "new_A1";
      return { level, confidence: 0.94 };
    }
  } }) });
  const scope = h.appScope;
  const first = await submitAndWait(h.service, { scope, text: "计划周末出行" });
  h.advance(3600000);
  const second = await submitAndWait(h.service, { scope, text: "只考虑高铁" });
  h.advance(3600000);
  await submitAndWait(h.service, { scope, text: "还需要带什么？" });
  assert.equal(states.length, 3);
  assert.equal(Array.isArray(states[2].targets), true);
  const owner = states[2].targets.find((item: any) => item.isDefault);
  assert.equal(owner.sessions.length, 1);
  assert.equal(first.request?.conversationId, second.request?.conversationId);
  assert.deepEqual(owner.sessions[0].turns.map((turn: any) => turn.time),
    ["2026-06-15T12:00:00+08:00", "2026-06-15T13:00:00+08:00"]);
  assert.equal(owner.sessions[0].turns[1].assistant, "done:只考虑高铁");
  assert.ok(!JSON.stringify(states).includes(first.request!.conversationId!));
});

test("one decision links a running task to its session and merges a constraint without duplicate continuations", async t => {
  const { classifySuperMomoRoute } = await import("./routeClassifier.js");
  const calls: any[] = [];
  const h = harness(t, { routeClassifier: input => classifySuperMomoRoute(input, { provider: {
    async decide({ context, question }) {
      const state = JSON.parse(context.state);
      assert.ok(question);
      calls.push({ state, keys: Object.keys(question.criteria) });
      return { level: state.activeTasks ? "merge_" + state.activeTasks[0].id : "new_A1", confidence: 0.96 };
    }
  } }) });
  const scope = h.appScope;
  const first = await h.service.submit({ scope, text: "阻塞任务" });
  const runId = [...h.executor.pending.keys()][0];
  const merged = await h.service.submit({ scope, text: "再加上成本明细" });
  h.executor.complete(runId, { status: "completed", text: "已完成" });
  await h.service.waitForRequest(first.request!.id, 1000);
  assert.equal(merged.request?.action, "steer");
  assert.equal(h.executor.steerCalls[0].runId, runId);
  assert.equal(calls.length, 2);
  const { state, keys } = calls[1];
  const task = state.activeTasks[0];
  const session = state.targets.find((owner: any) => owner.id === task.owner).sessions[0];
  assert.equal(task.session, session.id);
  assert.deepEqual(keys.filter((key: string) => key.startsWith("continue_")), ["continue_" + session.id]);
});

test("a model can open two independent sessions in one project then resume the first in one decision", async t => {
  const { classifySuperMomoRoute } = await import("./routeClassifier.js");
  let calls = 0;
  const h = harness(t, { routeClassifier: input => classifySuperMomoRoute(input, { provider: {
    async decide({ context }) {
      const project = JSON.parse(context.state).targets.find((target: any) => target.id === "P1");
      const original = project.sessions.find((s: any) => s.turns.some((turn: any) => turn.user === "整理访谈"));
      return { level: ++calls <= 2 ? "new_P1" : "continue_" + original.id, confidence: 0.98 };
    }
  } }) });
  const scope = h.appScope;
  const first = await submitAndWait(h.service, { scope, text: "整理访谈" });
  const second = await submitAndWait(h.service, { scope, text: "设计封面" });
  const third = await submitAndWait(h.service, { scope, text: "按受访者分组" });
  assert.equal(calls, 3);
  assert.equal(first.request?.projectId, "p1");
  assert.equal(second.request?.projectId, first.request?.projectId);
  assert.notEqual(second.request?.conversationId, first.request?.conversationId);
  assert.equal(third.request?.conversationId, first.request?.conversationId);
  assert.equal(h.executor.sessions.length, 2);
});

test("desktop API defaults to the app scope and only returns a bot scope when scopeKey is selected", async (t) => {
  const h = harness(t);
  const app = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "app-1", text: "桌面请求" });
  h.advance(1000);
  const bot = await submitAndWait(h.service, { scope: h.botScope, sourceMessageId: "bot-1", text: "飞书请求" });
  assert.equal(app.request?.status, "completed");
  assert.equal(bot.request?.status, "completed");
  setSuperMomoServiceForTests(h.service);
  t.after(() => setSuperMomoServiceForTests(undefined));

  const call = async (params: string) => {
    const url = new URL(`http://localhost/api/super-momo?workspaceId=ws-1&${params}`);
    return (await getSuperMomo({ url, request: new Request(url) } as any)).json();
  };
  const state = await call("view=state");
  assert.equal(state.ok, true);
  assert.deepEqual(state.state.requests.map((item: any) => item.id), [app.request!.id]);
  const history = await call("view=history");
  assert.deepEqual(history.items.map((group: any) => group.request.id), [app.request!.id]);
  const scopedHistory = await call(`view=history&scopeKey=${encodeURIComponent(bot.request!.scopeKey)}`);
  assert.deepEqual(scopedHistory.items.map((group: any) => group.request.id), [bot.request!.id]);
  const scopedState = await call(`view=state&scopeKey=${encodeURIComponent(bot.request!.scopeKey)}`);
  assert.deepEqual(scopedState.state.requests.map((item: any) => item.id), [bot.request!.id]);
});

test("desktop API stages multipart uploads and hands app-scope media to the executor", async (t) => {
  const h = harness(t);
  setSuperMomoServiceForTests(h.service);
  t.after(() => setSuperMomoServiceForTests(undefined));
  const url = new URL("http://localhost/api/super-momo?workspaceId=ws-1");
  const form = new FormData();
  form.set("payload", JSON.stringify({ action: "submit", sourceMessageId: "desktop-upload-1", text: "看看附件" }));
  form.append("files", new File([new Uint8Array([137, 80, 78, 71])], "screen.png", { type: "image/png" }));
  form.append("files", new File(["hello"], "notes.txt", { type: "text/plain" }));
  const response = await postSuperMomo({ url, request: new Request(url, { method: "POST", body: form }) } as any);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.deepEqual(result.request.attachments.map((item: any) => item.name), ["screen.png", "notes.txt"]);
  assert.equal(result.request.attachments[0].mediaType, "image/png");
  assert.equal(h.executor.runs.length, 1);
  const media = h.executor.runs[0].media;
  assert.ok(media);
  assert.equal(media.attachments.length, 2);
  assert.equal(media.imageContents.length, 1);
  assert.match(media.attachments[0].local, /^attachments\//);
  const stagingDir = media.cleanupDirs?.[0];
  assert.ok(stagingDir);
  assert.equal(existsSync(stagingDir), false, "completed requests remove their staged upload directory");
});

test("desktop reads stay on the app scope and only show a bot scope when selected", async (t) => {
  const h = harness(t);
  const app = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "app-1", text: "桌面请求" });
  h.advance(1000);
  const bot = await submitAndWait(h.service, { scope: h.botScope, sourceMessageId: "bot-1", text: "飞书请求" });
  assert.equal(app.request?.status, "completed");
  assert.equal(bot.request?.status, "completed");

  assert.deepEqual(h.service.getHistory(h.appScope).items.map((group) => group.request.id), [app.request!.id]);
  assert.deepEqual(h.service.getHistory(h.botScope).items.map((group) => group.request.id), [bot.request!.id]);

  const state = await h.service.getState(h.appScope);
  assert.deepEqual(state.requests.map((request) => request.id), [app.request!.id]);
  assert.ok(state.requests.every((request) => request.scopeKey === superMomoScopeKey(h.appScope)));
  assert.equal(state.cursor, h.store.getFocus(superMomoScopeKey(h.appScope)).lastCommittedSeq);

  const scopedState = await h.service.getState(h.appScope, { scopeKey: bot.request!.scopeKey });
  assert.deepEqual(scopedState.requests.map((request) => request.id), [bot.request!.id]);
  assert.equal(scopedState.cursor, h.store.getFocus(bot.request!.scopeKey).lastCommittedSeq);

  const controller = new AbortController();
  const botCursor = scopedState.cursor;
  const wake = h.service.waitForChange(h.appScope, botCursor, controller.signal, { scopeKey: bot.request!.scopeKey });
  const next = await submitAndWait(h.service, { scope: h.botScope, sourceMessageId: "bot-2", text: "另一个飞书请求" });
  assert.equal(next.ok, true);
  await wake;
  const events = h.service.listEvents(h.appScope, botCursor, { scopeKey: bot.request!.scopeKey });
  assert.ok(events.some((event) => event.scopeKey === bot.request!.scopeKey));
  assert.ok(events.every((event) => event.scopeKey === bot.request!.scopeKey));
  assert.ok(h.service.listEvents(h.appScope, 0).every((event) => event.scopeKey === superMomoScopeKey(h.appScope)));
  controller.abort();
});

test("SuperMomo conversations aggregate one row per bot scope and scoped reads filter to one conversation", async (t) => {
  const h = harness(t);
  h.setBotAccess({
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default", "writer"],
    projectIds: ["p1"], defaultAgentId: "default", timezone: "Asia/Shanghai"
  });
  const first = await submitAndWait(h.service, { scope: h.botScope, sourceMessageId: "bot-a", text: "第一轮问题" });
  h.advance(1000);
  const second = await submitAndWait(h.service, {
    scope: h.botScope,
    sourceMessageId: "bot-b",
    text: "第二轮问题",
    explicitTarget: { kind: "agent", agentId: "writer" }
  });
  h.advance(1000);
  const app = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "app-a", text: "桌面问题" });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(app.ok, true);
  assert.notEqual(second.request?.conversationId, first.request?.conversationId);

  const conversations = h.service.listConversations(h.appScope);
  assert.equal(conversations.length, 2);
  const bot = conversations.find((item) => item.kind === "bot")!;
  assert.equal(bot.scopeKey, superMomoScopeKey(h.botScope));
  assert.equal(bot.source, "telegram");
  assert.equal(bot.instanceName, "Bot");
  assert.equal(bot.requestCount, 2);
  assert.equal(bot.title, "第二轮问题");
  assert.match(bot.preview ?? "", /done:第二轮问题/);
  assert.equal(bot.active, false);
  const desktop = conversations.find((item) => item.kind === "app")!;
  assert.equal(desktop.source, "desktop");
  assert.equal(desktop.requestCount, 1);
  assert.equal(desktop.title, "桌面问题");
  assert.equal(conversations[0].scopeKey, desktop.scopeKey);

  const scopedHistory = h.service.getHistory(h.appScope, { scopeKey: bot.scopeKey });
  assert.deepEqual(scopedHistory.items.map((group) => group.request.id), [second.request!.id, first.request!.id]);
  const scopedState = await h.service.getState(h.appScope, { scopeKey: bot.scopeKey });
  assert.deepEqual(scopedState.requests.map((request) => request.id), [second.request!.id, first.request!.id]);
  assert.ok(scopedState.activeSessions.every((session) => session.scopeKey === bot.scopeKey));
  const scopedEvents = h.service.listEvents(h.appScope, 0, { scopeKey: bot.scopeKey });
  assert.ok(scopedEvents.length > 0);
  assert.ok(scopedEvents.every((event) => event.scopeKey === bot.scopeKey));
  assert.throws(
    () => h.service.getHistory(h.appScope, { scopeKey: "bot:missing:x:y::" }),
    /unknown_super_momo_scope/
  );
  await assert.rejects(
    () => h.service.getState(h.appScope, { scopeKey: "bot:missing:x:y::" }),
    /unknown_super_momo_scope/
  );
});

test("desktop can stop and decide a channel bot request through its persisted scope key", async (t) => {
  const h = harness(t);
  const running = await h.service.submit({ scope: h.botScope, text: "阻塞任务" });
  assert.equal(running.request?.status, "running");
  const stopScope = { ...parseSuperMomoScopeKey(running.request!.scopeKey)!, operatorId: running.request!.operatorId } as SuperMomoScope;
  const stopped = await h.service.stopRequest(stopScope, { requestId: running.request!.id });
  assert.equal(stopped.ok, true);
  assert.equal(stopped.request?.status, "cancelled");

  h.advance(1000);
  const approval = await h.service.submit({ scope: h.botScope, text: "需要审批的操作" });
  assert.equal(approval.request?.status, "waiting_approval");
  const approvalScope = { ...parseSuperMomoScopeKey(approval.request!.scopeKey)!, operatorId: approval.request!.operatorId } as SuperMomoScope;
  const decided = await h.service.decideApproval(approvalScope, { requestId: approval.request!.id, decision: "approve" });
  assert.equal(decided.ok, true);
  assert.equal(decided.request?.status, "completed");
  assert.equal(h.executor.approvalCalls.at(-1)?.decision, "approve");
});

test("low-confidence new session choice falls back to the currently focused conversation", async t => {
  const { classifySuperMomoRoute } = await import("./routeClassifier.js");
  let calls = 0;
  const h = harness(t, { routeClassifier: input => classifySuperMomoRoute(input, { provider: {
    async decide() {
      calls += 1;
      return { level: calls === 1 ? "new_A1" : calls === 2 ? "new_A1" : "continue_S1", confidence: calls === 2 ? 0.46 : 0.95 };
    }
  } }) });
  const first = await submitAndWait(h.service, { scope: h.botScope, text: "rwkv 模型有什么优势 值得尝试吗" });
  h.advance(41000);
  const second = await submitAndWait(h.service, { scope: h.botScope, text: "那算了 我不试用了" });
  assert.equal(calls, 2);
  assert.equal(second.request?.conversationId, first.request?.conversationId);
  assert.equal(second.request?.action, "start");
  const routed = h.store.listActivities(superMomoScopeKey(h.botScope), { requestId: second.request!.id })
    .find(activity => activity.kind === "request_routed");
  assert.equal(routed?.detail?.reason, "routing_failed_continue_focus");
});

test("channel entries route with the desktop-generated Agent and Project profiles of the default workspace", async (t) => {
  const h = harness(t);
  h.setBotAccess({ ...h.resolveScopeContext(h.botScope).access, agentIds: ["default", "writer"], projectIds: ["p1"] });
  const profile = (name: string) => ({
    name, description: `${name} 职责`, useWhen: `${name} 适用`, avoidWhen: `${name} 避用`,
    updatedAt: "2026-06-15T04:00:00.000Z"
  });
  // Desktop profiles live on the default workspace; the desk-test app scope uses ws-1.
  h.store.saveAppAgentRoutingProfile(appRoutingProfileScopeKey(DEFAULT_WORKSPACE_ID), "writer", profile("写作助手"));
  h.store.saveProjectRoutingProfile(DEFAULT_WORKSPACE_ID, "p1", profile("运营项目档案"));
  h.store.saveAppAgentRoutingProfile(superMomoScopeKey(h.appScope), "writer", profile("工作区写作助手"));
  h.store.saveProjectRoutingProfile("ws-1", "p1", profile("工作区运营档案"));

  const botConfig = h.service.getConfig(h.botScope);
  assert.equal(botConfig.agents.find((agent) => agent.id === "writer")?.routingProfile?.useWhen, "写作助手 适用");
  assert.equal(botConfig.agents.find((agent) => agent.id === "writer")?.description, "写作助手 职责");
  assert.equal(botConfig.projects.find((project) => project.id === "p1")?.routingProfile?.useWhen, "运营项目档案 适用");

  const appConfig = h.service.getConfig(h.appScope);
  assert.equal(appConfig.agents.find((agent) => agent.id === "writer")?.routingProfile?.useWhen, "工作区写作助手 适用");
  assert.equal(appConfig.projects.find((project) => project.id === "p1")?.routingProfile?.useWhen, "工作区运营档案 适用");
});
