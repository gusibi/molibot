import type { ComputerUseActivityInfo, ComputerUseLiveActivity } from "$lib/shared/computerUse.js";
import type { ResolvedComputerUseCall } from "./types.js";

export interface ComputerUseToolStartInput extends ResolvedComputerUseCall {
  toolCallId: string;
  toolName: string;
  runId?: string;
}

export interface ComputerUseScreenshot {
  mimeType: string;
  /** Base64 without a data URL prefix. */
  data: string;
}

interface ActiveCall {
  toolCallId: string;
  engineId: string;
  engineName: string;
  engineShortName: string;
  toolName: string;
  action: ComputerUseActivityInfo["action"];
  task?: string;
  detail?: string;
  startedAt: string;
  updatedAt: string;
  runId?: string;
}

interface StoredScreenshot extends ComputerUseScreenshot {
  key: string;
  updatedAt: string;
}

const MAX_ACTIVE_CALL_AGE_MS = 30 * 60_000;
const MAX_SCREENSHOT_AGE_MS = 10 * 60_000;
const MAX_SCREENSHOT_BYTES = 6_000_000;
const MAX_STORED_SCREENSHOTS = 8;

/**
 * Process-wide live Computer Use activity tracker.
 *
 * Fed by the runner's tool lifecycle through engine-agnostic resolved calls.
 * It holds only the active call(s) and a small bounded cache of screenshots;
 * it never writes to disk and disappears with the server process.
 */
export class ComputerUseActivityTracker {
  private readonly active = new Map<string, ActiveCall>();
  private readonly screenshots = new Map<string, StoredScreenshot>();
  private latestScreenshotKey: string | undefined;

  constructor(private readonly now: () => number = Date.now) {}

  toolStarted(input: ComputerUseToolStartInput): void {
    const timestamp = new Date(this.now()).toISOString();
    this.prune();
    this.active.set(input.toolCallId, {
      toolCallId: input.toolCallId,
      engineId: input.engineId,
      engineName: input.engineName,
      engineShortName: input.engineShortName,
      toolName: input.toolName,
      action: input.action,
      ...(input.task ? { task: input.task } : {}),
      ...(input.detail ? { detail: input.detail } : {}),
      startedAt: timestamp,
      updatedAt: timestamp,
      ...(input.runId ? { runId: input.runId } : {})
    });
  }

  /** Updates a call's progress text when the tool emits an update. */
  toolUpdated(toolCallId: string, update?: { task?: string; detail?: string }): void {
    const call = this.active.get(toolCallId);
    if (!call) return;
    if (update?.task?.trim()) call.task = update.task.trim();
    if (update?.detail?.trim()) call.detail = update.detail.trim();
    call.updatedAt = new Date(this.now()).toISOString();
  }

  /**
   * Ends a call and, when the result carried a screenshot, records it under the
   * call id so the HUD and transcript can fetch it from the local endpoint.
   */
  toolEnded(toolCallId: string, screenshot?: ComputerUseScreenshot): boolean {
    this.active.delete(toolCallId);
    if (!screenshot || !screenshot.data || !screenshot.mimeType) return false;
    if (screenshot.data.length > MAX_SCREENSHOT_BYTES) return false;
    const timestamp = new Date(this.now()).toISOString();
    this.screenshots.set(toolCallId, {
      key: toolCallId,
      mimeType: screenshot.mimeType,
      data: screenshot.data,
      updatedAt: timestamp
    });
    this.latestScreenshotKey = toolCallId;
    while (this.screenshots.size > MAX_STORED_SCREENSHOTS) {
      const oldest = this.screenshots.keys().next().value as string | undefined;
      if (!oldest) break;
      this.screenshots.delete(oldest);
    }
    return true;
  }

  /** Removes any still-active calls belonging to a run that ended unexpectedly. */
  clearRun(runId: string): void {
    for (const [key, call] of this.active) {
      if (call.runId === runId) this.active.delete(key);
    }
  }

  getScreenshot(key: string): StoredScreenshot | undefined {
    return this.screenshots.get(key);
  }

  snapshot(): ComputerUseLiveActivity {
    this.prune();
    const calls = [...this.active.values()];
    if (calls.length === 0) return { active: false };
    const current = calls.reduce((latest, call) => (call.startedAt >= latest.startedAt ? call : latest), calls[0]);
    const screenshot = this.currentScreenshot();
    return {
      active: true,
      engineId: current.engineId,
      engineName: current.engineName,
      engineShortName: current.engineShortName,
      toolName: current.toolName,
      action: current.action,
      ...(current.task ? { task: current.task } : {}),
      ...(current.detail ? { detail: current.detail } : {}),
      startedAt: current.startedAt,
      updatedAt: current.updatedAt,
      activeCount: calls.length,
      ...(screenshot ? { screenshotKey: screenshot.key, screenshotUpdatedAt: screenshot.updatedAt } : {})
    };
  }

  reset(): void {
    this.active.clear();
    this.screenshots.clear();
    this.latestScreenshotKey = undefined;
  }

  private currentScreenshot(): StoredScreenshot | undefined {
    if (!this.latestScreenshotKey) return undefined;
    const stored = this.screenshots.get(this.latestScreenshotKey);
    if (!stored) return undefined;
    const age = this.now() - Date.parse(stored.updatedAt);
    if (age > MAX_SCREENSHOT_AGE_MS) return undefined;
    return stored;
  }

  private prune(): void {
    const now = this.now();
    for (const [key, call] of this.active) {
      if (now - Date.parse(call.startedAt) > MAX_ACTIVE_CALL_AGE_MS) this.active.delete(key);
    }
    for (const [key, stored] of this.screenshots) {
      if (now - Date.parse(stored.updatedAt) > MAX_SCREENSHOT_AGE_MS) {
        this.screenshots.delete(key);
        if (this.latestScreenshotKey === key) this.latestScreenshotKey = undefined;
      }
    }
  }
}

export const computerUseActivityTracker = new ComputerUseActivityTracker();
