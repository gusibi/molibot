import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperMomoStore, superMomoScopeKey } from "./store.js";
import { SuperMomoService } from "./service.js";
import { searchSuperMomo } from "./search.js";
import { classifySuperMomoRoute, type SuperMomoRouteClassifier } from "./routeClassifier.js";
import type { ModelClassifyInput, ModelClassifyResult } from "./router.js";
import type { SuperMomoAccess, SuperMomoScopeContext } from "./config.js";
import type { ExecutionOutcome, ExecutionRunInput, ExecutionSession, SteerResult, StopResult, SuperMomoExecutor } from "./executor.js";
import type { PreferenceStoreLike } from "./memory.js";
import type { SuperMomoRequest, SuperMomoScope, SuperMomoTarget } from "$lib/shared/superMomo.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";

interface PendingRun {
  input: ExecutionRunInput;
  runId: string;
  resolve: (outcome: ExecutionOutcome) => void;
  stopped: boolean;
}

class FakeExecutor implements SuperMomoExecutor {
  sessions: ExecutionSession[] = [];
  runs: ExecutionRunInput[] = [];
  pending = new Map<string, PendingRun>();
  steerCalls: Array<{ runId?: string; text: string }> = [];
  stopCalls: Array<{ runId?: string }> = [];
  approvalCalls: Array<{ approvalRequestId: string; decision: string }> = [];
  steerMode: "accept" | "reject" | "throw" = "accept";
  stopMode: "abort" | "fail" | "ignore" = "abort";
  approvalMode: "resume" | "stale" | "not_resumed" = "resume";
  probeResult: "running" | "completed" | "unknown" = "unknown";
  private seq = 0;

  async createOrResolveSession(input: {
    target: SuperMomoTarget;
    conversation?: ExecutionSession["conversation"];
    newSession: boolean;
  }): Promise<ExecutionSession> {
    const wanted = input.conversation?.conversationId ?? input.conversation?.sessionId;
    const existing = input.conversation && !input.newSession && wanted
      ? this.sessions.find((session) => session.conversationId === wanted || session.conversation.sessionId === wanted)
      : undefined;
    if (existing) return { ...existing, created: false };
    const id = `conv-${++this.seq}`;
    const session: ExecutionSession = {
      conversation: input.target.kind === "project"
        ? { kind: "project", projectId: input.target.projectId, conversationId: id, sessionId: id }
        : { kind: "agent", agentId: input.target.agentId, sessionId: id, conversationId: id },
      conversationId: id,
      agentId: input.target.kind === "agent" ? input.target.agentId : undefined,
      projectId: input.target.kind === "project" ? input.target.projectId : undefined,
      externalUserId: "test-external",
      runnerChatId: `runner-${id}`,
      created: true
    };
    this.sessions.push(session);
    return session;
  }

  run(input: ExecutionRunInput): Promise<ExecutionOutcome> {
    this.runs.push(input);
    const runId = `run-${++this.seq}`;
    input.hooks.onRunStarted?.({ runId, stage: "run", conversationId: input.session.conversationId });
    if (input.text.includes("审批")) {
      return Promise.resolve({
        status: "waiting_approval", text: "", runId,
        approvalRequestId: `apr-${runId}`, approvalSummary: "执行命令"
      });
    }
    if (input.text.includes("阻塞")) {
      return new Promise<ExecutionOutcome>((resolve) => {
        this.pending.set(runId, { input, runId, resolve, stopped: false });
      });
    }
    const delta = `片段:${input.text}`;
    input.hooks.onDelta?.(delta, delta);
    return Promise.resolve({ status: "completed", text: `回答:${input.text}`, runId });
  }

  async steer(input: { runId?: string; text: string }): Promise<SteerResult> {
    this.steerCalls.push({ runId: input.runId, text: input.text });
    if (this.steerMode === "throw") throw new Error("steer transport unknown");
    if (this.steerMode === "reject") return { accepted: false };
    const pending = [...this.pending.values()].find((item) => !item.stopped);
    return { accepted: true, runId: pending?.runId ?? input.runId };
  }

  async stop(input: { runId?: string }): Promise<StopResult> {
    this.stopCalls.push({ runId: input.runId });
    if (this.stopMode === "fail") return { stopped: false, status: "unknown" };
    const pending = [...this.pending.values()].find((item) => item.runId === input.runId && !item.stopped);
    if (this.stopMode === "ignore") return { stopped: true, status: "unknown" };
    if (!pending) return { stopped: false, status: "unknown" };
    pending.stopped = true;
    pending.resolve({
      status: "cancelled", text: "部分输出", runId: pending.runId, incomplete: true, error: "user_stop"
    });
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

  complete(runId: string, outcome: Partial<ExecutionOutcome> = {}, emitDelta = true) {
    const pending = this.pending.get(runId);
    if (!pending) throw new Error(`No pending run ${runId}`);
    this.pending.delete(runId);
    if (emitDelta) {
      pending.input.hooks.onDelta?.(`部分:${pending.input.text}`, `部分:${pending.input.text}`);
    }
    pending.resolve({ status: "completed", text: `完成:${pending.input.text}`, runId, ...outcome });
  }

  pendingRunIds(): string[] {
    return [...this.pending.keys()];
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

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function harness(
  t: { after(fn: () => void): void },
  options: { routeClassifier?: SuperMomoRouteClassifier | null; preferences?: PreferenceStoreLike | null } = {}
) {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-routing-acceptance-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => store.close());
  const executor = new FakeExecutor();
  const settings = testSettings();
  const projects = [
    { id: "p1", name: "Alpha", instructions: "Alpha 项目" },
    { id: "p2", name: "Beta", instructions: "Beta 项目" }
  ];
  const clock = new Date("2026-06-15T04:00:00.000Z").getTime();
  let appAccess: SuperMomoAccess = {
    enabled: true, agentIds: ["default", "writer", "buffett", "value-research"], projectIds: ["p1", "p2"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  const botAccess: SuperMomoAccess = {
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  const resolveScopeContext = (scope: SuperMomoScope): SuperMomoScopeContext => {
    const access = scope.kind === "app" ? appAccess : botAccess;
    const normalized = scope.kind === "bot" ? { ...scope, timezone: access.timezone } : scope;
    const workspaceId = scope.kind === "app" ? scope.workspaceId : `bot:${scope.channel}:${scope.instanceId}`;
    return {
      scopeKey: superMomoScopeKey(normalized),
      access,
      workspaceId,
      settings
    };
  };
  const preferences = options.preferences === undefined ? null : options.preferences;
  const service = new SuperMomoService({
    store,
    executor,
    preferences,
    now: () => new Date(clock),
    stopWaitMs: 50,
    resolveScopeContext,
    listProjects: () => projects,
    getProject: (id) => projects.find((project) => project.id === id),
    tasks: [],
    routeClassifier: options.routeClassifier ?? null
  });
  const appScope: SuperMomoScope = { kind: "app", operatorId: "owner", workspaceId: "ws-1" };
  const botScope: SuperMomoScope = { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c-1", senderId: "u-1", isGroup: false };
  store.saveAppRoutingAgentIds(superMomoScopeKey(appScope), ["writer", "buffett", "value-research"]);
  return {
    store, executor, service, appScope, botScope, settings, resolveScopeContext,
    setAppAccess: (access: Partial<SuperMomoAccess>) => { appAccess = { ...appAccess, ...access }; }
  };
}

function byText(handler: (input: ModelClassifyInput) => ModelClassifyResult | null | Promise<ModelClassifyResult | null>): SuperMomoRouteClassifier {
  return async (input) => handler(input);
}

async function submitAndWait(service: SuperMomoService, input: Parameters<SuperMomoService["submit"]>[0]) {
  const result = await service.submit(input);
  if (result.ok && result.request) {
    const settled = await service.waitForRequest(result.request.id, 1000);
    return { ...result, request: settled ?? result.request };
  }
  return result;
}

function timingsOf(store: SuperMomoStore, requestId: string) {
  return store.getRequest(requestId)?.timings;
}

test("01 no history: two investment Agents match and A is best -> A, 1 new session, no card, one run", async (t) => {
  const h = harness(t, {
    routeClassifier: async (input) => {
      assert.ok(input.agentOptions.some((agent) => agent.id === "buffett"));
      assert.ok(input.agentOptions.some((agent) => agent.id === "value-research"));
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.93 };
    }
  });
  const result = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "m-01", text: "恒生科技今天还有希望吗？" });
  assert.equal(result.ok, true);
  assert.equal(result.request?.status, "completed");
  assert.deepEqual(result.request?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.service.getHistory(h.appScope).items.some((item) => item.clarification), false);
  assert.equal((await h.service.getState(h.appScope)).clarifications.length, 0);
  assert.equal(timingsOf(h.store, result.request!.id)?.sessionCreated, true);
  assert.ok(timingsOf(h.store, result.request!.id)?.receivedAt);
  assert.ok(timingsOf(h.store, result.request!.id)?.routedAt);
  assert.ok(timingsOf(h.store, result.request!.id)?.startedAt);
  assert.ok(timingsOf(h.store, result.request!.id)?.firstContentAt);
  assert.ok(timingsOf(h.store, result.request!.id)?.completedAt);
});

test("02 supplement during routing merges in send order, invalidates old decision, runs once with one new session", async (t) => {
  const analysis = "帮我分析一下长鑫存储和中芯国际";
  const supplement = "补充一下，还要看现金流。";
  const entered = deferred();
  const resumeFirst = deferred();
  let firstRouteCall = 0;
  let classifierCalls = 0;
  let firstId = "";
  let secondClassifierSawRoutingSource = false;
  const h = harness(t, {
    routeClassifier: async (input) => {
      classifierCalls += 1;
      if (input.text.startsWith(analysis)) {
        firstRouteCall += 1;
        if (firstRouteCall === 1) {
          entered.resolve();
          await resumeFirst.promise;
          return { intent: "new_task", target: { kind: "agent", agentId: "value-research" }, confidence: 0.9 };
        }
        return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      }
      assert.equal(input.text, supplement);
      if (input.requests?.some((request) => request.id === firstId && request.waitingReason === "routing")) {
        secondClassifierSawRoutingSource = true;
      }
      return { intent: "supplement", requestId: firstId };
    }
  });
  const scopeKey = superMomoScopeKey(h.appScope);
  const firstSubmit = h.service.submit({ scope: h.appScope, sourceMessageId: "m-02-a", text: analysis });
  await entered.promise;
  firstId = h.store.getRequestBySource(scopeKey, "m-02-a")!.id;
  const second = await h.service.submit({ scope: h.appScope, sourceMessageId: "m-02-b", text: supplement });
  assert.equal(second.request?.action, "supplement");
  assert.equal(second.request?.parentRequestId, firstId);
  assert.equal(h.executor.runs.length, 0);
  assert.equal(h.executor.sessions.length, 0);
  resumeFirst.resolve();
  await firstSubmit;
  const settled = await h.service.waitForRequest(firstId, 1000);
  assert.equal(settled?.status, "completed");
  assert.deepEqual(settled?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(secondClassifierSawRoutingSource, true);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.runs[0].text, `${analysis}\n${supplement}`);
  const scopeMessages = h.store.listMessagesInRange([scopeKey], {});
  const rawUserTexts = scopeMessages.filter((message) => message.role === "user").map((message) => message.content);
  assert.deepEqual(rawUserTexts, [analysis, supplement]);
  assert.ok(classifierCalls >= 3);
});

test("investment history lookup keeps the research focus and starts no session or execution", async (t) => {
  const previousAnalysis = "分析一下 白酒 ETF ，今年整体趋势";
  const analysis = "帮我分析一下长鑫存储和中芯国际";
  const history = "我刚还分析过哪个基金或者股票";
  const followUp = "毛利率差距呢？";
  const h = harness(t, {
    routeClassifier: (input) => classifySuperMomoRoute(input, {
      provider: {
        async decide({ context }) {
          const state = JSON.parse(context.state) as {
            request: string;
            currentSession?: string;
            targets: Array<{ id: string; name: string; sessions: Array<{ id: string; turns: Array<{ user: string }> }> }>;
          };
          if (state.request === history) return { level: "recall", confidence: 0.95 };
          const researcher = state.targets.find((target) => target.name === "Buffett")!;
          if (state.request === analysis || state.request === previousAnalysis) {
            return { level: "new_" + researcher.id, confidence: 0.95 };
          }
          assert.equal(state.request, followUp);
          const focused = researcher.sessions.find((session) => session.id === state.currentSession);
          assert.deepEqual(focused?.turns.map((turn) => turn.user), [analysis]);
          return { level: "continue_" + focused!.id, confidence: 0.95 };
        }
      }
    })
  });
  const scope = h.appScope;
  const scopeKey = superMomoScopeKey(scope);
  const previous = await submitAndWait(h.service, { scope, text: previousAnalysis });
  const original = await submitAndWait(h.service, { scope, text: analysis });
  const conversationId = original.request?.conversationId;
  const previousConversationId = previous.request?.conversationId;
  assert.ok(previousConversationId);
  assert.ok(conversationId);
  assert.notEqual(previousConversationId, conversationId);
  assert.equal(original.request?.agentId, "buffett");
  const focusBeforeQuery = h.store.getFocus(scopeKey);
  assert.equal(focusBeforeQuery.current?.conversationId, conversationId);
  assert.equal(h.executor.sessions.length, 2);
  assert.equal(h.executor.runs.length, 2);

  const result = await h.service.submit({ scope, text: history });
  assert.equal(result.ok, true);
  assert.equal(result.request?.action, "query");
  assert.equal(result.request?.status, "completed");
  assert.equal(result.request?.conversationId, undefined);
  assert.deepEqual(h.store.listAttempts(result.request!.id), []);
  assert.match(result.notice ?? "", /长鑫存储和中芯国际/);
  assert.match(result.notice ?? "", /白酒 ETF/);
  assert.doesNotMatch(result.notice ?? "", /我刚还分析过哪个基金或者股票/);
  assert.equal(h.executor.sessions.length, 2);
  assert.equal(h.executor.runs.length, 2);
  const focusAfterQuery = h.store.getFocus(scopeKey);
  assert.deepEqual(focusAfterQuery.current, focusBeforeQuery.current);
  assert.deepEqual(focusAfterQuery.recentSessions, focusBeforeQuery.recentSessions);
  assert.equal(focusAfterQuery.lastFocusRequestSeq, focusBeforeQuery.lastFocusRequestSeq);

  const resumed = await submitAndWait(h.service, { scope, text: followUp });
  assert.equal(resumed.request?.status, "completed");
  assert.equal(resumed.request?.agentId, "buffett");
  assert.equal(resumed.request?.conversationId, conversationId);
  assert.equal(h.executor.sessions.length, 2);
  assert.deepEqual(h.executor.runs.map(({ text, session }) => [text, session.conversationId]), [
    [previousAnalysis, previousConversationId],
    [analysis, conversationId],
    [followUp, conversationId]
  ]);
});

test("late supplement rechecks the original run and only follows up after successful completion", async (t) => {
  for (const status of ["completed", "failed", "cancelled"] as const) {
    await t.test(status, async (t) => {
      const entered = deferred();
      const resume = deferred();
      const analysis = "整理销售报告（阻塞）";
      const supplement = "再加上按地区拆分的数字";
      let parentId = "";
      const h = harness(t, {
        routeClassifier: async (input) => {
          if (input.text === analysis) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" } };
          assert.equal(input.text, supplement);
          assert.equal(input.requests?.find((request) => request.id === parentId)?.status, "running");
          entered.resolve();
          await resume.promise;
          return { intent: "supplement", requestId: parentId, confidence: 0.95 };
        }
      });
      const scope = h.appScope;
      const parent = await h.service.submit({ scope, text: analysis });
      parentId = parent.request!.id;
      const pending = h.service.submit({ scope, text: supplement });
      await entered.promise;
      h.executor.complete(h.executor.pendingRunIds()[0], { status, text: status === "completed" ? "报告已完成" : "" });
      assert.equal((await h.service.waitForRequest(parentId, 1000))?.status, status);
      resume.resolve();
      const result = await pending;
      const request = await h.service.waitForRequest(result.request!.id, 1000);
      assert.equal(h.executor.sessions.length, 1);
      assert.equal(h.executor.steerCalls.length, 0);
      if (status === "completed") {
        assert.equal(request?.status, "completed");
        assert.equal(request?.conversationId, parent.request?.conversationId);
        assert.deepEqual(h.executor.runs.map((run) => run.text), [analysis, supplement]);
      } else {
        assert.equal(request?.status, "needs_verification");
        assert.equal(request?.waitingReason, "dependency_" + status);
        assert.deepEqual(h.executor.runs.map((run) => run.text), [analysis]);
        assert.deepEqual(h.store.listAttempts(request!.id), []);
      }
    });
  }
});

test("03 bound queued request merges a supplement before start and includes it when execution begins", async (t) => {
  let firstId = "";
  let followId = "";
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("再补一个趋势")) return { intent: "dependent", requestId: firstId };
      if (input.text.includes("再加图表")) return { intent: "supplement", requestId: followId };
      return { intent: "generic" };
    })
  });
  const blocker = await h.service.submit({ scope: h.appScope, text: "阻塞 主任务" });
  assert.equal(blocker.request?.status, "running");
  firstId = blocker.request!.id;
  const sessionId = blocker.request!.conversationId;
  assert.equal(h.executor.sessions.length, 1);

  const follow = await h.service.submit({ scope: h.appScope, text: "再补一个趋势" });
  assert.equal(follow.request?.status, "queued");
  assert.equal(follow.request?.conversationId, sessionId);
  assert.match(follow.request?.waitingReason ?? "", new RegExp(`waiting_for_request:${firstId}`));
  followId = follow.request!.id;

  const supplement = await h.service.submit({ scope: h.appScope, text: "再加图表要求" });
  assert.equal(supplement.request?.action, "supplement");
  assert.equal(supplement.request?.parentRequestId, followId);
  assert.match(h.store.getRequest(followId)!.text, /再补一个趋势[\s\S]*再加图表要求/);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);

  const runId = h.executor.pendingRunIds()[0];
  h.executor.complete(runId, { excerpt: undefined } as Partial<ExecutionOutcome>);
  const settledFollow = await h.service.waitForRequest(followId, 1000);
  assert.equal(settledFollow?.status, "completed");
  assert.equal(settledFollow?.conversationId, sessionId);
  assert.equal(settledFollow?.timings?.sessionCreated, false);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 2);
  assert.match(h.executor.runs[1].text, /再补一个趋势[\s\S]*再加图表要求/);
});

test("04 running supplement accepted by steer is inserted once in the same session", async (t) => {
  let firstId = "";
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("改成只看摘要")) return { intent: "supplement", requestId: firstId };
      return { intent: "generic" };
    })
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 主分析" });
  firstId = first.request!.id;
  const runId = h.executor.pendingRunIds()[0];
  const sessionId = first.request!.conversationId;

  const steered = await h.service.submit({ scope: h.appScope, text: "改成只看摘要" });
  assert.equal(steered.ok, true);
  assert.equal(steered.request?.action, "steer");
  assert.equal(steered.request?.status, "completed");
  assert.equal(steered.request?.waitingReason, "steered_accepted_consumption_unknown");
  assert.equal(h.executor.steerCalls.length, 1);
  assert.equal(h.executor.steerCalls[0].runId, runId);
  assert.equal(h.executor.steerCalls[0].text, "改成只看摘要");
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.store.getRequest(firstId)?.conversationId, sessionId);
  h.executor.complete(runId);
  assert.equal((await h.service.waitForRequest(firstId, 1000))?.status, "completed");
});

test("05 rejected or unknown steer keeps original session, reports clearly, never replays", async (t) => {
  let firstId = "";
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("只看")) return { intent: "supplement", requestId: firstId };
      return { intent: "generic" };
    })
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 主分析" });
  firstId = first.request!.id;
  const sessionId = first.request!.conversationId;
  const runId = h.executor.pendingRunIds()[0];

  h.executor.steerMode = "reject";
  const rejected = await h.service.submit({ scope: h.appScope, text: "改成只看摘要" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.request?.status, "needs_verification");
  assert.equal(rejected.request?.waitingReason, "steer_not_accepted");
  assert.match(rejected.notice ?? "", /未自动重放|未生效/);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.sessions.length, 1);

  h.executor.steerMode = "throw";
  const unknown = await h.service.submit({ scope: h.appScope, text: "再改成只看标题" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.request?.status, "needs_verification");
  assert.match(unknown.notice ?? "", /未自动重放|未生效/);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.store.getRequest(firstId)?.status, "running");
  assert.equal(h.store.getRequest(firstId)?.conversationId, sessionId);
  h.executor.complete(runId);
  assert.equal((await h.service.waitForRequest(firstId, 1000))?.status, "completed");
});

test("06 dependent request admitted while source is routing binds parent first and inherits A and S once", async (t) => {
  const entered = deferred();
  const resume = deferred();
  let firstId = "";
  const h = harness(t, {
    routeClassifier: async (input) => {
      if (input.text.includes("分析甲乙")) {
        entered.resolve();
        await resume.promise;
        return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      }
      if (input.text.includes("把结论整理成表格")) return { intent: "dependent", requestId: firstId };
      return { intent: "generic" };
    }
  });
  const scopeKey = superMomoScopeKey(h.appScope);
  const firstSubmit = h.service.submit({ scope: h.appScope, sourceMessageId: "m-06-a", text: "分析甲乙" });
  await entered.promise;
  firstId = h.store.getRequestBySource(scopeKey, "m-06-a")!.id;
  const second = await h.service.submit({ scope: h.appScope, sourceMessageId: "m-06-b", text: "把结论整理成表格" });
  assert.equal(second.request?.status, "queued");
  assert.equal(second.request?.waitingReason, `waiting_for_request:${firstId}`);
  assert.equal(h.executor.sessions.length, 0);
  assert.equal(h.executor.runs.length, 0);
  resume.resolve();
  await firstSubmit;
  const firstSettled = await h.service.waitForRequest(firstId, 1000);
  const secondSettled = await h.service.waitForRequest(second.request!.id, 1000);
  assert.equal(firstSettled?.status, "completed");
  assert.equal(secondSettled?.status, "completed");
  assert.deepEqual(secondSettled?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(secondSettled?.conversationId, firstSettled?.conversationId);
  assert.equal(secondSettled?.timings?.sessionCreated, false);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.runs[0].session.conversationId, h.executor.runs[1].session.conversationId);
});

test("07 running A, follow-up depends on its result -> waits on exact parent, reuses S and A, no default fallback", async (t) => {
  let firstId = "";
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("毛利率怎么样")) return { intent: "dependent", requestId: firstId };
      return { intent: "generic" };
    })
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 研究甲公司" });
  firstId = first.request!.id;
  const sessionId = first.request!.conversationId;
  const runId = h.executor.pendingRunIds()[0];

  const dependent = await h.service.submit({ scope: h.appScope, text: "它的毛利率怎么样" });
  assert.equal(dependent.request?.status, "queued");
  assert.equal(dependent.request?.waitingReason, `waiting_for_request:${firstId}`);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.sessions.length, 1);

  h.executor.complete(runId);
  const settled = await h.service.waitForRequest(dependent.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.deepEqual(settled?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(settled?.conversationId, sessionId);
  assert.equal(h.executor.runs.length, 2);
  assert.deepEqual(h.executor.runs.map((run) => run.target), [
    { kind: "agent", agentId: "buffett" },
    { kind: "agent", agentId: "buffett" }
  ]);
  assert.equal(h.executor.sessions.length, 1);
});

test("08 parent completes during second classification -> wake-up is not lost and no duplicate run happens", async (t) => {
  const entered = deferred();
  const resume = deferred();
  let firstId = "";
  const h = harness(t, {
    routeClassifier: async (input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      entered.resolve();
      await resume.promise;
      return { intent: "dependent", requestId: firstId };
    }
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 研究甲公司" });
  firstId = first.request!.id;
  const sessionId = first.request!.conversationId;
  const runId = h.executor.pendingRunIds()[0];
  const followPromise = h.service.submit({ scope: h.appScope, text: "基于结果再算一下" });
  await entered.promise;
  h.executor.complete(runId);
  assert.equal((await h.service.waitForRequest(firstId, 1000))?.status, "completed");
  resume.resolve();
  const follow = await followPromise;
  const settled = await h.service.waitForRequest(follow.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.equal(settled?.conversationId, sessionId);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.store.listAttempts(settled!.id).length, 1);
});

test("09 subject query while routing reads the in-flight raw text, excludes query itself, creates no session", async (t) => {
  const entered = deferred();
  const resume = deferred();
  let firstId = "";
  let queryText = "";
  const h = harness(t, {
    routeClassifier: async (input) => {
      if (input.text.includes("我刚才问的")) return { intent: "query", queryKind: "subject", requestId: firstId };
      entered.resolve();
      await resume.promise;
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
    }
  });
  const scopeKey = superMomoScopeKey(h.appScope);
  const firstSubmit = h.service.submit({ scope: h.appScope, sourceMessageId: "m-09-a", text: "长鑫存储和中芯国际哪只更值得看" });
  await entered.promise;
  firstId = h.store.getRequestBySource(scopeKey, "m-09-a")!.id;
  queryText = "我刚才问的股票是什么";
  const query = await h.service.submit({ scope: h.appScope, text: queryText });
  assert.equal(query.ok, true);
  assert.match(query.notice ?? "", /长鑫存储和中芯国际/);
  assert.doesNotMatch(query.notice ?? "", /我刚才问的股票是什么/);
  assert.equal(h.executor.sessions.length, 0);
  assert.equal(h.executor.runs.length, 0);
  resume.resolve();
  await firstSubmit;
  assert.equal((await h.service.waitForRequest(firstId, 1000))?.status, "completed");
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);
});

test("10 completion query returns only completed evidence and excludes unfinished, failed, and the query itself", async (t) => {
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("已经分析完")) return { intent: "query", queryKind: "completion" };
      if (input.text.includes("分析基金")) return { intent: "new_task", target: { kind: "agent", agentId: "value-research" }, confidence: 0.9 };
      if (input.text.includes("分析贵州茅台")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      return { intent: "generic" };
    })
  });
  await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "m-10-done", text: "分析贵州茅台股票" });
  const running = await h.service.submit({ scope: h.appScope, sourceMessageId: "m-10-running", text: "阻塞 分析基金" });
  assert.equal(running.request?.status, "running");
  const scopeKey = superMomoScopeKey(h.appScope);
  const failed = h.store.createRequest({
    id: "failed-analysis", scopeKey, operatorId: "owner", text: "失败分析记录", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "buffett" }, status: "failed", error: "boom",
    conversationId: "conv-failed", sessionId: "conv-failed", createdAt: "2026-06-15T03:00:00.000Z"
  });
  h.store.appendMessage({
    id: "failed-analysis-msg", scopeKey, requestId: failed.id, role: "assistant", content: "失败内容",
    retention: "standard", createdAt: "2026-06-15T03:00:00.000Z"
  });
  const sessionsBefore = h.executor.sessions.length;
  const runsBefore = h.executor.runs.length;
  const query = await h.service.submit({ scope: h.appScope, sourceMessageId: "m-10-query", text: "已经分析完的股票或基金有哪些？" });
  assert.equal(query.ok, true);
  assert.equal(query.request?.action, "query");
  assert.equal(query.request?.status, "completed");
  assert.match(query.notice ?? "", /贵州茅台/);
  assert.doesNotMatch(query.notice ?? "", /分析基金/);
  assert.doesNotMatch(query.notice ?? "", /失败分析记录/);
  assert.doesNotMatch(query.notice ?? "", /已经分析完的股票或基金有哪些/);
  assert.equal(h.executor.sessions.length, sessionsBefore);
  assert.equal(h.executor.runs.length, runsBefore);
});

test("11 unrelated writing task while A is busy runs on B in a new parallel session without touching S", async (t) => {
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("公众号")) return { intent: "new_task", target: { kind: "agent", agentId: "writer" }, confidence: 0.9 };
      return { intent: "generic" };
    })
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 研究甲公司" });
  const sessionS = first.request!.conversationId;
  const runId = h.executor.pendingRunIds()[0];
  const second = await h.service.submit({ scope: h.appScope, text: "写一篇无关的公众号文章" });
  assert.equal(second.request?.status, "completed");
  assert.deepEqual(second.request?.target, { kind: "agent", agentId: "writer" });
  assert.notEqual(second.request?.conversationId, sessionS);
  assert.equal(h.executor.sessions.length, 2);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.store.getRequest(first.request!.id)?.status, "running");
  assert.equal(h.store.getRequest(first.request!.id)?.conversationId, sessionS);
  h.executor.complete(runId);
  assert.equal((await h.service.waitForRequest(first.request!.id, 1000))?.status, "completed");
});

test("12 same-domain explicit independent report gets a new session and does not steer or overwrite original", async (t) => {
  let firstId = "";
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("独立报告")) return { intent: "independent", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      return { intent: "generic" };
    })
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 原报告" });
  firstId = first.request!.id;
  const sessionS = first.request!.conversationId;
  const runId = h.executor.pendingRunIds()[0];
  const independent = await h.service.submit({ scope: h.appScope, text: "同领域再另做一份独立报告" });
  assert.equal(independent.request?.status, "completed");
  assert.deepEqual(independent.request?.target, { kind: "agent", agentId: "buffett" });
  assert.notEqual(independent.request?.conversationId, sessionS);
  assert.equal(independent.request?.timings?.sessionCreated, true);
  assert.equal(h.executor.sessions.length, 2);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.steerCalls.length, 0);
  assert.equal(h.store.getRequest(firstId)?.status, "running");
  assert.equal(h.store.getRequest(firstId)?.text, "阻塞 原报告");
  h.executor.complete(runId);
  assert.equal((await h.service.waitForRequest(firstId, 1000))?.status, "completed");
});

test("13 two running sessions, explicit reference to earlier S resolves to S's Agent and session, not newest focus", async (t) => {
  let firstId = "";
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("较早任务")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("较新任务")) return { intent: "new_task", target: { kind: "agent", agentId: "writer" }, confidence: 0.9 };
      if (input.text.includes("继续较早")) return { intent: "dependent", requestId: firstId };
      return { intent: "generic" };
    })
  });
  const earlier = await h.service.submit({ scope: h.appScope, text: "阻塞 较早任务" });
  firstId = earlier.request!.id;
  const sessionS = earlier.request!.conversationId;
  const runEarlier = h.executor.pendingRunIds()[0];
  const newer = await h.service.submit({ scope: h.appScope, text: "阻塞 较新任务" });
  const sessionT = newer.request!.conversationId;
  assert.notEqual(sessionS, sessionT);
  const runNewer = h.executor.pendingRunIds().find((id) => id !== runEarlier)!;
  assert.ok(runNewer);
  assert.equal(h.store.getFocus(superMomoScopeKey(h.appScope)).current?.agentId, "writer");

  const follow = await h.service.submit({ scope: h.appScope, text: "继续较早那个任务" });
  assert.equal(follow.request?.status, "queued");
  assert.equal(follow.request?.waitingReason, `waiting_for_request:${firstId}`);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.sessions.length, 2);

  h.executor.complete(runEarlier);
  const settled = await h.service.waitForRequest(follow.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.deepEqual(settled?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(settled?.conversationId, sessionS);
  assert.equal(h.executor.sessions.length, 2);
  assert.equal(h.executor.runs.length, 3);
  assert.equal(h.store.getRequest(newer.request!.id)?.status, "running");
  h.executor.complete(runNewer);
  assert.equal((await h.service.waitForRequest(newer.request!.id, 1000))?.status, "completed");
});

test("14 duplicate source message ID redelivery during routing returns the same request without extra session or run", async (t) => {
  const entered = deferred();
  const resume = deferred();
  let classifierCalls = 0;
  const h = harness(t, {
    routeClassifier: async () => {
      classifierCalls += 1;
      entered.resolve();
      await resume.promise;
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
    }
  });
  const scopeKey = superMomoScopeKey(h.appScope);
  const firstSubmit = h.service.submit({ scope: h.appScope, sourceMessageId: "m-14", text: "分析甲公司" });
  await entered.promise;
  const firstId = h.store.getRequestBySource(scopeKey, "m-14")!.id;
  const duplicate = await h.service.submit({ scope: h.appScope, sourceMessageId: "m-14", text: "分析甲公司" });
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.request?.id, firstId);
  assert.equal(h.store.listRequests({ scopeKey }).length, 1);
  assert.equal(h.store.listMessagesForRequest(firstId).filter((message) => message.role === "user").length, 1);
  resume.resolve();
  await firstSubmit;
  assert.equal((await h.service.waitForRequest(firstId, 1000))?.status, "completed");
  assert.equal(classifierCalls, 1);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.store.listMessagesForRequest(firstId).filter((message) => message.role === "user").length, 1);
});

test("15 ordinary discussion mentioning stop/approve is routed by the model to original A, no stop/approval/preference mutation", async (t) => {
  let firstId = "";
  let preferenceWrites = 0;
  const preferences: PreferenceStoreLike = {
    isEnabled: () => true,
    search: async () => [],
    add: async () => { preferenceWrites += 1; return { id: "unexpected" }; },
    createScopedCandidate: () => { preferenceWrites += 1; return { id: "unexpected" }; },
    confirmCandidate: async () => { preferenceWrites += 1; return { id: "unexpected" }; }
  };
  const h = harness(t, {
    preferences,
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("不要停止")) return { intent: "dependent", requestId: firstId };
      return { intent: "generic" };
    })
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 研究甲公司" });
  firstId = first.request!.id;
  const sessionS = first.request!.conversationId;
  const runId = h.executor.pendingRunIds()[0];
  const discussion = await h.service.submit({
    scope: h.appScope, text: "先不要停止这段分析，如果后面出现买入建议我会批准"
  });
  assert.equal(discussion.request?.status, "queued");
  assert.deepEqual(discussion.request?.target, { kind: "agent", agentId: "buffett" });
  h.executor.complete(runId);
  const settled = await h.service.waitForRequest(discussion.request!.id, 1000);
  assert.equal(settled?.status, "completed");
  assert.deepEqual(settled?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(settled?.conversationId, sessionS);
  assert.equal(h.executor.stopCalls.length, 0);
  assert.equal(h.executor.approvalCalls.length, 0);
  assert.equal(preferenceWrites, 0);
  assert.equal(h.executor.sessions.length, 1);
  assert.equal(h.executor.runs.length, 2);
});

test("16 model timeout with an unfinished request pauses routing, stores searchable message, and never falls back to keywords", async (t) => {
  const h = harness(t, {
    routeClassifier: async (input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      return null;
    }
  });
  const first = await h.service.submit({ scope: h.appScope, text: "阻塞 研究甲公司" });
  const runId = h.executor.pendingRunIds()[0];
  const paused = await h.service.submit({ scope: h.appScope, text: "停止并且批准这个任务" });
  assert.equal(paused.ok, true);
  assert.equal(paused.request?.status, "needs_clarification");
  assert.equal(paused.request?.waitingReason, "decision_unavailable");
  assert.equal(h.executor.stopCalls.length, 0);
  assert.equal(h.executor.approvalCalls.length, 0);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.sessions.length, 1);
  const found = await h.service.search({ scope: h.appScope, query: "批准", source: "main" });
  assert.ok(found.hits.some((hit) => hit.snippet.includes("停止并且批准这个任务")));
  h.executor.complete(runId);
  assert.equal((await h.service.waitForRequest(first.request!.id, 1000))?.status, "completed");
});

test("17 revoking A during routing fails closed, does not fall back to D, and leaks no original answer", async (t) => {
  const entered = deferred();
  const resume = deferred();
  const h = harness(t, {
    routeClassifier: async () => {
      entered.resolve();
      await resume.promise;
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
    }
  });
  const submitPromise = h.service.submit({ scope: h.appScope, sourceMessageId: "m-17", text: "分析乙公司并给出结论" });
  await entered.promise;
  h.setAppAccess({ agentIds: ["default", "writer"] });
  resume.resolve();
  const result = await submitPromise;
  assert.equal(result.ok, false);
  assert.equal(result.error, "target_unauthorized");
  assert.match(result.notice ?? "", /不可用/);
  assert.doesNotMatch(result.notice ?? "", /分析乙公司并给出结论/);
  assert.equal(h.executor.sessions.length, 0);
  assert.equal(h.executor.runs.length, 0);
  const stored = h.store.getRequestBySource(superMomoScopeKey(h.appScope), "m-17");
  assert.equal(stored?.status, "failed");
  assert.notEqual(stored?.target?.kind === "agent" ? stored.target.agentId : undefined, "default");
});

test("supplemental: three concurrent messages answered in reverse order preserve send order and execute merged once", async (t) => {
  const entered = [deferred(), deferred(), deferred()];
  const gates = [deferred(), deferred(), deferred()];
  let calls = 0;
  let firstId = "";
  const h = harness(t, {
    routeClassifier: async (input) => {
      const index = calls++;
      if (index === 0) {
        entered[0].resolve();
        await gates[0].promise;
        return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      }
      if (index === 1) {
        entered[1].resolve();
        await gates[1].promise;
        return { intent: "supplement", requestId: firstId };
      }
      if (index === 2) {
        entered[2].resolve();
        await gates[2].promise;
        return { intent: "supplement", requestId: firstId };
      }
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
    }
  });
  const scopeKey = superMomoScopeKey(h.appScope);
  const submits: Array<Promise<unknown>> = [];
  submits.push(h.service.submit({ scope: h.appScope, sourceMessageId: "m-rev-1", text: "分析甲公司" }));
  await entered[0].promise;
  firstId = h.store.getRequestBySource(scopeKey, "m-rev-1")!.id;
  submits.push(h.service.submit({ scope: h.appScope, sourceMessageId: "m-rev-2", text: "加现金流分析" }));
  await entered[1].promise;
  submits.push(h.service.submit({ scope: h.appScope, sourceMessageId: "m-rev-3", text: "加图表" }));
  await entered[2].promise;
  gates[2].resolve();
  await submits[2];
  gates[1].resolve();
  await submits[1];
  assert.equal(h.executor.runs.length, 0);
  gates[0].resolve();
  await submits[0];
  const settled = await h.service.waitForRequest(firstId, 1000);
  assert.equal(settled?.status, "completed");
  assert.equal(settled?.text, "分析甲公司\n加现金流分析\n加图表");
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.runs[0].text, "分析甲公司\n加现金流分析\n加图表");
  assert.equal(h.executor.sessions.length, 1);
  const userTexts = h.store.listMessagesInRange([scopeKey], {}).filter((message) => message.role === "user").map((message) => message.content);
  assert.deepEqual(userTexts, ["分析甲公司", "加现金流分析", "加图表"]);
  const children = h.store.listRequests({ scopeKey, parentRequestId: firstId }).sort((a, b) => a.firstSendSeq - b.firstSendSeq);
  assert.deepEqual(children.map((child) => child.text), ["加现金流分析", "加图表"]);
  assert.ok(children.every((child) => child.action === "supplement" && child.status === "completed"));
});

test("supplemental: same text with different source IDs is stored separately, not deduped", async (t) => {
  const h = harness(t, { routeClassifier: byText(() => ({ intent: "generic" })) });
  const first = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "diff-1", text: "帮我整理这份材料" });
  const second = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "diff-2", text: "帮我整理这份材料" });
  assert.notEqual(first.request?.id, second.request?.id);
  assert.equal(first.duplicate, undefined);
  assert.equal(second.duplicate, undefined);
  assert.equal(h.store.listRequests({ scopeKey: superMomoScopeKey(h.appScope) }).length, 2);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.sessions.length, 2);
});

test("supplemental: app and bot entry scopes remain isolated in routing history and sessions", async (t) => {
  const seenRequestCounts: number[] = [];
  const h = harness(t, {
    routeClassifier: async (input) => {
      seenRequestCounts.push(input.requests?.length ?? 0);
      return { intent: "generic", confidence: 0.9 };
    }
  });
  const appDone = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "same-id", text: "隔离文本" });
  const botDone = await submitAndWait(h.service, { scope: h.botScope, sourceMessageId: "same-id", text: "隔离文本" });
  assert.equal(appDone.request?.status, "completed");
  assert.equal(botDone.request?.status, "completed");
  assert.notEqual(appDone.request?.scopeKey, botDone.request?.scopeKey);
  assert.equal(h.store.listRequests({ scopeKey: appDone.request!.scopeKey }).length, 1);
  assert.equal(h.store.listRequests({ scopeKey: botDone.request!.scopeKey }).length, 1);
  assert.notEqual(appDone.request?.conversationId, botDone.request?.conversationId);
  assert.equal(h.executor.sessions.length, 2);
  assert.deepEqual(seenRequestCounts, [0, 0]);
  assert.equal(h.service.getHistory(h.appScope).items.length, 1);
  assert.equal(h.service.getHistory(h.botScope).items.length, 1);
});

test("supplemental: failed or cancelled parent blocks dependent waiter without assuming success or bypassing session", async (t) => {
  let parentId = "";
  let mode: "failed" | "cancelled" = "failed";
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("阻塞")) return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
      if (input.text.includes("依赖结果")) return { intent: "dependent", requestId: parentId };
      return { intent: "generic" };
    })
  });
  const parent = await h.service.submit({ scope: h.appScope, text: "阻塞 父任务一" });
  parentId = parent.request!.id;
  const runId = h.executor.pendingRunIds()[0];
  const waiter = await h.service.submit({ scope: h.appScope, text: "依赖结果继续" });
  assert.equal(waiter.request?.status, "queued");
  h.executor.complete(runId, { status: "failed", text: "", error: "boom" });
  assert.equal((await h.service.waitForRequest(parentId, 1000))?.status, "failed");
  const blocked = await h.service.waitForRequest(waiter.request!.id, 1000);
  assert.equal(blocked?.status, "needs_verification");
  assert.equal(blocked?.waitingReason, "dependency_failed");
  assert.match(blocked?.error ?? "", /失败.*未自动开始/);
  assert.equal(h.executor.runs.length, 1);
  assert.equal(h.executor.sessions.length, 1);

  const parent2 = await h.service.submit({ scope: h.appScope, text: "阻塞 父任务二" });
  parentId = parent2.request!.id;
  const waiter2 = await h.service.submit({ scope: h.appScope, text: "依赖结果继续" });
  assert.equal(waiter2.request?.status, "queued");
  const cancelled = await h.service.stopRequest(h.appScope, { requestId: parentId });
  assert.equal(cancelled.ok, true);
  const blocked2 = await h.service.waitForRequest(waiter2.request!.id, 1000);
  assert.equal(blocked2?.status, "needs_verification");
  assert.equal(blocked2?.waitingReason, "dependency_cancelled");
  assert.match(blocked2?.error ?? "", /取消.*未自动开始/);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.sessions.length, 2);
  const direct = await h.service.submit({ scope: h.appScope, text: "依赖结果继续" });
  assert.equal(direct.request?.status, "needs_verification");
  assert.equal(direct.request?.waitingReason, "dependency_cancelled");
  assert.match(direct.request?.error ?? "", /取消.*未自动开始/);
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.sessions.length, 2);
  void mode;
});

test("supplemental: restart during routing marks routing request and bound waiter needs_verification without replay", async (t) => {
  const h = harness(t, { routeClassifier: null });
  const scopeKey = superMomoScopeKey(h.appScope);
  const now = "2026-06-15T04:00:00.000Z";
  h.store.createRequest({
    id: "routing-parent", scopeKey, operatorId: "owner", text: "路由中的请求", action: "start", routeKind: "default_agent",
    status: "queued", waitingReason: "routing", createdAt: now
  });
  h.store.createRequest({
    id: "routing-waiter", scopeKey, operatorId: "owner", text: "等待路由结果的依赖", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "buffett" }, status: "queued",
    waitingReason: "waiting_for_request:routing-parent", createdAt: now
  });
  await h.service.reconcile();
  for (const id of ["routing-parent", "routing-waiter"]) {
    const request = h.store.getRequest(id)!;
    assert.equal(request.status, "needs_verification");
    assert.equal(request.waitingReason, "routing_interrupted");
    assert.match(request.error ?? "", /未自动重放/);
  }
  for (const id of ["routing-parent", "routing-waiter"]) {
    assert.equal(h.store.getRequest(id)?.timings?.completedAt, now);
  }
  assert.equal(h.executor.sessions.length, 0);
  assert.equal(h.executor.runs.length, 0);
});

test("supplemental: reconcile releases queued dependency chains after a parent already failed", async (t) => {
  const h = harness(t, { routeClassifier: null });
  const scopeKey = superMomoScopeKey(h.appScope);
  const now = "2026-06-15T04:00:00.000Z";
  h.store.createRequest({
    id: "failed-parent", scopeKey, operatorId: "owner", text: "失败的父任务", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "buffett" }, status: "failed", conversationId: "conv-failed",
    sessionId: "conv-failed", agentId: "buffett", createdAt: now, completedAt: now,
    timings: { receivedAt: now, completedAt: now }
  });
  h.store.createRequest({
    id: "orphan-waiter", scopeKey, operatorId: "owner", text: "等待依赖", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "buffett" }, status: "queued",
    waitingReason: "waiting_for_request:failed-parent", createdAt: now
  });
  h.store.createRequest({
    id: "chained-waiter", scopeKey, operatorId: "owner", text: "等待依赖的依赖", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "buffett" }, status: "queued",
    waitingReason: "waiting_for_request:orphan-waiter", createdAt: now
  });
  await h.service.reconcile();
  const first = await h.service.waitForRequest("orphan-waiter", 1000);
  const second = await h.service.waitForRequest("chained-waiter", 1000);
  assert.equal(first?.status, "needs_verification");
  assert.equal(first?.waitingReason, "dependency_failed");
  assert.equal(first?.timings?.completedAt, now);
  assert.equal(second?.status, "needs_verification");
  assert.equal(second?.waitingReason, "dependency_unknown");
  assert.equal(h.executor.sessions.length, 0);
  assert.equal(h.executor.runs.length, 0);
});

test("supplemental: completion evidence uses local-day half-open boundaries in the scope timezone", async (t) => {
  const h = harness(t, { routeClassifier: null });
  const scopeKey = superMomoScopeKey(h.appScope);
  const seed = (id: string, createdAt: string, completedAt: string) => {
    h.store.createRequest({
      id, scopeKey, operatorId: "owner", text: id, action: "start", routeKind: "agent",
      target: { kind: "agent", agentId: "default" }, status: "completed",
      createdAt, completedAt
    });
    h.store.appendMessage({
      id: `${id}-msg`, scopeKey, requestId: id, role: "assistant", content: `完成:${id}`,
      retention: "standard", createdAt: completedAt
    });
  };
  seed("inside-start", "2026-06-10T00:00:00.000Z", "2026-06-13T16:00:00.000Z");
  seed("inside-created-earlier", "2026-06-12T00:00:00.000Z", "2026-06-14T15:59:59.000Z");
  seed("outside-next-midnight", "2026-06-14T15:00:00.000Z", "2026-06-14T16:00:00.000Z");
  seed("outside-prior", "2026-06-13T15:59:59.000Z", "2026-06-13T15:59:59.000Z");
  const result = await searchSuperMomo(
    { scope: h.appScope, query: "", type: "task", day: "yesterday", source: "main" },
    {
      store: h.store, now: () => new Date("2026-06-15T04:00:00.000Z"),
      resolveScopeContext: h.resolveScopeContext, tasks: [], completionOnly: true
    }
  );
  assert.equal(result.from, "2026-06-13T16:00:00.000Z");
  assert.equal(result.to, "2026-06-14T16:00:00.000Z");
  const evidenceIds = result.summary?.evidenceRequestIds ?? [];
  assert.ok(evidenceIds.includes("inside-start"));
  assert.ok(evidenceIds.includes("inside-created-earlier"));
  assert.equal(evidenceIds.includes("outside-next-midnight"), false);
  assert.equal(evidenceIds.includes("outside-prior"), false);
});

test("supplemental: invalid clarification option and stale approval are rejected without replay", async (t) => {
  const h = harness(t, {
    routeClassifier: byText((input) => {
      if (input.text.includes("选一个")) return { intent: "clarify" };
      if (input.text.includes("审批")) return { intent: "generic" };
      return { intent: "generic" };
    })
  });
  const asked = await h.service.submit({ scope: h.appScope, text: "帮我选一个目标" });
  assert.equal(asked.request?.status, "needs_clarification");
  const card = asked.clarification!;
  const invalid = await h.service.submit({
    scope: h.appScope, text: "选这个", clarificationId: card.id, clarificationOptionId: "not-an-option"
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error, "clarification_option_missing");
  assert.equal(h.executor.sessions.length, 0);
  assert.equal(h.executor.runs.length, 0);

  const approval = await h.service.submit({ scope: h.appScope, text: "需要审批的任务" });
  assert.equal(approval.request?.status, "waiting_approval");
  h.executor.approvalMode = "stale";
  const stale = await h.service.decideApproval(h.appScope, {
    requestId: approval.request!.id, approvalRequestId: approval.request!.approvalRequestId, decision: "approve"
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.request?.status, "needs_verification");
  assert.equal(stale.request?.waitingReason, "approval_stale");
  assert.equal(h.executor.approvalCalls.length, 1);
  assert.equal(h.executor.runs.length, 1);
});

test("supplemental: identical text with different model choices is not overridden by entry heuristics", async (t) => {
  const choices: ModelClassifyResult[] = [
    { intent: "new_task", target: { kind: "agent", agentId: "writer" }, confidence: 0.9 },
    { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 }
  ];
  const h = harness(t, { routeClassifier: async () => choices.shift() ?? { intent: "generic" } });
  const first = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "same-text-1", text: "研究一下这个标的" });
  const second = await submitAndWait(h.service, { scope: h.appScope, sourceMessageId: "same-text-2", text: "研究一下这个标的" });
  assert.deepEqual(first.request?.target, { kind: "agent", agentId: "writer" });
  assert.deepEqual(second.request?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(h.executor.runs.length, 2);
  assert.equal(h.executor.sessions.length, 2);
});

test("supplemental: late lower send-sequence dispatch cannot steal committed focus from a newer request", async (t) => {
  const firstEntered = deferred();
  const releaseFirst = deferred();
  const secondSeen = deferred();
  const releaseSecond = deferred();
  const h = harness(t, {
    routeClassifier: async (input) => {
      if (input.text.includes("较早")) {
        firstEntered.resolve();
        await releaseFirst.promise;
        return { intent: "new_task", target: { kind: "agent", agentId: "writer" }, confidence: 0.9 };
      }
      secondSeen.resolve();
      await releaseSecond.promise;
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.9 };
    }
  });
  const scopeKey = superMomoScopeKey(h.appScope);
  const firstSubmit = h.service.submit({ scope: h.appScope, sourceMessageId: "focus-1", text: "较早请求" });
  await firstEntered.promise;
  const secondSubmit = h.service.submit({
    scope: h.appScope, sourceMessageId: "focus-2", text: "较新请求", explicitSession: "new"
  });
  await secondSeen.promise;
  releaseSecond.resolve();
  await secondSubmit;
  assert.equal(h.store.getFocus(scopeKey).current?.agentId, "buffett");
  releaseFirst.resolve();
  await firstSubmit;
  const firstId = h.store.getRequestBySource(scopeKey, "focus-1")!.id;
  const secondId = h.store.getRequestBySource(scopeKey, "focus-2")!.id;
  await h.service.waitForRequest(firstId, 1000);
  await h.service.waitForRequest(secondId, 1000);
  assert.equal(h.store.getFocus(scopeKey).current?.agentId, "buffett");
  assert.equal(h.store.getFocus(scopeKey).lastFocusRequestSeq, 2);
  assert.equal(h.executor.sessions.length, 2);
});
