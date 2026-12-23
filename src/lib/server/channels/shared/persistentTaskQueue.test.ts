import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PersistentTaskQueue } from "$lib/server/channels/shared/persistentTaskQueue.js";

function createTempQueueDb(): { dbFile: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "molibot-queue-test-"));
  return {
    dbFile: join(dir, "queue.sqlite"),
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  };
}

function countRows(dbFile: string): number {
  const db = new DatabaseSync(dbFile);
  try {
    const row = db.prepare("SELECT COUNT(*) AS count FROM inbound_tasks").get() as Record<string, unknown>;
    return Number(row.count ?? 0);
  } finally {
    db.close();
  }
}

test("PersistentTaskQueue runs front-inserted task before older pending task", async () => {
  const steps: string[] = [];
  const current = { release: null as (() => void) | null };
  let resolveDone: (() => void) | null = null;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const queue = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-1",
    dbFile: ":memory:",
    process: async (payload) => {
      steps.push(payload.text);
      if (payload.text === "current") {
        await new Promise<void>((resolve) => {
          current.release = resolve;
        });
      }
      if (payload.text === "second") {
        resolveDone?.();
      }
    }
  });

  queue.enqueue("chat-1", { text: "current" }, { preview: "current" });
  queue.enqueue("chat-1", { text: "second" }, { preview: "second" });
  queue.enqueue("chat-1", { text: "first" }, { front: true, preview: "first" });
  await delay(0);
  if (current.release) {
    current.release();
  }
  await done;

  assert.deepEqual(steps, ["current", "first", "second"]);
  await delay(10);
  queue.close();
});

test("PersistentTaskQueue lists and deletes pending tasks by id", async () => {
  const current = { release: null as (() => void) | null };
  const queue = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-2",
    dbFile: ":memory:",
    process: async (payload) => {
      if (payload.text === "current") {
        await new Promise<void>((resolve) => {
          current.release = resolve;
        });
      }
    }
  });

  const firstId = queue.enqueue("chat-1", { text: "current" }, { preview: "current" });
  const pendingId = queue.enqueue("chat-1", { text: "alpha" }, { preview: "alpha" });
  const secondId = queue.enqueue("chat-1", { text: "beta" }, { preview: "beta" });
  await delay(0);

  const listed = queue.list("chat-1");
  assert.deepEqual(listed.map((item) => item.id), [firstId, pendingId, secondId]);
  assert.deepEqual(queue.peek("chat-1", firstId), { status: "running", preview: "current" });
  assert.deepEqual(queue.peek("chat-1", pendingId), { status: "pending", preview: "alpha" });

  const deleted = queue.delete("chat-1", pendingId);
  assert.equal(deleted, "deleted");
  assert.deepEqual(queue.list("chat-1").map((item) => item.id), [firstId, secondId]);
  assert.deepEqual(queue.peek("chat-1", pendingId), { status: "not_found" });
  if (current.release) {
    current.release();
  }
  await delay(10);
  queue.close();
});

test("PersistentTaskQueue removes successful tasks from sqlite automatically", async () => {
  const { dbFile, cleanup } = createTempQueueDb();
  let resolveDone: (() => void) | null = null;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const queue = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-3",
    dbFile,
    process: async (payload) => {
      if (payload.text === "done") {
        resolveDone?.();
      }
    }
  });

  const id = queue.enqueue("chat-1", { text: "done" }, { preview: "done" });
  await done;
  await delay(10);

  assert.equal(queue.size("chat-1"), 0);
  assert.deepEqual(queue.list("chat-1"), []);
  assert.equal(queue.delete("chat-1", id), "not_found");
  queue.close();
  assert.equal(countRows(dbFile), 0);
  cleanup();
});

test("PersistentTaskQueue cancelPending keeps running task and clears only backlog", async () => {
  const { dbFile, cleanup } = createTempQueueDb();
  const current = { release: null as (() => void) | null };
  const queue = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-4",
    dbFile,
    process: async (payload) => {
      if (payload.text === "current") {
        await new Promise<void>((resolve) => {
          current.release = resolve;
        });
      }
    }
  });

  const currentId = queue.enqueue("chat-1", { text: "current" }, { preview: "current" });
  queue.enqueue("chat-1", { text: "alpha" }, { preview: "alpha" });
  queue.enqueue("chat-1", { text: "beta" }, { preview: "beta" });
  await delay(0);

  assert.deepEqual(queue.cancelPending("chat-1"), { cleared: 2, stale: false });
  assert.deepEqual(queue.list("chat-1").map((item) => item.id), [currentId]);
  assert.equal(queue.size("chat-1"), 1);
  assert.equal(countRows(dbFile), 1);

  if (current.release) {
    current.release();
  }
  await delay(10);
  queue.close();
  assert.equal(countRows(dbFile), 0);
  cleanup();
});

test("PersistentTaskQueue cancelPending with expected ids is atomic and fails stale when the set moved", async () => {
  const { dbFile, cleanup } = createTempQueueDb();
  let releaseCurrent: () => void = () => {};
  const queue = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-cancel-ids",
    dbFile,
    process: async (payload) => {
      if (payload.text === "current") {
        await new Promise<void>((resolve) => {
          releaseCurrent = resolve;
        });
      }
    }
  });

  const currentId = queue.enqueue("chat-1", { text: "current" }, { preview: "current" });
  const alphaId = queue.enqueue("chat-1", { text: "alpha" }, { preview: "alpha" });
  const betaId = queue.enqueue("chat-1", { text: "beta" }, { preview: "beta" });
  await delay(0);

  // The confirmed snapshot only named alpha; the live set has grown to alpha+beta.
  assert.deepEqual(queue.cancelPending("chat-1", [alphaId]), { cleared: 0, stale: true });
  assert.deepEqual(queue.list("chat-1").map((item) => item.id), [currentId, alphaId, betaId]);

  assert.deepEqual(queue.cancelPending("chat-1", [alphaId, betaId]), { cleared: 2, stale: false });
  assert.deepEqual(queue.list("chat-1").map((item) => item.id), [currentId]);

  releaseCurrent();
  await delay(10);
  queue.close();
  assert.equal(countRows(dbFile), 0);
  cleanup();
});

test("PersistentTaskQueue removes failed tasks from sqlite automatically", async () => {
  const { dbFile, cleanup } = createTempQueueDb();
  const queue = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-5",
    dbFile,
    process: async () => {
      throw new Error("boom");
    }
  });

  queue.enqueue("chat-1", { text: "fail" }, { preview: "fail" });
  await delay(10);

  assert.equal(queue.size("chat-1"), 0);
  assert.deepEqual(queue.list("chat-1"), []);
  queue.close();
  assert.equal(countRows(dbFile), 0);
  cleanup();
});

test("PersistentTaskQueue quarantines interrupted running work until an explicit retry", async () => {
  const { dbFile, cleanup } = createTempQueueDb();
  const bootstrap = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-recovery",
    dbFile,
    process: async () => {}
  });
  bootstrap.close();

  const db = new DatabaseSync(dbFile);
  const now = new Date().toISOString();
  const inserted = db.prepare(`
    INSERT INTO inbound_tasks (
      channel, instance_id, scope_id, status, queue_order, preview_text,
      payload_json, error_text, created_at, updated_at, started_at,
      finished_at, lease_id, checkpoint_json, recovery_reason
    ) VALUES (?, ?, ?, 'running', 1, ?, ?, NULL, ?, ?, ?, NULL, ?, ?, NULL)
  `).run(
    "test",
    "bot-recovery",
    "chat-1",
    "interrupted task",
    JSON.stringify({ text: "resume me", runId: "interrupted-turn" }),
    now,
    now,
    now,
    "old-lease",
    JSON.stringify({ phase: "agent_running", toolCalls: 3 })
  );
  const id = Number(inserted.lastInsertRowid);
  db.close();

  let processCalls = 0;
  let processedRunId = "";
  let resolveDone: (() => void) | null = null;
  const done = new Promise<void>((resolve) => { resolveDone = resolve; });
  const restarted = new PersistentTaskQueue<{ text: string; runId: string }>({
    channel: "test",
    instanceId: "bot-recovery",
    dbFile,
    process: async (payload, record) => {
      processedRunId = payload.runId;
      processCalls += 1;
      record.checkpoint({ phase: "explicit_retry_running" });
      resolveDone?.();
    }
  });

  assert.deepEqual(restarted.peek("chat-1", id), {
    status: "recovery_required",
    preview: "interrupted task"
  });
  assert.equal(restarted.list("chat-1")[0]?.recoveryReason, "interrupted_while_running");
  await restarted.resumeAll();
  assert.equal(processCalls, 0, "startup recovery must not blindly replay side effects");

  assert.equal(restarted.retryRecovery("chat-1", id, (payload) => { payload.runId = "explicit-retry-turn"; }), "retried");
  await done;
  await delay(10);
  assert.equal(processCalls, 1);
  assert.equal(processedRunId, "explicit-retry-turn");
  assert.equal(countRows(dbFile), 0);

  restarted.close();
  cleanup();
});

test("PersistentTaskQueue notifies onTasksRemoved for single delete and cancelPending", async () => {
  const removed: Array<{ scopeId: string; ids: number[]; reason: string }> = [];
  let releaseCurrent: () => void = () => {};
  const queue = new PersistentTaskQueue<{ text: string }>({
    channel: "test",
    instanceId: "bot-removed-hook",
    dbFile: ":memory:",
    onTasksRemoved: (scopeId, ids, reason) => {
      removed.push({ scopeId, ids, reason });
    },
    process: async (payload) => {
      if (payload.text === "current") {
        await new Promise<void>((resolve) => {
          releaseCurrent = resolve;
        });
      }
    }
  });

  queue.enqueue("chat-1", { text: "current" }, { preview: "current" });
  const a = queue.enqueue("chat-1", { text: "a" }, { preview: "a" });
  const b = queue.enqueue("chat-1", { text: "b" }, { preview: "b" });
  const c = queue.enqueue("chat-1", { text: "c" }, { preview: "c" });
  await delay(0);

  assert.equal(queue.delete("chat-1", a), "deleted");
  assert.deepEqual(queue.cancelPending("chat-1"), { cleared: 2, stale: false });

  assert.deepEqual(removed, [
    { scopeId: "chat-1", ids: [a], reason: "deleted" },
    { scopeId: "chat-1", ids: [b, c], reason: "cleared" }
  ]);

  releaseCurrent();
  await delay(10);
  queue.close();
});
