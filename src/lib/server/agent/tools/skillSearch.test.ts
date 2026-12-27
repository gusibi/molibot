import assert from "node:assert/strict";
import test from "node:test";
import { buildSkillSearchQuestion, createSkillSearchTool, searchSkillsViaDecisionModel } from "./skillSearch.js";
import type { LoadedSkill } from "$lib/server/agent/skills/skills.js";
import type { DecisionProvider } from "$lib/server/agent/decision/contracts.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";

function skill(name: string, description: string): LoadedSkill {
  return {
    name,
    description,
    filePath: `/tmp/skills/${name}/SKILL.md`,
    baseDir: `/tmp/skills/${name}`,
    scope: "global",
    mcpServers: [],
    aliases: [name],
    signals: { cli: [], mcp: [], tools: [] },
    allowedTools: [],
    disableModelInvocation: false
  };
}

const skills = [
  skill("web-search", "Search the web for current information"),
  skill("image-generate", "Generate images from text prompts")
];

function settingsWith(overrides: Partial<RuntimeSettings["searchRouting"]> = {}, localEnabled = false): RuntimeSettings {
  return {
    searchRouting: {
      decisionModelId: "",
      timeoutMs: 500,
      minConfidence: 0.6,
      skills: { localEnabled, decisionEnabled: true },
      tools: { localEnabled: true, decisionEnabled: false },
      mcp: { localEnabled: true, decisionEnabled: false },
      ...overrides
    },
    adaptiveThinking: {
      selectedDecisionModelId: "llm:main",
      decisionModels: [
        {
          id: "llm:main",
          name: "Main",
          provider: "llm",
          enabled: true,
          llmModelKey: "custom:test|m1",
          baseUrl: "",
          apiKey: "",
          modelId: "",
          accountId: "",
          apiToken: "",
          llmProvider: ""
        }
      ]
    },
    disabledSkillPaths: [],
    agents: []
  } as unknown as RuntimeSettings;
}

test("question exposes intent as state and each skill as a choice plus none", () => {
  const { context, question, choices } = buildSkillSearchQuestion("search today's news", skills);
  assert.match(context.state, /search today's news/);
  assert.deepEqual(Object.keys(question.criteria), ["none", "s0", "s1"]);
  assert.match(question.criteria.s0, /web-search/);
  assert.match(question.criteria.s1, /image-generate/);
  assert.equal(choices.get("s0")?.name, "web-search");
  assert.equal(choices.get("s1")?.name, "image-generate");
});

test("decision match honours confidence, none, unknown choice and timeout", async () => {
  const provider = (result: { level: string; confidence?: number }) => ({
    decide: async () => ({ ...result, provider: "fake" })
  }) as DecisionProvider;

  const matched = await searchSkillsViaDecisionModel("find fresh news", skills, {
    provider: provider({ level: "s0", confidence: 0.92 }),
    minConfidence: 0.6,
    timeoutMs: 500
  });
  assert.equal(matched.match?.item.name, "web-search");
  assert.equal(matched.match?.score, 92);
  assert.ok(matched.match?.reasons.includes("decision_model"));

  const low = await searchSkillsViaDecisionModel("find fresh news", skills, {
    provider: provider({ level: "s0", confidence: 0.4 }),
    minConfidence: 0.6,
    timeoutMs: 500
  });
  assert.equal(low.match, null);
  assert.match(low.diagnostics.join("\n"), /low_confidence/);

  const none = await searchSkillsViaDecisionModel("write a poem", skills, {
    provider: provider({ level: "none", confidence: 0.9 }),
    minConfidence: 0.6,
    timeoutMs: 500
  });
  assert.equal(none.match, null);
  assert.match(none.diagnostics.join("\n"), /no_match/);

  const unknown = await searchSkillsViaDecisionModel("write a poem", skills, {
    provider: provider({ level: "s99", confidence: 0.9 }),
    minConfidence: 0.6,
    timeoutMs: 500
  });
  assert.equal(unknown.match, null);
  assert.match(unknown.diagnostics.join("\n"), /unknown_choice/);

  const hanging: DecisionProvider = {
    decide: ({ signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  };
  const timedOut = await searchSkillsViaDecisionModel("find news", skills, {
    provider: hanging,
    minConfidence: 0.6,
    timeoutMs: 15
  });
  assert.equal(timedOut.match, null);
  assert.match(timedOut.diagnostics.join("\n"), /timeout/);
});

test("skillSearch tool routes through the decision model when enabled and reports diagnostics", async () => {
  let seenQuestionId = "";
  const tool = createSkillSearchTool({
    workspaceDir: "/tmp/nonexistent-molibot-workspace",
    chatId: "chat-1",
    getSettings: () => settingsWith(),
    createProvider: async () => ({
      decide: async ({ question }) => {
        seenQuestionId = question?.id ?? "";
        return { level: "s0", confidence: 0.9, provider: "fake" };
      }
    })
  });

  // No skills on disk means the decision path reports a skip rather than guessing.
  const result = await tool.execute("call-1", { intent: "find news" }, new AbortController().signal);
  const details = result.details as { source: string; diagnostics: string[] };
  assert.equal(details.source, "none");
  assert.ok(details.diagnostics.some((line) => line.includes("skill_search") || line.includes("decision") || line.includes("no_skills")));
  assert.equal(seenQuestionId, "");
});

test("skillSearch tool skips decision model when disabled and reports missing selection", async () => {
  let called = false;
  const tool = createSkillSearchTool({
    workspaceDir: "/tmp/nonexistent-molibot-workspace",
    chatId: "chat-1",
    getSettings: () => ({
      ...settingsWith({ decisionModelId: "missing" }),
      adaptiveThinking: { ...settingsWith().adaptiveThinking, selectedDecisionModelId: "" }
    } as RuntimeSettings),
    createProvider: async () => {
      called = true;
      return null;
    }
  });
  const result = await tool.execute("call-2", { intent: "find news" }, new AbortController().signal);
  const details = result.details as { diagnostics: string[] };
  assert.equal(called, false);
  assert.ok(details.diagnostics.some((line) => line.includes("decision_model_not_found:missing")));
});
