import type { Translation } from "../i18n";

/**
 * Watched events reach a conversation as a user message wrapped in a scheduler
 * envelope: `[EVENT:<file>.json:<kind>:<slot>] <instruction>`. The envelope is
 * runtime bookkeeping — it names a JSON file and a trigger slot — so no surface
 * may render it as if the owner had typed it.
 */
const EVENT_ENVELOPE = /^\[EVENT:([^\]\n]*)\]\s*([\s\S]*)$/i;

export interface EventPrompt {
  /** Watched-event file name, e.g. `task-1797056346469-hx150k.json`. */
  filename: string;
  /** Trigger kind recorded by the scheduler: `one-shot`, `periodic`, … */
  kind: string;
  /** Cron expression or ISO trigger slot; empty when the envelope omits it. */
  schedule: string;
  /** The instruction the scheduler delivered. */
  text: string;
}

export function parseEventPrompt(content: string): EventPrompt | null {
  const match = EVENT_ENVELOPE.exec(content.trimStart());
  if (!match) return null;
  const [filename = "", kind = "", ...schedule] = match[1].split(":");
  return {
    filename: filename.trim(),
    kind: kind.trim(),
    schedule: schedule.join(":").trim(),
    text: match[2].trim()
  };
}

export function isEventPrompt(content: string): boolean {
  return EVENT_ENVELOPE.test(content.trimStart());
}

/**
 * A headline safe to show for a running task. Event prompts collapse to the
 * background-task label because their instruction is automation internals, not
 * a sentence the owner wrote in chat.
 */
export function taskHeadline(preview: string | undefined, copy: Translation): string {
  const clean = (preview ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (parseEventPrompt(clean)) return copy.homeRunningTask;
  return clean.length > 64 ? `${clean.slice(0, 62).trimEnd()}…` : clean;
}

/**
 * Names the trigger family on the card. A one-shot event fires once at a given
 * moment, so calling it a scheduled task overpromises a repeating job; only a
 * periodic event is a scheduled task.
 */
export function eventKindEyebrow(kind: string, copy: Translation): string {
  if (kind === "periodic") return copy.homeScheduledTask;
  if (kind === "one-shot") return copy.homeOneShotTask;
  return copy.homeAutomatedTask;
}
