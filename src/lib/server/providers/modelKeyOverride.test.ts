import test from "node:test";
import assert from "node:assert/strict";
import { AssistantService, overrideSettingsForModelKey } from "./assistantService.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";

test("empty or malformed model key leaves settings untouched", () => {
  const base = structuredClone(defaultRuntimeSettings);
  assert.equal(overrideSettingsForModelKey(base, ""), base);
  assert.equal(overrideSettingsForModelKey(base, undefined), base);
  assert.equal(overrideSettingsForModelKey(base, "garbage"), base);
  assert.equal(overrideSettingsForModelKey(base, "pi|onlyprovider"), base);
});

test("pi model key forces provider mode and model", () => {
  const base = structuredClone(defaultRuntimeSettings);
  const next = overrideSettingsForModelKey(base, "pi|anthropic|claude-haiku-4-5");
  assert.equal(next.providerMode, "pi");
  assert.equal(next.piModelProvider, "anthropic");
  assert.equal(next.piModelName, "claude-haiku-4-5");
  assert.equal(next.modelRouting.textModelKey, "pi|anthropic|claude-haiku-4-5");
  // original untouched
  assert.notEqual(next, base);
});

test("custom model key selects the provider and overrides its default model", () => {
  const base = structuredClone(defaultRuntimeSettings);
  base.customProviders = [
    { id: "cheap", name: "Cheap", enabled: true, baseUrl: "https://x", apiKey: "k", models: [{ id: "small-a", tags: ["text"] }, { id: "small-b", tags: ["text"] }], defaultModel: "small-a", path: "" } as (typeof base.customProviders)[number]
  ];
  const next = overrideSettingsForModelKey(base, "custom|cheap|small-b");
  assert.equal(next.providerMode, "custom");
  assert.equal(next.defaultCustomProviderId, "cheap");
  assert.equal(next.customProviders.find((p) => p.id === "cheap")?.defaultModel, "small-b");
  assert.equal(next.modelRouting.textModelKey, "custom|cheap|small-b");
  // other providers (none here) and base object are untouched
  assert.equal(base.customProviders[0].defaultModel, "small-a");
});

test("AssistantService.reply falls back to modelRouting.textModelKey and resolves built-in provider apiKey when explicit modelKey is empty", async () => {
  const base = structuredClone(defaultRuntimeSettings);
  base.providerMode = "custom";
  base.defaultCustomProviderId = "cli-proxy-api";
  base.piModelProvider = "opencode-go";
  base.piModelName = "deepseek-v4.1-flash";
  base.modelRouting.textModelKey = "pi|opencode-go|deepseek-v4.1-flash";
  base.modelRouting.compactionModelKey = "";
  base.customProviders = [
    {
      id: "cli-proxy-api",
      name: "CliProxyAPI",
      enabled: false,
      baseUrl: "https://example.invalid/v1",
      apiKey: "disabled-key",
      models: [{ id: "m1", tags: ["text"] }],
      defaultModel: "m1",
      path: ""
    } as (typeof base.customProviders)[number],
    {
      id: "opencode-go",
      name: "OpenCode Go",
      enabled: true,
      baseUrl: "",
      apiKey: "built-in-provider-key",
      models: [{ id: "deepseek-v4.1-flash", tags: ["text"] }],
      defaultModel: "deepseek-v4.1-flash",
      path: ""
    } as (typeof base.customProviders)[number]
  ];

  let seenProvider = "";
  let seenModel = "";
  let seenApiKey = "";
  const mockStreamFn = (model: { provider: string; id: string; api: string }, _context: unknown, options?: { apiKey?: string }) => {
    seenProvider = model.provider;
    seenModel = model.id;
    seenApiKey = options?.apiKey ?? "";
    const message = {
      role: "assistant",
      api: model.api,
      provider: model.provider,
      model: model.id,
      stopReason: "stop",
      content: [{ type: "text", text: "{\"noUsefulInformation\":true}" }],
      usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      timestamp: Date.now()
    };
    return {
      async *[Symbol.asyncIterator]() {
        yield { type: "text_delta", contentIndex: 0, delta: "{\"noUsefulInformation\":true}", partial: message };
        yield { type: "done", reason: "stop", message };
      },
      result: async () => message
    };
  };

  const service = new AssistantService(() => base, undefined, undefined, { piStreamFn: mockStreamFn as never });
  const reply = await service.replyWithMeta(
    [{ id: "m-1", conversationId: "c-1", role: "user", content: "hi", createdAt: new Date().toISOString() }],
    "hi",
    "",
    { modelKey: undefined, sessionId: "c-1" }
  );

  assert.equal(seenProvider, "opencode-go");
  assert.equal(seenModel, "deepseek-v4.1-flash");
  assert.equal(seenApiKey, "built-in-provider-key");
  assert.equal(reply.text, "{\"noUsefulInformation\":true}");
  assert.equal(reply.provider, "opencode-go");
  assert.equal(reply.model, "deepseek-v4.1-flash");
});
