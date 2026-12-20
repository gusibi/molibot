import assert from "node:assert/strict";
import test from "node:test";
import type {
  DesktopHandoverPending,
  DesktopHomeMemoryReview,
  DesktopHomeNotification,
  DesktopPlanListItem
} from "@molibot/desktop-contract";
import { deriveHomeDeskCards } from "./homeDeskCards";

function notification(
  id: string,
  type: DesktopHomeNotification["type"],
  overrides: Partial<DesktopHomeNotification> = {}
): DesktopHomeNotification {
  return {
    id,
    type,
    refId: id,
    status: "unread",
    createdAt: "2026-12-19T10:00:00.000Z",
    updatedAt: "2026-12-19T10:00:00.000Z",
    payload: {},
    ...overrides
  };
}

function pending(id: string, overrides: Partial<DesktopHandoverPending> = {}): DesktopHandoverPending {
  return {
    id,
    kind: "approval",
    title: "Approve",
    createdAt: "2026-12-19T10:00:00.000Z",
    agentId: "default",
    actionable: true,
    ...overrides
  };
}

function plan(id: string, overrides: Partial<DesktopPlanListItem> = {}): DesktopPlanListItem {
  return {
    planId: id,
    shortHandle: id,
    title: `Plan ${id}`,
    summary: "",
    status: "running",
    planStatus: "in_progress",
    archived: false,
    version: 1,
    currentPlanVersion: 1,
    progress: { completed: 0, total: 1 },
    createdAt: "2026-12-19T09:00:00.000Z",
    updatedAt: "2026-12-19T09:00:00.000Z",
    ...overrides
  };
}

const emptyReview: DesktopHomeMemoryReview = {
  items: [],
  hasMore: false,
  unavailable: false
};

test("home desk cards exclude chat completions and memory rows from the inbox", () => {
  const cards = deriveHomeDeskCards({
    notifications: [
      notification("n-session", "session-completed"),
      notification("n-memory", "memory-review"),
      notification("n-ready", "task-result"),
      notification("n-live", "action-required"),
      notification("n-orphan", "action-required")
    ],
    pending: [pending("n-live")],
    memoryReview: emptyReview,
    plans: []
  });
  assert.deepEqual(cards.activeNotifications.map((item) => item.id), ["n-ready", "n-live", "n-orphan"]);
  assert.deepEqual(cards.actionItems.map((item) => item.id), ["n-live"]);
  assert.deepEqual(cards.readyItems.map((item) => item.id), ["n-ready"]);
  assert.equal(cards.hasCards, true);
});

test("action-required rows open when they carry a source, even without live pending state", () => {
  const cards = deriveHomeDeskCards({
    notifications: [
      notification("n-plan", "action-required", { payload: { planId: "p-plan" } }),
      notification("n-session", "action-required", { payload: { sessionId: "s-1" } }),
      notification("n-none", "action-required")
    ],
    pending: [],
    memoryReview: emptyReview,
    plans: []
  });
  assert.deepEqual(cards.actionItems.map((item) => item.id), ["n-plan", "n-session"]);
});

test("memory entry counts as cards when reviews or skill drafts are pending", () => {
  const reviews = deriveHomeDeskCards({
    notifications: [],
    pending: [],
    memoryReview: { ...emptyReview, pendingReviewCount: 2 },
    plans: []
  });
  assert.equal(reviews.showMemoryEntry, true);
  assert.equal(reviews.hasReadySection, true);
  assert.equal(reviews.hasCards, true);

  const items = deriveHomeDeskCards({
    notifications: [],
    pending: [],
    memoryReview: { ...emptyReview, items: [{} as DesktopHomeMemoryReview["items"][number]] },
    plans: []
  });
  assert.equal(items.showMemoryEntry, true);

  const drafts = deriveHomeDeskCards({
    notifications: [],
    pending: [],
    memoryReview: { ...emptyReview, skillDraftCount: 1 },
    plans: []
  });
  assert.equal(drafts.showMemoryEntry, true);
  assert.equal(drafts.hasCards, true);
});

test("visible plans exclude projects, archived, cancelled, completed and pending actions", () => {
  const cards = deriveHomeDeskCards({
    notifications: [
      notification("n-action", "action-required", { refId: "plan-by-ref", payload: { planId: "plan-by-payload", executionId: "exec-by-payload" } })
    ],
    pending: [
      pending("pending-1", { planId: "plan-pending", executionId: "exec-pending" })
    ],
    memoryReview: emptyReview,
    plans: [
      plan("visible"),
      plan("project", { projectId: "p-1" }),
      plan("archived", { archived: true }),
      plan("cancelled", { status: "cancelled" }),
      plan("completed", { status: "completed" }),
      plan("plan-by-ref"),
      plan("plan-by-payload"),
      plan("exec-by-payload"),
      plan("plan-pending"),
      plan("exec-pending")
    ]
  });
  assert.deepEqual(cards.visiblePlans.map((item) => item.planId), ["visible"]);
  assert.equal(cards.hasCards, true);
});

test("no cards means empty action, ready, memory and plan sections", () => {
  const cards = deriveHomeDeskCards({
    notifications: [notification("n-session", "session-completed")],
    pending: [],
    memoryReview: emptyReview,
    plans: [plan("done", { status: "completed" })]
  });
  assert.equal(cards.showMemoryEntry, false);
  assert.equal(cards.visiblePlans.length, 0);
  assert.equal(cards.hasReadySection, false);
  assert.equal(cards.hasCards, false);
});
