export const GITHUB_ISSUES_PLUGIN_ID = "github-issues";
export const GITHUB_ISSUES_SOURCE_TYPE = "github-issue";
export const GITHUB_ISSUES_SCHEMA_VERSION = 1;
export const DEFAULT_POLL_INTERVAL_MINUTES = 5;

export type GithubLabelMatchMode = "any" | "all";
export type GithubRuleExecutionForm = "single" | "team";

export interface GithubIssueWatchRule {
  id: string;
  enabled: boolean;
  /** Repository slug in `owner/repo` format. */
  repo: string;
  /** Required trigger labels; an empty list matches no issues (fail-closed). */
  labels: string[];
  /** `any`: issue has at least one configured label; `all`: issue has every configured label. */
  labelMatchMode: GithubLabelMatchMode;
  /**
   * Optional GitHub username allowlist for who applied the trigger label(s).
   * When non-empty, only labels whose latest active `labeled` event actor is
   * in this list qualify (case-insensitive). Empty means any actor is allowed.
   */
  allowedLabelActors: string[];
  projectId: string;
  workDir: string;
  form: GithubRuleExecutionForm;
  /** Used when `form === "single"`. */
  agentId: string;
  /** Used when `form === "team"`. */
  coordinatorAgentId: string;
  /** Used when `form === "team"`. */
  memberAgentIds: string[];
  autoStart: boolean;
  humanAcceptance: boolean;
}

export interface GithubIssuesPluginConfig {
  pollIntervalMinutes: number;
  rules: GithubIssueWatchRule[];
}

export interface GithubIssueRecord {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: string[];
  author: string;
  createdAt: string;
  updatedAt: string;
}

export interface GithubIssueLabelEvent {
  event: "labeled" | "unlabeled";
  label: string;
  actor: string;
  createdAt?: string;
}

export interface GithubAuthCheckResult {
  ok: boolean;
  method: "token" | "gh-cli" | "none";
  login?: string;
  error?: string;
}

export interface GithubRuleSyncSummary {
  ruleId: string;
  repo: string;
  scanned: number;
  matched: number;
  created: number;
  skippedExisting: number;
  skippedUnauthorizedActor: number;
  error?: string;
}

export interface GithubSyncState {
  lastSyncAt: string;
  authMethod: "token" | "gh-cli" | "none";
  totalCreated: number;
  totalSkipped: number;
  rules: GithubRuleSyncSummary[];
  error?: string;
}

const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export function isValidGithubRepo(repo: string): boolean {
  const trimmed = repo.trim();
  if (!REPO_PATTERN.test(trimmed)) return false;
  if (trimmed.includes("..")) return false;
  return true;
}

export function normalizeLabels(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ""))
    : typeof raw === "string"
      ? raw.split(/[,，\n]+/)
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function normalizeGithubUsernames(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ""))
    : typeof raw === "string"
      ? raw.split(/[,，\n\s]+/)
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim().replace(/^@+/, "");
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function normalizePollIntervalMinutes(raw: unknown): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_POLL_INTERVAL_MINUTES;
  const rounded = Math.round(parsed);
  return Math.max(1, Math.min(1440, rounded));
}

export function normalizeGithubIssueRule(raw: unknown, index = 0): GithubIssueWatchRule {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const id = String(obj.id ?? "").trim() || `rule-${index + 1}`;
  const form: GithubRuleExecutionForm = obj.form === "team" ? "team" : "single";
  const labelMatchMode: GithubLabelMatchMode = obj.labelMatchMode === "all" ? "all" : "any";
  const memberAgentIds = Array.isArray(obj.memberAgentIds)
    ? Array.from(new Set(obj.memberAgentIds.map((item) => String(item ?? "").trim()).filter(Boolean)))
    : [];
  return {
    id,
    enabled: obj.enabled !== false,
    repo: String(obj.repo ?? "").trim(),
    labels: normalizeLabels(obj.labels),
    labelMatchMode,
    allowedLabelActors: normalizeGithubUsernames(obj.allowedLabelActors),
    projectId: String(obj.projectId ?? "").trim(),
    workDir: String(obj.workDir ?? "").trim(),
    form,
    agentId: String(obj.agentId ?? "").trim(),
    coordinatorAgentId: String(obj.coordinatorAgentId ?? "").trim(),
    memberAgentIds,
    autoStart: obj.autoStart !== false,
    humanAcceptance: obj.humanAcceptance === true
  };
}

export function normalizeGithubIssuesConfig(raw: unknown): GithubIssuesPluginConfig {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const rawRules = Array.isArray(obj.rules) ? obj.rules : [];
  return {
    pollIntervalMinutes: normalizePollIntervalMinutes(obj.pollIntervalMinutes),
    rules: rawRules.map((item, index) => normalizeGithubIssueRule(item, index))
  };
}

/**
 * Checks whether an issue's labels satisfy a watch rule.
 * Fail-closed: if the rule configures no labels, it matches nothing so
 * unlabelled or arbitrary issues are never pulled in as tasks.
 */
export function issueMatchesRuleLabels(
  issueLabels: readonly string[],
  ruleLabels: readonly string[],
  mode: GithubLabelMatchMode
): boolean {
  const required = normalizeLabels(ruleLabels).map((label) => label.toLowerCase());
  if (required.length === 0) return false;
  const present = new Set(issueLabels.map((label) => label.trim().toLowerCase()).filter(Boolean));
  if (mode === "all") {
    return required.every((label) => present.has(label));
  }
  return required.some((label) => present.has(label));
}

/**
 * Replays chronological `labeled`/`unlabeled` events to determine the latest
 * active actor for each label (keyed by lowercased label name).
 */
export function resolveActiveLabelActors(
  events: readonly GithubIssueLabelEvent[]
): Map<string, string> {
  const active = new Map<string, string>();
  for (const item of events) {
    const labelKey = item.label.trim().toLowerCase();
    if (!labelKey) continue;
    if (item.event === "labeled") {
      const actor = item.actor.trim().replace(/^@+/, "");
      if (actor) active.set(labelKey, actor);
      else active.delete(labelKey);
    } else if (item.event === "unlabeled") {
      active.delete(labelKey);
    }
  }
  return active;
}

export interface LabelActorVerificationResult {
  authorized: boolean;
  /** Matched trigger labels and the actor who applied each (when known). */
  matchedLabelActors: Array<{ label: string; actor?: string; authorized: boolean }>;
}

/**
 * Verifies that an issue's trigger labels were applied by an allowed GitHub
 * actor. Fail-closed when `allowedActors` is non-empty: missing actor history
 * is treated as unauthorized.
 */
export function verifyIssueLabelActors(
  issueLabels: readonly string[],
  ruleLabels: readonly string[],
  mode: GithubLabelMatchMode,
  allowedActors: readonly string[],
  activeLabelActors: ReadonlyMap<string, string>
): LabelActorVerificationResult {
  const required = normalizeLabels(ruleLabels);
  if (required.length === 0) return { authorized: false, matchedLabelActors: [] };

  const present = new Set(issueLabels.map((label) => label.trim().toLowerCase()).filter(Boolean));
  const allowedSet = new Set(normalizeGithubUsernames(allowedActors).map((name) => name.toLowerCase()));
  const enforceActors = allowedSet.size > 0;

  const matchedLabelActors: Array<{ label: string; actor?: string; authorized: boolean }> = [];
  for (const reqLabel of required) {
    const key = reqLabel.toLowerCase();
    if (!present.has(key)) continue;
    const actor = activeLabelActors.get(key);
    const labelAuthorized = !enforceActors || (Boolean(actor) && allowedSet.has(actor!.toLowerCase()));
    matchedLabelActors.push({ label: reqLabel, ...(actor ? { actor } : {}), authorized: labelAuthorized });
  }

  if (mode === "all") {
    const allPresent = required.every((reqLabel) => present.has(reqLabel.toLowerCase()));
    const allAuthorized = allPresent && matchedLabelActors.length === required.length && matchedLabelActors.every((item) => item.authorized);
    return { authorized: allAuthorized, matchedLabelActors };
  }

  const anyAuthorized = matchedLabelActors.some((item) => item.authorized);
  return { authorized: anyAuthorized, matchedLabelActors };
}

export function buildGithubIssueExternalId(repo: string, issueNumber: number): string {
  return `github:${repo.trim().toLowerCase()}#${issueNumber}`;
}

/**
 * Converts a minute interval (1..1440) into a standard 5-field cron expression
 * supported by EventsWatcher.
 */
export function buildCronFromPollMinutes(minutesInput: number): string {
  const minutes = normalizePollIntervalMinutes(minutesInput);
  if (minutes < 60) {
    return minutes === 1 ? "* * * * *" : `*/${minutes} * * * *`;
  }
  const hours = Math.max(1, Math.min(24, Math.round(minutes / 60)));
  if (hours >= 24) return "0 0 * * *";
  return hours === 1 ? "0 * * * *" : `0 */${hours} * * *`;
}
