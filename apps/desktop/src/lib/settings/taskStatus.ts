export interface TaskStatusInput {
  type: "one-shot" | "periodic" | "immediate";
  status: string;
  enabled: boolean;
  active?: boolean;
  lastRun?: { status: string } | null;
}

export interface TaskStatusRuntimeFlags {
  running: boolean;
  starting: boolean;
}

export interface TaskStatusLabels {
  running: string;
  starting: string;
  paused: string;
  enabled: string;
  idle: string;
  neverRunYet: string;
  reminderPending: string;
  reminderReminded: string;
  nextUp: string;
  relativeSoon: string;
  relativeInMinutes: string;
  relativeInHours: string;
  relativeInDays: string;
  fallbackStatus: (status: string) => string;
  executionStatus: (status: string) => string;
}

/**
 * Formats relative time until a future scheduled run.
 * Only intended for non-running upcoming occurrences; running/starting tasks
 * are handled by `resolveAgendaSlotBadge` / `resolveNextUpDisplay`.
 */
export function formatRelativeUntilTarget(
  target: Date,
  fromDate: Date,
  labels: Pick<TaskStatusLabels, "relativeSoon" | "relativeInMinutes" | "relativeInHours" | "relativeInDays">
): string {
  const diffMs = target.getTime() - fromDate.getTime();
  if (diffMs <= 60_000) return labels.relativeSoon;
  const diffMinutes = Math.round(diffMs / 60_000);
  if (diffMinutes < 60) {
    return labels.relativeInMinutes.replace("{count}", String(Math.max(1, diffMinutes)));
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 36) {
    return labels.relativeInHours.replace("{count}", String(diffHours));
  }
  const diffDays = Math.max(1, Math.round(diffHours / 24));
  return labels.relativeInDays.replace("{count}", String(diffDays));
}

/**
 * Single source of truth for a task's primary status label (left list row,
 * detail header, and one-shot status). Live execution state (`starting` /
 * `running`) always takes precedence over static reminder/schedule states.
 */
export function resolvePrimaryTaskStatusText(
  task: TaskStatusInput,
  flags: TaskStatusRuntimeFlags,
  labels: TaskStatusLabels
): string {
  if (flags.starting) return labels.starting;
  if (flags.running || task.active) return labels.running;

  if (task.type === "one-shot") {
    if (task.status === "completed") return labels.reminderReminded;
    if (task.status === "error" || task.status === "skipped") {
      return labels.fallbackStatus(task.status);
    }
    return labels.reminderPending;
  }

  if (!task.enabled) return labels.paused;
  return task.lastRun ? labels.executionStatus(task.lastRun.status) : labels.neverRunYet;
}

/**
 * Single source of truth for the "Current run" fact row in the detail panel.
 */
export function resolveCurrentRunStatusText(
  task: TaskStatusInput,
  flags: TaskStatusRuntimeFlags,
  labels: TaskStatusLabels
): string {
  if (flags.starting) return labels.starting;
  if (flags.running || task.active) return labels.running;
  if (task.type === "one-shot") {
    return task.status === "completed" ? labels.reminderReminded : labels.reminderPending;
  }
  return labels.idle;
}

export interface NextUpDisplayState {
  badgeText: string;
  tone: "running" | "starting" | "upcoming";
  /** Empty when redundant with the left badge (e.g. already running or due within 1 min). */
  countdownText: string;
}

/**
 * Single source of truth for the top "Next up / Running" banner in the agenda.
 * Never shows conflicting labels (like "即将执行" + "即将触发") or calls an
 * actively running task "upcoming".
 */
export function resolveNextUpDisplay(
  at: Date,
  fromDate: Date,
  flags: TaskStatusRuntimeFlags,
  labels: TaskStatusLabels
): NextUpDisplayState {
  if (flags.starting) {
    return { badgeText: labels.starting, tone: "starting", countdownText: "" };
  }
  if (flags.running) {
    return { badgeText: labels.running, tone: "running", countdownText: "" };
  }
  const relative = formatRelativeUntilTarget(at, fromDate, labels);
  const redundant = relative === labels.nextUp || relative === labels.relativeSoon;
  return {
    badgeText: labels.nextUp,
    tone: "upcoming",
    countdownText: redundant ? "" : relative
  };
}

export interface AgendaSlotBadgeState {
  text: string;
  tone: "running" | "starting" | "paused" | "next" | "scheduled";
}

/**
 * Single source of truth for each agenda timeline row's trailing status pill.
 */
export function resolveAgendaSlotBadge(
  task: Pick<TaskStatusInput, "enabled" | "active">,
  at: Date,
  fromDate: Date,
  isNextUp: boolean,
  flags: TaskStatusRuntimeFlags,
  labels: TaskStatusLabels
): AgendaSlotBadgeState {
  if (flags.starting) {
    return { text: labels.starting, tone: "starting" };
  }
  if (flags.running || task.active) {
    return { text: labels.running, tone: "running" };
  }
  if (!task.enabled) {
    return { text: labels.paused, tone: "paused" };
  }
  return {
    text: formatRelativeUntilTarget(at, fromDate, labels),
    tone: isNextUp ? "next" : "scheduled"
  };
}
