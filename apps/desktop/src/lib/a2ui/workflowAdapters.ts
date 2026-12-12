import type {
  DesktopConversationPlan,
  DesktopDurableExecutionEvidenceRead,
  DesktopDurableExecutionInspection,
  DesktopDurableExecutionItem,
  DesktopDurableExecutionStatus,
  DesktopPlanListItem
} from "@molibot/desktop-contract";
import type {
  A2uiButtonItem,
  A2uiComponentNode,
  A2uiSurface,
  A2uiTimelineStatus,
  A2uiTone
} from "@molibot/shared/a2ui/types";
import type { Translation } from "../i18n";

export interface ApprovalSurfaceInput {
  cardId?: string;
  title: string;
  subtitle?: string;
  command: string;
  reason?: string;
  reasonLabel?: string;
  payload?: { path?: string; diff?: string; parameters?: Record<string, unknown> };
  options: Array<{ id: string; label: string }>;
  disabled?: boolean;
  submitting?: boolean;
  submittingLabel?: string;
  dangerOptionId?: string;
  defaultOptionId?: string;
  waitingSince?: number;
  waitingLabel?: string;
  moreLinesLabel?: string;
  compact?: boolean;
  timestamp?: string;
  timestampIso?: string;
  headerAction?: A2uiSurface["headerAction"];
  testId?: string;
  enableShortcuts?: boolean;
}

export function approvalToA2uiSurface(input: ApprovalSurfaceInput): A2uiSurface {
  const scopeId = `approval-${input.cardId || input.command}`;
  const dangerId = input.dangerOptionId ?? "reject";
  const allowOptions = input.options.filter((opt) => opt.id !== dangerId);
  const rejectOption = input.options.find((opt) => opt.id === dangerId);
  const defaultId =
    allowOptions.find((opt) => opt.id === input.defaultOptionId)?.id ?? allowOptions.at(-1)?.id;

  const orderedOptions = [...(rejectOption ? [rejectOption] : []), ...allowOptions];
  const buttons: A2uiButtonItem[] = orderedOptions.map((opt) => ({
    id: opt.id,
    label: opt.label,
    variant: opt.id === dangerId ? "danger" : opt.id === defaultId ? "primary" : "secondary",
    command: "resolve_approval",
    payload: { optionId: opt.id }
  }));

  const components: Record<string, A2uiComponentNode> = {};
  const children: string[] = [];

  if (input.command.trim()) {
    components.command = {
      type: "text",
      content: input.command,
      variant: "mono"
    };
    children.push("command");
  }

  if (input.payload?.diff) {
    components.diff = {
      type: "code_diff",
      ...(input.payload.path ? { path: input.payload.path } : {}),
      diff: input.payload.diff,
      maxLines: 80,
      ...(input.moreLinesLabel ? { truncatedLabel: input.moreLinesLabel } : {})
    };
    children.push("diff");
  } else if (input.payload?.path) {
    components.path = {
      type: "key_value",
      items: [{ label: "Path", value: input.payload.path, mono: true }]
    };
    children.push("path");
  }

  if (input.reason?.trim()) {
    components.reason = {
      type: "callout",
      tone: "neutral",
      ...(input.reasonLabel ? { title: input.reasonLabel } : {}),
      body: input.reason
    };
    children.push("reason");
  }

  if (buttons.length > 0) {
    components.actions = {
      type: "button_group",
      buttons,
      shortcuts: input.enableShortcuts !== false,
      shortcutScopeId: scopeId,
      ...(defaultId ? { defaultId } : {}),
      dangerId,
      disabled: Boolean(input.disabled),
      submitting: Boolean(input.submitting),
      ...(input.submittingLabel ? { submittingLabel: input.submittingLabel } : {})
    };
    children.push("actions");
  }

  components.root = {
    type: "stack",
    direction: "vertical",
    gap: "md",
    children
  };

  const cleanSubtitle = input.subtitle?.trim() ?? "";
  const cleanCommand = input.command.trim();
  const dedupedSubtitle =
    cleanSubtitle && cleanSubtitle !== cleanCommand ? cleanSubtitle : undefined;

  return {
    version: "a2ui/1.0",
    surfaceId: `approval:${input.cardId || input.command}`,
    eyebrow: "Approval",
    title: input.title,
    variant: "approval",
    ...(dedupedSubtitle ? { subtitle: dedupedSubtitle } : {}),
    ...(input.timestamp ? { timestamp: input.timestamp } : {}),
    ...(input.timestampIso ? { timestampIso: input.timestampIso } : {}),
    ...(input.waitingSince ? { waitingSince: input.waitingSince } : {}),
    ...(input.waitingLabel ? { waitingLabel: input.waitingLabel } : {}),
    tone: "warning",
    ...(input.compact ? { compact: true } : {}),
    ...(input.headerAction ? { headerAction: input.headerAction } : {}),
    testId: input.testId ?? "decision-card",
    decisionId: scopeId,
    root: "root",
    components
  };
}

function mapPlanStepStatus(status: string): A2uiTimelineStatus {
  if (status === "completed") return "done";
  if (status === "in_progress") return "active";
  if (status === "blocked" || status === "failed") return "error";
  return "pending";
}

function mapWorkflowTone(status: string): A2uiTone {
  switch (status) {
    case "completed":
      return "positive";
    case "failed":
    case "cancelled":
    case "rejected":
    case "blocked":
    case "aborted":
      return "danger";
    case "waiting_for_user":
    case "waiting_for_approval":
    case "waiting_approval":
    case "waiting_review":
    case "recovery_required":
    case "proposed":
      return "warning";
    case "running":
    case "executing":
    case "verifying":
    case "accepted":
      return "accent";
    default:
      return "neutral";
  }
}

export function planStatusLabel(status: DesktopConversationPlan["status"], copy: Translation): string {
  return {
    proposed: copy.planStatusProposed,
    accepted: copy.planStatusAccepted,
    rejected: copy.planStatusRejected,
    executing: copy.planStatusExecuting,
    completed: copy.planStatusCompleted,
    blocked: copy.planStatusBlocked,
    waiting_review: copy.planStatusReview,
    paused: copy.durableStatusPaused,
    queued: copy.durableStatusQueued,
    verifying: copy.durableStatusVerifying,
    waiting_for_approval: copy.durableStatusWaitingForApproval,
    waiting_for_user: copy.durableStatusWaitingForUser,
    cancelled: copy.durableStatusCancelled,
    failed: copy.durableStatusFailed
  }[status];
}

export interface PlanSurfaceInput {
  plan: DesktopConversationPlan;
  copy: Translation;
  disabled?: boolean;
  inInspector?: boolean;
  waitingSince?: number;
}

function splitStepText(raw: string): { title: string; detail?: string } {
  const text = raw.trim();
  const match = text.match(/^([^：:\n]{2,48})[：:]\s*(.+)$/s);
  if (match) {
    const title = match[1].trim();
    const detail = match[2].trim();
    if (title && detail) return { title, detail };
  }
  return { title: text };
}

export function planToA2uiSurface(input: PlanSurfaceInput): A2uiSurface {
  const { plan, copy } = input;
  const isProposed = plan.status === "proposed";
  const tone = mapWorkflowTone(plan.status);
  const label = planStatusLabel(plan.status, copy);
  const completedCount = plan.steps.filter((step) => step.status === "completed").length;
  const totalCount = plan.steps.length;

  const components: Record<string, A2uiComponentNode> = {};
  const children: string[] = [];

  if (!isProposed && totalCount > 0) {
    components.progress = {
      type: "progress",
      variant: "bar",
      label: `${completedCount}/${totalCount}`,
      value: completedCount,
      max: totalCount,
      caption: plan.status === "blocked" || plan.status === "failed" || plan.status === "paused" ? label : (plan.progressSummary ?? label),
      tone,
      showValue: true
    };
    children.push("progress");
  }

  const isRecoverable =
    plan.status === "blocked" ||
    plan.status === "failed" ||
    plan.status === "paused" ||
    (plan.status === "queued" &&
      (Boolean(plan.progressSummary?.trim()) || plan.steps.some((step) => step.status === "blocked")));
  if (isRecoverable && plan.progressSummary?.trim()) {
    components.issue = {
      type: "callout",
      tone: plan.status === "paused" ? "warning" : "danger",
      body: plan.progressSummary.trim()
    };
    children.push("issue");
  }

  if (plan.summary?.trim()) {
    components.summary = {
      type: "text",
      content: plan.summary,
      variant: "muted"
    };
    children.push("summary");
  }

  if (plan.steps.length > 0) {
    components.steps = {
      type: "timeline",
      numbered: true,
      items: plan.steps.map((step) => {
        const parsed = splitStepText(step.text);
        return {
          title: parsed.title,
          ...(parsed.detail ? { detail: parsed.detail } : {}),
          status: mapPlanStepStatus(step.status),
          ...(!isProposed
            ? {
                meta:
                  step.status === "completed"
                    ? copy.planStatusCompleted
                    : step.status === "in_progress"
                      ? copy.planStatusExecuting
                      : step.status === "blocked"
                        ? copy.planStatusBlocked
                        : copy.durableStatusPlanned
              }
            : {})
        };
      })
    };
    children.push("steps");
  }

  const buttons: A2uiButtonItem[] = [];
  if (isProposed) {
    buttons.push(
      { id: "reject", label: copy.planReject, variant: "danger", command: "plan_decision", payload: { decision: "reject" } },
      { id: "modify", label: copy.planModify, variant: "secondary", command: "plan_decision", payload: { decision: "modify" } },
      { id: "accept_manual", label: copy.planAcceptManual, variant: "secondary", command: "plan_decision", payload: { decision: "accept_manual" } },
      { id: "accept_edits", label: copy.planAcceptEdits, variant: "primary", command: "plan_decision", payload: { decision: "accept_edits" } }
    );
    if (plan.durableExecutionId) {
      buttons.push({
        id: "open_progress",
        label: copy.planOpenProgress,
        variant: "ghost",
        command: "plan_open_progress"
      });
    }
  } else {
    if (isRecoverable) {
      buttons.push({
        id: "resume",
        label: copy.durableResume,
        variant: "primary",
        command: "plan_decision",
        payload: { decision: "resume" },
        disabled: Boolean(input.disabled)
      });
    }
    if (!input.inInspector) {
      buttons.push({
        id: "open_progress",
        label: copy.planOpenProgress,
        variant: "secondary",
        command: "plan_open_progress"
      });
    }
  }

  if (buttons.length > 0) {
    components.actions = {
      type: "button_group",
      buttons,
      ...(isProposed
        ? {
            shortcuts: true,
            shortcutScopeId: `plan-${plan.id}`,
            defaultId: "accept_edits",
            dangerId: "reject",
            disabled: Boolean(input.disabled)
          }
        : {})
    };
    children.push("actions");
  }

  if (!isProposed && copy.planFeedbackHint) {
    components.hint = {
      type: "text",
      content: copy.planFeedbackHint,
      variant: "muted"
    };
    children.push("hint");
  }

  components.root = {
    type: "stack",
    direction: "vertical",
    gap: "md",
    children
  };

  return {
    version: "a2ui/1.0",
    surfaceId: `plan:${plan.id}`,
    eyebrow: isProposed ? copy.planTitle : copy.durableExecution,
    title: isProposed ? copy.planTitle : plan.title,
    variant: "plan",
    ...(isProposed ? { subtitle: plan.title } : {}),
    ...(!isProposed ? { badge: { label, tone, dot: true } } : {}),
    ...(isProposed && input.waitingSince ? { waitingSince: input.waitingSince } : {}),
    tone,
    ...(isProposed ? { testId: "decision-card", decisionId: `plan-${plan.id}` } : {}),
    root: "root",
    components
  };
}

const DURABLE_STATUS_KEYS: Record<DesktopDurableExecutionStatus, keyof Translation> = {
  planned: "durableStatusPlanned",
  queued: "durableStatusQueued",
  running: "durableStatusRunning",
  verifying: "durableStatusVerifying",
  waiting_for_user: "durableStatusWaitingForUser",
  waiting_for_approval: "durableStatusWaitingForApproval",
  paused: "durableStatusPaused",
  recovery_required: "durableStatusRecoveryRequired",
  partial: "durableStatusPartial",
  completed: "durableStatusCompleted",
  failed: "durableStatusFailed",
  cancelled: "durableStatusCancelled"
};

export function durableExecutionToA2uiSurface(input: {
  item: DesktopDurableExecutionItem;
  copy: Translation;
  formatTime: (value: string) => string;
}): A2uiSurface {
  const { item, copy, formatTime } = input;
  const status = item.execution.status;
  const tone = mapWorkflowTone(status);
  const statusLabel =
    item.projection.waiting?.kind === "review"
      ? copy.planStatusReview
      : String(copy[DURABLE_STATUS_KEYS[status]]);
  const completed = item.projection.progress.completed;
  const total = item.projection.progress.total;
  const stepProgress = copy.durableStepProgress
    .replace("{completed}", String(completed))
    .replace("{total}", String(total));

  const queueAhead =
    item.projection.queuePosition !== undefined ? Math.max(0, item.projection.queuePosition - 1) : 0;
  const caption =
    queueAhead > 0
      ? copy.durableQueueAhead.replace("{count}", String(queueAhead))
      : item.projection.nextStep
        ? `${copy.durableNextStep}: ${item.projection.nextStep.title}`
        : copy.durableNoNextStep;

  const components: Record<string, A2uiComponentNode> = {
    progress: {
      type: "progress",
      variant: "bar",
      label: stepProgress,
      value: completed,
      max: Math.max(1, total),
      caption,
      tone,
      showValue: true
    }
  };
  const children: string[] = ["progress"];

  if (item.projection.waiting) {
    components.waiting = {
      type: "callout",
      tone: "warning",
      title: copy.durableWaitingReason,
      body: item.projection.waiting.reason
    };
    children.push("waiting");
  }

  components.actions = {
    type: "button_group",
    buttons: [
      {
        id: "open",
        label: copy.durableOpen,
        variant: "ghost",
        command: "open_durable",
        payload: { executionId: item.execution.id }
      }
    ]
  };
  children.push("actions");

  components.root = {
    type: "stack",
    direction: "vertical",
    gap: "md",
    children
  };

  return {
    version: "a2ui/1.0",
    surfaceId: `durable:${item.execution.id}`,
    title: item.execution.goal,
    subtitle: `${copy.durableExecution} · ${item.execution.shortHandle}`,
    badge: { label: statusLabel, tone, dot: true },
    timestamp: copy.durableUpdated.replace("{time}", formatTime(item.execution.updatedAt)),
    timestampIso: item.execution.updatedAt,
    tone,
    root: "root",
    components
  };
}

export function homePlanListItemToA2uiSurface(input: {
  plan: DesktopPlanListItem;
  statusLabel: string;
  zh: boolean;
}): A2uiSurface {
  const { plan, statusLabel, zh } = input;
  const tone = mapWorkflowTone(plan.status);
  const completed = plan.progress.completed;
  const total = Math.max(1, plan.progress.total);

  const components: Record<string, A2uiComponentNode> = {
    progress: {
      type: "progress",
      variant: "bar",
      label: `${completed}/${plan.progress.total}`,
      value: completed,
      max: total,
      ...(plan.progress.currentStepTitle ? { caption: plan.progress.currentStepTitle } : {}),
      tone,
      showValue: true
    },
    actions: {
      type: "button_group",
      buttons: [
        {
          id: "open_plan",
          label: zh ? "查看计划" : "View plan",
          variant: "ghost",
          command: "open_plan",
          payload: { planId: plan.planId }
        }
      ]
    },
    root: {
      type: "stack",
      direction: "vertical",
      gap: "sm",
      children: ["progress", "actions"]
    }
  };

  return {
    version: "a2ui/1.0",
    surfaceId: `home:plan:${plan.planId}`,
    eyebrow: zh ? "执行计划" : "Active Plan",
    title: plan.title,
    variant: "plan",
    badge: { label: statusLabel, tone, dot: true },
    tone,
    compact: true,
    headerAction: { kind: "command", command: "open_plan", payload: { planId: plan.planId } },
    root: "root",
    components
  };
}

export function durableInspectionToA2uiSurfaces(input: {
  detail: DesktopDurableExecutionInspection;
  copy: Translation;
  busy?: boolean;
  evidenceReads?: Record<string, DesktopDurableExecutionEvidenceRead>;
}): A2uiSurface[] {
  const { detail, copy, busy = false, evidenceReads = {} } = input;
  const surfaces: A2uiSurface[] = [];
  const status = detail.execution.status;
  const currentPlanVersion = detail.execution.currentPlanVersion;
  const currentSteps = detail.steps
    .filter((step) => step.planVersion === currentPlanVersion)
    .sort((left, right) => left.index - right.index);
  const queueAhead =
    detail.projection.queuePosition !== undefined ? Math.max(0, detail.projection.queuePosition - 1) : 0;
  const isStalledQueued =
    status === "queued" &&
    queueAhead === 0 &&
    (Boolean(detail.execution.lastError?.trim()) ||
      currentSteps.some((step) => ["blocked", "failed", "uncertain"].includes(step.status)));
  const tone = isStalledQueued ? "danger" : mapWorkflowTone(status);
  const statusLabel =
    detail.projection.waiting?.kind === "review"
      ? copy.planStatusReview
      : isStalledQueued
        ? copy.planStatusBlocked
        : String(copy[DURABLE_STATUS_KEYS[status]]);
  const currentCriteria = detail.acceptanceCriteria.filter(
    (criterion) => criterion.planVersion === currentPlanVersion
  );
  const isPlanRecord = detail.execution.activationReason === "plan";
  const openDecisions = detail.decisions.filter((decision) => decision.status === "open");
  const pendingApprovals = detail.approvals.filter((approval) => approval.status === "pending");

  const waitingReason =
    detail.projection.waiting?.kind === "review"
      ? copy.planReviewPrompt
      : detail.execution.waitingReason ?? "";

  // 1. Overview & progress surface
  const overviewComponents: Record<string, A2uiComponentNode> = {};
  const overviewChildren: string[] = [];

  const queueCaption =
    queueAhead > 0
      ? `${copy.durableStatusQueued} · ${copy.durableQueueAhead.replace("{count}", String(queueAhead))}`
      : undefined;

  overviewComponents.progress = {
    type: "progress",
    variant: "bar",
    label: `${detail.projection.progress.completed}/${detail.projection.progress.total}`,
    value: detail.projection.progress.completed,
    max: Math.max(1, detail.projection.progress.total),
    ...(queueCaption ? { caption: queueCaption } : {}),
    tone,
    showValue: true
  };
  overviewChildren.push("progress");

  if (waitingReason) {
    overviewComponents.waiting = {
      type: "callout",
      tone: "warning",
      title: copy.durableWaitingReason,
      body: waitingReason
    };
    overviewChildren.push("waiting");
  }

  if (detail.execution.lastError) {
    overviewComponents.error = {
      type: "callout",
      tone: "danger",
      body: detail.execution.lastError
    };
    overviewChildren.push("error");
  }

  overviewComponents.root = {
    type: "stack",
    direction: "vertical",
    gap: "sm",
    children: overviewChildren
  };

  surfaces.push({
    version: "a2ui/1.0",
    surfaceId: `durable-inspector:overview:${detail.execution.id}`,
    title: statusLabel,
    badge: { label: `${detail.projection.progress.completed}/${detail.projection.progress.total}`, tone, dot: true },
    tone,
    compact: true,
    root: "root",
    components: overviewComponents
  });

  // 1b. Open decisions right below overview so recovery/review actions are immediately visible
  if (openDecisions.length > 0) {
    const decisionOptionLabel = (option: string): string => {
      if (option === "continue_work" && detail.projection.waiting?.kind === "review") return copy.planContinueEditing;
      if (option === "confirm_completion") return copy.durableConfirmCompletion;
      if (option === "continue_work") return copy.durableContinueWorking;
      if (option === "retry_after_recovery_review") return copy.durableRetryAfterRecoveryReview;
      return option;
    };
    for (const decision of openDecisions) {
      surfaces.push({
        version: "a2ui/1.0",
        surfaceId: `durable-inspector:decision:${decision.id}`,
        title: copy.durableDecision,
        tone: "warning",
        compact: true,
        decisionId: decision.id,
        root: "root",
        components: {
          question: {
            type: "text",
            content: detail.projection.waiting?.kind === "review" ? copy.planReviewPrompt : decision.question,
            variant: "body"
          },
          actions: {
            type: "button_group",
            disabled: busy,
            buttons: decision.options.map((option) => ({
              id: option,
              label: decisionOptionLabel(option),
              variant: option === "confirm_completion" || option === "retry_after_recovery_review" ? "primary" : "secondary",
              command: "answer_decision",
              payload: { decisionId: decision.id, option }
            }))
          },
          root: { type: "stack", direction: "vertical", gap: "sm", children: ["question", "actions"] }
        }
      });
    }
  }

  // 1c. Pending approvals right below overview/decisions so tool approvals are immediately actionable
  if (pendingApprovals.length > 0) {
    const approvalOptionLabel = (option: string): string => {
      if (option === "approve_once") return copy.durableApproveOnce;
      if (option === "approve_session") return copy.durableApproveSession;
      if (option === "approve_persistent") return copy.durableApprovePersistent;
      if (option === "reject") return copy.durableReject;
      return option;
    };
    for (const approval of pendingApprovals) {
      const children = ["summary"];
      const components: Record<string, A2uiComponentNode> = {
        summary: { type: "text", content: approval.summary, variant: "body" }
      };
      if (approval.repeatCount > 1) {
        components.repeat = {
          type: "text",
          content: copy.durableApprovalRepeat.replace("{count}", String(approval.repeatCount)),
          variant: "muted"
        };
        children.push("repeat");
      }
      components.actions = {
        type: "button_group",
        disabled: busy,
        buttons: approval.options.map((option) => ({
          id: option,
          label: approvalOptionLabel(option),
          variant: option === "reject" ? "danger" : option === "approve_once" ? "primary" : "secondary",
          command: "resolve_approval",
          payload: { approvalId: approval.id, option }
        }))
      };
      children.push("actions");
      components.root = { type: "stack", direction: "vertical", gap: "sm", children };
      surfaces.push({
        version: "a2ui/1.0",
        surfaceId: `durable-inspector:approval:${approval.id}`,
        title: approval.title,
        subtitle: copy.durableApproval,
        tone: "warning",
        compact: true,
        root: "root",
        components
      });
    }
  }

  // 2. Steps timeline surface (unified with PlanCard numbered timeline)
  if (currentSteps.length > 0) {
    surfaces.push({
      version: "a2ui/1.0",
      surfaceId: `durable-inspector:steps:${detail.execution.id}`,
      title: copy.durableProgress,
      compact: true,
      root: "steps",
      components: {
        steps: {
          type: "timeline",
          numbered: true,
          items: currentSteps.map((step) => {
            const parsed = splitStepText(step.title);
            const rawSummary =
              step.outputSummary === "The bounded Agent attempt completed this plan step."
                ? copy.durableStepAttemptCompleted
                : step.outputSummary ?? "";
            const detailText = [parsed.detail, rawSummary].filter(Boolean).join("\n");
            const mappedStatus: A2uiTimelineStatus =
              step.status === "completed"
                ? "done"
                : step.status === "running"
                  ? "active"
                  : step.status === "pending"
                    ? "pending"
                    : "error";
            const meta =
              step.status === "completed"
                ? copy.planStatusCompleted
                : step.status === "running"
                  ? copy.planStatusExecuting
                  : step.status === "pending"
                    ? copy.durableStatusPlanned
                    : copy.planStatusBlocked;
            return {
              title: parsed.title,
              ...(detailText ? { detail: detailText } : {}),
              status: mappedStatus,
              meta
            };
          })
        }
      }
    });
  }

  // 3. Acceptance criteria surface
  const criteriaSummary = copy.durableCriteriaSummary
    .replace("{passed}", String(detail.projection.requiredCriteria.passed))
    .replace("{unproven}", String(detail.projection.requiredCriteria.unproven))
    .replace("{failed}", String(detail.projection.requiredCriteria.failed));
  const criteriaComponents: Record<string, A2uiComponentNode> = {};
  const criteriaChildren: string[] = [];
  if (currentCriteria.length > 0) {
    criteriaComponents.list = {
      type: "timeline",
      items: currentCriteria.map((criterion) => ({
        title:
          criterion.description === "Every step in the accepted plan has completed."
            ? copy.durableCriterionAllStepsComplete
            : criterion.description,
        status:
          criterion.result === "passed"
            ? "done"
            : criterion.result === "failed"
              ? "error"
              : "pending"
      }))
    };
    criteriaChildren.push("list");
  }
  criteriaComponents.summary = {
    type: "text",
    content: criteriaSummary,
    variant: "muted"
  };
  criteriaChildren.push("summary");
  criteriaComponents.root = {
    type: "stack",
    direction: "vertical",
    gap: "sm",
    children: criteriaChildren
  };
  surfaces.push({
    version: "a2ui/1.0",
    surfaceId: `durable-inspector:criteria:${detail.execution.id}`,
    title: copy.durableCriteria,
    compact: true,
    root: "root",
    components: criteriaComponents
  });

  // 4. Evidence surface
  if (detail.evidenceRefs.length > 0) {
    const evComponents: Record<string, A2uiComponentNode> = {};
    const evChildren: string[] = [];
    for (const [idx, evidence] of detail.evidenceRefs.entries()) {
      const summary = evidence.summary.startsWith("Run detail for completed step")
        ? copy.durableEvidenceForStep.replace(
            "{step}",
            currentSteps.find((step) => step.id === evidence.stepId)?.title ?? copy.durableEvidence
          )
        : evidence.summary;
      const itemChildren: string[] = [];
      const sumId = `ev_sum_${idx}`;
      evComponents[sumId] = { type: "text", content: summary, variant: "body" };
      itemChildren.push(sumId);

      const read = evidenceReads[evidence.id];
      const btnId = `ev_btn_${idx}`;
      evComponents[btnId] = {
        type: "button_group",
        disabled: busy,
        buttons: [
          {
            id: `read_${evidence.id}`,
            label: read ? copy.durableHideEvidence : copy.durableReadEvidence,
            variant: "secondary",
            command: "read_evidence",
            payload: { evidenceId: evidence.id }
          }
        ]
      };
      itemChildren.push(btnId);

      if (read?.content) {
        const contentId = `ev_content_${idx}`;
        evComponents[contentId] = { type: "text", content: read.content, variant: "mono" };
        itemChildren.push(contentId);
        const noteId = `ev_note_${idx}`;
        evComponents[noteId] = {
          type: "text",
          content: `${copy.durableEvidenceUntrusted}${read.truncated ? ` ${copy.durableEvidenceUnavailable}` : ""}`,
          variant: "muted"
        };
        itemChildren.push(noteId);
      } else if (read || evidence.status === "unavailable") {
        const noteId = `ev_unavail_${idx}`;
        evComponents[noteId] = {
          type: "text",
          content: read?.unavailableReason ?? evidence.unavailableReason ?? copy.durableEvidenceUnavailable,
          variant: "muted"
        };
        itemChildren.push(noteId);
      }

      const secId = `ev_sec_${idx}`;
      evComponents[secId] = { type: "stack", direction: "vertical", gap: "sm", children: itemChildren };
      evChildren.push(secId);
    }
    evComponents.root = { type: "stack", direction: "vertical", gap: "md", children: evChildren };
    surfaces.push({
      version: "a2ui/1.0",
      surfaceId: `durable-inspector:evidence:${detail.execution.id}`,
      title: copy.durableEvidence,
      compact: true,
      root: "root",
      components: evComponents
    });
  }

  return surfaces;
}
