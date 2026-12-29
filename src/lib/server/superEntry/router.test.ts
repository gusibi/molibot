import assert from "node:assert/strict";
import test from "node:test";
import { routeSuperEntryRequest, detectControlIntent, type RouterContext } from "./router.js";
import type { SuperEntryAccess } from "./config.js";
import type { SuperEntryRequest } from "$lib/shared/superEntry.js";

const appAccess: SuperEntryAccess = {
  enabled: true, agentIds: ["default", "writer"], projectIds: ["p1", "p2"], defaultAgentId: "default", timezone: "Asia/Shanghai"
};
const botAccess: SuperEntryAccess = {
  enabled: true, channel: "telegram", instanceId: "bot", agentIds: ["default"], projectIds: ["p1"], defaultAgentId: "default", timezone: "Asia/Shanghai"
};

function context(overrides: Partial<RouterContext> = {}): RouterContext {
  return {
    text: "帮我整理今天的会议记录",
    scope: "bot",
    access: botAccess,
    projects: [{ id: "p1", name: "Alpha", description: "alpha project", aliases: ["阿尔法"] }, { id: "p2", name: "Beta" }],
    agents: [{ id: "default", name: "Momo" }, { id: "writer", name: "Writer" }],
    recentSessions: [],
    activeRequests: [],
    operatorId: "owner",
    ...overrides
  };
}

function activeRequest(overrides: Partial<SuperEntryRequest> = {}): SuperEntryRequest {
  const now = new Date().toISOString();
  return {
    id: "req-active", scopeKey: "s", operatorId: "owner", text: "正在执行的任务", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "default" }, status: "running", agentId: "default",
    conversationId: "conv-1", sessionId: "conv-1", createdAt: now, updatedAt: now, firstSendSeq: 1,
    ...overrides
  };
}

test("default agent routing for plain text in bot scope", async () => {
  const decision = await routeSuperEntryRequest(context());
  assert.equal(decision.action, "start");
  assert.equal(decision.routeKind, "agent");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "default" });
});

test("explicit project phrase routes to authorized project", async () => {
  const decision = await routeSuperEntryRequest(context({ text: "在 Alpha 项目里整理需求" }));
  assert.equal(decision.action, "start");
  assert.equal(decision.routeKind, "project");
  assert.deepEqual(decision.target, { kind: "project", projectId: "p1" });
});

test("private project reference without authorized match requires clarification, never guesses", async () => {
  const decision = await routeSuperEntryRequest(context({ text: "打开那个私有项目的文件" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.routeKind, "clarify");
  assert.equal(decision.reason, "private_project_requires_authorized_target");
  const options = decision.clarify!.options;
  assert.ok(options.length >= 2 && options.length <= 3);
  assert.equal(options[options.length - 1].id, "cancel");
  assert.ok(decision.clarify!.candidateTargets.every((t) => t.kind === "project" && botAccess.projectIds.includes(t.projectId)));
});

test("project mention not authorized asks instead of cross-project access", async () => {
  const decision = await routeSuperEntryRequest(context({ text: "在 Beta 项目里查一下" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "project_not_authorized_or_unknown");
});

test("conflicting project and agent targets clarify", async () => {
  const access = { ...appAccess, agentIds: ["default", "writer"] };
  const decision = await routeSuperEntryRequest(context({
    scope: "app", access, text: "用 Writer 在 Alpha 项目里写"
  }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "conflicting_targets");
});

test("explicit agent routing and app multi-agent fallback", async () => {
  const decision = await routeSuperEntryRequest(context({ text: "让 Writer 写一份总结", access: { ...botAccess, agentIds: ["default", "writer"] } }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "writer" });

  const botMulti = { ...botAccess, agentIds: ["default", "writer"], defaultAgentId: undefined };
  const ambiguous = await routeSuperEntryRequest(context({ access: botMulti, text: "帮我写个总结" }));
  assert.equal(ambiguous.action, "clarify");
  assert.equal(ambiguous.reason, "ambiguous_default_agent");

  const app = await routeSuperEntryRequest(context({ scope: "app", access: { ...appAccess, defaultAgentId: undefined }, text: "帮我写个总结" }));
  assert.equal(app.action, "start");
  assert.equal(app.target?.kind, "agent");
});

test("running request on same target: plain new task runs independently, reference waits", async () => {
  const active = activeRequest();
  const independent = await routeSuperEntryRequest(context({ activeRequests: [active], text: "再帮我查一下天气" }));
  assert.equal(independent.action, "independent");
  assert.equal(independent.independent, true);
  assert.equal(independent.newSession, true);

  const waiting = await routeSuperEntryRequest(context({ activeRequests: [active], text: "继续刚才的任务" }));
  assert.equal(waiting.action, "start");
  assert.equal(waiting.waitForRequestId, active.id);
  assert.equal(waiting.waitingReason, "waiting_for_session");
});

test("queued request merges supplement before start and independent intent starts parallel", async () => {
  const queued = activeRequest({ status: "queued", action: "start" });
  const merge = await routeSuperEntryRequest(context({ activeRequests: [queued], text: "补充一下要包含图表" }));
  assert.equal(merge.action, "supplement");
  assert.equal(merge.mergesIntoRequestId, queued.id);

  const parallel = await routeSuperEntryRequest(context({ activeRequests: [queued], text: "另外一件事并行处理" }));
  assert.equal(parallel.action, "independent");
  assert.equal(parallel.independent, true);
});

test("steer vs supplement on running request and explicit task follow-up", async () => {
  const active = activeRequest({ id: "abcd1234" });
  const steer = await routeSuperEntryRequest(context({ activeRequests: [active], text: "改成只看最近的记录" }));
  assert.equal(steer.action, "steer");
  assert.equal(steer.mergesIntoRequestId, active.id);

  const status = await routeSuperEntryRequest(context({ activeRequests: [active], text: "任务 abcd1234 进度怎么样了" }));
  assert.equal(status.action, "query");
  assert.equal(status.queryKind, "status");

  const follow = await routeSuperEntryRequest(context({ activeRequests: [active], text: "任务 abcd1234 再补充导出 CSV" }));
  assert.equal(follow.action, "supplement");
  assert.equal(follow.mergesIntoRequestId, active.id);

  const newSession = await routeSuperEntryRequest(context({ text: "新开一个会话写周报" }));
  assert.equal(newSession.action, "new_session");
  assert.equal(newSession.newSession, true);

  const explicitNew = await routeSuperEntryRequest(context({
    activeRequests: [active],
    explicitConversationId: active.conversationId,
    explicitSession: "new",
    text: "继续整理周报"
  }));
  assert.equal(explicitNew.action, "new_session");
  assert.equal(explicitNew.newSession, true);
  assert.equal(explicitNew.session, undefined);
});

test("correction without active request asks for clarification", async () => {
  const decision = await routeSuperEntryRequest(context({ text: "不对，你理解错了，重做" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "correction_without_target_request");
});

test("focus reference follows focused project; missing referent clarifies", async () => {
  const focus = { kind: "project" as const, projectId: "p1", conversationId: "c1", sessionId: "c1" };
  const decision = await routeSuperEntryRequest(context({ text: "在这个基础上继续做", focus, recentSessions: [focus] }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "project", projectId: "p1" });
  assert.equal(decision.session?.conversationId, "c1");

  const missing = await routeSuperEntryRequest(context({ text: "把那个再改一下" }));
  assert.equal(missing.action, "clarify");
  assert.equal(missing.reason, "missing_referent");
});

test("control intents detect stop/approve/reject/cancel", () => {
  assert.deepEqual(detectControlIntent("停止"), { kind: "stop" });
  assert.deepEqual(detectControlIntent("approve"), { kind: "approve" });
  assert.deepEqual(detectControlIntent("拒绝"), { kind: "reject_approval" });
  assert.deepEqual(detectControlIntent("取消", true), { kind: "cancel_clarification" });
  assert.equal(detectControlIntent("取消", false), null);
});

test("disabled or binding error rejects with safe notice", async () => {
  const disabled = await routeSuperEntryRequest(context({ access: { ...botAccess, enabled: false } }));
  assert.equal(disabled.action, "reject");
  assert.equal(disabled.reason, "super_entry_disabled");
  const broken = await routeSuperEntryRequest(context({ access: { ...botAccess, bindingError: "no_legal_agents", agentIds: [] } }));
  assert.equal(broken.action, "reject");
  assert.match(broken.blockedReason ?? "", /没有可用 Agent/);
});
