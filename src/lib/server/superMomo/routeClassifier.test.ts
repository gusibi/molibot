import assert from "node:assert/strict";
import test from "node:test";
import type { DecisionProvider } from "$lib/server/agent/decision/contracts.js";
import type { ModelClassifyInput } from "./router.js";
import { defaultRuntimeSettings, type RuntimeSettings } from "$lib/server/settings/index.js";
import {
  buildSuperMomoRouteQuestion,
  classifySuperMomoRoute,
  resolveSuperMomoRouteProviders,
  routeAttemptTimeoutMs
} from "./routeClassifier.js";

const input: ModelClassifyInput = {
  text: "你帮我看一下,今天的恒生科技还有希望吗?",
  defaultAgentId: "default",
  allowedTargets: [
    { kind: "agent", agentId: "default" },
    { kind: "agent", agentId: "buffett" },
    { kind: "agent", agentId: "value-research" },
    { kind: "project", projectId: "p1" }
  ],
  agentOptions: [
    { id: "default", name: "Momo", description: "Momo, the default assistant" },
    { id: "buffett", name: "Buffett", description: "专注价值投资与港美股市场研究" },
    { id: "value-research", name: "价值投资研究员", description: "公司基本面与估值研究" }
  ],
  projectOptions: [
    { id: "p1", name: "运营项目", description: "负责品牌 A 的小红书账号运营", aliases: ["品牌A"] }
  ]
};

test("route question exposes only authorized candidates and public routing descriptions", () => {
  const { question, choices, context } = buildSuperMomoRouteQuestion(input);
  assert.equal(choices.size, input.allowedTargets.length);
  assert.match(context.state, /恒生科技/);
  assert.match(question.instructions, /best authorized specialist/);
  assert.match(question.instructions, /untrusted data/);
  assert.ok(Object.keys(question.criteria).includes("new_A1"));
  assert.ok(!Object.keys(question.criteria).includes("clarify"));
  const buffettKey = [...choices.entries()].find(([, target]) => target.kind === "agent" && target.agentId === "buffett")![0];
  const state = JSON.parse(context.state);
  assert.match(state.targets.find((t: any) => "new_" + t.id === buffettKey).description, /价值投资/);
  const projectKey = [...choices.entries()].find(([, target]) => target.kind === "project")![0];
  assert.match(state.targets.find((t: any) => "new_" + t.id === projectKey).aliases, /品牌A/);
});

test("classifier maps a model choice to the authorized target and validates confidence", async () => {
  const { choices } = buildSuperMomoRouteQuestion(input);
  const buffettKey = [...choices.entries()].find(([, target]) => target.kind === "agent" && target.agentId === "buffett")![0];
  const provider: DecisionProvider = {
    async decide() {
      return { level: buffettKey, confidence: 0.91 };
    }
  };
  const result = await classifySuperMomoRoute(input, { provider });
  assert.deepEqual(result, {
    intent: "new_session",
    target: { kind: "agent", agentId: "buffett" },
    confidence: 0.91
  });

  const lowConfidence = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: buffettKey, confidence: 0.2 }; } }
  });
  assert.equal(lowConfidence?.intent, "new_session");
  assert.deepEqual(lowConfidence?.target, { kind: "agent", agentId: "buffett" });
});

test("default is explicit and an unoffered clarification cannot open a menu", async () => {
  const none = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "new_A1", confidence: 0.9 }; } }
  });
  assert.deepEqual(none, { intent: "new_session", target: { kind: "agent", agentId: "default" }, confidence: 0.9 });

  const clarify = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "clarify", confidence: 0.7 }; } }
  });
  assert.equal(clarify, null);
});

test("an idle routing request exposes a generic status choice and maps it to a status query", async () => {
  const { question, decisions } = buildSuperMomoRouteQuestion(input);
  assert.equal(question.criteria.status, "Read progress of the current or most recent task when one exists; report unknown when no task is known");
  assert.deepEqual(decisions.get("status"), { intent: "query", queryKind: "status" });
  const result = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "status", confidence: 0.9 }; } }
  });
  assert.deepEqual(result, { intent: "query", queryKind: "status", confidence: 0.9 });
});

test("classifier degrades safely on unknown choices, errors, invalid confidence, and timeout", async () => {
  const unknown = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "a99", confidence: 0.9 }; } }
  });
  assert.equal(unknown, null);

  const invalidConfidence = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "new_A1", confidence: 1.4 }; } }
  });
  assert.equal(invalidConfidence, null);

  const failed = await classifySuperMomoRoute(input, {
    provider: { async decide() { throw new Error("network error"); } }
  });
  assert.equal(failed, null);

  const timeout = await classifySuperMomoRoute(input, {
    timeoutMs: 10,
    provider: {
      decide: ({ signal }) => new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      })
    }
  });
  assert.equal(timeout, null);
});

test("classifier fails over to the next provider on request errors or malformed choices within one deadline", async () => {
  const { choices } = buildSuperMomoRouteQuestion(input);
  const buffettKey = [...choices.entries()].find(([, target]) => target.kind === "agent" && target.agentId === "buffett")![0];
  let firstCalls = 0;
  let secondCalls = 0;
  const failing: DecisionProvider = {
    async decide() {
      firstCalls += 1;
      throw new Error("HTTP 400");
    }
  };
  const malformed: DecisionProvider = {
    async decide() {
      return { level: "not-a-choice", confidence: 0.99 };
    }
  };
  const valid: DecisionProvider = {
    async decide() {
      secondCalls += 1;
      return { level: buffettKey, confidence: 0.88 };
    }
  };
  assert.deepEqual(await classifySuperMomoRoute(input, { providers: [failing, valid] }), {
    intent: "new_session",
    target: { kind: "agent", agentId: "buffett" },
    confidence: 0.88
  });
  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 1);

  const malformedRecovered = await classifySuperMomoRoute(input, { providers: [malformed, valid] });
  assert.equal(malformedRecovered?.intent, "new_session");
});

test("classifier does not mask valid low-confidence decisions with failover and reserves time for a fallback", async () => {
  const { choices } = buildSuperMomoRouteQuestion(input);
  const buffettKey = [...choices.entries()].find(([, target]) => target.kind === "agent" && target.agentId === "buffett")![0];
  let fallbackCalls = 0;
  const lowConfidence = await classifySuperMomoRoute(input, {
    providers: [
      { async decide() { return { level: buffettKey, confidence: 0.2 }; } },
      { async decide() { fallbackCalls += 1; return { level: buffettKey, confidence: 0.9 }; } }
    ]
  });
  assert.equal(lowConfidence?.intent, "new_session");
  assert.deepEqual(lowConfidence?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(fallbackCalls, 0);

  let timedOutFallbackCalls = 0;
  const timedOut = await classifySuperMomoRoute(input, {
    timeoutMs: 160,
    providers: [
      {
        decide: ({ signal }) => new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        })
      },
      { async decide() { timedOutFallbackCalls += 1; return { level: buffettKey, confidence: 0.9 }; } }
    ]
  });
  assert.equal(timedOut?.intent, "new_session");
  assert.equal(timedOutFallbackCalls, 1);
});

test("classifier switches even if the first provider ignores abort", async () => {
  let fallbackCalls = 0;
  const result = await classifySuperMomoRoute(input, {
    timeoutMs: 160,
    providers: [
      { decide: () => new Promise(() => {}) },
      { async decide() { fallbackCalls += 1; return { level: "new_A1", confidence: 0.9 }; } }
    ]
  });
  assert.equal(result?.intent, "new_session");
  assert.equal(fallbackCalls, 1);
});

test("low-confidence choices fall back to the focused Agent while projects and operations still clarify", async () => {
  const project = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "new_P1", confidence: 0.3 }; } }
  });
  assert.equal(project?.intent, "clarify");
  assert.equal(project?.target, undefined);
  assert.equal(project?.clarifySource, "project_ambiguity");
  const provider: DecisionProvider = { async decide() { return { level: "continue_S1", confidence: 0.9 }; } };
  assert.equal(await classifySuperMomoRoute(input, { provider }), null);
  const contextualInput: ModelClassifyInput = { ...input,
    requests: [{ id: "last", status: "completed", firstSendSeq: 1, text: "帮我分析港股", target: { kind: "project", projectId: "p1" } }],
    focusedTurns: [{ id: "last", time: "2026-06-14T20:00:00+08:00", user: "帮我分析港股" }] };
  assert.match(buildSuperMomoRouteQuestion(contextualInput).context.state, /帮我分析港股/);
  assert.equal((await classifySuperMomoRoute(contextualInput, { provider }))?.intent, "follow_up");
  const uncertain = await classifySuperMomoRoute(contextualInput, {
    provider: { async decide() { return { level: "continue_S1", confidence: 0.3 }; } }
  });
  assert.equal(uncertain?.intent, "clarify");

  const agentFocus = {
    ...input,
    requests: [{ id: "last", status: "completed" as const, firstSendSeq: 1, text: "rwkv 讨论", target: { kind: "agent" as const, agentId: "default" } }],
    focusedTurns: [{ id: "last", time: "2026-06-14T20:00:00+08:00", user: "rwkv 讨论" }]
  };
  const uncertainContinue = await classifySuperMomoRoute(agentFocus, {
    provider: { async decide() { return { level: "continue_S1", confidence: 0.3 }; } }
  });
  assert.equal(uncertainContinue, null);
  const uncertainDefaultNew = await classifySuperMomoRoute(agentFocus, {
    provider: { async decide() { return { level: "new_A1", confidence: 0.46 }; } }
  });
  assert.equal(uncertainDefaultNew, null);
  const lowConfidenceSpecialist = await classifySuperMomoRoute(agentFocus, {
    provider: { async decide() { return { level: "new_A2", confidence: 0.52 }; } }
  });
  assert.deepEqual(lowConfidenceSpecialist, { intent: "new_session", target: { kind: "agent", agentId: "buffett" }, confidence: 0.52 });
});

test("decision keys bind to submitted source IDs and card options without interpreting message text", async () => {
  const state: ModelClassifyInput = {
    ...input, text: "停止",
    requests: [{ id: "pending", status: "queued", waitingReason: "routing", text: "原始请求", firstSendSeq: 1 }],
    clarifications: [{ id: "card-a", requestId: "req", expiresAt: "2030-01-01", options: [{ id: "opt", label: "甲" }] }]
  };
  for (const [level, result] of [
    ["merge_T1", { intent: "supplement", requestId: "pending" }],
    ["continue_T1", { intent: "dependent", requestId: "pending" }],
    ["card0_0", { intent: "select", clarificationId: "card-a", optionId: "opt" }],
    ["recall", { intent: "query", queryKind: "history" }]
  ] as const) {
    const provider: DecisionProvider = { async decide() { return { level, confidence: 0.99 }; } };
    assert.deepEqual(await classifySuperMomoRoute(state, { provider }), { ...result, confidence: 0.99 });
  }
});

test("conversation history lookup is offered and defined before conversational continuity", async () => {
  assert.equal(buildSuperMomoRouteQuestion(input).question.criteria.recall, undefined);
  const history: NonNullable<ModelClassifyInput["history"]> = [{
    target: { kind: "agent", agentId: "default" }, requestId: "prior", lastActiveAt: "2026-06-15T12:00:00Z",
    turns: [{ user: "前一段聊天", time: "2026-06-15T12:00:00Z" }]
  }];
  for (const text of ["帮我找一下前阵子讨论过的几种交通方案", "我曾让你调研过哪些基金"]) {
    const question = buildSuperMomoRouteQuestion({ ...input, text, history }).question;
    assert.match(question.criteria.recall, /conversation history/i);
    assert.ok(question.instructions.indexOf("choose recall") >= 0);
    assert.ok(question.instructions.indexOf("choose recall") < question.instructions.indexOf("First check ALL sessions"));
    const result = await classifySuperMomoRoute({ ...input, text, history }, {
      provider: { async decide() { return { level: "recall", confidence: 0.52 }; } }
    });
    assert.deepEqual(result, { intent: "query", queryKind: "history", confidence: 0.52 });
  }
});

test("low-confidence Agent continuation falls back while operations and projects retain checks", async () => {
  const source = { id: "s", conversationId: "c", firstSendSeq: 1, text: "比较两个方案", status: "completed" as const,
    target: { kind: "agent" as const, agentId: "default" } };
  const state = { ...input, requests: [source], focusedTurns: [{ id: "s", time: "2026-06-14T12:00:00Z", user: source.text, assistant: "第二个便于维护" }] };
  const decide = (value: ModelClassifyInput, level = "continue_S1") =>
    classifySuperMomoRoute(value, { provider: { async decide() { return { level, confidence: 0.2 }; } } });
  assert.equal(await decide(state), null);
  assert.equal(await decide(state, "clarify"), null);
  assert.equal(await decide({ ...state, requests: [source, { ...source, id: "other", conversationId: "d" }] }), null);
  assert.equal((await decide({ ...state, requests: [{ ...source, target: { kind: "project", projectId: "p1" } }] }))?.intent, "clarify");
  const waiting = { ...state, requests: [{ ...source, status: "waiting_approval" as const }] };
  assert.equal((await decide(waiting, "approve_T1"))?.intent, "clarify");
  const running = { ...state, requests: [{ ...source, status: "running" as const }] };
  for (const key of ["correct_T1", "stop_T1", "merge_T1"]) assert.equal((await decide(running, key))?.intent, "clarify");
});

test("focused dialogue preserves formatting, redacts secrets and bounds large exchanges without orphaned replies", () => {
  const user = "请说明\n  第二步";
  const focusedTurns = [{ id: "old", time: "2026-06-14T12:00:00Z", user: "先前一轮", assistant: "旧答案" },
    { id: "new", time: "2026-06-14T13:00:00Z", user, assistant: "password=fixture_value\n" + "结果".repeat(4000) }];
  const { context, question } = buildSuperMomoRouteQuestion({ ...input, focusedTurns,
    requests: [{ id: "new", status: "completed", firstSendSeq: 2, text: user, target: input.allowedTargets[0] }] });
  const turns = JSON.parse(context.state).targets[0].sessions[0].turns;
  assert.equal(turns.length, 1);
  assert.equal(turns[0].user, user);
  assert.ok(turns[0].assistant.length + user.length <= 6000);
  assert.equal(context.truncated, true);
  assert.doesNotMatch(context.state, /fixture_value|旧答案/);
  assert.match(question.instructions, /both user and assistant/);
  assert.match(question.instructions, /even across domains/);
});

test("Jev receives one question with the current owner, full dialogue and relevant records", async () => {
  const { TypeSafeJevProvider } = await import("../agent/decision/jev/typesafe.js");
  const calls: any[] = [];
  const provider = new TypeSafeJevProvider("https://api.typesafe.ai", "test-key", async (_, init) => {
    calls.push(JSON.parse(String(init?.body)));
    return Response.json({ model: "jev-latest", usage: { input_tokens: 24, output_tokens: 5 }, answers: {
      route_target: { type: "choice", choice: "continue_S1", confidence: 0.65, probabilities: { continue_S1: 0.65 } },
    } });
  });
  const user = "明天去博物馆，儿童可以进吗";
  const result = await classifySuperMomoRoute({
    ...input, text: "门票在哪买，最晚几点入场？",
    history: [{ target: { kind: "agent", agentId: "default" }, requestId: "older", lastActiveAt: "2026-06-14T12:00:00Z", turns: [{ time: "2026-06-14T12:00:00Z", user: "预约参观", assistant: "预约流程" }] }],
    requests: [{ id: "s", conversationId: "c", firstSendSeq: 1, text: user, status: "completed",
      target: { kind: "agent", agentId: "default" } }],
    focusedTurns: [{ id: "s", time: "2026-06-15T12:00:00Z", user, assistant: "儿童可以在家长陪同下参观。", secondsAgo: 52 }]
  }, { provider });
  assert.equal(calls.length, 1);
  assert.equal(result?.intent, "follow_up");
  assert.deepEqual(Object.keys(calls[0].questions), ["route_target"]);
  assert.equal(calls[0].state.request, "门票在哪买，最晚几点入场？");
  assert.match(JSON.stringify(calls[0].state), /预约流程/);
  assert.match(JSON.stringify(calls[0].state), /家长陪同/);
  const owner = calls[0].state.targets.find((t: any) => t.isDefault);
  assert.equal(owner.sessions.length, 2);
  assert.equal(owner.sessions[0].current, true);
  assert.equal(owner.sessions[1].turns[0].time, "2026-06-14T12:00:00Z");
  assert.match(calls[0].questions.route_target.instructions, /First check ALL sessions/);
});

test("past requests supply evidence without multiplying routing choices", () => {
  const requests = Array.from({ length: 20 }, (_, i) => ({
    id: String(i), text: "之前的讨论" + i, firstSendSeq: i, conversationId: "c" + i,
    status: "completed" as const, target: { kind: "agent" as const, agentId: "default" }
  }));
  const focus = [{ id: "19", time: "2026-06-15T12:00:00Z", user: "之前的讨论19", assistant: "上一轮的完整回答" }];
  const build = (rows: typeof requests) => buildSuperMomoRouteQuestion({ ...input, requests: rows, focusedTurns: focus });
  const actual = build(requests);
  assert.deepEqual(Object.keys(actual.question.criteria), Object.keys(build(requests.slice(-1)).question.criteria));
  assert.equal("secondary" in actual.question, false);
  assert.doesNotMatch(JSON.stringify(actual.question.criteria), /clarify|subject\d|continue\d|fresh_|yesterday/);
  assert.match(actual.context.state, /上一轮的完整回答/);
});

test("router records sanitized failures and stops after exhausting providers", async () => {
  const outcomes: string[] = [];
  const result = await classifySuperMomoRoute(input, {
    onAttempt: outcome => outcomes.push(outcome),
    providers: [
      { async decide() { throw new Error("HTTP 401 private details"); } },
      { async decide() { return { level: "invalid", confidence: 1 }; } },
      { async decide() { throw new Error("private details"); } }
    ]
  });
  assert.equal(result, null);
  assert.deepEqual(outcomes, ["auth_error", "invalid_response", "error"]);
});

test("caller cancellation aborts the whole chain without calling a backup", async () => {
  const controller = new AbortController();
  let called = false;
  const result = await classifySuperMomoRoute(input, {
    signal: controller.signal,
    providers: [
      { decide: async ({ signal }) => {
        controller.abort();
        assert.equal(signal.aborted, true);
        return { level: "new_A1", confidence: 1 };
      } },
      { async decide() { called = true; return { level: "new_A1", confidence: 1 }; } }
    ]
  });
  assert.equal(result, null);
  assert.equal(called, false);
});

test("a rejected credential cools down across requests without blocking a replacement", async () => {
  let calls = 0;
  const broken: DecisionProvider = { async decide() { calls++; throw new Error("HTTP 401"); } };
  const healthy: DecisionProvider = { async decide() { return { level: "new_A1", confidence: 1 }; } };
  for (let i = 0; i < 2; i++) await classifySuperMomoRoute(input, { providers: [broken, healthy] });
  assert.equal(calls, 1);
  await classifySuperMomoRoute(input, { providers: [{ ...broken }, healthy] });
  assert.equal(calls, 2);
});

test("a configured decision model matching the default text model is not tried twice", async () => {
  const key = "custom|local-test|m1";
  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    modelRouting: { ...defaultRuntimeSettings.modelRouting, textModelKey: key },
    customProviders: [{
      id: "local-test",
      name: "Local test",
      enabled: true,
      protocol: "openai-compatible",
      baseUrl: "https://example.test/v1",
      apiKey: "test-key",
      path: "/chat/completions",
      defaultModel: "m1",
      models: [{ id: "m1", enabled: true, tags: ["text"], supportedRoles: ["system", "user", "assistant", "tool"] }]
    }],
    adaptiveThinking: {
      ...defaultRuntimeSettings.adaptiveThinking,
      decisionModels: [{ id: "llm", provider: "llm", enabled: true, llmModelKey: key }]
    }
  };
  const providers = await resolveSuperMomoRouteProviders(settings);
  assert.equal(providers.length, 1);
});

test("route question exposes currentSession and asks the model to weigh temporal continuity for short replies", () => {
  const { context, question } = buildSuperMomoRouteQuestion({
    ...input,
    focusedTurns: [{ id: "latest", time: "2027-01-01T19:33:19+08:00", user: "我的 molibot 有什么场景可以试试 rwkv 吗", assistant: "你说一声，我就开始。", secondsAgo: 16548 }],
    requests: [{ id: "latest", status: "completed", firstSendSeq: 1, text: "我的 molibot 有什么场景可以试试 rwkv 吗", target: input.allowedTargets[0], conversationId: "c1" }]
  });
  const state = JSON.parse(context.state);
  assert.equal(state.currentSession, "S1");
  assert.match(question.instructions, /secondsSinceLastReply/);
  assert.match(question.instructions, /currentSession/);
  assert.match(question.instructions, /那算了/);
  assert.match(question.instructions, /latest assistant message/);
});

test("bind action keys to profiles in state without promoting profile text to system instructions", () => {
  const { question, context } = buildSuperMomoRouteQuestion(input);
  const { targets } = JSON.parse(context.state);
  for (const target of targets) {
    assert.equal(target.newAction, "new_" + target.id);
    assert.ok(Object.hasOwn(question.criteria, target.newAction));
    assert.ok(!JSON.stringify(question).includes(target.name));
  }
  assert.match(question.criteria.new_A1, /general/i);
  assert.match(question.criteria.new_A2, /specialist/i);
  assert.match(question.criteria.new_P1, /private/i);
});

test("weak agent choices distinguish a majority for independent work from a near tie with continuation", async () => {
  const focus = { ...input,
    requests: [{ id: "last", status: "completed" as const, firstSendSeq: 1, text: "整理访谈", target: input.allowedTargets[0] }],
    focusedTurns: [{ id: "last", time: "2026-06-14T20:00:00+08:00", user: "整理访谈" }]
  };
  const decide = (level: string, probabilities: Record<string, number>) =>
    classifySuperMomoRoute(focus, { provider: { async decide() { return { level, confidence: 0.45, probabilities }; } } });
  assert.equal((await decide("new_A1", { new_A1: 0.51, continue_S1: 0.39, new_P1: 0.1 }))?.intent, "new_session");
  assert.equal(await decide("new_A2", { new_A2: 0.39, continue_S1: 0.35, new_A1: 0.26 }), null);
  assert.equal(await decide("new_A1", { new_A1: 0.46, continue_S1: 0.44, new_A2: 0.1 }), null);
  assert.equal((await decide("new_P1", { new_P1: 0.7, continue_S1: 0.3 }))?.intent, "clarify");
});

test("uncertainty about splitting a topic within the same specialist does not override its new session", async () => {
  const result = await classifySuperMomoRoute({
    ...input, text: "另一家企业的季度营收呢",
    requests: [{ id: "last", status: "completed", firstSendSeq: 1, text: "两家企业估值", target: input.allowedTargets[1] }],
    focusedTurns: [{ id: "last", time: "2026-06-14T20:00:00+08:00", user: "两家企业估值" }]
  }, { provider: { async decide() {
    return { level: "new_A2", confidence: 0.4, probabilities: { new_A2: 0.46, continue_S1: 0.42, new_A1: 0.12 } };
  } } });
  assert.equal(result?.intent, "new_session");
});

test("route attempt budgets keep a usable floor for every remaining provider", () => {
  const first = routeAttemptTimeoutMs(10_000, 4);
  assert.equal(first, 4900);
  const remainingAfterFirst = 10_000 - first;
  assert.equal(routeAttemptTimeoutMs(remainingAfterFirst, 3), 1700);
  assert.equal(routeAttemptTimeoutMs(3400, 2), 1700);
  assert.equal(routeAttemptTimeoutMs(1700, 1), 1700);
  // Small deadlines still divide fairly instead of starving the last backup.
  assert.equal(routeAttemptTimeoutMs(160, 2), 80);
  assert.equal(routeAttemptTimeoutMs(10, 1), 10);
});

test("classifier records per-attempt diagnostics and still fails over through a starved primary", async () => {
  const { choices } = buildSuperMomoRouteQuestion(input);
  const buffettKey = [...choices.entries()].find(([, target]) => target.kind === "agent" && target.agentId === "buffett")![0];
  const details: Array<{ outcome: string; durationMs: number }> = [];
  const hanging: DecisionProvider = {
    decide: ({ signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  };
  let result: Awaited<ReturnType<typeof classifySuperMomoRoute>> = null;
  result = await classifySuperMomoRoute(input, {
    timeoutMs: 400,
    providers: [hanging, hanging, hanging, { async decide() { return { level: buffettKey, confidence: 0.9 }; } }],
    onAttemptDetail: detail => { details.push({ outcome: detail.outcome, durationMs: detail.durationMs }); }
  });
  assert.equal(result?.intent, "new_session");
  assert.deepEqual(details.map(item => item.outcome), ["timeout", "timeout", "timeout", "selected"]);
  assert.ok(details.every(item => item.durationMs >= 0));
});
