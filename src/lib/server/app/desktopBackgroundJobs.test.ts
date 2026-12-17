import assert from "node:assert/strict";
import test from "node:test";
import type { Channel, Conversation } from "$lib/shared/types/message.js";
import type { ExternalSessionEntry } from "$lib/server/app/desktopExternalSessions.js";
import { encodeExternalSessionId } from "$lib/server/app/externalSessionsFromContexts.js";
import type { BackgroundJobPublicInfo } from "$lib/server/agent/backgroundJobs/types.js";
import type { BackgroundJobSessionSource } from "./desktopBackgroundJobs.js";
import {
  buildDesktopBackgroundJobItem,
  createDesktopBackgroundJobSessionResolver,
  projectDesktopBackgroundJobs,
  recordDesktopBackgroundJobNotification
} from "./desktopBackgroundJobs.js";
import { HomeNotificationStore } from "./homeNotifications.js";

function job(overrides: Partial<BackgroundJobPublicInfo> = {}): BackgroundJobPublicInfo {
  return {
    id: "job-1",
    status: "running",
    command: "sleep 5",
    cwd: "/tmp",
    executionTarget: "host",
    sandboxApplied: false,
    pid: 123,
    logPath: "/tmp/internal/job.log",
    exitCode: null,
    signal: null,
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: null,
    error: null,
    continuationStatus: "none",
    sessionId: "session-raw",
    projectId: null,
    agentId: null,
    channel: "web",
    ...overrides
  };
}

function conversation(id: string, channel: Channel, title: string, extra: Partial<Conversation> = {}): Conversation {
  return {
    id,
    channel,
    externalUserId: "owner",
    title,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...extra
  };
}

test("resolver maps external raw session ids to canonical desktop conversation ids", () => {
  const rawSessionId = "s-20260101-abc";
  const encoded = encodeExternalSessionId({
    channel: "telegram",
    botId: "moli_bot",
    chatId: "chat-42",
    sessionId: rawSessionId
  });
  const entry: ExternalSessionEntry = {
    conversation: conversation(encoded, "telegram", "Telegram thread", { agentId: "agent-1" }),
    channel: "telegram",
    externalUserId: "bot:moli_bot:chat:chat-42"
  };
  const resolver = createDesktopBackgroundJobSessionResolver({
    sessions: {
      getWebConversationOwner: () => null,
      getConversationById: () => null,
      getConversationProjectId: () => null,
      getProjectConversation: () => null
    },
    getRoom: () => null,
    sessionRoomId: () => undefined,
    roomSessions: () => [],
    listExternalMeta: () => [entry]
  });

  const resolved = resolver(job({ sessionId: rawSessionId, channel: "telegram" }));
  assert.equal(resolved.sessionId, encoded);
  assert.equal(resolved.title, "Telegram thread");
  assert.equal(resolved.agentId, "agent-1");
  assert.equal(resolved.roomId, null);
});

test("resolver covers web, project and room sessions", () => {
  const web = conversation("web-session", "web", "Web chat", { projectId: "p-web" });
  const project = conversation("project-session", "web", "Project chat", { projectId: "p-1", agentId: "agent-p" });
  const resolver = createDesktopBackgroundJobSessionResolver({
    sessions: {
      getWebConversationOwner: (id) => (id === "web-session" ? "owner" : null),
      getConversationById: (id, channel, owner) =>
        id === "web-session" && channel === "web" && owner === "owner" ? web : null,
      getConversationProjectId: (id) => (id === "project-session" ? "p-1" : null),
      getProjectConversation: (projectId, id) =>
        projectId === "p-1" && id === "project-session" ? project : null
    },
    getRoom: (id) => (id === "room-1" ? { id: "room-1", title: "Room alpha", primaryAgentId: "agent-r" } as never : null),
    sessionRoomId: (id) => (id === "room-session" ? "room-1" : undefined),
    roomSessions: (id) => (id === "room-1" ? [{ id: "room-session", title: "Room session title" }] : []),
    listExternalMeta: () => []
  });

  assert.deepEqual(resolver(job({ sessionId: "web-session", channel: "web" })), {
    sessionId: "web-session",
    title: "Web chat",
    projectId: "p-web",
    roomId: null,
    agentId: null
  });
  assert.deepEqual(resolver(job({ sessionId: "project-session", channel: "web" })), {
    sessionId: "project-session",
    title: "Project chat",
    projectId: "p-1",
    roomId: null,
    agentId: "agent-p"
  });
  const room = resolver(job({ sessionId: "room-session", channel: "web" }));
  assert.equal(room.sessionId, "room-session");
  assert.equal(room.title, "Room session title");
  assert.equal(room.roomId, "room-1");
  assert.equal(room.agentId, "agent-r");
});

test("projection filters by canonical desktop session id and hides internal paths", () => {
  const rawSessionId = "s-raw";
  const encoded = encodeExternalSessionId({
    channel: "feishu",
    botId: "bot-a",
    chatId: "chat-a",
    sessionId: rawSessionId
  });
  const resolver = (item: BackgroundJobSessionSource) => ({
    sessionId: item.id === "job-1" ? encoded : item.sessionId,
    title: "Feishu thread",
    projectId: null,
    roomId: null,
    agentId: null
  });
  const raw = job({ sessionId: rawSessionId, channel: "feishu" });
  const items = projectDesktopBackgroundJobs(
    [raw, job({ id: "job-2", sessionId: "other" })],
    { sessionId: encoded },
    resolver
  );
  assert.equal(items.length, 1);
  assert.equal(items[0]?.id, "job-1");
  assert.equal(items[0]?.sessionId, encoded);
  assert.equal("logPath" in (items[0] as unknown as Record<string, unknown>), false);
  const built = buildDesktopBackgroundJobItem(raw, resolver);
  assert.equal(built.sessionTitle, "Feishu thread");
});

test("background-job completion writes an unread session-completed home notification with canonical target", () => {
  const store = new HomeNotificationStore(":memory:");
  const rawSessionId = "s-bg-notify";
  const encoded = encodeExternalSessionId({
    channel: "weixin",
    botId: "wx-bot",
    chatId: "chat-wx",
    sessionId: rawSessionId
  });
  recordDesktopBackgroundJobNotification(
    store,
    {
      id: "bg-1",
      sessionId: rawSessionId,
      channel: "weixin",
      projectId: null,
      agentId: "default",
      storeBotId: "wx-bot",
      messageChatId: "chat-wx",
      finishedAt: "2026-01-01T00:05:00.000Z"
    },
    "安装完成，验证通过",
    () => ({
      sessionId: encoded,
      title: "微信会话",
      projectId: null,
      roomId: null,
      agentId: "default"
    })
  );
  const row = store.listUnread()[0];
  assert.equal(row?.type, "session-completed");
  assert.equal(row?.status, "unread");
  assert.equal(row?.payload.sessionId, encoded);
  assert.equal(row?.payload.title, "微信会话");
  assert.equal(row?.payload.preview, "安装完成，验证通过");
  assert.equal(row?.payload.backgroundJobId, "bg-1");
  assert.equal(row?.payload.channel, "weixin");
});

test("resolver rebuilds the canonical external id when no metadata sidecar exists", () => {
  const resolver = createDesktopBackgroundJobSessionResolver({
    sessions: {
      getWebConversationOwner: () => null,
      getConversationById: () => null,
      getConversationProjectId: () => null,
      getProjectConversation: () => null
    },
    getRoom: () => null,
    sessionRoomId: () => undefined,
    roomSessions: () => [],
    listExternalMeta: () => []
  });
  const resolved = resolver({
    sessionId: "s-bg-fallback",
    channel: "weixin",
    storeBotId: "wx-bot",
    messageChatId: "wx-chat",
    deliveryTarget: { chatId: "wx-chat" }
  });
  assert.equal(resolved.sessionId, encodeExternalSessionId({
    channel: "weixin",
    botId: "wx-bot",
    chatId: "wx-chat",
    sessionId: "s-bg-fallback"
  }));
});

test("projectDesktopBackgroundJobs isolates by agent/project/room and excludes trashed sessions", () => {
  const resolver = (source: BackgroundJobSessionSource) => ({
    sessionId: source.sessionId,
    title: source.sessionId,
    projectId: source.sessionId === "s-proj" ? "proj-1" : null,
    roomId: source.sessionId === "s-room" ? "room-1" : null,
    agentId: source.sessionId === "s-momo" || source.sessionId === "s-trashed"
      ? "momo"
      : source.sessionId === "s-momo1"
        ? "momo1"
        : null
  });
  const jobs = [
    job({ id: "j-momo", sessionId: "s-momo" }),
    job({ id: "j-momo1", sessionId: "s-momo1" }),
    job({ id: "j-trashed", sessionId: "s-trashed" }),
    job({ id: "j-proj", sessionId: "s-proj" }),
    job({ id: "j-room", sessionId: "s-room" })
  ];
  const isTrashed = (id: string) => id === "s-trashed";

  assert.deepEqual(
    projectDesktopBackgroundJobs(jobs, { agentId: "momo" }, resolver, isTrashed).map((item) => item.id),
    ["j-momo"]
  );
  assert.deepEqual(
    projectDesktopBackgroundJobs(jobs, { agentId: "momo1" }, resolver, isTrashed).map((item) => item.id),
    ["j-momo1"]
  );
  assert.deepEqual(
    projectDesktopBackgroundJobs(jobs, { projectId: "proj-1" }, resolver, isTrashed).map((item) => item.id),
    ["j-proj"]
  );
  assert.deepEqual(
    projectDesktopBackgroundJobs(jobs, { roomId: "room-1" }, resolver, isTrashed).map((item) => item.id),
    ["j-room"]
  );
});
