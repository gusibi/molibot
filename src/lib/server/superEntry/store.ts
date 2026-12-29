import { existsSync, mkdirSync, rmSync, copyFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { tokenizeConversationSearch } from "$lib/server/sessions/conversationSearch.js";
import type {
  SuperEntryActivity,
  SuperEntryAttempt,
  SuperEntryClarification,
  SuperEntryConversationRef,
  SuperEntryDelivery,
  SuperEntryEvent,
  SuperEntryFocusState,
  SuperEntryMessage,
  SuperEntryProjectProfile,
  SuperEntryRequest,
  SuperEntryRequestGroup,
  SuperEntryRequestStatus,
  SuperEntryScope,
  SuperEntryTopic
} from "$lib/shared/superEntry.js";

export const SUPER_ENTRY_PAGE_SIZE = 50;
export const SUPER_ENTRY_FOCUS_HISTORY_LIMIT = 10;
export const SUPER_ENTRY_SHORT_TERM_TURNS = 20;

export function superEntryScopeKey(scope: SuperEntryScope): string {
  if (scope.kind === "app") {
    return `app:${encodeURIComponent(scope.operatorId)}:${encodeURIComponent(scope.workspaceId)}`;
  }
  return [
    "bot",
    scope.channel,
    scope.instanceId,
    scope.chatId,
    scope.threadId ?? "",
    scope.senderId ?? ""
  ].map((part) => encodeURIComponent(part)).join(":");
}

/** Group chats must not search or DM through the super entry. */
export function isGroupScope(scope: SuperEntryScope): boolean {
  if (scope.kind !== "bot") return false;
  if (scope.isGroup === true) return true;
  return scope.chatId.startsWith("group:") || scope.chatId.startsWith("group/") || scope.chatId.startsWith("-");
}

interface RequestRow {
  id: string; scope_key: string; source_message_id: string | null; source: string | null;
  operator_id: string; text: string; attachments_json: string | null; action: string;
  route_kind: string; target_json: string | null; status: string; conversation_id: string | null;
  session_id: string | null; agent_id: string | null; project_id: string | null;
  parent_request_id: string | null; independent: number | null; waiting_reason: string | null;
  error: string | null; clarification_id: string | null; approval_request_id: string | null;
  created_at: string; updated_at: string; completed_at: string | null; first_send_seq: number;
  streaming_text: string | null;
}

function requestFromRow(row: RequestRow): SuperEntryRequest {
  return {
    id: row.id, scopeKey: row.scope_key,
    sourceMessageId: row.source_message_id ?? undefined, source: row.source ?? undefined,
    operatorId: row.operator_id, text: row.text,
    attachments: row.attachments_json ? JSON.parse(row.attachments_json) : undefined,
    action: row.action as SuperEntryRequest["action"], routeKind: row.route_kind as SuperEntryRequest["routeKind"],
    target: row.target_json ? JSON.parse(row.target_json) : undefined,
    status: row.status as SuperEntryRequestStatus,
    conversationId: row.conversation_id ?? undefined, sessionId: row.session_id ?? undefined,
    agentId: row.agent_id ?? undefined, projectId: row.project_id ?? undefined,
    parentRequestId: row.parent_request_id ?? undefined, independent: Boolean(row.independent),
    waitingReason: row.waiting_reason ?? undefined, error: row.error ?? undefined,
    clarificationId: row.clarification_id ?? undefined, approvalRequestId: row.approval_request_id ?? undefined,
    createdAt: row.created_at, updatedAt: row.updated_at, completedAt: row.completed_at ?? undefined,
    firstSendSeq: row.first_send_seq, streamingText: row.streaming_text ?? undefined
  };
}

function messageFromRow(row: any): SuperEntryMessage {
  return {
    id: row.id, scopeKey: row.scope_key, requestId: row.request_id ?? undefined,
    conversationId: row.conversation_id ?? undefined, role: row.role, content: row.content,
    attachments: row.attachments_json ? JSON.parse(row.attachments_json) : undefined,
    retention: row.retention, createdAt: row.created_at, incomplete: row.incomplete ? true : undefined
  };
}

function attemptFromRow(row: any): SuperEntryAttempt {
  return {
    id: row.id, requestId: row.request_id, conversationId: row.conversation_id ?? undefined,
    sessionId: row.session_id ?? undefined, target: row.target_json ? JSON.parse(row.target_json) : undefined,
    runId: row.run_id ?? undefined, status: row.status,
    approvalRequestId: row.approval_request_id ?? undefined, approvalStatus: row.approval_status ?? undefined,
    startedAt: row.started_at, updatedAt: row.updated_at, completedAt: row.completed_at ?? undefined,
    error: row.error ?? undefined, sideEffects: row.side_effects_json ? JSON.parse(row.side_effects_json) : undefined
  };
}

function clarificationFromRow(row: any): SuperEntryClarification {
  return {
    id: row.id, scopeKey: row.scope_key, requestId: row.request_id, operatorId: row.operator_id,
    prompt: row.prompt, options: JSON.parse(row.options_json), selectedOptionId: row.selected_option_id ?? undefined,
    status: row.status, expiresAt: row.expires_at, createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? undefined, candidateTargets: JSON.parse(row.candidate_targets_json ?? "[]")
  };
}

function deliveryFromRow(row: any): SuperEntryDelivery {
  return {
    id: row.id, scopeKey: row.scope_key, requestId: row.request_id, channel: row.channel,
    chatId: row.chat_id, threadId: row.thread_id ?? undefined, status: row.status,
    idempotencyKey: row.idempotency_key, content: row.content,
    platformMessageId: row.platform_message_id ?? undefined, error: row.error ?? undefined,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

function topicFromRow(row: any): SuperEntryTopic {
  return {
    id: row.id, scopeKey: row.scope_key, title: row.title, summary: row.summary ?? undefined,
    conversationRef: row.conversation_ref_json ? JSON.parse(row.conversation_ref_json) : undefined,
    lastActivityAt: row.last_activity_at, lastRemovedAt: row.last_removed_at ?? undefined
  };
}

export interface ListMessagesOptions { requestId?: string; conversationId?: string; limit?: number; before?: string; }
export interface RequestFilter {
  scopeKey: string; statuses?: SuperEntryRequestStatus[]; conversationId?: string;
  parentRequestId?: string; limit?: number;
}
export interface SearchStoreInput {
  scopeKeys: string[]; query?: string; from?: string; to?: string;
  requestIds?: string[]; conversationIds?: string[];
  roles?: Array<"user" | "assistant" | "notice" | "clarification">; limit?: number;
}
export interface SearchStoreHit { message: SuperEntryMessage; rank: number; }

const MESSAGE_RETENTION = new Set(["standard", "no_memory", "not_searchable", "turn_only"]);

export class SuperEntryStore {
  readonly dbPath: string;
  private readonly db: DatabaseSync;
  private readonly fts5Enabled: boolean;
  private closed = false;

  constructor(dbPath: string = storagePaths.superEntryDbFile) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.migrate();
    try {
      this.db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS entry_messages_fts USING fts5(
        message_id UNINDEXED, scope_key UNINDEXED, tokens, content, tokenize='unicode61'
      )`);
      this.fts5Enabled = true;
    } catch {
      this.fts5Enabled = false;
    }
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS entry_conversations (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, target_json TEXT, conversation_ref_json TEXT,
        title TEXT, status TEXT NOT NULL DEFAULT 'idle', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entry_conversations_scope_idx ON entry_conversations(scope_key);

      CREATE TABLE IF NOT EXISTS entry_messages (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, request_id TEXT, conversation_id TEXT,
        role TEXT NOT NULL, content TEXT NOT NULL, attachments_json TEXT,
        retention TEXT NOT NULL DEFAULT 'standard', incomplete INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entry_messages_scope_created_idx ON entry_messages(scope_key, created_at DESC);
      CREATE INDEX IF NOT EXISTS entry_messages_request_idx ON entry_messages(request_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS entry_messages_conversation_idx ON entry_messages(conversation_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS entry_message_terms (
        term TEXT NOT NULL, message_id TEXT NOT NULL, scope_key TEXT NOT NULL, PRIMARY KEY(term, message_id)
      );
      CREATE INDEX IF NOT EXISTS entry_message_terms_scope_idx ON entry_message_terms(scope_key, term);

      CREATE TABLE IF NOT EXISTS entry_requests (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, source_message_id TEXT, source TEXT,
        operator_id TEXT NOT NULL, text TEXT NOT NULL, attachments_json TEXT,
        action TEXT NOT NULL, route_kind TEXT NOT NULL, target_json TEXT, status TEXT NOT NULL,
        conversation_id TEXT, session_id TEXT, agent_id TEXT, project_id TEXT,
        parent_request_id TEXT, independent INTEGER NOT NULL DEFAULT 0, waiting_reason TEXT,
        error TEXT, clarification_id TEXT, approval_request_id TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT,
        first_send_seq INTEGER NOT NULL DEFAULT 0, streaming_text TEXT
      );
      CREATE INDEX IF NOT EXISTS entry_requests_scope_seq_idx ON entry_requests(scope_key, first_send_seq DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS entry_requests_source_unique
        ON entry_requests(scope_key, source_message_id) WHERE source_message_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS entry_attempts (
        id TEXT PRIMARY KEY, request_id TEXT NOT NULL, conversation_id TEXT, session_id TEXT,
        target_json TEXT, run_id TEXT, status TEXT NOT NULL, approval_request_id TEXT,
        approval_status TEXT, started_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        completed_at TEXT, error TEXT, side_effects_json TEXT
      );
      CREATE INDEX IF NOT EXISTS entry_attempts_request_idx ON entry_attempts(request_id, started_at ASC);

      CREATE TABLE IF NOT EXISTS entry_topics (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, title TEXT NOT NULL, summary TEXT,
        conversation_ref_json TEXT, last_activity_at TEXT NOT NULL, last_removed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS entry_topics_scope_idx ON entry_topics(scope_key, last_activity_at DESC);

      CREATE TABLE IF NOT EXISTS entry_activities (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, request_id TEXT, conversation_id TEXT,
        kind TEXT NOT NULL, summary TEXT NOT NULL, detail_json TEXT, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entry_activities_scope_idx ON entry_activities(scope_key, created_at DESC);

      CREATE TABLE IF NOT EXISTS entry_clarifications (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, request_id TEXT NOT NULL, operator_id TEXT NOT NULL,
        prompt TEXT NOT NULL, options_json TEXT NOT NULL, selected_option_id TEXT, status TEXT NOT NULL,
        expires_at TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT, candidate_targets_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entry_clarifications_scope_idx ON entry_clarifications(scope_key, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS entry_deliveries (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, request_id TEXT NOT NULL, channel TEXT NOT NULL,
        chat_id TEXT NOT NULL, thread_id TEXT, status TEXT NOT NULL, idempotency_key TEXT NOT NULL,
        content TEXT NOT NULL, platform_message_id TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS entry_deliveries_idem_unique ON entry_deliveries(idempotency_key);
      CREATE INDEX IF NOT EXISTS entry_deliveries_scope_idx ON entry_deliveries(scope_key, created_at DESC);

      CREATE TABLE IF NOT EXISTS entry_focus (
        scope_key TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS entry_default_sessions (
        scope_key TEXT NOT NULL, target_key TEXT NOT NULL, conversation_ref_json TEXT NOT NULL,
        updated_at TEXT NOT NULL, PRIMARY KEY(scope_key, target_key)
      );

      CREATE TABLE IF NOT EXISTS entry_project_profiles (
        workspace_id TEXT NOT NULL, project_id TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        aliases_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL, PRIMARY KEY(workspace_id, project_id)
      );

      CREATE TABLE IF NOT EXISTS entry_events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, scope_key TEXT NOT NULL, type TEXT NOT NULL,
        request_id TEXT, conversation_id TEXT, payload_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entry_events_scope_seq_idx ON entry_events(scope_key, seq);

      CREATE TABLE IF NOT EXISTS entry_deletions (
        scope_key TEXT NOT NULL, deleted_before TEXT NOT NULL, deleted_at TEXT NOT NULL,
        PRIMARY KEY(scope_key, deleted_before)
      );
    `);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  appendEvent(input: Omit<SuperEntryEvent, "seq" | "createdAt"> & { createdAt?: string }): SuperEntryEvent {
    const createdAt = input.createdAt ?? new Date().toISOString();
    const result = this.db.prepare(`INSERT INTO entry_events(scope_key, type, request_id, conversation_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(
      input.scopeKey, input.type, input.requestId ?? null, input.conversationId ?? null,
      JSON.stringify(input.payload ?? {}), createdAt
    );
    const seq = Number(result.lastInsertRowid);
    this.updateFocus(input.scopeKey, (state) => ({ ...state, lastCommittedSeq: Math.max(state.lastCommittedSeq, seq), updatedAt: createdAt }));
    return { ...input, seq, createdAt };
  }

  listEvents(scopeKey: string, afterSeq = 0, limit = 500): SuperEntryEvent[] {
    const rows = this.db.prepare(`SELECT * FROM entry_events WHERE scope_key = ? AND seq > ? ORDER BY seq ASC LIMIT ?`)
      .all(scopeKey, afterSeq, limit) as any[];
    return rows.map((row) => ({
      seq: Number(row.seq), scopeKey: row.scope_key, type: row.type,
      requestId: row.request_id ?? undefined, conversationId: row.conversation_id ?? undefined,
      payload: JSON.parse(row.payload_json), createdAt: row.created_at
    }));
  }

  nextRequestSeq(scopeKey: string): number {
    const row = this.db.prepare("SELECT COALESCE(MAX(first_send_seq), 0) + 1 AS seq FROM entry_requests WHERE scope_key = ?").get(scopeKey) as { seq: number };
    return Number(row.seq);
  }

  createRequest(input: Omit<SuperEntryRequest, "firstSendSeq" | "createdAt" | "updatedAt"> & { firstSendSeq?: number; createdAt?: string; updatedAt?: string }): SuperEntryRequest {
    const now = input.createdAt ?? new Date().toISOString();
    const firstSendSeq = input.firstSendSeq ?? this.nextRequestSeq(input.scopeKey);
    this.db.prepare(`INSERT INTO entry_requests
      (id, scope_key, source_message_id, source, operator_id, text, attachments_json, action, route_kind, target_json, status, conversation_id, session_id, agent_id, project_id, parent_request_id, independent, waiting_reason, error, clarification_id, approval_request_id, created_at, updated_at, completed_at, first_send_seq, streaming_text)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      input.id, input.scopeKey, input.sourceMessageId ?? null, input.source ?? null, input.operatorId,
      input.text, input.attachments ? JSON.stringify(input.attachments) : null, input.action, input.routeKind,
      input.target ? JSON.stringify(input.target) : null, input.status, input.conversationId ?? null,
      input.sessionId ?? null, input.agentId ?? null, input.projectId ?? null, input.parentRequestId ?? null,
      input.independent ? 1 : 0, input.waitingReason ?? null, input.error ?? null, input.clarificationId ?? null,
      input.approvalRequestId ?? null, now, input.updatedAt ?? now, input.completedAt ?? null, firstSendSeq, input.streamingText ?? null
    );
    return this.getRequest(input.id)!;
  }

  getRequest(id: string): SuperEntryRequest | null {
    const row = this.db.prepare("SELECT * FROM entry_requests WHERE id = ?").get(id) as unknown as RequestRow | undefined;
    return row ? requestFromRow(row) : null;
  }

  getRequestBySource(scopeKey: string, sourceMessageId: string): SuperEntryRequest | null {
    const row = this.db.prepare("SELECT * FROM entry_requests WHERE scope_key = ? AND source_message_id = ?")
      .get(scopeKey, sourceMessageId) as unknown as RequestRow | undefined;
    return row ? requestFromRow(row) : null;
  }

  updateRequest(id: string, patch: Partial<Pick<SuperEntryRequest,
    "status" | "conversationId" | "sessionId" | "agentId" | "projectId" | "parentRequestId" |
    "independent" | "waitingReason" | "error" | "clarificationId" | "approvalRequestId" |
    "completedAt" | "streamingText" | "action" | "routeKind" | "target" | "text"
  >>): SuperEntryRequest | null {
    const current = this.getRequest(id);
    if (!current) return null;
    const merged = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.db.prepare(`UPDATE entry_requests SET status=?, conversation_id=?, session_id=?, agent_id=?, project_id=?, parent_request_id=?, independent=?, waiting_reason=?, error=?, clarification_id=?, approval_request_id=?, completed_at=?, streaming_text=?, action=?, route_kind=?, target_json=?, text=?, updated_at=? WHERE id=?`).run(
      merged.status, merged.conversationId ?? null, merged.sessionId ?? null, merged.agentId ?? null,
      merged.projectId ?? null, merged.parentRequestId ?? null, merged.independent ? 1 : 0,
      merged.waitingReason ?? null, merged.error ?? null, merged.clarificationId ?? null,
      merged.approvalRequestId ?? null, merged.completedAt ?? null, merged.streamingText ?? null,
      merged.action, merged.routeKind, merged.target ? JSON.stringify(merged.target) : null,
      merged.text, merged.updatedAt, id
    );
    return this.getRequest(id);
  }

  listRequests(filter: RequestFilter): SuperEntryRequest[] {
    const where = ["scope_key = ?"];
    const params: any[] = [filter.scopeKey];
    if (filter.statuses?.length) {
      where.push(`status IN (${filter.statuses.map(() => "?").join(",")})`);
      params.push(...filter.statuses);
    }
    if (filter.conversationId) { where.push("conversation_id = ?"); params.push(filter.conversationId); }
    if (filter.parentRequestId) { where.push("parent_request_id = ?"); params.push(filter.parentRequestId); }
    params.push(Math.max(1, Math.min(500, filter.limit ?? 200)));
    const rows = this.db.prepare(`SELECT * FROM entry_requests WHERE ${where.join(" AND ")} ORDER BY first_send_seq DESC LIMIT ?`).all(...params) as unknown as RequestRow[];
    return rows.map(requestFromRow);
  }

  listRequestsByStatuses(statuses: SuperEntryRequestStatus[], limit = 500): SuperEntryRequest[] {
    const rows = this.db.prepare(`SELECT * FROM entry_requests WHERE status IN (${statuses.map(() => "?").join(",")}) ORDER BY first_send_seq ASC LIMIT ?`)
      .all(...statuses, limit) as unknown as RequestRow[];
    return rows.map(requestFromRow);
  }

  pageRequestGroups(scopeKey: string, cursor?: string | null, limit = SUPER_ENTRY_PAGE_SIZE): {
    groups: SuperEntryRequestGroup[]; nextCursor?: string; hasMore: boolean;
  } {
    const pageSize = Math.max(1, Math.min(SUPER_ENTRY_PAGE_SIZE, limit));
    const params: any[] = [scopeKey];
    const cursorSeq = cursor ? Number(cursor) : NaN;
    let cursorSql = "AND parent_request_id IS NULL";
    if (Number.isFinite(cursorSeq) && cursorSeq > 0) {
      cursorSql += " AND first_send_seq < ?";
      params.push(cursorSeq);
    }
    params.push(pageSize + 1);
    const topRows = this.db.prepare(`SELECT * FROM entry_requests WHERE scope_key = ? ${cursorSql} ORDER BY first_send_seq DESC LIMIT ?`).all(...params) as unknown as RequestRow[];
    const hasMore = topRows.length > pageSize;
    const pageRows = topRows.slice(0, pageSize).map(requestFromRow);
    const groups = pageRows.map((request) => this.buildRequestGroup(request));
    const nextCursor = hasMore && pageRows.length > 0 ? String(pageRows[pageRows.length - 1].firstSendSeq) : undefined;
    return { groups, nextCursor, hasMore };
  }

  buildRequestGroup(request: SuperEntryRequest): SuperEntryRequestGroup {
    const childRows = this.db.prepare("SELECT * FROM entry_requests WHERE scope_key = ? AND parent_request_id = ? ORDER BY first_send_seq ASC")
      .all(request.scopeKey, request.id) as unknown as RequestRow[];
    return {
      request,
      supplements: childRows.map(requestFromRow),
      messages: this.listMessagesForRequest(request.id),
      attempts: this.listAttempts(request.id),
      clarification: this.getClarificationByRequest(request.id) ?? undefined,
      pendingApproval: undefined,
      firstSendSeq: request.firstSendSeq
    };
  }

  appendMessage(input: Omit<SuperEntryMessage, "createdAt" | "retention"> & { retention?: SuperEntryMessage["retention"]; createdAt?: string }): SuperEntryMessage {
    const retention = input.retention && MESSAGE_RETENTION.has(input.retention) ? input.retention : "standard";
    const createdAt = input.createdAt ?? new Date().toISOString();
    const message: SuperEntryMessage = { ...input, retention, createdAt, incomplete: input.incomplete || undefined };
    this.tx(() => {
      this.db.prepare(`INSERT INTO entry_messages
        (id, scope_key, request_id, conversation_id, role, content, attachments_json, retention, incomplete, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        message.id, message.scopeKey, message.requestId ?? null, message.conversationId ?? null,
        message.role, message.content, message.attachments ? JSON.stringify(message.attachments) : null,
        retention, message.incomplete ? 1 : 0, createdAt
      );
      if (retention === "standard" && (message.role === "user" || message.role === "assistant")) {
        this.indexMessage(message);
      }
    });
    return message;
  }

  updateMessageContent(id: string, patch: { content?: string; incomplete?: boolean; retention?: SuperEntryMessage["retention"] }): SuperEntryMessage | null {
    const existing = this.getMessage(id);
    if (!existing) return null;
    const retention = patch.retention && MESSAGE_RETENTION.has(patch.retention) ? patch.retention : existing.retention;
    const content = patch.content ?? existing.content;
    const incomplete = patch.incomplete ?? existing.incomplete;
    this.tx(() => {
      this.db.prepare("UPDATE entry_messages SET content = ?, incomplete = ?, retention = ? WHERE id = ?")
        .run(content, incomplete ? 1 : 0, retention, id);
      this.deleteIndexedMessage(id);
      if (retention === "standard" && (existing.role === "user" || existing.role === "assistant")) {
        this.indexMessage({ ...existing, content, retention, incomplete });
      }
    });
    return this.getMessage(id);
  }

  private indexMessage(message: SuperEntryMessage): void {
    if (!message.content.trim()) return;
    const tokens = tokenizeConversationSearch(message.content);
    if (this.fts5Enabled) {
      this.db.prepare("INSERT INTO entry_messages_fts(message_id, scope_key, tokens, content) VALUES (?, ?, ?, ?)")
        .run(message.id, message.scopeKey, tokens.join(" "), message.content);
    }
    const insertTerm = this.db.prepare("INSERT OR IGNORE INTO entry_message_terms(term, message_id, scope_key) VALUES (?, ?, ?)");
    for (const term of tokens) insertTerm.run(term, message.id, message.scopeKey);
  }

  private deleteIndexedMessage(messageId: string): void {
    if (this.fts5Enabled) this.db.prepare("DELETE FROM entry_messages_fts WHERE message_id = ?").run(messageId);
    this.db.prepare("DELETE FROM entry_message_terms WHERE message_id = ?").run(messageId);
  }

  getMessage(id: string): SuperEntryMessage | null {
    const row = this.db.prepare("SELECT * FROM entry_messages WHERE id = ?").get(id) as any;
    return row ? messageFromRow(row) : null;
  }

  listMessages(scopeKey: string, options: ListMessagesOptions = {}): SuperEntryMessage[] {
    const where = ["scope_key = ?"];
    const params: any[] = [scopeKey];
    if (options.requestId) { where.push("request_id = ?"); params.push(options.requestId); }
    if (options.conversationId) { where.push("conversation_id = ?"); params.push(options.conversationId); }
    if (options.before) { where.push("created_at < ?"); params.push(options.before); }
    params.push(Math.max(1, Math.min(500, options.limit ?? 200)));
    const rows = this.db.prepare(`SELECT * FROM entry_messages WHERE ${where.join(" AND ")} ORDER BY created_at ASC, rowid ASC LIMIT ?`).all(...params) as any[];
    return rows.map(messageFromRow);
  }

  listMessagesForRequest(requestId: string): SuperEntryMessage[] {
    const rows = this.db.prepare("SELECT * FROM entry_messages WHERE request_id = ? ORDER BY created_at ASC, rowid ASC").all(requestId) as any[];
    return rows.map(messageFromRow);
  }

  listShortTermMessages(scopeKey: string, turns = SUPER_ENTRY_SHORT_TERM_TURNS): SuperEntryMessage[] {
    const rows = this.db.prepare(`SELECT * FROM entry_messages WHERE scope_key = ?
      ORDER BY created_at DESC, rowid DESC LIMIT ?`).all(scopeKey, turns * 8) as any[];
    const messages = rows.map(messageFromRow).reverse();
    const turnKeys: string[] = [];
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const key = messages[i].requestId ?? messages[i].conversationId ?? messages[i].id;
      if (!turnKeys.includes(key)) turnKeys.push(key);
      if (turnKeys.length >= turns) break;
    }
    const allowed = new Set(turnKeys);
    return messages.filter((message) => allowed.has(message.requestId ?? message.conversationId ?? message.id));
  }

  search(input: SearchStoreInput): SearchStoreHit[] {
    if (input.scopeKeys.length === 0) return [];
    const tokens = input.query ? tokenizeConversationSearch(input.query) : [];
    const where: string[] = [];
    const params: any[] = [];
    where.push(`m.scope_key IN (${input.scopeKeys.map(() => "?").join(",")})`);
    params.push(...input.scopeKeys);
    where.push("m.retention = 'standard'");
    if (input.from) { where.push("m.created_at >= ?"); params.push(input.from); }
    if (input.to) { where.push("m.created_at < ?"); params.push(input.to); }
    if (input.requestIds?.length) {
      where.push(`m.request_id IN (${input.requestIds.map(() => "?").join(",")})`);
      params.push(...input.requestIds);
    }
    if (input.conversationIds?.length) {
      where.push(`m.conversation_id IN (${input.conversationIds.map(() => "?").join(",")})`);
      params.push(...input.conversationIds);
    }
    if (input.roles?.length) {
      where.push(`m.role IN (${input.roles.map(() => "?").join(",")})`);
      params.push(...input.roles);
    }
    const limit = input.limit ?? 50;
    let rows: any[];
    if (tokens.length > 0) {
      if (this.fts5Enabled) {
        const match = tokens.map((token) => `"${token.replaceAll('"', '""')}"`).join(" OR ");
        rows = this.db.prepare(`SELECT m.*, bm25(entry_messages_fts) AS rank FROM entry_messages_fts
          JOIN entry_messages m ON m.id = entry_messages_fts.message_id
          WHERE entry_messages_fts MATCH ? AND ${where.join(" AND ")}
          ORDER BY rank ASC, m.created_at DESC LIMIT ?`).all(match, ...params, limit) as any[];
      } else {
        rows = this.db.prepare(`SELECT m.*, COUNT(DISTINCT t.term) AS rank FROM entry_message_terms t
          JOIN entry_messages m ON m.id = t.message_id
          WHERE t.term IN (${tokens.map(() => "?").join(",")}) AND ${where.join(" AND ")}
          GROUP BY m.id ORDER BY rank DESC, m.created_at DESC LIMIT ?`).all(...tokens, ...params, limit) as any[];
      }
    } else {
      rows = this.db.prepare(`SELECT m.* FROM entry_messages m WHERE ${where.join(" AND ")}
        ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`).all(...params, limit) as any[];
    }
    return rows.map((row) => ({ message: messageFromRow(row), rank: Number(row.rank ?? 0) }));
  }

  listMessagesInRange(scopeKeys: string[], range: { from?: string; to?: string; limit?: number }): SuperEntryMessage[] {
    if (scopeKeys.length === 0) return [];
    const where = [`scope_key IN (${scopeKeys.map(() => "?").join(",")})`, "retention = 'standard'"];
    const params: any[] = [...scopeKeys];
    if (range.from) { where.push("created_at >= ?"); params.push(range.from); }
    if (range.to) { where.push("created_at < ?"); params.push(range.to); }
    const rows = this.db.prepare(`SELECT * FROM entry_messages WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`)
      .all(...params, range.limit ?? 200) as any[];
    return rows.map(messageFromRow);
  }

  createAttempt(input: Omit<SuperEntryAttempt, "startedAt" | "updatedAt"> & { startedAt?: string; updatedAt?: string }): SuperEntryAttempt {
    const now = input.startedAt ?? new Date().toISOString();
    this.db.prepare(`INSERT INTO entry_attempts
      (id, request_id, conversation_id, session_id, target_json, run_id, status, approval_request_id, approval_status, started_at, updated_at, completed_at, error, side_effects_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      input.id, input.requestId, input.conversationId ?? null, input.sessionId ?? null,
      input.target ? JSON.stringify(input.target) : null, input.runId ?? null, input.status,
      input.approvalRequestId ?? null, input.approvalStatus ?? null, now, input.updatedAt ?? now,
      input.completedAt ?? null, input.error ?? null, input.sideEffects ? JSON.stringify(input.sideEffects) : null
    );
    return this.getAttempt(input.id)!;
  }

  updateAttempt(id: string, patch: Partial<Pick<SuperEntryAttempt,
    "status" | "runId" | "approvalRequestId" | "approvalStatus" | "completedAt" | "error" | "sideEffects" | "conversationId" | "sessionId"
  >>): SuperEntryAttempt | null {
    const existing = this.getAttempt(id);
    if (!existing) return null;
    const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    this.db.prepare(`UPDATE entry_attempts SET status=?, run_id=?, approval_request_id=?, approval_status=?, updated_at=?, completed_at=?, error=?, side_effects_json=?, conversation_id=?, session_id=? WHERE id=?`).run(
      next.status, next.runId ?? null, next.approvalRequestId ?? null, next.approvalStatus ?? null,
      next.updatedAt, next.completedAt ?? null, next.error ?? null,
      next.sideEffects ? JSON.stringify(next.sideEffects) : null, next.conversationId ?? null, next.sessionId ?? null, id
    );
    return this.getAttempt(id);
  }

  getAttempt(id: string): SuperEntryAttempt | null {
    const row = this.db.prepare("SELECT * FROM entry_attempts WHERE id = ?").get(id) as any;
    return row ? attemptFromRow(row) : null;
  }

  listAttempts(requestId: string): SuperEntryAttempt[] {
    const rows = this.db.prepare("SELECT * FROM entry_attempts WHERE request_id = ? ORDER BY started_at ASC").all(requestId) as any[];
    return rows.map(attemptFromRow);
  }

  listUnfinishedAttempts(): SuperEntryAttempt[] {
    const rows = this.db.prepare("SELECT * FROM entry_attempts WHERE status IN ('running','waiting_approval','needs_verification') ORDER BY started_at ASC").all() as any[];
    return rows.map(attemptFromRow);
  }

  addActivity(input: Omit<SuperEntryActivity, "createdAt"> & { createdAt?: string }): SuperEntryActivity {
    const createdAt = input.createdAt ?? new Date().toISOString();
    this.db.prepare(`INSERT INTO entry_activities(id, scope_key, request_id, conversation_id, kind, summary, detail_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      input.id, input.scopeKey, input.requestId ?? null, input.conversationId ?? null,
      input.kind, input.summary, input.detail ? JSON.stringify(input.detail) : null, createdAt
    );
    return { ...input, createdAt };
  }

  listActivities(scopeKey: string, options: { requestId?: string; from?: string; to?: string; limit?: number } = {}): SuperEntryActivity[] {
    const where = ["scope_key = ?"];
    const params: any[] = [scopeKey];
    if (options.requestId) { where.push("request_id = ?"); params.push(options.requestId); }
    if (options.from) { where.push("created_at >= ?"); params.push(options.from); }
    if (options.to) { where.push("created_at < ?"); params.push(options.to); }
    params.push(options.limit ?? 200);
    const rows = this.db.prepare(`SELECT * FROM entry_activities WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`).all(...params) as any[];
    return rows.map((row) => ({
      id: row.id, scopeKey: row.scope_key, requestId: row.request_id ?? undefined,
      conversationId: row.conversation_id ?? undefined, kind: row.kind, summary: row.summary,
      detail: row.detail_json ? JSON.parse(row.detail_json) : undefined, createdAt: row.created_at
    }));
  }

  createClarification(input: Omit<SuperEntryClarification, "createdAt"> & { createdAt?: string }): SuperEntryClarification {
    const createdAt = input.createdAt ?? new Date().toISOString();
    this.db.prepare(`INSERT INTO entry_clarifications
      (id, scope_key, request_id, operator_id, prompt, options_json, selected_option_id, status, expires_at, created_at, resolved_at, candidate_targets_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      input.id, input.scopeKey, input.requestId, input.operatorId, input.prompt,
      JSON.stringify(input.options), input.selectedOptionId ?? null, input.status,
      input.expiresAt, createdAt, input.resolvedAt ?? null, JSON.stringify(input.candidateTargets)
    );
    return { ...input, createdAt };
  }

  getClarification(id: string): SuperEntryClarification | null {
    const row = this.db.prepare("SELECT * FROM entry_clarifications WHERE id = ?").get(id) as any;
    return row ? clarificationFromRow(row) : null;
  }

  listClarifications(scopeKey: string, limit = 100): SuperEntryClarification[] {
    const rows = this.db.prepare("SELECT * FROM entry_clarifications WHERE scope_key = ? ORDER BY created_at DESC LIMIT ?")
      .all(scopeKey, Math.max(1, Math.min(500, limit))) as any[];
    return rows.map(clarificationFromRow);
  }

  getClarificationByRequest(requestId: string): SuperEntryClarification | null {
    const row = this.db.prepare("SELECT * FROM entry_clarifications WHERE request_id = ? ORDER BY created_at DESC LIMIT 1").get(requestId) as any;
    return row ? clarificationFromRow(row) : null;
  }

  listPendingClarifications(scopeKey: string, now = new Date().toISOString()): SuperEntryClarification[] {
    const rows = this.db.prepare("SELECT * FROM entry_clarifications WHERE scope_key = ? AND status = 'pending' ORDER BY created_at ASC").all(scopeKey) as any[];
    const out: SuperEntryClarification[] = [];
    for (const row of rows) {
      const item = clarificationFromRow(row);
      if (item.expiresAt <= now) {
        this.updateClarification(item.id, { status: "expired", resolvedAt: now });
        continue;
      }
      out.push(item);
    }
    return out;
  }

  updateClarification(id: string, patch: Partial<Pick<SuperEntryClarification, "status" | "selectedOptionId" | "resolvedAt">>): SuperEntryClarification | null {
    const existing = this.getClarification(id);
    if (!existing) return null;
    const next = { ...existing, ...patch };
    this.db.prepare("UPDATE entry_clarifications SET status=?, selected_option_id=?, resolved_at=? WHERE id=?")
      .run(next.status, next.selectedOptionId ?? null, next.resolvedAt ?? null, id);
    return this.getClarification(id);
  }

  invalidatePendingClarifications(scopeKey: string): number {
    const result = this.db.prepare("UPDATE entry_clarifications SET status = 'invalid', resolved_at = ? WHERE scope_key = ? AND status = 'pending'")
      .run(new Date().toISOString(), scopeKey);
    return Number(result.changes ?? 0);
  }

  ensureDelivery(input: Omit<SuperEntryDelivery, "createdAt" | "updatedAt" | "status"> & { status?: SuperEntryDelivery["status"]; createdAt?: string }): { delivery: SuperEntryDelivery; created: boolean } {
    const existing = this.db.prepare("SELECT * FROM entry_deliveries WHERE idempotency_key = ?").get(input.idempotencyKey) as any;
    if (existing) return { delivery: deliveryFromRow(existing), created: false };
    const now = input.createdAt ?? new Date().toISOString();
    this.db.prepare(`INSERT INTO entry_deliveries
      (id, scope_key, request_id, channel, chat_id, thread_id, status, idempotency_key, content, platform_message_id, error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      input.id, input.scopeKey, input.requestId, input.channel, input.chatId, input.threadId ?? null,
      input.status ?? "pending", input.idempotencyKey, input.content, input.platformMessageId ?? null,
      input.error ?? null, now, now
    );
    const row = this.db.prepare("SELECT * FROM entry_deliveries WHERE idempotency_key = ?").get(input.idempotencyKey) as any;
    return { delivery: deliveryFromRow(row), created: true };
  }

  updateDelivery(id: string, patch: Partial<Pick<SuperEntryDelivery, "status" | "platformMessageId" | "error" | "content">>): SuperEntryDelivery | null {
    const row = this.db.prepare("SELECT * FROM entry_deliveries WHERE id = ?").get(id) as any;
    if (!row) return null;
    const existing = deliveryFromRow(row);
    const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    this.db.prepare("UPDATE entry_deliveries SET status=?, platform_message_id=?, error=?, content=?, updated_at=? WHERE id=?")
      .run(next.status, next.platformMessageId ?? null, next.error ?? null, next.content, next.updatedAt, id);
    return deliveryFromRow(this.db.prepare("SELECT * FROM entry_deliveries WHERE id = ?").get(id) as any);
  }

  listDeliveries(scopeKey: string, options: { statuses?: SuperEntryDelivery["status"][]; requestId?: string; limit?: number } = {}): SuperEntryDelivery[] {
    const where = ["scope_key = ?"];
    const params: any[] = [scopeKey];
    if (options.statuses?.length) {
      where.push(`status IN (${options.statuses.map(() => "?").join(",")})`);
      params.push(...options.statuses);
    }
    if (options.requestId) { where.push("request_id = ?"); params.push(options.requestId); }
    params.push(options.limit ?? 200);
    const rows = this.db.prepare(`SELECT * FROM entry_deliveries WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`).all(...params) as any[];
    return rows.map(deliveryFromRow);
  }

  getFocus(scopeKey: string): SuperEntryFocusState {
    const row = this.db.prepare("SELECT state_json FROM entry_focus WHERE scope_key = ?").get(scopeKey) as { state_json: string } | undefined;
    if (!row) return { recentSessions: [], lastCommittedSeq: 0, updatedAt: new Date().toISOString() };
    const parsed = JSON.parse(row.state_json) as Partial<SuperEntryFocusState>;
    return {
      recentSessions: Array.isArray(parsed.recentSessions) ? parsed.recentSessions : [],
      current: parsed.current,
      lastCommittedSeq: Number(parsed.lastCommittedSeq ?? 0),
      updatedAt: parsed.updatedAt ?? new Date().toISOString()
    };
  }

  updateFocus(scopeKey: string, updater: (state: SuperEntryFocusState) => SuperEntryFocusState): SuperEntryFocusState {
    const next = updater(this.getFocus(scopeKey));
    const state: SuperEntryFocusState = {
      ...next,
      recentSessions: dedupeSessionRefs(next.recentSessions).slice(0, SUPER_ENTRY_FOCUS_HISTORY_LIMIT),
      updatedAt: new Date().toISOString()
    };
    this.db.prepare(`INSERT INTO entry_focus(scope_key, state_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(scope_key) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`)
      .run(scopeKey, JSON.stringify(state), state.updatedAt);
    return state;
  }

  commitFocus(scopeKey: string, session: SuperEntryConversationRef): SuperEntryFocusState {
    return this.updateFocus(scopeKey, (state) => ({
      ...state,
      current: session,
      recentSessions: [session, ...state.recentSessions.filter((item) => !sameSessionRef(item, session))]
    }));
  }

  getDefaultSession(scopeKey: string, targetKey: string): SuperEntryConversationRef | null {
    const row = this.db.prepare("SELECT conversation_ref_json FROM entry_default_sessions WHERE scope_key = ? AND target_key = ?")
      .get(scopeKey, targetKey) as { conversation_ref_json: string } | undefined;
    return row ? JSON.parse(row.conversation_ref_json) : null;
  }

  setDefaultSession(scopeKey: string, targetKey: string, ref: SuperEntryConversationRef): SuperEntryConversationRef {
    this.db.prepare(`INSERT INTO entry_default_sessions(scope_key, target_key, conversation_ref_json, updated_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(scope_key, target_key) DO UPDATE SET
      conversation_ref_json = excluded.conversation_ref_json, updated_at = excluded.updated_at`)
      .run(scopeKey, targetKey, JSON.stringify(ref), new Date().toISOString());
    return ref;
  }

  listTopics(scopeKey: string, limit = 10): SuperEntryTopic[] {
    const rows = this.db.prepare(`SELECT * FROM entry_topics WHERE scope_key = ? AND last_removed_at IS NULL
      ORDER BY last_activity_at DESC LIMIT ?`).all(scopeKey, limit) as any[];
    return rows.map(topicFromRow);
  }

  upsertTopic(input: SuperEntryTopic): void {
    this.db.prepare(`INSERT INTO entry_topics(id, scope_key, title, summary, conversation_ref_json, last_activity_at, last_removed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET
      title = excluded.title, summary = excluded.summary, conversation_ref_json = excluded.conversation_ref_json,
      last_activity_at = excluded.last_activity_at, last_removed_at = excluded.last_removed_at`).run(
      input.id, input.scopeKey, input.title, input.summary ?? null,
      input.conversationRef ? JSON.stringify(input.conversationRef) : null,
      input.lastActivityAt, input.lastRemovedAt ?? null
    );
    const stale = this.db.prepare(`SELECT id FROM entry_topics WHERE scope_key = ? AND last_removed_at IS NULL
      ORDER BY last_activity_at DESC LIMIT -1 OFFSET 10`).all(input.scopeKey) as Array<{ id: string }>;
    for (const item of stale) this.db.prepare("DELETE FROM entry_topics WHERE id = ?").run(item.id);
  }

  removeTopicCascade(scopeKey: string, conversationId: string): void {
    this.db.prepare("UPDATE entry_topics SET last_removed_at = ? WHERE scope_key = ? AND conversation_ref_json LIKE ?")
      .run(new Date().toISOString(), scopeKey, `%${conversationId}%`);
  }

  listProjectProfiles(workspaceId: string): SuperEntryProjectProfile[] {
    const rows = this.db.prepare("SELECT * FROM entry_project_profiles WHERE workspace_id = ? ORDER BY project_id ASC").all(workspaceId) as any[];
    return rows.map((row) => ({
      projectId: row.project_id, description: row.description ?? "",
      aliases: JSON.parse(row.aliases_json ?? "[]"), updatedAt: row.updated_at
    }));
  }

  upsertProjectProfile(workspaceId: string, profile: { projectId: string; description?: string; aliases?: string[] }): SuperEntryProjectProfile {
    const now = new Date().toISOString();
    const existing = this.db.prepare("SELECT * FROM entry_project_profiles WHERE workspace_id = ? AND project_id = ?")
      .get(workspaceId, profile.projectId) as any;
    const description = profile.description !== undefined ? String(profile.description).trim() : (existing?.description ?? "");
    const aliases = profile.aliases !== undefined
      ? Array.from(new Set(profile.aliases.map((alias) => String(alias).trim()).filter(Boolean)))
      : JSON.parse(existing?.aliases_json ?? "[]");
    this.db.prepare(`INSERT INTO entry_project_profiles(workspace_id, project_id, description, aliases_json, updated_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(workspace_id, project_id) DO UPDATE SET
      description = excluded.description, aliases_json = excluded.aliases_json, updated_at = excluded.updated_at`)
      .run(workspaceId, profile.projectId, description, JSON.stringify(aliases), now);
    return { projectId: profile.projectId, description, aliases, updatedAt: now };
  }

  deleteProjectProfile(workspaceId: string, projectId: string): void {
    this.db.prepare("DELETE FROM entry_project_profiles WHERE workspace_id = ? AND project_id = ?").run(workspaceId, projectId);
  }

  backupTo(destination: string): void {
    if (destination === this.dbPath) throw new Error("Backup destination must differ from the live database.");
    mkdirSync(dirname(destination), { recursive: true });
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    if (existsSync(destination)) rmSync(destination, { force: true });
    this.db.prepare("VACUUM INTO ?").run(destination);
  }

  static restoreFrom(backupPath: string, destination: string = storagePaths.superEntryDbFile): SuperEntryStore {
    if (!existsSync(backupPath)) throw new Error("Backup file does not exist.");
    if (backupPath === destination) throw new Error("Backup path must differ from the restore destination.");
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(backupPath, destination);
    for (const suffix of ["-wal", "-shm"]) {
      const side = `${destination}${suffix}`;
      if (existsSync(side)) rmSync(side, { force: true });
    }
    return new SuperEntryStore(destination);
  }

  exportScope(scopeKey: string): Record<string, unknown> {
    const requests = this.db.prepare("SELECT * FROM entry_requests WHERE scope_key = ? ORDER BY first_send_seq ASC").all(scopeKey) as unknown as RequestRow[];
    const requestIds = requests.map((row) => row.id);
    const messages = this.db.prepare("SELECT * FROM entry_messages WHERE scope_key = ? ORDER BY created_at ASC").all(scopeKey) as any[];
    const activities = this.db.prepare("SELECT * FROM entry_activities WHERE scope_key = ? ORDER BY created_at ASC").all(scopeKey) as any[];
    const attempts = requestIds.length
      ? this.db.prepare(`SELECT * FROM entry_attempts WHERE request_id IN (${requestIds.map(() => "?").join(",")}) ORDER BY started_at ASC`).all(...requestIds) as any[]
      : [];
    const clarifications = this.db.prepare("SELECT * FROM entry_clarifications WHERE scope_key = ? ORDER BY created_at ASC").all(scopeKey) as any[];
    const deliveries = this.db.prepare("SELECT * FROM entry_deliveries WHERE scope_key = ? ORDER BY created_at ASC").all(scopeKey) as any[];
    const topics = this.db.prepare("SELECT * FROM entry_topics WHERE scope_key = ? ORDER BY last_activity_at ASC").all(scopeKey) as any[];
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      scopeKey,
      focus: this.getFocus(scopeKey),
      requests: requests.map(requestFromRow),
      messages: messages.map(messageFromRow),
      attempts: attempts.map(attemptFromRow),
      activities: activities.map((row) => ({
        id: row.id, scopeKey: row.scope_key, requestId: row.request_id ?? undefined,
        conversationId: row.conversation_id ?? undefined, kind: row.kind, summary: row.summary,
        detail: row.detail_json ? JSON.parse(row.detail_json) : undefined, createdAt: row.created_at
      })),
      clarifications: clarifications.map(clarificationFromRow),
      deliveries: deliveries.map(deliveryFromRow),
      topics: topics.map(topicFromRow)
    };
  }

  deleteScope(scopeKey: string): { deleted: true; messages: number; requests: number } {
    return this.tx(() => {
      const messages = this.db.prepare("SELECT id FROM entry_messages WHERE scope_key = ?").all(scopeKey) as Array<{ id: string }>;
      for (const row of messages) this.deleteIndexedMessage(row.id);
      const messageChanges = Number(this.db.prepare("DELETE FROM entry_messages WHERE scope_key = ?").run(scopeKey).changes ?? 0);
      const requestChanges = Number(this.db.prepare("DELETE FROM entry_requests WHERE scope_key = ?").run(scopeKey).changes ?? 0);
      this.db.prepare("DELETE FROM entry_attempts WHERE request_id NOT IN (SELECT id FROM entry_requests)").run();
      this.db.prepare("DELETE FROM entry_activities WHERE scope_key = ?").run(scopeKey);
      this.db.prepare("DELETE FROM entry_clarifications WHERE scope_key = ?").run(scopeKey);
      this.db.prepare("DELETE FROM entry_deliveries WHERE scope_key = ?").run(scopeKey);
      this.db.prepare("DELETE FROM entry_topics WHERE scope_key = ?").run(scopeKey);
      this.db.prepare("DELETE FROM entry_focus WHERE scope_key = ?").run(scopeKey);
      this.db.prepare("DELETE FROM entry_default_sessions WHERE scope_key = ?").run(scopeKey);
      this.db.prepare("DELETE FROM entry_events WHERE scope_key = ?").run(scopeKey);
      this.db.prepare("INSERT INTO entry_deletions(scope_key, deleted_before, deleted_at) VALUES (?, ?, ?)")
        .run(scopeKey, new Date().toISOString(), new Date().toISOString());
      return { deleted: true as const, messages: messageChanges, requests: requestChanges };
    });
  }

  rebuildSearchIndex(): { indexed: number } {
    return this.tx(() => {
      if (this.fts5Enabled) this.db.exec("DELETE FROM entry_messages_fts");
      this.db.exec("DELETE FROM entry_message_terms");
      const rows = this.db.prepare("SELECT * FROM entry_messages WHERE retention = 'standard' AND role IN ('user','assistant')").all() as any[];
      for (const row of rows) this.indexMessage(messageFromRow(row));
      return { indexed: rows.length };
    });
  }
}

export function dedupeSessionRefs(refs: SuperEntryConversationRef[]): SuperEntryConversationRef[] {
  const out: SuperEntryConversationRef[] = [];
  for (const ref of refs) {
    if (!ref) continue;
    if (!out.some((item) => sameSessionRef(item, ref))) out.push(ref);
  }
  return out;
}

export function sameSessionRef(a: SuperEntryConversationRef | undefined, b: SuperEntryConversationRef | undefined): boolean {
  if (!a || !b) return false;
  return a.kind === b.kind
    && (a.sessionId ?? "") === (b.sessionId ?? "")
    && (a.conversationId ?? "") === (b.conversationId ?? "")
    && (a.agentId ?? "") === (b.agentId ?? "")
    && (a.projectId ?? "") === (b.projectId ?? "");
}

export function sessionRefKey(ref: SuperEntryConversationRef): string {
  return ref.kind === "project"
    ? `project:${ref.projectId ?? ""}:${ref.conversationId ?? ref.sessionId ?? ""}`
    : `agent:${ref.agentId ?? ""}:${ref.sessionId ?? ref.conversationId ?? ""}`;
}
