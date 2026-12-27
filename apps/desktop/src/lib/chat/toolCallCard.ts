import type { DesktopConversationActivity } from "@molibot/desktop-contract";
import { activityToolName } from "./activityView";

/**
 * Pure display helpers for the Tool Call Card (ported from affectUI's
 * ToolCallCard, MIT). The card itself renders live state; everything that can
 * be decided from the activity alone lives here so the timer and naming rules
 * are covered by unit tests.
 */

/** Minutes and up share one representation; under a minute keeps a tenth for the live timer. */
function formatLongDuration(ms: number): string {
  const seconds = Math.floor(ms / 1_000);
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
  const hours = Math.floor(seconds / 3_600);
  if (hours < 24) return `${hours}h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/**
 * affectUI's timer scale: a live call always shows tenths under a minute
 * ("0.4s"); a finished one drops to whole milliseconds when it took under a
 * second ("400ms"), then joins the same "12.3s / 2m 05s / 3h 12m / 2d 4h" ladder.
 */
export function formatToolCallDuration(ms: number, live: boolean): string {
  const value = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (!live && value < 1_000) return `${Math.max(1, Math.round(value))}ms`;
  if (value < 60_000) return `${(Math.floor(value / 100) / 10).toFixed(1)}s`;
  return formatLongDuration(value);
}

/** Final duration: the recorded value first, then the start/finish timestamps. */
export function activityDurationMs(activity: Pick<DesktopConversationActivity, "durationMs" | "startedAt" | "finishedAt">): number | undefined {
  if (typeof activity.durationMs === "number" && Number.isFinite(activity.durationMs)) return Math.max(0, activity.durationMs);
  if (activity.startedAt && activity.finishedAt) {
    const start = Date.parse(activity.startedAt);
    const finish = Date.parse(activity.finishedAt);
    if (Number.isFinite(start) && Number.isFinite(finish)) return Math.max(0, finish - start);
  }
  return undefined;
}

/**
 * The tool id shown in mono. Notes are prose, not calls, so they carry no
 * name; subagent activities carry a generated key, so use the declared tool
 * id or the generic kind instead of the key.
 */
export function toolCallName(activity: Pick<DesktopConversationActivity, "kind" | "tool" | "key">): string {
  if (activity.kind === "note") return "";
  if (activity.kind === "subagent") return activity.tool?.trim() || "subagent";
  return activityToolName(activity);
}

/** The human label is the card's summary; a label that only repeats the tool id adds nothing. */
export function toolCallSummary(activity: Pick<DesktopConversationActivity, "label">, name: string): string {
  const label = activity.label?.trim() ?? "";
  if (!label) return "";
  return name && label.toLowerCase() === name.toLowerCase() ? "" : label;
}
