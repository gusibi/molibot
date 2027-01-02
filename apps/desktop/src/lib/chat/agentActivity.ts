import type { DesktopAgentActionStepItem, DesktopAgentActivityItem } from "@molibot/desktop-contract";
import type { Translation } from "../i18n";

/**
 * Human-facing activity status for an agent row. Idle (and not-yet-loaded)
 * agents return "" on purpose: a standing-by agent is the normal picture, so
 * labelling every row with it is noise. Only states that need attention
 * (working / completed / failed / disabled) produce text.
 */
export function agentActivityLabel(enabled: boolean, activity: DesktopAgentActivityItem | undefined, ready: boolean, copy: Translation): string {
  if (!enabled) return copy.agentStudioOffDuty;
  if (!ready) return "";
  if (activity?.status === "working") return copy.agentStudioWorking;
  if (activity?.status === "error") return copy.agentStudioFailed;
  if (activity?.status === "completed") return copy.agentStudioCompleted;
  return "";
}

/** How long a single live action may run before the UI suggests it may be stuck. */
export const AGENT_STEP_SLOW_MS = 120_000;

/** Human label for the action a live run is currently executing. */
export function agentActionLabel(action: DesktopAgentActionStepItem | null | undefined, copy: Translation): string {
  if (!action) return "";
  if (action.kind === "approval") return action.status === "waiting" ? copy.waitingApproval : copy.approvalTitle;
  if (action.kind === "subagent_task") return copy.progressDelegate;
  if (action.kind === "model_call") return copy.progressThinking;
  if (action.kind === "skill_usage") return copy.progressTool;
  const tool = action.name.trim().toLowerCase();
  if (tool === "bash") return copy.progressCommand;
  if (tool === "read" || tool === "read_file" || tool === "readfile") return copy.progressRead;
  if (tool === "write" || tool === "edit" || tool === "apply_patch" || tool === "write_file" || tool === "edit_file") return copy.progressWrite;
  if (tool.includes("search") || tool.includes("find") || tool === "grep" || tool === "glob") return copy.progressSearch;
  return copy.progressTool;
}

/** Elapsed duration wording shared by the home card and MOMO task surfaces. */
export function agentElapsedLabel(ms: number, copy: Translation): string {
  if (!Number.isFinite(ms) || ms < 60_000) {
    return copy.handoverElapsedSeconds.replace("{count}", String(Math.max(1, Math.round(ms / 1000))));
  }
  if (ms < 3_600_000) {
    return copy.handoverElapsedMinutes.replace("{count}", String(Math.max(1, Math.round(ms / 60_000))));
  }
  return copy.handoverElapsedHours.replace("{count}", String(Math.max(1, Math.round(ms / 3_600_000))));
}

/** Whether the live run's current step has been running long enough to look stuck. */
export function agentStepIsSlow(startedAt: string | undefined, nowMs: number): boolean {
  const started = Date.parse(String(startedAt ?? ""));
  return Number.isFinite(started) && nowMs - started >= AGENT_STEP_SLOW_MS;
}
