import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MoryEngine,
  InMemoryStorageAdapter,
  createSqliteStorageAdapter,
  selectDreamCandidates,
  parseDreamActionsJson,
  buildDefaultDreamPrompt,
  type PersistedMemoryNode,
} from "../src/index.js";

function makeNode(overrides: Partial<PersistedMemoryNode>): PersistedMemoryNode {
  return {
    id: overrides.id ?? "mem-1",
    userId: overrides.userId ?? "u1",
    path: overrides.path ?? "mory://user_fact/city",
    memoryType: overrides.memoryType ?? "user_fact",
    subject: overrides.subject ?? "city",
    value: overrides.value ?? "住在上海",
    confidence: overrides.confidence ?? 0.8,
    importance: overrides.importance ?? 0.7,
    accessCount: overrides.accessCount ?? 0,
    injectionCount: overrides.injectionCount ?? 0,
    createdAt: overrides.createdAt ?? "2026-10-01T00:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2026-10-01T00:00:00.000Z",
    version: overrides.version ?? 1,
    conflictFlag: overrides.conflictFlag ?? false,
    lifecycleState: overrides.lifecycleState ?? "active",
    ...overrides,
  };
}

test("selectDreamCandidates ranks disputed > explicit > duplicate > stale volatile > hot and respects cooldown", () => {
  const nowMs = Date.parse("2026-11-29T00:00:00.000Z");
  const nodes: PersistedMemoryNode[] = [
    makeNode({ id: "hot", path: "mory://user_preference/lang", memoryType: "user_preference", subject: "lang", injectionCount: 5, updatedAt: "2026-11-20T00:00:00.000Z" }),
    makeNode({ id: "stale-task", path: "mory://task/deploy", memoryType: "task", subject: "deploy", updatedAt: "2026-11-01T00:00:00.000Z" }),
    makeNode({ id: "dup-1", path: "mory://user_fact/editor.1", memoryType: "user_fact", subject: "editor.1", updatedAt: "2026-11-25T00:00:00.000Z" }),
    makeNode({ id: "dup-2", path: "mory://user_fact/editor.2", memoryType: "user_fact", subject: "editor.2", updatedAt: "2026-11-26T00:00:00.000Z" }),
    makeNode({ id: "disputed", path: "mory://user_fact/landmark", lifecycleState: "disputed", conflictFlag: true, updatedAt: "2026-11-28T00:00:00.000Z" }),
    makeNode({ id: "cooldown-skip", path: "mory://user_preference/tone", memoryType: "user_preference", subject: "tone", injectionCount: 8, lastDreamedAt: "2026-11-27T00:00:00.000Z" }),
  ];

  const selected = selectDreamCandidates(nodes, { nowMs, cooldownDays: 7, staleVolatileDays: 7 });
  const ids = selected.map((c) => c.node.id);
  assert.equal(ids[0], "disputed");
  assert.ok(ids.includes("dup-1") && ids.includes("dup-2"));
  assert.ok(ids.includes("stale-task"));
  assert.ok(ids.includes("hot"));
  assert.ok(!ids.includes("cooldown-skip"), "recently dreamed stable node should be skipped");
});

test("MoryEngine.dream corrects wrong memory against transcript evidence and preserves version chain", async () => {
  const storage = createSqliteStorageAdapter(":memory:");
  let now = "2026-11-29T10:00:00.000Z";
  const engine = new MoryEngine({ storage, now: () => now });
  await engine.init();

  const inserted = await engine.ingest({
    userId: "u1",
    memory: {
      path: "mory://task/mt_moon",
      type: "task",
      subject: "mt_moon",
      value: "宝可梦中心在月见山东侧，已经穿过了月见山",
      confidence: 0.85,
      updatedPolicy: "overwrite",
    },
  });
  assert.equal(inserted.action, "insert");
  const badId = inserted.id!;
  await storage.update("u1", badId, { conflictFlag: true, lifecycleState: "disputed" });

  const result = await engine.dream(
    { userId: "u1", trigger: "daily" },
    {
      loadEvidence: async () => [
        {
          memoryId: badId,
          sessionId: "sess-1",
          excerpt: "玩家从月见山入口西侧的宝可梦中心出来，还没进洞穴。",
        },
      ],
      dreamer: async (batch) => {
        const prompt = buildDefaultDreamPrompt(batch);
        assert.match(prompt, /宝可梦中心/);
        return [
          {
            kind: "rewrite",
            memoryId: badId,
            newContent: "宝可梦中心在月见山入口西侧，尚未穿过月见山，需要先进入洞穴。",
            evidence: "sess-1: 玩家从入口西侧的宝可梦中心出来，尚未进洞。",
            verified: true,
            reason: "Corrected wrong landmark direction from transcript",
          },
        ];
      },
    }
  );

  assert.equal(result.rewrittenCount, 1);
  assert.equal(result.rejectedCount, 0);

  const active = await storage.readByPath("u1", "mory://task/mt_moon", false);
  assert.equal(active.length, 1);
  assert.match(active[0].value, /西侧/);
  assert.equal(active[0].version, 2);
  assert.equal(active[0].supersedes, badId);
  assert.equal(active[0].conflictFlag, false);
  assert.equal(active[0].lifecycleState, "active");
  assert.equal(active[0].verificationStatus, "confirmed");
  assert.match(active[0].evidenceSummary ?? "", /sess-1/);
  assert.equal(active[0].lastDreamedAt, now);
});

test("MoryEngine.dream enforces guardrails: rejects hallucinated IDs, protects pinned nodes, supports policyGuard", async () => {
  const storage = new InMemoryStorageAdapter();
  const engine = new MoryEngine({ storage, now: () => "2026-11-29T10:00:00.000Z" });
  await engine.init();

  const pinned = await engine.ingest({
    userId: "u1",
    memory: {
      path: "mory://user_fact/name",
      type: "user_fact",
      subject: "name",
      value: "用户叫 Gusi",
      confidence: 0.95,
      updatedPolicy: "overwrite",
    },
  });
  const sensitive = await engine.ingest({
    userId: "u1",
    memory: {
      path: "mory://user_fact/allergy",
      type: "user_fact",
      subject: "allergy",
      value: "对花生过敏",
      confidence: 0.8,
      updatedPolicy: "overwrite",
    },
  });

  const proposed: string[] = [];
  const result = await engine.dream(
    {
      userId: "u1",
      priorityIds: [pinned.id!, sensitive.id!],
      pinnedIds: [pinned.id!],
    },
    {
      dreamer: async () => [
        { kind: "archive", memoryId: "mem-nonexistent", reason: "hallucinated" },
        { kind: "archive", memoryId: pinned.id!, reason: "should be blocked" },
        {
          kind: "rewrite",
          memoryId: sensitive.id!,
          newContent: "对坚果过敏",
          evidence: "sess-2",
          reason: "update allergy",
        },
      ],
      policyGuard: (action) => {
        if (action.kind === "rewrite" && action.memoryId === sensitive.id) {
          return {
            kind: "propose_review",
            memoryIds: [action.memoryId],
            suggestedContent: action.newContent,
            reason: "Sensitive health fact requires user confirmation",
            evidence: action.evidence,
          };
        }
        return action;
      },
      onProposeReview: (action) => {
        proposed.push(...action.memoryIds);
      },
    }
  );

  assert.equal(result.rejectedCount, 2);
  assert.equal(result.proposedReviewCount, 1);
  assert.deepEqual(proposed, [sensitive.id!]);
  const pinnedRow = await storage.readById("u1", pinned.id!);
  assert.equal(pinnedRow?.archivedAt, undefined);
});

test("MoryEngine.dream merges duplicates, upserts topic page, builds Memory Index, and heals dangling links", async () => {
  const storage = createSqliteStorageAdapter(":memory:");
  const engine = new MoryEngine({ storage, now: () => "2026-11-29T12:00:00.000Z" });
  await engine.init();

  const a = await engine.ingest({
    userId: "u1",
    memory: {
      path: "mory://task/molibot.arch",
      type: "task",
      subject: "molibot.arch",
      value: "Molibot 使用 SvelteKit + Tauri 桌面端架构",
      confidence: 0.85,
      updatedPolicy: "overwrite",
    },
  });
  const b = await engine.ingest({
    userId: "u1",
    memory: {
      path: "mory://task/molibot.memory",
      type: "task",
      subject: "molibot.memory",
      value: "Molibot 记忆内核位于 package/mory，使用 SQLite",
      confidence: 0.85,
      updatedPolicy: "overwrite",
    },
  });

  const result = await engine.dream(
    { userId: "u1", priorityIds: [a.id!, b.id!] },
    {
      dreamer: async () => [
        {
          kind: "upsert_topic",
          slug: "project.molibot",
          title: "Molibot 项目架构",
          summary: "本地 AI 助手，SvelteKit + Tauri，记忆内核为 package/mory (SQLite)。",
          detail: "## 架构\n- Web/Server: SvelteKit\n- Desktop: Tauri\n- Memory: package/mory (SQLite)",
          sourceMemoryIds: [a.id!, b.id!],
          archiveSources: true,
          links: ["mory://topic/nonexistent_page", "mory://task/molibot.arch"],
          evidence: "Consolidated from 2 project notes",
          reason: "Aggregate project notes into one topic page",
        },
      ],
    }
  );

  assert.equal(result.topicUpsertedCount, 1);
  assert.ok(result.healedLinksCount >= 1);

  const index = await engine.listIndex("u1");
  assert.equal(index.topics.length, 1);
  assert.equal(index.topics[0].path, "mory://topic/project.molibot");
  assert.match(index.formatted, /Topic pages/);
  assert.match(index.formatted, /mory:\/\/topic\/project\.molibot/);

  const read = await engine.readMemory("u1", "mory://topic/project.molibot");
  assert.equal(read.records.length, 1);
  assert.match(read.records[0], /detail: ## 架构/);
  assert.match(read.records[0], /verification: confirmed/);

  const retrieval = await engine.retrieve("u1", "Molibot 桌面端用什么技术栈");
  assert.ok(retrieval.hits.some((h) => h.node.path === "mory://topic/project.molibot"));
});

test("parseDreamActionsJson extracts actions from fenced JSON", () => {
  const parsed = parseDreamActionsJson('```json\n{"actions":[{"kind":"keep","memoryId":"m1","reason":"ok"}]}\n```');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].kind, "keep");
});

test("MoryEngine.dream accepts LLM action/snake_case aliases and counts dry-run previews without mutating storage", async () => {
  const storage = new InMemoryStorageAdapter();
  const engine = new MoryEngine({ storage, now: () => "2026-11-29T12:00:00.000Z" });
  await engine.init();

  const item = await engine.ingest({
    userId: "u1",
    memory: {
      path: "mory://task/blog",
      type: "task",
      subject: "blog",
      value: "用户有个人博客",
      confidence: 0.8,
      updatedPolicy: "overwrite",
    },
  });

  const dryResult = await engine.dream(
    { userId: "u1", priorityIds: [item.id!], dryRun: true },
    {
      dreamer: async () => [
        // Simulate a model emitting `action` + snake_case fields instead of `kind`
        {
          action: "rewrite",
          memory_id: item.id!,
          new_content: "用户运营个人博客 blog.gusibi.site",
          reason: "补充具体域名",
        } as any,
        {
          type: "upsert_topic",
          slug: "personal.blog",
          title: "个人博客站点",
          summary: "站名古思，域名 blog.gusibi.site",
          detail: "## 站点信息\n- 域名: blog.gusibi.site",
          source_memory_ids: [item.id!],
          reason: "汇总博客相关信息为主题页",
        } as any,
      ],
    }
  );

  assert.equal(dryResult.rejectedCount, 0);
  assert.equal(dryResult.rewrittenCount, 1);
  assert.equal(dryResult.topicUpsertedCount, 1);
  assert.equal(dryResult.audit[0].preview, "用户运营个人博客 blog.gusibi.site");
  assert.equal(dryResult.audit[1].path, "mory://topic/personal.blog");
  assert.equal(dryResult.audit[1].title, "个人博客站点");

  // Dry-run must not mutate storage
  const stored = await storage.readById("u1", item.id!);
  assert.equal(stored?.value, "用户有个人博客");
  const topicRows = await storage.readByPath("u1", "mory://topic/personal.blog", false);
  assert.equal(topicRows.length, 0);
});
