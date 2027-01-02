import { resolve } from "node:path";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { config } from "$lib/server/app/env.js";
import { getRuntime } from "$lib/server/app/runtime.js";
import { SqliteTraceStore } from "$lib/server/agent/hooks/traceStore.js";
import { getEventExecutionLeaseStore } from "$lib/server/agent/eventsLeaseStore.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { listDesktopSessionRuns, resolveDesktopSessionFilePath } from "$lib/server/app/desktopConversations.js";
import { encodeExternalSessionId, listExternalSessionsFromContexts } from "$lib/server/app/externalSessionsFromContexts.js";
import { findAgentSession } from "$lib/server/sessions/agentStorage.js";
import { PlanService } from "$lib/server/agent/plans/service.js";
import { DurableExecutionCoordinator } from "$lib/server/agent/durable/coordinator.js";
import {
  readDesktopHandover,
  type CrossChannelSessionRef,
  type CrossChannelSessionResolved,
  type HandoverTaskInput
} from "$lib/server/app/desktopHandover.js";
import type { DesktopHandoverResponse } from "$lib/shared/desktop.js";
import type { Channel } from "$lib/shared/types/message.js";
import { reflectionLocalDate } from "$lib/server/memory/reflection.js";
import { readDesktopHomeMemoryReview } from "$lib/server/app/desktopMemory.js";
import { reconcileCrossChannelNotification, reconcileMemoryReviewNotification, reconcilePendingNotifications, reconcilePlanCompletions } from "$lib/server/app/homeNotificationWriters.js";
import { reconcileRuntimeAttentionDigest } from "$lib/server/app/taskAttentionRuntime.js";
import { getRecentAttentionSignals } from "$lib/server/plugins/attentionSources/service.js";
import { GET as listTasks } from "../../settings/tasks/+server.js";

/**
 * PA-HD1–13: one read endpoint for the whole Default Agent home. Every count,
 * entry, source and ordering decision comes from the read model, so the page and
 * its tests share one definition.
 *
 * The read carries write side effects: each GET reconciles the live handover
 * state into the notification center (idempotent upserts/resolutions), which is
 * what keeps the rows exact without a separate sweep.
 */
export const GET: RequestHandler = async () => {
  const runtime = getRuntime();
  const traceStore = new SqliteTraceStore();
  try {
    const taskResponse = await listTasks(undefined as never);
    const taskPayload = await taskResponse.json() as { items?: HandoverTaskInput[] };
    // One lookup per Session id per request: the resolver walks storage indexes.
    const sessionExistence = new Map<string, boolean>();
    const sessionExists = (sessionId: string): boolean => {
      if (!sessionId) return false;
      const cached = sessionExistence.get(sessionId);
      if (cached !== undefined) return cached;
      const exists = Boolean(resolveDesktopSessionFilePath(sessionId));
      sessionExistence.set(sessionId, exists);
      return exists;
    };
    const dataRoot = resolve(config.dataDir);
    const externalSessionCache = new Map<string, CrossChannelSessionResolved | null>();
    const resolveExternalSession = (ref: CrossChannelSessionRef): CrossChannelSessionResolved | null => {
      const cacheKey = `${ref.channel}|${ref.botId ?? ""}|${ref.chatId}|${ref.sessionId}`;
      if (externalSessionCache.has(cacheKey)) return externalSessionCache.get(cacheKey) ?? null;
      const result = lookupExternalSession(dataRoot, ref);
      externalSessionCache.set(cacheKey, result);
      return result;
    };
    const plans = new PlanService();
    const handover = readDesktopHandover({
      settings: runtime.getSettings(),
      sessions: runtime.sessions,
      traceStore,
      leaseStore: getEventExecutionLeaseStore(),
      hostBashStore: runtime.hostBashStore,
      brokerPending: () => getApprovalBroker().listPendingRequests(),
      sessionRuns: () => listDesktopSessionRuns().runs,
      sessionSummary: (sessionId) => sessionSummary(runtime, sessionId),
      resolveExternalSession,
      sessionResolves: (sessionId) => sessionExists(sessionId),
      onOrphanedApproval: (requestId) => { runtime.hostBashStore.expirePending(requestId); },
      plans,
      coordinator: new DurableExecutionCoordinator(),
      tasks: taskPayload.items ?? [],
      memoryReview: () => readDesktopHomeMemoryReview(runtime.getSettings(), runtime.memory)
    });
    try {
      reconcileMemoryReviewNotification(runtime.homeNotifications, handover.memoryReview, reflectionLocalDate(new Date(), runtime.getSettings().timezone));
    } catch {
      // A notification write must never break the handover read.
    }
    reconcileActionNotifications(runtime, handover, plans);
    const payload: DesktopHandoverResponse = { ok: true, handover };
    return json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  } finally {
    traceStore.close();
  }
};

const SUMMARY_PREVIEW_LIMIT = 160;

/**
 * Mirror the live handover state into the notification center: pending items,
 * the cross-channel aggregate and fresh plan completions. Every reconcile is
 * idempotent, so running it on each read is what keeps the rows exact.
 */
function reconcileActionNotifications(
  runtime: ReturnType<typeof getRuntime>,
  handover: Awaited<ReturnType<typeof readDesktopHandover>>,
  plans: PlanService
): void {
  try {
    reconcileRuntimeAttentionDigest(runtime, getRecentAttentionSignals());
    reconcilePendingNotifications(runtime.homeNotifications, handover.pending);
    reconcileCrossChannelNotification(runtime.homeNotifications, handover.crossChannel);
    reconcilePlanCompletions(
      runtime.homeNotifications,
      plans
        // includeArchived: the store excludes completed plans unless the filter opts in.
        .list({ ownerId: "owner", statuses: ["completed"], includeArchived: true })
        .map((plan) => ({ planId: plan.planId, title: plan.title, updatedAt: plan.updatedAt, progress: plan.progress }))
    );
  } catch {
    // A notification write must never break the handover read.
  }
}

function lookupExternalSession(dataRoot: string, ref: CrossChannelSessionRef): CrossChannelSessionResolved | null {
  try {
    let opaqueId = "";
    if (ref.botId && ref.chatId) {
      opaqueId = encodeExternalSessionId({
        channel: ref.channel as Channel,
        botId: ref.botId,
        chatId: ref.chatId,
        sessionId: ref.sessionId
      });
    } else {
      const located = findAgentSession(dataRoot, ref.sessionId, {
        channel: ref.channel as Channel,
        ...(ref.botId ? { botId: ref.botId } : {}),
        ...(ref.chatId ? { chatId: ref.chatId } : {})
      });
      if (!located?.source) return null;
      opaqueId = encodeExternalSessionId({
        channel: located.source.channel as Channel,
        botId: located.source.botId,
        chatId: located.source.chatId,
        sessionId: ref.sessionId
      });
    }
    const entry = listExternalSessionsFromContexts(dataRoot, undefined, new Set([opaqueId]))[0];
    if (!entry) return null;
    const title = entry.conversation.title?.trim() ?? "";
    const preview = entry.preview?.replace(/[#*_`>]/g, " ").replace(/\s+/g, " ").trim().slice(0, SUMMARY_PREVIEW_LIMIT) ?? "";
    return {
      sessionId: entry.conversation.id,
      ...(title && title !== "New Session" ? { title } : {}),
      ...(preview ? { preview } : {})
    };
  } catch {
    return null;
  }
}

/**
 * A waiting run or a finished task is only useful with the words that were
 * actually exchanged. Titles here are the owner's, never model prose beyond the
 * message already stored in the Session.
 */
function sessionSummary(runtime: ReturnType<typeof getRuntime>, sessionId: string): { title?: string; preview?: string } {
  if (!sessionId) return {};
  const messages = runtime.sessions.listMessages(sessionId, 6);
  const lastContent = [...messages].reverse()
    .map((message) => (typeof message.content === "string" ? message.content : ""))
    .find((content) => content.trim());
  const preview = lastContent
    ? lastContent.replace(/[#*_`>]/g, " ").replace(/\s+/g, " ").trim().slice(0, SUMMARY_PREVIEW_LIMIT)
    : "";
  const owner = runtime.sessions.getWebConversationOwner(sessionId);
  const title = owner ? runtime.sessions.getConversationById(sessionId, "web", owner)?.title ?? "" : "";
  return {
    ...(title && title !== "New Session" ? { title } : {}),
    ...(preview ? { preview } : {})
  };
}

