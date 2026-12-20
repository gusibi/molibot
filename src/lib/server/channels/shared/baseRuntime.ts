import { agentWorkspaceDir, listAgentSessions, readActiveRoute, type AgentSessionLocation } from "$lib/server/sessions/agentStorage.js";
import { admitStoredAgentSession } from "$lib/server/sessions/sessionAgentService.js";
import { botAgentId, requireBotAgentId } from "$lib/server/sessions/executionIdentity.js";
import { isTaskSessionId } from "$lib/server/agent/session/ids.js";
import {
  DEFAULT_AGENT_ID,
  MIN_CHANNEL_IDLE_COMPACTION_MINUTES,
  resolveChannelIdleCompaction
} from "$lib/server/settings/schema.js";
import { randomUUID } from "node:crypto";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { buildPromptChannelSections } from "$lib/server/agent/prompts/prompt-channel.js";
import { resumeSuspendedBrokerApproval } from "$lib/server/channels/shared/brokerApprovalResume.js";
import { buildSystemPromptPreview, getSystemPromptSources } from "$lib/server/agent/prompts/prompt.js";
import { RunnerPool } from "$lib/server/agent/core/runnerPool.js";
import { zeroAssistantUsage } from "$lib/server/agent/core/runnerHelpers.js";
import { buildRunnerProjectContext } from "$lib/server/projects/context.js";
import { resolveEffectiveExecutionPolicy } from "$lib/server/agent/permissions/resolvePermissionMode.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import type { RunDetailEntry } from "$lib/server/agent/session/runDetail.js";
import { getTurnOrchestrator, resolveTurnDecisionPolicy } from "$lib/server/agent/core/turnOrchestrator.js";
import { getEventExecutionLeaseStore } from "$lib/server/agent/eventsLeaseStore.js";
import { resolveEventSessionMode, resolveEventTargetSessionId, taskSessionRetentionMs, type MomEvent } from "$lib/server/agent/events.js";
import { SessionStore } from "$lib/server/sessions/store.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import { getWorkspaceStore } from "$lib/server/workspaces/store.js";
import { createRunId, momLog, momWarn } from "$lib/server/agent/common/log.js";
import { SharedRuntimeCommandService, type SharedRuntimeCommandOptions } from "$lib/server/agent/commands/channelCommands.js";
import { buildTextChannelContext, type ChannelResponseHandle, type ContextSentMessageRef } from "$lib/server/channels/shared/contextBuilder.js";
import type { ChannelInboundMessage, DurableAttemptHooks, DurableAttemptResult, RunResult, RunnerUiEvent } from "$lib/server/agent/core/types.js";

import { ChannelQueue } from "$lib/server/channels/shared/queue.js";
import type { PromptChannel } from "$lib/server/agent/prompts/prompt-channel.js";
import type { Channel } from "$lib/shared/types/message.js";
import { getProjectStore, validateProjectRootPath } from "$lib/server/projects/store.js";
import { ProjectAwareRunnerPool } from "$lib/server/channels/shared/projectRunnerRouter.js";
import {
  activateDurableExecution,
  formatDurableActivationAcknowledgement
} from "$lib/server/agent/durable/activation.js";
import { DurableExecutionQuotaError } from "$lib/server/agent/durable/types.js";
import { isChineseLocale } from "$lib/server/agent/commands/i18n.js";

import type { HookManager } from "$lib/server/agent/hooks/index.js";
import type { AgentMessage } from "@earendil-works/pi-agent-core";

interface BaseChannelRuntimeInit {
  channel: PromptChannel;
  defaultWorkspaceName: string;
  getSettings: () => RuntimeSettings;
  updateSettings?: (patch: Partial<RuntimeSettings>) => RuntimeSettings;
  sessionStore?: SessionStore;
  options?: {
    workspaceDir?: string;
    instanceId?: string;
    memory: MemoryGateway;
    usageTracker: AiUsageTracker;
    modelErrorTracker: ModelErrorTracker;
    hookManager: HookManager;
  };
}

export function appendDirectEventContextMessage(
  store: MomRuntimeStore,
  chatId: string,
  sessionId: string,
  text: string,
  timestamp = Date.now(),
  runId?: string
): void {
  store.appendContextMessage(chatId, {
    role: "assistant",
    content: [{ type: "text", text }],
    // A direct-text automation never went through a provider, but pi-ai sizes
    // the next request from the last assistant usage block and dereferences it
    // unguarded — see zeroAssistantUsage().
    usage: zeroAssistantUsage(),
    timestamp
  } as AgentMessage, sessionId, { runId });
}

export abstract class BaseChannelRuntime {
  private static readonly INBOUND_DEDUPE_TTL_MS = 10 * 60 * 1000;

  protected readonly channelName: PromptChannel;
  protected readonly workspaceId: string;
  protected readonly workspaceDir: string;
  protected readonly store: MomRuntimeStore;
  protected readonly sessions: SessionStore;
  protected readonly runners: ProjectAwareRunnerPool;
  protected readonly memory: MemoryGateway;
  protected readonly hookManager: HookManager;
  protected readonly instanceId: string;
  protected readonly getSettings: () => RuntimeSettings;
  protected readonly updateSettings?: (patch: Partial<RuntimeSettings>) => RuntimeSettings;

  protected readonly chatQueues = new Map<string, ChannelQueue>();
  protected readonly running = new Set<string>();
  protected readonly inboundDedupe = new Map<string, number>();
  private readonly projectTaskRuns = new Map<string, { pool: RunnerPool; chatId: string; sessionId: string }>();
  private idleCompactionSweepRunning = false;

  protected constructor(init: BaseChannelRuntimeInit) {
    const runtimeOptions = init.options;
    this.channelName = init.channel as PromptChannel;
    this.workspaceId = getWorkspaceStore().ensureDefaultWorkspace().id;
    this.getSettings = init.getSettings;
    this.updateSettings = init.updateSettings;
    this.workspaceDir = runtimeOptions?.workspaceDir ?? resolve(storagePaths.dataDir, init.defaultWorkspaceName);
    this.instanceId = runtimeOptions?.instanceId ?? "default";
    this.store = new MomRuntimeStore(agentWorkspaceDir(storagePaths.dataDir, this.boundAgentId()), {
      source: { channel: this.channelName, botId: this.instanceId },
      getAgentId: () => this.boundAgentId()
    });
    this.sessions = init.sessionStore ?? new SessionStore();

    if (!runtimeOptions?.memory) {
      throw new Error(`${this.channelName} runtime requires MemoryGateway for unified memory operations.`);
    }
    if (!runtimeOptions?.hookManager) {
      throw new Error(`${this.channelName} runtime requires HookManager for runtime hook dispatch.`);
    }
    this.memory = runtimeOptions.memory;
    this.hookManager = runtimeOptions.hookManager;
    const botRunners = new RunnerPool(
      this.channelName,
      this.store,
      this.getSettings,
      this.updateSettings ?? ((patch) => ({ ...this.getSettings(), ...patch })),
      runtimeOptions.usageTracker,
      runtimeOptions.modelErrorTracker,
      runtimeOptions.memory,
      runtimeOptions.hookManager
    );
    this.runners = new ProjectAwareRunnerPool(botRunners, {
      channel: this.channelName,
      instanceId: this.instanceId,
      sessions: this.sessions,
      botStore: this.store,
      getSettings: this.getSettings,
      updateSettings: this.updateSettings ?? ((patch) => ({ ...this.getSettings(), ...patch })),
      usageTracker: runtimeOptions.usageTracker,
      modelErrorTracker: runtimeOptions.modelErrorTracker,
      memory: runtimeOptions.memory,
      hookManager: runtimeOptions.hookManager
    });
  }

  /**
   * App-only Project automation executor. The scheduler selects the local Web
   * runtime as its driver, but all orchestration stays in this shared runtime
   * layer and the response handle deliberately performs no Channel delivery.
   */
  async triggerProjectTask(event: unknown, filename: string): Promise<unknown> {
    const task = event as MomEvent;
    const projectId = task?.target?.kind === "project" ? String(task.target.projectId ?? "").trim() : "";
    if (
      !projectId
      || task.type !== "periodic"
      || task.delivery !== "agent"
      || resolveEventSessionMode(task) !== "fresh"
      || typeof task.chatId !== "string"
      || typeof task.text !== "string"
    ) {
      throw new Error("Invalid Project task payload");
    }
    const project = getProjectStore().get(projectId);
    if (!project) throw new Error("Project task target not found");
    const rootValidation = validateProjectRootPath(project.rootPath);
    if (!rootValidation.ok) throw new Error(`Project task target is unavailable: ${rootValidation.reason}`);

    const syntheticMessageId = Date.now();
    const runId = task.status?.runId ?? createRunId(task.chatId, syntheticMessageId);
    const synthetic: ChannelInboundMessage = {
      chatId: task.chatId,
      chatType: "private",
      messageId: syntheticMessageId,
      userId: "EVENT",
      userName: "EVENT",
      text: `[EVENT:${filename}:${task.type}:${task.schedule}] ${task.text}`,
      ts: (Date.now() / 1000).toFixed(6),
      attachments: [],
      imageContents: [],
      isEvent: true,
      taskId: task.taskId,
      projectId,
      sessionMode: "fresh",
      runId
    };

    try {
      // Surfaced so the event lease can record a `waiting_for_approval` park
      // as 等待审批 instead of a completed run that produced nothing.
      return await this.runSharedTextTask<{ messageId: number }>(task.chatId, synthetic, {
        createBotMessageId: () => Date.now(),
        response: {
          sendText: async () => ({ messageId: Date.now() }),
          respondInThread: async () => undefined
        },
        onTargetResolved: (target) => {
          this.projectTaskRuns.set(runId, { pool: target.pool, chatId: target.chatId, sessionId: target.sessionId });
        }
      });
    } finally {
      this.projectTaskRuns.delete(runId);
    }
  }

  abortProjectTaskRun(runId: string): { aborted: boolean } {
    const target = this.projectTaskRuns.get(String(runId ?? "").trim());
    const runner = target?.pool.get(target.chatId, target.sessionId);
    if (!runner?.ownsActiveRun(runId)) return { aborted: false };
    runner.abort("scheduled_task_timeout");
    return { aborted: true };
  }

  steerProjectTaskRun(runId: string, text: string): boolean {
    const target = this.projectTaskRuns.get(String(runId ?? "").trim());
    const runner = target?.pool.get(target.chatId, target.sessionId);
    return runner?.ownsActiveRun(runId) ? runner.steer(text) : false;
  }

  protected markInboundMessageSeen(chatId: string, rawMessageId: string): boolean {
    const key = `${chatId}:${rawMessageId}`;
    const now = Date.now();
    const expiresAt = this.inboundDedupe.get(key);
    if (expiresAt && expiresAt > now) {
      return false;
    }

    this.inboundDedupe.set(key, now + BaseChannelRuntime.INBOUND_DEDUPE_TTL_MS);

    if (this.inboundDedupe.size > 2048) {
      for (const [entryKey, entryExpiresAt] of this.inboundDedupe.entries()) {
        if (entryExpiresAt <= now) {
          this.inboundDedupe.delete(entryKey);
        }
      }
    }

    return true;
  }

  protected getQueue(scopeId: string): ChannelQueue {
    let queue = this.chatQueues.get(scopeId);
    if (!queue) {
      queue = new ChannelQueue(this.channelName);
      this.chatQueues.set(scopeId, queue);
      momLog(this.channelName, "queue_created", { chatId: scopeId });
    }
    return queue;
  }

  public stopTask(scopeId: string): { aborted: boolean; clearedStale?: boolean } {
    return this.stopChatWork(scopeId);
  }

  protected getEventLeaseScope(scopeId: string): string {
    const sessionId = this.store.getActiveSession(scopeId);
    const agentId = this.store.readSessionOrigin(scopeId, sessionId)?.agentId || this.boundAgentId();
    return `agent:${agentId}`;
  }

  /**
   * Workspace/default Agent for this configured Bot. An unknown or invalid
   * binding falls back to Momo so history reads keep working; execution
   * admission uses `requireBotAgentId` and rejects instead.
   */
  protected boundAgentId(): string {
    return botAgentId(this.getSettings(), this.channelName, this.instanceId) ?? DEFAULT_AGENT_ID;
  }

  /**
   * Scheduled-event runs marked sessionMode=fresh reuse a task transcript
   * archive (legacy tasks without an id keep per-run Sessions); everything else
   * uses the chat's active Session.
   */
  protected eventStore(event: Pick<ChannelInboundMessage, "isEvent" | "agentId">): MomRuntimeStore {
    if (!event.isEvent || !event.agentId) return this.store;
    if (!this.getSettings().agents.some(agent => agent.id === event.agentId)) throw new Error("Event Agent no longer exists");
    return this.store.forAgent(event.agentId);
  }

  protected resolveInboundSessionId(scopeId: string, event: ChannelInboundMessage): string {
    const store = this.eventStore(event);
    if (event.isEvent && event.sessionMode === "fresh") {
      const sessionId = store.beginTaskArchiveSession(
        scopeId,
        String((event as ChannelInboundMessage & { taskId?: string }).taskId ?? ""),
        taskSessionRetentionMs(this.getSettings().events?.taskSessionRetentionDays),
      );
      if (event.runId) {
        getEventExecutionLeaseStore().attachSessionByRunId(event.runId, sessionId);
      }
      momLog(this.channelName, "event_fresh_archive_resolved", { chatId: scopeId, sessionId, taskId: event.taskId });
      return sessionId;
    }
    const sessionId = resolveEventTargetSessionId(event, store.getActiveSession(scopeId));
    if (event.isEvent && event.runId) {
      getEventExecutionLeaseStore().attachSessionByRunId(event.runId, sessionId);
    }
    return sessionId;
  }

  /** Persist a direct text automation in the same Agent Context linked by its execution lease. */
  protected persistDirectEventMessage(event: MomEvent, runId?: string): string {
    const now = Date.now();
    const previousActiveSessionId = resolveEventSessionMode(event) === "fresh"
      ? this.store.getActiveSession(event.chatId)
      : undefined;
    const sessionId = this.resolveInboundSessionId(event.chatId, {
      chatId: event.chatId,
      chatType: "private",
      messageId: now,
      userId: "EVENT",
      userName: "EVENT",
      text: event.text,
      ts: (now / 1000).toFixed(6),
      attachments: [],
      imageContents: [],
      isEvent: true,
      taskId: event.taskId,
      agentId: event.agentId,
      sessionId: event.sessionId,
      sessionMode: resolveEventSessionMode(event),
      runId
    });
    appendDirectEventContextMessage(this.eventStore({ isEvent: true, agentId: event.agentId }), event.chatId, sessionId, event.text, now, runId);
    if (previousActiveSessionId && previousActiveSessionId !== sessionId) {
      this.store.setActiveSession(event.chatId, previousActiveSessionId);
    }
    return sessionId;
  }

  public abortTaskRun(scopeId: string, reason = "Aborted by runtime."): { aborted: boolean; clearedStale?: boolean } {
    const activeSessionId = this.store.getActiveSession(scopeId);
    const aborted = this.runners.abort(scopeId, activeSessionId);
    if (aborted) {
      getTurnOrchestrator().abortRunningTurnsForSession(activeSessionId, reason);
      this.runners.reset(scopeId, activeSessionId);
      momLog(this.channelName, "abort_requested", { chatId: scopeId, sessionId: activeSessionId, reason });
      return { aborted: true };
    }

    const cleared = getTurnOrchestrator().abortRunningTurnsForSession(
      activeSessionId,
      reason
    );
    if (cleared > 0) {
      this.runners.reset(scopeId, activeSessionId);
      this.running.delete(scopeId);
      momWarn(this.channelName, "stale_turn_lock_cleared", { chatId: scopeId, sessionId: activeSessionId, cleared, reason });
      return { aborted: false, clearedStale: true };
    }

    return { aborted: false };
  }

  public controlScheduledRun(
    runId: string,
    control: { text: string } | { abort: true }
  ): boolean {
    const runner = this.runners.findActiveRun(runId);
    if (!runner) return false;
    if ("text" in control) return runner.steer(control.text);
    runner.abort("scheduled_task_timeout");
    return true;
  }

  public snapshotRuns(): Array<{ chatId: string; sessionId: string }> {
    return this.runners.snapshotRunning();
  }

  public abortRun(chatId: string, sessionId: string, reason = "Stopped from Trace controls."): { aborted: boolean } {
    const aborted = this.runners.abort(chatId, sessionId);
    if (!aborted) return { aborted: false };
    getTurnOrchestrator().abortRunningTurnsForSession(sessionId, reason);
    this.runners.reset(chatId, sessionId);
    this.running.delete(chatId);
    momLog(this.channelName, "trace_stop_requested", { chatId, sessionId, reason });
    return { aborted: true };
  }

  protected stopChatWork(scopeId: string): { aborted: boolean; clearedStale?: boolean } {
    const activeSessionId = this.store.getActiveSession(scopeId);
    const stopped = this.abortTaskRun(scopeId, "Stopped stale running turn after active runner was unavailable.");
    const abortedLeases = getEventExecutionLeaseStore().markAbortedForChat(
      scopeId,
      "Stopped by user.",
      new Date(),
      this.getEventLeaseScope(scopeId),
      { channel: this.channelName, instanceId: this.instanceId }
    );
    if (stopped.aborted) {
      this.running.delete(scopeId);
      momLog(this.channelName, "stop_requested", { chatId: scopeId, sessionId: activeSessionId, eventLeases: abortedLeases });
      return stopped;
    }

    if (stopped.clearedStale) {
      this.running.delete(scopeId);
      momWarn(this.channelName, "stale_turn_lock_cleared", { chatId: scopeId, sessionId: activeSessionId, eventLeases: abortedLeases });
      return stopped;
    }

    if (abortedLeases > 0) {
      this.runners.reset(scopeId, activeSessionId);
      this.running.delete(scopeId);
      momWarn(this.channelName, "event_lease_stopped", { chatId: scopeId, sessionId: activeSessionId, eventLeases: abortedLeases });
      return { aborted: false, clearedStale: true };
    }

    return { aborted: false };
  }

  protected steerChatWork(scopeId: string, text: string): { queued: boolean } {
    const activeSessionId = this.store.getActiveSession(scopeId);
    const queued = this.runners.steer(scopeId, activeSessionId, text);
    if (queued) {
      momLog(this.channelName, "steer_requested", {
        chatId: scopeId,
        sessionId: activeSessionId,
        textLength: text.trim().length
      });
    }
    return { queued };
  }

  protected followUpChatWork(scopeId: string, text: string): { queued: boolean } {
    const activeSessionId = this.store.getActiveSession(scopeId);
    const queued = this.runners.followUp(scopeId, activeSessionId, text);
    if (queued) {
      momLog(this.channelName, "followup_requested", {
        chatId: scopeId,
        sessionId: activeSessionId,
        textLength: text.trim().length
      });
    }
    return { queued };
  }

  protected buildQueuedBusyNotice(queueId: number): string {
    return `Queued as #${queueId}. Send /steer ${queueId} to inject it into the current task.`;
  }

  protected isScopeBusy(scopeId: string): boolean {
    return this.running.has(scopeId) || getEventExecutionLeaseStore().hasActiveForChat(scopeId, this.getEventLeaseScope(scopeId), { channel: this.channelName, instanceId: this.instanceId });
  }

  protected async writePromptPreview(allowedChatIds: string[]): Promise<void> {
    const chatId = allowedChatIds[0] ?? "__preview__";
    const sessionId = allowedChatIds[0] ? this.store.getActiveSession(chatId) : "default";
    const memoryText = allowedChatIds[0]
      ? ((await this.memory.buildPromptContext(
          { channel: this.channelName, externalUserId: chatId },
          "",
          12
        )) || "(no working memory yet)")
      : "(no working memory yet)";
    const prompt = buildSystemPromptPreview(this.store.getWorkspaceDir(), chatId, sessionId, memoryText, {
      channel: this.channelName,
      botProfileDir: this.workspaceDir,
      settings: this.getSettings()
    });
    const channelSections = buildPromptChannelSections(this.channelName);
    const sources = getSystemPromptSources(this.store.getWorkspaceDir(), {
      channel: this.channelName,
      botProfileDir: this.workspaceDir,
      settings: this.getSettings()
    });
    const filePath = join(this.workspaceDir, "SYSTEM_PROMPT.preview.md");
    const header = [
      "# System Prompt Preview",
      "",
      `- generated_at: ${new Date().toISOString()}`,
      `- bot_instance: ${this.instanceId}`,
      `- workspace_dir: ${this.workspaceDir}`,
      `- chat_id: ${chatId}`,
      `- session_id: ${sessionId}`,
      `- channel_sections: ${channelSections.length}`,
      `- global_sources: ${sources.global.length > 0 ? sources.global.join(", ") : "(none)"}`,
      `- agent_sources: ${sources.agent.length > 0 ? sources.agent.join(", ") : "(none)"}`,
      `- bot_sources: ${sources.bot.length > 0 ? sources.bot.join(", ") : "(none)"}`,
      `- identity_sources: ${sources.identity.length > 0 ? sources.identity.join(", ") : "(none)"}`,
      `- project_context_sources: ${sources.projectContext.length > 0 ? sources.projectContext.join(", ") : "(none)"}`,
      "",
      "---",
      ""
    ].join("\n");

    writeFileSync(filePath, `${header}${prompt}\n`, "utf8");
    momLog(this.channelName, "system_prompt_preview_written", {
      botId: this.instanceId,
      workspaceDir: this.workspaceDir,
      filePath,
      chatId,
      sessionId,
      promptLength: prompt.length
    });
  }

  protected appendConversationMessage(
    channel: string,
    conversationKey: string,
    role: "user" | "assistant" | "system",
    text: string,
    warningCode: string,
    meta: Record<string, unknown>,
    origin?: "automation",
    platformMessageId?: string,
    projectTarget?: { projectId: string; conversationId: string }
  ): void {
    try {
      const conv = this.sessions.getOrCreateConversation(
        channel as Channel,
        conversationKey,
        projectTarget?.conversationId,
        origin || projectTarget ? { origin, projectId: projectTarget?.projectId } : undefined
      );
      this.sessions.appendMessage(conv.id, role, text, { platformMessageId });
    } catch (error) {
      momWarn(this.channelName, warningCode, {
        ...meta,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  protected createSharedCommandService<TTarget>(
    options: Omit<
      SharedRuntimeCommandOptions<TTarget>,
      "channel" | "instanceId" | "workspaceDir" | "store" | "runners" | "getSettings" | "updateSettings"
    >
  ): SharedRuntimeCommandService<TTarget> {
    const store = this.store;
    return new SharedRuntimeCommandService<TTarget>({
      channel: this.channelName,
      instanceId: this.instanceId,
      get workspaceDir() { return store.getWorkspaceDir(); },
      store: this.store,
      runners: this.runners,
      getSettings: this.getSettings,
      updateSettings: this.updateSettings,
      listProjects: () => getProjectStore().list(),
      getActiveProject: (scopeId) => getProjectStore().getChannelBinding(this.channelName, this.instanceId, scopeId),
      setActiveProject: (scopeId, projectId) => getProjectStore().setChannelBinding(this.channelName, this.instanceId, scopeId, projectId),
      listProjectSessions: (scopeId) => {
        const project = getProjectStore().getChannelBinding(this.channelName, this.instanceId, scopeId);
        if (!project) return [];
        return this.sessions
          .listSwitchableProjectConversations(project.id, this.channelName, this.instanceId, scopeId)
          .map((conversation) => ({
            id: conversation.id,
            title: conversation.title,
            updatedAt: conversation.updatedAt
          }));
      },
      getActiveProjectSession: (scopeId) => getProjectStore().getChannelConversation(this.channelName, this.instanceId, scopeId),
      setActiveProjectSession: (scopeId, conversationId) => {
        getProjectStore().setChannelConversation(this.channelName, this.instanceId, scopeId, conversationId);
      },
      createProjectSession: (scopeId) => {
        const project = getProjectStore().getChannelBinding(this.channelName, this.instanceId, scopeId);
        if (!project) throw new Error("No active Project.");
        const conversation = this.sessions.createProjectConversation(
          project.id,
          `bot:${this.instanceId}:chat:${scopeId}`,
          this.channelName as Channel
        );
        return { id: conversation.id, title: conversation.title };
      },
      resumeApprovedHostBash: options.resumeApprovedHostBash ?? (async (input, _approved, request) => {
        const sessionId = request.sessionId || this.store.getActiveSession(input.scopeId);
        const target = this.runners.resolveTarget(input.scopeId, sessionId);
        await resumeSuspendedBrokerApproval({
          scopeId: target.chatId, sessionId: target.sessionId, requestId: request.id,
          status: request.status === "rejected" ? "rejected" : "approved",
          store: target.store, pool: this.runners, channel: this.channelName,
          runContinuation: async message => {
            await this.runSharedTextTask(input.scopeId, message, {
              createBotMessageId: () => Math.floor(Math.random() * 1000000),
              response: {
                sendText: async text => { await options.sendText(input.target, text); return null; },
                respondInThread: async text => { await options.sendText(input.target, text); }
              }
            });
          }
        });
      }),
      ...options
    });
  }

  protected snapshotInboundThinkingPolicy(scopeId: string, event: ChannelInboundMessage, retry = false): void {
    let sessionId = event.sessionId ?? this.resolveInboundSessionId(scopeId, event);
    const admissionTarget = this.runners.resolveTarget(scopeId, sessionId, event.projectId);
    if (!admissionTarget.project) {
      const agentId = event.isEvent && event.agentId ? event.agentId : requireBotAgentId(this.getSettings(), this.channelName, this.instanceId);
      sessionId = admitStoredAgentSession(this.eventStore(event), this.getSettings(), {
        chatId: scopeId, sessionId, explicit: Boolean(event.sessionId), agentId,
        recoveryRunId: event.runId, userId: event.userId, automation: event.isEvent && event.sessionMode === "fresh"
      });
    }
    event.sessionId = sessionId;
    if (event.isEvent && event.runId) getEventExecutionLeaseStore().attachSessionByRunId(event.runId, sessionId);
    if (retry) event.runId = `${scopeId}-${sessionId}-${randomUUID()}`;
    event.runId ??= `${scopeId}-${sessionId}-${event.messageId}`;
    const target = this.runners.resolveTarget(scopeId, sessionId, event.projectId);
    getTurnOrchestrator().beginTurnDecision(event.runId, resolveTurnDecisionPolicy(this.getSettings(), {
      session: target.store.getSessionThinkingLevelOverride(target.chatId, target.sessionId) ?? undefined,
      project: target.project?.thinkingLevel
    }));
  }

  getWorkspaceDir(): string { return this.workspaceDir; }

  protected async runSharedTextTask<TSent extends ContextSentMessageRef>(
    scopeId: string,
    event: ChannelInboundMessage,
    options: {
      execution?: DurableAttemptHooks["execution"];
      createBotMessageId: () => number;
      response: ChannelResponseHandle<TSent>;
      normalizeText?: (text: string) => string;
      replaceWithoutEdit?: Parameters<typeof buildTextChannelContext<TSent>>[0]["replaceWithoutEdit"];
      deleteWithoutHandle?: Parameters<typeof buildTextChannelContext<TSent>>[0]["deleteWithoutHandle"];
      uploadWithoutHandle?: Parameters<typeof buildTextChannelContext<TSent>>[0]["uploadWithoutHandle"];
      onRunnerEvent?: (event: RunnerUiEvent) => Promise<void>;
      onTargetResolved?: (target: ReturnType<ProjectAwareRunnerPool["resolveTarget"]>) => void;
      onToolSideEffectPreflight?: DurableAttemptHooks["onToolSideEffectPreflight"];
      onToolSideEffectReceipt?: DurableAttemptHooks["onToolSideEffectReceipt"];
      onApprovalRequest?: DurableAttemptHooks["onApprovalRequest"];
      consumeDurableApproval?: DurableAttemptHooks["consumeDurableApproval"];
      readDurableEvidence?: DurableAttemptHooks["readDurableEvidence"];
      submitKanbanReceipt?: DurableAttemptHooks["submitKanbanReceipt"];
      onRunComplete?: (result: RunResult, meta: {
        activeSessionId: string;
        threadEventCount: number;
      }) => Promise<void>;
      onSessionAppendWarning?: (error: unknown) => void;
      role?: "user" | "system";
    }
  ): Promise<RunResult> {
    event.workspaceId = event.workspaceId || this.workspaceId;
    const previousActiveSessionId = event.isEvent && event.sessionMode === "fresh"
      ? this.store.getActiveSession(scopeId)
      : event.restoreSessionId;
    this.snapshotInboundThinkingPolicy(scopeId, event);
    const activeSessionId = event.sessionId!;
    if (
      event.isEvent
      && event.sessionMode === "fresh"
      && previousActiveSessionId
      && previousActiveSessionId !== activeSessionId
    ) {
      this.store.setTaskArchiveReturnSession(scopeId, activeSessionId, previousActiveSessionId);
    }
    const restorePreviousActiveSession = (): void => {
      if (!previousActiveSessionId || previousActiveSessionId === activeSessionId) return;
      this.store.setActiveSession(scopeId, previousActiveSessionId);
      this.store.setTaskArchiveReturnSession(scopeId, activeSessionId);
    };

    // Prepare turn metadata via TurnOrchestrator
    let turn: { runId: string };
    try {
      turn = getTurnOrchestrator().prepareTurn({
        chatId: scopeId,
        sessionId: activeSessionId,
        message: event
      });
    } catch (error) {
      restorePreviousActiveSession();
      throw error;
    }

    this.running.add(scopeId);

    let runStopReason: "stop" | "aborted" | "error" | "waiting_for_approval" | undefined;
    let runResult: RunResult | undefined;
    try {
      const target = this.runners.resolveTarget(scopeId, activeSessionId, event.projectId);
      if (event.projectId && target.project?.id !== event.projectId) {
        throw new Error("Explicit Project runtime target is unavailable.");
      }
      const selectedProject = target.project;
      // Kanban member runs reuse the Room member construction rules (spec 155):
      // the member Agent's model and permission resolve live from settings at
      // every dispatch — the frozen task snapshot never carries authorization
      // (spec 164), so a deleted or disabled member fails the dispatch.
      const kanbanMemberRun = event.isEvent
        && typeof event.agentId === "string" && event.agentId.length > 0
        && typeof event.taskId === "string" && event.taskId.startsWith("kanban:");
      const memberAgent = kanbanMemberRun
        ? this.getSettings().agents.find(agent => agent.id === event.agentId)
        : undefined;
      if (kanbanMemberRun && (!memberAgent || memberAgent.enabled === false)) {
        throw new Error(`Kanban member Agent ${event.agentId} 不存在或已被禁用，本轮无法执行。`);
      }
      const memberPolicy = memberAgent
        ? resolveEffectiveExecutionPolicy({ getSettings: this.getSettings, agentId: event.agentId })
        : undefined;
      const sessionThinkingOverride = target.store.getSessionThinkingLevelOverride(target.chatId, target.sessionId);
      if (event.runId && target.conversationId) {
        getEventExecutionLeaseStore().attachSessionByRunId(event.runId, target.conversationId);
      }
      options.onTargetResolved?.(target);

      this.appendConversationMessage(
        this.channelName,
        target.conversationKey,
        options.role ?? "user",
        event.text,
        "session_user_append_failed",
        { chatId: event.chatId, scopeId },
        event.isEvent ? "automation" : undefined,
        event.platformMessageId,
        selectedProject && target.conversationId
          ? { projectId: selectedProject.id, conversationId: target.conversationId }
          : undefined
      );

      // Non-web channels enter through this shared seam. Apply the same narrow
      // deterministic activation used by the Web API before creating a normal
      // Runner turn; lazy promotion remains a tool-boundary concern.
      if (!event.isEvent) {
        let durable;
        try {
          durable = await activateDurableExecution({
            settings: this.getSettings(),
            message: event.text,
            ownerId: "owner",
            botId: this.instanceId,
            sourceChannel: this.channelName,
            sourceChatId: scopeId,
            sourceUiSessionId: activeSessionId,
            sourceProjectId: selectedProject?.id
          });
        } catch (error) {
          if (!(error instanceof DurableExecutionQuotaError)) throw error;
          const notice = "Unfinished durable-execution quota reached. Finish or cancel an existing task before starting another automatic task.";
          this.appendConversationMessage(
            this.channelName,
            target.conversationKey,
            "assistant",
            notice,
            "durable_activation_quota_notice_failed",
            { chatId: scopeId, scopeId },
            undefined,
            undefined,
            selectedProject && target.conversationId
              ? { projectId: selectedProject.id, conversationId: target.conversationId }
              : undefined
          );
          await options.response.sendText(notice);
          getTurnOrchestrator().failRunIfRunning(turn.runId, notice);
          runStopReason = "error";
          return { stopReason: "error", errorMessage: notice };
        }
        if (durable) {
          const notice = formatDurableActivationAcknowledgement(durable.item, isChineseLocale(this.getSettings().locale));
          this.appendConversationMessage(
            this.channelName,
            target.conversationKey,
            "assistant",
            notice,
            "durable_activation_notice_failed",
            { chatId: scopeId, scopeId },
            undefined,
            undefined,
            selectedProject && target.conversationId
              ? { projectId: selectedProject.id, conversationId: target.conversationId }
              : undefined
          );
          await options.response.sendText(notice);
          getTurnOrchestrator().updateRunStatus(turn.runId, "completed");
          runStopReason = "stop";
          return { stopReason: "stop" };
        }
      }

      const runner = target.pool.get(target.chatId, target.sessionId);
      let threadEventCount = 0;
      const uiSessionId = event.uiSessionId?.trim();
      const uiProjectConversation = selectedProject && uiSessionId
        ? this.sessions.getProjectConversation(selectedProject.id, uiSessionId)
        : null;
      const scratchChatId = uiProjectConversation?.externalUserId || target.chatId;
      const ctx = buildTextChannelContext({
        channel: this.channelName as Channel,
        event,
        workspaceDir: target.store.getWorkspaceDir(),
        deliveryWorkspaceDir: this.workspaceDir,
        chatDir: target.store.getChatDir(target.chatId),
        store: target.store,
        sessions: this.sessions,
        instanceId: this.instanceId,
        activeSessionId,
        project: buildRunnerProjectContext(selectedProject, target.store.getScratchDir(scratchChatId)),
        workingDirOverride: event.workingDir,
        modelKeyOverride: memberAgent?.modelRouting?.textModelKey || selectedProject?.modelKey,
        thinkingLevelOverride: sessionThinkingOverride ?? selectedProject?.thinkingLevel,
        projectConversation: selectedProject && target.conversationId
          ? { projectId: selectedProject.id, conversationId: target.conversationId }
          : undefined,
        conversationKey: target.conversationKey,
        response: {
          ...options.response,
          respondInThread: options.response.respondInThread
            ? async (text) => {
              threadEventCount += 1;
              await options.response.respondInThread!(text);
            }
            : undefined
        },
        createBotMessageId: options.createBotMessageId,
        normalizeText: options.normalizeText,
        replaceWithoutEdit: options.replaceWithoutEdit,
        deleteWithoutHandle: options.deleteWithoutHandle,
        uploadWithoutHandle: options.uploadWithoutHandle,
        onRunnerEvent: options.onRunnerEvent,
        onToolSideEffectPreflight: options.onToolSideEffectPreflight,
        onToolSideEffectReceipt: options.onToolSideEffectReceipt,
        // An unattended automation run must never block waiting for a person.
        // Blocking holds the execution lease in `running`, which reads as a live
        // owner, and `hasActiveForTask` then suppresses every later run of that
        // task as `task_already_running` — the task goes quiet permanently
        // (docs/pitfalls.md pitfall 23). Suspending instead is the product decision of
        // 2026-08-10: the run ends cleanly as `waiting_for_approval`, the lease
        // settles, and an approval resumes it out of band.
        //
        // A caller that supplied its own handler keeps it: the Durable attempt
        // path already defers and needs to record the request as it passes.
        onApprovalRequest: options.onApprovalRequest
          ?? (event.isEvent ? async () => "defer" as const : undefined),
        consumeDurableApproval: options.consumeDurableApproval,
        readDurableEvidence: options.readDurableEvidence,
        submitKanbanReceipt: options.submitKanbanReceipt,
        onSessionAppendWarning: options.onSessionAppendWarning
      });

      Object.assign(ctx, options.execution);
      if (memberPolicy) ctx.executionPolicy = memberPolicy;
      const result = await runner.run(ctx);
      runResult = result;
      runStopReason = result.stopReason;
      await options.onRunComplete?.(result, { activeSessionId, threadEventCount });
    } catch (error) {
      try {
        getTurnOrchestrator().failRunIfRunning(
          turn.runId,
          error instanceof Error ? error.message : String(error)
        );
      } catch {
        // Best-effort lock release on pre-run or runner failure.
      }
      throw error;
    } finally {
      this.running.delete(scopeId);
      if (runStopReason !== "waiting_for_approval") {
        try {
          getTurnOrchestrator().failRunIfRunning(
            turn.runId,
            "Run exited without committing terminal status."
          );
        } catch {
          // Best-effort lock release.
        }
      }
      if (
        previousActiveSessionId
        && previousActiveSessionId !== activeSessionId
        && runStopReason !== "waiting_for_approval"
      ) {
        try {
          restorePreviousActiveSession();
        } catch (error) {
          momWarn(this.channelName, "event_active_session_restore_failed", {
            chatId: scopeId,
            sessionId: previousActiveSessionId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }
    if (!runResult) throw new Error("Durable runner returned without a result.");
    return runResult;
  }

  /**
   * Shared runtime entry for Durable Execution attempts. The channel adapter
   * owns no state machine here; it only supplies the existing runner context
   * with a silent response handle so the automation archive stays hidden from
   * channel conversation lists.
   */
  public runDurableAttempt(
    event: ChannelInboundMessage,
    hooks: DurableAttemptHooks = {}
  ): Promise<DurableAttemptResult> {
    let contextSessionId = "";
    let text = "";
    let approval: DurableAttemptResult["approval"];
    let resolvedTarget: ReturnType<ProjectAwareRunnerPool["resolveTarget"]> | undefined;
    let lastCallUsage: DurableAttemptResult["lastCallUsage"];
    let provider: string | undefined;
    let model: string | undefined;
    let contextBreakdown: DurableAttemptResult["contextBreakdown"];
    return this.runSharedTextTask<{ messageId: number }>(event.chatId, event, {
      execution: hooks.execution,
      createBotMessageId: () => Date.now(),
      response: {
        sendText: async (value) => { text = value; return null; },
        respondInThread: async () => {}
      },
      onRunnerEvent: hooks.onRunnerEvent,
      // Mid-run steering (spec 执行形态修订 切片②): the resolved target's pool
      // owns the live runner, so expose a steer closure for the attempt.
      onTargetResolved: (target) => {
        resolvedTarget = target;
        hooks.registerSteer?.((steerText) => target.pool.steer(target.chatId, target.sessionId, steerText));
      },
      onToolSideEffectPreflight: hooks.onToolSideEffectPreflight,
      onToolSideEffectReceipt: hooks.onToolSideEffectReceipt,
      onApprovalRequest: async (request) => {
        approval = request;
        return (await hooks.onApprovalRequest?.(request)) ?? "defer";
      },
      consumeDurableApproval: hooks.consumeDurableApproval,
      readDurableEvidence: hooks.readDurableEvidence,
      submitKanbanReceipt: hooks.submitKanbanReceipt,
      onRunComplete: async (_result, meta) => {
        contextSessionId = meta.activeSessionId;
        if (resolvedTarget && meta.activeSessionId) {
          const entries = resolvedTarget.store.listSessionMessageEntries(resolvedTarget.chatId, meta.activeSessionId);
          const attemptAssistants = entries.filter(entry =>
            (!event.runId || entry.runId === event.runId) &&
            (entry.message as { role?: string })?.role === "assistant"
          );
          const lastEntry = attemptAssistants[attemptAssistants.length - 1];
          if (lastEntry) {
            const msg = lastEntry.message as {
              provider?: string;
              model?: string;
              usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number };
            };
            if (typeof msg.provider === "string" && msg.provider) provider = msg.provider;
            if (typeof msg.model === "string" && msg.model) model = msg.model;
            if (msg.usage) {
              const inputTokens = Number(msg.usage.input ?? 0);
              const outputTokens = Number(msg.usage.output ?? 0);
              const cacheReadTokens = Number(msg.usage.cacheRead ?? 0);
              const cacheWriteTokens = Number(msg.usage.cacheWrite ?? 0);
              const totalTokens = Number(msg.usage.totalTokens ?? (inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens));
              if (totalTokens > 0 || inputTokens > 0 || outputTokens > 0) {
                lastCallUsage = { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, totalTokens };
              }
            }
            if (lastEntry.contextBreakdown) contextBreakdown = lastEntry.contextBreakdown;
          }
        }
      },
      onSessionAppendWarning: (error) => {
        momWarn(this.channelName, "durable_session_append_failed", {
          chatId: event.chatId,
          executionId: event.taskId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }).then((result) => ({
      result,
      contextSessionId,
      approval,
      text,
      ...(lastCallUsage ? { lastCallUsage } : {}),
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(contextBreakdown ? { contextBreakdown } : {})
    }));
  }

  public readDurableRunDetail(input: { chatId: string; runId: string; sessionId?: string; projectId?: string }): RunDetailEntry[] {
    return this.runners.readRunDetail(input.chatId, input.sessionId, input.projectId, input.runId);
  }

  public async runIdleCompactionSweep(nowMs = Date.now()): Promise<{ scanned: number; compacted: number }> {
    if (this.idleCompactionSweepRunning || this.channelName === "web") {
      return { scanned: 0, compacted: 0 };
    }
    const settings = this.getSettings();
    if (settings.compaction?.enabled === false) {
      return { scanned: 0, compacted: 0 };
    }
    const instance = settings.channels?.[this.channelName]?.instances?.find(
      (item) => item.id === this.instanceId
    );
    if (instance?.enabled === false) {
      return { scanned: 0, compacted: 0 };
    }
    const policy = resolveChannelIdleCompaction(this.channelName, instance?.idleCompaction);
    if (!policy.enabled) {
      return { scanned: 0, compacted: 0 };
    }

    this.idleCompactionSweepRunning = true;
    let scanned = 0;
    let compactedCount = 0;

    try {
      const dataRoot = this.store.getDataRoot();
      const sessions = listAgentSessions(dataRoot, {
        channel: this.channelName,
        botId: this.instanceId
      });
      const sessionsByChat = new Map<string, AgentSessionLocation[]>();
      for (const item of sessions) {
        const chatId = String(item.source?.chatId ?? "").trim();
        if (!chatId) continue;
        const list = sessionsByChat.get(chatId) ?? [];
        list.push(item);
        sessionsByChat.set(chatId, list);
      }

      const minIdleMs = Math.max(MIN_CHANNEL_IDLE_COMPACTION_MINUTES, policy.idleMinutes) * 60_000;
      for (const [chatId, chatSessions] of sessionsByChat.entries()) {
        if (this.running.has(chatId) || (this.chatQueues.get(chatId)?.size() ?? 0) > 0) {
          continue;
        }

        const route = readActiveRoute(dataRoot, {
          channel: this.channelName,
          botId: this.instanceId,
          chatId
        });
        let sessionId = route?.sessionId ? String(route.sessionId).trim() : "";
        if (!sessionId || !chatSessions.some((item) => item.sessionId === sessionId)) {
          const visible = chatSessions.filter((item) => !isTaskSessionId(item.sessionId));
          visible.sort((a, b) => {
            const fileA = join(a.contextsDir, `${a.sessionId}.jsonl`);
            const fileB = join(b.contextsDir, `${b.sessionId}.jsonl`);
            const mtimeA = existsSync(fileA) ? statSync(fileA).mtimeMs : 0;
            const mtimeB = existsSync(fileB) ? statSync(fileB).mtimeMs : 0;
            return mtimeB - mtimeA;
          });
          sessionId = visible[0]?.sessionId ?? "";
        }

        if (!sessionId || isTaskSessionId(sessionId)) continue;
        if (this.isScopeBusy(chatId)) continue;

        // Project sessions are owned by the desktop/project workspace and are
        // compacted explicitly by the owner; idle sweeps never touch them.
        const boundProject = getProjectStore().getChannelBinding(this.channelName, this.instanceId, chatId);
        if (boundProject) continue;

        const target = this.runners.resolveTarget(chatId, sessionId);
        if (target.project) continue;
        if (target.store.readSessionOrigin(target.chatId, target.sessionId)?.origin === "automation") {
          continue;
        }
        if (target.pool.get(target.chatId, target.sessionId).isRunning()) {
          continue;
        }

        const candidate = target.store.inspectIdleCompactionCandidate(target.chatId, target.sessionId);
        scanned += 1;
        if (!candidate.exists || candidate.messagesSinceCompaction < 2) continue;
        if (candidate.lastActivityMs <= 0 || nowMs - candidate.lastActivityMs < minIdleMs) continue;
        if (candidate.estimatedContextTokens < policy.minContextTokens) continue;
        if (this.isScopeBusy(chatId) || (this.chatQueues.get(chatId)?.size() ?? 0) > 0) continue;

        try {
          const compacted = await this.runners.compact(chatId, sessionId, { reason: "manual" });
          if (compacted.changed) {
            compactedCount += 1;
            momLog(this.channelName, "idle_session_auto_compacted", {
              botId: this.instanceId,
              chatId,
              sessionId,
              beforeTokens: compacted.beforeTokens,
              afterTokens: compacted.afterTokens,
              summarizedMessages: compacted.summarizedMessages,
              keptMessages: compacted.keptMessages
            });
          }
        } catch (error) {
          momWarn(this.channelName, "idle_session_auto_compaction_failed", {
            botId: this.instanceId,
            chatId,
            sessionId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
      return { scanned, compacted: compactedCount };
    } finally {
      this.idleCompactionSweepRunning = false;
    }
  }
}
