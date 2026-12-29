import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperEntryStore, superEntryScopeKey } from "./store.js";
import { buildMemoryContext, saveExplicitPreference, memoryScopeForSuperEntry, type PreferenceStoreLike } from "./memory.js";
import type { SuperEntryAccess } from "./config.js";
import type { SuperEntryScope } from "$lib/shared/superEntry.js";

function setup(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), "super-entry-memory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SuperEntryStore(path.join(dir, "super-entry.sqlite"));
  t.after(() => store.close());
  return store;
}

class FakeGateway implements PreferenceStoreLike {
  enabled = true;
  searchCalls: Array<{ scope: any; input: any }> = [];
  candidates: Array<{ scope: any; input: any }> = [];
  confirms: string[] = [];
  adds: Array<{ scope: any; input: any }> = [];
  searchRecords: Array<any> = [];
  isEnabled() { return this.enabled; }
  async search(scope: any, input: any) {
    this.searchCalls.push({ scope, input });
    return this.searchRecords;
  }
  createScopedCandidate(scope: any, input: any) {
    this.candidates.push({ scope, input });
    return { id: "cand-1" };
  }
  async confirmCandidate(id: string) {
    this.confirms.push(id);
    return { confirmedMemoryId: "mem-1" };
  }
  async add(scope: any, input: any) {
    this.adds.push({ scope, input });
    return { id: "mem-add-1" };
  }
}

const access: SuperEntryAccess = {
  enabled: true, agentIds: ["default"], projectIds: ["p1"], defaultAgentId: "default", timezone: "UTC"
};
const scope: SuperEntryScope = { kind: "app", operatorId: "owner", workspaceId: "ws" };
const scopeKey = superEntryScopeKey(scope);

test("three-layer memory context bounds short-term 20 turns, 10 topics, active tasks and explicit preferences", async (t) => {
  const store = setup(t);
  for (let i = 0; i < 25; i += 1) {
    const id = `req-${i}`;
    store.createRequest({
      id, scopeKey, operatorId: "owner", text: `task ${i}`, action: "start", routeKind: "agent",
      status: i === 24 ? "running" : "completed", agentId: "default",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
    });
    store.appendMessage({ id: `u-${i}`, scopeKey, requestId: id, role: "user", content: `u${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
    store.appendMessage({ id: `a-${i}`, scopeKey, requestId: id, role: "assistant", content: `a${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
  }
  for (let i = 0; i < 12; i += 1) {
    store.upsertTopic({ id: `topic-${i}`, scopeKey, title: `Topic ${i}`, lastActivityAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
  }
  const gateway = new FakeGateway();
  gateway.searchRecords = [
    { id: "pref-1", content: "喜欢简洁的回答", domain: "owner", type: "user_preference", namespace: "owner:owner", state: "active" },
    { id: "pref-archived", content: "旧偏好", domain: "owner", type: "user_preference", namespace: "owner:owner", state: "archived" },
    { id: "other", content: "临时事实", domain: "workspace", type: "fact", namespace: "workspace:default", state: "active" }
  ];
  const context = await buildMemoryContext({
    scope, scopeKey, access, operatorId: "owner", store, preferenceStore: gateway,
    projects: [{ id: "p1", name: "Alpha" }, { id: "p2", name: "Beta" }],
    tasks: [
      { id: "t-run", status: "running", goal: "写代码", title: "写代码", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z", projectId: "p1" },
      { id: "t-done", status: "completed", goal: "完成", title: "完成", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z" },
      { id: "t-hidden", status: "running", goal: "隐藏项目", title: "隐藏项目", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z", projectId: "p2" }
    ]
  });
  const turnIds = new Set(context.shortTerm.map((m) => m.requestId));
  assert.equal(turnIds.size, 20);
  assert.ok(context.shortTerm.length <= 40);
  assert.equal(context.workingMemory.topics.length, 10);
  const botAccess = { ...access, projectIds: ["p1"] };
  const emptyGateway = new FakeGateway();
  emptyGateway.search = async () => [];
  const ctx = await buildMemoryContext({
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1", senderId: "u1" },
    scopeKey, access: botAccess, operatorId: "u1", store,
    preferenceStore: emptyGateway,
    projects: [{ id: "p1", name: "Alpha" }, { id: "p2", name: "Beta" }],
    tasks: [
      { id: "t-run", status: "running", goal: "写代码", title: "写代码", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z", projectId: "p1" },
      { id: "t-done", status: "completed", goal: "完成", title: "完成", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z" },
      { id: "t-hidden", status: "running", goal: "隐藏项目", title: "隐藏项目", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z", projectId: "p2" }
    ]
  });
  const tasks = ctx.workingMemory.activeTasks;
  assert.ok(tasks.some((task) => task.id === "t-run"));
  assert.ok(tasks.some((task) => task.id === "req-24"));
  assert.equal(tasks.some((task) => task.id === "t-done"), false);
  assert.equal(tasks.some((task) => task.id === "t-hidden"), false);
  assert.equal(context.workingMemory.projects.some((p) => p.id === "p1"), true);
  assert.deepEqual(context.longTerm, [
    { id: "pref-1", content: "喜欢简洁的回答", confirmed: true, scope: "owner:owner" }
  ]);
  assert.equal(gateway.searchCalls.length, 1);
  assert.equal(gateway.searchCalls[0].scope.externalUserId, scopeKey);
  assert.equal(gateway.searchCalls[0].scope.ownerId, "owner");
});

test("explicit preference writes only through confirmed Mory candidate and falls back to add", async () => {
  const gateway = new FakeGateway();
  const saved = await saveExplicitPreference({
    scope, scopeKey, access, operatorId: "owner", content: "记住：以后周报要简洁",
    requestId: "req-1", conversationId: "conv-1", store: gateway
  });
  assert.equal(saved.saved, true);
  assert.equal(saved.memoryId, "mem-1");
  assert.equal(gateway.candidates.length, 1);
  assert.equal(gateway.candidates[0].input.domain, "owner");
  assert.equal(gateway.candidates[0].input.type, "user_preference");
  assert.equal(gateway.candidates[0].input.layer, "long_term");
  assert.equal(gateway.candidates[0].input.confidence, 1);
  assert.equal(gateway.candidates[0].input.namespace, "owner:owner");
  assert.equal(gateway.candidates[0].input.reason, "super_entry_explicit_confirmed_preference");
  assert.deepEqual(gateway.confirms, ["cand-1"]);
  assert.equal(gateway.adds.length, 0);

  const disabled = new FakeGateway();
  disabled.enabled = false;
  const skipped = await saveExplicitPreference({
    scope, scopeKey, access, operatorId: "owner", content: "记住我的偏好", requestId: "r", store: disabled
  });
  assert.deepEqual(skipped, { saved: false, reason: "memory_disabled" });
  assert.equal(disabled.candidates.length, 0);

  const fallback: PreferenceStoreLike = {
    isEnabled: () => true,
    search: async () => [],
    add: async (s, input) => { fallbackAdds.push({ s, input }); return { id: "added-1" }; }
  };
  const fallbackAdds: Array<{ s: any; input: any }> = [];
  const viaAdd = await saveExplicitPreference({
    scope, scopeKey, access, operatorId: "owner", content: "记住我的偏好", requestId: "r2", store: fallback
  });
  assert.equal(viaAdd.saved, true);
  assert.equal(viaAdd.memoryId, "added-1");
  assert.equal(fallbackAdds[0].input.verificationStatus, "confirmed");
  assert.equal(fallbackAdds[0].input.reason, "super_entry_explicit_confirmed_preference");
});

test("memory scope namespaces owner and scope correctly", () => {
  const app = memoryScopeForSuperEntry({ scope, scopeKey, access, operatorId: "owner", agentId: "default", conversationId: "c" });
  assert.equal(app.channel, "web");
  assert.equal(app.externalUserId, scopeKey);
  assert.equal(app.ownerId, "owner");
  assert.equal(app.agentId, "default");
  const bot = memoryScopeForSuperEntry({
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1", senderId: "u1" },
    scopeKey: "bot:key", access, operatorId: "u1", projectId: "p1"
  });
  assert.equal(bot.channel, "telegram");
  assert.equal(bot.botId, "bot-1");
  assert.equal(bot.projectId, "p1");
  assert.equal(bot.ownerId, "u1");
});
