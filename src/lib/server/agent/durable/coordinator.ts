import { PROCESS_OWNER_ID } from "$lib/server/agent/eventsLeaseStore.js";
import {
  DurableExecutionConflictError,
  DurableExecutionNotFoundError,
  DurableExecutionTransitionError,
  type CreateDurableExecutionInput,
  type DurableExecution,
  type DurableExecutionDetail,
  type DurableExecutionDiagnostics,
  type DurableExecutionListFilter,
  type DurableExecutionListItem,
  type DurableExecutionProjection,
  type DurablePrefixEntry,
  type DurableExecutionStatus
} from "./types.js";
import { getDurableExecutionStore, type DurableExecutionStore } from "./store.js";
import { readDurableEvidence, type DurableEvidenceRead, type DurableRunDetailReader } from "./evidence.js";

function projectDetail(detail: DurableExecutionDetail, queuePosition?: number): DurableExecutionProjection {
  const currentSteps = detail.steps
    .filter((step) => step.planVersion === detail.execution.currentPlanVersion)
    .sort((left, right) => left.index - right.index);
  const currentCriteria = detail.acceptanceCriteria.filter((criterion) => criterion.planVersion === detail.execution.currentPlanVersion);
  const requiredCriteria = currentCriteria.filter((criterion) => criterion.required);
  const nextStep = currentSteps.find((step) => step.status !== "completed" && step.status !== "skipped");
  const completed = currentSteps.filter((step) => step.status === "completed" || step.status === "skipped").length;
  return {
    displayStatus: detail.execution.status,
    progress: {
      completed,
      total: currentSteps.length,
      ...(nextStep ? { currentIndex: nextStep.index } : {})
    },
    ...(queuePosition === undefined ? {} : { queuePosition }),
    ...(nextStep ? { nextStep: { id: nextStep.id, title: nextStep.title, status: nextStep.status } } : {}),
    requiredCriteria: {
      total: requiredCriteria.length,
      passed: requiredCriteria.filter((criterion) => criterion.result === "passed").length,
      unproven: requiredCriteria.filter((criterion) => criterion.result === "unproven").length,
      failed: requiredCriteria.filter((criterion) => criterion.result === "failed").length
    },
    ...(detail.execution.waitingKind
      ? { waiting: { kind: detail.execution.status === "waiting_for_user" && detail.decisions.some((decision) => decision.status === "open" && decision.options.includes("confirm_completion")) ? "review" as const : detail.execution.waitingKind, reason: detail.execution.waitingReason ?? "Waiting for the next safe action." } }
      : {}),
    active: detail.execution.status === "running" || detail.execution.status === "verifying"
  };
}

export class DurableExecutionCoordinator {
  constructor(
    private readonly store: DurableExecutionStore = getDurableExecutionStore(),
    private readonly processOwnerId = PROCESS_OWNER_ID
  ) {}

  create(input: CreateDurableExecutionInput): DurableExecutionListItem {
    const execution = this.store.create(input);
    return this.projectItem(execution.id, input.ownerId);
  }

  promote(input: {
    ownerId: string;
    botId: string;
    sourceChannel: string;
    sourceChatId: string;
    sourceUiSessionId?: string;
    sourceProjectId?: string;
    goal: string;
    acceptanceCriteria: CreateDurableExecutionInput["acceptanceCriteria"];
    prefix: DurablePrefixEntry[];
    currentEffect: DurablePrefixEntry["effect"];
    reason: string;
  }): DurableExecutionListItem {
    const steps = [
      ...input.prefix.map((entry) => ({
        title: `Already ran: ${entry.toolId}`,
        description: "This tool call was absorbed from the ordinary Run and will not be replayed.",
        sideEffectClass: entry.effect.sideEffectClass,
        idempotencyKey: entry.effect.idempotencyKey,
        inputSummary: entry.inputSummary
      })),
      {
        title: `Continue with: ${input.currentEffect.toolId}`,
        description: "Execute this next step through the Durable Execution side-effect boundary.",
        sideEffectClass: input.currentEffect.sideEffectClass,
        idempotencyKey: input.currentEffect.idempotencyKey,
        inputSummary: `${input.currentEffect.targetSummary}; ${input.currentEffect.contentSummary}`
      }
    ];
    const created = this.store.create({
      ownerId: input.ownerId,
      botId: input.botId,
      sourceChannel: input.sourceChannel,
      sourceChatId: input.sourceChatId,
      sourceUiSessionId: input.sourceUiSessionId,
      sourceProjectId: input.sourceProjectId,
      goal: input.goal,
      steps,
      acceptanceCriteria: input.acceptanceCriteria,
      activationPath: "lazy_promotion",
      activationReason: input.reason
    });
    try {
      const absorbed = this.store.absorbPrefix(created.id, created.version, input.prefix);
      const activated = this.store.transitionStatus(absorbed.id, absorbed.version, "queued");
      return this.projectOwned(activated.id, input.ownerId);
    } catch (error) {
      const current = this.store.getById(created.id);
      if (current && current.status === "planned") {
        try {
          this.store.transitionStatus(current.id, current.version, "failed", {
            lastError: error instanceof Error ? error.message : String(error)
          });
        } catch {
          // Preserve the original promotion error; the task has no safe path.
        }
      }
      throw error;
    }
  }

  activate(input: { ownerId: string; executionId: string; expectedVersion: number }): DurableExecutionListItem {
    const current = this.store.getDetail(input.executionId, input.ownerId);
    if (!current) throw new DurableExecutionNotFoundError(input.executionId);
    const execution = current.execution.status === "planned"
      ? this.store.transitionStatus(current.execution.id, input.expectedVersion, "queued")
      : current.execution;
    return this.projectOwned(execution.id, input.ownerId);
  }

  /**
   * Read-only executor diagnostics. The plan detail page uses this to explain a
   * stuck execution without a log timeline.
   */
  diagnostics(ownerId: string, executionId: string, options: { ownerProcessId?: string; now?: Date } = {}): DurableExecutionDiagnostics {
    const diagnostics = this.store.inspect(executionId, { ownerId, ...options });
    if (!diagnostics) throw new DurableExecutionNotFoundError(executionId);
    return diagnostics;
  }

  list(filter: DurableExecutionListFilter): DurableExecutionListItem[] {
    return this.store.list(filter).flatMap((execution) => {
      const detail = this.store.getDetail(execution.id, filter.ownerId);
      return detail ? [{ execution, projection: this.projectProjection(detail) }] : [];
    });
  }

  findByApprovalRequest(ownerId: string, requestId: string) {
    const execution = this.store.findExecutionByApprovalRequest(requestId, ownerId);
    return execution ? this.inspect(ownerId, execution.id) : null;
  }

  inspect(ownerId: string, executionId: string): DurableExecutionDetail & { projection: DurableExecutionProjection } {
    const detail = this.store.getDetail(executionId, ownerId);
    if (!detail) throw new DurableExecutionNotFoundError(executionId);
    return { ...detail, projection: this.projectProjection(detail) };
  }

  readEvidence(ownerId: string, executionId: string, evidenceId: string, readRunDetail?: DurableRunDetailReader): DurableEvidenceRead {
    const detail = this.store.getDetail(executionId, ownerId);
    if (!detail) throw new DurableExecutionNotFoundError(executionId);
    return readDurableEvidence(detail, evidenceId, readRunDetail);
  }

  pause(input: { ownerId: string; executionId: string; expectedVersion: number; actionId: string; reason?: string }): DurableExecutionListItem {
    return this.applyStopControl("pause", input);
  }

  resume(input: { ownerId: string; executionId: string; expectedVersion: number; actionId: string }): DurableExecutionListItem {
    return this.manage(input, () => this.store.runControlAction({
      actionId: input.actionId,
      executionId: input.executionId,
      action: "resume",
      expectedVersion: input.expectedVersion
    }));
  }

  cancel(input: { ownerId: string; executionId: string; expectedVersion: number; actionId: string; reason?: string }): DurableExecutionListItem {
    return this.applyStopControl("cancel", input);
  }

  /**
   * Pause and cancel are operator stop controls rather than content edits: a
   * running worker continuously bumps `execution.version` for step progress and
   * leases, so requiring the UI's polled snapshot version causes false 409
   * conflicts. Resolve against the latest version and retry brief races.
   */
  private applyStopControl(
    action: "pause" | "cancel",
    input: { ownerId: string; executionId: string; expectedVersion: number; actionId: string; reason?: string }
  ): DurableExecutionListItem {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = this.inspect(input.ownerId, input.executionId);
      const version = current.execution.version;
      try {
        if (current.execution.status === "running") {
          this.store.requestControl(input.executionId, version, action);
          return this.projectOwned(input.executionId, input.ownerId);
        }
        return this.manage({ ...input, expectedVersion: version }, () => this.store.runControlAction({
          actionId: input.actionId,
          executionId: input.executionId,
          action,
          expectedVersion: version,
          reason: input.reason
        }));
      } catch (error) {
        if (attempt < 2 && error instanceof DurableExecutionConflictError) continue;
        if (attempt < 2 && current.execution.status === "running" && error instanceof DurableExecutionTransitionError) {
          continue;
        }
        throw error;
      }
    }
    throw new DurableExecutionConflictError(input.executionId, input.expectedVersion, this.inspect(input.ownerId, input.executionId).execution.version);
  }

  answerDecision(input: { ownerId: string; executionId: string; decisionId: string; answer: string; expectedVersion: number; actionId: string }): DurableExecutionListItem {
    const result = this.manage(input, () => this.store.runControlAction({
      actionId: input.actionId,
      executionId: input.executionId,
      action: "answer_decision",
      decisionId: input.decisionId,
      answer: input.answer,
      answeredBy: input.ownerId,
      expectedVersion: input.expectedVersion
    }));
    return result;
  }

  resolveApproval(input: {
    ownerId: string;
    executionId: string;
    approvalId: string;
    status: "approved" | "rejected" | "expired";
    selectedScope?: string;
    expectedVersion: number;
    actionId: string;
  }): DurableExecutionListItem {
    const result = this.manage(input, () => this.store.runControlAction({
      actionId: input.actionId,
      executionId: input.executionId,
      action: "resolve_approval",
      approvalId: input.approvalId,
      status: input.status,
      selectedScope: input.selectedScope,
      expectedVersion: input.expectedVersion
    }));
    return result;
  }

  countUnfinished(ownerId: string): number {
    return this.store.countUnfinished(ownerId);
  }

  private manage(
    input: { ownerId: string; executionId: string; expectedVersion: number; actionId: string },
    run: () => DurableExecution
  ): DurableExecutionListItem {
    const detail = this.store.getDetail(input.executionId, input.ownerId);
    if (!detail) throw new DurableExecutionNotFoundError(input.executionId);
    const result = run();
    const refreshed = this.store.getDetail(result.id, input.ownerId);
    if (!refreshed) throw new DurableExecutionNotFoundError(input.executionId);
    return { execution: refreshed.execution, projection: this.projectProjection(refreshed) };
  }

  private projectOwned(executionId: string, ownerId: string): DurableExecutionListItem {
    const detail = this.store.getDetail(executionId, ownerId);
    if (!detail) throw new DurableExecutionNotFoundError(executionId);
    return { execution: detail.execution, projection: this.projectProjection(detail) };
  }

  private projectItem(executionId: string, ownerId: string): DurableExecutionListItem {
    const detail = this.store.getDetail(executionId, ownerId);
    if (!detail) throw new DurableExecutionNotFoundError(executionId);
    return { execution: detail.execution, projection: this.projectProjection(detail) };
  }

  private projectProjection(detail: DurableExecutionDetail): DurableExecutionProjection {
    return projectDetail(detail, this.store.queuePosition(detail.execution.id));
  }

  claimAttempt(input: Parameters<DurableExecutionStore["claimAttempt"]>[0]) {
    return this.store.claimAttempt(input);
  }

  reconcile(processOwnerId = this.processOwnerId): number {
    return this.store.reconcileOrphanedAttempts(processOwnerId);
  }
}

export { projectDetail as projectDurableExecution };
