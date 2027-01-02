import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { ensureSqliteParentDir, storagePaths } from "$lib/server/infra/db/storage.js";
import type { ChannelInboundMessage } from "$lib/server/agent/core/types.js";
import { resolveWorkspaceId } from "$lib/server/workspaces/store.js";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import type { AdaptiveThinkingSettings, RuntimeThinkingLevel, RuntimeThinkingSelection, ThinkingStrategy, DecisionModelSettings } from "$lib/server/settings/index.js";
import type { AdaptiveResolution } from "$lib/server/agent/decision/adaptiveThinking.js";
import type { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { MemoryScope } from "$lib/server/memory/types.js";
import type { RunSummary } from "$lib/server/agent/session/runSummary.js";
import { resolveModelSelection, resolveModelSelectionForKey, resolveCompactionSelection, resolveApiKeyForModel } from "$lib/server/agent/routing/modelRouting.js";
import { compactContextMessages, shouldCompactContext, type CompactionUsageReceipt } from "$lib/server/agent/session/compaction.js";
import { momLog } from "$lib/server/agent/common/log.js";
import type { ApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";

export const DEFAULT_TURN_LOCK_TIMEOUT_MS = 10 * 60 * 1000;
// Heartbeat lease: a live runner refreshes `last_heartbeat` on this interval,
// so lock liveness follows the heartbeat instead of a fixed wall-clock budget.
// Legitimate long turns (video polling, subagent chains) keep their lock as
// long as the process is alive; a crashed process frees the session after the
// heartbeat timeout instead of blocking it for the full legacy 10 minutes.
export const DEFAULT_TURN_HEARTBEAT_INTERVAL_MS = 30 * 1000;
export const DEFAULT_TURN_HEARTBEAT_TIMEOUT_MS = 2 * 60 * 1000;
export const ACTIVE_TURN_CONFLICT_ERROR_MESSAGE = "Another run is currently active in this session.";

export interface TurnMetadata {
  runId: string;
  sessionId: string;
  workspaceId: string;
  startedAt: number;
}

export interface RunningTurnRecord {
  id: string;
  status: string;
  startedAt: string;
  lastHeartbeat?: string | null;
}

export interface TurnDecisionPolicy {
  strategy: ThinkingStrategy;
  source?: "request" | "session" | "project" | "global";
  fixedLevel: RuntimeThinkingLevel;
  enabled: boolean;
  selectedDecisionModelId: string;
  decisionModel?: Omit<DecisionModelSettings, "apiKey" | "apiToken">;
  llmDecisionModel?: { id: string; provider: string; api: string; baseUrl: string; endpointFingerprint: string };
  maxThinkingLevel: AdaptiveThinkingSettings["maxThinkingLevel"];
  fallbackThinkingLevel: AdaptiveThinkingSettings["fallbackThinkingLevel"];
  confidenceThreshold: number;
  timeoutMs: number;
}

/** Captures non-secret policy once, before a queued execution can observe later settings. */
export function resolveTurnDecisionPolicy(settings: RuntimeSettings, selections: {
  request?: RuntimeThinkingSelection;
  session?: RuntimeThinkingSelection;
  project?: RuntimeThinkingSelection;
} = {}): TurnDecisionPolicy {
  const source = selections.request !== undefined ? "request"
    : selections.session !== undefined ? "session"
    : selections.project !== undefined ? "project" : "global";
  const selected = selections.request ?? selections.session ?? selections.project;
  const decisionModel = settings.adaptiveThinking.decisionModels.find((model) => model.id === settings.adaptiveThinking.selectedDecisionModelId);
  return {
    strategy: selected === "auto" ? "auto" : selected ? "fixed" : settings.adaptiveThinking.defaultStrategy,
    source,
    fixedLevel: selected && selected !== "auto" ? selected : settings.defaultThinkingLevel,
    enabled: settings.adaptiveThinking.enabled,
    selectedDecisionModelId: settings.adaptiveThinking.selectedDecisionModelId,
    ...(decisionModel ? { decisionModel: nonSecretDecisionModel(decisionModel) } : {}),
    ...(decisionModel?.provider === "llm" ? { llmDecisionModel: resolveDecisionLlmIdentity(settings, decisionModel.llmModelKey) } : {}),
    maxThinkingLevel: settings.adaptiveThinking.maxThinkingLevel,
    fallbackThinkingLevel: settings.adaptiveThinking.fallbackThinkingLevel,
    confidenceThreshold: settings.adaptiveThinking.confidenceThreshold,
    timeoutMs: settings.adaptiveThinking.timeoutMs
  };
}

function nonSecretDecisionModel(model: DecisionModelSettings): Omit<DecisionModelSettings, "apiKey" | "apiToken"> {
  const { apiKey: _key, apiToken: _token, ...configuration } = { ...model, apiKey: undefined, apiToken: undefined };
  return configuration;
}

function resolveDecisionLlmIdentity(settings: RuntimeSettings, modelKey: string): TurnDecisionPolicy["llmDecisionModel"] {
  try {
    const { model } = resolveModelSelectionForKey(settings, modelKey, "text");
    const endpoint = new URL(model.baseUrl);
    endpoint.username = "";
    endpoint.password = "";
    endpoint.search = "";
    endpoint.hash = "";
    return { id: model.id, provider: model.provider, api: model.api, baseUrl: endpoint.toString(),
      endpointFingerprint: createHash("sha256").update(model.baseUrl).digest("hex") };
  } catch { return undefined; }
}

/** Reuses admission connection identity, obtaining credentials only from the server's current matching destination. */
export function resolveTurnAdaptiveSettings(runtimeSettings: RuntimeSettings, policy: TurnDecisionPolicy): AdaptiveThinkingSettings {
  const settings = runtimeSettings.adaptiveThinking;
  if (!policy.decisionModel) return { ...settings, ...policy, decisionModels: [] };
  const admitted = policy.decisionModel as DecisionModelSettings;
  const current = settings.decisionModels.find((model) => model.id === admitted.id);
  const destination = (model: DecisionModelSettings) => JSON.stringify(Object.fromEntries(
    Object.entries(nonSecretDecisionModel(model)).filter(([key]) => key !== "enabled" && key !== "name").sort(([left], [right]) => left.localeCompare(right))
  ));
  const matching = current && destination(current) === destination(admitted);
  if (admitted.provider === "llm") {
    const identity = resolveDecisionLlmIdentity(runtimeSettings, admitted.llmModelKey);
    const expected = policy.llmDecisionModel;
    const unchanged = matching && identity && expected
      && identity.id === expected.id && identity.provider === expected.provider
      && identity.api === expected.api && identity.baseUrl === expected.baseUrl
      && identity.endpointFingerprint === expected.endpointFingerprint;
    return { ...settings, ...policy, decisionModels: [{ ...admitted, llmModelKey: unchanged ? admitted.llmModelKey : "" }] };
  }
  const model = {
    ...admitted,
    ...(admitted.provider === "cloudflare"
      ? { apiToken: matching ? (current as Extract<DecisionModelSettings, { provider: "cloudflare" }>).apiToken : "" }
      : { apiKey: matching ? (current as Extract<DecisionModelSettings, { provider: "jev" | "siliconflow" | "custom-jev" }>).apiKey : "" })
  } as DecisionModelSettings;
  return { ...settings, ...policy, decisionModels: [model] };
}

export interface TurnDecisionRecord {
  state: "pending" | "dispatched" | "resolved";
  policy: TurnDecisionPolicy;
  resolution?: AdaptiveResolution;
}

// Rows written before the heartbeat column existed (or by external writers)
// have no heartbeat; they keep the legacy started_at + 10-minute rule.
function resolveTurnLiveness(record: { startedAt: string; lastHeartbeat?: string | null }): {
  aliveAtMs: number;
  timeoutMs: number;
} {
  const heartbeatMs = Date.parse(record.lastHeartbeat ?? "");
  if (Number.isFinite(heartbeatMs)) {
    return { aliveAtMs: heartbeatMs, timeoutMs: DEFAULT_TURN_HEARTBEAT_TIMEOUT_MS };
  }
  return { aliveAtMs: Date.parse(record.startedAt), timeoutMs: DEFAULT_TURN_LOCK_TIMEOUT_MS };
}

function ensureRunsHeartbeatColumn(db: DatabaseSync): void {
  try {
    db.exec("ALTER TABLE runs ADD COLUMN last_heartbeat TEXT");
  } catch {
    // Column already exists.
  }
}

export interface TurnCleanupStore {
  listRunningTurns(): RunningTurnRecord[];
  markTurnFailed(id: string, error: string, finishedAt: string): void;
}

export class SqliteTurnCleanupStore implements TurnCleanupStore {
  private readonly db: DatabaseSync;

  constructor(dbPath = storagePaths.settingsDbFile) {
    ensureSqliteParentDir(dbPath);
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        workspace_id TEXT REFERENCES workspaces(id),
        actor_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
      CREATE INDEX IF NOT EXISTS idx_runs_session ON runs(session_id);
    `);
    ensureRunsHeartbeatColumn(this.db);
  }

  listRunningTurns(): RunningTurnRecord[] {
    const rows = this.db.prepare("SELECT id, status, started_at, last_heartbeat FROM runs WHERE status = 'running'").all() as any[];
    return rows.map(r => ({
      id: r.id,
      status: r.status,
      startedAt: r.started_at,
      lastHeartbeat: r.last_heartbeat ?? null
    }));
  }

  markTurnFailed(id: string, error: string, finishedAt: string): void {
    this.db.prepare("UPDATE runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(error, finishedAt, id);
  }

  close(): void {
    this.db.close();
  }
}

export class TurnOrchestrator {
  private readonly approvalBroker?: ApprovalBroker;
  private db: DatabaseSync | null = null;

  constructor(approvalBroker?: ApprovalBroker, private readonly dbPath = storagePaths.settingsDbFile) {
    this.approvalBroker = approvalBroker;
  }

  // One connection per orchestrator, schema ensured once at open, instead of
  // an open/DDL/close cycle on every turn operation in the hot path.
  private getDb(): DatabaseSync {
    if (this.db) return this.db;
    ensureSqliteParentDir(this.dbPath);
    const db = new DatabaseSync(this.dbPath);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    db.exec(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        root_path TEXT,
        enabled_skill_paths TEXT NOT NULL DEFAULT '[]',
        enabled_tool_ids TEXT NOT NULL DEFAULT '[]',
        sandbox_profile_id TEXT,
        approval_profile_id TEXT,
        memory_scope TEXT NOT NULL DEFAULT 'workspace',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        workspace_id TEXT REFERENCES workspaces(id),
        actor_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
      CREATE INDEX IF NOT EXISTS idx_runs_session ON runs(session_id);
      CREATE TABLE IF NOT EXISTS turn_decisions (
        run_id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        policy_json TEXT NOT NULL,
        resolution_json TEXT
      );
    `);
    ensureRunsHeartbeatColumn(db);
    try {
      db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_runs_active_session ON runs(session_id) WHERE status = 'running'");
    } catch {
      // Existing databases with legacy duplicate 'running' rows still rely on the
      // transactional check in prepareTurn until those rows settle.
    }
    this.db = db;
    return db;
  }

  getRunStatus(runId: string): string | undefined {
    return (this.getDb().prepare("SELECT status FROM runs WHERE id = ?").get(runId) as { status: string } | undefined)?.status;
  }

  listActiveRunRows(): Array<{
    id: string;
    session_id: string;
    channel_id: string;
    status: string;
    started_at: string;
    error: string | null;
  }> {
    return this.getDb()
      .prepare(
        "SELECT id, session_id, channel_id, status, started_at, error FROM runs WHERE status IN ('running','waiting_for_approval','recovery_review')"
      )
      .all() as Array<{
        id: string;
        session_id: string;
        channel_id: string;
        status: string;
        started_at: string;
        error: string | null;
      }>;
  }

  /**
   * Reconciles `waiting_for_approval` runs that no longer have a live pending
   * approval in either ApprovalBroker or HostBashStore. Without this, expired
   * or crash-orphaned waiting rows stay parked forever and drive reconnect
   * polling storms on desktop clients.
   */
  cleanupOrphanedWaitingApprovals(options: {
    activeApprovalSessionIds: ReadonlySet<string>;
    now?: Date;
    graceMs?: number;
    preserveRunIds?: ReadonlySet<string>;
  }): number {
    const now = options.now ?? new Date();
    const graceMs = Math.max(0, options.graceMs ?? 30_000);
    const cutoff = now.getTime() - graceMs;
    const db = this.getDb();
    const rows = db
      .prepare("SELECT id, session_id, started_at, last_heartbeat FROM runs WHERE status = 'waiting_for_approval'")
      .all() as Array<{ id: string; session_id: string; started_at: string; last_heartbeat: string | null }>;
    if (rows.length === 0) return 0;

    const update = db.prepare(
      "UPDATE runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ? AND status = 'waiting_for_approval'"
    );
    const finishedAt = now.toISOString();
    let cleaned = 0;

    for (const row of rows) {
      if (options.preserveRunIds?.has(row.id)) continue;
      if (options.activeApprovalSessionIds.has(row.session_id)) continue;
      if (graceMs > 0) {
        const aliveAtMs = Date.parse(row.last_heartbeat ?? row.started_at);
        if (Number.isFinite(aliveAtMs) && aliveAtMs > cutoff) continue;
      }
      const res = update.run(
        "Approval request expired or no longer pending.",
        finishedAt,
        row.id
      );
      if (Number(res.changes ?? 0) > 0) cleaned += 1;
    }

    return cleaned;
  }

  getWaitingApprovalRun(sessionId: string): { id: string; started_at: string } | undefined {
    return this.getDb().prepare("SELECT id, started_at FROM runs WHERE session_id = ? AND status = 'waiting_for_approval' ORDER BY started_at DESC LIMIT 1")
      .get(sessionId) as { id: string; started_at: string } | undefined;
  }

  getTurnDecision(runId: string): TurnDecisionRecord | undefined {
    const row = this.getDb().prepare("SELECT state, policy_json, resolution_json FROM turn_decisions WHERE run_id = ?")
      .get(runId) as { state: TurnDecisionRecord["state"]; policy_json: string; resolution_json: string | null } | undefined;
    if (!row) return undefined;
    return {
      state: row.state,
      policy: JSON.parse(row.policy_json) as TurnDecisionPolicy,
      ...(row.resolution_json ? { resolution: JSON.parse(row.resolution_json) as AdaptiveResolution } : {})
    };
  }

  beginTurnDecision(runId: string, policy: TurnDecisionPolicy): TurnDecisionRecord {
    this.getDb().prepare("INSERT OR IGNORE INTO turn_decisions (run_id, state, policy_json) VALUES (?, 'pending', ?)")
      .run(runId, JSON.stringify(policy));
    return this.getTurnDecision(runId)!;
  }

  markTurnDecisionDispatched(runId: string): void {
    this.getDb().prepare("UPDATE turn_decisions SET state = 'dispatched' WHERE run_id = ? AND state = 'pending'")
      .run(runId);
  }

  commitTurnDecision(runId: string, resolution: AdaptiveResolution): void {
    this.getDb().prepare("UPDATE turn_decisions SET state = 'resolved', resolution_json = ? WHERE run_id = ? AND state != 'resolved'")
      .run(JSON.stringify(resolution), runId);
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }

  prepareTurn(input: {
    chatId: string;
    sessionId: string;
    message: ChannelInboundMessage & { runId?: string };
    now?: number;
  }): TurnMetadata {
    const workspaceId = resolveWorkspaceId(input.message.workspaceId);
    input.message.workspaceId = workspaceId;

    const runId = input.message.runId ?? `${input.chatId}-${input.sessionId}-${input.message.messageId}`;
    input.message.runId = runId;
    const startedAt = input.now ?? Date.now();

    const db = this.getDb();

    // Check session locking atomically inside an IMMEDIATE transaction so
    // concurrent callers on the same session cannot both pass the SELECT check.
    // A turn holds the lock while its heartbeat is fresh; a stale heartbeat
    // means the owning process died and the lock is auto-released regardless
    // of how recently the turn started.
    db.exec("BEGIN IMMEDIATE");
    try {
      const activeRows = db.prepare(
        "SELECT id, started_at, last_heartbeat FROM runs WHERE session_id = ? AND status = 'running'"
      ).all(input.sessionId) as Array<{ id: string; started_at: string; last_heartbeat: string | null }>;
      for (const active of activeRows) {
        const liveness = resolveTurnLiveness({ startedAt: active.started_at, lastHeartbeat: active.last_heartbeat });
        if (Number.isFinite(liveness.aliveAtMs) && liveness.aliveAtMs > startedAt - liveness.timeoutMs) {
          throw new Error(ACTIVE_TURN_CONFLICT_ERROR_MESSAGE);
        }
        // Expire and auto-release the dead lock
        db.prepare("UPDATE runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(
          `Turn lock heartbeat expired (no heartbeat for ${liveness.timeoutMs}ms) and was auto-released.`,
          new Date(startedAt).toISOString(),
          active.id
        );
      }

      // Approval continuation intentionally reuses its original run id. Move
      // the suspended row back under the normal heartbeat/commit lifecycle.
      const resumed = db.prepare(`
        UPDATE runs
        SET status = 'running', last_heartbeat = ?, finished_at = NULL, error = NULL
        WHERE id = ? AND session_id = ? AND status = 'waiting_for_approval'
      `).run(new Date(startedAt).toISOString(), runId, input.sessionId);
      if (Number(resumed.changes ?? 0) > 0) {
        db.exec("COMMIT");
        return {
          runId,
          sessionId: input.sessionId,
          workspaceId,
          startedAt
        };
      }

      // Security/Auth Boundary: Channel runtimes are responsible for authenticating and
      // authorizing external users/actors before invoking the shared turn orchestrator pipeline.
      // The TurnOrchestrator trusts the incoming message and persists the normalized userId
      // as actor_id purely for audit, session records, and workspace mapping.
      db.prepare(`
        INSERT OR IGNORE INTO runs (id, session_id, workspace_id, actor_id, channel_id, status, started_at, last_heartbeat)
        VALUES (?, ?, ?, ?, ?, 'running', ?, ?)
      `).run(
        runId,
        input.sessionId,
        workspaceId,
        input.message.userId ?? "agent-1",
        input.message.chatType ?? "web",
        new Date(startedAt).toISOString(),
        new Date(startedAt).toISOString()
      );
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* Already rolled back. */ }
      throw error;
    }

    return {
      runId,
      sessionId: input.sessionId,
      workspaceId,
      startedAt
    };
  }

  heartbeatTurn(runId: string): boolean {
    const result = this.getDb().prepare("UPDATE runs SET last_heartbeat = ? WHERE id = ? AND status = 'running'").run(
      new Date().toISOString(),
      runId
    );
    return Number(result.changes ?? 0) > 0;
  }

  /**
   * Keep the turn lock alive while the run executes. Returns a stop function;
   * callers must invoke it in a finally block once the run settles.
   */
  startTurnHeartbeat(runId: string, intervalMs = DEFAULT_TURN_HEARTBEAT_INTERVAL_MS): () => void {
    const timer = setInterval(() => {
      try {
        // A false result means the run is no longer 'running' (committed,
        // aborted, or expired by another process); stop heartbeating.
        if (!this.heartbeatTurn(runId)) clearInterval(timer);
      } catch (error) {
        momLog("runner", "turn_heartbeat_failed", {
          runId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }, intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  updateRunStatus(runId: string, status: string, error?: string): void {
    this.getDb().prepare("UPDATE runs SET status = ?, error = ?, finished_at = ? WHERE id = ?").run(
      status,
      error ?? null,
      new Date().toISOString(),
      runId
    );
  }

  failRunIfRunning(runId: string, error: string): boolean {
    const result = this.getDb().prepare("UPDATE runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ? AND status = 'running'").run(
      error,
      new Date().toISOString(),
      runId
    );
    return Number(result.changes ?? 0) > 0;
  }

  /**
   * Park a run that cannot continue automatically until a person reviews the
   * unknown external operation. This is deliberately not a terminal failure:
   * the run stays visible as awaiting review and is only cleared by an explicit
   * Stop or by superseding work.
   */
  markRunForRecoveryReview(runId: string, error: string): boolean {
    const result = this.getDb().prepare("UPDATE runs SET status = 'recovery_review', error = ? WHERE id = ? AND status = 'running'").run(
      error,
      runId
    );
    return Number(result.changes ?? 0) > 0;
  }

  abortRunningTurnsForSession(sessionId: string, error = "Stopped by user."): number {
    const result = this.getDb().prepare("UPDATE runs SET status = 'aborted', error = ?, finished_at = ? WHERE session_id = ? AND status IN ('running','recovery_review')").run(
      error,
      new Date().toISOString(),
      sessionId
    );
    const count = Number(result.changes ?? 0);
    if (count > 0) {
      this.approvalBroker?.revokeSessionGrants(sessionId);
    }
    return count;
  }

  cleanupStaleRunningTurns(
    store: TurnCleanupStore,
    options: { now?: Date; timeoutMs?: number; forceAll?: boolean; preserveRunIds?: ReadonlySet<string> } = {}
  ): number {
    const now = options.now ?? new Date();
    let cleaned = 0;

    for (const turn of store.listRunningTurns()) {
      if (turn.status !== "running" || options.preserveRunIds?.has(turn.id)) continue;
      const liveness = resolveTurnLiveness(turn);
      const timeoutMs = options.timeoutMs ?? liveness.timeoutMs;
      if (!options.forceAll) {
        const cutoff = now.getTime() - timeoutMs;
        if (!Number.isFinite(liveness.aliveAtMs) || liveness.aliveAtMs > cutoff) continue;
      }

      const reason = options.forceAll
        ? "Turn was marked failed because the application process restarted."
        : `Turn lock heartbeat expired (${timeoutMs}ms) and was marked failed during startup cleanup.`;

      store.markTurnFailed(
        turn.id,
        reason,
        now.toISOString()
      );
      cleaned += 1;
    }

    return cleaned;
  }

  async prepareTurnMemory(
    scope: MemoryScope,
    queryText: string,
    memoryGateway: MemoryGateway,
    options?: { sessionId?: string; embeddingTimeoutMs?: number }
  ): Promise<any> {
    await memoryGateway.syncExternalMemories();
    const snapshot = await memoryGateway.createPromptSnapshot(
      scope,
      queryText,
      12,
      options?.embeddingTimeoutMs
    );
    if (options?.sessionId && scope.botId) {
      snapshot.profile = await memoryGateway.createProfileTurnSnapshot(options.sessionId, {
        ...scope,
        ownerId: scope.ownerId ?? "owner",
        botId: scope.botId,
        includeOwner: scope.shareOwner !== false,
        includeAgentSelf: true
      });
    }
    return snapshot;
  }

  async compactSessionContext(input: {
    channel: string;
    chatId: string;
    sessionId: string;
    currentMessages: AgentMessage[];
    store: MomRuntimeStore;
    settings: RuntimeSettings;
    options?: {
      reason?: "threshold" | "manual";
      customInstructions?: string;
      notify?: (text: string) => Promise<void>;
      signal?: AbortSignal;
      onUsage?: (receipt: CompactionUsageReceipt) => void;
    };
  }): Promise<{
    changed: boolean;
    summary: string;
    beforeTokens: number;
    afterTokens: number;
    summarizedMessages: number;
    keptMessages: number;
    messages: AgentMessage[];
  }> {
    // The trigger decision is based on the primary text model's context window
    // (that's the model the conversation actually runs on), while the summary
    // itself can use a dedicated, cheaper compaction model when configured.
    const textSelection = resolveModelSelection(input.settings, "text");
    const selection = resolveCompactionSelection(input.settings);
    const apiKey = await resolveApiKeyForModel(selection.model, input.settings);
    if (!apiKey) {
      throw new Error(`Missing API key for compaction model provider '${selection.model.provider}'.`);
    }

    const contextWindow = textSelection.model.contextWindow || input.settings.compaction.defaultContextWindow;
    if (
      input.options?.reason !== "manual" &&
      !shouldCompactContext(input.currentMessages, contextWindow, input.settings.compaction)
    ) {
      return {
        changed: false,
        summary: "",
        beforeTokens: 0,
        afterTokens: 0,
        summarizedMessages: 0,
        keptMessages: input.currentMessages.length,
        messages: input.currentMessages
      };
    }

    const result = await compactContextMessages({
      messages: input.currentMessages,
      model: selection.model,
      apiKey,
      settings: input.settings.compaction,
      reason: input.options?.reason ?? "manual",
      customInstructions: input.options?.customInstructions,
      signal: input.options?.signal,
      onUsage: input.options?.onUsage
    });
    if (!result.changed) {
      return {
        changed: false,
        summary: "",
        beforeTokens: result.beforeTokens,
        afterTokens: result.afterTokens,
        summarizedMessages: 0,
        keptMessages: result.keptMessages,
        messages: input.currentMessages
      };
    }

    input.store.appendCompaction(
      input.chatId,
      result.summary,
      result.messages.slice(1),
      result.beforeTokens,
      result.afterTokens,
      result.summarizedMessages,
      result.reason,
      input.sessionId
    );
    momLog("runner", "context_compacted", {
      chatId: input.chatId,
      sessionId: input.sessionId,
      reason: result.reason,
      beforeTokens: result.beforeTokens,
      afterTokens: result.afterTokens,
      summarizedMessages: result.summarizedMessages,
      keptMessages: result.keptMessages
    });
    if (input.options?.notify) {
      await input.options.notify(
        [
          `Context compacted (${result.reason}).`,
          `before≈${result.beforeTokens} tokens`,
          `after≈${result.afterTokens} tokens`,
          `summarized_messages=${result.summarizedMessages}`,
          `kept_messages=${result.keptMessages}`
        ].join("\n")
      );
    }

    return {
      changed: true,
      summary: result.summary,
      beforeTokens: result.beforeTokens,
      afterTokens: result.afterTokens,
      summarizedMessages: result.summarizedMessages,
      keptMessages: result.keptMessages,
      messages: result.messages
    };
  }

  commitTurn(chatId: string, runSummary: RunSummary, store: MomRuntimeStore): void {
    const runStatus = runSummary.stopReason === "stop"
      ? "completed"
      : ((runSummary.stopReason as string) === "aborted"
        ? "aborted"
        : (runSummary.stopReason === "waiting_for_approval" ? "waiting_for_approval" : "failed"));
    try {
      store.appendRunSummary(chatId, runSummary as unknown as Record<string, unknown>);
    } finally {
      this.updateRunStatus(runSummary.runId, runStatus, runSummary.errorMessage);
      this.approvalBroker?.revokeTurnGrants(runSummary.runId);
    }
  }
}

export function isActiveTurnConflictError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes(ACTIVE_TURN_CONFLICT_ERROR_MESSAGE);
}

let turnOrchestrator: TurnOrchestrator | null = null;

export function getTurnOrchestrator(): TurnOrchestrator {
  turnOrchestrator ??= new TurnOrchestrator(getApprovalBroker());
  return turnOrchestrator;
}
