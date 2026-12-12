import { normalizeContext, getCurrentSystemPrompt, getCurrentTools } from "@earendil-works/pi-ai/utils/transcript";
import assert from "node:assert/strict";
import test from "node:test";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import {
  buildPromptRefreshKey,
  injectExplicitSkillInvocationContext,
  isContextOverflowError,
  isContextOverflowResponse,
  mapUnsupportedDeveloperRole,
  modelStreamRetryConfig,
  moveAnthropicSystemMessagesToTopLevel,
  prepareMessagesForModelContext
} from "$lib/server/agent/core/runnerHelpers.js";

test("explicit Skill invocation persists as a readable Markdown reference without inline control blocks", () => {
  const rendered = injectExplicitSkillInvocationContext(
    "/diagnosing-bugs 修复这个问题",
    [{
      name: "diagnosing-bugs",
      scope: "global",
      filePath: "/workspace/.agents/skills/diagnosing-bugs/SKILL.md",
      baseDir: "/workspace/.agents/skills/diagnosing-bugs",
      aliases: []
    }]
  );

  assert.equal(
    rendered,
    "[$diagnosing-bugs](/workspace/.agents/skills/diagnosing-bugs/SKILL.md) 修复这个问题"
  );
  assert.doesNotMatch(rendered, /\[explicit skill invocation\]|content:\s*\|/);
});

test("unsupported developer role keeps system instructions out of the message transcript", () => {
  const settings: typeof defaultRuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom" as const,
    defaultCustomProviderId: "custom-test",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|custom-test|test-model"
    },
    customProviders: [{
      id: "custom-test",
      name: "Custom Test",
      enabled: true,
      protocol: "openai-compatible" as const,
      baseUrl: "https://example.invalid/v1",
      apiKey: "test-key",
      path: "/chat/completions",
      defaultModel: "test-model",
      models: [{
        id: "test-model",
        enabled: true,
        tags: ["text"],
        supportedRoles: ["system", "user", "assistant", "tool"]
      }]
    }]
  };
  const context = {
    systemPrompt: "Base instructions",
    messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    tools: []
  };

  const mapped = mapUnsupportedDeveloperRole(settings, context);

  assert.equal(mapped.systemPrompt, "Base instructions");
  assert.deepEqual(mapped.messages, context.messages);
  assert.equal(mapped.messages.some((message: { role?: string }) => message.role === "system"), false);
});

test("unsupported developer messages are folded into the top-level system prompt", () => {
  const settings: typeof defaultRuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom" as const,
    defaultCustomProviderId: "custom-test",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|custom-test|test-model"
    },
    customProviders: [{
      id: "custom-test",
      name: "Custom Test",
      enabled: true,
      protocol: "openai-compatible" as const,
      baseUrl: "https://example.invalid/v1",
      apiKey: "test-key",
      path: "/chat/completions",
      defaultModel: "test-model",
      models: [{
        id: "test-model",
        enabled: true,
        tags: ["text"],
        supportedRoles: ["system", "user", "assistant", "tool"]
      }]
    }]
  };
  const context = {
    systemPrompt: "Base instructions",
    messages: [
      { role: "developer", content: "Turn instructions" },
      { role: "user", content: [{ type: "text", text: "hello" }] }
    ],
    tools: []
  };

  const mapped = mapUnsupportedDeveloperRole(settings, context);

  assert.equal(mapped.systemPrompt, "Base instructions\n\nTurn instructions");
  assert.deepEqual(mapped.messages, [context.messages[1]]);
});

test("provider-specific overflow wording is recognized, throttling wording is not", () => {
  // Wording the previous hand-rolled substring list missed entirely.
  assert.equal(isContextOverflowError("Range of input length should be [1, 129024]"), true);
  assert.equal(isContextOverflowError("Your request exceeded model token limit: 131072"), true);
  assert.equal(
    isContextOverflowError("Please reduce the length of the messages or completion"),
    true
  );
  assert.equal(isContextOverflowError("prompt is too long: 213462 tokens > 200000 maximum"), true);

  // Bedrock words throttling as "Too many tokens", which the old list treated as
  // overflow and would have answered with a pointless compaction. pi excludes it
  // by the "Throttling error:" prefix its Bedrock provider formats errors with.
  assert.equal(
    isContextOverflowError("Throttling error: Too many tokens, please wait before trying again."),
    false
  );
  assert.equal(isContextOverflowError("rate limit reached for this model"), false);
  assert.equal(isContextOverflowError("The model is overloaded, try again later"), false);
});

test("silent overflow is detected from usage when the provider reports no error", () => {
  // z.ai style: answers normally with an input that never fit the window.
  const silentStop = {
    role: "assistant",
    content: [{ type: "text", text: "ok" }],
    stopReason: "stop",
    usage: { input: 210000, output: 20, cacheRead: 0, cacheWrite: 0 }
  } as any;
  assert.equal(isContextOverflowResponse(silentStop, 200000), true);

  // MiMo style: input truncated to fill the window, no room left to generate.
  const lengthStop = {
    role: "assistant",
    content: [],
    stopReason: "length",
    usage: { input: 200000, output: 0, cacheRead: 0, cacheWrite: 0 }
  } as any;
  assert.equal(isContextOverflowResponse(lengthStop, 200000), true);

  // A normal answer well inside the window must not trigger compaction.
  const healthy = {
    role: "assistant",
    content: [{ type: "text", text: "ok" }],
    stopReason: "stop",
    usage: { input: 1200, output: 30, cacheRead: 0, cacheWrite: 0 }
  } as any;
  assert.equal(isContextOverflowResponse(healthy, 200000), false);
  assert.equal(isContextOverflowResponse(healthy, undefined), false);
  assert.equal(isContextOverflowResponse(undefined, 200000), false);
});

test("a runtime-authored assistant message cannot reach pi-ai without a usage block", async () => {
  // pi-ai's clampMaxTokensToContext runs inside buildBaseOptions for EVERY api
  // (openai-completions, anthropic-messages, ...), before the request is sent,
  // and its calculateContextTokens dereferences assistant.usage unguarded. The
  // seam is exercised against the vendor module itself so a future pi bump that
  // changes this contract fails here rather than in production.
  const { clampMaxTokensToContext } = await import("@earendil-works/pi-ai/api/simple-options");
  const model = { contextWindow: 200000, maxTokens: 4096 } as any;
  const directEvent = {
    role: "assistant",
    content: [{ type: "text", text: "⏱️ 每日提醒" }],
    timestamp: 2
  } as any;
  const messages = [
    { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 } as any,
    directEvent
  ];

  assert.throws(
    () => clampMaxTokensToContext(model, { systemPrompt: "s", tools: [], messages } as any, 1000),
    /totalTokens/
  );

  const prepared = prepareMessagesForModelContext(messages);
  assert.deepEqual((prepared[1] as any).usage, {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0
  });
  assert.equal(
    clampMaxTokensToContext(model, { systemPrompt: "s", tools: [], messages: prepared } as any, 1000),
    1000
  );
});

test("normalizing usage leaves provider-reported usage and non-assistant messages untouched", () => {
  const provider = {
    role: "assistant",
    content: [{ type: "text", text: "ok" }],
    usage: { input: 12, output: 3, cacheRead: 0, cacheWrite: 0, totalTokens: 15 },
    stopReason: "stop",
    timestamp: 2
  } as any;
  const user = { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 } as any;

  const prepared = prepareMessagesForModelContext([user, provider]);
  assert.equal(prepared[0], user);
  assert.equal(prepared[1], provider);
  assert.equal((prepared[1] as any).usage.totalTokens, 15);
});


test("Anthropic preserves native system and deferred-tool transcript updates", () => {
  const tool = { name: "read", description: "Read a file", parameters: { type: "object" } } as any;
  const context = normalizeContext({ systemPrompt: "Base instructions", messages: [], tools: [tool] });
  context.messages.push({ role: "system", content: [{ type: "text", text: "Later instructions" }], toolsAdded: [{ ...tool, name: "search" }], timestamp: 1 });
  const mapped = moveAnthropicSystemMessagesToTopLevel(context);
  assert.equal(mapped, context);
  assert.equal(getCurrentSystemPrompt(mapped.messages), "Base instructions\n\nLater instructions");
  assert.deepEqual(getCurrentTools(mapped.messages).map((item) => item.name), ["read", "search"]);
});

test("buildPromptRefreshKey is canonical and sensitive to discoverable skills and Mini Apps", () => {
  const emptyDefault = buildPromptRefreshKey(defaultRuntimeSettings, "web", "/tmp/molibot-bot");
  const emptyExplicit = buildPromptRefreshKey(defaultRuntimeSettings, "web", "/tmp/molibot-bot", {
    discoverableSkillNames: [],
    miniApps: []
  });
  assert.equal(emptyDefault, emptyExplicit);

  const skillsA = buildPromptRefreshKey(defaultRuntimeSettings, "web", "/tmp/molibot-bot", {
    discoverableSkillNames: ["beta", "alpha"]
  });
  const skillsB = buildPromptRefreshKey(defaultRuntimeSettings, "web", "/tmp/molibot-bot", {
    discoverableSkillNames: ["alpha", "beta"]
  });
  assert.notEqual(skillsA, emptyDefault);
  assert.equal(skillsA, skillsB);

  const appV1 = buildPromptRefreshKey(defaultRuntimeSettings, "web", "/tmp/molibot-bot", {
    discoverableSkillNames: ["alpha", "beta"],
    miniApps: [{ id: "todo", name: "Todo", description: "List", toolNames: ["add"] }]
  });
  const appV2 = buildPromptRefreshKey(defaultRuntimeSettings, "web", "/tmp/molibot-bot", {
    discoverableSkillNames: ["alpha", "beta"],
    miniApps: [{ id: "todo", name: "Todo", description: "List", toolNames: ["add", "done"] }]
  });
  assert.notEqual(appV1, skillsA);
  assert.notEqual(appV2, appV1);
});

test("every parent generation retries transport failures before output, tools or not", () => {
  const parent = modelStreamRetryConfig({ appRetry: false, origin: "parent" });
  assert.equal(parent.retryTransientBeforeOutput, true);
  assert.equal(parent.transientRetryWindowMs, 45_000);
  assert.equal(parent.maxRetries, 5);

  // A child/subagent generation owns its own recovery; it must not replay here.
  assert.equal(modelStreamRetryConfig({ appRetry: false, origin: "child" }).retryTransientBeforeOutput, false);

  // The desktop app path has its own deadline-based recovery (invokeAppModelWithRetry).
  assert.deepEqual(modelStreamRetryConfig({ appRetry: true, origin: "parent" }), {});
});
