import { writable } from "svelte/store";

export type ActivityInspectorTab = "subagents" | "jobs";

export type ActivitySubagentsSummary = {
  total: number;
  working: number;
  completed: number;
  failed: number;
  names: string[];
};

export type ActivityJobsSummary = {
  total: number;
  active: number;
  completed: number;
  failed: number;
};

export type BackgroundJobsHeaderState = {
  visible: boolean;
  label: string;
  activeCount: number;
  subagents: ActivitySubagentsSummary;
  jobs: ActivityJobsSummary;
  inspectorOpen: boolean;
  onOpenTab: ((tab: ActivityInspectorTab) => void) | null;
  onOpenAllJobs: (() => void) | null;
};

export const EMPTY_BACKGROUND_JOBS_HEADER: BackgroundJobsHeaderState = {
  visible: false,
  label: "",
  activeCount: 0,
  subagents: { total: 0, working: 0, completed: 0, failed: 0, names: [] },
  jobs: { total: 0, active: 0, completed: 0, failed: 0 },
  inspectorOpen: false,
  onOpenTab: null,
  onOpenAllJobs: null
};

export const backgroundJobsHeader = writable<BackgroundJobsHeaderState>(EMPTY_BACKGROUND_JOBS_HEADER);

const EMBLEM_TONES = ["accent", "online", "purple", "warning"] as const;
export type ActivityEmblemTone = (typeof EMBLEM_TONES)[number];

/** Stable semantic tone derived from a subagent's display name. */
export function subagentEmblemTone(name: string): ActivityEmblemTone {
  const input = String(name ?? "").trim();
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return EMBLEM_TONES[hash % EMBLEM_TONES.length];
}
