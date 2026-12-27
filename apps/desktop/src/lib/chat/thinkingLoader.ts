/**
 * Pure rules behind ThinkingLoader, ported from affectUI's ThinkingLoader
 * (MIT, https://github.com/flohoeller/affectui/blob/main/components/thinking-loader.tsx).
 *
 * The component owns only the DOM/motion; the timer walk, label resolution and
 * done-label formatting live here so they can be tested without a DOM, and the
 * live chat passes a real status label instead of walking a made-up phase list.
 */

export type ThinkingDoneLabel = string | ((seconds: number) => string);

export const DEFAULT_THINKING_INTERVAL = 2200;

/** Empty or missing phase lists stay valid; entries are coerced to strings. */
export function normalizeThinkingPhases(phases: readonly unknown[] | undefined): string[] {
  if (!Array.isArray(phases)) return [];
  return phases.map((phase) => String(phase ?? ""));
}

/** 0 or NaN never spins a timer; tiny values are clamped so phases stay readable. */
export function normalizeThinkingInterval(interval: number | undefined): number {
  return typeof interval === "number" && Number.isFinite(interval) && interval > 0
    ? Math.max(interval, 200)
    : DEFAULT_THINKING_INTERVAL;
}

/** Next timer-driven step: holds the last phase unless `loop` is on. */
export function advanceThinkingStep(step: number, count: number, loop: boolean): number {
  if (count < 2) return 0;
  return step + 1 < count ? step + 1 : loop ? 0 : Math.max(0, Math.min(step, count - 1));
}

/** Clamps a controlled `phase` index (including NaN) into the list. */
export function thinkingPhaseIndex(phase: number | undefined, count: number): number {
  const max = Math.max(count - 1, 0);
  const wanted = typeof phase === "number" && Number.isFinite(phase) ? Math.floor(phase) : 0;
  return Math.min(Math.max(wanted, 0), max);
}

/** 75s reads "1m 15s", a long run "2h 05m" or "3d 4h". */
export function formatThoughtDuration(seconds: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${total % 60}s`;
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m`
    : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export interface ThinkingLabelInput {
  phases: readonly string[];
  /** Timer-driven step (uncontrolled). */
  step: number;
  /** Controlled index into `phases`; stops the walk. */
  phase?: number;
  /** Controlled label text; wins over `phases` / `phase`. */
  label?: string;
  done: boolean;
  doneLabel: ThinkingDoneLabel;
  /** Seconds since the loader started; read only once `done` is on. */
  elapsedSeconds: number;
}

export function resolveThinkingLabel(input: ThinkingLabelInput): string {
  if (input.done) {
    return typeof input.doneLabel === "function" ? input.doneLabel(input.elapsedSeconds) : input.doneLabel;
  }
  if (input.label !== undefined) return String(input.label ?? "");
  if (input.phases.length === 0) return "";
  const index = input.phase !== undefined && Number.isFinite(input.phase)
    ? thinkingPhaseIndex(input.phase, input.phases.length)
    : thinkingPhaseIndex(input.step, input.phases.length);
  return input.phases[index] ?? "";
}
