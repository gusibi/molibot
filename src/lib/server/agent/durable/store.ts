import { EventEmitter } from "node:events";
import { copyFileSync, existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { ensureSqliteParentDir, storagePaths } from "$lib/server/infra/db/storage.js";
import { ensureKanbanSchema, KanbanStore, releaseProjectSlotInTransaction } from "./kanbanStore.js";
import { ensureFollowUpSchema, FollowUpStore } from "./followUpStore.js";
import {
  DURABLE_ENGINE_VERSION,
  DURABLE_EXECUTION_STATUSES,
  EXECUTION_STEP_STATUSES,
  SIDE_EFFECT_CLASSES,
  type AcceptanceCriterion,
  type AcceptanceCriterionInput,
  type AttemptProgress,
  type AttemptStatus,
  type ClaimAttemptInput,
  type ClaimedAttempt,
  type CreateDurableExecutionInput,
  type CreatePlanInput,
  type DecisionRequest,
  type DurableExecution,
  type DurableExecutionDetail,
  type DurableExecutionDiagnostics,
  type DurableApprovalRequest,
  type DurableApprovalStatus,
  type DurableExecutionListFilter,
  type DurableExecutionStatus,
  type DurablePrefixEntry,
  type DurableWakeup,
  type EvidenceRef,
  type ExecutionAttempt,
  type ExecutionStep,
  type ExecutionStepInput,
  type ExecutionStepStatus,
  type FinishAttemptInput,
  type PlanCriterionInput,
  type PlanMeta,
  type PlanListFilter,
  type PlanTask,
  type PlanTaskInput,
  type PlanVersion,
  type RecordAcceptanceResultInput,
  type ReplacePlanContentInput,
  type RevisePlanInput,
  type SideEffectClass,
  type SideEffectInput,
  type SideEffectRecord,
  type StepVerificationRule,
  type WakeupReason,
  DurableExecutionBudgetError,
  DurableExecutionConflictError,
  DurableExecutionEngineVersionError,
  DurableExecutionLeaseError,
  DurableExecutionNotFoundError,
  DurableExecutionStoreFailedError,
  DurableExecutionTransitionError
} from "./types.js";
import {
  attemptProgress,
  backoffWakeup,
  claimDueWakeups,
  claimRuntimeInstance,
  discardPendingWakeupsInTransaction,
  duePendingWakeups,
  enqueueWakeupInTransaction,
  ensureWakeupSchema,
  latestAttemptProgress,
  listWakeups,
  pendingWakeupsForExecution,
  pruneWakeups,
  recordAttemptProgress,
  recoverStaleClaims,
  refreshRuntimeInstance,
  releaseRuntimeInstance,
  settleWakeup
} from "./wakeupStore.js";

export {
  DurableExecutionBudgetError,
  DurableExecutionConflictError,
  DurableExecutionEngineVersionError,
  DurableExecutionLeaseError,
  DurableExecutionNotFoundError,
  DurableExecutionStoreFailedError,
  DurableExecutionTransitionError
} from "./types.js";

const TERMINAL_STATUSES = new Set<DurableExecutionStatus>(["partial", "completed", "failed", "cancelled"]);
const ACTIVE_LEASE_STATUSES = new Set<DurableExecutionStatus>(["running", "verifying"]);
const DEFAULT_SIDE_EFFECT_CLASS: SideEffectClass = "non_idempotent";
// A work item is verified by run detail unless its author binds a stronger
// checker; there is no unverified work item in a plan.
const DEFAULT_STEP_VERIFICATION: StepVerificationRule = { checkerKey: "run_detail_present", onFailure: "block", version: 1 };

function normalizeVerification(rule: StepVerificationRule | undefined, fallback?: StepVerificationRule): StepVerificationRule | undefined {
  const source = rule ?? fallback;
  if (!source) return undefined;
  const checkerKey = text(source.checkerKey);
  if (!checkerKey) throw new Error("Step verification rule needs a checkerKey.");
  const onFailure = source.onFailure === "retry" ? "retry" : "block";
  const maxAttempts = positiveInt(source.maxAttempts);
  return {
    checkerKey,
    ...(source.params && typeof source.params === "object" ? { params: source.params } : {}),
    onFailure,
    ...(onFailure === "retry" ? { maxAttempts: maxAttempts ?? 2 } : {}),
    version: positiveInt(source.version) ?? 1
  };
}

type DurableControlAction =
  | { actionId: string; executionId: string; action: "pause"; expectedVersion: number; reason?: string; now?: Date }
  | { actionId: string; executionId: string; action: "resume"; expectedVersion: number; now?: Date }
  | { actionId: string; executionId: string; action: "cancel"; expectedVersion: number; reason?: string; now?: Date }
  | { actionId: string; executionId: string; action: "answer_decision"; decisionId: string; answer: string; answeredBy: string; expectedVersion: number; now?: Date }
  | { actionId: string; executionId: string; action: "resolve_approval"; approvalId: string; status: "approved" | "rejected" | "expired"; selectedScope?: string; expectedVersion: number; now?: Date };

const ALLOWED_TRANSITIONS: Record<DurableExecutionStatus, readonly DurableExecutionStatus[]> = {
  planned: ["queued", "running", "paused", "partial", "failed", "cancelled"],
  queued: ["queued", "running", "waiting_for_user", "paused", "recovery_required", "partial", "cancelled", "failed"],
  running: ["queued", "verifying", "waiting_for_user", "waiting_for_approval", "paused", "recovery_required", "partial", "failed", "cancelled"],
  verifying: ["running", "waiting_for_user", "waiting_for_approval", "paused", "recovery_required", "partial", "completed", "failed", "cancelled"],
  waiting_for_user: ["queued", "running", "paused", "cancelled", "failed"],
  waiting_for_approval: ["queued", "running", "paused", "cancelled", "failed"],
  paused: ["planned", "queued", "running", "cancelled", "failed"],
  recovery_required: ["queued", "running", "verifying", "waiting_for_user", "paused", "partial", "failed", "cancelled"],
  partial: [],
  completed: [],
  failed: ["queued"],
  cancelled: []
};

interface ExecutionRow {
  id: string;
  short_handle: string;
  handle_sequence: number;
  owner_id: string;
  bot_id: string;
  source_channel: string;
  source_chat_id: string | null;
  source_ui_session_id: string | null;
  source_project_id: string | null;
  goal: string;
  constraints_json: string;
  status: DurableExecutionStatus;
  version: number;
  current_plan_version: number;
  engine_version: number;
  lease_owner_id: string | null;
  lease_expires_at: string | null;
  budget_token_limit: number | null;
  budget_attempt_limit: number | null;
  budget_lifetime_days: number | null;
  tokens_used: number;
  attempts_used: number;
  created_at: string;
  started_at: string | null;
  updated_at: string;
  terminal_at: string | null;
  waiting_kind: "user" | "approval" | "recovery" | null;
  waiting_reason: string | null;
  next_run_at: string | null;
  last_error: string | null;
  activation_path: CreateDurableExecutionInput["activationPath"];
  activation_reason: string | null;
}

interface PlanRow {
  execution_id: string;
  plan_version: number;
  revision_reason: string;
  author: "model" | "user";
  created_at: string;
}

interface StepRow {
  id: string;
  execution_id: string;
  plan_version: number;
  step_index: number;
  title: string;
  description: string;
  status: ExecutionStep["status"];
  side_effect_class: SideEffectClass;
  idempotency_key: string | null;
  input_summary: string | null;
  output_summary: string | null;
  output_ref: string | null;
  evidence_summary: string | null;
  attempt_count: number;
  started_at: string | null;
  completed_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

interface StepRuleRow {
  execution_id: string;
  plan_version: number;
  step_id: string;
  checker_key: string;
  params_json: string | null;
  on_failure: "retry" | "block";
  max_attempts: number | null;
  rule_version: number;
  created_at: string;
}

interface CriterionRow {
  id: string;
  execution_id: string;
  plan_version: number;
  description: string;
  required: number;
  checker_type: "deterministic" | "subjective";
  checker_key: string | null;
  author: "model" | "user";
  result: AcceptanceCriterion["result"];
  evidence_ref_id: string | null;
  user_edited: number;
  created_at: string;
  updated_at: string;
}

interface SideEffectRow {
  id: string;
  execution_id: string;
  step_id: string;
  attempt_id: string | null;
  phase: SideEffectRecord["phase"];
  side_effect_class: SideEffectClass;
  idempotency_key: string;
  target_summary: string;
  content_summary: string;
  external_id: string | null;
  payload_json: string | null;
  created_at: string;
}

interface EvidenceRow {
  id: string;
  execution_id: string;
  step_id: string | null;
  attempt_id: string | null;
  reference_type: string;
  reference_id: string;
  summary: string;
  status: EvidenceRef["status"];
  unavailable_reason: string | null;
  created_at: string;
}

interface DecisionRow {
  id: string;
  execution_id: string;
  plan_version: number;
  question: string;
  options_json: string;
  status: DecisionRequest["status"];
  answer: string | null;
  answered_by: string | null;
  created_at: string;
  answered_at: string | null;
}

interface ApprovalRow {
  id: string;
  execution_id: string;
  attempt_id: string | null;
  request_id: string;
  backend: "approval_broker" | "host_bash";
  action_key: string;
  tool_id: string;
  title: string;
  summary: string;
  options_json: string;
  status: DurableApprovalStatus;
  repeat_count: number;
  requested_at: string;
  resolved_at: string | null;
  selected_scope: string | null;
}

interface AttemptRow {
  id: string;
  execution_id: string;
  owner_id: string;
  run_id: string;
  context_session_id: string;
  plan_version: number;
  status: AttemptStatus;
  started_at: string;
  finished_at: string | null;
  end_reason: string | null;
  tokens_used: number;
}

interface TaskRow {
  id: string;
  execution_id: string;
  plan_version: number;
  task_index: number;
  title: string;
  description: string;
  created_at: string;
  updated_at: string;
}

interface TaskStepRow {
  execution_id: string;
  plan_version: number;
  task_id: string;
  step_id: string;
  position: number;
}

interface PlanMetaRow {
  execution_id: string;
  title: string;
  summary: string;
  updated_at: string;
}

interface TombstoneRow {
  execution_id: string;
  owner_id: string;
  title: string;
  deleted_at: string;
}

function id(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() || fallback : fallback;
}

function boundedJson(value: unknown, limit = 1200): string {
  if (typeof value === "string") return value.slice(0, limit);
  try {
    return JSON.stringify(value).slice(0, limit);
  } catch {
    return String(value).slice(0, limit);
  }
}

function positiveInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : undefined;
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function nowIso(value?: Date): string {
  return (value ?? new Date()).toISOString();
}

function rowToExecution(row: ExecutionRow): DurableExecution {
  return {
    id: row.id,
    shortHandle: row.short_handle,
    ownerId: row.owner_id,
    botId: row.bot_id,
    sourceChannel: row.source_channel,
    ...(row.source_chat_id ? { sourceChatId: row.source_chat_id } : {}),
    ...(row.source_ui_session_id ? { sourceUiSessionId: row.source_ui_session_id } : {}),
    ...(row.source_project_id ? { sourceProjectId: row.source_project_id } : {}),
    goal: row.goal,
    constraints: parseJson<string[]>(row.constraints_json, []),
    status: row.status,
    version: Number(row.version),
    currentPlanVersion: Number(row.current_plan_version),
    engineVersion: Number(row.engine_version ?? DURABLE_ENGINE_VERSION),
    ...(row.lease_owner_id ? { leaseOwnerId: row.lease_owner_id } : {}),
    ...(row.lease_expires_at ? { leaseExpiresAt: row.lease_expires_at } : {}),
    ...(row.budget_token_limit ? { budgetTokenLimit: Number(row.budget_token_limit) } : {}),
    ...(row.budget_attempt_limit ? { budgetAttemptLimit: Number(row.budget_attempt_limit) } : {}),
    ...(row.budget_lifetime_days ? { budgetLifetimeDays: Number(row.budget_lifetime_days) } : {}),
    tokensUsed: Number(row.tokens_used),
    attemptsUsed: Number(row.attempts_used),
    createdAt: row.created_at,
    ...(row.started_at ? { startedAt: row.started_at } : {}),
    updatedAt: row.updated_at,
    ...(row.terminal_at ? { terminalAt: row.terminal_at } : {}),
    ...(row.waiting_kind ? { waitingKind: row.waiting_kind } : {}),
    ...(row.waiting_reason ? { waitingReason: row.waiting_reason } : {}),
    ...(row.next_run_at ? { nextRunAt: row.next_run_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
    activationPath: row.activation_path,
    ...(row.activation_reason ? { activationReason: row.activation_reason } : {})
  };
}

function rowToPlan(row: PlanRow): PlanVersion {
  return {
    executionId: row.execution_id,
    version: Number(row.plan_version),
    reason: row.revision_reason,
    author: row.author,
    createdAt: row.created_at
  };
}

function rowToStep(row: StepRow): ExecutionStep {
  return {
    id: row.id,
    executionId: row.execution_id,
    planVersion: Number(row.plan_version),
    index: Number(row.step_index),
    title: row.title,
    description: row.description,
    status: row.status,
    sideEffectClass: row.side_effect_class,
    ...(row.idempotency_key ? { idempotencyKey: row.idempotency_key } : {}),
    ...(row.input_summary ? { inputSummary: row.input_summary } : {}),
    ...(row.output_summary ? { outputSummary: row.output_summary } : {}),
    ...(row.output_ref ? { outputRef: row.output_ref } : {}),
    ...(row.evidence_summary ? { evidenceSummary: row.evidence_summary } : {}),
    attemptCount: Number(row.attempt_count),
    ...(row.started_at ? { startedAt: row.started_at } : {}),
    ...(row.completed_at ? { completedAt: row.completed_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function rowToStepRule(row: StepRuleRow): StepVerificationRule {
  return {
    checkerKey: row.checker_key,
    ...(row.params_json ? { params: parseJson<Record<string, unknown>>(row.params_json, {}) } : {}),
    onFailure: row.on_failure,
    ...(row.max_attempts != null ? { maxAttempts: Number(row.max_attempts) } : {}),
    version: Number(row.rule_version)
  };
}

function rowToCriterion(row: CriterionRow): AcceptanceCriterion {
  return {
    id: row.id,
    executionId: row.execution_id,
    planVersion: Number(row.plan_version),
    description: row.description,
    required: row.required === 1,
    checkerType: row.checker_type,
    ...(row.checker_key ? { checkerKey: row.checker_key } : {}),
    author: row.author,
    result: row.result,
    ...(row.evidence_ref_id ? { evidenceRefId: row.evidence_ref_id } : {}),
    userEdited: row.user_edited === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function rowToSideEffect(row: SideEffectRow): SideEffectRecord {
  return {
    id: row.id,
    executionId: row.execution_id,
    stepId: row.step_id,
    ...(row.attempt_id ? { attemptId: row.attempt_id } : {}),
    phase: row.phase,
    sideEffectClass: row.side_effect_class,
    idempotencyKey: row.idempotency_key,
    targetSummary: row.target_summary,
    contentSummary: row.content_summary,
    ...(row.external_id ? { externalId: row.external_id } : {}),
    ...(row.payload_json ? { payload: parseJson(row.payload_json, undefined) } : {}),
    createdAt: row.created_at
  };
}

function rowToEvidence(row: EvidenceRow): EvidenceRef {
  return {
    id: row.id,
    executionId: row.execution_id,
    ...(row.step_id ? { stepId: row.step_id } : {}),
    ...(row.attempt_id ? { attemptId: row.attempt_id } : {}),
    referenceType: row.reference_type,
    referenceId: row.reference_id,
    summary: row.summary,
    status: row.status,
    ...(row.unavailable_reason ? { unavailableReason: row.unavailable_reason } : {}),
    createdAt: row.created_at
  };
}

function rowToDecision(row: DecisionRow): DecisionRequest {
  return {
    id: row.id,
    executionId: row.execution_id,
    planVersion: Number(row.plan_version),
    question: row.question,
    options: parseJson<string[]>(row.options_json, []),
    status: row.status,
    ...(row.answer ? { answer: row.answer } : {}),
    ...(row.answered_by ? { answeredBy: row.answered_by } : {}),
    createdAt: row.created_at,
    ...(row.answered_at ? { answeredAt: row.answered_at } : {})
  };
}

function rowToApproval(row: ApprovalRow): DurableApprovalRequest {
  return {
    id: row.id,
    executionId: row.execution_id,
    ...(row.attempt_id ? { attemptId: row.attempt_id } : {}),
    requestId: row.request_id,
    backend: row.backend,
    actionKey: row.action_key,
    toolId: row.tool_id,
    title: row.title,
    summary: row.summary,
    options: parseJson<string[]>(row.options_json, []),
    status: row.status,
    repeatCount: Number(row.repeat_count),
    requestedAt: row.requested_at,
    ...(row.resolved_at ? { resolvedAt: row.resolved_at } : {}),
    ...(row.selected_scope ? { selectedScope: row.selected_scope } : {})
  };
}

function rowToAttempt(row: AttemptRow): ExecutionAttempt {
  return {
    id: row.id,
    executionId: row.execution_id,
    ownerId: row.owner_id,
    runId: row.run_id,
    contextSessionId: row.context_session_id,
    planVersion: Number(row.plan_version),
    status: row.status,
    startedAt: row.started_at,
    ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
    ...(row.end_reason ? { endReason: row.end_reason } : {}),
    tokensUsed: Number(row.tokens_used)
  };
}

function rowToTask(row: TaskRow, steps: ExecutionStep[]): PlanTask {
  return {
    id: row.id,
    executionId: row.execution_id,
    planVersion: Number(row.plan_version),
    index: Number(row.task_index),
    title: row.title,
    description: row.description,
    steps
  };
}

function rowToPlanMeta(row: PlanMetaRow): PlanMeta {
  return {
    executionId: row.execution_id,
    title: row.title,
    summary: row.summary,
    updatedAt: row.updated_at
  };
}

interface NormalizedPlanStep {
  id: string;
  title: string;
  description: string;
  sideEffectClass: SideEffectClass;
  idempotencyKey?: string;
  inputSummary?: string;
  verification: StepVerificationRule;
}

interface NormalizedPlanTask {
  id: string;
  title: string;
  description: string;
  steps: NormalizedPlanStep[];
}

function normalizePlanContent(input: { tasks: PlanTaskInput[] }): NormalizedPlanTask[] {
  return input.tasks.map((task) => {
    const title = text(task.title);
    if (!title) throw new Error("Plan task title is required.");
    if (task.steps.length === 0) throw new Error(`Plan task "${title}" needs at least one step.`);
    return {
      id: id("task"),
      title,
      description: text(task.description),
      steps: task.steps.map((step) => {
        const stepTitle = text(step.title);
        if (!stepTitle) throw new Error(`A step in task "${title}" is missing its title.`);
        return {
          id: id("step"),
          title: stepTitle,
          description: text(step.description),
          sideEffectClass: step.sideEffectClass ?? DEFAULT_SIDE_EFFECT_CLASS,
          idempotencyKey: text(step.idempotencyKey) || undefined,
          inputSummary: text(step.inputSummary) || undefined,
          verification: normalizeVerification(step.verification, DEFAULT_STEP_VERIFICATION)!
        };
      })
    };
  });
}

function normalizePlanCriteria(input: PlanCriterionInput[] | undefined): PlanCriterionInput[] {
  const provided = input ?? [];
  if (provided.length === 0) {
    return [{ id: id("criterion"), description: "The plan's requested outcome is verified.", checkerType: "subjective", required: true, author: "model" }];
  }
  return provided.map((criterion) => {
    const description = text(criterion.description);
    if (!description) throw new Error("Plan acceptance criterion is required.");
    return {
      id: id("criterion"),
      description,
      required: criterion.required !== false,
      checkerType: criterion.checkerType ?? (criterion.checkerKey ? "deterministic" : "subjective"),
      checkerKey: text(criterion.checkerKey) || undefined,
      author: criterion.author ?? "model"
    };
  });
}

function normalizeSteps(input: ExecutionStepInput[]): ExecutionStepInput[] {
  return input.map((step) => {
    const title = text(step.title);
    if (!title) throw new Error("Durable Execution step title is required.");
    return {
      title,
      description: text(step.description),
      sideEffectClass: step.sideEffectClass ?? DEFAULT_SIDE_EFFECT_CLASS,
      idempotencyKey: text(step.idempotencyKey) || undefined,
      inputSummary: text(step.inputSummary) || undefined,
      ...(step.verification ? { verification: normalizeVerification(step.verification) } : {})
    };
  });
}

function normalizeCriteria(input: AcceptanceCriterionInput[]): AcceptanceCriterionInput[] {
  return input.map((criterion) => {
    const description = text(criterion.description);
    if (!description) throw new Error("Durable Execution acceptance criterion is required.");
    const checkerType = criterion.checkerType ?? (criterion.checkerKey ? "deterministic" : "subjective");
    return {
      description,
      required: criterion.required !== false,
      checkerType,
      checkerKey: text(criterion.checkerKey) || undefined,
      author: criterion.author ?? "model"
    };
  });
}

const planChanges = new EventEmitter();
planChanges.setMaxListeners(0);

export class DurableExecutionStore {
  private readonly changeKey: string;
  private readonly db: DatabaseSync;
  private fatalErrorValue: Error | null = null;
  private readonly closedDeferred = (() => {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve };
  })();

  constructor(dbFile = storagePaths.durableExecutionDbFile) {
    this.changeKey = dbFile;
    ensureSqliteParentDir(dbFile);
    this.db = new DatabaseSync(dbFile);
    // WAL keeps readers (plan list, diagnostics) from blocking the executor's
    // write transactions. NORMAL trades a crash of the last transaction for far
    // less fsync pressure; a corrupted database is never an accepted outcome of
    // this trade (SQLite's WAL still guarantees consistency).
    this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    this.backupBeforeKanbanUpgrade();
    this.ensureSchema();
    this.ensureColumn("durable_executions", "engine_version", "INTEGER NOT NULL DEFAULT 1");
    this.ensureColumn("durable_plan_deliveries", "round", "INTEGER");
    this.ensureColumn("durable_plan_deliveries", "delivery_meta_json", "TEXT");
    ensureWakeupSchema(this.db);
    ensureKanbanSchema(this.db);
    ensureFollowUpSchema(this.db);
  }

  /**
   * One-time copy of the pre-kanban store, so the additive kanban upgrade has a
   * rollback point. Skipped for a fresh database and when the backup exists.
   */
  private backupBeforeKanbanUpgrade(): void {
    try {
      const hasSchema = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'durable_executions'").get();
      const hasKanban = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'durable_kanban_tasks'").get();
      if (!hasSchema || hasKanban) return;
      const backupFile = `${this.changeKey}.pre-kanban`;
      if (existsSync(backupFile)) return;
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      copyFileSync(this.changeKey, backupFile);
    } catch {
      // A failed backup must not block opening the store; the upgrade itself is
      // purely additive and the original file stays untouched on failure.
    }
  }

  private kanbanValue: KanbanStore | null = null;
  private followUpValue: FollowUpStore | null = null;

  /** Kanban Task storage sharing this aggregate's connection and transactions. */
  get kanban(): KanbanStore {
    if (!this.kanbanValue) this.kanbanValue = new KanbanStore(this.db, () => this.notify());
    return this.kanbanValue;
  }

  /** Follow-up task mode storage sharing this aggregate's connection and transactions. */
  get followUp(): FollowUpStore {
    if (!this.followUpValue) {
      this.followUpValue = new FollowUpStore(this.db, () => this.notify(), (executionId) => this.kanban.getTask(executionId));
    }
    return this.followUpValue;
  }

  /** The store stopped accepting work after an unrecoverable storage error. */
  get fatalError(): Error | null {
    return this.fatalErrorValue;
  }

  get closed(): Promise<void> {
    return this.closedDeferred.promise;
  }

  markFatal(error: unknown): void {
    if (this.fatalErrorValue) return;
    this.fatalErrorValue = error instanceof Error ? error : new Error(String(error));
    this.closedDeferred.resolve();
    this.notify();
  }

  private assertHealthy(): void {
    if (this.fatalErrorValue) throw new DurableExecutionStoreFailedError(this.fatalErrorValue.message);
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (columns.some((item) => item.name === column)) return;
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  subscribe(listener: () => void): () => void {
    planChanges.on(this.changeKey, listener);
    return () => { planChanges.off(this.changeKey, listener); };
  }

  private notify(): void {
    for (const listener of planChanges.listeners(this.changeKey)) {
      try { listener(); } catch (error) { console.error("Plan change listener failed", error); }
    }
  }

  recordAttemptDelivery(input: { executionId: string; sessionId: string; runId: string; text: string; round?: number; meta?: import("./conversation.js").DurableAttemptDeliveryMeta }): void {
    const metaJson = input.meta ? JSON.stringify(input.meta) : null;
    this.db.prepare("INSERT OR IGNORE INTO durable_plan_deliveries (run_id, execution_id, session_id, response_text, round, delivery_meta_json) VALUES (?, ?, ?, ?, ?, ?)").run(input.runId, input.executionId, input.sessionId, input.text, input.round ?? null, metaJson);
  }

  pendingAttemptDeliveries(): Array<{ executionId: string; sessionId: string; runId: string; text: string; round?: number; meta?: import("./conversation.js").DurableAttemptDeliveryMeta }> {
    const rows = this.db.prepare("SELECT * FROM durable_plan_deliveries WHERE delivered_at IS NULL").all() as Array<{ execution_id: string; session_id: string; run_id: string; response_text: string; round: number | null; delivery_meta_json?: string | null }>;
    return rows.map(row => {
      let meta: import("./conversation.js").DurableAttemptDeliveryMeta | undefined;
      if (row.delivery_meta_json) {
        try { meta = JSON.parse(row.delivery_meta_json); } catch { /* ignore malformed meta */ }
      }
      return {
        executionId: row.execution_id,
        sessionId: row.session_id,
        runId: row.run_id,
        text: row.response_text,
        ...(row.round === null ? {} : { round: row.round }),
        ...(meta ? { meta } : {})
      };
    });
  }

  markAttemptDelivered(runId: string): void {
    this.db.prepare("UPDATE durable_plan_deliveries SET delivered_at = ? WHERE run_id = ?").run(nowIso(), runId);
  }

  getPlanAgent(executionId: string): string | undefined {
    return (this.db.prepare("SELECT agent_id FROM durable_plan_origins WHERE execution_id = ?").get(executionId) as { agent_id: string } | undefined)?.agent_id;
  }

  /** Batched board projection helpers: one IN query per table, not one per card. */
  listPlanAgentsByExecutions(executionIds: string[]): Map<string, string | undefined> {
    const map = new Map<string, string | undefined>();
    if (executionIds.length === 0) return map;
    const rows = this.db.prepare(`SELECT execution_id, agent_id FROM durable_plan_origins WHERE execution_id IN (${executionIds.map(() => "?").join(",")})`).all(...executionIds) as Array<{ execution_id: string; agent_id: string }>;
    for (const row of rows) map.set(row.execution_id, row.agent_id);
    return map;
  }

  listStepStatusesByExecutions(executionIds: string[]): Map<string, Array<{ planVersion: number; status: string }>> {
    const map = new Map<string, Array<{ planVersion: number; status: string }>>();
    if (executionIds.length === 0) return map;
    const rows = this.db.prepare(`SELECT execution_id, plan_version, status FROM durable_steps WHERE execution_id IN (${executionIds.map(() => "?").join(",")})`).all(...executionIds) as Array<{ execution_id: string; plan_version: number; status: string }>;
    for (const row of rows) {
      const list = map.get(row.execution_id) ?? [];
      list.push({ planVersion: Number(row.plan_version), status: row.status });
      map.set(row.execution_id, list);
    }
    return map;
  }

  getPlanBinding(executionId: string): import("./types.js").PlanBinding | undefined {
    const row = this.db.prepare("SELECT * FROM durable_plan_bindings WHERE execution_id = ?").get(executionId) as { session_id: string; agent_id: string; mode: "manual" | "accept_edits"; approved_version: number } | undefined;
    return row ? { sessionId: row.session_id, agentId: row.agent_id, mode: row.mode, approvedVersion: row.approved_version } : undefined;
  }

  bindPlan(input: { ownerId: string; planId: string; expectedVersion: number; sessionId: string; agentId: string; mode: "manual" | "accept_edits" }): DurableExecution {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.planId);
      if (current.owner_id !== input.ownerId) throw new DurableExecutionNotFoundError(input.planId);
      this.assertVersion(current, input.expectedVersion);
      if (!["planned", "paused", "recovery_required", "failed"].includes(current.status)) throw new DurableExecutionTransitionError(current.status, "queued");
      const binding = this.getPlanBinding(input.planId);
      if ((this.getPlanAgent(input.planId) && this.getPlanAgent(input.planId) !== input.agentId) || (binding && binding.agentId !== input.agentId)) throw new Error("A plan must keep its original Agent.");
      this.db.prepare("INSERT INTO durable_plan_bindings VALUES (?, ?, ?, ?, ?) ON CONFLICT(execution_id) DO UPDATE SET session_id = excluded.session_id, mode = excluded.mode, approved_version = excluded.approved_version")
        .run(input.planId, input.sessionId, input.agentId, input.mode, current.current_plan_version);
      this.db.prepare("INSERT INTO durable_plan_handoffs (id, execution_id, session_id, plan_version, created_at) VALUES (?, ?, ?, ?, ?)").run(id("handoff"), input.planId, input.sessionId, current.current_plan_version, nowIso());
      this.db.prepare("UPDATE durable_executions SET status = 'queued', version = version + 1, updated_at = ?, terminal_at = NULL, waiting_kind = NULL, waiting_reason = NULL, last_error = NULL WHERE id = ?").run(nowIso(), input.planId);
      enqueueWakeupInTransaction(this.db, {
        executionId: input.planId,
        expectedVersion: Number(current.version) + 1,
        reason: "resume"
      });
      this.db.exec("COMMIT"); this.notify();
      return this.getById(input.planId)!;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  getControlRequest(executionId: string): "pause" | "cancel" | undefined {
    return (this.db.prepare("SELECT action FROM durable_execution_controls WHERE execution_id = ?").get(executionId) as { action: "pause" | "cancel" } | undefined)?.action;
  }

  requestControl(executionId: string, expectedVersion: number, action: "pause" | "cancel"): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(executionId); this.assertVersion(current, expectedVersion);
      if (current.status !== "running") throw new DurableExecutionTransitionError(current.status, action === "pause" ? "paused" : "cancelled");
      this.db.prepare("INSERT INTO durable_execution_controls VALUES (?, ?) ON CONFLICT(execution_id) DO UPDATE SET action = CASE WHEN action = 'cancel' THEN action ELSE excluded.action END").run(executionId, action);
      this.db.exec("COMMIT"); this.notify();
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  settleControl(executionId: string): void {
    const action = this.getControlRequest(executionId);
    if (!action) return;
    const current = this.getById(executionId);
    if (!current || current.status === "running") return;
    if (!["completed", "cancelled"].includes(current.status)) {
      try {
        this.transitionStatus(executionId, current.version, action === "pause" ? "paused" : "cancelled");
      } catch {
        // The attempt already settled this execution in a state that no longer
        // accepts the transition (or the version moved on); the request is moot
        // and must not survive to confuse the next attempt.
      }
    }
    this.db.prepare("DELETE FROM durable_execution_controls WHERE execution_id = ?").run(executionId);
    discardPendingWakeupsInTransaction(this.db, executionId, `control_${action}`);
    this.notify();
  }

  close(): void {
    this.db.close();
  }

  // ---- Wakeup queue -------------------------------------------------------
  //
  // Every method that makes an execution runnable again writes the wakeup in
  // the same transaction as the state change. Callers must never schedule
  // separately: a missing trigger is indistinguishable from a lost plan.

  enqueueWakeupInTransaction(input: { executionId: string; expectedVersion: number; reason: WakeupReason; runAt?: Date }, now = new Date()): boolean {
    return enqueueWakeupInTransaction(this.db, input, now);
  }

  enqueueWakeup(input: { executionId: string; expectedVersion: number; reason: WakeupReason; runAt?: Date }, now = new Date()): boolean {
    this.assertHealthy();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const inserted = enqueueWakeupInTransaction(this.db, input, now);
      this.db.exec("COMMIT"); this.notify();
      return inserted;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Startup fallback and drift check: enqueue one wakeup for every execution
   * that says it should run but has no live trigger. Normal write paths already
   * did this transactionally, so a non-zero result here is a repair.
   */
  enqueueDueWakeups(ownerId?: string, now = new Date()): number {
    this.assertHealthy();
    const clauses = ["status IN ('queued','verifying','recovery_required')"];
    const params: string[] = [];
    if (ownerId) { clauses.push("owner_id = ?"); params.push(ownerId); }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db.prepare(`SELECT * FROM durable_executions WHERE ${clauses.join(" AND ")} ORDER BY updated_at ASC`)
        .all(...params) as unknown as ExecutionRow[];
      let inserted = 0;
      for (const row of rows) {
        const reason: WakeupReason = row.status === "verifying"
          ? "verify"
          : row.status === "recovery_required" ? "resume" : "advance";
        const runAt = row.next_run_at ? new Date(row.next_run_at) : now;
        if (enqueueWakeupInTransaction(this.db, {
          executionId: row.id,
          expectedVersion: Number(row.version),
          reason,
          runAt: Number.isFinite(runAt.getTime()) ? runAt : now
        }, now)) inserted += 1;
      }
      this.db.exec("COMMIT"); this.notify();
      return inserted;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  claimDueWakeups(ownerId: string, limit: number, now = new Date()): DurableWakeup[] {
    this.assertHealthy();
    return claimDueWakeups(this.db, ownerId, limit, now);
  }

  settleWakeup(wakeupId: string, outcome: { status: "done" | "discarded" | "failed"; error?: string }, now = new Date()): void {
    settleWakeup(this.db, wakeupId, outcome, now);
    this.notify();
  }

  backoffWakeup(wakeup: DurableWakeup, error: string, now = new Date(), random = Math.random): { status: "pending" | "failed"; runAt: string } {
    const result = backoffWakeup(this.db, wakeup, error, now, random);
    this.notify();
    return result;
  }

  recoverStaleClaims(leaseMs: number, now = new Date(), activeOwnerId?: string): number {
    this.assertHealthy();
    return recoverStaleClaims(this.db, leaseMs, now, activeOwnerId);
  }

  pruneWakeups(retentionDays: number, now = new Date()): number {
    return pruneWakeups(this.db, retentionDays, now);
  }

  pendingWakeups(executionId: string): DurableWakeup[] {
    return pendingWakeupsForExecution(this.db, executionId);
  }

  wakeups(executionId: string, limit = 20): DurableWakeup[] {
    return listWakeups(this.db, executionId, limit);
  }

  /** Pending rows that are due, used by the legacy file mirror only. */
  dueWakeups(now = new Date(), limit = 200): DurableWakeup[] {
    return duePendingWakeups(this.db, now, limit);
  }

  claimRuntimeInstance(ownerId: string, ttlMs: number, now = new Date()) {
    return claimRuntimeInstance(this.db, { ownerId, pid: process.pid, ttlMs, now });
  }

  refreshRuntimeInstance(ownerId: string, ttlMs: number, now = new Date()): boolean {
    return refreshRuntimeInstance(this.db, ownerId, ttlMs, now);
  }

  releaseRuntimeInstance(ownerId: string): void {
    releaseRuntimeInstance(this.db, ownerId);
  }

  recordAttemptProgress(input: { attemptId: string; toolCallId: string; toolId: string; status: "completed" | "failed"; summary?: string }, now = new Date()): void {
    recordAttemptProgress(this.db, input, now);
  }

  attemptProgress(attemptId: string): AttemptProgress[] {
    return attemptProgress(this.db, attemptId);
  }

  latestAttemptProgress(executionId: string): AttemptProgress[] {
    return latestAttemptProgress(this.db, executionId);
  }

  /**
   * Read-only operator view. It answers "why is this not moving" without
   * requiring a log timeline: lease ownership, wakeups, uncertain work and the
   * last confirmed tool call.
   */
  inspect(executionId: string, options: { ownerId?: string; now?: Date; ownerProcessId?: string; migration?: import("./types.js").WakeupMigrationSummary } = {}): DurableExecutionDiagnostics | null {
    const execution = this.getById(executionId, options.ownerId);
    if (!execution) return null;
    const now = options.now ?? new Date();
    const attemptRow = this.db.prepare(`
      SELECT * FROM durable_attempts WHERE execution_id = ?
      ORDER BY started_at DESC LIMIT 1
    `).get(execution.id) as unknown as AttemptRow | undefined;
    const attempt = attemptRow ? rowToAttempt(attemptRow) : undefined;
    const leaseExpires = execution.leaseExpiresAt ? Date.parse(execution.leaseExpiresAt) : NaN;
    const progress = latestAttemptProgress(this.db, execution.id);
    const completed = progress.filter((item) => item.status === "completed");
    const uncertainSteps = (this.db.prepare(`
      SELECT id, title, last_error FROM durable_steps
      WHERE execution_id = ? AND plan_version = ? AND status IN ('uncertain','running')
      ORDER BY step_index ASC
    `).all(execution.id, execution.currentPlanVersion) as Array<{ id: string; title: string; last_error: string | null }>)
      .map((row) => ({ id: row.id, title: row.title, ...(row.last_error ? { reason: row.last_error } : {}) }));
    const blockedReason = execution.waitingReason ?? execution.lastError
      ?? (execution.status === "recovery_required" ? "The last attempt left uncertain external state." : undefined);
    return {
      execution,
      ...(attempt ? { attempt } : {}),
      ...(execution.leaseOwnerId && execution.leaseExpiresAt && Number.isFinite(leaseExpires)
        ? { lease: { ownerId: execution.leaseOwnerId, expiresAt: execution.leaseExpiresAt, remainingMs: Math.max(0, leaseExpires - now.getTime()) } }
        : {}),
      wakeups: listWakeups(this.db, execution.id),
      uncertainSteps,
      ...(blockedReason ? { blockedReason } : {}),
      ...(this.queuePosition(execution.id) !== undefined ? { queuePosition: this.queuePosition(execution.id) } : {}),
      ...(execution.nextRunAt ? { nextRunAt: execution.nextRunAt } : {}),
      progress: {
        ...(attempt ? { attemptId: attempt.id } : {}),
        ...(completed.length > 0 ? { lastCompletedTool: completed[completed.length - 1] } : {}),
        pendingTools: progress.filter((item) => item.status === "failed")
      },
      scheduler: {
        ownerId: options.ownerProcessId ?? "unknown",
        ...(this.fatalErrorValue ? { fatalError: this.fatalErrorValue.message } : {})
      },
      ...(options.migration ? { migration: options.migration } : {})
    };
  }

  create(input: CreateDurableExecutionInput): DurableExecution {
    const ownerId = text(input.ownerId);
    const botId = text(input.botId);
    const goal = text(input.goal);
    const steps = normalizeSteps(input.steps);
    const criteria = normalizeCriteria(input.acceptanceCriteria);
    if (!ownerId || !botId || !goal) throw new Error("ownerId, botId and goal are required.");
    if (steps.length === 0) throw new Error("At least one Durable Execution step is required.");
    if (criteria.length === 0) throw new Error("At least one acceptance criterion is required.");

    const createdAt = nowIso(input.now);
    const executionId = text(input.executionId) || id("durable");
    const constraints = (input.constraints ?? []).map((value) => text(value)).filter(Boolean);
    const tokenLimit = positiveInt(input.budget?.tokenLimit);
    const attemptLimit = positiveInt(input.budget?.attemptLimit);
    const lifetimeDays = positiveInt(input.budget?.lifetimeDays);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const sequenceRow = this.db.prepare("SELECT COALESCE(MAX(handle_sequence), 0) + 1 AS next FROM durable_executions WHERE owner_id = ?").get(ownerId) as { next: number };
      const handleSequence = Number(sequenceRow.next);
      const execution: ExecutionRow = {
        id: executionId,
        short_handle: `#${handleSequence}`,
        handle_sequence: handleSequence,
        owner_id: ownerId,
        bot_id: botId,
        source_channel: text(input.sourceChannel, "web"),
        source_chat_id: text(input.sourceChatId) || null,
        source_ui_session_id: text(input.sourceUiSessionId) || null,
        source_project_id: text(input.sourceProjectId) || null,
        goal,
        constraints_json: JSON.stringify(constraints),
        status: "planned",
        version: 1,
        current_plan_version: 1,
        engine_version: DURABLE_ENGINE_VERSION,
        lease_owner_id: null,
        lease_expires_at: null,
        budget_token_limit: tokenLimit ?? null,
        budget_attempt_limit: attemptLimit ?? null,
        budget_lifetime_days: lifetimeDays ?? null,
        tokens_used: 0,
        attempts_used: 0,
        created_at: createdAt,
        started_at: null,
        updated_at: createdAt,
        terminal_at: null,
        waiting_kind: null,
        waiting_reason: null,
        next_run_at: null,
        last_error: null,
        activation_path: input.activationPath,
        activation_reason: text(input.activationReason) || null
      };
      this.db.prepare(`
        INSERT INTO durable_executions (
          id, short_handle, handle_sequence, owner_id, bot_id, source_channel, source_chat_id,
          source_ui_session_id, source_project_id, goal, constraints_json, status, version,
          current_plan_version, lease_owner_id, lease_expires_at, budget_token_limit,
          budget_attempt_limit, budget_lifetime_days, tokens_used, attempts_used, created_at,
          started_at, updated_at, terminal_at, waiting_kind, waiting_reason, next_run_at,
          last_error, activation_path, activation_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        execution.id, execution.short_handle, execution.handle_sequence, execution.owner_id,
        execution.bot_id, execution.source_channel, execution.source_chat_id, execution.source_ui_session_id,
        execution.source_project_id, execution.goal, execution.constraints_json, execution.status,
        execution.version, execution.current_plan_version, execution.lease_owner_id, execution.lease_expires_at,
        execution.budget_token_limit, execution.budget_attempt_limit, execution.budget_lifetime_days,
        execution.tokens_used, execution.attempts_used, execution.created_at, execution.started_at,
        execution.updated_at, execution.terminal_at, execution.waiting_kind, execution.waiting_reason,
        execution.next_run_at, execution.last_error, execution.activation_path, execution.activation_reason
      );
      this.db.prepare("INSERT INTO durable_plan_versions (execution_id, plan_version, revision_reason, author, created_at) VALUES (?, 1, ?, 'model', ?)").run(executionId, "initial plan", createdAt);

      const insertStep = this.db.prepare(`
        INSERT INTO durable_steps (
          id, execution_id, plan_version, step_index, title, description, status,
          side_effect_class, idempotency_key, input_summary, output_summary, output_ref,
          evidence_summary, attempt_count, started_at, completed_at, last_error, created_at, updated_at
        ) VALUES (?, ?, 1, ?, ?, ?, 'pending', ?, ?, ?, NULL, NULL, NULL, 0, NULL, NULL, NULL, ?, ?)
      `);
      steps.forEach((step, index) => {
        const stepId = id("step");
        insertStep.run(
          stepId, executionId, index, step.title, step.description ?? "",
          step.sideEffectClass ?? DEFAULT_SIDE_EFFECT_CLASS, step.idempotencyKey ?? null, step.inputSummary ?? null, createdAt, createdAt
        );
        if (step.verification) this.insertStepRule(executionId, 1, stepId, step.verification, createdAt);
      });

      const insertCriterion = this.db.prepare(`
        INSERT INTO durable_acceptance_criteria (
          id, execution_id, plan_version, description, required, checker_type, checker_key,
          author, result, evidence_ref_id, user_edited, created_at, updated_at
        ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, 'unproven', NULL, ?, ?, ?)
      `);
      criteria.forEach((criterion) => insertCriterion.run(
        id("criterion"), executionId, criterion.description, criterion.required === false ? 0 : 1,
        criterion.checkerType ?? (criterion.checkerKey ? "deterministic" : "subjective"), criterion.checkerKey ?? null, criterion.author ?? "model",
        criterion.author === "user" ? 1 : 0, createdAt, createdAt
      ));

      this.db.exec("COMMIT"); this.notify();
      return rowToExecution(execution);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Absorb the already completed prefix of an ordinary Run before the newly
   * promoted execution is activated. This is a store-owned mutation so a
   * promotion cannot leave the plan visible without its evidence boundary.
   */
  absorbPrefix(executionId: string, expectedVersion: number, prefix: DurablePrefixEntry[]): DurableExecution {
    if (prefix.length === 0) {
      const current = this.getById(executionId);
      if (!current) throw new DurableExecutionNotFoundError(executionId);
      if (current.version !== expectedVersion) throw new DurableExecutionConflictError(executionId, expectedVersion, current.version);
      return current;
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(executionId);
      this.assertVersion(current, expectedVersion);
      if (current.status !== "planned") throw new DurableExecutionTransitionError(current.status, "planned");
      const steps = this.db.prepare("SELECT * FROM durable_steps WHERE execution_id = ? AND plan_version = ? ORDER BY step_index ASC").all(executionId, current.current_plan_version) as unknown as StepRow[];
      if (prefix.length > steps.length) throw new Error("Durable promotion prefix is longer than its initial plan.");
      const timestamp = new Date().toISOString();
      const updateStep = this.db.prepare(`
        UPDATE durable_steps
        SET status = ?, output_summary = ?, evidence_summary = ?, completed_at = ?, last_error = ?, updated_at = ?
        WHERE id = ? AND execution_id = ? AND plan_version = ?
      `);
      const insertEvidence = this.db.prepare(`
        INSERT INTO durable_evidence_refs (
          id, execution_id, step_id, attempt_id, reference_type, reference_id, summary,
          status, unavailable_reason, created_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
      `);
      const insertIntent = this.db.prepare(`
        INSERT OR IGNORE INTO durable_side_effects (
          id, execution_id, step_id, attempt_id, phase, side_effect_class,
          idempotency_key, target_summary, content_summary, external_id, payload_json, created_at
        ) VALUES (?, ?, ?, NULL, 'intent', ?, ?, ?, ?, NULL, NULL, ?)
      `);
      const insertReceipt = this.db.prepare(`
        INSERT OR IGNORE INTO durable_side_effects (
          id, execution_id, step_id, attempt_id, phase, side_effect_class,
          idempotency_key, target_summary, content_summary, external_id, payload_json, created_at
        ) VALUES (?, ?, ?, NULL, 'receipt', ?, ?, ?, ?, ?, ?, ?)
      `);

      prefix.forEach((entry, index) => {
        const step = steps[index];
        if (!step) throw new Error(`Durable promotion step ${index} is missing.`);
        const successful = !entry.isError;
        const status = successful
          ? "completed"
          : entry.effect.sideEffectClass === "pure" ? "failed" : "uncertain";
        const outputSummary = boundedJson(entry.result?.content ?? entry.result?.error ?? "Tool result was observed.");
        const lastError = entry.isError
          ? text(entry.result?.error, "The ordinary Run tool call did not complete successfully.")
          : null;
        updateStep.run(
          status,
          outputSummary,
          successful ? "Absorbed from the ordinary Run with a completed tool result." : "Absorbed from the ordinary Run; external state needs recovery review.",
          successful ? entry.occurredAt : null,
          lastError,
          timestamp,
          step.id,
          executionId,
          current.current_plan_version
        );

        const evidenceSummary = successful
          ? `Tool ${entry.toolId} returned a result in the ordinary Run: ${outputSummary}`
          : `Tool ${entry.toolId} did not return a successful result; external state is uncertain.`;
        insertEvidence.run(
          id("evidence"),
          executionId,
          step.id,
          "ordinary-run-tool-result",
          `${entry.runId}:${entry.toolCallId ?? entry.toolId}`,
          evidenceSummary,
          entry.result ? "available" : "unavailable",
          entry.result ? null : "The ordinary Run did not provide a tool result.",
          entry.occurredAt
        );

        if (entry.effect.sideEffectClass !== "pure") {
          insertIntent.run(
            id("side-effect"),
            executionId,
            step.id,
            entry.effect.sideEffectClass,
            entry.effect.idempotencyKey,
            entry.effect.targetSummary,
            entry.effect.contentSummary,
            entry.occurredAt
          );
          if (successful && entry.result) {
            insertReceipt.run(
              id("side-effect"),
              executionId,
              step.id,
              entry.effect.sideEffectClass,
              entry.effect.idempotencyKey,
              entry.effect.targetSummary,
              `${entry.effect.contentSummary}; result=${outputSummary}`,
              typeof entry.result.metadata?.externalId === "string" ? entry.result.metadata.externalId : null,
              JSON.stringify({ ok: entry.result.ok, content: entry.result.content }),
              entry.occurredAt
            );
          }
        }
      });

      this.db.prepare("UPDATE durable_executions SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?").run(timestamp, executionId, expectedVersion);
      const next = rowToExecution(this.requireRow(executionId));
      this.db.exec("COMMIT"); this.notify();
      return next;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getById(idValue: string, ownerId?: string): DurableExecution | null {
    const idText = text(idValue);
    if (!idText) return null;
    const row = ownerId
      ? this.db.prepare("SELECT * FROM durable_executions WHERE id = ? AND owner_id = ?").get(idText, ownerId)
      : this.db.prepare("SELECT * FROM durable_executions WHERE id = ?").get(idText);
    return row ? rowToExecution(row as unknown as ExecutionRow) : null;
  }

  getByHandle(ownerId: string, handle: string): DurableExecution | null {
    const row = this.db.prepare("SELECT * FROM durable_executions WHERE owner_id = ? AND short_handle = ?").get(text(ownerId), text(handle));
    return row ? rowToExecution(row as unknown as ExecutionRow) : null;
  }

  list(filter: DurableExecutionListFilter): DurableExecution[] {
    const ownerId = text(filter.ownerId);
    if (!ownerId) return [];
    const clauses = ["owner_id = ?"];
    const params: Array<string | number> = [ownerId];
    if (filter.botId) {
      clauses.push("bot_id = ?");
      params.push(text(filter.botId));
    }
    if (filter.statuses && filter.statuses.length > 0) {
      const statuses = filter.statuses.filter((status) => (DURABLE_EXECUTION_STATUSES as readonly string[]).includes(status));
      if (statuses.length === 0) return [];
      clauses.push(`status IN (${statuses.map(() => "?").join(", ")})`);
      params.push(...statuses);
    }
    const limit = Math.max(1, Math.min(200, Math.round(filter.limit ?? 50)));
    const rows = this.db.prepare(`
      SELECT * FROM durable_executions
      WHERE ${clauses.join(" AND ")}
      ORDER BY CASE status
        WHEN 'running' THEN 0 WHEN 'verifying' THEN 0 WHEN 'waiting_for_user' THEN 1
        WHEN 'waiting_for_approval' THEN 1 WHEN 'recovery_required' THEN 1
        WHEN 'queued' THEN 2 WHEN 'paused' THEN 3 ELSE 4 END,
        updated_at DESC
      LIMIT ?
    `).all(...params, limit) as unknown as ExecutionRow[];
    return rows.map(rowToExecution);
  }

  queryPlans(filter: PlanListFilter): { executions: DurableExecution[]; total: number; projectIds: string[]; statusCounts: Record<string, number> } {
    const clauses = ["e.owner_id = ?", "e.activation_reason = 'plan'"];
    const params: Array<string | number> = [filter.ownerId];
    if (filter.botId) { clauses.push("e.bot_id = ?"); params.push(filter.botId); }
    if (filter.projectId) { clauses.push("e.source_project_id = ?"); params.push(filter.projectId); }
    if (!filter.includeArchived) clauses.push("e.status <> 'completed'");
    if (filter.search?.trim()) {
      clauses.push("(instr(lower(COALESCE(m.title, e.goal)), lower(?)) > 0 OR instr(lower(e.id), lower(?)) > 0)");
      params.push(filter.search.trim(), filter.search.trim());
    }
    const countRows = this.db.prepare(`SELECT e.status, COUNT(*) AS count FROM durable_executions e LEFT JOIN durable_plan_meta m ON m.execution_id = e.id WHERE ${clauses.join(" AND ")} GROUP BY e.status`).all(...params) as Array<{ status: string; count: number }>;
    const statusCounts = Object.fromEntries(countRows.map(row => [row.status, Number(row.count)]));
    if (filter.statuses?.length) {
      clauses.push(`e.status IN (${filter.statuses.map(() => "?").join(",")})`);
      params.push(...filter.statuses);
    }
    const from = `FROM durable_executions e LEFT JOIN durable_plan_meta m ON m.execution_id = e.id WHERE ${clauses.join(" AND ")}`;
    const total = Number((this.db.prepare(`SELECT COUNT(*) AS count ${from}`).get(...params) as { count: number }).count);
    const limit = Math.max(1, Math.min(200, Math.floor(filter.limit ?? 50)));
    const offset = Math.max(0, Math.floor(filter.offset ?? 0));
    const rows = this.db.prepare(`SELECT e.* ${from} ORDER BY e.updated_at DESC, e.id ASC LIMIT ? OFFSET ?`).all(...params, limit, offset) as unknown as ExecutionRow[];
    const projects = this.db.prepare("SELECT DISTINCT source_project_id AS id FROM durable_executions WHERE owner_id = ? AND activation_reason = 'plan' AND source_project_id IS NOT NULL ORDER BY source_project_id").all(filter.ownerId) as Array<{ id: string }>;
    return { executions: rows.map(rowToExecution), total, projectIds: projects.map(row => row.id), statusCounts };
  }

  countUnfinished(ownerId: string): number {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM durable_executions WHERE owner_id = ? AND status NOT IN ('partial', 'completed', 'failed', 'cancelled')").get(text(ownerId)) as { count: number };
    return Number(row?.count ?? 0);
  }

  /**
   * Session lifecycle busy probe: true while any nonterminal execution links
   * to this UI session — either as its originating session
   * (`source_ui_session_id`) or as an attempt's agent context
   * (`context_session_id`). Queued, running, paused and waiting executions
   * all block destructive cleanup; only terminal executions release it.
   */
  hasNonterminalForSession(sessionId: string): boolean {
    const id = text(sessionId);
    if (!id) return false;
    const row = this.db.prepare(`
      SELECT 1 AS found FROM durable_executions
      WHERE status NOT IN ('partial', 'completed', 'failed', 'cancelled')
        AND (
          source_ui_session_id = ?
          OR id IN (SELECT execution_id FROM durable_attempts WHERE context_session_id = ?)
          OR id IN (SELECT execution_id FROM durable_plan_bindings WHERE session_id = ?)
        )
      LIMIT 1
    `).get(id, id, id) as { found?: number } | undefined;
    return Number(row?.found ?? 0) === 1;
  }

  countActive(ownerId: string, now = new Date()): number {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM durable_executions WHERE owner_id = ? AND status IN ('running', 'verifying') AND lease_expires_at IS NOT NULL AND lease_expires_at > ?").get(text(ownerId), nowIso(now)) as { count: number };
    return Number(row?.count ?? 0);
  }

  queuePosition(executionId: string): number | undefined {
    const row = this.db.prepare("SELECT owner_id, status, handle_sequence FROM durable_executions WHERE id = ?").get(text(executionId)) as { owner_id: string; status: DurableExecutionStatus; handle_sequence: number } | undefined;
    if (!row || row.status !== "queued") return undefined;
    const count = this.db.prepare(`
      SELECT COUNT(*) AS count
      FROM durable_executions
      WHERE owner_id = ? AND status = 'queued' AND handle_sequence <= ?
    `).get(row.owner_id, row.handle_sequence) as { count: number };
    return Number(count?.count ?? 0);
  }

  findExecutionByApprovalRequest(requestId: string, ownerId: string): DurableExecution | null {
    const row = this.db.prepare(`SELECT e.* FROM durable_executions e
      JOIN durable_approval_requests a ON a.execution_id = e.id
      WHERE a.request_id = ? AND e.owner_id = ?`).get(requestId, ownerId) as ExecutionRow | undefined;
    return row ? rowToExecution(row) : null;
  }

  /** Step-bound deterministic acceptance rules, keyed by step id. */
  private rulesFor(executionId: string): Map<string, StepVerificationRule> {
    const rows = this.db.prepare("SELECT * FROM durable_step_rules WHERE execution_id = ?").all(text(executionId)) as unknown as StepRuleRow[];
    return new Map(rows.map((row) => [row.step_id, rowToStepRule(row)]));
  }

  private attachStepRules(executionId: string, steps: ExecutionStep[]): void {
    if (steps.length === 0) return;
    const rules = this.rulesFor(executionId);
    for (const step of steps) {
      const rule = rules.get(step.id);
      if (rule) step.verification = rule;
    }
  }

  private insertStepRule(executionId: string, planVersion: number, stepId: string, rule: StepVerificationRule, createdAt: string): void {
    this.db.prepare(`
      INSERT INTO durable_step_rules (
        execution_id, plan_version, step_id, checker_key, params_json, on_failure, max_attempts, rule_version, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      executionId, planVersion, stepId, rule.checkerKey,
      rule.params && Object.keys(rule.params).length > 0 ? JSON.stringify(rule.params) : null,
      rule.onFailure === "retry" ? "retry" : "block",
      rule.onFailure === "retry" ? positiveInt(rule.maxAttempts) ?? 2 : null,
      positiveInt(rule.version) ?? 1, createdAt
    );
  }

  getDetail(idValue: string, ownerId?: string): DurableExecutionDetail | null {
    const execution = this.getById(idValue, ownerId);
    if (!execution) return null;
    const idText = execution.id;
    const plans = (this.db.prepare("SELECT * FROM durable_plan_versions WHERE execution_id = ? ORDER BY plan_version DESC").all(idText) as unknown as PlanRow[]).map(rowToPlan);
    const steps = (this.db.prepare("SELECT * FROM durable_steps WHERE execution_id = ? ORDER BY plan_version DESC, step_index ASC").all(idText) as unknown as StepRow[]).map(rowToStep);
    this.attachStepRules(idText, steps);
    const acceptanceCriteria = (this.db.prepare("SELECT * FROM durable_acceptance_criteria WHERE execution_id = ? ORDER BY plan_version DESC, created_at ASC").all(idText) as unknown as CriterionRow[]).map(rowToCriterion);
    const sideEffects = (this.db.prepare("SELECT * FROM durable_side_effects WHERE execution_id = ? ORDER BY created_at ASC").all(idText) as unknown as SideEffectRow[]).map(rowToSideEffect);
    const evidenceRefs = (this.db.prepare("SELECT * FROM durable_evidence_refs WHERE execution_id = ? ORDER BY created_at ASC").all(idText) as unknown as EvidenceRow[]).map(rowToEvidence);
    const decisions = (this.db.prepare("SELECT * FROM durable_decisions WHERE execution_id = ? ORDER BY created_at ASC").all(idText) as unknown as DecisionRow[]).map(rowToDecision);
    const approvals = (this.db.prepare("SELECT * FROM durable_approval_requests WHERE execution_id = ? ORDER BY requested_at ASC").all(idText) as unknown as ApprovalRow[]).map(rowToApproval);
    const attempts = (this.db.prepare("SELECT * FROM durable_attempts WHERE execution_id = ? ORDER BY started_at DESC").all(idText) as unknown as AttemptRow[]).map(rowToAttempt);
    return { execution, plans, steps, acceptanceCriteria, sideEffects, evidenceRefs, decisions, approvals, attempts };
  }

  /**
   * Hot-path reads. `getDetail` is for UI and acceptance; the executor only
   * needs a version, the current steps or one attempt, and loading every child
   * table for those made a long plan slower on each step.
   */
  getVersion(executionId: string): number | null {
    const row = this.db.prepare("SELECT version FROM durable_executions WHERE id = ?").get(text(executionId)) as { version: number } | undefined;
    return row ? Number(row.version) : null;
  }

  getCurrentSteps(executionId: string, planVersion?: number): ExecutionStep[] {
    const execution = this.getById(executionId);
    if (!execution) return [];
    const version = planVersion ?? execution.currentPlanVersion;
    const rows = this.db.prepare(`
      SELECT * FROM durable_steps WHERE execution_id = ? AND plan_version = ? ORDER BY step_index ASC
    `).all(execution.id, version) as unknown as StepRow[];
    const steps = rows.map(rowToStep);
    this.attachStepRules(execution.id, steps);
    return steps;
  }

  getCurrentCriteria(executionId: string, planVersion?: number): AcceptanceCriterion[] {
    const execution = this.getById(executionId);
    if (!execution) return [];
    return (this.db.prepare(`
      SELECT * FROM durable_acceptance_criteria WHERE execution_id = ? AND plan_version = ? ORDER BY created_at ASC
    `).all(execution.id, planVersion ?? execution.currentPlanVersion) as unknown as CriterionRow[]).map(rowToCriterion);
  }

  getAttempt(attemptId: string): ExecutionAttempt | null {
    const row = this.db.prepare("SELECT * FROM durable_attempts WHERE id = ?").get(text(attemptId)) as AttemptRow | undefined;
    return row ? rowToAttempt(row) : null;
  }

  runningAttempt(executionId: string): ExecutionAttempt | null {
    const row = this.db.prepare(`
      SELECT * FROM durable_attempts WHERE execution_id = ? AND status = 'running'
      ORDER BY started_at DESC LIMIT 1
    `).get(text(executionId)) as AttemptRow | undefined;
    return row ? rowToAttempt(row) : null;
  }

  /**
   * Persists the conversation projection of one attempt (tool activity and the
   * final model reply) so task detail surfaces survive process restarts. The
   * collector itself stays in-memory; this is the durable snapshot taken when
   * the attempt's runner call returns.
   */
  saveAttemptActivity(input: {
    executionId: string;
    attemptId: string;
    runId: string;
    round?: number;
    finalText?: string;
    activities: import("$lib/shared/types/message.js").ConversationActivity[];
    now?: Date;
  }): void {
    const timestamp = nowIso(input.now);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare(`
        INSERT INTO durable_attempt_activities (attempt_id, execution_id, run_id, round, final_text, activities_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(attempt_id) DO UPDATE SET
          final_text = excluded.final_text,
          activities_json = excluded.activities_json,
          round = excluded.round,
          updated_at = excluded.updated_at
      `).run(
        input.attemptId, input.executionId, input.runId,
        typeof input.round === "number" ? input.round : null,
        input.finalText ?? "",
        JSON.stringify(input.activities),
        timestamp, timestamp
      );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listAttemptActivities(executionId: string): Array<{
    attemptId: string;
    runId: string;
    round: number | null;
    text: string;
    activities: import("$lib/shared/types/message.js").ConversationActivity[];
    updatedAt: string;
  }> {
    const rows = this.db.prepare("SELECT * FROM durable_attempt_activities WHERE execution_id = ? ORDER BY updated_at ASC, rowid ASC").all(text(executionId)) as Array<{
      attempt_id: string; run_id: string; round: number | null; final_text: string; activities_json: string; updated_at: string;
    }>;
    return rows.map(row => ({
      attemptId: row.attempt_id,
      runId: row.run_id,
      round: row.round === null ? null : Number(row.round),
      text: row.final_text,
      activities: parseJson(row.activities_json, []),
      updatedAt: row.updated_at
    }));
  }

  getOpenApproval(executionId: string, requestId: string): DurableApprovalRequest | null {
    const row = this.db.prepare(`
      SELECT * FROM durable_approval_requests WHERE execution_id = ? AND request_id = ?
      ORDER BY requested_at DESC LIMIT 1
    `).get(text(executionId), text(requestId)) as ApprovalRow | undefined;
    return row ? rowToApproval(row) : null;
  }

  /** Approved action matching one tool request, newest first. */
  getApprovalForKey(executionId: string, backend: "approval_broker" | "host_bash", actionKey: string): DurableApprovalRequest | null {
    const row = this.db.prepare(`
      SELECT * FROM durable_approval_requests
      WHERE execution_id = ? AND backend = ? AND action_key = ? AND status = 'approved'
      ORDER BY requested_at DESC LIMIT 1
    `).get(text(executionId), backend, text(actionKey)) as ApprovalRow | undefined;
    return row ? rowToApproval(row) : null;
  }

  /** Fail closed when a persisted execution uses newer semantics than this build. */
  assertSupportedEngine(executionId: string): void {
    const row = this.db.prepare("SELECT id, engine_version FROM durable_executions WHERE id = ?").get(text(executionId)) as { id: string; engine_version: number } | undefined;
    if (!row) throw new DurableExecutionNotFoundError(executionId);
    const engineVersion = Number(row.engine_version ?? DURABLE_ENGINE_VERSION);
    if (engineVersion > DURABLE_ENGINE_VERSION) {
      throw new DurableExecutionEngineVersionError(row.id, engineVersion, DURABLE_ENGINE_VERSION);
    }
  }

  /**
   * Plan creation shares the durable aggregate so a plan never grows a second
   * progress store: the execution row, version, criteria and two-layer task
   * structure are written in one transaction and start in `planned`.
   */
  createPlan(input: CreatePlanInput): DurableExecution {
    const ownerId = text(input.ownerId);
    const botId = text(input.botId);
    const title = text(input.title);
    if (!ownerId || !botId || !title) throw new Error("ownerId, botId and title are required.");
    const tasks = normalizePlanContent(input);
    if (tasks.length === 0) throw new Error("A plan requires at least one task.");
    const criteria = normalizePlanCriteria(input.acceptanceCriteria);
    const summary = text(input.summary);
    const createdAt = nowIso(input.now);
    const executionId = text(input.planId) || id("plan");
    if (text(input.planId)) {
      const existing = this.getById(executionId);
      if (existing) {
        if (existing.ownerId !== ownerId) throw new DurableExecutionNotFoundError(executionId);
        return existing;
      }
    }

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const sequenceRow = this.db.prepare("SELECT COALESCE(MAX(handle_sequence), 0) + 1 AS next FROM durable_executions WHERE owner_id = ?").get(ownerId) as { next: number };
      const handleSequence = Number(sequenceRow.next);
      const execution: ExecutionRow = {
        id: executionId,
        short_handle: `#${handleSequence}`,
        handle_sequence: handleSequence,
        owner_id: ownerId,
        bot_id: botId,
        source_channel: text(input.sourceChannel, "web"),
        source_chat_id: text(input.sourceChatId) || null,
        source_ui_session_id: text(input.sourceUiSessionId) || null,
        source_project_id: text(input.sourceProjectId) || null,
        goal: title,
        constraints_json: "[]",
        status: "planned",
        version: 1,
        current_plan_version: 1,
        engine_version: DURABLE_ENGINE_VERSION,
        lease_owner_id: null,
        lease_expires_at: null,
        budget_token_limit: null,
        budget_attempt_limit: null,
        budget_lifetime_days: null,
        tokens_used: 0,
        attempts_used: 0,
        created_at: createdAt,
        started_at: null,
        updated_at: createdAt,
        terminal_at: null,
        waiting_kind: null,
        waiting_reason: null,
        next_run_at: null,
        last_error: null,
        activation_path: "forced",
        activation_reason: "plan"
      };
      this.db.prepare(`
        INSERT INTO durable_executions (
          id, short_handle, handle_sequence, owner_id, bot_id, source_channel, source_chat_id,
          source_ui_session_id, source_project_id, goal, constraints_json, status, version,
          current_plan_version, lease_owner_id, lease_expires_at, budget_token_limit,
          budget_attempt_limit, budget_lifetime_days, tokens_used, attempts_used, created_at,
          started_at, updated_at, terminal_at, waiting_kind, waiting_reason, next_run_at,
          last_error, activation_path, activation_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        execution.id, execution.short_handle, execution.handle_sequence, execution.owner_id,
        execution.bot_id, execution.source_channel, execution.source_chat_id, execution.source_ui_session_id,
        execution.source_project_id, execution.goal, execution.constraints_json, execution.status,
        execution.version, execution.current_plan_version, execution.lease_owner_id, execution.lease_expires_at,
        execution.budget_token_limit, execution.budget_attempt_limit, execution.budget_lifetime_days,
        execution.tokens_used, execution.attempts_used, execution.created_at, execution.started_at,
        execution.updated_at, execution.terminal_at, execution.waiting_kind, execution.waiting_reason,
        execution.next_run_at, execution.last_error, execution.activation_path, execution.activation_reason
      );
      this.db.prepare("INSERT INTO durable_plan_versions (execution_id, plan_version, revision_reason, author, created_at) VALUES (?, 1, ?, 'model', ?)")
        .run(executionId, "initial plan", createdAt);
      this.writePlanContentInTransaction(executionId, 1, tasks, criteria, createdAt);
      if (input.inputSnapshot) this.db.prepare("INSERT INTO durable_plan_inputs VALUES (?, ?)").run(executionId, JSON.stringify(input.inputSnapshot));
      if (input.agentId) this.db.prepare("INSERT INTO durable_plan_origins VALUES (?, ?)").run(executionId, input.agentId);
      this.db.prepare("INSERT INTO durable_plan_meta (execution_id, title, summary, updated_at) VALUES (?, ?, ?, ?)")
        .run(executionId, title, summary, createdAt);
      this.db.exec("COMMIT"); this.notify();
      return rowToExecution(execution);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getPlanMeta(executionId: string): PlanMeta | null {
    const row = this.db.prepare("SELECT * FROM durable_plan_meta WHERE execution_id = ?").get(text(executionId)) as unknown as PlanMetaRow | undefined;
    if (row) return rowToPlanMeta(row);
    const execution = this.getById(executionId);
    if (!execution) return null;
    return { executionId: execution.id, title: execution.goal, summary: "", updatedAt: execution.updatedAt };
  }

  getPlanTasks(executionId: string, planVersion?: number): PlanTask[] {
    const execution = this.getById(executionId);
    if (!execution) return [];
    const version = planVersion ?? execution.currentPlanVersion;
    const taskRows = this.db.prepare("SELECT * FROM durable_tasks WHERE execution_id = ? AND plan_version = ? ORDER BY task_index ASC").all(execution.id, version) as unknown as TaskRow[];
    if (taskRows.length === 0) return [];
    const stepRows = this.db.prepare(`
      SELECT s.*, ts.task_id AS task_id, ts.position AS position
      FROM durable_task_steps ts
      JOIN durable_steps s ON s.id = ts.step_id
      WHERE ts.execution_id = ? AND ts.plan_version = ?
      ORDER BY ts.task_id ASC, ts.position ASC
    `).all(execution.id, version) as unknown as Array<StepRow & { task_id: string; position: number }>;
    const stepsByTask = new Map<string, ExecutionStep[]>();
    const rules = this.rulesFor(execution.id);
    for (const row of stepRows) {
      const list = stepsByTask.get(row.task_id) ?? [];
      const step = rowToStep(row);
      const rule = rules.get(step.id);
      if (rule) step.verification = rule;
      list.push(step);
      stepsByTask.set(row.task_id, list);
    }
    return taskRows.map((task) => rowToTask(task, stepsByTask.get(task.id) ?? []));
  }

  /**
   * Adds work to the current plan as a new version. Existing tasks and steps
   * are carried over with their recorded results; completed work is never
   * rewritten, and the new version re-enters `planned` for fresh approval.
   */
  revisePlan(input: RevisePlanInput): DurableExecution {
    const reason = text(input.reason);
    const author = input.author;
    const addedTasks = normalizePlanContent({ tasks: input.addTasks });
    if (addedTasks.length === 0) throw new Error("A plan revision requires at least one added task.");
    const addedCriteria = input.addCriteria && input.addCriteria.length > 0 ? normalizePlanCriteria(input.addCriteria) : [];
    const timestamp = nowIso(input.now);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      if (text(input.ownerId) && current.owner_id !== text(input.ownerId)) throw new DurableExecutionNotFoundError(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      if (["queued", "running", "verifying", "waiting_for_user", "waiting_for_approval", "cancelled"].includes(current.status)) {
        throw new DurableExecutionTransitionError(current.status, "planned");
      }
      const currentVersion = Number(current.current_plan_version);
      const nextVersion = currentVersion + 1;
      const currentTasks = this.getPlanTasks(current.id, currentVersion);
      const currentCriteria = this.db.prepare("SELECT * FROM durable_acceptance_criteria WHERE execution_id = ? AND plan_version = ? ORDER BY rowid ASC").all(current.id, currentVersion) as unknown as CriterionRow[];

      this.db.prepare("INSERT INTO durable_plan_versions (execution_id, plan_version, revision_reason, author, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(current.id, nextVersion, reason || "plan revision", author, timestamp);

      const insertStep = this.db.prepare(`
        INSERT INTO durable_steps (
          id, execution_id, plan_version, step_index, title, description, status,
          side_effect_class, idempotency_key, input_summary, output_summary, output_ref,
          evidence_summary, attempt_count, started_at, completed_at, last_error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertTask = this.db.prepare("INSERT INTO durable_tasks (id, execution_id, plan_version, task_index, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      const insertTaskStep = this.db.prepare("INSERT INTO durable_task_steps (execution_id, plan_version, task_id, step_id, position) VALUES (?, ?, ?, ?, ?)");
      let stepIndex = 0;
      let taskIndex = 0;
      const writeStep = (taskId: string, step: ExecutionStep | NormalizedPlanStep, position: number): void => {
        const rowId = id("step");
        if ("executionId" in step) {
          insertStep.run(
            rowId, current.id, nextVersion, stepIndex, step.title, step.description, step.status,
            step.sideEffectClass, step.idempotencyKey ?? null, step.inputSummary ?? null,
            step.outputSummary ?? null, step.outputRef ?? null, step.evidenceSummary ?? null,
            step.attemptCount, step.startedAt ?? null, step.completedAt ?? null, step.lastError ?? null,
            step.createdAt, timestamp
          );
          if (step.verification) this.insertStepRule(current.id, nextVersion, rowId, step.verification, timestamp);
        } else {
          insertStep.run(
            rowId, current.id, nextVersion, stepIndex, step.title, step.description, "pending",
            step.sideEffectClass, step.idempotencyKey ?? null, step.inputSummary ?? null, null, null,
            null, 0, null, null, null, timestamp, timestamp
          );
          this.insertStepRule(current.id, nextVersion, rowId, step.verification, timestamp);
        }
        insertTaskStep.run(current.id, nextVersion, taskId, rowId, position);
        stepIndex += 1;
      };
      for (const task of currentTasks) {
        const taskRowId = id("task");
        insertTask.run(taskRowId, current.id, nextVersion, taskIndex, task.title, task.description, timestamp, timestamp);
        task.steps.forEach((step, position) => writeStep(taskRowId, step, position));
        taskIndex += 1;
      }
      for (const task of addedTasks) {
        insertTask.run(task.id, current.id, nextVersion, taskIndex, task.title, task.description, timestamp, timestamp);
        task.steps.forEach((step, position) => writeStep(task.id, step, position));
        taskIndex += 1;
      }

      const insertCriterion = this.db.prepare(`
        INSERT INTO durable_acceptance_criteria (
          id, execution_id, plan_version, description, required, checker_type, checker_key,
          author, result, evidence_ref_id, user_edited, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const criterion of currentCriteria) {
        insertCriterion.run(
          id("criterion"), current.id, nextVersion, criterion.description, criterion.required,
          criterion.checker_type, criterion.checker_key, criterion.author, criterion.result,
          criterion.evidence_ref_id, criterion.user_edited, timestamp, timestamp
        );
      }
      for (const criterion of addedCriteria) {
        insertCriterion.run(
          criterion.id ?? id("criterion"), current.id, nextVersion, criterion.description,
          criterion.required !== false ? 1 : 0, criterion.checkerType ?? (criterion.checkerKey ? "deterministic" : "subjective"),
          criterion.checkerKey ?? null, criterion.author ?? "model", "unproven", null,
          criterion.author === "user" ? 1 : 0, timestamp, timestamp
        );
      }

      const existingMeta = this.getPlanMeta(current.id);
      const title = text(input.title) || existingMeta?.title || current.goal;
      const summary = input.summary === undefined ? existingMeta?.summary ?? "" : text(input.summary);
      this.db.prepare(`
        INSERT INTO durable_plan_meta (execution_id, title, summary, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(execution_id) DO UPDATE SET title = excluded.title, summary = excluded.summary, updated_at = excluded.updated_at
      `).run(current.id, title, summary, timestamp);

      this.db.prepare(`
        UPDATE durable_executions
        SET goal = ?, current_plan_version = ?, status = 'planned', version = version + 1,
          lease_owner_id = NULL, lease_expires_at = NULL, waiting_kind = NULL, waiting_reason = NULL,
          next_run_at = NULL, terminal_at = NULL, last_error = NULL, updated_at = ?
        WHERE id = ? AND version = ?
      `).run(title, nextVersion, timestamp, current.id, input.expectedVersion);
      const next = this.requireRow(current.id);
      this.db.exec("COMMIT"); this.notify();
      return rowToExecution(next);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Replaces the content of an unstarted plan with a new version. Only valid
   * while the plan is still `planned`, so no recorded step result can be lost;
   * this is how edits made before first approval are applied.
   */
  replacePlanContent(input: ReplacePlanContentInput): DurableExecution {
    const tasks = normalizePlanContent({ tasks: input.tasks });
    if (tasks.length === 0) throw new Error("A plan requires at least one task.");
    const criteria = normalizePlanCriteria(input.acceptanceCriteria);
    const timestamp = nowIso(input.now);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      if (text(input.ownerId) && current.owner_id !== text(input.ownerId)) throw new DurableExecutionNotFoundError(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      if (current.status !== "planned") throw new DurableExecutionTransitionError(current.status, "planned");
      const nextVersion = Number(current.current_plan_version) + 1;
      this.db.prepare("INSERT INTO durable_plan_versions (execution_id, plan_version, revision_reason, author, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(current.id, nextVersion, text(input.reason) || "plan content replaced", input.author, timestamp);
      this.writePlanContentInTransaction(current.id, nextVersion, tasks, criteria, timestamp);
      const existingMeta = this.getPlanMeta(current.id);
      const title = text(input.title) || existingMeta?.title || current.goal;
      const summary = input.summary === undefined ? existingMeta?.summary ?? "" : text(input.summary);
      this.db.prepare(`
        INSERT INTO durable_plan_meta (execution_id, title, summary, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(execution_id) DO UPDATE SET title = excluded.title, summary = excluded.summary, updated_at = excluded.updated_at
      `).run(current.id, title, summary, timestamp);
      this.db.prepare("UPDATE durable_executions SET goal = ?, current_plan_version = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?")
        .run(title, nextVersion, timestamp, current.id, input.expectedVersion);
      const next = this.requireRow(current.id);
      this.db.exec("COMMIT"); this.notify();
      return rowToExecution(next);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getPlanSnapshot(executionId: string, version: number): import("./types.js").PlanDetail | null {
    const row = this.db.prepare("SELECT snapshot_json FROM durable_plan_snapshots WHERE execution_id = ? AND plan_version = ?").get(executionId, version) as { snapshot_json: string } | undefined;
    return row ? JSON.parse(row.snapshot_json) : null;
  }

  /** Edits stopped work atomically; completed step identities and receipts survive every revision. */
  editPlanContent(input: ReplacePlanContentInput, snapshot: import("./types.js").PlanDetail): DurableExecution {
    if (Buffer.byteLength(JSON.stringify(input)) > 1024 * 1024) throw new Error("Plan revision exceeds 1 MiB; split the revision into smaller requests.");
    const tasks = normalizePlanContent(input);
    if (!tasks.length) throw new Error("A plan requires at least one task.");
    const previousTasks = new Map(snapshot.tasks.map(task => [task.id, task]));
    const previousSteps = new Map(snapshot.tasks.flatMap(task => task.steps).map(step => [step.id, step]));
    const used = new Set<string>();
    input.tasks.forEach((task, index) => {
      if (task.id) {
        if (!previousTasks.has(task.id) || used.has(task.id)) throw new Error("Invalid or duplicate plan task identity.");
        tasks[index].id = task.id; used.add(task.id);
      }
      task.steps.forEach((step, position) => {
        if (!step.id) return;
        const before = previousSteps.get(step.id);
        if (!before || used.has(step.id)) throw new Error("Invalid or duplicate plan step identity.");
        if (before.status === "completed" && (step.title.trim() !== before.title || (step.description ?? "") !== before.description)) throw new Error("Completed work is read-only; add a rework step.");
        tasks[index].steps[position] = { ...tasks[index].steps[position], id: step.id, sideEffectClass: before.sideEffectClass, idempotencyKey: before.idempotencyKey, inputSummary: before.inputSummary, verification: before.verification ?? DEFAULT_STEP_VERIFICATION };
        used.add(step.id);
      });
    });
    for (const step of previousSteps.values()) if (step.status === "completed" && !used.has(step.id)) throw new Error("Completed work cannot be removed; add rework instead.");
    const criteria = normalizePlanCriteria(input.acceptanceCriteria);
    const timestamp = nowIso(input.now);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      if (current.owner_id !== input.ownerId) throw new DurableExecutionNotFoundError(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      if (["queued", "running", "verifying", "waiting_for_approval", "cancelled"].includes(current.status)) throw new DurableExecutionTransitionError(current.status, "planned");
      const version = Number(current.current_plan_version) + 1;
      this.db.prepare("UPDATE durable_decisions SET status = 'cancelled' WHERE execution_id = ? AND status = 'open'").run(current.id);
      this.db.prepare("INSERT OR IGNORE INTO durable_plan_snapshots VALUES (?, ?, ?)").run(current.id, current.current_plan_version, JSON.stringify(snapshot));
      this.db.prepare("INSERT INTO durable_plan_versions VALUES (?, ?, ?, ?, ?)").run(current.id, version, text(input.reason) || "plan revision", input.author, timestamp);
      this.db.prepare("DELETE FROM durable_task_steps WHERE execution_id = ? AND plan_version = ?").run(current.id, current.current_plan_version);
      let stepIndex = 0;
      tasks.forEach((task, taskIndex) => {
        this.db.prepare(`INSERT INTO durable_tasks (id, execution_id, plan_version, task_index, title, description, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET plan_version = excluded.plan_version, task_index = excluded.task_index, title = excluded.title, description = excluded.description, updated_at = excluded.updated_at`)
          .run(task.id, current.id, version, taskIndex, task.title, task.description, timestamp, timestamp);
        task.steps.forEach((step, position) => {
          this.db.prepare(`INSERT INTO durable_steps (id, execution_id, plan_version, step_index, title, description, status, side_effect_class, idempotency_key, input_summary, attempt_count, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 0, ?, ?) ON CONFLICT(id) DO UPDATE SET plan_version = excluded.plan_version, step_index = excluded.step_index, title = excluded.title, description = excluded.description, updated_at = excluded.updated_at`)
            .run(step.id, current.id, version, stepIndex++, step.title, step.description, step.sideEffectClass, step.idempotencyKey ?? null, step.inputSummary ?? null, timestamp, timestamp);
          this.insertStepRule(current.id, version, step.id, step.verification, timestamp);
          this.db.prepare("INSERT INTO durable_task_steps VALUES (?, ?, ?, ?, ?)").run(current.id, version, task.id, step.id, position);
        });
      });
      criteria.forEach(criterion => this.db.prepare(`INSERT INTO durable_acceptance_criteria (id, execution_id, plan_version, description, required, checker_type, checker_key, author, result, user_edited, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'user', 'unproven', 1, ?, ?)`)
        .run(criterion.id ?? id("criterion"), current.id, version, criterion.description, criterion.required !== false ? 1 : 0, criterion.checkerType ?? "subjective", criterion.checkerKey ?? null, timestamp, timestamp));
      const title = text(input.title) || snapshot.meta.title;
      const summary = input.summary === undefined ? snapshot.meta.summary : text(input.summary);
      this.db.prepare("UPDATE durable_plan_meta SET title = ?, summary = ?, updated_at = ? WHERE execution_id = ?").run(title, summary, timestamp, current.id);
      this.db.prepare("UPDATE durable_executions SET goal = ?, status = 'planned', current_plan_version = ?, version = version + 1, updated_at = ?, terminal_at = NULL, waiting_kind = NULL, waiting_reason = NULL WHERE id = ?").run(title, version, timestamp, current.id);
      this.db.exec("COMMIT"); this.notify();
      return this.getById(current.id)!;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  /**
   * Deletes a stopped plan and all of its aggregate records. Generated files and
   * external side effects are intentionally untouched. A tombstone keeps the
   * stable id so a stale chat card can report that the plan was deleted.
   */
  deletePlan(input: { executionId: string; ownerId: string; expectedVersion?: number; now?: Date }): boolean {
    const executionId = text(input.executionId);
    if (!executionId) return false;
    const timestamp = nowIso(input.now);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT * FROM durable_executions WHERE id = ?").get(executionId) as unknown as ExecutionRow | undefined;
      if (!row) {
        this.db.exec("COMMIT"); this.notify();
        return false;
      }
      if (text(input.ownerId) && row.owner_id !== text(input.ownerId)) throw new DurableExecutionNotFoundError(executionId);
      if (input.expectedVersion !== undefined) this.assertVersion(row, input.expectedVersion);
      // Active attempts must settle before their ledger can be deleted.
      if (["queued", "running", "verifying"].includes(row.status)) {
        throw new DurableExecutionTransitionError(row.status, "cancelled");
      }
      {
        const pendingApproval = this.db.prepare("SELECT 1 AS found FROM durable_approval_requests WHERE execution_id = ? AND status = 'pending' LIMIT 1").get(executionId) as { found?: number } | undefined;
        if (Number(pendingApproval?.found ?? 0) === 1) {
          throw new DurableExecutionTransitionError(row.status, "cancelled");
        }
      }
      this.db.prepare("INSERT OR REPLACE INTO durable_plan_tombstones (execution_id, owner_id, title, deleted_at) VALUES (?, ?, ?, ?)")
        .run(executionId, row.owner_id, this.getPlanMeta(executionId)?.title ?? row.goal, timestamp);
      releaseProjectSlotInTransaction(this.db, executionId, input.now);
      this.db.prepare("DELETE FROM durable_executions WHERE id = ?").run(executionId);
      this.db.exec("COMMIT"); this.notify();
      return true;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getPlanTombstone(executionId: string): { executionId: string; ownerId: string; title: string; deletedAt: string } | null {
    const row = this.db.prepare("SELECT * FROM durable_plan_tombstones WHERE execution_id = ?").get(text(executionId)) as unknown as TombstoneRow | undefined;
    return row ? { executionId: row.execution_id, ownerId: row.owner_id, title: row.title, deletedAt: row.deleted_at } : null;
  }

  private writePlanContentInTransaction(
    executionId: string,
    planVersion: number,
    tasks: NormalizedPlanTask[],
    criteria: PlanCriterionInput[],
    createdAt: string
  ): void {
    const insertStep = this.db.prepare(`
      INSERT INTO durable_steps (
        id, execution_id, plan_version, step_index, title, description, status,
        side_effect_class, idempotency_key, input_summary, output_summary, output_ref,
        evidence_summary, attempt_count, started_at, completed_at, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, NULL, NULL, NULL, 0, NULL, NULL, NULL, ?, ?)
    `);
    const insertTask = this.db.prepare("INSERT INTO durable_tasks (id, execution_id, plan_version, task_index, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    const insertTaskStep = this.db.prepare("INSERT INTO durable_task_steps (execution_id, plan_version, task_id, step_id, position) VALUES (?, ?, ?, ?, ?)");
    const insertCriterion = this.db.prepare(`
      INSERT INTO durable_acceptance_criteria (
        id, execution_id, plan_version, description, required, checker_type, checker_key,
        author, result, evidence_ref_id, user_edited, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unproven', NULL, ?, ?, ?)
    `);
    let stepIndex = 0;
    tasks.forEach((task, taskIndex) => {
      insertTask.run(task.id, executionId, planVersion, taskIndex, task.title, task.description, createdAt, createdAt);
      task.steps.forEach((step, position) => {
        insertStep.run(
          step.id, executionId, planVersion, stepIndex, step.title, step.description,
          step.sideEffectClass, step.idempotencyKey ?? null, step.inputSummary ?? null, createdAt, createdAt
        );
        this.insertStepRule(executionId, planVersion, step.id, step.verification, createdAt);
        insertTaskStep.run(executionId, planVersion, task.id, step.id, position);
        stepIndex += 1;
      });
    });
    criteria.forEach((criterion) => insertCriterion.run(
      criterion.id ?? id("criterion"), executionId, planVersion, criterion.description,
      criterion.required !== false ? 1 : 0, criterion.checkerType ?? (criterion.checkerKey ? "deterministic" : "subjective"),
      criterion.checkerKey ?? null, criterion.author ?? "model", criterion.author === "user" ? 1 : 0, createdAt, createdAt
    ));
  }

  transitionStatus(
    idValue: string,
    expectedVersion: number,
    nextStatus: DurableExecutionStatus,
    patch: { waitingKind?: DurableExecution["waitingKind"]; waitingReason?: string; nextRunAt?: string; lastError?: string } = {}
  ): DurableExecution {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const next = this.transitionStatusInTransaction(idValue, expectedVersion, nextStatus, patch);
      this.db.exec("COMMIT"); this.notify();
      return next;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  pause(idValue: string, expectedVersion: number, reason = "Paused by user."): DurableExecution {
    return this.transitionStatus(idValue, expectedVersion, "paused", { waitingReason: reason });
  }

  resume(idValue: string, expectedVersion: number): DurableExecution {
    return this.transitionStatus(idValue, expectedVersion, "queued", { waitingReason: undefined });
  }

  cancel(idValue: string, expectedVersion: number, reason = "Cancelled by user."): DurableExecution {
    return this.transitionStatus(idValue, expectedVersion, "cancelled", { lastError: reason });
  }

  runControlAction(input: DurableControlAction): DurableExecution {
    const actionId = text(input.actionId);
    if (!actionId) throw new Error("actionId is required.");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.db.prepare("SELECT action, result_json FROM durable_action_receipts WHERE action_id = ? AND execution_id = ?").get(actionId, input.executionId) as { action: string; result_json: string } | undefined;
      if (existing) {
        if (existing.action !== input.action) throw new Error(`Action ID already used for ${existing.action}.`);
        const replayed = parseJson<DurableExecution | null>(existing.result_json, null);
        if (!replayed) throw new Error(`Action receipt is invalid: ${actionId}`);
        this.db.exec("COMMIT"); this.notify();
        return replayed;
      }

      const next = input.action === "pause"
        ? this.transitionStatusInTransaction(input.executionId, input.expectedVersion, "paused", { waitingReason: input.reason ?? "Paused by user." })
        : input.action === "resume"
          ? this.transitionStatusInTransaction(input.executionId, input.expectedVersion, "queued", { waitingReason: undefined })
            : input.action === "cancel"
              ? this.transitionStatusInTransaction(input.executionId, input.expectedVersion, "cancelled", { lastError: input.reason ?? "Cancelled by user." })
              : input.action === "answer_decision"
                ? this.answerDecisionInTransaction(input)
                : this.resolveApprovalInTransaction(input);
      this.db.prepare("INSERT INTO durable_action_receipts (action_id, execution_id, action, result_json, created_at) VALUES (?, ?, ?, ?, ?)").run(
        actionId, input.executionId, input.action, JSON.stringify(next), nowIso(input.now)
      );
      this.db.exec("COMMIT"); this.notify();
      return next;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private assertPlanApproval(current: ExecutionRow): void {
    if (current.activation_reason !== "plan") return;
    const binding = this.getPlanBinding(current.id);
    if (!binding || binding.approvedVersion !== current.current_plan_version) throw new Error("The current plan version requires owner approval.");
  }

  getPlanInput(executionId: string): import("../plans/input.js").PlanInputSnapshot | undefined {
    const row = this.db.prepare("SELECT input_json FROM durable_plan_inputs WHERE execution_id = ?").get(executionId) as { input_json: string } | undefined;
    return row ? JSON.parse(row.input_json) : undefined;
  }

  claimAttempt(input: ClaimAttemptInput): ClaimedAttempt {
    const now = input.now ?? new Date();
    const startedAt = nowIso(now);
    const leaseDurationMs = Math.max(1000, Math.round(input.leaseDurationMs));
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      if (Number(current.engine_version ?? DURABLE_ENGINE_VERSION) > DURABLE_ENGINE_VERSION) {
        throw new DurableExecutionEngineVersionError(current.id, Number(current.engine_version), DURABLE_ENGINE_VERSION);
      }
      this.assertPlanApproval(current);
      if (TERMINAL_STATUSES.has(current.status) || current.status === "paused" || current.status === "waiting_for_user" || current.status === "waiting_for_approval") {
        throw new DurableExecutionTransitionError(current.status, "running");
      }
      const leaseExpires = Date.parse(current.lease_expires_at ?? "");
      const activeLease = ACTIVE_LEASE_STATUSES.has(current.status) && current.lease_owner_id && Number.isFinite(leaseExpires) && leaseExpires > now.getTime();
      if (activeLease) throw new DurableExecutionLeaseError(input.executionId);
      if (ACTIVE_LEASE_STATUSES.has(current.status) && current.lease_owner_id) {
        this.db.prepare("UPDATE durable_attempts SET status = 'interrupted', finished_at = ?, end_reason = 'lease_expired' WHERE execution_id = ? AND status = 'running'").run(startedAt, input.executionId);
      }
      // Once no active lease exists, any step still marked `running` belongs to
      // an interrupted prior attempt; normalize it to `uncertain` so the newly
      // claimed attempt can safely resume it without hitting "Step cannot start from running".
      this.db.prepare("UPDATE durable_steps SET status = 'uncertain', updated_at = ? WHERE execution_id = ? AND status = 'running'").run(startedAt, input.executionId);
      const countTowardsAttemptBudget = input.countTowardsAttemptBudget !== false;
      if (countTowardsAttemptBudget) {
        if (current.budget_attempt_limit && current.attempts_used >= current.budget_attempt_limit) {
          throw new DurableExecutionBudgetError(input.executionId, "attempt limit");
        }
        if (current.budget_token_limit && current.tokens_used >= current.budget_token_limit) {
          throw new DurableExecutionBudgetError(input.executionId, "token limit");
        }
        if (current.budget_lifetime_days && Date.parse(current.created_at) + current.budget_lifetime_days * 86400000 <= now.getTime()) {
          throw new DurableExecutionBudgetError(input.executionId, "lifetime limit");
        }
      }
      // A kanban task claims its Project advance slot in the same transaction
      // as the attempt: either the round starts with the slot held, or it does
      // not start at all.
      if (input.projectKey) {
        this.kanban.acquireProjectSlotInTransaction(input.executionId, input.projectKey, now);
      }
      const attemptId = id("attempt");
      const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs).toISOString();
      const nextStatus: DurableExecutionStatus = current.status === "queued" || current.status === "planned" || current.status === "recovery_required" ? "running" : current.status;
      this.db.prepare(`
        INSERT INTO durable_attempts (id, execution_id, owner_id, run_id, context_session_id, plan_version, status, started_at, finished_at, end_reason, tokens_used)
        VALUES (?, ?, ?, ?, ?, ?, 'running', ?, NULL, NULL, 0)
      `).run(attemptId, input.executionId, current.owner_id, input.runId, input.contextSessionId, current.current_plan_version, startedAt);
      this.db.prepare(`
        UPDATE durable_executions
        SET status = ?, version = version + 1, lease_owner_id = ?, lease_expires_at = ?,
            attempts_used = attempts_used + ?, started_at = COALESCE(started_at, ?),
            updated_at = ?, waiting_kind = NULL, waiting_reason = NULL, next_run_at = NULL, last_error = NULL
        WHERE id = ? AND version = ?
      `).run(nextStatus, input.processOwnerId, leaseExpiresAt, countTowardsAttemptBudget ? 1 : 0, startedAt, startedAt, input.executionId, input.expectedVersion);
      // The attempt about to run consumes this execution version; any pending
      // trigger for an older version can never make progress.
      discardPendingWakeupsInTransaction(this.db, input.executionId, "attempt_claimed", now);
      const execution = rowToExecution(this.requireRow(input.executionId));
      const attempt = rowToAttempt(this.db.prepare("SELECT * FROM durable_attempts WHERE id = ?").get(attemptId) as unknown as AttemptRow);
      this.db.exec("COMMIT"); this.notify();
      return { execution, attempt };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  heartbeat(executionId: string, processOwnerId: string, leaseDurationMs: number, now = new Date()): boolean {
    const timestamp = nowIso(now);
    const expires = new Date(now.getTime() + Math.max(1000, Math.round(leaseDurationMs))).toISOString();
    const result = this.db.prepare(`UPDATE durable_executions SET lease_expires_at = ?, updated_at = ? WHERE id = ? AND lease_owner_id = ? AND status IN ('running', 'verifying')`).run(expires, timestamp, executionId, processOwnerId);
    return Number(result.changes ?? 0) > 0;
  }

  setAttemptContextSession(executionId: string, attemptId: string, processOwnerId: string, contextSessionId: string): boolean {
    const result = this.db.prepare(`
      UPDATE durable_attempts
      SET context_session_id = ?
      WHERE id = ? AND execution_id = ? AND status = 'running'
        AND EXISTS (
          SELECT 1 FROM durable_executions
          WHERE id = ? AND lease_owner_id = ? AND status IN ('running', 'verifying')
        )
    `).run(String(contextSessionId).trim(), attemptId, executionId, executionId, processOwnerId);
    return Number(result.changes ?? 0) > 0;
  }

  deferQueued(executionId: string, expectedVersion: number, delayMs = 1000, now = new Date()): DurableExecution {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(executionId);
      this.assertVersion(current, expectedVersion);
      if (current.status !== "queued") throw new DurableExecutionTransitionError(current.status, "queued");
      const timestamp = nowIso(now);
      const nextRunAt = new Date(now.getTime() + Math.max(250, Math.round(delayMs))).toISOString();
      this.db.prepare("UPDATE durable_executions SET version = version + 1, next_run_at = ?, updated_at = ?, last_error = NULL WHERE id = ? AND version = ?").run(nextRunAt, timestamp, executionId, expectedVersion);
      enqueueWakeupInTransaction(this.db, {
        executionId,
        expectedVersion: Number(expectedVersion) + 1,
        reason: "capacity",
        runAt: new Date(nextRunAt)
      }, now);
      const next = rowToExecution(this.requireRow(executionId));
      this.db.exec("COMMIT"); this.notify();
      return next;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Parks a queued kanban task whose Project advance slot is held: it stays
   * queued without a wakeup and shows what blocks it. The holder's terminal
   * settlement releases the slot in the same transaction and wakes the oldest
   * queued task, so polling (and version churn) would only burn writes.
   */
  parkQueuedForProjectSlot(executionId: string, expectedVersion: number, holderExecutionId: string, now = new Date()): DurableExecution {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(executionId);
      this.assertVersion(current, expectedVersion);
      if (current.status !== "queued") throw new DurableExecutionTransitionError(current.status, "queued");
      const timestamp = nowIso(now);
      this.db.prepare("UPDATE durable_executions SET version = version + 1, next_run_at = NULL, waiting_kind = NULL, waiting_reason = ?, updated_at = ? WHERE id = ? AND version = ?")
        .run(`等待同 Project 推进位（${holderExecutionId}）`, timestamp, executionId, expectedVersion);
      const next = rowToExecution(this.requireRow(executionId));
      this.db.exec("COMMIT"); this.notify();
      return next;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  finishAttempt(input: FinishAttemptInput): DurableExecution {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      const attempt = this.db.prepare("SELECT * FROM durable_attempts WHERE id = ? AND execution_id = ? AND status = 'running'").get(input.attemptId, input.executionId) as AttemptRow | undefined;
      if (!attempt) throw new Error(`Running attempt not found: ${input.attemptId}`);
      this.assertTransition(current.status, input.nextExecutionStatus);
      const timestamp = nowIso(input.now);
      const waitingKind = input.waitingKind
        ?? (input.nextExecutionStatus === "waiting_for_user" ? "user" : input.nextExecutionStatus === "waiting_for_approval" ? "approval" : input.nextExecutionStatus === "recovery_required" ? "recovery" : undefined);
      const waitingReason = waitingKind ? input.reason ?? null : null;
      const lastError = ["failed", "recovery_required", "partial"].includes(input.nextExecutionStatus)
        ? input.reason ?? null
        : null;
      this.db.prepare("UPDATE durable_attempts SET status = ?, finished_at = ?, end_reason = ?, tokens_used = ? WHERE id = ?").run(input.status, timestamp, input.reason ?? null, Math.max(0, Math.round(input.tokensUsed ?? 0)), input.attemptId);
      if (["recovery_required", "paused", "failed", "cancelled"].includes(input.nextExecutionStatus)) {
        this.db.prepare("UPDATE durable_steps SET status = 'uncertain', updated_at = ? WHERE execution_id = ? AND status = 'running'").run(timestamp, input.executionId);
      }
      // An attempt that is not parked on an approval can no longer answer one.
      // Leaving these pending produced zombie cards after a pause/crash that
      // failed at resolve time ("no longer pending") because the in-memory
      // broker request was gone.
      if (input.nextExecutionStatus !== "waiting_for_approval") {
        this.expireAttemptApprovals(input.executionId, timestamp, input.attemptId);
      }
      this.db.prepare(`UPDATE durable_executions SET status = ?, version = version + 1, lease_owner_id = NULL, lease_expires_at = NULL, tokens_used = tokens_used + ?, updated_at = ?, terminal_at = ?, waiting_kind = ?, waiting_reason = ?, last_error = ? WHERE id = ? AND version = ?`).run(
        input.nextExecutionStatus, Math.max(0, Math.round(input.tokensUsed ?? 0)), timestamp,
        TERMINAL_STATUSES.has(input.nextExecutionStatus) ? timestamp : null,
        waitingKind ?? null, waitingReason, lastError, input.executionId, input.expectedVersion
      );
      // Same transaction as the state change: the next step can never be
      // committed as runnable without the row that will actually run it.
      const advancedVersion = input.expectedVersion + 1;
      if (input.nextExecutionStatus === "queued") {
        enqueueWakeupInTransaction(this.db, {
          executionId: input.executionId,
          expectedVersion: advancedVersion,
          reason: input.wakeupReason ?? "advance",
          ...(input.nextRunAt ? { runAt: input.nextRunAt } : {})
        }, input.now);
      } else if (input.nextExecutionStatus === "verifying") {
        enqueueWakeupInTransaction(this.db, {
          executionId: input.executionId,
          expectedVersion: advancedVersion,
          reason: "verify"
        }, input.now);
      } else {
        discardPendingWakeupsInTransaction(this.db, input.executionId, `execution_${input.nextExecutionStatus}`, input.now);
      }
      if (input.kanban) {
        if (input.kanban.consumeInputs !== false) {
          this.kanban.consumeInputsInTransaction(input.executionId, input.kanban.round, input.kanban.consumeInputIds);
        }
        if (input.kanban.checklist?.length) {
          this.kanban.applyChecklistInTransaction(input.executionId, input.kanban.round, input.kanban.checklist);
        }
        this.kanban.applyRoundSettlementInTransaction({
          executionId: input.executionId,
          round: input.kanban.round,
          usageGap: input.kanban.usageGap,
          ...(input.kanban.handoff ? { handoff: input.kanban.handoff } : {}),
          ...(input.kanban.retry ? { retry: input.kanban.retry } : {})
        });
      }
      // Spec L169: the Project slot stays held through waiting, paused and
      // retry states; only Done or cancelled releases it and wakes the next
      // queued task on the same Project.
      if (input.nextExecutionStatus === "completed" || input.nextExecutionStatus === "cancelled") {
        releaseProjectSlotInTransaction(this.db, input.executionId, input.now);
      }
      const execution = rowToExecution(this.requireRow(input.executionId));
      this.db.exec("COMMIT"); this.notify();
      return execution;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  recordAcceptanceResult(input: RecordAcceptanceResultInput): AcceptanceCriterion {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      const criterion = this.db.prepare("SELECT * FROM durable_acceptance_criteria WHERE id = ? AND execution_id = ?").get(input.criterionId, input.executionId) as CriterionRow | undefined;
      if (!criterion) throw new Error(`Acceptance criterion not found: ${input.criterionId}`);
      if (criterion.user_edited) {
        this.db.exec("COMMIT"); this.notify();
        return rowToCriterion(criterion);
      }
      const timestamp = nowIso(input.now);
      this.db.prepare("UPDATE durable_acceptance_criteria SET result = ?, evidence_ref_id = ?, updated_at = ? WHERE id = ? AND execution_id = ?").run(
        input.result,
        input.evidenceRefId ?? null,
        timestamp,
        input.criterionId,
        input.executionId
      );
      this.bumpExecution(input.executionId, input.expectedVersion, timestamp);
      const next = this.db.prepare("SELECT * FROM durable_acceptance_criteria WHERE id = ? AND execution_id = ?").get(input.criterionId, input.executionId) as unknown as CriterionRow;
      this.db.exec("COMMIT"); this.notify();
      return rowToCriterion(next);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Recover attempts that cannot still be running. Only an expired lease held
   * by another process is evidence of a dead executor: a second process that
   * starts while the first is mid-step must not kill that step.
   */
  reconcileOrphanedAttempts(processOwnerId: string, now = new Date()): number {
    const timestamp = nowIso(now);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db.prepare(`
        SELECT * FROM durable_executions
        WHERE status IN ('running', 'verifying')
          AND lease_owner_id IS NOT NULL
          AND lease_owner_id != ?
          AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
      `).all(processOwnerId, timestamp) as unknown as ExecutionRow[];
      for (const row of rows) this.reclaimAttemptInTransaction(row, timestamp, "service_restarted");
      this.db.exec("COMMIT");
      if (rows.length > 0) this.notify();
      return rows.length;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Graceful shutdown: give our own leases back immediately so a restart does
   * not have to wait for them to expire. In-flight work becomes uncertain, not
   * silently complete, because the external side effect may or may not have
   * landed before the process stopped.
   */
  releaseOwnedAttempts(processOwnerId: string, now = new Date()): number {
    const timestamp = nowIso(now);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db.prepare(`
        SELECT * FROM durable_executions
        WHERE status IN ('running', 'verifying') AND lease_owner_id = ?
      `).all(processOwnerId) as unknown as ExecutionRow[];
      for (const row of rows) this.reclaimAttemptInTransaction(row, timestamp, "service_stopped");
      this.db.exec("COMMIT"); this.notify();
      return rows.length;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private reclaimAttemptInTransaction(row: ExecutionRow, timestamp: string, endReason: string): void {
    const isVerifying = row.status === "verifying";
    const control = this.getControlRequest(row.id);
    if (!isVerifying) {
      this.db.prepare("UPDATE durable_steps SET status = 'uncertain', updated_at = ? WHERE execution_id = ? AND status = 'running'").run(timestamp, row.id);
    }
    this.db.prepare("UPDATE durable_attempts SET status = 'interrupted', finished_at = ?, end_reason = ? WHERE execution_id = ? AND status = 'running'").run(timestamp, isVerifying ? "verification_interrupted" : endReason, row.id);
    // Broker requests are in-memory, so a restart makes every pending
    // approval unanswerable. Expire them here instead of showing a card
    // whose buttons can only return "no longer pending".
    this.expireAttemptApprovals(row.id, timestamp);
    const nextStatus = control === "pause" ? "paused" : control === "cancel" ? "cancelled" : isVerifying ? "verifying" : "recovery_required";
    this.db.prepare(`UPDATE durable_executions SET status = ?, version = version + 1, lease_owner_id = NULL, lease_expires_at = NULL, waiting_kind = ?, waiting_reason = ?, last_error = ?, updated_at = ? WHERE id = ? AND version = ?`).run(
      nextStatus,
      control || isVerifying ? null : "recovery",
      control || isVerifying ? null : "An active step has uncertain external state.",
      isVerifying ? "Verification was interrupted and will be recomputed." : "An active step has uncertain external state.",
      timestamp, row.id, row.version
    );
    if (control) {
      this.db.prepare("DELETE FROM durable_execution_controls WHERE execution_id = ?").run(row.id);
      if (control === "cancel") this.db.prepare("UPDATE durable_executions SET terminal_at = ? WHERE id = ?").run(timestamp, row.id);
    }
    const advancedVersion = Number(row.version) + 1;
    if (nextStatus === "verifying") {
      enqueueWakeupInTransaction(this.db, { executionId: row.id, expectedVersion: advancedVersion, reason: "verify" });
    } else if (nextStatus === "recovery_required") {
      enqueueWakeupInTransaction(this.db, { executionId: row.id, expectedVersion: advancedVersion, reason: "resume" });
    } else {
      discardPendingWakeupsInTransaction(this.db, row.id, `execution_${nextStatus}`);
    }
  }

  markStepRunning(executionId: string, stepId: string, expectedVersion: number, processOwnerId: string, now = new Date()): ExecutionStep {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(executionId);
      this.assertVersion(current, expectedVersion);
      this.assertLease(current, processOwnerId);
      const step = this.requireStep(executionId, stepId);
      if (step.status !== "pending" && step.status !== "uncertain") throw new Error(`Step cannot start from ${step.status}`);
      const timestamp = nowIso(now);
      this.db.prepare("UPDATE durable_steps SET status = 'running', attempt_count = attempt_count + 1, started_at = ?, completed_at = NULL, last_error = NULL, updated_at = ? WHERE id = ? AND execution_id = ?").run(timestamp, timestamp, stepId, executionId);
      this.bumpExecution(executionId, expectedVersion, timestamp);
      const next = this.requireStep(executionId, stepId);
      this.db.exec("COMMIT"); this.notify();
      return rowToStep(next);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  completeStep(input: { executionId: string; stepId: string; expectedVersion: number; processOwnerId: string; outputSummary?: string; outputRef?: string; evidenceSummary?: string; now?: Date }): ExecutionStep {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      const step = this.requireStep(input.executionId, input.stepId);
      if (step.status !== "running") throw new Error(`Step cannot complete from ${step.status}`);
      const timestamp = nowIso(input.now);
      this.db.prepare("UPDATE durable_steps SET status = 'completed', output_summary = ?, output_ref = ?, evidence_summary = ?, completed_at = ?, updated_at = ? WHERE id = ? AND execution_id = ?").run(
        text(input.outputSummary) || null, text(input.outputRef) || null, text(input.evidenceSummary) || null, timestamp, timestamp, input.stepId, input.executionId
      );
      this.bumpExecution(input.executionId, input.expectedVersion, timestamp);
      const next = this.requireStep(input.executionId, input.stepId);
      this.db.exec("COMMIT"); this.notify();
      return rowToStep(next);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Records the outcome of a step whose deterministic verification rule failed.
   * A `retry` outcome returns the step to `pending` (keeping its attempt count)
   * so the scheduler can dispatch it again; a `block` outcome fails the step and
   * stops the goal with an explicit verification reason.
   */
  settleStepFailure(input: {
    executionId: string;
    stepId: string;
    expectedVersion: number;
    processOwnerId: string;
    retry: boolean;
    reason: string;
    now?: Date;
  }): ExecutionStep {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      const step = this.requireStep(input.executionId, input.stepId);
      if (step.status !== "running") throw new Error(`Step cannot fail from ${step.status}`);
      const timestamp = nowIso(input.now);
      const reason = text(input.reason, "Step verification failed.");
      this.db.prepare("UPDATE durable_steps SET status = ?, completed_at = NULL, last_error = ?, updated_at = ? WHERE id = ? AND execution_id = ?").run(
        input.retry ? "pending" : "failed", reason, timestamp, input.stepId, input.executionId
      );
      this.bumpExecution(input.executionId, input.expectedVersion, timestamp);
      const next = this.requireStep(input.executionId, input.stepId);
      this.db.exec("COMMIT"); this.notify();
      return rowToStep(next);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  reconcileQueryableStep(input: {
    executionId: string;
    stepId: string;
    expectedVersion: number;
    outcome: "completed" | "not_found";
    summary: string;
    referenceId: string;
    externalId?: string;
    now?: Date;
  }): DurableExecution {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      if (!["recovery_required", "queued"].includes(current.status)) throw new DurableExecutionTransitionError(current.status, "recovery_required");
      const step = this.requireStep(input.executionId, input.stepId);
      if (step.side_effect_class !== "queryable") throw new Error("Only queryable steps can be reconciled by an external probe.");
      const timestamp = nowIso(input.now);
      const summary = text(input.summary, "Queryable recovery probe completed.");
      this.db.prepare("UPDATE durable_steps SET status = ?, output_summary = ?, evidence_summary = ?, output_ref = ?, completed_at = ?, last_error = NULL, updated_at = ? WHERE id = ? AND execution_id = ?").run(
        input.outcome === "completed" ? "completed" : "pending",
        input.outcome === "completed" ? summary : null,
        summary,
        text(input.externalId) || null,
        input.outcome === "completed" ? timestamp : null,
        timestamp,
        input.stepId,
        input.executionId
      );
      this.db.prepare("INSERT INTO durable_evidence_refs (id, execution_id, step_id, attempt_id, reference_type, reference_id, summary, status, unavailable_reason, created_at) VALUES (?, ?, ?, NULL, 'durable-queryable-probe', ?, ?, 'available', NULL, ?)").run(
        id("evidence"), input.executionId, input.stepId, text(input.referenceId, "queryable-probe"), summary, timestamp
      );
      const intent = this.db.prepare("SELECT * FROM durable_side_effects WHERE execution_id = ? AND step_id = ? AND phase = 'intent' ORDER BY created_at DESC LIMIT 1").get(input.executionId, input.stepId) as SideEffectRow | undefined;
      if (input.outcome === "completed" && intent) {
        this.db.prepare(`INSERT OR IGNORE INTO durable_side_effects (
          id, execution_id, step_id, attempt_id, phase, side_effect_class,
          idempotency_key, target_summary, content_summary, external_id, payload_json, created_at
        ) VALUES (?, ?, ?, ?, 'receipt', 'queryable', ?, ?, ?, ?, ?, ?)`).run(
          id("side-effect-receipt"), input.executionId, input.stepId, intent.attempt_id,
          intent.idempotency_key, intent.target_summary, summary, text(input.externalId) || null,
          JSON.stringify({ source: "queryable_probe", referenceId: input.referenceId }), timestamp
        );
      }
      this.bumpExecution(input.executionId, input.expectedVersion, timestamp);
      const next = rowToExecution(this.requireRow(input.executionId));
      this.db.exec("COMMIT"); this.notify();
      return next;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  recordSideEffectIntent(input: SideEffectInput): SideEffectRecord {
    return this.recordSideEffect(input, "intent");
  }

  recordSideEffectReceipt(input: SideEffectInput): SideEffectRecord {
    return this.recordSideEffect(input, "receipt");
  }

  private recordSideEffect(input: SideEffectInput, phase: SideEffectRecord["phase"]): SideEffectRecord {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      this.requireStep(input.executionId, input.stepId);
      const existing = this.db.prepare("SELECT * FROM durable_side_effects WHERE execution_id = ? AND step_id = ? AND phase = ? AND idempotency_key = ?").get(input.executionId, input.stepId, phase, text(input.idempotencyKey)) as SideEffectRow | undefined;
      if (existing) {
        this.db.exec("COMMIT"); this.notify();
        return rowToSideEffect(existing);
      }
      const timestamp = nowIso(input.now);
      const recordId = id(`side-effect-${phase}`);
      this.db.prepare(`INSERT INTO durable_side_effects (id, execution_id, step_id, attempt_id, phase, side_effect_class, idempotency_key, target_summary, content_summary, external_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        recordId, input.executionId, input.stepId, input.attemptId ?? null, phase, input.sideEffectClass,
        text(input.idempotencyKey), text(input.targetSummary), text(input.contentSummary), text(input.externalId) || null,
        input.payload === undefined ? null : JSON.stringify(input.payload), timestamp
      );
      this.bumpExecution(input.executionId, input.expectedVersion, timestamp);
      const record = this.db.prepare("SELECT * FROM durable_side_effects WHERE id = ?").get(recordId) as unknown as SideEffectRow;
      this.db.exec("COMMIT"); this.notify();
      return rowToSideEffect(record);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  openDecision(input: { executionId: string; question: string; options: string[]; expectedVersion: number; processOwnerId: string; planVersion?: number; now?: Date }): DecisionRequest {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      const question = text(input.question);
      const options = input.options.map((option) => text(option)).filter(Boolean);
      if (!question || options.length === 0) throw new Error("Decision question and options are required.");
      const timestamp = nowIso(input.now);
      const decisionId = id("decision");
      this.db.prepare("INSERT INTO durable_decisions (id, execution_id, plan_version, question, options_json, status, answer, answered_by, created_at, answered_at) VALUES (?, ?, ?, ?, ?, 'open', NULL, NULL, ?, NULL)").run(decisionId, input.executionId, input.planVersion ?? current.current_plan_version, question, JSON.stringify(options), timestamp);
      this.db.prepare("UPDATE durable_attempts SET status = 'waiting', finished_at = ?, end_reason = 'waiting_for_user' WHERE execution_id = ? AND status = 'running'").run(timestamp, input.executionId);
      this.db.prepare("UPDATE durable_executions SET status = 'waiting_for_user', version = version + 1, lease_owner_id = NULL, lease_expires_at = NULL, waiting_kind = 'user', waiting_reason = ?, updated_at = ? WHERE id = ? AND version = ?").run(question, timestamp, input.executionId, input.expectedVersion);
      discardPendingWakeupsInTransaction(this.db, input.executionId, "waiting_for_user", input.now);
      const row = this.db.prepare("SELECT * FROM durable_decisions WHERE id = ?").get(decisionId) as unknown as DecisionRow;
      this.db.exec("COMMIT"); this.notify();
      return rowToDecision(row);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  openRecoveryDecision(input: { executionId: string; question: string; options: string[]; expectedVersion: number; planVersion?: number; now?: Date }): DecisionRequest {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      if (!["recovery_required", "queued"].includes(current.status)) throw new DurableExecutionTransitionError(current.status, "waiting_for_user");
      const question = text(input.question);
      const options = input.options.map((option) => text(option)).filter(Boolean);
      if (!question || options.length === 0) throw new Error("Decision question and options are required.");
      const timestamp = nowIso(input.now);
      const decisionId = id("decision");
      this.db.prepare("INSERT INTO durable_decisions (id, execution_id, plan_version, question, options_json, status, answer, answered_by, created_at, answered_at) VALUES (?, ?, ?, ?, ?, 'open', NULL, NULL, ?, NULL)").run(
        decisionId, input.executionId, input.planVersion ?? current.current_plan_version, question, JSON.stringify(options), timestamp
      );
      this.db.prepare("UPDATE durable_executions SET status = 'waiting_for_user', version = version + 1, lease_owner_id = NULL, lease_expires_at = NULL, waiting_kind = 'recovery', waiting_reason = ?, updated_at = ? WHERE id = ? AND version = ?").run(
        question, timestamp, input.executionId, input.expectedVersion
      );
      discardPendingWakeupsInTransaction(this.db, input.executionId, "waiting_for_recovery_decision", input.now);
      const row = this.db.prepare("SELECT * FROM durable_decisions WHERE id = ?").get(decisionId) as unknown as DecisionRow;
      this.db.exec("COMMIT"); this.notify();
      return rowToDecision(row);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  answerDecision(input: { executionId: string; decisionId: string; answer: string; answeredBy: string; expectedVersion: number; now?: Date }): DurableExecution {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const next = this.answerDecisionInTransaction(input);
      this.db.exec("COMMIT"); this.notify();
      return next;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  recordApprovalRequest(input: {
    executionId: string;
    attemptId: string;
    expectedVersion: number;
    processOwnerId: string;
    requestId: string;
    backend: "approval_broker" | "host_bash";
    actionKey: string;
    toolId: string;
    title: string;
    summary: string;
    options: string[];
    now?: Date;
  }): DurableApprovalRequest {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      const existing = this.db.prepare("SELECT * FROM durable_approval_requests WHERE execution_id = ? AND request_id = ?").get(input.executionId, text(input.requestId)) as ApprovalRow | undefined;
      if (existing) {
        this.db.exec("COMMIT"); this.notify();
        return rowToApproval(existing);
      }
      const previous = this.db.prepare("SELECT COALESCE(MAX(repeat_count), 0) AS repeat_count FROM durable_approval_requests WHERE execution_id = ? AND action_key = ?").get(input.executionId, text(input.actionKey)) as { repeat_count: number };
      const timestamp = nowIso(input.now);
      const approvalId = id("approval");
      this.db.prepare(`
        INSERT INTO durable_approval_requests (
          id, execution_id, attempt_id, request_id, backend, action_key, tool_id, title,
          summary, options_json, status, repeat_count, requested_at, resolved_at, selected_scope
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL, NULL)
      `).run(
        approvalId,
        input.executionId,
        input.attemptId,
        text(input.requestId),
        input.backend,
        text(input.actionKey),
        text(input.toolId),
        text(input.title, "Approval required"),
        text(input.summary, "A controlled action needs your approval."),
        JSON.stringify(input.options.map((option) => text(option)).filter(Boolean)),
        Math.max(1, Number(previous.repeat_count ?? 0) + 1),
        timestamp
      );
      this.bumpExecution(input.executionId, input.expectedVersion, timestamp);
      const row = this.db.prepare("SELECT * FROM durable_approval_requests WHERE id = ?").get(approvalId) as unknown as ApprovalRow;
      this.db.exec("COMMIT"); this.notify();
      return rowToApproval(row);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  consumeApprovedApproval(input: {
    executionId: string;
    approvalId: string;
    expectedVersion: number;
    processOwnerId: string;
  }): DurableApprovalRequest | null {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.requireRow(input.executionId);
      this.assertVersion(current, input.expectedVersion);
      this.assertLease(current, input.processOwnerId);
      const approval = this.db.prepare("SELECT * FROM durable_approval_requests WHERE id = ? AND execution_id = ?").get(input.approvalId, input.executionId) as ApprovalRow | undefined;
      if (!approval || approval.status !== "approved") {
        this.db.exec("COMMIT"); this.notify();
        return null;
      }
      const scope = approval.selected_scope ?? "once";
      if (scope === "once") {
        // A one-time approval is consumed before the handler starts. If the
        // process dies after this point, recovery asks again instead of
        // replaying an approved external action.
        const timestamp = new Date().toISOString();
        this.db.prepare("UPDATE durable_approval_requests SET status = 'expired' WHERE id = ? AND status = 'approved'").run(input.approvalId);
        this.bumpExecution(input.executionId, input.expectedVersion, timestamp);
      }
      const row = this.db.prepare("SELECT * FROM durable_approval_requests WHERE id = ?").get(input.approvalId) as unknown as ApprovalRow;
      this.db.exec("COMMIT"); this.notify();
      return rowToApproval(row);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private resolveApprovalInTransaction(input: Extract<DurableControlAction, { action: "resolve_approval" }>): DurableExecution {
    const current = this.requireRow(input.executionId);
    this.assertVersion(current, input.expectedVersion);
    if (current.status !== "waiting_for_approval") throw new DurableExecutionTransitionError(current.status, "queued");
    const approval = this.db.prepare("SELECT * FROM durable_approval_requests WHERE id = ? AND execution_id = ?").get(input.approvalId, input.executionId) as ApprovalRow | undefined;
    if (!approval) throw new Error(`Approval request not found: ${input.approvalId}`);
    if (approval.status !== "pending") return rowToExecution(current);
    const timestamp = nowIso(input.now);
    // Kanban tasks (spec story 65): a rejection only blocks this operation -
    // the executor gets the feedback as a pending input and looks for an
    // authorized alternative instead of the task failing outright.
    const kanbanTask = this.kanban.getTask(input.executionId);
    const nextStatus = input.status === "approved" || kanbanTask
      ? "queued"
      : "failed";
    const reason = input.status === "approved"
      ? null
      : input.status === "expired" ? "The approval request expired." : "The approval request was rejected.";
    this.db.prepare("UPDATE durable_approval_requests SET status = ?, selected_scope = ?, resolved_at = ? WHERE id = ? AND status = 'pending'").run(
      input.status,
      text(input.selectedScope) || null,
      timestamp,
      input.approvalId
    );
    if (input.status === "approved") {
      // Approval resumes the suspended step in a new attempt; the old attempt
      // no longer owns a running step once its approval has been resolved.
      this.db.prepare("UPDATE durable_steps SET status = 'pending', updated_at = ? WHERE execution_id = ? AND plan_version = ? AND status = 'running'").run(
        timestamp, input.executionId, current.current_plan_version
      );
    } else if (kanbanTask) {
      // The rejection feedback joins the next briefing through the input
      // channel so the executor can look for an authorized alternative.
      this.db.prepare("INSERT INTO durable_kanban_inputs (input_id, execution_id, text, created_at, consumed_round) VALUES (?, ?, ?, ?, NULL)")
        .run(id("input"), input.executionId, `${input.status === "expired" ? "审批已过期" : "审批被拒绝"}：「${approval.title}」不会被执行；请改用已授权的替代方案或暂停等待处理，不要重复申请同一被拒操作。`, timestamp);
    }
    this.db.prepare(`
      UPDATE durable_executions
      SET status = ?, version = version + 1, lease_owner_id = NULL, lease_expires_at = NULL,
          waiting_kind = NULL, waiting_reason = NULL, next_run_at = NULL, last_error = ?,
          terminal_at = ?, updated_at = ?
      WHERE id = ? AND version = ?
    `).run(
      nextStatus,
      reason,
      nextStatus === "failed" ? timestamp : null,
      timestamp,
      input.executionId,
      input.expectedVersion
    );
    if (nextStatus === "queued") {
      enqueueWakeupInTransaction(this.db, {
        executionId: input.executionId,
        expectedVersion: Number(input.expectedVersion) + 1,
        reason: "resume"
      }, input.now);
    } else {
      discardPendingWakeupsInTransaction(this.db, input.executionId, `execution_${nextStatus}`, input.now);
    }
    return rowToExecution(this.requireRow(input.executionId));
  }

  addEvidence(input: { executionId: string; stepId?: string; attemptId?: string; referenceType: string; referenceId: string; summary: string; now?: Date }): EvidenceRef {
    const timestamp = nowIso(input.now);
    const evidenceId = id("evidence");
    this.db.prepare("INSERT INTO durable_evidence_refs (id, execution_id, step_id, attempt_id, reference_type, reference_id, summary, status, unavailable_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'available', NULL, ?)").run(
      evidenceId, input.executionId, input.stepId ?? null, input.attemptId ?? null, text(input.referenceType), text(input.referenceId), text(input.summary), timestamp
    );
    return rowToEvidence(this.db.prepare("SELECT * FROM durable_evidence_refs WHERE id = ?").get(evidenceId) as unknown as EvidenceRow);
  }

  markEvidenceUnavailable(evidenceId: string, reason: string, now = new Date()): boolean {
    const result = this.db.prepare("UPDATE durable_evidence_refs SET status = 'unavailable', unavailable_reason = ? WHERE id = ?").run(text(reason, "Evidence is unavailable."), evidenceId);
    return Number(result.changes ?? 0) > 0;
  }

  getActionReceipt(actionId: string, executionId: string): { action: string; result: unknown } | null {
    const row = this.db.prepare("SELECT action, result_json FROM durable_action_receipts WHERE action_id = ? AND execution_id = ?").get(text(actionId), executionId) as { action: string; result_json: string } | undefined;
    return row ? { action: row.action, result: parseJson(row.result_json, null) } : null;
  }

  saveActionReceipt(actionId: string, executionId: string, action: string, result: unknown, now = new Date()): void {
    this.db.prepare("INSERT OR IGNORE INTO durable_action_receipts (action_id, execution_id, action, result_json, created_at) VALUES (?, ?, ?, ?, ?)").run(
      text(actionId), executionId, text(action), JSON.stringify(result), nowIso(now)
    );
  }

  private transitionStatusInTransaction(
    idValue: string,
    expectedVersion: number,
    nextStatus: DurableExecutionStatus,
    patch: { waitingKind?: DurableExecution["waitingKind"]; waitingReason?: string; nextRunAt?: string; lastError?: string } = {}
  ): DurableExecution {
    const current = this.requireRow(idValue);
    this.assertVersion(current, expectedVersion);
    if (["queued", "running", "verifying"].includes(nextStatus)) this.assertPlanApproval(current);
    if (current.status === "waiting_for_approval" && nextStatus === "queued") {
      throw new DurableExecutionTransitionError(current.status, nextStatus);
    }
    this.assertTransition(current.status, nextStatus);
    const timestamp = new Date().toISOString();
    const leavesActiveLease = ACTIVE_LEASE_STATUSES.has(nextStatus);
    if (!leavesActiveLease) {
      this.db.prepare("UPDATE durable_attempts SET status = 'interrupted', finished_at = ?, end_reason = ? WHERE execution_id = ? AND status = 'running'").run(
        timestamp, patch.lastError ?? patch.waitingReason ?? `execution_${nextStatus}`, idValue
      );
      if (current.status === "running") {
        this.db.prepare("UPDATE durable_steps SET status = 'uncertain', updated_at = ?, last_error = ? WHERE execution_id = ? AND status = 'running'").run(
          timestamp, patch.lastError ?? patch.waitingReason ?? `execution_${nextStatus}`, idValue
        );
      }
    }
    if (nextStatus === "cancelled" || nextStatus === "paused") {
      this.db.prepare("UPDATE durable_approval_requests SET status = 'expired', resolved_at = ? WHERE execution_id = ? AND status = 'pending'").run(timestamp, idValue);
      this.db.prepare("UPDATE durable_decisions SET status = 'cancelled' WHERE execution_id = ? AND status = 'open'").run(idValue);
    }
    if (nextStatus === "queued") {
      // Explicitly resuming/requeueing an execution clears prior terminal step
      // failures so the next attempt can restart them, while keeping `uncertain`
      // steps intact for side-effect recovery review.
      this.db.prepare(`
        UPDATE durable_steps
        SET status = 'pending', last_error = NULL, updated_at = ?
        WHERE execution_id = ? AND plan_version = ? AND status IN ('failed', 'blocked')
      `).run(timestamp, idValue, current.current_plan_version);
    }
    const terminalAt = TERMINAL_STATUSES.has(nextStatus) ? timestamp : null;
    this.db.prepare(`
      UPDATE durable_executions
      SET status = ?, version = version + 1, updated_at = ?, terminal_at = ?,
          lease_owner_id = ?, lease_expires_at = ?,
          waiting_kind = ?, waiting_reason = ?, next_run_at = ?, last_error = ?
      WHERE id = ? AND version = ?
    `).run(
      nextStatus,
      timestamp,
      terminalAt,
      leavesActiveLease ? current.lease_owner_id : null,
      leavesActiveLease ? current.lease_expires_at : null,
      patch.waitingKind ?? null,
      patch.waitingReason ?? null,
      patch.nextRunAt ?? null,
      patch.lastError ?? null,
      idValue,
      expectedVersion
    );
    const advancedVersion = Number(expectedVersion) + 1;
    if (nextStatus === "queued") {
      enqueueWakeupInTransaction(this.db, {
        executionId: idValue,
        expectedVersion: advancedVersion,
        reason: "resume",
        ...(patch.nextRunAt ? { runAt: new Date(patch.nextRunAt) } : {})
      });
    } else if (nextStatus === "verifying") {
      enqueueWakeupInTransaction(this.db, { executionId: idValue, expectedVersion: advancedVersion, reason: "verify" });
    } else {
      discardPendingWakeupsInTransaction(this.db, idValue, `execution_${nextStatus}`);
    }
    if (nextStatus === "cancelled") releaseProjectSlotInTransaction(this.db, idValue);
    return rowToExecution(this.requireRow(idValue));
  }

  private answerDecisionInTransaction(input: { executionId: string; decisionId: string; answer: string; answeredBy: string; expectedVersion: number; now?: Date }): DurableExecution {
    const current = this.requireRow(input.executionId);
    this.assertVersion(current, input.expectedVersion);
    const decision = this.db.prepare("SELECT * FROM durable_decisions WHERE id = ? AND execution_id = ?").get(input.decisionId, input.executionId) as DecisionRow | undefined;
    if (!decision) throw new Error(`Decision not found: ${input.decisionId}`);
    if (decision.status !== "open") return rowToExecution(current);
    this.assertTransition(current.status, "queued");
    const answer = text(input.answer);
    if (!answer || !parseJson<string[]>(decision.options_json, []).includes(answer)) throw new Error("Decision answer is not one of the allowed options.");
    const timestamp = nowIso(input.now);
    this.db.prepare("UPDATE durable_decisions SET status = 'answered', answer = ?, answered_by = ?, answered_at = ? WHERE id = ? AND status = 'open'").run(
      answer, text(input.answeredBy, "user"), timestamp, input.decisionId
    );
    if (answer === "confirm_completion") {
      const unfinished = this.db.prepare("SELECT COUNT(*) AS count FROM durable_steps WHERE execution_id = ? AND plan_version = ? AND status NOT IN ('completed', 'skipped')").get(input.executionId, current.current_plan_version) as { count: number };
      if (unfinished.count > 0) throw new Error("The plan still has unfinished steps.");
      this.db.prepare("UPDATE durable_acceptance_criteria SET result = 'passed', updated_at = ? WHERE execution_id = ? AND plan_version = ? AND checker_type = 'deterministic' AND checker_key IN ('all_steps_completed', 'steps_completed')").run(timestamp, input.executionId, current.current_plan_version);
      this.db.prepare(`
        UPDATE durable_acceptance_criteria
        SET result = 'passed', user_edited = 1, updated_at = ?
        WHERE execution_id = ? AND plan_version = ? AND required = 1
          AND checker_type = 'subjective' AND result = 'unproven'
      `).run(timestamp, input.executionId, current.current_plan_version);
    } else if (answer === "continue_work") {
      // Kanban rounds are receipt-driven and carry no plan steps; only legacy plans get a continuation step.
      if (!this.kanban.getTask(input.executionId)) this.appendContinuationPlanInTransaction(current, timestamp);
    } else if (answer === "retry_after_recovery_review") {
      // Owner explicitly reviewed external state and authorized retrying the
      // uncertain step(s); reset them to `pending` so the next wakeup executes
      // instead of re-opening the same recovery decision in a loop.
      this.db.prepare(`
        UPDATE durable_steps
        SET status = 'pending', last_error = NULL, updated_at = ?
        WHERE execution_id = ? AND plan_version = ? AND status IN ('uncertain', 'failed', 'blocked')
      `).run(timestamp, input.executionId, current.current_plan_version);
    }
    const unresolved = this.db.prepare("SELECT COUNT(*) AS count FROM durable_acceptance_criteria WHERE execution_id = ? AND plan_version = ? AND required = 1 AND result != 'passed'").get(input.executionId, current.current_plan_version) as { count: number };
    if (answer === "confirm_completion" && unresolved.count > 0) throw new Error("Required verification has not passed. Review the remaining acceptance criteria.");
    const nextStatus = answer === "confirm_completion" ? "completed" : "queued";
    this.db.prepare("UPDATE durable_executions SET status = ?, version = version + 1, lease_owner_id = NULL, lease_expires_at = NULL, waiting_kind = NULL, waiting_reason = NULL, next_run_at = NULL, last_error = NULL, updated_at = ? WHERE id = ? AND version = ?").run(
      nextStatus, timestamp, input.executionId, input.expectedVersion
    );
    if (nextStatus === "queued") {
      enqueueWakeupInTransaction(this.db, {
        executionId: input.executionId,
        expectedVersion: Number(input.expectedVersion) + 1,
        reason: "resume"
      }, input.now);
    } else {
      discardPendingWakeupsInTransaction(this.db, input.executionId, `execution_${nextStatus}`, input.now);
    }
    if (nextStatus === "completed") releaseProjectSlotInTransaction(this.db, input.executionId, input.now);
    return rowToExecution(this.requireRow(input.executionId));
  }

  private appendContinuationPlanInTransaction(current: ExecutionRow, timestamp: string): void {
    const nextPlanVersion = current.current_plan_version + 1;
    this.db.prepare("INSERT INTO durable_plan_versions (execution_id, plan_version, revision_reason, author, created_at) VALUES (?, ?, ?, 'user', ?)").run(
      current.id,
      nextPlanVersion,
      "Owner requested another controlled attempt after verification.",
      timestamp
    );
    this.db.prepare(`
      INSERT INTO durable_steps (
        id, execution_id, plan_version, step_index, title, description, status,
        side_effect_class, idempotency_key, input_summary, output_summary, output_ref,
        evidence_summary, attempt_count, started_at, completed_at, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, 0, ?, ?, 'pending', 'non_idempotent', NULL, ?, NULL, NULL, NULL, 0, NULL, NULL, NULL, ?, ?)
    `).run(
      id("step"),
      current.id,
      nextPlanVersion,
      "Continue working toward the goal",
      "The owner requested another controlled attempt after verification.",
      "Continue the unfinished goal and leave fresh evidence for verification.",
      timestamp,
      timestamp
    );

    const criteria = this.db.prepare("SELECT * FROM durable_acceptance_criteria WHERE execution_id = ? AND plan_version = ? ORDER BY rowid ASC").all(current.id, current.current_plan_version) as unknown as CriterionRow[];
    for (const criterion of criteria) {
      const preserveUserPass = criterion.user_edited === 1 && criterion.result === "passed";
      this.db.prepare(`
        INSERT INTO durable_acceptance_criteria (
          id, execution_id, plan_version, description, required, checker_type, checker_key,
          author, result, evidence_ref_id, user_edited, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id("criterion"),
        current.id,
        nextPlanVersion,
        criterion.description,
        criterion.required,
        criterion.checker_type,
        criterion.checker_key,
        criterion.author,
        preserveUserPass ? "passed" : "unproven",
        preserveUserPass ? criterion.evidence_ref_id : null,
        preserveUserPass ? 1 : 0,
        timestamp,
        timestamp
      );
    }
    this.db.prepare("UPDATE durable_executions SET current_plan_version = ? WHERE id = ? AND version = ?").run(
      nextPlanVersion,
      current.id,
      current.version
    );
  }

  private requireRow(idValue: string): ExecutionRow {
    const row = this.db.prepare("SELECT * FROM durable_executions WHERE id = ?").get(text(idValue)) as ExecutionRow | undefined;
    if (!row) throw new DurableExecutionNotFoundError(idValue);
    return row;
  }

  private requireStep(executionId: string, stepId: string): StepRow {
    const row = this.db.prepare("SELECT * FROM durable_steps WHERE execution_id = ? AND id = ?").get(executionId, stepId) as StepRow | undefined;
    if (!row) throw new Error(`Execution step not found: ${stepId}`);
    return row;
  }

  private assertVersion(row: ExecutionRow, expectedVersion: number): void {
    if (Number(row.version) !== Number(expectedVersion)) throw new DurableExecutionConflictError(row.id, expectedVersion, Number(row.version));
  }

  private assertLease(row: ExecutionRow, processOwnerId: string): void {
    if (!row.lease_owner_id || row.lease_owner_id !== processOwnerId) throw new DurableExecutionLeaseError(row.id);
  }

  private assertTransition(from: DurableExecutionStatus, to: DurableExecutionStatus): void {
    if (from === to) return;
    if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) throw new DurableExecutionTransitionError(from, to);
  }

  private bumpExecution(executionId: string, expectedVersion: number, timestamp: string): void {
    const result = this.db.prepare("UPDATE durable_executions SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?").run(timestamp, executionId, expectedVersion);
    if (Number(result.changes ?? 0) !== 1) {
      const current = this.requireRow(executionId);
      throw new DurableExecutionConflictError(executionId, expectedVersion, current.version);
    }
  }

  private expireAttemptApprovals(executionId: string, timestamp: string, attemptId?: string): void {
    if (attemptId) {
      this.db.prepare("UPDATE durable_approval_requests SET status = 'expired', resolved_at = ? WHERE execution_id = ? AND attempt_id = ? AND status = 'pending'").run(timestamp, executionId, attemptId);
      return;
    }
    this.db.prepare("UPDATE durable_approval_requests SET status = 'expired', resolved_at = ? WHERE execution_id = ? AND status = 'pending'").run(timestamp, executionId);
  }

  private ensureSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS durable_executions (
        id TEXT PRIMARY KEY,
        short_handle TEXT NOT NULL,
        handle_sequence INTEGER NOT NULL,
        owner_id TEXT NOT NULL,
        bot_id TEXT NOT NULL,
        source_channel TEXT NOT NULL,
        source_chat_id TEXT,
        source_ui_session_id TEXT,
        source_project_id TEXT,
        goal TEXT NOT NULL,
        constraints_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('planned','queued','running','verifying','waiting_for_user','waiting_for_approval','paused','recovery_required','partial','completed','failed','cancelled')),
        version INTEGER NOT NULL,
        current_plan_version INTEGER NOT NULL,
        engine_version INTEGER NOT NULL DEFAULT 1,
        lease_owner_id TEXT,
        lease_expires_at TEXT,
        budget_token_limit INTEGER,
        budget_attempt_limit INTEGER,
        budget_lifetime_days INTEGER,
        tokens_used INTEGER NOT NULL DEFAULT 0,
        attempts_used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        started_at TEXT,
        updated_at TEXT NOT NULL,
        terminal_at TEXT,
        waiting_kind TEXT CHECK (waiting_kind IS NULL OR waiting_kind IN ('user','approval','recovery')),
        waiting_reason TEXT,
        next_run_at TEXT,
        last_error TEXT,
        activation_path TEXT NOT NULL CHECK (activation_path IN ('deterministic','lazy_promotion','forced')),
        activation_reason TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_durable_execution_owner_handle ON durable_executions(owner_id, short_handle);
      CREATE INDEX IF NOT EXISTS idx_durable_execution_owner_status ON durable_executions(owner_id, status, updated_at DESC);
      CREATE TABLE IF NOT EXISTS durable_plan_versions (
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        plan_version INTEGER NOT NULL,
        revision_reason TEXT NOT NULL,
        author TEXT NOT NULL CHECK (author IN ('model','user')),
        created_at TEXT NOT NULL,
        PRIMARY KEY (execution_id, plan_version)
      );
      CREATE TABLE IF NOT EXISTS durable_steps (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        plan_version INTEGER NOT NULL,
        step_index INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending','running','completed','uncertain','blocked','skipped','failed')),
        side_effect_class TEXT NOT NULL CHECK (side_effect_class IN ('pure','idempotent','queryable','non_idempotent')),
        idempotency_key TEXT,
        input_summary TEXT,
        output_summary TEXT,
        output_ref TEXT,
        evidence_summary TEXT,
        attempt_count INTEGER NOT NULL DEFAULT 0,
        started_at TEXT,
        completed_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (execution_id, plan_version, step_index)
      );
      CREATE INDEX IF NOT EXISTS idx_durable_steps_execution_status ON durable_steps(execution_id, status, step_index);
      CREATE TABLE IF NOT EXISTS durable_step_rules (
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        plan_version INTEGER NOT NULL,
        step_id TEXT NOT NULL REFERENCES durable_steps(id) ON DELETE CASCADE,
        checker_key TEXT NOT NULL,
        params_json TEXT,
        on_failure TEXT NOT NULL CHECK (on_failure IN ('retry','block')),
        max_attempts INTEGER,
        rule_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        PRIMARY KEY (execution_id, plan_version, step_id)
      );
      CREATE INDEX IF NOT EXISTS idx_durable_step_rules_execution ON durable_step_rules(execution_id, plan_version);
      CREATE TABLE IF NOT EXISTS durable_acceptance_criteria (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        plan_version INTEGER NOT NULL,
        description TEXT NOT NULL,
        required INTEGER NOT NULL CHECK (required IN (0,1)),
        checker_type TEXT NOT NULL CHECK (checker_type IN ('deterministic','subjective')),
        checker_key TEXT,
        author TEXT NOT NULL CHECK (author IN ('model','user')),
        result TEXT NOT NULL CHECK (result IN ('unproven','passed','failed')),
        evidence_ref_id TEXT,
        user_edited INTEGER NOT NULL CHECK (user_edited IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_durable_criteria_execution ON durable_acceptance_criteria(execution_id, plan_version);
      CREATE TABLE IF NOT EXISTS durable_side_effects (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        step_id TEXT NOT NULL REFERENCES durable_steps(id) ON DELETE CASCADE,
        attempt_id TEXT,
        phase TEXT NOT NULL CHECK (phase IN ('intent','receipt')),
        side_effect_class TEXT NOT NULL CHECK (side_effect_class IN ('pure','idempotent','queryable','non_idempotent')),
        idempotency_key TEXT NOT NULL,
        target_summary TEXT NOT NULL,
        content_summary TEXT NOT NULL,
        external_id TEXT,
        payload_json TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (execution_id, step_id, phase, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS idx_durable_side_effects_execution ON durable_side_effects(execution_id, created_at);
      CREATE TABLE IF NOT EXISTS durable_evidence_refs (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        step_id TEXT,
        attempt_id TEXT,
        reference_type TEXT NOT NULL,
        reference_id TEXT NOT NULL,
        summary TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('available','unavailable')),
        unavailable_reason TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS durable_decisions (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        plan_version INTEGER NOT NULL,
        question TEXT NOT NULL,
        options_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open','answered','cancelled')),
        answer TEXT,
        answered_by TEXT,
        created_at TEXT NOT NULL,
        answered_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_durable_decisions_open ON durable_decisions(execution_id, status);
      CREATE TABLE IF NOT EXISTS durable_approval_requests (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        attempt_id TEXT,
        request_id TEXT NOT NULL,
        backend TEXT NOT NULL CHECK (backend IN ('approval_broker','host_bash')),
        action_key TEXT NOT NULL,
        tool_id TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        options_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','expired')),
        repeat_count INTEGER NOT NULL DEFAULT 1,
        requested_at TEXT NOT NULL,
        resolved_at TEXT,
        selected_scope TEXT,
        UNIQUE (execution_id, request_id)
      );
      CREATE INDEX IF NOT EXISTS idx_durable_approvals_execution ON durable_approval_requests(execution_id, status, requested_at);
      CREATE TABLE IF NOT EXISTS durable_attempts (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        context_session_id TEXT NOT NULL,
        plan_version INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('running','completed','failed','interrupted','waiting')),
        started_at TEXT NOT NULL,
        finished_at TEXT,
        end_reason TEXT,
        tokens_used INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_durable_attempts_execution_started ON durable_attempts(execution_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_durable_attempts_running ON durable_attempts(status, execution_id);
      CREATE TABLE IF NOT EXISTS durable_attempt_activities (
        attempt_id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        run_id TEXT NOT NULL,
        round INTEGER,
        final_text TEXT NOT NULL DEFAULT '',
        activities_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_durable_attempt_activities_execution ON durable_attempt_activities(execution_id, updated_at);
      CREATE TABLE IF NOT EXISTS durable_action_receipts (
        action_id TEXT NOT NULL,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (execution_id, action_id)
      );
      CREATE INDEX IF NOT EXISTS idx_durable_action_receipts_execution ON durable_action_receipts(execution_id, created_at);
      CREATE TABLE IF NOT EXISTS durable_plan_meta (
        execution_id TEXT PRIMARY KEY REFERENCES durable_executions(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS durable_tasks (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        plan_version INTEGER NOT NULL,
        task_index INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (execution_id, plan_version, task_index)
      );
      CREATE INDEX IF NOT EXISTS idx_durable_tasks_execution ON durable_tasks(execution_id, plan_version, task_index);
      CREATE TABLE IF NOT EXISTS durable_task_steps (
        execution_id TEXT NOT NULL,
        plan_version INTEGER NOT NULL,
        task_id TEXT NOT NULL REFERENCES durable_tasks(id) ON DELETE CASCADE,
        step_id TEXT NOT NULL REFERENCES durable_steps(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (execution_id, plan_version, step_id)
      );
      CREATE INDEX IF NOT EXISTS idx_durable_task_steps_task ON durable_task_steps(task_id, position);
      CREATE TABLE IF NOT EXISTS durable_plan_deliveries (
        run_id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL, response_text TEXT NOT NULL, delivered_at TEXT
      );
      CREATE TABLE IF NOT EXISTS durable_plan_inputs (
        execution_id TEXT PRIMARY KEY REFERENCES durable_executions(id) ON DELETE CASCADE,
        input_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS durable_plan_origins (
        execution_id TEXT PRIMARY KEY REFERENCES durable_executions(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS durable_plan_bindings (
        execution_id TEXT PRIMARY KEY REFERENCES durable_executions(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL, agent_id TEXT NOT NULL, mode TEXT NOT NULL,
        approved_version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS durable_plan_handoffs (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL, plan_version INTEGER NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS durable_execution_controls (
        execution_id TEXT PRIMARY KEY REFERENCES durable_executions(id) ON DELETE CASCADE,
        action TEXT NOT NULL CHECK(action IN ('pause','cancel'))
      );
      CREATE TABLE IF NOT EXISTS durable_plan_snapshots (
        execution_id TEXT NOT NULL REFERENCES durable_executions(id) ON DELETE CASCADE,
        plan_version INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL,
        PRIMARY KEY (execution_id, plan_version)
      );
      CREATE TABLE IF NOT EXISTS durable_plan_tombstones (
        execution_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        deleted_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_durable_plan_tombstones_owner ON durable_plan_tombstones(owner_id, deleted_at DESC);
    `);
  }
}

let sharedStore: DurableExecutionStore | null = null;

export function getDurableExecutionStore(): DurableExecutionStore {
  sharedStore ??= new DurableExecutionStore();
  return sharedStore;
}

export function resetDurableExecutionStoreForTests(): void {
  sharedStore?.close();
  sharedStore = null;
}
