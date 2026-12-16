import type { BackgroundJobService } from "./service.js";
import type { BackgroundJobLogResult, BackgroundJobPublicInfo } from "./types.js";

let activeService: BackgroundJobService | undefined;

export function setActiveBackgroundJobService(service: BackgroundJobService | undefined): void {
  activeService = service;
}

export function getActiveBackgroundJobService(): BackgroundJobService | undefined {
  return activeService;
}

export function getActiveBackgroundJobSessionIds(): string[] {
  try {
    return activeService?.activeSessionIds() ?? [];
  } catch {
    return [];
  }
}

export interface BackgroundJobsToolApi {
  start(input: {
    command: string;
    cwd: string;
    executionTarget: "sandbox" | "host";
    env?: NodeJS.ProcessEnv;
    toolCallId?: string;
  }): Promise<{ job: BackgroundJobPublicInfo }>;
  get(jobId: string): BackgroundJobPublicInfo | undefined;
  list(): BackgroundJobPublicInfo[];
  kill(jobId: string): Promise<{ outcome: string; job?: BackgroundJobPublicInfo; error?: string }>;
}

export { BackgroundJobSandboxUnavailableError, BackgroundJobSpawnError } from "./service.js";
export type {
  BackgroundJobContinuationStatus,
  BackgroundJobLogResult,
  BackgroundJobPublicInfo,
  BackgroundJobStatus
} from "./types.js";
