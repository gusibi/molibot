import { getEventExecutionLeaseStore } from "$lib/server/agent/eventsLeaseStore.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import type { AttentionItem } from "./attentionPolicy.js";
import type { HomeNotificationStore } from "./homeNotifications.js";
import { reconcileDailyAttentionDigest, type DailyAttentionDigestResult } from "./taskAttention.js";

export interface AttentionRuntimeLike {
  getSettings(): RuntimeSettings;
  homeNotifications: HomeNotificationStore;
  sessions: SessionStore;
}

const RESULT_READ_LIMIT = 12;
const RESULT_SCAN_CHARS = 4_000;

function readLastAssistantAnswer(sessions: SessionStore, sessionId: string): string | undefined {
  if (!sessionId) return undefined;
  try {
    const messages = sessions.listMessages(sessionId, RESULT_READ_LIMIT);
    for (const message of [...messages].reverse()) {
      if (message.role !== "assistant" || typeof message.content !== "string") continue;
      const text = message.content.trim();
      if (text) return text.slice(0, RESULT_SCAN_CHARS);
    }
  } catch {
    // A missing or unreadable transcript must not break notification reconciliation.
  }
  return undefined;
}

/** Shared entry point for task-terminal callbacks, external source polls and handover reads. */
export function reconcileRuntimeAttentionDigest(
  runtime: AttentionRuntimeLike,
  extraItems: readonly AttentionItem[] = []
): DailyAttentionDigestResult {
  const leaseStore = getEventExecutionLeaseStore();
  return reconcileDailyAttentionDigest({
    homeNotifications: runtime.homeNotifications,
    getSettings: () => runtime.getSettings(),
    listFinishedSince: (since, limit) => leaseStore.listFinishedSince(since, limit),
    readResultText: (_executionId, sessionId) => readLastAssistantAnswer(runtime.sessions, sessionId),
    extraItems
  });
}
