import { DatabaseSync } from "node:sqlite";
import { ensureSqliteParentDir } from "$lib/server/infra/db/storage.js";
import type {
  BackgroundJobContinuationStatus,
  BackgroundJobDeliveryTarget,
  BackgroundJobRecord,
  BackgroundJobStatus
} from "./types.js";

interface JobRow {
  id: string;
  status: string;
  command: string;
  cwd: string;
  execution_target: string;
  sandbox_applied: number;
  pid: number | null;
  process_start: string | null;
  log_path: string;
  exit_path: string;
  exit_code: number | null;
  signal: string | null;
  started_at: string;
  finished_at: string | null;
  error: string | null;
  session_id: string;
  run_id: string;
  tool_call_id: string | null;
  invocation_key: string | null;
  channel: string;
  store_bot_id: string;
  runner_chat_id: string;
  message_chat_id: string;
  model_key_override: string | null;
  workspace_id: string;
  workspace_dir: string;
  project_id: string | null;
  agent_id: string | null;
  delivery_target_json: string;
  continuation_status: string;
  continuation_error: string | null;
  continuation_attempts: number;
  continuation_answer: string | null;
  delivery_key: string;
  notified_at: string | null;
  created_at: string;
  updated_at: string;
}

function parseDeliveryTarget(raw: string): BackgroundJobDeliveryTarget {
  try {
    const parsed = JSON.parse(raw) as Partial<BackgroundJobDeliveryTarget>;
    return {
      channel: String(parsed.channel ?? "web"),
      instanceId: String(parsed.instanceId ?? ""),
      workspaceDir: String(parsed.workspaceDir ?? ""),
      chatId: String(parsed.chatId ?? "")
    };
  } catch {
    return { channel: "web", instanceId: "", workspaceDir: "", chatId: "" };
  }
}

function mapRow(row: JobRow): BackgroundJobRecord {
  return {
    id: row.id,
    status: row.status as BackgroundJobStatus,
    command: row.command,
    cwd: row.cwd,
    executionTarget: row.execution_target === "host" ? "host" : "sandbox",
    sandboxApplied: row.sandbox_applied === 1,
    pid: row.pid ?? null,
    processStart: row.process_start ?? null,
    logPath: row.log_path,
    exitPath: row.exit_path,
    exitCode: row.exit_code ?? null,
    signal: row.signal ?? null,
    startedAt: row.started_at,
    finishedAt: row.finished_at ?? null,
    error: row.error ?? null,
    sessionId: row.session_id,
    runId: row.run_id,
    toolCallId: row.tool_call_id ?? null,
    invocationKey: row.invocation_key ?? null,
    channel: row.channel,
    storeBotId: row.store_bot_id,
    runnerChatId: row.runner_chat_id,
    messageChatId: row.message_chat_id,
    modelKeyOverride: row.model_key_override ?? null,
    workspaceId: row.workspace_id,
    workspaceDir: row.workspace_dir,
    projectId: row.project_id ?? null,
    agentId: row.agent_id ?? null,
    deliveryTarget: parseDeliveryTarget(row.delivery_target_json),
    continuationStatus: row.continuation_status as BackgroundJobContinuationStatus,
    continuationError: row.continuation_error ?? null,
    continuationAttempts: row.continuation_attempts,
    continuationAnswer: row.continuation_answer ?? null,
    deliveryKey: row.delivery_key,
    notifiedAt: row.notified_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /UNIQUE constraint failed/i.test(message);
}

export class BackgroundJobStore {
  private readonly db: DatabaseSync;

  constructor(dbFile: string) {
    ensureSqliteParentDir(dbFile);
    this.db = new DatabaseSync(dbFile);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 3000;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS background_jobs (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        command TEXT NOT NULL,
        cwd TEXT NOT NULL,
        execution_target TEXT NOT NULL,
        sandbox_applied INTEGER NOT NULL DEFAULT 0,
        pid INTEGER,
        process_start TEXT,
        log_path TEXT NOT NULL,
        exit_path TEXT NOT NULL,
        exit_code INTEGER,
        signal TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        error TEXT,
        session_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        tool_call_id TEXT,
        invocation_key TEXT,
        channel TEXT NOT NULL,
        store_bot_id TEXT NOT NULL,
        runner_chat_id TEXT NOT NULL,
        message_chat_id TEXT NOT NULL,
        model_key_override TEXT,
        workspace_id TEXT NOT NULL,
        workspace_dir TEXT NOT NULL,
        project_id TEXT,
        agent_id TEXT,
        delivery_target_json TEXT NOT NULL,
        continuation_status TEXT NOT NULL DEFAULT 'none',
        continuation_error TEXT,
        continuation_attempts INTEGER NOT NULL DEFAULT 0,
        continuation_answer TEXT,
        delivery_key TEXT NOT NULL,
        notified_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_background_jobs_invocation
        ON background_jobs(invocation_key) WHERE invocation_key IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_background_jobs_session
        ON background_jobs(session_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_background_jobs_status
        ON background_jobs(status);
      CREATE INDEX IF NOT EXISTS idx_background_jobs_continuation
        ON background_jobs(continuation_status);
    `);
  }

  close(): void {
    this.db.close();
  }

  insertJob(job: BackgroundJobRecord): boolean {
    try {
      this.db.prepare(`
        INSERT INTO background_jobs (
          id, status, command, cwd, execution_target, sandbox_applied,
          pid, process_start, log_path, exit_path, exit_code, signal,
          started_at, finished_at, error, session_id, run_id, tool_call_id,
          invocation_key, channel, store_bot_id, runner_chat_id, message_chat_id,
          model_key_override, workspace_id, workspace_dir, project_id, agent_id,
          delivery_target_json, continuation_status, continuation_error,
          continuation_attempts, continuation_answer, delivery_key, notified_at,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        )
      `).run(
        job.id, job.status, job.command, job.cwd, job.executionTarget, job.sandboxApplied ? 1 : 0,
        job.pid, job.processStart, job.logPath, job.exitPath, job.exitCode, job.signal,
        job.startedAt, job.finishedAt, job.error, job.sessionId, job.runId, job.toolCallId,
        job.invocationKey, job.channel, job.storeBotId, job.runnerChatId, job.messageChatId,
        job.modelKeyOverride, job.workspaceId, job.workspaceDir, job.projectId, job.agentId,
        JSON.stringify(job.deliveryTarget), job.continuationStatus, job.continuationError,
        job.continuationAttempts, job.continuationAnswer, job.deliveryKey, job.notifiedAt,
        job.createdAt, job.updatedAt
      );
      return true;
    } catch (error) {
      if (isUniqueConstraintError(error)) return false;
      throw error;
    }
  }

  getById(id: string): BackgroundJobRecord | undefined {
    const row = this.db.prepare("SELECT * FROM background_jobs WHERE id = ?").get(id) as unknown as JobRow | undefined;
    return row ? mapRow(row) : undefined;
  }

  findByInvocationKey(invocationKey: string): BackgroundJobRecord | undefined {
    const row = this.db.prepare("SELECT * FROM background_jobs WHERE invocation_key = ?")
      .get(invocationKey) as unknown as JobRow | undefined;
    return row ? mapRow(row) : undefined;
  }

  listAllBySession(sessionId: string): BackgroundJobRecord[] {
    const rows = this.db.prepare(
      "SELECT * FROM background_jobs WHERE session_id = ? ORDER BY created_at ASC, rowid ASC"
    ).all(sessionId) as unknown as JobRow[];
    return rows.map(mapRow);
  }

  listAll(limit = 100): BackgroundJobRecord[] {
    const bounded = Math.max(1, Math.min(1000, Math.floor(limit)));
    const rows = this.db.prepare(
      "SELECT * FROM background_jobs ORDER BY CASE WHEN status IN ('starting', 'running') THEN 0 ELSE 1 END, created_at DESC, rowid DESC LIMIT ?"
    ).all(bounded) as unknown as JobRow[];
    return rows.map(mapRow);
  }

  listBySession(sessionId: string, limit = 20): BackgroundJobRecord[] {
    const rows = this.db.prepare(
      "SELECT * FROM background_jobs WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?"
    ).all(sessionId, limit) as unknown as JobRow[];
    return rows.map(mapRow);
  }

  listBySessionIds(sessionIds: readonly string[], limit = 100): BackgroundJobRecord[] {
    const unique = [...new Set(sessionIds.map((id) => String(id ?? "").trim()).filter(Boolean))];
    if (unique.length === 0) return [];
    const bounded = Math.max(1, Math.min(1000, Math.floor(limit)));
    const placeholders = unique.map(() => "?").join(", ");
    const rows = this.db.prepare(
      `SELECT * FROM background_jobs WHERE session_id IN (${placeholders}) ORDER BY created_at DESC, rowid DESC LIMIT ?`
    ).all(...unique, bounded) as unknown as JobRow[];
    return rows.map(mapRow);
  }

  listActive(): BackgroundJobRecord[] {
    const rows = this.db.prepare(
      "SELECT * FROM background_jobs WHERE status IN ('starting', 'running') ORDER BY created_at ASC, rowid ASC"
    ).all() as unknown as JobRow[];
    return rows.map(mapRow);
  }

  listPendingContinuations(limit = 50): BackgroundJobRecord[] {
    const rows = this.db.prepare(
      "SELECT * FROM background_jobs WHERE continuation_status = 'pending' ORDER BY created_at ASC, rowid ASC LIMIT ?"
    ).all(limit) as unknown as JobRow[];
    return rows.map(mapRow);
  }

  markStartingAsRunning(id: string, pid: number, processStart: string | null, now: string): boolean {
    const result = this.db.prepare(
      "UPDATE background_jobs SET status = 'running', pid = ?, process_start = ?, updated_at = ? WHERE id = ? AND status = 'starting'"
    ).run(pid, processStart, now, id);
    return Number(result.changes) > 0;
  }

  finalizeJob(input: {
    id: string;
    status: BackgroundJobStatus;
    exitCode: number | null;
    signal: string | null;
    error: string | null;
    finishedAt: string;
    notify: boolean;
  }): boolean {
    const continuationClause = input.notify ? ", continuation_status = CASE WHEN continuation_status IN ('none', 'pending') THEN 'pending' ELSE continuation_status END" : "";
    const result = this.db.prepare(`
      UPDATE background_jobs
      SET status = ?, exit_code = ?, signal = ?, error = ?, finished_at = ?, updated_at = ?${continuationClause}
      WHERE id = ? AND status IN ('starting', 'running')
    `).run(
      input.status,
      input.exitCode,
      input.signal,
      input.error,
      input.finishedAt,
      input.finishedAt,
      input.id
    );
    return Number(result.changes) > 0;
  }

  resetInterruptedContinuations(): void {
    this.db.prepare(
      "UPDATE background_jobs SET continuation_status = 'pending', updated_at = ? WHERE continuation_status = 'running'"
    ).run(new Date().toISOString());
  }

  claimContinuation(id: string, now: string): boolean {
    const result = this.db.prepare(
      "UPDATE background_jobs SET continuation_status = 'running', updated_at = ? WHERE id = ? AND continuation_status = 'pending'"
    ).run(now, id);
    return Number(result.changes) > 0;
  }

  saveContinuationAnswer(id: string, answer: string, now: string): void {
    this.db.prepare(
      "UPDATE background_jobs SET continuation_answer = ?, updated_at = ? WHERE id = ?"
    ).run(answer, now, id);
  }

  markContinuationWaiting(id: string, reason: string | null, now: string): void {
    this.db.prepare(
      "UPDATE background_jobs SET continuation_status = 'pending', continuation_error = ?, updated_at = ? WHERE id = ? AND continuation_status = 'running'"
    ).run(reason, now, id);
  }

  markContinuationDelivered(id: string, answer: string, now: string): void {
    this.db.prepare(`
      UPDATE background_jobs
      SET continuation_status = 'delivered', continuation_answer = ?, continuation_error = NULL,
          notified_at = ?, updated_at = ?
      WHERE id = ? AND continuation_status = 'running'
    `).run(answer, now, now, id);
  }

  markContinuationRetry(id: string, error: string, maxAttempts: number, now: string): BackgroundJobContinuationStatus {
    const row = this.getById(id);
    if (!row) return "failed";
    const attempts = row.continuationAttempts + 1;
    const next: BackgroundJobContinuationStatus = attempts >= maxAttempts ? "failed" : "pending";
    this.db.prepare(`
      UPDATE background_jobs
      SET continuation_status = ?, continuation_attempts = ?, continuation_error = ?, updated_at = ?
      WHERE id = ? AND continuation_status = 'running'
    `).run(next, attempts, error, now, id);
    return next;
  }

  activeSessionIds(): string[] {
    const rows = this.db.prepare(
      "SELECT DISTINCT session_id FROM background_jobs WHERE status IN ('starting', 'running')"
    ).all() as Array<{ session_id: string }>;
    return rows.map((row) => row.session_id).filter(Boolean);
  }

  deleteBySession(sessionId: string): number {
    const result = this.db.prepare("DELETE FROM background_jobs WHERE session_id = ?").run(sessionId);
    return Number(result.changes);
  }
}
