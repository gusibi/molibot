import { type RuntimeSettings } from "$lib/server/settings/index.js";
import type { ChannelInboundMessage, DurableAttemptHooks, DurableAttemptResult } from "$lib/server/agent/core/types.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import type { HookManager } from "$lib/server/agent/hooks/index.js";
import type { MemoryCandidateReview, MemoryReviewItem } from "$lib/server/memory/review.js";
import type { RunDetailEntry } from "$lib/server/agent/session/runDetail.js";
import { feishuChannelPlugin } from "$lib/server/channels/feishu/index.js";
import { qqChannelPlugin } from "$lib/server/channels/qq/index.js";
import { telegramChannelPlugin } from "$lib/server/channels/telegram/index.js";
import { weixinChannelPlugin } from "$lib/server/channels/weixin/index.js";
import { webChannelPlugin } from "$lib/server/channels/web/index.js";

export interface ChannelManager {
  getWorkspaceDir?(): string;
  apply(config: unknown): void;
  stop(): void;
  stopTask?(scopeId: string): { aborted: boolean; clearedStale?: boolean };
  abortTaskRun?(scopeId: string, reason?: string): { aborted: boolean; clearedStale?: boolean };
  controlScheduledRun?(runId: string, control: { text: string } | { abort: true }): boolean;
  snapshotRuns?(): Array<{ chatId: string; sessionId: string }>;
  abortRun?(chatId: string, sessionId: string, reason?: string): { aborted: boolean };
  triggerTask?(event: unknown, filename: string): Promise<void>;
  /** Resolves to the runner's RunResult so the lease can record a suspension instead of a fake completion. */
  triggerProjectTask?(event: unknown, filename: string): Promise<unknown>;
  abortProjectTaskRun?(runId: string, reason?: string): { aborted: boolean };
  steerProjectTaskRun?(runId: string, text: string): boolean;
  runDurableAttempt?(event: ChannelInboundMessage, hooks?: DurableAttemptHooks): Promise<DurableAttemptResult>;
  readDurableRunDetail?(input: { chatId: string; runId: string; sessionId?: string; projectId?: string }): RunDetailEntry[];
  sendInternalNotice?(
    chatId: string,
    text: string,
    metadata: { kind: string; filename: string; deliveryKey?: string; expiresAt?: number }
  ): Promise<void>;
  sendMemoryReviewItem?(chatId: string, item: MemoryReviewItem): Promise<{ messageId: string } | null>;
  runIdleCompactionSweep?(nowMs?: number): Promise<{ scanned: number; compacted: number }>;
}

export interface ChannelRuntimeDeps {
  getSettings: () => RuntimeSettings;
  updateSettings: (patch: Partial<RuntimeSettings>) => RuntimeSettings;
  sessions: SessionStore;
  memory: MemoryGateway;
  memoryReview: MemoryCandidateReview;
  usageTracker: AiUsageTracker;
  modelErrorTracker: ModelErrorTracker;
  hookManager: HookManager;
}

export interface ChannelPluginInstance<TConfig> {
  id: string;
  config: TConfig;
  workspaceDir: string;
}

export interface ChannelPlugin<TConfig> {
  key: string;
  name: string;
  version: string;
  description?: string;
  /**
   * Whether this channel may only run in the process that owns the data
   * directory's service lease. Defaults to `true` — any channel that connects
   * outward under this deployment's bot identity must fail closed, because two
   * processes holding one identity answer every message twice from unrelated
   * session namespaces (prd.md §3.41). Set `false` only for channels that are
   * served locally by this process and carry no external identity.
   */
  requiresServiceOwnership?: boolean;
  listInstances: (settings: RuntimeSettings) => ChannelPluginInstance<TConfig>[];
  createManager: (instance: ChannelPluginInstance<TConfig>, deps: ChannelRuntimeDeps) => ChannelManager;
}

export const builtInChannelPlugins: ChannelPlugin<any>[] = [
  webChannelPlugin,
  telegramChannelPlugin,
  feishuChannelPlugin,
  qqChannelPlugin,
  weixinChannelPlugin
];
