import assert from "node:assert/strict";
import test from "node:test";
import {
  findCachedBuiltinLiveModel,
  parseOpencodeLiveModels,
  rememberOpencodeLiveModels,
  resolveBuiltinProviderModel,
  toDiscoveredItemFromLiveModel,
  builtinLiveModelTags
} from "$lib/server/providers/builtinCatalog.js";
import { getPiCatalogModels } from "$lib/server/providers/piRuntime.js";

const livePayload = {
  data: [
    {
      id: "fresh-model",
      name: "Fresh Model",
      type: "chat",
      modalities: { input: ["text", "image"] },
      capabilities: {
        tools: { supported: true },
        reasoning: { supported: true }
      },
      limit: { context: 1_000_000, output: 65_536 },
      recommended_api: "chat-completions",
      api: {
        "chat-completions": {
          compatibility: { reasoning_field: "reasoning_content" }
        }
      }
    },
    {
      id: "fresh-claude",
      name: "Fresh Claude",
      type: "chat",
      modalities: { input: ["text"] },
      capabilities: { tools: { supported: true }, reasoning: { supported: false } },
      limit: { context: 200_000, output: 32_000 },
      recommended_api: "messages",
      api: { messages: {} }
    },
    {
      id: "fresh-embedding",
      name: "Embedding",
      type: "embedding"
    }
  ]
};

test("parses only chat models with their live metadata", () => {
  const models = parseOpencodeLiveModels("opencode-go", livePayload);
  assert.deepEqual(models.map((model) => model.id), ["fresh-model", "fresh-claude"]);

  const fresh = models[0]!;
  assert.equal(fresh.name, "Fresh Model");
  assert.equal(fresh.api, "openai-completions");
  assert.equal(fresh.vision, true);
  assert.equal(fresh.tool, true);
  assert.equal(fresh.reasoning, true);
  assert.equal(fresh.contextWindow, 1_000_000);
  assert.equal(fresh.maxTokens, 65_536);
  assert.equal(fresh.thinkingFormat, "deepseek");

  const claude = models[1]!;
  assert.equal(claude.api, "anthropic-messages");
  assert.equal(claude.reasoning, false);
  assert.equal(claude.thinkingFormat, undefined);
});

test("live models map to discovered item capabilities and tags", () => {
  const model = parseOpencodeLiveModels("opencode-go", livePayload)[0]!;
  assert.deepEqual(builtinLiveModelTags(model), ["text", "vision", "tool"]);
  assert.deepEqual(toDiscoveredItemFromLiveModel(model), {
    id: "fresh-model",
    alias: "Fresh Model",
    tags: ["text", "vision", "tool"],
    contextWindow: 1_000_000,
    thinking: true
  });
});

test("live cache feeds a manually added OpenCode Go model definition", () => {
  const [model] = parseOpencodeLiveModels("opencode-go", livePayload);
  rememberOpencodeLiveModels("opencode-go", [model!]);

  assert.deepEqual(findCachedBuiltinLiveModel("fresh-model"), {
    providerId: "opencode-go",
    model: model!
  });

  const resolved = resolveBuiltinProviderModel("opencode-go", "fresh-model", {
    configured: {
      id: "fresh-model",
      alias: "My Fresh",
      tags: ["text", "vision"],
      contextWindow: 500_000,
      samplingParams: { temperature: 0.3 }
    },
    maxOutputTokens: 16_000
  });
  assert.ok(resolved);
  assert.equal(resolved.provider, "opencode-go");
  assert.equal(resolved.id, "fresh-model");
  assert.equal(resolved.name, "My Fresh");
  assert.equal(resolved.api, "openai-completions");
  assert.equal(resolved.baseUrl, "https://opencode.ai/inference/go/openai/v1");
  assert.equal(resolved.reasoning, true);
  assert.equal(resolved.contextWindow, 500_000);
  assert.equal(resolved.maxTokens, 16_000);
  assert.deepEqual(resolved.input, ["text", "image"]);
  assert.deepEqual(resolved.samplingParams, { temperature: 0.3 });
  assert.equal((resolved.compat as any)?.thinkingFormat, "deepseek");
  assert.equal((resolved.compat as any)?.requiresReasoningContentOnAssistantMessages, true);
});

test("manual models without live metadata use provider API and baseUrl heuristics", () => {
  const claude = resolveBuiltinProviderModel("opencode-go", "claude-brand-new");
  assert.ok(claude);
  assert.equal(claude.api, "anthropic-messages");
  assert.equal(claude.baseUrl, "https://opencode.ai/inference/go/anthropic");

  const gemini = resolveBuiltinProviderModel("opencode", "gemini-brand-new");
  assert.ok(gemini);
  assert.equal(gemini.api, "google-generative-ai");
  assert.equal(gemini.baseUrl, "https://opencode.ai/inference/google/v1beta");

  const gpt = resolveBuiltinProviderModel("opencode", "gpt-brand-new");
  assert.ok(gpt);
  assert.equal(gpt.api, "openai-responses");
  assert.equal(gpt.baseUrl, "https://opencode.ai/inference/openai/v1");
  assert.equal((gpt.compat as any)?.sessionAffinityFormat, "openai-nosession");

  const deepseek = resolveBuiltinProviderModel("opencode-go", "deepseek-brand-new");
  assert.ok(deepseek);
  assert.equal(deepseek.api, "openai-completions");
  assert.equal(deepseek.baseUrl, "https://opencode.ai/inference/go/openai/v1");
});

test("bundled catalog models keep their bundled definition", () => {
  const bundled = getPiCatalogModels("opencode-go")[0]!;
  const resolved = resolveBuiltinProviderModel("opencode-go", bundled.id);
  assert.ok(resolved);
  assert.equal(resolved.id, bundled.id);
  assert.equal(resolved.api, bundled.api);
  assert.equal(resolved.baseUrl, bundled.baseUrl);
  assert.equal(
    resolveBuiltinProviderModel("not-a-builtin-provider", "some-model"),
    null
  );
});
