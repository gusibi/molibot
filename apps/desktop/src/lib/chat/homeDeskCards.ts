import type {
  DesktopHandoverPending,
  DesktopHomeMemoryReview,
  DesktopHomeNotification,
  DesktopPlanListItem
} from "@molibot/desktop-contract";
import { actionOpens, payloadText } from "./homeNotificationView";

/**
 * Derives the cards Momo's home shows from already-loaded data. The click
 * routing and `AgentHomeInbox` both use this projection so "does home have cards"
 * can never drift from what the home actually renders.
 */
export interface HomeDeskCardsInput {
  notifications: ReadonlyArray<DesktopHomeNotification>;
  pending: ReadonlyArray<DesktopHandoverPending>;
  memoryReview?: DesktopHomeMemoryReview;
  plans: ReadonlyArray<DesktopPlanListItem>;
}

export interface HomeDeskCards {
  activeNotifications: DesktopHomeNotification[];
  actionItems: DesktopHomeNotification[];
  readyItems: DesktopHomeNotification[];
  visiblePlans: DesktopPlanListItem[];
  memoryPendingCount: number;
  skillDraftCount: number;
  showMemoryEntry: boolean;
  hasReadySection: boolean;
  hasCards: boolean;
}

export function deriveHomeDeskCards(input: HomeDeskCardsInput): HomeDeskCards {
  const activeNotifications = input.notifications.filter(
    (item) => item.type !== "memory-review" && item.type !== "session-completed"
  );
  const livePending = new Map(input.pending.map((item) => [item.id, item]));
  const actionItems = activeNotifications.filter((item) => {
    if (item.type !== "action-required") return false;
    const live = item.refId ? livePending.get(item.refId) : undefined;
    return Boolean(live || actionOpens(item));
  });
  const readyItems = activeNotifications.filter((item) => item.type !== "action-required");

  const memoryPendingCount = input.memoryReview?.pendingReviewCount ?? input.memoryReview?.items.length ?? 0;
  const skillDraftCount = input.memoryReview?.skillDraftCount ?? 0;
  const showMemoryEntry = memoryPendingCount > 0 || skillDraftCount > 0;

  const pendingPlanIds = new Set<string>();
  for (const item of input.pending) {
    if (item.planId) pendingPlanIds.add(item.planId);
    if (item.executionId) pendingPlanIds.add(item.executionId);
  }
  for (const item of actionItems) {
    if (item.refId) pendingPlanIds.add(item.refId);
    const planId = payloadText(item, "planId");
    if (planId) pendingPlanIds.add(planId);
    const executionId = payloadText(item, "executionId");
    if (executionId) pendingPlanIds.add(executionId);
  }
  const visiblePlans = input.plans.filter(
    (plan) =>
      !plan.projectId &&
      !plan.archived &&
      plan.status !== "cancelled" &&
      !pendingPlanIds.has(plan.planId) &&
      plan.status !== "completed"
  );

  const hasReadySection = readyItems.length > 0 || showMemoryEntry || visiblePlans.length > 0;
  const hasCards = actionItems.length > 0 || hasReadySection;
  return {
    activeNotifications,
    actionItems,
    readyItems,
    visiblePlans,
    memoryPendingCount,
    skillDraftCount,
    showMemoryEntry,
    hasReadySection,
    hasCards
  };
}
