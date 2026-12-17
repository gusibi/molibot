import { resolve } from "node:path";
import type { BackgroundJobPublicInfo } from "$lib/server/agent/backgroundJobs/types.js";
import { config } from "$lib/server/app/env.js";
import {
  decodeExternalSessionId,
  encodeExternalSessionId,
  listExternalSessionMetaFromContexts
} from "$lib/server/app/externalSessionsFromContexts.js";
import type { ExternalSessionEntry } from "$lib/server/app/desktopExternalSessions.js";
import { getRuntime } from "$lib/server/app/runtime.js";
import { getRoomStore } from "$lib/server/rooms/runtime.js";
import { getSessionLifecycleStore } from "$lib/server/sessions/sessionLifecycleStore.js";
import type { AgentRoom } from "$lib/shared/rooms.js";
import type { Channel, Conversation } from "$lib/shared/types/message.js";
import type {
  DesktopBackgroundJobItem,
  DesktopBackgroundJobsResponse
} from "$lib/shared/desktop.js";
import type { HomeNotificationStore } from "./homeNotifications.js";
import { recordSessionCompletedHomeNotification } from "./homeNotificationWriters.js";

/**
 * Desktop projection for server-side background jobs. The persisted job's
 * session id is the runtime session id; external channels use a raw context
 * id, while Desktop navigation expects the opaque conversation id. Resolution
 * maps each job to the canonical Desktop session identity and a readable title
 * without exposing internal routing fields to the model-facing tool surface.
 */

interface BackgroundJobSessionsReader {
  getWebConversationOwner(conversationId: string): string | null;
  getConversationById(conversationId: string, channel: "web", externalUserId: string): Conversation | null;
  getConversationProjectId(conversationId: string): string | null;
  getProjectConversation(projectId: string, conversationId: string): Conversation | null;
}

export interface BackgroundJobSessionResolution {
  sessionId: string;
  title: string;
  projectId: string | null;
  roomId: string | null;
  agentId: string | null;
}

export interface BackgroundJobSessionSource {
  id?: string;
  sessionId: string;
  channel: string;
  projectId?: string | null;
  agentId?: string | null;
  storeBotId?: string;
  messageChatId?: string;
  deliveryTarget?: { chatId?: string } | null;
}

export type BackgroundJobSessionResolver = (job: BackgroundJobSessionSource) => BackgroundJobSessionResolution;

export interface BackgroundJobSessionResolverDeps {
  sessions?: BackgroundJobSessionsReader;
  getRoom?: (id: string) => AgentRoom | null;
  sessionRoomId?: (sessionId: string) => string | undefined;
  roomSessions?: (roomId: string) => Array<{ id: string; title: string }>;
  listExternalMeta?: () => ExternalSessionEntry[];
  dataRoot?: string;
}

function tryCall<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function createDesktopBackgroundJobSessionResolver(
  deps: BackgroundJobSessionResolverDeps = {}
): BackgroundJobSessionResolver {
  let externalMeta: ExternalSessionEntry[] | null = null;
  const loadExternalMeta = (): ExternalSessionEntry[] => {
    if (externalMeta) return externalMeta;
    externalMeta = tryCall(
      () => deps.listExternalMeta
        ? deps.listExternalMeta()
        : listExternalSessionMetaFromContexts(deps.dataRoot ?? resolve(config.dataDir)),
      []
    );
    return externalMeta;
  };
  const sessions = (): BackgroundJobSessionsReader | null =>
    tryCall(() => deps.sessions ?? getRuntime().sessions, null);
  const getRoom = (id: string): AgentRoom | null =>
    tryCall(() => deps.getRoom ? deps.getRoom(id) : getRoomStore().get(id), null);
  const sessionRoomId = (id: string): string | undefined =>
    tryCall(() => deps.sessionRoomId ? deps.sessionRoomId(id) : getRoomStore().sessionRoomId(id), undefined);
  const roomSessions = (roomId: string): Array<{ id: string; title: string }> =>
    tryCall(
      () => deps.roomSessions ? deps.roomSessions(roomId) : getRoomStore().sessions(roomId),
      []
    );

  const findExternal = (sessionId: string, job: BackgroundJobSessionSource): Conversation | null => {
    const decodedId = tryCall(() => decodeExternalSessionId(sessionId), null);
    const channel = String(job.channel ?? "").trim();
    if (!decodedId && (!channel || channel === "web")) return null;
    const entries = loadExternalMeta();
    for (const entry of entries) {
      if (entry.conversation.id === sessionId) return entry.conversation;
    }
    if (decodedId) {
      for (const entry of entries) {
        const ref = tryCall(() => decodeExternalSessionId(entry.conversation.id), null);
        if (
          ref
          && ref.sessionId === decodedId.sessionId
          && ref.channel === decodedId.channel
          && ref.botId === decodedId.botId
          && ref.chatId === decodedId.chatId
        ) {
          return entry.conversation;
        }
      }
    }
    for (const entry of entries) {
      if (channel && channel !== "web" && entry.channel !== channel) continue;
      const ref = tryCall(() => decodeExternalSessionId(entry.conversation.id), null);
      if (ref && ref.sessionId === sessionId) return entry.conversation;
    }
    return null;
  };

  return (job) => {
    const sessionId = String(job.sessionId ?? "").trim();
    if (!sessionId) {
      return { sessionId: "", title: "", projectId: null, roomId: null, agentId: null };
    }

    const room = getRoom(sessionId);
    if (room) {
      return {
        sessionId,
        title: room.title || sessionId,
        projectId: room.projectId ?? null,
        roomId: room.id,
        agentId: room.primaryAgentId || null
      };
    }
    const roomId = sessionRoomId(sessionId);
    if (roomId) {
      const ownerRoom = getRoom(roomId);
      const roomSession = roomSessions(roomId).find((entry) => entry.id === sessionId);
      if (ownerRoom || roomSession) {
        return {
          sessionId,
          title: roomSession?.title || ownerRoom?.title || sessionId,
          projectId: ownerRoom?.projectId ?? null,
          roomId: roomId,
          agentId: ownerRoom?.primaryAgentId || null
        };
      }
    }

    const reader = sessions();
    if (reader) {
      const projectId = tryCall(() => reader.getConversationProjectId(sessionId), null);
      if (projectId) {
        const conversation = tryCall(() => reader.getProjectConversation(projectId, sessionId), null);
        return {
          sessionId,
          title: conversation?.title || sessionId,
          projectId: conversation?.projectId ?? projectId,
          roomId: null,
          agentId: conversation?.agentId ?? null
        };
      }
      const external = findExternal(sessionId, job);
      if (external) {
        return {
          sessionId: external.id,
          title: external.title || sessionId,
          projectId: external.projectId ?? null,
          roomId: null,
          agentId: external.agentId ?? null
        };
      }
      const owner = tryCall(() => reader.getWebConversationOwner(sessionId), null);
      const conversation = owner
        ? tryCall(() => reader.getConversationById(sessionId, "web", owner), null)
        : null;
      if (conversation) {
        return {
          sessionId,
          title: conversation.title || sessionId,
          projectId: conversation.projectId ?? null,
          roomId: null,
          agentId: conversation.agentId ?? null
        };
      }
    }

    // External channel contexts can exist without a materialized metadata sidecar; rebuild the canonical id from the job's bot/chat identity so notification links still resolve.
    if (job.channel !== "web" && job.storeBotId) {
      const chatId = String(job.messageChatId || job.deliveryTarget?.chatId || "").trim();
      if (chatId) {
        const encoded = tryCall(
          () => encodeExternalSessionId({
            channel: job.channel as Channel,
            botId: job.storeBotId!,
            chatId,
            sessionId
          }),
          null
        );
        if (encoded && decodeExternalSessionId(encoded)) {
          return {
            sessionId: encoded,
            title: sessionId,
            projectId: job.projectId ?? null,
            roomId: null,
            agentId: job.agentId ?? null
          };
        }
      }
    }

    return { sessionId, title: sessionId, projectId: null, roomId: null, agentId: null };
  };
}

export function buildDesktopBackgroundJobItem(
  job: BackgroundJobPublicInfo,
  resolveSession: BackgroundJobSessionResolver
): DesktopBackgroundJobItem {
  const session = resolveSession(job);
  const sessionId = session.sessionId || job.sessionId;
  return {
    id: job.id,
    sessionId,
    sessionTitle: session.title || sessionId,
    projectId: session.projectId ?? job.projectId ?? null,
    roomId: session.roomId ?? null,
    agentId: session.agentId ?? job.agentId ?? null,
    channel: job.channel,
    status: job.status,
    command: job.command,
    cwd: job.cwd,
    executionTarget: job.executionTarget,
    sandboxApplied: job.sandboxApplied,
    pid: job.pid,
    exitCode: job.exitCode,
    signal: job.signal,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error,
    continuationStatus: job.continuationStatus
  };
}

export interface DesktopBackgroundJobsFilter {
  sessionId?: string;
  agentId?: string;
  projectId?: string;
  roomId?: string;
}

export function projectDesktopBackgroundJobs(
  jobs: readonly BackgroundJobPublicInfo[],
  input: DesktopBackgroundJobsFilter = {},
  resolveSession: BackgroundJobSessionResolver = createDesktopBackgroundJobSessionResolver(),
  isSessionTrashed?: (sessionId: string) => boolean
): DesktopBackgroundJobItem[] {
  const sessionId = String(input.sessionId ?? "").trim();
  const agentId = String(input.agentId ?? "").trim();
  const projectId = String(input.projectId ?? "").trim();
  const roomId = String(input.roomId ?? "").trim();
  return jobs
    .map((job) => ({ rawSessionId: job.sessionId, item: buildDesktopBackgroundJobItem(job, resolveSession) }))
    .filter(({ rawSessionId, item }) => {
      if (isSessionTrashed && (isSessionTrashed(item.sessionId) || (rawSessionId && rawSessionId !== item.sessionId && isSessionTrashed(rawSessionId)))) {
        return false;
      }
      if (sessionId && item.sessionId !== sessionId) return false;
      if (agentId && item.agentId !== agentId) return false;
      if (projectId && item.projectId !== projectId) return false;
      if (roomId && item.roomId !== roomId) return false;
      return true;
    })
    .map(({ item }) => item);
}

export function isDesktopSessionTrashed(sessionId: string): boolean {
  const id = String(sessionId ?? "").trim();
  if (!id) return false;
  return tryCall(() => getSessionLifecycleStore().get(id)?.state === "trashed", false);
}

export function listDesktopBackgroundJobs(
  input: DesktopBackgroundJobsFilter & { limit?: number } = {},
  resolveSession: BackgroundJobSessionResolver = createDesktopBackgroundJobSessionResolver()
): DesktopBackgroundJobsResponse {
  const limit = input.limit ?? 100;
  const sessionId = String(input.sessionId ?? "").trim();
  const hasScopeFilter = Boolean(input.agentId?.trim() || input.projectId?.trim() || input.roomId?.trim());
  const service = getRuntime().backgroundJobs;
  let jobs: BackgroundJobPublicInfo[];
  if (sessionId) {
    const candidates = new Set<string>([sessionId]);
    const decoded = tryCall(() => decodeExternalSessionId(sessionId), null);
    if (decoded?.sessionId) candidates.add(decoded.sessionId);
    jobs = service.listJobsForSessions([...candidates], limit);
  } else {
    // When filtering by agent/project/room or excluding trashed sessions, read a wider window before slicing to limit.
    const fetchLimit = hasScopeFilter ? Math.max(limit * 4, 200) : Math.max(limit, 100);
    jobs = service.listAllJobs(fetchLimit);
  }
  const projected = projectDesktopBackgroundJobs(jobs, input, resolveSession, isDesktopSessionTrashed);
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    items: projected.slice(0, Math.max(1, Math.min(1000, Math.floor(limit))))
  };
}

/**
 * Mirrors a delivered background-job continuation answer into the home
 * notification center so the owner sees an unread entry (and bell count)
 * instead of only discovering the reply by returning to the conversation.
 */
export function recordDesktopBackgroundJobNotification(
  store: HomeNotificationStore,
  job: BackgroundJobSessionSource & { id: string; finishedAt?: string | null },
  answer: string,
  resolveSession: BackgroundJobSessionResolver = createDesktopBackgroundJobSessionResolver()
): void {
  const session = resolveSession(job);
  const sessionId = session.sessionId || job.sessionId;
  if (!sessionId) return;
  recordSessionCompletedHomeNotification(store, {
    sessionId,
    title: session.title || sessionId,
    preview: answer,
    ...(session.agentId || job.agentId ? { agentId: session.agentId ?? job.agentId ?? undefined } : {}),
    ...(job.storeBotId ? { botId: job.storeBotId } : {}),
    ...(session.projectId || job.projectId ? { projectId: session.projectId ?? job.projectId ?? undefined } : {}),
    channel: job.channel,
    ...(job.finishedAt ? { completedAt: job.finishedAt } : {}),
    backgroundJobId: job.id
  });
}
