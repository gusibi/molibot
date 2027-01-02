import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, copyFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { tokenizeConversationSearch } from "$lib/server/sessions/conversationSearch.js";
import type {
  SuperMomoActivity,
  SuperMomoAttempt,
  SuperMomoClarification,
  SuperMomoConversationRef,
  SuperMomoDelivery,
  SuperMomoEvent,
  SuperMomoFocusState,
  SuperMomoMessage,
  SuperMomoProjectProfile,
  SuperMomoAgentRoutingProfile,
  SuperMomoRequest,
  SuperMomoRequestGroup,
  SuperMomoRequestStatus,
  SuperMomoRequestTimings,
  SuperMomoScope,
  SuperMomoTopic
} from "$lib/shared/superMomo.js";

export const SUPER_MOMO_PAGE_SIZE = 50;
export const SUPER_MOMO_FOCUS_HISTORY_LIMIT = 10;
export const SUPER_MOMO_SHORT_TERM_TURNS = 20;

export function superMomoScopeKey(scope: SuperMomoScope): string {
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

/** Rebuild a scope from a persisted scope key (owner desktop reads/actions across scopes). */
export function parseSuperMomoScopeKey(scopeKey: string): SuperMomoScope | null {
  if (typeof scopeKey !== "string" || !scopeKey) return null;
  const parts = scopeKey.split(":");
  if (parts[0] === "app") {
    if (parts.length < 3) return null;
    try {
      return { kind: "app", operatorId: decodeURIComponent(parts[1]), workspaceId: decodeURIComponent(parts.slice(2).join(":")) };
    } catch {
      return null;
    }
  }
  if (parts[0] !== "bot" || parts.length < 6) return null;
  try {
    return {
      kind: "bot",
      channel: decodeURIComponent(parts[1]),
      instanceId: decodeURIComponent(parts[2]),
      chatId: decodeURIComponent(parts[3]),
      threadId: parts[4] ? decodeURIComponent(parts[4]) : undefined,
      senderId: parts[5] ? decodeURIComponent(parts[5]) : undefined
    };
  } catch {
    return null;
  }
}

/** Group chats must not search or DM through the super momo. */
export function isGroupScope(scope: SuperMomoScope): boolean {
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
  streaming_text: string | null; live_summary: string | null; live_summary_stale: number | null; timings_json: string | null;
}

function requestFromRow(row: RequestRow): SuperMomoRequest {
  return {
    id: row.id, scopeKey: row.scope_key,
    sourceMessageId: row.source_message_id ?? undefined, source: row.source ?? undefined,
    operatorId: row.operator_id, text: row.text,
    attachments: row.attachments_json ? JSON.parse(row.attachments_json) : undefined,
    action: row.action as SuperMomoRequest["action"], routeKind: row.route_kind as SuperMomoRequest["routeKind"],
    target: row.target_json ? JSON.parse(row.target_json) : undefined,
    status: row.status as SuperMomoRequestStatus,
    conversationId: row.conversation_id ?? undefined, sessionId: row.session_id ?? undefined,
    agentId: row.agent_id ?? undefined, projectId: row.project_id ?? undefined,
    parentRequestId: row.parent_request_id ?? undefined, independent: Boolean(row.independent),
    waitingReason: row.waiting_reason ?? undefined, error: row.error ?? undefined,
    clarificationId: row.clarification_id ?? undefined, approvalRequestId: row.approval_request_id ?? undefined,
    createdAt: row.created_at, updatedAt: row.updated_at, completedAt: row.completed_at ?? undefined,
    firstSendSeq: row.first_send_seq, streamingText: row.streaming_text ?? undefined,
    liveSummary: row.live_summary ?? undefined,
    ...(row.live_summary && row.live_summary_stale ? { liveSummaryStale: true } : {}),
    timings: row.timings_json ? JSON.parse(row.timings_json) : undefined
  };
}

function messageFromRow(row: any): SuperMomoMessage {
  return {
    id: row.id, scopeKey: row.scope_key, requestId: row.request_id ?? undefined,
    conversationId: row.conversation_id ?? undefined, role: row.role, content: row.content,
    attachments: row.attachments_json ? JSON.parse(row.attachments_json) : undefined,
    retention: row.retention, createdAt: row.created_at, incomplete: row.incomplete ? true : undefined
  };
}

function attemptFromRow(row: any): SuperMomoAttempt {
  return {
    id: row.id, requestId: row.request_id, conversationId: row.conversation_id ?? undefined,
    sessionId: row.session_id ?? undefined, target: row.target_json ? JSON.parse(row.target_json) : undefined,
    runId: row.run_id ?? undefined, status: row.status,
    approvalRequestId: row.approval_request_id ?? undefined, approvalStatus: row.approval_status ?? undefined,
    startedAt: row.started_at, updatedAt: row.updated_at, completedAt: row.completed_at ?? undefined,
    error: row.error ?? undefined, sideEffects: row.side_effects_json ? JSON.parse(row.side_effects_json) : undefined
  };
}

function clarificationFromRow(row: any): SuperMomoClarification {
  return {
    id: row.id, scopeKey: row.scope_key, requestId: row.request_id, operatorId: row.operator_id,
    prompt: row.prompt, options: JSON.parse(row.options_json), selectedOptionId: row.selected_option_id ?? undefined,
    status: row.status, expiresAt: row.expires_at, createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? undefined, candidateTargets: JSON.parse(row.candidate_targets_json ?? "[]")
  };
}

function deliveryFromRow(row: any): SuperMomoDelivery {
  return {
    id: row.id, scopeKey: row.scope_key, requestId: row.request_id, channel: row.channel,
    chatId: row.chat_id, threadId: row.thread_id ?? undefined, status: row.status,
    idempotencyKey: row.idempotency_key, content: row.content,
    platformMessageId: row.platform_message_id ?? undefined, error: row.error ?? undefined,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

function topicFromRow(row: any): SuperMomoTopic {
  return {
    id: row.id, scopeKey: row.scope_key, title: row.title, summary: row.summary ?? undefined,
    conversationRef: row.conversation_ref_json ? JSON.parse(row.conversation_ref_json) : undefined,
    lastActivityAt: row.last_activity_at, lastRemovedAt: row.last_removed_at ?? undefined
  };
}

export interface SuperMomoLiveReplyRecord {
  requestId: string;
  scopeKey: string;
  attemptId?: string;
  status: "active" | "paused" | "closed" | "unknown" | "verification_needed";
  channel?: string;
  chatId?: string;
  threadId?: string;
  platformMessageId?: string;
  bindingStatus: "none" | "sending" | "bound" | "unknown" | "failed" | "verification_needed" | "closed";
  summaryVersion: number;
  evidenceVersion: number;
  generationCount: number;
  lastGenerationAt?: string;
  createdAt: string;
  updatedAt: string;
}

function liveReplyFromRow(row: any): SuperMomoLiveReplyRecord {
  return {
    requestId: row.request_id,
    scopeKey: row.scope_key,
    attemptId: row.attempt_id ?? undefined,
    status: row.status,
    channel: row.channel ?? undefined,
    chatId: row.chat_id ?? undefined,
    threadId: row.thread_id ?? undefined,
    platformMessageId: row.platform_message_id ?? undefined,
    bindingStatus: row.binding_status,
    summaryVersion: Number(row.summary_version ?? 0),
    evidenceVersion: Number(row.evidence_version ?? 0),
    generationCount: Number(row.generation_count ?? 0),
    lastGenerationAt: row.last_generation_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export interface ScopeConversationRow {
  scopeKey: string;
  latest: SuperMomoRequest;
  requestCount: number;
  firstCreatedAt: string;
  updatedAt: string;
  status: SuperMomoRequestStatus;
  active: boolean;
}

export interface ListMessagesOptions { requestId?: string; conversationId?: string; limit?: number; before?: string; }
export interface RequestFilter {
  scopeKey: string; statuses?: SuperMomoRequestStatus[]; conversationId?: string;
  parentRequestId?: string; from?: string; to?: string; completedFrom?: string; completedTo?: string;
  query?: string; requestId?: string; limit?: number;
}
export interface SearchStoreInput {
  scopeKeys: string[]; query?: string; from?: string; to?: string;
  requestIds?: string[]; conversationIds?: string[];
  roles?: Array<"user" | "assistant" | "notice" | "clarification">; limit?: number;
}
export interface SearchStoreHit { message: SuperMomoMessage; rank: number; }

const MESSAGE_RETENTION = new Set(["standard", "no_memory", "not_searchable", "turn_only"]);

export class SuperMomoStore {
  readonly dbPath: string;
  private readonly db: DatabaseSync;
  private readonly fts5Enabled: boolean;
  private closed = false;

  get isClosed(): boolean { return this.closed; }

  constructor(dbPath: string = storagePaths.superMomoDbFile) {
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
        first_send_seq INTEGER NOT NULL DEFAULT 0, streaming_text TEXT, timings_json TEXT, live_summary TEXT,
        live_summary_stale INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS entry_requests_scope_seq_idx ON entry_requests(scope_key, first_send_seq DESC);
      CREATE INDEX IF NOT EXISTS entry_requests_scope_created_idx ON entry_requests(scope_key, created_at DESC);
      CREATE INDEX IF NOT EXISTS entry_requests_parent_seq_idx ON entry_requests(scope_key, parent_request_id, first_send_seq ASC);
      CREATE INDEX IF NOT EXISTS entry_requests_scope_status_idx ON entry_requests(scope_key, status, first_send_seq DESC);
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
      CREATE INDEX IF NOT EXISTS entry_activities_scope_kind_idx ON entry_activities(scope_key, kind, created_at DESC);
      CREATE INDEX IF NOT EXISTS entry_activities_request_idx ON entry_activities(request_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS entry_clarifications (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, request_id TEXT NOT NULL, operator_id TEXT NOT NULL,
        prompt TEXT NOT NULL, options_json TEXT NOT NULL, selected_option_id TEXT, status TEXT NOT NULL,
        expires_at TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT, candidate_targets_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entry_clarifications_scope_idx ON entry_clarifications(scope_key, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS entry_clarifications_request_idx ON entry_clarifications(request_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS entry_deliveries (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, request_id TEXT NOT NULL, channel TEXT NOT NULL,
        chat_id TEXT NOT NULL, thread_id TEXT, status TEXT NOT NULL, idempotency_key TEXT NOT NULL,
        content TEXT NOT NULL, platform_message_id TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS entry_deliveries_idem_unique ON entry_deliveries(idempotency_key);
      CREATE INDEX IF NOT EXISTS entry_deliveries_scope_idx ON entry_deliveries(scope_key, created_at DESC);

      CREATE TABLE IF NOT EXISTS entry_live_replies (
        request_id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, attempt_id TEXT,
        status TEXT NOT NULL DEFAULT 'active', channel TEXT, chat_id TEXT, thread_id TEXT,
        platform_message_id TEXT, binding_status TEXT NOT NULL DEFAULT 'none',
        summary_version INTEGER NOT NULL DEFAULT 0, evidence_version INTEGER NOT NULL DEFAULT 0,
        generation_count INTEGER NOT NULL DEFAULT 0, last_generation_at TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entry_live_replies_scope_idx ON entry_live_replies(scope_key, updated_at DESC);

      CREATE TABLE IF NOT EXISTS entry_focus (
        scope_key TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS entry_default_sessions (
        scope_key TEXT NOT NULL, target_key TEXT NOT NULL, conversation_ref_json TEXT NOT NULL,
        updated_at TEXT NOT NULL, PRIMARY KEY(scope_key, target_key)
      );

      CREATE TABLE IF NOT EXISTS entry_app_routing (
        scope_key TEXT PRIMARY KEY, agent_ids_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS entry_app_agent_profiles (
        scope_key TEXT NOT NULL, agent_id TEXT NOT NULL, profile_json TEXT NOT NULL,
        PRIMARY KEY(scope_key, agent_id)
      );

      CREATE TABLE IF NOT EXISTS entry_project_routing_profiles (
        workspace_id TEXT NOT NULL, project_id TEXT NOT NULL, profile_json TEXT NOT NULL,
        PRIMARY KEY(workspace_id, project_id)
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
    const requestColumns = this.db.prepare("PRAGMA table_info(entry_requests)").all() as Array<{ name: string }>;
    if (!requestColumns.some((column) => column.name === "timings_json")) {
      this.db.exec("ALTER TABLE entry_requests ADD COLUMN timings_json TEXT");
    }
    if (!requestColumns.some((column) => column.name === "live_summary")) {
      this.db.exec("ALTER TABLE entry_requests ADD COLUMN live_summary TEXT");
    }
    if (!requestColumns.some((column) => column.name === "live_summary_stale")) {
      this.db.exec("ALTER TABLE entry_requests ADD COLUMN live_summary_stale INTEGER NOT NULL DEFAULT 0");
    }
    this.db.exec(`UPDATE entry_requests SET live_summary_stale = 1
      WHERE live_summary IS NOT NULL AND live_summary_stale = 0 AND status NOT IN ('queued', 'running')`);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.changeWaiters.forEach(listeners => listeners.forEach(finish => finish()));
    this.db.close();
  }

  private tx<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn();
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

  private writeEvent(input: Omit<SuperMomoEvent, "seq" | "createdAt"> & { createdAt?: string }): SuperMomoEvent {
    const createdAt = input.createdAt ?? new Date().toISOString();
    const result = this.db.prepare(`INSERT INTO entry_events(scope_key, type, request_id, conversation_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(
      input.scopeKey, input.type, input.requestId ?? null, input.conversationId ?? null,
      JSON.stringify(input.payload ?? {}), createdAt
    );
    const seq = Number(result.lastInsertRowid);
    return { ...input, seq, createdAt };
  }

  private readonly changeWaiters = new Map<string, Set<() => void>>();

  waitForChange(scopeKey: string, cursor: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted || this.getFocus(scopeKey).lastCommittedSeq !== cursor) return Promise.resolve();
    return new Promise(resolve => {
      const listeners = this.changeWaiters.get(scopeKey) ?? new Set<() => void>();
      this.changeWaiters.set(scopeKey, listeners);
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        listeners.delete(finish);
        if (!listeners.size) this.changeWaiters.delete(scopeKey);
        resolve();
      };
      const timer = setTimeout(finish, 1800);
      listeners.add(finish);
      signal.addEventListener("abort", finish, { once: true });
    });
  }

  appendEvent(input: Omit<SuperMomoEvent, "seq" | "createdAt"> & { createdAt?: string }): SuperMomoEvent {
    const event = this.writeEvent(input);
    this.updateFocus(input.scopeKey, (state) => ({ ...state, lastCommittedSeq: Math.max(state.lastCommittedSeq, event.seq), updatedAt: event.createdAt }));
    // Promise continuations run after the enclosing synchronous transaction.
    this.changeWaiters.get(input.scopeKey)?.forEach(finish => finish());
    return event;
  }

  listScopeKeys(): string[] {
    const rows = this.db.prepare(`SELECT scope_key FROM entry_requests
      UNION SELECT scope_key FROM entry_focus`).all() as Array<{ scope_key: string }>;
    return rows.map((row) => row.scope_key);
  }

  /** One summary row per SuperMomo scope (one desktop thread or one bot chat). */
  listScopeConversations(scopeKeys: string[]): ScopeConversationRow[] {
    const keys = Array.from(new Set(scopeKeys.filter(Boolean)));
    if (keys.length === 0) return [];
    const placeholders = keys.map(() => "?").join(",");
    const latestRows = this.db.prepare(`SELECT r.* FROM entry_requests r
      JOIN (
        SELECT scope_key, MAX(first_send_seq) AS max_seq FROM entry_requests
        WHERE parent_request_id IS NULL AND scope_key IN (${placeholders})
        GROUP BY scope_key
      ) latest ON latest.scope_key = r.scope_key AND latest.max_seq = r.first_send_seq
      WHERE r.parent_request_id IS NULL`).all(...keys) as unknown as RequestRow[];
    const countRows = this.db.prepare(`SELECT scope_key, COUNT(*) AS request_count,
      MIN(created_at) AS first_created_at, MAX(updated_at) AS last_updated_at
      FROM entry_requests WHERE parent_request_id IS NULL AND scope_key IN (${placeholders})
      GROUP BY scope_key`).all(...keys) as Array<{
        scope_key: string; request_count: number; first_created_at: string; last_updated_at: string;
      }>;
    const activeRows = this.db.prepare(`SELECT scope_key, status FROM entry_requests
      WHERE parent_request_id IS NULL AND scope_key IN (${placeholders})
        AND status IN ('queued', 'running', 'waiting_approval', 'needs_clarification')
      ORDER BY first_send_seq ASC`).all(...keys) as Array<{ scope_key: string; status: SuperMomoRequestStatus }>;
    const counts = new Map(countRows.map((row) => [row.scope_key, row]));
    const active = new Map<string, SuperMomoRequestStatus>();
    const activePriority: Record<string, number> = {
      needs_clarification: 4, waiting_approval: 4, running: 3, queued: 2
    };
    for (const row of activeRows) {
      const existing = active.get(row.scope_key);
      if (!existing || (activePriority[row.status] ?? 0) > (activePriority[existing] ?? 0)) {
        active.set(row.scope_key, row.status);
      }
    }
    return latestRows.map((row) => {
      const request = requestFromRow(row);
      const count = counts.get(row.scope_key);
      return {
        scopeKey: row.scope_key,
        latest: request,
        requestCount: count?.request_count ?? 1,
        firstCreatedAt: count?.first_created_at ?? request.createdAt,
        updatedAt: count?.last_updated_at ?? request.updatedAt,
        status: active.get(row.scope_key) ?? request.status,
        active: active.has(row.scope_key)
      };
    });
  }

  latestAssistantMessage(scopeKey: string): SuperMomoMessage | null {
    const row = this.db.prepare(`SELECT * FROM entry_messages
      WHERE scope_key = ? AND role = 'assistant' AND content <> ''
      ORDER BY created_at DESC, rowid DESC LIMIT 1`).get(scopeKey) as any;
    return row ? messageFromRow(row) : null;
  }

  /** Persist a streaming snapshot without rewriting the whole request row; optionally emit one compact event atomically. */
  updateStreamingText(
    requestId: string,
    streamingText: string | undefined,
    event?: Omit<SuperMomoEvent, "seq" | "createdAt"> & { createdAt?: string }
  ): SuperMomoEvent | null {
    return this.tx(() => {
      this.db.prepare("UPDATE entry_requests SET streaming_text = ?, updated_at = ? WHERE id = ?")
        .run(streamingText ?? null, new Date().toISOString(), requestId);
      return event ? this.appendEvent(event) : null;
    });
  }

  listEvents(scopeKey: string, afterSeq = 0, limit = 500): SuperMomoEvent[] {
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

  interruptRouting(now: string): void {
    const rows = this.db.prepare(`SELECT id, timings_json FROM entry_requests
      WHERE status='queued' AND (waiting_reason='routing' OR waiting_reason IN
        (SELECT 'waiting_for_request:' || id FROM entry_requests WHERE waiting_reason='routing'))`)
      .all() as Array<{ id: string; timings_json: string | null }>;
    if (rows.length === 0) return;
    this.tx(() => {
      this.db.prepare(`UPDATE entry_requests SET status='needs_verification', waiting_reason='routing_interrupted',
        error='路由中断，未自动重放。', completed_at=?, updated_at=?
        WHERE status='queued' AND (waiting_reason='routing' OR waiting_reason IN
          (SELECT 'waiting_for_request:' || id FROM entry_requests WHERE waiting_reason='routing'))`).run(now, now);
      const updateTimings = this.db.prepare("UPDATE entry_requests SET timings_json = ? WHERE id = ?");
      for (const row of rows) {
        const current = row.timings_json ? JSON.parse(row.timings_json) : {};
        updateTimings.run(JSON.stringify({ ...current, completedAt: now }), row.id);
      }
    });
  }

  listDependencyWaiters(limit = 500): SuperMomoRequest[] {
    const rows = this.db.prepare(`SELECT * FROM entry_requests
      WHERE status='queued' AND (instr(waiting_reason, 'waiting_for_request:') = 1
        OR instr(waiting_reason, 'waiting_for_session:') = 1)
      ORDER BY first_send_seq ASC LIMIT ?`).all(Math.max(1, Math.min(500, limit))) as unknown as RequestRow[];
    return rows.map(requestFromRow);
  }

  mergeQueuedMessage(parentId: string, inboundId: string, now: string) {
    return this.tx(() => {
      const parent = this.getRequest(parentId);
      const inbound = this.getRequest(inboundId);
      if (!parent || parent.status !== "queued" || !inbound || inbound.waitingReason !== "routing"
        || parent.scopeKey !== inbound.scopeKey || parent.operatorId !== inbound.operatorId) return null;
      const supplement = this.updateRequest(inboundId, {
        action: "supplement", routeKind: parent.routeKind, target: parent.target, parentRequestId: parent.id,
        status: "completed", completedAt: now, waitingReason: "merged_before_start",
        conversationId: parent.conversationId, sessionId: parent.sessionId, agentId: parent.agentId, projectId: parent.projectId
      })!;
      const later = this.listRequests({ scopeKey: parent.scopeKey, parentRequestId: parent.id })
        .filter(r => r.firstSendSeq > inbound.firstSendSeq && r.waitingReason === "merged_before_start")
        .reverse().map(r => "\n" + r.text).join("");
      const pos = parent.text.endsWith(later) ? parent.text.length - later.length : parent.text.length;
      const mergedText = parent.text.slice(0, pos) + "\n" + inbound.text + parent.text.slice(pos);
      const mergedAttachments = [...(parent.attachments ?? []), ...(inbound.attachments ?? [])];
      this.updateRequest(parent.id, {
        text: mergedText,
        ...(mergedAttachments.length ? { attachments: mergedAttachments } : {})
      });
      return { supplement, mergedText, mergedAttachments };
    });
  }

  admitMessage(input: Parameters<SuperMomoStore["createRequest"]>[0]) {
    return this.tx(() => {
      const existing = input.sourceMessageId && this.getRequestBySource(input.scopeKey, input.sourceMessageId);
      if (existing) return { request: existing, duplicate: true };
      const request = this.createRequest(input);
      this.appendMessage({
        id: randomUUID(), scopeKey: input.scopeKey, requestId: request.id, role: "user",
        content: input.text, attachments: input.attachments, createdAt: request.createdAt
      });
      this.appendEvent({
        scopeKey: request.scopeKey, type: "request_created", requestId: request.id,
        payload: { status: request.status, waitingReason: request.waitingReason }, createdAt: request.createdAt
      });
      return { request, duplicate: false };
    });
  }

  createRequest(input: Omit<SuperMomoRequest, "firstSendSeq" | "createdAt" | "updatedAt"> & { firstSendSeq?: number; createdAt?: string; updatedAt?: string }): SuperMomoRequest {
    const now = input.createdAt ?? new Date().toISOString();
    return this.tx(() => {
      // Allocate under the write lock so concurrent connections never share a sequence.
      const firstSendSeq = input.firstSendSeq ?? this.nextRequestSeq(input.scopeKey);
      this.db.prepare(`INSERT INTO entry_requests
        (id, scope_key, source_message_id, source, operator_id, text, attachments_json, action, route_kind, target_json, status, conversation_id, session_id, agent_id, project_id, parent_request_id, independent, waiting_reason, error, clarification_id, approval_request_id, created_at, updated_at, completed_at, first_send_seq, streaming_text, timings_json, live_summary, live_summary_stale)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        input.id, input.scopeKey, input.sourceMessageId ?? null, input.source ?? null, input.operatorId,
        input.text, input.attachments ? JSON.stringify(input.attachments) : null, input.action, input.routeKind,
        input.target ? JSON.stringify(input.target) : null, input.status, input.conversationId ?? null,
        input.sessionId ?? null, input.agentId ?? null, input.projectId ?? null, input.parentRequestId ?? null,
        input.independent ? 1 : 0, input.waitingReason ?? null, input.error ?? null, input.clarificationId ?? null,
        input.approvalRequestId ?? null, now, input.updatedAt ?? now, input.completedAt ?? null, firstSendSeq, input.streamingText ?? null,
        input.timings ? JSON.stringify(input.timings) : null, input.liveSummary ?? null,
        input.liveSummaryStale ? 1 : 0
      );
      return this.getRequest(input.id)!;
    });
  }

  getRequest(id: string): SuperMomoRequest | null {
    const row = this.db.prepare("SELECT * FROM entry_requests WHERE id = ?").get(id) as unknown as RequestRow | undefined;
    return row ? requestFromRow(row) : null;
  }

  getRequestBySource(scopeKey: string, sourceMessageId: string): SuperMomoRequest | null {
    const row = this.db.prepare("SELECT * FROM entry_requests WHERE scope_key = ? AND source_message_id = ?")
      .get(scopeKey, sourceMessageId) as unknown as RequestRow | undefined;
    return row ? requestFromRow(row) : null;
  }

  updateRequest(
    id: string,
    patch: Partial<Pick<SuperMomoRequest,
      "status" | "conversationId" | "sessionId" | "agentId" | "projectId" | "parentRequestId" |
      "independent" | "waitingReason" | "error" | "clarificationId" | "approvalRequestId" |
      "completedAt" | "streamingText" | "liveSummary" | "liveSummaryStale" | "action" | "routeKind" | "target" | "text" | "attachments"
    >> & { timings?: Partial<SuperMomoRequestTimings> }
  ): SuperMomoRequest | null {
    const current = this.getRequest(id);
    if (!current) return null;
    const mergedTimings = patch.timings
      ? { ...(current.timings ?? { receivedAt: current.createdAt }), ...patch.timings }
      : current.timings;
    const merged = { ...current, ...patch, timings: mergedTimings, updatedAt: new Date().toISOString() };
    if (patch.liveSummary !== undefined && patch.liveSummaryStale === undefined) merged.liveSummaryStale = false;
    this.db.prepare(`UPDATE entry_requests SET status=?, conversation_id=?, session_id=?, agent_id=?, project_id=?, parent_request_id=?, independent=?, waiting_reason=?, error=?, clarification_id=?, approval_request_id=?, completed_at=?, streaming_text=?, live_summary=?, live_summary_stale=?, action=?, route_kind=?, target_json=?, text=?, attachments_json=?, updated_at=?, timings_json=? WHERE id=?`).run(
      merged.status, merged.conversationId ?? null, merged.sessionId ?? null, merged.agentId ?? null,
      merged.projectId ?? null, merged.parentRequestId ?? null, merged.independent ? 1 : 0,
      merged.waitingReason ?? null, merged.error ?? null, merged.clarificationId ?? null,
      merged.approvalRequestId ?? null, merged.completedAt ?? null, merged.streamingText ?? null,
      merged.liveSummary ?? null, merged.liveSummaryStale ? 1 : 0, merged.action, merged.routeKind, merged.target ? JSON.stringify(merged.target) : null,
      merged.text, merged.attachments ? JSON.stringify(merged.attachments) : null,
      merged.updatedAt, mergedTimings ? JSON.stringify(mergedTimings) : null, id
    );
    return this.getRequest(id);
  }

  listRequests(filter: RequestFilter): SuperMomoRequest[] {
    const where = ["scope_key = ?"];
    const params: any[] = [filter.scopeKey];
    if (filter.statuses?.length) {
      where.push(`status IN (${filter.statuses.map(() => "?").join(",")})`);
      params.push(...filter.statuses);
    }
    if (filter.conversationId) { where.push("conversation_id = ?"); params.push(filter.conversationId); }
    if (filter.parentRequestId) { where.push("parent_request_id = ?"); params.push(filter.parentRequestId); }
    if (filter.requestId) { where.push("id = ?"); params.push(filter.requestId); }
    if (filter.from) { where.push("created_at >= ?"); params.push(filter.from); }
    if (filter.to) { where.push("created_at < ?"); params.push(filter.to); }
    if (filter.completedFrom) { where.push("COALESCE(completed_at, created_at) >= ?"); params.push(filter.completedFrom); }
    if (filter.completedTo) { where.push("COALESCE(completed_at, created_at) < ?"); params.push(filter.completedTo); }
    if (filter.query) {
      const tokens = tokenizeConversationSearch(filter.query);
      if (tokens.length > 0) {
        where.push(`(${tokens.map(() => "INSTR(LOWER(text), LOWER(?)) > 0").join(" OR ")})`);
        params.push(...tokens);
      }
    }
    params.push(Math.max(1, Math.min(500, filter.limit ?? 200)));
    const rows = this.db.prepare(`SELECT * FROM entry_requests WHERE ${where.join(" AND ")} ORDER BY first_send_seq DESC LIMIT ?`).all(...params) as unknown as RequestRow[];
    return rows.map(requestFromRow);
  }

  /** Rank sessions per owner before loading message bodies. A long thread consumes one slot. */
  listRoutingTurns(input: {
    scopeKey: string; operatorId: string; beforeSeq: number; now: string;
    agentIds: string[]; projectIds: string[];
  }): Array<{ request: SuperMomoRequest; assistant?: string }> {
    const since = new Date(Date.parse(input.now) - 7 * 86400000).toISOString();
    const rows = this.db.prepare(`WITH eligible AS (
      SELECT id, conversation_id, first_send_seq,
        json_extract(target_json, '$.kind') AS kind,
        COALESCE(json_extract(target_json, '$.agentId'), json_extract(target_json, '$.projectId')) AS owner
      FROM entry_requests
      WHERE scope_key = ? AND operator_id = ? AND first_send_seq < ? AND status = 'completed'
        AND conversation_id IS NOT NULL AND action NOT IN ('query', 'steer', 'supplement')
        AND COALESCE(completed_at, created_at) BETWEEN ? AND ?
    ), turns AS (
      SELECT *, MAX(first_send_seq) OVER session AS last_seq,
        ROW_NUMBER() OVER (PARTITION BY kind, owner, conversation_id ORDER BY first_send_seq DESC) AS turn_no
      FROM eligible
      WHERE (kind = 'agent' AND owner IN (SELECT value FROM json_each(?)))
         OR (kind = 'project' AND owner IN (SELECT value FROM json_each(?)))
      WINDOW session AS (PARTITION BY kind, owner, conversation_id)
    ), ranked AS (
      SELECT *, DENSE_RANK() OVER (PARTITION BY kind, owner ORDER BY last_seq DESC) AS session_no
      FROM turns WHERE turn_no <= 3
    )
    SELECT r.*, COALESCE(NULLIF(TRIM(r.live_summary), ''), (SELECT m.content FROM entry_messages m
      WHERE m.request_id = r.id AND m.scope_key = r.scope_key AND m.conversation_id = r.conversation_id
        AND m.role = 'assistant' AND m.incomplete = 0 AND m.retention = 'standard'
      ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1)) AS answer
    FROM ranked JOIN entry_requests r ON r.id = ranked.id
    WHERE session_no <= 3 ORDER BY last_seq DESC, turn_no DESC`).all(
      input.scopeKey, input.operatorId, input.beforeSeq, since, input.now,
      JSON.stringify(input.agentIds), JSON.stringify(input.projectIds)
    ) as unknown as Array<RequestRow & { answer: string | null }>;
    return rows.map(row => ({ request: requestFromRow(row), assistant: row.answer ?? undefined }));
  }

  getRequestsByIds(ids: string[], scopeKey?: string): SuperMomoRequest[] {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return [];
    const out: SuperMomoRequest[] = [];
    for (let offset = 0; offset < unique.length; offset += 400) {
      const chunk = unique.slice(offset, offset + 400);
      const params: any[] = [...chunk];
      let sql = `SELECT * FROM entry_requests WHERE id IN (${chunk.map(() => "?").join(",")})`;
      if (scopeKey) {
        sql += " AND scope_key = ?";
        params.push(scopeKey);
      }
      const rows = this.db.prepare(sql).all(...params) as unknown as RequestRow[];
      for (const row of rows) out.push(requestFromRow(row));
    }
    return out;
  }

  listRequestsByStatuses(statuses: SuperMomoRequestStatus[], limit = 500): SuperMomoRequest[] {
    const rows = this.db.prepare(`SELECT * FROM entry_requests WHERE status IN (${statuses.map(() => "?").join(",")}) ORDER BY first_send_seq ASC LIMIT ?`)
      .all(...statuses, limit) as unknown as RequestRow[];
    return rows.map(requestFromRow);
  }

  pageRequestGroups(scopeKey: string, cursor?: string | null, limit = SUPER_MOMO_PAGE_SIZE): {
    groups: SuperMomoRequestGroup[]; nextCursor?: string; hasMore: boolean;
  } {
    const pageSize = Math.max(1, Math.min(SUPER_MOMO_PAGE_SIZE, limit));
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
    const groups = this.buildRequestGroups(pageRows);
    const nextCursor = hasMore && pageRows.length > 0 ? String(pageRows[pageRows.length - 1].firstSendSeq) : undefined;
    return { groups, nextCursor, hasMore };
  }

  buildRequestGroup(request: SuperMomoRequest): SuperMomoRequestGroup {
    return this.buildRequestGroups([request])[0];
  }

  /** Build one or more request groups with a fixed number of batched queries instead of N+1 per group. */
  buildRequestGroups(requests: SuperMomoRequest[]): SuperMomoRequestGroup[] {
    if (requests.length === 0) return [];
    const groupIds = new Set<string>();
    const queue = [...requests];
    const childrenByParent = new Map<string, SuperMomoRequest[]>();
    const messagesByRequest = new Map<string, SuperMomoMessage[]>();
    const attemptsByRequest = new Map<string, SuperMomoAttempt[]>();
    const clarificationByRequest = new Map<string, SuperMomoClarification>();
    const scopeKeys = Array.from(new Set(requests.map((request) => request.scopeKey)));
    const inClause = (count: number) => Array.from({ length: count }, () => "?").join(",");

    while (queue.length > 0) {
      const frontier = queue.splice(0, queue.length).filter((request) => !groupIds.has(request.id));
      if (frontier.length === 0) break;
      const frontierIds: string[] = [];
      for (const request of frontier) {
        groupIds.add(request.id);
        frontierIds.push(request.id);
      }
      if (scopeKeys.length > 0) {
        const scopePlaceholders = inClause(scopeKeys.length);
        const rows = this.db.prepare(`SELECT * FROM entry_requests
          WHERE scope_key IN (${scopePlaceholders}) AND parent_request_id IN (${inClause(frontierIds.length)})
          ORDER BY first_send_seq ASC`).all(...scopeKeys, ...frontierIds) as unknown as RequestRow[];
        for (const row of rows) {
          const child = requestFromRow(row);
          const parentId = child.parentRequestId;
          if (!parentId) continue;
          const siblings = childrenByParent.get(parentId);
          if (siblings) siblings.push(child);
          else childrenByParent.set(parentId, [child]);
          if (child.action === "correct" && !groupIds.has(child.id)) queue.push(child);
        }
      }
    }

    const ids = [...groupIds];
    if (ids.length > 0) {
      const placeholders = inClause(ids.length);
      const messageRows = this.db.prepare(`SELECT * FROM entry_messages
        WHERE request_id IN (${placeholders}) ORDER BY created_at ASC, rowid ASC`).all(...ids) as any[];
      for (const row of messageRows) {
        const message = messageFromRow(row);
        const requestId = message.requestId;
        if (!requestId) continue;
        const list = messagesByRequest.get(requestId);
        if (list) list.push(message);
        else messagesByRequest.set(requestId, [message]);
      }
      const attemptRows = this.db.prepare(`SELECT * FROM entry_attempts
        WHERE request_id IN (${placeholders}) ORDER BY started_at ASC`).all(...ids) as any[];
      for (const row of attemptRows) {
        const attempt = attemptFromRow(row);
        const list = attemptsByRequest.get(attempt.requestId);
        if (list) list.push(attempt);
        else attemptsByRequest.set(attempt.requestId, [attempt]);
      }
      const clarificationRows = this.db.prepare(`SELECT * FROM entry_clarifications
        WHERE request_id IN (${placeholders}) ORDER BY created_at DESC, rowid DESC`).all(...ids) as any[];
      for (const row of clarificationRows) {
        const clarification = clarificationFromRow(row);
        if (!clarificationByRequest.has(clarification.requestId)) {
          clarificationByRequest.set(clarification.requestId, clarification);
        }
      }
    }

    const buildGroup = (request: SuperMomoRequest): SuperMomoRequestGroup => {
      const children = childrenByParent.get(request.id) ?? [];
      return {
        request,
        supplements: children.filter((child) => child.action !== "correct"),
        corrections: children.filter((child) => child.action === "correct").map((child) => buildGroup(child)),
        messages: messagesByRequest.get(request.id) ?? [],
        attempts: attemptsByRequest.get(request.id) ?? [],
        clarification: clarificationByRequest.get(request.id) ?? undefined,
        pendingApproval: undefined,
        firstSendSeq: request.firstSendSeq
      };
    };
    return requests.map(buildGroup);
  }

  appendMessage(input: Omit<SuperMomoMessage, "createdAt" | "retention"> & { retention?: SuperMomoMessage["retention"]; createdAt?: string }): SuperMomoMessage {
    const retention = input.retention && MESSAGE_RETENTION.has(input.retention) ? input.retention : "standard";
    const createdAt = input.createdAt ?? new Date().toISOString();
    const message: SuperMomoMessage = { ...input, retention, createdAt, incomplete: input.incomplete || undefined };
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

  updateMessageContent(id: string, patch: { content?: string; incomplete?: boolean; retention?: SuperMomoMessage["retention"] }): SuperMomoMessage | null {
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

  private indexMessage(message: SuperMomoMessage): void {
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

  getMessage(id: string): SuperMomoMessage | null {
    const row = this.db.prepare("SELECT * FROM entry_messages WHERE id = ?").get(id) as any;
    return row ? messageFromRow(row) : null;
  }

  listMessages(scopeKey: string, options: ListMessagesOptions = {}): SuperMomoMessage[] {
    const where = ["scope_key = ?"];
    const params: any[] = [scopeKey];
    if (options.requestId) { where.push("request_id = ?"); params.push(options.requestId); }
    if (options.conversationId) { where.push("conversation_id = ?"); params.push(options.conversationId); }
    if (options.before) { where.push("created_at < ?"); params.push(options.before); }
    params.push(Math.max(1, Math.min(500, options.limit ?? 200)));
    const rows = this.db.prepare(`SELECT * FROM entry_messages WHERE ${where.join(" AND ")} ORDER BY created_at ASC, rowid ASC LIMIT ?`).all(...params) as any[];
    return rows.map(messageFromRow);
  }

  listMessagesForRequest(requestId: string): SuperMomoMessage[] {
    const rows = this.db.prepare("SELECT * FROM entry_messages WHERE request_id = ? ORDER BY created_at ASC, rowid ASC").all(requestId) as any[];
    return rows.map(messageFromRow);
  }

  listShortTermMessages(scopeKey: string, turns = SUPER_MOMO_SHORT_TERM_TURNS): SuperMomoMessage[] {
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

  listMessagesInRange(scopeKeys: string[], range: { from?: string; to?: string; limit?: number }): SuperMomoMessage[] {
    if (scopeKeys.length === 0) return [];
    const where = [`scope_key IN (${scopeKeys.map(() => "?").join(",")})`, "retention = 'standard'"];
    const params: any[] = [...scopeKeys];
    if (range.from) { where.push("created_at >= ?"); params.push(range.from); }
    if (range.to) { where.push("created_at < ?"); params.push(range.to); }
    const rows = this.db.prepare(`SELECT * FROM entry_messages WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`)
      .all(...params, range.limit ?? 200) as any[];
    return rows.map(messageFromRow);
  }

  createAttempt(input: Omit<SuperMomoAttempt, "startedAt" | "updatedAt"> & { startedAt?: string; updatedAt?: string }): SuperMomoAttempt {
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

  updateAttempt(id: string, patch: Partial<Pick<SuperMomoAttempt,
    "status" | "runId" | "approvalRequestId" | "approvalStatus" | "completedAt" | "error" | "sideEffects" | "conversationId" | "sessionId"
  >>): SuperMomoAttempt | null {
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

  getAttempt(id: string): SuperMomoAttempt | null {
    const row = this.db.prepare("SELECT * FROM entry_attempts WHERE id = ?").get(id) as any;
    return row ? attemptFromRow(row) : null;
  }

  listAttempts(requestId: string): SuperMomoAttempt[] {
    const rows = this.db.prepare("SELECT * FROM entry_attempts WHERE request_id = ? ORDER BY started_at ASC").all(requestId) as any[];
    return rows.map(attemptFromRow);
  }

  listUnfinishedAttempts(): SuperMomoAttempt[] {
    const rows = this.db.prepare("SELECT * FROM entry_attempts WHERE status IN ('running','waiting_approval','needs_verification') ORDER BY started_at ASC").all() as any[];
    return rows.map(attemptFromRow);
  }

  addActivity(input: Omit<SuperMomoActivity, "createdAt"> & { createdAt?: string }): SuperMomoActivity {
    const createdAt = input.createdAt ?? new Date().toISOString();
    this.db.prepare(`INSERT INTO entry_activities(id, scope_key, request_id, conversation_id, kind, summary, detail_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      input.id, input.scopeKey, input.requestId ?? null, input.conversationId ?? null,
      input.kind, input.summary, input.detail ? JSON.stringify(input.detail) : null, createdAt
    );
    return { ...input, createdAt };
  }

  listActivities(scopeKey: string, options: { requestId?: string; from?: string; to?: string; kinds?: string[]; limit?: number } = {}): SuperMomoActivity[] {
    const where = ["scope_key = ?"];
    const params: any[] = [scopeKey];
    if (options.requestId) { where.push("request_id = ?"); params.push(options.requestId); }
    if (options.kinds?.length) {
      where.push(`kind IN (${options.kinds.map(() => "?").join(",")})`);
      params.push(...options.kinds);
    }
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

  createClarification(input: Omit<SuperMomoClarification, "createdAt"> & { createdAt?: string }): SuperMomoClarification {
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

  getClarification(id: string): SuperMomoClarification | null {
    const row = this.db.prepare("SELECT * FROM entry_clarifications WHERE id = ?").get(id) as any;
    return row ? clarificationFromRow(row) : null;
  }

  listClarifications(scopeKey: string, limit = 100): SuperMomoClarification[] {
    const rows = this.db.prepare("SELECT * FROM entry_clarifications WHERE scope_key = ? ORDER BY created_at DESC LIMIT ?")
      .all(scopeKey, Math.max(1, Math.min(500, limit))) as any[];
    return rows.map(clarificationFromRow);
  }

  getClarificationByRequest(requestId: string): SuperMomoClarification | null {
    const row = this.db.prepare("SELECT * FROM entry_clarifications WHERE request_id = ? ORDER BY created_at DESC LIMIT 1").get(requestId) as any;
    return row ? clarificationFromRow(row) : null;
  }

  listPendingClarifications(scopeKey: string, now = new Date().toISOString()): SuperMomoClarification[] {
    const rows = this.db.prepare("SELECT * FROM entry_clarifications WHERE scope_key = ? AND status = 'pending' ORDER BY created_at ASC").all(scopeKey) as any[];
    const out: SuperMomoClarification[] = [];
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

  updateClarification(id: string, patch: Partial<Pick<SuperMomoClarification, "status" | "selectedOptionId" | "resolvedAt" | "prompt" | "options" | "candidateTargets">>): SuperMomoClarification | null {
    const existing = this.getClarification(id);
    if (!existing) return null;
    const next = { ...existing, ...patch };
    this.db.prepare("UPDATE entry_clarifications SET status=?, selected_option_id=?, resolved_at=?, prompt=?, options_json=?, candidate_targets_json=? WHERE id=?")
      .run(next.status, next.selectedOptionId ?? null, next.resolvedAt ?? null, next.prompt, JSON.stringify(next.options), JSON.stringify(next.candidateTargets), id);
    return this.getClarification(id);
  }

  invalidatePendingClarifications(scopeKey: string): number {
    const result = this.db.prepare("UPDATE entry_clarifications SET status = 'invalid', resolved_at = ? WHERE scope_key = ? AND status = 'pending'")
      .run(new Date().toISOString(), scopeKey);
    return Number(result.changes ?? 0);
  }

  ensureDelivery(input: Omit<SuperMomoDelivery, "createdAt" | "updatedAt" | "status"> & { status?: SuperMomoDelivery["status"]; createdAt?: string }): { delivery: SuperMomoDelivery; created: boolean } {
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

  updateDelivery(id: string, patch: Partial<Pick<SuperMomoDelivery, "status" | "platformMessageId" | "error" | "content">>): SuperMomoDelivery | null {
    const row = this.db.prepare("SELECT * FROM entry_deliveries WHERE id = ?").get(id) as any;
    if (!row) return null;
    const existing = deliveryFromRow(row);
    const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    this.db.prepare("UPDATE entry_deliveries SET status=?, platform_message_id=?, error=?, content=?, updated_at=? WHERE id=?")
      .run(next.status, next.platformMessageId ?? null, next.error ?? null, next.content, next.updatedAt, id);
    return deliveryFromRow(this.db.prepare("SELECT * FROM entry_deliveries WHERE id = ?").get(id) as any);
  }

  listDeliveries(scopeKey: string, options: { statuses?: SuperMomoDelivery["status"][]; requestId?: string; limit?: number } = {}): SuperMomoDelivery[] {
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

  getFocus(scopeKey: string): SuperMomoFocusState {
    const row = this.db.prepare("SELECT state_json FROM entry_focus WHERE scope_key = ?").get(scopeKey) as { state_json: string } | undefined;
    if (!row) return { recentSessions: [], lastCommittedSeq: 0, updatedAt: new Date().toISOString() };
    const parsed = JSON.parse(row.state_json) as Partial<SuperMomoFocusState>;
    return {
      recentSessions: Array.isArray(parsed.recentSessions) ? parsed.recentSessions : [],
      current: parsed.current,
      lastCommittedSeq: Number(parsed.lastCommittedSeq ?? 0),
      ...(parsed.lastFocusRequestSeq !== undefined ? { lastFocusRequestSeq: parsed.lastFocusRequestSeq } : {}),
      updatedAt: parsed.updatedAt ?? new Date().toISOString()
    };
  }

  updateFocus(scopeKey: string, updater: (state: SuperMomoFocusState) => SuperMomoFocusState): SuperMomoFocusState {
    const next = updater(this.getFocus(scopeKey));
    const state: SuperMomoFocusState = {
      ...next,
      recentSessions: dedupeSessionRefs(next.recentSessions).slice(0, SUPER_MOMO_FOCUS_HISTORY_LIMIT),
      updatedAt: new Date().toISOString()
    };
    this.db.prepare(`INSERT INTO entry_focus(scope_key, state_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(scope_key) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`)
      .run(scopeKey, JSON.stringify(state), state.updatedAt);
    return state;
  }

  commitFocus(scopeKey: string, session: SuperMomoConversationRef, requestSeq?: number): SuperMomoFocusState {
    const existing = this.getFocus(scopeKey);
    if (requestSeq !== undefined && existing.lastFocusRequestSeq !== undefined && requestSeq < existing.lastFocusRequestSeq) {
      return existing;
    }
    return this.updateFocus(scopeKey, (state) => ({
      ...state,
      current: session,
      recentSessions: [session, ...state.recentSessions.filter((item) => !sameSessionRef(item, session))],
      ...(requestSeq !== undefined ? { lastFocusRequestSeq: requestSeq } : {})
    }));
  }

  getDefaultSession(scopeKey: string, targetKey: string): SuperMomoConversationRef | null {
    const row = this.db.prepare("SELECT conversation_ref_json FROM entry_default_sessions WHERE scope_key = ? AND target_key = ?")
      .get(scopeKey, targetKey) as { conversation_ref_json: string } | undefined;
    return row ? JSON.parse(row.conversation_ref_json) : null;
  }

  setDefaultSession(scopeKey: string, targetKey: string, ref: SuperMomoConversationRef): SuperMomoConversationRef {
    this.db.prepare(`INSERT INTO entry_default_sessions(scope_key, target_key, conversation_ref_json, updated_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(scope_key, target_key) DO UPDATE SET
      conversation_ref_json = excluded.conversation_ref_json, updated_at = excluded.updated_at`)
      .run(scopeKey, targetKey, JSON.stringify(ref), new Date().toISOString());
    return ref;
  }

  listTopics(scopeKey: string, limit = 10): SuperMomoTopic[] {
    const rows = this.db.prepare(`SELECT * FROM entry_topics WHERE scope_key = ? AND last_removed_at IS NULL
      ORDER BY last_activity_at DESC LIMIT ?`).all(scopeKey, limit) as any[];
    return rows.map(topicFromRow);
  }

  upsertTopic(input: SuperMomoTopic): void {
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

  getAppRoutingAgentIds(scopeKey: string): string[] | null {
    const row = this.db.prepare("SELECT agent_ids_json FROM entry_app_routing WHERE scope_key = ?").get(scopeKey);
    return row ? JSON.parse(String(row.agent_ids_json)) : null;
  }

  saveAppRoutingAgentIds(scopeKey: string, agentIds: string[]): void {
    this.db.prepare(`INSERT INTO entry_app_routing (scope_key, agent_ids_json) VALUES (?, ?)
      ON CONFLICT(scope_key) DO UPDATE SET agent_ids_json = excluded.agent_ids_json`)
      .run(scopeKey, JSON.stringify(agentIds));
  }

  listAppAgentRoutingProfiles(scopeKey: string): Map<string, SuperMomoAgentRoutingProfile> {
    const rows = this.db.prepare("SELECT agent_id, profile_json FROM entry_app_agent_profiles WHERE scope_key = ?")
      .all(scopeKey) as Array<{ agent_id: string; profile_json: string }>;
    return new Map(rows.map((row) => [row.agent_id, JSON.parse(row.profile_json)]));
  }

  saveAppAgentRoutingProfile(scopeKey: string, agentId: string, profile: SuperMomoAgentRoutingProfile): void {
    this.db.prepare(`INSERT INTO entry_app_agent_profiles (scope_key, agent_id, profile_json) VALUES (?, ?, ?)
      ON CONFLICT(scope_key, agent_id) DO UPDATE SET profile_json = excluded.profile_json`)
      .run(scopeKey, agentId, JSON.stringify(profile));
  }

  listProjectRoutingProfiles(workspaceId: string): Map<string, SuperMomoAgentRoutingProfile> {
    const rows = this.db.prepare("SELECT project_id, profile_json FROM entry_project_routing_profiles WHERE workspace_id = ?")
      .all(workspaceId) as Array<{ project_id: string; profile_json: string }>;
    return new Map(rows.map((row) => [row.project_id, JSON.parse(row.profile_json)]));
  }

  saveProjectRoutingProfile(workspaceId: string, projectId: string, profile: SuperMomoAgentRoutingProfile): void {
    this.db.prepare(`INSERT INTO entry_project_routing_profiles (workspace_id, project_id, profile_json) VALUES (?, ?, ?)
      ON CONFLICT(workspace_id, project_id) DO UPDATE SET profile_json = excluded.profile_json`)
      .run(workspaceId, projectId, JSON.stringify(profile));
  }

  listProjectProfiles(workspaceId: string): SuperMomoProjectProfile[] {
    const rows = this.db.prepare("SELECT * FROM entry_project_profiles WHERE workspace_id = ? ORDER BY project_id ASC").all(workspaceId) as any[];
    return rows.map((row) => ({
      projectId: row.project_id, description: row.description ?? "",
      aliases: JSON.parse(row.aliases_json ?? "[]"), updatedAt: row.updated_at
    }));
  }

  upsertProjectProfile(workspaceId: string, profile: { projectId: string; description?: string; aliases?: string[] }): SuperMomoProjectProfile {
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

  static restoreFrom(backupPath: string, destination: string = storagePaths.superMomoDbFile): SuperMomoStore {
    if (!existsSync(backupPath)) throw new Error("Backup file does not exist.");
    if (backupPath === destination) throw new Error("Backup path must differ from the restore destination.");
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(backupPath, destination);
    for (const suffix of ["-wal", "-shm"]) {
      const side = `${destination}${suffix}`;
      if (existsSync(side)) rmSync(side, { force: true });
    }
    return new SuperMomoStore(destination);
  }

  getLiveReply(requestId: string): SuperMomoLiveReplyRecord | null {
    const row = this.db.prepare("SELECT * FROM entry_live_replies WHERE request_id = ?").get(requestId) as any;
    return row ? liveReplyFromRow(row) : null;
  }

  ensureLiveReply(requestId: string, scopeKey: string, now = new Date().toISOString()): SuperMomoLiveReplyRecord {
    this.db.prepare(`INSERT OR IGNORE INTO entry_live_replies
      (request_id, scope_key, status, binding_status, created_at, updated_at)
      VALUES (?, ?, 'active', 'none', ?, ?)`).run(requestId, scopeKey, now, now);
    return this.getLiveReply(requestId)!;
  }

  updateLiveReply(
    requestId: string,
    patch: Partial<Pick<SuperMomoLiveReplyRecord,
      "attemptId" | "status" | "channel" | "chatId" | "threadId" | "platformMessageId" |
      "bindingStatus" | "summaryVersion" | "evidenceVersion" | "generationCount" | "lastGenerationAt"
    >>
  ): SuperMomoLiveReplyRecord | null {
    const current = this.getLiveReply(requestId);
    if (!current) return null;
    const merged = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.db.prepare(`UPDATE entry_live_replies SET attempt_id=?, status=?, channel=?, chat_id=?, thread_id=?,
      platform_message_id=?, binding_status=?, summary_version=?, evidence_version=?, generation_count=?,
      last_generation_at=?, updated_at=? WHERE request_id=?`).run(
      merged.attemptId ?? null, merged.status, merged.channel ?? null, merged.chatId ?? null,
      merged.threadId ?? null, merged.platformMessageId ?? null, merged.bindingStatus,
      merged.summaryVersion, merged.evidenceVersion, merged.generationCount,
      merged.lastGenerationAt ?? null, merged.updatedAt, requestId
    );
    return this.getLiveReply(requestId);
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
      requests: requests.map((row) => ({ ...requestFromRow(row), liveSummary: undefined, liveSummaryStale: undefined })),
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
      this.db.prepare("DELETE FROM entry_live_replies WHERE scope_key = ?").run(scopeKey);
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

export function dedupeSessionRefs(refs: SuperMomoConversationRef[]): SuperMomoConversationRef[] {
  const out: SuperMomoConversationRef[] = [];
  for (const ref of refs) {
    if (!ref) continue;
    if (!out.some((item) => sameSessionRef(item, ref))) out.push(ref);
  }
  return out;
}

export function sameSessionRef(a: SuperMomoConversationRef | undefined, b: SuperMomoConversationRef | undefined): boolean {
  if (!a || !b) return false;
  return a.kind === b.kind
    && (a.sessionId ?? "") === (b.sessionId ?? "")
    && (a.conversationId ?? "") === (b.conversationId ?? "")
    && (a.agentId ?? "") === (b.agentId ?? "")
    && (a.projectId ?? "") === (b.projectId ?? "");
}

export function sessionRefKey(ref: SuperMomoConversationRef): string {
  return ref.kind === "project"
    ? `project:${ref.projectId ?? ""}:${ref.conversationId ?? ref.sessionId ?? ""}`
    : `agent:${ref.agentId ?? ""}:${ref.sessionId ?? ref.conversationId ?? ""}`;
}
