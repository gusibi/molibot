/**
 * Shared, engine-agnostic Computer Use presentation contract.
 *
 * Engine adapters live on the server (`src/lib/server/agent/computerUse/`)
 * and translate provider-specific tool calls into this shape. The transcript
 * and the desktop HUD consume only these fields, so adding a new Computer Use
 * engine never requires touching UI or runtime code outside the adapter.
 */

export type ComputerUseAction = "run" | "reset" | "reference" | "other";

export interface ComputerUseActivityInfo {
  engineId: string;
  engineName: string;
  engineShortName: string;
  action: ComputerUseAction;
  /** One-line description of the current task or program, derived from tool arguments. */
  task?: string;
  /** Optional code/program preview; bounded by the server adapter. */
  detail?: string;
  /** True when a screenshot for this call can be fetched from the desktop screenshot endpoint. */
  screenshot?: boolean;
}

export interface ComputerUseLiveActivity {
  active: boolean;
  engineId?: string;
  engineName?: string;
  engineShortName?: string;
  toolName?: string;
  action?: ComputerUseAction;
  task?: string;
  detail?: string;
  startedAt?: string;
  updatedAt?: string;
  activeCount?: number;
  /** Key of the most recent tool call that produced a screenshot (for the HUD preview). */
  screenshotKey?: string;
  screenshotUpdatedAt?: string;
}

export interface DesktopComputerUseActivityResponse {
  ok: true;
  generatedAt: string;
  activity: ComputerUseLiveActivity;
}

export interface ComputerUseFrontmostWindow {
  appName: string;
  bundleId: string;
  windowTitle: string;
}

const MAX_TASK_LENGTH = 160;
const MAX_DETAIL_LENGTH = 600;
const MAX_ENGINE_NAME_LENGTH = 120;

function boundedString(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function normalizeAction(value: unknown): ComputerUseAction {
  return value === "run" || value === "reset" || value === "reference" || value === "other"
    ? value
    : "other";
}

/** Validates engine metadata coming from persisted activities or desktop API payloads. */
export function sanitizeComputerUseActivityInfo(value: unknown): ComputerUseActivityInfo | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const engineId = boundedString(record.engineId, MAX_ENGINE_NAME_LENGTH);
  const engineName = boundedString(record.engineName, MAX_ENGINE_NAME_LENGTH);
  const engineShortName = boundedString(record.engineShortName, MAX_ENGINE_NAME_LENGTH);
  if (!engineId || !engineName || !engineShortName) return undefined;
  const task = boundedString(record.task, MAX_TASK_LENGTH);
  const detail = boundedString(record.detail, MAX_DETAIL_LENGTH);
  return {
    engineId,
    engineName,
    engineShortName,
    action: normalizeAction(record.action),
    ...(task ? { task } : {}),
    ...(detail ? { detail } : {}),
    ...(record.screenshot === true ? { screenshot: true } : {})
  };
}
