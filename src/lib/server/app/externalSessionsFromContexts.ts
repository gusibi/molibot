import { decodePiToolDetails } from "$lib/server/agent/durable/piToolResult.js";
import { resolveAgentFileReference } from "$lib/server/sessions/agentFileReferences.js";
import { findAgentSession, listAgentSessions } from "$lib/server/sessions/agentStorage.js";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { parseSessionEntries } from "$lib/server/agent/session/session.js";
import { isTaskSessionId } from "$lib/server/agent/session/ids.js";
import type { SessionFileEntry, SessionMessageEntry } from "$lib/server/agent/session/session.js";
import {
  contentText,
  deriveSessionDisplayMetadata,
  isBackgroundJobUpdatePrompt,
  isEventPromptSession,
  messageContent,
  readSessionMetadataFile,
  writeSessionDisplayMetadata,
  writeSessionOriginMetadata,
  type SessionDisplayMetadata
} from "$lib/server/agent/session/metadata.js";
import { TASK_CHANNEL_ROOTS } from "$lib/server/agent/commands/taskChannels.js";
import type { ExternalSessionEntry } from "$lib/server/app/desktopExternalSessions.js";
import type { Channel, Conversation, ConversationMessage, ConversationAttachment } from "$lib/shared/types/message.js";
import { mediaTypeFromName, mimeFromFilename } from "$lib/shared/filePreview.js";
import { isAuthorizedConversationSource, type AuthorizedConversationSource } from "$lib/server/sessions/conversationAuthorization.js";
import { retentionCapabilities } from "$lib/server/sessions/retentionPolicy.js";

/**
 * Read-only projection of external-channel conversations from the Agent
 * runtime's `contexts/` store, replacing the retired legacy `sessions/` flat
 * store as the source for the Desktop "External sessions" viewer.
 *
 * Each visible Agent session (`contexts/<sessionId>.jsonl` under
 * `<dataRoot>/<channelDir>/bots/<botId>/<chatId>/`) becomes one external
 * session. Identity is carried in an opaque base64url id so the Desktop can
 * round-trip it through the list → detail endpoints without knowing the
 * underlying tuple. The synthetic `externalUserId`
 * (`bot:<botId>:chat:<chatId>:<sessionId>`) preserves the shape that
 * `parseBotInstanceId()` reads to recover Bot identity for grouping.
 *
 * Lives in the shared app layer. Transcripts remain read-only; derived display
 * metadata and fixed Agent ownership are persisted alongside them.
 */

export interface ExternalSessionRef {
  channel: Channel;
  botId: string;
  chatId: string;
  sessionId: string;
}

/** Path segments are decoded from an opaque id, so guard against traversal. */
function isSafeSegment(value: string): boolean {
  return /^[a-zA-Z0-9._\-@:+%]+$/.test(value) && !value.includes("..");
}

function sessionKey(ref: ExternalSessionRef): string {
  return `bot:${ref.botId}:chat:${ref.chatId}:${ref.sessionId}`;
}

export function encodeExternalSessionId(ref: ExternalSessionRef): string {
  return Buffer.from(JSON.stringify(ref), "utf8").toString("base64url");
}

export function decodeExternalSessionId(id: string): ExternalSessionRef | null {
  try {
    const parsed = JSON.parse(Buffer.from(id, "base64url").toString("utf8")) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const { channel, botId, chatId, sessionId } = parsed;
    if (
      typeof channel !== "string" ||
      typeof botId !== "string" ||
      typeof chatId !== "string" ||
      typeof sessionId !== "string"
    ) {
      return null;
    }
    if (!isSafeSegment(botId) || !isSafeSegment(chatId) || !isSafeSegment(sessionId)) return null;
    return { channel: channel as Channel, botId, chatId, sessionId };
  } catch {
    return null;
  }
}

function channelDir(channel: Channel): string | null {
  return TASK_CHANNEL_ROOTS.find((root) => root.channel === channel)?.dir ?? null;
}

/**
 * Lists session ids present in a `contexts/` directory. Mirrors
 * `MomRuntimeStore.listSessions` but is strictly read-only (no dir/file
 * creation): a `.json`/`.jsonl` pair collapses to one id; `.meta.json`
 * sidecars are excluded.
 */
function listContextSessionIds(contextsDir: string): string[] {
  if (!existsSync(contextsDir)) return [];
  const ids = new Set<string>();
  for (const name of readdirSync(contextsDir)) {
    if (!name.endsWith(".json") && !name.endsWith(".jsonl")) continue;
    const base = name.replace(/\.(json|jsonl)$/, "");
    if (!base || base.endsWith(".meta")) continue;
    ids.add(base);
  }
  return [...ids].sort();
}

function readEntries(contextsDir: string, sessionId: string, tailBytesCap?: number): SessionFileEntry[] {
  const file = join(contextsDir, `${sessionId}.jsonl`);
  if (!existsSync(file)) return [];
  try {
    const size = statSync(file).size;
    if (tailBytesCap && tailBytesCap > 0 && size > tailBytesCap) {
      // Display read of an oversized transcript: parse only the newest
      // `tailBytesCap` bytes so one huge session cannot pin the event loop.
      // The first tail line is dropped - it is a byte-cut partial line.
      const buffer = Buffer.alloc(tailBytesCap);
      const fd = openSync(file, "r");
      try {
        readSync(fd, buffer, 0, tailBytesCap, size - tailBytesCap);
      } finally {
        closeSync(fd);
      }
      let text = buffer.toString("utf8");
      const firstNewline = text.indexOf("\n");
      text = firstNewline >= 0 ? text.slice(firstNewline + 1) : "";
      return parseSessionEntries(text);
    }
    return parseSessionEntries(readFileSync(file, "utf8"));
  } catch {
    return [];
  }
}

function messageEntriesOf(entries: SessionFileEntry[]): SessionMessageEntry[] {
  return entries.filter((entry): entry is SessionMessageEntry => entry.type === "message");
}

function buildConversation(ref: ExternalSessionRef, entries: SessionFileEntry[]): Conversation {
  const display = deriveSessionDisplayMetadata(entries);
  return conversationFromDisplay(ref, display);
}

/** Builds the list-facing Conversation from already-derived display metadata. */
function conversationFromDisplay(ref: ExternalSessionRef, display: SessionDisplayMetadata): Conversation {
  return {
    id: encodeExternalSessionId(ref),
    channel: ref.channel,
    externalUserId: sessionKey(ref),
    title: display.title,
    createdAt: display.createdAt,
    updatedAt: display.updatedAt,
    ...(display.lastAssistantAt || (display.hasMessages && display.updatedAt)
      ? { lastAssistantAt: display.lastAssistantAt || display.updatedAt }
      : {})
  };
}

/**
 * Recovers generated media (image/video/speech tool outputs) from a toolResult message
 * as displayable attachments. Generation tools persist file references in
 * toolResult `details` (`filePath`/`videoPath`), rather than `message.attachments`. Without this, generated media would never
 * surface in the external transcript. `local` is the path relative to the session
 * workspace so it matches the file-panel scan in `+/api/web/files`.
 */
function extractGeneratedAttachments(message: AgentMessage, workspaceDir: string): ConversationAttachment[] {
  const record = message as { role?: string; toolName?: string; details?: unknown };
  if (record.role !== "toolResult") return [];
  const details = decodePiToolDetails(record.details as Parameters<typeof decodePiToolDetails>[0]).details;
  if (!details || typeof details !== "object") return [];
  const detailRecord = details as { filePath?: unknown; videoPath?: unknown };
  const pickFile = (value: unknown): string | undefined => {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed || undefined;
  };
  let filePath: string | undefined;
  let mediaType: "image" | "video" | "audio" | undefined;
  if (record.toolName === "imageGenerate") {
    filePath = pickFile(detailRecord.filePath);
    mediaType = "image";
  } else if (record.toolName === "videoGenerate") {
    filePath = pickFile(detailRecord.videoPath) ?? pickFile(detailRecord.filePath);
    mediaType = "video";
  } else if (record.toolName === "ttsGenerate") {
    filePath = pickFile(detailRecord.filePath);
    mediaType = "audio";
  }
  if (!filePath || !mediaType) return [];
  const resolved = resolveAgentFileReference(workspaceDir, filePath);
  const rel = relative(workspaceDir, resolved);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return [];
  return [{ original: basename(resolved), local: rel, mediaType }];
}

/**
 * Recovers user-sent attachments from the `<channel_attachments>` block embedded
 * in persisted user-message text. External channels (Feishu/Telegram/Weixin/QQ)
 * never persist `message.attachments`; instead the inbound attachment paths are
 * folded into the prompt text (see `appendAttachmentBlock`). Without this, user-
 * sent images could not be previewed inline in the external transcript. `local`
 * is the path relative to the session workspace so it matches the Files-pane scan.
 * Returns the extracted attachments plus the display text with the block stripped.
 */
function extractChannelAttachments(content: string, workspaceDir: string): {
  attachments: ConversationAttachment[];
  displayContent: string;
} {
  const match = content.match(/<channel_attachments>\n?([\s\S]*?)<\/channel_attachments>/);
  if (!match) return { attachments: [], displayContent: content };
  const attachments: ConversationAttachment[] = [];
  for (const line of match[1].split("\n")) {
    const candidate = line.trim();
    if (!candidate || !isAbsolute(candidate)) continue;
    const resolved = resolveAgentFileReference(workspaceDir, candidate);
    const rel = relative(workspaceDir, resolved);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) continue;
    attachments.push({
      original: basename(resolved),
      local: rel,
      mediaType: mediaTypeFromName(resolved),
      mimeType: mimeFromFilename(resolved) ?? undefined
    });
  }
  const displayContent = content
    .replace(/\n*<channel_attachments>[\s\S]*?<\/channel_attachments>\n*/g, "")
    .trim();
  return { attachments, displayContent };
}

/** Converts the pi usage record (input/output/cacheRead/cacheWrite) to the shared ledger shape. */
function entryUsage(message: AgentMessage): ConversationMessage["usage"] {
  const usage = (message as AgentMessage & { usage?: Record<string, unknown> }).usage ?? {};
  const inputTokens = Number(usage.input ?? 0);
  const outputTokens = Number(usage.output ?? 0);
  const cacheReadTokens = Number(usage.cacheRead ?? 0);
  const cacheWriteTokens = Number(usage.cacheWrite ?? 0);
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens: Number(usage.totalTokens ?? inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens)
  };
}

function buildMessages(ref: ExternalSessionRef, entries: SessionFileEntry[], workspaceDir: string): ConversationMessage[] {
  const conversationId = encodeExternalSessionId(ref);
  const messages: ConversationMessage[] = [];
  let pendingAttachments: ConversationAttachment[] = [];
  for (const entry of messageEntriesOf(entries)) {
    const role = entry.message.role;
    if (role === "toolResult") {
      const generated = extractGeneratedAttachments(entry.message, workspaceDir);
      if (generated.length) pendingAttachments = [...pendingAttachments, ...generated];
      continue;
    }
    if (role !== "user" && role !== "assistant") continue;
    const content = contentText(messageContent(entry.message));
    if (role === "user" && isBackgroundJobUpdatePrompt(content)) continue;

    const attachments: ConversationAttachment[] = [];
    const messageAttachments = (
      entry.message as {
        attachments?: Array<{
          original: string;
          local: string;
          mediaType?: ConversationAttachment["mediaType"];
          mimeType?: string;
          size?: number;
          isImage?: boolean;
          isAudio?: boolean;
        }>;
      }
    ).attachments;
    if (Array.isArray(messageAttachments)) {
      for (const att of messageAttachments) {
        attachments.push({
          original: att.original,
          local: att.local,
          mediaType: att.mediaType || (att.isImage ? "image" : (att.isAudio ? "audio" : "file")),
          mimeType: att.mimeType,
          size: att.size
        });
      }
    }
    let displayContent = content;
    if (role === "user") {
      const { attachments: channelAttachments, displayContent: stripped } = extractChannelAttachments(content, workspaceDir);
      if (channelAttachments.length) {
        attachments.push(...channelAttachments);
        displayContent = stripped;
      }
    }
    if (role === "assistant" && pendingAttachments.length) {
      attachments.push(...pendingAttachments);
      pendingAttachments = [];
    }

    const status = entry.message as { stopReason?: string; errorMessage?: string };
    const hasStatus = role === "assistant" && ["error", "aborted", "stop", "waiting_for_approval"].includes(status.stopReason ?? "");
    if (!displayContent.trim() && attachments.length === 0 && !hasStatus) continue;

    messages.push({
      id: entry.id,
      traceRunIds: entry.runId ? [entry.runId] : undefined,
      conversationId,
      role,
      content: displayContent,
      ...(role === "assistant" && status.stopReason ? { stopReason: status.stopReason } : {}),
      ...(role === "assistant" && status.errorMessage ? { errorMessage: status.errorMessage } : {}),
      // Usage and the context snapshot ride on assistant rows so the desktop
      // context-window panel reads external transcripts exactly like web ones.
      ...(role === "assistant" ? { usage: entryUsage(entry.message) } : {}),
      ...(role === "assistant" && entry.contextBreakdown ? { contextBreakdown: entry.contextBreakdown } : {}),
      createdAt: entry.timestamp,
      attachments: attachments.length > 0 ? attachments : undefined,
      retention: entry.retention
    });
  }
  if (pendingAttachments.length) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant") {
        messages[i].attachments = [...(messages[i].attachments ?? []), ...pendingAttachments];
        break;
      }
    }
  }
  return messages;
}

interface ContextSessionRef {
  channel: Channel;
  botId: string;
  chatId: string;
  contextsDir: string;
  sessionId: string;
  metadata?: import("$lib/server/agent/session/metadata.js").SessionMetadataFile;
}

const PREVIEW_TAIL_BYTES_CAP = 64 * 1024;

/** Enumerates every session file present under the channel bot workspaces. */
function listContextSessions(root: string): ContextSessionRef[] {
  return listAgentSessions(root).filter(item => item.source.channel !== "web").map(item => ({
    channel: item.source.channel as Channel, botId: item.source.botId, chatId: item.source.chatId,
    contextsDir: item.contextsDir, sessionId: item.sessionId, metadata: item.metadata
  }));
}

function resolveContextSessionById(root: string, id: string): ContextSessionRef | null {
  const ref = decodeExternalSessionId(id);
  if (!ref) return null;
  const located = findAgentSession(root, ref.sessionId, { channel: ref.channel, botId: ref.botId, chatId: ref.chatId });
  if (located) {
    return {
      channel: ref.channel,
      botId: ref.botId,
      chatId: ref.chatId,
      contextsDir: located.contextsDir,
      sessionId: ref.sessionId,
      metadata: located.metadata
    };
  }
  const fallback = findContextSession(root, ref);
  if (!fallback) return null;
  return {
    channel: ref.channel,
    botId: ref.botId,
    chatId: ref.chatId,
    contextsDir: fallback.contextsDir,
    sessionId: ref.sessionId
  };
}

function previewFromMessageEntries(messageEntries: SessionMessageEntry[]): string {
  const lastMessage = [...messageEntries].reverse().find((message) => {
    if (message.message.role !== "user" && message.message.role !== "assistant") return false;
    if (!retentionCapabilities(message.retention).searchable) return false;
    const content = contentText(messageContent(message.message));
    return !(message.message.role === "user" && isBackgroundJobUpdatePrompt(content));
  });
  return lastMessage
    ? contentText(messageContent(lastMessage.message)).replace(/\s+/g, " ").trim().slice(0, 300)
    : "";
}

function authorizedForContext(
  ref: Pick<ContextSessionRef, "channel" | "botId" | "chatId">,
  authorizedSources?: AuthorizedConversationSource[]
): boolean {
  if (!authorizedSources) return true;
  return authorizedSources.some((source) => isAuthorizedConversationSource(source, {
    botId: ref.botId,
    channel: ref.channel,
    chatId: ref.chatId,
    purpose: "chat"
  }));
}

/**
 * Content-reading enumeration of external sessions. Reuses sidecar display
 * metadata (`latestPreview`) when available and falls back to a bounded tail
 * read so huge transcripts do not pin the event loop just to render a preview.
 */
export function listExternalSessionsFromContexts(
  dataRoot: string,
  authorizedSources?: AuthorizedConversationSource[],
  sessionIds?: ReadonlySet<string>
): ExternalSessionEntry[] {
  const root = resolve(dataRoot);
  const out: ExternalSessionEntry[] = [];
  const candidates: ContextSessionRef[] = sessionIds
    ? [...sessionIds].map((id) => resolveContextSessionById(root, id)).filter((item): item is ContextSessionRef => item !== null)
    : listContextSessions(root);
  for (const entry of candidates) {
    if (isTaskSessionId(entry.sessionId)) continue;
    const metadata = entry.metadata ?? readSessionMetadataFile(entry.contextsDir, entry.sessionId);
    if (metadata?.origin === "automation") continue;
    if (!authorizedForContext(entry, authorizedSources)) continue;
    const ref: ExternalSessionRef = {
      channel: entry.channel,
      botId: entry.botId,
      chatId: entry.chatId,
      sessionId: entry.sessionId
    };
    const display = metadata?.display;
    if (display && typeof display.latestPreview === "string") {
      if (!display.hasMessages || display.eventPrompt) continue;
      const conversation = { ...conversationFromDisplay(ref, display), agentId: metadata?.agentId };
      out.push({ conversation, channel: entry.channel, externalUserId: conversation.externalUserId, preview: display.latestPreview });
      continue;
    }
    const tailEntries = readEntries(entry.contextsDir, entry.sessionId, PREVIEW_TAIL_BYTES_CAP);
    const tailMessages = messageEntriesOf(tailEntries);
    if (display) {
      if (!display.hasMessages || display.eventPrompt) continue;
      let preview = previewFromMessageEntries(tailMessages);
      if (!preview && tailMessages.length === 0) {
        const fullEntries = readEntries(entry.contextsDir, entry.sessionId);
        preview = previewFromMessageEntries(messageEntriesOf(fullEntries));
      }
      const conversation = { ...conversationFromDisplay(ref, display), agentId: metadata?.agentId };
      out.push({ conversation, channel: entry.channel, externalUserId: conversation.externalUserId, preview });
      continue;
    }
    const entries = readEntries(entry.contextsDir, entry.sessionId);
    if (isEventPromptSession(entries)) continue;
    const messageEntries = messageEntriesOf(entries);
    if (messageEntries.length === 0) continue;
    const conversation = { ...buildConversation(ref, entries), agentId: metadata?.agentId };
    const preview = previewFromMessageEntries(messageEntries);
    out.push({ conversation, channel: entry.channel, externalUserId: conversation.externalUserId, preview });
  }
  return out;
}

/**
 * Lightweight enumeration for the ordinary App lists: reads only the Session
 * metadata sidecar per Session, never the Agent Context transcript. Sessions
 * with no derived metadata are omitted here — the explicit
 * {@link rebuildExternalSessionMetadata} backfill is what materializes metadata
 * for Sessions that predate it, so listing never silently falls back to a full
 * transcript scan.
 */
export function listExternalSessionMetaFromContexts(
  dataRoot: string,
  authorizedSources?: AuthorizedConversationSource[]
): ExternalSessionEntry[] {
  const root = resolve(dataRoot);
  const out: ExternalSessionEntry[] = [];
  for (const entry of listContextSessions(root)) {
    if (isTaskSessionId(entry.sessionId)) continue;
    const metadata = entry.metadata ?? readSessionMetadataFile(entry.contextsDir, entry.sessionId);
    if (metadata?.origin === "automation") continue;
    const display = metadata?.display;
    if (!display?.hasMessages || display.eventPrompt) continue;
    if (!authorizedForContext(entry, authorizedSources)) continue;
    const ref: ExternalSessionRef = {
      channel: entry.channel,
      botId: entry.botId,
      chatId: entry.chatId,
      sessionId: entry.sessionId
    };
    const conversation = { ...conversationFromDisplay(ref, display), agentId: metadata?.agentId };
    out.push({ conversation, channel: entry.channel, externalUserId: conversation.externalUserId });
  }
  return out;
}

/**
 * One-time derived-index build: parses Sessions that have no display metadata
 * yet and writes it into their sidecar. Meant to run outside list requests
 * (startup maintenance), so the ordinary list query stays metadata-only. The
 * Session log writer keeps metadata current from then on.
 */
export function rebuildExternalSessionMetadata(dataRoot: string): { scanned: number; rebuilt: number } {
  const root = resolve(dataRoot);
  let scanned = 0;
  let rebuilt = 0;
  for (const entry of listContextSessions(root)) {
    scanned += 1;
    if (readSessionMetadataFile(entry.contextsDir, entry.sessionId)?.display) continue;
    const entries = readEntries(entry.contextsDir, entry.sessionId);
    writeSessionDisplayMetadata(entry.contextsDir, entry.sessionId, deriveSessionDisplayMetadata(entries));
    rebuilt += 1;
  }
  return { scanned, rebuilt };
}

/** Final run receipts can explain a missing reply, but cannot manufacture reply content. */
function applyExternalRunStatuses(ref: ExternalSessionRef, messages: ConversationMessage[], workspaceDir: string): ConversationMessage[] {
  const file = join(workspaceDir, "run-summaries.jsonl");
  const runIds = new Set(messages.flatMap(message => message.traceRunIds ?? []));
  if (!runIds.size || !existsSync(file)) return messages;
  const summaries = new Map<string, Record<string, unknown>>();
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    try {
      const row = JSON.parse(line) as Record<string, unknown>;
      const source = row.source as { channel?: string; botId?: string; chatId?: string } | undefined;
      if (typeof row.runId === "string" && runIds.has(row.runId) && row.sessionId === ref.sessionId
        && source?.channel === ref.channel && source.botId === ref.botId && source.chatId === ref.chatId) summaries.set(row.runId, row);
    } catch { /* Ignore malformed log lines. */ }
  }
  const lastIndex = new Map<string, number>();
  messages.forEach((message, index) => { for (const id of message.traceRunIds ?? []) lastIndex.set(id, index); });
  return messages.flatMap((message, index) => {
    const id = message.traceRunIds?.at(-1);
    const summary = id ? summaries.get(id) : undefined;
    if (!id || !summary || lastIndex.get(id) !== index || typeof summary.stopReason !== "string"
      || !["stop", "error", "aborted", "waiting_for_approval"].includes(summary.stopReason)) return [message];
    const status = { stopReason: summary.stopReason, ...(typeof summary.errorMessage === "string" ? { errorMessage: summary.errorMessage } : {}) };
    if (message.role === "assistant") return [{ ...message, ...status }];
    return [message, { id: `run-status:${id}`, conversationId: message.conversationId, role: "assistant" as const,
      content: "", createdAt: typeof summary.createdAt === "string" ? summary.createdAt : message.createdAt,
      traceRunIds: [id], ...status }];
  });
}

/**
 * Reads a single external session's transcript by its opaque id. Returns null
 * for malformed ids, unknown channels, or a missing session file so callers can
 * surface a clean 404.
 */
export function readExternalTranscriptFromContexts(
  dataRoot: string,
  id: string
): { conversation: Conversation; messages: ConversationMessage[] } | null {
  const ref = decodeExternalSessionId(id);
  if (!ref) return null;
  const dir = channelDir(ref.channel);
  if (!dir) return null;
  const location = listAgentSessions(dataRoot, { channel: ref.channel, botId: ref.botId, chatId: ref.chatId }).find(item => item.sessionId === ref.sessionId)
    ?? findContextSession(dataRoot, ref);
  if (!location) return null;
  const contextsDir = location.contextsDir;
  const workspaceDir = location.workspaceDir ?? dirname(contextsDir);
  const file = join(contextsDir, `${ref.sessionId}.jsonl`);
  if (!existsSync(file)) return null;
  const entries = readEntries(contextsDir, ref.sessionId, 16 * 1024 * 1024);
  return {
    conversation: { ...buildConversation(ref, entries), agentId: readSessionMetadataFile(contextsDir, ref.sessionId)?.agentId },
    messages: applyExternalRunStatuses(ref, buildMessages(ref, entries, workspaceDir), workspaceDir)
  };
}

/** Owner attribution never grants execution permission to an external mirror. */
export function claimExternalSessionAgent(dataRoot: string, id: string, agentId: string): Conversation {
  const ref = decodeExternalSessionId(id);
  const transcript = readExternalTranscriptFromContexts(dataRoot, id);
  if (!ref || !transcript) throw new Error("External Session not found");
  if (transcript.conversation.projectId) throw new Error("Project ownership is separate");
  const target = String(agentId ?? "").trim();
  if (!target) throw new Error("agentId is required");
  if (transcript.conversation.agentId && transcript.conversation.agentId !== target) throw new Error("Session Agent is immutable");
  if (transcript.conversation.agentId !== target) {
    const location = findContextSession(dataRoot, ref);
    if (!location) throw new Error("External Session not found");
    writeSessionOriginMetadata(location.contextsDir, ref.sessionId, { agentId: target });
  }
  return { ...transcript.conversation, agentId: target };
}

/**
 * Owner-initiated deletion of an external Session's Agent Context projection
 * (`.jsonl`/`.json` transcript plus the `.meta.json` sidecar). Missing files
 * count as success so purge retries stay idempotent. Session workspaces,
 * generated artifacts and saved memories are never reachable from here.
 */
export function deleteExternalContextFromContexts(dataRoot: string, id: string): void {
  const ref = decodeExternalSessionId(id);
  if (!ref) return;
  const location = listAgentSessions(dataRoot, { channel: ref.channel, botId: ref.botId, chatId: ref.chatId })
    .find(item => item.sessionId === ref.sessionId)
    ?? findContextSession(dataRoot, ref);
  if (!location) return;
  for (const suffix of ["jsonl", "json", "meta.json"]) {
    rmSync(join(location.contextsDir, `${ref.sessionId}.${suffix}`), { force: true });
  }
}

/**
 * Locates a Session under the physical Agent workspaces without requiring that
 * ownership already exists; an unassigned legacy Session has a `source` but no
 * `agentId`, so `listAgentSessions` deliberately skips it.
 */
function findContextSession(dataRoot: string, ref: ExternalSessionRef): { contextsDir: string; workspaceDir?: string } | undefined {
  const base = join(resolve(dataRoot), "sessions");
  if (!existsSync(base)) return undefined;
  for (const dir of readdirSync(base, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const contextsDir = join(base, dir.name, "contexts");
    if (!existsSync(contextsDir)) continue;
    if (!existsSync(join(contextsDir, `${ref.sessionId}.jsonl`)) && !existsSync(join(contextsDir, `${ref.sessionId}.json`))) continue;
    const meta = readSessionMetadataFile(contextsDir, ref.sessionId);
    if (meta?.source?.channel !== ref.channel || meta.source.botId !== ref.botId || meta.source.chatId !== ref.chatId) continue;
    return { contextsDir, workspaceDir: join(base, dir.name) };
  }
  return undefined;
}
