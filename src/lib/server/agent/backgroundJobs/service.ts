import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync
} from "node:fs";
import { join, resolve, sep } from "node:path";
import { momLog, momWarn } from "$lib/server/agent/common/log.js";
import { shellEscape, wrapCommandWithVenv } from "$lib/server/agent/tools/helpers.js";
import {
  buildSandboxEnvFileInjection,
  prepareToolSandboxExecution
} from "$lib/server/agent/tools/sandbox.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import { BackgroundJobStore } from "./store.js";
import {
  isTerminalBackgroundJobStatus,
  toBackgroundJobPublicInfo,
  type BackgroundJobContinuationOutcome,
  type BackgroundJobLogResult,
  type BackgroundJobPublicInfo,
  type BackgroundJobRecord,
  type BackgroundJobStartInput,
  type BackgroundJobStatus,
  type ContinueBackgroundJob
} from "./types.js";

export class BackgroundJobSandboxUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackgroundJobSandboxUnavailableError";
  }
}

export class BackgroundJobSpawnError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackgroundJobSpawnError";
  }
}

export interface BackgroundJobServiceDeps {
  dbFile: string;
  logDir: string;
  getSettings: () => RuntimeSettings;
  continueJob?: ContinueBackgroundJob;
  maxContinuationAttempts?: number;
  continuationPollMs?: number;
  watchPollMs?: number;
  onContinuationDelivered?: (job: BackgroundJobRecord, answer: string) => void;
}

export type BackgroundJobKillOutcome =
  | { outcome: "killed" | "already_finished"; job: BackgroundJobPublicInfo }
  | { outcome: "not_found"; error: string }
  | { outcome: "failed"; job?: BackgroundJobPublicInfo; error: string };

interface PreparedBackgroundLaunch {
  command: string;
  env: NodeJS.ProcessEnv;
  inheritProcessEnv: boolean;
  sandboxApplied: boolean;
}

interface ExitInfo {
  exitCode: number;
  signal: null;
}

function nowIso(): string {
  return new Date().toISOString();
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readBackgroundProcessIdentity(pid: number): string | null {
  try {
    const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], {
      encoding: "utf8",
      timeout: 2000
    });
    if (result.status !== 0) return null;
    const value = String(result.stdout ?? "").trim();
    return value || null;
  } catch {
    return null;
  }
}

function signalProcessGroup(pid: number, signal: NodeJS.Signals): boolean {
  if (process.platform === "win32") {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
}

function buildWrapperCommand(command: string, exitPath: string): string {
  const escapedExit = shellEscape(exitPath);
  const escapedTemp = shellEscape(`${exitPath}.tmp`);
  return [
    "(",
    command,
    ")",
    "__molibot_bg_exit=$?",
    `printf '%s\\n' "$__molibot_bg_exit" > ${escapedTemp} && mv -f ${escapedTemp} ${escapedExit}`,
    'exit "$__molibot_bg_exit"'
  ].join("\n");
}

function publicError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class BackgroundJobService {
  private readonly store: BackgroundJobStore;
  private readonly logDir: string;
  private readonly logDirResolved: string;
  private readonly deps: BackgroundJobServiceDeps;
  private readonly maxContinuationAttempts: number;
  private readonly continuationPollMs: number;
  private readonly watchPollMs: number;
  private readonly children = new Map<string, ChildProcess>();
  private readonly watchTimers = new Map<string, ReturnType<typeof setInterval>>();
  private readonly killTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private drainTimer: ReturnType<typeof setInterval> | undefined;
  private drainScheduled: ReturnType<typeof setTimeout> | undefined;
  private drainRunning: Promise<void> | undefined;
  private drainAgain = false;
  private exitHook: (() => void) | undefined;
  private started = false;
  private disposed = false;

  constructor(deps: BackgroundJobServiceDeps) {
    this.deps = deps;
    this.logDir = resolve(deps.logDir);
    this.logDirResolved = this.logDir;
    this.maxContinuationAttempts = Math.max(1, deps.maxContinuationAttempts ?? 5);
    this.continuationPollMs = Math.max(10, deps.continuationPollMs ?? 3000);
    this.watchPollMs = Math.max(10, deps.watchPollMs ?? 1000);
    this.store = new BackgroundJobStore(deps.dbFile);
  }

  /** Reconcile persisted jobs, register process-exit cleanup and start background polling. */
  start(options: { installExitHook?: boolean } = {}): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.store.resetInterruptedContinuations();
    this.reconcile();
    if (options.installExitHook !== false) {
      this.exitHook = () => this.onProcessExit();
      process.once("exit", this.exitHook);
    }
    this.drainTimer = setInterval(() => {
      void this.drainContinuations();
    }, this.continuationPollMs);
    this.drainTimer.unref?.();
    this.scheduleDrain(0);
  }

  dispose(options: { killSandboxJobs?: boolean } = {}): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.exitHook) {
      process.removeListener("exit", this.exitHook);
      this.exitHook = undefined;
    }
    if (this.drainTimer) clearInterval(this.drainTimer);
    this.drainTimer = undefined;
    if (this.drainScheduled) clearTimeout(this.drainScheduled);
    this.drainScheduled = undefined;
    for (const timer of this.watchTimers.values()) clearInterval(timer);
    this.watchTimers.clear();
    for (const timer of this.killTimers.values()) clearTimeout(timer);
    this.killTimers.clear();
    for (const child of this.children.values()) {
      child.removeAllListeners("close");
      child.removeAllListeners("error");
    }
    this.children.clear();
    if (options.killSandboxJobs !== false) {
      try {
        for (const job of this.store.listActive()) {
          if (job.executionTarget !== "sandbox") continue;
          if (job.pid) signalProcessGroup(job.pid, "SIGKILL");
          this.completeJob(job.id, {
            status: "failed",
            exitCode: null,
            signal: "SIGKILL",
            error: "Background job was terminated when the background job service stopped.",
            notify: true
          });
        }
      } catch {
        // Best-effort during teardown.
      }
    }
    try {
      this.store.close();
    } catch {
      // Best-effort during teardown.
    }
  }

  async startJob(input: BackgroundJobStartInput): Promise<{ job: BackgroundJobPublicInfo }> {
    if (this.disposed) throw new BackgroundJobSpawnError("Background job service is unavailable.");
    const command = String(input.command ?? "").trim();
    if (!command) throw new BackgroundJobSpawnError("Background command cannot be empty.");

    const invocationKey = input.invocationKey?.trim() || null;
    if (invocationKey) {
      const existing = this.store.findByInvocationKey(invocationKey);
      if (existing) return { job: toBackgroundJobPublicInfo(existing) };
    }

    let launch: PreparedBackgroundLaunch;
    try {
      launch = await this.prepareLaunch(input, command);
    } catch (error) {
      const message = publicError(error);
      if (message.startsWith("Sandbox unavailable:")) {
        throw new BackgroundJobSandboxUnavailableError(message);
      }
      throw error;
    }
    if (this.disposed) throw new BackgroundJobSpawnError("Background job service is unavailable.");

    if (invocationKey) {
      const existing = this.store.findByInvocationKey(invocationKey);
      if (existing) return { job: toBackgroundJobPublicInfo(existing) };
    }

    const id = invocationKey
      ? `bg-${createHash("sha256").update(invocationKey).digest("hex").slice(0, 16)}`
      : `bg-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
    const createdAt = nowIso();
    try {
      mkdirSync(this.logDir, { recursive: true });
    } catch (error) {
      throw new BackgroundJobSpawnError(`Failed to create background job log directory: ${publicError(error)}`);
    }
    const logPath = join(this.logDir, `${id}.log`);
    const exitPath = join(this.logDir, `${id}.exit`);
    const job: BackgroundJobRecord = {
      id,
      status: "starting",
      command,
      cwd: input.cwd,
      executionTarget: input.executionTarget,
      sandboxApplied: launch.sandboxApplied,
      pid: null,
      processStart: null,
      logPath,
      exitPath,
      exitCode: null,
      signal: null,
      startedAt: createdAt,
      finishedAt: null,
      error: null,
      sessionId: input.sessionId,
      runId: input.runId,
      toolCallId: input.toolCallId ?? null,
      invocationKey,
      channel: input.channel,
      storeBotId: input.storeBotId,
      runnerChatId: input.runnerChatId,
      messageChatId: input.messageChatId || input.runnerChatId,
      modelKeyOverride: input.modelKeyOverride ?? null,
      workspaceId: input.workspaceId,
      workspaceDir: input.workspaceDir,
      projectId: input.projectId ?? null,
      agentId: input.agentId ?? null,
      deliveryTarget: input.deliveryTarget,
      continuationStatus: "none",
      continuationError: null,
      continuationAttempts: 0,
      continuationAnswer: null,
      deliveryKey: `background-job:${id}`,
      notifiedAt: null,
      createdAt,
      updatedAt: createdAt
    };
    if (!this.store.insertJob(job)) {
      if (invocationKey) {
        const existing = this.store.findByInvocationKey(invocationKey);
        if (existing) return { job: toBackgroundJobPublicInfo(existing) };
      }
      throw new BackgroundJobSpawnError("Background job intent could not be recorded.");
    }

    let child: ChildProcess;
    try {
      child = this.spawnJobProcess(job, launch);
    } catch (error) {
      const message = publicError(error);
      this.store.finalizeJob({
        id,
        status: "failed",
        exitCode: null,
        signal: null,
        error: `Failed to start background process: ${message}`,
        finishedAt: nowIso(),
        notify: false
      });
      throw new BackgroundJobSpawnError(`Failed to start background process: ${message}`);
    }

    let spawnSettled = false;
    let pendingClose: { code: number | null; signal: NodeJS.Signals | null } | null = null;
    const takePendingClose = (): { code: number | null; signal: NodeJS.Signals | null } | null => {
      const value = pendingClose;
      pendingClose = null;
      return value;
    };
    const spawnOutcome = new Promise<{ ok: true; pid: number } | { ok: false; error: Error }>((resolveOutcome) => {
      let done = false;
      const onSpawn = () => {
        if (done) return;
        done = true;
        if (!child.pid) {
          resolveOutcome({ ok: false, error: new Error("Spawned process has no pid.") });
          return;
        }
        resolveOutcome({ ok: true, pid: child.pid });
      };
      const onError = (error: Error) => {
        if (done) return;
        done = true;
        resolveOutcome({ ok: false, error });
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    });
    child.on("error", (error: Error) => {
      if (!spawnSettled) return;
      this.completeJob(id, {
        status: "failed",
        exitCode: null,
        signal: null,
        error: `Background process error: ${error.message}`,
        notify: true
      });
      this.children.delete(id);
    });
    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      if (!spawnSettled) {
        pendingClose = { code, signal };
        return;
      }
      this.handleChildClose(id, code, signal);
    });

    const outcome = await spawnOutcome;
    if (!outcome.ok) {
      const message = outcome.error.message;
      this.store.finalizeJob({
        id,
        status: "failed",
        exitCode: null,
        signal: null,
        error: `Failed to start background process: ${message}`,
        finishedAt: nowIso(),
        notify: false
      });
      throw new BackgroundJobSpawnError(`Failed to start background process: ${message}`);
    }

    const pid = outcome.pid;
    const processStart = readBackgroundProcessIdentity(pid);
    const marked = this.store.markStartingAsRunning(id, pid, processStart, nowIso());
    child.unref();
    if (!marked) {
      signalProcessGroup(pid, "SIGKILL");
      throw new BackgroundJobSpawnError("Background job was cancelled before it started.");
    }
    this.children.set(id, child);
    spawnSettled = true;
    const closed = takePendingClose();
    if (closed) {
      queueMicrotask(() => this.handleChildClose(id, closed.code, closed.signal));
    }
    momLog("background_jobs", "job_started", {
      jobId: id,
      sessionId: input.sessionId,
      pid,
      executionTarget: input.executionTarget,
      sandboxApplied: launch.sandboxApplied,
      logPath
    });
    const stored = this.store.getById(id) ?? { ...job, status: "running", pid, processStart };
    return { job: toBackgroundJobPublicInfo(stored) };
  }

  getJob(id: string, sessionId?: string): BackgroundJobPublicInfo | undefined {
    const job = this.store.getById(String(id ?? "").trim());
    if (!job) return undefined;
    if (sessionId && job.sessionId !== sessionId) return undefined;
    return toBackgroundJobPublicInfo(job);
  }

  listJobs(sessionId: string | undefined, limit = 20): BackgroundJobPublicInfo[] {
    if (!sessionId) return [];
    return this.store.listBySession(sessionId, limit).map(toBackgroundJobPublicInfo);
  }

  listAllJobs(limit = 100): BackgroundJobPublicInfo[] {
    return this.store.listAll(limit).map(toBackgroundJobPublicInfo);
  }

  listJobsForSessions(sessionIds: readonly string[], limit = 100): BackgroundJobPublicInfo[] {
    return this.store.listBySessionIds(sessionIds, limit).map(toBackgroundJobPublicInfo);
  }

  /** Bounded tail read of a job's combined stdout/stderr log. */
  readJobLog(id: string, maxBytes = 32768): BackgroundJobLogResult | undefined {
    const job = this.store.getById(String(id ?? "").trim());
    if (!job) return undefined;
    const resolvedFile = resolve(job.logPath);
    if (resolvedFile !== this.logDirResolved && !resolvedFile.startsWith(`${this.logDirResolved}${sep}`)) {
      return { content: "", truncated: false, sizeBytes: 0 };
    }
    try {
      const stat = statSync(resolvedFile);
      if (!stat.isFile()) return { content: "", truncated: false, sizeBytes: 0 };
      const cap = Math.max(1, Math.min(262144, Math.floor(maxBytes)));
      const start = Math.max(0, stat.size - cap);
      const length = stat.size - start;
      const buffer = Buffer.alloc(length);
      const fd = openSync(resolvedFile, "r");
      let total = 0;
      try {
        while (total < length) {
          const read = readSync(fd, buffer, total, length - total, start + total);
          if (read <= 0) break;
          total += read;
        }
      } finally {
        closeSync(fd);
      }
      let tail = buffer.subarray(0, total);
      if (start > 0) {
        let offset = 0;
        while (offset < tail.length && (tail[offset] & 0xc0) === 0x80) offset += 1;
        tail = tail.subarray(offset);
      }
      return {
        content: tail.toString("utf8"),
        truncated: stat.size > total,
        sizeBytes: stat.size
      };
    } catch {
      return { content: "", truncated: false, sizeBytes: 0 };
    }
  }

  activeSessionIds(): string[] {
    return this.store.activeSessionIds();
  }

  async killJob(id: string, sessionId?: string): Promise<BackgroundJobKillOutcome> {
    const job = this.store.getById(String(id ?? "").trim());
    if (!job || (sessionId && job.sessionId !== sessionId)) {
      return { outcome: "not_found", error: "Background job not found." };
    }
    if (isTerminalBackgroundJobStatus(job.status)) {
      return { outcome: "already_finished", job: toBackgroundJobPublicInfo(job) };
    }
    this.clearWatch(job.id);
    if (!job.pid) {
      this.completeJob(job.id, {
        status: "killed",
        exitCode: null,
        signal: null,
        error: "Killed by user.",
        notify: false
      });
      const updated = this.store.getById(job.id);
      return updated
        ? { outcome: "killed", job: toBackgroundJobPublicInfo(updated) }
        : { outcome: "not_found", error: "Background job was removed." };
    }
    if (job.processStart) {
      const current = readBackgroundProcessIdentity(job.pid);
      if (current && current !== job.processStart) {
        this.completeJob(job.id, {
          status: "unknown",
          exitCode: null,
          signal: null,
          error: "Background process identity changed before kill; the process was left untouched.",
          notify: true
        });
        const updated = this.store.getById(job.id);
        return {
          outcome: "failed",
          ...(updated ? { job: toBackgroundJobPublicInfo(updated) } : {}),
          error: "Background process identity changed; the process was left untouched."
        };
      }
    }
    const signaled = signalProcessGroup(job.pid, "SIGTERM");
    if (!signaled) {
      const exitInfo = this.readExitInfo(job);
      if (exitInfo) {
        this.completeFromExit(job, exitInfo.exitCode);
        const updated = this.store.getById(job.id);
        return updated
          ? { outcome: "already_finished", job: toBackgroundJobPublicInfo(updated) }
          : { outcome: "not_found", error: "Background job was removed." };
      }
      if (!isPidAlive(job.pid)) {
        this.completeJob(job.id, {
          status: "unknown",
          exitCode: null,
          signal: null,
          error: "Background process was no longer running and recorded no exit status.",
          notify: true
        });
      }
    } else {
      const timer = setTimeout(() => {
        this.killTimers.delete(job.id);
        const current = this.store.getById(job.id);
        if (!current || isTerminalBackgroundJobStatus(current.status) || !current.pid) return;
        if (current.processStart) {
          const identity = readBackgroundProcessIdentity(current.pid);
          if (identity && identity !== current.processStart) return;
        }
        signalProcessGroup(current.pid, "SIGKILL");
      }, 1000);
      timer.unref?.();
      this.killTimers.set(job.id, timer);
    }
    this.completeJob(job.id, {
      status: "killed",
      exitCode: null,
      signal: "SIGTERM",
      error: "Killed by user.",
      notify: false
    });
    const updated = this.store.getById(job.id);
    if (!updated) return { outcome: "not_found", error: "Background job was removed." };
    momLog("background_jobs", "job_killed", { jobId: job.id, sessionId: job.sessionId, pid: job.pid });
    return { outcome: "killed", job: toBackgroundJobPublicInfo(updated) };
  }

  removeJobsForSession(sessionId: string): void {
    const jobs = this.store.listAllBySession(sessionId);
    for (const job of jobs) {
      this.clearWatch(job.id);
      if (isTerminalBackgroundJobStatus(job.status)) continue;
      if (job.pid) {
        if (job.processStart) {
          const current = readBackgroundProcessIdentity(job.pid);
          if (current && current !== job.processStart) continue;
        }
        signalProcessGroup(job.pid, "SIGKILL");
      }
      const timer = this.killTimers.get(job.id);
      if (timer) clearTimeout(timer);
      this.killTimers.delete(job.id);
      this.store.finalizeJob({
        id: job.id,
        status: "killed",
        exitCode: null,
        signal: "SIGKILL",
        error: "Background job was removed with its session.",
        finishedAt: nowIso(),
        notify: false
      });
    }
    this.store.deleteBySession(sessionId);
    for (const job of jobs) {
      this.unlinkJobFiles(job);
    }
  }

  private async prepareLaunch(input: BackgroundJobStartInput, command: string): Promise<PreparedBackgroundLaunch> {
    const settings = this.deps.getSettings();
    if (input.executionTarget === "sandbox") {
      const prepared = await prepareToolSandboxExecution({
        settings: settings.toolSandbox,
        workspaceDir: input.workspaceDir,
        cwd: input.cwd,
        command: wrapCommandWithVenv(command),
        env: input.env
      });
      return {
        command: prepared.command,
        env: prepared.env,
        inheritProcessEnv: prepared.inheritProcessEnv,
        sandboxApplied: prepared.sandboxApplied
      };
    }
    if (input.executionTarget !== "host") {
      throw new BackgroundJobSandboxUnavailableError("Plan mode is read-only: shell execution is unavailable.");
    }
    const envFileKeys = buildSandboxEnvFileInjection(settings.toolSandbox);
    return {
      command: wrapCommandWithVenv(command),
      env: { ...envFileKeys, ...(input.env ?? {}) },
      inheritProcessEnv: true,
      sandboxApplied: false
    };
  }

  private spawnJobProcess(job: BackgroundJobRecord, launch: PreparedBackgroundLaunch): ChildProcess {
    const logFd = openSync(job.logPath, "a");
    try {
      const env = launch.inheritProcessEnv
        ? { ...process.env, ...launch.env }
        : { ...launch.env };
      return spawn("sh", ["-lc", buildWrapperCommand(launch.command, job.exitPath)], {
        cwd: job.cwd,
        env,
        detached: true,
        stdio: ["ignore", logFd, logFd]
      });
    } finally {
      closeSync(logFd);
    }
  }

  private readExitInfo(job: Pick<BackgroundJobRecord, "exitPath">): ExitInfo | null {
    try {
      if (!existsSync(job.exitPath)) return null;
      const raw = readFileSync(job.exitPath, "utf8").trim();
      if (!/^-?\d+$/.test(raw)) return null;
      return { exitCode: Number(raw), signal: null };
    } catch {
      return null;
    }
  }

  private handleChildClose(id: string, code: number | null, signal: NodeJS.Signals | null): void {
    const timer = this.killTimers.get(id);
    if (timer) clearTimeout(timer);
    this.killTimers.delete(id);
    this.children.delete(id);
    this.clearWatch(id);
    if (this.disposed) return;
    const job = this.store.getById(id);
    if (!job || isTerminalBackgroundJobStatus(job.status)) return;
    const exitInfo = this.readExitInfo(job);
    if (exitInfo) {
      this.completeFromExit(job, exitInfo.exitCode);
      return;
    }
    if (signal) {
      this.completeJob(id, {
        status: "failed",
        exitCode: null,
        signal,
        error: `Background job was terminated by signal ${signal}.`,
        notify: true
      });
      return;
    }
    if (code !== null) {
      this.completeJob(id, {
        status: code === 0 ? "completed" : "failed",
        exitCode: code,
        signal: null,
        error: code === 0 ? null : `Background job exited with code ${code}.`,
        notify: true
      });
      return;
    }
    this.completeJob(id, {
      status: "unknown",
      exitCode: null,
      signal: null,
      error: "Background process ended without a recorded exit status.",
      notify: true
    });
  }

  private completeFromExit(job: BackgroundJobRecord, exitCode: number): void {
    this.completeJob(job.id, {
      status: exitCode === 0 ? "completed" : "failed",
      exitCode,
      signal: null,
      error: exitCode === 0 ? null : `Background job exited with code ${exitCode}.`,
      notify: true
    });
  }

  private completeJob(
    id: string,
    input: {
      status: BackgroundJobStatus;
      exitCode: number | null;
      signal: string | null;
      error: string | null;
      notify: boolean;
    }
  ): boolean {
    const changed = this.store.finalizeJob({
      id,
      status: input.status,
      exitCode: input.exitCode,
      signal: input.signal,
      error: input.error,
      finishedAt: nowIso(),
      notify: input.notify
    });
    if (!changed) return false;
    this.clearWatch(id);
    if (input.notify) this.scheduleDrain(0);
    momLog("background_jobs", "job_finished", {
      jobId: id,
      status: input.status,
      exitCode: input.exitCode,
      signal: input.signal,
      notify: input.notify
    });
    return true;
  }

  private reconcile(): void {
    for (const job of this.store.listActive()) {
      if (job.status === "starting") {
        this.completeJob(job.id, {
          status: "failed",
          exitCode: null,
          signal: null,
          error: "Background job was interrupted before its process started.",
          notify: true
        });
        continue;
      }
      if (!job.pid) {
        this.completeJob(job.id, {
          status: "unknown",
          exitCode: null,
          signal: null,
          error: "Background process has no recorded pid after restart.",
          notify: true
        });
        continue;
      }
      const exitInfo = this.readExitInfo(job);
      if (exitInfo) {
        this.completeFromExit(job, exitInfo.exitCode);
        continue;
      }
      if (!isPidAlive(job.pid)) {
        this.completeJob(job.id, {
          status: "unknown",
          exitCode: null,
          signal: null,
          error: "Background process exited without a recorded exit status during restart.",
          notify: true
        });
        continue;
      }
      const currentIdentity = readBackgroundProcessIdentity(job.pid);
      const identityMatches = Boolean(job.processStart && currentIdentity && job.processStart === currentIdentity);
      if (!identityMatches) {
        this.completeJob(job.id, {
          status: "unknown",
          exitCode: null,
          signal: null,
          error: "Background process identity could not be verified after restart; the process was left untouched.",
          notify: true
        });
        continue;
      }
      if (job.executionTarget === "sandbox") {
        signalProcessGroup(job.pid, "SIGKILL");
        this.completeJob(job.id, {
          status: "failed",
          exitCode: null,
          signal: "SIGKILL",
          error: "Sandboxed background job was terminated because it cannot outlive the service instance.",
          notify: true
        });
        continue;
      }
      momLog("background_jobs", "job_adopted", { jobId: job.id, pid: job.pid, sessionId: job.sessionId });
      this.ensureWatch(job.id);
    }
  }

  private ensureWatch(jobId: string): void {
    if (this.watchTimers.has(jobId) || this.disposed) return;
    const timer = setInterval(() => this.checkAdoptedJob(jobId), this.watchPollMs);
    timer.unref?.();
    this.watchTimers.set(jobId, timer);
  }

  private clearWatch(jobId: string): void {
    const timer = this.watchTimers.get(jobId);
    if (timer) clearInterval(timer);
    this.watchTimers.delete(jobId);
  }

  private checkAdoptedJob(jobId: string): void {
    const job = this.store.getById(jobId);
    if (!job || isTerminalBackgroundJobStatus(job.status)) {
      this.clearWatch(jobId);
      return;
    }
    const exitInfo = this.readExitInfo(job);
    if (exitInfo) {
      this.completeFromExit(job, exitInfo.exitCode);
      return;
    }
    if (!job.pid) {
      this.completeJob(jobId, {
        status: "unknown",
        exitCode: null,
        signal: null,
        error: "Background process has no recorded pid.",
        notify: true
      });
      return;
    }
    if (!isPidAlive(job.pid)) {
      this.completeJob(jobId, {
        status: "unknown",
        exitCode: null,
        signal: null,
        error: "Background process exited without a recorded exit status.",
        notify: true
      });
      return;
    }
    const current = readBackgroundProcessIdentity(job.pid);
    if (!job.processStart || !current || current !== job.processStart) {
      this.completeJob(jobId, {
        status: "unknown",
        exitCode: null,
        signal: null,
        error: "Background process identity could not be verified; the process was left untouched.",
        notify: true
      });
    }
  }

  private scheduleDrain(delayMs: number): void {
    if (!this.started || this.disposed) return;
    if (this.drainScheduled) return;
    this.drainScheduled = setTimeout(() => {
      this.drainScheduled = undefined;
      void this.drainContinuations();
    }, delayMs);
    this.drainScheduled.unref?.();
  }

  async drainContinuations(): Promise<void> {
    if (!this.started || this.disposed || !this.deps.continueJob) return;
    if (this.drainRunning) {
      this.drainAgain = true;
      return this.drainRunning;
    }
    const run = async () => {
      do {
        this.drainAgain = false;
        const pending = this.store.listPendingContinuations();
        for (const queued of pending) {
          if (this.disposed || !this.started) return;
          if (!this.store.claimContinuation(queued.id, nowIso())) continue;
          const job = this.store.getById(queued.id);
          if (!job) continue;
          let answer = job.continuationAnswer ?? "";
          try {
            const outcome: BackgroundJobContinuationOutcome = await this.deps.continueJob!(job, {
              setAnswer: (next: string) => {
                answer = next;
                try {
                  this.store.saveContinuationAnswer(job.id, next, nowIso());
                } catch {
                  // The in-memory copy still serves this delivery attempt.
                }
              }
            });
            if (this.disposed) return;
            if (outcome.status === "delivered") {
              const deliveredAnswer = outcome.answer ?? answer;
              this.store.markContinuationDelivered(job.id, deliveredAnswer, nowIso());
              try {
                this.deps.onContinuationDelivered?.(job, deliveredAnswer);
              } catch (error) {
                momWarn("background_jobs", "continuation_notification_failed", {
                  jobId: job.id,
                  sessionId: job.sessionId,
                  error: publicError(error)
                });
              }
            } else {
              this.store.markContinuationWaiting(job.id, outcome.reason ?? null, nowIso());
            }
          } catch (error) {
            if (this.disposed) return;
            const message = publicError(error);
            try {
              const next = this.store.markContinuationRetry(job.id, message, this.maxContinuationAttempts, nowIso());
              if (next === "failed") {
                momWarn("background_jobs", "continuation_failed", {
                  jobId: job.id,
                  sessionId: job.sessionId,
                  attempts: this.maxContinuationAttempts,
                  error: message
                });
              }
            } catch {
              // A removed session's job disappearing mid-flight is expected.
            }
          }
        }
      } while (this.drainAgain && !this.disposed);
    };
    this.drainRunning = run().finally(() => {
      this.drainRunning = undefined;
    });
    return this.drainRunning;
  }

  private onProcessExit(): void {
    if (this.disposed) return;
    try {
      for (const job of this.store.listActive()) {
        if (job.executionTarget !== "sandbox" || job.status !== "running" || !job.pid) continue;
        signalProcessGroup(job.pid, "SIGKILL");
        this.store.finalizeJob({
          id: job.id,
          status: "failed",
          exitCode: null,
          signal: "SIGKILL",
          error: "Background job was terminated because the service shut down.",
          finishedAt: nowIso(),
          notify: true
        });
      }
    } catch {
      // Process is exiting; cleanup is best-effort.
    }
  }

  private unlinkJobFiles(job: BackgroundJobRecord): void {
    for (const file of [job.logPath, job.exitPath, `${job.exitPath}.tmp`]) {
      try {
        const resolvedFile = resolve(file);
        if (resolvedFile !== this.logDirResolved && !resolvedFile.startsWith(`${this.logDirResolved}${sep}`)) continue;
        if (existsSync(resolvedFile)) unlinkSync(resolvedFile);
      } catch {
        // Best-effort cleanup.
      }
    }
  }
}
