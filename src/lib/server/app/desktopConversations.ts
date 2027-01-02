import { latestAgentConversationTimes } from "$lib/shared/agentNavigation.js";
import { listAgentSessions } from "$lib/server/sessions/agentStorage.js";
import fs from "node:fs";
import path, { resolve } from "node:path";
import { config } from "$lib/server/app/env.js";
import { getRuntime } from "$lib/server/app/runtime.js";
import { resolveDesktopWebProfiles } from "$lib/server/app/desktopProfiles.js";
import { buildDesktopChannelsSummary } from "$lib/server/app/desktopChannels.js";
import { listExternalSessionsFromContexts, listExternalSessionMetaFromContexts, decodeExternalSessionId } from "$lib/server/app/externalSessionsFromContexts.js";
import { TASK_CHANNEL_ROOTS } from "$lib/server/agent/commands/taskChannels.js";
import { revealAbsolutePath, revealSupported } from "$lib/server/web/revealFile.js";
import { isTaskSessionId } from "$lib/server/agent/session/ids.js";
import { parseBotInstanceId, type ExternalSessionEntry } from "$lib/server/app/desktopExternalSessions.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { getHostBashStore } from "$lib/server/hostBash/index.js";
import { getTurnOrchestrator, type TurnOrchestrator } from "$lib/server/agent/core/turnOrchestrator.js";
import { getRoomService, getRoomStore } from "$lib/server/rooms/runtime.js";
import { deleteWebSession, type WebSessionDeletionResult } from "$lib/server/web/sessionLifecycle.js";
import { getSessionLifecycleStore } from "$lib/server/sessions/sessionLifecycleStore.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import { retentionCapabilities, type TurnRetentionPolicy } from "$lib/server/sessions/retentionPolicy.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type {
  DesktopConversationChannel,
  DesktopConversationItem,
  DesktopConversationPurpose,
  DesktopConversationSearchGroup,
  DesktopConversationSearchItem,
  DesktopConversationSearchScope,
  DesktopConversationSearchSource,
  DesktopSessionRun,
  DesktopSessionRunStatus
} from "$lib/shared/desktop.js";

/**
 * Shared desktop conversation query layer (plan §12). Aggregates ordinary
 * conversation sessions across all Web profiles and external Bot instances,
 * resolves Bot identity/names (including deleted Bots), and provides stable
 * cursor pagination + title/bot/preview search. Pagination, aggregation and
 * filtering live here — never in a Channel implementation (plan §12.3).
 *
 * Ordinary enumeration reads Session metadata only: Web conversations through
 * `listAllWebConversationMeta` and external conversations through the Session
 * metadata sidecar. Message previews (and the Agent Context parses they need)
 * are collected only for explicit search or the visible page of the search
 * browser; plain enumeration never loads chat transcripts.
 */

const PREVIEW_MAX = 300;
const UNKNOWN_BOT_LABEL = "";
const SEARCH_SOURCES: DesktopConversationSearchSource[] = ["web", "project", "telegram", "feishu", "qq", "weixin"];
const EXTERNAL_SEARCH_SOURCES: DesktopConversationSearchSource[] = ["telegram", "feishu", "qq", "weixin"];

export type DesktopConversationLimit = number;

/** Session access needed by the list/search paths, injected so tests use a real store. */
export type DesktopConversationSessions = Pick<
  SessionStore,
  "listAllWebConversations" | "listAllWebConversationMeta" | "listProjectConversations" | "listMessages"
>;

/**
 * Data sources for one query. Production builds it from the live runtime;
 * tests pass a temp-backed store and data root so the read boundary can be
 * probed without replacing the collection logic itself.
 */
export interface DesktopConversationQueryContext {
  sessions: DesktopConversationSessions;
  settings: RuntimeSettings;
  dataRoot: string;
  isActive: (conversationId: string) => boolean;
}

function buildLifecyclePredicate(includeArchived: boolean): (conversationId: string) => boolean {
  try {
    const { archived, trashed } = getSessionLifecycleStore().listNonActiveIds();
    return includeArchived
      ? (id) => !trashed.has(id)
      : (id) => !archived.has(id) && !trashed.has(id);
  } catch {
    return () => true;
  }
}

function runtimeQueryContext(): DesktopConversationQueryContext {
  const runtime = getRuntime();
  return {
    sessions: runtime.sessions,
    settings: runtime.getSettings(),
    dataRoot: resolve(config.dataDir),
    isActive: buildLifecyclePredicate(false)
  };
}

/** Caps a caller-supplied limit to the supported range (plan §5.3: 10/page). */
export function clampLimit(raw: number | undefined | null, fallback = 10): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, 100);
}

/**
 * Recovers the Web profile id from a Web externalUserId (`web:<profileId>:<userId>`).
 * Returns "" for anything that doesn't match, so callers fall back cleanly.
 */
export function parseWebProfileId(externalUserId: string): string {
  const parts = String(externalUserId ?? "").split(":");
  if (parts.length >= 3 && parts[0] === "web") return parts[1];
  return "";
}

/**
 * Recovers the SuperMomo origin from a SuperMomo-owned Web session's
 * externalUserId (`super-momo:app:<workspace>:<operator>` or
 * `super-momo:bot:<channel>:...`). Returns null for ordinary Web owners.
 */
export function parseSuperMomoSource(externalUserId: string): string | null {
  const parts = String(externalUserId ?? "").split(":");
  if (parts[0] !== "super-momo") return null;
  if (parts[1] === "app") return "desktop";
  if (parts[1] === "bot") {
    try {
      return decodeURIComponent(parts[2] ?? "") || "web";
    } catch {
      return parts[2] || "web";
    }
  }
  return null;
}

/** Bot identity/name resolver built from current settings (plan §3.5 / §3.6). */
export interface BotNameResolver {
  webName(profileId: string): { name: string; deleted: boolean };
  externalName(
    channel: DesktopConversationChannel,
    botId: string,
    fallback?: string
  ): { name: string; deleted: boolean };
}

export function buildBotNameResolver(settings: RuntimeSettings): BotNameResolver {
  const webProfiles = resolveDesktopWebProfiles(settings);
  const webMap = new Map(webProfiles.map((profile) => [profile.id, profile.name || profile.id]));

  const channelsSummary = buildDesktopChannelsSummary(settings);
  const externalMap = new Map<string, Map<string, string>>();
  for (const group of channelsSummary.groups) {
    const inner = new Map<string, string>();
    for (const instance of group.instances) inner.set(instance.id, instance.name || instance.id);
    externalMap.set(group.channel, inner);
  }

  return {
    webName(profileId: string) {
      const name = webMap.get(profileId);
      if (name !== undefined) return { name, deleted: false };
      // Deleted Web profile: the conversation record does not persist the
      // profile name, so fall back to the profile id (plan §3.6).
      return { name: profileId || UNKNOWN_BOT_LABEL, deleted: Boolean(profileId) };
    },
    externalName(
      channel: DesktopConversationChannel,
      botId: string,
      fallback?: string
    ) {
      const inner = externalMap.get(channel);
      const name = inner?.get(botId);
      if (name) return { name, deleted: false };
      if (!botId) return { name: UNKNOWN_BOT_LABEL, deleted: false };
      // Deleted external Bot: surface the saved fallback name or the instance id.
      return { name: fallback || botId, deleted: true };
    }
  };
}

export function buildWebItems(
  entries: ReadonlyArray<{ conversation: { id: string; title: string; updatedAt: string; lastAssistantAt?: string; projectId?: string; agentId?: string; origin?: string; parentSessionId?: string }; externalUserId: string; lastMessageText?: string }>,
  resolver: BotNameResolver
): DesktopConversationItem[] {
  return entries.flatMap((entry) => {
    // Kanban member child sessions hang under the main task conversation
    // (spec 切片③: 二级结构) — they never appear flat in session lists.
    if (entry.conversation.origin === "kanban" && entry.conversation.parentSessionId) return [];
    const profileId = parseWebProfileId(entry.externalUserId);
    const superMomoSource = entry.conversation.origin === "internal:super-momo"
      ? (parseSuperMomoSource(entry.externalUserId) ?? "desktop")
      : null;
    const isSuperMomo = superMomoSource !== null;
    // SuperMomo Agent sessions are owned by the entry's synthetic Web owner,
    // not a real Web profile; show the product name instead of a blank Bot.
    const { name, deleted } = isSuperMomo
      ? { name: profileId || "SuperMomo", deleted: false }
      : resolver.webName(profileId);
    const purpose = classifyWebPurpose(entry.conversation);
    return [{
      sessionId: entry.conversation.id,
      agentSessionId: entry.conversation.id,
      agentId: entry.conversation.agentId,
      title: entry.conversation.title || "New Session",
      updatedAt: entry.conversation.updatedAt,
      ...(entry.conversation.lastAssistantAt ? { lastAssistantAt: entry.conversation.lastAssistantAt } : {}),
      botId: profileId || (isSuperMomo ? "super-momo" : ""),
      botName: name,
      botDeleted: deleted,
      channel: "web",
      purpose,
      roomId: entry.conversation.origin === "agent-room" ? entry.conversation.id : undefined,
      // SuperMomo sessions are driven by the entry; the desktop shows them as
      // read-only history like external channels.
      readOnly: isSuperMomo,
      ...(entry.conversation.origin === "kanban" ? { taskSession: true } : {}),
      ...(isSuperMomo ? { superMomo: true, superMomoSource: superMomoSource! } : {}),
      // Ordinary lists omit the field entirely; only search collects a preview.
      ...(entry.lastMessageText ? { latestMessagePreview: entry.lastMessageText } : {}),
      ...(entry.conversation.parentSessionId
        ? { parentSessionId: entry.conversation.parentSessionId }
        : {})
    }];
  });
}

export function classifyWebPurpose(conversation: { id: string; projectId?: string; origin?: string }): DesktopConversationPurpose {
  if (conversation.projectId) return "project";
  // SuperMomo runs real Agent sessions; they are ordinary conversations whose
  // origin is marked on the item (superMomo) and rendered read-only in lists.
  if (conversation.origin === "internal:super-momo") return "conversation";
  if (conversation.origin?.startsWith("internal:")) return "diagnostic";
  if (conversation.origin === "automation") return "automation";
  if (isTaskSessionId(conversation.id)) return "automation";
  return "conversation";
}

export function buildExternalItems(
  entries: ReadonlyArray<ExternalSessionEntry>,
  resolver: BotNameResolver
): DesktopConversationItem[] {
  return entries.map((entry) => {
    const botId = parseBotInstanceId(entry.externalUserId) ?? "";
    const channel = entry.channel as DesktopConversationChannel;
    const { name, deleted } = resolver.externalName(channel, botId, botId);
    return {
      sessionId: entry.conversation.id,
      agentSessionId: decodeExternalSessionId(entry.conversation.id)?.sessionId ?? entry.conversation.id,
      agentId: entry.conversation.agentId,
      title: entry.conversation.title || "New Session",
      updatedAt: entry.conversation.updatedAt,
      ...(entry.conversation.lastAssistantAt ? { lastAssistantAt: entry.conversation.lastAssistantAt } : {}),
      botId,
      botName: name,
      botDeleted: deleted,
      channel,
      purpose: "conversation",
      readOnly: true,
      ...(entry.preview ? { latestMessagePreview: entry.preview } : {})
    };
  });
}

/** Sorts newest-first by `updatedAt`, tie-broken by `sessionId` (plan §3.1). */
export function sortItems(items: DesktopConversationItem[]): DesktopConversationItem[] {
  return [...items].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
    return b.sessionId.localeCompare(a.sessionId);
  });
}

export function encodeCursor(item: { updatedAt: string; sessionId: string }): string {
  return Buffer.from(`${item.updatedAt}|${item.sessionId}`, "utf8").toString("base64url");
}

function searchSourcesForScope(scope: DesktopConversationSearchScope): DesktopConversationSearchSource[] {
  if (scope === "all") return SEARCH_SOURCES;
  if (scope === "channels") return EXTERNAL_SEARCH_SOURCES;
  return [scope];
}

export function matchesConversationSearch(item: DesktopConversationSearchItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    item.title.toLowerCase().includes(q) ||
    item.contextName.toLowerCase().includes(q) ||
    (item.latestMessagePreview ?? "").toLowerCase().includes(q)
  );
}

/** Filters and cursor-pages one source without mixing source-specific ordering. */
export function queryConversationSearchGroup(
  source: DesktopConversationSearchSource,
  items: DesktopConversationSearchItem[],
  options: { query?: string; limit?: number; cursor?: string | null }
): DesktopConversationSearchGroup {
  const limit = clampLimit(options.limit);
  let filtered = [...items]
    .filter((item) => !options.query || matchesConversationSearch(item, options.query))
    .sort((a, b) => a.updatedAt === b.updatedAt
      ? b.sessionId.localeCompare(a.sessionId)
      : b.updatedAt.localeCompare(a.updatedAt));
  const total = filtered.length;
  const cursor = options.cursor ? decodeCursor(options.cursor) : null;
  if (cursor) filtered = filtered.filter((item) => comesAfter(item, cursor));
  const page = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  return {
    source,
    total,
    items: page,
    nextCursor: hasMore && page.length > 0 ? encodeCursor(page[page.length - 1]) : null,
    hasMore
  };
}

export function decodeCursor(cursor: string): { updatedAt: string; sessionId: string } | null {
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    const separator = decoded.lastIndexOf("|");
    if (separator <= 0) return null;
    const updatedAt = decoded.slice(0, separator);
    const sessionId = decoded.slice(separator + 1);
    if (!updatedAt || !sessionId) return null;
    return { updatedAt, sessionId };
  } catch {
    return null;
  }
}

/**
 * True when `item` sorts strictly after the cursor in the newest-first order.
 * Used for stable cursor pagination that survives new sessions being inserted
 * (plan §5.3: no offset, no duplicate/omit on insert).
 */
function comesAfter(
  item: { updatedAt: string; sessionId: string },
  cursor: { updatedAt: string; sessionId: string }
): boolean {
  if (item.updatedAt !== cursor.updatedAt) return item.updatedAt < cursor.updatedAt;
  return item.sessionId < cursor.sessionId;
}

export function matchesQuery(item: DesktopConversationItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    item.title.toLowerCase().includes(q) ||
    item.botName.toLowerCase().includes(q) ||
    (item.latestMessagePreview ?? "").toLowerCase().includes(q)
  );
}

/**
 * Pure query over an already-collected item set: filter (botId/query) → stable
 * cursor pagination. Exported so the runtime-backed wrappers stay thin and the
 * pagination/search logic is testable without a data dir.
 */
export function queryConversations(
  items: DesktopConversationItem[],
  options: {
    limit?: number;
    cursor?: string | null;
    query?: string;
    botId?: string;
  }
): { items: DesktopConversationItem[]; nextCursor: string | null; hasMore: boolean } {
  const limit = clampLimit(options.limit);
  let filtered = sortItems(items);
  if (options.botId) filtered = filtered.filter((item) => item.botId === options.botId);
  if (options.query) {
    const q = options.query;
    filtered = filtered.filter((item) => matchesQuery(item, q));
  }

  let page = filtered;
  const cursor = options.cursor ? decodeCursor(options.cursor) : null;
  if (cursor) {
    page = filtered.filter((item) => comesAfter(item, cursor));
  }

  const slice = page.slice(0, limit);
  const hasMore = page.length > limit;
  const nextCursor = hasMore && slice.length > 0 ? encodeCursor(slice[slice.length - 1]) : null;
  return { items: slice, nextCursor, hasMore };
}

/**
 * Daily lists show ordinary active sessions only. Archived and trashed
 * sessions stay reachable through the management views, never the sidebar.
 * Missing rows (pre-lifecycle history) count as active; lookup failures fail
 * open so a lifecycle outage cannot empty the daily list.
 */
export function isActiveLifecycleSession(conversationId: string): boolean {
  try {
    const row = getSessionLifecycleStore().get(conversationId);
    return !row || row.state === "active";
  } catch {
    return true;
  }
}

/** Collects the raw item set for a channel; previews only when actually searching. */
function collectItems(
  ctx: DesktopConversationQueryContext,
  channel: DesktopConversationChannel,
  withPreview: boolean
): DesktopConversationItem[] {
  const resolver = buildBotNameResolver(ctx.settings);
  let items: DesktopConversationItem[];
  if (channel === "web") {
    const entries = withPreview
      ? ctx.sessions.listAllWebConversations()
      : ctx.sessions.listAllWebConversationMeta();
    items = buildWebItems(entries, resolver);
  } else {
    const entries = (withPreview
      ? listExternalSessionsFromContexts(ctx.dataRoot)
      : listExternalSessionMetaFromContexts(ctx.dataRoot)
    ).filter((entry) => entry.channel === channel);
    items = buildExternalItems(entries, resolver);
  }
  // The sidebar / browser only show ordinary conversations (plan §7/§16):
  // project / automation / diagnostic / test sessions are excluded here, in
  // the shared query layer, rather than duplicated into channels or UI.
  // Session management archiving is enforced at the same layer: only active
  // sessions appear in daily lists.
  return items.filter((item) => item.purpose === "conversation" && ctx.isActive(item.sessionId));
}

/** Enumerate each metadata source once before ownership filtering or pagination. */
function ordinarySearchItems(ctx: DesktopConversationQueryContext, sources: DesktopConversationSearchSource[]): DesktopConversationSearchItem[] {
  const resolver = buildBotNameResolver(ctx.settings);
  const items = [
    ...(sources.includes("web") ? buildWebItems(ctx.sessions.listAllWebConversationMeta(), resolver) : []),
    ...(sources.some(source => source !== "web" && source !== "project")
      ? buildExternalItems(listExternalSessionMetaFromContexts(ctx.dataRoot), resolver).filter(item => sources.includes(item.channel)) : [])
  ];
  return items.filter(item => item.purpose === "conversation" && ctx.isActive(item.sessionId)).map(item => ({
    source: item.channel, sessionId: item.sessionId, title: item.title, updatedAt: item.updatedAt,
    channel: item.channel, contextId: item.botId, contextName: item.botName,
    contextDeleted: item.botDeleted, readOnly: item.readOnly, botId: item.botId, agentId: item.agentId,
    ...(item.superMomo ? { superMomo: true, ...(item.superMomoSource ? { superMomoSource: item.superMomoSource } : {}) } : {})
  }));
}

/** Preview projection is bounded by the candidate ids, never all stored logs. */
function withSearchPreviews(ctx: DesktopConversationQueryContext, items: DesktopConversationSearchItem[]): DesktopConversationSearchItem[] {
  const webIds = new Set(items.filter(item => item.source === "web").map(item => item.sessionId));
  const externalIds = new Set(items.filter(item => item.source !== "web" && item.source !== "project").map(item => item.sessionId));
  const previews = new Map<string, string>();
  if (webIds.size) for (const entry of ctx.sessions.listAllWebConversations(webIds)) previews.set(entry.conversation.id, entry.lastMessageText);
  if (externalIds.size) for (const entry of listExternalSessionsFromContexts(ctx.dataRoot, undefined, externalIds)) previews.set(entry.conversation.id, entry.preview ?? "");
  return items.map(item => ({ ...item, latestMessagePreview: item.source === "project"
    ? latestConversationPreview(ctx.sessions.listMessages(item.sessionId, 20)) : previews.get(item.sessionId) || undefined }));
}

function latestConversationPreview(messages: ReadonlyArray<{ role: string; content: string; retention?: TurnRetentionPolicy }>): string | undefined {
  const message = [...messages].reverse().find((item) =>
    (item.role === "user" || item.role === "assistant") && retentionCapabilities(item.retention).searchable
  );
  const preview = String(message?.content ?? "").replace(/\s+/g, " ").trim().slice(0, PREVIEW_MAX);
  return preview || undefined;
}

function projectSearchItems(ctx: DesktopConversationQueryContext): DesktopConversationSearchItem[] {
  const sessions = ctx.sessions;
  const items: DesktopConversationSearchItem[] = [];
  for (const project of getProjectStore().list()) {
    const conversations = sessions.listProjectConversations(project.id)
      .filter((conversation) => conversation.origin !== "automation" && !conversation.origin?.startsWith("internal:"))
      .filter((conversation) => ctx.isActive(conversation.id));
    for (const conversation of conversations) {
      const channel = SEARCH_SOURCES.includes(conversation.channel as DesktopConversationSearchSource)
        ? conversation.channel as DesktopConversationChannel
        : "web";
      items.push({
        source: "project",
        sessionId: conversation.id,
        title: conversation.title || "New Session",
        updatedAt: conversation.updatedAt,
        channel,
        contextId: project.id,
        contextName: project.name,
        contextDeleted: false,
        readOnly: false,
        projectId: project.id
      });
    }
  }
  return items;
}

/** Owner-level Desktop search across ordinary Web, Project and external conversations. */
export function searchDesktopConversations(
  input: {
    scope?: DesktopConversationSearchScope;
    agentId?: string;
    includeArchived?: boolean;
    query?: string;
    limit?: number;
    cursor?: string | null;
    isActive?: (conversationId: string) => boolean;
  },
  ctx: DesktopConversationQueryContext = runtimeQueryContext()
): { scope: DesktopConversationSearchScope; groups: DesktopConversationSearchGroup[] } {
  const scope = input.scope ?? "all";
  const effective = archiveQueryContext(ctx, input);
  const sources = searchSourcesForScope(scope);
  let candidates = ordinarySearchItems(effective, sources).filter(item => matchesAgent(item, input.agentId));
  if (input.agentId === undefined && sources.includes("project")) candidates.push(...projectSearchItems(effective));
  const searching = Boolean(input.query?.trim());
  if (searching) candidates = withSearchPreviews(effective, candidates);
  const groupSources: DesktopConversationSearchSource[] = input.agentId !== undefined ? ["web"] : sources;
  const groups = groupSources.map(source => queryConversationSearchGroup(source,
    input.agentId !== undefined ? candidates : candidates.filter(item => item.source === source), input
  )).filter(group => group.total > 0);
  if (!searching) {
    const previews = withSearchPreviews(effective, groups.flatMap(group => group.items));
    const byId = new Map(previews.map(item => [item.sessionId, item]));
    for (const group of groups) group.items = group.items.map(item => byId.get(item.sessionId) ?? item);
  }
  return { scope, groups };
}

function matchesAgent(item: { agentId?: string }, agentId?: string): boolean {
  return agentId === undefined || agentId === "__all__" || (agentId === "__unassigned__" ? !item.agentId : item.agentId === agentId);
}

function archiveQueryContext(ctx: DesktopConversationQueryContext, input: { includeArchived?: boolean; isActive?: (id: string) => boolean }): DesktopConversationQueryContext {
  if (input.isActive) return { ...ctx, isActive: input.isActive };
  if (!input.includeArchived) return ctx;
  return { ...ctx, isActive: buildLifecyclePredicate(true) };
}

/** Agent ownership comes from Session records, never the current Bot binding. */
export function listDesktopAgentConversations(
  input: { agentId?: string; sessionId?: string; limit?: number; cursor?: string | null; query?: string; includeArchived?: boolean; isActive?: (id: string) => boolean },
  ctx: DesktopConversationQueryContext = runtimeQueryContext()
): { items: DesktopConversationItem[]; nextCursor: string | null; hasMore: boolean; latestConversationAtByAgent: Record<string, number> } {
  const effective = archiveQueryContext(ctx, input);
  const channels: DesktopConversationChannel[] = ["web", "telegram", "feishu", "qq", "weixin"];
  const items = channels.flatMap(channel => collectItems(effective, channel, Boolean(input.query?.trim())))
    .filter(item => !item.roomId && matchesAgent(item, input.agentId) && (!input.sessionId || item.sessionId === input.sessionId || item.agentSessionId === input.sessionId));
  return { ...queryConversations(items, input), latestConversationAtByAgent: latestAgentConversationTimes(items) };
}

export function listDesktopConversations(
  input: {
    channel: DesktopConversationChannel;
    limit?: number;
    cursor?: string | null;
    query?: string;
    botId?: string;
    isActive?: (conversationId: string) => boolean;
  },
  ctx: DesktopConversationQueryContext = runtimeQueryContext()
): { items: DesktopConversationItem[]; nextCursor: string | null; hasMore: boolean } {
  const effective = input.isActive ? { ...ctx, isActive: input.isActive } : ctx;
  // Plain enumeration stays metadata-only. A caller that still passes a query
  // here is searching, so it keeps the preview-backed path rather than silently
  // degrading to title-only matching.
  const hasQuery = Boolean(input.query && input.query.trim());
  const items = collectItems(effective, input.channel, hasQuery);
  return queryConversations(items, {
    limit: input.limit,
    cursor: input.cursor,
    query: input.query,
    botId: input.botId
  });
}

/**
 * Renames a Web conversation from the desktop sidebar. Only Web sessions are
 * writable here — external channels are read-only mirrors. The owning
 * `externalUserId` is resolved from the Web index by session id, so the
 * caller only needs the session id. Returns the sanitized title, or `null`
 * if the session is not a known Web conversation.
 */
export function renameDesktopConversation(sessionId: string, title: string): { title: string } | null {
  const sessions = getRuntime().sessions;
  const owner = sessions.getWebConversationOwner(sessionId);
  if (!owner) return null;
  const room = getRoomStore().get(sessionId);
  if (room) {
    getRoomService().update(sessionId, { title, agentIds: room.participants.filter(p => p.active).map(p => p.agentId), primaryAgentId: room.primaryAgentId, permissionMode: room.permissionMode });
    return { title: getRoomStore().get(sessionId)!.title };
  }
  const conversation = sessions.renameConversation(sessionId, "web", owner, title);
  return conversation ? { title: conversation.title } : null;
}

/**
 * Deletes a Web conversation from the desktop sidebar (Web-only, same
 * ownership resolution as {@link renameDesktopConversation}). The shared
 * lifecycle also rejects running sessions and removes their Agent context.
 */
export function deleteDesktopConversation(sessionId: string): WebSessionDeletionResult {
  if (getRoomStore().get(sessionId)) {
    if (getRoomService().isBusy(sessionId)) return "running";
    getRoomService().delete(sessionId);
    return "deleted";
  }
  return deleteWebSession({ conversationId: sessionId });
}

function normalizeRunStatus(status: string): DesktopSessionRunStatus {
  if (status === "running") return "running";
  if (status === "waiting_for_approval") return "waiting_for_approval";
  if (status === "recovery_review") return "recovery_review";
  if (status === "completed") return "completed";
  if (status === "aborted") return "aborted";
  return "failed";
}

export interface DesktopSessionRunsDeps {
  orchestrator?: Pick<TurnOrchestrator, "cleanupOrphanedWaitingApprovals" | "listActiveRunRows">;
  pendingApprovalSessionIds?: ReadonlySet<string>;
  sessions?: Pick<SessionStore, "getWebConversationOwner">;
  now?: Date;
  waitingGraceMs?: number;
}

/**
 * Lists active session runs (running / waiting-for-approval) from the runtime
 * `runs` table, cross-referenced with both ApprovalBroker and HostBashStore
 * pending requests (plan §11.3, pitfall #12). Orphaned `waiting_for_approval`
 * rows whose approval has expired or disappeared are reconciled to `failed`
 * before projection, and automation task sessions (`t-*`/`task-*`) are
 * excluded (pitfall #1) so they never trigger desktop reconnect loops.
 */
export function listDesktopSessionRuns(deps: DesktopSessionRunsDeps = {}): { runs: DesktopSessionRun[] } {
  let pendingSessions: Set<string>;
  if (deps.pendingApprovalSessionIds) {
    pendingSessions = new Set(deps.pendingApprovalSessionIds);
  } else {
    pendingSessions = new Set<string>();
    for (const request of getApprovalBroker().listPendingRequests()) {
      if (request.sessionId) pendingSessions.add(request.sessionId);
    }
    for (const request of getHostBashStore().listPending()) {
      if (request.sessionId) pendingSessions.add(request.sessionId);
    }
  }

  const orchestrator = deps.orchestrator ?? getTurnOrchestrator();
  let rows: ReturnType<TurnOrchestrator["listActiveRunRows"]> = [];
  try {
    orchestrator.cleanupOrphanedWaitingApprovals({
      activeApprovalSessionIds: pendingSessions,
      now: deps.now,
      graceMs: deps.waitingGraceMs ?? 30_000
    });
    rows = orchestrator.listActiveRunRows();
  } catch {
    return { runs: [] };
  }

  const sessions = deps.sessions ?? getRuntime().sessions;
  const runs: DesktopSessionRun[] = [];
  for (const row of rows) {
    if (isTaskSessionId(row.session_id)) continue;
    const owner = sessions.getWebConversationOwner(row.session_id);
    const profileId = owner ? parseWebProfileId(owner) : "";
    const status = normalizeRunStatus(row.status);
    runs.push({
      profileId,
      sessionId: row.session_id,
      runId: row.id,
      status,
      startedAt: row.started_at,
      waitingApproval: pendingSessions.has(row.session_id) || status === "waiting_for_approval",
      errorCode: row.error ?? null
    });
  }

  return { runs };
}

/**
 * Resolves the filesystem path where a session file is stored.
 * Handles Project sessions, Web sessions, and External channel sessions.
 */
export function resolveDesktopSessionFilePath(sessionId: string, projectId?: string): string | null {
  const cleanSessionId = String(sessionId ?? "").trim();
  if (!cleanSessionId) return null;

  const external = decodeExternalSessionId(cleanSessionId);
  if (external) {
    const root = TASK_CHANNEL_ROOTS.find((entry) => entry.channel === external.channel);
    if (!root) return null;
    const location = listAgentSessions(config.dataDir, { channel: external.channel, botId: external.botId, chatId: external.chatId }).find(item => item.sessionId === external.sessionId);
    if (!location) return null;
    const contexts = location.contextsDir;
    const jsonl = path.join(contexts, `${external.sessionId}.jsonl`);
    const json = path.join(contexts, `${external.sessionId}.json`);
    if (fs.existsSync(jsonl)) return jsonl;
    if (fs.existsSync(json)) return json;
    return jsonl;
  }

  const sessions = getRuntime().sessions;
  return sessions.getSessionFilePath(cleanSessionId, projectId);
}

/** Resolves the containing directory of an existing session's record file. */
export function resolveDesktopSessionDirectoryPath(sessionId: string, projectId?: string): string | null {
  const filePath = resolveDesktopSessionFilePath(sessionId, projectId);
  return filePath ? path.dirname(filePath) : null;
}

/**
 * Opens the session record directory, or reveals its file in macOS Finder.
 * File targets use `open -R` to select the record.
 * If the file does not exist yet but its containing directory exists, the directory will be opened.
 */
export function revealDesktopSessionPath(sessionId: string, projectId?: string, target: "file" | "directory" = "file"): { ok: boolean; path?: string; error?: string } {
  const filePath = target === "directory" ? resolveDesktopSessionDirectoryPath(sessionId, projectId) : resolveDesktopSessionFilePath(sessionId, projectId);
  if (!filePath) {
    return { ok: false, error: "Session file path not found" };
  }
  if (!revealSupported()) {
    return { ok: false, path: filePath, error: "Revealing files is only supported on macOS." };
  }

  const targetToReveal = fs.existsSync(filePath)
    ? filePath
    : fs.existsSync(path.dirname(filePath))
      ? path.dirname(filePath)
      : null;

  if (targetToReveal) {
    revealAbsolutePath(targetToReveal, target === "directory" ? "open" : "reveal");
    return { ok: true, path: filePath };
  }
  return { ok: false, path: filePath, error: "Session location does not exist" };
}
