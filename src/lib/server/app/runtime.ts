import { storageRuntimeReady } from "$lib/server/sessions/agentStorageLifecycle.js";
import { validateAgentReferences } from "$lib/server/settings/validators.js";
import { inspectPiRecovery, piRecoveryCandidates, piRecoveryChannelManager, resumePiOwner, type PiRecoveryInspection } from "./piRecovery.js";
import { PiRecoveryStore, type PiRecoveryRecord } from "$lib/server/agent/core/piRecoveryStore.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { isDirectEventDelivery } from "$lib/server/agent/events.js";
import { HomeNotificationStore } from "$lib/server/app/homeNotifications.js";
import { recordReflectionHomeNotification, recordMaterialsHomeNotification, recordFollowUpHomeNotification } from "$lib/server/app/homeNotificationWriters.js";
import { reconcileRuntimeAttentionDigest } from "$lib/server/app/taskAttentionRuntime.js";
import { getRecentAttentionSignals, syncAttentionSources } from "$lib/server/plugins/attentionSources/service.js";
import { desktopHomeMemoryNamespaces } from "$lib/server/app/desktopMemory.js";
import { recordDesktopBackgroundJobNotification } from "$lib/server/app/desktopBackgroundJobs.js";
import { decodeExternalSessionId } from "$lib/server/app/externalSessionsFromContexts.js";
import {
  DEFAULT_AGENT_ID,
  DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES
} from "$lib/server/settings/schema.js";
import { RunnerPool } from "$lib/server/agent/core/runnerPool.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import { SqliteImageTaskStore } from "$lib/server/agent/imageGenerate/imageTaskStore.js";
import { readPiImageUsage } from "$lib/server/agent/imageGenerate/usage.js";
import { reconcileRoomAgents } from "$lib/server/rooms/runtime.js";
import { momLog } from "$lib/server/agent/common/log.js";
import { type RuntimeSettings } from "$lib/server/settings/index.js";
import { sanitizeSettings } from "$lib/server/settings/sanitize.js";
import { applyChannelPlugins } from "$lib/server/plugins/loader.js";
import { getPiExtensionHost } from "$lib/server/plugins/piExtensions/host.js";
import { configureMiniAppSettings, getMiniAppHost } from "$lib/server/miniapps/registry.js";
import { ensureBuiltinMiniApps } from "$lib/server/miniapps/bootstrap.js";
import { ensureBuiltinSkills } from "$lib/server/agent/skills/bootstrap.js";
import { getToolSandboxEnvStartupReport } from "$lib/server/agent/tools/sandbox.js";
import { reconcileMcpServers } from "$lib/server/agent/tools/mcp.js";
import { config, liveServicesDisabled } from "$lib/server/app/env.js";
import { join } from "node:path";
import { type ChannelManager } from "$lib/server/channels/registry.js";
import { collectDailyMaterialsBackfillInternals, collectMemoryReflectionInternals, deliverMemoryReviewBatch, deliverMemoryTaskNotification, formatDailyMaterialsNotification, resolveMemoryReflectionNotificationTarget, TaskScheduler, type InternalTaskExecutionResult } from "$lib/server/agent/taskScheduler.js";
import { isGithubIssuesPluginEnabled, syncGithubIssues } from "$lib/server/plugins/githubIssues/service.js";
import { invokePluginSettingsAction } from "$lib/server/plugins/contract/actionHost.js";
import { createPluginHostBridge } from "$lib/server/plugins/contract/hostBridge.js";
import { readMolibotPluginManifest } from "$lib/server/plugins/contract/manifest.js";
import { isValidPluginId, pluginPackageDir } from "$lib/server/plugins/contract/paths.js";
import { appendPluginTriggerRun, resolvePluginTriggerTimeoutMs, summarizeTriggerActionResult } from "$lib/server/plugins/contract/triggerRuns.js";
import { formatOwnerMemoryReflectionNotification, type OwnerMemoryReflectionResult } from "$lib/server/agent/ownerMemoryReflection.js";
import { MessageRouter } from "$lib/server/channels/shared/messageRouter.js";
import { initDb, storagePaths } from "$lib/server/infra/db/storage.js";
import { recordRuntimeInitFailure, recordRuntimeReady } from "$lib/server/app/runtimeHealth.js";
import { MemoryGateway } from "$lib/server/memory/gateway.js";
import { MemoryWriter } from "$lib/server/memory/memoryWriter.js";
import { MemoryExtractionService, matchesExtractionTarget, type ExtractionModelMeta, type MemoryExtractionExtractor, type MemoryExtractionOutput, type MemoryExtractionTraceEvent } from "$lib/server/memory/memoryExtraction.js";
import { memoryExtractionSources } from "$lib/server/memory/extractionSources.js";
import { MemoryExtractionStateStore } from "$lib/server/memory/memoryExtractionStore.js";
import { EmbeddingModelResolver } from "$lib/server/memory/embeddingResolver.js";
import type { PluginCatalog, ProviderPlugin } from "$lib/server/plugins/types.js";
import { AssistantService, type AssistantReplyResult } from "$lib/server/providers/assistantService.js";
import { SessionStore } from "$lib/server/sessions/store.js";
import { getSessionLifecycleStore } from "$lib/server/sessions/sessionLifecycleStore.js";
import { SessionLifecycleService } from "$lib/server/sessions/sessionLifecycleService.js";
import { SessionAutoArchiveStore } from "$lib/server/sessions/sessionAutoArchiveStore.js";
import { SessionAutoArchiveService } from "$lib/server/sessions/sessionAutoArchiveService.js";
import { SessionTrashCleanupService } from "$lib/server/sessions/sessionTrashCleanup.js";
import { buildProductionSessionLifecycle, buildSessionTrashCleanup } from "$lib/server/app/sessionMaintenance.js";
import { rebuildExternalSessionMetadata } from "$lib/server/app/externalSessionsFromContexts.js";
import { reportAgentOwnershipDivergences } from "$lib/server/sessions/agentOwnership.js";
import { SessionBulkStore } from "$lib/server/sessions/sessionBulkStore.js";
import { SessionBulkService } from "$lib/server/sessions/sessionBulkService.js";
import { SessionExtractionStore } from "$lib/server/sessions/sessionExtractionStore.js";
import {
  SessionExtractionService,
  type ExtractionOutput,
  type SessionExtractionExtractor
} from "$lib/server/sessions/sessionExtractionService.js";
import { getConversationSearchIndex } from "$lib/server/sessions/conversationSearch.js";
import { SettingsStore } from "$lib/server/settings/store.js";
import { effectiveMcpServers } from "$lib/server/settings/openConnector.js";
import { AiUsageTracker } from "$lib/server/usage/tracker.js";
import { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import { getHostBashStore, type HostBashStore } from "$lib/server/hostBash/index.js";
import { getWorkspaceStore } from "$lib/server/workspaces/store.js";
import { getTurnOrchestrator, SqliteTurnCleanupStore } from "$lib/server/agent/core/turnOrchestrator.js";
import { createDefaultHookManager, type HookManager } from "$lib/server/agent/hooks/index.js";
import { recordMemoryExtractionTraceFact, resolveTraceApprovalFact } from "$lib/server/agent/hooks/traceStore.js";
import { onApprovalResolved } from "$lib/server/approval/resolutionEvents.js";
import { ensureGlobalProfileDefaults } from "$lib/server/agent/prompts/profiles.js";
import { runMemoryReflection, pendingMemoryReviewCandidates, MemoryReflectionError, reflectionTargetId, ReflectionStateStore, SessionReflectionSourceReader, previousReflectionLocalDate, reflectionLocalDate, type ReflectionTarget } from "$lib/server/memory/reflection.js";
import { MemoryCandidateReview, MemoryReviewStore } from "$lib/server/memory/review.js";
import { DailyMaterialsService, dailyMaterialsTargetId, type DailyMaterialsInternal } from "$lib/server/memory/dailyMaterials.js";
import { DailyMaterialsBackfillJob } from "$lib/server/app/dailyMaterialsBackfill.js";
import { MemoryMaintenanceService, MemoryMaintenanceStore, type MemoryMaintenanceTarget } from "$lib/server/memory/maintenance.js";
import { MemoryDreamingService, createLlmMemoryDreamer } from "$lib/server/memory/dreaming.js";
import type { MomEvent } from "$lib/server/agent/events.js";
import { planExecutionPolicy } from "$lib/server/agent/plans/sessionDelivery.js";
import { deliverDurableAttempt, ensureDurableConversationResponse, updateDurableConversationOutput, updateDurableConversationProgress, updateDurableConversationUsage } from "$lib/server/agent/durable/conversation.js";
import { ensureKanbanTaskConversation } from "./kanbanTrigger.js";
import { isChineseLocale } from "$lib/server/agent/commands/i18n.js";
import { DurableExecutionRuntime } from "$lib/server/agent/durable/runtime.js";
import { BackgroundJobService } from "$lib/server/agent/backgroundJobs/service.js";
import { createBackgroundJobContinuation } from "$lib/server/agent/backgroundJobs/continuation.js";
import { setActiveBackgroundJobService } from "$lib/server/agent/backgroundJobs/index.js";
import { getMemoryTraceStore } from "$lib/server/memory/traceStore.js";
import {
  configureConversationProjectionRuntime,
  loadStoredConversationMessages
} from "$lib/server/web/conversationProjection.js";

interface RuntimeState {
  sessions: SessionStore;
  sessionLifecycle: SessionLifecycleService;
  router: MessageRouter;
  channelManagers: Map<string, Map<string, ChannelManager>>;
  pluginCatalog: PluginCatalog;
  providerPlugins: ProviderPlugin[];
  memory: MemoryGateway;
  memoryExtraction: MemoryExtractionService;
  embeddingResolver: EmbeddingModelResolver;
  memoryReviewStore: MemoryReviewStore;
  memoryReview: MemoryCandidateReview;
  homeNotifications: HomeNotificationStore;
  memorySyncTimer: ReturnType<typeof setInterval> | null;
  settingsStore: SettingsStore;
  hostBashStore: HostBashStore;
  settings: RuntimeSettings;
  usageTracker: AiUsageTracker;
  modelErrorTracker: ModelErrorTracker;
  taskScheduler: TaskScheduler;
  reflectionState: ReflectionStateStore;
  maintenanceService: MemoryMaintenanceService;
  dreamingService: MemoryDreamingService;
  dailyMaterialsService: DailyMaterialsService;
  dailyMaterialsBackfill: DailyMaterialsBackfillJob;
  sessionAutoArchive: SessionAutoArchiveService;
  sessionTrashCleanup: SessionTrashCleanupService;
  sessionBulk: SessionBulkService;
  sessionExtraction: SessionExtractionService;
  backgroundJobs: BackgroundJobService;
  runInternalEvent: (event: MomEvent, filename: string) => Promise<InternalTaskExecutionResult | void>;
  hookManager: HookManager;
  getSettings: () => RuntimeSettings;
  updateSettings: (patch: Partial<RuntimeSettings>) => RuntimeSettings;
}

declare global {
  // eslint-disable-next-line no-var
  var __molibotRuntime: RuntimeState | undefined;
}

const ANSI_RESET = "\x1b[0m";
const ANSI_BOLD = "\x1b[1m";
const ANSI_CYAN = "\x1b[36m";
const ANSI_BLUE = "\x1b[34m";
const ANSI_GREEN = "\x1b[32m";
const ANSI_YELLOW = "\x1b[33m";
const ANSI_RED = "\x1b[31m";

function color(text: string, code: string): string {
  return `${code}${text}${ANSI_RESET}`;
}

function colorStatus(status: string): string {
  if (status === "active") return color(status, ANSI_GREEN);
  if (status === "error") return color(status, ANSI_RED);
  if (status === "discovered") return color(status, ANSI_YELLOW);
  return status;
}

function runtimeLabel(name: string): string {
  return color(`[${name}]`, `${ANSI_BOLD}${ANSI_CYAN}`);
}

function memoryLabel(name: string): string {
  return color(`[${name}]`, `${ANSI_BOLD}${ANSI_BLUE}`);
}

function formatList(values: string[]): string {
  return values.length > 0 ? values.join(", ") : "(none)";
}

function logMemoryStartup(state: RuntimeState): void {
  console.log(
    `${memoryLabel("memory")} startup enabled=${state.memory.isEnabled() ? color("true", ANSI_GREEN) : color("false", ANSI_YELLOW)} selected_backend=${color(state.memory.getActiveBackendKey(), `${ANSI_BOLD}${ANSI_GREEN}`)} available_backends=[${formatList(state.memory.listAvailableBackendKeys())}] importers=[${formatList(state.memory.listImporterKeys())}]`
  );
}

function logSandboxEnvStartup(state: RuntimeState): void {
  const report = getToolSandboxEnvStartupReport(state.settings.toolSandbox, config.webWorkspaceDir);
  const prefix = `${runtimeLabel("runtime")} sandbox_env`;
  console.log(
    `${prefix} env_file=${report.envFilePath} injected=[${formatList(report.envKeysInjected)}]`
  );
  if (report.envKeysMissing.length > 0) {
    console.warn(
      `${prefix} ${color("missing_allowlist", `${ANSI_BOLD}${ANSI_YELLOW}`)} keys=[${formatList(report.envKeysMissing)}]`
    );
  }
}

/**
 * Builds the runtime on first use and reports readiness.
 *
 * The wrapper exists so that *every* path into the runtime — an API request, a
 * channel callback, the health probe — records whether initialisation worked.
 * Without it a failed bootstrap is only visible as a 503 on whichever request
 * happened to trigger it, which is how a service could sit wedged behind a
 * green handshake for hours. Never call `initializeRuntime` directly.
 */
export function getRuntime(): RuntimeState {
  if (!storageRuntimeReady()) throw new Error("Agent storage migration requires confirmation");
  try {
    const state = initializeRuntime();
    recordRuntimeReady();
    return state;
  } catch (error) {
    recordRuntimeInitFailure(error);
    throw error;
  }
}

/** Continue one admitted execution from its native Safe Resume Point. */
async function resumePiRecoveryOwner(owner: PiRecoveryRecord, state: RuntimeState): Promise<void> {
  if (getTurnOrchestrator().getRunStatus(owner.runId) !== "running") return;
  if (owner.runtimeIdentity?.roomId) {
    const { getRoomService } = await import("$lib/server/rooms/runtime.js");
    if (!getRoomService().resumeNativeExecution(owner.runtimeIdentity.roomId, owner.runtimeIdentity.executionId)) {
      getTurnOrchestrator().failRunIfRunning(owner.runId, "The Room execution is no longer authorized or active.");
    }
    return;
  }
  const deliveryChannel = owner.transport?.channel ?? owner.channel;
  const manager = deliveryChannel === "web" ? undefined : piRecoveryChannelManager(owner, state.channelManagers);
  if (deliveryChannel !== "web" && !manager) {
    getTurnOrchestrator().failRunIfRunning(owner.runId, "The original Channel owner is no longer enabled.");
    return;
  }
  const store = new MomRuntimeStore(owner.workspaceDir);
  const pool = new RunnerPool(owner.channel, store,
    state.getSettings, state.updateSettings, state.usageTracker, state.modelErrorTracker, state.memory,
    state.hookManager, owner.runtimeIdentity);
  const runner = pool.get(owner.chatId, owner.sessionId);
  void resumePiOwner(owner, runner, state.sessions, manager?.sendInternalNotice ? text => manager.sendInternalNotice!(owner.transport!.chatId, text,
    { kind: "pi_deferred_completion", filename: owner.runId }) : undefined).catch(error => console.error("[runtime] Native recovery failed:", error));
}

/**
 * A restart can find native work that must not run again on its own: a remote
 * model request or an external operation was durably admitted without a
 * committed result. For `review`, park the original run behind a Decision
 * Request so a person can confirm the outcome and continue; for `unavailable`
 * the run fails with the specific reason. Neither silently resends.
 */
async function failPiRecoveryReview(inspection: PiRecoveryInspection, managers: Map<string, Map<string, ChannelManager>>): Promise<void> {
  const { record: owner, disposition } = inspection;
  const detail = inspection.reason ?? "The original execution could not be inspected.";
  const text = disposition === "review"
    ? `Automatic recovery paused: ${detail} The original request was not resent. Review the pending operation, then approve to continue the original execution or reject to stop it.`
    : `Automatic recovery is unavailable: ${detail} Resend the request to run it again.`;
  const store = new MomRuntimeStore(owner.workspaceDir);
  try {
    store.appendRuntimeEvent(owner.chatId, {
      code: "PI_RECOVERY_REVIEW",
      level: disposition === "review" ? "warn" : "error",
      summary: text,
      details: { runId: owner.runId, disposition, reason: detail, channel: owner.channel, sessionId: owner.sessionId, deferred: owner.deferred, uncertainCallIds: inspection.uncertainCallIds ?? [] }
    }, owner.sessionId);
  } catch (error) {
    console.error("[runtime] Failed to record the recovery review event:", error);
  }
  if (disposition !== "review") {
    // No readable native execution: this cannot be reviewed, only rerun.
    getTurnOrchestrator().failRunIfRunning(owner.runId, text);
    return;
  }
  // Park the unknown outcome behind the shared Decision Request surface. The
  // approval broker already renders on Desktop and Web; resolving it resumes or
  // abandons this exact execution via onApprovalResolved.
  const approvalId = `recovery-review:${owner.runId}`;
  try {
    const broker = getApprovalBroker();
    if (!broker.getRequest(approvalId)) {
      broker.createRequest({
        id: approvalId, runId: owner.runId, sessionId: owner.sessionId, workspaceId: owner.workspaceId,
        // A Room resolves approvals against the owning agent; other surfaces ignore the actor.
        actorId: owner.runtimeIdentity?.roomId ? (owner.runtimeIdentity.agentId ?? owner.actor) : owner.actor,
        capability: "recovery_review", riskLevel: "high",
        action: { type: "network", toolName: "recovery_review" }, reason: text, status: "pending",
        requestedBy: { agentId: owner.runtimeIdentity?.agentId ?? "recovery", depth: 0 },
        scopeOptions: ["once"], createdAt: new Date().toISOString()
      });
    }
    const recoveryStore = new PiRecoveryStore(config.dataDir);
    try {
      const current = recoveryStore.read(owner.runId);
      if (current) recoveryStore.save({ ...current, reviewApprovalId: approvalId, uncertainCallIds: inspection.uncertainCallIds ?? [] });
    } finally { recoveryStore.close(); }
  } catch (error) {
    console.error("[runtime] Failed to create the recovery review decision request:", error);
  }
  if (owner.runtimeIdentity?.roomId) {
    // Park the Room execution on the same Decision Request surface: the Room UI
    // shows it for review, and resolving it resumes or abandons the execution.
    const { getRoomService } = await import("$lib/server/rooms/runtime.js");
    if (getRoomService().parkNativeRecovery(owner.runtimeIdentity.roomId, owner.runtimeIdentity.executionId, approvalId, text)) {
      getTurnOrchestrator().markRunForRecoveryReview(owner.runId, text);
    } else {
      getTurnOrchestrator().failRunIfRunning(owner.runId, text);
    }
    return;
  }
  const deliveryChannel = owner.transport?.channel ?? owner.channel;
  const manager = deliveryChannel === "web" ? undefined : piRecoveryChannelManager(owner, managers);
  if (manager?.sendInternalNotice && owner.transport) {
    try { await manager.sendInternalNotice(owner.transport.chatId, text, { kind: "pi_recovery_review", filename: owner.runId }); }
    catch (error) { console.error("[runtime] Failed to deliver the recovery review notice:", error); }
  }
  getTurnOrchestrator().markRunForRecoveryReview(owner.runId, text);
}


function initializeRuntime(): RuntimeState {
  if (!globalThis.__molibotRuntime) {
    initDb();
    ensureGlobalProfileDefaults();
    getWorkspaceStore().ensureDefaultWorkspace();

    const nativeOwners = piRecoveryCandidates(config.dataDir, id => getTurnOrchestrator().getRunStatus(id));
    try {
      const cleanupStore = new SqliteTurnCleanupStore();
      const cleaned = getTurnOrchestrator().cleanupStaleRunningTurns(cleanupStore, { forceAll: true, preserveRunIds: new Set(nativeOwners.map(record => record.runId)) });
      if (cleaned > 0) {
        console.log(`[runtime] Cleaned up ${cleaned} stale running turns on startup.`);
      }
      cleanupStore.close();
    } catch (e) {
      console.error("[runtime] Failed to cleanup stale running turns:", e);
    }

    const settingsStore = new SettingsStore();
    const settings = settingsStore.load();
    // Live settings holder: hooks and services must read the current snapshot,
    // not the one captured at boot (settings patches replace `state.settings`).
    const currentSettings = { value: settings };
    const hookManager = createDefaultHookManager({
      settings,
      getSettings: () => currentSettings.value
    });
    const hostBashStore = getHostBashStore();
    hostBashStore.migrateLegacySettings(settings.hostTools);
    try {
      const activeApprovalSessionIds = new Set<string>();
      for (const request of getApprovalBroker().listPendingRequests()) {
        if (request.sessionId) activeApprovalSessionIds.add(request.sessionId);
      }
      for (const request of hostBashStore.listPending()) {
        if (request.sessionId) activeApprovalSessionIds.add(request.sessionId);
      }
      const cleanedWaiting = getTurnOrchestrator().cleanupOrphanedWaitingApprovals({
        activeApprovalSessionIds,
        graceMs: 0,
        preserveRunIds: new Set(nativeOwners.map(record => record.runId))
      });
      if (cleanedWaiting > 0) {
        console.log(`[runtime] Cleaned up ${cleanedWaiting} orphaned waiting_for_approval turns on startup.`);
      }
    } catch (e) {
      console.error("[runtime] Failed to cleanup orphaned waiting_for_approval turns:", e);
    }
    // Trace observability follows approval decisions without the approval layer
    // depending on the trace store. Recorded approval spans close on approve,
    // reject, or expiry; an approval with no recorded span is a silent no-op.
    onApprovalResolved((approvalId, status, resolvedAt) => {
      const traceStatus = status === "approved" ? "success" : status === "rejected" ? "blocked" : "aborted";
      resolveTraceApprovalFact(approvalId, traceStatus, resolvedAt);
    });
    if (
      settings.hostTools.pendingApprovals.length > 0 ||
      settings.hostTools.approvalHistory.length > 0 ||
      settings.hostTools.approvedTools.length > 0
    ) {
      settingsStore.save(settings);
    }

    const sessions = new SessionStore();
    sessions.setConversationSearchIndex(getConversationSearchIndex(storagePaths.moryDbFile), "web");
    // T9 managed extraction: receipts live in the Session-owned store
    // (sessions.db) so the managed list can derive per-Session status and
    // the processed-but-not-archived filter without a second index.
    const sessionExtractionStore = new SessionExtractionStore(storagePaths.sessionsDbFile);
    // Production lifecycle assembly: authorized search projection, read-only
    // external-channel projection and the real busy probe (live runner turns,
    // pending approvals, nonterminal linked tasks) — archive/delete genuinely
    // refuse busy targets instead of a constant-false probe. The trash
    // cleanup service is built first so "delete" from the trash view can
    // purge immediately through the same cross-store ports as the scheduled
    // 30-day sweep.
    const removeSessionBackgroundJobs = (conversationId: string) => {
      if (!backgroundJobService) return;
      backgroundJobService.removeJobsForSession(conversationId);
      const decoded = decodeExternalSessionId(conversationId);
      if (decoded?.sessionId && decoded.sessionId !== conversationId) {
        backgroundJobService.removeJobsForSession(decoded.sessionId);
      }
    };
    const sessionTrashCleanup = buildSessionTrashCleanup(sessions, undefined, undefined, {
      deleteBackgroundJobs: removeSessionBackgroundJobs
    });
    const sessionLifecycle = buildProductionSessionLifecycle({
      sessions,
      extraction: sessionExtractionStore,
      onTrashed: removeSessionBackgroundJobs,
      purgeTrashed: (conversationId) => sessionTrashCleanup.purgeTrashedNow(conversationId)
    });
    sessions.setSessionActivitySink(sessionLifecycle);
    // T6 automatic archive: the sweep reuses the same mutation service as
    // manual archive and persists progress in the Session-owned store.
    const sessionAutoArchive = new SessionAutoArchiveService({
      lifecycle: sessionLifecycle,
      runs: new SessionAutoArchiveStore(storagePaths.sessionsDbFile)
    });
    // T7 management bulk engine: immutable all-matching selections plus
    // idempotent per-item execution through the same lifecycle service as
    // manual operations. Durable in the Session-owned store (sessions.db).
    const sessionBulk = new SessionBulkService({
      lifecycle: sessionLifecycle,
      lifecycleRows: getSessionLifecycleStore(),
      bulk: new SessionBulkStore(storagePaths.sessionsDbFile)
    });
    // T5 inbound衔接:归档新消息同身份恢复、trash 走新建. Channel 只收发,
    // 决策统一在这里装配;浏览路径不经过该策略,不恢复归档.
    sessions.setInboundLifecyclePolicy({
      peekState: (conversationId, requesterExternalUserId) =>
        sessionLifecycle.peekLifecycleState(conversationId, requesterExternalUserId),
      resumeForInbound: (conversationId, requesterExternalUserId) => {
        sessionLifecycle.resumeForInboundMessage({ conversationId, requesterExternalUserId });
      }
    });
    const imageUsageStore = new SqliteImageTaskStore();
    const usageTracker = new AiUsageTracker({ imageUsageSource: () => readPiImageUsage(imageUsageStore) });
    const modelErrorTracker = new ModelErrorTracker();
    const memory = new MemoryGateway(
      () => currentSettings.value,
      sessions,
      `${config.dataDir}/memory-governance/rejections.jsonl`
    );
    const assistant = new AssistantService(() => currentSettings.value, usageTracker, modelErrorTracker);
    const extractionMetaFromReply = (reply: AssistantReplyResult): ExtractionModelMeta | undefined => {
      if (!reply.provider && !reply.model && !reply.api && !reply.usage) return undefined;
      return {
        ...(reply.provider ? { provider: reply.provider } : {}),
        ...(reply.model ? { model: reply.model } : {}),
        ...(reply.api ? { api: reply.api } : {}),
        ...(reply.usage ? {
          inputTokens: reply.usage.inputTokens,
          outputTokens: reply.usage.outputTokens,
          cacheReadTokens: reply.usage.cacheReadTokens,
          cacheWriteTokens: reply.usage.cacheWriteTokens,
          totalTokens: reply.usage.totalTokens
        } : {})
      };
    };
    const recordExtractionTraceEvent = (event: MemoryExtractionTraceEvent): void => {
      recordMemoryExtractionTraceFact({
        trigger: event.trigger,
        status: event.status,
        conversationId: event.conversationId,
        channel: event.channel,
        botId: event.botId,
        agentId: event.agentId ?? undefined,
        projectId: event.projectId,
        startedAt: event.startedAt,
        finishedAt: event.finishedAt,
        durationMs: event.durationMs,
        scannedMessages: event.scannedMessages,
        committedMemories: event.committedMemories,
        createdCandidates: event.createdCandidates,
        skippedMemories: event.skippedMemories,
        provider: event.provider,
        model: event.model,
        api: event.api,
        inputTokens: event.inputTokens,
        outputTokens: event.outputTokens,
        cacheReadTokens: event.cacheReadTokens,
        cacheWriteTokens: event.cacheWriteTokens,
        totalTokens: event.totalTokens,
        error: event.error
      });
    };
    // T9 managed extraction: same assistant-reply + JSON pattern as the
    // reflection extractor. The model proposes memories/artifact links; the
    // T8 service validates, routes namespaces and records durable receipts.
    // No document saver is wired: transcript-only artifact proposals fail
    // that sibling explicitly instead of claiming preservation, and the
    // archive gate blocks archiving while anything is unsaved or pending.
    const sessionExtractor: SessionExtractionExtractor = async (input) => {
      const transcript = input.messages
        .map((message) => `${message.role} [${message.createdAt}]: ${message.content}`)
        .join("\n");
      const prompt = [
        "Extract durable information from this Session transcript for long-term memory.",
        "Return JSON only: {\"noUsefulInformation\":false,\"memories\":[{\"domain\":\"owner|project|agent_self|content\",\"type\":\"user_preference|user_fact|skill|event|task|world_knowledge\",\"subject\":\"stable_snake_case\",\"value\":\"complete durable statement\",\"confidence\":0.0-1.0,\"reason\":\"why it matters\"}],\"artifactLinks\":[{\"artifactId\":\"existing artifact id\",\"title\":\"optional title\"}],\"artifactSaves\":[{\"title\":\"...\",\"content\":\"...\"}]}",
        "Rules: only stable preferences, facts, project decisions and complete artifacts — never reminders, transient execution state, guesses, or secrets. Reference existing artifacts via artifactLinks (never recopy them into a memory). Propose artifactSaves only when a complete result exists solely in the transcript and deserves its own document. When nothing is worth keeping, return exactly {\"noUsefulInformation\":true}.",
        `Session: ${input.sessionId} (channel ${input.channel}${input.projectId ? `, project ${input.projectId}` : ""})`,
        transcript || "(no eligible messages)"
      ].join("\n\n");
      const reply = await assistant.replyWithMeta(
        [
          {
            id: `session-extract:${input.conversationId}`,
            conversationId: input.conversationId,
            role: "user",
            content: prompt,
            createdAt: new Date().toISOString()
          }
        ],
        prompt,
        "",
        { sessionId: input.conversationId }
      );
      const raw = reply.text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? reply.text;
      // A throw here is intentional: malformed model output must surface as
      // a failed extraction, never as proof of nothing-to-save.
      const parsed = JSON.parse(raw) as ExtractionOutput;
      const meta = extractionMetaFromReply(reply);
      return parsed && typeof parsed === "object" && meta ? { ...parsed, meta } : parsed;
    };
    const sessionExtraction = new SessionExtractionService({
      sessions,
      lifecycle: sessionLifecycle,
      lifecycleRows: getSessionLifecycleStore(),
      store: sessionExtractionStore,
      gateway: {
        createCandidate: (candidateInput) => memory.createCandidate(candidateInput),
        maybeAutoConfirmCandidate: (id) => memory.maybeAutoConfirmCandidate(id),
        getCandidate: (id) => memory.getCandidate(id),
        isPrivacySuppressed: (candidateInput) => memory.isPrivacySuppressed(candidateInput)
      },
      extractor: sessionExtractor,
      ownerId: "owner",
      botId: "web",
      onTrace: recordExtractionTraceEvent
    });
    const memoryExtractor: MemoryExtractionExtractor = async (input) => {
      const transcript = input.messages
        .map((message) => `${message.role} [${message.createdAt}]: ${message.content}`)
        .join("\n");
      const related = input.relatedMemories
        .map((memory) => `- ${memory.subject || "(no subject)"}: ${memory.value}`)
        .join("\n");
      const prompt = [
        "Extract durable personal memory from this conversation transcript.",
        "Return JSON only: {\"noUsefulInformation\":false,\"memories\":[{\"domain\":\"owner|project|agent_self\",\"type\":\"user_preference|user_fact|skill|event|task|world_knowledge\",\"subject\":\"stable_snake_case\",\"value\":\"complete durable statement in the user's language\",\"confidence\":0.0,\"reason\":\"why it matters\",\"sensitivity\":\"normal|sensitive\",\"supersedesSubject\":\"optional existing subject\"}]}",
        "Only include high-salience knowledge that cannot be re-read from the current screen, files, or tool output later: identity, stable preferences, constraints, relationships, ongoing projects, decisions, verified rules/lessons learned, and explicit corrections.",
        "Never include reminders, transient execution state, ephemeral debugging logs, tool output, secrets or credentials, the assistant's own unconfirmed suggestions, or guesses.",
        "Mark health, medication, allergies, location, address, identity documents, relationships, politics, religion, sexuality, and income as sensitivity=\"sensitive\".",
        "Write each value as a complete self-contained statement. Use a stable subject (for example user.employer); a later correction with the same subject replaces the old value.",
        "Authorized related memories (when this conversation corrects or evolves one, reuse its exact subject as both subject and supersedesSubject; otherwise use a new stable subject):",
        related || "(none)",
        "When nothing is worth keeping, return exactly {\"noUsefulInformation\":true}.",
        `Session: ${input.conversationId} (channel ${input.channel}${input.projectId ? `, project ${input.projectId}` : ""})`,
        transcript || "(no eligible messages)"
      ].join("\n\n");
      const reply = await assistant.replyWithMeta(
        [
          {
            id: `memory-extract:${input.conversationId}`,
            conversationId: input.conversationId,
            role: "user",
            content: prompt,
            createdAt: new Date().toISOString()
          }
        ],
        prompt,
        "",
        {
          modelKey: currentSettings.value.plugins.memory.reflectionModelKey
            || currentSettings.value.modelRouting.compactionModelKey || undefined,
          sessionId: input.conversationId
        }
      );
      const raw = reply.text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? reply.text;
      // A throw is intentional: malformed model output must surface as a
      // failed extraction, never as proof that nothing was worth keeping.
      const parsed = JSON.parse(raw) as MemoryExtractionOutput;
      const meta = extractionMetaFromReply(reply);
      return parsed && typeof parsed === "object" && meta ? { ...parsed, meta } : parsed;
    };
    const reflectionState = new ReflectionStateStore(storagePaths.moryDbFile);
    const memoryExtraction = new MemoryExtractionService({
      ...memoryExtractionSources(
        (filters) => sessionLifecycle.queryManaged(filters), sessions, config.dataDir,
        (agentId) => currentSettings.value.agents.find((agent) => agent.id === agentId)?.shareOwnerMemory !== false
      ),
      minIdleMs: () =>
        Math.round(
          (currentSettings.value.plugins.memory.idleExtractionMinutes ??
            DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES) * 60_000
        ),
      eligible: (session) => {
        const agent = currentSettings.value.agents.find((agent) => agent.id === session.agentId);
        if (agent?.enabled === false) return false;
        return session.source !== "external" || collectMemoryReflectionInternals(currentSettings.value)
          .some((internal) => internal.target && matchesExtractionTarget(session, internal.target as ReflectionTarget));
      },
      pendingReviewCandidates: (sessionIds) => pendingMemoryReviewCandidates(memory, sessionIds),
      legacyWatermarks: (session) => collectMemoryReflectionInternals(currentSettings.value)
        .flatMap((internal) => {
          const target = internal.target as ReflectionTarget;
          const watermark = matchesExtractionTarget(session, target)
            ? reflectionState.get(reflectionTargetId(target), session.conversationId) : undefined;
          return watermark ? [watermark] : [];
        }),
      store: new MemoryExtractionStateStore(join(storagePaths.memoryDir, "extraction-state.json")),
      writer: new MemoryWriter(memory),
      extractor: memoryExtractor,
      relatedMemories: async (scope, messages) => {
        const profile = await memory.buildProfile({
          ...scope,
          ownerId: scope.ownerId ?? "owner",
          botId: scope.botId ?? "web",
          includeOwner: scope.shareOwner !== false,
          includeAgentSelf: true
        });
        const query = messages
          .filter((message) => message.role === "user")
          .map((message) => message.content)
          .join("\n")
          .slice(0, 2_000)
          .trim();
        const searched = query ? await memory.search(scope, { query, mode: "hybrid", limit: 8 }) : [];
        const seen = new Set<string>();
        return [...profile.stablePreferences, ...profile.profileFacts, ...searched]
          .filter((row) => {
            const subject = String(row.subject ?? "").trim().toLowerCase();
            if (!subject || seen.has(subject)) return false;
            seen.add(subject);
            return true;
          })
          .slice(0, 16)
          .map((row) => ({ subject: String(row.subject), value: row.content }));
      },
      enabled: () => currentSettings.value.plugins.memory.enabled,
      ownerId: "owner",
      botId: "web",
      log: (line) => console.log(`${memoryLabel("memory")} ${line}`),
      onTrace: recordExtractionTraceEvent
    });
    memory.setProfileSummarizer(async (profile) => {
      const lines = [
        ...profile.stablePreferences,
        ...profile.profileFacts,
        ...profile.currentFocus,
        ...profile.topicPages
      ]
        .map((record) => `- [${record.type}] ${record.title ? `${record.title}: ` : ""}${record.content.replace(/\s+/g, " ").trim()}`)
        .join("\n");
      const prompt = [
        "你是一个长期与用户共事、真正了解对方的个人助理。请根据下面的长期记忆，用第二人称（「你」）写一份简明、自然、有条理的用户理解概览。",
        "要求：",
        "1. 提炼高层次画像，而不是逐条罗列或用分号把多件事硬拼成一句长话。",
        "2. 分成 2-3 个简短自然段，总字数控制在 120-220 字（英文则 80-140 words），语言与记忆主要语言一致（混用时用简体中文）：",
        "   - 先概括沟通、协作与输出偏好（最直接决定助手如何与你配合）；",
        "   - 再概括工作/技术方向与常驻背景；",
        "   - 如有长期关注的生活或投资主线，只提框架与原则，不要罗列具体股票代码、基金代码、单次体重小数、具体日期流水或一次性报错细节。",
        "3. 直陈白描，自然长短句，不要标题、列表、前缀客套或结尾升华，绝不编造记忆中没有的事实。",
        lines
      ].join("\n\n");
      return assistant.reply([{
        id: `profile-summary:${profile.meta.fingerprint}`,
        conversationId: `profile-summary:${profile.meta.scope.botId}`,
        role: "user",
        content: prompt,
        createdAt: new Date().toISOString()
      }], prompt, "", {
        sessionId: profile.meta.scope.conversationId || `profile-summary:${profile.meta.scope.botId}`
      });
    });
    const router = new MessageRouter(sessions, assistant, memory);
    let embeddingResolver!: EmbeddingModelResolver;
    const applySettingsPatch = (patch: Partial<RuntimeSettings>): RuntimeSettings => {
      // Always merge patches on top of the latest persisted settings snapshot.
      // This prevents stale in-memory runtime copies (for example another long-lived dev process)
      // from overwriting newer channel/provider data with historical values.
      const navigationOnly = Object.keys(patch).length === 1 && Boolean(patch.desktopNavigation);
      const latestPersisted = state.settingsStore.load(!navigationOnly);
      const next = sanitizeSettings(patch, latestPersisted);
      if (patch.agents || patch.defaultAgentId !== undefined || patch.deletedAgentIds) {
        const error = validateAgentReferences(latestPersisted, next);
        if (error) throw new Error(error);
      }
      state.settings = next;
      currentSettings.value = state.settings;
      if (navigationOnly) {
        state.settingsStore.saveDesktopNavigation(state.settings);
        return state.settings;
      }
      state.settingsStore.save(state.settings);
      reconcileRoomAgents();
      void import("$lib/server/superMomo/service.js")
        .then((module) => module.revalidateSharedSuperMomoLiveReplies())
        .catch(() => {});
      void embeddingResolver?.ensure().catch((error) => {
        console.error(`${memoryLabel("memory")} embedding_probe_failed`, error);
      });
      if (!liveServicesDisabled()) {
        applyChannelPlugins(state, applySettingsPatch);
        state.taskScheduler.restart(state.channelManagers, state.settings);
      }
      return state.settings;
    };

    let embeddingBackfillRunning = false;
    const backfillMemoryEmbeddings = async (reason: string): Promise<void> => {
      if (embeddingBackfillRunning || !currentSettings.value.plugins.memory.enabled) return;
      embeddingBackfillRunning = true;
      try {
        let updated = 0;
        for (let batch = 0; batch < 50; batch += 1) {
          const result = await memory.backfillEmbeddings(100);
          updated += result.updatedCount;
          if (result.updatedCount === 0 || result.remainingCount === 0) break;
        }
        if (updated > 0) {
          console.log(`${memoryLabel("memory")} embedding_backfill reason=${reason} updated=${updated}`);
        }
      } catch (error) {
        console.error(`${memoryLabel("memory")} embedding_backfill_failed reason=${reason}`, error);
      } finally {
        embeddingBackfillRunning = false;
      }
    };
    embeddingResolver = new EmbeddingModelResolver({
      getSettings: () => currentSettings.value,
      updateSettings: (patch) => applySettingsPatch(patch),
      onResolved: () => { void backfillMemoryEmbeddings("resolved"); },
      log: (line) => console.log(`${memoryLabel("memory")} ${line}`)
    });

    const memoryReviewStore = new MemoryReviewStore(storagePaths.moryDbFile);
    const memoryReview = new MemoryCandidateReview(memory, memoryReviewStore);
    const reflectionTrashExcluded = (conversationId: string): boolean =>
      getSessionLifecycleStore().get(conversationId)?.state === "trashed";
    const maintenanceStore = new MemoryMaintenanceStore(storagePaths.moryDbFile);
    const maintenanceService = new MemoryMaintenanceService(
      memory,
      maintenanceStore,
      (sourceEntryId) => Boolean(getMemoryTraceStore().getBySourceEntryId(sourceEntryId))
    );
    const dreamingService = new MemoryDreamingService(
      memory,
      sessions,
      maintenanceStore,
      createLlmMemoryDreamer((prompt) => assistant.reply([{
        id: `memory-dream:${Date.now()}`,
        conversationId: "memory-dream",
        role: "user",
        content: prompt,
        createdAt: new Date().toISOString()
      }], prompt, "", {
        modelKey: currentSettings.value.modelRouting.compactionModelKey || undefined,
        sessionId: "memory-dream"
      }))
    );
    const dailyMaterialsService = new DailyMaterialsService(
      new SessionReflectionSourceReader(sessions, reflectionState, undefined, config.dataDir, dailyMaterialsTargetId, reflectionTrashExcluded),
      reflectionState,
      (prompt) => assistant.reply([{
        id: `daily-materials:${Date.now()}`,
        conversationId: "daily-materials",
        role: "user",
        content: prompt,
        createdAt: new Date().toISOString()
      }], prompt, "", { modelKey: currentSettings.value.plugins.memory.dailyMaterials.scanModelKey, sessionId: "daily-materials" })
    );
    let state!: RuntimeState;
    let durableExecutionRuntime!: DurableExecutionRuntime;
    let backgroundJobService: BackgroundJobService | undefined;
    const sendMemoryNotice = async (
      text: string,
      kind: "memory-reflection" | "daily-materials",
      filename: string
    ): Promise<void> => {
      await deliverMemoryTaskNotification(state.channelManagers, currentSettings.value, text, { kind, filename });
    };
    const deliverReflectionReview = async (result: OwnerMemoryReflectionResult & { pendingReviewCount?: number; skillDraftCount?: number }, filename: string): Promise<void> => {
      const target = resolveMemoryReflectionNotificationTarget(currentSettings.value);
      if (!target) return;
      const localDate = result.localDate || previousReflectionLocalDate(new Date(), currentSettings.value.timezone);
      const batch = memoryReview.createDailyBatch({
        ownerId: "owner",
        localDate,
        target,
        candidateIds: result.pendingReviewCandidateIds
      });
      await sendMemoryNotice(formatOwnerMemoryReflectionNotification(result, {
        pendingReviewCount: result.pendingReviewCount ?? batch.items.length,
        skillDraftCount: result.skillDraftCount ?? batch.skillDraftCount
      }), "memory-reflection", filename);
      const delivery = await deliverMemoryReviewBatch(state.channelManagers, memoryReview, batch);
      console.log(
        `${memoryLabel("reflection-review")} date=${localDate} delivered=${delivery.delivered} existing=${delivery.alreadyDelivered} skipped=${delivery.skipped} skill_drafts=${batch.skillDraftCount}`
      );
    };
    const runInternalEvent = async (event: MomEvent, filename: string): Promise<InternalTaskExecutionResult | void> => {
      if (event.internal?.kind === "durable-execution") {
        return durableExecutionRuntime.run(event, filename);
      }
      if (event.internal?.kind === "memory-reflection") {
        const target = event.internal.target as ReflectionTarget | undefined;
        const targets = target ? [target] : collectMemoryReflectionInternals(currentSettings.value)
          .map((internal) => internal.target as ReflectionTarget);
        const reflectionStartedAt = new Date().toISOString();
        const recordReflectionTrace = (input: {
          status: "success" | "error";
          scannedMessages: number;
          committedMemories: number;
          createdCandidates: number;
          scannedConversations: number;
          idleExtractedConversations?: number;
          fallbackExtractedConversations?: number;
          error?: string;
        }) => {
          try {
            recordMemoryExtractionTraceFact({
              trigger: "daily_reflection",
              status: input.status,
              conversationId: filename,
              channel: target?.sourceScopes[0]?.channel ?? "internal",
              botId: target?.botId ?? "system",
              chatId: event.chatId || "internal-memory-reflection",
              agentId: target?.agentId,
              startedAt: reflectionStartedAt,
              finishedAt: new Date().toISOString(),
              scannedMessages: input.scannedMessages,
              committedMemories: input.committedMemories,
              createdCandidates: input.createdCandidates,
              scannedConversations: input.scannedConversations,
              idleExtractedConversations: input.idleExtractedConversations,
              fallbackExtractedConversations: input.fallbackExtractedConversations,
              error: input.error
            });
          } catch {
            // Trace recording is best-effort and must not interfere with reflection delivery.
          }
        };
        let extracted;
        try {
          extracted = await runMemoryReflection(memoryExtraction, {
            timezone: currentSettings.value.timezone, target
          });
        } catch (error) {
          if (error instanceof MemoryReflectionError && currentSettings.value.plugins.memory.reflectionNotifications) {
            await deliverReflectionReview({ ...error.result, completedTargets: 0, failedTargets: targets.length || 1, failedSessions: error.failedSessions }, filename);
          }
          recordReflectionHomeNotification(homeNotifications, {
            localDate: error instanceof MemoryReflectionError
              ? (error.result.localDate || previousReflectionLocalDate(new Date(), currentSettings.value.timezone))
              : previousReflectionLocalDate(new Date(), currentSettings.value.timezone),
            completedTargets: 0,
            failedTargets: targets.length || 1,
            failedSessions: error instanceof MemoryReflectionError ? error.failedSessions : undefined,
            pendingReviewCount: error instanceof MemoryReflectionError && Array.isArray(error.result.pendingReviewCandidateIds)
              ? error.result.pendingReviewCandidateIds.length
              : 0
          });
          recordReflectionTrace({
            status: "error",
            scannedMessages: error instanceof MemoryReflectionError ? error.result.scannedMessages : 0,
            committedMemories: error instanceof MemoryReflectionError ? error.result.committedMemories : 0,
            createdCandidates: error instanceof MemoryReflectionError ? error.result.createdCandidates : 0,
            scannedConversations: error instanceof MemoryReflectionError ? error.result.scannedConversations : 0,
            idleExtractedConversations: error instanceof MemoryReflectionError ? error.result.idleExtractedConversations : undefined,
            fallbackExtractedConversations: error instanceof MemoryReflectionError ? error.result.fallbackExtractedConversations : undefined,
            error: error instanceof Error ? error.message : String(error)
          });
          throw error;
        }
        for (const maintenanceTarget of targets) {
          try {
            const dreamed = await dreamingService.run(maintenanceTarget as MemoryMaintenanceTarget, {
              triggerKey: `reflection:${filename}:${maintenanceTarget.botId}`
            });
            if (dreamed.selectedCount > 0) {
              console.log(
                `${memoryLabel("dreaming")} bot=${maintenanceTarget.botId} selected=${dreamed.selectedCount} rewritten=${dreamed.rewrittenCount} merged=${dreamed.mergedCount} archived=${dreamed.archivedCount} topics=${dreamed.topicUpsertedCount} proposed=${dreamed.proposedReviewCount}`
              );
            }
          } catch (dreamError) {
            console.warn(`${memoryLabel("dreaming")} failed bot=${maintenanceTarget.botId}:`, dreamError);
          }
          await maintenanceService.run(maintenanceTarget as MemoryMaintenanceTarget, {
            triggerKey: `reflection:${filename}:${maintenanceTarget.botId}`
          });
        }
        const result: OwnerMemoryReflectionResult = {
          ...extracted, completedTargets: targets.length, failedTargets: 0
        };
        const pending = result.pendingReviewCandidateIds.map(id => memory.getCandidate(id)).filter(candidate => candidate?.status === "pending");
        const review = {
          pendingReviewCount: pending.filter(candidate => !candidate!.skillDraftSuggestion).length,
          skillDraftCount: pending.filter(candidate => candidate!.skillDraftSuggestion).length
        };
        console.log(`${memoryLabel("reflection")} completed file=${filename} candidates=${result.createdCandidates} messages=${result.scannedMessages}`);
        recordReflectionTrace({
          status: "success",
          scannedMessages: result.scannedMessages,
          committedMemories: result.committedMemories ?? 0,
          createdCandidates: result.createdCandidates,
          scannedConversations: result.scannedConversations,
          idleExtractedConversations: result.idleExtractedConversations,
          fallbackExtractedConversations: result.fallbackExtractedConversations
        });
        recordReflectionHomeNotification(homeNotifications, {
          localDate: result.localDate || previousReflectionLocalDate(new Date(), currentSettings.value.timezone),
          completedTargets: result.completedTargets,
          failedTargets: 0,
          createdCandidates: result.createdCandidates,
          committedMemories: result.committedMemories,
          pendingReviewCount: review.pendingReviewCount,
          skillDraftCount: review.skillDraftCount
        });
        if (currentSettings.value.plugins.memory.reflectionNotifications) await deliverReflectionReview({ ...result, ...review }, filename);
        return {
          kind: "memory-reflection", completedTargets: result.completedTargets,
          ...(result.totalConversations !== undefined ? { totalConversations: result.totalConversations } : {}),
          scannedConversations: result.scannedConversations,
          ...(result.idleExtractedConversations !== undefined ? { idleExtractedConversations: result.idleExtractedConversations } : {}),
          ...(result.fallbackExtractedConversations !== undefined ? { fallbackExtractedConversations: result.fallbackExtractedConversations } : {}),
          scannedMessages: result.scannedMessages,
          ...(result.idleScannedMessages !== undefined ? { idleScannedMessages: result.idleScannedMessages } : {}),
          ...(result.fallbackScannedMessages !== undefined ? { fallbackScannedMessages: result.fallbackScannedMessages } : {}),
          createdCandidates: result.createdCandidates,
          committedMemories: result.committedMemories,
          ...(result.idleCommittedMemories !== undefined ? { idleCommittedMemories: result.idleCommittedMemories } : {}),
          ...(result.fallbackCommittedMemories !== undefined ? { fallbackCommittedMemories: result.fallbackCommittedMemories } : {}),
          ...review
        };
      }
      if (event.internal?.kind === "memory-maintenance") {
        const internals = event.internal.target ? [event.internal] : collectMemoryReflectionInternals(currentSettings.value);
        let completedTargets = 0;
        let archivedCount = 0;
        let dormantCount = 0;
        let compactRemovedCount = 0;
        let reviewDuplicateCount = 0;
        for (const internal of internals) {
          if (!internal.target) continue;
          const result = await maintenanceService.run(internal.target as MemoryMaintenanceTarget, { triggerKey: `periodic:${filename}:${internal.target.botId}` });
          if (result.status !== "skipped") completedTargets += 1;
          archivedCount += result.archivedCount;
          dormantCount += result.dormantCount;
          compactRemovedCount += result.compactRemovedCount;
          reviewDuplicateCount += result.reviewDuplicateCount;
        }
        return { kind: "memory-maintenance", completedTargets, archivedCount, dormantCount, compactRemovedCount, reviewDuplicateCount };
      }
      if (event.internal?.kind === "daily-materials") {
        if (event.internal.target) {
          const result = await dailyMaterialsService.run(event.internal as DailyMaterialsInternal, { taskId: event.taskId });
          console.log(`${memoryLabel("daily-materials")} completed file=${filename} output=${result.createdFile ?? "(none)"} messages=${result.scannedMessages}`);
          recordMaterialsHomeNotification(homeNotifications, {
            localDate: reflectionLocalDate(new Date(), currentSettings.value.timezone),
            createdFiles: result.createdFile ? [result.createdFile] : []
          });
          const notificationText = formatDailyMaterialsNotification(result.createdFile ? [result.createdFile] : []);
          if (notificationText && currentSettings.value.plugins.memory.dailyMaterials.notifications) {
            await sendMemoryNotice(notificationText, "daily-materials", filename);
          }
          return {
            kind: "daily-materials",
            completedTargets: 1,
            scannedConversations: result.scannedConversations,
            scannedMessages: result.scannedMessages,
            createdFiles: result.createdFile ? [result.createdFile] : []
          };
        }
        const failures: unknown[] = [];
        let completedTargets = 0;
        let scannedConversations = 0;
        let scannedMessages = 0;
        const createdFiles: string[] = [];
        for (const internal of collectDailyMaterialsBackfillInternals(currentSettings.value)) {
          try {
            const result = await dailyMaterialsService.run(internal as DailyMaterialsInternal, { taskId: event.taskId });
            completedTargets += 1;
            scannedConversations += result.scannedConversations;
            scannedMessages += result.scannedMessages;
            if (result.createdFile) createdFiles.push(result.createdFile);
            console.log(`${memoryLabel("daily-materials")} completed file=${filename} target=${internal.target?.botId} output=${result.createdFile ?? "(none)"} messages=${result.scannedMessages}`);
          } catch (cause) {
            failures.push(cause);
          }
        }
        if (failures.length > 0) throw new AggregateError(failures, `${failures.length} daily materials target(s) failed.`);
        recordMaterialsHomeNotification(homeNotifications, {
          localDate: reflectionLocalDate(new Date(), currentSettings.value.timezone),
          createdFiles
        });
        const notificationText = formatDailyMaterialsNotification(createdFiles);
        if (notificationText && currentSettings.value.plugins.memory.dailyMaterials.notifications) {
          await sendMemoryNotice(notificationText, "daily-materials", filename);
        }
        return { kind: "daily-materials", completedTargets, scannedConversations, scannedMessages, createdFiles };
      }
      if (event.internal?.kind === "session-auto-archive") {
        // Daily maintenance sweep: no user-visible session is created and no
        // per-session notification is sent — the last-run result is served to
        // management from the owning store. The switch governs archiving
        // only; trash expiry is never touched here.
        const result = sessionAutoArchive.runSweep(currentSettings.value.sessionAutoArchive);
        console.log(
          `[session-auto-archive] completed file=${filename} candidates=${result.candidateCount} archived=${result.archivedCount} skipped=${result.skippedCount} failed=${result.failedCount}`
        );
        return { kind: "session-auto-archive" };
      }
      if (event.internal?.kind === "session-trash-expiry") {
        // Expired-trash purge: same watched-event + dispatcher mechanism as
        // the auto-archive sweep. Reconciliation retries recorded cleanup
        // intents first, then purges trash past the 30-day recovery period.
        // Partial failures stay as recoverable work and never resurrect.
        const outcomes = sessionTrashCleanup.reconcilePending();
        const purged = outcomes.filter((item) => item.status === "succeeded").length;
        const failed = outcomes.filter((item) => item.status === "failed").length;
        console.log(
          `[session-trash-expiry] completed file=${filename} total=${outcomes.length} purged=${purged} failed=${failed}`
        );
        return { kind: "session-trash-expiry" };
      }
      if (event.internal?.kind === "github-issues-poll") {
        if (!isGithubIssuesPluginEnabled(currentSettings.value)) {
          return { kind: "github-issues-poll" };
        }
        const syncState = await syncGithubIssues({
          settings: currentSettings.value,
          sessions
        });
        console.log(
          `[github-issues-poll] completed file=${filename} auth=${syncState.authMethod} created=${syncState.totalCreated} skipped=${syncState.totalSkipped} rules=${syncState.rules.length}`
        );
        return { kind: "github-issues-poll" };
      }
      if (event.internal?.kind === "attention-sources-poll") {
        const sync = await syncAttentionSources(currentSettings.value);
        if (sync.errors.length > 0) {
          console.warn(`[attention-sources-poll] ${sync.errors.join("; ")}`);
        }
        reconcileRuntimeAttentionDigest({
          getSettings: () => currentSettings.value,
          homeNotifications,
          sessions
        }, getRecentAttentionSignals());
        return {
          kind: "attention-sources-poll",
          createdCandidates: sync.items.length,
          completedTargets: 1
        };
      }
      if (event.internal?.kind === "plugin-trigger") {
        const spec = event.internal.pluginTrigger;
        const pluginId = String(spec?.pluginId ?? "").trim();
        const action = String(spec?.action ?? "").trim();
        if (!isValidPluginId(pluginId) || !action) {
          return { kind: "plugin-trigger" };
        }
        const liveSettings = currentSettings.value;
        if (liveSettings.plugins?.entries?.[pluginId]?.enabled !== true) {
          return { kind: "plugin-trigger" };
        }
        const pkgDir = pluginPackageDir(pluginId);
        const validated = pkgDir ? readMolibotPluginManifest(pkgDir, pluginId) : null;
        const timeoutMs = validated?.ok ? resolvePluginTriggerTimeoutMs(validated.value.manifest) : undefined;
        const startedAtMs = Date.now();
        const startedAt = new Date(startedAtMs).toISOString();
        const result = await invokePluginSettingsAction({
          pluginId,
          action,
          input: { source: "schedule", file: filename },
          settings: liveSettings,
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          hostBridge: ({ capabilities, signal }) => createPluginHostBridge({
            pluginId,
            capabilities,
            signal,
            settings: liveSettings,
            sessions
          })
        });
        const finishedAtMs = Date.now();
        const finishedAt = new Date(finishedAtMs).toISOString();
        const durationMs = Math.max(0, finishedAtMs - startedAtMs);
        if (!result.ok) {
          const errorMessage = result.error || `Trigger plugin "${pluginId}" failed.`;
          appendPluginTriggerRun({
            pluginId,
            action,
            source: "schedule",
            status: "error",
            startedAt,
            finishedAt,
            durationMs,
            error: errorMessage
          });
          console.warn(`[plugin-trigger] failed plugin=${pluginId} action=${action} file=${filename} durationMs=${durationMs} error=${errorMessage}`);
          throw new Error(errorMessage);
        }
        const summary = summarizeTriggerActionResult(result.result);
        appendPluginTriggerRun({
          pluginId,
          action,
          source: "schedule",
          startedAt,
          finishedAt,
          durationMs,
          ...summary
        });
        console.log(`[plugin-trigger] completed plugin=${pluginId} action=${action} file=${filename} status=${summary.status} durationMs=${durationMs} created=${summary.created ?? 0}`);
        return { kind: "plugin-trigger" };
      }
      throw new Error("Unsupported internal event.");
    };
    const dailyMaterialsBackfill = new DailyMaterialsBackfillJob(dailyMaterialsService);
    const homeNotifications = new HomeNotificationStore();
    try {
      homeNotifications.retain();
    } catch (error) {
      console.warn(`[home-notifications] retention failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      // Backfill today's memory-review notification so candidates that predate
      // the notification center surface without waiting for tomorrow's run.
      const todayKey = `memory-review:owner:${reflectionLocalDate(new Date(), currentSettings.value.timezone)}`;
      if (!homeNotifications.getByDedupe(todayKey)) {
        const scope = desktopHomeMemoryNamespaces(currentSettings.value, currentSettings.value.defaultAgentId || DEFAULT_AGENT_ID);
        const pending = memory.listReviewCandidates(scope.namespaces, 100, false, scope.namespacePrefixes);
        const skills = memory.listReviewCandidates(scope.namespaces, 100, true, scope.namespacePrefixes);
        const pendingReviewCount = pending.filter(candidate => !candidate.skillDraftSuggestion).length;
        const skillDraftCount = skills.length;
        if (pendingReviewCount > 0 || skillDraftCount > 0) {
          recordReflectionHomeNotification(homeNotifications, {
            localDate: reflectionLocalDate(new Date(), currentSettings.value.timezone),
            completedTargets: 0,
            failedTargets: 0,
            pendingReviewCount,
            skillDraftCount
          });
        }
      }
    } catch (error) {
      console.warn(`[home-notifications] backfill failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const taskScheduler = new TaskScheduler(runInternalEvent, (event, filename, reason) => {
      // Durable Execution no longer depends on this file: its trigger lives in
      // the wakeup table, so a skipped event file only affects other kinds.
      momLog("runtime", "internal_event_skipped", { filename, reason, kind: event.internal?.kind });
    }, undefined, (context) => {
      // A direct text delivery (a reminder) already reached the user's channel;
      // there is no result to review, so it does not open a notification.
      if (isDirectEventDelivery(context.event.delivery ?? "agent")) return;
      // Scheduled-task results are filtered and coalesced into one daily digest
      // instead of one home card per run. Internal events write their own typed
      // notifications and are skipped by onTaskTerminal.
      reconcileRuntimeAttentionDigest({
        getSettings: () => currentSettings.value,
        homeNotifications,
        sessions
      });
    });
    const channelManagers = new Map<string, Map<string, ChannelManager>>();
    const backgroundJobs = new BackgroundJobService({
      dbFile: storagePaths.backgroundJobsDbFile,
      logDir: storagePaths.backgroundJobsDir,
      getSettings: () => state.getSettings(),
      continueJob: createBackgroundJobContinuation({
        sessions,
        getSettings: () => state.getSettings(),
        updateSettings: (patch) => state.updateSettings(patch),
        usageTracker,
        modelErrorTracker,
        memory,
        hookManager,
        channelManagers
      }),
      onContinuationDelivered: (job, answer) => {
        recordDesktopBackgroundJobNotification(homeNotifications, job, answer);
      }
    });
    backgroundJobService = backgroundJobs;
    setActiveBackgroundJobService(backgroundJobs);
    state = {
      sessions,
      sessionLifecycle,
      router,
      channelManagers,
      backgroundJobs,
      pluginCatalog: { channels: [], providers: [], features: [], memoryBackends: [], extensions: [], miniApps: [] },
      providerPlugins: [],
      memory,
      memoryExtraction,
      embeddingResolver,
      memoryReviewStore,
      memoryReview,
      homeNotifications,
      memorySyncTimer: null,
      settingsStore,
      hostBashStore,
      settings,
      usageTracker,
      modelErrorTracker,
      taskScheduler,
      reflectionState,
      maintenanceService,
      dreamingService,
      dailyMaterialsService,
      dailyMaterialsBackfill,
      sessionAutoArchive,
      sessionBulk,
      sessionTrashCleanup,
      sessionExtraction,
      runInternalEvent,
      hookManager,
      getSettings: () => state.settings,
      updateSettings: applySettingsPatch
    };

    durableExecutionRuntime = new DurableExecutionRuntime({
      channelManagers: state.channelManagers,
      leaseDurationMs: state.settings.durable.leaseDurationMs,
      wakeupMode: state.settings.durable.wakeupMode,
      wakeupRetentionDays: state.settings.durable.wakeupRetentionDays,
      instanceGuard: state.settings.durable.instanceGuard,
      onStoreFatal: (error) => {
        console.error(`${runtimeLabel("runtime")} durable_execution_store_fatal ${error.message}`);
      },
      resolvePlanPolicy: (_execution, binding) => planExecutionPolicy(state.settings, binding),
      onKanbanSessionEnsure: (executionId) => ensureKanbanTaskConversation(executionId, { sessions: state.sessions }),
      onAttemptStart: (execution, round, sessionId) => ensureDurableConversationResponse(state.sessions, execution, isChineseLocale(state.settings.locale), round, sessionId),
      onMemberReflow: ({ execution, kind, text, sessionId }) => {
        const target = sessionId ?? execution.sourceUiSessionId?.trim();
        if (!target) return;
        // The member's dispatch brief is their child session's user-side input;
        // ack/receipt summaries sign the main conversation as assistant turns.
        try { state.sessions.appendMessage(target, kind === "brief" ? "user" : "assistant", text); }
        catch (error) { console.warn(`${runtimeLabel("runtime")} kanban_member_reflow_append_failed ${String(error)}`); }
      },
      onAttemptProgress: (execution, activities, round, sessionId) => updateDurableConversationProgress(state.sessions, execution, activities, round, sessionId),
      onAttemptOutput: (execution, runId, field, delta, round, sessionId) => updateDurableConversationOutput(state.sessions, execution, runId, field, delta, round, sessionId),
      onAttemptUsage: (execution, usage, model, round, sessionId) => updateDurableConversationUsage(state.sessions, execution, usage, model, round, sessionId),
      onAttemptDelivery: input => deliverDurableAttempt(state.sessions, input, state.homeNotifications),
      onFollowUpNotify: input => recordFollowUpHomeNotification(state.homeNotifications, input)
    });
    if (!liveServicesDisabled()) {
      const durableStartup = durableExecutionRuntime.start();
      void durableExecutionRuntime.reconcileAttemptDeliveries();
      if (durableStartup.started) {
        console.log(
          `[runtime] durable_execution_started reconciled=${durableStartup.reconciled} enqueued=${durableStartup.enqueued}`
          + ` recovered_claims=${durableStartup.recoveredClaims} pruned_wakeups=${durableStartup.prunedWakeups}`
          + ` wakeup_mode=${state.settings.durable.wakeupMode}`
          + (durableStartup.fileMigration ? ` migration=${JSON.stringify(durableStartup.fileMigration)}` : "")
        );
      } else if (durableStartup.reason) {
        console.warn(`[runtime] durable_execution_not_started ${durableStartup.reason}`);
      }
    }
    // Startup reconciliation for expired trash: retries recorded cleanup
    // intents from an interrupted purge, then sweeps trash past the recovery
    // deadline — downtime never leaves expired sessions behind.
    try {
      const trashRecovered = state.sessionTrashCleanup.reconcilePending();
      if (trashRecovered.length > 0) {
        const purged = trashRecovered.filter((item) => item.status === "succeeded").length;
        console.log(`[runtime] session_trash_reconciled total=${trashRecovered.length} purged=${purged}`);
      }
    } catch (error) {
      console.error("[runtime] session_trash_reconcile_failed", error);
    }

    state.settings = sanitizeSettings({}, state.settings);
    currentSettings.value = state.settings;

    // Mini Apps belong to base runtime initialization, not to the live-services
    // branch: they are neither a network service nor a long-lived connection,
    // and tests need a fully usable host (catalog, tools, HTTP) without starting
    // channels or the scheduler.
    configureMiniAppSettings({
      getSettings: () => currentSettings.value,
      updateSettings: applySettingsPatch,
      usageTracker
    });
    // Bootstrap has to run *before* discovery, or the shipped Todo app would
    // only appear on the second start.
    try {
      const bootstrapped = ensureBuiltinMiniApps({
        codeRoot: storagePaths.miniAppCodeDir,
        getEnablement: () => currentSettings.value.plugins?.miniApps?.entries ?? {}
      });
      if (bootstrapped.installed.length > 0) {
        console.log(`${runtimeLabel("runtime")} miniapp_bootstrap installed=[${formatList(bootstrapped.installed)}]`);
      }
    } catch (error) {
      console.error("[runtime] Failed to bootstrap built-in Mini Apps:", error);
    }
    getMiniAppHost().refresh();

    // Built-in Skills are materialised for the same reason built-in Mini Apps
    // are: the Skill loader only reads the owner's workspace, so a Skill that
    // ships with Molibot is invisible until it exists on disk there.
    try {
      const bootstrappedSkills = ensureBuiltinSkills({ skillsRoot: storagePaths.globalSkillsDir });
      if (bootstrappedSkills.installed.length > 0) {
        console.log(`${runtimeLabel("runtime")} skill_bootstrap installed=[${formatList(bootstrappedSkills.installed)}]`);
      }
      for (const upgrade of bootstrappedSkills.upgraded) {
        // A backup means the owner's copy had diverged and was moved aside, not
        // deleted. That path is the only way back to their edits, so it must be
        // in the log rather than only in the return value.
        console.log(
          `${runtimeLabel("runtime")} skill_upgraded id=${upgrade.id} ${upgrade.from} -> ${upgrade.to}`
          + (upgrade.backupDir ? ` previous_copy_kept_at=${upgrade.backupDir}` : "")
        );
      }
    } catch (error) {
      console.error("[runtime] Failed to bootstrap built-in Skills:", error);
    }

    logMemoryStartup(state);
    logSandboxEnvStartup(state);
    // Skip every long-lived/networked subsystem when live services are disabled
    // (node:test runs, or an explicit MOLIBOT_DISABLE_LIVE_CHANNELS opt-out).
    // Tests still get a fully usable runtime (settings/sessions/memory) but no
    // channel websockets, scheduler, or keep-alive interval — so the process
    // can exit cleanly instead of hanging on a retrying Feishu/Telegram client.
    if (!liveServicesDisabled()) {
      // One-time derived-index build for external Session lists. The ordinary
      // list query reads only the metadata sidecar, so Sessions created before
      // that sidecar existed must be indexed once, outside any list request.
      // Stagger non-critical startup scans so the first user requests after boot
      // (home load / opening a session) do not queue behind synchronous full-tree
      // metadata or memory sync work.
      setTimeout(() => {
        try {
          const backfilled = rebuildExternalSessionMetadata(config.dataDir);
          if (backfilled.rebuilt > 0) {
            console.log(
              `${runtimeLabel("runtime")} session_metadata_backfill scanned=${color(String(backfilled.scanned), ANSI_CYAN)} rebuilt=${color(String(backfilled.rebuilt), ANSI_GREEN)}`
            );
          }
        } catch (error) {
          console.error(`${runtimeLabel("runtime")} session_metadata_backfill_failed`, error);
        }
      }, 3_000).unref();
      setTimeout(() => {
        try {
          const ownership = reportAgentOwnershipDivergences(config.dataDir);
          if (ownership.diverged > 0) {
            console.warn(`${runtimeLabel("runtime")} session_agent_ownership_divergence ${JSON.stringify(ownership)}`);
          }
        } catch (error) {
          console.error(`${runtimeLabel("runtime")} session_agent_ownership_reconcile_failed`, error);
        }
      }, 6_000).unref();
      void reconcileMcpServers(effectiveMcpServers(state.settings), {
        workspaceDir: config.webWorkspaceDir,
        connectEnabled: true
      }).catch((error) => {
        console.error(`${runtimeLabel("runtime")} mcp_startup_reconcile_failed`, error);
      });
      setTimeout(() => {
        void state.memory.syncExternalMemories()
          .then((result) => {
            console.log(
              `${memoryLabel("memory")} startup_sync scanned_files=${color(String(result.scannedFiles), ANSI_CYAN)} imported=${color(String(result.importedCount), result.importedCount > 0 ? ANSI_GREEN : ANSI_YELLOW)}`
            );
          })
          .catch((error) => {
            console.error(`${memoryLabel("memory")} ${color("startup_sync_failed", `${ANSI_BOLD}${ANSI_RED}`)}`, error);
          });
      }, 8_000).unref();
      state.memorySyncTimer = setInterval(() => {
        void state.memory.syncExternalMemories()
          .then((result) => {
            if (result.scannedFiles > 0 || result.importedCount > 0) {
              console.log(
                `${memoryLabel("memory")} periodic_sync scanned_files=${color(String(result.scannedFiles), ANSI_CYAN)} imported=${color(String(result.importedCount), result.importedCount > 0 ? ANSI_GREEN : ANSI_YELLOW)}`
              );
            }
          })
          .catch((error) => {
            console.error(`${memoryLabel("memory")} ${color("periodic_sync_failed", `${ANSI_BOLD}${ANSI_RED}`)}`, error);
          });
        void (async () => {
          try {
            await state.memoryExtraction.runSweep();
          } catch (error) {
            console.error(`${memoryLabel("memory")} extraction_sweep_failed`, error);
          }
          for (const group of state.channelManagers.values()) {
            for (const manager of group.values()) {
              try {
                await manager.runIdleCompactionSweep?.();
              } catch (error) {
                console.error("[channels] idle_compaction_sweep_failed", error);
              }
            }
          }
        })();
      }, 60_000);
      // Startup catch-up: a Session that went idle before a restart is picked
      // up once, without waiting for the first interval tick.
      void state.memoryExtraction.runSweep()
        .catch((error) => {
          console.error(`${memoryLabel("memory")} extraction_sweep_failed`, error);
        });
      // Resolve the embedding model once, then re-embed rows written before
      // the model existed (or before a model switch).
      void embeddingResolver.ensure()
        .then((resolution) => {
          if (!resolution) return;
          console.log(
            `${memoryLabel("memory")} embedding_ready provider=${color(resolution.providerName, ANSI_CYAN)} model=${color(resolution.model, ANSI_CYAN)}`
          );
          return backfillMemoryEmbeddings("startup");
        })
        .catch((error) => {
          console.error(`${memoryLabel("memory")} embedding_startup_failed`, error);
        });
      applyChannelPlugins(state, applySettingsPatch);
      state.taskScheduler.start(state.channelManagers, state.settings);
      backgroundJobs.start({ installExitHook: true });
    }

    // Third-party pi extensions load off the critical path: a slow or broken
    // extension must not delay startup. Deliberately outside the
    // liveServicesDisabled branch — extensions are not a network service, and a
    // turn that starts before this finishes would otherwise silently run
    // without their tools (the runner awaits the same promise as a backstop).
    void getPiExtensionHost().load()
      .then(() => getPiExtensionHost().applyFlagValues(currentSettings.value))
      .catch(() => undefined);

    globalThis.__molibotRuntime = state;
    configureConversationProjectionRuntime(() => state);
    // Resolve a parked recovery review: approving continues the exact original
    // execution (with the uncertain calls settled as interrupted); rejecting
    // abandons it. Expiry behaves like rejection.
    onApprovalResolved((approvalId, status) => {
      if (!approvalId.startsWith("recovery-review:")) return;
      const runId = approvalId.slice("recovery-review:".length);
      void (async () => {
        const reader = new PiRecoveryStore(config.dataDir);
        let owner: PiRecoveryRecord | undefined;
        try { owner = reader.read(runId); } finally { reader.close(); }
        if (!owner) return;
        if (status !== "approved") {
          getTurnOrchestrator().updateRunStatus(runId, "aborted", "Recovery review was rejected.");
          if (owner.runtimeIdentity?.roomId) {
            const { getRoomService } = await import("$lib/server/rooms/runtime.js");
            getRoomService().failNativeRecovery(owner.runtimeIdentity.roomId, owner.runtimeIdentity.executionId, "Recovery review was rejected.");
          }
          const cleanup = new PiRecoveryStore(config.dataDir);
          try { cleanup.remove(runId); } finally { cleanup.close(); }
          return;
        }
        getTurnOrchestrator().updateRunStatus(runId, "running");
        const writer = new PiRecoveryStore(config.dataDir);
        let approved: PiRecoveryRecord | undefined;
        try {
          const current = writer.read(runId);
          if (current) {
            approved = { ...current, context: { ...current.context, approvedRecoveryCallIds: current.uncertainCallIds ?? [] } };
            writer.save(approved);
          }
        } finally { writer.close(); }
        if (approved) await resumePiRecoveryOwner(approved, state);
      })().catch(error => console.error("[runtime] Recovery review resolution failed:", error));
    });
    if (!liveServicesDisabled()) setTimeout(() => {
      void (async () => {
        const inspected = await inspectPiRecovery(config.dataDir, id => getTurnOrchestrator().getRunStatus(id));
        for (const inspection of inspected) {
          const owner = inspection.record;
          if (getTurnOrchestrator().getRunStatus(owner.runId) !== "running") continue;
          if (inspection.disposition !== "resume") {
            await failPiRecoveryReview(inspection, state.channelManagers);
            continue;
          }
          await resumePiRecoveryOwner(owner, state);
        }
      })().catch(error => console.error("[runtime] Native recovery inspection failed:", error));
    }, 0);

    sessions.setMessageProjector((conversationId) => loadStoredConversationMessages(conversationId));
  }

  return globalThis.__molibotRuntime;
}
