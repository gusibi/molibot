import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BackgroundJobService, BackgroundJobSandboxUnavailableError, readBackgroundProcessIdentity } from "./service.js";
import { BackgroundJobStore } from "./store.js";
import type { BackgroundJobDeliveryTarget, BackgroundJobRecord, BackgroundJobStartInput } from "./types.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { getBashToolDefinition } from "$lib/server/agent/tools/bash.js";
import type { ToolExecutionContext } from "$lib/server/agent/tools/toolTypes.js";
import { createBackgroundJobContinuation } from "./continuation.js";
import { getActiveBackgroundJobSessionIds, setActiveBackgroundJobService } from "./index.js";

interface Fixture {
  root: string;
  logDir: string;
  dbFile: string;
  create(overrides?: Partial<ConstructorParameters<typeof BackgroundJobService>[0]>): BackgroundJobService;
  insert(record: BackgroundJobRecord): void;
  read(id: string): BackgroundJobRecord | undefined;
  spawnDetached(command: string): { pid: number; kill(): void };
}

function waitFor<T>(fn: () => T | undefined | false, timeoutMs = 6000): Promise<T> {
  const startedAt = Date.now();
  return new Promise<T>((resolve, reject) => {
    const tick = () => {
      try {
        const value = fn();
        if (value) {
          resolve(value);
          return;
        }
      } catch (error) {
        reject(error);
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`waitFor timed out after ${timeoutMs}ms`));
        return;
      }
      setTimeout(tick, 20);
    };
    tick();
  });
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function makeFixture(t: { after(fn: () => void): void }): Fixture {
  const root = mkdtempSync(join(tmpdir(), "molibot-background-jobs-"));
  const logDir = join(root, "background-jobs");
  const dbFile = join(root, "background-jobs.sqlite");
  const services: BackgroundJobService[] = [];
  const spawnedPids: number[] = [];
  t.after(() => {
    for (const service of services.reverse()) {
      try { service.dispose(); } catch { /* already disposed */ }
    }
    setActiveBackgroundJobService(undefined);
    for (const pid of spawnedPids) {
      try { process.kill(-pid, "SIGKILL"); } catch { /* group gone */ }
      try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
    }
    rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    logDir,
    dbFile,
    create(overrides = {}) {
      const service = new BackgroundJobService({
        dbFile,
        logDir,
        getSettings: () => defaultRuntimeSettings,
        continuationPollMs: 20,
        watchPollMs: 20,
        maxContinuationAttempts: 3,
        ...overrides
      });
      services.push(service);
      return service;
    },
    insert(record) {
      const store = new BackgroundJobStore(dbFile);
      try {
        assert.equal(store.insertJob(record), true);
      } finally {
        store.close();
      }
    },
    read(id) {
      const store = new BackgroundJobStore(dbFile);
      try {
        return store.getById(id);
      } finally {
        store.close();
      }
    },
    spawnDetached(command) {
      const child = spawn("sh", ["-c", command], { detached: true, stdio: "ignore" });
      child.unref();
      const pid = child.pid!;
      spawnedPids.push(pid);
      return {
        pid,
        kill() {
          try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
          try { child.kill("SIGKILL"); } catch { /* gone */ }
        }
      };
    }
  };
}

function deliveryTarget(root: string, overrides: Partial<BackgroundJobDeliveryTarget> = {}): BackgroundJobDeliveryTarget {
  return {
    channel: "web",
    instanceId: "web-bot",
    workspaceDir: root,
    chatId: "chat-1",
    ...overrides
  };
}

function startInput(root: string, overrides: Partial<BackgroundJobStartInput> = {}): BackgroundJobStartInput {
  return {
    command: "true",
    cwd: root,
    workspaceDir: root,
    workspaceId: "personal",
    executionTarget: "host",
    sessionId: "session-1",
    runId: "run-1",
    toolCallId: "call-1",
    invocationKey: "run-1:call-1",
    channel: "web",
    storeBotId: "web-bot",
    runnerChatId: "chat-1",
    messageChatId: "chat-1",
    deliveryTarget: deliveryTarget(root),
    ...overrides
  };
}

function makeRecord(root: string, logDir: string, overrides: Partial<BackgroundJobRecord> = {}): BackgroundJobRecord {
  const id = overrides.id ?? "bg-fixture";
  const now = new Date().toISOString();
  const exitPath = overrides.exitPath ?? join(logDir, `${id}.exit`);
  return {
    id,
    status: "running",
    command: "true",
    cwd: root,
    executionTarget: "host",
    sandboxApplied: false,
    pid: null,
    processStart: null,
    logPath: join(logDir, `${id}.log`),
    exitPath,
    exitCode: null,
    signal: null,
    startedAt: now,
    finishedAt: null,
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
    deliveryTarget: deliveryTarget(root),
    continuationStatus: "none",
    continuationError: null,
    continuationAttempts: 0,
    continuationAnswer: null,
    deliveryKey: `background-job:${id}`,
    notifiedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

function resultText(result: { content?: unknown }): string {
  const content = result.content as Array<{ text?: string }> | undefined;
  return content?.[0]?.text ?? "";
}

function bashContext(root: string, overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
  return {
    runId: "run-1",
    sessionId: "session-1",
    workspaceId: "personal",
    actorId: "owner",
    cwd: root,
    fs: { readText: async () => "", writeText: async () => {} },
    shell: { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) },
    network: { fetch: async () => ({}) },
    emit: () => {},
    ...overrides
  };
}

test("background host job completes, logs output, and continues the session once", async (t) => {
  const fx = makeFixture(t);
  const continued: string[] = [];
  const deliveredNotices: Array<{ id: string; answer: string }> = [];
  const service = fx.create({
    continueJob: async (job, helpers) => {
      continued.push(job.id);
      helpers.setAnswer("install finished");
      return { status: "delivered", answer: "install finished" };
    },
    onContinuationDelivered: (job, answer) => deliveredNotices.push({ id: job.id, answer })
  });
  service.start({ installExitHook: false });
  const started = await service.startJob(startInput(fx.root, {
    command: "printf 'hello-background'; sleep 0.15"
  }));
  const id = started.job.id;
  assert.match(id, /^bg-/);
  assert.equal(started.job.executionTarget, "host");
  assert.equal(started.job.logPath, join(fx.logDir, `${id}.log`));
  assert.equal(service.getJob(id, "other-session"), undefined);
  assert.equal(service.listJobs("other-session").length, 0);
  assert.equal(service.activeSessionIds().includes("session-1"), true);
  setActiveBackgroundJobService(service);
  assert.equal(getActiveBackgroundJobSessionIds().includes("session-1"), true);

  const completed = await waitFor(() => {
    const job = service.getJob(id, "session-1");
    return job?.status === "completed" ? job : undefined;
  });
  assert.equal(completed.exitCode, 0);
  assert.equal(completed.sandboxApplied, false);
  assert.equal(completed.error, null);
  await waitFor(() => service.getJob(id, "session-1")?.continuationStatus === "delivered");
  const stored = fx.read(id)!;
  assert.equal(stored.continuationStatus, "delivered");
  assert.equal(stored.continuationAnswer, "install finished");
  assert.ok(stored.notifiedAt);
  assert.deepEqual(continued, [id]);
  assert.deepEqual(deliveredNotices, [{ id, answer: "install finished" }]);
  assert.match(readFileSync(stored.logPath, "utf8"), /hello-background/);
  assert.equal(service.activeSessionIds().includes("session-1"), false);
  assert.equal(getActiveBackgroundJobSessionIds().includes("session-1"), false);
});

test("non-zero background exit is a terminal failed job with its exit code", async (t) => {
  const fx = makeFixture(t);
  const observations: Array<{ status: string; exitCode: number | null; error: string | null }> = [];
  const service = fx.create({
    continueJob: async (job) => {
      observations.push({ status: job.status, exitCode: job.exitCode, error: job.error });
      return { status: "delivered" };
    }
  });
  service.start({ installExitHook: false });
  const { job } = await service.startJob(startInput(fx.root, {
    command: "printf 'boom' >&2; exit 7"
  }));
  const failed = await waitFor(() => {
    const current = service.getJob(job.id, "session-1");
    return current?.status === "failed" ? current : undefined;
  });
  assert.equal(failed.exitCode, 7);
  assert.match(failed.error ?? "", /code 7/);
  await waitFor(() => service.getJob(job.id, "session-1")?.continuationStatus === "delivered");
  assert.deepEqual(observations, [{ status: "failed", exitCode: 7, error: "Background job exited with code 7." }]);
});

test("concurrent and retried background starts deduplicate by invocation key", async (t) => {
  const fx = makeFixture(t);
  const marker = join(fx.root, "invoked.txt");
  const service = fx.create({ continueJob: async () => ({ status: "delivered" }) });
  service.start({ installExitHook: false });
  const input = startInput(fx.root, {
    command: `printf x >> ${marker}; sleep 0.2`
  });
  const [first, second] = await Promise.all([
    service.startJob({ ...input }),
    service.startJob({ ...input })
  ]);
  assert.equal(first.job.id, second.job.id);
  await waitFor(() => service.getJob(first.job.id, "session-1")?.status === "completed");
  const retried = await service.startJob({ ...input });
  assert.equal(retried.job.id, first.job.id);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(readFileSync(marker, "utf8"), "x");
});

test("killJob stops the process group, scopes by session, and does not notify", async (t) => {
  const fx = makeFixture(t);
  const marker = join(fx.root, "after-kill.txt");
  const service = fx.create({ continueJob: async () => ({ status: "delivered" }) });
  service.start({ installExitHook: false });
  const { job } = await service.startJob(startInput(fx.root, {
    command: `sleep 5; printf done > ${marker}`
  }));
  const pid = await waitFor(() => {
    const current = service.getJob(job.id, "session-1");
    return current?.status === "running" && current.pid ? current.pid : undefined;
  });
  assert.equal((await service.killJob(job.id, "other-session")).outcome, "not_found");
  const killed = await service.killJob(job.id, "session-1");
  assert.equal(killed.outcome, "killed");
  if (killed.outcome === "killed") assert.equal(killed.job.status, "killed");
  await waitFor(() => !pidAlive(pid));
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(existsSync(marker), false);
  assert.equal(fx.read(job.id)?.continuationStatus, "none");
  assert.equal((await service.killJob(job.id, "session-1")).outcome, "already_finished");
});

test("removeJobsForSession kills active jobs and deletes rows and files", async (t) => {
  const fx = makeFixture(t);
  const service = fx.create({ continueJob: async () => ({ status: "delivered" }) });
  service.start({ installExitHook: false });
  const { job } = await service.startJob(startInput(fx.root, {
    sessionId: "session-remove",
    command: "sleep 5"
  }));
  const pid = await waitFor(() => {
    const current = service.getJob(job.id, "session-remove");
    return current?.pid ?? undefined;
  });
  const record = fx.read(job.id)!;
  service.removeJobsForSession("session-remove");
  await waitFor(() => !pidAlive(pid));
  assert.equal(service.getJob(job.id, "session-remove"), undefined);
  assert.deepEqual(service.listJobs("session-remove"), []);
  assert.equal(service.activeSessionIds().includes("session-remove"), false);
  assert.equal(existsSync(record.logPath), false);
  assert.equal(existsSync(record.exitPath), false);
});

test("continuation busy waits without burning attempts, and a prepared answer survives delivery retries", async (t) => {
  const fx = makeFixture(t);
  let calls = 0;
  const service = fx.create({
    continueJob: async () => {
      calls += 1;
      if (calls === 1) return { status: "waiting", reason: "session_busy" };
      return { status: "delivered", answer: "ready update" };
    }
  });
  service.start({ installExitHook: false });
  const { job } = await service.startJob(startInput(fx.root, { command: "true" }));
  await waitFor(() => service.getJob(job.id, "session-1")?.continuationStatus === "delivered");
  assert.ok(calls >= 2);
  const stored = fx.read(job.id)!;
  assert.equal(stored.continuationAttempts, 0);
  assert.equal(stored.continuationError, null);
  assert.equal(stored.continuationAnswer, "ready update");
  assert.ok(stored.notifiedAt);
  service.dispose();

  const seenAnswers: string[] = [];
  let retryCalls = 0;
  const retryService = fx.create({
    continueJob: async (current, helpers) => {
      retryCalls += 1;
      seenAnswers.push(current.continuationAnswer ?? "");
      if (retryCalls === 1) {
        helpers.setAnswer("saved before delivery");
        throw new Error("notice delivery failed");
      }
      return { status: "delivered", answer: current.continuationAnswer ?? "" };
    }
  });
  retryService.start({ installExitHook: false });
  const retried = await retryService.startJob(startInput(fx.root, {
    sessionId: "session-retry",
    invocationKey: "run-1:call-retry",
    command: "true"
  }));
  await waitFor(() => retryService.getJob(retried.job.id, "session-retry")?.continuationStatus === "delivered");
  assert.deepEqual(seenAnswers, ["", "saved before delivery"]);
  const retryStored = fx.read(retried.job.id)!;
  assert.equal(retryStored.continuationAttempts, 1);
  assert.equal(retryStored.continuationAnswer, "saved before delivery");
  assert.equal(retryStored.continuationError, null);
});

test("continuation attempts stop at the configured maximum and record failure", async (t) => {
  const fx = makeFixture(t);
  let calls = 0;
  const service = fx.create({
    maxContinuationAttempts: 2,
    continueJob: async () => {
      calls += 1;
      throw new Error("channel down");
    }
  });
  service.start({ installExitHook: false });
  const { job } = await service.startJob(startInput(fx.root, { command: "true" }));
  await waitFor(() => service.getJob(job.id, "session-1")?.continuationStatus === "failed");
  assert.equal(calls, 2);
  const stored = fx.read(job.id)!;
  assert.equal(stored.continuationAttempts, 2);
  assert.match(stored.continuationError ?? "", /channel down/);
  assert.equal(stored.notifiedAt, null);
});

test("restart finalizes interrupted starting rows and adopts still-running host jobs", async (t) => {
  const fx = makeFixture(t);
  fx.insert(makeRecord(fx.root, fx.logDir, {
    id: "bg-interrupted",
    status: "starting",
    sessionId: "session-interrupted"
  }));
  const continued: string[] = [];
  const dispatcher = fx.create({
    continueJob: async (job) => {
      continued.push(job.id);
      return { status: "delivered" };
    }
  });
  dispatcher.start({ installExitHook: false });
  await waitFor(() => dispatcher.getJob("bg-interrupted", "session-interrupted")?.status === "failed");
  await waitFor(() => dispatcher.getJob("bg-interrupted", "session-interrupted")?.continuationStatus === "delivered");
  assert.match(dispatcher.getJob("bg-interrupted", "session-interrupted")?.error ?? "", /before its process started/);

  const marker = join(fx.root, "adopted.txt");
  const first = fx.create({ continueJob: async () => ({ status: "waiting", reason: "not-yet" }) });
  first.start({ installExitHook: false });
  const { job } = await first.startJob(startInput(fx.root, {
    sessionId: "session-adopt",
    invocationKey: "run-1:call-adopt",
    command: `sleep 0.8; printf adopted > ${marker}`
  }));
  const pid = job.pid!;
  first.dispose();
  assert.equal(pidAlive(pid), true, "host jobs survive a service stop");
  const secondContinuations: string[] = [];
  const second = fx.create({
    continueJob: async (current) => {
      secondContinuations.push(current.id);
      return { status: "delivered" };
    }
  });
  second.start({ installExitHook: false });
  assert.equal(second.getJob(job.id, "session-adopt")?.status, "running");
  await waitFor(() => second.getJob(job.id, "session-adopt")?.status === "completed");
  assert.equal(readFileSync(marker, "utf8"), "adopted");
  await waitFor(() => second.getJob(job.id, "session-adopt")?.continuationStatus === "delivered");
  assert.deepEqual(secondContinuations, [job.id]);
});

test("restart leaves a reused pid untouched and kills sandbox jobs that cannot outlive the service", async (t) => {
  const fx = makeFixture(t);
  const mismatch = fx.spawnDetached("sleep 5");
  await waitFor(() => pidAlive(mismatch.pid));
  fx.insert(makeRecord(fx.root, fx.logDir, {
    id: "bg-mismatch",
    sessionId: "session-mismatch",
    pid: mismatch.pid,
    processStart: "a-different-process-identity",
    executionTarget: "host"
  }));
  const sandbox = fx.spawnDetached("sleep 5");
  await waitFor(() => pidAlive(sandbox.pid));
  const sandboxIdentity = readBackgroundProcessIdentity(sandbox.pid);
  assert.ok(sandboxIdentity);
  fx.insert(makeRecord(fx.root, fx.logDir, {
    id: "bg-sandbox-restart",
    sessionId: "session-sandbox",
    pid: sandbox.pid,
    processStart: sandboxIdentity,
    executionTarget: "sandbox"
  }));
  const retained: string[] = [];
  const service = fx.create({
    continueJob: async (job) => {
      retained.push(job.id);
      return { status: "delivered" };
    }
  });
  service.start({ installExitHook: false });
  await waitFor(() => service.getJob("bg-mismatch", "session-mismatch")?.status === "unknown");
  assert.equal(pidAlive(mismatch.pid), true, "unverified process is never killed");
  const sandboxJob = await waitFor(() => {
    const current = service.getJob("bg-sandbox-restart", "session-sandbox");
    return current?.status === "failed" ? current : undefined;
  });
  assert.match(sandboxJob.error ?? "", /cannot outlive/);
  await waitFor(() => !pidAlive(sandbox.pid));
  await waitFor(() => retained.includes("bg-mismatch") && retained.includes("bg-sandbox-restart"));
  mismatch.kill();
  sandbox.kill();
});

test("disposing the service kills active sandbox jobs synchronously and marks them failed", async (t) => {
  const fx = makeFixture(t);
  const child = fx.spawnDetached("sleep 5");
  await waitFor(() => pidAlive(child.pid));
  const identity = readBackgroundProcessIdentity(child.pid);
  assert.ok(identity);
  const record = makeRecord(fx.root, fx.logDir, {
    id: "bg-dispose-sandbox",
    sessionId: "session-dispose",
    pid: child.pid,
    processStart: identity,
    executionTarget: "sandbox"
  });
  const service = fx.create();
  service.start({ installExitHook: false });
  fx.insert(record);
  service.dispose({ killSandboxJobs: true });
  await waitFor(() => !pidAlive(child.pid));
  const stored = fx.read(record.id)!;
  assert.equal(stored.status, "failed");
  assert.equal(stored.signal, "SIGKILL");
  assert.equal(stored.continuationStatus, "pending");
  assert.match(stored.error ?? "", /service stopped/);
  child.kill();
});

test("bash background tool starts, inspects, lists, kills, and rejects invalid combinations", async (t) => {
  const fx = makeFixture(t);
  const service = fx.create({ continueJob: async () => ({ status: "delivered" }) });
  service.start({ installExitHook: false });
  let startSeq = 0;
  const backgroundJobs = {
    start: async (input: { command: string; cwd: string; executionTarget: "host" | "sandbox"; env?: NodeJS.ProcessEnv; toolCallId?: string }) => {
      startSeq += 1;
      return service.startJob(startInput(fx.root, {
        command: input.command,
        cwd: input.cwd,
        executionTarget: input.executionTarget,
        env: input.env,
        toolCallId: input.toolCallId ?? `call-${startSeq}`,
        invocationKey: `run-bg:${startSeq}`
      }));
    },
    get: (jobId: string) => service.getJob(jobId, "session-1"),
    list: () => service.listJobs("session-1"),
    kill: (jobId: string) => service.killJob(jobId, "session-1")
  };
  const def = getBashToolDefinition({ cwd: fx.root, executionTarget: "host" });
  const ctx = bashContext(fx.root, { backgroundJobs });
  assert.ok(def.prepare);
  const prepared = await def.prepare({ label: "bash", background: true, command: "printf bg-tool" }, ctx);
  assert.ok(prepared);
  assert.ok("execute" in prepared);
  assert.equal(service.listJobs("session-1").length, 0, "prepare does not spawn before execution");
  const started = await prepared.execute(ctx);
  assert.equal(started.ok, true);
  const jobId = (started.details as { jobId?: string }).jobId!;
  assert.match(jobId, /^bg-/);
  assert.equal((started.details as { background?: boolean }).background, true);
  await waitFor(() => service.getJob(jobId, "session-1")?.status === "completed");
  const status = await def.handler({ label: "bash", jobAction: "status", jobId }, ctx);
  assert.equal(status.ok, true);
  assert.match(resultText(status), new RegExp(jobId));
  const listed = await def.handler({ label: "bash", jobAction: "list" }, ctx);
  assert.equal(listed.ok, true);
  assert.equal((listed.details as { jobs?: unknown[] }).jobs?.length, 1);
  assert.equal((await def.handler({ label: "bash", jobAction: "status" }, ctx)).ok, false);
  assert.equal((await def.handler({ label: "bash", jobAction: "status", jobId: "missing" }, ctx)).ok, false);
  assert.equal((await def.handler({ label: "bash", background: true, hostApproval: { reason: "x" }, command: "sleep 1" }, ctx)).ok, false);
  assert.equal((await def.handler({ label: "bash", background: true, command: "  " }, ctx)).ok, false);

  const longJob = await def.handler({ label: "bash", background: true, command: "sleep 5" }, ctx);
  assert.equal(longJob.ok, true);
  const longId = (longJob.details as { jobId: string }).jobId;
  await waitFor(() => service.getJob(longId, "session-1")?.status === "running");
  const killed = await def.handler({ label: "bash", jobAction: "kill", jobId: longId }, ctx);
  assert.equal(killed.ok, true);
  assert.match(resultText(killed), /was terminated/);
  const alreadyDone = await def.handler({ label: "bash", jobAction: "kill", jobId }, ctx);
  assert.equal(alreadyDone.ok, true);
  assert.match(resultText(alreadyDone), /already finished/);

  const planDef = getBashToolDefinition({ cwd: fx.root, executionTarget: "none" });
  const planResult = await planDef.handler({ label: "bash", background: true, command: "sleep 1" }, ctx);
  assert.equal(planResult.ok, false);
  assert.match(planResult.error ?? "", /Plan mode is read-only/);

  const unattendedDef = getBashToolDefinition({
    cwd: fx.root,
    executionTarget: "host",
    hostApproval: {
      channel: "web",
      chatId: "chat-1",
      scopeId: "scope-1",
      sessionId: "session-1",
      store: { getSessionHostApprovalMode: () => "default" } as never,
      unattendedDenials: true
    }
  });
  const unattended = await unattendedDef.handler({ label: "bash", background: true, command: "sleep 1" }, ctx);
  assert.equal(unattended.ok, false);
  assert.match(unattended.error ?? "", /not available in unattended/);

  const blocked = await getBashToolDefinition({ cwd: fx.root, executionTarget: "sandbox" }).handler(
    { label: "bash", background: true, command: "sleep 1" },
    bashContext(fx.root, {
      backgroundJobs: {
        ...backgroundJobs,
        start: async () => { throw new BackgroundJobSandboxUnavailableError("Sandbox unavailable: missing. Command was not executed."); }
      }
    })
  );
  assert.equal(blocked.ok, false);
  assert.equal((blocked.details as { sandboxBlocked?: boolean }).sandboxBlocked, true);
  assert.equal((blocked.details as { sandboxErrorCode?: string }).sandboxErrorCode, "sandbox_unavailable");
});

test("external channel continuation sends one durable internal notice with the stored answer", async () => {
  const root = mkdtempSync(join(tmpdir(), "molibot-continuation-"));
  try {
    const job = makeRecord(root, join(root, "logs"), {
      id: "bg-notice",
      continuationAnswer: "Prepared update",
      channel: "telegram",
      storeBotId: "bot-a",
      deliveryTarget: deliveryTarget(root, {
        channel: "telegram",
        instanceId: "bot-a",
        chatId: "chat-9"
      })
    });
    const sent: Array<{ chatId: string; text: string; options: Record<string, unknown> }> = [];
    const managers = new Map([
      ["telegram", new Map([["bot-a", {
        getWorkspaceDir: () => root,
        sendInternalNotice: async (chatId: string, text: string, options: Record<string, unknown>) => {
          sent.push({ chatId, text, options });
        }
      }]])]
    ]);
    const deps = {
      sessions: {} as never,
      getSettings: () => defaultRuntimeSettings,
      updateSettings: () => defaultRuntimeSettings,
      usageTracker: {} as never,
      modelErrorTracker: {} as never,
      memory: {} as never,
      hookManager: {} as never,
      channelManagers: managers as never
    };
    const outcome = await createBackgroundJobContinuation(deps)(job, { setAnswer() {} });
    assert.deepEqual(outcome, { status: "delivered", answer: "Prepared update" });
    assert.deepEqual(sent, [{
      chatId: "chat-9",
      text: "Prepared update",
      options: {
        kind: "background_job",
        filename: "bg-notice",
        deliveryKey: "background-job:bg-notice"
      }
    }]);

    const noManager = await createBackgroundJobContinuation({ ...deps, channelManagers: new Map() as never })(job, { setAnswer() {} });
    assert.deepEqual(noManager, { status: "waiting", reason: "channel_manager_unavailable" });

    const wrongWorkspaceManagers = new Map([
      ["telegram", new Map([["bot-a", {
        getWorkspaceDir: () => join(root, "other-workspace"),
        sendInternalNotice: async () => { throw new Error("must not send"); }
      }]])]
    ]);
    const wrongWorkspace = await createBackgroundJobContinuation({ ...deps, channelManagers: wrongWorkspaceManagers as never })(job, { setAnswer() {} });
    assert.deepEqual(wrongWorkspace, { status: "waiting", reason: "channel_workspace_unavailable" });

    const webJob = makeRecord(root, join(root, "logs"), {
      id: "bg-web-notice",
      continuationAnswer: "Web update"
    });
    const webOutcome = await createBackgroundJobContinuation({ ...deps, channelManagers: new Map() as never })(webJob, { setAnswer() {} });
    assert.deepEqual(webOutcome, { status: "delivered", answer: "Web update" });

    const failingManagers = new Map([
      ["telegram", new Map([["bot-a", {
        getWorkspaceDir: () => root,
        sendInternalNotice: async () => { throw new Error("network down"); }
      }]])]
    ]);
    await assert.rejects(
      createBackgroundJobContinuation({ ...deps, channelManagers: failingManagers as never })(job, { setAnswer() {} }),
      /network down/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
