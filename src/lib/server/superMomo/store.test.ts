import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperMomoStore, superMomoScopeKey, dedupeSessionRefs } from "./store.js";
import type { SuperMomoRequest, SuperMomoScope } from "$lib/shared/superMomo.js";

function tempStore(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), "super-momo-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => store.close());
  return { dir, store };
}

function request(scopeKey: string, id: string, overrides: Partial<SuperMomoRequest> = {}): Omit<SuperMomoRequest, "firstSendSeq"> & { firstSendSeq?: number } {
  const now = new Date().toISOString();
  return storeRequest(scopeKey, id, now, overrides);
}

function storeRequest(scopeKey: string, id: string, now: string, overrides: Partial<SuperMomoRequest> = {}): Omit<SuperMomoRequest, "firstSendSeq"> & { firstSendSeq?: number } {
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

test("store pages request groups with batched children, corrections, messages, attempts, and clarifications", (t) => {
  const { store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const root = store.createRequest(request(scopeKey, "root-1"));
  const other = store.createRequest(request(scopeKey, "root-2"));
  const supplement = store.createRequest(request(scopeKey, "supp-1", { parentRequestId: root.id, action: "supplement" }));
  const correction = store.createRequest(request(scopeKey, "corr-1", { parentRequestId: root.id, action: "correct" }));
  const nested = store.createRequest(request(scopeKey, "supp-2", { parentRequestId: correction.id, action: "supplement" }));
  store.appendMessage({ id: "m-root", scopeKey, requestId: root.id, role: "user", content: "root first" });
  store.appendMessage({ id: "m-root-later", scopeKey, requestId: root.id, role: "assistant", content: "root answer" });
  store.appendMessage({ id: "m-corr", scopeKey, requestId: correction.id, role: "assistant", content: "correction answer" });
  store.appendMessage({ id: "m-other", scopeKey, requestId: other.id, role: "user", content: "other" });
  store.createAttempt({ id: "att-root", requestId: root.id, status: "completed" });
  store.createAttempt({ id: "att-corr", requestId: correction.id, status: "completed" });
  const options = [{ id: "o1", label: "Agent", target: { kind: "agent" as const, agentId: "default" } }];
  store.createClarification({
    id: "clar-root-old", scopeKey, requestId: root.id, operatorId: "owner", prompt: "old",
    options, status: "pending", expiresAt: "2099-01-01T00:00:00.000Z",
    candidateTargets: [], createdAt: "2026-01-01T00:00:00.000Z"
  });
  store.createClarification({
    id: "clar-root-new", scopeKey, requestId: root.id, operatorId: "owner", prompt: "new",
    options, status: "pending", expiresAt: "2099-01-01T00:00:00.000Z",
    candidateTargets: [], createdAt: "2026-01-02T00:00:00.000Z"
  });
  const page = store.pageRequestGroups(scopeKey);
  assert.equal(page.groups.length, 2);
  const rootGroup = page.groups.find((group) => group.request.id === root.id)!;
  assert.equal(rootGroup.request.firstSendSeq, 1);
  assert.deepEqual(rootGroup.supplements.map((item) => item.id), [supplement.id]);
  assert.deepEqual(rootGroup.corrections?.map((item) => item.request.id), [correction.id]);
  assert.deepEqual(rootGroup.corrections?.[0]?.supplements.map((item) => item.id), [nested.id]);
  assert.deepEqual(rootGroup.messages.map((item) => item.id), ["m-root", "m-root-later"]);
  assert.deepEqual(rootGroup.attempts.map((item) => item.id), ["att-root"]);
  assert.equal(rootGroup.clarification?.id, "clar-root-new");
  assert.deepEqual(store.buildRequestGroup(root), rootGroup);
  assert.deepEqual(page.groups.find((group) => group.request.id === other.id), store.buildRequestGroup(other));
});

test("requests created through concurrent store handles get unique per-scope sequences", (t) => {
  const { dir, store } = tempStore(t);
  const second = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => second.close());
  const scopeKey = "app:owner:ws";
  for (let i = 0; i < 10; i += 1) {
    store.createRequest(request(scopeKey, `a${i}`));
    second.createRequest(request(scopeKey, `b${i}`));
  }
  const sequences = store.listRequests({ scopeKey, limit: 50 }).map((item) => item.firstSendSeq).sort((a, b) => a - b);
  assert.deepEqual(sequences, Array.from({ length: 20 }, (_, index) => index + 1));
  // Explicit sequence overrides remain possible for imports/restores.
  const explicit = second.createRequest(request(scopeKey, "explicit", { firstSendSeq: 100 }));
  assert.equal(explicit.firstSendSeq, 100);
  assert.equal(store.createRequest(request(scopeKey, "after-explicit")).firstSendSeq, 101);
});

test("store streaming snapshots update only streaming text and optionally emit one event", (t) => {
  const { store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const req = store.createRequest(request(scopeKey, "r1"));
  store.updateRequest(req.id, { status: "running", streamingText: "" });
  const event = store.updateStreamingText(req.id, "hello world", {
    scopeKey, type: "request_delta", requestId: req.id, payload: { delta: "hello world" }
  });
  assert.ok(event);
  assert.equal(store.getRequest(req.id)?.streamingText, "hello world");
  assert.equal(store.getRequest(req.id)?.status, "running");
  assert.deepEqual(store.listEvents(scopeKey).at(-1)?.payload, { delta: "hello world" });
  store.updateStreamingText(req.id, undefined);
  assert.equal(store.getRequest(req.id)?.streamingText, undefined);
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

  const restored = SuperMomoStore.restoreFrom(backup, path.join(dir, "restored.sqlite"));
  t.after(() => restored.close());
  assert.equal(restored.listMessages(scopeKey).length, 1);
  assert.equal(restored.listRequests({ scopeKey }).length, 1);
  // Data for other scopes is untouched by scope deletion.
  assert.equal(store.listMessages("app:other:ws").length, 1);
});

test("scope keys isolate sender, thread and instance", () => {
  const base: SuperMomoScope = { kind: "bot", channel: "telegram", instanceId: "i1", chatId: "c1", senderId: "u1" };
  assert.notEqual(superMomoScopeKey(base), superMomoScopeKey({ ...base, senderId: "u2" }));
  assert.notEqual(superMomoScopeKey(base), superMomoScopeKey({ ...base, threadId: "t1" }));
  assert.notEqual(superMomoScopeKey(base), superMomoScopeKey({ ...base, instanceId: "i2" }));
  assert.notEqual(superMomoScopeKey(base), superMomoScopeKey({ kind: "app", operatorId: "u1", workspaceId: "c1" }));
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

test("store persists per-request timings across reopen and merges partial timing updates", (t) => {
  const { dir, store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const receivedAt = "2026-06-15T04:00:00.000Z";
  const created = store.createRequest(request(scopeKey, "timed-1", {
    timings: { receivedAt }
  } as Partial<SuperMomoRequest> & { timings?: SuperMomoRequest["timings"] }));
  assert.deepEqual(created.timings, { receivedAt });
  store.updateRequest(created.id, { timings: { routedAt: "2026-06-15T04:00:01.000Z", routeMs: 120, modelCalls: 2, modelMs: 90 } });
  store.updateRequest(created.id, { timings: { startedAt: "2026-06-15T04:00:02.000Z", sessionCreated: true } });
  const second = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => second.close());
  assert.deepEqual(second.getRequest(created.id)?.timings, {
    receivedAt,
    routedAt: "2026-06-15T04:00:01.000Z",
    routeMs: 120,
    modelCalls: 2,
    modelMs: 90,
    startedAt: "2026-06-15T04:00:02.000Z",
    sessionCreated: true
  });
});

test("store focus commits ignore late lower send-sequence dispatches and persist request sequence across reopen", (t) => {
  const { dir, store } = tempStore(t);
  const scopeKey = "app:owner:ws";
  const sessionA = { kind: "agent" as const, agentId: "buffett", conversationId: "conv-a", sessionId: "conv-a" };
  const sessionB = { kind: "agent" as const, agentId: "writer", conversationId: "conv-b", sessionId: "conv-b" };
  const first = store.commitFocus(scopeKey, sessionA, 5);
  assert.deepEqual(first.current, sessionA);
  assert.equal(first.lastFocusRequestSeq, 5);
  const stale = store.commitFocus(scopeKey, sessionB, 3);
  assert.deepEqual(stale.current, sessionA);
  assert.equal(stale.lastFocusRequestSeq, 5);
  const newer = store.commitFocus(scopeKey, sessionB, 6);
  assert.deepEqual(newer.current, sessionB);
  assert.equal(newer.lastFocusRequestSeq, 6);
  const second = new SuperMomoStore(path.join(dir, "super-momo.sqlite"));
  t.after(() => second.close());
  assert.deepEqual(second.getFocus(scopeKey).current, sessionB);
  assert.equal(second.getFocus(scopeKey).lastFocusRequestSeq, 6);
});
