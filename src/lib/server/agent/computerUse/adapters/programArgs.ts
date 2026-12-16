const MAX_TASK_LENGTH = 160;
const MAX_DETAIL_LENGTH = 600;
const MAX_LABEL_TASK_LENGTH = 72;

function asRecord(args: unknown): Record<string, unknown> {
  return args && typeof args === "object" && !Array.isArray(args)
    ? args as Record<string, unknown>
    : {};
}

function firstString(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function compactLine(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/^[-*]\s+/, "")
    .trim();
}

/** First meaningful line of a code program, without comments or blank lines. */
export function firstMeaningfulCodeLine(code: string): string {
  const lines = code.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("//") || line.startsWith("/*") || line.startsWith("*") || line.startsWith("#")) continue;
    return line;
  }
  return "";
}

export function truncateTask(value: string): string {
  const clean = compactLine(value);
  return clean.length > MAX_TASK_LENGTH ? `${clean.slice(0, MAX_TASK_LENGTH - 1)}…` : clean;
}

export function truncateDetail(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= MAX_DETAIL_LENGTH) return trimmed;
  return `${trimmed.slice(0, MAX_DETAIL_LENGTH - 1)}…`;
}

export function truncateLabelTask(value: string): string {
  const clean = compactLine(value);
  return clean.length > MAX_LABEL_TASK_LENGTH ? `${clean.slice(0, MAX_LABEL_TASK_LENGTH - 1)}…` : clean;
}

/**
 * Extracts a human summary and a bounded code preview from common program-style
 * Computer Use tool arguments. Providers may prefer explicit description fields;
 * the preview falls back to the first meaningful line of the program.
 */
export function describeProgramArgs(
  args: unknown,
  options: {
    descriptionKeys?: readonly string[];
    codeKeys?: readonly string[];
  } = {}
): { task?: string; detail?: string } {
  const record = asRecord(args);
  const description = firstString(record, options.descriptionKeys ?? ["description", "title", "label", "task", "summary", "prompt"]);
  const code = firstString(record, options.codeKeys ?? ["code", "script", "program", "js", "completion_summary"]);
  const firstLine = code ? firstMeaningfulCodeLine(code) : "";
  const taskSource = description || firstLine;
  const task = taskSource ? truncateTask(taskSource) : undefined;
  const detail = code ? truncateDetail(code) : undefined;
  return {
    ...(task ? { task } : {}),
    ...(detail ? { detail } : {})
  };
}
