import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { BackgroundJobService } from "./service.js";
import { BackgroundJobStore } from "./store.js";
import type { BackgroundJobRecord, BackgroundJobStatus } from "./types.js";

function record(
  root: string,
  logDir: string,
  id: string,
  status: BackgroundJobStatus,
  createdAt: string,
  overrides: Partial<BackgroundJobRecord> = {}
): BackgroundJobRecord {
  return {
    id,
    status,
    command: `echo ${id}`,
    cwd: root,
    executionTarget: "host",
    sandboxApplied: false,
    pid: null,
    processStart: null,
    logPath: join(logDir, `${id}.log`),
    exitPath: join(logDir, `${id}.exit`),
    exitCode: status === "completed" ? 0 : status === "failed" ? 1 : null,
    signal: null,
    startedAt: createdAt,
    finishedAt: status === "running" || status === "starting" ? null : createdAt,
    error: null,
    sessionId: "session-1",
    runId: "run-1",
    toolCallId: null,
    invocationKey: null,
    channel: "web",
    storeBotId: "web-bot",
    runnerChatId: "chat-1",
    messageChatId: "chat-1",
    modelKeyOverride: null,
    workspaceId: "personal",
    workspaceDir: root,
    projectId: null,
    agentId: null,
    deliveryTarget: { channel: "web", instanceId: "web-bot", workspaceDir: root, chatId: "chat-1" },
    continuationStatus: "none",
    continuationError: null,
    continuationAttempts: 0,
    continuationAnswer: null,
    deliveryKey: `delivery-${id}`,
    notifiedAt: null,
    createdAt,
    updatedAt: createdAt,
    ...overrides
  };
}

function withService(
  t: { after(fn: () => void): void },
  run: (ctx: { root: string; logDir: string; dbFile: string; service: BackgroundJobService }) => void
): void {
  const root = mkdtempSync(join(tmpdir(), "molibot-bg-admin-"));
  const logDir = join(root, "background-jobs");
  const dbFile = join(root, "background-jobs.sqlite");
  mkdirSync(logDir, { recursive: true });
  const service = new BackgroundJobService({
    dbFile,
    logDir,
    getSettings: () => defaultRuntimeSettings,
    continuationPollMs: 5000,
    watchPollMs: 5000
  });
  t.after(() => {
    service.dispose();
    rmSync(root, { recursive: true, force: true });
  });
  run({ root, logDir, dbFile, service });
}

function insert(dbFile: string, records: BackgroundJobRecord[]): void {
  const store = new BackgroundJobStore(dbFile);
  try {
    for (const item of records) assert.equal(store.insertJob(item), true);
  } finally {
    store.close();
  }
}

test("listAllJobs returns active jobs first then finished jobs newest first", (t) => {
  withService(t, ({ root, logDir, dbFile, service }) => {
    insert(dbFile, [
      record(root, logDir, "done-old", "completed", "2026-01-01T00:00:01.000Z"),
      record(root, logDir, "running-old", "running", "2026-01-01T00:00:00.000Z"),
      record(root, logDir, "done-new", "failed", "2026-01-01T00:00:03.000Z"),
      record(root, logDir, "starting-new", "starting", "2026-01-01T00:00:02.000Z")
    ]);
    const ids = service.listAllJobs().map((job) => job.id);
    assert.deepEqual(ids, ["starting-new", "running-old", "done-new", "done-old"]);
    assert.equal(service.listAllJobs(2).length, 2);
    insert(dbFile, [
      record(root, logDir, "other-session-job", "running", "2026-01-01T00:00:05.000Z", {
        sessionId: "session-2"
      })
    ]);
    assert.deepEqual(
      service.listJobsForSessions(["session-1"], 10).map((job) => job.id),
      ["done-new", "starting-new", "done-old", "running-old"]
    );
    assert.equal(service.listJobsForSessions([]).length, 0);
    assert.deepEqual(
      service.listJobsForSessions(["session-2"], 1).map((job) => job.id),
      ["other-session-job"]
    );
  });
});

test("readJobLog returns the bounded tail without splitting a UTF-8 character", (t) => {
  withService(t, ({ root, logDir, dbFile, service }) => {
    insert(dbFile, [
      record(root, logDir, "log-1", "running", "2026-01-01T00:00:00.000Z", {
        logPath: join(logDir, "log-1.log")
      })
    ]);
    const content = `start-${"日志".repeat(40)}-end`;
    writeFileSync(join(logDir, "log-1.log"), content, "utf8");
    const result = service.readJobLog("log-1", 25);
    assert.ok(result);
    assert.equal(result.truncated, true);
    assert.equal(result.sizeBytes, Buffer.byteLength(content));
    assert.equal(result.content.endsWith("-end"), true);
    assert.equal(result.content.startsWith("�"), false);
    assert.match(result.content, /日志/);
    assert.equal(content.endsWith(result.content), true);
  });
});

test("readJobLog confines reads to the managed log directory and handles missing files", (t) => {
  withService(t, ({ root, logDir, dbFile, service }) => {
    const outsideFile = join(root, "secret.log");
    writeFileSync(outsideFile, "do not expose", "utf8");
    insert(dbFile, [
      record(root, logDir, "outside", "completed", "2026-01-01T00:00:00.000Z", { logPath: outsideFile }),
      record(root, logDir, "missing", "completed", "2026-01-01T00:00:01.000Z"),
      record(root, logDir, "dir-target", "completed", "2026-01-01T00:00:02.000Z", { logPath: logDir })
    ]);
    assert.deepEqual(service.readJobLog("outside"), { content: "", truncated: false, sizeBytes: 0 });
    assert.deepEqual(service.readJobLog("missing"), { content: "", truncated: false, sizeBytes: 0 });
    assert.deepEqual(service.readJobLog("dir-target"), { content: "", truncated: false, sizeBytes: 0 });
    assert.equal(service.readJobLog("does-not-exist"), undefined);
  });
});
