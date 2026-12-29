import { DurableExecutionStore } from "$lib/server/agent/durable/store.js";

export interface DurableTaskSummary {
  id: string;
  title: string;
  goal: string;
  status: string;
  projectId?: string;
  createdAt: string;
  updatedAt: string;
  terminalAt?: string;
}

/**
 * Read-only projection of durable executions/kanban tasks through the existing
 * store API. Super entry never creates or mutates durable tasks directly.
 */
export function listDurableTasks(input: { ownerId: string; statuses?: string[]; store?: DurableExecutionStore }): DurableTaskSummary[] {
  const store = input.store ?? new DurableExecutionStore();
  const summaries = store.kanban.listExecutionSummaries({ ownerId: input.ownerId, statuses: input.statuses });
  return summaries.map((item) => ({
    id: item.executionId,
    title: item.title || item.goal,
    goal: item.goal,
    status: item.status,
    projectId: item.projectId ?? undefined,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    terminalAt: isTerminalStatus(item.status) ? item.updatedAt : undefined
  }));
}

function isTerminalStatus(status: string): boolean {
  return ["completed", "done", "failed", "cancelled", "canceled", "closed"].includes(String(status).toLowerCase());
}
