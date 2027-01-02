import type { AttentionDigestSettings } from "$lib/server/settings/schema.js";
import { formatIsoInTimeZone, localDateKeyInTimeZone, normalizeTimeZone } from "$lib/server/time.js";

export type AttentionSeverity = "info" | "warn" | "error";
export type AttentionSource = "task" | "system" | "github-actions" | "mail";
export type AttentionDecisionReason = "allow" | "disabled" | "quiet_hours" | "daily_cap" | "source_cooldown";

export interface AttentionItem {
  source: AttentionSource;
  /** Stable identity for de-duplication and 24h per-source cooldown. */
  sourceKey: string;
  title: string;
  summary: string;
  severity: AttentionSeverity;
  at: string;
  refId?: string;
  sessionId?: string;
  projectId?: string;
  taskId?: string;
}

export interface AttentionDeliveryContext {
  now: Date;
  timezone: string;
  policy: AttentionDigestSettings;
  /** Conditional attention notifications already delivered on this local date. */
  deliveriesToday: number;
  /** Last delivery time per source key. */
  lastDeliveredAt: ReadonlyMap<string, string>;
  sourceKey: string;
}

export interface AttentionDeliveryDecision {
  allow: boolean;
  reason: AttentionDecisionReason;
  localDate: string;
}

function localHour(date: Date, timezone: string): number {
  const iso = formatIsoInTimeZone(date, normalizeTimeZone(timezone));
  return Number(iso.slice(11, 13));
}

export interface AttentionDigestWindow {
  /** Stable daily key (local date of the active window's end). */
  key: string;
  /** Previous quiet-hours start (e.g. yesterday 22:00). */
  start: Date;
  /** Current quiet-hours start (e.g. today 22:00). */
  end: Date;
}

/**
 * Digest windows run from quiet-hours start to quiet-hours start, and are
 * labelled by the active day that ends them. Items produced during quiet hours
 * (22:00–09:00) therefore belong to the next morning's digest instead of being
 * dropped when the quiet window ends.
 */
export function digestWindow(now: Date, timezone: string, quietHoursStartHour: number): AttentionDigestWindow {
  const iso = formatIsoInTimeZone(now, normalizeTimeZone(timezone));
  const hour = Number(iso.slice(11, 13));
  const minute = Number(iso.slice(14, 16));
  const startHour = Math.max(0, Math.min(23, quietHoursStartHour));
  const minutesSinceStart = hour >= startHour
    ? (hour - startHour) * 60 + minute
    : (hour + 24 - startHour) * 60 + minute;
  const start = new Date(now.getTime() - minutesSinceStart * 60_000);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { key: localDateKeyInTimeZone(end, normalizeTimeZone(timezone)), start, end };
}

/** [start, end) in the configured timezone; start === end disables quiet hours. */
export function isInQuietHours(
  now: Date,
  timezone: string,
  startHour: number,
  endHour: number
): boolean {
  if (startHour === endHour) return false;
  const hour = localHour(now, timezone);
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function evaluateConditionalAttention(input: AttentionDeliveryContext): AttentionDeliveryDecision {
  const localDate = localDateKeyInTimeZone(input.now, normalizeTimeZone(input.timezone));
  if (!input.policy.enabled) return { allow: false, reason: "disabled", localDate };
  if (isInQuietHours(input.now, input.timezone, input.policy.quietHoursStart, input.policy.quietHoursEnd)) {
    return { allow: false, reason: "quiet_hours", localDate };
  }
  if (input.deliveriesToday >= input.policy.maxConditionalPerDay) {
    return { allow: false, reason: "daily_cap", localDate };
  }
  const last = input.lastDeliveredAt.get(input.sourceKey);
  const cooldownMs = input.policy.sourceCooldownHours * 60 * 60 * 1000;
  if (last && cooldownMs > 0) {
    const lastMs = Date.parse(last);
    if (Number.isFinite(lastMs) && input.now.getTime() - lastMs < cooldownMs) {
      return { allow: false, reason: "source_cooldown", localDate };
    }
  }
  return { allow: true, reason: "allow", localDate };
}

/** Explicit attention signals in a task's own answer, never in its instruction. */
const RESULT_ATTENTION_MARKERS =
  /(需要(?:你|我|关注|确认|处理|决定|介入|审批)|待(?:确认|处理|决定|审批|跟进)|异常|失败|报错|阻塞|预警|风险|未通过|超时|告警|action required|needs? (?:your )?(?:attention|review|decision)|failed|blocked|alert|warning)/i;

const NEGATED_ATTENTION_PHRASES =
  /(?:无|没有|未发现|未出现|暂无)(?:发现)?(?:明显|新的|任何)?(?:需要(?:你|我)?(?:关注|处理|确认|介入)?的)?(?:异常|失败|报错|阻塞|风险|预警|告警|问题)|\bno\s+(?:failures?|errors?|issues?|alerts?|blockers?)\b/gi;

export interface TaskAttentionClassification {
  worthAttention: boolean;
  severity: AttentionSeverity;
  reason: "error" | "structured_signal" | "result_marker" | "silent";
}

/**
 * Deterministic, zero-model salience filter for scheduled-task outcomes.
 * Routine all-zero success stays silent; only real failures, structured
 * side effects and explicit attention markers in the answer surface.
 */
export function classifyTaskAttention(input: {
  status: "success" | "error";
  error?: string;
  resultText?: string;
  structuredSignals?: number;
}): TaskAttentionClassification {
  if (input.status === "error") {
    return { worthAttention: true, severity: "error", reason: "error" };
  }
  if ((input.structuredSignals ?? 0) > 0) {
    return { worthAttention: true, severity: "info", reason: "structured_signal" };
  }
  const cleanedResult = input.resultText?.replace(NEGATED_ATTENTION_PHRASES, " ");
  if (cleanedResult && RESULT_ATTENTION_MARKERS.test(cleanedResult)) {
    return { worthAttention: true, severity: "warn", reason: "result_marker" };
  }
  return { worthAttention: false, severity: "info", reason: "silent" };
}

/** Never show the `[EVENT:...]` runtime envelope or raw instruction as a title. */
export function attentionTitleFromInstruction(text: string, fallback = "自动任务"): string {
  const envelope = /^\[EVENT:[^\]\n]*\]\s*/i;
  const stripped = String(text ?? "").replace(envelope, "").replace(/\s+/g, " ").trim();
  if (!stripped) return fallback;
  return [...stripped].slice(0, 60).join("") + (stripped.length > 60 ? "…" : "");
}

export function summarizeAttentionText(text: string, maxLen = 180): string {
  const cleaned = String(text ?? "").replace(/^\[EVENT:[^\]\n]*\]\s*/i, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return [...cleaned].slice(0, maxLen).join("") + (cleaned.length > maxLen ? "…" : "");
}
