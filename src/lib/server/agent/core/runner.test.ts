import { getCurrentSystemPrompt, getCurrentTools, createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { nativeNestedToolCallId } from "../durable/piInvocation.js";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { applyAssistantStreamEvent } from "$lib/server/agent/core/assistantStream.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { MomRunner, resolveSessionWorkingDir } from "$lib/server/agent/core/runner.js";
import { resolveApiKeyForModel, resolveModelSelection } from "$lib/server/agent/routing/modelRouting.js";
import { decideVisionRouting } from "$lib/server/agent/routing/mediaFallback.js";
import { RunnerPool, snapshotAllRuntimeRuns } from "$lib/server/agent/core/runnerPool.js";
import { PiPreparationRecoveryError } from "$lib/server/agent/durable/piPreparationEffects.js";
import type { MomContext } from "$lib/server/agent/core/types.js";
import { SqliteTraceStore } from "$lib/server/agent/hooks/traceStore.js";

const nativeTestLifecycle = {
  messagesAddedSince: function(this: { state: { messages: unknown[] } }, checkpoint: unknown[]) { return this.state.messages.slice(checkpoint.length); },
  startTurn: () => {}, bindRun: () => {}, close: async () => {}, sourceIdFor: () => undefined, toolOriginFor: () => undefined, steer: () => true,
  replaceContext: async function(this: { state: { messages: unknown[] } }, messages: unknown[]) { this.state.messages = messages; }
};

const runnerTestWorkspace = mkdtempSync(join(tmpdir(), "molibot-runner-workspace-"));
test.after(() => rmSync(runnerTestWorkspace, { recursive: true, force: true }));

function createRunnerTestSettings(): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    providerMode: "custom",
    defaultCustomProviderId: "runner-test",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|runner-test|fake-model"
    },
    customProviders: [
      {
        id: "runner-test",
        name: "Runner Test",
        enabled: true,
        protocol: "openai-compatible",
        baseUrl: "https://example.invalid/v1",
        apiKey: "test-key",
        path: "/chat/completions",
        defaultModel: "fake-model",
        models: [
          {
            id: "fake-model",
            enabled: true,
            tags: ["text"],
            supportedRoles: ["system", "user", "assistant", "tool", "developer"]
          }
        ]
      }
    ]
  };
}

test("a failed candidate cannot complete through leftover window text", () => {
  const source = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");
  // The attempt window must be anchored on the checkpoint array. A captured
  // index goes stale when refresh() rebases the array, and a window landing in
  // history made a previous turn's reply read as this attempt's answer
  // (2026-10-18, failover stopped at candidate 2 of 21).
  assert.match(source, /this\.agent\.messagesAddedSince\(beforeAttempt\)/);
  // The error branch must drop candidateFinalText when no tools ran — otherwise
  // the candidate-loop success check reads the leftover text as a completed
  // answer and never advances to the next candidate.
  assert.match(source, /if \(!attemptExecutedTools\) candidateFinalText = "";[\s\S]{0,120}if \(decision\.kind === "retryable_error"\)/);
  // Attempts that ran tools keep their text: it is the best partial answer the
  // run may still deliver without replaying side effects.
  assert.match(source, /A failed attempt owns no final answer/);
});

test("runtime corrective notices steer the active tool loop instead of queuing a post-completion reply", () => {
  const source = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");
  for (const notice of [
    "buildRepeatedToolFailureNotice",
    "TOOL_FAILURE_BUDGET_RUNTIME_NOTICE",
    "SUBAGENT_DELEGATION_RUNTIME_NOTICE"
  ]) {
    const match = source.match(new RegExp(`this\\.agent\\.(steer|followUp)\\(\\{[\\s\\S]{0,500}?${notice}`));
    assert.equal(match?.[1], "steer", `${notice} must be injected before the next model turn`);
  }
});

test("a Mini App pseudo-call recovers the reply in place and never replays the tool", () => {
  const source = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");
  const branch = source.slice(
    source.indexOf("const leakedTool = describesPseudoToolCall"),
    source.indexOf("// An @app turn that ran no tool")
  );
  assert.ok(branch.length > 0, "the pseudo-call recovery branch must exist");
  // It runs only after tools executed, so it must repair rather than retry:
  // rolling back and re-prompting would fire the side effect a second time.
  assert.ok(
    !/rollbackAttempt\(\)/.test(branch) && !/continue;/.test(branch),
    "recovery must not roll back or retry an attempt whose tools already ran"
  );
  assert.ok(
    /candidateFinalText = recovered/.test(branch),
    "the recovered tool result must replace the leaked pseudo-call"
  );
  const guard = source.slice(
    source.indexOf("// The same habit, after the call actually happened"),
    source.indexOf("const leakedTool = describesPseudoToolCall")
  );
  assert.ok(
    /\battemptExecutedTools\b/.test(guard) && !/!attemptExecutedTools/.test(guard),
    "the branch must be gated on tools having executed, not on zero tools"
  );
});

test("the Mini App reply-shape instruction stays domain-agnostic", () => {
  const source = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");
  const instruction = source
    .split("\n")
    .find((line) => line.includes("Close the turn with a short reply written for the user"));
  assert.ok(instruction, "the @app runtime instructions must state the reply shape");
  // Any app may be routed here, so the rule cannot name one app's fields.
  for (const domainWord of ["amount", "category", "expense", "todo", "date", "note"]) {
    assert.ok(
      !new RegExp(`\\b${domainWord}\\b`, "i").test(instruction),
      `reply-shape instruction must not name the ${domainWord} field of one app`
    );
  }
  assert.ok(
    /tool names|parameter names|internal identifiers/i.test(instruction),
    "the instruction must forbid leaking tool syntax into the reply"
  );
});

test("Plan mode tells the model to delegate substantial analysis only to read-only subagents", () => {
  const source = readFileSync(new URL("../prompts/modeInstructions.ts", import.meta.url), "utf8");
  const instruction = source
    .split("\n")
    .find((line) => line.includes("This Session is in Plan mode"));

  assert.ok(instruction);
  assert.match(instruction, /substantial codebase investigation/i);
  assert.match(instruction, /scout.*planner/i);
  assert.doesNotMatch(instruction, /worker/i);
  // The runner must render these instructions per attempt, not bake them into
  // a persisted prompt.
  const runnerSource = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");
  assert.match(runnerSource, /permissionModeInstructionsFor\(permissionMode\)/);
  assert.doesNotMatch(runnerSource, /This Session is in Plan mode/);
});

test("resolveSessionWorkingDir uses project root only for project runs", () => {
  assert.equal(resolveSessionWorkingDir(undefined, "/tmp/scratch"), "/tmp/scratch");
  assert.equal(resolveSessionWorkingDir({
    id: "wiki",
    name: "Wiki",
    rootPath: "/tmp/wiki",
    scratchDir: "/tmp/scratch"
  }, "/tmp/scratch"), "/tmp/wiki");
});

function createRunnerTestMemory() {
  return {
    syncExternalMemories: async () => {},
    createProfileTurnSnapshot: async () => ({ fingerprint: "profile", items: [] }),
    createPromptSnapshot: async () => ({
      createdAt: new Date().toISOString(),
      fingerprint: "test",
      query: "hello",
      promptText: "(memory)",
      selected: [],
      longTerm: [],
      daily: []
    })
  };
}

function createRunnerContext(text: string) {
  return {
    channel: "telegram",
    workspaceDir: process.cwd(),
    chatDir: process.cwd(),
    message: {
      chatId: "chat-1",
      chatType: "private",
      messageId: Date.now(),
      userId: "user-1",
      text,
      ts: new Date().toISOString(),
      attachments: [],
      imageContents: []
    },
    respond: async () => {},
    replaceMessage: async () => {},
    respondInThread: async () => {},
    setTyping: async () => {},
    setWorking: async () => {},
    deleteMessage: async () => {},
    uploadFile: async () => {}
  } as any;
}

function createRunnerHookManager(
  events: Array<{ stage: string; payload: any }>,
  gate: () => any = () => ({ type: "allow" })
) {
  return {
    register: () => {},
    unregister: () => false,
    list: () => [],
    registerPlugin: async () => {},
    unregisterPlugin: async () => false,
    emit: (stage: string, _context: unknown, payload: any) => {
      events.push({ stage, payload });
    },
    flush: async () => {},
    transform: async (_stage: unknown, _context: unknown, payload: unknown) => payload,
    gate: async () => gate()
  } as any;
}

async function createRunnerForHookTest(options: {
  chatId: string;
  channel?: MomContext["channel"];
  workspaceDir?: string;
  hookManager: any;
}) {
  const { MomRuntimeStore } = await import("$lib/server/agent/session/store.js");
  const workspaceDir = options.workspaceDir ?? mkdtempSync(join(tmpdir(), "molibot-runner-test-"));
  const runner = new MomRunner(
    options.channel ?? "telegram",
    options.chatId,
    `session-${options.chatId}-${Date.now()}`,
    new MomRuntimeStore(workspaceDir),
    createRunnerTestSettings,
    (patch: Partial<RuntimeSettings>) => ({ ...createRunnerTestSettings(), ...patch }),
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any,
    options.hookManager
  );
  const agent = (runner as any).agent;
  const bindRun = agent.bindRun.bind(agent);
  // The fixture owns temporary Pi storage without claiming the live service lease.
  agent.bindRun = (input: any) => bindRun({ ...input, assertStorageOwnership: () => {} });
  return runner;
}

function activateHookContext(runner: MomRunner, runId: string, chatId: string): void {
  (runner as any).activeHookContext = {
    runId,
    channel: "telegram",
    chatId,
    sessionId: `session-${chatId}`
  };
}

function setActiveSkill(runner: MomRunner, filePath: string): void {
  (runner as any).setActiveRunSkillManifestForTest([
    {
      name: "example-skill",
      description: "Example skill",
      scope: "bot",
      filePath,
      baseDir: filePath.replace(/\/SKILL\.md$/i, ""),
      mcpServers: [],
      aliases: [],
      signals: { cli: [], mcp: [], tools: [] }
    }
  ]);
}

test("shared runner registry exposes the active channel and Bot identity", async () => {
  const { MomRuntimeStore } = await import("$lib/server/agent/session/store.js");
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-registry-"));
  const pool = new RunnerPool(
    "web",
    new MomRuntimeStore(workspaceDir),
    createRunnerTestSettings,
    (patch) => ({ ...createRunnerTestSettings(), ...patch }),
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any,
    createRunnerHookManager([])
  );
  const runner = pool.get("chat-registry", "session-registry");
  (runner as any).running = true;
  (runner as any).activeHookContext = {
    channel: "web",
    botId: "runtime",
    chatId: "chat-registry",
    sessionId: "session-registry", runId: "run-registry"
  };
  try {
    assert.deepEqual(snapshotAllRuntimeRuns().find((item) => item.chatId === "chat-registry"), {
      channel: "web",
      botId: "runtime",
      chatId: "chat-registry",
      sessionId: "session-registry", runId: "run-registry"
    });
  } finally {
    (runner as any).running = false;
    pool.reset("chat-registry", "session-registry");
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

function readToolCall(id: string, path: string) {
  return {
    toolCall: { id, name: "read", input: {} },
    args: { path, label: "Read skill" },
    assistantMessage: { role: "assistant", content: [], timestamp: Date.now() },
    context: { systemPrompt: "", messages: [], tools: [] }
  };
}

function readToolCallWithoutLabel(id: string, path: string) {
  return {
    toolCall: { id, name: "read", input: {} },
    args: { path },
    assistantMessage: { role: "assistant", content: [], timestamp: Date.now() },
    context: { systemPrompt: "", messages: [], tools: [] }
  };
}

test("applyAssistantStreamEvent resets buffered assistant text on a new assistant message", () => {
  const afterDelta = applyAssistantStreamEvent(
    { assistantTextStreamed: false, streamedAssistantText: "" },
    { type: "text_delta", delta: "partial answer" }
  );
  assert.equal(afterDelta.assistantTextStreamed, true);
  assert.equal(afterDelta.streamedAssistantText, "partial answer");

  const afterRestart = applyAssistantStreamEvent(afterDelta, {
    type: "message_start",
    role: "assistant"
  });
  assert.deepEqual(afterRestart, {
    assistantTextStreamed: false,
    streamedAssistantText: ""
  });
});

test("decideVisionRouting keeps the primary text route when it already supports images", () => {
  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom" as const,
    defaultCustomProviderId: "custom-vision",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|custom-vision|mimo-v2.5-pro"
    },
    customProviders: [
      {
        id: "custom-vision",
        name: "Custom Vision",
        enabled: true,
        protocol: "anthropic" as const,
        baseUrl: "https://example.invalid",
        apiKey: "test-key",
        path: "/v1/messages",
        defaultModel: "mimo-v2.5-pro",
        models: [
          {
            id: "mimo-v2.5-pro",
            enabled: true,
            tags: ["text", "vision"],
            verification: { vision: "passed" },
            supportedRoles: ["system", "user", "assistant"]
          },
          {
            id: "mimo-v2.5",
            enabled: true,
            tags: ["text", "vision"],
            verification: { vision: "passed" },
            supportedRoles: ["system", "user", "assistant"]
          }
        ]
      }
    ]
  };

  const decision = decideVisionRouting(settings, true);

  assert.equal(decision.mode, "text");
  assert.equal(decision.selection.modelId, "mimo-v2.5-pro");
  assert.equal(decision.sendImagesNatively, true);
});

test("decideVisionRouting sends verified image input through the primary model", () => {
  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom" as const,
    defaultCustomProviderId: "custom-vision",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|custom-vision|mimo-v2.5"
    },
    customProviders: [
      {
        id: "custom-vision",
        name: "Custom Vision",
        enabled: true,
        protocol: "anthropic" as const,
        baseUrl: "https://example.invalid",
        apiKey: "test-key",
        path: "/v1/messages",
        defaultModel: "mimo-v2.5",
        models: [
          {
            id: "mimo-v2.5",
            enabled: true,
            tags: ["text", "vision"],
            verification: { vision: "passed" },
            supportedRoles: ["system", "user", "assistant"]
          }
        ]
      }
    ]
  };

  const decision = decideVisionRouting(settings, true);

  assert.equal(decision.mode, "text");
  assert.equal(decision.selection.modelId, "mimo-v2.5");
  assert.equal(decision.sendImagesNatively, true);
});

test("decideVisionRouting does not send custom images natively before vision verification passes", () => {
  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom" as const,
    defaultCustomProviderId: "custom-vision",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|custom-vision|mimo-v2.5-pro"
    },
    customProviders: [
      {
        id: "custom-vision",
        name: "Custom Vision",
        enabled: true,
        protocol: "anthropic" as const,
        baseUrl: "https://example.invalid",
        apiKey: "test-key",
        path: "/v1/messages",
        defaultModel: "mimo-v2.5-pro",
        models: [
          {
            id: "mimo-v2.5-pro",
            enabled: true,
            tags: ["text"],
            supportedRoles: ["system", "user", "assistant"]
          },
          {
            id: "mimo-v2.5",
            enabled: true,
            tags: ["text", "vision"],
            supportedRoles: ["system", "user", "assistant"]
          }
        ]
      }
    ]
  };

  const decision = decideVisionRouting(settings, true);

  assert.equal(decision.mode, "fallback");
  assert.equal(decision.selection.modelId, "mimo-v2.5-pro");
  assert.equal(decision.sendImagesNatively, false);
});

test("custom vision models advertise image input only after vision verification passes", () => {
  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom" as const,
    defaultCustomProviderId: "custom-vision",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|custom-vision|mimo-v2.5"
    },
    customProviders: [
      {
        id: "custom-vision",
        name: "Custom Vision",
        enabled: true,
        protocol: "openai-compatible" as const,
        baseUrl: "https://example.invalid",
        apiKey: "test-key",
        path: "/v1/chat/completions",
        defaultModel: "mimo-v2.5",
        models: [
          {
            id: "mimo-v2.5",
            enabled: true,
            tags: ["text", "vision"],
            supportedRoles: ["system", "user", "assistant"]
          }
        ]
      }
    ]
  };

  const unverified = resolveModelSelection(settings, "vision");
  assert.deepEqual(unverified.model.input, ["text"]);

  settings.customProviders[0].models[0].verification = { vision: "passed" };
  const verified = resolveModelSelection(settings, "vision");
  assert.deepEqual(verified.model.input, ["text", "image"]);
});

test("manual compact reloads the latest persisted session before summarizing", async () => {
  const largeUserMessage = {
    role: "user",
    content: [{ type: "text", text: "A".repeat(12000) }],
    timestamp: Date.now() - 1000
  } as const;
  const latestAssistantMessage = {
    role: "assistant",
    content: [{ type: "text", text: "done" }],
    timestamp: Date.now()
  } as const;

  const persistedMessages = [largeUserMessage, latestAssistantMessage];
  const appended: Array<{ summary: string; summarizedMessages: number; keptMessages: number }> = [];

  const store = {
    markSessionMessageDelivery: () => {},
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    loadContext: () => persistedMessages,
    appendCompaction: (_chatId: string, summary: string, keptMessages: unknown[], _before: number, _after: number, summarizedMessages: number) => {
      appended.push({ summary, summarizedMessages, keptMessages: keptMessages.length });
    },
    getSessionSandboxOverride: () => null
  };

  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom",
    defaultCustomProviderId: "compaction-test",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|compaction-test|compact-model"
    },
    customProviders: [
      {
        id: "compaction-test",
        name: "Compaction Test",
        enabled: true,
        protocol: "openai-compatible",
        baseUrl: "https://example.invalid/v1",
        apiKey: "test-key",
        path: "/chat/completions",
        defaultModel: "compact-model",
        models: [
          {
            id: "compact-model",
            enabled: true,
            tags: ["text"],
            supportedRoles: ["system", "user", "assistant", "tool", "developer"]
          }
        ]
      }
    ]
  };

  const testSessionId = `session-compact-${Date.now()}-${Math.random()}`;
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    testSessionId,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    {} as any
  );

  (runner as any).agent.state.messages = [latestAssistantMessage];

  const result = await runner.compact({ reason: "manual" });

  assert.equal(result.changed, true);
  assert.equal(result.summarizedMessages, 1);
  assert.equal(result.keptMessages, 1);
  assert.equal(appended.length, 1);
  assert.equal(appended[0]?.summarizedMessages, 1);
  assert.equal(appended[0]?.keptMessages, 1);
  assert.match(appended[0]?.summary ?? "", /Earlier conversation was compacted|## Summary/);

  const traceStore = new SqliteTraceStore();
  try {
    const compactionFacts = traceStore.listRecentFacts(50).filter(f => f.sessionId === testSessionId && f.factType === "compaction");
    assert.equal(compactionFacts.length, 1);
    assert.equal(compactionFacts[0].status, "success");
    assert.equal(compactionFacts[0].name, "manual");
    assert.equal(compactionFacts[0].payload.compactionTrigger, "manual");
  } finally {
    traceStore.close();
  }
});

test("host bash approval is forwarded to runner event sink but does not abort execution", async () => {
  const replaced: string[] = [];
  let savedContextCalls = 0;
  const appendedMessages: any[] = [];
  const events: any[] = [];

  const settings: RuntimeSettings = {
    ...defaultRuntimeSettings,
    providerMode: "custom",
    defaultCustomProviderId: "runner-test",
    modelRouting: {
      ...defaultRuntimeSettings.modelRouting,
      textModelKey: "custom|runner-test|fake-model"
    },
    customProviders: [
      {
        id: "runner-test",
        name: "Runner Test",
        enabled: true,
        protocol: "openai-compatible",
        baseUrl: "https://example.invalid/v1",
        apiKey: "test-key",
        path: "/chat/completions",
        defaultModel: "fake-model",
        models: [
          {
            id: "fake-model",
            enabled: true,
            tags: ["text"],
            supportedRoles: ["system", "user", "assistant", "tool", "developer"]
          }
        ]
      }
    ]
  };

  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    saveContext: () => {
      savedContextCalls += 1;
    },
    appendContextMessage: (_chatId: string, message: any) => {
      appendedMessages.push(message);
    },
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    getSessionSandboxOverride: () => null
  };

  const testSessionId = `session-bash-approval-${Date.now()}-${Math.random()}`;
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    testSessionId,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    {
      syncExternalMemories: async () => {},
      createProfileTurnSnapshot: async () => ({ fingerprint: "profile", items: [] }),
      createPromptSnapshot: async () => ({
        createdAt: new Date().toISOString(),
        fingerprint: "test",
        query: "hello",
        promptText: "(memory)",
        selected: [],
        longTerm: [],
        daily: []
      })
    } as any
  );

  let subscriber: ((event: any) => void) | undefined;
  let aborted = false;
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: {
      messages: [],
      tools: [],
      systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: (fn: (event: any) => void) => {
      subscriber = fn;
      return () => {};
    },
    abort: () => {
      aborted = true;
    },
    followUp: () => {},
    prompt: async () => {
      (runner as any).agent.state.messages.push({
        role: "assistant",
        content: [{ type: "toolCall", id: "host-call-1", name: "bash", arguments: { label: "bash" } }],
        timestamp: Date.now()
      });
      subscriber?.({
        type: "tool_execution_start",
        toolCallId: "host-call-1",
        toolName: "bash",
        args: { label: "bash" }
      });
      subscriber?.({
        type: "tool_execution_end",
        toolCallId: "host-call-1",
        toolName: "bash",
        isError: true,
        result: {
          content: [{ type: "text", text: "Host tool approval requested." }],
          details: {
            hostBashApproval: {
              type: "host_bash_approval",
              requestId: "hba-1",
              title: "Host Bash approval",
              body: "approve me",
              options: [],
              request: {
                toolId: "longbridge",
                displayName: "longbridge",
                command: "longbridge",
                args: ["--version"],
                approvalMode: "persistent",
                reason: "test",
                permissions: { envAllowlist: [], filesystem: "scratch-only", network: "none" },
                requestedAt: new Date().toISOString()
              }
            }
          }
        }
      });
      const assistantMessage = {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: "Done" }],
        timestamp: Date.now()
      };
      (runner as any).agent.state.messages.push(assistantMessage);
      subscriber?.({
        type: "message_end",
        message: {
          role: "assistant",
          stopReason: "stop",
          content: [{ type: "text", text: "Done" }]
        }
      });
    }
  };

  const result = await runner.run({
    channel: "telegram",
    workspaceDir: process.cwd(),
    chatDir: process.cwd(),
    message: {
      chatId: "chat-1",
      chatType: "private",
      messageId: 1,
      userId: "user-1",
      text: "run blocked tool",
      ts: new Date().toISOString(),
      attachments: [],
      imageContents: []
    },
    respond: async () => {},
    replaceMessage: async (text: string) => {
      replaced.push(text);
    },
    respondInThread: async () => {},
    setTyping: async () => {},
    setWorking: async () => {},
    deleteMessage: async () => {},
    uploadFile: async () => {},
    onRunnerEvent: async (event: any) => {
      events.push(event);
    }
  } as any);

  assert.equal(aborted, false);
  assert.equal(result.stopReason, "stop");
  assert.equal(appendedMessages.length, 2);
  assert.equal(appendedMessages[0]?.role, "user");
  assert.equal(appendedMessages[1]?.role, "assistant");
  const approvalEvent = events.find((e) => e.hostBashApproval);
  assert.ok(approvalEvent);
  assert.equal(approvalEvent.hostBashApproval.requestId, "hba-1");
});

test("runner persists user and partial assistant error when a run throws after streaming", async () => {
  const settings = createRunnerTestSettings();
  const appendedMessages: any[] = [];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    saveContext: () => {
      throw new Error("saveContext should not rewrite successful or failed runs");
    },
    appendContextMessage: (_chatId: string, message: any) => {
      appendedMessages.push(message);
    },
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    getSessionSandboxOverride: () => null
  };

  const testSessionId = `session-throw-after-stream-${Date.now()}-${Math.random()}`;
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    testSessionId,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any
  );

  let subscriber: ((event: any) => void) | undefined;
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: {
      messages: [],
      tools: [],
      systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: (fn: (event: any) => void) => {
      subscriber = fn;
      return () => {};
    },
    abort: () => {},
    followUp: () => {},
    prompt: async () => {
      subscriber?.({
        type: "message_start",
        message: { role: "assistant", content: [], stopReason: "stop" }
      });
      subscriber?.({
        type: "message_update",
        assistantMessageEvent: { type: "text_delta", delta: "partial answer" },
        message: {
          role: "assistant",
          content: [{ type: "text", text: "partial answer" }],
          stopReason: "stop"
        }
      });
      throw new Error("stream exploded");
    }
  };

  const result = await runner.run(createRunnerContext("hello"));

  assert.equal(result.stopReason, "error");
  assert.equal(appendedMessages.length, 2);
  assert.equal(appendedMessages[0]?.role, "user");
  assert.match(JSON.stringify(appendedMessages[0]?.content), /hello/);
  assert.equal(appendedMessages[1]?.role, "assistant");
  assert.equal(appendedMessages[1]?.stopReason, "error");
  assert.match(appendedMessages[1]?.errorMessage ?? "", /stream exploded/);
  assert.match(JSON.stringify(appendedMessages[1]?.content), /partial answer/);
});

test("runner persists user and assistant error when a run throws before output", async () => {
  const settings = createRunnerTestSettings();
  const appendedMessages: any[] = [];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    saveContext: () => {
      throw new Error("saveContext should not rewrite failed runs");
    },
    appendContextMessage: (_chatId: string, message: any) => {
      appendedMessages.push(message);
    },
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    getSessionSandboxOverride: () => null
  };

  const testSessionId = `session-throw-before-output-${Date.now()}-${Math.random()}`;
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    testSessionId,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any
  );

  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: {
      messages: [],
      tools: [],
      systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: () => () => {},
    abort: () => {},
    followUp: () => {},
    prompt: async () => {
      throw new Error("request failed");
    }
  };

  const result = await runner.run(createRunnerContext("hello"));

  assert.equal(result.stopReason, "error");
  assert.equal(appendedMessages.length, 2);
  assert.equal(appendedMessages[0]?.role, "user");
  assert.equal(appendedMessages[1]?.role, "assistant");
  assert.equal(appendedMessages[1]?.stopReason, "error");
  assert.match(appendedMessages[1]?.errorMessage ?? "", /request failed/);
  assert.doesNotMatch(JSON.stringify(appendedMessages[0]?.content), /request failed/);
  assert.deepEqual(
    ((runner as any).agent.state.messages as any[]).map((message) => message.role),
    ["user", "assistant"]
  );
  assert.deepEqual(appendedMessages[1]?.content, [
    { type: "text", text: "This task is incomplete. Expand the details to see the reason." }
  ]);
});

test("runner delivers and persists progress when a monitoring tool throws after completed work", async () => {
  const settings = createRunnerTestSettings();
  const entries: any[] = [], summaries: any[] = [], replies: string[] = [], replacements: string[] = [];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace, getScratchDir: () => runnerTestWorkspace,
    getSessionEntriesPath: () => "entries.jsonl",
    appendContextMessage: (_chatId: string, message: any) => { entries.push(message); return `entry-${entries.length}`; },
    markSessionMessageDelivery: () => {},
    appendRunSummary: (_chatId: string, summary: any) => summaries.push(summary),
    appendRunDetail: () => {}, appendRuntimeEvent: () => {}, loadContext: () => entries,
    getSessionSandboxOverride: () => null
  };
  const runner = new MomRunner("telegram", "monitor-fixture", `monitor-${Date.now()}`, store as any,
    () => settings, () => settings, { record: () => {} } as any, { record: () => {} } as any, createRunnerTestMemory() as any);
  let subscriber: ((event: any) => void) | undefined;
  const progress = "文章已提交并推送 abc123；发布结果尚未确认，正在监控 CI。";
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: { messages: [], tools: [], systemPrompt: "test", model: resolveModelSelection(settings, "text").model, thinkingLevel: "off" },
    subscribe: (listener: (event: any) => void) => { subscriber = listener; return () => {}; },
    abort: () => {}, followUp: () => {},
    prompt: async () => {
      (runner as any).agent.state.messages.push({ role: "assistant", timestamp: Date.now(), stopReason: "toolUse",
        content: [{ type: "toolCall", id: "push", name: "bash", arguments: { label: "push-content" } }] });
      subscriber?.({ type: "tool_execution_start", toolName: "bash", toolCallId: "push", args: { label: "push-content" } });
      subscriber?.({ type: "tool_execution_end", toolName: "bash", toolCallId: "push", isError: false,
        result: { content: [{ type: "text", text: "[main abc123] add articles\nmain -> main" }] } });
      subscriber?.({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "text", text: progress }], timestamp: Date.now() } });
      // The next tool-only model message resets the live text buffer.
      subscriber?.({ type: "message_start", message: { role: "assistant", content: [] } });
      subscriber?.({ type: "tool_execution_start", toolName: "bash", toolCallId: "watch", args: { label: "watch-actions" } });
      throw new Error("Preparation stage sandbox outcome is unknown: Command timed out after 300 seconds");
    }
  };
  const context = createRunnerContext("发布这些文章");
  context.respond = async (text: string) => { replies.push(text); };
  context.replaceMessage = async (text: string) => { replacements.push(text); };
  const result = await runner.run(context);
  assert.equal(result.stopReason, "error", "a receipt must not manufacture overall success");
  assert.ok(replies.includes(progress), "progress reaches the channel before the wait fails");
  const report = replacements.at(-1)!;
  for (const evidence of [progress, "abc123", "watch-actions", "工具执行等待超时", "继续前请先核对"]) assert.ok(report.includes(evidence), evidence);
  assert.match(JSON.stringify(entries.at(-1)), /watch-actions/);
  assert.equal(entries.at(-1).stopReason, "error");
  assert.equal(summaries.at(-1).stopReason, "error");
  assert.equal(summaries.at(-1).finalText, report);
});

test("native Runner preserves completed receipts and a progress reply after uncertain tool preparation", { timeout: 10000 }, async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-monitor-native-"));
  const artifact = join(workspaceDir, "result.txt");
  writeFileSync(artifact, "Confirmed artifact: fixture-result-123");
  const runner = await createRunnerForHookTest({ chatId: "monitor-native", workspaceDir, hookManager: createRunnerHookManager([]) });
  const agent = (runner as any).agent;
  let generations = 0, preflights = 0;
  const replacements: string[] = [], replies: string[] = [];
  agent.streamFunction = (model: any, context: any) => {
    generations++;
    const prompt = getCurrentSystemPrompt(context.messages);
    assert.equal(prompt.split("Before a long-running wait or monitoring call").length - 1, 1);
    const first = generations === 1;
    const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: "toolUse",
      content: first ? [{ type: "toolCall", id: "receipt", name: "read", arguments: { path: artifact } }]
        : [{ type: "text", text: "已确认产物 fixture-result-123，接下来等待外部任务结果。" },
          { type: "toolCall", id: "monitor", name: "bash", arguments: { command: "printf 'must not execute'", label: "monitor-existing-job", timeout: 300 } }],
      usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: "toolUse", message } as any); stream.end(); return stream;
  };
  const context: MomContext = createRunnerContext("确认产物后监控外部任务");
  context.respond = async (text: string) => { replies.push(text); };
  context.onRunnerEvent = async (event) => {
    if (event.type === "assistant_message_event" && event.event.type === "text_delta") replies.push(event.event.delta);
  };
  context.replaceMessage = async (text: string) => { replacements.push(text); };
  context.onToolSideEffectPreflight = async () => {
    preflights++;
    throw new PiPreparationRecoveryError("Preparation stage sandbox outcome is unknown: Command timed out after 300 seconds");
  };
  try {
    const result = await runner.run(context);
    assert.equal(result.stopReason, "error");
    assert.equal(preflights, 1, "unknown operations cannot be replayed by a model fallback");
    assert.equal(generations, 2);
    assert.match(replies.join(""), /接下来等待外部任务结果/);
    assert.match(replacements.at(-1)!, /fixture-result-123/);
    assert.match(replacements.at(-1)!, /monitor-existing-job/);
    assert.match(replacements.at(-1)!, /继续前请先核对/);
    assert.match(JSON.stringify(agent.state.messages.at(-1)), /monitor-existing-job/);
  } finally { await agent.close(); rmSync(workspaceDir, { recursive: true, force: true }); }
});

test("runner replays an accepted steer after a whole-attempt retry rolls back its consumed message", async () => {
  const settings = createRunnerTestSettings();
  const appendedMessages: any[] = [];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    appendContextMessage: (_chatId: string, message: any) => appendedMessages.push(message),
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    getSessionSandboxOverride: () => null
  };
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    `session-steer-retry-${Date.now()}-${Math.random()}`,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any
  );

  let subscriber: ((event: any) => void) | undefined;
  let promptCalls = 0;
  let queuedSteering: any[] = [];
  const requestUserTexts: string[][] = [];
  const agent = {
    ...nativeTestLifecycle,    state: {
      messages: [] as any[],
      tools: [],
      systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: (fn: (event: any) => void) => { subscriber = fn; return () => {}; },
    abort: () => {},
    clearAllQueues: () => { queuedSteering = []; },
    clearSteeringQueue: () => { queuedSteering = []; },
    steer: (message: any) => { queuedSteering.push(message); },
    followUp: () => {},
    prompt: async (text: string) => {
      promptCalls += 1;
      const promptMessage = {
        role: "user",
        content: [{ type: "text", text }],
        timestamp: Date.now()
      };
      agent.state.messages.push(promptMessage);

      // Reproduce the production order: the first request is already in flight
      // when Steer is accepted. The next attempt drains it before its model call.
      if (promptCalls === 1) {
        assert.equal(runner.steer("天气如何"), true);
      } else {
        const steering = queuedSteering.splice(0);
        for (const message of steering) {
          subscriber?.({ type: "message_start", message });
          subscriber?.({ type: "message_end", message });
          agent.state.messages.push(message);
        }
      }
      requestUserTexts.push(
        agent.state.messages
          .filter((message) => message.role === "user")
          .map((message) => message.content?.[0]?.text ?? "")
      );

      const failed = promptCalls < 3;
      const assistantMessage = {
        role: "assistant",
        stopReason: failed ? "error" : "stop",
        errorMessage: failed ? "Model stream timed out before the first token." : undefined,
        content: [{ type: "text", text: failed ? "" : "已结合插入消息回答" }],
        timestamp: Date.now()
      };
      agent.state.messages.push(assistantMessage);
      subscriber?.({ type: "message_end", message: assistantMessage });
    }
  };
  (runner as any).agent = agent;

  const result = await runner.run(createRunnerContext("今天深圳"));

  assert.equal(result.stopReason, "stop");
  assert.equal(promptCalls, 3);
  assert.deepEqual(
    requestUserTexts.map((texts) => texts.includes("天气如何")),
    [false, true, true]
  );
  assert.doesNotMatch(
    JSON.stringify(appendedMessages.filter((message) => message.role === "user")),
    /天气如何/,
    "Steer is a transient runtime control and must not become an ordinary Session turn"
  );
});

test("runner compacts and retries a successful-looking response whose usage exceeds the context window", async () => {
  const settings = createRunnerTestSettings();
  const appendedMessages: any[] = [];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    appendContextMessage: (_chatId: string, message: any) => appendedMessages.push(message),
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    getSessionSandboxOverride: () => null
  };
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    `session-silent-overflow-${Date.now()}-${Math.random()}`,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any
  );

  let compactCalls = 0;
  (runner as any).compact = async () => {
    compactCalls += 1;
    return {
      changed: compactCalls > 1,
      beforeTokens: 999_999,
      afterTokens: 1_000,
      summarizedMessages: 1,
      keptMessages: 1
    };
  };

  let subscriber: ((event: any) => void) | undefined;
  let promptCalls = 0;
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: {
      messages: [],
      tools: [],
      systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: (fn: (event: any) => void) => { subscriber = fn; return () => {}; },
    abort: () => {},
    followUp: () => {},
    prompt: async () => {
      promptCalls += 1;
      const assistantMessage = {
        role: "assistant",
        stopReason: "stop",
        content: [{ type: "text", text: promptCalls === 1 ? "suspect answer" : "answer after compaction" }],
        usage: promptCalls === 1
          ? { input: 999_999, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 1_000_001 }
          : { input: 1_000, output: 3, cacheRead: 0, cacheWrite: 0, totalTokens: 1_003 },
        timestamp: Date.now()
      };
      (runner as any).agent.state.messages.push(assistantMessage);
      subscriber?.({ type: "message_end", message: assistantMessage });
    }
  };

  const replacements: string[] = [];
  const context = createRunnerContext("hello");
  context.replaceMessage = async (text: string) => { replacements.push(text); };
  const result = await runner.run(context);

  assert.equal(result.stopReason, "stop");
  assert.deepEqual(replacements, ["answer after compaction"]);
  assert.equal(promptCalls, 2);
  assert.equal(compactCalls, 2);
  assert.deepEqual(result.usage, {
    inputTokens: 1_000_999,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 1_001_004
  });
});

test("runner preserves completed tool results, compacts, and continues after a post-tool context overflow", async () => {
  const settings = createRunnerTestSettings();
  const appendedMessages: any[] = [];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    appendContextMessage: (_chatId: string, message: any) => appendedMessages.push(message),
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    getSessionSandboxOverride: () => null,
    discardLatestContextAssistant: () => {
      const latest = appendedMessages.at(-1);
      if (latest?.role !== "assistant") return false;
      appendedMessages.pop();
      return true;
    }
  };
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    `session-post-tool-overflow-${Date.now()}-${Math.random()}`,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any
  );

  let compactCalls = 0;
  (runner as any).compact = async () => {
    compactCalls += 1;
    if (compactCalls === 2) {
      const roles = (runner as any).agent.state.messages.map((message: any) => message.role);
      assert.deepEqual(roles.slice(-3), ["assistant", "toolResult", "assistant"]);
      assert.match(JSON.stringify((runner as any).agent.state.messages), /context length exceeded/i);
    }
    return {
      changed: compactCalls === 2,
      beforeTokens: 999_999,
      afterTokens: 1_000,
      summarizedMessages: 1,
      keptMessages: 2
    };
  };

  let subscriber: ((event: any) => void) | undefined;
  let promptCalls = 0;
  let continueCalls = 0;
  let toolExecutions = 0;
  const agentState = {
    messages: [] as any[],
    tools: [],
    systemPrompt: "test",
    model: resolveModelSelection(settings, "text").model,
    thinkingLevel: settings.defaultThinkingLevel
  };
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: agentState,
    sessionId: "test",
    transport: "responses",
    subscribe: (fn: (event: any) => void) => { subscriber = fn; return () => {}; },
    abort: () => {},
    followUp: () => {},
    prompt: async (text: string) => {
      promptCalls += 1;
      agentState.messages.push({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() });
      const toolCall = {
        role: "assistant",
        stopReason: "toolUse",
        content: [{ type: "toolCall", id: "call-1", name: "write", arguments: { path: "out.txt" } }],
        timestamp: Date.now()
      };
      const toolResult = {
        role: "toolResult",
        toolCallId: "call-1",
        toolName: "write",
        content: [{ type: "text", text: "wrote out.txt" }],
        isError: false,
        timestamp: Date.now()
      };
      const overflow = {
        role: "assistant",
        stopReason: "error",
        errorMessage: "context length exceeded",
        content: [],
        timestamp: Date.now()
      };
      toolExecutions += 1;
      for (const message of [toolCall, toolResult, overflow]) {
        agentState.messages.push(message);
        subscriber?.({ type: "message_end", message });
      }
    },
    continue: async () => {
      continueCalls += 1;
      const answer = {
        role: "assistant",
        stopReason: "stop",
        content: [{ type: "text", text: "continued from preserved tool result" }],
        usage: { input: 1_000, output: 5, cacheRead: 0, cacheWrite: 0 },
        timestamp: Date.now()
      };
      agentState.messages.push(answer);
      subscriber?.({ type: "message_end", message: answer });
    }
  };

  const replacements: string[] = [];
  const context = createRunnerContext("do the work");
  context.replaceMessage = async (text: string) => { replacements.push(text); };
  const result = await runner.run(context);

  assert.equal(result.stopReason, "stop");
  assert.deepEqual(replacements, ["continued from preserved tool result"]);
  assert.equal(promptCalls, 1);
  assert.equal(continueCalls, 1);
  assert.equal(toolExecutions, 1);
  assert.equal(compactCalls, 2);
  assert.equal(appendedMessages.some((message) => message.role === "toolResult"), true);
  assert.equal(appendedMessages.some((message) => message.errorMessage === "context length exceeded"), true, "failed canonical provider receipts remain available for diagnostics");
});

test("runner never reuses a previous turn's assistant message when the current attempt is empty", async () => {
  const settings = createRunnerTestSettings();
  const oldAssistant = {
    role: "assistant",
    stopReason: "stop",
    content: [{ type: "text", text: "answer from the previous turn" }],
    timestamp: Date.now() - 1_000
  };
  const appendedMessages: any[] = [oldAssistant];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    appendContextMessage: (_chatId: string, message: any) => appendedMessages.push(message),
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    getSessionSandboxOverride: () => null
  };
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    `session-empty-attempt-${Date.now()}-${Math.random()}`,
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    createRunnerTestMemory() as any
  );

  let promptCalls = 0;
  let continuations = 0;
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: {
      messages: [oldAssistant],
      tools: [],
      systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: () => () => {},
    abort: () => {},
    followUp: () => {},
    prompt: async () => { promptCalls += 1; },
    continue: async (options: unknown) => {
      assert.deepEqual(options, { finalReplyOnly: true });
      continuations++;
    }
  };

  const replacements: string[] = [];
  const context = createRunnerContext("new question");
  context.replaceMessage = async (text: string) => { replacements.push(text); };
  const result = await runner.run(context);

  assert.equal(result.stopReason, "error");
  assert.equal(promptCalls, 1);
  assert.ok(continuations > 0);
  assert.equal(replacements.includes("answer from the previous turn"), false);
});

test("fresh automation run starts and ends without archived model messages", async () => {
  const settings = createRunnerTestSettings();
  const oldMessage = { role: "assistant", content: [{ type: "text", text: "old run" }], timestamp: Date.now() };
  const appendedMessages: any[] = [oldMessage];
  const appendOptions: any[] = [];
  const memorySessionIds: string[] = [];
  const resumedRunMessages = [
    { role: "user", content: [{ type: "text", text: "approval prompt" }], timestamp: Date.now() }
  ];
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    appendContextMessage: (_chatId: string, message: any, _sessionId: string, options?: any) => {
      appendedMessages.push(message);
      appendOptions.push(options);
      return `entry-${appendedMessages.length}`;
    },
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => appendedMessages,
    loadContextForRun: (_chatId: string, _sessionId: string, runId: string) => {
      assert.equal(runId, "automation-run-2");
      return resumedRunMessages;
    },
    getSessionSandboxOverride: () => null
  };
  const runner = new MomRunner(
    "telegram",
    "chat-1",
    "task-archive-1234567890abcdef",
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    {
      syncExternalMemories: async () => {},
      createPromptSnapshot: async () => ({
          createdAt: new Date().toISOString(), fingerprint: "test", query: "hello", promptText: "",
          selected: [], longTerm: [], daily: []
      }),
      createProfileTurnSnapshot: async (sessionId: string) => {
        memorySessionIds.push(sessionId);
        return { fingerprint: "profile", items: [] };
      }
    } as any
  );

  let subscriber: ((event: any) => void) | undefined;
  let messagesAtPrompt: any[] = [];
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: {
      messages: [oldMessage], tools: [], systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: (fn: (event: any) => void) => { subscriber = fn; return () => {}; },
    abort: () => {},
    followUp: () => {},
    prompt: async () => {
      messagesAtPrompt = [...(runner as any).agent.state.messages];
      const assistantMessage = {
        role: "assistant",
        stopReason: "stop",
        content: [{ type: "text", text: "new answer" }],
        timestamp: Date.now()
      };
      (runner as any).agent.state.messages.push(assistantMessage);
      subscriber?.({
        type: "message_end",
        message: assistantMessage
      });
    }
  };

  const ctx = createRunnerContext("fresh prompt");
  ctx.message.isEvent = true;
  ctx.message.sessionMode = "fresh";
  ctx.message.runId = "automation-run-2";
  ctx.message.workspaceId = "workspace-test";
  const result = await runner.run(ctx);

  assert.equal(result.stopReason, "stop");
  assert.deepEqual(messagesAtPrompt, []);
  assert.deepEqual((runner as any).agent.state.messages, []);
  assert.deepEqual(memorySessionIds, ["automation-run-2"]);
  assert.ok(appendOptions.length >= 2);
  assert.ok(appendOptions.every((options) => options?.runId === "automation-run-2"));

  const resumeCtx = createRunnerContext("");
  resumeCtx.message.isEvent = true;
  resumeCtx.message.runId = "automation-run-2";
  resumeCtx.message.contextRunId = "automation-run-2";
  resumeCtx.message.workspaceId = "workspace-test";
  const resumed = await runner.run(resumeCtx);

  assert.equal(resumed.stopReason, "stop");
  assert.equal((messagesAtPrompt[0] as any)?.content?.[0]?.text, "approval prompt");
  assert.deepEqual((runner as any).agent.state.messages, []);
  assert.deepEqual(memorySessionIds, ["automation-run-2", "automation-run-2"]);
});

test("runner hook bridge emits tool blocked when gate denies tool execution", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = {
    register: () => {},
    unregister: () => false,
    list: () => [],
    registerPlugin: async () => {},
    unregisterPlugin: async () => false,
    emit: (stage: string, _context: unknown, payload: any) => {
      events.push({ stage, payload });
    },
    flush: async () => {},
    transform: async (_stage: unknown, _context: unknown, payload: unknown) => payload,
    gate: async () => ({ type: "deny", reason: "blocked by test hook" })
  } as any;

  const runner = await createRunnerForHookTest({
    chatId: "chat-hook-gate",
    hookManager
  });

  (runner as any).activeHookContext = {
    runId: "run-tool-blocked-hook",
    channel: "telegram",
    chatId: "chat-hook-gate",
    sessionId: "session-hook-gate"
  };

  const agent = (runner as any).agent;
  const result = await agent.beforeToolCall({
    toolCall: { id: "tool-1", name: "bash", input: {} },
    args: { command: "date" },
    assistantMessage: { role: "assistant", content: [], timestamp: Date.now() },
    context: { systemPrompt: "", messages: [], tools: [] }
  });

  assert.deepEqual(result, { block: true, reason: "blocked by test hook" });
  assert.equal(events.some((event) => event.stage === "tool.call.blocked"), true);
  assert.equal(events.find((event) => event.stage === "tool.call.blocked")?.payload.blockedBy, "hook_gate");
});

test("runner hook bridge emits model call pairing fields", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = {
    register: () => {},
    unregister: () => false,
    list: () => [],
    registerPlugin: async () => {},
    unregisterPlugin: async () => false,
    emit: (stage: string, _context: unknown, payload: any) => {
      events.push({ stage, payload });
    },
    flush: async () => {},
    transform: async (_stage: unknown, _context: unknown, payload: unknown) => payload,
    gate: async () => ({ type: "allow" })
  } as any;

  const runner = await createRunnerForHookTest({
    chatId: "chat-model-hook",
    hookManager
  });

  (runner as any).activeHookContext = {
    runId: "run-model-hook",
    channel: "telegram",
    chatId: "chat-model-hook",
    sessionId: "session-model-hook"
  };
  (runner as any).activePayloadContext = {
    provider: "provider-1",
    model: "model-1",
    api: "openai-compatible",
    requestedThinkingLevel: "off",
    effectiveThinkingLevel: "off"
  };
  (runner as any).activeModelPromptContext = {
    candidateIndex: 0,
    attemptIndex: 0
  };

  const agent = (runner as any).agent;
  await assert.rejects(() => agent.onPayload({ tools: [{ description: "图".repeat(1_500_000) }] }), /413 Request Entity Too Large/);
  await agent.onPayload?.({});
  await agent.onResponse?.({ usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, totalTokens: 10 }, stopReason: "stop" } as any);
  await agent.onPayload?.({});
  await agent.onResponse?.({ usage: { input: 5, output: 6, cacheRead: 7, cacheWrite: 8, totalTokens: 26 }, stopReason: "tool_use" } as any);

  const before = events.filter((event) => event.stage === "model.call.before");
  const after = events.filter((event) => event.stage === "model.call.after");
  assert.equal(before.length, 2);
  assert.equal(after.length, 2);
  assert.equal(before[0]?.payload.modelAttemptId, "run-model-hook:0:0:1");
  assert.equal(before[1]?.payload.modelAttemptId, "run-model-hook:0:0:2");
  assert.equal(after[0]?.payload.modelCallSeq, 1);
  assert.equal(after[1]?.payload.modelCallSeq, 2);
  assert.notEqual(after[0]?.payload.modelAttemptId, after[1]?.payload.modelAttemptId);
  assert.deepEqual(after[0]?.payload.usage, { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, totalTokens: 10 });
  assert.deepEqual(after[1]?.payload.usage, { input: 5, output: 6, cacheRead: 7, cacheWrite: 8, totalTokens: 26 });
  assert.equal(after[0]?.payload.effectiveThinkingLevel, "off");
});

test("Auto routing reaches the selected decision model before the main model attempt", () => {
  const source = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");
  const autoBranch = source.slice(source.indexOf('if (thinkingStrategy === "auto")'), source.indexOf('let finalText = ""'));
  assert.match(autoBranch, /createAdaptiveThinkingProvider\(/);
  assert.match(autoBranch, /resolveAdaptiveThinking\(/);
  assert.match(autoBranch, /decision_model\.thinking_level/);
  assert.match(autoBranch, /hasSemanticThinkingChoice/);
  assert.match(autoBranch, /no_effective_choice/);
});

test("runner emits skill.selected without treating workspace scan as skill.loaded", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-skill-hook", hookManager });

  (runner as any).activeHookContext = {
    runId: "run-skill-hook",
    channel: "telegram",
    chatId: "chat-skill-hook",
    sessionId: "session-skill-hook"
  };

  (runner as any).emitSkillSelectionForTest([
    { name: "example-skill", scope: "bot", filePath: "/tmp/SKILL.md", aliases: [] }
  ]);

  assert.equal(events.some((event) => event.stage === "skill.selected"), true);
  assert.equal(events.some((event) => event.stage === "skill.loaded"), false);
});

test("runner emits skill.selected for successful skillSearch matches", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-skill-search", hookManager });
  activateHookContext(runner, "run-skill-search", "chat-skill-search");

  const agent = (runner as any).agent;
  // Tool-budget attribution requires the originating assistant message, the
  // same way a real afterToolCall arrives after the model emitted the call.
  agent.state.messages.push({
    role: "assistant",
    content: [{ type: "toolCall", id: "skill-search-1", name: "skillSearch", arguments: {} }]
  });
  await agent.afterToolCall({
    toolCall: { id: "skill-search-1", name: "skillSearch", input: {} },
    result: {
      details: {
        matches: [
          {
            name: "searched-skill",
            scope: "global",
            filePath: "skills/searched-skill/SKILL.md",
            score: 0.87
          },
          { name: "bad-match", scope: "global" }
        ]
      }
    },
    isError: false
  });

  const selected = events.filter((event) => event.stage === "skill.selected");
  assert.equal(selected.length, 1);
  assert.equal(selected[0]?.payload.name, "searched-skill");
  assert.equal(selected[0]?.payload.reason, "search_match");
  assert.equal(selected[0]?.payload.score, 0.87);
});

test("runner emits executed skill evidence for post-load cli signals", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-skill-executed", hookManager });
  activateHookContext(runner, "run-skill-executed", "chat-skill-executed");
  const skillPath = join(process.cwd(), "skills", "signal", "SKILL.md");
  const skill = {
    name: "signal-skill",
    description: "Signal skill",
    scope: "bot",
    filePath: skillPath,
    baseDir: skillPath.replace(/\/SKILL\.md$/i, ""),
    mcpServers: [],
    aliases: [],
    signals: { cli: ["longbridge"], mcp: [], tools: [] }
  };
  (runner as any).setActiveRunSkillManifestForTest([skill]);
  (runner as any).markSkillLoadedForTest(skill);

  const agent = (runner as any).agent;
  await agent.beforeToolCall({
    toolCall: { id: "bash-signal-1", name: "bash", input: {} },
    args: { command: "longbridge quote NVDA.US", label: "bash" },
    assistantMessage: { role: "assistant", content: [], timestamp: Date.now() },
    context: { systemPrompt: "", messages: [], tools: [] }
  });
  await agent.afterToolCall({
    toolCall: { id: "bash-signal-1", name: "bash", input: {} },
    result: { content: [{ type: "text", text: "ok" }] },
    isError: false
  });

  const executed = events.find((event) => event.stage === "skill.loaded" && event.payload.reason === "cli_signal");
  assert.equal(executed?.payload.name, "signal-skill");
  assert.equal(executed?.payload.signal, "longbridge");
  assert.equal(executed?.payload.signalType, "cli");
});

test("runner emits executed skill evidence for post-load mcp signals", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-skill-mcp", hookManager });
  activateHookContext(runner, "run-skill-mcp", "chat-skill-mcp");
  const skillPath = join(process.cwd(), "skills", "mcp-signal", "SKILL.md");
  const skill = {
    name: "mcp-signal-skill",
    description: "MCP signal skill",
    scope: "bot",
    filePath: skillPath,
    baseDir: skillPath.replace(/\/SKILL\.md$/i, ""),
    mcpServers: [],
    aliases: [],
    signals: { cli: [], mcp: ["longbridge"], tools: [] }
  };
  (runner as any).setActiveRunSkillManifestForTest([skill]);
  (runner as any).markSkillLoadedForTest(skill);

  const agent = (runner as any).agent;
  await agent.beforeToolCall({
    toolCall: { id: "mcp-signal-1", name: "mcp__longbridge__quote", input: {} },
    args: { symbol: "NVDA.US" },
    assistantMessage: { role: "assistant", content: [], timestamp: Date.now() },
    context: { systemPrompt: "", messages: [], tools: [] }
  });
  await agent.afterToolCall({
    toolCall: { id: "mcp-signal-1", name: "mcp__longbridge__quote", input: {} },
    result: { content: [{ type: "text", text: "ok" }], details: { serverId: "longbridge" } },
    isError: false
  });

  const executed = events.find((event) => event.stage === "skill.loaded" && event.payload.reason === "mcp_signal");
  assert.equal(executed?.payload.name, "mcp-signal-skill");
  assert.equal(executed?.payload.signal, "longbridge");
  assert.equal(executed?.payload.signalType, "mcp");
  assert.equal(executed?.payload.mcpServerId, "longbridge");
});

test("runner does not count read tool skill loading as executed evidence", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-read-not-executed", hookManager });
  activateHookContext(runner, "run-read-not-executed", "chat-read-not-executed");
  const skillPath = join(process.cwd(), "skills", "read-signal", "SKILL.md");
  (runner as any).setActiveRunSkillManifestForTest([
    {
      name: "read-signal-skill",
      description: "Read signal skill",
      scope: "bot",
      filePath: skillPath,
      baseDir: skillPath.replace(/\/SKILL\.md$/i, ""),
      mcpServers: [],
      aliases: [],
      signals: { cli: [], mcp: [], tools: ["read"] }
    }
  ]);

  const agent = (runner as any).agent;
  await agent.beforeToolCall(readToolCall("read-signal-skill", skillPath));
  await agent.afterToolCall({
    toolCall: { id: "read-signal-skill", name: "read", input: {} },
    result: { content: [{ type: "text", text: "skill body" }] },
    isError: false
  });

  const loadedEvents = events.filter((event) => event.stage === "skill.loaded");
  assert.equal(loadedEvents.length, 1);
  assert.equal(loadedEvents[0]?.payload.reason, "read_skill_file");
});

test("runner emits skill.loaded when read opens an active skill file", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-read-skill", hookManager });
  activateHookContext(runner, "run-read-skill", "chat-read-skill");
  const skillPath = join(process.cwd(), "skills", "example", "SKILL.md");
  setActiveSkill(runner, skillPath);

  const agent = (runner as any).agent;
  const beforeResult = await agent.beforeToolCall(readToolCall("read-skill-1", skillPath));
  assert.equal(beforeResult, undefined);
  assert.equal((runner as any).getPendingReadPathCountForTest(), 1);

  await agent.afterToolCall({
    toolCall: { id: "read-skill-1", name: "read", input: {} },
    result: { content: [{ type: "text", text: "skill body" }] },
    isError: false
  });

  assert.equal((runner as any).getPendingReadPathCountForTest(), 0);
  const loaded = events.find((event) => event.stage === "skill.loaded");
  assert.equal(loaded?.payload.name, "example-skill");
  assert.equal(loaded?.payload.reason, "read_skill_file");
});

test("runner emits skill.loaded when read omits label", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-read-skill-no-label", hookManager });
  activateHookContext(runner, "run-read-skill-no-label", "chat-read-skill-no-label");
  const skillPath = join(process.cwd(), "skills", "example-no-label", "SKILL.md");
  setActiveSkill(runner, skillPath);

  const agent = (runner as any).agent;
  const beforeResult = await agent.beforeToolCall(readToolCallWithoutLabel("read-skill-no-label", skillPath));
  assert.equal(beforeResult, undefined);
  assert.equal((runner as any).getPendingReadPathCountForTest(), 1);

  await agent.afterToolCall({
    toolCall: { id: "read-skill-no-label", name: "read", input: {} },
    result: { content: [{ type: "text", text: "skill body" }] },
    isError: false
  });

  const loaded = events.find((event) => event.stage === "skill.loaded");
  assert.equal(loaded?.payload.name, "example-skill");
  assert.equal(loaded?.payload.reason, "read_skill_file");
});

test("runner clears pending read paths on read error without emitting skill.loaded", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-read-error", hookManager });
  activateHookContext(runner, "run-read-error", "chat-read-error");
  const skillPath = join(process.cwd(), "skills", "example-error", "SKILL.md");
  setActiveSkill(runner, skillPath);

  const agent = (runner as any).agent;
  await agent.beforeToolCall(readToolCall("read-skill-error", skillPath));
  assert.equal((runner as any).getPendingReadPathCountForTest(), 1);

  await agent.afterToolCall({
    toolCall: { id: "read-skill-error", name: "read", input: {} },
    result: { content: [{ type: "text", text: "missing" }] },
    isError: true
  });

  assert.equal((runner as any).getPendingReadPathCountForTest(), 0);
  assert.equal(events.some((event) => event.stage === "skill.loaded"), false);
});

test("runner does not emit skill.loaded for non-skill read paths", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events);
  const runner = await createRunnerForHookTest({ chatId: "chat-read-non-skill", hookManager });
  activateHookContext(runner, "run-read-non-skill", "chat-read-non-skill");
  const skillPath = join(process.cwd(), "skills", "expected", "SKILL.md");
  setActiveSkill(runner, skillPath);

  const agent = (runner as any).agent;
  await agent.beforeToolCall(readToolCall("read-not-skill", join(process.cwd(), "notes", "SKILL.md")));
  await agent.afterToolCall({
    toolCall: { id: "read-not-skill", name: "read", input: {} },
    result: { content: [{ type: "text", text: "not a tracked skill" }] },
    isError: false
  });

  assert.equal((runner as any).getPendingReadPathCountForTest(), 0);
  assert.equal(events.some((event) => event.stage === "skill.loaded"), false);
});

test("runner does not cache blocked read calls", async () => {
  const events: Array<{ stage: string; payload: any }> = [];
  const hookManager = createRunnerHookManager(events, () => ({ type: "deny", reason: "blocked by test hook" }));
  const runner = await createRunnerForHookTest({ chatId: "chat-read-blocked", hookManager });
  activateHookContext(runner, "run-read-blocked", "chat-read-blocked");
  const skillPath = join(process.cwd(), "skills", "blocked", "SKILL.md");
  setActiveSkill(runner, skillPath);

  const agent = (runner as any).agent;
  const result = await agent.beforeToolCall(readToolCall("read-skill-blocked", skillPath));

  assert.deepEqual(result, { block: true, reason: "blocked by test hook" });
  assert.equal((runner as any).getPendingReadPathCountForTest(), 0);
  assert.equal(events.some((event) => event.stage === "tool.call.blocked"), true);
  assert.equal(events.some((event) => event.stage === "skill.loaded"), false);
});

test("runner matches read skill paths after tool path correction", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "molipibot-skill-track-"));
  try {
    const workspaceDir = join(tempRoot, "moli-t", "bots", "bot-a");
    const chatId = "chat-corrected";
    const skillPath = join(tempRoot, "skills", "corrected", "SKILL.md");
    const events: Array<{ stage: string; payload: any }> = [];
    const hookManager = createRunnerHookManager(events);
    const runner = await createRunnerForHookTest({ chatId, workspaceDir, hookManager });
    activateHookContext(runner, "run-corrected", chatId);
    setActiveSkill(runner, skillPath);

    const agent = (runner as any).agent;
    await agent.beforeToolCall(readToolCall("read-corrected", skillPath));
    await agent.afterToolCall({
      toolCall: { id: "read-corrected", name: "read", input: {} },
      result: { content: [{ type: "text", text: "skill body" }] },
      isError: false
    });

    const loaded = events.find((event) => event.stage === "skill.loaded");
    assert.equal(loaded?.payload.filePath, skillPath);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("videoGenerate submissions are blocked after a successful submission in the same run", async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-video-"));
  try {
    const runner = await createRunnerForHookTest({
      chatId: "chat-video",
      workspaceDir,
      hookManager: createRunnerHookManager([])
    });
    const r = runner as any;

    // No submission yet: a new submission passes the gate.
    assert.equal(
      r.resolveRepeatVideoSubmissionBlock({ toolCall: { name: "videoGenerate" }, args: { prompt: "a cat" } }),
      undefined
    );

    // Failed submissions are not tracked.
    r.trackVideoSubmission({
      toolCall: { id: "call-0", name: "videoGenerate" },
      args: { prompt: "a cat" },
      result: { details: { status: "failed" } },
      isError: true
    });
    assert.equal(
      r.resolveRepeatVideoSubmissionBlock({ toolCall: { name: "videoGenerate" }, args: { prompt: "a cat" } }),
      undefined
    );

    // Successful submission is tracked from the tool result details.
    r.trackVideoSubmission({
      toolCall: { id: "call-1", name: "videoGenerate" },
      args: { prompt: "a cat" },
      result: { details: { status: "processing", taskId: "task-123", engine: "test-engine" } },
      isError: false
    });

    const reason = r.resolveRepeatVideoSubmissionBlock({
      toolCall: { name: "videoGenerate" },
      args: { prompt: "another cat" }
    });
    assert.match(String(reason), /task-123/);

    // Progress checks with a taskId stay allowed, and other tools are unaffected.
    assert.equal(
      r.resolveRepeatVideoSubmissionBlock({
        toolCall: { name: "videoGenerate" },
        args: { taskId: "task-123", engine: "test-engine" }
      }),
      undefined
    );
    assert.equal(
      r.resolveRepeatVideoSubmissionBlock({ toolCall: { name: "bash" }, args: {} }),
      undefined
    );

    // Progress checks must not overwrite the tracked submission.
    r.trackVideoSubmission({
      toolCall: { id: "call-2", name: "videoGenerate" },
      args: { taskId: "task-123", engine: "test-engine" },
      result: { details: { status: "processing", taskId: "task-123" } },
      isError: false
    });
    assert.match(
      String(r.resolveRepeatVideoSubmissionBlock({ toolCall: { name: "videoGenerate" }, args: { prompt: "x" } })),
      /task-123/
    );
  } finally {
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("image attachments tell text-only models to use read on demand", () => {
  const source = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");
  const block = source.slice(
    source.indexOf("const imageReadInstructions"),
    source.indexOf("const miniAppRuntimeInstructions")
  );
  assert.ok(block.length > 0, "the image-read runtime instruction must exist");
  assert.ok(
    /imageAttachmentCount > 0/.test(block),
    "it must fire only when an image attachment exists"
  );
  assert.ok(
    /read\(path, prompt\)/i.test(block),
    "it must expose the image path through the existing read tool"
  );
  assert.ok(
    /same image more than once with different prompts/i.test(block),
    "it must permit repeated task-specific recognition"
  );
  assert.match(block, /never guess unseen content/i);
  for (const word of ["feishu", "telegram", "desktop"]) {
    assert.ok(
      !new RegExp(`\\b${word}\\b`, "i").test(block),
      `the instruction must stay domain-agnostic (found "${word}")`
    );
  }
  assert.ok(
    /\.\.\.imageReadInstructions/.test(source),
    "the instruction must be wired into runtimeInstructions"
  );
});

test("runner emits run.started once and run.finished only on turn completion across multi-attempt execution", async () => {
  const settings = createRunnerTestSettings();
  const store = {
    getWorkspaceDir: () => runnerTestWorkspace,
    getBotId: () => "runner-test",
    getBotProfileDir: () => runnerTestWorkspace,
    getScratchDir: () => process.cwd(),
    getSessionEntriesPath: () => "entries.jsonl",
    appendContextMessage: () => "entry-1",
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {},
    appendRunDetail: () => {},
    appendRuntimeEvent: () => {},
    loadContext: () => [],
    getSessionSandboxOverride: () => null
  };
  const runner = new MomRunner(
    "telegram",
    "chat-lifecycle",
    "session-lifecycle",
    store as any,
    () => settings,
    () => settings,
    { record: () => {} } as any,
    { record: () => {} } as any,
    {
      syncExternalMemories: async () => {},
      createPromptSnapshot: async () => ({
        createdAt: new Date().toISOString(), fingerprint: "test", query: "hello", promptText: "",
        selected: [], longTerm: [], daily: []
      }),
      createProfileTurnSnapshot: async () => ({ fingerprint: "profile", items: [] })
    } as any
  );

  const emittedEvents: Array<{ stage: string; payload: any }> = [];
  (runner as any).hookManager = createRunnerHookManager(emittedEvents);

  const subscribers = new Set<(event: any) => void>();
  const emitAgentEvent = (event: any) => {
    for (const fn of subscribers) fn(event);
  };
  let attemptCount = 0;
  (runner as any).agent = {
    ...nativeTestLifecycle,
    state: {
      messages: [], tools: [], systemPrompt: "test",
      model: resolveModelSelection(settings, "text").model,
      thinkingLevel: settings.defaultThinkingLevel
    },
    sessionId: "test",
    transport: "responses",
    subscribe: (fn: (event: any) => void) => {
      subscribers.add(fn);
      return () => { subscribers.delete(fn); };
    },
    abort: () => {},
    followUp: () => {},
    clearSteeringQueue: () => {},
    prompt: async () => {
      attemptCount++;
      emitAgentEvent({ type: "agent_start" });
      emitAgentEvent({ type: "agent_end" });
    },
    continue: async (options: unknown) => {
      assert.deepEqual(options, { finalReplyOnly: true });
      attemptCount++;
      emitAgentEvent({ type: "agent_start" });
      const assistantMessage = {
        role: "assistant",
        stopReason: "stop",
        content: [{ type: "text", text: "attempt 2 answer" }],
        timestamp: Date.now()
      };
      (runner as any).agent.state.messages.push(assistantMessage);
      emitAgentEvent({
        type: "message_end",
        message: assistantMessage
      });
      emitAgentEvent({ type: "agent_end" });
    }
  };

  const ctx = createRunnerContext("test prompt");
  ctx.message.runId = "run-lifecycle-test";
  ctx.message.workspaceId = "workspace-lifecycle-test";
  const result = await runner.run(ctx);

  assert.equal(result.stopReason, "stop");
  assert.equal(attemptCount, 2);

  const startedStages = emittedEvents.filter((e) => e.stage === "run.started");
  const finishedStages = emittedEvents.filter((e) => e.stage === "run.finished");

  assert.equal(startedStages.length, 1, "run.started must only be emitted once");
  assert.equal(finishedStages.length, 1, "run.finished must only be emitted once at turn completion");
});

test("Stop during preflight never dispatches an Auto decision or starts the main model", async () => {
  const { TurnOrchestrator } = await import("./turnOrchestrator.js");
  const directory = mkdtempSync(join(tmpdir(), "molibot-cancel-decision-"));
  const orchestrator = new TurnOrchestrator(undefined, join(directory, "decisions.sqlite"));
  const settings = createRunnerTestSettings();
  settings.adaptiveThinking = { ...settings.adaptiveThinking, enabled: true, defaultStrategy: "auto", selectedDecisionModelId: "jev",
    decisionModels: [{ id: "jev", provider: "jev", baseUrl: "https://example.invalid", apiKey: "test-key" }] };
  const events: Array<{ stage: string; payload: any }> = [];
  let runner!: MomRunner;
  const store = { getWorkspaceDir: () => directory, getBotId: () => "runner-test", getBotProfileDir: () => directory, getScratchDir: () => directory,
    getSessionEntriesPath: () => join(directory, "entries.jsonl"), appendContextMessage: () => "entry",
    markSessionMessageDelivery: () => {},
    appendRunSummary: () => {}, appendRunDetail: () => {}, appendRuntimeEvent: () => {}, loadContext: () => [],
    getSessionSandboxOverride: () => null };
  const memory = { ...createRunnerTestMemory(), createPromptSnapshot: async () => {
    runner.abort();
    return createRunnerTestMemory().createPromptSnapshot();
  } };
  runner = new MomRunner("telegram", "chat-stop", "session-stop", store as any, () => settings, () => settings,
    { record: () => {} } as any, { record: () => {} } as any, memory as any, createRunnerHookManager(events), () => orchestrator);
  let prompts = 0;
  (runner as any).agent = {
    ...nativeTestLifecycle, state: { messages: [], tools: [], systemPrompt: "test", model: resolveModelSelection(settings, "text").model,
    thinkingLevel: "off" }, subscribe: () => () => {}, abort: () => {}, clearAllQueues: () => {}, followUp: () => {}, prompt: async () => { prompts++; } };
  const context = createRunnerContext("Please analyze this implementation.");
  context.message.runId = "cancel-preflight";
  context.message.workspaceId = "workspace-test";
  try {
    const result = await runner.run(context);
    assert.equal(result.stopReason, "aborted");
    assert.equal(prompts, 0);
    assert.equal(orchestrator.getTurnDecision("cancel-preflight")?.state, "pending");
    assert.equal(events.filter((event) => event.stage === "model.call.before").length, 0);
  } finally { orchestrator.close(); rmSync(directory, { recursive: true, force: true }); }
});


test("Pi requests restore the rendered prompt and tools after session context reload", async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-pi-request-"));
  try {
    const runner = await createRunnerForHookTest({ chatId: "pi-request", workspaceDir, hookManager: createRunnerHookManager([]) });
    const agent = (runner as any).agent;
    (runner as any).renderedSystemPrompt = "Bot rules and profile instructions";
    agent.state.messages = [];
    agent.state.tools = [{ name: "read", description: "Read a file", parameters: { type: "object", properties: {} }, execute: async () => ({ content: [{ type: "text", text: "file" }] }) }];
    const requested: Array<{ prompt: string; tools: string[] }> = [];
    agent.streamFunction = (model: any, context: any) => {
      requested.push({ prompt: getCurrentSystemPrompt(context.messages), tools: getCurrentTools(context.messages).map((tool) => tool.name) });
      const output = createAssistantMessageEventStream();
      output.push({ type: "done", reason: "stop", message: {
        role: "assistant", content: [{ type: "text", text: "done" }], api: model.api, provider: model.provider, model: model.id,
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "stop", timestamp: Date.now()
      } });
      output.end();
      return output;
    };
    const bind = (requestId: string) => {
      agent.startTurn();
      agent.bindRun({ storagePath: join(workspaceDir, `${requestId}.sqlite`), requestId, admissionKey: "fixture",
        models: [agent.state.model], scope: { ownerId: "fixture", executionId: requestId, stepId: "turn", planVersion: 1, authorityKey: "fixture" },
        assertStorageOwnership: () => {}, assertAuthority: () => {} });
    };
    bind("first");
    await agent.prompt("First request");
    await agent.close();
    agent.state.messages = agent.state.messages.filter((message: any) => message.role !== "system");
    bind("reload");
    await agent.prompt("After session reload");
    await agent.close();
    assert.equal(requested.length, 2);
    for (const request of requested) {
      assert.equal(request.prompt, "Bot rules and profile instructions");
      assert.ok(request.tools.includes("read"));
      assert.equal(new Set(request.tools).size, request.tools.length);
    }
    assert.equal(agent.state.messages.at(-1).content[0].text, "done");
  } finally {
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("real Runner delivers a self-contained final answer after tools and reloads the same result", async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-answer-"));
  try {
    const runner = await createRunnerForHookTest({ chatId: "answer-delivery", workspaceDir, hookManager: createRunnerHookManager([]) });
    (runner as any).getSettings = () => ({ ...createRunnerTestSettings(), permissionMode: "auto" });
    const agent = (runner as any).agent;
    const final = "设置已保存。建议保留当前配置。需要再调整频率吗？";
    const progress = "先核对配置，再保存。";
    let requests = 0;
    const prompts: string[] = [];
    agent.streamFunction = (model: any, context: any) => {
      requests++;
      const prompt = getCurrentSystemPrompt(context.messages);
      prompts.push(prompt);
      const first = requests === 1;
      const output = createAssistantMessageEventStream();
      output.push({ type: "done", reason: first ? "toolUse" : "stop", message: {
        role: "assistant", content: first ? [
          { type: "thinking", thinking: "Private reasoning." },
          { type: "text", text: progress },
          { type: "toolCall", id: "save-config", name: "write", arguments: { label: "Save settings", path: join(workspaceDir, "saved.txt"), content: "configured" } }
        ] : [{ type: "text", text: prompt.includes("<answer-delivery>") ? final : "已保存。" }],
        api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: first ? "toolUse" : "stop",
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      } });
      output.end(); return output;
    };
    const replies: string[] = [];
    const context = createRunnerContext("保存配置并给我建议，必要时追问。");
    context.replaceMessage = async (text: string) => { replies.push(text); };
    const result = await runner.run(context);
    assert.equal(result.stopReason, "stop");
    assert.equal(requests, 2, "normal post-tool reply completes delivery without another model request");
    assert.equal(replies.at(-1), final);
    assert.equal(readFileSync(join(workspaceDir, "saved.txt"), "utf8"), "configured");
    for (const prompt of prompts) assert.equal(prompt.split("<answer-delivery>").length - 1, 1);
    const { MomRuntimeStore } = await import("$lib/server/agent/session/store.js");
    const { projectConversationMessages } = await import("$lib/server/app/conversationProjection.js");
    const store = new MomRuntimeStore(workspaceDir);
    const entries = store.listSessionMessageEntries("answer-delivery", (runner as any).sessionId);
    const reply = projectConversationMessages({ conversationId: "answer", entries, metadata: [] }).messages.find(message => message.role === "assistant");
    assert.equal(reply?.content, final);
    assert.equal(reply?.resultKind, "final");
    assert.ok(reply?.steps?.some(step => step.kind === "text" && step.content === progress));
    assert.ok(reply?.steps?.some(step => step.kind === "thinking"));
    assert.equal(entries.filter(entry => entry.message.role === "toolResult").length, 1);
    assert.doesNotMatch(JSON.stringify(store.loadContext("answer-delivery", (runner as any).sessionId)), /<answer-delivery>/);
  } finally { rmSync(workspaceDir, { recursive: true, force: true }); }
});

test("real Runner applies its budget and trace hooks to nested Codemode writes", async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-codemode-"));
  const events: Array<{ stage: string; payload: any }> = [];
  try {
    const runner = await createRunnerForHookTest({ chatId: "codemode-budget", workspaceDir, hookManager: createRunnerHookManager(events) });
    const settings = { ...createRunnerTestSettings(), permissionMode: "auto", budget: { maxToolCalls: 2, maxToolFailures: 6, maxModelAttempts: 6 } };
    (runner as any).getSettings = () => settings;
    const agent = (runner as any).agent;
    const writes: any[] = [];
    agent.subscribe((event: any) => { if (event.type === "tool_execution_end" && event.toolName === "write") writes.push(event); });
    let requests = 0;
    agent.streamFunction = (model: any) => {
      requests++;
      const output = createAssistantMessageEventStream();
      const first = requests === 1;
      output.push({ type: "done", reason: first ? "toolUse" : "stop", message: {
        role: "assistant", content: first ? [{ type: "toolCall", id: "runner-code", name: "codemode", arguments: {
          code: 'await tools.write({label:"Save first",path:"first.txt",content:"one"}); await tools.write({label:"Save second",path:"second.txt",content:"two"});'
        } }] : [{ type: "text", text: "Stopped at the configured budget." }], api: model.api, provider: model.provider, model: model.id,
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: first ? "toolUse" : "stop", timestamp: Date.now()
      } });
      return output;
    };
    await runner.run(createRunnerContext("Save two files using the tool."));
    assert.ok(events.some(event => event.stage === "tool.call.before" && event.payload.toolCallId === nativeNestedToolCallId("runner-code", "runner-code:codemode:1")), JSON.stringify(agent.state.messages));
    assert.ok(events.some(event => event.stage === "tool.call.blocked" && event.payload.toolCallId === nativeNestedToolCallId("runner-code", "runner-code:codemode:2") && event.payload.blockedBy === "budget"));
    const result = agent.state.messages.find((message: any) => message.role === "toolResult" && message.toolCallId === "runner-code");
    assert.ok(result);
    const cwd = (runner as any).currentWorkingDir();
    const receipt = writes.find(event => !event.isError)?.result.details;
    assert.ok(receipt?.relativePath, JSON.stringify(writes));
    assert.equal(receipt.rootKind, "scratch");
    assert.equal(readFileSync(join(cwd, receipt.relativePath), "utf8"), "one");
    assert.equal(existsSync(join(cwd, receipt.relativePath.replace(/first\.txt$/, "second.txt"))), false);
    assert.match(JSON.stringify(result.content), /budget exceeded/);
    assert.equal(requests, 2);
  } finally { rmSync(workspaceDir, { recursive: true, force: true }); }
});

test("real Runner completes more than six successful model rounds without spending retry budget", async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-model-retries-"));
  try {
    const runner = await createRunnerForHookTest({ chatId: "model-retries", workspaceDir, hookManager: createRunnerHookManager([]) });
    (runner as any).getSettings = () => ({ ...createRunnerTestSettings(), permissionMode: "auto",
      budget: { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 6 } });
    const agent = (runner as any).agent;
    let requests = 0;
    agent.streamFunction = (model: any) => {
      requests++;
      const first = requests <= 8;
      const output = createAssistantMessageEventStream();
      output.push({ type: "done", reason: first ? "toolUse" : "stop", message: {
        role: "assistant", content: first ? [{ type: "toolCall", id: `save-${requests}`, name: "write",
          arguments: { label: "Save progress", path: join(workspaceDir, `step-${requests}.txt`), content: "done" } }] : [{ type: "text", text: "All eight steps completed." }],
        api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: first ? "toolUse" : "stop",
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      } });
      output.end(); return output;
    };
    await runner.run(createRunnerContext("Save eight progress files, then report completion."));
    assert.equal(requests, 9);
    for (let i = 1; i <= 8; i++) assert.equal(readFileSync(join(workspaceDir, `step-${i}.txt`), "utf8"), "done");
    assert.match(JSON.stringify(agent.state.messages.at(-1)), /All eight steps completed/);
    const summaries = readFileSync((runner as any).store.getRunSummaryLogPath("model-retries"), "utf8");
    assert.equal(JSON.parse(summaries.trim().split("\n").at(-1)!).budget.modelFailures, 0);
  } finally { rmSync(workspaceDir, { recursive: true, force: true }); }
});

for (const recover of [true, false]) {
  test(`real Runner ${recover ? "recovers on" : "stops after"} the sixth failed model retry`, { timeout: 20000 }, async () => {
    const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-failed-retries-"));
    try {
      const runner = await createRunnerForHookTest({ chatId: "failed-retries", workspaceDir, hookManager: createRunnerHookManager([]) });
      (runner as any).getSettings = () => ({ ...createRunnerTestSettings(), budget: { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 6 } });
      const agent = (runner as any).agent;
      let requests = 0;
      agent.streamFunction = (model: any) => {
        requests++;
        const success = recover && requests === 7;
        const message = { role: "assistant" as const, content: success ? [{ type: "text" as const, text: "Recovered" }] : [],
          api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: success ? "stop" as const : "error" as const,
          errorMessage: success ? undefined : "Chat upstream returned 429",
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        const output = createAssistantMessageEventStream();
        output.push(success ? { type: "done", reason: "stop", message } : { type: "error", reason: "error", error: message });
        output.end(); return output;
      };
      const result = await runner.run(createRunnerContext("Answer once the provider recovers."));
      assert.equal(requests, 7, "one initial request plus six retries");
      assert.equal(result.stopReason, recover ? "stop" : "error");
      if (recover) assert.match(JSON.stringify(agent.state.messages.at(-1)), /Recovered/);
    } finally { rmSync(workspaceDir, { recursive: true, force: true }); }
  });
}

for (const parentReply of ["report", "silent"] as const) {
  test(`real Runner reports a stopped child when the parent reply is ${parentReply}`, { timeout: 10000 }, async () => {
    const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-child-report-"));
    const replaced: string[] = [];
    let roots = 0, children = 0;
    const runner = await createRunnerForHookTest({ chatId: `child-report-${parentReply}`, workspaceDir, hookManager: createRunnerHookManager([]) });
    const agent = (runner as any).agent;
    const bind = agent.bindRun.bind(agent);
    agent.bindRun = (input: any) => bind({ ...input, childBudgetLimits: { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 2 } });
    agent.streamFunction = (model: any, context: any) => {
      const prompt = getCurrentSystemPrompt(context.messages);
      const child = !prompt.includes("<subagents>");
      if (child) { children++; throw new Error("Fixture model unavailable"); }
      roots++;
      assert.match(prompt, /A child failure or budget stop is not completion/);
      if (roots > 1) {
        const receipts = JSON.stringify(context.messages);
        assert.match(receipts, /not completed/);
        assert.match(receipts, /model failures/);
      }
      const message = {
        role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
        content: roots === 1 ? [{ type: "toolCall", id: "delegate", name: "subagent", arguments: { agent: "worker", task: "Translate article and validate files" } }]
          : [{ type: "text", text: parentReply === "silent" ? "[SILENT]" : "未完成：子任务模型失败重试耗尽；尚未生成文件，验证未执行。" }],
        stopReason: roots === 1 ? "toolUse" : "stop",
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      };
      const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: roots === 1 ? "toolUse" : "stop", message } as any); stream.end(); return stream;
    };
    const context = createRunnerContext("Translate the article and report completion.");
    context.replaceMessage = async (text: string) => { replaced.push(text); };
    try {
      const result = await runner.run(context);
      assert.equal(children, 3); assert.equal(roots, 2);
      assert.match(replaced.join("\n"), /未完成/);
      if (parentReply === "silent") {
        assert.equal(result.stopReason, "error");
        assert.match(replaced.join("\n"), /停止原因|停到哪一步|完成情况/);
      }
      const childReceipt = agent.state.messages.find((message: any) => message.role === "toolResult" && message.toolName === "subagent");
      assert.equal(childReceipt?.isError, true);
    } finally { await agent.close(); rmSync(workspaceDir, { recursive: true, force: true }); }
  });
}

for (const source of ["orphan_recovery", "client_disconnect"] as const) {
  test(`${source} cannot cancel background execution or a replacement run`, () => {
    const runner = Object.create(MomRunner.prototype) as MomRunner;
    const state = runner as any;
    state.running = true;
    state.activeHookContext = { runId: "background-attempt" };
    state.activeExecutionOwner = "runtime";
    const aborted: string[] = [];
    state.abort = (reason: string) => aborted.push(reason);
    assert.equal(runner.abortRun({ runId: "background-attempt", source }), false);
    state.activeExecutionOwner = "client";
    state.activeHookContext = { runId: "replacement-turn" };
    assert.equal(runner.abortRun({ runId: "old-turn", source }), false);
    assert.deepEqual(aborted, []);
    assert.equal(runner.abortRun({ runId: "replacement-turn", source }), true);
    assert.deepEqual(aborted, [source]);
    state.running = false;
    assert.equal(runner.abortRun({ runId: "replacement-turn", source }), false);
  });
}

for (const isEvent of [false, true]) {
  test(`actual run owns transport cancellation only when foreground (isEvent=${isEvent})`, async () => {
    const runner = await createRunnerForHookTest({
      chatId: `cancel-owner-${isEvent}`, workspaceDir: runnerTestWorkspace,
      hookManager: createRunnerHookManager([])
    });
    const state = runner as any;
    const disconnected = new AbortController();
    const listeners = new Set<unknown>();
    const add = disconnected.signal.addEventListener.bind(disconnected.signal);
    const remove = disconnected.signal.removeEventListener.bind(disconnected.signal);
    disconnected.signal.addEventListener = ((type: string, listener: any, options: any) => {
      if (type === "abort") listeners.add(listener);
      add(type, listener, options);
    }) as typeof disconnected.signal.addEventListener;
    disconnected.signal.removeEventListener = ((type: string, listener: any, options: any) => {
      if (type === "abort") listeners.delete(listener);
      remove(type, listener, options);
    }) as typeof disconnected.signal.removeEventListener;
    const aborted: string[] = [];
    state.abort = (source: string) => aborted.push(source);
    state.agent = {
      ...nativeTestLifecycle,
      state: { messages: [], tools: [], systemPrompt: "test",
        model: resolveModelSelection(createRunnerTestSettings(), "text").model, thinkingLevel: "off" },
      subscribe: () => () => {},
      prompt: async () => {
        const runId = state.activeHookContext.runId;
        assert.equal(runner.abortRun({ runId: "stale-run", source: "orphan_recovery" }), false);
        assert.equal(runner.abortRun({ runId, source: "orphan_recovery" }), !isEvent);
        disconnected.abort();
        assert.deepEqual(aborted, isEvent ? [] : ["orphan_recovery", "client_disconnect"]);
        throw new Error("stream exploded");
      }
    };
    const ctx = createRunnerContext("hello");
    ctx.message.isEvent = isEvent;
    ctx.clientSignal = disconnected.signal;
    const result = await runner.run(ctx);
    assert.equal(result.stopReason, "error");
    assert.equal(listeners.size, 0);
    state.running = true;
    state.activeExecutionOwner = "client";
    state.activeHookContext = { runId: "replacement-run" };
    disconnected.signal.dispatchEvent(new Event("abort"));
    assert.deepEqual(aborted, isEvent ? [] : ["orphan_recovery", "client_disconnect"]);
    state.running = false;
  });
}

for (const succeeds of [true, false]) test(`App Runner ${succeeds ? "recovers past the legacy failure limit after a write" : "exhausts ten retries without fallback or outer replay"}`, { timeout: 25000 }, async t => {
  const { getPiModels } = await import("$lib/server/providers/piRuntime.js");
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-app-runner-"));
  let runner: MomRunner | undefined;
  try {
    runner = await createRunnerForHookTest({ chatId: "app-retry", workspaceDir, hookManager: createRunnerHookManager([]) });
    const settings = { ...createRunnerTestSettings(), permissionMode: "auto" as const };
    settings.customProviders[0]!.models.push({ ...settings.customProviders[0]!.models[0]!, id: "fallback-model" });
    (runner as any).getSettings = () => settings;
    const agent = (runner as any).agent;
    const models = getPiModels();
    const getModel = models.getModel.bind(models);
    t.mock.method(models, "getModel", (provider: string, id: string) => provider === "runner-test" ? { ...agent.state.model, id } : getModel(provider, id));
    // Only shorten the injected transport waits; native task ownership and persistence still run normally.
    const setTimer = globalThis.setTimeout;
    t.mock.method(globalThis, "setTimeout", (callback: any, ms: number, ...args: any[]) => setTimer(callback, ms >= 100 && ms <= 1000 ? 1 : ms, ...args));
    const requested: string[] = [];
    const events: any[] = [];
    t.mock.method(models, "streamSimple", (model: any) => {
      requested.push(model.id);
      const first = requested.length === 1 && succeeds;
      const success = succeeds && requested.length === 9;
      const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id,
        content: first ? [{ type: "toolCall", id: "write-once", name: "write", arguments: { label: "Save once", path: join(workspaceDir, "once.txt"), content: "saved" } }]
          : success ? [{ type: "text", text: "Recovered after saving once" }] : [],
        stopReason: first ? "toolUse" : success ? "stop" : "error", errorMessage: first || success ? undefined : "fetch failed", timestamp: Date.now(),
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const stream = createAssistantMessageEventStream();
      stream.push({ type: message.stopReason === "error" ? "error" : "done", reason: message.stopReason, [message.stopReason === "error" ? "error" : "message"]: message } as any);
      stream.end(); return stream;
    });
    const context = createRunnerContext("Save the file once and report the result.");
    context.channel = "web";
    context.retryPolicy = "app";
    context.onRunnerEvent = async (event: unknown) => { events.push(event); };
    const result = await runner.run(context);
    assert.equal(result.stopReason, succeeds ? "stop" : "error", result.errorMessage);
    assert.equal(requested.length, succeeds ? 9 : 11);
    assert.ok(requested.every(id => id === "fake-model"));
    assert.ok(events.some(event => event.type === "model_retry" && event.strategy === "app" && event.attempt > 6));
    if (succeeds) {
      assert.equal(readFileSync(join(workspaceDir, "once.txt"), "utf8"), "saved");
      assert.equal(agent.state.messages.filter((message: any) => message.role === "toolResult").length, 1);
      assert.ok(events.some(event => event.type === "model_retry" && event.phase === "recovered"));
    }
  } finally { t.mock.restoreAll(); await (runner as any)?.agent.close(); rmSync(workspaceDir, { recursive: true, force: true }); }
});

for (const outcome of ["recovers", "exhausts retries", "blocks a tool called during retry"] as const) test(`Runner ${outcome} after a post-tool empty reply without replaying the write`, { timeout: 10000 }, async (t) => {
  const { getPiModels } = await import("$lib/server/providers/piRuntime.js");
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-empty-reply-"));
  const chatId = "empty-reply";
  const channel = outcome === "recovers" ? "web" : "weixin";
  const events: Array<{ stage: string; payload: any }> = [];
  let runner: MomRunner | undefined;
  try {
    runner = await createRunnerForHookTest({ chatId, channel, workspaceDir, hookManager: createRunnerHookManager(events) });
    const settings = { ...createRunnerTestSettings(), permissionMode: "auto" as const };
    (runner as any).getSettings = () => settings;
    const path = join(workspaceDir, "saved.txt");
    const requestText = "Save the configuration and report the result.";
    const final = "The configuration was saved.";
    const call = { type: "toolCall" as const, id: "save-once", name: "write",
      arguments: { path, content: "configured", label: "Save configuration" } };
    const requests: Array<{ messages: string; tools: string[] }> = [];
    const recovers = outcome !== "exhausts retries";
    const finalRequest = outcome === "recovers" ? 3 : 4;
    const models = getPiModels();
    const getModel = models.getModel.bind(models);
    t.mock.method(models, "getModel", (provider: string, id: string) => provider === "runner-test"
      ? { ...(runner as any).agent.state.model, id }
      : getModel(provider, id));
    t.mock.method(models, "streamSimple", (model: any, context: Parameters<typeof models.streamSimple>[1]) => {
      requests.push({ messages: JSON.stringify(context.messages), tools: getCurrentTools(context.messages).map(tool => tool.name) });
      const index = requests.length;
      const attemptsWriteAgain = index === 3 && outcome === "blocks a tool called during retry";
      const stopReason = index === 1 || attemptsWriteAgain ? "toolUse" : "stop";
      const content = index === 1 ? [call] : attemptsWriteAgain
        ? [{ ...call, id: "unexpected-write", arguments: { ...call.arguments, content: "overwritten" } }]
        : recovers && index === finalRequest
        ? [{ type: "text", text: final }]
        : index === 2 ? [{ type: "thinking", thinking: "Reasoning without an answer" }] : [];
      const message = {
        role: "assistant", api: model.api, provider: model.provider, model: model.id,
        stopReason, timestamp: Date.now(), content,
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      };
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "done", reason: stopReason, message } as any);
      stream.end();
      return stream;
    });
    const replies: string[] = [];
    const context = createRunnerContext(requestText);
    context.channel = channel;
    if (channel === "web") context.retryPolicy = "app";
    context.replaceMessage = async (text: string) => { replies.push(text); };
    const result = await runner.run(context);

    assert.equal(requests.length, finalRequest, "each retry sends a fresh model request");
    assert.ok(requests[0].tools.includes("write"), "the original request can use tools");
    for (const retry of requests.slice(2)) {
      assert.deepEqual(retry.tools, [], "the retry can only produce a final reply");
      assert.match(retry.messages, /"role":"toolResult".*"toolCallId":"save-once"/);
      assert.doesNotMatch(retry.messages, /Reasoning without an answer/);
    }
    assert.equal(events.filter(event => event.stage === "tool.call.before" && event.payload.toolName === "write").length, 1);
    assert.equal(readFileSync(path, "utf8"), "configured");
    const saved = (runner as any).store.loadContext(chatId, (runner as any).sessionId);
    assert.equal(saved.filter((message: any) => message.role === "toolResult" && message.toolCallId === "save-once").length, 1);
    assert.equal(saved.filter((message: any) => message.role === "user").length, 1);
    assert.doesNotMatch(JSON.stringify(saved), /The previous response contained no visible reply text/);
    assert.equal(result.stopReason, recovers ? "stop" : "error", result.errorMessage);
    if (recovers) assert.deepEqual(replies, [final]);
    else assert.equal(result.errorMessage, "Model returned an empty response.");
  } finally {
    t.mock.restoreAll();
    await (runner as any)?.agent.close();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("WeChat Runner retries a post-tool connection timeout from the same results", { timeout: 10000 }, async (t) => {
  const { getPiModels } = await import("$lib/server/providers/piRuntime.js");
  const { sharedModelHealthCircuit } = await import("./modelHealthCircuit.js");
  sharedModelHealthCircuit.reset();
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-wechat-retry-"));
  const chatId = "wechat-retry";
  const events: Array<{ stage: string; payload: any }> = [];
  let runner: MomRunner | undefined;
  try {
    runner = await createRunnerForHookTest({ chatId, channel: "weixin", workspaceDir, hookManager: createRunnerHookManager(events) });
    (runner as any).getSettings = () => ({ ...createRunnerTestSettings(), permissionMode: "auto" });
    const path = join(workspaceDir, "saved.txt");
    const final = "已保存配置。";
    const requests: string[] = [];
    const models = getPiModels();
    const getModel = models.getModel.bind(models);
    t.mock.method(models, "getModel", (provider: string, id: string) => provider === "runner-test"
      ? { ...(runner as any).agent.state.model, id }
      : getModel(provider, id));
    t.mock.method(models, "streamSimple", (model: any, context: any) => {
      requests.push(JSON.stringify(context.messages));
      const first = requests.length === 1;
      const timeout = requests.length === 2;
      const stopReason = first ? "toolUse" : timeout ? "error" : "stop";
      const message = {
        role: "assistant", api: model.api, provider: model.provider, model: model.id, stopReason, timestamp: Date.now(),
        content: first ? [{ type: "toolCall", id: "save-once", name: "write", arguments: { path, content: "configured", label: "Save configuration" } }]
          : timeout ? [] : [{ type: "text", text: final }],
        errorMessage: timeout ? "Request timed out.: Connect Timeout Error (attempted address: example.invalid:443, timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)" : undefined,
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      };
      const stream = createAssistantMessageEventStream();
      stream.push(timeout ? { type: "error", reason: "error", error: message } as any : { type: "done", reason: stopReason, message } as any);
      stream.end();
      return stream;
    });
    const replies: string[] = [];
    const context = createRunnerContext("保存配置并汇报结果。");
    context.channel = "weixin";
    context.replaceMessage = async (text: string) => { replies.push(text); };
    const result = await runner.run(context);

    assert.equal(result.stopReason, "stop", result.errorMessage);
    assert.equal(requests.length, 3);
    assert.equal(requests[1], requests[2], "retry uses the same model context");
    assert.match(requests[2], /"role":"toolResult"/);
    assert.equal(events.filter(event => event.stage === "tool.call.before" && event.payload.toolName === "write").length, 1);
    assert.equal(readFileSync(path, "utf8"), "configured");
    assert.deepEqual(replies, [final]);
  } finally {
    t.mock.restoreAll();
    sharedModelHealthCircuit.reset();
    await (runner as any)?.agent.close();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("WeChat Runner absorbs a pre-tool connection reset inside the same generation", { timeout: 15000 }, async (t) => {
  const { getPiModels } = await import("$lib/server/providers/piRuntime.js");
  const { sharedModelHealthCircuit } = await import("./modelHealthCircuit.js");
  sharedModelHealthCircuit.reset();
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-wechat-reset-"));
  const chatId = "wechat-reset";
  const events: Array<{ stage: string; payload: any }> = [];
  let runner: MomRunner | undefined;
  try {
    runner = await createRunnerForHookTest({ chatId, channel: "weixin", workspaceDir, hookManager: createRunnerHookManager(events) });
    (runner as any).getSettings = () => ({ ...createRunnerTestSettings(), permissionMode: "auto" });
    const final = "网络恢复后正常回答。";
    const requests: string[] = [];
    const sentAt: number[] = [];
    const models = getPiModels();
    const getModel = models.getModel.bind(models);
    t.mock.method(models, "getModel", (provider: string, id: string) => provider === "runner-test"
      ? { ...(runner as any).agent.state.model, id }
      : getModel(provider, id));
    t.mock.method(models, "streamSimple", (model: any, context: any) => {
      requests.push(JSON.stringify(context.messages));
      sentAt.push(Date.now());
      const disconnected = requests.length === 1;
      const message = {
        role: "assistant", api: model.api, provider: model.provider, model: model.id,
        stopReason: disconnected ? "error" : "stop", timestamp: Date.now(),
        content: disconnected ? [] : [{ type: "text", text: final }],
        errorMessage: disconnected
          ? "Connection error.: Client network socket disconnected before secure TLS connection was established (ECONNRESET)"
          : undefined,
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      };
      const stream = createAssistantMessageEventStream();
      stream.push(disconnected ? { type: "error", reason: "error", error: message } as any : { type: "done", reason: "stop", message } as any);
      stream.end();
      return stream;
    });
    const replies: string[] = [];
    const context = createRunnerContext("现在回答我的问题。");
    context.channel = "weixin";
    context.replaceMessage = async (text: string) => { replies.push(text); };
    const result = await runner.run(context);

    assert.equal(result.stopReason, "stop", result.errorMessage);
    assert.equal(requests.length, 2);
    assert.equal(requests[0], requests[1], "retry resends the unchanged context");
    assert.doesNotMatch(requests[1], /"role":"toolResult"/);
    // The reset is absorbed at the transport layer (2s backoff), not by the
    // outer 1s attempt retry — no new generation and no model failure recorded.
    assert.ok(sentAt[1] - sentAt[0] >= 1800, `expected in-generation retry backoff, got ${sentAt[1] - sentAt[0]}ms`);
    assert.deepEqual(replies, [final]);
  } finally {
    t.mock.restoreAll();
    sharedModelHealthCircuit.reset();
    await (runner as any)?.agent.close();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("real Runner exhausts only the 429 transport retries before switching models", { timeout: 20000 }, async (t) => {
  const { getPiModels } = await import("$lib/server/providers/piRuntime.js");
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-429-fallback-"));
  let runner: MomRunner | undefined;
  try {
    runner = await createRunnerForHookTest({ chatId: "429-fallback", workspaceDir, hookManager: createRunnerHookManager([]) });
    const settings = createRunnerTestSettings();
    settings.customProviders[0]!.models.push({ ...settings.customProviders[0]!.models[0]!, id: "fallback-model" });
    (runner as any).getSettings = () => settings;
    const agent = (runner as any).agent;
    const models = getPiModels();
    const getModel = models.getModel.bind(models);
    t.mock.method(models, "getModel", (provider: string, id: string) => provider === "runner-test"
      ? { ...agent.state.model, id }
      : getModel(provider, id));
    const requested: string[] = [];
    t.mock.method(models, "streamSimple", (model: any) => {
      requested.push(model.id);
      const success = model.id === "fallback-model";
      const message = { role: "assistant" as const, api: model.api, provider: model.provider, model: model.id,
        content: success ? [{ type: "text" as const, text: "Fallback recovered" }] : [],
        stopReason: success ? "stop" as const : "error" as const, timestamp: Date.now(),
        errorMessage: success ? undefined : "429 Too Many Requests; Retry-After: 1",
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const stream = createAssistantMessageEventStream();
      stream.push(success ? { type: "done", reason: "stop", message } : { type: "error", reason: "error", error: message });
      stream.end();
      return stream;
    });
    const result = await runner.run(createRunnerContext("Answer with the available model."));
    assert.equal(result.stopReason, "stop");
    assert.deepEqual(requested, [...Array(6).fill("fake-model"), "fallback-model"]);
    assert.match(JSON.stringify(agent.state.messages.at(-1)), /Fallback recovered/);
  } finally {
    t.mock.restoreAll();
    await (runner as any)?.agent.close();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

for (const scenario of ["fails", "succeeds", "takes over after a circuit opens"] as const) {
  const fallbackSucceeds = scenario !== "fails";
  const circuitOpen = scenario === "takes over after a circuit opens";
  test(`real Runner never resends historical replies when fallback ${scenario}`, { timeout: 20000 }, async () => {
    const { modelHealthIdentity, sharedModelHealthCircuit } = await import("./modelHealthCircuit.js");
    sharedModelHealthCircuit.reset();
    const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-runner-history-boundary-"));
    let runner: MomRunner | undefined;
    try {
      const chatId = "history-boundary";
      runner = await createRunnerForHookTest({ chatId, workspaceDir, hookManager: createRunnerHookManager([]) });
      const settings = createRunnerTestSettings();
      settings.customProviders[0]!.models.push({ ...settings.customProviders[0]!.models[0]!, id: "fallback-model" });
      (runner as any).getSettings = () => settings;
      const agent = (runner as any).agent;
      if (circuitOpen) {
        const model = agent.state.model;
        sharedModelHealthCircuit.recordFailure(model.provider,
          modelHealthIdentity(model, await resolveApiKeyForModel(model, settings)), "401: API key expired");
      }
      const store = (runner as any).store;
      const sessionId = (runner as any).sessionId;
      const history = Array.from({ length: 7 }, (_, index) => ({
        role: "assistant", api: "openai-completions", provider: "runner-test", model: "fake-model",
        content: [{ type: "text", text: `HISTORICAL ANSWER ${index}` }], stopReason: "stop", timestamp: index + 1,
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      }));
      for (const message of history) store.appendContextMessage(chatId, message, sessionId);
      agent.state.messages = [...history];
      const requested: string[] = [];
      agent.streamFunction = (model: any) => {
        requested.push(model.id);
        const success = fallbackSucceeds && model.id === "fallback-model";
        const message = { ...history[0], model: model.id, timestamp: Date.now(),
          content: success ? [{ type: "text", text: "CURRENT TURN ANSWER" }] : [],
          stopReason: success ? "stop" : "error", errorMessage: success ? undefined : model.id === "fake-model" ? "401: API key expired" : "413 <html><title>Request Entity Too Large</title></html>" };
        const stream = createAssistantMessageEventStream();
        stream.push(success ? { type: "done", reason: "stop", message } as any : { type: "error", reason: "error", error: message } as any);
        stream.end(); return stream;
      };
      const sent: string[] = [];
      const context = createRunnerContext("A new question");
      context.respond = context.respondInThread = context.replaceMessage = async (text: string) => { sent.push(text); };
      const result = await runner.run(context);
      assert.deepEqual(requested, circuitOpen ? ["fallback-model"] : ["fake-model", "fallback-model"]);
      assert.equal(result.stopReason, fallbackSucceeds ? "stop" : "error");
      assert.doesNotMatch(sent.join("\n"), /HISTORICAL ANSWER|baseUrl=|endpoint=|type=request_error|401:|413:|<html>/);
      const summaries = readFileSync(store.getRunSummaryLogPath(chatId), "utf8").trim().split("\n").map(line => JSON.parse(line));
      assert.doesNotMatch(summaries.at(-1).finalText, /HISTORICAL ANSWER/);
      assert.equal(summaries.at(-1).usedFallbackModel, fallbackSucceeds);
      const appended = store.loadContext(chatId, sessionId).slice(history.length);
      if (fallbackSucceeds) {
        assert.ok(sent.includes("CURRENT TURN ANSWER"));
        assert.match(JSON.stringify(appended), /CURRENT TURN ANSWER/);
      } else {
        assert.ok(sent.length > 0, "the failure must be visible");
        assert.equal(summaries.at(-1).stopReason, "error");
        assert.ok(appended.some((message: any) => message.role === "assistant" && message.stopReason === "error"));
      }
    } finally { sharedModelHealthCircuit.reset(); await (runner as any)?.agent.close(); rmSync(workspaceDir, { recursive: true, force: true }); }
  });
}

for (const staged of [true, false]) test(`project file verification keeps Feishu and reopened history aligned (temporary=${staged})`, async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-claim-"));
  try {
    const chatId = "file-verification";
    const runner = await createRunnerForHookTest({ chatId, workspaceDir, hookManager: createRunnerHookManager([]) });
    const answer = staged ? "还没发。原文已保存到 /tmp/article.md。" : "还没发。文件已保存到 docs/article.md。请选择语言。";
    (runner as any).agent.streamFunction = (model: any) => {
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "done", reason: "stop", message: {
        role: "assistant", content: [{ type: "text", text: answer }], stopReason: "stop",
        api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
      } });
      stream.end();
      return stream;
    };
    const replies: string[] = [];
    const ctx = createRunnerContext("发了吗");
    ctx.channel = "feishu";
    ctx.project = { id: "article", name: "article", scratchDir: join(workspaceDir, "scratch"), rootPath: workspaceDir };
    ctx.replaceMessage = async (text: string) => { replies.push(text); };
    const result = await runner.run(ctx);
    assert.equal(result.stopReason, "stop");
    assert.equal(replies.length, 1);
    if (staged) assert.equal(replies[0], answer);
    else assert.match(replies[0], /还没发。.*无法确认.*请选择语言/);
    const { MomRuntimeStore } = await import("$lib/server/agent/session/store.js");
    const { projectConversationMessages } = await import("$lib/server/app/conversationProjection.js");
    const entries = new MomRuntimeStore(workspaceDir).listSessionMessageEntries(chatId, (runner as any).sessionId);
    const messages = projectConversationMessages({ conversationId: "s", entries, metadata: [
      { id: "reply", conversationId: "s", role: "assistant", contextBacked: false, content: replies[0], createdAt: new Date().toISOString() }
    ] }).messages.filter(m => m.role === "assistant");
    assert.deepEqual(messages.map(m => m.content), replies);
    assert.deepEqual(messages[0].steps?.filter(s => s.kind === "result").map(s => s.content), replies);
  } finally { rmSync(workspaceDir, { recursive: true, force: true }); }
});
