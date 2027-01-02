import assert from "node:assert/strict";
import test from "node:test";
import { routeSuperMomoRequest, type ModelClassifyInput, type RouterContext } from "./router.js";
import { buildSuperMomoRouteQuestion, classifySuperMomoRoute } from "./routeClassifier.js";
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
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "new_task", target: { kind: "project", projectId: "p1" } }), text: "在 Alpha 项目里整理需求" }));
  assert.equal(decision.action, "start");
  assert.equal(decision.routeKind, "project");
  assert.deepEqual(decision.target, { kind: "project", projectId: "p1" });
});

test("private project reference without authorized match requires clarification, never guesses", async () => {
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "private_project" }), text: "打开那个私有项目的文件" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.routeKind, "clarify");
  assert.equal(decision.reason, "private_project_requires_authorized_target");
  const options = decision.clarify!.options;
  assert.ok(options.length >= 2 && options.length <= 3);
  assert.equal(options[options.length - 1].id, "cancel");
  assert.ok(decision.clarify!.candidateTargets.every((t) => t.kind === "project" && botAccess.projectIds.includes(t.projectId)));
});

test("project mention not authorized asks instead of cross-project access", async () => {
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "unknown_project" }), text: "在 Beta 项目里查一下" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "project_not_authorized_or_unknown");
});

test("conflicting project and agent targets clarify", async () => {
  const access = { ...appAccess, agentIds: ["default", "writer"] };
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "clarify" }),
    scope: "app", access, text: "用 Writer 在 Alpha 项目里写"
  }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "semantic_routing_ambiguous");
});

test("a named Agent is selected and a missing App default asks for clarification", async () => {
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "new_task", target: { kind: "agent", agentId: "writer" } }), text: "让 Writer 写一份总结", access: { ...botAccess, agentIds: ["default", "writer"] } }));
  assert.equal(decision.action, "new_session");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "writer" });

  const botMulti = { ...botAccess, agentIds: ["default", "writer"], defaultAgentId: undefined };
  const ambiguous = await routeSuperMomoRequest(context({ access: botMulti, text: "帮我写个总结" }));
  assert.equal(ambiguous.action, "clarify");
  assert.equal(ambiguous.reason, "ambiguous_default_agent");

  const app = await routeSuperMomoRequest(context({ scope: "app", access: { ...appAccess, defaultAgentId: undefined }, text: "帮我写个总结" }));
  assert.equal(app.action, "clarify");
  assert.equal(app.reason, "ambiguous_default_agent");
});

test("a dependent request targeting an already failed parent is blocked instead of starting", async () => {
  const now = new Date().toISOString();
  const failedParent: SuperMomoRequest = {
    id: "failed-parent", scopeKey: "s", operatorId: "owner", text: "失败的原任务", action: "start", routeKind: "agent",
    target: { kind: "agent", agentId: "writer" }, status: "failed", agentId: "writer",
    conversationId: "conv-failed", sessionId: "conv-failed", createdAt: now, updatedAt: now, completedAt: now, firstSendSeq: 1
  };
  const decision = await routeSuperMomoRequest(context({
    scope: "app", access: appAccess, text: "基于刚才的结果继续", recentRequests: [failedParent],
    classifyWithModel: async () => ({ intent: "dependent", requestId: failedParent.id })
  }));
  assert.equal(decision.action, "start");
  assert.equal(decision.blockedDependency, "failed");
  assert.equal(decision.reason, "dependency_failed");
  assert.equal(decision.session, undefined);
});

test("running request on same target: plain new task runs independently, reference waits", async () => {
  const active = activeRequest();
  const independent = await routeSuperMomoRequest(context({ activeRequests: [active], text: "再帮我查一下天气" }));
  assert.equal(independent.action, "independent");
  assert.equal(independent.independent, true);
  assert.equal(independent.newSession, true);

  const waiting = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "dependent", requestId: active.id }), activeRequests: [active], text: "继续刚才的任务" }));
  assert.equal(waiting.action, "start");
  assert.equal(waiting.waitForRequestId, active.id);
  assert.equal(waiting.waitingReason, "waiting_for_session");
});

test("queued request merges supplement before start and independent intent starts parallel", async () => {
  const queued = activeRequest({ status: "queued", action: "start" });
  const merge = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "supplement", requestId: queued.id }), activeRequests: [queued], text: "补充一下要包含图表" }));
  assert.equal(merge.action, "supplement");
  assert.equal(merge.mergesIntoRequestId, queued.id);

  const parallel = await routeSuperMomoRequest(context({ activeRequests: [queued], text: "另外一件事并行处理" }));
  assert.equal(parallel.action, "independent");
  assert.equal(parallel.independent, true);
});

test("steer vs supplement on running request and explicit task follow-up", async () => {
  const active = activeRequest({ id: "abcd1234" });
  const steer = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "supplement", requestId: active.id }), activeRequests: [active], text: "改成只看最近的记录" }));
  assert.equal(steer.action, "steer");
  assert.equal(steer.mergesIntoRequestId, active.id);

  const status = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "query", requestId: active.id, queryKind: "status" }), activeRequests: [active], text: "任务 abcd1234 进度怎么样了" }));
  assert.equal(status.action, "query");
  assert.equal(status.queryKind, "status");

  const follow = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "supplement", requestId: active.id }), activeRequests: [active], text: "任务 abcd1234 再补充导出 CSV" }));
  assert.equal(follow.action, "steer");
  assert.equal(follow.mergesIntoRequestId, active.id);

  const newSession = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "new_session" }), text: "新开一个会话写周报" }));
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

test("the same supplement can steer before completion and only continue after a reply", async () => {
  const now = "2026-06-15T04:00:30Z";
  const active = activeRequest({
    text: "整理本周的销售报告", createdAt: "2026-06-15T04:00:00Z",
    timings: { receivedAt: "2026-06-15T04:00:00Z", startedAt: "2026-06-15T04:00:05Z" }
  });
  const focus = { ...active.target!, conversationId: active.conversationId, sessionId: active.sessionId };
  const text = "再加上按地区拆分的数字";
  const run = (done: boolean) => routeSuperMomoRequest(context({
    text, now, focus, readReply: () => "报告已经整理好了",
    activeRequests: done ? [] : [active],
    recentRequests: done ? [{ ...active, status: "completed", completedAt: "2026-06-15T04:00:20Z" }] : [],
    classifyWithModel: (input) => {
      const question = buildSuperMomoRouteQuestion(input);
      const state = JSON.parse(question.context.state);
      if (done) {
        assert.equal(state.activeTasks, undefined);
        assert.equal(question.question.criteria.merge_T1, undefined);
        assert.equal(state.targets[0].sessions[0].secondsSinceLastReply, 10);
      } else {
        assert.equal(state.activeTasks[0].receivedAt, "2026-06-15T12:00:00+08:00");
        assert.equal(state.activeTasks[0].startedAt, "2026-06-15T12:00:05+08:00");
        assert.equal(state.activeTasks[0].status, "running");
        assert.ok(question.question.criteria.merge_T1);
      }
      return classifySuperMomoRoute(input, {
        provider: { async decide() { return { level: done ? "continue_S1" : "merge_T1", confidence: 0.95 }; } }
      });
    }
  }));
  assert.equal((await run(false)).action, "steer");
  const completed = await run(true);
  assert.equal(completed.action, "start");
  assert.equal(completed.session?.conversationId, active.conversationId);
  assert.equal(completed.mergesIntoRequestId, undefined);
});

test("correction without active request asks for clarification", async () => {
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "correct" }), text: "不对，你理解错了，重做" }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "correction_without_target_request");
});

test("focus reference follows focused project; missing referent clarifies", async () => {
  const focus = { kind: "project" as const, projectId: "p1", conversationId: "c1", sessionId: "c1" };
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "follow_up" }), text: "在这个基础上继续做", focus, recentSessions: [focus] }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "project", projectId: "p1" });
  assert.equal(decision.session?.conversationId, "c1");

  const missing = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "follow_up" }), text: "把那个再改一下" }));
  assert.equal(missing.action, "clarify");
  assert.equal(missing.reason, "missing_referent");
});

test("identical text follows model intent, including controls", async () => {
  for (const intent of ["stop", "approve", "reject_approval", "generic"] as const) {
    const decision = await routeSuperMomoRequest(context({
      text: "停止", activeRequests: [activeRequest()],
      classifyWithModel: async () => ({ intent, requestId: intent === "generic" ? undefined : "req-active" })
    }));
    assert.equal(decision.control?.intent, intent === "generic" ? undefined : intent);
  }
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
  assert.equal(decision.action, "new_session");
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

test("named Agent is resolved by the model", async () => {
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
      return { intent: "new_task", target: { kind: "agent", agentId: "buffett" }, confidence: 0.99 };
    }
  }));
  assert.equal(calls, 1);
  assert.deepEqual(decision.target, { kind: "agent", agentId: "buffett" });
  assert.equal(decision.usedModel, true);
});

test("invalid or ambiguous targets clarify while classifier failures fall back", async () => {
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
  assert.equal(failed.reason, "semantic_routing_default");
  assert.deepEqual(failed.target, { kind: "agent", agentId: "default" });
  assert.equal(failed.usedModel, undefined);
});

test("a named target never steers another Agent's focused run", async () => {
  const active = activeRequest();
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "new_task", target: { kind: "agent", agentId: "writer" } }),
    scope: "app", access: appAccess, text: "让Writer助手只做摘要",
    focus: { kind: "agent", agentId: active.agentId, conversationId: active.conversationId, sessionId: active.sessionId },
    activeRequests: [active]
  }));
  assert.deepEqual(decision.target, { kind: "agent", agentId: "writer" });
  assert.equal(decision.action, "new_session");
  assert.equal(decision.mergesIntoRequestId, undefined);
});

test("an ambiguous reference lists the matching conversations even under one Agent", async () => {
  const recentSessions = ["conv-1", "conv-2"].map((conversationId) => ({
    kind: "agent" as const, agentId: "writer", conversationId
  }));
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "ambiguous_session" }),
    scope: "app", access: appAccess, text: "继续刚才的分析", recentSessions
  }));
  assert.equal(decision.action, "clarify");
  assert.deepEqual(decision.clarify?.options.flatMap((option) => option.session ? [option.session] : []), recentSessions);
});

test("an unambiguous unit conversion can use the default assistant during a routing outage", async () => {
  const decision = await routeSuperMomoRequest(context({
    scope: "app", access: appAccess, text: "一公里等于多少米？", classifyWithModel: async () => null
  }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "default" });
});

test("classifier failure continues the focused Agent conversation instead of starting a new one", async () => {
  const focus = { kind: "agent" as const, agentId: "default", conversationId: "conv-latest", sessionId: "conv-latest" };
  const decision = await routeSuperMomoRequest(context({
    scope: "app", access: appAccess, text: "大巴为什么这么便宜？", focus,
    recentRequests: [activeRequest({
      conversationId: focus.conversationId, target: { kind: "agent", agentId: "default" },
      status: "completed", text: "大巴从哪里买票？"
    })],
    classifyWithModel: async () => null
  }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "default" });
  assert.deepEqual(decision.session, focus);
  assert.equal(decision.reason, "routing_failed_continue_focus");
  assert.equal(decision.usedModel, undefined);
  assert.equal(decision.newSession, undefined);
});

test("editing a selected request ignores incidental Agent names in the correction text", async () => {
  const decision = await routeSuperMomoRequest(context({
    scope: "app", access: appAccess, text: "在署名里保留 Writer",
    correction: { requestId: "original", target: { kind: "agent", agentId: "default" } }
  }));
  assert.equal(decision.action, "correct");
  assert.equal(decision.correctionOfRequestId, "original");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "default" });
});

test("classification outages use context state without interpreting words", async () => {
  for (const text of ["什么是光合作用？", "What is photosynthesis?"]) {
    const decision = await routeSuperMomoRequest(context({
      scope: "app", access: appAccess, text, classifyWithModel: async () => null
    }));
    assert.equal(decision.action, "start");
    assert.deepEqual(decision.target, { kind: "agent", agentId: "default" });
  }
  const dependent = await routeSuperMomoRequest(context({
    scope: "app", access: appAccess, text: "What is my account balance?", activeRequests: [activeRequest()], classifyWithModel: async () => null
  }));
  assert.equal(dependent.action, "clarify");
});

test("a general Agent project engineering question is not a project selector", async () => {
  const decision = await routeSuperMomoRequest(context({
    scope: "app",
    access: { ...appAccess, defaultAgentId: "default", agentIds: ["default"] },
    text: "Agent 项目有哪些技术要点和容易掉进去的坑",
    focus: { kind: "project", projectId: "p1", conversationId: "other-project" },
    classifyWithModel: async () => null
  }));
  assert.equal(decision.action, "start");
  assert.deepEqual(decision.target, { kind: "agent", agentId: "default" });
});

test("a general engineering question can select a technical Agent alongside public Project candidates", async () => {
  const decision = await routeSuperMomoRequest(context({
    scope: "app",
    access: { ...appAccess, defaultAgentId: "default", agentIds: ["default", "writer"] },
    text: "Agent 项目有哪些技术要点和容易掉进去的坑",
    classifyWithModel: async (input) => {
      assert.equal(input.projectOptions.length, 2);
      assert.ok(input.allowedTargets.some((target) => target.kind === "agent"));
      return { intent: "new_task", target: { kind: "agent", agentId: "writer" } };
    }
  }));
  assert.deepEqual(decision.target, { kind: "agent", agentId: "writer" });
});

test("an unauthorized explicit project never offers another project or a default execution", async () => {
  const decision = await routeSuperMomoRequest(context({ classifyWithModel: async () => ({ intent: "unknown_project" }), text: "在 Beta 项目里查一下" }));
  assert.equal(decision.reason, "project_not_authorized_or_unknown");
  assert.deepEqual(decision.clarify?.candidateTargets, []);
});

test("semantic continuity reuses the focused conversation only when selected", async () => {
  const focus = { kind: "agent" as const, agentId: "writer", conversationId: "conv-analysis" };
  const base = {
    scope: "app" as const, access: appAccess, focus, recentRequests: [activeRequest({
      conversationId: focus.conversationId, target: { kind: "agent", agentId: "writer" },
      status: "completed", text: "帮我分析长鑫存储和中芯国际"
    })],
    text: "毛利率差距呢？"
  };
  const related = await routeSuperMomoRequest(context({
    ...base, classifyWithModel: async (input) => {
      assert.equal(input.focusedTurns?.[0].user, base.recentRequests[0].text);
      return { intent: "follow_up", confidence: 0.95 };
    }
  }));
  assert.deepEqual(related.session, focus);
  const unrelated = await routeSuperMomoRequest(context({
    ...base, text: "帮我写一份旅行攻略",
    classifyWithModel: async () => ({ intent: "new_task", target: { kind: "agent", agentId: "writer" }, confidence: 0.9 })
  }));
  assert.equal(unrelated.session, undefined);
  const fresh = await routeSuperMomoRequest(context({
    ...base, explicitSession: "new",
    classifyWithModel: async (input) => {
      assert.equal(input.focusedTurns, undefined);
      return { intent: "generic", confidence: 0.9 };
    }
  }));
  assert.equal(fresh.session, undefined);
  assert.equal(fresh.newSession, true);
});

test("reply lookup excludes other operators, sessions, revoked targets, failed and unfinished requests", async () => {
  const reads: string[] = [];
  const focus = { kind: "agent" as const, agentId: "default", conversationId: "conv-1" };
  const source = activeRequest({ id: "ok", status: "completed" });
  let received: ModelClassifyInput | undefined;
  await routeSuperMomoRequest(context({
    focus, recentRequests: [source, { ...source, id: "foreign", operatorId: "other" },
      { ...source, id: "other", conversationId: "elsewhere" },
      { ...source, id: "revoked", target: { kind: "agent", agentId: "writer" } },
      { ...source, id: "failed", status: "failed" }],
    activeRequests: [activeRequest({ firstSendSeq: 2 })],
    readReply: request => { reads.push(request.id); return "final"; },
    classifyWithModel: async value => { received = value; return { intent: "generic" }; }
  }));
  assert.deepEqual(reads, ["ok"]);
  assert.deepEqual(received?.focusedTurns?.map(t => t.assistant), ["final", undefined]);
});

test("explicit target changes never read the old assistant reply", async () => {
  const reads: string[] = [];
  let captured: ModelClassifyInput | undefined;
  const decision = await routeSuperMomoRequest(context({
    access: appAccess, focus: { kind: "agent", agentId: "default", conversationId: "conv-1" },
    recentRequests: [activeRequest({ status: "completed" })],
    explicitTarget: { kind: "agent", agentId: "writer" },
    readReply: request => { reads.push(request.id); return "previous"; },
    classifyWithModel: async input => { captured = input; return { intent: "generic" }; }
  }));
  assert.deepEqual(reads, []);
  assert.equal(captured?.focusedTurns, undefined);
  assert.deepEqual(decision.target, { kind: "agent", agentId: "writer" });
  assert.equal(decision.session, undefined);
});

test("an uncertain project decision asks about the authorized project, never the current Agent", async () => {
  const project = { kind: "project" as const, projectId: "p1" };
  const decision = await routeSuperMomoRequest(context({
    focus: { kind: "agent", agentId: "default", conversationId: "conv-1" },
    recentRequests: [activeRequest({ status: "completed" })],
    classifyWithModel: async () => ({ intent: "clarify", target: project, confidence: 0.4 })
  }));
  assert.deepEqual(decision.clarify?.candidateTargets, [project]);
  assert.match(decision.clarify!.prompt, /项目/);
});

test("a low-confidence project selection clarifies with a default-Agent continue, not project buttons", async () => {
  const focus = { kind: "agent" as const, agentId: "default", conversationId: "conv-1", sessionId: "conv-1" };
  const result = await classifySuperMomoRoute({
    text: "帮我整理一份技术报告",
    defaultAgentId: "default",
    allowedTargets: [{ kind: "agent", agentId: "default" }, { kind: "project", projectId: "p1" }],
    agentOptions: [{ id: "default", name: "Momo" }],
    projectOptions: [{ id: "p1", name: "Alpha UI", description: "项目" }],
    requests: [{ id: "last", status: "completed", firstSendSeq: 1, text: "技术要点", target: { kind: "agent", agentId: "default" } }],
    focusedTurns: [{ id: "last", time: "2026-06-14T20:00:00+08:00", user: "技术要点" }]
  }, { provider: { async decide() { return { level: "new_P1", confidence: 0.35 }; } } });
  assert.equal(result?.intent, "clarify");
  assert.equal(result?.target, undefined);
  assert.equal(result?.clarifySource, "project_ambiguity");
  const decision = await routeSuperMomoRequest(context({
    scope: "app",
    access: { ...appAccess, agentIds: ["default"], projectIds: ["p1"] },
    text: "帮我整理一份技术报告",
    focus,
    recentRequests: [activeRequest({ status: "completed", conversationId: "conv-1", text: "技术要点" })],
    classifyWithModel: async () => result!
  }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "semantic_routing_ambiguous");
  assert.ok(decision.clarify?.options.some((option) => option.id === "continue_default"));
  assert.equal(decision.clarify?.candidateTargets.some((target) => target.kind === "project"), false);
  assert.equal(decision.clarify?.options.some((option) => option.session), false);
});

test("unresolved semantic clarify with a focused conversation offers the exact session only", async () => {
  const focus = { kind: "agent" as const, agentId: "default", conversationId: "conv-1", sessionId: "conv-1" };
  const decision = await routeSuperMomoRequest(context({
    scope: "app",
    access: { ...appAccess, agentIds: ["default", "writer"], projectIds: ["p1"] },
    text: "继续刚才的讨论",
    focus,
    recentRequests: [activeRequest({ status: "completed", conversationId: "conv-1", text: "比较两份计划" })],
    classifyWithModel: async () => ({ intent: "clarify" })
  }));
  assert.equal(decision.action, "clarify");
  assert.equal(decision.reason, "semantic_routing_ambiguous");
  assert.deepEqual(decision.clarify?.options.map((option) => option.id), ["opt_1", "cancel"]);
  assert.equal(decision.clarify?.options[0]?.session?.conversationId, "conv-1");
  assert.equal(decision.clarify?.options.some((option) => option.id === "continue_default"), false);
});

test("explicit fresh target bypasses semantic classification after authorization", async () => {
  let calls = 0;
  const route = await routeSuperMomoRequest(context({ explicitTarget: { kind: "agent", agentId: "default" },
    explicitSession: "new", classifyWithModel: async () => { calls++; return null; } }));
  assert.equal(route.action, "new_session");
  assert.equal(calls, 0);
});
