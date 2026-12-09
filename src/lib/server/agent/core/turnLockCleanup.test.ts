import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createDefaultHookManager } from "$lib/server/agent/hooks/index.js";
import { createPiToolRegistry } from "$lib/server/agent/durable/piToolRegistry.js";
import { MomRunner } from "$lib/server/agent/core/runner.js";
import { RunnerPool } from "$lib/server/agent/core/runnerPool.js";
import { TurnOrchestrator } from "$lib/server/agent/core/turnOrchestrator.js";
import type { ChannelInboundMessage, MomContext } from "$lib/server/agent/core/types.js";
import { resolveDataRootFromWorkspacePath } from "$lib/server/agent/session/workspace.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { AiUsageTracker } from "$lib/server/usage/tracker.js";
import { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";

function createTestOrchestrator(dbPath: string): TurnOrchestrator {
  const orchestrator = new TurnOrchestrator(undefined, dbPath);
  orchestrator.getRunStatus("bootstrap");
  const db = new DatabaseSync(dbPath);
  try {
    const now = new Date().toISOString();
    db.prepare(
      "INSERT OR IGNORE INTO workspaces (id, name, created_at, updated_at) VALUES ('personal', 'Personal', ?, ?)"
    ).run(now, now);
  } finally {
    db.close();
  }
  return orchestrator;
}

function createTestSettings(valid = true): RuntimeSettings {
  if (!valid) {
    return {
      ...defaultRuntimeSettings,
      providerMode: "custom",
      defaultCustomProviderId: "missing",
      modelRouting: {
        ...defaultRuntimeSettings.modelRouting,
        textModelKey: ""
      },
      customProviders: []
    };
  }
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

function createFakeMemory() {
  return {
    syncExternalMemories: async () => undefined,
    createPromptSnapshot: async (scope: any, query: string) => ({
      scope,
      query,
      createdAt: new Date().toISOString(),
      fingerprint: "fp",
      selected: [],
      longTerm: [],
      daily: []
    }),
    createProfileTurnSnapshot: async () => undefined,
    recordSuccessfulInjectionUsage: async () => undefined
  } as any;
}

function createRunnerContext(workspaceDir: string, chatId: string, sessionId: string, text = "hello"): MomContext & {
  message: ChannelInboundMessage & { runId?: string };
} {
  return {
    channel: "web" as const,
    workspaceDir,
    chatDir: join(workspaceDir, chatId),
    message: {
      chatId,
      chatType: "private" as const,
      messageId: Date.now(),
      userId: "user-1",
      userName: "Tester",
      text,
      ts: `${Date.now() / 1000}`,
      attachments: [],
      imageContents: [],
      sessionId
    },
    respond: async () => undefined,
    replaceMessage: async () => undefined,
    respondInThread: async () => undefined,
    setTyping: async () => undefined,
    setWorking: async () => undefined,
    deleteMessage: async () => undefined,
    uploadFile: async () => undefined
  };
}

test("runner releases heartbeat, turn lock, and running state even when catch persistence and PiRecoveryStore cleanup fail", async () => {
  const rootDir = mkdtempSync(join(tmpdir(), "molibot-turn-lock-cleanup-"));
  const workspaceDir = join(rootDir, "workspace");
  mkdirSync(workspaceDir, { recursive: true });
  const orchestrator = createTestOrchestrator(join(rootDir, "runs.sqlite"));

  let heartbeatStarted = 0;
  let heartbeatStopped = 0;
  const origStartHeartbeat = orchestrator.startTurnHeartbeat.bind(orchestrator);
  orchestrator.startTurnHeartbeat = (runId: string, intervalMs?: number) => {
    heartbeatStarted += 1;
    const stop = origStartHeartbeat(runId, intervalMs);
    return () => {
      heartbeatStopped += 1;
      stop();
    };
  };

  try {
    const store = new MomRuntimeStore(workspaceDir);
    const settings = createTestSettings(true);
    const runner = new MomRunner(
      "web",
      "chat-lock-1",
      "session-lock-1",
      store,
      () => settings,
      () => settings,
      new AiUsageTracker({ usageDir: join(rootDir, "usage") }),
      new ModelErrorTracker({ logsFile: join(rootDir, "logs", "model-errors.jsonl") }),
      createFakeMemory(),
      createDefaultHookManager({ settings, getSettings: () => settings }),
      () => orchestrator
    );

    const agent = (runner as any).agent;
    let agentClosed = false;
    const origClose = agent.close.bind(agent);
    agent.close = async () => {
      agentClosed = true;
      await origClose();
    };

    // Simulate FD/SQLite exhaustion right as the turn fails:
    // 1) agent.prompt throws
    // 2) catch-block appendContextMessage throws (skipping commitTurn if unguarded)
    // 3) PiRecoveryStore path becomes a directory so `new PiRecoveryStore()` throws SQLITE_CANTOPEN in finally
    const piRecoveryPath = join(resolveDataRootFromWorkspacePath(workspaceDir), "runtime", "pi-recovery.sqlite");
    agent.prompt = async () => {
      rmSync(piRecoveryPath, { recursive: true, force: true });
      mkdirSync(piRecoveryPath, { recursive: true });
      throw new Error("EMFILE: too many open files");
    };
    const origAppendContext = store.appendContextMessage.bind(store);
    let appendCount = 0;
    store.appendContextMessage = (...args: Parameters<typeof store.appendContextMessage>) => {
      appendCount += 1;
      if (appendCount >= 2) {
        throw new Error("EMFILE: unable to append context");
      }
      return origAppendContext(...args);
    };

    const ctx = createRunnerContext(workspaceDir, "chat-lock-1", "session-lock-1");
    await runner.run(ctx).catch(() => undefined);

    assert.equal(heartbeatStarted, 1, "turn heartbeat should have started");
    assert.equal(heartbeatStopped, 1, "turn heartbeat must be stopped even when PiRecoveryStore fails in finally");
    assert.equal(agentClosed, true, "agent.close() must still run when PiRecoveryStore fails in finally");
    assert.equal(runner.isRunning(), false, "runner.isRunning() must reset to false");
    assert.notEqual(
      orchestrator.getRunStatus(ctx.message.runId!),
      "running",
      "turn lock in SQLite must not remain running"
    );

    // Next turn in the same session must NOT fail with "Another run is currently active in this session."
    const nextTurn = orchestrator.prepareTurn({
      chatId: "chat-lock-1",
      sessionId: "session-lock-1",
      message: createRunnerContext(workspaceDir, "chat-lock-1", "session-lock-1", "next").message
    });
    assert.ok(nextTurn.runId);
  } finally {
    orchestrator.close();
    rmSync(rootDir, { recursive: true, force: true });
  }
});

test("runner resets running flag and releases turn lock on settingsError early return", async () => {
  const rootDir = mkdtempSync(join(tmpdir(), "molibot-turn-lock-settings-"));
  const workspaceDir = join(rootDir, "workspace");
  mkdirSync(workspaceDir, { recursive: true });
  const orchestrator = createTestOrchestrator(join(rootDir, "runs.sqlite"));

  try {
    const store = new MomRuntimeStore(workspaceDir);
    const settings = createTestSettings(false);
    const runner = new MomRunner(
      "web",
      "chat-lock-2",
      "session-lock-2",
      store,
      () => settings,
      () => settings,
      new AiUsageTracker({ usageDir: join(rootDir, "usage") }),
      new ModelErrorTracker({ logsFile: join(rootDir, "logs", "model-errors.jsonl") }),
      createFakeMemory(),
      createDefaultHookManager({ settings, getSettings: () => settings }),
      () => orchestrator
    );

    const ctx = createRunnerContext(workspaceDir, "chat-lock-2", "session-lock-2");
    const result = await runner.run(ctx);
    assert.equal(result.stopReason, "error");
    assert.equal(runner.isRunning(), false, "runner.isRunning() must reset to false after settingsError");
    assert.equal(orchestrator.getRunStatus(ctx.message.runId!), "failed");
  } finally {
    orchestrator.close();
    rmSync(rootDir, { recursive: true, force: true });
  }
});

test("runner resets running flag and releases turn lock if setup throws before main try block", async () => {
  const rootDir = mkdtempSync(join(tmpdir(), "molibot-turn-lock-setup-"));
  const workspaceDir = join(rootDir, "workspace");
  mkdirSync(workspaceDir, { recursive: true });
  const orchestrator = createTestOrchestrator(join(rootDir, "runs.sqlite"));

  try {
    const store = new MomRuntimeStore(workspaceDir);
    const settings = createTestSettings(true);
    const failingMemory = {
      ...createFakeMemory(),
      syncExternalMemories: async () => {
        throw new Error("Memory store unavailable");
      }
    };
    const runner = new MomRunner(
      "web",
      "chat-lock-3",
      "session-lock-3",
      store,
      () => settings,
      () => settings,
      new AiUsageTracker({ usageDir: join(rootDir, "usage") }),
      new ModelErrorTracker({ logsFile: join(rootDir, "logs", "model-errors.jsonl") }),
      failingMemory,
      createDefaultHookManager({ settings, getSettings: () => settings }),
      () => orchestrator
    );

    const ctx = createRunnerContext(workspaceDir, "chat-lock-3", "session-lock-3");
    await assert.rejects(() => runner.run(ctx), /Memory store unavailable/);
    assert.equal(runner.isRunning(), false, "runner.isRunning() must reset to false when setup throws");
    assert.equal(
      orchestrator.getRunStatus(ctx.message.runId!),
      "failed",
      "turn lock in SQLite must be released when setup throws"
    );
  } finally {
    orchestrator.close();
    rmSync(rootDir, { recursive: true, force: true });
  }
});

test("RunnerPool.abortRuntimeRun releases TurnOrchestrator session lock before resetting runner", async () => {
  const rootDir = mkdtempSync(join(tmpdir(), "molibot-pool-abort-lock-"));
  const workspaceDir = join(rootDir, "workspace");
  mkdirSync(workspaceDir, { recursive: true });
  const orchestrator = createTestOrchestrator(join(rootDir, "runs.sqlite"));

  try {
    const store = new MomRuntimeStore(workspaceDir);
    const settings = createTestSettings(true);
    const pool = new RunnerPool(
      "web",
      store,
      () => settings,
      () => settings,
      new AiUsageTracker({ usageDir: join(rootDir, "usage") }),
      new ModelErrorTracker({ logsFile: join(rootDir, "logs", "model-errors.jsonl") }),
      createFakeMemory(),
      createDefaultHookManager({ settings, getSettings: () => settings }),
      undefined,
      () => orchestrator
    );

    const runner = pool.get("chat-pool-1", "session-pool-1");
    const turn = orchestrator.prepareTurn({
      chatId: "chat-pool-1",
      sessionId: "session-pool-1",
      message: createRunnerContext(workspaceDir, "chat-pool-1", "session-pool-1").message
    });
    // Simulate a live runner whose snapshot reports this run
    (runner as any).running = true;
    (runner as any).activeHookContext = { runId: turn.runId };

    const aborted = pool.abortRuntimeRun({
      channel: "web",
      botId: store.getBotId(),
      chatId: "chat-pool-1",
      sessionId: "session-pool-1",
      runId: turn.runId
    });
    assert.equal(aborted, true);
    assert.equal(orchestrator.getRunStatus(turn.runId), "aborted");

    // A fresh turn on the reset pool must not hit ACTIVE_TURN_CONFLICT_ERROR_MESSAGE
    const nextTurn = orchestrator.prepareTurn({
      chatId: "chat-pool-1",
      sessionId: "session-pool-1",
      message: createRunnerContext(workspaceDir, "chat-pool-1", "session-pool-1", "after stop").message
    });
    assert.ok(nextTurn.runId);
  } finally {
    orchestrator.close();
    rmSync(rootDir, { recursive: true, force: true });
  }
});

test("TurnOrchestrator.commitTurn still releases DB run lock when appendRunSummary throws", () => {
  const rootDir = mkdtempSync(join(tmpdir(), "molibot-commit-turn-"));
  const workspaceDir = join(rootDir, "workspace");
  mkdirSync(workspaceDir, { recursive: true });
  const orchestrator = createTestOrchestrator(join(rootDir, "runs.sqlite"));

  try {
    const turn = orchestrator.prepareTurn({
      chatId: "chat-commit-1",
      sessionId: "session-commit-1",
      message: createRunnerContext(workspaceDir, "chat-commit-1", "session-commit-1").message
    });
    const brokenStore = {
      appendRunSummary: () => {
        throw new Error("ENOSPC: disk full");
      }
    } as unknown as MomRuntimeStore;

    assert.throws(
      () => orchestrator.commitTurn("chat-commit-1", { runId: turn.runId, stopReason: "stop" } as any, brokenStore),
      /ENOSPC/
    );
    assert.equal(orchestrator.getRunStatus(turn.runId), "completed");

    const nextTurn = orchestrator.prepareTurn({
      chatId: "chat-commit-1",
      sessionId: "session-commit-1",
      message: createRunnerContext(workspaceDir, "chat-commit-1", "session-commit-1", "next").message
    });
    assert.ok(nextTurn.runId);
  } finally {
    orchestrator.close();
    rmSync(rootDir, { recursive: true, force: true });
  }
});

test("AiUsageTracker incremental receipt refresh preserves idempotency and conflict detection", () => {
  const rootDir = mkdtempSync(join(tmpdir(), "molibot-usage-inc-"));
  try {
    const usageDir = join(rootDir, "usage");
    const writerA = new AiUsageTracker({ usageDir });
    const writerB = new AiUsageTracker({ usageDir });

    writerA.record({
      requestId: "req-1",
      channel: "web",
      botId: "bot-1",
      sessionId: "s-1",
      provider: "openai",
      model: "gpt-test",
      inputTokens: 10,
      outputTokens: 5
    });
    writerB.record({
      requestId: "req-2",
      channel: "web",
      botId: "bot-1",
      sessionId: "s-1",
      provider: "openai",
      model: "gpt-test",
      inputTokens: 20,
      outputTokens: 10
    });
    // writerA must incrementally pick up req-2 appended by writerB
    writerA.record({
      requestId: "req-2",
      channel: "web",
      botId: "bot-1",
      sessionId: "s-1",
      provider: "openai",
      model: "gpt-test",
      inputTokens: 20,
      outputTokens: 10
    });
    assert.equal(writerA.list().length, 2);

    assert.throws(
      () => writerA.record({
        requestId: "req-2",
        channel: "web",
        botId: "bot-1",
        sessionId: "s-1",
        provider: "openai",
        model: "gpt-test",
        inputTokens: 999,
        outputTokens: 10
      }),
      /conflicting committed facts/
    );
  } finally {
    rmSync(rootDir, { recursive: true, force: true });
  }
});

test("createPiToolRegistry.emitEvent does not poison subsequent events after a listener failure", async () => {
  const delivered: string[] = [];
  let failOnce = true;
  const { emitEvent } = createPiToolRegistry({
    storagePath: join(tmpdir(), "pi-registry-test.sqlite"),
    models: { getModel: () => undefined, getModels: () => [] } as any,
    scope: { ownerId: "o", executionId: "e", stepId: "s", planVersion: 1, authorityKey: "a" },
    model: { provider: "openai", modelId: "gpt-test" },
    instructions: "",
    tools: [],
    assertStorageOwnership: () => {},
    assertAuthority: () => {},
    onEvent: async (event) => {
      if (failOnce) {
        failOnce = false;
        throw new Error("transient sink error");
      }
      delivered.push(event.type);
    }
  }, () => {});

  await assert.rejects(
    () => emitEvent({ type: "tool_execution_start", toolCallId: "c1", toolName: "read", args: {} } as any),
    /transient sink error/
  );
  await emitEvent({ type: "tool_execution_end", toolCallId: "c1", toolName: "read", isError: false } as any);
  assert.deepEqual(delivered, ["tool_execution_end"]);
});
