import { restoreImageEntries, restoreImageSnapshot, serializeImageEntries, sessionImagesDir, writeImageSnapshot } from "./sessionImages.js";
import { resolveAgentFileReference, readAgentRunSummaries } from "$lib/server/sessions/agentFileReferences.js";
import { agentWorkspaceDir, channelDataDir, isAgentWorkspace, findAgentSession, listAgentSessions, readActiveRoute, writeActiveRoute, type SessionSource } from "$lib/server/sessions/agentStorage.js";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { RuntimeThinkingLevel } from "$lib/server/settings/index.js";
import { RUNTIME_THINKING_LEVELS, sanitizeRuntimeThinkingLevel, type RuntimeThinkingSelection } from "$lib/server/settings/index.js";
import type { FileAttachment, LoggedMessage } from "$lib/server/agent/core/types.js";
import { parseRunDetailEntries, type RunDetailEntry } from "$lib/server/agent/session/runDetail.js";
import {
  buildMessagesFromSessionEntries,
  sessionEntryMessage,
  type BuildMessagesOptions,
  createCompactionSummaryMessage,
  createEntryId,
  createSessionHeader,
  isSameMessage,
  parseSessionEntries,
  serializeSessionEntries,
  type SessionHeaderEntry,
  type SessionEntry,
  type SessionFileEntry,
  type SessionMessageEntry,
  type SessionRuntimeEventEntry,
  type SessionContextSnapshot
} from "$lib/server/agent/session/session.js";
import {
  resolveDataRootFromWorkspacePath,
  resolveGlobalSkillsDirFromWorkspacePath,
  resolveMemoryRootFromWorkspacePath,
  resolveWorkspaceRelativeFromWorkspacePath
} from "$lib/server/agent/session/workspace.js";
import { estimateContextTokens, resolveContextTokens } from "$lib/server/agent/session/compaction.js";
import {
  deriveSessionDisplayMetadata,
  readSessionOriginMetadata,
  writeSessionDisplayMetadata,
  writeSessionOriginMetadata
} from "$lib/server/agent/session/metadata.js";
import type { SessionOriginMetadata } from "$lib/server/agent/session/metadata.js";
import { createRuntimeSessionId, isTaskSessionId } from "$lib/server/agent/session/ids.js";
import type { TurnRetentionPolicy } from "$lib/server/sessions/retentionPolicy.js";
import { PERMISSION_MODES, type PermissionMode } from "$lib/server/agent/permissions/decidePermission.js";

function ensureDir(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

export interface SessionUsageSnapshot {
  runCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
}

export interface SessionStatusSnapshot {
  messageCount: number;
  estimatedContextTokens: number;
  compactionCount: number;
  latestCompaction?: {
    timestamp: string;
    tokensBefore: number;
    tokensAfter: number;
    summarizedMessages: number;
    reason: "threshold" | "manual";
  };
  usage: SessionUsageSnapshot;
}

/**
 * Opaque, session-scoped marker of a point in the persisted session log.
 * Produced by {@link MomRuntimeStore.createContextCheckpoint} and consumed by
 * {@link MomRuntimeStore.restoreContextCheckpoint} to undo a failed model
 * attempt's persisted steps.
 */
export interface SessionContextCheckpoint {
  sessionId: string;
  bodyEntryCount: number;
}

export interface IdleCompactionCandidateInfo {
  exists: boolean;
  lastActivityMs: number;
  messagesSinceCompaction: number;
  estimatedContextTokens: number;
}

export type { SessionOriginMetadata } from "$lib/server/agent/session/metadata.js";

export function taskArchiveSessionId(taskId: string): string | undefined {
  const stableTaskId = String(taskId ?? "").trim();
  if (!stableTaskId) return undefined;
  const digest = createHash("sha256").update(stableTaskId).digest("hex").slice(0, 16);
  return `t-archive-${digest}`;
}

export class MomRuntimeStore {
  private readonly dedupe = new Map<string, number>();
  private readonly defaultSessionId = "default";
  private readonly thinkingLevels = new Set<string>(RUNTIME_THINKING_LEVELS);

  constructor(private readonly workspaceDir: string, private readonly scope?: {
    source: Pick<SessionSource, "channel" | "botId">;
    getAgentId?: () => string;
  }) {
    ensureDir(this.workspaceDir);
    ensureDir(this.getGlobalSkillsDir());
    // Keep bot-scoped skills in place for channel bot workspaces.
    if (!this.isBotWorkspace() && !isAgentWorkspace(this.workspaceDir)) {
      this.migrateLegacyWorkspaceSkills();
    }
  }

  private isBotWorkspace(): boolean {
    const normalized = resolve(this.workspaceDir).replace(/\\/g, "/");
    return /\/moli-[^/]+\/bots\/[^/]+$/.test(normalized);
  }

  getDataRoot(): string {
    return resolveDataRootFromWorkspacePath(this.workspaceDir);
  }

  private getGlobalSkillsDir(): string {
    return resolveGlobalSkillsDirFromWorkspacePath(this.workspaceDir);
  }

  private migrateLegacyWorkspaceSkills(): void {
    const legacyDir = join(this.workspaceDir, "skills");
    const globalDir = this.getGlobalSkillsDir();
    if (!existsSync(legacyDir) || resolve(legacyDir) === resolve(globalDir)) return;

    try {
      const entries = readdirSync(legacyDir);
      for (const name of entries) {
        const from = join(legacyDir, name);
        const to = join(globalDir, name);
        if (existsSync(to)) continue;
        try {
          renameSync(from, to);
        } catch {
          // keep legacy entry if move fails
        }
      }
    } catch {
      // ignore migration failures to avoid blocking runtime start
    }
  }

  private getWorkspaceMemoryRoot(): string {
    return resolveMemoryRootFromWorkspacePath(this.workspaceDir);
  }

  private getWorkspaceMemoryRelative(): string {
    return resolveWorkspaceRelativeFromWorkspacePath(this.workspaceDir);
  }

  private getGlobalMemoryFile(): string {
    return join(this.getWorkspaceMemoryRoot(), "MEMORY.md");
  }

  private getChatMemoryFile(chatId: string): string {
    return join(this.getWorkspaceMemoryRoot(), this.getWorkspaceMemoryRelative(), chatId, "MEMORY.md");
  }

  private getLegacyGlobalMemoryFile(): string {
    return join(this.workspaceDir, "MEMORY.md");
  }

  private getLegacyChatMemoryFile(chatId: string): string {
    return join(this.getChatDir(chatId), "MEMORY.md");
  }

  private moveMemoryFileIfNeeded(from: string, to: string): void {
    if (!existsSync(from)) return;
    ensureDir(dirname(to));
    if (!existsSync(to)) {
      try {
        renameSync(from, to);
        return;
      } catch {
        // fallback below
      }
    }
    try {
      const oldContent = readFileSync(from, "utf8").trim();
      if (!oldContent) {
        unlinkSync(from);
        return;
      }
      const current = existsSync(to) ? readFileSync(to, "utf8").trim() : "";
      if (!current.includes(oldContent)) {
        const merged = [current, oldContent].filter(Boolean).join("\n\n").trim();
        writeFileSync(to, `${merged}\n`, "utf8");
      }
      unlinkSync(from);
    } catch {
      // keep original file if migration fails
    }
  }

  private migrateLegacyMemory(chatId: string): void {
    this.moveMemoryFileIfNeeded(this.getLegacyGlobalMemoryFile(), this.getGlobalMemoryFile());
    this.moveMemoryFileIfNeeded(this.getLegacyChatMemoryFile(chatId), this.getChatMemoryFile(chatId));
  }

  private get shared(): boolean { return isAgentWorkspace(this.workspaceDir); }
  getWorkspaceDir(): string {
    return this.scope?.getAgentId ? agentWorkspaceDir(this.getDataRoot(), this.scope.getAgentId()) : this.workspaceDir;
  }
  getBotId(): string { return this.scope?.source.botId ?? this.workspaceDir.split(/[\\/]/).at(-1) ?? "unknown"; }
  getBotProfileDir(): string { return this.scope ? channelDataDir(this.getDataRoot(), this.scope.source.channel, this.scope.source.botId) : this.workspaceDir; }
  private source(chatId: string): SessionSource { return { ...(this.scope?.source ?? { channel: "web", botId: "default" }), chatId }; }
  private sessionWorkspace(chatId: string, sessionId?: string): string {
    if (this.shared && this.scope?.getAgentId && sessionId) {
      const found = findAgentSession(this.getDataRoot(), sessionId, this.source(chatId));
      if (found) return found.workspaceDir;
    }
    return this.getWorkspaceDir();
  }
  forAgent(agentId: string): MomRuntimeStore {
    return new MomRuntimeStore(agentWorkspaceDir(this.getDataRoot(), agentId), this.scope ? { source: this.scope.source } : undefined);
  }

  forSession(chatId: string, sessionId: string): MomRuntimeStore {
    if (!this.shared) return this;
    return new MomRuntimeStore(this.sessionWorkspace(chatId, sessionId), this.scope ? { source: this.scope.source } : undefined);
  }

  getChatDir(chatId: string): string {
    const dir = this.shared ? this.getWorkspaceDir() : join(this.workspaceDir, chatId);
    ensureDir(dir);
    ensureDir(join(dir, "attachments"));
    ensureDir(join(dir, "scratch"));
    return dir;
  }

  getScratchDir(chatId: string): string {
    const dir = join(this.getChatDir(chatId), "scratch");
    ensureDir(dir);
    return dir;
  }

  getRunSummaryLogPath(chatId: string): string {
    const file = join(this.getChatDir(chatId), "run-summaries.jsonl");
    if (!existsSync(file)) {
      writeFileSync(file, "", "utf8");
    }
    return file;
  }

  getSessionEntriesPath(chatId: string, sessionId?: string): string {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    return this.ensureSessionEntriesFile(chatId, id);
  }

  /** Cheap transcript change detection for observers, without creating a session file. */
  getSessionEntriesRevision(chatId: string, sessionId: string): string {
    const id = this.sanitizeSessionId(sessionId);
    const file = join(this.contextsDirPath(chatId, id), `${id}.jsonl`);
    const entries = statSync(file, { throwIfNoEntry: false, bigint: true });
    return entries ? `${entries.mtimeNs}:${entries.size}` : "";
  }

  private getContextsDir(chatId: string, sessionId?: string): string {
    const dir = this.shared ? join(this.sessionWorkspace(chatId, sessionId), "contexts") : join(this.getChatDir(chatId), "contexts");
    ensureDir(dir);
    return dir;
  }

  /** Contexts path without directory creation, for read/diff-only helpers. */
  private contextsDirPath(chatId: string, sessionId?: string): string {
    return this.shared ? join(this.sessionWorkspace(chatId, sessionId), "contexts") : join(this.workspaceDir, chatId, "contexts");
  }

  /**
   * Keeps the `<sessionId>.meta.json` display fields in step with the log.
   * The App list layer reads this sidecar instead of parsing the transcript, so
   * every log mutation must refresh it.
   */
  private touchSessionDisplayMetadata(chatId: string, sessionId: string, entries: SessionFileEntry[]): void {
    const id = this.sanitizeSessionId(sessionId);
    try {
      writeSessionDisplayMetadata(this.contextsDirPath(chatId, id), id, deriveSessionDisplayMetadata(entries));
    } catch {
      // Metadata is a listing optimization; a write failure must never block
      // the actual Session mutation.
    }
  }

  private getActiveSessionFile(chatId: string): string {
    return join(this.getChatDir(chatId), "active_session.txt");
  }

  private getSessionContextFile(chatId: string, sessionId: string): string {
    return join(this.getContextsDir(chatId, sessionId), `${sessionId}.json`);
  }

  private getSessionEntriesFile(chatId: string, sessionId: string): string {
    return join(this.getContextsDir(chatId, sessionId), `${sessionId}.jsonl`);
  }

  private getSessionMetadataFile(chatId: string, sessionId: string): string {
    return join(this.getContextsDir(chatId, sessionId), `${sessionId}.meta.json`);
  }

  private sanitizeSessionId(sessionId: string): string {
    const raw = String(sessionId ?? "").trim();
    const safe = raw.replace(/[^a-zA-Z0-9._-]/g, "");
    return safe || this.defaultSessionId;
  }

  private ensureSessionContextFile(chatId: string, sessionId: string): string {
    const id = this.sanitizeSessionId(sessionId);
    const file = this.getSessionContextFile(chatId, id);
    if (!this.shared && !existsSync(file)) {
      writeFileSync(file, "[]\n", "utf8");
    }
    return file;
  }

  private ensureSessionEntriesFile(chatId: string, sessionId: string): string {
    const id = this.sanitizeSessionId(sessionId);
    const file = this.getSessionEntriesFile(chatId, id);
    if (this.shared && !readSessionOriginMetadata(this.getContextsDir(chatId, id), id)) {
      writeSessionOriginMetadata(this.getContextsDir(chatId, id), id, {
        agentId: this.sessionWorkspace(chatId, id).split(/[\\/]/).at(-1), source: { ...this.source(chatId), sessionId: id }
      });
    }
    if (!existsSync(file)) {
      const header = createSessionHeader(id);
      writeFileSync(file, serializeSessionEntries([header]), "utf8");
    }
    return file;
  }

  private migrateLegacyContext(chatId: string): void {
    if (this.shared) return;
    const legacy = join(this.getChatDir(chatId), "context.json");
    if (!existsSync(legacy)) return;

    const target = this.getSessionContextFile(chatId, this.defaultSessionId);
    if (!existsSync(target)) {
      try {
        const raw = readFileSync(legacy, "utf8");
        writeFileSync(target, raw, "utf8");
      } catch {
        writeFileSync(target, "[]\n", "utf8");
      }
    }

    try {
      unlinkSync(legacy);
    } catch {
      // ignore migration cleanup failures
    }
  }

  private migrateLegacySessionContext(chatId: string, sessionId: string): void {
    const id = this.sanitizeSessionId(sessionId);
    const entriesFile = this.ensureSessionEntriesFile(chatId, id);
    const rawContextFile = this.shared ? this.getSessionContextFile(chatId, id) : this.ensureSessionContextFile(chatId, id);
    if (!existsSync(rawContextFile)) return;

    try {
      const raw = readFileSync(rawContextFile, "utf8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) return;

      const existing = parseSessionEntries(readFileSync(entriesFile, "utf8"));
      const bodyEntries = existing.filter((entry): entry is SessionEntry => entry.type !== "session");
      if (bodyEntries.length > 0) return;

      const header = existing.find((entry) => entry.type === "session") ?? createSessionHeader(id);
      const migratedEntries: SessionFileEntry[] = [
        header,
        ...parsed.map((message: AgentMessage, index: number) => ({
          type: "message" as const,
          id: createEntryId(),
          parentId: index === 0 ? null : null,
          timestamp: new Date().toISOString(),
          message
        }))
      ];
      let prevId: string | null = null;
      for (const entry of migratedEntries) {
        if (entry.type === "session") continue;
        entry.parentId = prevId;
        prevId = entry.id;
      }
      writeFileSync(entriesFile, serializeSessionEntries(migratedEntries), "utf8");
      this.touchSessionDisplayMetadata(chatId, id, migratedEntries);
    } catch {
      // ignore migration failures and keep legacy context fallback
    }
  }

  private readSessionFileEntries(chatId: string, sessionId: string): SessionFileEntry[] {
    const id = this.sanitizeSessionId(sessionId);
    this.migrateLegacySessionContext(chatId, id);
    const file = this.ensureSessionEntriesFile(chatId, id);
    let parsed: SessionFileEntry[] = [];
    try {
      parsed = parseSessionEntries(readFileSync(file, "utf8"));
    } catch {
      // fall back below
    }
    if (parsed.length > 0) return restoreImageEntries(file, parsed);
    const header = createSessionHeader(id);
    writeFileSync(file, serializeSessionEntries([header]), "utf8");
    // The log was unreadable/empty; reset list metadata so a stale sidecar
    // cannot keep listing a Session whose messages are gone.
    this.touchSessionDisplayMetadata(chatId, id, [header]);
    return [header];
  }

  private writeSessionFileEntries(chatId: string, sessionId: string, entries: SessionFileEntry[]): void {
    const id = this.sanitizeSessionId(sessionId);
    const file = this.ensureSessionEntriesFile(chatId, id);
    writeFileSync(file, serializeImageEntries(file, entries, true), "utf8");
    this.touchSessionDisplayMetadata(chatId, id, entries);
  }

  private readFirstLine(file: string, maxBytes = 1024 * 1024): string | null {
    let fd: number;
    try {
      fd = openSync(file, "r");
    } catch {
      return null;
    }
    try {
      const chunks: Buffer[] = [];
      let total = 0;
      const chunkSize = 4096;
      while (total < maxBytes) {
        const buf = Buffer.allocUnsafe(Math.min(chunkSize, maxBytes - total));
        const bytesRead = readSync(fd, buf, 0, buf.length, total);
        if (bytesRead <= 0) break;
        const slice = bytesRead === buf.length ? buf : buf.subarray(0, bytesRead);
        const newline = slice.indexOf(0x0a);
        if (newline >= 0) {
          chunks.push(slice.subarray(0, newline));
          return Buffer.concat(chunks).toString("utf8").replace(/\r$/, "");
        }
        chunks.push(slice);
        total += bytesRead;
      }
      if (total >= maxBytes) return null;
      return Buffer.concat(chunks).toString("utf8").replace(/\r$/, "");
    } finally {
      closeSync(fd);
    }
  }

  private readSessionHeader(chatId: string, sessionId: string): SessionHeaderEntry {
    const id = this.sanitizeSessionId(sessionId);
    const file = this.getSessionEntriesFile(chatId, id);
    if (existsSync(file)) {
      const firstLine = this.readFirstLine(file);
      if (firstLine) {
        try {
          const parsed = JSON.parse(firstLine) as SessionFileEntry;
          if (parsed && typeof parsed === "object" && parsed.type === "session") {
            return parsed as SessionHeaderEntry;
          }
        } catch {
          // Fall through to full read for malformed or legacy files.
        }
      }
    }
    const entries = this.readSessionFileEntries(chatId, id);
    return entries.find((entry): entry is SessionHeaderEntry => entry.type === "session") ?? createSessionHeader(id);
  }

  /** Lightweight stat stamp of the persisted context log so cached runners can skip redundant full reloads. */
  getSessionContextStamp(chatId: string, sessionId?: string): string | null {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    for (const file of [this.getSessionEntriesFile(chatId, id), this.getSessionContextFile(chatId, id)]) {
      try {
        const st = statSync(file);
        return `${file}:${st.size}:${st.mtimeMs}`;
      } catch {
        // Try fallback file.
      }
    }
    return null;
  }

  private updateSessionHeader(
    chatId: string,
    sessionId: string,
    updater: (current: SessionHeaderEntry) => SessionHeaderEntry
  ): SessionHeaderEntry {
    const id = this.sanitizeSessionId(sessionId);
    const entries = this.readSessionFileEntries(chatId, id);
    const index = entries.findIndex((entry) => entry.type === "session");
    const current = index >= 0
      ? entries[index] as SessionHeaderEntry
      : createSessionHeader(id);
    const next = updater(current);
    const rewritten = index >= 0
      ? [...entries.slice(0, index), next, ...entries.slice(index + 1)]
      : [next, ...entries];
    this.writeSessionFileEntries(chatId, id, rewritten);
    return next;
  }

  private appendSessionEntry(chatId: string, sessionId: string, entry: SessionEntry): void {
    const id = this.sanitizeSessionId(sessionId);
    const entries = this.readSessionFileEntries(chatId, id);
    const body = entries.filter((item): item is SessionEntry => item.type !== "session");
    const previous = body[body.length - 1];
    const next: SessionEntry = {
      ...entry,
      id: entry.id || createEntryId(),
      parentId: entry.parentId === undefined ? previous?.id ?? null : entry.parentId,
      timestamp: entry.timestamp || new Date().toISOString()
    };
    const file = this.ensureSessionEntriesFile(chatId, id);
    appendFileSync(file, serializeImageEntries(file, [next]), "utf8");
    this.touchSessionDisplayMetadata(chatId, id, [...entries, next]);
  }

  listSessions(chatId: string): string[] {
    if (this.shared) return listAgentSessions(this.getDataRoot(), this.source(chatId))
      .filter(item => this.scope?.getAgentId || item.workspaceDir === this.getWorkspaceDir()).map(item => item.sessionId).sort();
    this.migrateLegacyContext(chatId);
    const dir = this.getContextsDir(chatId);
    const out = [...new Set(
      readdirSync(dir)
        .filter((name) => name.endsWith(".json") || name.endsWith(".jsonl"))
        .map((name) => name.replace(/\.(json|jsonl)$/, ""))
    )]
      .filter((id) => !id.endsWith(".meta"))
      .filter(Boolean)
      .sort();

    if (out.length === 0) {
      this.ensureSessionContextFile(chatId, this.defaultSessionId);
      return [this.defaultSessionId];
    }
    return out;
  }

  readSessionOrigin(chatId: string, sessionId: string): SessionOriginMetadata | null {
    const id = this.sanitizeSessionId(sessionId);
    return readSessionOriginMetadata(this.getContextsDir(chatId, id), id);
  }

  markSessionOrigin(chatId: string, sessionId: string, metadata: SessionOriginMetadata): void {
    const id = this.sanitizeSessionId(sessionId);
    const existing = this.readSessionOrigin(chatId, id)?.agentId;
    if (metadata.agentId && existing && metadata.agentId !== existing) throw new Error("Session Agent mismatch");
    this.ensureSessionEntriesFile(chatId, id);
    writeSessionOriginMetadata(this.getContextsDir(chatId, id), id, metadata);
  }

  listVisibleSessions(chatId: string): string[] {
    return this.listSessions(chatId).filter((id) => this.readSessionOrigin(chatId, id)?.origin !== "automation");
  }

  getActiveSession(chatId: string): string {
    if (this.shared) {
      const route = readActiveRoute(this.getDataRoot(), this.source(chatId));
      if (route && this.listSessions(chatId).includes(route.sessionId)) return route.sessionId;
      return this.createSession(chatId);
    }
    this.migrateLegacyContext(chatId);
    const file = this.getActiveSessionFile(chatId);
    const sessions = this.listSessions(chatId);

    if (existsSync(file)) {
      try {
        const current = this.sanitizeSessionId(readFileSync(file, "utf8"));
        if (sessions.includes(current)) {
          return current;
        }
      } catch {
        // ignore and recreate below
      }
    }

    const fallback = sessions[0] ?? this.defaultSessionId;
    writeFileSync(file, fallback, "utf8");
    return fallback;
  }

  setActiveSession(chatId: string, sessionId: string): string {
    const id = this.sanitizeSessionId(sessionId);
    const sessions = this.listSessions(chatId);
    if (!sessions.includes(id)) {
      throw new Error(`Session '${id}' does not exist.`);
    }
    if (this.shared) writeActiveRoute(this.getDataRoot(), this.source(chatId), { sessionId: id, agentId: this.readSessionOrigin(chatId, id)?.agentId ?? this.getWorkspaceDir().split(/[\\/]/).at(-1)! });
    else writeFileSync(this.getActiveSessionFile(chatId), id, "utf8");
    return id;
  }

  createSession(chatId: string): string {
    const id = createRuntimeSessionId("session", {
      exists: (candidate) => existsSync(this.getSessionContextFile(chatId, candidate))
        || existsSync(this.getSessionEntriesFile(chatId, candidate))
    });
    if (!this.shared) this.ensureSessionContextFile(chatId, id);
    this.ensureSessionEntriesFile(chatId, id);
    this.setActiveSession(chatId, id);
    return id;
  }

  /**
   * Creates a fresh session for a scheduled task run and makes it active so
   * follow-up replies in the chat land in the task's context. Old task
   * sessions past the retention window are pruned in the same call.
   */
  beginTaskSession(
    chatId: string,
    retentionMs?: number,
    metadata?: Omit<SessionOriginMetadata, "origin" | "createdAt">
  ): string {
    const id = createRuntimeSessionId("task", {
      exists: (candidate) => existsSync(this.getSessionContextFile(chatId, candidate))
        || existsSync(this.getSessionEntriesFile(chatId, candidate))
    });
    this.ensureSessionContextFile(chatId, id);
    this.ensureSessionEntriesFile(chatId, id);
    this.markSessionOrigin(chatId, id, { origin: "automation", ...(metadata ?? {}) });
    this.setActiveSession(chatId, id);
    if (retentionMs !== undefined && retentionMs > 0) {
      this.pruneTaskSessions(chatId, retentionMs);
    }
    return id;
  }

  /**
   * Reuses one hidden transcript archive for all fresh executions of a stable
   * task. Events without a task id retain the legacy per-run Session behavior
   * so unrelated legacy tasks cannot collapse into the same archive.
   */
  beginTaskArchiveSession(chatId: string, taskId: string, retentionMs?: number): string {
    const stableTaskId = String(taskId ?? "").trim();
    if (!stableTaskId) return this.beginTaskSession(chatId, retentionMs);

    const ownedTaskId = this.shared ? JSON.stringify([this.getWorkspaceDir(), this.source(chatId), stableTaskId]) : stableTaskId;
    const id = taskArchiveSessionId(ownedTaskId)!;
    this.ensureSessionContextFile(chatId, id);
    this.ensureSessionEntriesFile(chatId, id);
    if (this.readSessionOrigin(chatId, id)?.origin !== "automation") {
      this.markSessionOrigin(chatId, id, {
        origin: "automation",
        taskId: stableTaskId,
        archiveMode: "shared"
      });
    }
    this.setActiveSession(chatId, id);
    if (retentionMs !== undefined && retentionMs > 0) {
      this.pruneTaskSessions(chatId, retentionMs);
    }
    return id;
  }

  /** Remember where the chat should return after a shared archive run completes. */
  setTaskArchiveReturnSession(chatId: string, sessionId: string, returnSessionId?: string): void {
    const id = this.sanitizeSessionId(sessionId);
    const current = this.readSessionOrigin(chatId, id);
    if (current?.archiveMode !== "shared") return;
    this.markSessionOrigin(chatId, id, {
      ...current,
      returnSessionId: returnSessionId ? this.sanitizeSessionId(returnSessionId) : undefined
    });
  }

  /**
   * Deletes current `t-` and legacy `task-` sessions whose latest activity is
   * older than retentionMs. The active session and non-task sessions are
   * never touched.
   */
  pruneTaskSessions(chatId: string, retentionMs: number): string[] {
    const cutoff = Date.now() - Math.max(0, retentionMs);
    const active = this.getActiveSession(chatId);
    const pruned: string[] = [];

    for (const id of this.listSessions(chatId)) {
      if (!isTaskSessionId(id) || id === active) continue;
      let lastActivityMs = 0;
      for (const file of [this.getSessionEntriesFile(chatId, id), this.getSessionContextFile(chatId, id)]) {
        try {
          lastActivityMs = Math.max(lastActivityMs, statSync(file).mtimeMs);
        } catch {
          // missing variant file; rely on the other one
        }
      }
      if (lastActivityMs === 0 || lastActivityMs >= cutoff) continue;
      try {
        this.deleteSession(chatId, id);
        pruned.push(id);
      } catch {
        // e.g. last remaining session; leave it in place
      }
    }
    return pruned;
  }

  clearSessionContext(chatId: string, sessionId: string): void {
    const id = this.sanitizeSessionId(sessionId);
    this.ensureSessionContextFile(chatId, id);
    const contextFile = this.getSessionContextFile(chatId, id);
    if (!this.shared || existsSync(contextFile)) writeFileSync(contextFile, "[]\n", "utf8");
    const header = this.readSessionHeader(chatId, id);
    this.writeSessionFileEntries(chatId, id, [header]);
    rmSync(sessionImagesDir(contextFile), { recursive: true, force: true });
  }

  /**
   * Removes the persisted Agent context linked to a UI Session. Unlike the
   * interactive session command, lifecycle deletion may remove the last
   * context and is idempotent so a partially completed UI cleanup can retry.
   */
  deleteSessionArtifacts(chatId: string, sessionId: string): boolean {
    const id = this.sanitizeSessionId(sessionId);
    const files = [
      this.getSessionContextFile(chatId, id),
      this.getSessionEntriesFile(chatId, id),
      this.getSessionMetadataFile(chatId, id)
    ];
    const existed = files.some((file) => existsSync(file));

    for (const file of files) {
      if (existsSync(file)) unlinkSync(file);
    }

    rmSync(sessionImagesDir(files[0]), { recursive: true, force: true });
    const activeFile = this.getActiveSessionFile(chatId);
    if (existsSync(activeFile)) {
      const active = this.sanitizeSessionId(readFileSync(activeFile, "utf8"));
      if (active === id) unlinkSync(activeFile);
    }
    return existed;
  }

  deleteSession(chatId: string, sessionId: string): { deleted: string; active: string; remaining: string[] } {
    const id = this.sanitizeSessionId(sessionId);
    const sessions = this.listSessions(chatId);
    if (!sessions.includes(id)) {
      throw new Error(`Session '${id}' does not exist.`);
    }
    if (sessions.length <= 1) {
      throw new Error("Cannot delete the last session.");
    }

    const contextFile = this.getSessionContextFile(chatId, id);
    if (existsSync(contextFile)) unlinkSync(contextFile);
    try {
      unlinkSync(this.getSessionEntriesFile(chatId, id));
    } catch {
      // ignore
    }
    try {
      unlinkSync(this.getSessionMetadataFile(chatId, id));
    } catch {
      // ignore
    }
    if (!existsSync(this.getSessionEntriesFile(chatId, id))) rmSync(sessionImagesDir(contextFile), { recursive: true, force: true });
    const remaining = this.listSessions(chatId);
    const current = this.getActiveSession(chatId);
    const active = current === id ? this.setActiveSession(chatId, remaining[0]) : current;
    return { deleted: id, active, remaining };
  }

  private reserveAttachmentPath(chatId: string, millis: number, safeName: string): string {
    const attachmentsDir = join(this.getChatDir(chatId), "attachments");
    let candidate = `${millis}_${safeName}`;
    for (let counter = 2; existsSync(join(attachmentsDir, candidate)); counter += 1) {
      const dot = safeName.lastIndexOf(".");
      candidate = dot > 0
        ? `${millis}_${safeName.slice(0, dot)}-${counter}${safeName.slice(dot)}`
        : `${millis}_${safeName}-${counter}`;
    }
    return candidate;
  }

  saveAttachment(
    chatId: string,
    filename: string,
    ts: string,
    content: Buffer,
    meta?: { mediaType?: FileAttachment["mediaType"]; mimeType?: string }
  ): FileAttachment {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "file.bin";
    const millis = Math.floor(parseFloat(ts) * 1000);
    // Attachments sharing a millisecond and a filename (e.g. several pasted
    // images all named "image.png" in one message) must not overwrite each
    // other: suffix -2, -3, … before the extension on path collision.
    const local = `${this.shared ? "" : `${chatId}/`}attachments/${this.reserveAttachmentPath(chatId, millis, safeName)}`;
    const fullPath = join(this.getWorkspaceDir(), local);
    ensureDir(dirname(fullPath));
    writeFileSync(fullPath, content);

    const lower = safeName.toLowerCase();
    const isImage = lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".gif") || lower.endsWith(".webp");
    const isAudio =
      lower.endsWith(".ogg") ||
      lower.endsWith(".oga") ||
      lower.endsWith(".amr") ||
      lower.endsWith(".silk") ||
      lower.endsWith(".mp3") ||
      lower.endsWith(".wav") ||
      lower.endsWith(".m4a") ||
      lower.endsWith(".aac") ||
      lower.endsWith(".opus") ||
      lower.endsWith(".webm") ||
      lower.endsWith(".flac");
    const isVideo =
      lower.endsWith(".mp4") ||
      lower.endsWith(".mov") ||
      lower.endsWith(".mkv") ||
      lower.endsWith(".avi") ||
      lower.endsWith(".m4v");
    const inferredMediaType = isImage ? "image" : isAudio ? "audio" : isVideo ? "video" : "file";
    const mediaType = meta?.mediaType ?? inferredMediaType;
    const inferredMimeType =
      inferredMediaType === "image"
        ? lower.endsWith(".png")
          ? "image/png"
          : lower.endsWith(".gif")
            ? "image/gif"
            : lower.endsWith(".webp")
              ? "image/webp"
              : "image/jpeg"
        : inferredMediaType === "audio"
          ? lower.endsWith(".mp3")
            ? "audio/mpeg"
            : lower.endsWith(".wav")
              ? "audio/wav"
              : lower.endsWith(".amr")
                ? "audio/amr"
                : lower.endsWith(".silk")
                  ? "audio/silk"
                : lower.endsWith(".m4a")
                  ? "audio/mp4"
                : lower.endsWith(".aac")
                  ? "audio/aac"
                  : lower.endsWith(".webm")
                    ? "audio/webm"
                    : lower.endsWith(".flac")
                      ? "audio/flac"
                      : "audio/ogg"
          : undefined;
    const mimeType = meta?.mimeType ?? inferredMimeType;

    return {
      original: filename,
      local,
      mediaType,
      mimeType,
      size: content.byteLength,
      isImage: mediaType === "image",
      isAudio: mediaType === "audio",
      isVideo: mediaType === "video"
    };
  }

  logMessage(chatId: string, message: LoggedMessage): boolean {
    const key = `${chatId}:${message.messageId}`;
    if (this.dedupe.has(key)) {
      return false;
    }

    this.dedupe.set(key, Date.now());
    setTimeout(() => this.dedupe.delete(key), 60000);

    const file = join(this.getChatDir(chatId), "log.jsonl");
    appendFileSync(file, `${JSON.stringify(message)}\n`, "utf8");
    return true;
  }

  logBotResponse(chatId: string, text: string, messageId: number): void {
    this.logMessage(chatId, {
      date: new Date().toISOString(),
      ts: (Date.now() / 1000).toFixed(6),
      messageId,
      user: "bot",
      text,
      attachments: [],
      isBot: true
    });
  }

  loadContext(chatId: string, sessionId?: string, options?: BuildMessagesOptions): AgentMessage[] {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const built = buildMessagesFromSessionEntries(this.readSessionFileEntries(chatId, id), options);
    if (built.messages.length > 0) {
      return built.messages;
    }

    const file = this.ensureSessionContextFile(chatId, id);
    try {
      const raw = readFileSync(file, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? restoreImageSnapshot(file, parsed) : [];
    } catch {
      return [];
    }
  }

  /** Read only one execution from a shared task archive; legacy Sessions fall back to their full context. */
  /** Read only messages owned by this execution; missing records never borrow the active Session. */
  loadRecordedRunContext(chatId: string, sessionId: string, runId: string, options?: BuildMessagesOptions): AgentMessage[] {
    const id = this.sanitizeSessionId(sessionId);
    const run = String(runId ?? "").trim();
    if (!run) return [];
    return this.readSessionFileEntries(chatId, id)
      .filter((entry): entry is SessionMessageEntry => entry.type === "message" && entry.runId === run && entry.retention !== "turn_only")
      .map((entry) => sessionEntryMessage(entry, options));
  }

  loadContextForRun(chatId: string, sessionId: string, runId: string, options?: BuildMessagesOptions): AgentMessage[] {
    const id = this.sanitizeSessionId(sessionId);
    const messages = this.loadRecordedRunContext(chatId, id, runId, options);
    if (messages.length > 0 || this.readSessionOrigin(chatId, id)?.archiveMode === "shared") {
      return messages;
    }
    return this.loadContext(chatId, id, options);
  }

  /** Replace one execution transcript without touching sibling runs in a shared archive. */
  replaceContextForRun(chatId: string, sessionId: string, runId: string, messages: AgentMessage[]): void {
    const id = this.sanitizeSessionId(sessionId);
    const run = String(runId ?? "").trim();
    if (!run || this.readSessionOrigin(chatId, id)?.archiveMode !== "shared") {
      this.saveContext(chatId, messages, id);
      return;
    }

    const entries = this.readSessionFileEntries(chatId, id);
    const firstOwnedIndex = entries.findIndex(
      (entry) => entry.type === "message" && entry.runId === run
    );
    const insertionIndex = firstOwnedIndex >= 0 ? firstOwnedIndex : entries.length;
    const kept = entries.filter(
      (entry) => entry.type !== "message" || entry.runId !== run
    );
    const removedBeforeInsertion = entries
      .slice(0, insertionIndex)
      .filter((entry) => entry.type === "message" && entry.runId === run)
      .length;
    const targetIndex = insertionIndex - removedBeforeInsertion;
    const replacements: SessionMessageEntry[] = messages.map((message) => ({
      type: "message",
      id: createEntryId(),
      parentId: null,
      timestamp: new Date(
        typeof (message as { timestamp?: number }).timestamp === "number"
          ? (message as { timestamp: number }).timestamp
          : Date.now()
      ).toISOString(),
      runId: run,
      message
    }));
    this.writeSessionFileEntries(chatId, id, [
      ...kept.slice(0, targetIndex),
      ...replacements,
      ...kept.slice(targetIndex)
    ]);
  }

  /**
   * Raw append-only message entries used by the UI projection; compaction does not erase them.
   *
   * `tailBytesCap` bounds a *display* read: when the entries file grew past
   * the cap (a long-running session accumulates megabytes of tool results),
   * only the newest `tailBytesCap` bytes are read and parsed. Serving a
   * transcript must never cost a synchronous full-file parse that pins the
   * event loop for seconds - the UI renders the newest messages anyway.
   * Callers that need the complete history (fork, compaction) omit the cap.
   */
  listSessionMessageEntries(
    chatId: string,
    sessionId?: string,
    options?: { tailBytesCap?: number }
  ): SessionMessageEntry[] {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const cap = options?.tailBytesCap;
    if (cap && cap > 0) {
      const tail = this.readSessionEntriesTail(chatId, id, cap);
      if (tail) {
        return tail
          .filter((entry): entry is SessionMessageEntry => entry.type === "message")
          .map((entry) => ({ ...entry }));
      }
    }
    return this.readSessionFileEntries(chatId, id)
      .filter((entry): entry is SessionMessageEntry => entry.type === "message")
      .map((entry) => ({ ...entry }));
  }

  /**
   * Tail-only read of the entries file. Returns null when the file is small
   * enough to read whole (the caller then uses the normal full path). The
   * first line of the tail is dropped: it is almost always a partial line cut
   * mid-UTF-8-sequence at the byte offset. `parseSessionEntries` already
   * skips unparseable lines, so an unsevered-but-invalid edge costs nothing.
   */
  private readSessionEntriesTail(
    chatId: string,
    sessionId: string,
    tailBytesCap: number
  ): SessionFileEntry[] | null {
    const file = this.ensureSessionEntriesFile(chatId, sessionId);
    let size: number;
    try {
      size = statSync(file).size;
    } catch {
      return null;
    }
    if (size <= tailBytesCap) return null;
    const length = Math.min(size, tailBytesCap);
    const buffer = Buffer.alloc(length);
    const fd = openSync(file, "r");
    try {
      readSync(fd, buffer, 0, length, size - length);
    } finally {
      closeSync(fd);
    }
    let text = buffer.toString("utf8");
    const firstNewline = text.indexOf("\n");
    if (firstNewline >= 0) text = text.slice(firstNewline + 1);
    else text = "";
    return restoreImageEntries(file, parseSessionEntries(text));
  }

  readSessionLineage(chatId: string, sessionId: string): SessionHeaderEntry["lineage"] {
    return this.readSessionHeader(chatId, this.sanitizeSessionId(sessionId)).lineage;
  }

  /**
   * Copies the source entry prefix into a new child Session without activating
   * it. User preferences follow the branch, except session-scoped Host Bash
   * approval, which is a trust decision for the source Session only.
   */
  forkSessionBeforeEntry(
    chatId: string,
    sourceSessionId: string,
    fromEntryId: string,
    childSessionId: string
  ): string {
    const sourceId = this.sanitizeSessionId(sourceSessionId);
    const childId = this.sanitizeSessionId(childSessionId);
    if (childId !== String(childSessionId ?? "").trim()) {
      throw new Error("Invalid child Session ID");
    }
    if (!this.listSessions(chatId).includes(sourceId)) {
      throw new Error(`Session '${sourceId}' does not exist.`);
    }
    const childContextFile = this.getSessionContextFile(chatId, childId);
    const childEntriesFile = this.getSessionEntriesFile(chatId, childId);
    const childContextExists = existsSync(childContextFile);
    const childEntriesExist = existsSync(childEntriesFile);
    if (childEntriesExist) {
      const existingEntries = this.readSessionFileEntries(chatId, childId);
      const existingHeader = existingEntries.find((entry): entry is SessionHeaderEntry => entry.type === "session");
      const lineage = existingHeader?.lineage;
      if (lineage?.parentSessionId !== sourceId || lineage.forkedFromEntryId !== fromEntryId) {
        throw new Error(`Session '${childId}' already exists.`);
      }
      // A process can stop after the append-only log is durable but before its
      // model snapshot is written. Deterministic fork retries repair that safe
      // partial state instead of creating another child.
      if (!childContextExists) {
        const snapshot = buildMessagesFromSessionEntries(existingEntries).messages;
        writeImageSnapshot(childContextFile, snapshot);
      }
      return childId;
    }
    if (childContextExists) {
      throw new Error(`Session '${childId}' already exists.`);
    }

    const sourceEntries = this.readSessionFileEntries(chatId, sourceId);
    const sourceHeader = sourceEntries.find((entry): entry is SessionHeaderEntry => entry.type === "session")
      ?? createSessionHeader(sourceId);
    const body = sourceEntries.filter((entry): entry is SessionEntry => entry.type !== "session");
    const index = body.findIndex((entry) => entry.type === "message" && entry.id === fromEntryId);
    if (index < 0) throw new Error("Fork entry not found");
    // Any message may be a fork point. Restricting this to user messages made
    // the headline case impossible: a conversation almost always ends on an
    // assistant reply, so "duplicate this Session as it stands" had no legal
    // node to fork at.
    if (body[index]?.type !== "message") throw new Error("Fork entry not found");

    const preferences = { ...(sourceHeader.preferences ?? {}) };
    delete preferences.hostApprovalMode;
    const header: SessionHeaderEntry = {
      ...createSessionHeader(childId, {
        parentSessionId: sourceId,
        forkedFromEntryId: fromEntryId
      }),
      preferences: Object.keys(preferences).length > 0 ? preferences : undefined
    };
    // Inclusive: the child carries the fork point itself, so forking at the tip
    // yields a transcript identical to the parent's and the two then diverge.
    const childEntries: SessionFileEntry[] = [header, ...body.slice(0, index + 1)];
    const snapshot = buildMessagesFromSessionEntries(childEntries).messages;

    try {
      this.writeSessionFileEntries(chatId, childId, childEntries);
      writeImageSnapshot(childContextFile, snapshot);
    } catch (error) {
      this.deleteSessionArtifacts(chatId, childId);
      throw error;
    }
    return childId;
  }

  /**
   * Edit-and-resend counterpart for Agent entries. Drops the selected raw
   * message entry and every later log entry, then rebuilds the model snapshot.
   */
  truncateSessionFromEntry(chatId: string, sessionId: string, entryId: string): number {
    const id = this.sanitizeSessionId(sessionId);
    const entries = this.readSessionFileEntries(chatId, id);
    const header = entries.find((entry): entry is SessionHeaderEntry => entry.type === "session")
      ?? createSessionHeader(id);
    const body = entries.filter((entry): entry is SessionEntry => entry.type !== "session");
    const index = body.findIndex((entry) => entry.type === "message" && entry.id === entryId);
    if (index < 0) return 0;
    const kept: SessionFileEntry[] = [header, ...body.slice(0, index)];
    this.writeSessionFileEntries(chatId, id, kept);
    const snapshot = buildMessagesFromSessionEntries(kept).messages;
    const snapshotFile = this.getSessionContextFile(chatId, id);
    if (!this.shared || existsSync(snapshotFile)) writeImageSnapshot(snapshotFile, snapshot);
    return body.length - index;
  }

  saveContext(chatId: string, messages: AgentMessage[], sessionId?: string): void {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const current = this.loadContext(chatId, id);
    const file = this.ensureSessionContextFile(chatId, id);
    // Commit the log first. A nonempty snapshot beside a header-only log
    // is interpreted as legacy input by appendSessionEntry.
    this.saveContextEntries(chatId, id, current, messages);
    if (!this.shared || existsSync(file)) writeImageSnapshot(file, messages);
  }

  private saveContextEntries(chatId: string, id: string, current: AgentMessage[], messages: AgentMessage[]): void {
    let prefixMatches = true;
    const prefixLength = Math.min(current.length, messages.length);
    for (let i = 0; i < prefixLength; i += 1) {
      if (!isSameMessage(current[i] as AgentMessage, messages[i] as AgentMessage)) {
        prefixMatches = false;
        break;
      }
    }

    if (prefixMatches && messages.length >= current.length) {
      const newMessages = messages.slice(current.length);
      for (const message of newMessages) {
        this.appendSessionEntry(chatId, id, {
          type: "message",
          id: createEntryId(),
          parentId: null,
          timestamp: new Date(
            typeof (message as { timestamp?: number }).timestamp === "number"
              ? (message as { timestamp: number }).timestamp
              : Date.now()
          ).toISOString(),
          message
        });
      }
      return;
    }

    const header = this.readSessionHeader(chatId, id);
    const entries: SessionFileEntry[] = [header];
    let prevId: string | null = null;
    for (const message of messages) {
      const entry: SessionMessageEntry = {
        type: "message",
        id: createEntryId(),
        parentId: prevId,
        timestamp: new Date(
          typeof (message as { timestamp?: number }).timestamp === "number"
            ? (message as { timestamp: number }).timestamp
            : Date.now()
        ).toISOString(),
        message
      };
      entries.push(entry);
      prevId = entry.id;
    }
    this.writeSessionFileEntries(chatId, id, entries);
  }

  appendContextMessage(
    chatId: string,
    message: AgentMessage,
    sessionId?: string,
    options?: { runId?: string; retention?: TurnRetentionPolicy; delivery?: "process" | "final" | "partial"; contextBreakdown?: SessionContextSnapshot; sourceId?: string; modelContent?: string }
  ): string {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const entryId = options?.sourceId
      ? `source-${createHash("sha256").update(options.sourceId).digest("hex")}`
      : createEntryId();
    if (options?.sourceId) {
      const existing = this.readSessionFileEntries(chatId, id).find(entry => entry.id === entryId);
      if (existing) {
        if (existing.type !== "message" || JSON.stringify(existing.message) !== JSON.stringify(message)
          || existing.runId !== (String(options.runId ?? "").trim() || undefined)) {
          throw new Error("Committed message source identity was reused with different content or ownership.");
        }
        return entryId;
      }
    }
    this.appendSessionEntry(chatId, id, {
      type: "message",
      id: entryId,
      parentId: null,
      timestamp: new Date(
        typeof (message as { timestamp?: number }).timestamp === "number"
          ? (message as { timestamp: number }).timestamp
          : Date.now()
      ).toISOString(),
      runId: String(options?.runId ?? "").trim() || undefined,
      retention: options?.retention,
      delivery: options?.delivery,
      contextBreakdown: options?.contextBreakdown,
      modelContent: options?.modelContent,
      message
    });
    if (this.readSessionOrigin(chatId, id)?.archiveMode === "shared") {
      return entryId;
    }
    const snapshotFile = this.getSessionContextFile(chatId, id);
    if (!this.shared || existsSync(snapshotFile)) {
      const snapshot = this.loadContext(chatId, id);
      writeImageSnapshot(snapshotFile, snapshot);
    }
    return entryId;
  }

  /**
   * Stamps turn-answer display semantics onto one persisted message entry.
   * Called by the shared runtime at run end, when the turn outcome is finally
   * known — never inferred from text on read. Unknown ids (the entry rotated
   * away, a checkpoint rolled it back) are ignored; process entries remain
   * process rather than being promoted to answers on read.
   */
  markSessionMessageDelivery(
    chatId: string,
    sessionId: string | undefined,
    entryId: string,
    delivery: "final" | "partial",
    deliveredText?: string
  ): void {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const entries = this.readSessionFileEntries(chatId, id);
    const index = entries.findIndex((entry) => entry.id === entryId && entry.type === "message");
    if (index < 0) return;
    const entry = entries[index];
    if (entry.type !== "message") return;
    if (entry.delivery === delivery && (deliveredText === undefined || entry.deliveredText === deliveredText)) return;
    this.writeSessionFileEntries(chatId, id, [
      ...entries.slice(0, index),
      { ...entry, delivery, ...(deliveredText !== undefined ? { deliveredText } : {}) },
      ...entries.slice(index + 1)
    ]);
  }

  /**
   * Capture the current length of the persisted session log so a failed model
   * attempt can be rolled back in lockstep with the in-memory context. The
   * token is opaque and session-scoped; {@link restoreContextCheckpoint} only
   * ever truncates entries appended after the checkpoint, never rewrites older
   * history.
   */
  createContextCheckpoint(chatId: string, sessionId?: string): SessionContextCheckpoint {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const bodyEntryCount = this.readSessionFileEntries(chatId, id)
      .filter((entry) => entry.type !== "session").length;
    return { sessionId: id, bodyEntryCount };
  }

  /**
   * Roll the persisted session log back to a checkpoint, discarding any message
   * or runtime-event entries appended after it (e.g. the assistant/toolResult
   * steps of a failed model attempt that the retry loop already re-runs from
   * scratch). Rewrites both the append-only entries log and the context
   * snapshot so a later {@link loadContext} sees no duplicated steps. Returns
   * the number of entries dropped (0 if nothing to roll back).
   */
  restoreContextCheckpoint(
    chatId: string,
    checkpoint: SessionContextCheckpoint,
    sessionId?: string
  ): number {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    // Checkpoints are session-scoped; never cross a session boundary.
    if (id !== checkpoint.sessionId) return 0;
    const entries = this.readSessionFileEntries(chatId, id);
    const header = entries.find((entry): entry is SessionHeaderEntry => entry.type === "session")
      ?? createSessionHeader(id);
    const body = entries.filter((entry): entry is SessionEntry => entry.type !== "session");
    if (body.length <= checkpoint.bodyEntryCount) return 0;
    const kept: SessionFileEntry[] = [header, ...body.slice(0, checkpoint.bodyEntryCount)];
    this.writeSessionFileEntries(chatId, id, kept);
    const snapshot = buildMessagesFromSessionEntries(kept).messages;
    const snapshotFile = this.getSessionContextFile(chatId, id);
    if (!this.shared || existsSync(snapshotFile)) writeImageSnapshot(snapshotFile, snapshot);
    return body.length - checkpoint.bodyEntryCount;
  }

  /**
   * Remove only the latest persisted assistant message while retaining earlier
   * tool-call and tool-result entries. Used by post-tool overflow recovery: the
   * failed terminal assistant must be dropped, but rolling back the whole model
   * attempt would lose completed side effects and invite re-execution.
   */
  discardLatestContextAssistant(chatId: string, sessionId?: string): boolean {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const entries = this.readSessionFileEntries(chatId, id);
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      if (entry?.type !== "message") continue;
      if (entry.message.role !== "assistant") return false;
      entries.splice(index, 1);
      this.writeSessionFileEntries(chatId, id, entries);
      const snapshot = buildMessagesFromSessionEntries(entries).messages;
      const snapshotFile = this.getSessionContextFile(chatId, id);
      if (!this.shared || existsSync(snapshotFile)) writeImageSnapshot(snapshotFile, snapshot);
      return true;
    }
    return false;
  }

  getSessionThinkingLevelOverride(chatId: string, sessionId?: string): RuntimeThinkingSelection | null {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const raw = this.readSessionHeader(chatId, id).preferences?.thinkingLevelOverride;
    const normalized = String(raw ?? "").trim().toLowerCase();
    if (!normalized) return null;
    if (normalized === "auto") return "auto";
    if (!this.thinkingLevels.has(normalized)) return null;
    return sanitizeRuntimeThinkingLevel(normalized, "off");
  }

  setSessionThinkingLevelOverride(
    chatId: string,
    sessionId: string,
    value: RuntimeThinkingSelection | null
  ): RuntimeThinkingSelection | null {
    const id = this.sanitizeSessionId(sessionId);
    const normalized: RuntimeThinkingSelection | null = value == null
      ? null
      : value === "auto"
        ? "auto"
        : sanitizeRuntimeThinkingLevel(value, "off");
    this.updateSessionHeader(chatId, id, (current) => {
      const nextPreferences = { ...(current.preferences ?? {}) };
      if (normalized == null) {
        delete nextPreferences.thinkingLevelOverride;
      } else {
        nextPreferences.thinkingLevelOverride = normalized;
      }
      return {
        ...current,
        preferences: Object.keys(nextPreferences).length > 0 ? nextPreferences : undefined
      };
    });
    return normalized;
  }

  getSessionHostApprovalMode(chatId: string, sessionId?: string): "default" | "session" {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    return this.readSessionHeader(chatId, id).preferences?.hostApprovalMode === "session"
      ? "session"
      : "default";
  }

  setSessionHostApprovalMode(
    chatId: string,
    sessionId: string,
    value: "default" | "session"
  ): "default" | "session" {
    const id = this.sanitizeSessionId(sessionId);
    this.updateSessionHeader(chatId, id, (current) => {
      const nextPreferences = { ...(current.preferences ?? {}) };
      if (value === "session") {
        nextPreferences.hostApprovalMode = "session";
      } else {
        delete nextPreferences.hostApprovalMode;
      }
      return {
        ...current,
        preferences: Object.keys(nextPreferences).length > 0 ? nextPreferences : undefined
      };
    });
    return value;
  }

  /**
   * Session-scoped permission mode — the one session-scoped execution control.
   * The sandbox has no session override: whether it participates follows the
   * effective mode.
   *
   * An unrecognized persisted value resolves to `null` (fall through to the
   * default) rather than being handed back as a mode — a settings file written
   * by a newer build must not make an older one gate on a mode it cannot
   * evaluate.
   */
  getSessionPermissionModeOverride(chatId: string, sessionId?: string): PermissionMode | null {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const val = this.readSessionHeader(chatId, id).preferences?.permissionModeOverride;
    return PERMISSION_MODES.includes(val as PermissionMode) ? (val as PermissionMode) : null;
  }

  setSessionPermissionModeOverride(
    chatId: string,
    sessionId: string,
    value: PermissionMode | null
  ): PermissionMode | null {
    const id = this.sanitizeSessionId(sessionId);
    const next = PERMISSION_MODES.includes(value as PermissionMode) ? (value as PermissionMode) : null;
    this.updateSessionHeader(chatId, id, (current) => {
      const nextPreferences = { ...(current.preferences ?? {}) };
      if (next === null) {
        delete nextPreferences.permissionModeOverride;
      } else {
        nextPreferences.permissionModeOverride = next;
      }
      return {
        ...current,
        preferences: Object.keys(nextPreferences).length > 0 ? nextPreferences : undefined
      };
    });
    return next;
  }

  getSessionRunLogNoticeOverride(chatId: string, sessionId?: string): boolean | null {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const val = this.readSessionHeader(chatId, id).preferences?.runLogNoticeOverride;
    if (val === true) return true;
    if (val === false) return false;
    return null;
  }

  setSessionRunLogNoticeOverride(
    chatId: string,
    sessionId: string,
    value: boolean | null
  ): boolean | null {
    const id = this.sanitizeSessionId(sessionId);
    this.updateSessionHeader(chatId, id, (current) => {
      const nextPreferences = { ...(current.preferences ?? {}) };
      if (value === null) {
        delete nextPreferences.runLogNoticeOverride;
      } else {
        nextPreferences.runLogNoticeOverride = value;
      }
      return {
        ...current,
        preferences: Object.keys(nextPreferences).length > 0 ? nextPreferences : undefined
      };
    });
    return value;
  }

  appendCompaction(
    chatId: string,
    summary: string,
    keptMessages: AgentMessage[],
    tokensBefore: number,
    tokensAfter: number,
    summarizedMessages: number,
    reason: "threshold" | "manual",
    sessionId?: string
  ): void {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    this.appendSessionEntry(chatId, id, {
      type: "compaction",
      id: createEntryId(),
      parentId: null,
      timestamp: new Date().toISOString(),
      summary,
      keptMessages,
      tokensBefore,
      tokensAfter,
      summarizedMessages,
      reason
    });
    const snapshot = [createCompactionSummaryMessage(summary), ...keptMessages];
    const snapshotFile = this.getSessionContextFile(chatId, id);
    if (!this.shared || existsSync(snapshotFile)) writeImageSnapshot(snapshotFile, snapshot);
  }

  appendRuntimeEvent(
    chatId: string,
    event: Omit<SessionRuntimeEventEntry, "type" | "id" | "parentId" | "timestamp">,
    sessionId?: string
  ): void {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    this.appendSessionEntry(chatId, id, {
      type: "runtime_event",
      id: createEntryId(),
      parentId: null,
      timestamp: new Date().toISOString(),
      ...event
    });
  }

  readLatestRuntimeEvent(chatId: string, code: string, sessionId: string): SessionRuntimeEventEntry | undefined {
    return this.readSessionFileEntries(chatId, this.sanitizeSessionId(sessionId))
      .findLast((entry): entry is SessionRuntimeEventEntry => entry.type === "runtime_event" && entry.code === code);
  }

  appendRunSummary(chatId: string, summary: Record<string, unknown>): void {
    const file = this.getRunSummaryLogPath(chatId);
    const record = {
      createdAt: new Date().toISOString(),
      ...(this.shared ? { source: this.source(chatId) } : {}),
      ...summary
    };
    appendFileSync(file, `${JSON.stringify(record)}\n`, "utf8");
  }

  private getRunDetailsDir(chatId: string): string {
    const dir = join(this.getChatDir(chatId), "run-details");
    ensureDir(dir);
    return dir;
  }

  getRunDetailPath(chatId: string, runId: string): string {
    const safeRunId = String(runId ?? "").replace(/[^a-zA-Z0-9._-]/g, "_").trim();
    return join(this.getRunDetailsDir(chatId), `${safeRunId || "unknown"}.jsonl`);
  }

  appendRunDetail(chatId: string, runId: string, entry: RunDetailEntry): void {
    const file = this.getRunDetailPath(chatId, runId);
    appendFileSync(file, `${JSON.stringify(entry)}\n`, "utf8");
  }

  readRunDetail(chatId: string, runId: string): RunDetailEntry[] {
    const current = this.getRunDetailPath(chatId, runId);
    const file = this.shared && !existsSync(current)
      ? resolveAgentFileReference(this.getWorkspaceDir(), `run-details/${String(runId).replace(/[^a-zA-Z0-9._-]/g, "_")}.jsonl`, this.source(chatId))
      : current;
    if (!existsSync(file)) return [];
    try {
      return parseRunDetailEntries(readFileSync(file, "utf8"));
    } catch {
      return [];
    }
  }

  private readonly runSummaryLogCache = new Map<string, { fingerprint: string; rows: Array<Record<string, unknown>> }>();

  private readRunSummaryLogFile(file: string): Array<Record<string, unknown>> {
    let fp: string;
    try {
      const st = statSync(file);
      fp = `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
    } catch {
      this.runSummaryLogCache.delete(file);
      return [];
    }
    const cached = this.runSummaryLogCache.get(file);
    if (cached && cached.fingerprint === fp) return cached.rows;
    const rows: Array<Record<string, unknown>> = [];
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line) as Record<string, unknown>;
        if (row && typeof row === "object") rows.push(row);
      } catch { /* Ignore malformed historical lines. */ }
    }
    this.runSummaryLogCache.set(file, { fingerprint: fp, rows });
    return rows;
  }

  private readRunSummaries(chatId: string, sessionId?: string): Array<Record<string, unknown>> {
    const source = this.source(chatId);
    const rows = this.shared ? readAgentRunSummaries(this.getWorkspaceDir(), source, sessionId) : [];
    const file = this.getRunSummaryLogPath(chatId);
    for (const row of this.readRunSummaryLogFile(file)) {
      if (sessionId && row.sessionId !== sessionId) continue;
      if (this.shared && (!row.source || !Object.entries(source).every(([key, value]) => (row.source as Record<string, unknown>)[key] === value))) continue;
      rows.push(row);
    }
    return rows.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  }

  readLatestRunSummary(chatId: string): Record<string, unknown> | null {
    return this.readRunSummaries(chatId)[0] ?? null;
  }

  listRunSummaries(chatId: string, limit = 20, sessionId?: string): Array<Record<string, unknown>> {
    return this.readRunSummaries(chatId, sessionId).slice(0, Math.max(1, Math.min(100, Math.floor(limit) || 20)));
  }

  inspectIdleCompactionCandidate(chatId: string, sessionId: string): IdleCompactionCandidateInfo {
    const id = this.sanitizeSessionId(sessionId);
    const contextsDir = this.contextsDirPath(chatId, id);
    const entriesFile = join(contextsDir, `${id}.jsonl`);
    const legacyFile = join(contextsDir, `${id}.json`);
    const hasEntriesFile = existsSync(entriesFile);
    const hasLegacyFile = existsSync(legacyFile);
    if (!hasEntriesFile && !hasLegacyFile) {
      return {
        exists: false,
        lastActivityMs: 0,
        messagesSinceCompaction: 0,
        estimatedContextTokens: 0
      };
    }

    if (!hasEntriesFile && hasLegacyFile) {
      try {
        const legacy = JSON.parse(readFileSync(legacyFile, "utf8"));
        if (Array.isArray(legacy) && legacy.length > 0) {
          let lastActivityMs = 0;
          for (const item of legacy) {
            const msgTs = Number((item as { timestamp?: unknown })?.timestamp ?? 0);
            if (Number.isFinite(msgTs) && msgTs > lastActivityMs) {
              lastActivityMs = msgTs;
            }
          }
          if (lastActivityMs <= 0) {
            try {
              lastActivityMs = statSync(legacyFile).mtimeMs;
            } catch {
              lastActivityMs = 0;
            }
          }
          const estimatedContextTokens = resolveContextTokens(legacy as AgentMessage[]).tokens;
          return {
            exists: true,
            lastActivityMs,
            messagesSinceCompaction: legacy.length,
            estimatedContextTokens
          };
        }
      } catch {
        // ignore corrupt legacy snapshot
      }
      return {
        exists: false,
        lastActivityMs: 0,
        messagesSinceCompaction: 0,
        estimatedContextTokens: 0
      };
    }

    let entries: SessionFileEntry[] = [];
    try {
      entries = parseSessionEntries(readFileSync(entriesFile, "utf8"));
    } catch {
      return {
        exists: false,
        lastActivityMs: 0,
        messagesSinceCompaction: 0,
        estimatedContextTokens: 0
      };
    }

    let lastCompactionIndex = -1;
    let lastActivityMs = 0;
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry) continue;
      if (entry.type === "compaction") {
        lastCompactionIndex = i;
      }
      if (entry.type === "message") {
        const msgTs = Number((entry.message as { timestamp?: unknown })?.timestamp ?? 0);
        const parsedTs = Date.parse(String(entry.timestamp ?? ""));
        const activityTs = Number.isFinite(msgTs) && msgTs > 0
          ? msgTs
          : (Number.isFinite(parsedTs) ? parsedTs : 0);
        if (activityTs > lastActivityMs) {
          lastActivityMs = activityTs;
        }
      } else if (entry.type === "compaction") {
        const parsedTs = Date.parse(String(entry.timestamp ?? ""));
        if (Number.isFinite(parsedTs) && parsedTs > lastActivityMs) {
          lastActivityMs = parsedTs;
        }
      }
    }

    let messagesSinceCompaction = 0;
    for (let i = lastCompactionIndex + 1; i < entries.length; i += 1) {
      if (entries[i]?.type === "message") {
        messagesSinceCompaction += 1;
      }
    }

    if (lastActivityMs <= 0) {
      try {
        lastActivityMs = statSync(entriesFile).mtimeMs;
      } catch {
        lastActivityMs = 0;
      }
    }

    if (messagesSinceCompaction < 2) {
      return {
        exists: true,
        lastActivityMs,
        messagesSinceCompaction,
        estimatedContextTokens: 0
      };
    }

    const built = buildMessagesFromSessionEntries(entries);
    const estimatedContextTokens = resolveContextTokens(built.messages).tokens;
    return {
      exists: true,
      lastActivityMs,
      messagesSinceCompaction,
      estimatedContextTokens
    };
  }

  getSessionStatusSnapshot(chatId: string, sessionId?: string): SessionStatusSnapshot {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const built = buildMessagesFromSessionEntries(this.readSessionFileEntries(chatId, id));
    const messageCount = built.messages.length;
    const estimatedContextTokens = estimateContextTokens(built.messages);
    const compactions = built.entries.filter((entry) => entry.type === "compaction");
    const latestCompaction = compactions[compactions.length - 1];

    return {
      messageCount,
      estimatedContextTokens,
      compactionCount: compactions.length,
      latestCompaction: latestCompaction
        ? {
            timestamp: latestCompaction.timestamp,
            tokensBefore: latestCompaction.tokensBefore,
            tokensAfter: latestCompaction.tokensAfter,
            summarizedMessages: latestCompaction.summarizedMessages,
            reason: latestCompaction.reason
          }
        : undefined,
      usage: this.getSessionUsageSnapshot(chatId, id)
    };
  }

  getSessionUsageSnapshot(chatId: string, sessionId?: string): SessionUsageSnapshot {
    const id = sessionId ? this.sanitizeSessionId(sessionId) : this.getActiveSession(chatId);
    const out: SessionUsageSnapshot = {
      runCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0
    };
    for (const row of this.readRunSummaries(chatId)) {
      if (row.sessionId !== id) continue;
      const usage = row.usage as SessionUsageSnapshot | undefined;
      out.runCount += 1;
      for (const key of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "totalTokens"] as const) {
        out[key] += Number(usage?.[key] ?? 0);
      }
    }

    return out;
  }

  readMemory(chatId: string): string {
    this.migrateLegacyMemory(chatId);
    const parts: string[] = [];
    const globalPath = this.getGlobalMemoryFile();
    const chatPath = this.getChatMemoryFile(chatId);

    if (existsSync(globalPath)) {
      try {
        const content = readFileSync(globalPath, "utf8").trim();
        if (content) parts.push(`### Global\n${content}`);
      } catch {
        // ignore
      }
    }

    if (existsSync(chatPath)) {
      try {
        const content = readFileSync(chatPath, "utf8").trim();
        if (content) parts.push(`### Chat\n${content}`);
      } catch {
        // ignore
      }
    }

    return parts.length === 0 ? "(no working memory yet)" : parts.join("\n\n");
  }
}
