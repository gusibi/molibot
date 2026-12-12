import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  isValidGithubRepo,
  type GithubAuthCheckResult,
  type GithubIssueLabelEvent,
  type GithubIssueRecord
} from "$lib/server/plugins/githubIssues/types.js";

const execFileAsync = promisify(execFile);
const GITHUB_API_BASE = "https://api.github.com";
const DEFAULT_TIMEOUT_MS = 20_000;

export type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: { timeout?: number; maxBuffer?: number }
) => Promise<{ stdout: string; stderr: string }>;

export interface GithubClientDeps {
  fetchImpl?: typeof fetch;
  execFileImpl?: ExecFileFn;
  apiBaseUrl?: string;
  timeoutMs?: number;
}

const defaultExecFile: ExecFileFn = async (file, args, options) => {
  const result = await execFileAsync(file, [...args], {
    timeout: options.timeout ?? DEFAULT_TIMEOUT_MS,
    maxBuffer: options.maxBuffer ?? 4 * 1024 * 1024,
    encoding: "utf8"
  });
  return {
    stdout: String(result.stdout ?? ""),
    stderr: String(result.stderr ?? "")
  };
};

function sanitizeErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error ?? "Unknown error");
}

function githubApiHeaders(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "Molibot-GitHub-Issues-Plugin",
    "X-GitHub-Api-Version": "2022-11-28"
  };
}

/**
 * Verifies GitHub authentication. Uses the configured Personal Access Token
 * first; when absent, falls back to the local `gh` CLI login state.
 */
export async function checkGithubAuth(
  token: string | undefined,
  deps: GithubClientDeps = {}
): Promise<GithubAuthCheckResult> {
  const trimmedToken = (token ?? "").trim();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const execImpl = deps.execFileImpl ?? defaultExecFile;
  const apiBase = (deps.apiBaseUrl ?? GITHUB_API_BASE).replace(/\/+$/, "");
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (trimmedToken) {
    try {
      const response = await fetchImpl(`${apiBase}/user`, {
        method: "GET",
        headers: githubApiHeaders(trimmedToken),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        return {
          ok: false,
          method: "token",
          error: `GitHub API returned ${response.status}${bodyText ? `: ${bodyText.slice(0, 180)}` : ""}`
        };
      }
      const data = await response.json() as { login?: unknown };
      return {
        ok: true,
        method: "token",
        ...(typeof data.login === "string" && data.login.trim() ? { login: data.login.trim() } : {})
      };
    } catch (error) {
      return {
        ok: false,
        method: "token",
        error: `GitHub API request failed: ${sanitizeErrorMessage(error)}`
      };
    }
  }

  try {
    const { stdout } = await execImpl("gh", ["api", "user", "--jq", ".login"], { timeout: timeoutMs });
    const login = stdout.trim();
    return {
      ok: true,
      method: "gh-cli",
      ...(login ? { login } : {})
    };
  } catch (error) {
    return {
      ok: false,
      method: "none",
      error: `No GitHub Token configured and local gh CLI is unavailable or not logged in (${sanitizeErrorMessage(error)})`
    };
  }
}

export interface FetchOpenIssuesResult {
  authMethod: "token" | "gh-cli";
  issues: GithubIssueRecord[];
}

/**
 * Fetches open issues (excluding pull requests) for a single `owner/repo`.
 * Uses GitHub REST API when a token is configured, otherwise falls back to
 * `gh issue list`.
 */
export async function fetchOpenGithubIssues(
  repo: string,
  token: string | undefined,
  deps: GithubClientDeps = {}
): Promise<FetchOpenIssuesResult> {
  const trimmedRepo = repo.trim();
  if (!isValidGithubRepo(trimmedRepo)) {
    throw new Error(`Invalid GitHub repository "${repo}". Expected "owner/repo".`);
  }

  const trimmedToken = (token ?? "").trim();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const execImpl = deps.execFileImpl ?? defaultExecFile;
  const apiBase = (deps.apiBaseUrl ?? GITHUB_API_BASE).replace(/\/+$/, "");
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (trimmedToken) {
    const [owner, name] = trimmedRepo.split("/");
    const url = `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues?state=open&per_page=50&sort=updated&direction=desc`;
    const response = await fetchImpl(url, {
      method: "GET",
      headers: githubApiHeaders(trimmedToken),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      throw new Error(`GitHub API returned ${response.status} for ${trimmedRepo}${bodyText ? `: ${bodyText.slice(0, 180)}` : ""}`);
    }
    const rawItems = await response.json();
    if (!Array.isArray(rawItems)) {
      throw new Error(`Unexpected GitHub API response for ${trimmedRepo}.`);
    }
    const issues: GithubIssueRecord[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      // GitHub's /issues endpoint includes pull requests; exclude them.
      if (item.pull_request !== undefined) continue;
      const num = Number(item.number);
      if (!Number.isInteger(num) || num <= 0) continue;
      const rawLabels = Array.isArray(item.labels) ? item.labels : [];
      const labels = rawLabels
        .map((entry) => typeof entry === "string" ? entry : String((entry as { name?: unknown })?.name ?? ""))
        .map((label) => label.trim())
        .filter(Boolean);
      const userObj = item.user && typeof item.user === "object" ? (item.user as Record<string, unknown>) : null;
      issues.push({
        number: num,
        title: String(item.title ?? "").trim() || `Issue #${num}`,
        body: String(item.body ?? ""),
        url: String(item.html_url ?? `https://github.com/${trimmedRepo}/issues/${num}`),
        labels,
        author: String(userObj?.login ?? ""),
        createdAt: String(item.created_at ?? ""),
        updatedAt: String(item.updated_at ?? "")
      });
    }
    return { authMethod: "token", issues };
  }

  const { stdout } = await execImpl(
    "gh",
    [
      "issue", "list",
      "--repo", trimmedRepo,
      "--state", "open",
      "--limit", "50",
      "--json", "number,title,body,url,labels,author,createdAt,updatedAt"
    ],
    { timeout: timeoutMs }
  );

  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout || "[]");
  } catch (error) {
    throw new Error(`Failed to parse gh CLI output for ${trimmedRepo}: ${sanitizeErrorMessage(error)}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`Unexpected gh CLI output for ${trimmedRepo}.`);
  }

  const issues: GithubIssueRecord[] = [];
  for (const raw of parsed) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const num = Number(item.number);
    if (!Number.isInteger(num) || num <= 0) continue;
    const rawLabels = Array.isArray(item.labels) ? item.labels : [];
    const labels = rawLabels
      .map((entry) => typeof entry === "string" ? entry : String((entry as { name?: unknown })?.name ?? ""))
      .map((label) => label.trim())
      .filter(Boolean);
    const authorObj = item.author && typeof item.author === "object" ? (item.author as Record<string, unknown>) : null;
    issues.push({
      number: num,
      title: String(item.title ?? "").trim() || `Issue #${num}`,
      body: String(item.body ?? ""),
      url: String(item.url ?? `https://github.com/${trimmedRepo}/issues/${num}`),
      labels,
      author: String(authorObj?.login ?? ""),
      createdAt: String(item.createdAt ?? ""),
      updatedAt: String(item.updatedAt ?? "")
    });
  }
  return { authMethod: "gh-cli", issues };
}

function extractLabelEvents(rawItems: unknown[]): GithubIssueLabelEvent[] {
  const events: GithubIssueLabelEvent[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (item.event !== "labeled" && item.event !== "unlabeled") continue;
    const labelObj = item.label && typeof item.label === "object" ? (item.label as Record<string, unknown>) : null;
    const actorObj = item.actor && typeof item.actor === "object" ? (item.actor as Record<string, unknown>) : null;
    const label = String(labelObj?.name ?? "").trim();
    const actor = String(actorObj?.login ?? "").trim();
    if (!label) continue;
    events.push({
      event: item.event,
      label,
      actor,
      ...(typeof item.created_at === "string" && item.created_at ? { createdAt: item.created_at } : {})
    });
  }
  return events;
}

/**
 * Parses either a single JSON array or concatenated JSON arrays emitted by
 * `gh api --paginate` (`[...][...]`).
 */
function parsePaginatedJsonArrays(rawText: string): unknown[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  try {
    const direct = JSON.parse(trimmed);
    return Array.isArray(direct) ? direct : [];
  } catch {
    const normalized = `[${trimmed.replace(/\]\s*\[/g, "],[")}]`;
    const pages = JSON.parse(normalized);
    if (!Array.isArray(pages)) return [];
    const merged: unknown[] = [];
    for (const page of pages) {
      if (Array.isArray(page)) merged.push(...page);
    }
    return merged;
  }
}

const MAX_EVENT_PAGES = 5;

/**
 * Fetches chronological `labeled`/`unlabeled` events for a single issue so the
 * trigger service can verify who applied each trigger label.
 */
export async function fetchGithubIssueLabelEvents(
  repo: string,
  issueNumber: number,
  token: string | undefined,
  deps: GithubClientDeps = {}
): Promise<GithubIssueLabelEvent[]> {
  const trimmedRepo = repo.trim();
  if (!isValidGithubRepo(trimmedRepo)) {
    throw new Error(`Invalid GitHub repository "${repo}". Expected "owner/repo".`);
  }
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    throw new Error(`Invalid issue number "${issueNumber}".`);
  }

  const trimmedToken = (token ?? "").trim();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const execImpl = deps.execFileImpl ?? defaultExecFile;
  const apiBase = (deps.apiBaseUrl ?? GITHUB_API_BASE).replace(/\/+$/, "");
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (trimmedToken) {
    const [owner, name] = trimmedRepo.split("/");
    const allRaw: unknown[] = [];
    for (let page = 1; page <= MAX_EVENT_PAGES; page += 1) {
      const url = `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues/${issueNumber}/events?per_page=100&page=${page}`;
      const response = await fetchImpl(url, {
        method: "GET",
        headers: githubApiHeaders(trimmedToken),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        throw new Error(`GitHub events API returned ${response.status} for ${trimmedRepo}#${issueNumber}${bodyText ? `: ${bodyText.slice(0, 180)}` : ""}`);
      }
      const rawItems = await response.json();
      if (!Array.isArray(rawItems)) {
        throw new Error(`Unexpected GitHub events response for ${trimmedRepo}#${issueNumber}.`);
      }
      allRaw.push(...rawItems);
      if (rawItems.length < 100) break;
    }
    return extractLabelEvents(allRaw);
  }

  const { stdout } = await execImpl(
    "gh",
    [
      "api",
      "--paginate",
      `repos/${trimmedRepo}/issues/${issueNumber}/events?per_page=100`
    ],
    { timeout: timeoutMs }
  );
  const allRaw = parsePaginatedJsonArrays(stdout);
  return extractLabelEvents(allRaw);
}
