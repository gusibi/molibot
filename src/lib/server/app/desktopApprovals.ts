import type { ApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { buildBrokerApprovalRecord } from "$lib/server/agent/tools/toolRuntime.js";
import { buildHostBashApprovalPrompt, type HostBashApprovalPrompt } from "$lib/server/hostBash/index.js";
import type { DesktopApprovalDecision } from "$lib/shared/desktop.js";

export function listDesktopBrokerApprovals(
  broker: ApprovalBroker,
  sessionId: string
): HostBashApprovalPrompt[] {
  return broker
    .listPendingRequests()
    .filter((request) => request.sessionId === sessionId)
    .map((request) => {
      const toolId = request.action.toolName || request.capability;
      return buildHostBashApprovalPrompt(buildBrokerApprovalRecord({
        request,
        actorId: request.actorId,
        toolId,
        displayName: toolId,
        command: request.action.command ?? request.action.path ?? toolId,
        status: "pending"
      }));
    });
}

export function resolveDesktopBrokerApproval(
  broker: ApprovalBroker,
  input: {
    sessionId: string;
    requestId: string;
    decision: DesktopApprovalDecision;
  }
): { status: "approved" | "rejected" } | null {
  const request = broker.getRequest(input.requestId);
  if (request?.status !== "pending" || request.sessionId !== input.sessionId) return null;

  const status = input.decision === "reject" ? "rejected" : "approved";
  const selectedScope = input.decision === "approve_session"
    ? "session"
    : input.decision === "approve_persistent"
      ? "persistent"
      : "once";
  const resolved = broker.resolveRequest({
    requestId: input.requestId,
    status,
    ...(status === "approved" ? { selectedScope } : {})
  });
  return resolved.request ? { status } : null;
}

/**
 * Resolves a runtime recovery review from the home. It is a Broker approval
 * parked by the runtime itself, with no Session waiter to resume: resolving it
 * fires the global approval listener, which continues or abandons the parked
 * run. Other Broker approvals still resolve only from their source Session.
 */
export function resolveDesktopRecoveryReview(
  broker: ApprovalBroker,
  input: {
    requestId: string;
    decision: DesktopApprovalDecision;
  }
): { status: "approved" | "rejected" } | null {
  const request = broker.getRequest(input.requestId);
  if (request?.status !== "pending" || request.capability !== "recovery_review") return null;

  const status = input.decision === "reject" ? "rejected" : "approved";
  const resolved = broker.resolveRequest({
    requestId: input.requestId,
    status,
    ...(status === "approved" ? { selectedScope: "once" as const } : {})
  });
  return resolved.request ? { status } : null;
}
