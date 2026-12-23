import assert from "node:assert/strict";
import test from "node:test";
import { buildSkillSearchSettings } from "$lib/server/skills/searchSettings.js";
import { flattenSkillFrontmatter } from "$lib/server/skills/frontmatterView.js";
import { sanitizeSkillSearchSettings } from "$lib/server/settings/sanitize.js";
import type { DecisionModelSettings, RuntimeSettings } from "$lib/server/settings/schema";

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

function baseSettings(skillSearch?: Partial<RuntimeSettings["skillSearch"]>): RuntimeSettings {
  return {
    skillSearch: {
      local: { enabled: false },
      decision: {
        enabled: false,
        decisionModelId: "",
        timeoutMs: 8000,
        minConfidence: 0.6,
        ...skillSearch?.decision
      },
      ...skillSearch,
      ...(skillSearch?.decision ? { decision: { ...skillSearch.decision, enabled: skillSearch.decision.enabled ?? false } } : {})
    },
    adaptiveThinking: {
      decisionModels: [decisionModel]
    }
  } as unknown as RuntimeSettings;
}

test("skill search update stores local and decision settings and rejects disabled or missing models", () => {
  const settings = baseSettings();

  const updated = buildSkillSearchSettings(settings, {
    localEnabled: true,
    decisionEnabled: true,
    decisionModelId: "llm:main",
    timeoutMs: 5000,
    minConfidence: 0.75
  });
  assert.deepEqual(updated, {
    local: { enabled: true },
    decision: {
      enabled: true,
      decisionModelId: "llm:main",
      timeoutMs: 5000,
      minConfidence: 0.75
    }
  });

  const followSelected = buildSkillSearchSettings(settings, {
    localEnabled: true,
    decisionEnabled: true,
    decisionModelId: "",
    timeoutMs: 1,
    minConfidence: 2
  });
  assert.equal(followSelected.decision.decisionModelId, "");
  assert.equal(followSelected.decision.timeoutMs, 1000);
  assert.equal(followSelected.decision.minConfidence, 1);

  assert.throws(
    () => buildSkillSearchSettings(settings, {
      localEnabled: true,
      decisionEnabled: true,
      decisionModelId: "missing",
      timeoutMs: 5000,
      minConfidence: 0.7
    }),
    /Select an enabled decision model/
  );

  const disabledModel = baseSettings();
  disabledModel.adaptiveThinking.decisionModels = [{ ...decisionModel, enabled: false } as DecisionModelSettings];
  assert.throws(
    () => buildSkillSearchSettings(disabledModel, {
      localEnabled: true,
      decisionEnabled: true,
      decisionModelId: "llm:main",
      timeoutMs: 5000,
      minConfidence: 0.7
    }),
    /Select an enabled decision model/
  );
});

test("legacy API skill search settings migrate to decision settings without carrying credentials", () => {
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
  const fallback = baseSettings().skillSearch;
  const migrated = sanitizeSkillSearchSettings(legacy, fallback);
  assert.deepEqual(migrated, {
    local: { enabled: true },
    decision: {
      enabled: true,
      decisionModelId: "",
      timeoutMs: 12000,
      minConfidence: 0.8
    }
  });
  assert.equal("api" in migrated, false);
  assert.equal(JSON.stringify(migrated).includes("secret"), false);

  const clamped = sanitizeSkillSearchSettings(
    { decision: { enabled: "yes", decisionModelId: "  llm:main  ", timeoutMs: 999999, minConfidence: -1 } },
    fallback
  );
  assert.deepEqual(clamped.decision, {
    enabled: true,
    decisionModelId: "llm:main",
    timeoutMs: 60000,
    minConfidence: 0
  });
});

test("frontmatter display expands nested maps to dotted keys and keeps scalars", () => {
  const rows = flattenSkillFrontmatter({
    name: "pdf",
    description: "Work with PDFs",
    metadata: JSON.stringify({ openclaw: { emoji: "📄" } }),
    aliases: JSON.stringify(["doc", "paper"])
  });

  assert.deepEqual(rows, [
    { key: "name", value: "pdf" },
    { key: "description", value: "Work with PDFs" },
    { key: "metadata.openclaw.emoji", value: "📄" },
    { key: "aliases", value: "doc, paper" }
  ]);
});
