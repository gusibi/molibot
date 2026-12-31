import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperMomoStore, superMomoScopeKey } from "./store.js";
import { SuperMomoService, SUPER_MOMO_STREAM_FLUSH_MS, type SuperMomoServiceDeps } from "./service.js";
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

test("a semantic follow-up proceeds if the focused run finishes during classification", async (t) => {
  let entered!: () => void;
  let finishClassification!: () => void;
  const enteredClassifier = new Promise<void>((resolve) => { entered = resolve; });
  const classificationBarrier = new Promise<void>((resolve) => { finishClassification = resolve; });
  const h = harness(t, { routeClassifier: async (input) => {
    assert.equal(input.focusRequestText, "分析中芯国际（阻塞）");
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
  const text = "帮我整理一份技术选型建议";
  const first = await h.service.submit({ scope: h.appScope, text });
  const option = first.clarification?.options.find((item) => item.id === "continue_default");
  assert.deepEqual(option?.target, { kind: "agent", agentId: "default" });
  const selection = { scope: h.appScope, text: "", clarificationId: first.clarification!.id, clarificationOptionId: option!.id };
  const [continued, repeat] = await Promise.all([h.service.submit(selection), h.service.submit(selection)]);
  assert.equal(continued.request?.id, first.request?.id);
  assert.equal(repeat.ok, false);
  await h.service.waitForRequest(first.request!.id, 1000);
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
  // Deltas emitted synchronously during startup stay buffered until the coalescing window flushes.
  assert.equal(h.store.getRequest(requestId)?.streamingText, "");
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
  assert.equal(deltas.length, 1);
  assert.deepEqual(deltas[0].payload, { attemptId: deltas[0].payload.attemptId, fragmentSeq: 201, delta: fullText });

  pending.input.hooks.onReplace?.("替换后的完整文本");
  pending.input.hooks.onDelta?.("替换后的完整文本+续写", "+续写");
  await new Promise((resolve) => setTimeout(resolve, SUPER_MOMO_STREAM_FLUSH_MS + 60));
  assert.equal(h.store.getRequest(requestId)?.streamingText, "替换后的完整文本+续写");
  const replaced = h.store.listEvents(scopeKey, 0, 500).filter((event) => event.type === "request_delta");
  assert.equal(replaced.length, 2);
  assert.equal(replaced[1].payload.replace, true);
  assert.equal(replaced[1].payload.fullText, "替换后的完整文本+续写");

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
