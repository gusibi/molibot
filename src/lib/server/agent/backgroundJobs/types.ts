export type BackgroundJobStatus =
  | "starting"
  | "running"
  | "completed"
  | "failed"
  | "killed"
  | "unknown";

export type BackgroundJobContinuationStatus =
  | "none"
  | "pending"
  | "running"
  | "delivered"
  | "failed";

export interface BackgroundJobDeliveryTarget {
  channel: string;
  instanceId: string;
  workspaceDir: string;
  chatId: string;
}

export interface BackgroundJobRecord {
  id: string;
  status: BackgroundJobStatus;
  command: string;
  cwd: string;
  executionTarget: "sandbox" | "host";
  sandboxApplied: boolean;
  pid: number | null;
  processStart: string | null;
  logPath: string;
  exitPath: string;
  exitCode: number | null;
  signal: string | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  sessionId: string;
  runId: string;
  toolCallId: string | null;
  invocationKey: string | null;
  channel: string;
  storeBotId: string;
  runnerChatId: string;
  messageChatId: string;
  modelKeyOverride: string | null;
  workspaceId: string;
  workspaceDir: string;
  projectId: string | null;
  agentId: string | null;
  deliveryTarget: BackgroundJobDeliveryTarget;
  continuationStatus: BackgroundJobContinuationStatus;
  continuationError: string | null;
  continuationAttempts: number;
  continuationAnswer: string | null;
  deliveryKey: string;
  notifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BackgroundJobPublicInfo {
  id: string;
  status: BackgroundJobStatus;
  command: string;
  cwd: string;
  executionTarget: "sandbox" | "host";
  sandboxApplied: boolean;
  pid: number | null;
  logPath: string;
  exitCode: number | null;
  signal: string | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  continuationStatus: BackgroundJobContinuationStatus;
  sessionId: string;
  projectId: string | null;
  agentId: string | null;
  channel: string;
}

export interface BackgroundJobLogResult {
  content: string;
  truncated: boolean;
  sizeBytes: number;
}

export interface BackgroundJobStartInput {
  command: string;
  cwd: string;
  workspaceDir: string;
  workspaceId: string;
  executionTarget: "sandbox" | "host";
  env?: NodeJS.ProcessEnv;
  sessionId: string;
  runId: string;
  toolCallId?: string | null;
  invocationKey?: string | null;
  channel: string;
  storeBotId: string;
  runnerChatId: string;
  messageChatId?: string | null;
  modelKeyOverride?: string | null;
  deliveryTarget: BackgroundJobDeliveryTarget;
  projectId?: string | null;
  agentId?: string | null;
}

export interface BackgroundJobContinuationOutcome {
  status: "waiting" | "delivered";
  reason?: string;
  answer?: string;
}

export type ContinueBackgroundJob = (
  job: BackgroundJobRecord,
  helpers: { setAnswer(answer: string): void }
) => Promise<BackgroundJobContinuationOutcome>;

export const TERMINAL_BACKGROUND_JOB_STATUSES: readonly BackgroundJobStatus[] = [
  "completed",
  "failed",
  "killed",
  "unknown"
];

export function isTerminalBackgroundJobStatus(status: BackgroundJobStatus): boolean {
  return TERMINAL_BACKGROUND_JOB_STATUSES.includes(status);
}

export function toBackgroundJobPublicInfo(job: BackgroundJobRecord): BackgroundJobPublicInfo {
  return {
    id: job.id,
    status: job.status,
    command: job.command,
    cwd: job.cwd,
    executionTarget: job.executionTarget,
    sandboxApplied: job.sandboxApplied,
    pid: job.pid,
    logPath: job.logPath,
    exitCode: job.exitCode,
    signal: job.signal,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error,
    continuationStatus: job.continuationStatus,
    sessionId: job.sessionId,
    projectId: job.projectId,
    agentId: job.agentId,
    channel: job.channel
  };
}
