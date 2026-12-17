import { SqliteTraceStore, type TraceFactRecord } from "$lib/server/agent/hooks/traceStore.js";
import { decodeExternalSessionId } from "$lib/server/app/externalSessionsFromContexts.js";
import type {
  DesktopSubagentTaskItem,
  DesktopSubagentTaskStatus,
  DesktopSubagentTasksResponse
} from "$lib/shared/desktop.js";
import {
  createDesktopBackgroundJobSessionResolver,
  isDesktopSessionTrashed,
  type BackgroundJobSessionResolver
} from "./desktopBackgroundJobs.js";

const DEFAULT_LOOKBACK_MS = 7 * 24 * 60 * 60_000;

function payloadString(payload: Record<string, unknown> | undefined, key: string): string | null {
  if (!payload) return null;
  const value = payload[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function mapStatus(status: TraceFactRecord["status"]): DesktopSubagentTaskStatus {
  if (status === "started" || status === "waiting") return "working";
  if (status === "success") return "completed";
  if (status === "aborted") return "aborted";
  return "error";
}

function tryDecodeExternal(sessionId: string): { sessionId: string } | null {
  try {
    return decodeExternalSessionId(sessionId);
  } catch {
    return null;
  }
}

export interface DesktopSubagentTasksFilter {
  sessionId?: string;
  agentId?: string;
  projectId?: string;
  roomId?: string;
  limit?: number;
}

export function projectDesktopSubagentTasks(
  facts: readonly TraceFactRecord[],
  input: DesktopSubagentTasksFilter = {},
  resolveSession: BackgroundJobSessionResolver = createDesktopBackgroundJobSessionResolver(),
  isSessionTrashed?: (sessionId: string) => boolean
): DesktopSubagentTaskItem[] {
  const sessionId = String(input.sessionId ?? "").trim();
  const agentId = String(input.agentId ?? "").trim();
  const projectId = String(input.projectId ?? "").trim();
  const roomId = String(input.roomId ?? "").trim();
  const limit = Math.max(1, Math.min(200, Math.floor(input.limit ?? 50)));

  const deduped = new Map<string, TraceFactRecord>();
  for (const fact of facts) {
    if (fact.factType !== "subagent_task") continue;
    const key = `${fact.runId}:${fact.factId || fact.id}`;
    const existing = deduped.get(key);
    if (!existing || Date.parse(fact.updatedAt) >= Date.parse(existing.updatedAt)) {
      deduped.set(key, fact);
    }
  }

  const items: DesktopSubagentTaskItem[] = [];
  for (const fact of deduped.values()) {
    const rawSessionId = String(fact.sessionId ?? "").trim();
    const payloadAgentId = payloadString(fact.payload, "agentId");
    const payloadProjectId = payloadString(fact.payload, "projectId");
    const session = resolveSession({
      sessionId: rawSessionId,
      channel: fact.channel || "web",
      agentId: payloadAgentId,
      projectId: payloadProjectId,
      storeBotId: fact.botId,
      messageChatId: fact.chatId
    });
    const canonicalSessionId = session.sessionId || rawSessionId;
    if (
      isSessionTrashed
      && (isSessionTrashed(canonicalSessionId)
        || (rawSessionId && rawSessionId !== canonicalSessionId && isSessionTrashed(rawSessionId)))
    ) {
      continue;
    }
    const resolvedAgentId = session.agentId ?? payloadAgentId ?? null;
    const resolvedProjectId = session.projectId ?? payloadProjectId ?? null;
    const resolvedRoomId = session.roomId ?? null;
    if (sessionId && canonicalSessionId !== sessionId) continue;
    if (agentId && resolvedAgentId !== agentId) continue;
    if (projectId && resolvedProjectId !== projectId) continue;
    if (roomId && resolvedRoomId !== roomId) continue;

    const status = mapStatus(fact.status);
    const startedAt = fact.startedAt ?? fact.createdAt;
    const finishedAt = status === "working" ? null : (fact.finishedAt ?? fact.updatedAt ?? null);
    const durationMs = typeof fact.durationMs === "number" && Number.isFinite(fact.durationMs)
      ? Math.max(0, Math.round(fact.durationMs))
      : 0;
    const name = String(fact.name || payloadString(fact.payload, "agent") || "subagent").trim();
    items.push({
      id: `${fact.runId}:${fact.factId || fact.id}`,
      runId: fact.runId,
      factId: fact.factId || fact.id,
      name,
      status,
      sessionId: canonicalSessionId,
      sessionTitle: session.title || canonicalSessionId,
      projectId: resolvedProjectId,
      roomId: resolvedRoomId,
      agentId: resolvedAgentId,
      channel: fact.channel || "web",
      startedAt,
      finishedAt,
      durationMs,
      model: fact.model || payloadString(fact.payload, "model"),
      taskPreview: payloadString(fact.payload, "taskPreview") ?? payloadString(fact.payload, "task"),
      resultPreview: fact.resultPreview || payloadString(fact.payload, "resultPreview") || payloadString(fact.payload, "outputPreview"),
      errorPreview: fact.errorPreview || payloadString(fact.payload, "errorMessage")
    });
  }

  items.sort((left, right) => {
    const leftActive = left.status === "working" ? 0 : 1;
    const rightActive = right.status === "working" ? 0 : 1;
    if (leftActive !== rightActive) return leftActive - rightActive;
    return Date.parse(right.startedAt) - Date.parse(left.startedAt);
  });

  return items.slice(0, limit);
}

export function listDesktopSubagentTasks(
  input: DesktopSubagentTasksFilter = {},
  resolveSession: BackgroundJobSessionResolver = createDesktopBackgroundJobSessionResolver()
): DesktopSubagentTasksResponse {
  const store = new SqliteTraceStore();
  try {
    const sessionId = String(input.sessionId ?? "").trim();
    let facts: TraceFactRecord[];
    if (sessionId) {
      const candidates = new Set<string>([sessionId]);
      const decoded = tryDecodeExternal(sessionId);
      if (decoded?.sessionId) candidates.add(decoded.sessionId);
      facts = [...candidates].flatMap((id) => store.listFactsBySessionId(id));
    } else {
      const sinceIso = new Date(Date.now() - DEFAULT_LOOKBACK_MS).toISOString();
      facts = store.listFactsByTypeSince("subagent_task", sinceIso, 500);
    }
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      items: projectDesktopSubagentTasks(facts, input, resolveSession, isDesktopSessionTrashed)
    };
  } finally {
    store.close();
  }
}
