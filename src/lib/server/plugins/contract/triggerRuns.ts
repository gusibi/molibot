import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "$lib/server/app/env.js";
import { SYSTEM_TASK_BOTS_DIR, SYSTEM_TASK_OWNER_ID } from "$lib/server/agent/commands/taskChannels.js";
import { isValidPluginId, pluginDataDir } from "$lib/server/plugins/contract/paths.js";
import { getPluginConfigStore } from "$lib/server/plugins/contract/configStore.js";
import type { MolibotPluginManifest } from "$lib/server/plugins/contract/types.js";

const RUNS_FILENAME = "trigger-runs.json";
const MAX_STORED_RUNS = 50;
const MAX_ERROR_CHARS = 1000;

export type PluginTriggerRunSource = "schedule" | "manual" | "test";
export type PluginTriggerRunStatus = "ok" | "skipped" | "error";

export interface PluginTriggerRunRecord {
  id: string;
  pluginId: string;
  action: string;
  source: PluginTriggerRunSource;
  status: PluginTriggerRunStatus;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  scanned?: number;
  matched?: number;
  created?: number;
  skippedExisting?: number;
  newCount?: number;
  reason?: string;
  error?: string;
}

export interface PluginTriggerScheduleInfo {
  enabled: boolean;
  schedule?: string;
  timezone?: string;
  lastTriggeredAt?: string;
  runCount?: number;
  lastError?: string;
}

function runsFilePath(pluginId: string, overrideDataDir?: string): string | null {
  if (!isValidPluginId(pluginId)) return null;
  const dir = overrideDataDir ?? pluginDataDir(pluginId);
  if (!dir) return null;
  return path.join(dir, RUNS_FILENAME);
}

function readAllRuns(filePath: string): PluginTriggerRunRecord[] {
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return Array.isArray(raw) ? raw.filter((item) => item && typeof item === "object") : [];
  } catch {
    return [];
  }
}

export function readPluginTriggerRuns(
  pluginId: string,
  limit = 20,
  overrideDataDir?: string
): PluginTriggerRunRecord[] {
  const filePath = runsFilePath(pluginId, overrideDataDir);
  if (!filePath) return [];
  const all = readAllRuns(filePath);
  return all.slice(0, Math.max(0, limit));
}

export function appendPluginTriggerRun(
  input: Omit<PluginTriggerRunRecord, "id">,
  overrideDataDir?: string
): PluginTriggerRunRecord | null {
  const filePath = runsFilePath(input.pluginId, overrideDataDir);
  if (!filePath) return null;
  const record: PluginTriggerRunRecord = {
    id: randomUUID(),
    ...input,
    ...(typeof input.error === "string" && input.error.length > MAX_ERROR_CHARS
      ? { error: `${input.error.slice(0, MAX_ERROR_CHARS)}…` }
      : {})
  };
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const existing = readAllRuns(filePath);
    const next = [record, ...existing].slice(0, MAX_STORED_RUNS);
    const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    fs.renameSync(tmpPath, filePath);
    return record;
  } catch {
    return null;
  }
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function summarizeTriggerActionResult(result: unknown): {
  status: PluginTriggerRunStatus;
  scanned?: number;
  matched?: number;
  created?: number;
  skippedExisting?: number;
  newCount?: number;
  reason?: string;
  error?: string;
} {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return { status: "ok" };
  }
  const obj = result as Record<string, unknown>;
  const rawStatus = obj.status;
  const status: PluginTriggerRunStatus =
    rawStatus === "skipped" || rawStatus === "error" || rawStatus === "ok"
      ? rawStatus
      : "ok";
  const scanned = finiteNumber(obj.scanned);
  const matched = finiteNumber(obj.matched);
  const created = finiteNumber(obj.created);
  const skippedExisting = finiteNumber(obj.skippedExisting);
  const newCount = finiteNumber(obj.newCount);
  const reason = typeof obj.reason === "string" && obj.reason.trim() ? obj.reason.trim() : undefined;
  const error = typeof obj.error === "string" && obj.error.trim() ? obj.error.trim() : undefined;
  return {
    status,
    ...(scanned !== undefined ? { scanned } : {}),
    ...(matched !== undefined ? { matched } : {}),
    ...(created !== undefined ? { created } : {}),
    ...(skippedExisting !== undefined ? { skippedExisting } : {}),
    ...(newCount !== undefined ? { newCount } : {}),
    ...(reason ? { reason } : {}),
    ...(error ? { error } : {})
  };
}

export const MIN_TRIGGER_TIMEOUT_MS = 1_000;
export const MAX_TRIGGER_TIMEOUT_MS = 300_000;

/**
 * Resolves the effective execution timeout (in ms) for a trigger plugin action,
 * preferring an optional `input` override (for unsaved test runs), then the
 * persisted config key `trigger.timeoutConfigKey` (in seconds), then
 * `trigger.timeoutMs`.
 */
export function resolvePluginTriggerTimeoutMs(
  manifest: MolibotPluginManifest | undefined,
  input?: unknown
): number | undefined {
  const trigger = manifest?.trigger;
  if (!trigger) return undefined;
  const key = trigger.timeoutConfigKey;
  if (key) {
    const inputObj = input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : undefined;
    const rawFromInput = inputObj ? inputObj[key] : undefined;
    if (typeof rawFromInput === "number" && Number.isFinite(rawFromInput) && rawFromInput > 0) {
      return Math.min(MAX_TRIGGER_TIMEOUT_MS, Math.max(MIN_TRIGGER_TIMEOUT_MS, Math.round(rawFromInput * 1000)));
    }
    const cfg = getPluginConfigStore().readConfig(manifest.id, manifest.config.schemaVersion);
    if (cfg.status === "ok") {
      const rawFromConfig = cfg.values[key];
      if (typeof rawFromConfig === "number" && Number.isFinite(rawFromConfig) && rawFromConfig > 0) {
        return Math.min(MAX_TRIGGER_TIMEOUT_MS, Math.max(MIN_TRIGGER_TIMEOUT_MS, Math.round(rawFromConfig * 1000)));
      }
    }
  }
  return trigger.timeoutMs;
}

export function readPluginTriggerScheduleInfo(pluginId: string): PluginTriggerScheduleInfo | null {
  if (!isValidPluginId(pluginId)) return null;
  const eventPath = path.join(
    path.resolve(config.dataDir),
    SYSTEM_TASK_BOTS_DIR,
    SYSTEM_TASK_OWNER_ID,
    "events",
    `plugin-trigger-${pluginId}.json`
  );
  if (!fs.existsSync(eventPath)) {
    return { enabled: false };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(eventPath, "utf8")) as Record<string, any>;
    return {
      enabled: parsed.enabled === true,
      ...(typeof parsed.schedule === "string" ? { schedule: parsed.schedule } : {}),
      ...(typeof parsed.timezone === "string" ? { timezone: parsed.timezone } : {}),
      ...(typeof parsed.status?.lastTriggeredAt === "string" ? { lastTriggeredAt: parsed.status.lastTriggeredAt } : {}),
      ...(typeof parsed.status?.runCount === "number" ? { runCount: parsed.status.runCount } : {}),
      ...(typeof parsed.status?.lastError === "string" && parsed.status.lastError ? { lastError: parsed.status.lastError } : {})
    };
  } catch {
    return { enabled: false };
  }
}
