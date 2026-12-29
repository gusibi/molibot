import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperEntryStore, superEntryScopeKey, dedupeSessionRefs } from "./store.js";
import type { SuperEntryRequest, SuperEntryScope } from "$lib/shared/superEntry.js";

function tempStore(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), "super-entry-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SuperEntryStore(path.join(dir, "super-entry.sqlite"));
  t.after(() => store.close());
  return { dir, store };
}

function request(scopeKey: string, id: string, overrides: Partial<SuperEntryRequest> = {}): Omit<SuperEntryRequest, "firstSendSeq"> & { firstSendSeq?: number } {
  const now = new Date().toISOString();
  return storeRequest(scopeKey, id, now, overrides);
}

function storeRequest(scopeKey: string, id: string, now: string, overrides: Partial<SuperEntryRequest> = {}): Omit<SuperEntryRequest, "firstSendSeq"> & { firstSendSeq?: number } {
  return {
    id, scopeKey, operatorId: "owner", text: `task ${id}`, action: "start", routeKind: "agent",
    status: "queued", createdAt: now, updatedAt: now, ...overrides
  };
}

test("store pages request groups by firstSendSeq with 50 per page", (t) => {
  const { store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const ids: string[] = [];
  for (let i = 0; i < 55; i += 1) {
    const created = store.createRequest(request(scopeKey, `r${i}`, { createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() }));
    ids.push(created.id);
  }
  const first = store.pageRequestGroups(scopeKey);
  assert.equal(first.groups.length, 50);
  assert.equal(first.hasMore, true);
  assert.ok(first.nextCursor);
  const second = store.pageRequestGroups(scopeKey, first.nextCursor);
  assert.equal(second.groups.length, 5);
  assert.equal(second.hasMore, false);
  const all = [...first.groups, ...second.groups].map((g) => g.request.id);
  assert.deepEqual(new Set(all).size, 55);
});

test("store enforces default session unique constraint per scope+target and dedupes focus refs", (t) => {
  const { store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const ref = { kind: "agent" as const, agentId: "default", sessionId: "s1", conversationId: "s1" };
  store.setDefaultSession(scopeKey, "agent:default", ref);
  store.setDefaultSession(scopeKey, "agent:default", { ...ref, sessionId: "s2", conversationId: "s2" });
  assert.equal(store.getDefaultSession(scopeKey, "agent:default")?.sessionId, "s2");
  const refs = dedupeSessionRefs([ref, { ...ref }, { ...ref, sessionId: "s3" }]);
  assert.equal(refs.length, 2);
});

test("store message search, rebuild index and retention filtering", (t) => {
  const { store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const req = store.createRequest(request(scopeKey, "r1"));
  store.appendMessage({ id: "m1", scopeKey, requestId: req.id, role: "assistant", content: "alpha beta release note", retention: "standard" });
  store.appendMessage({ id: "m2", scopeKey, requestId: req.id, role: "user", content: "alpha hidden retention", retention: "no_memory" });
  store.appendMessage({ id: "m3", scopeKey, requestId: req.id, role: "user", content: "gamma delta", retention: "standard" });
  const hits = store.search({ scopeKeys: [scopeKey], query: "alpha" });
  assert.deepEqual(hits.map((h) => h.message.id), ["m1"]);
  const rebuilt = store.rebuildSearchIndex();
  assert.equal(rebuilt.indexed, 2);
  const after = store.search({ scopeKeys: [scopeKey], query: "gamma" });
  assert.deepEqual(after.map((h) => h.message.id), ["m3"]);
});

test("store exports, deletes scope, and backup/restore preserves data", (t) => {
  const { dir, store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const req = store.createRequest(request(scopeKey, "r1"));
  store.appendMessage({ id: "m1", scopeKey, requestId: req.id, role: "assistant", content: "exportable answer", retention: "standard" });
  store.appendMessage({ id: "m2", scopeKey: "app:other:ws", requestId: "other", role: "assistant", content: "other scope", retention: "standard" });
  store.upsertTopic({ id: "t1", scopeKey, title: "topic", lastActivityAt: new Date().toISOString() });
  const exported = store.exportScope(scopeKey);
  assert.equal((exported.messages as unknown[]).length, 1);
  assert.equal((exported.requests as unknown[]).length, 1);
  const backup = path.join(dir, "backup.sqlite");
  store.backupTo(backup);
  assert.equal(existsSync(backup), true);

  const deleted = store.deleteScope(scopeKey);
  assert.equal(deleted.messages, 1);
  assert.equal(store.listMessages(scopeKey).length, 0);
  assert.equal(store.exportScope(scopeKey).messages instanceof Array, true);
  assert.equal((store.exportScope(scopeKey).messages as unknown[]).length, 0);

  const restored = SuperEntryStore.restoreFrom(backup, path.join(dir, "restored.sqlite"));
  t.after(() => restored.close());
  assert.equal(restored.listMessages(scopeKey).length, 1);
  assert.equal(restored.listRequests({ scopeKey }).length, 1);
  // Data for other scopes is untouched by scope deletion.
  assert.equal(store.listMessages("app:other:ws").length, 1);
});

test("scope keys isolate sender, thread and instance", () => {
  const base: SuperEntryScope = { kind: "bot", channel: "telegram", instanceId: "i1", chatId: "c1", senderId: "u1" };
  assert.notEqual(superEntryScopeKey(base), superEntryScopeKey({ ...base, senderId: "u2" }));
  assert.notEqual(superEntryScopeKey(base), superEntryScopeKey({ ...base, threadId: "t1" }));
  assert.notEqual(superEntryScopeKey(base), superEntryScopeKey({ ...base, instanceId: "i2" }));
  assert.notEqual(superEntryScopeKey(base), superEntryScopeKey({ kind: "app", operatorId: "u1", workspaceId: "c1" }));
});

test("clarifications expire and invalidate on scope", (t) => {
  const { store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const req = store.createRequest(request(scopeKey, "r1", { status: "needs_clarification", action: "clarify", routeKind: "clarify" }));
  store.createClarification({
    id: "c1", scopeKey, requestId: req.id, operatorId: "owner", prompt: "which?",
    options: [{ id: "o1", label: "Agent", target: { kind: "agent", agentId: "default" } }, { id: "cancel", label: "取消", action: "reject" }],
    status: "pending", expiresAt: "2000-01-01T00:00:00.000Z", candidateTargets: [{ kind: "agent", agentId: "default" }]
  });
  assert.equal(store.listPendingClarifications(scopeKey).length, 0);
  assert.equal(store.getClarification("c1")?.status, "expired");
});
