import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperMomoStore, superMomoScopeKey } from "./store.js";
import { SuperMomoService, type SuperMomoServiceDeps } from "./service.js";
import type { SuperMomoRouteClassifier } from "./routeClassifier.js";
import type { ModelClassifyInput } from "./router.js";
import type { SuperMomoAccess, SuperMomoScopeContext } from "./config.js";
import type { ExecutionOutcome, ExecutionRunInput, ExecutionSession, SteerResult, StopResult, SuperMomoExecutor } from "./executor.js";
import type { SuperMomoScope, SuperMomoTarget } from "$lib/shared/superMomo.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { MemoryDeliveryAdapter } from "./channelAdapter.js";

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
  steerCalls: Array<{ runId?: string; text: string }> = [];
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
        input.hooks.onProgress?.("已执行副作用");
      }
      return new Promise<ExecutionOutcome>((resolve) => {
        this.pending.set(runId, { input, runId, resolve, stopped: false });
      });
    }
    return Promise.resolve({ status: "completed", text: `done:${input.text}`, runId });
  }

  async steer(input: { runId?: string; text: string }): Promise<SteerResult> {
    this.steerCalls.push({ runId: input.runId, text: input.text });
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
  return {
    dir, store, executor, service, appScope, botScope,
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
  const h = harness(t);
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
  const h = harness(t);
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
  const h = harness(t);
  const scopeKey = superMomoScopeKey(h.appScope);
  const queued = h.store.createRequest({
    id: "q-correct", scopeKey, operatorId: "owner", text: "旧内容", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "default" }, status: "queued", agentId: "default", createdAt: new Date().toISOString()
  });
  const result = await h.service.submit({ scope: h.appScope, text: "不对，你理解错了，改成正确的" });
  assert.equal(result.ok, true);
  const old = h.store.getRequest(queued.id);
  assert.ok(old);
  assert.equal(h.store.listRequests({ scopeKey }).length, 1);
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

  const chosen = await h.service.submit({ scope: h.botScope, text: "1" });
  assert.equal(chosen.ok, true);
  const settled = await h.service.waitForRequest(chosen.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.ok(settled?.target);

  // Cancel path
  const second = await h.service.submit({ scope: h.botScope, text: "另一个需要选择的总结" });
  assert.equal(second.request?.status, "needs_clarification");
  const cancelled = await h.service.submit({ scope: h.botScope, text: "取消" });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.request?.status, "cancelled");
  assert.equal(h.executor.runs.length, 1);

  // Expiry path: late "1" must not become a new task.
  const third = await h.service.submit({ scope: h.botScope, text: "第三个需要选择的总结" });
  assert.equal(third.request?.status, "needs_clarification");
  h.advance(20 * 60 * 1000);
  const late = await h.service.submit({ scope: h.botScope, text: "1" });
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
  const revoked = await fresh.service.submit({ scope: fresh.botScope, text: chosenOption.label });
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
  const h = harness(t);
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
  const h = harness(t);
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
  const h = harness(t);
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
    text: "你帮我看一下,今天的恒生科技还有希望吗?"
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
});

test("semantic classifier failure degrades to the default Agent without failing the request", async (t) => {
  const h = harness(t, {
    routeClassifier: async () => {
      throw new Error("route model timed out");
    }
  });
  h.setAppAccess({ agentIds: ["default", "buffett"] });
  const result = await submitAndWait(h.service, {
    scope: h.appScope,
    text: "你帮我看一下,今天的恒生科技还有希望吗?"
  });
  assert.equal(result.ok, true);
  assert.equal(result.request?.status, "completed");
  assert.deepEqual(result.request?.target, { kind: "agent", agentId: "default" });
  assert.equal(h.executor.runs[0].session.agentId, "default");
});
