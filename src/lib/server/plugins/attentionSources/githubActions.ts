import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AttentionItem } from "$lib/server/app/attentionPolicy.js";
import type { AttentionSourceState } from "./types.js";
import type { GithubActionsRun } from "./types.js";

const execFileAsync = promisify(execFile);
const GITHUB_API_BASE = "https://api.github.com";
const RUNS_PER_POLL = 30;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export interface GithubActionsDeps {
  execFileImpl?: (file: string, args: string[], options: { timeout: number; maxBuffer: number; encoding: "utf8" }) => Promise<{ stdout: string; stderr: string }>;
  fetchImpl?: typeof fetch;
  token?: string;
  apiBaseUrl?: string;
  timeoutMs?: number;
}

const defaultExecFile: NonNullable<GithubActionsDeps["execFileImpl"]> = async (file, args, options) => {
  const result = await execFileAsync(file, [...args], options);
  return { stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? "") };
};

function sanitizeError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error ?? "Unknown error");
  return text.slice(0, 240).replace(/\bgh[pousr]_[A-Za-z0-9]+\b/g, "<redacted>");
}

export async function fetchGithubActionsRuns(
  repo: string,
  deps: GithubActionsDeps = {}
): Promise<GithubActionsRun[]> {
  if (!REPO_PATTERN.test(repo)) throw new Error(`Invalid GitHub repository "${repo}".`);
  const [owner, name] = repo.split("/");
  const timeoutMs = deps.timeoutMs ?? 15_000;
  let raw: unknown;

  const token = (deps.token ?? "").trim();
  if (token) {
    const url = `${(deps.apiBaseUrl ?? GITHUB_API_BASE).replace(/\/+$/, "")}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/actions/runs?per_page=${RUNS_PER_POLL}`;
    const response = await (deps.fetchImpl ?? fetch)(url, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "Molibot-Attention-Digest",
        "X-GitHub-Api-Version": "2022-11-28"
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) throw new Error(`GitHub Actions API returned ${response.status}`);
    raw = await response.json();
  } else {
    const execImpl = deps.execFileImpl ?? defaultExecFile;
    const result = await execImpl("gh", [
      "api",
      `repos/${owner}/${name}/actions/runs?per_page=${RUNS_PER_POLL}`,
      "--jq",
      ".workflow_runs"
    ], { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, encoding: "utf8" });
    try {
      raw = JSON.parse(result.stdout.trim());
    } catch {
      throw new Error(`gh api returned invalid JSON: ${sanitizeError(result.stderr || result.stdout)}`);
    }
  }

  const items = (raw && typeof raw === "object" && Array.isArray((raw as { workflow_runs?: unknown }).workflow_runs)
    ? (raw as { workflow_runs: unknown[] }).workflow_runs
    : Array.isArray(raw) ? raw : []);
  return items.flatMap((entry): GithubActionsRun[] => {
    if (!entry || typeof entry !== "object") return [];
    const r = entry as Record<string, unknown>;
    const id = Number(r.id);
    if (!Number.isInteger(id) || id <= 0) return [];
    return [{
      id,
      name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : "Workflow",
      conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
      status: typeof r.status === "string" ? r.status : "",
      createdAt: typeof r.created_at === "string" ? r.created_at : new Date().toISOString(),
      htmlUrl: typeof r.html_url === "string" ? r.html_url : "",
      ...(typeof r.head_branch === "string" ? { headBranch: r.head_branch } : {}),
      ...(typeof r.event === "string" ? { event: r.event } : {})
    }];
  });
}

export interface GithubActionsPollInput {
  repos: readonly string[];
  onlyFailures: boolean;
  state: AttentionSourceState;
  deps?: GithubActionsDeps;
  now?: () => Date;
}

export interface GithubActionsPollResult {
  items: AttentionItem[];
  errors: string[];
}

/**
 * First poll establishes the cursor without replaying historical runs.
 * Later polls emit only new failed/cancelled runs (or all new runs when
 * `onlyFailures` is false). No model call is involved.
 */
export async function pollGithubActions(input: GithubActionsPollInput): Promise<GithubActionsPollResult> {
  const items: AttentionItem[] = [];
  const errors: string[] = [];
  const deps = input.deps ?? {};
  const now = (input.now?.() ?? new Date()).toISOString();

  for (const rawRepo of input.repos) {
    const repo = rawRepo.trim();
    if (!REPO_PATTERN.test(repo)) continue;
    try {
      const runs = await fetchGithubActionsRuns(repo, deps);
      const previous = Number(input.state.githubActions.lastRunIdByRepo[repo] ?? 0);
      const maxId = runs.reduce((max, run) => Math.max(max, run.id), 0);
      if (!maxId) continue;
      if (previous <= 0) {
        input.state.githubActions.lastRunIdByRepo[repo] = maxId;
        continue;
      }
      const fresh = runs.filter(run => run.id > previous).sort((a, b) => a.id - b.id);
      for (const run of fresh) {
        const failed = run.conclusion === "failure" || run.conclusion === "cancelled" || run.conclusion === "timed_out" || run.conclusion === "action_required";
        if (input.onlyFailures && !failed) continue;
        items.push({
          source: "github-actions",
          sourceKey: `gh-actions:${repo}:${run.id}`,
          title: `${repo} · ${run.name}${failed ? " 失败" : " 完成"}`,
          summary: [run.headBranch, run.event, run.htmlUrl].filter(Boolean).join(" · ").slice(0, 180),
          severity: failed ? "error" : "info",
          at: run.createdAt || now,
          refId: String(run.id)
        });
      }
      input.state.githubActions.lastRunIdByRepo[repo] = Math.max(previous, maxId);
    } catch (error) {
      errors.push(`${repo}: ${sanitizeError(error)}`);
    }
  }
  return { items, errors };
}
