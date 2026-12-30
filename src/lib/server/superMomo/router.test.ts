import assert from "node:assert/strict";
import test from "node:test";
import { routeSuperMomoRequest, detectControlIntent, type ModelClassifyInput, type RouterContext } from "./router.js";
import type { SuperMomoAccess } from "./config.js";
import type { SuperMomoRequest } from "$lib/shared/superMomo.js";

const appAccess: SuperMomoAccess = {
  enabled: true, agentIds: ["default", "writer"], projectIds: ["p1", "p2"], defaultAgentId: "default", timezone: "Asia/Shanghai"
};
const botAccess: SuperMomoAccess = {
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

function activeRequest(overrides: Partial<SuperMomoRequest> = {}): SuperMomoRequest {
  const now = new Date().toISOString();
  return {
    id: "req-active", scopeKey: "s", operatorId: "owner", text: "正在执行的任务", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "default" }, status: "running", agentId: "default",
    conversationId: "conv-1", sessionId: "conv-1", createdAt: now, updatedAt: now, firstSendSeq: 1,
    ...overrides
  };
}

test("default agent routing for plain text in bot scope", async () => {
  const decision = await routeSuperMomoRequest(context());
  assert.equal(decision.action, "start");
  assert.equal(decision.routeKind, "agent");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "default" });
});

test("explicit project phrase routes to authorized project", async () => {
  const decision = await routeSuperMomoRequest(context({ text: "在 Alpha 项目里整理需求" }));
  assert.equal(decision.action, "start");
  assert.equal(decision.routeKind, "project");
  assert.deepEqual(decision.target, { kind: "project", projectId: "p1" });
});

test("private project reference without authorized match requires clarification, never guesses", async () => {
  const decision = await routeSuperMomoRequest(context({ text: "打开那个私有项目的文件" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.routeKind, "clarify");
  assert.equal(decision.reason, "private_project_requires_authorized_target");
  const options = decision.clarify!.options;
  assert.ok(options.length >= 2 && options.length <= 3);
  assert.equal(options[options.length - 1].id, "cancel");
  assert.ok(decision.clarify!.candidateTargets.every((t) => t.kind === "project" && botAccess.projectIds.includes(t.projectId)));
});

test("project mention not authorized asks instead of cross-project access", async () => {
  const decision = await routeSuperMomoRequest(context({ text: "在 Beta 项目里查一下" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "project_not_authorized_or_unknown");
});

test("conflicting project and agent targets clarify", async () => {
  const access = { ...appAccess, agentIds: ["default", "writer"] };
  const decision = await routeSuperMomoRequest(context({
    scope: "app", access, text: "用 Writer 在 Alpha 项目里写"
  }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "conflicting_targets");
});

test("explicit agent routing and app multi-agent fallback", async () => {
  const decision = await routeSuperMomoRequest(context({ text: "让 Writer 写一份总结", access: { ...botAccess, agentIds: ["default", "writer"] } }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "writer" });

  const botMulti = { ...botAccess, agentIds: ["default", "writer"], defaultAgentId: undefined };
  const ambiguous = await routeSuperMomoRequest(context({ access: botMulti, text: "帮我写个总结" }));
  assert.equal(ambiguous.action, "clarify");
  assert.equal(ambiguous.reason, "ambiguous_default_agent");

  const app = await routeSuperMomoRequest(context({ scope: "app", access: { ...appAccess, defaultAgentId: undefined }, text: "帮我写个总结" }));
  assert.equal(app.action, "start");
  assert.equal(app.target?.kind, "agent");
});

test("running request on same target: plain new task runs independently, reference waits", async () => {
  const active = activeRequest();
  const independent = await routeSuperMomoRequest(context({ activeRequests: [active], text: "再帮我查一下天气" }));
  assert.equal(independent.action, "independent");
  assert.equal(independent.independent, true);
  assert.equal(independent.newSession, true);

  const waiting = await routeSuperMomoRequest(context({ activeRequests: [active], text: "继续刚才的任务" }));
  assert.equal(waiting.action, "start");
  assert.equal(waiting.waitForRequestId, active.id);
  assert.equal(waiting.waitingReason, "waiting_for_session");
});

test("queued request merges supplement before start and independent intent starts parallel", async () => {
  const queued = activeRequest({ status: "queued", action: "start" });
  const merge = await routeSuperMomoRequest(context({ activeRequests: [queued], text: "补充一下要包含图表" }));
  assert.equal(merge.action, "supplement");
  assert.equal(merge.mergesIntoRequestId, queued.id);

  const parallel = await routeSuperMomoRequest(context({ activeRequests: [queued], text: "另外一件事并行处理" }));
  assert.equal(parallel.action, "independent");
  assert.equal(parallel.independent, true);
});

test("steer vs supplement on running request and explicit task follow-up", async () => {
  const active = activeRequest({ id: "abcd1234" });
  const steer = await routeSuperMomoRequest(context({ activeRequests: [active], text: "改成只看最近的记录" }));
  assert.equal(steer.action, "steer");
  assert.equal(steer.mergesIntoRequestId, active.id);

  const status = await routeSuperMomoRequest(context({ activeRequests: [active], text: "任务 abcd1234 进度怎么样了" }));
  assert.equal(status.action, "query");
  assert.equal(status.queryKind, "status");

  const follow = await routeSuperMomoRequest(context({ activeRequests: [active], text: "任务 abcd1234 再补充导出 CSV" }));
  assert.equal(follow.action, "supplement");
  assert.equal(follow.mergesIntoRequestId, active.id);

  const newSession = await routeSuperMomoRequest(context({ text: "新开一个会话写周报" }));
  assert.equal(newSession.action, "new_session");
  assert.equal(newSession.newSession, true);

  const explicitNew = await routeSuperMomoRequest(context({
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
  const decision = await routeSuperMomoRequest(context({ text: "不对，你理解错了，重做" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "correction_without_target_request");
});

test("focus reference follows focused project; missing referent clarifies", async () => {
  const focus = { kind: "project" as const, projectId: "p1", conversationId: "c1", sessionId: "c1" };
  const decision = await routeSuperMomoRequest(context({ text: "在这个基础上继续做", focus, recentSessions: [focus] }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "project", projectId: "p1" });
  assert.equal(decision.session?.conversationId, "c1");

  const missing = await routeSuperMomoRequest(context({ text: "把那个再改一下" }));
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
  const disabled = await routeSuperMomoRequest(context({ access: { ...botAccess, enabled: false } }));
  assert.equal(disabled.action, "reject");
  assert.equal(disabled.reason, "super_momo_disabled");
  const broken = await routeSuperMomoRequest(context({ access: { ...botAccess, bindingError: "no_legal_agents", agentIds: [] } }));
  assert.equal(broken.action, "reject");
  assert.match(broken.blockedReason ?? "", /没有可用 Agent/);
});

test("semantic classifier selects an authorized domain agent once with public descriptions", async () => {
  const access: SuperMomoAccess = {
    ...appAccess,
    agentIds: ["default", "buffett", "value-research"],
    projectIds: ["p1"],
    defaultAgentId: "default"
  };
  let calls = 0;
  let seen: ModelClassifyInput | undefined;
  const decision = await routeSuperMomoRequest(context({
    scope: "app",
    access,
    text: "你帮我看一下,今天的恒生科技还有希望吗?",
    agents: [
      { id: "default", name: "Momo", description: "通用助手" },
      { id: "buffett", name: "Buffett", description: "专注价值投资与港美股市场研究" },
      { id: "value-research", name: "价值投资研究员", description: "公司基本面与估值研究" }
    ],
    projects: [{
      id: "p1", name: "运营项目", description: "完整的私有项目指令，不应发送给分类器",
      routingDescription: "负责品牌 A 的小红书账号运营", aliases: ["品牌A"]
    }],
    classifyWithModel: async (input) => {
      calls += 1;
      seen = input;
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.92 };
    }
  }));
  assert.equal(calls, 1);
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "buffett" });
  assert.equal(decision.reason, "semantic_agent_routed");
  assert.equal(decision.usedModel, true);
  assert.ok(seen);
  assert.deepEqual(seen.allowedTargets.map((target) => target.kind === "agent" ? target.agentId : target.projectId),
    ["default", "buffett", "value-research", "p1"]);
  assert.match(seen.agentOptions.find((agent) => agent.id === "buffett")?.description ?? "", /价值投资/);
  assert.equal(seen.projectOptions.find((project) => project.id === "p1")?.description, "负责品牌 A 的小红书账号运营");
  assert.doesNotMatch(JSON.stringify(seen), /完整的私有项目指令/);
});

test("explicit agent mention keeps precedence and never calls the classifier", async () => {
  let calls = 0;
  const decision = await routeSuperMomoRequest(context({
    scope: "app",
    access: { ...appAccess, agentIds: ["default", "buffett"], defaultAgentId: "default" },
    text: "让 Buffett 看一下今天的行情",
    agents: [
      { id: "default", name: "Momo", description: "通用助手" },
      { id: "buffett", name: "Buffett", description: "价值投资研究" }
    ],
    classifyWithModel: async () => {
      calls += 1;
      return { intent: "new_task", target: { kind: "agent", agentId: "default" }, confidence: 0.99 };
    }
  }));
  assert.equal(calls, 0);
  assert.deepEqual(decision.target, { kind: "agent", agentId: "buffett" });
  assert.equal(decision.usedModel, undefined);
});

test("semantic classifier invalid target clarifies and classifier failure falls back to default", async () => {
  const access: SuperMomoAccess = { ...appAccess, agentIds: ["default", "buffett"], defaultAgentId: "default" };
  const unauthorized = await routeSuperMomoRequest(context({
    scope: "app", access, text: "今天恒生科技走势怎么样",
    agents: [{ id: "default", name: "Momo" }, { id: "buffett", name: "Buffett", description: "投资" }],
    classifyWithModel: async () => ({ intent: "new_task", target: { kind: "agent", agentId: "ghost" }, confidence: 0.9 })
  }));
  assert.equal(unauthorized.action, "clarify");
  assert.equal(unauthorized.reason, "semantic_target_not_authorized");
  assert.equal(unauthorized.usedModel, true);

  const ambiguous = await routeSuperMomoRequest(context({
    scope: "app", access, text: "今天恒生科技走势怎么样",
    agents: [{ id: "default", name: "Momo" }, { id: "buffett", name: "Buffett", description: "投资" }],
    classifyWithModel: async () => ({ intent: "clarify", confidence: 0.7 })
  }));
  assert.equal(ambiguous.action, "clarify");
  assert.equal(ambiguous.reason, "semantic_routing_ambiguous");

  const failed = await routeSuperMomoRequest(context({
    scope: "app", access, text: "今天恒生科技走势怎么样",
    agents: [{ id: "default", name: "Momo" }, { id: "buffett", name: "Buffett", description: "投资" }],
    classifyWithModel: async () => { throw new Error("model timeout"); }
  }));
  assert.equal(failed.action, "start");
  assert.deepEqual(failed.target, { kind: "agent", agentId: "default" });
  assert.equal(failed.usedModel, undefined);
});
