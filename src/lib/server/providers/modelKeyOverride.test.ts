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

test("background replies use the text model and Pi sends the OpenCode session header", async (t) => {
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

  const jsonReply = JSON.stringify({ noUsefulInformation: true });
  const requests: Array<{ sessionId: string | null; authorization: string | null }> = [];
  t.mock.method(globalThis, "fetch", async (_input: unknown, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const sessionId = headers.get("x-opencode-session");
    requests.push({ sessionId, authorization: headers.get("authorization") });
    if (!sessionId) {
      return new Response(JSON.stringify({ error: { type: "MissingSessionID" } }), { status: 400 });
    }
    const chunks = [
      { id: "fixture", choices: [{ index: 0, delta: { content: jsonReply }, finish_reason: null }] },
      { id: "fixture", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }
    ];
    return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" }
    });
  });

  const service = new AssistantService(() => base);
  const reply = await service.replyWithMeta(
    [{ id: "m-1", conversationId: "c-1", role: "user", content: "hi", createdAt: new Date().toISOString() }],
    "hi",
    "",
    { modelKey: undefined, sessionId: "c-1" }
  );

  assert.deepEqual(requests, [{ sessionId: "c-1", authorization: "Bearer built-in-provider-key" }]);
  assert.equal(reply.text, jsonReply);
  assert.equal(reply.provider, "opencode-go");
  assert.equal(reply.model, "deepseek-v4.1-flash");
});
