import type {
  DesktopAgentActivityItem,
  DesktopAgentActivityRunItem,
  DesktopConversationItem,
  DesktopHomeNotification
} from "@molibot/desktop-contract";
import { displayTime, payloadText, resolveSessionCompletedTarget } from "./homeNotificationView";

/** A finished session stays clickable as "recent" for one hour after its last reply. */
export const RECENT_FINISHED_SESSION_WINDOW_MS = 60 * 60 * 1000;

export type AgentSidebarClickReason =
  | "current-session"
  | "current-home"
  | "momo-cards"
  | "running"
  | "unread"
  | "recent"
  | "empty";

export type AgentSidebarClickTarget =
  | { kind: "home"; reason: Extract<AgentSidebarClickReason, "current-session" | "current-home" | "momo-cards" | "empty"> }
  | { kind: "session"; reason: Extract<AgentSidebarClickReason, "running" | "unread" | "recent">; item: DesktopConversationItem };

export interface AgentSidebarClickInput {
  agentId: string;
  /** The Agent whose session is currently visible, when the chat surface is showing one. */
  currentSessionAgentId?: string;
  /** The Agent whose home is currently visible. */
  currentHomeAgentId?: string;
  sessions: ReadonlyArray<DesktopConversationItem>;
  activity?: DesktopAgentActivityItem;
  notifications?: ReadonlyArray<DesktopHomeNotification>;
  /** Momo (the default Agent) has cards/prompts on its home right now. */
  momoHasCards?: boolean;
  defaultAgentId?: string;
  now?: number;
  recentWindowMs?: number;
}

function timeOf(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function rawSessionIdOf(item: DesktopConversationItem): string {
  return item.agentSessionId ?? item.sessionId;
}

function findSessionForRun(
  sessions: ReadonlyArray<DesktopConversationItem>,
  run: DesktopAgentActivityRunItem
): DesktopConversationItem | undefined {
  if (!run.sessionId) return undefined;
  return sessions.find(
    (item) => rawSessionIdOf(item) === run.sessionId || item.sessionId === run.sessionId
  );
}

function workingRuns(activity: DesktopAgentActivityItem | undefined, agentId: string): DesktopAgentActivityRunItem[] {
  if (!activity || activity.agentId !== agentId) return [];
  return (activity.runs ?? [])
    .filter((run) => run.status === "working" && Boolean(run.sessionId))
    .sort(
      (left, right) =>
        timeOf(right.startedAt) - timeOf(left.startedAt) ||
        right.runId.localeCompare(left.runId)
    );
}

function newestUnreadSession(
  agentId: string,
  sessions: ReadonlyArray<DesktopConversationItem>,
  notifications: ReadonlyArray<DesktopHomeNotification>
): DesktopConversationItem | undefined {
  const candidates = notifications
    .filter((item) => item.type === "session-completed" && item.status === "unread")
    .flatMap((notification) => {
      const target = resolveSessionCompletedTarget(notification);
      if (!target.sessionId || target.projectId) return [];
      // Web profile notifications carry `agentId` in the payload; the legacy
      // `botId` field is a profile id, not an Agent id.
      const targetAgentId = payloadText(notification, "agentId") || "default";
      if (targetAgentId !== agentId) return [];
      const channel = target.channel || "web";
      const session = sessions.find(
        (item) =>
          item.channel === channel &&
          (item.sessionId === target.sessionId || item.agentSessionId === target.sessionId)
      );
      if (!session) return [];
      const completedAt = displayTime(notification);
      return [{
        session,
        completedAt,
        time: timeOf(completedAt),
        notificationId: notification.id
      }];
    });
  candidates.sort(
    (left, right) =>
      right.time - left.time ||
      right.completedAt.localeCompare(left.completedAt) ||
      right.notificationId.localeCompare(left.notificationId)
  );
  return candidates[0]?.session;
}

function newestRecentSession(
  sessions: ReadonlyArray<DesktopConversationItem>,
  now: number,
  windowMs: number
): DesktopConversationItem | undefined {
  const candidates = sessions.flatMap((session) => {
    const lastAssistantAt = session.lastAssistantAt;
    if (!lastAssistantAt) return [];
    const timestamp = timeOf(lastAssistantAt);
    if (!timestamp) return [];
    if (now - timestamp > windowMs) return [];
    return [{ session, timestamp, lastAssistantAt }];
  });
  candidates.sort(
    (left, right) =>
      right.timestamp - left.timestamp ||
      timeOf(right.session.updatedAt) - timeOf(left.session.updatedAt) ||
      right.session.sessionId.localeCompare(left.session.sessionId)
  );
  return candidates[0]?.session;
}

/**
 * Chooses where clicking an Agent row in the left sidebar should land:
 * 1. Already inside that Agent's session -> its home.
 * 2. Already on that Agent's home -> stay there.
 * 3. Running session -> newest running session.
 * 4. Momo (default Agent) with cards -> home.
 * 5. Unread finished session -> newest completed one.
 * 6. Session finished within 60 minutes -> most recent AI reply.
 * 7. Otherwise Agent home.
 */
export function resolveAgentSidebarClick(input: AgentSidebarClickInput): AgentSidebarClickTarget {
  const { agentId } = input;
  if (input.currentSessionAgentId === agentId) {
    return { kind: "home", reason: "current-session" };
  }
  if (input.currentHomeAgentId === agentId) {
    return { kind: "home", reason: "current-home" };
  }

  const sessions = input.sessions.filter(
    (item) =>
      item.agentId === agentId &&
      !item.roomId &&
      item.purpose === "conversation"
  );

  for (const run of workingRuns(input.activity, agentId)) {
    const session = findSessionForRun(sessions, run);
    if (session) return { kind: "session", reason: "running", item: session };
  }

  if (agentId === (input.defaultAgentId ?? "default") && input.momoHasCards) {
    return { kind: "home", reason: "momo-cards" };
  }

  const unread = newestUnreadSession(agentId, sessions, input.notifications ?? []);
  if (unread) return { kind: "session", reason: "unread", item: unread };

  const recent = newestRecentSession(
    sessions,
    input.now ?? Date.now(),
    input.recentWindowMs ?? RECENT_FINISHED_SESSION_WINDOW_MS
  );
  if (recent) return { kind: "session", reason: "recent", item: recent };

  return { kind: "home", reason: "empty" };
}
