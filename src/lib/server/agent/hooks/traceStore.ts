import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { ensureSqliteParentDir, storagePaths } from "$lib/server/infra/db/storage.js";
import type { HookStage } from "$lib/server/agent/hooks/types.js";

export type TraceFactType =
  | "run"
  | "model_call"
  | "tool_call"
  | "skill_usage"
  | "subagent_task"
  | "runtime_notice"
  | "approval"
  | "input_enrichment"
  | "memory_extraction"
  | "compaction";

export type CompactionTrigger =
  | "threshold"
  | "manual"
  | "overflow"
  | "preflight";

export interface CompactionTraceInput {
  trigger: CompactionTrigger | string;
  status: "success" | "error";
  conversationId: string;
  channel: string;
  botId?: string;
  chatId?: string;
  runId?: string;
  agentId?: string;
  startedAt: string;
  finishedAt: string;
  durationMs?: number;
  beforeTokens?: number;
  afterTokens?: number;
  summarizedMessages?: number;
  keptMessages?: number;
  provider?: string;
  model?: string;
  api?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  error?: string;
}

export type MemoryExtractionTrigger =
  | "idle"
  | "long_session"
  | "daily"
  | "daily_reflection"
  | "manual";

export interface MemoryExtractionTraceInput {
  trigger: MemoryExtractionTrigger;
  status: "success" | "error";
  conversationId: string;
  channel: string;
  botId?: string;
  chatId?: string;
  agentId?: string;
  projectId?: string | null;
  startedAt: string;
  finishedAt: string;
  durationMs?: number;
  scannedMessages?: number;
  committedMemories?: number;
  createdCandidates?: number;
  skippedMemories?: number;
  scannedConversations?: number;
  idleExtractedConversations?: number;
  fallbackExtractedConversations?: number;
  provider?: string;
  model?: string;
  api?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  error?: string;
  runId?: string;
  factId?: string;
}

export interface TraceEventRecord {
  id: string;
  runId: string;
  stage: HookStage;
  channel: string;
  botId?: string;
  chatId: string;
  sessionId: string;
  workspaceId?: string;
  createdAt: string;
  payload: Record<string, unknown>;
}

export interface TraceFactRecord {
  id: string;
  factType: TraceFactType;
  runId: string;
  factId: string;
  parentFactId?: string;
  channel: string;
  botId?: string;
  chatId: string;
  sessionId: string;
  workspaceId?: string;
  name?: string;
  provider?: string;
  model?: string;
  api?: string;
  status: "started" | "success" | "error" | "blocked" | "waiting" | "aborted" | "info" | "warning";
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  blockedBy?: string;
  errorPreview?: string;
  argsPreview?: string;
  resultPreview?: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

type TraceFactRow = {
  id: string;
  fact_type: TraceFactType;
  run_id: string;
  fact_id: string;
  parent_fact_id: string | null;
  channel: string;
  bot_id: string | null;
  chat_id: string;
  session_id: string;
  workspace_id: string | null;
  name: string | null;
  provider: string | null;
  model: string | null;
  api: string | null;
  status: TraceFactRecord["status"];
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  total_tokens: number | null;
  blocked_by: string | null;
  error_preview: string | null;
  args_preview: string | null;
  result_preview: string | null;
  payload_json: string;
  created_at: string;
  updated_at: string;
};

export class SqliteTraceStore {
  private readonly db: DatabaseSync;

  constructor(dbFile = storagePaths.settingsDbFile) {
    ensureSqliteParentDir(dbFile);
    this.db = new DatabaseSync(dbFile);
    // Drop existing table in case it was created without seq in previous runs or tests
    try {
      this.db.exec(`ALTER TABLE agent_trace_events ADD COLUMN seq INTEGER;`);
    } catch {
      // ignore if already has it or doesn't exist
    }
    try {
      this.db.exec(`ALTER TABLE agent_trace_events ADD COLUMN bot_id TEXT;`);
    } catch {
      // ignore if already has it or doesn't exist
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS agent_trace_events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        run_id TEXT NOT NULL,
        stage TEXT NOT NULL,
        channel TEXT NOT NULL,
        bot_id TEXT,
        chat_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        workspace_id TEXT,
        created_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_agent_trace_events_run_id ON agent_trace_events(run_id);
      CREATE INDEX IF NOT EXISTS idx_agent_trace_events_stage ON agent_trace_events(stage);
      CREATE INDEX IF NOT EXISTS idx_agent_trace_events_created_at ON agent_trace_events(created_at);

      CREATE TABLE IF NOT EXISTS agent_trace_facts (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        fact_type TEXT NOT NULL,
        run_id TEXT NOT NULL,
        fact_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        bot_id TEXT,
        chat_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        workspace_id TEXT,
        name TEXT,
        provider TEXT,
        model TEXT,
        api TEXT,
        status TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        duration_ms INTEGER,
        input_tokens INTEGER,
        output_tokens INTEGER,
        cache_read_tokens INTEGER,
        cache_write_tokens INTEGER,
        total_tokens INTEGER,
        blocked_by TEXT,
        error_preview TEXT,
        args_preview TEXT,
        result_preview TEXT,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(fact_type, run_id, fact_id)
      );
      CREATE INDEX IF NOT EXISTS idx_agent_trace_facts_session_type ON agent_trace_facts(session_id, fact_type);
      CREATE INDEX IF NOT EXISTS idx_agent_trace_facts_run_type ON agent_trace_facts(run_id, fact_type);
      CREATE INDEX IF NOT EXISTS idx_agent_trace_facts_name ON agent_trace_facts(fact_type, name);
      CREATE INDEX IF NOT EXISTS idx_agent_trace_facts_status ON agent_trace_facts(fact_type, status);
      CREATE INDEX IF NOT EXISTS idx_agent_trace_facts_created_at ON agent_trace_facts(created_at);
      CREATE INDEX IF NOT EXISTS idx_agent_trace_facts_finished_at ON agent_trace_facts(finished_at);
    `);
    for (const statement of [
      `ALTER TABLE agent_trace_facts ADD COLUMN parent_fact_id TEXT;`,
      `ALTER TABLE agent_trace_facts ADD COLUMN bot_id TEXT;`,
      `ALTER TABLE agent_trace_facts ADD COLUMN cache_read_tokens INTEGER;`,
      `ALTER TABLE agent_trace_facts ADD COLUMN cache_write_tokens INTEGER;`
    ]) {
      try {
        this.db.exec(statement);
      } catch {
        // ignore if already has it or table doesn't exist yet
      }
    }
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_agent_trace_facts_bot_type ON agent_trace_facts(bot_id, fact_type);`);
  }

  append(record: TraceEventRecord): void {
    this.db.prepare(`
      INSERT INTO agent_trace_events (
        id, run_id, stage, channel, bot_id, chat_id, session_id, workspace_id, created_at, payload_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.runId,
      record.stage,
      record.channel,
      record.botId ?? null,
      record.chatId,
      record.sessionId,
      record.workspaceId ?? null,
      record.createdAt,
      JSON.stringify(record.payload)
    );
  }

  upsertFact(record: TraceFactRecord): void {
    this.db.prepare(`
      INSERT INTO agent_trace_facts (
        id, fact_type, run_id, fact_id, parent_fact_id, channel, bot_id, chat_id, session_id, workspace_id,
        name, provider, model, api, status, started_at, finished_at, duration_ms,
        input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, blocked_by, error_preview,
        args_preview, result_preview, payload_json, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(fact_type, run_id, fact_id) DO UPDATE SET
        parent_fact_id = COALESCE(excluded.parent_fact_id, agent_trace_facts.parent_fact_id),
        channel = excluded.channel,
        bot_id = COALESCE(excluded.bot_id, agent_trace_facts.bot_id),
        chat_id = excluded.chat_id,
        session_id = excluded.session_id,
        workspace_id = excluded.workspace_id,
        name = COALESCE(excluded.name, agent_trace_facts.name),
        provider = COALESCE(excluded.provider, agent_trace_facts.provider),
        model = COALESCE(excluded.model, agent_trace_facts.model),
        api = COALESCE(excluded.api, agent_trace_facts.api),
        status = CASE
          WHEN agent_trace_facts.status IN ('success', 'error', 'aborted') AND excluded.status IN ('started', 'waiting')
            THEN agent_trace_facts.status
          ELSE excluded.status
        END,
        started_at = COALESCE(agent_trace_facts.started_at, excluded.started_at),
        finished_at = COALESCE(excluded.finished_at, agent_trace_facts.finished_at),
        duration_ms = COALESCE(excluded.duration_ms, agent_trace_facts.duration_ms),
        input_tokens = COALESCE(excluded.input_tokens, agent_trace_facts.input_tokens),
        output_tokens = COALESCE(excluded.output_tokens, agent_trace_facts.output_tokens),
        cache_read_tokens = COALESCE(excluded.cache_read_tokens, agent_trace_facts.cache_read_tokens),
        cache_write_tokens = COALESCE(excluded.cache_write_tokens, agent_trace_facts.cache_write_tokens),
        total_tokens = COALESCE(excluded.total_tokens, agent_trace_facts.total_tokens),
        blocked_by = COALESCE(excluded.blocked_by, agent_trace_facts.blocked_by),
        error_preview = COALESCE(excluded.error_preview, agent_trace_facts.error_preview),
        args_preview = COALESCE(excluded.args_preview, agent_trace_facts.args_preview),
        result_preview = COALESCE(excluded.result_preview, agent_trace_facts.result_preview),
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `).run(
      record.id,
      record.factType,
      record.runId,
      record.factId,
      record.parentFactId ?? (typeof record.payload.parentFactId === "string" ? record.payload.parentFactId : null),
      record.channel,
      record.botId ?? null,
      record.chatId,
      record.sessionId,
      record.workspaceId ?? null,
      record.name ?? null,
      record.provider ?? null,
      record.model ?? null,
      record.api ?? null,
      record.status,
      record.startedAt ?? null,
      record.finishedAt ?? null,
      record.durationMs ?? null,
      record.inputTokens ?? null,
      record.outputTokens ?? null,
      record.cacheReadTokens ?? null,
      record.cacheWriteTokens ?? null,
      record.totalTokens ?? null,
      record.blockedBy ?? null,
      record.errorPreview ?? null,
      record.argsPreview ?? null,
      record.resultPreview ?? null,
      JSON.stringify(record.payload),
      record.createdAt,
      record.updatedAt
    );
  }

  reconcileStaleOrphanRuns(liveKeys: Set<string> | string[] = [], maxAgeMs = 10 * 60 * 1000, nowMs = Date.now()): number {
    const liveSet = new Set(liveKeys);
    const rows = this.db.prepare(`
      SELECT id, run_id, fact_id, channel, bot_id, chat_id, session_id, status, started_at, finished_at, duration_ms, created_at, updated_at
      FROM agent_trace_facts
      WHERE fact_type = 'run' AND status IN ('started', 'waiting')
    `).all() as Array<{
      id: string;
      run_id: string;
      fact_id: string;
      channel: string;
      bot_id: string | null;
      chat_id: string;
      session_id: string;
      status: string;
      started_at: string | null;
      finished_at: string | null;
      duration_ms: number | null;
      created_at: string;
      updated_at: string;
    }>;

    let updatedCount = 0;
    const updateStmt = this.db.prepare(`
      UPDATE agent_trace_facts
      SET status = 'aborted', finished_at = ?, duration_ms = ?, updated_at = ?
      WHERE id = ?
    `);

    for (const row of rows) {
      const key = `${row.channel}\0${row.bot_id || ""}\0${row.chat_id}\0${row.session_id}`;
      const isLive = liveSet.has(key);
      if (isLive) continue;

      const startedTime = Date.parse(row.started_at || row.created_at);
      const isOlderThanThreshold = Number.isFinite(startedTime) && (nowMs - startedTime >= maxAgeMs);
      const hasFinishedAt = Boolean(row.finished_at);

      if (hasFinishedAt || isOlderThanThreshold) {
        const nowIso = new Date(nowMs).toISOString();
        const finishedAt = row.finished_at || nowIso;
        const duration = row.duration_ms ?? (Number.isFinite(startedTime) ? Math.max(0, Date.parse(finishedAt) - startedTime) : 0);
        updateStmt.run(finishedAt, duration, nowIso, row.id);
        updatedCount += 1;
      }
    }

    return updatedCount;
  }

  listByRunId(runId: string): TraceEventRecord[] {
    const rows = this.db.prepare(`
      SELECT id, run_id, stage, channel, bot_id, chat_id, session_id, workspace_id, created_at, payload_json
      FROM agent_trace_events
      WHERE run_id = ?
      ORDER BY seq ASC
    `).all(runId) as Array<{
      id: string;
      run_id: string;
      stage: HookStage;
      channel: string;
      bot_id: string | null;
      chat_id: string;
      session_id: string;
      workspace_id: string | null;
      created_at: string;
      payload_json: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      stage: row.stage,
      channel: row.channel,
      botId: row.bot_id ?? undefined,
      chatId: row.chat_id,
      sessionId: row.session_id,
      workspaceId: row.workspace_id ?? undefined,
      createdAt: row.created_at,
      payload: JSON.parse(row.payload_json) as Record<string, unknown>
    }));
  }

  listFactsByRunId(runId: string): TraceFactRecord[] {
    return this.listFactsByColumn("run_id", runId);
  }

  listFactsBySessionId(sessionId: string): TraceFactRecord[] {
    return this.listFactsByColumn("session_id", sessionId);
  }

  /** Complete date-window projection for analytics; excludes previews and raw payloads. */
  listAnalyticsFacts(startDate: string, endDate: string, timeZone: string): TraceFactRecord[] {
    const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    // The indexed UTC candidate range includes both sides of every supported timezone.
    const rows = this.db.prepare(`
      SELECT f.id, f.fact_type, f.run_id, f.fact_id, f.channel, f.bot_id, f.chat_id, f.session_id,
        f.name, f.provider, f.model, f.api, f.status, f.duration_ms,
        f.input_tokens, f.output_tokens, f.cache_read_tokens, f.cache_write_tokens, f.total_tokens,
        f.created_at, f.updated_at,
        json_object('estimatedCostUsd', json_extract(f.payload_json, '$.estimatedCostUsd'),
          'level', json_extract(f.payload_json, '$.level'),
          'scope', json_extract(f.payload_json, '$.scope'),
          'memoryTrigger', json_extract(f.payload_json, '$.memoryTrigger'),
          'scannedMessages', json_extract(f.payload_json, '$.scannedMessages'),
          'committedMemories', json_extract(f.payload_json, '$.committedMemories'),
          'createdCandidates', json_extract(f.payload_json, '$.createdCandidates'),
          'scannedConversations', json_extract(f.payload_json, '$.scannedConversations'),
          'idleExtractedConversations', json_extract(f.payload_json, '$.idleExtractedConversations'),
          'fallbackExtractedConversations', json_extract(f.payload_json, '$.fallbackExtractedConversations'),
          'compactionTrigger', json_extract(f.payload_json, '$.compactionTrigger'),
          'beforeTokens', json_extract(f.payload_json, '$.beforeTokens'),
          'afterTokens', json_extract(f.payload_json, '$.afterTokens'),
          'summarizedMessages', json_extract(f.payload_json, '$.summarizedMessages'),
          'keptMessages', json_extract(f.payload_json, '$.keptMessages'),
          'agentId', COALESCE(NULLIF(json_extract(f.payload_json, '$.agentId'), ''),
            (SELECT json_extract(r.payload_json, '$.agentId') FROM agent_trace_facts r
             WHERE r.run_id = f.run_id AND r.fact_type = 'run' LIMIT 1)),
          'projectId', COALESCE(NULLIF(json_extract(f.payload_json, '$.projectId'), ''),
            (SELECT json_extract(r.payload_json, '$.projectId') FROM agent_trace_facts r
             WHERE r.run_id = f.run_id AND r.fact_type = 'run' LIMIT 1))) AS payload_json
      FROM agent_trace_facts f
      WHERE f.created_at >= ? AND f.created_at < ?
      ORDER BY f.created_at DESC, f.seq DESC
    `).all(`${shift(startDate, -1)}T00:00:00.000Z`, `${shift(endDate, 2)}T00:00:00.000Z`) as TraceFactRow[];
    return rows.filter(row => {
      const day = formatter.format(new Date(row.created_at));
      return day >= startDate && day <= endDate;
    }).map(row => this.mapFactRow(row));
  }

  listRecentFacts(limit = 5000): TraceFactRecord[] {
    const safeLimit = Math.max(1, Math.min(10000, Math.trunc(limit)));
    const rows = this.db.prepare(`
      SELECT id, fact_type, run_id, fact_id, parent_fact_id, channel, bot_id, chat_id, session_id, workspace_id,
        name, provider, model, api, status, started_at, finished_at, duration_ms,
        input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, blocked_by, error_preview,
        args_preview, result_preview, payload_json, created_at, updated_at
      FROM agent_trace_facts
      ORDER BY seq DESC
      LIMIT ?
    `).all(safeLimit) as TraceFactRow[];

    return rows.map((row) => this.mapFactRow(row));
  }

  /** Facts of one type inside a time window, newest first. */
  listFactsByTypeSince(factType: TraceFactType, sinceIso: string, limit = 5000): TraceFactRecord[] {
    const since = String(sinceIso ?? "").trim();
    if (!since) return [];
    const safeLimit = Math.max(1, Math.min(10000, Math.trunc(limit)));
    const rows = this.db.prepare(`
      SELECT id, fact_type, run_id, fact_id, parent_fact_id, channel, bot_id, chat_id, session_id, workspace_id,
        name, provider, model, api, status, started_at, finished_at, duration_ms,
        input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, blocked_by, error_preview,
        args_preview, result_preview, payload_json, created_at, updated_at
      FROM agent_trace_facts
      WHERE fact_type = ? AND created_at >= ?
      ORDER BY created_at DESC, seq DESC
      LIMIT ?
    `).all(factType, since, safeLimit) as TraceFactRow[];
    return rows.map((row) => this.mapFactRow(row));
  }

  /**
   * The Handover evidence window: finished runs plus the runtime notices that
   * explain an anomaly. Unlike `listAnalyticsFacts` this keys on completion
   * time, keeps previews, and includes the run's `agentId` from its payload.
   */
  listHandoverFactsSince(since: string, limit = 400): TraceFactRecord[] {
    const sinceIso = String(since ?? "").trim();
    const safeLimit = Math.max(1, Math.min(2000, Math.trunc(limit)));
    const rows = this.db.prepare(`
      SELECT id, fact_type, run_id, fact_id, parent_fact_id, channel, bot_id, chat_id, session_id, workspace_id,
        name, provider, model, api, status, started_at, finished_at, duration_ms,
        input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, blocked_by, error_preview,
        args_preview, result_preview, payload_json, created_at, updated_at
      FROM agent_trace_facts
      WHERE (
          (fact_type = 'run' AND status IN ('success', 'error', 'aborted'))
          OR (fact_type = 'runtime_notice' AND status IN ('error', 'warning'))
        )
        AND (finished_at >= ? OR (finished_at IS NULL AND updated_at >= ?))
      ORDER BY COALESCE(finished_at, updated_at) DESC
      LIMIT ?
    `).all(sinceIso, sinceIso, safeLimit) as TraceFactRow[];

    return rows.map((row) => this.mapFactRow(row));
  }

  private listFactsByColumn(column: "run_id" | "session_id", value: string): TraceFactRecord[] {
    const rows = this.db.prepare(`
      SELECT id, fact_type, run_id, fact_id, parent_fact_id, channel, bot_id, chat_id, session_id, workspace_id,
        name, provider, model, api, status, started_at, finished_at, duration_ms,
        input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, blocked_by, error_preview,
        args_preview, result_preview, payload_json, created_at, updated_at
      FROM agent_trace_facts
      WHERE ${column} = ?
      ORDER BY seq ASC
    `).all(value) as TraceFactRow[];

    return rows.map((row) => this.mapFactRow(row));
  }

  private mapFactRow(row: TraceFactRow): TraceFactRecord {
    return {
      id: row.id,
      factType: row.fact_type,
      runId: row.run_id,
      factId: row.fact_id,
      parentFactId: row.parent_fact_id ?? undefined,
      channel: row.channel,
      botId: row.bot_id ?? undefined,
      chatId: row.chat_id,
      sessionId: row.session_id,
      workspaceId: row.workspace_id ?? undefined,
      name: row.name ?? undefined,
      provider: row.provider ?? undefined,
      model: row.model ?? undefined,
      api: row.api ?? undefined,
      status: row.status,
      startedAt: row.started_at ?? undefined,
      finishedAt: row.finished_at ?? undefined,
      durationMs: row.duration_ms ?? undefined,
      inputTokens: row.input_tokens ?? undefined,
      outputTokens: row.output_tokens ?? undefined,
      cacheReadTokens: row.cache_read_tokens ?? undefined,
      cacheWriteTokens: row.cache_write_tokens ?? undefined,
      totalTokens: row.total_tokens ?? undefined,
      blockedBy: row.blocked_by ?? undefined,
      errorPreview: row.error_preview ?? undefined,
      argsPreview: row.args_preview ?? undefined,
      resultPreview: row.result_preview ?? undefined,
      payload: JSON.parse(row.payload_json) as Record<string, unknown>,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  /**
   * Closes an approval span that was recorded while waiting. The approval's
   * request id is the fact id and the decision may arrive on a different
   * connection or after the run parked, so the row is located by fact id and
   * its existing scope columns are preserved. No-op when absent or already
   * terminal.
   */
  resolveApprovalFact(
    approvalId: string,
    status: TraceFactRecord["status"],
    resolvedAt: Date = new Date()
  ): boolean {
    const id = String(approvalId ?? "").trim();
    if (!id) return false;
    const row = this.db.prepare(`
      SELECT run_id, started_at, status
      FROM agent_trace_facts
      WHERE fact_type = 'approval' AND fact_id = ?
      ORDER BY seq DESC
      LIMIT 1
    `).get(id) as { run_id: string; started_at: string | null; status: string } | undefined;
    if (!row) return false;
    if (row.status === "success" || row.status === "blocked" || row.status === "aborted" || row.status === "error") return false;

    const finishedAt = resolvedAt.toISOString();
    const startedMs = row.started_at ? Date.parse(row.started_at) : NaN;
    const durationMs = Number.isFinite(startedMs) ? Math.max(0, resolvedAt.getTime() - startedMs) : null;
    this.db.prepare(`
      UPDATE agent_trace_facts
      SET status = ?, finished_at = ?, duration_ms = ?, updated_at = ?
      WHERE fact_type = 'approval' AND run_id = ? AND fact_id = ?
    `).run(status, finishedAt, durationMs, finishedAt, row.run_id, id);
    return true;
  }

  getDatabase(): DatabaseSync {
    return this.db;
  }

  close(): void {
    this.db.close();
  }
}

/** Resolve an approval span from outside the recorder's connection. */
export function resolveTraceApprovalFact(
  approvalId: string,
  status: TraceFactRecord["status"],
  resolvedAt: Date = new Date()
): boolean {
  const store = new SqliteTraceStore();
  try {
    return store.resolveApprovalFact(approvalId, status, resolvedAt);
  } finally {
    store.close();
  }
}

/** Record a memory extraction or daily reflection fact into the shared trace store. */
export function recordMemoryExtractionTraceFact(
  input: MemoryExtractionTraceInput,
  store?: SqliteTraceStore
): void {
  const startedMs = Date.parse(input.startedAt);
  const finishedMs = Date.parse(input.finishedAt);
  const durationMs = typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
    ? Math.max(0, Math.round(input.durationMs))
    : Number.isFinite(startedMs) && Number.isFinite(finishedMs)
      ? Math.max(0, finishedMs - startedMs)
      : undefined;
  const runId = input.runId?.trim() || `mem_${input.trigger}_${randomUUID()}`;
  const factId = input.factId?.trim() || `${input.trigger}:${input.conversationId}`;
  const payload: Record<string, unknown> = {
    memoryTrigger: input.trigger,
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.projectId ? { projectId: input.projectId } : {}),
    ...(input.scannedMessages !== undefined ? { scannedMessages: input.scannedMessages } : {}),
    ...(input.committedMemories !== undefined ? { committedMemories: input.committedMemories } : {}),
    ...(input.createdCandidates !== undefined ? { createdCandidates: input.createdCandidates } : {}),
    ...(input.skippedMemories !== undefined ? { skippedMemories: input.skippedMemories } : {}),
    ...(input.scannedConversations !== undefined ? { scannedConversations: input.scannedConversations } : {}),
    ...(input.idleExtractedConversations !== undefined ? { idleExtractedConversations: input.idleExtractedConversations } : {}),
    ...(input.fallbackExtractedConversations !== undefined ? { fallbackExtractedConversations: input.fallbackExtractedConversations } : {})
  };
  const resultParts = [
    `trigger=${input.trigger}`,
    input.scannedConversations !== undefined ? `conversations=${input.scannedConversations}` : null,
    input.scannedMessages !== undefined ? `messages=${input.scannedMessages}` : null,
    input.committedMemories !== undefined ? `committed=${input.committedMemories}` : null,
    input.createdCandidates !== undefined ? `candidates=${input.createdCandidates}` : null
  ].filter(Boolean);
  const record: TraceFactRecord = {
    id: randomUUID(),
    factType: "memory_extraction",
    runId,
    factId,
    channel: input.channel || "web",
    botId: input.botId?.trim() || undefined,
    chatId: input.chatId?.trim() || input.conversationId,
    sessionId: input.conversationId,
    name: input.trigger,
    provider: input.provider?.trim() || undefined,
    model: input.model?.trim() || undefined,
    api: input.api?.trim() || undefined,
    status: input.status,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    durationMs,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    cacheReadTokens: input.cacheReadTokens,
    cacheWriteTokens: input.cacheWriteTokens,
    totalTokens: input.totalTokens,
    errorPreview: input.status === "error" && input.error ? input.error.slice(0, 500) : undefined,
    resultPreview: resultParts.join(" "),
    payload,
    createdAt: input.startedAt,
    updatedAt: input.finishedAt
  };
  if (store) {
    store.upsertFact(record);
    return;
  }
  const ownStore = new SqliteTraceStore();
  try {
    ownStore.upsertFact(record);
  } finally {
    ownStore.close();
  }
}

export function recordCompactionTraceFact(
  input: CompactionTraceInput,
  store?: SqliteTraceStore
): void {
  const startedMs = Date.parse(input.startedAt);
  const finishedMs = Date.parse(input.finishedAt);
  const durationMs = typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
    ? Math.max(0, Math.round(input.durationMs))
    : Number.isFinite(startedMs) && Number.isFinite(finishedMs)
      ? Math.max(0, finishedMs - startedMs)
      : undefined;
  const runId = input.runId?.trim() || `comp_${input.trigger}_${randomUUID()}`;
  const factId = `${input.trigger}:${input.conversationId}:${randomUUID().slice(0, 8)}`;
  const payload: Record<string, unknown> = {
    compactionTrigger: input.trigger,
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.beforeTokens !== undefined ? { beforeTokens: input.beforeTokens } : {}),
    ...(input.afterTokens !== undefined ? { afterTokens: input.afterTokens } : {}),
    ...(input.summarizedMessages !== undefined ? { summarizedMessages: input.summarizedMessages } : {}),
    ...(input.keptMessages !== undefined ? { keptMessages: input.keptMessages } : {})
  };
  const resultParts = [
    `trigger=${input.trigger}`,
    input.beforeTokens !== undefined ? `before=${input.beforeTokens}` : null,
    input.afterTokens !== undefined ? `after=${input.afterTokens}` : null,
    input.summarizedMessages !== undefined ? `summarized=${input.summarizedMessages}` : null,
    input.keptMessages !== undefined ? `kept=${input.keptMessages}` : null
  ].filter(Boolean);
  const record: TraceFactRecord = {
    id: randomUUID(),
    factType: "compaction",
    runId,
    factId,
    channel: input.channel || "web",
    botId: input.botId?.trim() || undefined,
    chatId: input.chatId?.trim() || input.conversationId,
    sessionId: input.conversationId,
    name: input.trigger,
    provider: input.provider?.trim() || undefined,
    model: input.model?.trim() || undefined,
    api: input.api?.trim() || "compaction",
    status: input.status,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    durationMs,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    cacheReadTokens: input.cacheReadTokens,
    cacheWriteTokens: input.cacheWriteTokens,
    totalTokens: input.totalTokens,
    errorPreview: input.status === "error" && input.error ? input.error.slice(0, 500) : undefined,
    resultPreview: resultParts.join(" "),
    payload,
    createdAt: input.startedAt,
    updatedAt: input.finishedAt
  };
  if (store) {
    store.upsertFact(record);
    return;
  }
  const ownStore = new SqliteTraceStore();
  try {
    ownStore.upsertFact(record);
  } finally {
    ownStore.close();
  }
}
