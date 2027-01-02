import { dirname as sessionDataRoot } from "node:path";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { SessionStore } from "$lib/server/sessions/store.js";
import { encodeExternalSessionId, rebuildExternalSessionMetadata } from "$lib/server/app/externalSessionsFromContexts.js";
import { DatabaseSync } from "node:sqlite";
import { TurnOrchestrator } from "$lib/server/agent/core/turnOrchestrator.js";
import {
  buildBotNameResolver,
  buildExternalItems,
  buildWebItems,
  classifyWebPurpose,
  clampLimit,
  decodeCursor,
  encodeCursor,
  listDesktopConversations,
  listDesktopAgentConversations,
  listDesktopSessionRuns,
  parseSuperMomoSource,
  parseWebProfileId,
  queryConversationSearchGroup,
  searchDesktopConversations,
  queryConversations,
  sortItems,
  type BotNameResolver,
  type DesktopConversationQueryContext
} from "./desktopConversations.js";
import type {
  DesktopConversationChannel,
  DesktopConversationItem,
  DesktopConversationSearchItem
} from "$lib/shared/desktop.js";
import type { ExternalSessionEntry } from "./desktopExternalSessions.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";

function webItem(id: string, updatedAt: string, opts: Partial<DesktopConversationItem> = {}): DesktopConversationItem {
  return {
    sessionId: id,
    title: opts.title ?? `Session ${id}`,
    updatedAt,
    botId: opts.botId ?? "bot-a",
    botName: opts.botName ?? "Bot A",
    botDeleted: opts.botDeleted ?? false,
    channel: "web",
    purpose: "conversation",
    readOnly: false,
    latestMessagePreview: opts.latestMessagePreview
  };
}

function searchItem(
  source: DesktopConversationSearchItem["source"],
  id: string,
  updatedAt: string,
  overrides: Partial<DesktopConversationSearchItem> = {}
): DesktopConversationSearchItem {
  return {
    source,
    sessionId: id,
    title: overrides.title ?? `Session ${id}`,
    updatedAt,
    channel: source === "project" ? "web" : source,
    contextId: overrides.contextId ?? `${source}-context`,
    contextName: overrides.contextName ?? `${source} context`,
    contextDeleted: false,
    readOnly: source !== "web" && source !== "project",
    latestMessagePreview: overrides.latestMessagePreview,
    projectId: overrides.projectId,
    botId: overrides.botId
  };
}

const fakeResolver: BotNameResolver = {
  webName: (profileId) => (profileId === "deleted"
    ? { name: "deleted", deleted: true }
    : { name: `Bot-${profileId}`, deleted: false }),
  externalName: (_channel, botId, fallback) => (botId === "ext-deleted"
    ? { name: fallback ?? botId, deleted: true }
    : { name: `Ext-${botId}`, deleted: false })
};

test("clampLimit caps to [1,100] with a fallback", () => {
  assert.equal(clampLimit(undefined), 10);
  assert.equal(clampLimit(0), 10);
  assert.equal(clampLimit(-5), 10);
  assert.equal(clampLimit(5), 5);
  assert.equal(clampLimit(100), 100);
  assert.equal(clampLimit(999), 100);
});

test("parseWebProfileId recovers the profile id from a web externalUserId", () => {
  assert.equal(parseWebProfileId("web:personal:web-anonymous"), "personal");
  assert.equal(parseWebProfileId("web:default:web-anonymous"), "default");
  assert.equal(parseWebProfileId("chat:123:default"), "");
  assert.equal(parseWebProfileId(""), "");
});

test("encodeCursor / decodeCursor round-trip and reject malformed input", () => {
  const item = webItem("s-1", "2026-07-01T00:00:00Z");
  const cursor = encodeCursor(item);
  const decoded = decodeCursor(cursor);
  assert.deepEqual(decoded, { updatedAt: "2026-07-01T00:00:00Z", sessionId: "s-1" });
  assert.equal(decodeCursor("not-valid-base64!!"), null);
  assert.equal(decodeCursor(Buffer.from("no-separator", "utf8").toString("base64url")), null);
});

test("sortItems is newest-first, tie-broken by sessionId desc", () => {
  const items = [
    webItem("b", "2026-07-01T00:00:00Z"),
    webItem("a", "2026-07-01T00:00:00Z"),
    webItem("c", "2026-07-02T00:00:00Z")
  ];
  const sorted = sortItems(items);
  assert.deepEqual(sorted.map((it) => it.sessionId), ["c", "b", "a"]);
});

test("queryConversations paginates with a stable cursor (no dup / no omit on insert)", () => {
  // 12 items, t1 (oldest) .. t12 (newest). Zero-padded ids keep string sort honest.
  const items: DesktopConversationItem[] = [];
  for (let i = 1; i <= 12; i += 1) {
    const stamp = `2026-07-${String(i).padStart(2, "0")}T00:00:00Z`;
    items.push(webItem(`s-${String(i).padStart(2, "0")}`, stamp));
  }

  const page1 = queryConversations(items, { limit: 10 });
  assert.equal(page1.items.length, 10);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.items[0].sessionId, "s-12");
  assert.equal(page1.items[9].sessionId, "s-03");
  assert.ok(page1.nextCursor);

  // A brand-new session lands while the user is on page 1. It must NOT appear
  // on page 2 (it will show up on a fresh page 1 next refresh), and the older
  // sessions must still paginate through without omission.
  const withNew = [webItem("s-13", "2026-07-31T00:00:00Z"), ...items];
  const page2 = queryConversations(withNew, { limit: 10, cursor: page1.nextCursor });
  assert.equal(page2.items.length, 2);
  assert.equal(page2.hasMore, false);
  assert.equal(page2.nextCursor, null);
  assert.deepEqual(
    page2.items.map((it) => it.sessionId),
    ["s-02", "s-01"]
  );
});

test("queryConversations filters by botId", () => {
  const items = [
    webItem("s-1", "2026-07-01T00:00:00Z", { botId: "bot-a" }),
    webItem("s-2", "2026-07-02T00:00:00Z", { botId: "bot-b" }),
    webItem("s-3", "2026-07-03T00:00:00Z", { botId: "bot-a" })
  ];
  const result = queryConversations(items, { limit: 10, botId: "bot-a" });
  assert.deepEqual(result.items.map((it) => it.sessionId), ["s-3", "s-1"]);
});

test("queryConversations matches query across title, bot name and preview", () => {
  const items = [
    webItem("s-1", "2026-07-01T00:00:00Z", { title: "Deploy notes", botName: "Bot A", latestMessagePreview: "ship it" }),
    webItem("s-2", "2026-07-02T00:00:00Z", { title: "Chat", botName: "Bot Bee", latestMessagePreview: "unrelated" }),
    webItem("s-3", "2026-07-03T00:00:00Z", { title: "Other", botName: "Bot A", latestMessagePreview: "mention deploy" })
  ];
  const byTitle = queryConversations(items, { limit: 10, query: "deploy" });
  assert.deepEqual(byTitle.items.map((it) => it.sessionId), ["s-3", "s-1"]);
  const byBot = queryConversations(items, { limit: 10, query: "bee" });
  assert.deepEqual(byBot.items.map((it) => it.sessionId), ["s-2"]);
  const byPreview = queryConversations(items, { limit: 10, query: "ship" });
  assert.deepEqual(byPreview.items.map((it) => it.sessionId), ["s-1"]);
});

test("unified search matches source context and paginates each source independently", () => {
  const items = [
    searchItem("project", "p-1", "2026-07-03T00:00:00Z", { contextName: "Molibot Desktop" }),
    searchItem("project", "p-2", "2026-07-02T00:00:00Z", { latestMessagePreview: "pagination review" }),
    searchItem("project", "p-3", "2026-07-01T00:00:00Z", { title: "Unrelated" })
  ];
  const byProject = queryConversationSearchGroup("project", items, { query: "molibot", limit: 10 });
  assert.deepEqual(byProject.items.map((item) => item.sessionId), ["p-1"]);

  const first = queryConversationSearchGroup("project", items, { limit: 2 });
  assert.deepEqual(first.items.map((item) => item.sessionId), ["p-1", "p-2"]);
  assert.equal(first.hasMore, true);
  assert.ok(first.nextCursor);
  const second = queryConversationSearchGroup("project", items, { limit: 2, cursor: first.nextCursor });
  assert.deepEqual(second.items.map((item) => item.sessionId), ["p-3"]);
  assert.equal(second.total, 3);
  assert.equal(second.hasMore, false);
});

test("buildWebItems maps entries, marks deleted profiles, and keeps web read/write", () => {
  const entries = [
    {
      conversation: { id: "s-1", title: "Hello", updatedAt: "2026-07-01T00:00:00Z", lastAssistantAt: "2026-07-01T00:00:05Z" },
      externalUserId: "web:personal:web-anonymous",
      lastMessageText: "world"
    },
    {
      conversation: { id: "s-2", title: "Old", updatedAt: "2026-07-02T00:00:00Z", projectId: "p-1" },
      externalUserId: "web:deleted:web-anonymous",
      lastMessageText: ""
    }
  ];
  const items = buildWebItems(entries, fakeResolver);
  assert.equal(items[0].botId, "personal");
  assert.equal(items[0].botName, "Bot-personal");
  assert.equal(items[0].botDeleted, false);
  assert.equal(items[0].readOnly, false);
  assert.equal(items[0].purpose, "conversation");
  assert.equal(items[0].latestMessagePreview, "world");
  assert.equal(items[0].agentSessionId, "s-1");
  assert.equal(items[0].lastAssistantAt, "2026-07-01T00:00:05Z");
  // Deleted profile + project-tagged conversation.
  assert.equal(items[1].botDeleted, true);
  assert.equal(items[1].purpose, "project");
  assert.equal(items[1].latestMessagePreview, undefined);
});

test("buildWebItems classifies fresh automation sessions so the sidebar can filter them", () => {
  const items = buildWebItems([
    {
      conversation: { id: "task-20260709-abcd", title: "Daily report", updatedAt: "2026-07-09T00:00:00Z" },
      externalUserId: "web:personal:web-anonymous",
      lastMessageText: "automation output"
    },
    {
      conversation: { id: "s-automation-origin", title: "Explicit automation", updatedAt: "2026-07-09T00:01:00Z", origin: "automation" },
      externalUserId: "web:personal:web-anonymous",
      lastMessageText: "automation output"
    },
    {
      conversation: { id: "s-normal", title: "Normal chat", updatedAt: "2026-07-09T00:02:00Z" },
      externalUserId: "web:personal:web-anonymous",
      lastMessageText: "hello"
    }
  ], fakeResolver);

  assert.equal(items[0].purpose, "automation");
  assert.equal(items[1].purpose, "automation");
  assert.equal(items[2].purpose, "conversation");
  assert.deepEqual(items.filter((item) => item.purpose === "conversation").map((item) => item.sessionId), ["s-normal"]);
});

test("classifyWebPurpose keeps project above automation fallbacks", () => {
  assert.equal(classifyWebPurpose({ id: "task-project", projectId: "p-1", origin: "automation" }), "project");
  assert.equal(classifyWebPurpose({ id: "task-legacy" }), "automation");
  assert.equal(classifyWebPurpose({ id: "t-20260802-abcd" }), "automation");
  assert.equal(classifyWebPurpose({ id: "s-origin", origin: "automation" }), "automation");
  assert.equal(classifyWebPurpose({ id: "s-super-momo", origin: "internal:super-momo" }), "conversation");
  assert.equal(classifyWebPurpose({ id: "s-event", origin: "internal:event" }), "diagnostic");
  assert.equal(classifyWebPurpose({ id: "s-normal" }), "conversation");
});

test("parseSuperMomoSource recovers desktop and bot channel origins", () => {
  assert.equal(parseSuperMomoSource("super-momo:app:personal:owner"), "desktop");
  assert.equal(parseSuperMomoSource("super-momo:bot:feishu:inst-1:chat-1::sender-1"), "feishu");
  assert.equal(parseSuperMomoSource("super-momo:bot:weixin:inst%2D1:chat-1::sender-1"), "weixin");
  assert.equal(parseSuperMomoSource("web:personal:web-anonymous"), null);
  assert.equal(parseSuperMomoSource(""), null);
});

test("SuperMomo Agent sessions stay visible in ordinary lists and search with their entry origin", () => {
  withTempStorage(root => {
    const sessions = new SessionStore();
    const feishu = sessions.createWebConversation("super-momo:bot:feishu:inst-1:chat-1::sender-1", "internal:super-momo", "researcher");
    const desktop = sessions.createWebConversation("super-momo:app:personal:owner", "internal:super-momo", "researcher");
    const ordinary = sessions.createWebConversation("web:personal:web-anonymous", undefined, "researcher");
    const event = sessions.createWebConversation("web:personal:web-anonymous", "internal:event", "researcher");
    const ctx: DesktopConversationQueryContext = {
      sessions,
      settings: querySettings(),
      dataRoot: root,
      isActive: () => true
    };

    const list = listDesktopConversations({ channel: "web", limit: 10 }, ctx);
    const listedIds = list.items.map(item => item.sessionId);
    assert.ok(listedIds.includes(feishu.id));
    assert.ok(listedIds.includes(desktop.id));
    assert.ok(listedIds.includes(ordinary.id));
    assert.ok(!listedIds.includes(event.id));
    const feishuItem = list.items.find(item => item.sessionId === feishu.id)!;
    assert.equal(feishuItem.superMomo, true);
    assert.equal(feishuItem.superMomoSource, "feishu");
    assert.equal(feishuItem.readOnly, true);
    assert.equal(feishuItem.purpose, "conversation");
    assert.equal(feishuItem.agentId, "researcher");
    assert.equal(feishuItem.botName, "SuperMomo");
    assert.equal(list.items.find(item => item.sessionId === desktop.id)!.superMomoSource, "desktop");
    assert.equal(list.items.find(item => item.sessionId === ordinary.id)!.superMomo, undefined);

    const agentList = listDesktopAgentConversations({ agentId: "researcher", limit: 10 }, ctx);
    assert.deepEqual(new Set(agentList.items.map(item => item.sessionId)), new Set([feishu.id, desktop.id, ordinary.id]));

    const search = searchDesktopConversations({ agentId: "researcher", limit: 10 }, ctx);
    const searchedIds = search.groups.flatMap(group => group.items.map(item => item.sessionId));
    assert.ok(searchedIds.includes(feishu.id));
    assert.ok(!searchedIds.includes(event.id));
    const searchedFeishu = search.groups[0].items.find(item => item.sessionId === feishu.id)!;
    assert.equal(searchedFeishu.superMomo, true);
    assert.equal(searchedFeishu.superMomoSource, "feishu");
  });
});

test("historical approval and Event Sessions never enter ordinary Chat", () => {
  const items = buildWebItems([
    {
      conversation: { id: "s-approval", title: "/hosttools approve-session x", updatedAt: "2026-07-09T00:00:00Z", origin: "internal:approval" },
      externalUserId: "web:personal:web-anonymous",
      lastMessageText: "approved"
    },
    {
      conversation: { id: "s-event", title: "[EVENT:event-123", updatedAt: "2026-07-09T00:01:00Z", origin: "internal:event" },
      externalUserId: "web:personal:web-anonymous",
      lastMessageText: "reminder"
    },
    {
      conversation: { id: "s-chat", title: "Normal chat", updatedAt: "2026-07-09T00:02:00Z" },
      externalUserId: "web:personal:web-anonymous",
      lastMessageText: "hello"
    }
  ], fakeResolver);

  assert.deepEqual(items.filter((item) => item.purpose === "conversation").map((item) => item.sessionId), ["s-chat"]);
});

test("buildExternalItems marks external sessions read-only and recovers bot id", () => {
  const encodedId = encodeExternalSessionId({ channel: "telegram", botId: "tg-bot", chatId: "123", sessionId: "raw-ext" });
  const entries: ExternalSessionEntry[] = [
    {
      conversation: { id: encodedId, channel: "telegram", externalUserId: "bot:tg-bot:chat:123:default", title: "TG chat", createdAt: "2026-07-01T00:00:00Z", updatedAt: "2026-07-01T00:00:05Z", lastAssistantAt: "2026-07-01T00:00:04Z" },
      channel: "telegram",
      externalUserId: "bot:tg-bot:chat:123:default",
      preview: "hi"
    },
    {
      conversation: { id: "ext-2", channel: "telegram", externalUserId: "bot:ext-deleted:chat:456:default", title: "Old bot", createdAt: "2026-07-02T00:00:00Z", updatedAt: "2026-07-02T00:00:00Z" },
      channel: "telegram",
      externalUserId: "bot:ext-deleted:chat:456:default",
      preview: ""
    }
  ];
  const items = buildExternalItems(entries, fakeResolver);
  assert.equal(items[0].channel, "telegram");
  assert.equal(items[0].botId, "tg-bot");
  assert.equal(items[0].botName, "Ext-tg-bot");
  assert.equal(items[0].botDeleted, false);
  assert.equal(items[0].readOnly, true);
  assert.equal(items[0].purpose, "conversation");
  assert.equal(items[0].agentSessionId, "raw-ext");
  assert.equal(items[0].lastAssistantAt, "2026-07-01T00:00:04Z");
  assert.equal(items[1].botDeleted, true);
  assert.equal(items[1].botName, "ext-deleted");
});

test("buildBotNameResolver resolves web/external names and detects deleted bots", () => {
  const settings = {
    agents: [],
    channels: {
      web: {
        instances: [
          { id: "personal", name: "Personal", enabled: true, agentId: "", credentials: {}, allowedChatIds: [] },
          { id: "work", name: "Work", enabled: true, agentId: "", credentials: {}, allowedChatIds: [] }
        ]
      },
      telegram: {
        instances: [
          { id: "tg-bot", name: "TG Bot", enabled: true, agentId: "", credentials: {}, allowedChatIds: [] }
        ]
      }
    }
  } as unknown as RuntimeSettings;

  const resolver = buildBotNameResolver(settings);
  assert.deepEqual(resolver.webName("personal"), { name: "Personal", deleted: false });
  assert.deepEqual(resolver.webName("ghost"), { name: "ghost", deleted: true });
  assert.deepEqual(resolver.externalName("telegram", "tg-bot"), { name: "TG Bot", deleted: false });
  assert.deepEqual(resolver.externalName("telegram", "ghost", "Ghost Saved"), { name: "Ghost Saved", deleted: true });
  // Legacy unattributable external record → unknown bucket, not "deleted".
  assert.deepEqual(resolver.externalName("telegram", ""), { name: "", deleted: false });
});

test("SessionStore.listAllWebConversations aggregates across profiles with a preview", () => {  const root = mkdtempSync(path.join(tmpdir(), "molibot-desktop-convs-"));
  const original = {
    dataDir: storagePaths.dataDir, webWorkspaceDir: storagePaths.webWorkspaceDir,
    sessionsDir: storagePaths.sessionsDir,

  };
  try {
    storagePaths.webWorkspaceDir = path.join(root, "web");
    storagePaths.sessionsDir = path.join(root, "legacy");
    storagePaths.dataDir = sessionDataRoot(storagePaths.sessionsDir);

    const store = new SessionStore();
    const a = store.createWebConversation("web:personal:web-anonymous");
    store.appendMessage(a.id, "user", "hello from personal");
    store.appendMessage(a.id, "user", "private search exclusion", { retention: "not_searchable" });
    const b = store.createWebConversation("web:work:web-anonymous");
    store.appendMessage(b.id, "user", "hello from work");

    const all = store.listAllWebConversations();
    assert.equal(all.length, 2);
    const byProfile = new Map(all.map((entry) => [parseWebProfileId(entry.externalUserId), entry]));
    assert.equal(byProfile.get("personal")?.conversation.id, a.id);
    assert.equal(byProfile.get("work")?.conversation.id, b.id);
    assert.equal(byProfile.get("personal")?.lastMessageText, "hello from personal");

    // Run→profile reverse lookup (plan §11.3).
    assert.equal(store.getWebConversationOwner(a.id), "web:personal:web-anonymous");
    assert.equal(store.getWebConversationOwner("does-not-exist"), null);

    // Session file path resolution
    const pathA = store.getSessionFilePath(a.id);
    assert.ok(pathA?.endsWith(`${a.id}.jsonl`));
    assert.ok(pathA?.includes("contexts"));

    const projConv = store.createProjectConversation("test-proj", "web:personal:web-anonymous");
    const projPath = store.getSessionFilePath(projConv.id, "test-proj");
    assert.ok(projPath?.endsWith(`${projConv.id}.json`));
    assert.ok(projPath?.includes("projects"));
  } finally {
    storagePaths.webWorkspaceDir = original.webWorkspaceDir;
    storagePaths.sessionsDir = original.sessionsDir;
    storagePaths.dataDir = sessionDataRoot(storagePaths.sessionsDir);
    rmSync(root, { recursive: true, force: true });
  }
});

function querySettings(): RuntimeSettings {
  return {
    agents: [],
    channels: {
      web: {
        instances: [
          { id: "personal", name: "Personal", enabled: true, agentId: "", credentials: {}, allowedChatIds: [] }
        ]
      },
      telegram: {
        instances: [
          { id: "mybot", name: "My Bot", enabled: true, agentId: "", credentials: {}, allowedChatIds: [] }
        ]
      }
    }
  } as unknown as RuntimeSettings;
}

function withTempStorage<T>(run: (root: string) => T): T {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-desktop-list-"));
  const original = {
    dataDir: storagePaths.dataDir, webWorkspaceDir: storagePaths.webWorkspaceDir,
    sessionsDir: storagePaths.sessionsDir,

    projectsDir: storagePaths.projectsDir
  };
  storagePaths.webWorkspaceDir = path.join(root, "web");
  storagePaths.sessionsDir = path.join(root, "legacy");
    storagePaths.dataDir = sessionDataRoot(storagePaths.sessionsDir);
  storagePaths.projectsDir = path.join(root, "projects");
  try {
    return run(root);
  } finally {
    Object.assign(storagePaths, original);
    rmSync(root, { recursive: true, force: true });
  }
}

function seedExternalSession(
  root: string,
  chatId: string,
  sessionId: string,
  entries: Array<{ role: "user" | "assistant"; content: string; timestamp: string }>,
  createdAt: string
): string {
  const dir = path.join(root, "sessions", "default", "contexts");
  mkdirSync(dir, { recursive: true });
  const lines = [JSON.stringify({ type: "session", version: 1, id: sessionId, timestamp: createdAt })];
  let prev: string | null = null;
  entries.forEach((entry, index) => {
    const id = `e${index}`;
    lines.push(JSON.stringify({
      type: "message",
      id,
      parentId: prev,
      timestamp: entry.timestamp,
      message: { role: entry.role, content: entry.content }
    }));
    prev = id;
  });
  const file = path.join(dir, `${sessionId}.jsonl`);
  writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
  writeFileSync(path.join(dir, `${sessionId}.json`), "[]\n", "utf8");
  writeFileSync(path.join(dir, `${sessionId}.meta.json`), JSON.stringify({ agentId: "default", source: { channel: "telegram", botId: "mybot", chatId } }));
  return file;
}

test("ordinary web list reads metadata only, omits preview, and search keeps previews", () => {
  withTempStorage((root) => {
    const store = new SessionStore();
    const conversation = store.createWebConversation("web:personal:web-anonymous");
    store.appendMessage(conversation.id, "user", "hello world");

    let projections = 0;
    store.setMessageProjector((id) => {
      projections += 1;
      return store.listMessageMetadata(id).map((message) => ({ ...message, content: message.content ?? "" }));
    });

    const ctx: DesktopConversationQueryContext = {
      sessions: store,
      settings: querySettings(),
      dataRoot: root,
      isActive: () => true
    };

    const ordinary = listDesktopConversations({ channel: "web", limit: 10 }, ctx);
    assert.equal(ordinary.items.length, 1);
    assert.equal(projections, 0, "plain enumeration must not load Agent transcripts");
    assert.equal(
      Object.prototype.hasOwnProperty.call(ordinary.items[0], "latestMessagePreview"),
      false,
      "ordinary list omits the preview field instead of sending an empty string"
    );

    const searched = listDesktopConversations({ channel: "web", query: "hello" }, ctx);
    assert.equal(searched.items.length, 1);
    assert.ok(projections > 0, "an explicit query keeps preview-backed matching");
    assert.equal(searched.items[0].latestMessagePreview, "hello world");
  });
});

test("ordinary external list reads metadata only and survives a corrupt transcript", () => {
  withTempStorage((root) => {
    const legacyFile = seedExternalSession(root, "111", "s-legacy", [
      { role: "user", content: "Metadata only please", timestamp: "2026-07-01T00:00:00.000Z" }
    ], "2026-07-01T00:00:00.000Z");
    rebuildExternalSessionMetadata(root);

    // Failure probe at the Agent Context body boundary: the metadata list must
    // not parse this file, so its contents are irrelevant to the result.
    writeFileSync(legacyFile, "corrupt-not-json\n", "utf8");

    const ctx: DesktopConversationQueryContext = {
      sessions: {} as DesktopConversationQueryContext["sessions"],
      settings: querySettings(),
      dataRoot: root,
      isActive: () => true
    };
    const result = listDesktopConversations({ channel: "telegram", limit: 10 }, ctx);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].title, "Metadata only please");
    assert.equal(result.items[0].updatedAt, "2026-07-01T00:00:00.000Z");
    assert.equal(Object.prototype.hasOwnProperty.call(result.items[0], "latestMessagePreview"), false);
  });
});

test("external list orders newest-first and paginates with a stable cursor", () => {
  withTempStorage((root) => {
    for (let i = 1; i <= 12; i += 1) {
      const stamp = `2026-07-${String(i).padStart(2, "0")}T00:00:00.000Z`;
      seedExternalSession(root, "111", `s-${String(i).padStart(2, "0")}`, [
        { role: "user", content: `message ${i}`, timestamp: stamp }
      ], stamp);
    }
    rebuildExternalSessionMetadata(root);

    const ctx: DesktopConversationQueryContext = {
      sessions: {} as DesktopConversationQueryContext["sessions"],
      settings: querySettings(),
      dataRoot: root,
      isActive: () => true
    };
    const page1 = listDesktopConversations({ channel: "telegram", limit: 10 }, ctx);
    assert.equal(page1.items.length, 10);
    assert.equal(page1.hasMore, true);
    assert.ok(page1.nextCursor);
    assert.equal(page1.items[0].updatedAt, "2026-07-12T00:00:00.000Z");

    const page2 = listDesktopConversations({ channel: "telegram", limit: 10, cursor: page1.nextCursor }, ctx);
    assert.equal(page2.items.length, 2);
    assert.equal(page2.hasMore, false);
    assert.deepEqual(page2.items.map((item) => item.updatedAt), [
      "2026-07-02T00:00:00.000Z",
      "2026-07-01T00:00:00.000Z"
    ]);
  });
});

test("project conversation lists expose metadata without projecting messages", () => {
  withTempStorage(() => {
    const store = new SessionStore();
    const conversation = store.createProjectConversation("p-1", "web:personal:web-anonymous");
    store.setMessageProjector(() => {
      throw new Error("project list must not load Agent transcripts");
    });
    const list = store.listProjectConversations("p-1");
    assert.equal(list.length, 1);
    assert.equal(list[0].id, conversation.id);
  });
});

test("Agent enumeration follows immutable Session ownership across profiles and assigns new ordinary history to Momo", () => {
  withTempStorage(root => {
    const sessions = new SessionStore();
    const first = sessions.createWebConversation("web:old-bot:web-anonymous", undefined, "researcher");
    const second = sessions.createWebConversation("web:agent-researcher:web-anonymous", undefined, "researcher");
    sessions.createWebConversation("web:old-bot:web-anonymous", undefined, "writer");
    const momo = sessions.createWebConversation("web:old-bot:web-anonymous");
    sessions.setMessageProjector(() => { throw new Error("enumeration opened a transcript"); });
    const ctx = { sessions, settings: querySettings(), dataRoot: root, isActive: () => true };
    const result = listDesktopAgentConversations({ agentId: "researcher", limit: 1 }, ctx);
    assert.equal(result.items.length, 1); assert.ok(result.nextCursor);
    const aggregate = listDesktopAgentConversations({ limit: 1 }, ctx);
    assert.deepEqual(Object.keys(aggregate.latestConversationAtByAgent).sort(), ["default", "researcher", "writer"]);
    assert.ok(aggregate.latestConversationAtByAgent.researcher > 0);
    const next = listDesktopAgentConversations({ agentId: "researcher", limit: 1, cursor: result.nextCursor }, ctx);
    assert.deepEqual(new Set([...result.items, ...next.items].map(item => item.sessionId)), new Set([first.id, second.id]));
    assert.deepEqual(listDesktopAgentConversations({ agentId: "default" }, ctx).items.map(item => item.sessionId), [momo.id]);
  });
});


test("search browsing projects previews only after Agent filtering and pagination", () => {
  withTempStorage(root => {
    const sessions = new SessionStore();
    const ids = Array.from({ length: 12 }, () => sessions.createWebConversation("web:agent-researcher:web-anonymous", undefined, "researcher").id);
    const other = sessions.createWebConversation("web:agent-writer:web-anonymous", undefined, "writer").id;
    const projected: string[] = [];
    sessions.setMessageProjector(id => { projected.push(id); return []; });
    const ctx = { sessions, settings: querySettings(), dataRoot: root, isActive: () => true };
    const first = searchDesktopConversations({ agentId: "researcher", limit: 3 }, ctx);
    assert.equal(first.groups[0].total, 12);
    assert.deepEqual(new Set(projected), new Set(first.groups[0].items.map(item => item.sessionId)));
    assert.equal(projected.length, 3);
    assert.ok(!projected.includes(other));
    projected.length = 0;
    const next = searchDesktopConversations({ agentId: "researcher", limit: 3, cursor: first.groups[0].nextCursor }, ctx);
    assert.equal(projected.length, 3);
    assert.deepEqual(new Set(projected), new Set(next.groups[0].items.map(item => item.sessionId)));
    assert.ok(next.groups[0].items.every(item => !first.groups[0].items.some(previous => previous.sessionId === item.sessionId)));
    projected.length = 0;
    searchDesktopConversations({ agentId: "researcher", query: "no match", limit: 3 }, ctx);
    assert.equal(projected.length, ids.length);
    assert.ok(!projected.includes(other));
  });
});


test("paged Agent search keeps searchable previews and excludes retained private text", () => {
  withTempStorage(root => {
    const sessions = new SessionStore();
    const conversation = sessions.createWebConversation("web:personal:web-anonymous", undefined, "researcher");
    sessions.setMessageProjector(id => [
      { id: "public", conversationId: id, role: "assistant", content: "needle preview", createdAt: "2026-10-11T00:00:00Z" },
      { id: "private", conversationId: id, role: "assistant", content: "private preview", createdAt: "2026-10-11T00:01:00Z", retention: "not_searchable" }
    ]);
    const ctx = { sessions, settings: querySettings(), dataRoot: root, isActive: () => true };
    const result = searchDesktopConversations({ agentId: "researcher", query: "needle", limit: 10 }, ctx);
    assert.equal(result.groups[0].items[0].sessionId, conversation.id);
    assert.equal(result.groups[0].items[0].latestMessagePreview, "needle preview");
    assert.equal(searchDesktopConversations({ agentId: "researcher", query: "private preview" }, ctx).groups.length, 0);
  });
});

test("search preview reuses sidecar latestPreview without parsing transcripts", () => {
  withTempStorage(root => {
    const externalFile = seedExternalSession(root, "111", "s-sidecar", [
      { role: "user", content: "first question", timestamp: "2026-07-01T00:00:00.000Z" },
      { role: "assistant", content: "cached sidecar answer", timestamp: "2026-07-01T00:01:00.000Z" }
    ], "2026-07-01T00:00:00.000Z");
    rebuildExternalSessionMetadata(root);
    // Corrupt the transcript after sidecar build: search preview must read from
    // `.meta.json` display.latestPreview and never touch the JSONL body.
    writeFileSync(externalFile, "corrupt-not-json\n", "utf8");

    const sessions = new SessionStore();
    const webConv = sessions.createWebConversation("web:personal:web-anonymous", undefined, "default");
    const webMetaPath = path.join(root, "sessions", "default", "contexts", `${webConv.id}.meta.json`);
    const existingMeta = JSON.parse(readFileSync(webMetaPath, "utf8")) as Record<string, unknown>;
    writeFileSync(webMetaPath, JSON.stringify({
      ...existingMeta,
      display: {
        title: webConv.title,
        createdAt: webConv.createdAt,
        updatedAt: webConv.updatedAt,
        hasMessages: true,
        eventPrompt: false,
        latestPreview: "cached web sidecar preview"
      }
    }), "utf8");
    let projected = 0;
    sessions.setMessageProjector(() => {
      projected += 1;
      return [];
    });

    const ctx = { sessions, settings: querySettings(), dataRoot: root, isActive: () => true };
    const result = searchDesktopConversations({ scope: "all", limit: 10 }, ctx);
    const allItems = result.groups.flatMap(g => g.items);
    const extItem = allItems.find(item => item.source === "telegram");
    const webItemResult = allItems.find(item => item.sessionId === webConv.id);
    assert.equal(extItem?.latestMessagePreview, "cached sidecar answer");
    assert.equal(webItemResult?.latestMessagePreview, "cached web sidecar preview");
    assert.equal(projected, 0, "web session with sidecar latestPreview must not invoke full message projection");
  });
});

test("legacy external preview without sidecar latestPreview reads only the tail of oversized transcripts", () => {
  withTempStorage(root => {
    const bigPadding = "x".repeat(80 * 1024);
    const file = seedExternalSession(root, "111", "s-big", [
      { role: "user", content: bigPadding, timestamp: "2026-07-01T00:00:00.000Z" },
      { role: "assistant", content: "latest tail preview", timestamp: "2026-07-01T00:02:00.000Z" }
    ], "2026-07-01T00:00:00.000Z");
    rebuildExternalSessionMetadata(root);
    // Simulate a pre-upgrade sidecar that has `display` without `latestPreview`.
    const metaPath = file.replace(/\.jsonl$/, ".meta.json");
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as { display?: Record<string, unknown> };
    delete meta.display?.latestPreview;
    writeFileSync(metaPath, JSON.stringify(meta), "utf8");

    const ctx = { sessions: new SessionStore(), settings: querySettings(), dataRoot: root, isActive: () => true };
    const result = searchDesktopConversations({ scope: "telegram", limit: 10 }, ctx);
    assert.equal(result.groups[0]?.items[0]?.latestMessagePreview, "latest tail preview");
  });
});

test("listDesktopSessionRuns reconciles orphaned waiting_for_approval rows, excludes task sessions, and preserves live approvals", () => {
  withTempStorage(root => {
    const dbPath = path.join(root, "runs.db");
    const orchestrator = new TurnOrchestrator(undefined, dbPath);
    try {
      assert.equal(orchestrator.listActiveRunRows().length, 0);
      const db = new DatabaseSync(dbPath);
      const insert = db.prepare(`
        INSERT INTO runs (id, session_id, actor_id, channel_id, status, started_at, last_heartbeat)
        VALUES (?, ?, 'actor', 'web', ?, ?, ?)
      `);
      insert.run("r-zombie", "s-zombie", "waiting_for_approval", "2026-09-13T14:00:00.000Z", "2026-09-13T14:00:00.000Z");
      insert.run("r-task", "t-archive-abc123", "waiting_for_approval", "2026-12-10T07:00:00.000Z", "2026-12-10T07:00:00.000Z");
      insert.run("r-live-hostbash", "s-live-bash", "waiting_for_approval", "2026-09-13T14:00:00.000Z", "2026-09-13T14:00:00.000Z");
      insert.run("r-running", "s-running", "running", "2026-12-10T07:00:00.000Z", "2026-12-10T07:00:00.000Z");
      db.close();

      const owners = new Map<string, string>([
        ["s-zombie", "web:default:web-anonymous"],
        ["t-archive-abc123", "web:default:web-anonymous"],
        ["s-live-bash", "web:default:web-anonymous"],
        ["s-running", "web:default:web-anonymous"]
      ]);

      const { runs } = listDesktopSessionRuns({
        orchestrator,
        pendingApprovalSessionIds: new Set(["s-live-bash", "t-archive-abc123"]),
        sessions: { getWebConversationOwner: (id) => owners.get(id) ?? null },
        now: new Date("2026-12-10T07:05:00.000Z"),
        waitingGraceMs: 30_000
      });

      assert.deepEqual(
        runs.map((r) => ({ sessionId: r.sessionId, status: r.status, waitingApproval: r.waitingApproval })).sort((a, b) => a.sessionId.localeCompare(b.sessionId)),
        [
          { sessionId: "s-live-bash", status: "waiting_for_approval", waitingApproval: true },
          { sessionId: "s-running", status: "running", waitingApproval: false }
        ]
      );
      assert.equal(orchestrator.getRunStatus("r-zombie"), "failed", "orphaned waiting_for_approval must be settled to failed");
    } finally {
      orchestrator.close();
    }
  });
});

test("external sessions project lastAssistantAt and resolve raw runtime session ids", () => {
  withTempStorage(root => {
    seedExternalSession(root, "111", "s-ext", [
      { role: "user", content: "hello", timestamp: "2026-07-01T00:00:00.000Z" },
      { role: "assistant", content: "reply", timestamp: "2026-07-01T00:00:05.000Z" }
    ], "2026-07-01T00:00:00.000Z");
    rebuildExternalSessionMetadata(root);
    const sessions = new SessionStore();
    const ctx = { sessions, settings: querySettings(), dataRoot: root, isActive: () => true };
    const encoded = encodeExternalSessionId({ channel: "telegram", botId: "mybot", chatId: "111", sessionId: "s-ext" });
    const found = listDesktopAgentConversations({ agentId: "default", sessionId: "s-ext" }, ctx);
    assert.equal(found.items.length, 1);
    assert.equal(found.items[0]?.sessionId, encoded);
    assert.equal(found.items[0]?.agentSessionId, "s-ext");
    assert.equal(found.items[0]?.lastAssistantAt, "2026-07-01T00:00:05.000Z");
  });
});
