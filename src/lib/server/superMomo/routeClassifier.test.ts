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
  assert.equal(lowConfidence, null);
});

test("classifier treats none as no semantic match and clarify as a clarification request", async () => {
  const none = await classifySuperMomoRoute(input, {
    provider: { async decide() { return { level: "none", confidence: 0.9 }; } }
  });
  assert.equal(none, null);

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
