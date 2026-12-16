import type { DesktopBackgroundJobItem } from "@molibot/desktop-contract";
import type { Translation } from "../i18n";

export type BackgroundJobFilter = "all" | "active" | "finished";

export const BACKGROUND_JOB_STATUS_KEYS: Record<
  DesktopBackgroundJobItem["status"],
  keyof Translation
> = {
  starting: "backgroundJobsStatusStarting",
  running: "backgroundJobsStatusRunning",
  completed: "backgroundJobsStatusCompleted",
  failed: "backgroundJobsStatusFailed",
  killed: "backgroundJobsStatusKilled",
  unknown: "backgroundJobsStatusUnknown"
};

export function isBackgroundJobActive(
  status: DesktopBackgroundJobItem["status"]
): boolean {
  return status === "starting" || status === "running";
}

export function summarizeBackgroundJobs(items: readonly DesktopBackgroundJobItem[]): {
  total: number;
  active: number;
  finished: number;
} {
  const active = items.filter((item) => isBackgroundJobActive(item.status)).length;
  return { total: items.length, active, finished: items.length - active };
}

export function filterBackgroundJobs(
  items: readonly DesktopBackgroundJobItem[],
  filter: BackgroundJobFilter,
  query = ""
): DesktopBackgroundJobItem[] {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    const active = isBackgroundJobActive(item.status);
    if (filter === "active" && !active) return false;
    if (filter === "finished" && active) return false;
    if (!needle) return true;
    return [
      item.command,
      item.cwd,
      item.sessionTitle,
      item.sessionId,
      item.id,
      item.pid === null ? "" : String(item.pid)
    ].some((value) => value.toLowerCase().includes(needle));
  });
}

export function backgroundJobDurationMs(
  job: Pick<DesktopBackgroundJobItem, "startedAt" | "finishedAt">
): number {
  if (!job.finishedAt) return 0;
  const started = Date.parse(job.startedAt);
  const finished = Date.parse(job.finishedAt);
  if (!Number.isFinite(started) || !Number.isFinite(finished)) return 0;
  return Math.max(0, finished - started);
}

export interface BackgroundJobLogProgress {
  percent: number;
  total: string;
  received: string;
  speed: string;
  remaining: string;
}

export interface BackgroundJobLogView {
  text: string;
  progress: BackgroundJobLogProgress | null;
}

const ANSI_ESCAPE_PATTERN = new RegExp(
  "[\\u001b\\u009b][[\\]()#;?]*(?:(?:(?:[a-zA-Z\\d]*(?:;[-a-zA-Z\\d\\/#&.:=?%@~_]+)*)?\\u0007)|(?:(?:\\d{1,4}(?:;\\d{0,4})*)?[\\dA-PR-TZcf-nq-uy=><~]))",
  "g"
);
const CURL_PROGRESS_PATTERN = /^\s*(\d{1,3})\s+(\S+)\s+(\d{1,3})\s+(\S+)\s+(\d{1,3})\s+(\S+)\s+(\S+)\s+(\S+)\s+(--:--:--|\d+:\d{2}:\d{2})\s+(--:--:--|\d+:\d{2}:\d{2})\s+(--:--:--|\d+:\d{2}:\d{2})\s+(\S+)\s*$/;
const CURL_PROGRESS_HEADER = /^\s*% Total\s+% Received\s+% Xferd/;
const CURL_PROGRESS_SUBHEADER = /^\s*(?:Dload\s+Upload\s+)?(?:Total\s+Spent\s+Left\s+Speed|Average Speed.*)$/;

function normalizeTerminalOutput(raw: string): string {
  const text = raw
    .replace(/\r\n/g, "\n")
    .replace(ANSI_ESCAPE_PATTERN, "");
  const lines: string[] = [];
  let current = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\n") {
      lines.push(current);
      current = "";
    } else if (char === "\r") {
      if (index === text.length - 1 || text[index + 1] === "\n") continue;
      current = "";
    } else if (char === "\b") {
      current = current.slice(0, -1);
    } else if (char >= " " || char === "\t") {
      current += char;
    }
  }
  lines.push(current);
  return lines.join("\n");
}

function parseCurlProgressLine(line: string): BackgroundJobLogProgress | null {
  const match = line.match(CURL_PROGRESS_PATTERN);
  if (!match) return null;
  const percent = Number(match[1]);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  const receivedPercent = Number(match[3]);
  const uploadPercent = Number(match[5]);
  if (
    !Number.isFinite(receivedPercent) ||
    receivedPercent < 0 ||
    receivedPercent > 100 ||
    !Number.isFinite(uploadPercent) ||
    uploadPercent < 0 ||
    uploadPercent > 100
  )
    return null;
  const validSpeed = (value: string | undefined): string => {
    if (!value || value === "--" || value === "0") return "";
    return value;
  };
  const speed = validSpeed(match[12]) || validSpeed(match[7]);
  const remaining = match[11] === "--:--:--" || percent >= 100 ? "" : match[11];
  return {
    percent,
    total: match[2],
    received: match[4],
    speed,
    remaining
  };
}

/** Turns raw terminal output into readable log text plus transfer progress. */
export function formatBackgroundJobLog(raw: string): BackgroundJobLogView {
  if (!raw) return { text: "", progress: null };
  const lines = normalizeTerminalOutput(raw).split("\n");
  const visible: string[] = [];
  let progress: BackgroundJobLogProgress | null = null;
  for (const line of lines) {
    if (CURL_PROGRESS_HEADER.test(line) || CURL_PROGRESS_SUBHEADER.test(line)) continue;
    const parsed = parseCurlProgressLine(line);
    if (parsed) {
      progress = parsed;
      continue;
    }
    visible.push(line);
  }
  const text = visible
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
    .replace(/\n{3,}/g, "\n\n");
  return { text, progress };
}
