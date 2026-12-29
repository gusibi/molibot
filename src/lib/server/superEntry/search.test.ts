import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SuperEntryStore, superEntryScopeKey } from "./store.js";
import { searchSuperEntry, localMidnightUtc, resolveLocalDayRange } from "./search.js";
import { SuperEntryService } from "./service.js";
import type { SuperEntryAccess, SuperEntryScopeContext } from "./config.js";
import type { DurableTaskSummary } from "./tasks.js";
import type { SuperEntryScope } from "$lib/shared/superEntry.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";

function makeContext() {
  const dir = mkdtempSync(path.join(tmpdir(), "super-entry-search-"));
  const store = new SuperEntryStore(path.join(dir, "super-entry.sqlite"));
  const settings = {
    ...defaultRuntimeSettings,
    timezone: "UTC",
    agents: [{ id: "default", name: "Default", enabled: true, description: "" }],
    channels: {
      ...defaultRuntimeSettings.channels,
      telegram: {
        instances: [{
          id: "bot-1", name: "Bot", enabled: true, agentId: "default",
          credentials: { token: "unit" }, allowedChatIds: [],
          superEntry: { enabled: true, allowedAgentIds: ["default"], allowedProjectIds: ["p1"] }
        }]
      }
    }
  } as RuntimeSettings;
  let botAccess: SuperEntryAccess = {
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  const resolveScopeContext = (scope: SuperEntryScope): SuperEntryScopeContext => {
    const access = scope.kind === "app"
      ? { enabled: true, agentIds: ["default"], projectIds: ["p1", "p2"], defaultAgentId: "default", timezone: "Asia/Shanghai" }
      : botAccess;
    const normalized = scope.kind === "bot" ? { ...scope, timezone: access.timezone } : scope;
    return {
      scopeKey: superEntryScopeKey(normalized),
      access,
      workspaceId: scope.kind === "app" ? scope.workspaceId : "ws",
      settings
    };
  };
  const appScope: SuperEntryScope = { kind: "app", operatorId: "owner", workspaceId: "ws", timezone: "Asia/Shanghai" };
  const botScope: SuperEntryScope = { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1", senderId: "u1" };
  return {
    dir, store, settings, resolveScopeContext, appScope, botScope,
    setBotAccess: (next: SuperEntryAccess) => { botAccess = next; },
    cleanup: () => { store.close(); rmSync(dir, { recursive: true, force: true }); }
  };
}

function seedMessage(ctx: ReturnType<typeof makeContext>, scope: SuperEntryScope, id: string, content: string, createdAt: string, role: "user" | "assistant" = "assistant") {
  const scopeKey = superEntryScopeKey(scope.kind === "bot" ? { ...scope, timezone: "Asia/Shanghai" } : scope);
  storeEnsureRequest(ctx.store, scopeKey, `req-${id}`);
  ctx.store.appendMessage({ id, scopeKey, requestId: `req-${id}`, role, content, retention: "standard", createdAt });
}

function storeEnsureRequest(store: SuperEntryStore, scopeKey: string, id: string) {
  if (store.getRequest(id)) return;
  store.createRequest({
    id, scopeKey, operatorId: "owner", text: "seed", action: "start", routeKind: "agent",
    status: "completed", createdAt: "2026-01-01T00:00:00.000Z"
  });
}

test("local day range is UTC half-open for local midnight in timezone", () => {
  const range = resolveLocalDayRange("yesterday", "Asia/Shanghai", new Date("2026-06-15T04:00:00.000Z"));
  assert.equal(range.from, "2026-06-13T16:00:00.000Z");
  assert.equal(range.to, "2026-06-14T16:00:00.000Z");
  assert.equal(localMidnightUtc("2026-03-08", "America/New_York").toISOString(), "2026-03-08T05:00:00.000Z");
  const dstNext = resolveLocalDayRange("yesterday", "America/New_York", new Date("2026-03-09T12:00:00.000Z"));
  assert.equal(dstNext.from, "2026-03-08T05:00:00.000Z");
  assert.equal(dstNext.to, "2026-03-09T04:00:00.000Z");
});

test("yesterday query uses timezone boundaries and excludes group scopes", async (t) => {
  const ctx = makeContext();
  t.after(ctx.cleanup);
  seedMessage(ctx, ctx.appScope, "m-before", "昨天边界之前 alpha", "2026-06-13T15:59:59.000Z");
  seedMessage(ctx, ctx.appScope, "m-start", "昨天边界 alpha", "2026-06-13T16:00:00.000Z");
  seedMessage(ctx, ctx.appScope, "m-end", "今天零点 alpha", "2026-06-14T16:00:00.000Z");
  const result = await searchSuperEntry(
    { scope: ctx.appScope, query: "昨天 alpha", source: "main" },
    { store: ctx.store, now: () => new Date("2026-06-15T04:00:00.000Z"), resolveScopeContext: ctx.resolveScopeContext, tasks: [] }
  );
  assert.equal(result.from, "2026-06-13T16:00:00.000Z");
  assert.equal(result.to, "2026-06-14T16:00:00.000Z");
  assert.deepEqual(result.hits.filter((h) => h.kind === "message").map((h) => h.id), ["m-start"]);

  await assert.rejects(
    () => searchSuperEntry(
      { scope: { ...ctx.botScope, isGroup: true }, query: "alpha" },
      { store: ctx.store, resolveScopeContext: ctx.resolveScopeContext, tasks: [] }
    ),
    /group_scope_cannot_search/
  );
  await assert.rejects(
    () => searchSuperEntry(
      { scope: { ...ctx.botScope, instanceId: "missing" }, query: "alpha" },
      { store: ctx.store, resolveScopeContext: ctx.resolveScopeContext, tasks: [] }
    ),
    /super_entry_disabled/
  );
});

function task(overrides: Partial<DurableTaskSummary>): DurableTaskSummary {
  return {
    id: "task-1", status: "completed", goal: "写周报", projectId: undefined,
    createdAt: "2026-06-13T18:00:00.000Z", updatedAt: "2026-06-13T19:00:00.000Z",
    terminalAt: "2026-06-13T19:00:00.000Z", title: "写周报", ...overrides
  };
}

test("task completion uses terminalAt; progress evidence and unknown marked explicitly", async (t) => {
  const ctx = makeContext();
  t.after(ctx.cleanup);
  const now = () => new Date("2026-06-15T04:00:00.000Z");
  const deps = (tasks: DurableTaskSummary[]) => ({ store: ctx.store, now, resolveScopeContext: ctx.resolveScopeContext, tasks });

  const completed = await searchSuperEntry({ scope: ctx.appScope, query: "昨天完成了哪些任务" }, deps([task({})]));
  assert.equal(completed.summary?.kind, "completion");
  assert.equal(completed.summary?.unknown, undefined);
  assert.match(completed.summary?.text ?? "", /写周报/);

  // Updated yesterday but terminal timestamp not yesterday => not a completion event.
  const wrongTerminal = await searchSuperEntry({ scope: ctx.appScope, query: "昨天完成了哪些任务" }, deps([
    task({ updatedAt: "2026-06-13T19:00:00.000Z", terminalAt: "2026-06-14T17:00:00.000Z" })
  ]));
  assert.equal(wrongTerminal.summary?.unknown, true);
  assert.match(wrongTerminal.summary?.text ?? "", /无法据此判断|状态未知/);

  const progress = await searchSuperEntry({ scope: ctx.appScope, query: "昨天任务进展" }, deps([task({ id: "t2", status: "running", title: "写代码", terminalAt: undefined })]));
  assert.equal(progress.summary?.kind, "task_progress");
  assert.match(progress.summary?.text ?? "", /写代码/);

  const none = await searchSuperEntry({ scope: ctx.appScope, query: "昨天任务进展" }, deps([]));
  assert.equal(none.summary?.unknown, true);
  assert.equal(none.summary?.evidenceRequestIds.length, 0);
});

test("manual search defaults to main dialog only; ordinary index only explicit", async (t) => {
  const ctx = makeContext();
  t.after(ctx.cleanup);
  seedMessage(ctx, ctx.appScope, "m-main", "main alpha note", "2026-06-14T10:00:00.000Z");
  let ordinaryCalls = 0;
  const ordinaryIndex = {
    search: ((input: { query: string }) => {
      ordinaryCalls += 1;
      return [{
        conversationId: "ordinary-conv", conversationMessageId: "c-msg", role: "assistant" as const,
        snippet: `ordinary ${input.query}`, createdAt: "2026-06-14T11:00:00.000Z", score: 1
      }] as any;
    }) as any
  };
  const main = await searchSuperEntry({ scope: ctx.appScope, query: "alpha", source: "main" }, {
    store: ctx.store, now: () => new Date("2026-06-15T04:00:00.000Z"), resolveScopeContext: ctx.resolveScopeContext, tasks: [], ordinaryIndex
  });
  assert.equal(ordinaryCalls, 0);
  assert.equal(main.hits.some((h) => h.meta?.source === "ordinary"), false);

  const all = await searchSuperEntry({ scope: ctx.appScope, query: "alpha", source: "all" }, {
    store: ctx.store, now: () => new Date("2026-06-15T04:00:00.000Z"), resolveScopeContext: ctx.resolveScopeContext, tasks: [], ordinaryIndex
  });
  assert.equal(ordinaryCalls, 1);
  assert.equal(all.hits.some((h) => h.meta?.source === "ordinary"), true);
});

test("service search hides revoked targets and enforces scope isolation", async (t) => {
  const ctx = makeContext();
  t.after(ctx.cleanup);
  const scopeKey = superEntryScopeKey(ctx.botScope);
  seedMessage(ctx, ctx.botScope, "b-visible", "alpha p1 secret", "2026-06-14T10:00:00.000Z");
  // Seed a request owned by another target project in the same scope.
  const other = ctx.store.createRequest({
    id: "p2-req", scopeKey, operatorId: "u1", text: "alpha p2 hidden", action: "start", routeKind: "project",
    target: { kind: "project", projectId: "p2" }, status: "completed",
    createdAt: "2026-06-14T10:00:00.000Z"
  });
  ctx.store.appendMessage({ id: "p2-msg", scopeKey, requestId: other.id, role: "assistant", content: "alpha p2 body", retention: "standard", createdAt: "2026-06-14T10:01:00.000Z" });

  const service = new SuperEntryService({
    store: ctx.store, preferences: null,
    resolveScopeContext: ctx.resolveScopeContext,
    listProjects: () => [{ id: "p1", name: "P1" }, { id: "p2", name: "P2" }],
    tasks: []
  });
  const before = await service.search({ scope: ctx.botScope, query: "alpha" });
  assert.equal(before.hits.some((h) => h.id === "b-visible"), true);

  ctx.setBotAccess({
    enabled: true, channel: "telegram", instanceId: "bot-1", agentIds: ["default"], projectIds: ["p1"],
    defaultAgentId: "default", timezone: "Asia/Shanghai"
  });
  const filtered = await service.search({ scope: ctx.botScope, query: "alpha" });
  assert.equal(filtered.hits.some((h) => h.requestId === "p2-req" || h.id === "p2-msg"), false);

  ctx.setBotAccess({ enabled: false, channel: "telegram", instanceId: "bot-1", agentIds: [], projectIds: [], timezone: "Asia/Shanghai" });
  await assert.rejects(() => service.search({ scope: ctx.botScope, query: "alpha" }), /super_entry_disabled/);
  await assert.rejects(() => service.search({ scope: { ...ctx.botScope, isGroup: true }, query: "alpha" }), /group_scope_cannot_use_super_entry/);
});
