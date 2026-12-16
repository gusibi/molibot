import assert from "node:assert/strict";
import test from "node:test";
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import { convertMessages } from "@earendil-works/pi-ai/api/openai-completions";
import { defaultRuntimeSettings, type RuntimeSettings } from "$lib/server/settings/index.js";
import { resolveSttTarget } from "$lib/server/agent/routing/stt.js";
import {
  applyAgentModelRoutingOverride,
  applyTurnModelOverride,
  resolveApiKeyForModel,
  resolveCustomModel,
  resolveModelSelection
} from "$lib/server/agent/routing/modelRouting.js";

function settingsWithProviders(patch: Partial<RuntimeSettings>): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    ...patch,
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      ...(patch.modelRouting ?? {})
    },
    modelFallback: {
      ...defaultRuntimeSettings.modelFallback,
      ...(patch.modelFallback ?? {})
    },
    customProviders: patch.customProviders ?? []
  };
}

test("STT route ignores disabled providers", () => {
  const settings = settingsWithProviders({
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      sttModelKey: "custom|disabled-stt|stt-a"
    },
    customProviders: [
      {
        id: "disabled-stt",
        name: "Disabled STT",
        enabled: false,
        baseUrl: "https://stt.example/v1",
        apiKey: "stt-key",
        path: "/audio/transcriptions",
        defaultModel: "stt-a",
        models: [
          { id: "stt-a", enabled: true, tags: ["stt"], supportedRoles: ["system", "user", "assistant", "tool"] }
        ]
      }
    ]
  });

  assert.equal(resolveSttTarget(settings), null);
});

function settingsWithBoundAgent(agentModelRouting: RuntimeSettings["agents"][number]["modelRouting"]): RuntimeSettings {
  return settingsWithProviders({
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "pi|anthropic|global-text",
      sttModelKey: "pi|openai|global-stt",
      subagentModelKey: "pi|anthropic|global-subagent"
    },
    agents: [{ id: "moli", name: "Moli", description: "", enabled: true, modelRouting: agentModelRouting }],
    channels: {
      telegram: {
        instances: [
          { id: "bot-1", name: "Bot 1", enabled: true, agentId: "moli", credentials: {}, allowedChatIds: [] }
        ]
      }
    }
  });
}

test("agent override replaces only the routes it sets, leaving others on global", () => {
  const settings = settingsWithBoundAgent({ textModelKey: "custom|p1|agent-text", sttModelKey: "custom|p1|agent-stt" });
  const merged = applyAgentModelRoutingOverride(settings, "telegram", "bot-1");

  assert.equal(merged.modelRouting.textModelKey, "custom|p1|agent-text");
  assert.equal(merged.modelRouting.sttModelKey, "custom|p1|agent-stt");
  // Non-overridable routes stay global.
  assert.equal(merged.modelRouting.subagentModelKey, "pi|anthropic|global-subagent");
  // global settings object is not mutated
  assert.equal(settings.modelRouting.textModelKey, "pi|anthropic|global-text");
});

test("turn model override changes only text routing without mutating shared settings", () => {
  const settings = settingsWithProviders({ modelRouting: { ...defaultRuntimeSettings.modelRouting, textModelKey: "pi|anthropic|global" } });
  const overridden = applyTurnModelOverride(settings, "custom|project|local");
  assert.equal(overridden.modelRouting.textModelKey, "custom|project|local");
  assert.equal(settings.modelRouting.textModelKey, "pi|anthropic|global");
  assert.equal(overridden.modelRouting.sttModelKey, settings.modelRouting.sttModelKey);
  assert.equal(applyTurnModelOverride(settings, ""), settings);
});

test("agent override is a pass-through when bot is unmapped or agent has no override", () => {
  const noOverride = settingsWithBoundAgent(undefined);
  assert.equal(applyAgentModelRoutingOverride(noOverride, "telegram", "bot-1"), noOverride);

  const mapped = settingsWithBoundAgent({ textModelKey: "custom|p1|agent-text" });
  // unknown botId -> no agent resolved -> same reference back
  assert.equal(applyAgentModelRoutingOverride(mapped, "telegram", "unknown-bot"), mapped);
});

test("custom model compat disables developer messages when the model role definition omits developer", () => {
  const provider: RuntimeSettings["customProviders"][number] = {
    id: "openai-compatible",
    name: "OpenAI compatible",
    enabled: true,
    baseUrl: "https://example.test/v1",
    apiKey: "test-key",
    path: "/chat/completions",
    defaultModel: "system-only",
    models: [
      {
        id: "system-only",
        enabled: true,
        tags: ["text"],
        supportedRoles: ["system", "user", "assistant", "tool"]
      }
    ]
  };

  const compat = resolveCustomModel(provider, "system-only").compat;
  assert.ok(compat && "supportsDeveloperRole" in compat);
  assert.equal(compat.supportsDeveloperRole, false);
});

test("custom model compat enables developer messages only when the model role definition includes developer", () => {
  const provider: RuntimeSettings["customProviders"][number] = {
    id: "openai-compatible",
    name: "OpenAI compatible",
    enabled: true,
    baseUrl: "https://example.test/v1",
    apiKey: "test-key",
    path: "/chat/completions",
    defaultModel: "developer-capable",
    models: [
      {
        id: "developer-capable",
        enabled: true,
        tags: ["text"],
        supportedRoles: ["system", "user", "assistant", "tool", "developer"]
      }
    ]
  };

  const compat = resolveCustomModel(provider, "developer-capable").compat;
  assert.ok(compat && "supportsDeveloperRole" in compat);
  assert.equal(compat.supportsDeveloperRole, true);
});

test("pi serializes the top-level prompt with the role declared by each custom model", () => {
  const provider: RuntimeSettings["customProviders"][number] = {
    id: "openai-compatible",
    name: "OpenAI compatible",
    enabled: true,
    baseUrl: "https://example.test/v1",
    apiKey: "test-key",
    path: "/chat/completions",
    defaultModel: "system-only",
    models: [
      {
        id: "system-only",
        enabled: true,
        tags: ["text"],
        supportedRoles: ["system", "user", "assistant", "tool"]
      },
      {
        id: "developer-capable",
        enabled: true,
        tags: ["text"],
        supportedRoles: ["system", "user", "assistant", "tool", "developer"]
      }
    ]
  };
  const context = normalizeContext({ systemPrompt: "Follow the instructions.", messages: [] });
  const systemModel = resolveCustomModel(provider, "system-only");
  const developerModel = resolveCustomModel(provider, "developer-capable");

  assert.equal(convertMessages(systemModel, context, systemModel.compat as any)[0]?.role, "system");
  assert.equal(convertMessages(developerModel, context, developerModel.compat as any)[0]?.role, "developer");
});

test("a built-in provider's settings row cannot override pi's own transport", () => {
  // Shape that Settings actually saves for a built-in provider: the OpenAI
  // defaults, with the baseUrl/path the UI says will be ignored.
  const model = resolveCustomModel(
    {
      id: "kimi-coding",
      name: "[Built-in] kimi-coding",
      enabled: true,
      protocol: "openai-compatible",
      baseUrl: "",
      apiKey: "",
      path: "/v1/chat/completions",
      defaultModel: "kimi-for-coding",
      models: [{ id: "kimi-for-coding", tags: ["text"], enabled: true, supportedRoles: [] }]
    } as any,
    "kimi-for-coding"
  );

  // Assembling from the row produced api "openai-completions" and baseUrl "/v1",
  // which failed isBuiltinModel and bypassed the credential-resolving path.
  // pi 1.3.0 moved kimi-coding to OpenAI Chat Completions at …/coding/v1.
  assert.equal(model.api, "openai-completions");
  assert.equal(model.baseUrl, "https://api.kimi.com/coding/v1");
  assert.equal(model.provider, "kimi-coding");
});

test("an unknown model on a built-in provider still falls back to the configured shape", () => {
  const model = resolveCustomModel(
    {
      id: "kimi-coding",
      name: "kimi",
      enabled: true,
      protocol: "openai-compatible",
      baseUrl: "https://example.test",
      apiKey: "k",
      path: "/v1/chat/completions",
      defaultModel: "not-in-catalog",
      models: [{ id: "not-in-catalog", tags: ["text"], enabled: true, supportedRoles: [] }]
    } as any,
    "not-in-catalog"
  );

  assert.equal(model.api, "openai-completions");
  assert.equal(model.id, "not-in-catalog");
});

test("a manually added model on a built-in provider resolves through the built-in transport", () => {
  const provider = {
    id: "opencode-go",
    name: "OpenCode Go",
    enabled: true,
    protocol: "openai-compatible",
    baseUrl: "",
    apiKey: "saved-key",
    path: "/v1/chat/completions",
    defaultModel: "brand-new-model",
    models: [{
      id: "brand-new-model",
      alias: "Brand New",
      tags: ["text"],
      contextWindow: 300_000,
      enabled: true,
      supportedRoles: ["system", "user", "assistant", "tool"]
    }]
  } as any;

  for (const key of ["pi|opencode-go|brand-new-model", "custom|opencode-go|brand-new-model"]) {
    const settings = settingsWithProviders({
      modelRouting: { ...defaultRuntimeSettings.modelRouting, textModelKey: key },
      customProviders: [provider]
    });
    const selection = resolveModelSelection(settings);
    assert.equal(selection.source, "pi");
    assert.equal(selection.providerId, "opencode-go");
    assert.equal(selection.modelId, "brand-new-model");
    assert.equal(selection.model.name, "Brand New");
    assert.equal(selection.model.contextWindow, 300_000);
    assert.equal(selection.model.baseUrl, "https://opencode.ai/inference/go/openai/v1");
    assert.equal(selection.configuredModel?.id, "brand-new-model");
  }
});

test("resolveApiKeyForModel prefers the provider row key and falls back to provider auth", async () => {
  const settings = settingsWithProviders({
    customProviders: [{
      id: "opencode-go",
      name: "OpenCode Go",
      enabled: true,
      baseUrl: "",
      apiKey: "saved-key",
      defaultModel: "fresh",
      models: [{ id: "fresh", tags: ["text"], enabled: true, supportedRoles: [] }]
    }] as any
  });
  const model = resolveModelSelection({
    ...settings,
    modelRouting: { ...settings.modelRouting, textModelKey: "pi|opencode-go|fresh" }
  }).model;
  assert.equal(await resolveApiKeyForModel(model, settings), "saved-key");

  const emptySettings = settingsWithProviders({
    customProviders: [{
      id: "opencode-go",
      name: "OpenCode Go",
      enabled: true,
      baseUrl: "",
      apiKey: "",
      defaultModel: "fresh",
      models: [{ id: "fresh", tags: ["text"], enabled: true, supportedRoles: [] }]
    }] as any
  });
  const fallback = await resolveApiKeyForModel(model, emptySettings);
  assert.equal(typeof fallback === "string" || fallback === undefined, true);
});

test("a custom model carries request sampling parameters into Pi", () => {
  const model = resolveCustomModel(
    {
      id: "vllm",
      name: "vLLM",
      enabled: true,
      protocol: "openai-compatible",
      baseUrl: "https://example.test",
      apiKey: "k",
      path: "/v1/chat/completions",
      defaultModel: "reasoning-model",
      models: [{
        id: "reasoning-model",
        tags: ["text"],
        enabled: true,
        supportedRoles: ["system", "user", "assistant", "tool"],
        samplingParams: { top_p: 0.9, min_p: 0.05 }
      }]
    },
    "reasoning-model"
  );

  assert.deepEqual(model.samplingParams, { top_p: 0.9, min_p: 0.05 });
});
