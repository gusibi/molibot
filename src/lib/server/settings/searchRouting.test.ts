import assert from "node:assert/strict";
import test from "node:test";
import { buildSearchRoutingSettings } from "$lib/server/settings/searchRouting.js";
import { sanitizeSearchRoutingSettings } from "$lib/server/settings/sanitize.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { DecisionModelSettings, RuntimeSettings } from "$lib/server/settings/schema.js";

const decisionModel = {
  id: "llm:main",
  name: "Main LLM",
  provider: "llm",
  enabled: true,
  llmModelKey: "custom:test|m1",
  baseUrl: "",
  apiKey: "",
  modelId: "",
  accountId: "",
  apiToken: "",
  llmProvider: ""
} as unknown as DecisionModelSettings;

function baseSettings(): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    adaptiveThinking: {
      ...defaultRuntimeSettings.adaptiveThinking,
      selectedDecisionModelId: "llm:main",
      decisionModels: [decisionModel]
    }
  } as RuntimeSettings;
}

test("search routing update stores per-target switches and shared decision tuning and rejects disabled or missing models", () => {
  const settings = baseSettings();

  const updated = buildSearchRoutingSettings(settings, {
    decisionModelId: "llm:main",
    timeoutMs: 5000,
    minConfidence: 0.75,
    skills: { localEnabled: true, decisionEnabled: true },
    tools: { localEnabled: true, decisionEnabled: true },
    mcp: { localEnabled: false, decisionEnabled: true }
  });
  assert.deepEqual(updated, {
    decisionModelId: "llm:main",
    timeoutMs: 5000,
    minConfidence: 0.75,
    skills: { localEnabled: true, decisionEnabled: true },
    tools: { localEnabled: true, decisionEnabled: true },
    mcp: { localEnabled: false, decisionEnabled: true }
  });

  const followSelected = buildSearchRoutingSettings(settings, {
    decisionModelId: "",
    timeoutMs: 1,
    minConfidence: 2,
    skills: { localEnabled: true, decisionEnabled: false },
    tools: { localEnabled: true, decisionEnabled: false },
    mcp: { localEnabled: true, decisionEnabled: false }
  });
  assert.equal(followSelected.decisionModelId, "");
  assert.equal(followSelected.timeoutMs, 1000);
  assert.equal(followSelected.minConfidence, 1);

  assert.throws(
    () => buildSearchRoutingSettings(settings, {
      decisionModelId: "missing",
      timeoutMs: 5000,
      minConfidence: 0.7,
      skills: { localEnabled: true, decisionEnabled: true },
      tools: { localEnabled: true, decisionEnabled: false },
      mcp: { localEnabled: true, decisionEnabled: false }
    }),
    /Select an enabled decision model/
  );

  const disabledModel = baseSettings();
  disabledModel.adaptiveThinking.decisionModels = [{ ...decisionModel, enabled: false } as DecisionModelSettings];
  assert.throws(
    () => buildSearchRoutingSettings(disabledModel, {
      decisionModelId: "llm:main",
      timeoutMs: 5000,
      minConfidence: 0.7,
      skills: { localEnabled: true, decisionEnabled: true },
      tools: { localEnabled: true, decisionEnabled: false },
      mcp: { localEnabled: true, decisionEnabled: false }
    }),
    /Select an enabled decision model/
  );
});

test("legacy API skill search settings migrate to shared routing without carrying credentials", () => {
  const legacy = {
    local: { enabled: true },
    api: {
      enabled: true,
      provider: "custom:test",
      model: "m1",
      baseUrl: "https://old",
      apiKey: "secret",
      path: "/v1/chat/completions",
      maxTokens: 400,
      temperature: 0,
      timeoutMs: 12000,
      minConfidence: 0.8
    }
  };
  const fallback = defaultRuntimeSettings.searchRouting;
  const migrated = sanitizeSearchRoutingSettings(legacy, fallback);
  assert.deepEqual(migrated, {
    decisionModelId: "",
    timeoutMs: 12000,
    minConfidence: 0.8,
    skills: { localEnabled: true, decisionEnabled: true },
    tools: fallback.tools,
    mcp: fallback.mcp
  });
  assert.equal("api" in migrated, false);
  assert.equal(JSON.stringify(migrated).includes("secret"), false);
});

test("legacy and current search routing settings sanitize booleans, clamp tuning, and keep per-target defaults", () => {
  const fallback = defaultRuntimeSettings.searchRouting;
  const legacy = sanitizeSearchRoutingSettings(
    { local: { enabled: false }, decision: { enabled: "yes", decisionModelId: "  llm:main  ", timeoutMs: 999999, minConfidence: -1 } },
    fallback
  );
  assert.deepEqual(legacy, {
    decisionModelId: "llm:main",
    timeoutMs: 60000,
    minConfidence: 0,
    skills: { localEnabled: false, decisionEnabled: true },
    tools: fallback.tools,
    mcp: fallback.mcp
  });

  const current = sanitizeSearchRoutingSettings({
    decisionModelId: " llm:other ",
    timeoutMs: 50,
    minConfidence: 5,
    skills: { localEnabled: false, decisionEnabled: true },
    tools: { decisionEnabled: true },
    mcp: { localEnabled: false }
  }, fallback);
  assert.deepEqual(current, {
    decisionModelId: "llm:other",
    timeoutMs: 1000,
    minConfidence: 1,
    skills: { localEnabled: false, decisionEnabled: true },
    tools: { localEnabled: fallback.tools.localEnabled, decisionEnabled: true },
    mcp: { localEnabled: false, decisionEnabled: fallback.mcp.decisionEnabled }
  });
});
