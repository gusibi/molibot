import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DurableExecutionCoordinator } from "./coordinator.js";
import { DurableExecutionNotFoundError } from "./store.js";
import { DurableExecutionStore } from "./store.js";

function createDatabase(): { root: string; file: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "molibot-durable-coordinator-"));
  return {
    root,
    file: join(root, "durable-execution.sqlite"),
    cleanup: () => rmSync(root, { recursive: true, force: true })
  };
}

function createInput() {
  return {
    ownerId: "owner-1",
    botId: "bot-1",
    sourceChannel: "web",
    sourceChatId: "web:owner-1:bot-1",
    sourceUiSessionId: "ui-session-1",
    goal: "Prepare the weekly report",
    steps: [{ title: "Collect source data", sideEffectClass: "pure" as const }],
    acceptanceCriteria: [{ description: "The report is complete", checkerType: "deterministic" as const }],
    activationPath: "deterministic" as const
  };
}

test("coordinator projects list and inspect without crossing owner boundaries", () => {
  const database = createDatabase();
  const store = new DurableExecutionStore(database.file);
  try {
    const coordinator = new DurableExecutionCoordinator(store, "process-a");
    const created = coordinator.create(createInput());
    assert.equal(created.projection.progress.total, 1);
    assert.equal(created.projection.nextStep?.title, "Collect source data");
    assert.deepEqual(coordinator.list({ ownerId: "owner-1" }).map((item) => item.execution.id), [created.execution.id]);
    assert.deepEqual(coordinator.list({ ownerId: "other-owner" }), []);
    assert.throws(
      () => coordinator.inspect("other-owner", created.execution.id),
      (error: unknown) => error instanceof DurableExecutionNotFoundError
    );
  } finally {
    store.close();
    database.cleanup();
  }
});

test("coordinator control actions use the stored version and replay one action id", () => {
  const database = createDatabase();
  const store = new DurableExecutionStore(database.file);
  try {
    const coordinator = new DurableExecutionCoordinator(store, "process-a");
    const created = coordinator.create(createInput());
    const paused = coordinator.pause({
      ownerId: "owner-1",
      executionId: created.execution.id,
      expectedVersion: created.execution.version,
      actionId: "pause-1",
      reason: "Owner is reviewing the source data."
    });
    const replayed = coordinator.pause({
      ownerId: "owner-1",
      executionId: created.execution.id,
      expectedVersion: created.execution.version,
      actionId: "pause-1",
      reason: "This replay must not overwrite the first reason."
    });
    assert.equal(paused.execution.status, "paused");
    assert.equal(replayed.execution.version, paused.execution.version);
    assert.equal(replayed.execution.waitingReason, "Owner is reviewing the source data.");

    const resumed = coordinator.resume({
      ownerId: "owner-1",
      executionId: created.execution.id,
      expectedVersion: paused.execution.version,
      actionId: "resume-1"
    });
    assert.equal(resumed.execution.status, "queued");
  } finally {
    store.close();
    database.cleanup();
  }
});

test("queued projection exposes creation-order position", () => {
  const database = createDatabase();
  const store = new DurableExecutionStore(database.file);
  try {
    const coordinator = new DurableExecutionCoordinator(store, "process-a");
    const first = coordinator.create(createInput());
    const second = coordinator.create({ ...createInput(), goal: "Prepare the monthly report" });
    const firstQueued = coordinator.activate({ ownerId: "owner-1", executionId: first.execution.id, expectedVersion: first.execution.version });
    const secondQueued = coordinator.activate({ ownerId: "owner-1", executionId: second.execution.id, expectedVersion: second.execution.version });
    assert.equal(firstQueued.projection.queuePosition, 1);
    assert.equal(secondQueued.projection.queuePosition, 2);
    assert.deepEqual(
      store.pendingWakeups(second.execution.id).map((wakeup) => [wakeup.expectedVersion, wakeup.reason, wakeup.status]),
      [[secondQueued.execution.version, "resume", "pending"]]
    );
  } finally {
    store.close();
    database.cleanup();
  }
});

test("activation enqueues exactly one versioned wakeup and repeated activation is idempotent", () => {
  const database = createDatabase();
  const store = new DurableExecutionStore(database.file);
  try {
    const coordinator = new DurableExecutionCoordinator(store, "process-a");
    const created = coordinator.create(createInput());
    const activated = coordinator.activate({
      ownerId: "owner-1",
      executionId: created.execution.id,
      expectedVersion: created.execution.version
    });
    assert.equal(activated.execution.status, "queued");
    const wakeups = store.pendingWakeups(created.execution.id);
    assert.deepEqual(wakeups.map((wakeup) => [wakeup.expectedVersion, wakeup.reason]), [[activated.execution.version, "resume"]]);
    // Startup repair is idempotent: the transaction already wrote the trigger,
    // so a second pass finds nothing to enqueue.
    assert.equal(store.enqueueDueWakeups("owner-1"), 0);
    assert.equal(store.pendingWakeups(created.execution.id).length, 1);
  } finally {
    store.close();
    database.cleanup();
  }
});

test("lazy promotion absorbs the ordinary-run prefix and queues only the next step", () => {
  const database = createDatabase();
  const store = new DurableExecutionStore(database.file);
  try {
    const coordinator = new DurableExecutionCoordinator(store, "process-a");
    const promoted = coordinator.promote({
      ownerId: "owner-1",
      botId: "bot-1",
      sourceChannel: "web",
      sourceChatId: "web:owner-1:bot-1",
      sourceUiSessionId: "ui-session-1",
      goal: "Prepare and deliver the report",
      acceptanceCriteria: [{ description: "The report is delivered", checkerType: "subjective" }],
      prefix: [{
        runId: "ordinary-run-1",
        toolId: "write",
        toolCallId: "call-write-1",
        inputSummary: "{path:report.md}",
        effect: {
          toolId: "write",
          toolCallId: "call-write-1",
          sideEffectClass: "idempotent",
          idempotencyKey: "write-report",
          targetSummary: "report.md",
          contentSummary: "report contents"
        },
        result: { ok: true, content: "wrote report.md" },
        isError: false,
        occurredAt: new Date().toISOString()
      }],
      currentEffect: {
        toolId: "bash",
        sideEffectClass: "non_idempotent",
        idempotencyKey: "send-report",
        targetSummary: "report delivery",
        contentSummary: "send the report"
      },
      reason: "model_requires_multiple_steps"
    });

    const detail = store.getDetail(promoted.execution.id)!;
    assert.equal(detail.execution.status, "queued");
    assert.equal(detail.execution.activationPath, "lazy_promotion");
    assert.deepEqual(detail.steps.map((step) => step.status), ["completed", "pending"]);
    assert.deepEqual(detail.sideEffects.map((effect) => effect.phase), ["intent", "receipt"]);
    assert.equal(detail.evidenceRefs.length, 1);
    assert.equal(promoted.projection.progress.completed, 1);
    assert.equal(promoted.projection.nextStep?.title, "Continue with: bash");
    assert.deepEqual(
      store.pendingWakeups(promoted.execution.id).map((wakeup) => [wakeup.expectedVersion, wakeup.reason]),
      [[promoted.execution.version, "resume"]]
    );
  } finally {
    store.close();
    database.cleanup();
  }
});

test("pause and cancel succeed even when a running execution advances version after the UI snapshot", () => {
  const database = createDatabase();
  const store = new DurableExecutionStore(database.file);
  const coordinator = new DurableExecutionCoordinator(store, "owner-process");
  try {
    const created = coordinator.create({
      ownerId: "owner-1",
      botId: "default",
      sourceChannel: "web",
      sourceChatId: "web:default:u1",
      goal: "Multi-step plan",
      steps: [{ title: "Step 1" }, { title: "Step 2" }],
      acceptanceCriteria: [{ description: "Done", required: true, checkerType: "subjective" }],
      activationPath: "forced"
    });
    const queued = coordinator.activate({
      ownerId: "owner-1",
      executionId: created.execution.id,
      expectedVersion: created.execution.version
    });
    const claimed = store.claimAttempt({
      executionId: queued.execution.id,
      expectedVersion: queued.execution.version,
      processOwnerId: "worker-1",
      runId: "run-1",
      contextSessionId: "ctx-1",
      leaseDurationMs: 60_000
    });
    const staleVersion = claimed.execution.version;
    const step1 = store.getDetail(queued.execution.id)!.steps[0];
    store.markStepRunning(queued.execution.id, step1.id, staleVersion, "worker-1");
    store.completeStep({
      executionId: queued.execution.id,
      stepId: step1.id,
      expectedVersion: store.getById(queued.execution.id)!.version,
      processOwnerId: "worker-1",
      outputSummary: "step 1 done"
    });
    assert.ok(store.getById(queued.execution.id)!.version > staleVersion);

    const paused = coordinator.pause({
      ownerId: "owner-1",
      executionId: queued.execution.id,
      expectedVersion: staleVersion,
      actionId: "pause-stale-version"
    });
    assert.equal(paused.execution.status, "running");
    assert.equal(store.getControlRequest(queued.execution.id), "pause");

    const cancelled = coordinator.cancel({
      ownerId: "owner-1",
      executionId: queued.execution.id,
      expectedVersion: staleVersion,
      actionId: "cancel-stale-version"
    });
    assert.equal(cancelled.execution.status, "running");
    assert.equal(store.getControlRequest(queued.execution.id), "cancel");
  } finally {
    store.close();
    database.cleanup();
  }
});
