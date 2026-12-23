import type { DesktopConversationActivity } from "@molibot/desktop-contract";
import { collectTurnFiles, type TurnFileItem } from "./turnFiles";

export interface LatestTurnMessageLike {
  id?: string;
  role: string;
  activities?: DesktopConversationActivity[];
  steps?: Array<{ kind: string; activity?: DesktopConversationActivity }>;
  attachments?: Array<{ original: string; local?: string }>;
}

export interface SessionFileLocator {
  id: string;
  local: string;
}

export interface LatestTurnFilesSnapshot {
  /** Stable identifier of the latest assistant turn; empty when no assistant turn is active. */
  turnId: string;
  /** Files created or modified in the latest turn only. */
  files: TurnFileItem[];
}

export interface FilesBadgeState {
  /** Number shown on the right rail badge; 0 hides the badge. */
  count: number;
  /** True when the latest turn's outputs have not been viewed in the files panel yet. */
  unread: boolean;
  /** Composite key recorded when the user views the files panel. */
  seenKey: string;
}

/**
 * Extracts files produced ONLY by the most recent completed/active turn.
 *
 * - If the latest message is a user turn (a new turn has started and the
 *   assistant has not replied yet), returns an empty list so stale badges from
 *   an earlier turn disappear immediately.
 * - If the latest assistant reply produced no files (plain text conversation),
 *   returns an empty list so the rail badge clears.
 */
export function collectLatestTurnFiles(
  messages: readonly LatestTurnMessageLike[],
  sessionFilesByLocal: ReadonlyMap<string, SessionFileLocator> = new Map()
): LatestTurnFilesSnapshot {
  if (!messages.length) return { turnId: "", files: [] };

  let lastIndex = messages.length - 1;
  while (lastIndex >= 0 && messages[lastIndex].role === "system") {
    lastIndex -= 1;
  }
  if (lastIndex < 0) return { turnId: "", files: [] };

  const lastMsg = messages[lastIndex];
  if (lastMsg.role !== "assistant") {
    return { turnId: "", files: [] };
  }

  const files = collectTurnFiles(lastMsg, sessionFilesByLocal);
  const turnId = lastMsg.id?.trim() || `idx:${lastIndex}`;
  return { turnId, files };
}

/**
 * Computes the right-rail files badge state for a conversation.
 *
 * Plan A semantics:
 * - Only displays the latest turn's artifact count (0 hides the badge).
 * - Unread outputs render with accent emphasis; opening the files panel marks
 *   `seenKey` as seen so the badge softens to muted grey until the next turn
 *   either replaces it or clears it on a plain-text reply.
 */
export function resolveFilesBadgeState(
  sessionScopeKey: string,
  snapshot: LatestTurnFilesSnapshot,
  seenKeys: ReadonlySet<string>
): FilesBadgeState {
  const count = snapshot.files.length;
  if (count <= 0 || !snapshot.turnId) {
    return { count: 0, unread: false, seenKey: "" };
  }
  const fileSig = snapshot.files.map((item) => item.key).join("|");
  const seenKey = `${sessionScopeKey}::${snapshot.turnId}::${fileSig}`;
  return {
    count,
    unread: !seenKeys.has(seenKey),
    seenKey
  };
}
