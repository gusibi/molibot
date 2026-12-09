import { MomRunner } from "./runner.js";
import { getTurnOrchestrator } from "./turnOrchestrator.js";
import { type RuntimeSettings } from "$lib/server/settings/index.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import type { HookManager } from "$lib/server/agent/hooks/index.js";

export interface RuntimeRunnerSnapshot {
  channel: string;
  botId: string;
  chatId: string;
  sessionId: string;
  agentId?: string;
  runId?: string;
}

const runtimePools = new Set<RunnerPool>();

/**
 * The pool surface channel runtimes and shared commands are allowed to use.
 * `ProjectAwareRunnerPool` implements the same surface but reroutes bound
 * scopes to the project runtime pool, so callers must depend on this
 * interface instead of the concrete `RunnerPool`.
 */
export interface ChannelRunnerPoolLike {
  get(chatId: string, sessionId: string): MomRunner;
  abort(chatId: string, sessionId: string): boolean;
  steer(chatId: string, sessionId: string, text: string): boolean;
  followUp(chatId: string, sessionId: string, text: string): boolean;
  reset(chatId: string, sessionId: string): void;
  snapshotRunning(): Array<{ chatId: string; sessionId: string }>;
  compact(
    chatId: string,
    sessionId: string,
    options?: { reason?: "threshold" | "manual"; customInstructions?: string }
  ): Promise<{
    changed: boolean;
    summary: string;
    beforeTokens: number;
    afterTokens: number;
    summarizedMessages: number;
    keptMessages: number;
  }>;
}

export class RunnerPool implements ChannelRunnerPoolLike {
  private readonly map: Map<string, MomRunner>;

  constructor(
    private readonly channel: string,
    private readonly store: MomRuntimeStore,
    private readonly getSettings: () => RuntimeSettings,
    private readonly updateSettings: (patch: Partial<RuntimeSettings>) => RuntimeSettings,
    private readonly usageTracker: AiUsageTracker,
    private readonly modelErrorTracker: ModelErrorTracker,
    private readonly memory: MemoryGateway,
    private readonly hookManager: HookManager,
    private readonly runtimeIdentity?: ({ agentId: string; roomId: string; executionId: string } | { agentId: string; roomId?: undefined; executionId?: undefined }),
    private readonly turnOrchestratorFactory = getTurnOrchestrator,
  ) {
    this.map = [...runtimePools].find(pool => pool.channel === channel && pool.store.getWorkspaceDir() === store.getWorkspaceDir() && pool.store.getBotId() === store.getBotId())?.map ?? new Map();
    runtimePools.add(this);
  }

  private key(chatId: string, sessionId: string): string {
    return `${chatId}::${sessionId}`;
  }

  get(chatId: string, sessionId: string): MomRunner {
    const key = this.key(chatId, sessionId);
    const agentId = this.runtimeIdentity?.agentId ?? this.store.readSessionOrigin(chatId, sessionId)?.agentId;
    const existing = this.map.get(key);
    if (existing && existing.sessionAgentId === agentId) return existing;
    if (existing?.isRunning()) throw new Error("Running Session Agent cannot change");
    const runner = new MomRunner(
      this.channel,
      chatId,
      sessionId,
      this.store.forSession(chatId, sessionId),
      this.getSettings,
      this.updateSettings,
      this.usageTracker,
      this.modelErrorTracker,
      this.memory,
      this.hookManager,
      this.turnOrchestratorFactory, this.runtimeIdentity ?? (agentId ? { agentId } : undefined),
    );
    this.map.set(key, runner);
    return runner;
  }

  abort(chatId: string, sessionId: string): boolean {
    const runner = this.get(chatId, sessionId);
    if (!runner.isRunning()) return false;
    runner.abort();
    return true;
  }

  findActiveRun(runId: string): MomRunner | undefined {
    for (const runner of this.map.values()) {
      if (runner.ownsActiveRun(runId)) return runner;
    }
    return undefined;
  }

  snapshotRunning(): Array<{ chatId: string; sessionId: string }> {
    return [...this.map.values()].flatMap((runner) => {
      const snapshot = runner.snapshotActiveRun();
      return snapshot ? [snapshot] : [];
    });
  }

  snapshotRuntimeRunning(): RuntimeRunnerSnapshot[] {
    return [...this.map.values()].flatMap((runner) => {
      const snapshot = runner.snapshotActiveRun();
      return snapshot ? [snapshot] : [];
    });
  }

  abortRuntimeRun(input: RuntimeRunnerSnapshot): boolean {
    const live = this.snapshotRuntimeRunning().some((item) => (
      item.channel === input.channel
      && item.botId === input.botId
      && item.chatId === input.chatId
      && item.sessionId === input.sessionId
    ));
    if (!live) return false;
    const aborted = this.abort(input.chatId, input.sessionId);
    if (aborted) {
      this.turnOrchestratorFactory().abortRunningTurnsForSession(input.sessionId, "Stopped manually from Trace controls.");
      this.reset(input.chatId, input.sessionId);
    }
    return aborted;
  }

  steer(chatId: string, sessionId: string, text: string): boolean {
    return this.get(chatId, sessionId).steer(text);
  }

  followUp(chatId: string, sessionId: string, text: string): boolean {
    return this.get(chatId, sessionId).followUp(text);
  }

  reset(chatId: string, sessionId: string): void {
    this.map.delete(this.key(chatId, sessionId));
  }

  async compact(
    chatId: string,
    sessionId: string,
    options?: {
      reason?: "threshold" | "manual";
      customInstructions?: string;
    }
  ): Promise<{
    changed: boolean;
    summary: string;
    beforeTokens: number;
    afterTokens: number;
    summarizedMessages: number;
    keptMessages: number;
  }> {
    return this.get(chatId, sessionId).compact(options);
  }
}

export function snapshotAllRuntimeRuns(): RuntimeRunnerSnapshot[] {
  const unique = new Map<string, RuntimeRunnerSnapshot>();
  for (const pool of runtimePools) {
    for (const item of pool.snapshotRuntimeRunning()) {
      unique.set(`${item.channel}\0${item.botId}\0${item.chatId}\0${item.sessionId}`, item);
    }
  }
  return [...unique.values()];
}

export function abortRuntimeRun(input: RuntimeRunnerSnapshot): boolean {
  for (const pool of runtimePools) {
    if (pool.abortRuntimeRun(input)) return true;
  }
  return false;
}
