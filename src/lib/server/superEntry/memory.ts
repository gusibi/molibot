import { randomUUID } from "node:crypto";
import { getRuntime } from "$lib/server/app/runtime.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import { ownerNamespace } from "$lib/server/memory/namespaces.js";
import type { MemoryScope } from "$lib/server/memory/types.js";
import type {
  SuperEntryMemoryContext,
  SuperEntryScope
} from "$lib/shared/superEntry.js";
import type { SuperEntryStore } from "./store.js";
import type { SuperEntryAccess } from "./config.js";
import { listDurableTasks, type DurableTaskSummary } from "./tasks.js";

export interface PreferenceStoreLike {
  isEnabled(): boolean;
  search(scope: MemoryScope, input: { query: string; limit?: number; mode?: "keyword" | "recent" | "hybrid" }): Promise<Array<{ id: string; content: string; type?: string; domain?: string; verificationStatus?: string; namespace?: string; state?: string }>>;
  createScopedCandidate?(scope: MemoryScope, input: any): any;
  confirmCandidate?(id: string, edit?: any): Promise<any>;
  add?(scope: MemoryScope, input: any): Promise<any>;
  capabilities?(): any;
}

export function defaultPreferenceStore(): PreferenceStoreLike | null {
  try {
    return getRuntime().memory as unknown as PreferenceStoreLike;
  } catch {
    return null;
  }
}

export function memoryScopeForSuperEntry(input: {
  scope: SuperEntryScope;
  scopeKey: string;
  access: SuperEntryAccess;
  operatorId: string;
  agentId?: string;
  projectId?: string;
  conversationId?: string;
}): MemoryScope {
  const isApp = input.scope.kind === "app";
  return {
    channel: input.scope.kind === "app" ? "web" : input.scope.channel,
    externalUserId: input.scopeKey,
    botId: input.scope.kind === "app" ? "web" : input.scope.instanceId,
    agentId: input.agentId,
    ownerId: input.operatorId || "owner",
    projectId: input.projectId,
    conversationId: input.conversationId,
    shareOwner: input.access.enabled
  };
}

/**
 * Only explicit/confirmed user preferences are stored long-term, through Mory.
 * One-off corrections and inferred facts never enter this path.
 */
export async function saveExplicitPreference(input: {
  scope: SuperEntryScope;
  scopeKey: string;
  access: SuperEntryAccess;
  operatorId: string;
  content: string;
  requestId: string;
  conversationId?: string;
  agentId?: string;
  projectId?: string;
  store?: PreferenceStoreLike | null;
}): Promise<{ saved: boolean; memoryId?: string; reason: string }> {
  const content = String(input.content ?? "").trim();
  if (!content) return { saved: false, reason: "empty_preference" };
  const gateway = input.store === undefined ? defaultPreferenceStore() : input.store;
  if (!gateway || !gateway.isEnabled()) return { saved: false, reason: "memory_disabled" };
  const memoryScope = memoryScopeForSuperEntry(input);
  const namespace = ownerNamespace(memoryScope.ownerId);
  const now = new Date().toISOString();
  try {
    if (gateway.createScopedCandidate && gateway.confirmCandidate) {
      const candidate = gateway.createScopedCandidate(memoryScope, {
        namespace,
        domain: "owner",
        type: "user_preference",
        subject: "super-entry 用户偏好",
        path: "",
        value: content,
        confidence: 1,
        reason: "super_entry_explicit_confirmed_preference",
        sources: [{
          channel: memoryScope.channel,
          sessionId: input.conversationId ?? input.requestId,
          conversationMessageId: input.requestId,
          observedAt: now
        }],
        layer: "long_term"
      });
      if (candidate?.id) {
        const confirmed = await gateway.confirmCandidate(candidate.id, { reason: "super_entry_explicit_confirmed_preference" });
        if (confirmed) return { saved: true, memoryId: confirmed.confirmedMemoryId ?? candidate.id, reason: "confirmed_candidate" };
      }
    }
    if (gateway.add) {
      const record = await gateway.add(memoryScope, {
        content,
        domain: "owner",
        namespace,
        type: "user_preference",
        verificationStatus: "confirmed",
        layer: "long_term",
        reason: "super_entry_explicit_confirmed_preference"
      });
      if (record) return { saved: true, memoryId: record.id, reason: "added" };
    }
  } catch {
    return { saved: false, reason: "memory_write_failed" };
  }
  return { saved: false, reason: "memory_write_unavailable" };
}

export async function buildMemoryContext(input: {
  scope: SuperEntryScope;
  scopeKey: string;
  access: SuperEntryAccess;
  operatorId: string;
  store: SuperEntryStore;
  preferenceStore?: PreferenceStoreLike | null;
  tasks?: DurableTaskSummary[];
  projects?: Array<{ id: string; name: string }>;
}): Promise<SuperEntryMemoryContext> {
  const store = input.store;
  const shortTerm = store.listShortTermMessages(input.scopeKey, 20);
  const activeRequests = store.listRequests({ scopeKey: input.scopeKey, statuses: ["queued", "running", "waiting_approval", "needs_verification", "needs_clarification"], limit: 100 });
  const topics = store.listTopics(input.scopeKey, 10);
  const pendingApprovalAttempts = activeRequests.flatMap((request) =>
    store.listAttempts(request.id).filter((attempt) => attempt.status === "waiting_approval" || attempt.approvalStatus === "pending")
  );
  const pendingApprovals = pendingApprovalAttempts.map((attempt) => ({
    requestId: attempt.requestId,
    summary: attempt.approvalRequestId ? `approval:${attempt.approvalRequestId}` : undefined
  }));
  const recentDeliveries = store.listDeliveries(input.scopeKey, { limit: 20 });

  const projectRecords: Array<{ id: string; name: string }> = input.projects ?? (
    input.scope.kind === "app" || input.access.projectIds.length > 0
      ? await import("$lib/server/projects/store.js").then((mod) => mod.getProjectStore().list())
      : []
  );
  const projects = projectRecords
    .filter((project) => input.scope.kind === "app" || input.access.projectIds.includes(project.id))
    .map((project) => ({ id: project.id, name: project.name }));

  let tasks: DurableTaskSummary[];
  if (input.tasks) {
    tasks = input.tasks;
  } else {
    try {
      tasks = listDurableTasks({ ownerId: input.operatorId || "owner" });
    } catch {
      tasks = [];
    }
  }
  const activeTasks: SuperEntryMemoryContext["workingMemory"]["activeTasks"] = tasks
    .filter((task) => !isTerminalTaskStatus(task.status))
    .filter((task) => !task.projectId || input.scope.kind === "app" || input.access.projectIds.includes(task.projectId))
    .slice(0, 20)
    .map((task) => ({ id: task.id, title: task.title || task.goal, status: task.status }));

  // In-flight requests not yet represented by durable tasks also count as active tasks.
  for (const request of activeRequests) {
    if (activeTasks.length >= 20) break;
    if (request.status !== "running" && request.status !== "queued" && request.status !== "waiting_approval") continue;
    if (!activeTasks.some((task) => task.id === request.id)) {
      activeTasks.push({ id: request.id, title: request.text.slice(0, 80), status: request.status, requestId: request.id });
    }
  }

  const gateway = input.preferenceStore === undefined ? defaultPreferenceStore() : input.preferenceStore;
  let longTerm: SuperEntryMemoryContext["longTerm"] = [];
  if (gateway && gateway.isEnabled()) {
    const memoryScope = memoryScopeForSuperEntry({
      scope: input.scope,
      scopeKey: input.scopeKey,
      access: input.access,
      operatorId: input.operatorId
    });
    try {
      const records = await gateway.search(memoryScope, { query: "偏好 喜欢 习惯 preference", mode: "keyword", limit: 12 });
      longTerm = records
        .filter((record) => record.domain === "owner" || record.type === "user_preference")
        .filter((record) => record.state !== "archived")
        .map((record) => ({ id: record.id, content: record.content, confirmed: true, scope: record.namespace }));
    } catch {
      longTerm = [];
    }
  }

  return {
    shortTerm,
    workingMemory: { projects, topics, activeTasks, pendingApprovals, recentDeliveries },
    longTerm
  };
}

export function isTerminalTaskStatus(status: string): boolean {
  return ["completed", "done", "failed", "cancelled", "canceled", "closed", "archived"].includes(String(status).toLowerCase());
}

export { randomUUID };
