import assert from "node:assert/strict";
import test from "node:test";
import type {
  DesktopAgentActivityItem,
  DesktopAgentActivityRunItem,
  DesktopConversationItem,
  DesktopHomeNotification
} from "@molibot/desktop-contract";
import {
  RECENT_FINISHED_SESSION_WINDOW_MS,
  resolveAgentSidebarClick
} from "./agentSidebarClick";

function session(
  id: string,
  overrides: Partial<DesktopConversationItem> = {}
): DesktopConversationItem {
  return {
    sessionId: id,
    agentSessionId: id,
    agentId: "default",
    title: `Session ${id}`,
    updatedAt: "2026-12-19T10:00:00.000Z",
    botId: "personal",
    botName: "Personal",
    botDeleted: false,
    channel: "web",
    purpose: "conversation",
    readOnly: false,
    ...overrides
  };
}

function run(
  runId: string,
  sessionId: string,
  startedAt: string,
  status: DesktopAgentActivityRunItem["status"] = "working"
): DesktopAgentActivityRunItem {
  return {
    status,
    runId,
    sessionId,
    channel: "web",
    botId: "personal",
    botName: "Personal",
    taskPreview: "Work",
    startedAt,
    finishedAt: "",
    subagents: []
  };
}

function activity(
  agentId: string,
  runs: DesktopAgentActivityRunItem[]
): DesktopAgentActivityItem {
  return {
    agentId,
    status: "working",
    runId: runs[0]?.runId ?? "",
    sessionId: runs[0]?.sessionId ?? "",
    channel: "web",
    botId: "personal",
    botName: "Personal",
    taskPreview: "Work",
    startedAt: runs[0]?.startedAt ?? "",
    finishedAt: "",
    subagents: [],
    runs
  };
}

function unread(
  id: string,
  sessionId: string,
  completedAt: string,
  overrides: Partial<DesktopHomeNotification> = {}
): DesktopHomeNotification {
  return {
    id,
    type: "session-completed",
    refId: sessionId,
    status: "unread",
    createdAt: completedAt,
    updatedAt: completedAt,
    payload: {
      sessionId,
      completedAt,
      agentId: "default",
      channel: "web"
    },
    ...overrides
  };
}

test("clicking the Agent whose session is open goes home even when it is running", () => {
  const s = session("s-1", { lastAssistantAt: "2026-12-19T10:05:00.000Z" });
  const target = resolveAgentSidebarClick({
    agentId: "default",
    currentSessionAgentId: "default",
    sessions: [s],
    activity: activity("default", [run("r-1", "s-1", "2026-12-19T10:04:00.000Z")]),
    notifications: [unread("n-1", "s-1", "2026-12-19T10:06:00.000Z")]
  });
  assert.deepEqual(target, { kind: "home", reason: "current-session" });
});

test("clicking the Agent already showing its home stays home", () => {
  const target = resolveAgentSidebarClick({
    agentId: "default",
    currentHomeAgentId: "default",
    sessions: [session("s-1", { lastAssistantAt: "2026-12-19T10:05:00.000Z" })],
    now: Date.parse("2026-12-19T10:10:00.000Z")
  });
  assert.deepEqual(target, { kind: "home", reason: "current-home" });
});

test("running sessions win and the most recently started run opens", () => {
  const older = session("s-older");
  const newer = session("s-newer");
  const target = resolveAgentSidebarClick({
    agentId: "default",
    sessions: [older, newer, session("s-wrong", { agentId: "writer" })],
    activity: activity("default", [
      run("run-newer", "s-newer", "2026-12-19T10:05:00.000Z"),
      run("run-older", "s-older", "2026-12-19T10:02:00.000Z"),
      run("run-done", "s-older", "2026-12-19T10:09:00.000Z", "completed")
    ]),
    notifications: [unread("n-1", "s-older", "2026-12-19T10:10:00.000Z")]
  });
  assert.equal(target.kind, "session");
  assert.equal(target.kind === "session" && target.reason, "running");
  assert.equal(target.kind === "session" && target.item.sessionId, "s-newer");
});

test("running external sessions match the raw Agent runtime session id", () => {
  const external = session("opaque-external", {
    agentSessionId: "raw-external",
    agentId: "writer",
    channel: "telegram",
    readOnly: true
  });
  const target = resolveAgentSidebarClick({
    agentId: "writer",
    sessions: [external],
    activity: activity("writer", [run("run-ext", "raw-external", "2026-12-19T10:05:00.000Z")])
  });
  assert.equal(target.kind, "session");
  assert.equal(target.kind === "session" && target.item.sessionId, "opaque-external");
});

test("Momo cards beat unread and recent sessions but never a running session", () => {
  const recent = session("s-recent", {
    agentId: "default",
    lastAssistantAt: "2026-12-19T10:05:00.000Z"
  });
  const cards = resolveAgentSidebarClick({
    agentId: "default",
    sessions: [recent],
    notifications: [unread("n-1", "s-recent", "2026-12-19T10:06:00.000Z")],
    momoHasCards: true,
    now: Date.parse("2026-12-19T10:10:00.000Z")
  });
  assert.deepEqual(cards, { kind: "home", reason: "momo-cards" });

  const running = resolveAgentSidebarClick({
    agentId: "default",
    sessions: [recent],
    activity: activity("default", [run("r-1", "s-recent", "2026-12-19T10:09:00.000Z")]),
    notifications: [unread("n-1", "s-recent", "2026-12-19T10:06:00.000Z")],
    momoHasCards: true
  });
  assert.equal(running.kind, "session");
  assert.equal(running.kind === "session" && running.reason, "running");

  const nonMomo = resolveAgentSidebarClick({
    agentId: "writer",
    sessions: [session("s-writer", { agentId: "writer", lastAssistantAt: "2026-12-19T10:05:00.000Z" })],
    momoHasCards: true,
    now: Date.parse("2026-12-19T10:10:00.000Z")
  });
  assert.equal(nonMomo.kind, "session");
  assert.equal(nonMomo.kind === "session" && nonMomo.reason, "recent");
});

test("unread completion uses the latest completed session and ignores projects, other Agents and read rows", () => {
  const s1 = session("s-1", { agentId: "writer" });
  const s2 = session("s-2", { agentId: "writer" });
  const target = resolveAgentSidebarClick({
    agentId: "writer",
    sessions: [s1, s2],
    notifications: [
      unread("n-project", "s-2", "2026-12-19T10:09:00.000Z", {
        projectId: "p-1",
        payload: { sessionId: "s-2", completedAt: "2026-12-19T10:09:00.000Z", agentId: "writer", projectId: "p-1", channel: "web" }
      }),
      unread("n-other", "s-2", "2026-12-19T10:08:00.000Z", {
        payload: { sessionId: "s-2", completedAt: "2026-12-19T10:08:00.000Z", agentId: "default", channel: "web" }
      }),
      unread("n-read", "s-2", "2026-12-19T10:07:00.000Z", { status: "read" }),
      unread("n-missing", "s-missing", "2026-12-19T10:06:30.000Z", {
        payload: { sessionId: "s-missing", completedAt: "2026-12-19T10:06:30.000Z", agentId: "writer", channel: "web" }
      }),
      // Older createdAt but newer completion time — completion order wins.
      unread("n-2", "s-2", "2026-12-19T10:06:00.000Z", {
        createdAt: "2026-12-18T00:00:00.000Z",
        payload: { sessionId: "s-2", completedAt: "2026-12-19T10:06:00.000Z", agentId: "writer", channel: "web" }
      }),
      unread("n-1", "s-1", "2026-12-19T10:05:00.000Z", {
        payload: { sessionId: "s-1", completedAt: "2026-12-19T10:05:00.000Z", agentId: "writer", channel: "web" }
      })
    ],
    now: Date.parse("2026-12-19T10:10:00.000Z")
  });
  assert.equal(target.kind, "session");
  assert.equal(target.kind === "session" && target.reason, "unread");
  assert.equal(target.kind === "session" && target.item.sessionId, "s-2");
});

test("unread sessions beat recent sessions even when the recent one has a newer reply", () => {
  const unreadSession = session("s-unread", {
    agentId: "writer",
    lastAssistantAt: "2026-12-19T09:00:00.000Z"
  });
  const recentSession = session("s-recent", {
    agentId: "writer",
    lastAssistantAt: "2026-12-19T10:05:00.000Z"
  });
  const target = resolveAgentSidebarClick({
    agentId: "writer",
    sessions: [unreadSession, recentSession],
    notifications: [unread("n-1", "s-unread", "2026-12-19T09:00:00.000Z", {
      payload: { sessionId: "s-unread", completedAt: "2026-12-19T09:00:00.000Z", agentId: "writer", channel: "web" }
    })],
    now: Date.parse("2026-12-19T10:10:00.000Z")
  });
  assert.equal(target.kind, "session");
  assert.equal(target.kind === "session" && target.reason, "unread");
  assert.equal(target.kind === "session" && target.item.sessionId, "s-unread");
});

test("recent sessions use the latest AI reply timestamp, not user messages or metadata edits", () => {
  const replyLater = session("s-a", {
    agentId: "writer",
    updatedAt: "2026-12-19T10:30:00.000Z",
    lastAssistantAt: "2026-12-19T10:05:00.000Z"
  });
  const replyEarlier = session("s-b", {
    agentId: "writer",
    updatedAt: "2026-12-19T10:06:00.000Z",
    lastAssistantAt: "2026-12-19T10:04:00.000Z"
  });
  const target = resolveAgentSidebarClick({
    agentId: "writer",
    sessions: [replyEarlier, replyLater],
    now: Date.parse("2026-12-19T10:40:00.000Z")
  });
  assert.equal(target.kind, "session");
  assert.equal(target.kind === "session" && target.reason, "recent");
  assert.equal(target.kind === "session" && target.item.sessionId, "s-a");
});

test("recent sessions fall outside the 60 minute window from the last AI reply", () => {
  const now = Date.parse("2026-12-19T11:00:00.000Z");
  const exactlyBoundary = session("s-boundary", {
    agentId: "writer",
    lastAssistantAt: "2026-12-19T10:00:00.000Z"
  });
  const atBoundary = resolveAgentSidebarClick({
    agentId: "writer",
    sessions: [exactlyBoundary],
    now
  });
  assert.equal(atBoundary.kind, "session");
  assert.equal(atBoundary.kind === "session" && atBoundary.reason, "recent");

  const expired = session("s-expired", {
    agentId: "writer",
    lastAssistantAt: "2026-12-19T09:59:59.999Z"
  });
  const afterWindow = resolveAgentSidebarClick({
    agentId: "writer",
    sessions: [expired],
    now,
    recentWindowMs: RECENT_FINISHED_SESSION_WINDOW_MS
  });
  assert.deepEqual(afterWindow, { kind: "home", reason: "empty" });
});

test("rooms and non-conversation sessions are never navigation targets", () => {
  const target = resolveAgentSidebarClick({
    agentId: "default",
    sessions: [
      session("s-room", { roomId: "s-room", lastAssistantAt: "2026-12-19T10:05:00.000Z" }),
      session("s-project", { purpose: "project", lastAssistantAt: "2026-12-19T10:05:00.000Z" })
    ],
    now: Date.parse("2026-12-19T10:10:00.000Z")
  });
  assert.deepEqual(target, { kind: "home", reason: "empty" });
});
