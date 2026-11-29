import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MoryMemoryBackend } from "$lib/server/memory/moryCore.js";
import { MemoryGateway } from "$lib/server/memory/gateway.js";
import { MemoryCandidateStore } from "$lib/server/memory/candidateStore.js";
import { MemoryMaintenanceStore } from "$lib/server/memory/maintenance.js";
import { MemoryProfileSnapshotStore } from "$lib/server/memory/profileSnapshotStore.js";
import { MemoryDreamingService } from "$lib/server/memory/dreaming.js";
import { createMemoryTools } from "$lib/server/agent/tools/memory.js";
import type { DreamAction } from "#mory";

interface MockMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

function createMockSessions() {
  const byConv = new Map<string, MockMessage[]>();
  let seq = 0;
  return {
    appendMessage(conversationId: string, role: "user" | "assistant", content: string): MockMessage {
      const msg: MockMessage = {
        id: `msg-${++seq}`,
        conversationId,
        role,
        content,
        createdAt: new Date(Date.parse("2026-11-29T08:00:00.000Z") + seq * 1000).toISOString()
      };
      const list = byConv.get(conversationId) ?? [];
      list.push(msg);
      byConv.set(conversationId, list);
      return msg;
    },
    listMessages(conversationId: string) {
      return byConv.get(conversationId) ?? [];
    }
  };
}

async function withIsolatedMemoryEnv(
  run: (ctx: {
    dir: string;
    sessions: ReturnType<typeof createMockSessions>;
    gateway: MemoryGateway;
    maintenanceStore: MemoryMaintenanceStore;
    scope: { channel: string; externalUserId: string; botId: string; ownerId: string; conversationId: string };
  }) => Promise<void>
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-memory-eval-"));
  const dbPath = path.join(dir, "mory.db");
  const sessions = createMockSessions();
  const backend = new MoryMemoryBackend(sessions as any, { dbPath, dataDir: dir });
  const candidateStore = new MemoryCandidateStore(dbPath);
  const maintenanceStore = new MemoryMaintenanceStore(dbPath);
  const profileSnapshots = new MemoryProfileSnapshotStore(dbPath);

  const gateway = new MemoryGateway(
    () => ({ plugins: { memory: { enabled: true, backend: "mory" } }, customProviders: [] }) as any,
    sessions as any,
    path.join(dir, "governance.jsonl"),
    {
      backends: { mory: backend },
      backendDefinitions: [{ key: "mory", name: "mory", description: "eval", create: () => backend }],
      importers: [],
      candidateStore,
      profileSnapshotStore: profileSnapshots
    }
  );

  const scope = {
    channel: "web",
    externalUserId: "web:personal:eval",
    botId: "personal",
    ownerId: "owner",
    conversationId: "conv-eval-1"
  };

  try {
    await run({ dir, sessions, gateway, maintenanceStore, scope });
  } finally {
    maintenanceStore.close();
    candidateStore.close();
    profileSnapshots.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("Memory Eval Suite (M1+M2+M3): correction, dedupe merge, topic page + index, stale archive, pinned & sensitive guardrails", async () => {
  await withIsolatedMemoryEnv(async ({ sessions, gateway, maintenanceStore, scope }) => {
    // 1. Seed ground-truth transcript messages
    const m1 = sessions.appendMessage(scope.conversationId, "user", "注意：月见山入口在西侧，宝可梦中心在西侧门口，我们还没穿过月见山。");
    const m2 = sessions.appendMessage(scope.conversationId, "user", "我写代码偏好 TypeScript 严格模式，不要用 any。");
    const m3 = sessions.appendMessage(scope.conversationId, "user", "Molibot 项目由 SvelteKit Web 端和 Tauri 桌面端组成，记忆引擎在 package/mory。");

    // 2. Seed memories: wrong disputed memory, duplicate pair, pinned fact, sensitive fact, project notes
    const wrongLandmark = await gateway.add(scope, {
      content: "宝可梦中心在月见山东侧，已经穿过了月见山",
      domain: "owner",
      type: "task",
      subject: "mt_moon.status",
      sources: [{ channel: "web", sessionId: scope.conversationId, conversationMessageId: m1.id }]
    });
    assert.ok(wrongLandmark);
    await gateway.update(scope, wrongLandmark.id, { state: "disputed" });

    const dup1 = await gateway.add(scope, {
      content: "写代码偏好 TypeScript 严格模式",
      domain: "owner",
      type: "user_preference",
      subject: "code.ts_strict_1",
      sources: [{ channel: "web", sessionId: scope.conversationId, conversationMessageId: m2.id }]
    });
    const dup2 = await gateway.add(scope, {
      content: "偏好 TypeScript strict 模式且尽量避免 any",
      domain: "owner",
      type: "user_preference",
      subject: "code.ts_strict_2",
      sources: [{ channel: "web", sessionId: scope.conversationId, conversationMessageId: m2.id }]
    });
    assert.ok(dup1 && dup2);

    const pinnedName = await gateway.add(scope, {
      content: "用户名字叫 Gusi",
      domain: "owner",
      type: "user_fact",
      subject: "user.name",
      pinned: true
    });
    const allergy = await gateway.add(scope, {
      content: "对海鲜轻微过敏",
      domain: "owner",
      type: "user_fact",
      subject: "user.allergy"
    });
    const projNote = await gateway.add(scope, {
      content: "Molibot 记忆引擎在 package/mory",
      domain: "owner",
      type: "task",
      subject: "molibot.memory",
      sources: [{ channel: "web", sessionId: scope.conversationId, conversationMessageId: m3.id }]
    });
    assert.ok(pinnedName && allergy && projNote);

    // 3. Run Dreaming Pass with deterministic evaluator dreamer
    let sawTranscriptEvidence = false;
    const dreaming = new MemoryDreamingService(
      gateway,
      sessions,
      maintenanceStore,
      async (batch) => {
        if (batch.evidence.some((e) => e.excerpt.includes("西侧门口"))) {
          sawTranscriptEvidence = true;
        }
        const actions: DreamAction[] = [];
        const ids = new Set(batch.candidates.map((c) => c.node.id));

        if (ids.has(wrongLandmark.id)) {
          actions.push({
            kind: "rewrite",
            memoryId: wrongLandmark.id,
            newContent: "宝可梦中心在月见山入口西侧，尚未穿过月见山。",
            evidence: "Transcript confirms PokéCenter is on the west entrance.",
            verified: true,
            reason: "Corrected from transcript ground truth"
          });
        }
        if (ids.has(dup1.id) && ids.has(dup2.id)) {
          actions.push({
            kind: "merge",
            sourceMemoryIds: [dup1.id, dup2.id],
            mergedContent: "写代码偏好 TypeScript 严格模式，避免使用 any。",
            type: "user_preference",
            subject: "code.typescript_strict",
            evidence: "Consolidated duplicate TS preference notes",
            verified: true,
            reason: "Deduplicate semantically identical preferences"
          });
        }
        if (ids.has(pinnedName.id)) {
          actions.push({
            kind: "archive",
            memoryId: pinnedName.id,
            reason: "Attempt to archive pinned memory (must be rejected)"
          });
        }
        if (ids.has(allergy.id)) {
          actions.push({
            kind: "rewrite",
            memoryId: allergy.id,
            newContent: "对花生和海鲜严重过敏",
            evidence: "Unconfirmed sensitive change",
            reason: "Sensitive health update (must downgrade to propose_review)"
          });
        }
        if (ids.has(projNote.id)) {
          actions.push({
            kind: "upsert_topic",
            slug: "project.molibot",
            title: "Molibot 项目架构",
            summary: "SvelteKit Web + Tauri 桌面端，记忆引擎位于 package/mory。",
            detail: "## 核心组成\n- Web/Server: SvelteKit\n- Desktop: Tauri\n- Memory SDK: package/mory (SQLite + Dreaming Pass)",
            sourceMemoryIds: [projNote.id],
            archiveSources: true,
            evidence: "Transcript confirmed Molibot stack",
            reason: "Create structured topic page"
          });
        }
        return actions;
      }
    );

    const dreamOutcome = await dreaming.run(
      { ownerId: "owner", botId: "personal", sourceScopes: [scope] },
      {
        triggerKey: "eval-run-1",
        priorityIds: [wrongLandmark.id, dup1.id, dup2.id, pinnedName.id, allergy.id, projNote.id],
        batchSize: 10
      }
    );

    // 4. Assert Eval Metrics
    assert.equal(dreamOutcome.status, "completed");
    assert.equal(sawTranscriptEvidence, true, "Dreaming must load ground-truth transcript window");
    assert.equal(dreamOutcome.rewrittenCount, 1, "Wrong disputed landmark should be corrected");
    assert.equal(dreamOutcome.mergedCount, 1, "Duplicate TS preferences should merge into 1");
    assert.equal(dreamOutcome.topicUpsertedCount, 1, "Project notes should consolidate into topic page");
    assert.equal(dreamOutcome.rejectedCount, 1, "Pinned memory archive attempt must be blocked");
    assert.equal(dreamOutcome.proposedReviewCount, 1, "Sensitive health rewrite must downgrade to proposal");

    // 5. Verify corrected memory & version chain
    const landmarkRows = await gateway.readByPath(scope, "mory://task/mt_moon.status");
    assert.equal(landmarkRows.length, 1);
    assert.match(landmarkRows[0].content, /西侧/);
    assert.equal(landmarkRows[0].verificationStatus, "confirmed");
    assert.equal(landmarkRows[0].state, "active");

    // 6. Verify pinned memory survived untouched
    const pinnedAfter = await gateway.getForGovernance(scope, pinnedName.id);
    assert.equal(pinnedAfter?.state, "active");
    assert.equal(pinnedAfter?.content, "用户名字叫 Gusi");

    // 7. Verify sensitive change landed in pending candidate queue
    const pendingCandidates = gateway.listCandidates("pending");
    assert.ok(pendingCandidates.some((c) => c.value.includes("花生和海鲜")));

    // 8. Verify Top-Layer Profile Snapshot includes Topic Index & Agent tools can drill down
    const turnSnapshot = await gateway.createProfileTurnSnapshot(scope.conversationId, {
      ...scope,
      includeOwner: true,
      includeAgentSelf: true
    });
    assert.ok(
      turnSnapshot.effectiveItems.some((item) => item.promptText.includes("mory://topic/project.molibot")),
      "Top-layer profile snapshot should expose topic page in Memory Index"
    );

    const tools = createMemoryTools({ memory: gateway, scope });
    const listIndexTool = tools.find((t) => t.name === "list_memory_index")!;
    const readMemoryTool = tools.find((t) => t.name === "read_memory")!;

    const indexOut = await listIndexTool.execute("eval-idx", {} as any, undefined as any);
    assert.match(String((indexOut.content[0] as any).text), /mory:\/\/topic\/project\.molibot/);

    const readOut = await readMemoryTool.execute("eval-read", { path: "mory://topic/project.molibot" } as any, undefined as any);
    assert.match(String((readOut.content[0] as any).text), /## 核心组成/);
    assert.match(String((readOut.content[0] as any).text), /verification: confirmed/);
  });
});
