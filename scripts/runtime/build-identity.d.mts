export interface SourceRevision {
  gitSha: string;
  dirty: boolean;
  buildId: string;
}

export function composeBuildId(gitSha: string, dirty: boolean): string;
export function readSourceRevision(cwd: string): SourceRevision;
export function newestSourceMtimeMs(root: string): number | null;
export function compareRunningBuild(input: {
  health: { buildId?: string; gitSha?: string; builtAt?: string | null; sourceStale?: boolean };
  source: SourceRevision;
  newestSourceMtimeMs: number | null;
}): { fresh: boolean; issues: string[] };
