import { randomUUID } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { RuntimeThinkingSelection } from "$lib/server/settings/index.js";
import { retentionCapabilities, type TurnRetentionPolicy } from "$lib/server/sessions/retentionPolicy.js";
import type { PermissionMode } from "$lib/server/agent/permissions/decidePermission.js";
import type { ContextUsageBreakdown } from "$lib/server/agent/session/contextPreflight.js";

export interface SessionPreferences {
  thinkingLevelOverride?: RuntimeThinkingSelection | null;
  hostApprovalMode?: "default" | "session";
  runLogNoticeOverride?: boolean | null;
  /**
   * The session-scoped execution permission mode — the one session-scoped
   * execution control. `null`/absent means "not set here" and falls through to
   * the override chain, never "off".
   */
  permissionModeOverride?: PermissionMode | null;
}

export interface SessionLineage {
  parentSessionId: string;
  forkedFromEntryId: string;
}

export interface SessionHeaderEntry {
  type: "session";
  version: 1;
  id: string;
  timestamp: string;
  preferences?: SessionPreferences;
  lineage?: SessionLineage;
}

export interface SessionEntryBase {
  id: string;
  parentId: string | null;
  timestamp: string;
}

export interface SessionMessageEntry extends SessionEntryBase {
  type: "message";
  /** Owning execution when multiple fresh runs share one automation archive. */
  runId?: string;
  retention?: TurnRetentionPolicy;
  message: AgentMessage;
  /**
   * Model-visible text of a user turn (prompt envelope + user message), kept
   * beside the display/plain `message`. Replayed instead of `message` when a
   * later run rebuilds model context, so an unchanged history keeps its
   * original prefix instead of breaking cache at every earlier user turn.
   * Display bookkeeping only in the other direction: `loadContext()` returns
   * the plain `message`.
   */
  modelContent?: string;
  /**
   * Assistant entries start as "process". At turn end, the shared runtime
   * commits "final" for the complete deliverable or "partial" for a valid
   * answer formed before an unfinished end (stop, budget, failure). Display
   * bookkeeping only — never part of the model context rebuilt from entries
   * (same contract as `contextBreakdown`). Absent entries predate result
   * semantics and must not be re-classified on read.
   */
  delivery?: "process" | "final" | "partial";
  /** Verified replacement for display only. Preserve the original provider message. */
  deliveredText?: string;
  /**
   * Context-usage snapshot of the model call that produced an assistant
   * message: category estimates from the dispatch preflight plus that call's
   * real reported prompt usage. UI bookkeeping only — never part of the model
   * context rebuilt from entries.
   */
  contextBreakdown?: SessionContextSnapshot;
}

/**
 * Category split of the dispatched context (see `estimateContextBreakdown`)
 * joined with the usage the provider reported for that same call, so the UI
 * can render both without re-deriving either side. When `reportedPromptTokens`
 * is present the breakdown has already been calibrated to it and the panels
 * may treat the categories as measured values.
 */
export interface SessionContextSnapshot {
  contextWindow: number;
  estimatedTokens: number;
  breakdown: ContextUsageBreakdown;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Provider-reported full prompt size (`input + cacheRead + cacheWrite`); absent when the call reported nothing. */
  reportedPromptTokens?: number;
}

export interface SessionCompactionEntry extends SessionEntryBase {
  type: "compaction";
  summary: string;
  keptMessages: AgentMessage[];
  tokensBefore: number;
  tokensAfter: number;
  summarizedMessages: number;
  reason: "threshold" | "manual";
}

export interface SessionRuntimeEventEntry extends SessionEntryBase {
  type: "runtime_event";
  code: string;
  level: "info" | "warn" | "error";
  summary: string;
  details?: Record<string, unknown>;
}

export type SessionEntry = SessionMessageEntry | SessionCompactionEntry | SessionRuntimeEventEntry;
export type SessionFileEntry = SessionHeaderEntry | SessionEntry;

export interface SessionBuildResult {
  messages: AgentMessage[];
  entries: SessionEntry[];
}

export const CURRENT_SESSION_VERSION = 1;
export const COMPACTION_SUMMARY_PREFIX = "[context summary]";

export function createSessionHeader(sessionId: string, lineage?: SessionLineage): SessionHeaderEntry {
  return {
    type: "session",
    version: CURRENT_SESSION_VERSION,
    id: sessionId,
    timestamp: new Date().toISOString(),
    lineage
  };
}

export function createEntryId(): string {
  return randomUUID().slice(0, 8);
}

export function createCompactionSummaryMessage(summary: string, timestamp?: number): AgentMessage {
  return {
    role: "user",
    content: `${COMPACTION_SUMMARY_PREFIX}\n${summary}`.trim(),
    timestamp: timestamp ?? Date.now()
  };
}

export function parseSessionEntries(raw: string): SessionFileEntry[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as SessionFileEntry];
      } catch {
        return [];
      }
    });
}

export function serializeSessionEntries(entries: SessionFileEntry[]): string {
  return entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n";
}

export interface BuildMessagesOptions {
  /** Replay each user turn's stored model-visible text (the prompt envelope) instead of the plain display text. */
  modelContent?: boolean;
}

/** The AgentMessage a session entry contributes to model context or display. */
export function sessionEntryMessage(entry: SessionMessageEntry, options?: BuildMessagesOptions): AgentMessage {
  if (options?.modelContent && typeof entry.modelContent === "string" && entry.modelContent.length > 0
    && entry.message.role === "user") {
    return { ...entry.message, content: entry.modelContent } as AgentMessage;
  }
  return entry.message;
}

export function buildMessagesFromSessionEntries(entries: SessionFileEntry[], options?: BuildMessagesOptions): SessionBuildResult {
  const body = entries.filter((entry): entry is SessionEntry => entry.type !== "session");
  const latestCompactionIndex = [...body].map((entry) => entry.type).lastIndexOf("compaction");
  if (latestCompactionIndex < 0) {
    return {
      messages: body
        .filter((entry): entry is SessionMessageEntry => entry.type === "message" && retentionCapabilities(entry.retention).futureContext)
        .map((entry) => sessionEntryMessage(entry, options)),
      entries: body
    };
  }

  const latestCompaction = body[latestCompactionIndex] as SessionCompactionEntry;
  const trailingMessages = body
    .slice(latestCompactionIndex + 1)
    .filter((entry): entry is SessionMessageEntry => entry.type === "message" && retentionCapabilities(entry.retention).futureContext)
    .map((entry) => sessionEntryMessage(entry, options));

  return {
    messages: [
      createCompactionSummaryMessage(latestCompaction.summary, Date.parse(latestCompaction.timestamp) || Date.now()),
      ...latestCompaction.keptMessages,
      ...trailingMessages
    ],
    entries: body
  };
}

export function isSameMessage(a: AgentMessage, b: AgentMessage): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
