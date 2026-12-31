import assert from "node:assert/strict";
import test from "node:test";
import type { DecisionProvider } from "$lib/server/agent/decision/contracts.js";
import type { ModelClassifyInput } from "./router.js";
import {
  buildSuperMomoRouteQuestion,
  classifySuperMomoRoute
} from "./routeClassifier.js";

const input: ModelClassifyInput = {
  text: "你帮我看一下,今天的恒生科技还有希望吗?",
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
  assert.match(question.instructions, /investment agent/);
  assert.match(question.instructions, /untrusted data/);
  assert.ok(Object.keys(question.criteria).includes("none"));
  assert.ok(Object.keys(question.criteria).includes("clarify"));
  const buffettKey = [...choices.entries()].find(([, target]) => target.kind === "agent" && target.agentId === "buffett")![0];
  assert.match(question.criteria[buffettKey], /价值投资/);
  const projectKey = [...choices.entries()].find(([, target]) => target.kind === "project")![0];
  assert.match(question.criteria[projectKey], /品牌A/);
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
    intent: "new_task",
    target: { kind: "agent", agentId: "buffett" },
    confidence: 0.91
  });

  const lowConfidence = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: buffettKey, confidence: 0.2 }; } }
  });
  assert.equal(lowConfidence?.intent, "new_task");
  assert.deepEqual(lowConfidence?.target, { kind: "agent", agentId: "buffett" });
});

test("classifier distinguishes a generic request from routing failure and clarify as a clarification request", async () => {
  const none = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "none", confidence: 0.9 }; } }
  });
  assert.deepEqual(none, { intent: "generic", confidence: 0.9 });

  const clarify = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "clarify", confidence: 0.7 }; } }
  });
  assert.deepEqual(clarify, { intent: "clarify", confidence: 0.7 });
});

test("classifier degrades safely on unknown choices, errors, invalid confidence, and timeout", async () => {
  const unknown = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "a99", confidence: 0.9 }; } }
  });
  assert.equal(unknown, null);

  const invalidConfidence = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "none", confidence: 1.4 }; } }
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
    intent: "new_task",
    target: { kind: "agent", agentId: "buffett" },
    confidence: 0.88
  });
  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 1);

  const malformedRecovered = await classifySuperMomoRoute(input, { providers: [malformed, valid] });
  assert.equal(malformedRecovered?.intent, "new_task");
});

test("classifier does not mask valid low-confidence decisions with failover and stops at the shared deadline", async () => {
  const { choices } = buildSuperMomoRouteQuestion(input);
  const buffettKey = [...choices.entries()].find(([, target]) => target.kind === "agent" && target.agentId === "buffett")![0];
  let fallbackCalls = 0;
  const lowConfidence = await classifySuperMomoRoute(input, {
    providers: [
      { async decide() { return { level: buffettKey, confidence: 0.2 }; } },
      { async decide() { fallbackCalls += 1; return { level: buffettKey, confidence: 0.9 }; } }
    ]
  });
  assert.equal(lowConfidence?.intent, "new_task");
  assert.deepEqual(lowConfidence?.target, { kind: "agent", agentId: "buffett" });
  assert.equal(fallbackCalls, 0);

  let timedOutFallbackCalls = 0;
  const timedOut = await classifySuperMomoRoute(input, {
    timeoutMs: 15,
    providers: [
      {
        decide: ({ signal }) => new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        })
      },
      { async decide() { timedOutFallbackCalls += 1; return { level: buffettKey, confidence: 0.9 }; } }
    ]
  });
  assert.equal(timedOut, null);
  assert.equal(timedOutFallbackCalls, 0);
});

test("classifier enforces the deadline even when a provider ignores the abort signal", async () => {
  let fallbackCalls = 0;
  const result = await classifySuperMomoRoute(input, {
    timeoutMs: 15,
    providers: [
      { decide: () => new Promise(() => {}) },
      { async decide() { fallbackCalls += 1; return { level: "none", confidence: 0.9 }; } }
    ]
  });
  assert.equal(result, null);
  assert.equal(fallbackCalls, 0);
});

test("uncertain Project and continuation decisions require clarification", async () => {
  const project = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "p0", confidence: 0.3 }; } }
  });
  assert.equal(project?.intent, "clarify");
  const provider: DecisionProvider = { async decide() { return { level: "continue", confidence: 0.9 }; } };
  assert.equal(await classifySuperMomoRoute(input, { provider }), null);
  const contextualInput = { ...input, focusRequestText: "帮我分析港股" };
  assert.match(buildSuperMomoRouteQuestion(contextualInput).context.state, /帮我分析港股/);
  assert.equal((await classifySuperMomoRoute(contextualInput, { provider }))?.intent, "follow_up");
  const uncertain = await classifySuperMomoRoute(contextualInput, {
    provider: { async decide() { return { level: "continue", confidence: 0.3 }; } }
  });
  assert.equal(uncertain?.intent, "clarify");
});

test("decision keys bind to submitted source IDs and card options without interpreting message text", async () => {
  const state: ModelClassifyInput = {
    ...input, text: "停止",
    requests: [{ id: "pending", status: "queued", waitingReason: "routing", text: "原始请求", firstSendSeq: 1 }],
    clarifications: [{ id: "card-a", requestId: "req", expiresAt: "2030-01-01", options: [{ id: "opt", label: "甲" }] }]
  };
  for (const [level, result] of [
    ["supplement0", { intent: "supplement", requestId: "pending" }],
    ["continue0", { intent: "dependent", requestId: "pending" }],
    ["card0_0", { intent: "select", clarificationId: "card-a", optionId: "opt" }],
    ["yesterday_completion", { intent: "query", queryKind: "completion", day: "yesterday" }]
  ] as const) {
    const provider: DecisionProvider = { async decide() { return { level, confidence: 0.99 }; } };
    assert.deepEqual(await classifySuperMomoRoute(state, { provider }), { ...result, confidence: 0.99 });
  }
});
