import { createHash } from "node:crypto";
import { snapshotAllRuntimeRuns } from "$lib/server/agent/core/runnerPool.js";
import { getRoomStore } from "$lib/server/rooms/runtime.js";
import { PlanService } from "$lib/server/agent/plans/service.js";
import { DurableExecutionCoordinator } from "$lib/server/agent/durable/coordinator.js";
import { projectDurableConversationPlan } from "$lib/server/agent/durable/planProjection.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import {
  projectConversationMessages,
  type ConversationProjection,
  type ProjectedConversationMessage
} from "$lib/server/app/conversationProjection.js";
import { getRuntimeContextForConversation, resolveRunnerChatId, resolveWebConversationIdentity } from "$lib/server/web/runtimeContext.js";
import { getMemoryTraceStore } from "$lib/server/memory/traceStore.js";
import { getDurableExecutionStore } from "$lib/server/agent/durable/store.js";
import { currentLiveConversationMessages, liveResponseMessage } from "$lib/server/agent/durable/conversation.js";

interface ProjectionRuntime {
  sessions: SessionStore;
}

/**
 * Entries-file byte ceiling for transcript reads (see
 * `listSessionMessageEntries`). 16 MB of newest entries is far beyond any
 * rendered transcript while keeping the synchronous parse in the tens-of-ms.
 */
const PROJECTION_TAIL_BYTES_CAP = 16 * 1024 * 1024;

let runtimeProvider: (() => ProjectionRuntime) | undefined;

export function configureConversationProjectionRuntime(provider: () => ProjectionRuntime): void {
  runtimeProvider = provider;
}

function projectionRuntime(): ProjectionRuntime {
  if (!runtimeProvider) throw new Error("Conversation projection runtime is not configured");
  return runtimeProvider();
}

function projectionContext(input: { profileId: string; userId?: string; conversationId: string }) {
  const identity = resolveWebConversationIdentity(input);
  const runtime = projectionRuntime();
  const { store, pool } = getRuntimeContextForConversation(identity.profileId, input.conversationId);
  return {
    runtime,
    store,
    pool,
    chatId: resolveRunnerChatId(input.conversationId, identity.externalUserId),
    profileId: identity.profileId
  };
}

function activeConversationRun(chatId: string, sessionId: string): string | undefined {
  return snapshotAllRuntimeRuns().find(run => run.chatId === chatId && run.sessionId === sessionId)?.runId;
}

/** An unchanged transcript can be polled without parsing the entries or reloading usage. */
export function projectConversationRevision(conversationId: string, updatedAt: string): string {
  const { store, chatId } = projectionContext({ profileId: "default", conversationId });
  const entriesRevision = store.getSessionEntriesRevision(chatId, conversationId);
  return createHash("sha256")
    .update(JSON.stringify([updatedAt, entriesRevision, activeConversationRun(chatId, conversationId)]))
    .digest("base64url");
}

export function loadConversationProjection(input: {
  profileId: string;
  userId?: string;
  conversationId: string;
}): ConversationProjection {
  const { runtime, store, pool, chatId } = projectionContext(input);
  const metadata = runtime.sessions.listMessageMetadata(input.conversationId);
  const result = projectConversationMessages({
    conversationId: input.conversationId,
    // Display read: bound the synchronous parse of a long session's entries
    // file so one huge transcript cannot pin the event loop for seconds
    // ("click a session, the whole app freezes"). Fork/compaction paths keep
    // reading the full history.
    entries: store.listSessionMessageEntries(chatId, input.conversationId, {
      tailBytesCap: PROJECTION_TAIL_BYTES_CAP
    }),
    metadata,
    activeRunId: activeConversationRun(chatId, input.conversationId),
    runSummaries: store.listRunSummaries(chatId, 100, input.conversationId)
  });
  runtime.sessions.markMessagesContextBacked(input.conversationId, result.migratedMetadataIds);
  runtime.sessions.recordMessageSourceEntries(input.conversationId, result.resolvedSourceEntries);
  try {
    const sourceEntryIds = result.messages
      .filter((message) => message.role === "assistant")
      .map((message) => result.sourceEntryByMessageId.get(message.id))
      .filter((value): value is string => Boolean(value));
    const traceMeta = getMemoryTraceStore().getMetaBySourceEntryIds(sourceEntryIds);
    for (const message of result.messages) {
      const sourceEntryId = result.sourceEntryByMessageId.get(message.id);
      if (sourceEntryId && traceMeta[sourceEntryId]) message.memoryTrace = traceMeta[sourceEntryId];
    }
  } catch {
    // Memory observability must never prevent conversation history from loading.
  }
  const hasRunningMessage = result.messages.some((message) => message.stopReason === "running");
  const metadataById = hasRunningMessage
    ? new Map(metadata.map(message => [message.id, message]))
    : new Map<string, (typeof metadata)[number]>();
  const liveById = hasRunningMessage
    ? new Map(currentLiveConversationMessages(input.conversationId).map(message => [message.id, message]))
    : new Map<string, ReturnType<typeof currentLiveConversationMessages>[number]>();
  for (const message of result.messages) {
    if (message.stopReason === "running") {
      const live = liveById.get(message.id);
      const metadata = metadataById.get(message.id);
      const checkpoint = live ?? (metadata?.liveResponse ? liveResponseMessage(metadata) : undefined);
      if (checkpoint) Object.assign(message, checkpoint);
    }
    if (message.stopReason === "running") {
      const marker = message.activities?.find(activity => activity.key.startsWith("durable-response:"));
      const execution = marker && getDurableExecutionStore().getById(marker.key.slice("durable-response:".length));
      if (marker && execution?.sourceUiSessionId === input.conversationId && !["running", "queued", "verifying"].includes(execution.status)) {
        const failed = ["failed", "recovery_required", "partial"].includes(execution.status);
        message.stopReason = failed ? "error" : execution.status === "cancelled" ? "aborted" : execution.status;
        message.errorMessage = failed ? execution.lastError : undefined;
        message.activities = message.activities?.map(activity => activity.state === "running" ? { ...activity, state: failed ? "error" : "info", summary: execution.waitingReason ?? execution.lastError } : activity);
        message.steps = message.activities?.map(activity => ({ id: `${message.id}-${activity.key}`, kind: "activity", activity }));
      }
    }
    if (!message.plan) continue;
    if (message.plan.durableExecutionId) {
      try {
        const detail = new PlanService().read("owner", message.plan.durableExecutionId);
        if (detail.execution.sourceUiSessionId === input.conversationId || detail.binding?.sessionId === input.conversationId) message.plan = { ...projectDurableConversationPlan(message.plan, detail), title: detail.meta.title, summary: detail.meta.summary };
      } catch {
        message.plan = { ...message.plan, status: "blocked" };
      }
    } else if (message.plan.status === "executing" && !pool.snapshotRunning().some((run) => run.chatId === chatId && run.sessionId === input.conversationId)) {
      message.plan = runtime.sessions.updateConversationPlan(input.conversationId, message.plan.id, (plan) => ({ ...plan, status: "paused", updatedAt: new Date().toISOString() })) ?? message.plan;
    }
    message.steps = message.steps?.map((step) => step.kind === "plan" && step.plan.id === message.plan?.id ? { ...step, plan: message.plan } : step);
  }
  return result;
}

export function loadConversationMessages(input: {
  profileId: string;
  userId?: string;
  conversationId: string;
}): ProjectedConversationMessage[] {
  return loadConversationProjection(input).messages;
}

export function loadStoredConversationMessages(conversationId: string): ProjectedConversationMessage[] {
  if (getRoomStore().get(conversationId)) return getRoomStore().messages(conversationId).map(m => ({ ...m, conversationId }));
  const sessions = projectionRuntime().sessions;
  const projectId = sessions.getConversationProjectId(conversationId);
  if (projectId) {
    return loadConversationMessages({ profileId: "default", conversationId });
  }
  const identity = resolveWebConversationIdentity({ profileId: "default", conversationId });
  return loadConversationMessages({
    profileId: identity.profileId,
    userId: identity.userId,
    conversationId
  });
}

/** Truncates both the Agent entry log and its UI metadata projection. */
export function truncateConversationProjection(input: {
  profileId: string;
  userId?: string;
  conversationId: string;
  fromMessageId: string;
}): number {
  if (getRoomStore().get(input.conversationId)) throw new Error("Room history cannot be edited or resent");
  const context = projectionContext(input);
  const projection = loadConversationProjection(input);
  const index = projection.messages.findIndex((message) => message.id === input.fromMessageId);
  if (index < 0) {
    const error = new Error(`Message not found (session has ${projection.messages.length} message${projection.messages.length === 1 ? "" : "s"})`);
    (error as Error & { code?: string }).code = "MESSAGE_NOT_FOUND";
    throw error;
  }
  const sourceEntryId = projection.messages
    .slice(index)
    .map((message) => projection.sourceEntryByMessageId.get(message.id))
    .find(Boolean);
  if (sourceEntryId) {
    context.store.truncateSessionFromEntry(context.chatId, input.conversationId, sourceEntryId);
  }
  return context.runtime.sessions.truncateMessagesFrom(input.conversationId, input.fromMessageId);
}
