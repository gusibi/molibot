import { PlanService } from "$lib/server/agent/plans/service.js";
import { buildKanbanTaskBrief } from "$lib/server/agent/durable/kanbanRuntime.js";
import { getDurableExecutionStore } from "$lib/server/agent/durable/store.js";
import { appendTaskConversationMessage } from "$lib/server/app/kanbanConversation.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import { toWebExternalUserId } from "$lib/server/web/identity.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type {
  CreateKanbanTaskInput,
  KanbanApprovalPolicy,
  KanbanCompletionSource,
  KanbanMemberSnapshot,
  KanbanTaskForm,
  PlanCriterionInput,
  PlanDetail
} from "$lib/server/agent/durable/types.js";

export interface CreateKanbanTaskWithConversationInput {
  ownerId: string;
  botId?: string;
  form: KanbanTaskForm;
  title: string;
  goal: string;
  agentId?: string;
  coordinatorAgentId?: string;
  members?: KanbanMemberSnapshot[];
  projectId?: string;
  workDir?: string;
  completionConditions?: PlanCriterionInput[];
  completionSource?: KanbanCompletionSource;
  budgetTokenLimit?: number;
  handoffLimit?: number;
  approvalPolicy?: KanbanApprovalPolicy;
  humanAcceptance?: boolean;
  autoStart?: boolean;
  /** Internal callers (trigger plugins) only — never forwarded from unauthenticated HTTP forms. */
  sourceType?: string;
  externalId?: string;
  sourceUrl?: string;
  kanbanTaskId?: string;
}

export interface KanbanCreationDeps {
  sessions: SessionStore;
  plans?: PlanService;
  hasProject?: (projectId: string) => boolean;
}

function cleanupTaskConversation(
  sessions: SessionStore,
  conversation: { id: string },
  projectId: string,
  sessionOwner: string
): void {
  try {
    if (projectId) sessions.deleteProjectConversation(projectId, conversation.id);
    else sessions.deleteConversation(conversation.id, "web", sessionOwner);
  } catch { /* best-effort cleanup */ }
}

/**
 * Shared Kanban task creation entrypoint used by both the Desktop Plans API
 * and trigger plugins. Persists the task without eagerly allocating sidebar
 * conversations; call `ensureKanbanTaskConversation` once the task actually
 * claims a slot and begins executing so queued/planned tasks never flood the
 * session list.
 */
export function createKanbanTaskWithConversation(
  input: CreateKanbanTaskWithConversationInput,
  deps: KanbanCreationDeps
): PlanDetail {
  const plans = deps.plans ?? new PlanService();
  const hasProject = deps.hasProject ?? ((id: string) => Boolean(getProjectStore().get(id)));
  const form = input.form === "team" ? "team" : "single";
  const projectId = (input.projectId ?? "").trim();
  const title = input.title.trim();
  const goal = input.goal.trim();

  if (projectId && !hasProject(projectId)) throw new Error("Unknown project.");

  const createPayload: CreateKanbanTaskInput = {
    ownerId: input.ownerId,
    botId: (input.botId ?? "default").trim() || "default",
    form,
    title,
    goal,
    ...(input.kanbanTaskId ? { kanbanTaskId: input.kanbanTaskId } : {}),
    ...(input.agentId?.trim() ? { agentId: input.agentId.trim() } : {}),
    ...(input.coordinatorAgentId?.trim() ? { coordinatorAgentId: input.coordinatorAgentId.trim() } : {}),
    ...(input.members && input.members.length > 0 ? { members: input.members } : {}),
    ...(projectId ? { projectId } : {}),
    ...(input.workDir?.trim() ? { workDir: input.workDir.trim() } : {}),
    ...(input.completionConditions && input.completionConditions.length > 0 ? { completionConditions: input.completionConditions } : {}),
    ...(input.completionSource ? { completionSource: input.completionSource } : {}),
    ...(typeof input.budgetTokenLimit === "number" && Number.isFinite(input.budgetTokenLimit) ? { budgetTokenLimit: input.budgetTokenLimit } : {}),
    ...(typeof input.handoffLimit === "number" && Number.isFinite(input.handoffLimit) && input.handoffLimit > 0 ? { handoffLimit: input.handoffLimit } : {}),
    ...(input.approvalPolicy ? { approvalPolicy: input.approvalPolicy } : {}),
    ...(input.humanAcceptance === true ? { humanAcceptance: true } : {}),
    ...(input.sourceType?.trim() ? { sourceType: input.sourceType.trim() } : {}),
    ...(input.externalId?.trim() ? { externalId: input.externalId.trim() } : {}),
    ...(input.sourceUrl?.trim() ? { sourceUrl: input.sourceUrl.trim() } : {}),
    autoStart: input.autoStart !== false
  };
  return plans.createKanbanTask(createPayload);
}

/**
 * Idempotently provisions the visible task conversation (plus read-only child
 * sessions for Team members) and seeds it with the task brief and any pending
 * inputs queued before the first round. Intended to run when the task acquires
 * its slot and starts executing.
 */
export function ensureKanbanTaskConversation(
  executionId: string,
  deps: Pick<KanbanCreationDeps, "sessions" | "hasProject">
): string | undefined {
  const store = getDurableExecutionStore();
  const detail = store.getDetail(executionId);
  const task = store.kanban.getTask(executionId);
  if (!detail || !task) return undefined;
  const existing = detail.execution.sourceUiSessionId?.trim();
  if (existing) return existing;

  const hasProject = deps.hasProject ?? ((id: string) => Boolean(getProjectStore().get(id)));
  const projectId = (task.projectId ?? "").trim();
  const executorAgentId = String((task.form === "team" ? task.coordinatorAgentId : task.currentAgentId) ?? "").trim();
  if (!projectId && !executorAgentId) return undefined;
  if (projectId && !hasProject(projectId)) return undefined;

  const sessionOwner = toWebExternalUserId("kanban", "desktop");
  const title = task.title.trim();
  const goal = task.goal.trim();
  const conversation = projectId
    ? deps.sessions.createProjectConversation(projectId, sessionOwner, "web", "kanban")
    : deps.sessions.createWebConversation(sessionOwner, "kanban", executorAgentId || undefined);
  const memberSessions: Array<{ agentId: string; sessionId: string }> = [];

  try {
    if (projectId) deps.sessions.renameProjectConversation(projectId, conversation.id, title);
    else deps.sessions.renameConversation(conversation.id, "web", sessionOwner, title);

    if (task.form === "team") {
      const coordinatorAgentId = String(task.coordinatorAgentId ?? "").trim();
      for (const member of task.members ?? []) {
        const memberAgentId = String(member.agentId ?? "").trim();
        if (!memberAgentId || memberAgentId === coordinatorAgentId) continue;
        const memberName = String(member.name ?? "").trim() || memberAgentId;
        const child = deps.sessions.createWebConversation(sessionOwner, "kanban", memberAgentId, conversation.id);
        deps.sessions.renameConversation(child.id, "web", sessionOwner, `${title} · ${memberName}`);
        memberSessions.push({ agentId: memberAgentId, sessionId: child.id });
      }
    }

    const criteria = detail.acceptanceCriteria
      .filter((criterion) => criterion.planVersion === detail.execution.currentPlanVersion)
      .map((criterion) => String(criterion.description ?? "").trim())
      .filter(Boolean);
    const targetConv = { ...conversation, ...(projectId ? {} : { agentId: executorAgentId }) };
    appendTaskConversationMessage(
      deps.sessions,
      targetConv,
      projectId,
      buildKanbanTaskBrief({
        title,
        goal: goal || title,
        ...(task.workDir?.trim() ? { workDir: task.workDir.trim() } : {}),
        conditions: criteria
      })
    );

    const pendingInputs = store.kanban.listInputs(executionId, true);
    for (const pending of pendingInputs) {
      const text = String(pending.text ?? "").trim();
      if (text) appendTaskConversationMessage(deps.sessions, targetConv, projectId, text);
    }

    const bound = store.kanban.bindConversation(executionId, conversation.id, memberSessions);
    if (bound && bound !== conversation.id) {
      for (const memberSession of memberSessions) {
        try { deps.sessions.deleteConversation(memberSession.sessionId, "web", sessionOwner); } catch { /* best-effort cleanup */ }
      }
      cleanupTaskConversation(deps.sessions, conversation, projectId, sessionOwner);
      return bound;
    }
    return conversation.id;
  } catch (cause) {
    for (const memberSession of memberSessions) {
      try { deps.sessions.deleteConversation(memberSession.sessionId, "web", sessionOwner); } catch { /* best-effort cleanup */ }
    }
    cleanupTaskConversation(deps.sessions, conversation, projectId, sessionOwner);
    throw cause;
  }
}

export interface TriggeredKanbanSubmissionResult {
  created: boolean;
  executionId: string;
  item?: PlanDetail;
}

/**
 * Idempotent trigger-plugin submission entrypoint. Deduplicates by
 * `externalId` against persisted Kanban tasks before allocating any
 * conversation or execution record.
 */
export function submitTriggeredKanbanTask(
  input: CreateKanbanTaskWithConversationInput & { sourceType: string; externalId: string },
  deps: KanbanCreationDeps & { getExistingByExternalId?: (externalId: string) => { executionId: string } | null }
): TriggeredKanbanSubmissionResult {
  const externalId = input.externalId.trim();
  const sourceType = input.sourceType.trim();
  if (!externalId) throw new Error("Trigger submission requires a non-empty externalId.");
  if (!sourceType) throw new Error("Trigger submission requires a non-empty sourceType.");

  const lookup = deps.getExistingByExternalId ?? ((id: string) => getDurableExecutionStore().kanban.getTaskByExternalId(id));
  const existing = lookup(externalId);
  if (existing) {
    return { created: false, executionId: existing.executionId };
  }

  const item = createKanbanTaskWithConversation({ ...input, sourceType, externalId }, deps);
  return { created: true, executionId: item.execution.id, item };
}
